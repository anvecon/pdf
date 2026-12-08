/**
 * Pure layout helpers for the continuous page view (unit tested).
 *
 * Pages are arranged in rows: one page per row in single-page mode, two in
 * the two-page and four-page modes (the four-page mode shows a 2×2 block per
 * screen). Rows stack vertically; pages within a row are centred
 * horizontally as a group and vertically against the tallest page.
 */
import { PAGE_LAYOUTS, type PageLayoutSetting } from '../../../shared/settings'

/** Page size in CSS px at scale 1 (including the page's own /Rotate). */
export interface PageSize {
  width: number
  height: number
}

/** Gap between rows and between the pages of one row (px). */
export const PAGE_GAP = 16
export const VIEW_PADDING = 24
export const MIN_SCALE = 0.1
export const MAX_SCALE = 8
/** Zoom of a newly opened (or scanned) document: 150 %, not fit to width. */
export const DEFAULT_SCALE = 1.5
export const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6, 8]

/** Layout modes; the same values are persisted in the settings. */
export type PageLayoutMode = PageLayoutSetting
export { PAGE_LAYOUTS as PAGE_LAYOUT_MODES }

export interface LayoutOptions {
  mode: PageLayoutMode
  /** Two-page mode only: page 1 sits alone in the first row, like a book cover. */
  coverAlone: boolean
}

export const SINGLE_PAGE_LAYOUT: LayoutOptions = Object.freeze({ mode: 'single', coverAlone: false })

export function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))
}

export function nextZoom(scale: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((s) => s > scale + 0.001) ?? MAX_SCALE
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) {
    const step = ZOOM_STEPS[i] as number
    if (step < scale - 0.001) return step
  }
  return MIN_SCALE
}

/** Base (scale 1) size of a page after applying the extra view rotation. */
export function rotatedSize(size: PageSize, rotation: number): PageSize {
  return rotation % 180 === 0 ? size : { width: size.height, height: size.width }
}

/** Pages per row. */
export function columnsOf(mode: PageLayoutMode): number {
  return mode === 'single' ? 1 : 2
}

/** Rows that fit-to-width also keeps fully visible in height (the four-page mode shows 2 rows). */
export function rowsPerScreen(mode: PageLayoutMode): number | null {
  return mode === 'four' ? 2 : null
}

/** Inclusive range of page indices shown in one row. */
export interface RowRange {
  first: number
  last: number
}

/** Splits `pageCount` pages into rows for the given layout. */
export function groupRows(pageCount: number, options: LayoutOptions): RowRange[] {
  const columns = columnsOf(options.mode)
  const rows: RowRange[] = []
  let start = 0
  if (options.mode === 'two' && options.coverAlone && pageCount > 0) {
    rows.push({ first: 0, last: 0 })
    start = 1
  }
  for (let i = start; i < pageCount; i += columns) rows.push({ first: i, last: Math.min(i + columns, pageCount) - 1 })
  return rows
}

export interface PageBox {
  /** Offset of the page's top edge in the scroll content. */
  top: number
  /** Offset of the page's left edge from the left edge of its row. */
  left: number
  width: number
  height: number
  /** Index of the row holding the page. */
  row: number
}

export interface RowBox extends RowRange {
  top: number
  /** Height of the tallest page in the row. */
  height: number
  /** Total width of the row's pages including the gaps between them. */
  width: number
}

export interface ViewLayout {
  /** One box per page, in page order. */
  boxes: PageBox[]
  /** Rows, top to bottom. */
  rows: RowBox[]
  totalHeight: number
  /** Width of the widest row. */
  maxWidth: number
}

/** Computes the position and pixel size of every page and row in the scroll container. */
export function computeLayout(
  sizes: readonly PageSize[],
  scale: number,
  rotation: number,
  options: LayoutOptions = SINGLE_PAGE_LAYOUT
): ViewLayout {
  const boxes: PageBox[] = []
  const rows: RowBox[] = []
  let y = VIEW_PADDING
  let maxWidth = 0
  for (const range of groupRows(sizes.length, options)) {
    const pixelSizes: PageSize[] = []
    for (let i = range.first; i <= range.last; i++) {
      const r = rotatedSize(sizes[i] as PageSize, rotation)
      pixelSizes.push({ width: Math.floor(r.width * scale), height: Math.floor(r.height * scale) })
    }
    const height = Math.max(...pixelSizes.map((s) => s.height))
    let x = 0
    for (const s of pixelSizes) {
      boxes.push({ top: y + Math.floor((height - s.height) / 2), left: x, width: s.width, height: s.height, row: rows.length })
      x += s.width + PAGE_GAP
    }
    const width = x - PAGE_GAP
    rows.push({ ...range, top: y, height, width })
    maxWidth = Math.max(maxWidth, width)
    y += height + PAGE_GAP
  }
  const totalHeight = rows.length > 0 ? y - PAGE_GAP + VIEW_PADDING : 0
  return { boxes, rows, totalHeight, maxWidth }
}

/** Index of the first row whose bottom is at or below `y` (binary search); 0 for an empty list. */
export function rowIndexAt(rows: readonly RowBox[], y: number): number {
  let lo = 0
  let hi = rows.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const row = rows[mid] as RowBox
    if (row.top + row.height < y) lo = mid + 1
    else hi = mid
  }
  return Math.max(0, lo)
}

/**
 * Largest scale at which every row fits into `availableWidth`, gaps included.
 * In modes with `rowsPerScreen` (four-page), the scale is further limited so
 * that that many consecutive rows fit into `availableHeight`. Null when there
 * is nothing to fit.
 */
export function fitScale(
  sizes: readonly PageSize[],
  rotation: number,
  options: LayoutOptions,
  availableWidth: number,
  availableHeight: number
): number | null {
  const rowHeights: number[] = []
  let scale = Infinity
  for (const range of groupRows(sizes.length, options)) {
    let baseWidth = 0
    let baseHeight = 0
    for (let i = range.first; i <= range.last; i++) {
      const r = rotatedSize(sizes[i] as PageSize, rotation)
      baseWidth += r.width
      baseHeight = Math.max(baseHeight, r.height)
    }
    const gaps = PAGE_GAP * (range.last - range.first)
    if (baseWidth > 0) scale = Math.min(scale, (availableWidth - gaps) / baseWidth)
    rowHeights.push(baseHeight)
  }
  const perScreen = rowsPerScreen(options.mode)
  if (perScreen && rowHeights.length > 0) {
    const n = Math.min(perScreen, rowHeights.length)
    const gaps = PAGE_GAP * (n - 1)
    for (let i = 0; i + n <= rowHeights.length; i++) {
      const baseHeight = rowHeights.slice(i, i + n).reduce((a, b) => a + b, 0)
      if (baseHeight > 0) scale = Math.min(scale, (availableHeight - gaps) / baseHeight)
    }
  }
  return Number.isFinite(scale) && scale > 0 ? scale : null
}
