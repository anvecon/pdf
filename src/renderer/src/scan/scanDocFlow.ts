/**
 * ID card and passport scans in the dialog (pure, unit tested): what the
 * dialog asks for next, when the layout review opens, item labels and
 * warnings, quarter turns, and the note for pages scaled down to fit.
 */
import type { ScanDocType } from '../../../shared/scan'
import type { ObjectDetection } from './scanObject'
import { layoutPages, type LayoutItem, type LayoutMode, type LayoutPage } from './scanLayout'
import type { ScanChoice } from './options'

export type QuarterTurn = 0 | 90 | 180 | 270

/** What the dialog knows about one extracted item (the image itself lives in the canvas layer). */
export interface DocItemInfo {
  /** Upright copy in pixels, before the user's turns. */
  width: number
  height: number
  dpi: number
  /** The user's turn, clockwise. */
  rotation: QuarterTurn
  detection: Pick<ObjectDetection, 'reliable' | 'empty' | 'touchesEdge' | 'method' | 'confidence'>
}

/** Resolutions offered in the document modes: full-glass rasters above 600 dpi are too large to compose. */
export const DOC_MAX_DPI = 600
const DOC_DEFAULT_DPI = 300

/** The options actually sent for a document-mode scan: the glass, its whole area. */
export function docScanChoice(choice: ScanChoice): ScanChoice {
  return { ...choice, source: 'platen', pageSize: 'full' }
}

/** Resolutions to offer in a document mode (falls back to the full list when none is ≤ 600). */
export function docResolutions(all: readonly number[]): number[] {
  const ok = all.filter((r) => r <= DOC_MAX_DPI)
  return ok.length ? ok : [...all]
}

/**
 * Resolution when switching into a document mode: kept when it is a sensible
 * one (150–600 dpi and offered), otherwise the offered value nearest 300 dpi.
 */
export function docResolution(offered: readonly number[], current: number): number {
  const list = docResolutions(offered)
  if (current >= 150 && current <= DOC_MAX_DPI && list.includes(current)) return current
  let best = list[0] ?? DOC_DEFAULT_DPI
  for (const r of list) if (Math.abs(r - DOC_DEFAULT_DPI) < Math.abs(best - DOC_DEFAULT_DPI)) best = r
  return best
}

/** The item's pixel size after the user's turn. */
export function turnedSize(item: Pick<DocItemInfo, 'width' | 'height' | 'rotation'>): { width: number; height: number } {
  return item.rotation % 180 === 0 ? { width: item.width, height: item.height } : { width: item.height, height: item.width }
}

export function layoutItemsOf(items: readonly DocItemInfo[]): LayoutItem[] {
  return items.map((it) => ({ ...turnedSize(it), dpi: it.dpi }))
}

export function docLayout(items: readonly DocItemInfo[], mode: LayoutMode): LayoutPage[] {
  return layoutPages(layoutItemsOf(items), mode)
}

export function turn(rotation: QuarterTurn, direction: 1 | -1): QuarterTurn {
  return ((((rotation + direction * 90) % 360) + 360) % 360) as QuarterTurn
}

/** What the dialog asks for, given the items scanned so far. */
export type DocPrompt =
  /** ID card: put the card on the glass and scan side 1. */
  | 'idSide1'
  /** ID card: side 1 is in; turn the card over and scan side 2. */
  | 'idSide2'
  /** ID card: complete cards are in; scan another card or finish. */
  | 'idMore'
  /** Passport: place the first page. */
  | 'passportFirst'
  /** Passport: items are in; scan another page or finish. */
  | 'passportMore'

export function docPrompt(docType: Exclude<ScanDocType, 'standard'>, count: number): DocPrompt {
  if (docType === 'idCard') return count === 0 ? 'idSide1' : count % 2 === 1 ? 'idSide2' : 'idMore'
  return count === 0 ? 'passportFirst' : 'passportMore'
}

/** After a scan: an ID card whose second side just came in goes straight to the review. */
export function reviewAfterScan(docType: Exclude<ScanDocType, 'standard'>, count: number): boolean {
  return docType === 'idCard' && count > 0 && count % 2 === 0
}

export type ItemLabel = { key: 'scanItemCardSide'; card: number; side: number } | { key: 'scanItemPassport'; page: number }

export function itemLabel(docType: Exclude<ScanDocType, 'standard'>, index: number): ItemLabel {
  if (docType === 'idCard') return { key: 'scanItemCardSide', card: Math.floor(index / 2) + 1, side: (index % 2) + 1 }
  return { key: 'scanItemPassport', page: index + 1 }
}

export type ItemWarning = 'scanItemEmpty' | 'scanItemEdge' | 'scanItemUnreliable'

/** The warning shown on an item, or null when its outline was found clearly. */
export function itemWarning(d: DocItemInfo['detection']): ItemWarning | null {
  if (d.empty) return 'scanItemEmpty'
  if (d.touchesEdge) return 'scanItemEdge'
  if (!d.reliable) return 'scanItemUnreliable'
  return null
}

/** 1-based numbers of the pages with an item scaled down to fit. */
export function reducedPages(pages: readonly LayoutPage[]): number[] {
  return pages.flatMap((p, i) => (p.reduced ? [i + 1] : []))
}
