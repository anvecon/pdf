/**
 * Scan IPC handlers. Call `registerScanIpc()` once from the main process.
 *
 * One scan runs at a time. Every handler validates its input (device URL,
 * settings shape) and answers with a `ScanResponse`: the value, or an error
 * code that the renderer translates. Pages travel back once, in the result;
 * progress events only carry the page count.
 */
import { ipcMain, type WebContents } from 'electron'
import { isScanError } from '../../core/scan/errors'
import {
  SCAN_IPC,
  normalizeDeviceUrl,
  validateScanSettings,
  type ScanIpcErrorCode,
  type ScanJobResult,
  type ScanProgress,
  type ScanResponse
} from '../../shared/scan'
import { EsclClient } from './escl-client'

interface RunningScan {
  controller: AbortController
  sender: WebContents
}

let running: RunningScan | null = null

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
