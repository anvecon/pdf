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
import type { DiscoveredScanner } from '../core/scan/mdns'
import type { InputSourceKey, NamedPageSize, ScannerCapabilities, ScannerStatus, ScanSettings } from '../core/scan/types'

export const SCAN_SOURCES = ['platen', 'adfSimplex', 'adfDuplex'] as const satisfies readonly InputSourceKey[]
/** Named page sizes offered in the dialog, plus 'full' = the source's whole scan area. */
export const SCAN_PAGE_SIZES = ['A4', 'A5', 'Letter', 'Legal', 'full'] as const
export type ScanPageSizeChoice = NamedPageSize | 'full'
/** Where scanned pages go: a new document, the open one (end / after the current page), or files in a folder. */
export const SCAN_TARGETS = ['new', 'append', 'insert', 'folder'] as const
export type ScanTarget = (typeof SCAN_TARGETS)[number]
/** Targets that put the pages into a document in the app. */
export type ScanDocumentTarget = Exclude<ScanTarget, 'folder'>
/** Output of the save-to-folder target: one PDF with all pages, or one image file per page. */
export const SCAN_FILE_FORMATS = ['pdf', 'jpeg', 'png'] as const
export type ScanFileFormat = (typeof SCAN_FILE_FORMATS)[number]
/** The only extensions main writes. */
export const SCAN_FILE_EXTENSIONS: Readonly<Record<ScanFileFormat, string>> = Object.freeze({ pdf: '.pdf', jpeg: '.jpg', png: '.png' })

/** Device errors from the core, plus errors of the IPC layer itself. */
export const SCAN_IPC_ERROR_CODES = [
  ...SCAN_ERROR_CODES,
  /** The device address is not a valid http(s) URL (or contains credentials). */
  'scan.invalidUrl',
  /** Another scan of this app is still running. */
  'scan.alreadyRunning',
  /** The request from the renderer was malformed. */
  'scan.invalidRequest',
  /** Save to folder: the folder does not exist or is not a folder. */
  'scan.folderNotFound',
  /** Save to folder: the folder was not chosen through the folder dialog. */
  'scan.folderNotAllowed',
  /** Save to folder: writing a file failed (permissions, disk full …). */
  'scan.writeFailed'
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
  /** Vertical resolution when it differs from `dpi` (pages composed in the app, sized to exactly A4). */
  dpiY?: number
  /**
   * Quarter turn clockwise (as seen by the reader) applied when the page is
   * written: the PDF page's /Rotate (the image stays as scanned), or rotated
   * pixels for JPEG / PNG files. Absent = 0.
   */
  rotate?: ScanQuarterTurn
}

/** Clockwise quarter turns. */
export type ScanQuarterTurn = 0 | 90 | 180 | 270

export interface ScanJobResult {
  pages: ScannedPageData[]
  /** True if the requested region was reduced to fit the source. */
  regionClamped: boolean
}

/** Progress event of the running scan: pages received so far. */
export interface ScanProgress {
  pages: number
}

/**
 * A scanner found on the network, trimmed for the renderer (no raw TXT).
 * Text fields come from the device: plain text, length-capped.
 */
export interface ScannerListEntry {
  /** Stable identity: `uuid:<uuid>` when the device advertises one, else `name:<instance name>`. */
  id: string
  /** mDNS service instance name, e.g. "HP LaserJet Pro M428f-M429f [A1B2C3]". */
  name: string
  /** Make and model (TXT `ty`). */
  model?: string
  /** Location (TXT `note`). */
  note?: string
  /** Host name from SRV, e.g. "scanner.local". */
  host: string
  /** Preferred address, as a secondary hint only. */
  address?: string
  /** eSCL base URL (normalized). */
  url: string
}

/** The part of `window.api` used for scanning. */
export interface ScanApi {
  /**
   * Looks for eSCL scanners on the local network (a few seconds). Calls made
   * while a search runs share it.
   */
  discoverScanners(): Promise<ScanResponse<ScannerListEntry[]>>
  getScannerCapabilities(deviceUrl: string): Promise<ScanResponse<ScannerCapabilities>>
  getScannerStatus(deviceUrl: string): Promise<ScanResponse<ScannerStatus>>
  /** Runs one scan job; progress arrives through `onScanProgress`. */
  startScan(deviceUrl: string, settings: ScanSettings): Promise<ScanResponse<ScanJobResult>>
  /** Cancels the running scan (the device job is deleted); no-op when idle. */
  cancelScan(): Promise<void>
  /** Returns an unsubscribe function. */
  onScanProgress(callback: (progress: ScanProgress) => void): () => void
  /** The folder used when none is chosen (the user's Documents folder). */
  getDefaultScanFolder(): Promise<string>
  /**
   * Native folder dialog for the save-to-folder target. Resolves the chosen
   * folder (main remembers it as allowed), or null when cancelled.
   */
  chooseScanFolder(current: string, title: string): Promise<ScanResponse<string | null>>
  /** File names that saving would write right now (existing files are skipped, nothing is written). */
  previewScanFiles(request: ScanFilePreviewRequest): Promise<ScanResponse<string[]>>
  /** Writes scanned files into a folder; never overwrites. */
  saveScanFiles(request: ScanSaveRequest): Promise<ScanResponse<ScanSaveResult>>
  /** Opens an allowed folder in the system file manager. */
  openScanFolder(folder: string): Promise<ScanResponse<true>>
}

/** Save to folder. `folder` '' = the default folder; `name` is the file name template after token expansion (may contain `{n}`). */
export interface ScanFilePreviewRequest {
  folder: string
  name: string
  format: ScanFileFormat
  count: number
}

export interface ScanSaveRequest {
  folder: string
  name: string
  format: ScanFileFormat
  /** One entry for PDF, one per page for JPEG / PNG. */
  files: Uint8Array[]
}

export interface ScanSaveResult {
  /** The folder actually written to (absolute). */
  folder: string
  /** Full paths of the files written, in page order. */
  paths: string[]
}

export const SCAN_IPC = {
  discover: 'scan:discover',
  capabilities: 'scan:capabilities',
  status: 'scan:status',
  start: 'scan:start',
  cancel: 'scan:cancel',
  progress: 'scan:progress',
  defaultFolder: 'scan:default-folder',
  chooseFolder: 'scan:choose-folder',
  previewFiles: 'scan:preview-files',
  saveFiles: 'scan:save-files',
  openFolder: 'scan:open-folder'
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

export const MAX_DEVICE_TEXT_LENGTH = 200
export const MAX_DEVICE_ID_LENGTH = 220

/** Device-supplied or remembered text: control characters removed, whitespace collapsed, capped. */
export function cleanDeviceText(input: unknown, max = MAX_DEVICE_TEXT_LENGTH): string {
  if (typeof input !== 'string') return ''
  // eslint-disable-next-line no-control-regex
  return input.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim()
}

/** Comparable form of a device UUID ("urn:uuid:", braces, dashes and case ignored). */
export function normalizeScannerUuid(uuid: string): string {
  return uuid.toLowerCase().replace(/^urn:uuid:/, '').replace(/[{}\s-]/g, '')
}

/**
 * Stable identity of a discovered scanner, kept in the settings: the UUID
 * when advertised (survives address and name changes), else the instance
 * name (unique on the link). Addresses are never part of it (DHCP).
 */
export function scannerIdentity(scanner: { uuid?: string; name: string }): string {
  const uuid = scanner.uuid ? normalizeScannerUuid(cleanDeviceText(scanner.uuid, 100)) : ''
  if (uuid) return `uuid:${uuid}`
  return `name:${cleanDeviceText(scanner.name, MAX_DEVICE_ID_LENGTH - 5).toLowerCase()}`
}

/** Is `value` a well-formed identity as produced by {@link scannerIdentity}? */
export function isScannerIdentity(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_DEVICE_ID_LENGTH &&
    /^(uuid|name):\S/.test(value) &&
    cleanDeviceText(value, MAX_DEVICE_ID_LENGTH) === value
  )
}

/**
 * Turns discovery results into renderer-safe entries: invalid URLs and
 * nameless entries are dropped, the first entry of an identity wins.
 */
export function toScannerListEntries(found: readonly DiscoveredScanner[]): ScannerListEntry[] {
  const out: ScannerListEntry[] = []
  const seen = new Set<string>()
  for (const d of found) {
    const url = normalizeDeviceUrl(d.url)
    const name = cleanDeviceText(d.name)
    if (!url || !name) continue
    const id = scannerIdentity({ name, ...(d.uuid ? { uuid: d.uuid } : {}) })
    if (!isScannerIdentity(id) || seen.has(id)) continue
    seen.add(id)
    const model = cleanDeviceText(d.model)
    const note = cleanDeviceText(d.note)
    const address = cleanDeviceText(d.addresses[0], 64)
    out.push({
      id,
      name,
      ...(model ? { model } : {}),
      ...(note ? { note } : {}),
      host: cleanDeviceText(d.host, 255),
      ...(address ? { address } : {}),
      url
    })
  }
  return out
}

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

/** The scan options of a profile or of the last scan ('' = leave it to the device). */
export interface ScanOptionValues {
  source: InputSourceKey
  /** eSCL color mode, e.g. RGB24. */
  colorMode: string
  resolution: number
  pageSize: ScanPageSizeChoice
  /** pwg:ContentType; '' = device default. */
  contentType: string
  /** scan:Intent; '' = device default. */
  intent: string
}

/** Destination settings: target, and for the folder target the format, folder and file name template. */
export interface ScanDestination {
  target: ScanTarget
  format: ScanFileFormat
  /** Absolute folder chosen through the folder dialog; '' = the default folder (Documents). */
  folder: string
  /** File name template with tokens ({date} {time} {n} {profile} {scanner}); '' = the default ("Scan"). */
  fileName: string
  /** PDF to folder: open the saved file in the app afterwards. */
  openAfter: boolean
}

/**
 * Blank page skipping: off, or how readily a page counts as blank
 * ('low' = only nearly empty pages, 'high' = also pages with a few stray marks).
 */
export const SCAN_BLANK_SKIP_LEVELS = ['off', 'low', 'normal', 'high'] as const
export type ScanBlankSkip = (typeof SCAN_BLANK_SKIP_LEVELS)[number]

/** Image cleanup of scanned JPEG pages in the renderer (all off by default: pages stay as the scanner sent them). */
export interface ScanCleanup {
  skipBlank: ScanBlankSkip
  /** Straighten slightly rotated document pages. */
  deskew: boolean
  /** Crop the page to its content (a receipt or card on the glass). */
  cropToContent: boolean
}

/**
 * What is on the glass: an ordinary document ('standard', the options above
 * apply), an ID-size card (front and back on one A4 page) or a passport /
 * booklet (each scan is one item, placed on A4 two per page or one per page).
 * The two document modes always scan the whole glass, without cleanup.
 */
export const SCAN_DOC_TYPES = ['standard', 'idCard', 'passport'] as const
export type ScanDocType = (typeof SCAN_DOC_TYPES)[number]
/** Passport / booklet: two items per A4 page, or one. */
export const SCAN_PASSPORT_LAYOUTS = ['two', 'one'] as const
export type ScanPassportLayout = (typeof SCAN_PASSPORT_LAYOUTS)[number]

/**
 * Fixed rotation of every page of a Standard job (the same for a given way
 * of loading landscape sheets): none, 90° left (counter-clockwise), 90°
 * right (clockwise, as seen by the reader) or 180°.
 */
export const SCAN_PAGE_ROTATIONS = ['none', 'left', 'right', 'half'] as const
export type ScanPageRotation = (typeof SCAN_PAGE_ROTATIONS)[number]

/** Clockwise degrees of a rotation choice: right = 90, half = 180, left = 270. */
export function scanRotationDegrees(rotation: ScanPageRotation): ScanQuarterTurn {
  return rotation === 'right' ? 90 : rotation === 'half' ? 180 : rotation === 'left' ? 270 : 0
}

/** Page options applied when the pages are written (Standard document type only). */
export interface ScanPageOptions {
  rotatePages: ScanPageRotation
}

/** Document type and its layout choice. */
export interface ScanLayoutOptions {
  docType: ScanDocType
  passportLayout: ScanPassportLayout
}

/** A scanner a profile is pinned to. */
export interface ScanProfileDevice {
  url: string
  /** Scanner identity ('' = address typed by hand). */
  id: string
  label: string
}

/** A named preset of the scan dialog. */
export interface ScanProfile extends ScanOptionValues, ScanDestination, ScanCleanup, ScanPageOptions, ScanLayoutOptions {
  /** Stable id, see {@link isScanProfileId}. */
  id: string
  name: string
  /** null = use the scanner selected in the dialog. */
  device: ScanProfileDevice | null
}

/** Scan dialog options remembered between sessions. */
export interface ScanPrefs extends ScanOptionValues, ScanDestination, ScanCleanup, ScanPageOptions, ScanLayoutOptions {
  /** Last device address ('' = none yet). */
  deviceUrl: string
  /**
   * Identity of the scanner picked from the discovered list (see
   * scannerIdentity); '' = the address was entered by hand (or saved by an
   * older version). When discovery reports this identity at a new address,
   * the new address is used.
   */
  deviceId: string
  /** Label of the picked scanner as last shown ('' for a manual address). */
  deviceLabel: string
  /** Saved profiles, in display order. */
  profiles: ScanProfile[]
  /** Profile selected last ('' = none). */
  profileId: string
  /** The built-in starting profiles were created once (deleting them all does not bring them back). */
  profilesSeeded: boolean
  /**
   * Which set of built-in profiles was offered last (see SCAN_PROFILE_SEED_VERSION).
   * 0 = an older version (or none yet): with `profilesSeeded` true only the
   * built-ins added since are created, once.
   */
  profilesSeedVersion: number
}

/** Current set of built-in profiles: 1 = documents / photo, 2 = + ID card and passport. */
export const SCAN_PROFILE_SEED_VERSION = 2

export const MAX_SCAN_PROFILES = 50
export const MAX_SCAN_PROFILE_NAME_LENGTH = 60
export const MAX_SCAN_TEMPLATE_LENGTH = 200
export const MAX_SCAN_FOLDER_LENGTH = 1024

/** Default file name template: the plain word "Scan" (never translated). */
export const DEFAULT_SCAN_FILE_NAME = 'Scan'

export const DEFAULT_SCAN_PREFS: Readonly<ScanPrefs> = Object.freeze({
  deviceUrl: '',
  deviceId: '',
  deviceLabel: '',
  source: 'platen',
  colorMode: 'RGB24',
  resolution: 300,
  pageSize: 'A4',
  contentType: '',
  intent: '',
  target: 'new',
  format: 'pdf',
  folder: '',
  fileName: '',
  openAfter: false,
  skipBlank: 'off',
  deskew: false,
  cropToContent: false,
  rotatePages: 'none',
  docType: 'standard',
  passportLayout: 'two',
  profiles: Object.freeze([]) as unknown as ScanProfile[],
  profileId: '',
  profilesSeeded: false,
  profilesSeedVersion: 0
})

const PROFILE_ID_RE = /^[A-Za-z0-9_-]{1,40}$/

export function isScanProfileId(value: unknown): value is string {
  return typeof value === 'string' && PROFILE_ID_RE.test(value)
}

/** Profile name: plain text, one line, capped; '' when unusable. */
export function cleanProfileName(input: unknown): string {
  return cleanDeviceText(input, MAX_SCAN_PROFILE_NAME_LENGTH)
}

/** A folder path from settings: one line, no control characters, capped (main validates it again before writing). */
function cleanFolder(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > MAX_SCAN_FOLDER_LENGTH) return null
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(input)) return null
  return input.trim()
}

/** A file name template: one line, no control characters, capped. */
export function cleanScanTemplate(input: unknown): string | null {
  if (typeof input !== 'string') return null
  return cleanDeviceText(input, MAX_SCAN_TEMPLATE_LENGTH)
}

/** Valid scan option fields of `src` (shared by prefs and profiles). */
function sanitizeOptionFields(src: Record<string, unknown>): Partial<ScanOptionValues & ScanDestination & ScanCleanup & ScanPageOptions & ScanLayoutOptions> {
  const out: Partial<ScanOptionValues & ScanDestination & ScanCleanup & ScanPageOptions & ScanLayoutOptions> = {}
  if (oneOf(SCAN_SOURCES, src.source)) out.source = src.source
  if (typeof src.colorMode === 'string' && TOKEN_RE.test(src.colorMode)) out.colorMode = src.colorMode
  if (Number.isInteger(src.resolution) && (src.resolution as number) >= 1 && (src.resolution as number) <= 19200) out.resolution = src.resolution as number
  if (oneOf(SCAN_PAGE_SIZES, src.pageSize)) out.pageSize = src.pageSize
  for (const key of ['contentType', 'intent'] as const) {
    const v = src[key]
    if (v === '' || (typeof v === 'string' && TOKEN_RE.test(v))) out[key] = v
  }
  if (oneOf(SCAN_TARGETS, src.target)) out.target = src.target
  if (oneOf(SCAN_FILE_FORMATS, src.format)) out.format = src.format
  const folder = cleanFolder(src.folder)
  if (folder !== null) out.folder = folder
  const fileName = cleanScanTemplate(src.fileName)
  if (fileName !== null) out.fileName = fileName
  if (typeof src.openAfter === 'boolean') out.openAfter = src.openAfter
  if (oneOf(SCAN_BLANK_SKIP_LEVELS, src.skipBlank)) out.skipBlank = src.skipBlank
  if (typeof src.deskew === 'boolean') out.deskew = src.deskew
  if (typeof src.cropToContent === 'boolean') out.cropToContent = src.cropToContent
  if (oneOf(SCAN_PAGE_ROTATIONS, src.rotatePages)) out.rotatePages = src.rotatePages
  if (oneOf(SCAN_DOC_TYPES, src.docType)) out.docType = src.docType
  if (oneOf(SCAN_PASSPORT_LAYOUTS, src.passportLayout)) out.passportLayout = src.passportLayout
  return out
}

function sanitizeProfileDevice(input: unknown): ScanProfileDevice | null {
  if (!input || typeof input !== 'object') return null
  const d = input as Record<string, unknown>
  const url = normalizeDeviceUrl(d.url)
  if (!url) return null
  const id = d.id === '' || isScannerIdentity(d.id) ? (d.id as string) : ''
  return { url, id, label: cleanDeviceText(d.label) }
}

/**
 * One stored profile, or null when it has no valid id or name. Missing or
 * invalid option values fall back to the defaults; unknown fields are dropped.
 */
export function sanitizeScanProfile(input: unknown): ScanProfile | null {
  if (!input || typeof input !== 'object') return null
  const src = input as Record<string, unknown>
  if (!isScanProfileId(src.id)) return null
  const name = cleanProfileName(src.name)
  if (!name) return null
  const d = DEFAULT_SCAN_PREFS
  return {
    id: src.id,
    name,
    source: d.source,
    colorMode: d.colorMode,
    resolution: d.resolution,
    pageSize: d.pageSize,
    contentType: d.contentType,
    intent: d.intent,
    target: d.target,
    format: d.format,
    folder: d.folder,
    fileName: d.fileName,
    openAfter: d.openAfter,
    skipBlank: d.skipBlank,
    deskew: d.deskew,
    cropToContent: d.cropToContent,
    rotatePages: d.rotatePages,
    docType: d.docType,
    passportLayout: d.passportLayout,
    ...sanitizeOptionFields(src),
    device: sanitizeProfileDevice(src.device)
  }
}

/** Valid profiles of a stored list: duplicates (by id) and the excess beyond the limit are dropped. */
export function sanitizeScanProfiles(input: unknown): ScanProfile[] {
  if (!Array.isArray(input)) return []
  const out: ScanProfile[] = []
  const seen = new Set<string>()
  for (const item of input) {
    if (out.length >= MAX_SCAN_PROFILES) break
    const p = sanitizeScanProfile(item)
    if (!p || seen.has(p.id)) continue
    seen.add(p.id)
    out.push(p)
  }
  return out
}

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
  if (src.deviceId === '' || isScannerIdentity(src.deviceId)) out.deviceId = src.deviceId as string
  if (typeof src.deviceLabel === 'string') out.deviceLabel = cleanDeviceText(src.deviceLabel)
  Object.assign(out, sanitizeOptionFields(src))
  if (Array.isArray(src.profiles)) out.profiles = sanitizeScanProfiles(src.profiles)
  if (src.profileId === '' || isScanProfileId(src.profileId)) out.profileId = src.profileId as string
  if (typeof src.profilesSeeded === 'boolean') out.profilesSeeded = src.profilesSeeded
  if (Number.isInteger(src.profilesSeedVersion) && (src.profilesSeedVersion as number) >= 0 && (src.profilesSeedVersion as number) <= 1000) {
    out.profilesSeedVersion = src.profilesSeedVersion as number
  }
  return out
}

// ---- File names for the save-to-folder target ------------------------------------------
// Shared by main (which enforces them when writing) and the renderer (preview).

/** Counter token: numbers per-page files and avoids collisions. */
export const SCAN_COUNTER_TOKEN = '{n}'
/** Longest file name main writes, without counter digits, collision suffix and extension. */
export const MAX_SCAN_FILE_NAME_LENGTH = 150
/** Used when a name sanitizes to nothing. */
export const FALLBACK_SCAN_FILE_NAME = 'Scan'

const RESERVED_WINDOWS_NAME = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])$/i

/**
 * Cleans a file name (template) for every file system: control characters
 * and `< > : " / \ | ? *` become `_`, whitespace is collapsed, the length is
 * capped (never splitting a `{n}` token). `{n}` tokens survive.
 */
export function cleanScanFileName(input: unknown): string {
  if (typeof input !== 'string') return ''
  // eslint-disable-next-line no-control-regex
  let s = input.replace(/[\t\n\v\f\r]/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029<>:"/\\|?*]/g, '_').replace(/\s+/g, ' ').trim()
  const chars = Array.from(s)
  if (chars.length > MAX_SCAN_FILE_NAME_LENGTH) {
    s = chars.slice(0, MAX_SCAN_FILE_NAME_LENGTH).join('')
    // Do not leave a cut-off "{" or "{n" at the end.
    s = s.replace(/\{n?$/, '')
  }
  return s
}

/**
 * Last step for one concrete name (counter already substituted): no leading
 * dots, no trailing dots or spaces, reserved Windows device names (CON, NUL,
 * COM1 … also with an extension like "nul.txt") get a leading underscore,
 * empty becomes "Scan".
 */
export function finalizeScanFileName(name: string): string {
  let s = name.trim().replace(/^[.\s]+/, '').replace(/[.\s]+$/, '')
  if (!s) return FALLBACK_SCAN_FILE_NAME
  const stem = (s.split('.')[0] ?? '').trim()
  if (RESERVED_WINDOWS_NAME.test(stem)) s = `_${s}`
  return s
}

/** How the files of one save are named. */
export interface ScanNamePlan {
  /** Cleaned template; contains `{n}` when `counter` is true. */
  template: string
  /**
   * true: `{n}` is a counter from 1, numbers already taken are skipped
   * (always for per-page formats). false: one file; a taken name gets " (2)", " (3)" …
   */
  counter: boolean
  extension: string
}

export function scanNamePlan(name: string, format: ScanFileFormat): ScanNamePlan {
  let template = cleanScanFileName(name)
  if (!template) template = FALLBACK_SCAN_FILE_NAME
  // Per-page files are always numbered: "Scan 1.jpg", "Scan 2.jpg", and a later run continues.
  if (format !== 'pdf' && !template.includes(SCAN_COUNTER_TOKEN)) template = `${template} ${SCAN_COUNTER_TOKEN}`
  return { template, counter: template.includes(SCAN_COUNTER_TOKEN), extension: SCAN_FILE_EXTENSIONS[format] }
}

/**
 * Candidate file name (with extension) number `attempt` (1-based) of a plan:
 * the counter value for counter plans, else the collision suffix (1 = none).
 */
export function scanNameCandidate(plan: ScanNamePlan, attempt: number): string {
  if (plan.counter) return finalizeScanFileName(plan.template.split(SCAN_COUNTER_TOKEN).join(String(attempt))) + plan.extension
  const base = finalizeScanFileName(plan.template)
  return (attempt <= 1 ? base : `${base} (${attempt})`) + plan.extension
}

/**
 * Picks `count` names in order: each takes the next candidate for which
 * `take` returns true (counter plans continue from the last number used).
 * `take` may create the file (main) or only check that it is free (preview).
 */
export async function allocateScanNames(
  plan: ScanNamePlan,
  count: number,
  take: (fileName: string) => Promise<boolean>,
  maxAttempts = 100000
): Promise<string[] | null> {
  const out: string[] = []
  let attempt = 1
  for (let i = 0; i < count; i++) {
    if (!plan.counter) attempt = 1
    let done = false
    for (; attempt <= maxAttempts; attempt++) {
      const name = scanNameCandidate(plan, attempt)
      if (await take(name)) {
        out.push(name)
        attempt++
        done = true
        break
      }
    }
    if (!done) return null
  }
  return out
}
