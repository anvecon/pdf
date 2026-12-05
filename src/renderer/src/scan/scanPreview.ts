/**
 * Preview in the scan dialog (pure, unit tested): when a preview is possible,
 * the request for a fast low-resolution scan of the whole glass, and the
 * preview state (shown until the next real scan, gone when the scanner
 * changes). After a real scan the pane shows the scanned pages instead
 * (scanPane.ts), so a preview frame on screen always shows the glass as it
 * was after the last scan.
 *
 * The preview image is held only in memory by the dialog (`image` is opaque
 * here: an object URL); it is never written to disk and never becomes a
 * scanned page. `releasedImage` tells the dialog which image to free after a
 * state change.
 */
import type { ScannerCapabilities } from '../../../core/scan/types'
import type { ScanJobResult, ScannedPageData } from '../../../shared/scan'
import { sourceOptions, type ScanChoice } from './options'
import type { ObjectDetection } from './scanObject'

/** Preview resolutions: the lowest offered at or above this ... */
export const PREVIEW_MIN_DPI = 75

export type PreviewAvailability =
  | 'ok'
  /** The feeder is selected: a preview would pull the sheets through. */
  | 'feeder'
  /** The device has no glass. */
  | 'noGlass'
  /** The glass cannot send JPEG images. */
  | 'noFormat'

/** Can a preview be taken with `source` (the source the next scan uses)? */
export function previewAvailability(caps: ScannerCapabilities, source: string): PreviewAvailability {
  const glass = caps.sources.platen
  if (!glass) return 'noGlass'
  if (source !== 'platen') return 'feeder'
  if (glass.documentFormats.length && !glass.documentFormats.includes('image/jpeg')) return 'noFormat'
  return 'ok'
}

/**
 * Preview resolution: the lowest offered at or above 75 dpi (so 75 or 100 on
 * most devices); when every offered value is lower, the highest of them.
 */
export function previewResolution(offered: readonly number[]): number {
  const list = [...offered].sort((a, b) => a - b)
  return list.find((r) => r >= PREVIEW_MIN_DPI) ?? list[list.length - 1] ?? PREVIEW_MIN_DPI
}

/** The choice for a preview: glass, whole area, colour, low resolution, the Preview intent when listed. */
export function previewChoice(caps: ScannerCapabilities): ScanChoice | null {
  const opts = sourceOptions(caps, 'platen')
  if (!opts) return null
  const colorMode = ['RGB24', 'Grayscale8'].find((c) => opts.colorModes.includes(c)) ?? opts.colorModes[0] ?? 'RGB24'
  return {
    source: 'platen',
    colorMode,
    resolution: previewResolution(opts.resolutions),
    pageSize: 'full',
    contentType: '',
    intent: opts.intents.includes('Preview') ? 'Preview' : ''
  }
}

/**
 * Where the pages of a finished job go. Scanned pages are added to the
 * pending pages; a preview never is: the pending list comes back unchanged
 * (the same array) and the first JPEG page is the preview.
 */
export function acceptScanResult(
  purpose: 'pages' | 'preview',
  pending: ScannedPageData[],
  result: ScanJobResult
): { pending: ScannedPageData[]; preview: ScannedPageData | null } {
  if (purpose === 'pages') return { pending: [...pending, ...result.pages], preview: null }
  return { pending, preview: result.pages.find((p) => p.contentType.toLowerCase().startsWith('image/jpeg')) ?? null }
}

/** What the dialog keeps of a detection for the overlay and the suggestion. */
export type PreviewDetection = Pick<ObjectDetection, 'method' | 'reliable' | 'empty' | 'touchesEdge' | 'mm' | 'rect' | 'confidence'>

export interface PreviewFrame<I> {
  /** Opaque in-memory image (the dialog uses an object URL). */
  image: I
  /** Image size in pixels (the glass aspect ratio). */
  width: number
  height: number
  dpi: number
  detection: PreviewDetection
  /** Device the preview was taken on. */
  deviceUrl: string
  /** Time from the request to the shown result (ms). */
  ms: number
}

export interface PreviewState<I> {
  running: boolean
  frame: PreviewFrame<I> | null
}

export type PreviewEvent<I> =
  | { type: 'start' }
  | { type: 'done'; frame: PreviewFrame<I> }
  | { type: 'cancelled' }
  | { type: 'failed' }
  /** A real scan finished successfully: the glass may hold something else now, the frame goes. */
  | { type: 'scanned' }
  /** The connected scanner is now `deviceUrl` (null = none). */
  | { type: 'device'; deviceUrl: string | null }
  /** The dialog closes. */
  | { type: 'closed' }

export const EMPTY_PREVIEW: PreviewState<never> = Object.freeze({ running: false, frame: null })

export function previewReducer<I>(state: PreviewState<I>, event: PreviewEvent<I>): PreviewState<I> {
  switch (event.type) {
    case 'start':
      // The previous frame stays visible until the new one arrives.
      return { ...state, running: true }
    case 'done':
      return { running: false, frame: event.frame }
    case 'cancelled':
    case 'failed':
      return { ...state, running: false }
    case 'scanned':
      return state.frame ? { ...state, frame: null } : state
    case 'device':
      return state.frame && state.frame.deviceUrl !== event.deviceUrl ? { ...state, frame: null } : state
    case 'closed':
      return { running: false, frame: null }
  }
}

/** The image to free after `prev` became `next` (replaced or dropped), or null. */
export function releasedImage<I>(prev: PreviewState<I>, next: PreviewState<I>): I | null {
  return prev.frame && prev.frame.image !== next.frame?.image ? prev.frame.image : null
}

/** The frame a suggestion may come from: taken after the last scan and not being replaced. */
export function freshFrame<I>(state: PreviewState<I>): PreviewFrame<I> | null {
  return state.frame && !state.running ? state.frame : null
}
