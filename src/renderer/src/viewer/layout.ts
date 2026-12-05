/** Pure layout helpers for the continuous page view. */
import type { PageSize } from './pdfjs'

export const PAGE_GAP = 16
export const VIEW_PADDING = 24
export const MIN_SCALE = 0.1
export const MAX_SCALE = 8
export const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6, 8]

export function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))
}

export function nextZoom(scale: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((s) => s > scale + 0.001) ?? MAX_SCALE
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) if (ZOOM_STEPS[i] < scale - 0.001) return ZOOM_STEPS[i]
  return MIN_SCALE
}

/** Base (scale 1) size of a page after applying the extra view rotation. */
export function rotatedSize(size: PageSize, rotation: number): PageSize {
  return rotation % 180 === 0 ? size : { width: size.height, height: size.width }
}

export interface PageBox {
  top: number
  width: number
  height: number
}

/** Computes the top offset and pixel size of each page in the scroll container. */
export function computeLayout(sizes: PageSize[], scale: number, rotation: number): { boxes: PageBox[]; totalHeight: number; maxWidth: number } {
  const boxes: PageBox[] = []
  let y = VIEW_PADDING
  let maxWidth = 0
  for (const s of sizes) {
    const r = rotatedSize(s, rotation)
    const width = Math.floor(r.width * scale)
    const height = Math.floor(r.height * scale)
    boxes.push({ top: y, width, height })
    y += height + PAGE_GAP
    maxWidth = Math.max(maxWidth, width)
  }
  return { boxes, totalHeight: y - PAGE_GAP + VIEW_PADDING, maxWidth }
}

/** Index of the first page whose bottom is below `y` (binary search). */
export function pageIndexAt(boxes: PageBox[], y: number): number {
  let lo = 0
  let hi = boxes.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (boxes[mid].top + boxes[mid].height < y) lo = mid + 1
    else hi = mid
  }
  return Math.max(0, lo)
}
