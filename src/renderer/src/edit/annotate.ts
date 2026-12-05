/**
 * Pure logic of the markup tools (no DOM, unit tested): drafting a shape from
 * a pointer drag, hit testing existing annotations, turning a text selection
 * into highlight rects, and the style the tools write. All in visual page
 * points, like the pdf-edit core (see core/pdf-edit/annotations.ts).
 */
import type { AnnotationGeometry, AnnotationInfo, AnnotationOptions, AnnotationKind } from '../../../core/pdf-edit/annotations'
import type { AnnotateTool } from '../viewer/panTool'
import { screenRectToVisual, type PageView, type Point, type Rect } from './geometry'

// ---- Style -----------------------------------------------------------------------------

/** Swatches of the colour picker; a custom colour comes on top. */
export const PALETTE = [
  { id: 'red', color: '#e53935' },
  { id: 'blue', color: '#1e6fd9' },
  { id: 'green', color: '#2e9d4a' },
  { id: 'yellow', color: '#ffd600' },
  { id: 'black', color: '#000000' }
] as const
export type PaletteId = (typeof PALETTE)[number]['id']

/** Stroke widths offered, in points. */
export const STROKE_WIDTHS = [1, 2, 3, 5, 8] as const

/** Fill opacity of a "translucent" fill. */
export const TRANSLUCENT_FILL = 0.25

export interface MarkupStyle {
  /** Stroke colour of shapes, lines and the pen. */
  color: string
  /** Highlight colour (kept apart: a red pen should not make red highlights). */
  highlightColor: string
  width: number
  /** Translucent interior for rectangle / ellipse. */
  fill: boolean
  arrowHead: 'open' | 'closed'
}

export const DEFAULT_MARKUP_STYLE: MarkupStyle = {
  color: '#e53935',
  highlightColor: '#ffd600',
  width: 2,
  fill: false,
  arrowHead: 'open'
}

/** Options for the core's add* functions. */
export function markupOptions(tool: AnnotateTool, style: MarkupStyle): AnnotationOptions {
  if (tool === 'highlight') return { color: style.highlightColor }
  const opts: AnnotationOptions = { color: style.color, width: style.width }
  if ((tool === 'rectangle' || tool === 'ellipse') && style.fill) {
    opts.fill = style.color
    opts.fillOpacity = TRANSLUCENT_FILL
  }
  if (tool === 'arrow') opts.arrowHead = style.arrowHead
  return opts
}

/** The markup tool that draws an annotation of this kind. */
export function toolOfKind(kind: AnnotationKind): AnnotateTool {
  return kind
}

/** `#rgb` / `#rrggbb` (any case) → `#rrggbb`, or null. */
export function normalizeHex(color: string): string | null {
  let hex = color.trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{3}$/.test(hex)) hex = hex.replace(/./g, (c) => c + c)
  return /^[0-9a-f]{6}$/.test(hex) ? `#${hex}` : null
}

// ---- Drafting from a drag ----------------------------------------------------------------

/** Smallest shape (points); a click without a real drag draws nothing. */
export const MIN_SHAPE = 3

/** Shift on a rectangle / ellipse: a square / circle, growing from `from` towards the pointer. */
export function constrainSquare(from: Point, to: Point): Point {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const side = Math.max(Math.abs(dx), Math.abs(dy))
  return { x: from.x + (dx < 0 ? -side : side), y: from.y + (dy < 0 ? -side : side) }
}

/** Shift on a line / arrow: the direction snaps to a multiple of 45°, length kept. */
export function snapAngle(from: Point, to: Point): Point {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const len = Math.hypot(dx, dy)
  if (len === 0) return to
  const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
  const x = Math.abs(Math.cos(a)) < 1e-9 ? 0 : Math.cos(a)
  const y = Math.abs(Math.sin(a)) < 1e-9 ? 0 : Math.sin(a)
  return { x: from.x + x * len, y: from.y + y * len }
}

function rectFrom(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }
}

/**
 * Geometry for a drag from `from` to `to` with the given tool (not the pen;
 * see {@link appendInkPoint}); null while it is too small to keep.
 */
export function draftGeometry(tool: Exclude<AnnotateTool, 'ink'>, from: Point, to: Point, shift: boolean): AnnotationGeometry | null {
  switch (tool) {
    case 'rectangle':
    case 'ellipse': {
      const r = rectFrom(from, shift ? constrainSquare(from, to) : to)
      return r.width >= MIN_SHAPE && r.height >= MIN_SHAPE ? { kind: tool, rect: r } : null
    }
    case 'highlight': {
      // A free highlighter rectangle (scanned pages); text highlights come from the text selection.
      const r = rectFrom(from, to)
      if (!(r.width >= MIN_SHAPE && r.height >= MIN_SHAPE)) return null
      return { kind: 'highlight', quads: [rectQuad(r)] }
    }
    case 'arrow':
    case 'line': {
      const end = shift ? snapAngle(from, to) : to
      return Math.hypot(end.x - from.x, end.y - from.y) >= MIN_SHAPE ? { kind: tool, from, to: end } : null
    }
  }
}

/** Quad (TL, TR, BL, BR) of a rect. */
export function rectQuad(r: Rect): [Point, Point, Point, Point] {
  return [
    { x: r.x, y: r.y },
    { x: r.x + r.width, y: r.y },
    { x: r.x, y: r.y + r.height },
    { x: r.x + r.width, y: r.y + r.height }
  ]
}

/** Pen: adds a point unless it is closer than `minDist` points to the last one. Returns the same array when nothing changed. */
export function appendInkPoint(path: readonly Point[], p: Point, minDist = 1): readonly Point[] {
  const last = path[path.length - 1]
  if (last && Math.hypot(p.x - last.x, p.y - last.y) < minDist) return path
  return [...path, p]
}

/** Keeps a point on the page. */
export function clampToPage(p: Point, page: { width: number; height: number }): Point {
  return { x: Math.min(Math.max(p.x, 0), page.width), y: Math.min(Math.max(p.y, 0), page.height) }
}

/**
 * A screen rect relative to the page box's top-left corner (CSS px, e.g. a
 * text selection's client rect) → visual page points, clipped to the page;
 * null when nothing of it is on the page.
 */
export function boxRectToPage(r: Rect, view: PageView): Rect | null {
  const v = screenRectToVisual(r, view)
  const x1 = Math.max(0, v.x)
  const y1 = Math.max(0, v.y)
  const x2 = Math.min(view.page.width, v.x + v.width)
  const y2 = Math.min(view.page.height, v.y + v.height)
  return x2 > x1 && y2 > y1 ? { x: x1, y: y1, width: x2 - x1, height: y2 - y1 } : null
}

// ---- Text selection → highlight rects ---------------------------------------------------

/**
 * Merges the rects of a text selection into one rect per line run: rects that
 * overlap vertically by at least half the smaller height and touch or nearly
 * touch horizontally become one. Tiny rects are dropped.
 */
export function mergeLineRects(rects: readonly Rect[]): Rect[] {
  const items = rects.filter((r) => r.width > 0.5 && r.height > 0.5).sort((a, b) => a.y - b.y || a.x - b.x)
  const out: Rect[] = []
  for (const r of items) {
    const hit = out.find((o) => {
      const overlap = Math.min(o.y + o.height, r.y + r.height) - Math.max(o.y, r.y)
      if (overlap < 0.5 * Math.min(o.height, r.height)) return false
      const gap = Math.max(o.x, r.x) - Math.min(o.x + o.width, r.x + r.width)
      return gap <= 0.5 * Math.min(o.height, r.height)
    })
    if (!hit) {
      out.push({ ...r })
      continue
    }
    const x1 = Math.min(hit.x, r.x)
    const y1 = Math.min(hit.y, r.y)
    hit.width = Math.max(hit.x + hit.width, r.x + r.width) - x1
    hit.height = Math.max(hit.y + hit.height, r.y + r.height) - y1
    hit.x = x1
    hit.y = y1
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x)
}

// ---- Hit testing -------------------------------------------------------------------------

/** One annotation as the hit test sees it (visual points). */
export interface HitShape {
  /** pdf.js id ('12R'); matches AnnotationInfo.ref. */
  ref: string
  subtype: string
  rect: Rect
  /** Lines and pen strokes: hit near the segments only. */
  segments?: [Point, Point][]
  /** Highlights: hit inside the quads' boxes only. */
  boxes?: Rect[]
  /** Stroke width (points). */
  width: number
}

/** Subtypes that are not markup a user drew (never selectable). */
const NOT_MARKUP = new Set(['Link', 'Widget', 'Popup'])

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

function inRect(p: Point, r: Rect, pad: number): boolean {
  return p.x >= r.x - pad && p.x <= r.x + r.width + pad && p.y >= r.y - pad && p.y <= r.y + r.height + pad
}

/**
 * The topmost-looking annotation under `p`: of all hits the one with the
 * smallest area wins (a mark inside a big rectangle stays reachable).
 * `tolerance` is in points (a few screen pixels at the current zoom).
 */
export function hitTest(shapes: readonly HitShape[], p: Point, tolerance: number): HitShape | null {
  let best: HitShape | null = null
  let bestArea = Infinity
  for (const s of shapes) {
    let hit: boolean
    if (s.segments && s.segments.length > 0) {
      const reach = tolerance + s.width / 2
      hit = s.segments.some(([a, b]) => distToSegment(p, a, b) <= reach)
    } else if (s.boxes && s.boxes.length > 0) {
      hit = s.boxes.some((b) => inRect(p, b, tolerance / 2))
    } else {
      hit = inRect(p, s.rect, tolerance / 2)
    }
    const area = Math.max(1, s.rect.width * s.rect.height)
    if (hit && area < bestArea) {
      best = s
      bestArea = area
    }
  }
  return best
}

/** The parts of a pdf.js `getAnnotations()` entry the hit test reads. */
export interface PdfjsAnnotationData {
  id: string
  subtype: string
  rect: number[]
  annotationFlags?: number
  inkLists?: ArrayLike<number>[] | null
  quadPoints?: ArrayLike<number> | null
  borderStyle?: { width?: number } | null
}

const FLAG_HIDDEN = 1 << 1

/**
 * pdf.js annotation data → hit shape (coarse for lines: their /Rect only, as
 * pdf.js normalizes /L and loses the direction; refine with {@link hitShapeFromInfo}). `toVisual` maps a user-space point to a
 * visual page point (pdf.js viewport at scale 1 with the page's own rotation).
 */
export function hitShapeFromPdfjs(a: PdfjsAnnotationData, toVisual: (x: number, y: number) => Point): HitShape | null {
  if (NOT_MARKUP.has(a.subtype) || !a.rect || a.rect.length !== 4) return null
  if ((a.annotationFlags ?? 0) & FLAG_HIDDEN) return null
  const [x1, y1, x2, y2] = a.rect as [number, number, number, number]
  const rect = rectFrom(toVisual(x1, y1), toVisual(x2, y2))
  const width = a.borderStyle?.width ?? 1
  const shape: HitShape = { ref: a.id, subtype: a.subtype, rect, width }
  if (a.subtype === 'Ink' && a.inkLists && a.inkLists.length > 0) {
    const segments: [Point, Point][] = []
    for (const list of a.inkLists) {
      const pts: Point[] = []
      for (let k = 0; k + 1 < list.length; k += 2) pts.push(toVisual(list[k]!, list[k + 1]!))
      if (pts.length === 1) segments.push([pts[0]!, pts[0]!])
      for (let k = 1; k < pts.length; k++) segments.push([pts[k - 1]!, pts[k]!])
    }
    if (segments.length > 0) shape.segments = segments
  } else if (a.subtype === 'Highlight' && a.quadPoints && a.quadPoints.length >= 8) {
    const boxes: Rect[] = []
    for (let k = 0; k + 7 < a.quadPoints.length; k += 8) {
      const pts = [0, 1, 2, 3].map((j) => toVisual(a.quadPoints![k + 2 * j]!, a.quadPoints![k + 2 * j + 1]!))
      const xs = pts.map((q) => q.x)
      const ys = pts.map((q) => q.y)
      boxes.push({ x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) })
    }
    shape.boxes = boxes
  }
  return shape
}

/** Exact hit shape from the core's description of an annotation. */
export function hitShapeFromInfo(info: AnnotationInfo): HitShape {
  const shape: HitShape = { ref: info.ref ?? info.id, subtype: info.subtype, rect: info.rect, width: info.style.width }
  const g = info.geometry
  if (!g) return shape
  if (g.kind === 'line' || g.kind === 'arrow') shape.segments = [[g.from, g.to]]
  else if (g.kind === 'ink') {
    shape.segments = g.paths.flatMap((path) =>
      path.length === 1 ? [[path[0]!, path[0]!] as [Point, Point]] : path.slice(1).map((p, k) => [path[k]!, p] as [Point, Point])
    )
  } else if (g.kind === 'highlight') {
    shape.boxes = g.quads.map((q) => {
      const xs = q.map((p) => p.x)
      const ys = q.map((p) => p.y)
      return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
    })
  }
  return shape
}
