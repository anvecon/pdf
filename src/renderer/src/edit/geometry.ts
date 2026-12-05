/**
 * Screen ↔ page conversion for the editing tools (pure, unit tested).
 *
 * The pdf-edit core works in *visual page points*: top-left origin, y down,
 * after the page's /Rotate and CropBox. The viewer shows each page in a box
 * of `boxWidth × boxHeight` CSS px: the visual page scaled by the zoom and
 * turned clockwise by the extra, view-only rotation. These helpers map a
 * point inside that box (relative to its top-left corner) to visual points
 * and back. The scale is derived from the box itself, so it stays exact at
 * any zoom (the layout floors box sizes to whole pixels).
 */

export interface Point {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

/** Axis-aligned rect; x/y is the top-left corner. */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** How one page is shown on screen. */
export interface PageView {
  /** Visual page size in points (pdf.js viewport at scale 1, /Rotate included). */
  page: Size
  /** Pixel size of the page box on screen. */
  box: Size
  /** Extra view rotation, clockwise: 0, 90, 180 or 270. */
  viewRotation: number
}

export const MM_PER_POINT = 25.4 / 72

export function pointsToMm(pt: number): number {
  return pt * MM_PER_POINT
}

export function mmToPoints(mm: number): number {
  return mm / MM_PER_POINT
}

function quarterTurns(rotation: number): 0 | 1 | 2 | 3 {
  return ((((Math.round(rotation / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3)
}

/** Pixels per point along the box's x and y axes. */
function scales(view: PageView): { sx: number; sy: number } {
  const turned = quarterTurns(view.viewRotation) % 2 === 1
  const w = turned ? view.page.height : view.page.width
  const h = turned ? view.page.width : view.page.height
  return { sx: view.box.width / w, sy: view.box.height / h }
}

/** Point in the page box (px, top-left of the box) → visual page point. */
export function screenToVisual(p: Point, view: PageView): Point {
  const { sx, sy } = scales(view)
  const x = p.x / sx
  const y = p.y / sy
  const { width: w, height: h } = view.page
  switch (quarterTurns(view.viewRotation)) {
    case 0:
      return { x, y }
    case 1: // inverse of visualToScreen
      return { x: y, y: h - x }
    case 2:
      return { x: w - x, y: h - y }
    case 3:
      return { x: w - y, y: x }
  }
}

/** Visual page point → point in the page box (px). */
export function visualToScreen(p: Point, view: PageView): Point {
  const { sx, sy } = scales(view)
  const { width: w, height: h } = view.page
  let x: number
  let y: number
  switch (quarterTurns(view.viewRotation)) {
    case 0:
      x = p.x
      y = p.y
      break
    case 1: // the page's top-left corner is shown at the box's top-right
      x = h - p.y
      y = p.x
      break
    case 2:
      x = w - p.x
      y = h - p.y
      break
    case 3: // the page's top-left corner is shown at the box's bottom-left
      x = p.y
      y = w - p.x
      break
  }
  return { x: x * sx, y: y * sy }
}

function rectFrom(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }
}

/** Rect in the page box (px) → visual rect (points). */
export function screenRectToVisual(r: Rect, view: PageView): Rect {
  return rectFrom(screenToVisual({ x: r.x, y: r.y }, view), screenToVisual({ x: r.x + r.width, y: r.y + r.height }, view))
}

/** Visual rect (points) → rect in the page box (px). */
export function visualRectToScreen(r: Rect, view: PageView): Rect {
  return rectFrom(visualToScreen({ x: r.x, y: r.y }, view), visualToScreen({ x: r.x + r.width, y: r.y + r.height }, view))
}

/** Keeps `p` inside the page. */
export function clampPoint(p: Point, page: Size): Point {
  return { x: Math.min(Math.max(p.x, 0), page.width), y: Math.min(Math.max(p.y, 0), page.height) }
}

/** The rect clipped to the page (may become empty). */
export function clampRect(r: Rect, page: Size): Rect {
  const x1 = Math.max(0, r.x)
  const y1 = Math.max(0, r.y)
  const x2 = Math.min(page.width, r.x + r.width)
  const y2 = Math.min(page.height, r.y + r.height)
  return { x: x1, y: y1, width: Math.max(0, x2 - x1), height: Math.max(0, y2 - y1) }
}

/** Moves the rect by (dx, dy) but keeps it entirely on the page (it is not resized). */
export function moveRectWithin(r: Rect, dx: number, dy: number, page: Size): Rect {
  const x = Math.min(Math.max(r.x + dx, 0), Math.max(0, page.width - r.width))
  const y = Math.min(Math.max(r.y + dy, 0), Math.max(0, page.height - r.height))
  return { ...r, x, y }
}

/** Resize handles, named by the visual edge(s) they move. */
export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
export const CORNER_HANDLES: readonly Handle[] = ['nw', 'ne', 'se', 'sw']
export const ALL_HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

export interface ResizeOptions {
  /** Keep width / height = aspect (corner handles only). */
  aspect?: number | null
  /** Smallest width and height, in points. */
  minSize?: number
  /** Limit the result to the page (crop tool). */
  bounds?: Size | null
}

/**
 * Rect after dragging `handle` of `start` to the visual point `to`. The
 * opposite edge or corner stays fixed. With `aspect`, a corner drag keeps the
 * ratio (the larger of the two proposed sizes wins).
 */
export function resizeRect(start: Rect, handle: Handle, to: Point, options: ResizeOptions = {}): Rect {
  const min = options.minSize ?? 1
  const p = options.bounds ? clampPoint(to, options.bounds) : to
  let left = start.x
  let top = start.y
  let right = start.x + start.width
  let bottom = start.y + start.height
  if (handle.includes('w')) left = Math.min(p.x, right - min)
  if (handle.includes('e')) right = Math.max(p.x, left + min)
  if (handle.includes('n')) top = Math.min(p.y, bottom - min)
  if (handle.includes('s')) bottom = Math.max(p.y, top + min)

  const aspect = options.aspect
  if (aspect && aspect > 0 && handle.length === 2) {
    let width = right - left
    let height = bottom - top
    if (width / height > aspect) height = width / aspect
    else width = height * aspect
    if (options.bounds) {
      // Shrink back if the ratio pushed the free corner off the page.
      const maxW = handle.includes('w') ? start.x + start.width : options.bounds.width - start.x
      const maxH = handle.includes('n') ? start.y + start.height : options.bounds.height - start.y
      const f = Math.min(1, maxW / width, maxH / height)
      width *= f
      height *= f
    }
    if (handle.includes('w')) left = right - width
    else right = left + width
    if (handle.includes('n')) top = bottom - height
    else bottom = top + height
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** Margins (points) that leave `rect` on a page of size `page`. */
export function rectToMargins(rect: Rect, page: Size): { top: number; right: number; bottom: number; left: number } {
  return {
    top: rect.y,
    left: rect.x,
    right: Math.max(0, page.width - rect.x - rect.width),
    bottom: Math.max(0, page.height - rect.y - rect.height)
  }
}

/** Inverse of {@link rectToMargins}; null when the margins leave nothing. */
export function marginsToRect(m: { top: number; right: number; bottom: number; left: number }, page: Size): Rect | null {
  const width = page.width - m.left - m.right
  const height = page.height - m.top - m.bottom
  if (!(width > 0 && height > 0) || [m.top, m.right, m.bottom, m.left].some((v) => !(v >= 0))) return null
  return { x: m.left, y: m.top, width, height }
}

/**
 * Rect for an image placed on a page: centred on `center`, `width` points
 * wide (capped to the page), aspect kept, shifted to stay on the page.
 */
export function placeImageRect(image: Size, center: Point, width: number, page: Size): Rect {
  const aspect = image.width / image.height
  let w = Math.min(width, page.width)
  let h = w / aspect
  if (h > page.height) {
    h = page.height
    w = h * aspect
  }
  return moveRectWithin({ x: center.x - w / 2, y: center.y - h / 2, width: w, height: h }, 0, 0, page)
}
