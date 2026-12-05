/**
 * Object on the glass (pure, unit tested; no DOM): finds the outline of one
 * item placed anywhere on the flatbed (an ID card, a work-permit card, an
 * open passport) as a rotated rectangle, and plans an upright, tightly
 * cropped copy of it at the scan resolution.
 *
 * Method, on a copy of about 100 dpi:
 *  1. Lid level per ~8 mm block (median). Blocks close to the global lid
 *     level are lid; the others are filled in from their lid neighbours, so a
 *     grey or unevenly lit lid works as well as the clipped white lid of
 *     many office MFPs.
 *  2. Foreground = pixels that differ from the local lid level (darker or
 *     brighter) by more than a noise-scaled threshold. Dark strips along a
 *     whole border (the scanner's frame) are removed to their typical depth;
 *     in the 6 mm border zone anything thinner than 2 mm is opened away
 *     (partial strips, a reference edge over part of one side).
 *  3. Specks (< 2 mm) and regions lying entirely in the border zone (frame
 *     artefacts: no item fits there) are dropped, the mask is closed
 *     (1.5 mm) and its holes filled; the largest region plus regions within
 *     6 mm of it form the object. Without a plausible outline, a region with
 *     less ink than MIN_CONTENT_INK_MM2 (a hair, a fibre, faint smudges) is
 *     not an item: the glass counts as empty.
 *  4. Minimum-area rectangle of the convex hull (rotating calipers): centre,
 *     width, height, angle over the full range.
 *  5. Confidence from how well the region fills the rectangle and how much
 *     of each side shows a real edge (contrast across the side). A rectangle
 *     touching the glass edge, too small or too large is not trusted.
 *
 * When the outline is not trustworthy the result says so (`reliable`
 * false): with a plausible outline it is still used; otherwise the content's
 * rectangle plus a margin is used ('content'), and with nothing found the
 * whole frame ('none'). The review step warns about unreliable items.
 *
 * Angles: positive = clockwise on screen (y axis down), as in scanImage.ts.
 * `correction` is the smallest rotation that makes the rectangle upright
 * (−45° … 45°); a card laid sideways or upside down is turned by the user.
 */
import { fitGray, type GrayImage, type RgbaImage } from './scanImage'

/**
 * The raster the detection works on: per pixel the darkest colour channel.
 * Against a neutral (white or grey) lid this is the largest channel
 * difference, so tinted objects (a pink or yellow card) stand out far more
 * than in luminance, while neutral and dark objects read as in grey.
 */
export function minChannelGray(img: RgbaImage): GrayImage {
  const n = img.width * img.height
  const d = img.data
  const out = new Uint8Array(n)
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = d[j]!
    const g = d[j + 1]!
    const b = d[j + 2]!
    out[i] = r < g ? (r < b ? r : b) : g < b ? g : b
  }
  return { width: img.width, height: img.height, data: out }
}

/** A rotated rectangle in pixels of the image it was found in. */
export interface RotatedRect {
  cx: number
  cy: number
  /** Side along `angle`. */
  width: number
  /** Side perpendicular to it. */
  height: number
  /** Direction of the `width` side (degrees, clockwise positive), −45 ≤ angle < 45. */
  angle: number
}

export type DetectionMethod =
  /** The object's own outline. */
  | 'outline'
  /** Outline not found: the rectangle around the content plus a margin. */
  | 'content'
  /** Nothing found: the whole frame. */
  | 'none'

export interface ObjectDetection {
  method: DetectionMethod
  /** Rectangle in pixels of the input image. */
  rect: RotatedRect
  /** Same in millimetres (centre from the top-left of the glass). */
  mm: { cx: number; cy: number; width: number; height: number }
  /** Direction of the longer side (degrees, −90 ≤ a < 90). */
  longSideAngle: number
  /** 0–1. */
  confidence: number
  /** Can the outline be trusted without looking? */
  reliable: boolean
  /** Share of the rectangle covered by the object region (0–1). */
  fill: number
  /** Per side (top, right, bottom, left of the upright item): share of the side showing an edge (0–1). */
  sideSupport: [number, number, number, number]
  /** Per side: median grey-level difference across the side (inside vs outside, 1 mm away). */
  sideContrast: [number, number, number, number]
  /** The object reaches the glass edge (it may be cut off). */
  touchesEdge: boolean
  /** Nothing was found on the glass. */
  empty: boolean
  /** Ink of the object region: its foreground weighted by contrast to the lid, as mm² of solid black. */
  inkMm2: number
  /** Lid level and noise the detection used. */
  lid: number
  noise: number
}

/** Longer side of the raster the detection works on. */
export const OBJECT_ANALYSIS_MAX_SIDE = 1400
const BLOCK_MM = 8
/** Blocks within this many grey levels of the lid level are lid. */
const LID_TOLERANCE = 18
/** ... and their interquartile range at most this (uniform). */
const LID_SPREAD = 10
const SPECK_MM = 2
const CLOSE_MM = 1.5
const GROUP_MM = 6
const EDGE_STRIP_MAX_MM = 6
/** Half the thickness of the thickest partial frame line removed in the border zone (mm). */
const FRAME_LINE_MM = 1
/** A border is a frame strip when this share of it is foreground. */
const EDGE_STRIP_SHARE = 0.6
/** Margin around content when the outline is not found (mm). */
export const CONTENT_MARGIN_MM = 3
/** Smallest plausible object side (mm). */
const MIN_SIDE_MM = 15
export const MIN_RELIABLE_CONFIDENCE = 0.75
/**
 * Without a plausible outline, content with less ink than this (mm² of solid
 * black: a 3 × 3 mm blot, about one short printed word) is lid dirt, a hair
 * or a fibre, and the glass counts as empty. A printed line of text is
 * several times more; a blank item with no outline and no print was never
 * found reliably anyway.
 */
export const MIN_CONTENT_INK_MM2 = 9

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)

function median(values: number[]): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  return s[s.length >> 1]!
}

// ---- Lid level -------------------------------------------------------------------------------

interface LidModel {
  /** Interpolated lid level per pixel. */
  level: Float32Array
  lid: number
  noise: number
}

function lidModel(g: GrayImage, pxPerMm: number): LidModel {
  const { width: w, height: h, data } = g
  const B = Math.max(4, Math.round(BLOCK_MM * pxPerMm))
  const gw = Math.ceil(w / B)
  const gh = Math.ceil(h / B)
  const grid = new Float64Array(gw * gh)
  const spread = new Float64Array(gw * gh)
  const hist = new Uint32Array(256)
  for (let by = 0; by < gh; by++) {
    for (let bx = 0; bx < gw; bx++) {
      hist.fill(0)
      const x0 = bx * B
      const y0 = by * B
      const x1 = Math.min(w, x0 + B)
      const y1 = Math.min(h, y0 + B)
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) hist[data[y * w + x]!]!++
      const n = (x1 - x0) * (y1 - y0)
      const q = [0.25, 0.5, 0.75].map(() => 0)
      let acc = 0
      for (let v = 0, k = 0; v < 256 && k < 3; v++) {
        acc += hist[v]!
        while (k < 3 && acc >= n * [0.25, 0.5, 0.75][k]!) q[k++] = v
      }
      grid[by * gw + bx] = q[1]!
      spread[by * gw + bx] = q[2]! - q[0]!
    }
  }
  const lid = median(Array.from(grid))
  // Lid blocks (close to the lid level and uniform: a block cut by an object edge is not) keep
  // their level; the others take the mean of lid blocks around them (growing rings).
  const known = new Uint8Array(gw * gh)
  for (let i = 0; i < grid.length; i++) known[i] = Math.abs(grid[i]! - lid) <= LID_TOLERANCE && spread[i]! <= LID_SPREAD ? 1 : 0
  let unknown = known.reduce((n, k) => n + (k ? 0 : 1), 0)
  for (let pass = 0; unknown > 0 && pass < Math.max(gw, gh); pass++) {
    const add: [number, number][] = []
    for (let by = 0; by < gh; by++) {
      for (let bx = 0; bx < gw; bx++) {
        const i = by * gw + bx
        if (known[i]) continue
        let sum = 0
        let n = 0
        for (let yy = Math.max(0, by - 1); yy <= Math.min(gh - 1, by + 1); yy++)
          for (let xx = Math.max(0, bx - 1); xx <= Math.min(gw - 1, bx + 1); xx++)
            if (known[yy * gw + xx]) {
              sum += grid[yy * gw + xx]!
              n++
            }
        if (n) add.push([i, sum / n])
      }
    }
    if (!add.length) break
    for (const [i, v] of add) {
      grid[i] = v
      known[i] = 1
      unknown--
    }
  }
  for (let i = 0; i < grid.length; i++) if (!known[i]) grid[i] = lid
  // Bilinear between block centres.
  const level = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const gy = Math.min(gh - 1, Math.max(0, (y + 0.5) / B - 0.5))
    const r0 = Math.min(Math.max(0, gh - 2), Math.floor(gy))
    const r1 = Math.min(gh - 1, r0 + 1)
    const fy = gy - r0
    for (let x = 0; x < w; x++) {
      const gx = Math.min(gw - 1, Math.max(0, (x + 0.5) / B - 0.5))
      const c0 = Math.min(Math.max(0, gw - 2), Math.floor(gx))
      const c1 = Math.min(gw - 1, c0 + 1)
      const fx = gx - c0
      const top = grid[r0 * gw + c0]! * (1 - fx) + grid[r0 * gw + c1]! * fx
      const bot = grid[r1 * gw + c0]! * (1 - fx) + grid[r1 * gw + c1]! * fx
      level[y * w + x] = top * (1 - fy) + bot * fy
    }
  }
  // Noise: median absolute deviation on lid blocks.
  const dev = new Uint32Array(256)
  let count = 0
  for (let by = 0; by < gh; by++) {
    for (let bx = 0; bx < gw; bx++) {
      if (Math.abs(grid[by * gw + bx]! - lid) > LID_TOLERANCE || spread[by * gw + bx]! > LID_SPREAD) continue
      const x0 = bx * B
      const y0 = by * B
      for (let y = y0; y < Math.min(h, y0 + B); y += 2)
        for (let x = x0; x < Math.min(w, x0 + B); x += 2) {
          const d = Math.min(255, Math.round(Math.abs(data[y * w + x]! - level[y * w + x]!)))
          dev[d]!++
          count++
        }
    }
  }
  let noise = 1
  if (count) {
    let acc = 0
    let v = 0
    for (; v < 256; v++) {
      acc += dev[v]!
      if (acc * 2 >= count) break
    }
    noise = Math.max(0.7, Math.min(12, 1.4826 * v))
  }
  return { level, lid, noise }
}

// ---- Binary morphology -----------------------------------------------------------------------

/** Square dilation (grow = true) or erosion of a 0/1 mask by radius r (separable sliding counts). */
function morph(mask: Uint8Array, w: number, h: number, r: number, grow: boolean): Uint8Array {
  if (r <= 0) return mask
  const tmp = new Uint8Array(w * h)
  const out = new Uint8Array(w * h)
  const size = 2 * r + 1
  // Outside the raster counts as background for dilation, as foreground for erosion (objects at the edge are not eaten).
  const outside = grow ? 0 : 1
  for (let y = 0; y < h; y++) {
    const row = y * w
    let sum = 0
    for (let x = -r; x <= r; x++) sum += x < 0 || x >= w ? outside : mask[row + x]!
    for (let x = 0; x < w; x++) {
      tmp[row + x] = grow ? (sum > 0 ? 1 : 0) : sum === size ? 1 : 0
      const xo = x - r
      const xi = x + r + 1
      sum += (xi >= w ? outside : mask[row + xi]!) - (xo < 0 ? outside : mask[row + xo]!)
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0
    for (let y = -r; y <= r; y++) sum += y < 0 || y >= h ? outside : tmp[y * w + x]!
    for (let y = 0; y < h; y++) {
      out[y * w + x] = grow ? (sum > 0 ? 1 : 0) : sum === size ? 1 : 0
      const yo = y - r
      const yi = y + r + 1
      sum += (yi >= h ? outside : tmp[yi * w + x]!) - (yo < 0 ? outside : tmp[yo * w + x]!)
    }
  }
  return out
}

/** Fills the holes of a mask: background not connected to the border becomes foreground. */
function fillHoles(mask: Uint8Array, w: number, h: number): Uint8Array {
  const out = Uint8Array.from(mask)
  const seen = new Uint8Array(w * h)
  const stack = new Int32Array(w * h)
  let sp = 0
  const push = (i: number): void => {
    if (!seen[i] && !mask[i]) {
      seen[i] = 1
      stack[sp++] = i
    }
  }
  for (let x = 0; x < w; x++) {
    push(x)
    push((h - 1) * w + x)
  }
  for (let y = 0; y < h; y++) {
    push(y * w)
    push(y * w + w - 1)
  }
  while (sp > 0) {
    const p = stack[--sp]!
    const y = (p / w) | 0
    const x = p - y * w
    if (x > 0) push(p - 1)
    if (x < w - 1) push(p + 1)
    if (y > 0) push(p - w)
    if (y < h - 1) push(p + w)
  }
  for (let i = 0; i < w * h; i++) if (!mask[i] && !seen[i]) out[i] = 1
  return out
}

interface Region {
  label: number
  area: number
  x0: number
  y0: number
  x1: number
  y1: number
}

/** 8-connected regions of a mask. */
function regions(mask: Uint8Array, w: number, h: number): { list: Region[]; labels: Int32Array } {
  const labels = new Int32Array(w * h)
  const stack = new Int32Array(w * h)
  const list: Region[] = []
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || labels[start]) continue
    const label = list.length + 1
    const r: Region = { label, area: 0, x0: w, y0: h, x1: 0, y1: 0 }
    let sp = 0
    stack[sp++] = start
    labels[start] = label
    while (sp > 0) {
      const p = stack[--sp]!
      const y = (p / w) | 0
      const x = p - y * w
      r.area++
      if (x < r.x0) r.x0 = x
      if (x >= r.x1) r.x1 = x + 1
      if (y < r.y0) r.y0 = y
      if (y >= r.y1) r.y1 = y + 1
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= h) continue
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= w) continue
          const q = yy * w + xx
          if (mask[q] && !labels[q]) {
            labels[q] = label
            stack[sp++] = q
          }
        }
      }
    }
    list.push(r)
  }
  return { list, labels }
}

/**
 * Per label: 1 when none of the region's pixels lies `depth` pixels or more
 * from the nearest border of the raster (the frame zone, EDGE_STRIP_MAX_MM).
 * Such a region cannot be an item on the glass: an item is at least
 * MIN_SIDE_MM wide in every direction, so part of it always lies deeper.
 * It is what the scanner's frame or reference edge leaves along the border
 * when it does not cover most of a side (the whole-side strips are removed
 * before): a dark strip over part of one side, an L in a corner, a short
 * line at the top, dust in the frame zone. An item touching the border keeps
 * its region (its inner part is deep), so it is still found and flagged as
 * touching the edge; a strip that touches an item is part of its region and
 * stays, as before. Limit: a real object thinner than the frame zone lying
 * along the border (a 5 mm strip of paper) is dropped too.
 */
function borderOnly(labels: Int32Array, count: number, w: number, h: number, depth: number): Uint8Array {
  const deep = new Uint8Array(count + 1)
  for (let y = depth; y < h - depth; y++)
    for (let x = depth; x < w - depth; x++) {
      const l = labels[y * w + x]!
      if (l) deep[l] = 1
    }
  const out = new Uint8Array(count + 1)
  for (let l = 1; l <= count; l++) out[l] = deep[l] ? 0 : 1
  return out
}

// ---- Geometry --------------------------------------------------------------------------------

type Pt = [number, number]

/** Convex hull (monotone chain), counter-clockwise in a y-up sense. */
export function convexHull(points: Pt[]): Pt[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (pts.length < 3) return pts
  const cross = (o: Pt, a: Pt, b: Pt): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower: Pt[] = []
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop()
    lower.push(p)
  }
  const upper: Pt[] = []
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop()
    upper.push(p)
  }
  upper.pop()
  lower.pop()
  return lower.concat(upper)
}

/** Normalises a rectangle so that −45 ≤ angle < 45 (swapping the sides when needed). */
export function normalizeRect(r: RotatedRect): RotatedRect {
  let { width, height, angle } = r
  angle = ((((angle + 90) % 180) + 180) % 180) - 90 // −90 … 90
  if (angle >= 45) {
    angle -= 90
    ;[width, height] = [height, width]
  } else if (angle < -45) {
    angle += 90
    ;[width, height] = [height, width]
  }
  return { cx: r.cx, cy: r.cy, width, height, angle }
}

/** Minimum-area enclosing rectangle of a point set (rotating calipers over the hull edges). */
export function minAreaRect(points: Pt[]): RotatedRect | null {
  const hull = convexHull(points)
  if (hull.length === 0) return null
  if (hull.length < 3) {
    const xs = hull.map((p) => p[0])
    const ys = hull.map((p) => p[1])
    const x0 = Math.min(...xs)
    const y0 = Math.min(...ys)
    const x1 = Math.max(...xs)
    const y1 = Math.max(...ys)
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, width: x1 - x0, height: y1 - y0, angle: 0 }
  }
  let best: RotatedRect | null = null
  let bestArea = Infinity
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]!
    const b = hull[(i + 1) % hull.length]!
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < 1e-9) continue
    const ux = (b[0] - a[0]) / len
    const uy = (b[1] - a[1]) / len
    let minU = Infinity
    let maxU = -Infinity
    let minV = Infinity
    let maxV = -Infinity
    for (const p of hull) {
      const u = p[0] * ux + p[1] * uy
      const v = -p[0] * uy + p[1] * ux
      if (u < minU) minU = u
      if (u > maxU) maxU = u
      if (v < minV) minV = v
      if (v > maxV) maxV = v
    }
    const area = (maxU - minU) * (maxV - minV)
    if (area < bestArea) {
      bestArea = area
      const mu = (minU + maxU) / 2
      const mv = (minV + maxV) / 2
      best = { cx: mu * ux - mv * uy, cy: mu * uy + mv * ux, width: maxU - minU, height: maxV - minV, angle: (Math.atan2(uy, ux) * 180) / Math.PI }
    }
  }
  return best ? normalizeRect(best) : null
}

/** Corners of a rectangle (top-left, top-right, bottom-right, bottom-left of the upright item). */
export function rectCorners(r: RotatedRect): Pt[] {
  const a = (r.angle * Math.PI) / 180
  const ux = Math.cos(a)
  const uy = Math.sin(a)
  const hw = r.width / 2
  const hh = r.height / 2
  const at = (su: number, sv: number): Pt => [r.cx + su * hw * ux - sv * hh * uy, r.cy + su * hw * uy + sv * hh * ux]
  return [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)]
}

// ---- Side refinement -------------------------------------------------------------------------

/** How far each side is searched for the real edge (mm, both ways). */
const REFINE_MM = 8
/** A step counts as the edge when it is at least this share of the strongest step in its profile. */
const EDGE_SHARE = 0.3

function bilinear(g: GrayImage, x: number, y: number): number {
  const { width: w, height: h, data } = g
  const xc = Math.min(w - 1.001, Math.max(0, x - 0.5))
  const yc = Math.min(h - 1.001, Math.max(0, y - 0.5))
  const x0 = Math.floor(xc)
  const y0 = Math.floor(yc)
  const fx = xc - x0
  const fy = yc - y0
  const i = y0 * w + x0
  return (data[i]! * (1 - fx) + data[i + 1]! * fx) * (1 - fy) + (data[i + w]! * (1 - fx) + data[i + w + 1]! * fx) * fy
}

/**
 * Moves each side of the rough rectangle to the strongest edge near it. The
 * mask can run wide where the lid does not lie flat around a thick card (a
 * soft grey halo of several millimetres) or narrow on a faint side; across
 * the side, the object's own edge is the steepest step. Per side the median
 * position over many profiles is used; a side without a clear step stays.
 */
export function refineSides(g: GrayImage, r: RotatedRect, pxPerMm: number, minStep: number, lidAt: (x: number, y: number) => number = () => 255): RotatedRect {
  const a = (r.angle * Math.PI) / 180
  const ux = Math.cos(a)
  const uy = Math.sin(a)
  // Outward normals of top, right, bottom, left (upright item) and the half-extent along them.
  const sides: { nx: number; ny: number; half: number; along: number; ax: number; ay: number }[] = [
    { nx: uy, ny: -ux, half: r.height / 2, along: r.width, ax: ux, ay: uy },
    { nx: ux, ny: uy, half: r.width / 2, along: r.height, ax: -uy, ay: ux },
    { nx: -uy, ny: ux, half: r.height / 2, along: r.width, ax: ux, ay: uy },
    { nx: -ux, ny: -uy, half: r.width / 2, along: r.height, ax: -uy, ay: ux }
  ]
  const shift: number[] = []
  const step = 0.5
  for (const sd of sides) {
    const out = REFINE_MM * pxPerMm
    const inn = Math.min(REFINE_MM * pxPerMm, sd.half * 0.6)
    const n = Math.max(6, Math.floor(sd.along / pxPerMm))
    const found: number[] = []
    const steps: number[] = []
    for (let k = 0; k <= n; k++) {
      const t = k / n - 0.5
      if (Math.abs(t) > 0.38) continue
      const bx = r.cx + sd.nx * sd.half + sd.ax * t * sd.along
      const by = r.cy + sd.ny * sd.half + sd.ay * t * sd.along
      const prof: number[] = []
      for (let d = -inn; d <= out; d += step) prof.push(bilinear(g, bx + sd.nx * d, by + sd.ny * d))
      const sm = prof.map((_v, i) => (prof[Math.max(0, i - 1)]! + 2 * prof[i]! + prof[Math.min(prof.length - 1, i + 1)]!) / 4)
      // Step size across about 1 mm.
      const span = Math.max(2, Math.round((0.6 * pxPerMm) / step))
      const diffs = sm.map((_v, i) => (i >= span && i < sm.length - span ? Math.abs(sm[i + span]! - sm[i - span]!) : 0))
      const strongest = Math.max(...diffs)
      if (strongest < minStep) continue
      // The outermost clear step: printed content inside can be stronger than a light card's own edge.
      const need = Math.max(minStep, EDGE_SHARE * strongest)
      let best = -1
      for (let i = diffs.length - 2; i >= 1; i--) {
        if (diffs[i]! < need || diffs[i]! < diffs[i - 1]! || diffs[i]! < diffs[i + 1]!) continue
        // The inner side must clearly be object, not a soft halo of the lid around it.
        const di = -inn + Math.max(0, i - 2 * span) * step
        const inner = sm[Math.max(0, i - 2 * span)]!
        if (Math.abs(inner - lidAt(bx + sd.nx * di, by + sd.ny * di)) >= 2 * minStep) {
          best = i
          break
        }
      }
      if (best < 0) continue
      found.push(-inn + best * step)
      steps.push(diffs[best]!)
    }
    // Most profiles must agree on a step for the side to move.
    shift.push(found.length >= 0.5 * Math.max(1, n * 0.76) ? median(found) : 0)
  }
  const [top, right, bottom, left] = shift as [number, number, number, number]
  const width = r.width + right + left
  const height = r.height + top + bottom
  if (width < 1 || height < 1) return r
  // Centre moves by half the difference of opposite shifts, along each axis of the item.
  const du = (right - left) / 2
  const dv = (bottom - top) / 2
  return { cx: r.cx + du * ux - dv * uy, cy: r.cy + du * uy + dv * ux, width, height, angle: r.angle }
}

// ---- Detection -------------------------------------------------------------------------------

/**
 * Finds the object on a full-glass scan. `dpi` is the resolution of `input`
 * (any downscaled copy: pass the scan dpi times the scale). The result is in
 * pixels of `input`.
 */
export function detectObject(input: GrayImage, dpi: number, maxSide = OBJECT_ANALYSIS_MAX_SIDE): ObjectDetection {
  const g = fitGray(input, maxSide)
  const scale = input.width / g.width
  const effDpi = (dpi > 0 && Number.isFinite(dpi) ? dpi : 300) / scale
  const pxPerMm = effDpi / 25.4
  const { width: w, height: h, data } = g
  const model = lidModel(g, pxPerMm)
  const T = Math.max(6, Math.round(4 * model.noise))

  // Foreground: differs from the lid (either way).
  const fg = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) fg[i] = Math.abs(data[i]! - model.level[i]!) > T ? 1 : 0

  // Frame strips: a border mostly foreground loses its typical run depth.
  const maxDepth = Math.max(1, Math.round(EDGE_STRIP_MAX_MM * pxPerMm))
  const strip = (len: number, at: (i: number, d: number) => number): void => {
    const runs: number[] = []
    let covered = 0
    for (let i = 0; i < len; i++) {
      let d = 0
      while (d < maxDepth && fg[at(i, d)]) d++
      if (d > 0) covered++
      runs.push(d)
    }
    if (covered < EDGE_STRIP_SHARE * len) return
    const depth = Math.min(maxDepth, median(runs) + 1)
    for (let i = 0; i < len; i++) for (let d = 0; d < depth; d++) fg[at(i, d)] = 0
  }
  strip(w, (i, d) => d * w + i)
  strip(w, (i, d) => (h - 1 - d) * w + i)
  strip(h, (i, d) => i * w + d)
  strip(h, (i, d) => i * w + (w - 1 - d))
  // Partial frame strips (part of one side, often fading out): in the border zone, anything thinner
  // than 2 × FRAME_LINE_MM is removed by an opening. An item reaching into the zone is far thicker
  // and keeps its pixels there, so it still touches the edge; a strip it touches no longer becomes
  // part of its outline.
  const rl = Math.max(1, Math.round(FRAME_LINE_MM * pxPerMm))
  const opened = morph(morph(fg, w, h, rl, false), w, h, rl, true)
  for (let y = 0; y < h; y++) {
    const dy = Math.min(y, h - 1 - y)
    for (let x = 0; x < w; x++) if (Math.min(dy, x, w - 1 - x) < maxDepth) fg[y * w + x] = opened[y * w + x]!
  }

  // Specks out, and frame artefacts: regions lying entirely in the border zone (see borderOnly).
  const speck = SPECK_MM * pxPerMm
  const raw = regions(fg, w, h)
  const keepLabel = new Uint8Array(raw.list.length + 1)
  const inBorder = borderOnly(raw.labels, raw.list.length, w, h, maxDepth)
  for (const r of raw.list) if (Math.max(r.x1 - r.x0, r.y1 - r.y0) >= speck && !inBorder[r.label]) keepLabel[r.label] = 1
  const clean = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) clean[i] = keepLabel[raw.labels[i]!]!

  const fallbackFrame = (): ObjectDetection => {
    const rect = { cx: input.width / 2, cy: input.height / 2, width: input.width, height: input.height, angle: 0 }
    return {
      method: 'none',
      rect,
      mm: { cx: rect.cx / (pxPerMm * scale), cy: rect.cy / (pxPerMm * scale), width: rect.width / (pxPerMm * scale), height: rect.height / (pxPerMm * scale) },
      longSideAngle: input.width >= input.height ? 0 : -90,
      confidence: 0,
      reliable: false,
      fill: 0,
      sideSupport: [0, 0, 0, 0],
      sideContrast: [0, 0, 0, 0],
      touchesEdge: false,
      empty: true,
      inkMm2: 0,
      lid: model.lid,
      noise: model.noise
    }
  }

  // Close, fill holes, group.
  const rc = Math.max(1, Math.round(CLOSE_MM * pxPerMm))
  const closed = fillHoles(morph(morph(clean, w, h, rc, true), w, h, rc, false), w, h)
  const { list, labels } = regions(closed, w, h)
  if (!list.length) return fallbackFrame()
  const main = list.reduce((a, b) => (b.area > a.area ? b : a))
  const inGroup = new Uint8Array(list.length + 1)
  inGroup[main.label] = 1
  const near = GROUP_MM * pxPerMm
  let gx0 = main.x0
  let gy0 = main.y0
  let gx1 = main.x1
  let gy1 = main.y1
  for (let changed = true; changed; ) {
    changed = false
    for (const r of list) {
      if (inGroup[r.label]) continue
      if (r.x1 >= gx0 - near && r.x0 <= gx1 + near && r.y1 >= gy0 - near && r.y0 <= gy1 + near) {
        inGroup[r.label] = 1
        gx0 = Math.min(gx0, r.x0)
        gy0 = Math.min(gy0, r.y0)
        gx1 = Math.max(gx1, r.x1)
        gy1 = Math.max(gy1, r.y1)
        changed = true
      }
    }
  }
  // Hull points: the outer pixel corners of each row of the group.
  const pts: Pt[] = []
  let area = 0
  /** Contrast-weighted ink of the group's own foreground (before closing), in black-equivalent pixels. */
  let ink = 0
  for (let y = gy0; y < gy1; y++) {
    let left = -1
    let right = -1
    for (let x = gx0; x < gx1; x++) {
      const i = y * w + x
      if (inGroup[labels[i]!]) {
        area++
        if (clean[i]) ink += Math.abs(data[i]! - model.level[i]!) / 255
        if (left < 0) left = x
        right = x
      }
    }
    if (left >= 0) pts.push([left + 0.5, y + 0.5], [right + 0.5, y + 0.5])
  }
  const rough = minAreaRect(pts)
  if (!rough || rough.width < 1 || rough.height < 1) return fallbackFrame()
  // Only a filled region is refined: with a few lines of shadow and print, the steps near a side are print, not the edge.
  const found = area / (rough.width * rough.height) >= 0.6 ? refineSides(g, rough, pxPerMm, T, (x, y) => model.level[Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))]!) : rough

  // Edge evidence per side: contrast between 1 mm inside and 1 mm outside.
  const corners = rectCorners(found)
  const off = Math.max(1.5, 1 * pxPerMm)
  const sample = (x: number, y: number): number | null => {
    const xi = Math.round(x)
    const yi = Math.round(y)
    return xi >= 0 && yi >= 0 && xi < w && yi < h ? data[yi * w + xi]! : null
  }
  const sideSupport: [number, number, number, number] = [0, 0, 0, 0]
  const sideContrast: [number, number, number, number] = [0, 0, 0, 0]
  for (let s = 0; s < 4; s++) {
    const a = corners[s]!
    const b = corners[(s + 1) % 4]!
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const ux = (b[0] - a[0]) / len
    const uy = (b[1] - a[1]) / len
    // Corners run clockwise on screen, so the inward normal is (−uy, ux).
    const nx = -uy
    const ny = ux
    const n = Math.max(4, Math.floor(len / Math.max(1, pxPerMm)))
    let support = 0
    let valid = 0
    const diffs: number[] = []
    for (let k = 1; k < n; k++) {
      // Leave out the corners (rounded on cards).
      const t = k / n
      if (t < 0.08 || t > 0.92) continue
      const px = a[0] + (b[0] - a[0]) * t
      const py = a[1] + (b[1] - a[1]) * t
      const inside = sample(px + nx * off, py + ny * off)
      const outside = sample(px - nx * off, py - ny * off)
      if (inside === null || outside === null) continue
      valid++
      const lidOut = model.level[Math.round(Math.min(h - 1, Math.max(0, py - ny * off))) * w + Math.round(Math.min(w - 1, Math.max(0, px - nx * off)))]!
      diffs.push(Math.abs(inside - outside))
      // An edge: inside differs from the lid, or a shadow line sits on the side.
      let edge = Math.abs(inside - lidOut) > T
      if (!edge) {
        for (let d = -off; d <= off && !edge; d += 0.5) {
          const v = sample(px + nx * d, py + ny * d)
          if (v !== null && Math.abs(v - lidOut) > T) edge = true
        }
      }
      if (edge) support++
    }
    sideSupport[s] = valid ? support / valid : 0
    sideContrast[s] = median(diffs)
  }
  const rectArea = found.width * found.height
  const fill = clamp01(area / rectArea)
  const margin = 1 * pxPerMm
  const touchesEdge = gx0 <= margin || gy0 <= margin || gx1 >= w - margin || gy1 >= h - margin
  const widthMm = found.width / pxPerMm
  const heightMm = found.height / pxPerMm
  const sizeOk = Math.min(widthMm, heightMm) >= MIN_SIDE_MM && widthMm * heightMm <= 0.9 * (w / pxPerMm) * (h / pxPerMm)
  const supportMean = sideSupport.reduce((p, q) => p + q, 0) / 4
  const supportMin = Math.min(...sideSupport)
  let confidence = 0.5 * clamp01((fill - 0.6) / 0.35) + 0.5 * supportMean
  if (touchesEdge) confidence *= 0.6
  if (!sizeOk) confidence *= 0.3
  confidence = Math.round(confidence * 1000) / 1000
  const reliable = confidence >= MIN_RELIABLE_CONFIDENCE && supportMin >= 0.5 && !touchesEdge && sizeOk
  // A light object on a light lid may show only its shadow on two adjacent sides: the hull of that
  // L-shape (with the content inside) is still the object's rectangle, but it is never "reliable".
  const adjacent = [0, 1, 2, 3].some((s) => sideSupport[s]! >= 0.8 && sideSupport[(s + 1) % 4]! >= 0.8)
  const outlinePlausible = sizeOk && ((supportMean >= 0.45 && fill >= 0.6) || adjacent)

  let rect = found
  let method: DetectionMethod = 'outline'
  if (!reliable && !outlinePlausible) method = 'content'
  const inkMm2 = ink / (pxPerMm * pxPerMm)
  // No outline and hardly any ink: a hair, a fibre or faint smudges on the lid, not an item.
  if (method === 'content' && inkMm2 < MIN_CONTENT_INK_MM2) return fallbackFrame()
  // Not backed by a filled region (content or an L of shadow lines only): keep a margin so nothing of the item is cut off.
  if (!reliable && (method === 'content' || fill < 0.6)) {
    const m = CONTENT_MARGIN_MM * pxPerMm
    rect = { ...found, width: found.width + 2 * m, height: found.height + 2 * m }
  }
  const full: RotatedRect = { cx: rect.cx * scale, cy: rect.cy * scale, width: rect.width * scale, height: rect.height * scale, angle: rect.angle }
  const k = pxPerMm * scale
  const long = full.width >= full.height ? full.angle : full.angle + 90
  return {
    method,
    rect: full,
    mm: { cx: full.cx / k, cy: full.cy / k, width: full.width / k, height: full.height / k },
    longSideAngle: long >= 90 ? long - 180 : long,
    confidence,
    reliable,
    fill: Math.round(fill * 1000) / 1000,
    sideSupport,
    sideContrast,
    touchesEdge,
    empty: false,
    inkMm2: Math.round(inkMm2 * 10) / 10,
    lid: model.lid,
    noise: model.noise
  }
}

// ---- Upright extraction ----------------------------------------------------------------------

/** How to cut the upright item out of the full-resolution scan. */
export interface ExtractionPlan {
  /** Centre of the item in the source (px). */
  cx: number
  cy: number
  /** Rotation of the item in the source (degrees, clockwise); the copy is rotated by −angle. */
  angle: number
  /** Size of the upright copy (px). */
  width: number
  height: number
}

/**
 * Plan for a source of `source` pixels, given a detection made on an image of
 * `detected` pixels (the same scan, maybe downscaled).
 */
export function extractionPlan(det: ObjectDetection, detected: { width: number; height: number }, source: { width: number; height: number }): ExtractionPlan {
  const sx = source.width / detected.width
  const sy = source.height / detected.height
  const angle = Math.abs(det.rect.angle) < 0.05 ? 0 : det.rect.angle
  return {
    cx: det.rect.cx * sx,
    cy: det.rect.cy * sy,
    angle,
    width: Math.max(1, Math.round(det.rect.width * sx)),
    height: Math.max(1, Math.round(det.rect.height * sy))
  }
}

/**
 * The upright copy as a grayscale raster (bilinear; outside the source =
 * `fill`). The canvas renderer applies the same transform:
 * translate(W/2, H/2) · rotate(−angle) · translate(−cx, −cy).
 */
export function extractGray(src: GrayImage, plan: ExtractionPlan, fill = 255): GrayImage {
  const { width: W, height: H } = plan
  const out = new Uint8Array(W * H)
  const a = (plan.angle * Math.PI) / 180
  const c = Math.cos(a)
  const s = Math.sin(a)
  const { width: w, height: h, data } = src
  for (let v = 0; v < H; v++) {
    const dy = v + 0.5 - H / 2
    for (let u = 0; u < W; u++) {
      const dx = u + 0.5 - W / 2
      const sx = plan.cx + c * dx - s * dy - 0.5
      const sy = plan.cy + s * dx + c * dy - 0.5
      const x0 = Math.floor(sx)
      const y0 = Math.floor(sy)
      const fx = sx - x0
      const fy = sy - y0
      const px = (x: number, y: number): number => (x >= 0 && y >= 0 && x < w && y < h ? data[y * w + x]! : fill)
      out[v * W + u] = (px(x0, y0) * (1 - fx) + px(x0 + 1, y0) * fx) * (1 - fy) + (px(x0, y0 + 1) * (1 - fx) + px(x0 + 1, y0 + 1) * fx) * fy + 0.5
    }
  }
  return { width: W, height: H, data: out }
}
