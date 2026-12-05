/**
 * Pure logic of the scan dialog (framework-free, unit tested): which choices
 * a device offers per input source, how a choice is kept valid when the
 * source changes, and the `ScanSettings` sent to the main process.
 */
import { mmToEscl, supportedResolutions } from '../../../core/scan/request'
import { PAGE_SIZES_MM, type InputSourceCaps, type InputSourceKey, type ScannerCapabilities, type ScanSettings } from '../../../core/scan/types'
import { SCAN_PAGE_SIZES, SCAN_SOURCES, type ScanPageSizeChoice, type ScanPrefs, type ScanTarget } from '../../../shared/scan'

/** What the user picks in the dialog ('' = leave it to the device). */
export type ScanChoice = Pick<ScanPrefs, 'source' | 'colorMode' | 'resolution' | 'pageSize' | 'contentType' | 'intent'>

/** Everything selectable for one input source. Empty lists mean "not reported": the control is hidden. */
export interface SourceOptions {
  colorModes: string[]
  resolutions: number[]
  pageSizes: ScanPageSizeChoice[]
  contentTypes: string[]
  intents: string[]
}

/** Page formats the dialog can turn into a PDF page. */
const PREFERRED_FORMATS = ['image/jpeg', 'application/pdf'] as const

/** Resolutions offered when a device reports none (it then accepts any). */
const FALLBACK_RESOLUTIONS = [75, 150, 200, 300, 600]

/** A page size may exceed the scan area by this much (~1 mm); the request is clamped to the area. */
const SIZE_TOLERANCE = 12

/** Input sources the device reports, in display order. */
export function availableSources(caps: ScannerCapabilities): InputSourceKey[] {
  return SCAN_SOURCES.filter((key) => caps.sources[key] !== undefined)
}

/** Can the source produce pages the app can use (JPEG or PDF, or formats not reported)? */
export function usableFormat(src: InputSourceCaps): string | undefined {
  if (!src.documentFormats.length) return undefined
  return PREFERRED_FORMATS.find((f) => src.documentFormats.includes(f))
}

export function pageSizeFits(src: InputSourceCaps, size: ScanPageSizeChoice): boolean {
  if (size === 'full') return true
  const { width, height } = PAGE_SIZES_MM[size]
  const w = mmToEscl(width)
  const h = mmToEscl(height)
  const maxW = src.maxWidth > 0 ? src.maxWidth + SIZE_TOLERANCE : Infinity
  const maxH = src.maxHeight > 0 ? src.maxHeight + SIZE_TOLERANCE : Infinity
  return w <= maxW && h <= maxH && w >= src.minWidth && h >= src.minHeight
}

const unique = <T>(list: readonly T[]): T[] => [...new Set(list)]

/**
 * Color modes the dialog does not offer. Pages are requested as JPEG, and
 * devices that list 1-bit black and white refuse it in that format (they
 * only deliver it as raw data). Kept when it is the only mode a source has.
 */
const HIDDEN_COLOR_MODES: readonly string[] = ['BlackAndWhite1']

function offeredColorModes(modes: readonly string[]): string[] {
  const all = unique(modes)
  const shown = all.filter((m) => !HIDDEN_COLOR_MODES.includes(m))
  return shown.length ? shown : all
}

/** Selectable values for `source`; null if the device does not have it. */
export function sourceOptions(caps: ScannerCapabilities, source: InputSourceKey): SourceOptions | null {
  const src = caps.sources[source]
  if (!src) return null
  const resolutions = supportedResolutions(src)
  return {
    colorModes: offeredColorModes(src.colorModes),
    resolutions: resolutions.length || src.discreteResolutions.length || src.resolutionRanges.length ? resolutions : FALLBACK_RESOLUTIONS,
    pageSizes: SCAN_PAGE_SIZES.filter((size) => pageSizeFits(src, size)),
    contentTypes: unique(src.contentTypes),
    intents: unique(src.intents)
  }
}

/** Fallback order when the previous source is gone. */
const SOURCE_FALLBACK: Record<InputSourceKey, InputSourceKey[]> = {
  platen: ['platen', 'adfSimplex', 'adfDuplex'],
  adfSimplex: ['adfSimplex', 'adfDuplex', 'platen'],
  adfDuplex: ['adfDuplex', 'adfSimplex', 'platen']
}

const COLOR_FALLBACK = ['RGB24', 'Grayscale8', 'BlackAndWhite1']
const PAGE_SIZE_FALLBACK: ScanPageSizeChoice[] = ['A4', 'Letter', 'A5', 'full']

function nearest(list: readonly number[], want: number): number {
  let best = list[0] as number
  for (const v of list) {
    const d = Math.abs(v - want)
    const bd = Math.abs(best - want)
    // On a tie prefer the higher resolution (no quality loss).
    if (d < bd || (d === bd && v > best)) best = v
  }
  return best
}

/**
 * Makes `want` valid for the device: keeps every value that the (possibly
 * new) source still offers, otherwise falls back to a sensible one: a related
 * source, color → grayscale → black and white, the nearest resolution, A4 →
 * Letter → A5 → full area, device default for content type and intent.
 * Returns null when the device has no input source at all.
 */
export function reconcileChoice(caps: ScannerCapabilities, want: ScanChoice): ScanChoice | null {
  const source = SOURCE_FALLBACK[want.source].find((key) => caps.sources[key] !== undefined)
  if (!source) return null
  const opts = sourceOptions(caps, source) as SourceOptions

  let colorMode = want.colorMode
  if (opts.colorModes.length && !opts.colorModes.includes(colorMode)) {
    colorMode = COLOR_FALLBACK.find((c) => opts.colorModes.includes(c)) ?? (opts.colorModes[0] as string)
  }
  const resolution = opts.resolutions.includes(want.resolution) ? want.resolution : nearest(opts.resolutions, want.resolution)
  const pageSize = opts.pageSizes.includes(want.pageSize)
    ? want.pageSize
    : (PAGE_SIZE_FALLBACK.find((s) => opts.pageSizes.includes(s)) as ScanPageSizeChoice)
  const contentType = want.contentType && opts.contentTypes.includes(want.contentType) ? want.contentType : ''
  const intent = want.intent && opts.intents.includes(want.intent) ? want.intent : ''
  return { source, colorMode, resolution, pageSize, contentType, intent }
}

/** The request for the main process. The choice must be reconciled first. */
export function toScanSettings(caps: ScannerCapabilities, choice: ScanChoice): ScanSettings {
  const src = caps.sources[choice.source]
  const format = src ? usableFormat(src) : undefined
  return {
    source: choice.source === 'platen' ? 'platen' : 'adf',
    ...(choice.source === 'platen' ? {} : { duplex: choice.source === 'adfDuplex' }),
    colorMode: choice.colorMode,
    resolution: choice.resolution,
    ...(choice.pageSize === 'full' ? {} : { region: { pageSize: choice.pageSize } }),
    ...(choice.contentType ? { contentType: choice.contentType } : {}),
    ...(choice.intent ? { intent: choice.intent } : {}),
    ...(format ? { documentFormat: format } : {})
  }
}

/** Is scanning from this source possible at all (a page format the app can use)? */
export function canScanFrom(caps: ScannerCapabilities, source: InputSourceKey): boolean {
  const src = caps.sources[source]
  return !!src && (!src.documentFormats.length || usableFormat(src) !== undefined)
}

/** Targets offered: a new document always; append / insert only with an open document. */
export function availableTargets(hasDocument: boolean): ScanTarget[] {
  return hasDocument ? ['new', 'append', 'insert'] : ['new']
}

export function resolveTarget(want: ScanTarget, hasDocument: boolean): ScanTarget {
  return availableTargets(hasDocument).includes(want) ? want : 'new'
}

/** 0-based insert position of scanned pages for `target` (null for a new document). */
export function insertIndex(target: ScanTarget, pageCount: number, currentPage: number): number | null {
  if (target === 'append') return pageCount
  if (target === 'insert') return Math.min(Math.max(currentPage, 0) + 1, pageCount)
  return null
}

/** Default file name of a new scanned document, e.g. "Scan 2026-12-05 14-30.pdf" (prefix translated by the caller). */
export function scanFileName(prefix: string, date: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${prefix} ${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}-${p(date.getMinutes())}.pdf`
}
