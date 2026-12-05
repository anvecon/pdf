/**
 * Scanning: types and IPC channel names shared by main, preload and renderer,
 * plus validation of device URLs, scan requests and the persisted scan options.
 *
 * Flow: the renderer asks the main process for a device's capabilities, then
 * starts one scan at a time with validated `ScanSettings`. Main talks eSCL to
 * the device (src/main/scan), reports each received page as a progress event
 * and resolves with the page bytes. The renderer builds the PDF
 * (src/core/scan imagesToPdf) and puts it into the document store.
 * Main never returns translated text: failures are `ScanIpcErrorCode`s.
 */
import { SCAN_ERROR_CODES } from '../core/scan/errors'
import type { InputSourceKey, NamedPageSize, ScannerCapabilities, ScannerStatus, ScanSettings } from '../core/scan/types'

export const SCAN_SOURCES = ['platen', 'adfSimplex', 'adfDuplex'] as const satisfies readonly InputSourceKey[]
/** Named page sizes offered in the dialog, plus 'full' = the source's whole scan area. */
export const SCAN_PAGE_SIZES = ['A4', 'A5', 'Letter', 'Legal', 'full'] as const
export type ScanPageSizeChoice = NamedPageSize | 'full'
export const SCAN_TARGETS = ['new', 'append', 'insert'] as const
export type ScanTarget = (typeof SCAN_TARGETS)[number]

/** Device errors from the core, plus errors of the IPC layer itself. */
export const SCAN_IPC_ERROR_CODES = [
  ...SCAN_ERROR_CODES,
  /** The device address is not a valid http(s) URL (or contains credentials). */
  'scan.invalidUrl',
  /** Another scan of this app is still running. */
  'scan.alreadyRunning',
  /** The request from the renderer was malformed. */
  'scan.invalidRequest'
] as const
export type ScanIpcErrorCode = (typeof SCAN_IPC_ERROR_CODES)[number]

export function isScanIpcErrorCode(value: unknown): value is ScanIpcErrorCode {
  return typeof value === 'string' && (SCAN_IPC_ERROR_CODES as readonly string[]).includes(value)
}

export type ScanResponse<T> = { ok: true; value: T } | { ok: false; error: ScanIpcErrorCode }

/** One received page as the device sent it. */
export interface ScannedPageData {
  bytes: Uint8Array
  /** MIME type, e.g. image/jpeg or application/pdf. */
  contentType: string
  /** Scan resolution (dpi). */
  dpi: number
}

export interface ScanJobResult {
  pages: ScannedPageData[]
  /** True if the requested region was reduced to fit the source. */
  regionClamped: boolean
}

/** Progress event of the running scan: pages received so far. */
export interface ScanProgress {
  pages: number
}

/** The part of `window.api` used for scanning. */
export interface ScanApi {
  getScannerCapabilities(deviceUrl: string): Promise<ScanResponse<ScannerCapabilities>>
  getScannerStatus(deviceUrl: string): Promise<ScanResponse<ScannerStatus>>
  /** Runs one scan job; progress arrives through `onScanProgress`. */
  startScan(deviceUrl: string, settings: ScanSettings): Promise<ScanResponse<ScanJobResult>>
  /** Cancels the running scan (the device job is deleted); no-op when idle. */
  cancelScan(): Promise<void>
  /** Returns an unsubscribe function. */
  onScanProgress(callback: (progress: ScanProgress) => void): () => void
}

export const SCAN_IPC = {
  capabilities: 'scan:capabilities',
  status: 'scan:status',
  start: 'scan:start',
  cancel: 'scan:cancel',
  progress: 'scan:progress'
} as const

export const MAX_DEVICE_URL_LENGTH = 2048

/**
 * Normalizes a device address for eSCL: http/https only, parseable, with a
 * host, without user name / password; query and fragment are dropped.
 * Returns null when the address is not acceptable.
 */
export function normalizeDeviceUrl(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const raw = input.trim()
  if (!raw || raw.length > MAX_DEVICE_URL_LENGTH) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (!url.hostname || url.username || url.password) return null
  url.search = ''
  url.hash = ''
  return url.toString()
}

const TOKEN_RE = /^[A-Za-z0-9_.:/+-]{1,100}$/

function oneOf<T extends string>(list: readonly T[], v: unknown): v is T {
  return typeof v === 'string' && (list as readonly string[]).includes(v)
}

/**
 * Checks the shape of scan settings coming from the renderer (main side).
 * Whether the device supports them is checked later against its capabilities.
 * Only named page sizes or the full area are accepted as region.
 */
export function validateScanSettings(input: unknown): ScanSettings | null {
  if (!input || typeof input !== 'object') return null
  const s = input as Record<string, unknown>
  if (s.source !== 'platen' && s.source !== 'adf') return null
  if (s.duplex !== undefined && typeof s.duplex !== 'boolean') return null
  if (typeof s.colorMode !== 'string' || !TOKEN_RE.test(s.colorMode)) return null
  if (!Number.isInteger(s.resolution) || (s.resolution as number) < 1 || (s.resolution as number) > 19200) return null
  const out: ScanSettings = { source: s.source, colorMode: s.colorMode, resolution: s.resolution as number }
  if (s.duplex !== undefined) out.duplex = s.duplex as boolean
  if (s.region !== undefined) {
    const r = s.region as { pageSize?: unknown } | null
    if (!r || typeof r !== 'object' || !oneOf(SCAN_PAGE_SIZES, r.pageSize) || r.pageSize === 'full') return null
    out.region = { pageSize: r.pageSize }
  }
  for (const key of ['intent', 'contentType', 'documentFormat'] as const) {
    const v = s[key]
    if (v === undefined) continue
    if (typeof v !== 'string' || !TOKEN_RE.test(v)) return null
    out[key] = v
  }
  return out
}

/** Scan dialog options remembered between sessions. */
export interface ScanPrefs {
  /** Last device address ('' = none yet). */
  deviceUrl: string
  source: InputSourceKey
  /** eSCL color mode, e.g. RGB24. */
  colorMode: string
  resolution: number
  pageSize: ScanPageSizeChoice
  /** pwg:ContentType; '' = device default. */
  contentType: string
  /** scan:Intent; '' = device default. */
  intent: string
  target: ScanTarget
}

export const DEFAULT_SCAN_PREFS: Readonly<ScanPrefs> = Object.freeze({
  deviceUrl: '',
  source: 'platen',
  colorMode: 'RGB24',
  resolution: 300,
  pageSize: 'A4',
  contentType: '',
  intent: '',
  target: 'new'
})

/** Returns only the valid fields of `input`; invalid or unknown values are dropped. */
export function sanitizeScanPrefs(input: unknown): Partial<ScanPrefs> {
  const out: Partial<ScanPrefs> = {}
  if (!input || typeof input !== 'object') return out
  const src = input as Record<string, unknown>
  if (src.deviceUrl === '') out.deviceUrl = ''
  else {
    const url = normalizeDeviceUrl(src.deviceUrl)
    if (url) out.deviceUrl = url
  }
  if (oneOf(SCAN_SOURCES, src.source)) out.source = src.source
  if (typeof src.colorMode === 'string' && TOKEN_RE.test(src.colorMode)) out.colorMode = src.colorMode
  if (Number.isInteger(src.resolution) && (src.resolution as number) >= 1 && (src.resolution as number) <= 19200) out.resolution = src.resolution as number
  if (oneOf(SCAN_PAGE_SIZES, src.pageSize)) out.pageSize = src.pageSize
  for (const key of ['contentType', 'intent'] as const) {
    const v = src[key]
    if (v === '' || (typeof v === 'string' && TOKEN_RE.test(v))) out[key] = v
  }
  if (oneOf(SCAN_TARGETS, src.target)) out.target = src.target
  return out
}
