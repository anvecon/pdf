/**
 * Small HTTP(S) helper for the eSCL client: one request, whole body buffered,
 * hard timeout, AbortSignal support, and failures mapped to scan error codes.
 *
 * node:http/https is used instead of fetch so that a self-signed device
 * certificate can be accepted for this client's own requests only (through
 * its private https.Agent), never via a process-wide TLS switch.
 */
import http from 'node:http'
import https from 'node:https'
import { ScanError } from '../../core/scan/errors'

export interface HttpResponse {
  status: number
  headers: http.IncomingHttpHeaders
  body: Uint8Array
}

export interface HttpRequestOptions {
  method: 'GET' | 'POST' | 'DELETE'
  headers?: Record<string, string>
  body?: string | Uint8Array
  /** Whole request (connect + response body) must finish within this time. */
  timeoutMs: number
  signal?: AbortSignal
  agent?: http.Agent
  /** Response bodies larger than this fail with scan.protocol. */
  maxBytes: number
}

const NETWORK_ERRORS = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'EHOSTDOWN',
  'ENETUNREACH',
  'ENETDOWN',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ECONNABORTED',
  'ETIMEDOUT'
])

function errorCode(err: unknown): string {
  return typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : ''
}

/** Maps a low-level socket/TLS error to a ScanError. */
export function toScanError(err: unknown, url: URL): ScanError {
  if (err instanceof ScanError) return err
  const code = errorCode(err)
  const detail = `${url.host}: ${code || (err instanceof Error ? err.message : String(err))}`
  if (code === 'ETIMEDOUT') return new ScanError('scan.timeout', detail, { cause: err })
  if (NETWORK_ERRORS.has(code)) return new ScanError('scan.unreachable', detail, { cause: err })
  if (/CERT|SELF_SIGNED|TLS|SSL|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER/.test(code)) {
    return new ScanError('scan.tls', detail, { cause: err })
  }
  return new ScanError('scan.unreachable', detail, { cause: err })
}

export function httpRequest(url: URL, opts: HttpRequestOptions): Promise<HttpResponse> {
  return new Promise<HttpResponse>((resolve, reject) => {
    if (opts.signal?.aborted) {
      reject(new ScanError('scan.cancelled', `${opts.method} ${url.pathname}`))
      return
    }
    const mod = url.protocol === 'https:' ? https : http
    const body = opts.body === undefined ? undefined : typeof opts.body === 'string' ? Buffer.from(opts.body, 'utf8') : Buffer.from(opts.body)
    const headers: Record<string, string> = { ...opts.headers }
    if (body) headers['Content-Length'] = String(body.length)

    let settled = false
    const finish = (err: ScanError | null, res?: HttpResponse): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
      if (err) {
        req.destroy()
        reject(err)
      } else {
        resolve(res as HttpResponse)
      }
    }

    const req = mod.request(url, { method: opts.method, headers, ...(opts.agent ? { agent: opts.agent } : {}) }, (res) => {
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > opts.maxBytes) {
          finish(new ScanError('scan.protocol', `${url.pathname}: response larger than ${opts.maxBytes} bytes`))
          return
        }
        chunks.push(chunk)
      })
      res.on('end', () => {
        const buf = Buffer.concat(chunks)
        finish(null, {
          status: res.statusCode ?? 0,
          headers: res.headers,
          // Copy: a Buffer may be a view into a shared pool, and some consumers
          // (pdf-lib's JPEG embedder) read `.buffer` from offset 0.
          body: new Uint8Array(buf)
        })
      })
      res.on('error', (err) => finish(toScanError(err, url)))
      res.on('close', () => {
        if (!res.complete) finish(new ScanError('scan.unreachable', `${url.host}: response aborted`))
      })
    })

    const timer = setTimeout(() => {
      finish(new ScanError('scan.timeout', `${opts.method} ${url.pathname} after ${opts.timeoutMs} ms`))
    }, opts.timeoutMs)
    const onAbort = (): void => finish(new ScanError('scan.cancelled', `${opts.method} ${url.pathname}`))
    opts.signal?.addEventListener('abort', onAbort, { once: true })

    req.on('error', (err) => finish(toScanError(err, url)))
    req.end(body)
  })
}
