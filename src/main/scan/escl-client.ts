/**
 * eSCL (AirScan / Mopria) client for one network scanner.
 *
 * Protocol outline: GET {base}/ScannerCapabilities and {base}/ScannerStatus
 * return XML; POST {base}/ScanJobs with a ScanSettings document creates a
 * job (201 + Location); GET {job}/NextDocument returns one page per call
 * (404 = no more pages, 503 = not ready yet); DELETE {job} cancels.
 *
 * Used by the scan IPC handlers (ipc.ts). Every failure is a ScanError with a typed code.
 */
import http from 'node:http'
import https from 'node:https'
// Module paths, not the core index: the index also pulls in pdf-lib (imagesToPdf),
// which the main process does not need.
import { parseCapabilities, parseStatus, statusErrorCode } from '../../core/scan/capabilities'
import { ScanError, type ScanErrorCode } from '../../core/scan/errors'
import { buildScanRequest } from '../../core/scan/request'
import type { ResolvedScanSettings, ScannerCapabilities, ScannerStatus, ScanSettings } from '../../core/scan/types'
import { type HttpResponse, httpRequest } from './http'

export interface EsclClientOptions {
  /** Timeout for metadata requests (capabilities, status, job create/delete). Default 15 s. */
  timeoutMs?: number
  /** Timeout for one NextDocument request (the device may scan while it answers). Default 120 s. */
  documentTimeoutMs?: number
  /** Total time NextDocument may keep answering 503 for one page before giving up. Default 90 s. */
  warmupTimeoutMs?: number
  /**
   * Total time job creation may keep answering 503 before giving up. Devices
   * refuse a new job for a few seconds after the previous one (the carriage
   * is still returning). Default 20 s.
   */
  jobRetryTimeoutMs?: number
  /** First retry delay after a 503; grows by 1.5x up to `maxRetryDelayMs`. Default 500 ms. */
  retryDelayMs?: number
  /** Default 3 s. */
  maxRetryDelayMs?: number
  /**
   * https only: accept the device's self-signed / untrusted certificate for
   * this client's requests. Never changes global TLS settings.
   */
  allowSelfSigned?: boolean
  /** https only: extra CA certificate(s) (PEM) to trust for this client. */
  ca?: string | string[]
  /** Upper bound for one page. Default 512 MiB. */
  maxDocumentBytes?: number
}

export interface ScannedDocument {
  bytes: Uint8Array
  /** MIME type from Content-Type (parameters stripped), e.g. image/jpeg. */
  contentType: string
}

export interface ScanPage extends ScannedDocument {
  /** 0-based page index within the job. */
  index: number
  /** Requested resolution (dpi). */
  dpi: number
}

export interface ScanRunOptions {
  /** Called after each page arrives, in order; awaited before the next request. */
  onPage?: (page: ScanPage) => void | Promise<void>
  /** Abort to cancel: the job is deleted on the device and scan() rejects with scan.cancelled. */
  signal?: AbortSignal
  /** Use these capabilities instead of fetching (or reusing cached) ones. */
  caps?: ScannerCapabilities
}

export interface ScanResult {
  pages: ScanPage[]
  jobUri: string
  resolved: ResolvedScanSettings
}

export interface CreatedJob {
  /** Absolute job URL on the base host. */
  jobUri: string
  resolved: ResolvedScanSettings
}

const MAX_XML_BYTES = 4 * 1024 * 1024

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ScanError('scan.cancelled'))
      return
    }
    const onAbort = (): void => {
      clearTimeout(t)
      reject(new ScanError('scan.cancelled'))
    }
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function header(res: HttpResponse, name: string): string | undefined {
  const v = res.headers[name.toLowerCase()]
  return Array.isArray(v) ? v[0] : v
}

function text(res: HttpResponse): string {
  return new TextDecoder('utf-8').decode(res.body)
}

export class EsclClient {
  /** Base URL with a trailing slash, e.g. http://host:8080/eSCL/ */
  readonly baseUrl: URL
  private readonly opts: Required<Omit<EsclClientOptions, 'ca'>> & Pick<EsclClientOptions, 'ca'>
  private readonly agent: http.Agent
  private caps: ScannerCapabilities | undefined

  constructor(baseUrl: string, options: EsclClientOptions = {}) {
    const url = new URL(baseUrl)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new TypeError(`eSCL base URL must be http(s): ${baseUrl}`)
    if (!url.pathname.endsWith('/')) url.pathname += '/'
    url.search = ''
    url.hash = ''
    this.baseUrl = url
    this.opts = {
      timeoutMs: options.timeoutMs ?? 15_000,
      documentTimeoutMs: options.documentTimeoutMs ?? 120_000,
      warmupTimeoutMs: options.warmupTimeoutMs ?? 90_000,
      jobRetryTimeoutMs: options.jobRetryTimeoutMs ?? 20_000,
      retryDelayMs: options.retryDelayMs ?? 500,
      maxRetryDelayMs: options.maxRetryDelayMs ?? 3_000,
      allowSelfSigned: options.allowSelfSigned ?? false,
      maxDocumentBytes: options.maxDocumentBytes ?? 512 * 1024 * 1024,
      ...(options.ca === undefined ? {} : { ca: options.ca })
    }
    this.agent =
      url.protocol === 'https:'
        ? new https.Agent({
            keepAlive: false,
            rejectUnauthorized: !this.opts.allowSelfSigned,
            ...(this.opts.ca === undefined ? {} : { ca: this.opts.ca })
          })
        : new http.Agent({ keepAlive: false })
  }

  /** Releases the client's private agent. */
  close(): void {
    this.agent.destroy()
  }

  private url(relative: string): URL {
    return new URL(relative, this.baseUrl)
  }

  private request(
    url: URL,
    method: 'GET' | 'POST' | 'DELETE',
    extra: { body?: string; signal?: AbortSignal | undefined; timeoutMs?: number; maxBytes?: number } = {}
  ): Promise<HttpResponse> {
    return httpRequest(url, {
      method,
      timeoutMs: extra.timeoutMs ?? this.opts.timeoutMs,
      maxBytes: extra.maxBytes ?? MAX_XML_BYTES,
      agent: this.agent,
      ...(extra.signal ? { signal: extra.signal } : {}),
      ...(extra.body === undefined ? {} : { body: extra.body, headers: { 'Content-Type': 'text/xml; charset=utf-8' } })
    })
  }

  private async getXml(relative: string, signal?: AbortSignal): Promise<string> {
    const res = await this.request(this.url(relative), 'GET', { signal })
    if (res.status === 503) throw new ScanError('scan.busy', `${relative}: HTTP 503`)
    if (res.status < 200 || res.status >= 300) throw new ScanError('scan.protocol', `${relative}: HTTP ${res.status}`)
    return text(res)
  }

  /** Fetches and parses ScannerCapabilities (cached for later scans). */
  async getCapabilities(signal?: AbortSignal): Promise<ScannerCapabilities> {
    const caps = parseCapabilities(await this.getXml('ScannerCapabilities', signal))
    this.caps = caps
    return caps
  }

  async getStatus(signal?: AbortSignal): Promise<ScannerStatus> {
    return parseStatus(await this.getXml('ScannerStatus', signal))
  }

  /**
   * Job URL from a Location header: relative locations resolve against
   * {base}/ScanJobs; an absolute location on another host keeps its path but
   * uses the base's scheme, host and port (devices often report an internal
   * name or a different interface address).
   */
  resolveJobUri(location: string): string {
    const u = new URL(location.trim(), this.url('ScanJobs'))
    if (u.host !== this.baseUrl.host || u.protocol !== this.baseUrl.protocol) {
      u.protocol = this.baseUrl.protocol
      u.host = this.baseUrl.host
    }
    u.search = ''
    u.hash = ''
    return u.toString().replace(/\/+$/, '')
  }

  /** Best-effort status lookup to explain a failure; null if status is unavailable. */
  private async explain(feeder: boolean, fallback: ScanErrorCode, detail: string, ownJob: boolean): Promise<ScanError> {
    let code: ScanErrorCode | null = null
    try {
      code = statusErrorCode(await this.getStatus(), feeder)
    } catch {
      // Status unavailable: use the fallback.
    }
    // While our own job runs, Processing is expected and does not mean "busy".
    if (code === null || (ownJob && code === 'scan.busy')) code = fallback
    return new ScanError(code, detail)
  }

  /** Validates settings, then POSTs the ScanSettings document. */
  async createJob(settings: ScanSettings, signal?: AbortSignal, caps?: ScannerCapabilities): Promise<CreatedJob> {
    const c = caps ?? this.caps ?? (await this.getCapabilities(signal))
    const built = buildScanRequest(settings, c)
    if (!built.ok) throw new ScanError(built.code, built.detail)
    const feeder = built.resolved.inputSource === 'Feeder'

    const deadline = Date.now() + this.opts.jobRetryTimeoutMs
    let delay = this.opts.retryDelayMs
    let res: HttpResponse
    for (;;) {
      res = await this.request(this.url('ScanJobs'), 'POST', { body: built.xml, signal })
      // 503: not ready yet, typically right after the previous job. Retry for a bounded time.
      if (res.status !== 503 || Date.now() + delay > deadline) break
      await sleep(delay, signal)
      delay = Math.min(Math.round(delay * 1.5), this.opts.maxRetryDelayMs)
    }
    if (res.status >= 200 && res.status < 300) {
      const location = header(res, 'location')
      if (!location) throw new ScanError('scan.protocol', `ScanJobs: HTTP ${res.status} without Location`)
      return { jobUri: this.resolveJobUri(location), resolved: built.resolved }
    }
    if (res.status === 503) {
      throw await this.explain(feeder, 'scan.busy', `ScanJobs: HTTP ${res.status}`, false)
    }
    if (res.status === 409) {
      // Conflict: the status explains it (feeder empty, jam, another job). An idle,
      // healthy device answering 409 rejects the settings themselves, e.g. a color
      // mode it lists but cannot deliver in the requested document format.
      throw await this.explain(feeder, 'scan.unsupported', `ScanJobs: HTTP ${res.status}`, false)
    }
    if (res.status === 400 || res.status === 415 || res.status === 501) {
      throw new ScanError('scan.unsupported', `ScanJobs: HTTP ${res.status}`)
    }
    throw new ScanError(res.status >= 500 ? 'scan.device' : 'scan.protocol', `ScanJobs: HTTP ${res.status}`)
  }

  /**
   * Next page of a job, or null when the job has no more pages (404).
   * 503 is retried with backoff for up to `warmupTimeoutMs` (scanner warming
   * up or still scanning the page).
   */
  async nextDocument(jobUri: string, signal?: AbortSignal, feeder = true): Promise<ScannedDocument | null> {
    const url = new URL(`${jobUri.replace(/\/+$/, '')}/NextDocument`)
    const deadline = Date.now() + this.opts.warmupTimeoutMs
    let delay = this.opts.retryDelayMs
    for (;;) {
      const res = await this.request(url, 'GET', {
        signal,
        timeoutMs: this.opts.documentTimeoutMs,
        maxBytes: this.opts.maxDocumentBytes
      })
      if (res.status === 200) {
        if (!res.body.length) throw new ScanError('scan.protocol', 'NextDocument: empty body')
        const contentType = (header(res, 'content-type') ?? 'application/octet-stream').split(';')[0]?.trim().toLowerCase() ?? ''
        return { bytes: res.body, contentType }
      }
      if (res.status === 404) return null
      if (res.status === 503) {
        if (Date.now() + delay > deadline) throw new ScanError('scan.timeout', 'NextDocument: device not ready (503)')
        await sleep(delay, signal)
        delay = Math.min(Math.round(delay * 1.5), this.opts.maxRetryDelayMs)
        continue
      }
      if (res.status === 409 || res.status === 410 || res.status >= 500) {
        throw await this.explain(feeder, 'scan.device', `NextDocument: HTTP ${res.status}`, true)
      }
      throw new ScanError('scan.protocol', `NextDocument: HTTP ${res.status}`)
    }
  }

  /** DELETE the job. A job that no longer exists (404/410) counts as cancelled. */
  async cancelJob(jobUri: string): Promise<void> {
    const res = await this.request(new URL(jobUri), 'DELETE')
    if ((res.status >= 200 && res.status < 300) || res.status === 404 || res.status === 410) return
    throw new ScanError('scan.protocol', `DELETE job: HTTP ${res.status}`)
  }

  /**
   * Runs a whole scan: create the job, fetch pages until the device reports
   * no more, call `onPage` for each. With the platen, a failure after the
   * first page ends the scan normally (the page is complete).
   */
  async scan(settings: ScanSettings, options: ScanRunOptions = {}): Promise<ScanResult> {
    const { signal, onPage } = options
    const cancelled = (): ScanError => new ScanError('scan.cancelled')
    if (signal?.aborted) throw cancelled()

    let job: CreatedJob
    try {
      job = await this.createJob(settings, signal, options.caps)
    } catch (e) {
      throw signal?.aborted ? cancelled() : e
    }
    const feeder = job.resolved.inputSource === 'Feeder'
    const pages: ScanPage[] = []

    try {
      for (;;) {
        if (signal?.aborted) throw cancelled()
        let doc: ScannedDocument | null
        try {
          doc = await this.nextDocument(job.jobUri, signal, feeder)
        } catch (e) {
          if (!feeder && pages.length > 0 && !signal?.aborted) break
          throw e
        }
        if (!doc) {
          if (pages.length === 0) {
            throw await this.explain(feeder, feeder ? 'scan.adfEmpty' : 'scan.protocol', 'job ended without pages', true)
          }
          break
        }
        const page: ScanPage = { ...doc, index: pages.length, dpi: job.resolved.xResolution }
        pages.push(page)
        await onPage?.(page)
      }
    } catch (e) {
      // Free the device: delete the job (best effort, own timeout, not the aborted signal).
      await this.cancelJob(job.jobUri).catch(() => undefined)
      throw signal?.aborted ? cancelled() : e
    }
    return { pages, jobUri: job.jobUri, resolved: job.resolved }
  }
}
