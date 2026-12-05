/**
 * Placing scanned items on A4 pages at real size (pure, unit tested).
 *
 * Items (an upright card side, a passport spread) keep their physical size:
 * pixels are not resampled, only positioned. A page is composed at the
 * resolution of its items; its pixel size is A4 rounded to whole pixels, and
 * the page's horizontal / vertical dpi are set so that the PDF page is
 * exactly 210 × 297 mm.
 *
 *  - ID card: items in pairs (front, back), one pair per page: front at
 *    the top margin, back below it after the gap.
 *  - Passport, two per page: pairs in scan order, the first at the top
 *    margin, the second below it after the gap.
 *  - Passport, one per page: one item per page at the top margin.
 * Items are centred horizontally and top-aligned (not centred vertically).
 * An odd last item sits alone at the top margin.
 *
 * The usable area is the page below the top margin, above an equal bottom
 * margin, between the side margins. A pair is stacked at real size when it
 * fits that area (an item turned by 90° when only that fits); otherwise each
 * item gets half of the area.
 * An item that does not fit its space at real size is turned by 90° when
 * it fits that way; otherwise it is scaled down to fit and the page is
 * marked as reduced.
 */
import type { ScanDocType, ScanPassportLayout } from '../../../shared/scan'

export const A4_MM = Object.freeze({ width: 210, height: 297 })
/** Free border left and right (mm). */
export const LAYOUT_MARGIN_MM = 10
/** Items start this far from the top of the page; the same margin is kept at the bottom before items are reduced (mm). */
export const LAYOUT_TOP_MARGIN_MM = 20
/** Gap between the front and back of an ID card (mm). */
export const ID_CARD_GAP_MM = 15
/** Gap between two passport items on one page (mm); two open spreads of 125 mm fit at real size. */
export const PASSPORT_GAP_MM = 5

export type LayoutMode = 'idCard' | 'passportTwo' | 'passportOne'

export function layoutModeOf(docType: ScanDocType, passport: ScanPassportLayout): LayoutMode | null {
  if (docType === 'idCard') return 'idCard'
  if (docType === 'passport') return passport === 'one' ? 'passportOne' : 'passportTwo'
  return null
}

/** One item to place: its upright pixel size (after the user's quarter turns) and its resolution. */
export interface LayoutItem {
  width: number
  height: number
  dpi: number
}

export interface Placement {
  /** Index into the items. */
  item: number
  /** Box on the page in mm (top-left origin), after any turn and scaling. */
  xMm: number
  yMm: number
  widthMm: number
  heightMm: number
  /** Turned by 90° (clockwise) to fit. */
  turned: boolean
  /** 1 = real size. */
  scale: number
}

export interface LayoutPage {
  placements: Placement[]
  /** Some item had to be scaled down. */
  reduced: boolean
}

const EPS = 1e-6

/** Size of an item in mm at real size. */
export function itemSizeMm(item: LayoutItem): { width: number; height: number } {
  return { width: (item.width / item.dpi) * 25.4, height: (item.height / item.dpi) * 25.4 }
}

/** Fits an item (mm) into a space: real size if possible, else turned, else scaled down (the larger of the two scales). */
export function fitItem(size: { width: number; height: number }, slot: { width: number; height: number }): { turned: boolean; scale: number } {
  if (size.width <= slot.width + EPS && size.height <= slot.height + EPS) return { turned: false, scale: 1 }
  if (size.height <= slot.width + EPS && size.width <= slot.height + EPS) return { turned: true, scale: 1 }
  const straight = Math.min(slot.width / size.width, slot.height / size.height)
  const turned = Math.min(slot.width / size.height, slot.height / size.width)
  return turned > straight + EPS ? { turned: true, scale: turned } : { turned: false, scale: straight }
}

const usableWidth = A4_MM.width - 2 * LAYOUT_MARGIN_MM
const usableHeight = A4_MM.height - 2 * LAYOUT_TOP_MARGIN_MM

/** Box of an item fitted into `space` (mm), centred horizontally, top at `y`. */
function place(index: number, item: LayoutItem, space: { width: number; height: number }, y: number): Placement {
  const size = itemSizeMm(item)
  const fit = fitItem(size, space)
  const w = (fit.turned ? size.height : size.width) * fit.scale
  const h = (fit.turned ? size.width : size.height) * fit.scale
  return { item: index, xMm: (A4_MM.width - w) / 2, yMm: y, widthMm: w, heightMm: h, turned: fit.turned, scale: fit.scale }
}

/** Stacks a group from the top margin with `gap` between items. */
function stack(start: number, group: readonly LayoutItem[], gap: number): Placement[] {
  const full = { width: usableWidth, height: usableHeight }
  // Real size, one after the other, each in the space left below the previous one.
  const out: Placement[] = []
  let y = LAYOUT_TOP_MARGIN_MM
  let ok = true
  for (let i = 0; i < group.length; i++) {
    const left = { width: usableWidth, height: A4_MM.height - LAYOUT_TOP_MARGIN_MM - y }
    const p = place(start + i, group[i]!, i === 0 && group.length > 1 ? full : left, y)
    if (p.scale < 1 - EPS || p.yMm + p.heightMm > A4_MM.height - LAYOUT_TOP_MARGIN_MM + EPS) {
      ok = false
      break
    }
    out.push(p)
    y = p.yMm + p.heightMm + gap
  }
  if (ok) return out
  // Otherwise each item gets an equal share of the area (turned or reduced to fit it), still stacked from the top.
  const share = { width: usableWidth, height: (usableHeight - gap * (group.length - 1)) / group.length }
  const shared: Placement[] = []
  y = LAYOUT_TOP_MARGIN_MM
  for (let i = 0; i < group.length; i++) {
    const p = place(start + i, group[i]!, share, y)
    shared.push(p)
    y += p.heightMm + gap
  }
  return shared
}

/** Lays the items out on pages, in order. */
export function layoutPages(items: readonly LayoutItem[], mode: LayoutMode): LayoutPage[] {
  const pages: LayoutPage[] = []
  const per = mode === 'passportOne' ? 1 : 2
  const gap = mode === 'idCard' ? ID_CARD_GAP_MM : PASSPORT_GAP_MM
  for (let start = 0; start < items.length; start += per) {
    const placements = stack(start, items.slice(start, start + per), gap)
    pages.push({ placements, reduced: placements.some((p) => p.scale < 1 - EPS) })
  }
  return pages
}

/** Pixel size of an A4 page at `dpi` and the exact dpi per axis that make it 210 × 297 mm. */
export function a4Raster(dpi: number): { width: number; height: number; dpiX: number; dpiY: number } {
  const width = Math.max(1, Math.round((A4_MM.width / 25.4) * dpi))
  const height = Math.max(1, Math.round((A4_MM.height / 25.4) * dpi))
  return { width, height, dpiX: (width * 25.4) / A4_MM.width, dpiY: (height * 25.4) / A4_MM.height }
}

/** Resolution a page is composed at: the highest of its items (lower ones are scaled up, never down). */
export function pageDpi(page: LayoutPage, items: readonly LayoutItem[]): number {
  return Math.max(...page.placements.map((p) => items[p.item]!.dpi))
}

/** A placement in pixels of a page raster (rounded to whole pixels; size kept as the item's pixels when at real size and the same dpi). */
export function placementPx(p: Placement, item: LayoutItem, raster: { dpiX: number; dpiY: number; width: number; height: number }, dpi: number): { x: number; y: number; width: number; height: number } {
  const realSamePx = p.scale === 1 && item.dpi === dpi
  const w = realSamePx ? (p.turned ? item.height : item.width) : Math.round((p.widthMm / 25.4) * dpi)
  const h = realSamePx ? (p.turned ? item.width : item.height) : Math.round((p.heightMm / 25.4) * dpi)
  // Centre kept; the page's own dpi per axis maps mm to its pixels.
  const cx = ((p.xMm + p.widthMm / 2) / 25.4) * raster.dpiX
  const cy = ((p.yMm + p.heightMm / 2) / 25.4) * raster.dpiY
  return { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), width: w, height: h }
}
