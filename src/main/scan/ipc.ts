/**
 * Scan IPC handlers. Call `registerScanIpc()` once from the main process.
 *
 * One scan runs at a time. Every handler validates its input (device URL,
 * settings shape) and answers with a `ScanResponse`: the value, or an error
 * code that the renderer translates. Pages travel back once, in the result;
 * progress events only carry the page count.
 *
 * Discovery: one network search at a time; calls arriving while it runs
 * share it. It is aborted when every window that asked for it is closed or
 * reloaded.
 */
import { ipcMain, type WebContents } from 'electron'
import { isScanError } from '../../core/scan/errors'
import {
  SCAN_IPC,
  normalizeDeviceUrl,
  validateScanSettings,
  type ScanIpcErrorCode,
  toScannerListEntries,
  type ScanJobResult,
  type ScannerListEntry,
  type ScanProgress,
  type ScanResponse
} from '../../shared/scan'
import { discoverScanners } from './discovery'
import { EsclClient } from './escl-client'

/** Listening window of one network search. */
const DISCOVERY_TIMEOUT_MS = 3000

interface RunningScan {
  controller: AbortController
  sender: WebContents
}

let running: RunningScan | null = null

interface RunningDiscovery {
  controller: AbortController
  /** Windows waiting for the result; when the last one goes away, the search stops. */
  senders: Set<WebContents>
  result: Promise<ScanResponse<ScannerListEntry[]>>
}

let discovery: RunningDiscovery | null = null

/** Adds `sender` to the running search; a closed or reloaded window leaves it. */
function joinDiscovery(run: RunningDiscovery, sender: WebContents): void {
  if (run.senders.has(sender)) return
  run.senders.add(sender)
  const leave = (): void => {
    if (!sender.isDestroyed()) {
      sender.removeListener('destroyed', leave)
      sender.removeListener('did-start-loading', leave)
    }
    if (!run.senders.delete(sender)) return
    if (run.senders.size === 0) run.controller.abort()
  }
  sender.once('destroyed', leave)
  sender.once('did-start-loading', leave)
  void run.result.finally(() => {
    if (!sender.isDestroyed()) {
      sender.removeListener('destroyed', leave)
      sender.removeListener('did-start-loading', leave)
    }
  })
}

function startDiscovery(): RunningDiscovery {
  const controller = new AbortController()
  const run: RunningDiscovery = {
    controller,
    senders: new Set(),
    result: discoverScanners({ timeoutMs: DISCOVERY_TIMEOUT_MS, signal: controller.signal }).then(
      (found): ScanResponse<ScannerListEntry[]> => ({ ok: true, value: toScannerListEntries(found) }),
      (err: unknown): ScanResponse<ScannerListEntry[]> => ({ ok: false, error: codeOf(err) })
    )
  }
  void run.result.finally(() => {
    if (discovery === run) discovery = null
  })
  return run
}

function codeOf(err: unknown): ScanIpcErrorCode {
  if (isScanError(err)) return err.code
  return 'scan.protocol'
}

/** Runs `fn` with a fresh client for `deviceUrl`; the client is always closed. */
async function withClient<T>(deviceUrl: unknown, fn: (client: EsclClient) => Promise<T>): Promise<ScanResponse<T>> {
  const url = normalizeDeviceUrl(deviceUrl)
  if (!url) return { ok: false, error: 'scan.invalidUrl' }
  let client: EsclClient
  try {
    client = new EsclClient(url)
  } catch {
    return { ok: false, error: 'scan.invalidUrl' }
  }
  try {
    return { ok: true, value: await fn(client) }
  } catch (err) {
    return { ok: false, error: codeOf(err) }
  } finally {
    client.close()
  }
}

export function registerScanIpc(): void {
  ipcMain.handle(SCAN_IPC.discover, (event): Promise<ScanResponse<ScannerListEntry[]>> => {
    // A search whose windows all went away is ending: start a fresh one.
    if (!discovery || discovery.controller.signal.aborted) discovery = startDiscovery()
    const run = discovery
    joinDiscovery(run, event.sender)
    return run.result
  })

  ipcMain.handle(SCAN_IPC.capabilities, (_e, deviceUrl: unknown) => withClient(deviceUrl, (c) => c.getCapabilities()))

  ipcMain.handle(SCAN_IPC.status, (_e, deviceUrl: unknown) => withClient(deviceUrl, (c) => c.getStatus()))

  ipcMain.handle(SCAN_IPC.start, async (event, deviceUrl: unknown, rawSettings: unknown): Promise<ScanResponse<ScanJobResult>> => {
    if (running) return { ok: false, error: 'scan.alreadyRunning' }
    const settings = validateScanSettings(rawSettings)
    if (!settings) return { ok: false, error: 'scan.invalidRequest' }

    const sender = event.sender
    const scan: RunningScan = { controller: new AbortController(), sender }
    running = scan
    // A closed or reloaded window cannot receive the pages: free the device.
    const abort = (): void => scan.controller.abort()
    sender.once('destroyed', abort)
    sender.once('did-start-loading', abort)
    try {
      return await withClient(deviceUrl, async (client) => {
        const result = await client.scan(settings, {
          signal: scan.controller.signal,
          onPage: (page) => {
            if (!sender.isDestroyed()) sender.send(SCAN_IPC.progress, { pages: page.index + 1 } satisfies ScanProgress)
          }
        })
        return {
          pages: result.pages.map((p) => ({ bytes: p.bytes, contentType: p.contentType, dpi: p.dpi })),
          regionClamped: result.resolved.regionClamped
        }
      })
    } finally {
      if (!sender.isDestroyed()) {
        sender.removeListener('destroyed', abort)
        sender.removeListener('did-start-loading', abort)
      }
      running = null
    }
  })

  ipcMain.handle(SCAN_IPC.cancel, (event): void => {
    if (running && running.sender === event.sender) running.controller.abort()
  })
}
