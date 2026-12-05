/**
 * Document-type suggestion from the size of the item on the glass (pure,
 * unit tested). Only the physical size of the detected outline is used: no
 * content is read, no OCR. Orientation does not matter (long × short side).
 *
 * Classes (long × short side, mm; detection error is about 1–1.5 mm):
 *  - card: 80–105 × 50–75. ID-1 is 85.6 × 54; laminated residence and work
 *    permit cards are larger (one measured about 94 × 67 with its pouch).
 *  - passport page: 115–140 × 80–100 (ID-3 page 125 × 88, a closed booklet).
 *  - open passport: 160–190 × 112–135 (two ID-3 pages, about 176 × 125).
 *  - sheet: short side ≥ 140 or long side ≥ 200 (A5, A4, Letter and larger).
 *    A sheet usually lies against the glass corner and touches the edge, and
 *    its outline is often unreliable (white paper on a white lid): the size
 *    found is then a lower bound, which is still enough to rule out a card
 *    or a passport, so a sheet does not need a reliable outline.
 * Card and passport need a reliable outline that does not touch the glass
 * edge. Everything else is 'other' (a reliable outline of another size, such
 * as a 58 × 40 label), 'unreliable' (no trustworthy outline) or 'none'
 * (nothing on the glass); none of these gives a suggestion.
 */
import type { ScanDocType } from '../../../shared/scan'
import type { ObjectDetection } from './scanObject'

export type ObjectKind = 'card' | 'passportPage' | 'passportSpread' | 'sheet' | 'other' | 'unreliable' | 'none'

/** Size ranges of the classes (mm, inclusive). */
export const SIZE_CLASSES = Object.freeze({
  card: { long: [80, 105], short: [50, 75] },
  passportPage: { long: [115, 140], short: [80, 100] },
  passportSpread: { long: [160, 190], short: [112, 135] }
} as const)
/** A sheet: the short side at least this long ... */
export const SHEET_MIN_SHORT_MM = 140
/** ... or the long side at least this long. */
export const SHEET_MIN_LONG_MM = 200

/** What classification needs from a detection. */
export type ClassifiableDetection = Pick<ObjectDetection, 'method' | 'reliable' | 'empty' | 'touchesEdge' | 'mm'>

export interface ObjectClass {
  kind: ObjectKind
  /** Measured sides (mm, rounded to whole millimetres); 0 when nothing was found. */
  longMm: number
  shortMm: number
}

const within = (v: number, [lo, hi]: readonly [number, number]): boolean => v >= lo && v <= hi

export function classifyObject(det: ClassifiableDetection): ObjectClass {
  if (det.empty || det.method === 'none') return { kind: 'none', longMm: 0, shortMm: 0 }
  const long = Math.max(det.mm.width, det.mm.height)
  const short = Math.min(det.mm.width, det.mm.height)
  const size = { longMm: Math.round(long), shortMm: Math.round(short) }
  if (short >= SHEET_MIN_SHORT_MM || long >= SHEET_MIN_LONG_MM) return { kind: 'sheet', ...size }
  if (!det.reliable || det.touchesEdge || det.method !== 'outline') return { kind: 'unreliable', ...size }
  for (const kind of ['card', 'passportPage', 'passportSpread'] as const) {
    const c = SIZE_CLASSES[kind]
    if (within(long, c.long) && within(short, c.short)) return { kind, ...size }
  }
  return { kind: 'other', ...size }
}

/** The document type that fits a class, or null when the class says nothing. */
export function docTypeOfKind(kind: ObjectKind): ScanDocType | null {
  switch (kind) {
    case 'card':
      return 'idCard'
    case 'passportPage':
    case 'passportSpread':
      return 'passport'
    case 'sheet':
      return 'standard'
    default:
      return null
  }
}

export type SuggestedKind = Extract<ObjectKind, 'card' | 'passportPage' | 'passportSpread' | 'sheet'>

export interface DocSuggestion {
  kind: SuggestedKind
  docType: ScanDocType
  longMm: number
  shortMm: number
}

/**
 * The type to suggest instead of `current`, or null when the item fits the
 * current type already or nothing can be said. Never applied automatically.
 */
export function suggestDocType(cls: ObjectClass, current: ScanDocType): DocSuggestion | null {
  const docType = docTypeOfKind(cls.kind)
  if (!docType || docType === current) return null
  return { kind: cls.kind as SuggestedKind, docType, longMm: cls.longMm, shortMm: cls.shortMm }
}

/** The scan whose first item may be checked: a Standard glass job with no fresh preview of the item. */
export interface FirstItemContext {
  docType: ScanDocType
  source: string
  /** Pages already pending before this scan. */
  pendingBefore: number
  /** A preview of the item was looked at (a fresh preview existed when the scan started). */
  hadFreshPreview: boolean
}

export function shouldCheckFirstItem(ctx: FirstItemContext): boolean {
  return ctx.docType === 'standard' && ctx.source === 'platen' && ctx.pendingBefore === 0 && !ctx.hadFreshPreview
}

/** After the first item of a Standard glass job: suggest ID card or passport (never Standard: it is the current type). */
export function firstItemSuggestion(ctx: FirstItemContext, cls: ObjectClass): DocSuggestion | null {
  if (!shouldCheckFirstItem(ctx)) return null
  const s = suggestDocType(cls, ctx.docType)
  return s && s.docType !== 'standard' ? s : null
}
