/**
 * Update notification for the installer (NSIS) build. Nothing is downloaded or installed: the
 * main process asks which release is the latest, at most once a day, and the renderer shows a
 * banner whose Download button opens the release page in the browser.
 *
 * Endpoints: https://update.anvecon.com/pdf/latest (Anvecon's Cloudflare Worker,
 * infra/update-worker/) first; only if it fails (DNS, network, timeout, non-2xx, invalid JSON or
 * data) GitHub's public API. One request each, no retries; a cycle runs at most once a day.
 *
 * The request carries only `Accept` and `User-Agent: Anvecon-PDF/<version>`: no cookies, no ids.
 * Offline, timeouts, rate limits (403/429) and unexpected responses are ignored (debug log only).
 *
 * Never runs:
 * - in the Microsoft Store build (`process.windowsStore`; the Store updates the app),
 * - in a test instance, unless ANVECON_TEST_UPDATES=1 is set for testing,
 * - when the user turned "Check for updates" off in Settings ("Check now" still works: the user
 *   asked for it).
 *
 * Test instances only: ANVECON_UPDATE_URL replaces the primary endpoint and
 * ANVECON_UPDATE_FALLBACK_URL the GitHub fallback with a local fake server (loopback http or https
 * URL); ANVECON_TEST_STORE=1 behaves like the Store build here.
 */
import { app, ipcMain, net, session, type BrowserWindow, type Session, type WebContents } from 'electron'
import { loadSettings, updateSettings } from './settings'
import {
  autoCheckAllowed,
  compareVersions,
  fetchLatestRelease,
  FIRST_CHECK_DELAY_MS,
  isCheckDue,
  LATEST_RELEASE_API,
  MAX_RESPONSE_BYTES,
  PRIMARY_UPDATE_URL,
  REQUEST_TIMEOUT_MS,
  UPDATE_IPC,
  whatsNewRange,
  type UpdateCheckResult,
  type UpdateInfo,
  type UpdateStatus
} from '../shared/updates'

/** How often a running app looks whether the daily check is due. */
const DUE_POLL_MS = 60 * 60 * 1000

export interface UpdaterOptions {
  storeBuild: boolean
  testInstance: boolean
  env: Readonly<Record<string, string | undefined>>
  getWindow(): BrowserWindow | null
}

function debug(message: string, detail?: unknown): void {
  console.debug(`[updates] ${message}`, detail instanceof Error ? detail.message : (detail ?? ''))
}

/** ANVECON_UPDATE_URL / ANVECON_UPDATE_FALLBACK_URL, honored only in a test instance and only for a loopback address. */
export function testUpdateUrl(testInstance: boolean, value: string | undefined): string | null {
  if (!testInstance || !value) return null
  try {
    const url = new URL(value)
    const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]'
    return (url.protocol === 'http:' || url.protocol === 'https:') && loopback ? url.href : null
  } catch {
    return null
  }
}

/** Request headers the check may send (transport headers such as Host are added by the network stack). */
const ALLOWED_HEADERS: ReadonlySet<string> = new Set(['accept', 'user-agent', 'accept-encoding', 'host', 'connection'])

let updateSession: Session | null = null
/**
 * A separate in-memory session (no cookies, cache or storage on disk shared with the app window)
 * that strips every header except {@link ALLOWED_HEADERS}: Chromium would otherwise add
 * Accept-Language (the UI languages) and Sec-Fetch-* headers.
 */
function getUpdateSession(): Session {
  if (updateSession) return updateSession
  const ses = session.fromPartition('anvecon-updates', { cache: false })
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const requestHeaders: Record<string, string> = {}
    for (const [name, value] of Object.entries(details.requestHeaders)) {
      if (ALLOWED_HEADERS.has(name.toLowerCase())) requestHeaders[name] = value
    }
    callback({ requestHeaders })
  })
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  updateSession = ses
  return ses
}

/** GET the latest release JSON with Electron's net module; rejects on any failure. */
function fetchJson(url: string, timeoutMs: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const request = net.request({
      url,
      session: getUpdateSession(),
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      useSessionCookies: false,
      cache: 'no-store'
    })
    request.setHeader('Accept', 'application/vnd.github+json')
    request.setHeader('User-Agent', `Anvecon-PDF/${app.getVersion()}`)
    const timer = setTimeout(() => {
      request.abort()
      reject(new Error('timeout'))
    }, timeoutMs)
    const fail = (err: unknown): void => {
      clearTimeout(timer)
      reject(err instanceof Error ? err : new Error(String(err)))
    }
    request.on('error', fail)
    request.on('abort', () => fail(new Error('aborted')))
    request.on('response', (response) => {
      if (response.statusCode < 200 || response.statusCode > 299) {
        // 403 / 429: rate limited; anything else: unexpected. Drain and give up quietly.
        response.on('data', () => undefined)
        fail(new Error(`HTTP ${response.statusCode}`))
        return
      }
      const chunks: Buffer[] = []
      let size = 0
      response.on('data', (chunk) => {
        size += chunk.length
        if (size > MAX_RESPONSE_BYTES) {
          request.abort()
          fail(new Error('response too large'))
          return
        }
        chunks.push(chunk)
      })
      response.on('error', fail)
      response.on('end', () => {
        clearTimeout(timer)
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
        } catch (err) {
          reject(err instanceof Error ? err : new Error('malformed JSON'))
        }
      })
    })
    request.end()
  })
}

export function registerUpdates({ storeBuild: realStore, testInstance, env, getWindow }: UpdaterOptions): void {
  const testOverride = testInstance && env.ANVECON_TEST_UPDATES === '1'
  const storeBuild = realStore || (testInstance && env.ANVECON_TEST_STORE === '1')
  const endpoints = [
    testUpdateUrl(testInstance, env.ANVECON_UPDATE_URL) ?? PRIMARY_UPDATE_URL,
    testUpdateUrl(testInstance, env.ANVECON_UPDATE_FALLBACK_URL) ?? LATEST_RELEASE_API
  ]
  const current = app.getVersion()
  let inFlight: Promise<UpdateCheckResult> | null = null

  // "What's new" after an update: decided once per start; the renderer asks for it once.
  // Skipped in test instances (unless testing it) so they never touch lastSeenVersion.
  let whatsNew: UpdateStatus['whatsNew'] = null
  const ready = (async () => {
    if (testInstance && !testOverride) return
    const settings = await loadSettings()
    whatsNew = whatsNewRange(settings.lastSeenVersion, current)
    if (settings.lastSeenVersion !== current) await updateSettings({ lastSeenVersion: current })
  })().catch((err) => debug('could not read or write lastSeenVersion', err))

  const notify = (update: UpdateInfo): void => {
    getWindow()?.webContents.send(UPDATE_IPC.available, update)
  }

  const check = (): Promise<UpdateCheckResult> => {
    if (storeBuild) return Promise.resolve({ status: 'unsupported' })
    if (inFlight) return inFlight
    inFlight = (async (): Promise<UpdateCheckResult> => {
      // Recorded before the request: even a failed attempt (offline, rate limit) waits a day.
      await updateSettings({ lastUpdateCheck: Date.now() })
      try {
        const found = await fetchLatestRelease(
          endpoints,
          (url) => fetchJson(url, REQUEST_TIMEOUT_MS),
          (url, err) => debug(`${url} failed`, err)
        )
        if (!found) return { status: 'error' }
        debug(`latest release ${found.info.version} from ${found.url}`)
        const info = found.info
        await updateSettings({ latestRelease: info })
        if (compareVersions(info.version, current) > 0) {
          notify(info)
          return { status: 'available', update: info }
        }
        return { status: 'upToDate' }
      } catch (err) {
        debug('check failed', err)
        return { status: 'error' }
      }
    })().finally(() => {
      inFlight = null
    })
    return inFlight
  }

  const autoCheck = async (): Promise<void> => {
    try {
      const settings = await loadSettings()
      if (!autoCheckAllowed({ enabled: settings.checkForUpdates, storeBuild, testInstance, testOverride })) return
      if (!isCheckDue(Date.now(), settings.lastUpdateCheck)) return
      await check()
    } catch (err) {
      debug('automatic check failed', err)
    }
  }

  const fromWindow = (sender: WebContents): boolean => sender === getWindow()?.webContents

  ipcMain.handle(UPDATE_IPC.getStatus, async (event): Promise<UpdateStatus> => {
    await ready
    const settings = await loadSettings()
    const stored = settings.latestRelease
    const status: UpdateStatus = {
      supported: !storeBuild,
      available: !storeBuild && stored && compareVersions(stored.version, current) > 0 ? stored : null,
      whatsNew: fromWindow(event.sender) ? whatsNew : null
    }
    whatsNew = null
    return status
  })
  ipcMain.handle(UPDATE_IPC.checkNow, (event): Promise<UpdateCheckResult> => {
    if (!fromWindow(event.sender)) return Promise.resolve({ status: 'error' })
    return check()
  })

  if (storeBuild) return
  setTimeout(() => void autoCheck(), FIRST_CHECK_DELAY_MS)
  setInterval(() => void autoCheck(), DUE_POLL_MS).unref?.()
}
