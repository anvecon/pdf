/**
 * Scan image analysis (pure, unit tested; no DOM): blank page detection,
 * skew estimation and content bounds on an 8-bit grayscale raster.
 *
 * Everything runs on a downscaled copy (longer side ≤ ANALYSIS_MAX_SIDE,
 * about 100–150 dpi for A4). Sizes that matter (specks, margins, punch holes)
 * are given in millimetres and converted with the scan resolution.
 *
 * Ink is measured against a local background, not against white: the page
 * is cut into ~8 mm blocks, each block's paper level is a high percentile of
 * its pixels, and the grid is smoothed and interpolated. That absorbs grey
 * paper, uneven lighting and soft edge shadows. Dark connected regions are
 * found with hysteresis (a region of weak contrast counts only if somewhere
 * it is really dark), so faint show-through from the back of a duplex sheet
 * does not count as ink while printed text and stamps do.
 *
 * Angles: positive = clockwise on screen (y axis down), the same sense as
 * CanvasRenderingContext2D.rotate. A page whose content is turned by +θ is
 * straightened by rotating it by −θ.
 */
import type { ScanBlankSkip } from '../../../shared/scan'

export interface GrayImage {
  width: number
  height: number
  /** One byte per pixel, row-major, 0 = black. */
  data: Uint8Array
}

export interface RgbaImage {
  width: number
  height: number
  data: Uint8Array | Uint8ClampedArray
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export type BlankSensitivity = Exclude<ScanBlankSkip, 'off'>

/** Longer side of the raster the analysis works on. */
export const ANALYSIS_MAX_SIDE = 1400
/** Largest skew that is searched for and corrected (degrees). */
export const MAX_SKEW_DEG = 10
/** Smaller skew is left alone (re-encoding a page for this is not worth it). */
export const MIN_SKEW_DEG = 0.2
/** Below this confidence no correction is made (photos, pages without text lines). */
export const MIN_SKEW_CONFIDENCE = 0.3
/** Default margin kept around the content when cropping (mm). */
export const DEFAULT_CROP_MARGIN_MM = 3
/** No crop when the cropped page would keep more than this share of the area. */
export const CROP_MAX_AREA_SHARE = 0.5

// ---- Rasters --------------------------------------------------------------------------------

/** Luminance (BT.601 weights); alpha is ignored. */
export function rgbaToGray(img: RgbaImage): GrayImage {
  const n = img.width * img.height
  const d = img.data
  const out = new Uint8Array(n)
  for (let i = 0, j = 0; i < n; i++, j += 4) out[i] = (d[j]! * 77 + d[j + 1]! * 150 + d[j + 2]! * 29 + 128) >> 8
  return { width: img.width, height: img.height, data: out }
}

/** Box-filter downscale by an integer factor (edge blocks average what they have). */
export function downscaleGray(img: GrayImage, factor: number): GrayImage {
  const f = Math.max(1, Math.floor(factor))
  if (f === 1) return img
  const { width: w, height: h, data } = img
  const ow = Math.ceil(w / f)
  const oh = Math.ceil(h / f)
  const out = new Uint8Array(ow * oh)
  const acc = new Uint32Array(ow)
  const ox = new Int32Array(w)
  for (let x = 0; x < w; x++) ox[x] = (x / f) | 0
  const lastW = w - (ow - 1) * f
  for (let oy = 0; oy < oh; oy++) {
    acc.fill(0)
    const y0 = oy * f
    const y1 = Math.min(h, y0 + f)
    for (let y = y0; y < y1; y++) {
      const row = y * w
      for (let x = 0; x < w; x++) acc[ox[x]!]! += data[row + x]!
    }
    const rows = y1 - y0
    const o = oy * ow
    for (let x = 0; x < ow; x++) {
      const n = (x === ow - 1 ? lastW : f) * rows
      out[o + x] = (acc[x]! + (n >> 1)) / n
    }
  }
  return { width: ow, height: oh, data: out }
}

/** Integer box downscale so that the longer side is at most `maxSide`. */
export function fitGray(img: GrayImage, maxSide: number): GrayImage {
  const f = Math.ceil(Math.max(img.width, img.height) / maxSide)
  return f > 1 ? downscaleGray(img, f) : img
}

/**
 * Rotates by `deg` (clockwise on screen) about the centre into an
 * `outWidth` × `outHeight` raster with the same centre; uncovered pixels get
 * `fill`. Bilinear sampling.
 */
export function rotateGray(img: GrayImage, deg: number, outWidth: number, outHeight: number, fill: number): GrayImage {
  const { width: w, height: h, data } = img
  const out = new Uint8Array(outWidth * outHeight)
  const a = (deg * Math.PI) / 180
  const c = Math.cos(a)
  const s = Math.sin(a)
  const cx = w / 2 - 0.5
  const cy = h / 2 - 0.5
  for (let v = 0; v < outHeight; v++) {
    const dy = v + 0.5 - outHeight / 2
    for (let u = 0; u < outWidth; u++) {
      const dx = u + 0.5 - outWidth / 2
      const sx = c * dx + s * dy + cx
      const sy = -s * dx + c * dy + cy
      const x0 = Math.floor(sx)
      const y0 = Math.floor(sy)
      const fx = sx - x0
      const fy = sy - y0
      const px = (x: number, y: number): number => (x >= 0 && y >= 0 && x < w && y < h ? data[y * w + x]! : fill)
      const top = px(x0, y0) * (1 - fx) + px(x0 + 1, y0) * fx
      const bot = px(x0, y0 + 1) * (1 - fx) + px(x0 + 1, y0 + 1) * fx
      out[v * outWidth + u] = top * (1 - fy) + bot * fy + 0.5
    }
  }
  return { width: outWidth, height: outHeight, data: out }
}

// ---- Background and contrast ----------------------------------------------------------------

export interface PageAnalysis {
  /** The raster analysed (downscaled). */
  gray: GrayImage
  /** Analysis pixels per millimetre. */
  pxPerMm: number
  /** Paper level of the page (0–255). */
  paper: number
  /** Estimated noise of the paper (standard deviation, grey levels). */
  noise: number
  /** Per pixel: how much darker than the local background (0–255). */
  contrast: Uint8Array
}

const BLOCK_MM = 8
/** Blocks this close to the border keep their own (possibly dark) level: scanner edge shadows are background. */
const EDGE_KEEP_MM = 5
/** A block darker than the paper by more than this is content (a dark card, a photo), not lighting. */
const SHADOW_LIMIT = 48
/** Margin band used for the paper level and the noise estimate. */
const INNER_MM = 15
/** Dark runs reaching in from the border, up to this deep, are scanner edges / shadows and get no contrast. */
export const EDGE_RUN_MM = 6
const EDGE_RUN_LEVEL = 12

function percentileOfHist(hist: Uint32Array, count: number, p: number): number {
  const target = count * p
  let acc = 0
  for (let v = 0; v < 256; v++) {
    acc += hist[v]!
    if (acc >= target) return v
  }
  return 255
}

/** Margin (px) of `mm`, capped at `share` of each side. */
function marginPx(a: { gray: GrayImage; pxPerMm: number }, mm: number, share: number): { x: number; y: number } {
  return {
    x: Math.round(Math.min(mm * a.pxPerMm, a.gray.width * share)),
    y: Math.round(Math.min(mm * a.pxPerMm, a.gray.height * share))
  }
}

/**
 * Prepares a page for the detectors. `dpi` is the resolution of `input`;
 * the raster is downscaled to `maxSide` first.
 */
export function analyseGray(input: GrayImage, dpi: number, maxSide = ANALYSIS_MAX_SIDE): PageAnalysis {
  const gray = fitGray(input, maxSide)
  const effDpi = (dpi > 0 && Number.isFinite(dpi) ? dpi : 300) * (gray.width / input.width)
  const pxPerMm = effDpi / 25.4
  const { width: w, height: h, data } = gray

  // Block paper levels (90th percentile).
  const B = Math.min(64, Math.max(8, Math.round(BLOCK_MM * pxPerMm)))
  const gw = Math.ceil(w / B)
  const gh = Math.ceil(h / B)
  const grid = new Float64Array(gw * gh)
  const hist = new Uint32Array(256)
  for (let by = 0; by < gh; by++) {
    for (let bx = 0; bx < gw; bx++) {
      hist.fill(0)
      const x0 = bx * B
      const y0 = by * B
      const x1 = Math.min(w, x0 + B)
      const y1 = Math.min(h, y0 + B)
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) hist[data[y * w + x]!]!++
      grid[by * gw + bx] = percentileOfHist(hist, (x1 - x0) * (y1 - y0), 0.9)
    }
  }

  // Paper level: median of the inner blocks.
  const inner = marginPx({ gray, pxPerMm }, INNER_MM, 0.15)
  const innerVals: number[] = []
  for (let by = 0; by < gh; by++) {
    for (let bx = 0; bx < gw; bx++) {
      const cx = (bx + 0.5) * B
      const cy = (by + 0.5) * B
      if (cx >= inner.x && cx <= w - inner.x && cy >= inner.y && cy <= h - inner.y) innerVals.push(grid[by * gw + bx]!)
    }
  }
  if (!innerVals.length) for (const v of grid) innerVals.push(v)
  innerVals.sort((p, q) => p - q)
  const paper = innerVals[innerVals.length >> 1] ?? 255

  // Dark blocks away from the border are content: use the paper level there.
  const keep = EDGE_KEEP_MM * pxPerMm
  for (let by = 0; by < gh; by++) {
    for (let bx = 0; bx < gw; bx++) {
      const cx = (bx + 0.5) * B
      const cy = (by + 0.5) * B
      const nearEdge = cx < keep || cy < keep || cx > w - keep || cy > h - keep
      const i = by * gw + bx
      if (!nearEdge && paper - grid[i]! > SHADOW_LIMIT) grid[i] = paper
    }
  }

  // 3×3 max (blocks dense with text read a little dark), then interpolate between block centres.
  const dil = new Float64Array(gw * gh)
  for (let by = 0; by < gh; by++) {
    for (let bx = 0; bx < gw; bx++) {
      let m = 0
      for (let yy = Math.max(0, by - 1); yy <= Math.min(gh - 1, by + 1); yy++)
        for (let xx = Math.max(0, bx - 1); xx <= Math.min(gw - 1, bx + 1); xx++) m = Math.max(m, grid[yy * gw + xx]!)
      dil[by * gw + bx] = m
    }
  }
  const colI = new Int32Array(w)
  const colF = new Float64Array(w)
  for (let x = 0; x < w; x++) {
    const g = Math.min(gw - 1, Math.max(0, (x + 0.5) / B - 0.5))
    colI[x] = Math.min(gw - 2, Math.floor(g))
    colF[x] = gw > 1 ? g - colI[x]! : 0
    if (gw === 1) colI[x] = 0
  }
  const contrast = new Uint8Array(w * h)
  // Residual (background − pixel) of the inner area, offset by 128, for the noise estimate.
  hist.fill(0)
  let count = 0
  for (let y = 0; y < h; y++) {
    const innerRow = y >= inner.y && y < h - inner.y
    const g = Math.min(gh - 1, Math.max(0, (y + 0.5) / B - 0.5))
    const r0 = gh > 1 ? Math.min(gh - 2, Math.floor(g)) : 0
    const fy = gh > 1 ? g - r0 : 0
    const r1 = gh > 1 ? r0 + 1 : 0
    for (let x = 0; x < w; x++) {
      const c0 = colI[x]!
      const c1 = gw > 1 ? c0 + 1 : 0
      const fx = colF[x]!
      const top = dil[r0 * gw + c0]! * (1 - fx) + dil[r0 * gw + c1]! * fx
      const bot = dil[r1 * gw + c0]! * (1 - fx) + dil[r1 * gw + c1]! * fx
      const bg = top * (1 - fy) + bot * fy
      const d = bg - data[y * w + x]!
      contrast[y * w + x] = d <= 0 ? 0 : d >= 255 ? 255 : d + 0.5
      if (innerRow && x >= inner.x && x < w - inner.x && d > -40 && d < 40) {
        hist[Math.round(d) + 128]!++
        count++
      }
    }
  }

  // Noise: median absolute deviation of the residual (paper pixels dominate it).
  let noise = 1
  if (count > 0) {
    const med = percentileOfHist(hist, count, 0.5)
    const dev = new Uint32Array(256)
    for (let v = 0; v < 256; v++) dev[Math.abs(v - med)]! += hist[v]!
    noise = Math.min(10, Math.max(0.5, 1.4826 * percentileOfHist(dev, count, 0.5)))
  }

  // Scanner edges: dark runs from the border inwards (rows, then columns).
  const run = Math.max(1, Math.round(EDGE_RUN_MM * pxPerMm))
  for (let y = 0; y < h; y++) {
    const row = y * w
    for (let x = 0; x < Math.min(run, w) && contrast[row + x]! >= EDGE_RUN_LEVEL; x++) contrast[row + x] = 0
    for (let x = w - 1; x >= Math.max(0, w - run) && contrast[row + x]! >= EDGE_RUN_LEVEL; x--) contrast[row + x] = 0
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < Math.min(run, h) && contrast[y * w + x]! >= EDGE_RUN_LEVEL; y++) contrast[y * w + x] = 0
    for (let y = h - 1; y >= Math.max(0, h - run) && contrast[y * w + x]! >= EDGE_RUN_LEVEL; y--) contrast[y * w + x] = 0
  }
  return { gray, pxPerMm, paper, noise, contrast }
}

// ---- Connected components -------------------------------------------------------------------

interface Component {
  area: number
  x0: number
  y0: number
  /** Exclusive. */
  x1: number
  y1: number
  cx: number
  cy: number
  /** Strongest contrast inside. */
  peak: number
  /** Pixels at least `high` dark, and their bounding box (exclusive end): the mark without its faint halo. */
  core: number
  kx0: number
  ky0: number
  kx1: number
  ky1: number
}

interface Thresholds {
  /** Region grows over pixels at least this much darker than the background. */
  low: number
  /** ... and counts only if some pixel is at least this much darker. */
  high: number
}

function thresholds(a: PageAnalysis, low: number, high: number): Thresholds {
  return { low: Math.max(low, Math.round(3 * a.noise)), high: Math.max(high, Math.round(6 * a.noise)) }
}

/** 8-connected regions of contrast ≥ t.low; labels[i] = component index + 1 (0 = none). Regions without a pixel ≥ t.high are dropped. */
function findComponents(a: PageAnalysis, t: Thresholds): { list: Component[]; labels: Int32Array } {
  const { width: w, height: h } = a.gray
  const con = a.contrast
  const labels = new Int32Array(w * h)
  const stack = new Int32Array(w * h)
  const list: Component[] = []
  const dropped: number[] = []
  let next = 1
  for (let start = 0; start < w * h; start++) {
    if (labels[start] !== 0 || con[start]! < t.low) continue
    const label = next++
    let sp = 0
    stack[sp++] = start
    labels[start] = label
    let area = 0
    let x0 = w
    let y0 = h
    let x1 = 0
    let y1 = 0
    let sx = 0
    let sy = 0
    let peak = 0
    let core = 0
    let kx0 = w
    let ky0 = h
    let kx1 = 0
    let ky1 = 0
    while (sp > 0) {
      const p = stack[--sp]!
      const y = (p / w) | 0
      const x = p - y * w
      area++
      sx += x
      sy += y
      if (x < x0) x0 = x
      if (x >= x1) x1 = x + 1
      if (y < y0) y0 = y
      if (y >= y1) y1 = y + 1
      const c = con[p]!
      if (c > peak) peak = c
      if (c >= t.high) {
        core++
        if (x < kx0) kx0 = x
        if (x >= kx1) kx1 = x + 1
        if (y < ky0) ky0 = y
        if (y >= ky1) ky1 = y + 1
      }
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= h) continue
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= w) continue
          const q = yy * w + xx
          if (labels[q] === 0 && con[q]! >= t.low) {
            labels[q] = label
            stack[sp++] = q
          }
        }
      }
    }
    list.push({ area, x0, y0, x1, y1, cx: sx / area, cy: sy / area, peak, core, kx0, ky0, kx1, ky1 })
    if (peak < t.high) dropped.push(label)
  }
  // Keep indices stable; dropped components are marked with area 0.
  for (const label of dropped) list[label - 1]!.area = 0
  return { list, labels }
}

const extentMm = (c: Component, pxPerMm: number): number => Math.max(c.x1 - c.x0, c.y1 - c.y0) / pxPerMm
/** Extent of the dark core only (a speck lying on faint show-through stays a speck). */
const coreExtentMm = (c: Component, pxPerMm: number): number => Math.max(c.kx1 - c.kx0, c.ky1 - c.ky0) / pxPerMm

// ---- Blank pages ----------------------------------------------------------------------------

interface BlankLevel {
  low: number
  high: number
  /** Smaller marks are dust. */
  minExtentMm: number
  /** Ink area (mm²) that makes a page not blank. */
  areaMm2: number
  /** Number of marks that makes a page not blank. */
  marks: number
}

/** 'low' = conservative (only nearly empty pages are blank), 'high' = aggressive. */
const BLANK_LEVELS: Readonly<Record<BlankSensitivity, BlankLevel>> = {
  low: { low: 24, high: 50, minExtentMm: 0.8, areaMm2: 1.5, marks: 3 },
  normal: { low: 30, high: 64, minExtentMm: 0.8, areaMm2: 3, marks: 5 },
  high: { low: 36, high: 80, minExtentMm: 1.0, areaMm2: 6, marks: 8 }
}

/** Marks whose centre lies in this border band are ignored (punch holes at 12 ± 1 mm, edge shadows). */
const BLANK_MARGIN_MM = 15

export interface BlankResult {
  blank: boolean
  /** max(ink area / area limit, marks / mark limit) of the sensitivity: blank when < 1. */
  score: number
  /** Ink area of the counted marks (mm², pixels at the strong threshold). */
  inkMm2: number
  /** Number of counted marks. */
  marks: number
  paper: number
  noise: number
}

export function detectBlank(a: PageAnalysis, sensitivity: BlankSensitivity): BlankResult {
  const level = BLANK_LEVELS[sensitivity]
  const { list } = findComponents(a, thresholds(a, level.low, level.high))
  const m = marginPx(a, BLANK_MARGIN_MM, 0.12)
  const { width: w, height: h } = a.gray
  let ink = 0
  let marks = 0
  for (const c of list) {
    if (!c.area || c.cx < m.x || c.cy < m.y || c.cx > w - m.x || c.cy > h - m.y) continue
    if (coreExtentMm(c, a.pxPerMm) < level.minExtentMm) continue
    ink += c.core
    marks++
  }
  const inkMm2 = ink / (a.pxPerMm * a.pxPerMm)
  const score = Math.max(inkMm2 / level.areaMm2, marks / level.marks)
  return { blank: score < 1, score, inkMm2, marks, paper: a.paper, noise: a.noise }
}

/** One counted mark of the blank check, in mm (for diagnostics and threshold tuning). */
export interface BlankMark {
  xMm: number
  yMm: number
  widthMm: number
  heightMm: number
  coreMm2: number
  peak: number
}

/** The marks detectBlank counts at `sensitivity` (diagnostics). */
export function blankMarks(a: PageAnalysis, sensitivity: BlankSensitivity): BlankMark[] {
  const level = BLANK_LEVELS[sensitivity]
  const { list } = findComponents(a, thresholds(a, level.low, level.high))
  const m = marginPx(a, BLANK_MARGIN_MM, 0.12)
  const { width: w, height: h } = a.gray
  const k = a.pxPerMm
  return list
    .filter((c) => c.area && c.cx >= m.x && c.cy >= m.y && c.cx <= w - m.x && c.cy <= h - m.y && coreExtentMm(c, k) >= level.minExtentMm)
    .map((c) => ({ xMm: c.kx0 / k, yMm: c.ky0 / k, widthMm: (c.kx1 - c.kx0) / k, heightMm: (c.ky1 - c.ky0) / k, coreMm2: c.core / (k * k), peak: c.peak }))
}

// ---- Skew -----------------------------------------------------------------------------------

const DOC = { low: 30, high: 64 }
const SKEW_MARGIN_MM = 10
const MAX_SKEW_POINTS = 80000

export interface SkewResult {
  /** Estimated rotation of the content (degrees, clockwise positive). */
  angle: number
  /** 0–1: how much the best angle stands out from the others. */
  confidence: number
  /** Should the page be straightened (confident, |angle| ≥ MIN_SKEW_DEG, within range)? */
  correct: boolean
  /** Ink pixels used. */
  points: number
}

/**
 * Projection profiles: for each candidate angle the text-like ink pixels are
 * projected onto the axis perpendicular to the would-be text lines; the sum
 * of squared bin counts peaks when the lines are aligned. 0.25° steps over
 * ±10°, then 0.02° steps around the best, then a parabola through the top
 * three. Large blobs (photos, logos, tables) and very tall marks (vertical
 * rules) are left out.
 */
export function estimateSkew(a: PageAnalysis): SkewResult {
  const none = (points: number, confidence = 0, angle = 0): SkewResult => ({ angle, confidence, correct: false, points })
  const { width: w, height: h } = a.gray
  const { list, labels } = findComponents(a, thresholds(a, DOC.low, DOC.high))
  const m = marginPx(a, SKEW_MARGIN_MM, 0.1)
  const mm2 = a.pxPerMm * a.pxPerMm
  const use = new Uint8Array(list.length + 1)
  let comps = 0
  let total = 0
  list.forEach((c, i) => {
    if (!c.area || c.cx < m.x || c.cy < m.y || c.cx > w - m.x || c.cy > h - m.y) return
    if (extentMm(c, a.pxPerMm) < 0.5 || c.area / mm2 > 300 || (c.y1 - c.y0) / a.pxPerMm > 15) return
    use[i + 1] = 1
    comps++
    total += c.area
  })
  if (comps < 12 || total < 300) return none(total)

  const stride = Math.max(1, Math.ceil(total / MAX_SKEW_POINTS))
  const n = Math.ceil(total / stride)
  const xs = new Float32Array(n)
  const ys = new Float32Array(n)
  let k = 0
  let seen = 0
  for (let p = 0; p < w * h; p++) {
    const l = labels[p]!
    if (!l || !use[l]) continue
    if (seen++ % stride !== 0 || k >= n) continue
    const y = (p / w) | 0
    xs[k] = p - y * w - w / 2
    ys[k] = y - h / 2
    k++
  }
  const maxR = Math.ceil(Math.hypot(w, h) / 2) + 2
  const bins = new Float64Array(2 * maxR + 1)
  const score = (deg: number): number => {
    const r = (deg * Math.PI) / 180
    const s = Math.sin(r)
    const c = Math.cos(r)
    bins.fill(0)
    const off = maxR + 0.5
    for (let i = 0; i < k; i++) bins[(ys[i]! * c - xs[i]! * s + off) | 0]!++
    let sum = 0
    for (let i = 0; i < bins.length; i++) sum += bins[i]! * bins[i]!
    return sum
  }

  const coarse: { deg: number; s: number }[] = []
  for (let deg = -MAX_SKEW_DEG; deg <= MAX_SKEW_DEG + 1e-9; deg += 0.25) coarse.push({ deg, s: score(deg) })
  const sorted = coarse.map((c) => c.s).sort((p, q) => p - q)
  const median = sorted[sorted.length >> 1]!
  let best = coarse[0]!
  for (const c of coarse) if (c.s > best.s) best = c
  const confidence = best.s > 0 ? (best.s - median) / best.s : 0

  let fineBest = best.deg
  let fineScore = best.s
  const fine = new Map<number, number>()
  for (let i = -13; i <= 13; i++) {
    const deg = best.deg + i * 0.02
    const s = score(deg)
    fine.set(i, s)
    if (s > fineScore) {
      fineScore = s
      fineBest = deg
    }
  }
  // Parabola through the best fine step and its neighbours.
  const bi = Math.round((fineBest - best.deg) / 0.02)
  const sl = fine.get(bi - 1)
  const sr = fine.get(bi + 1)
  let angle = fineBest
  if (sl !== undefined && sr !== undefined) {
    const den = sl - 2 * fineScore + sr
    if (den < 0) angle += (0.02 * 0.5 * (sl - sr)) / den
  }
  angle = Math.round(angle * 100) / 100
  const atEdge = Math.abs(best.deg) >= MAX_SKEW_DEG - 0.25
  if (atEdge || confidence < MIN_SKEW_CONFIDENCE) return none(k, confidence, angle)
  return { angle, confidence, correct: Math.abs(angle) >= MIN_SKEW_DEG, points: k }
}

// ---- Content bounds -------------------------------------------------------------------------

/** Marks touching the border that are at most this thick are edge shadows / scanner borders. */
const EDGE_SHADOW_MM = 6
const MIN_MARK_MM = 0.8
const MIN_CROP_MM = 10
/** Marks with at least this much dark core (mm²) define the content box ... */
const SIGNIFICANT_MARK_MM2 = 1.5
/** ... smaller marks are added only within this distance of it (mm). */
const NEAR_MARK_MM = 10

export interface BoundsResult {
  /** Bounding box of the content (analysis px), null when there is none. */
  content: Rect | null
  /** Content plus margin, clamped to the raster. */
  box: Rect | null
  /** Is cropping to `box` worthwhile (content found and the page clearly shrinks)? */
  crop: boolean
}

/**
 * Bounding box of the content for crop-to-content. `snapToEdge`: content
 * within the erased edge band of a border is extended to that border.
 */
export function findContentBounds(a: PageAnalysis, marginMm = DEFAULT_CROP_MARGIN_MM, snapToEdge = true): BoundsResult {
  const { width: w, height: h } = a.gray
  const { list } = findComponents(a, thresholds(a, DOC.low, DOC.high))
  const edge = EDGE_SHADOW_MM * a.pxPerMm
  const mm2 = a.pxPerMm * a.pxPerMm
  const marks = list.filter((c) => {
    if (!c.area || coreExtentMm(c, a.pxPerMm) < MIN_MARK_MM) return false
    const bw = c.x1 - c.x0
    const bh = c.y1 - c.y0
    return !(((c.x0 <= 1 || c.x1 >= w - 1) && bw <= edge) || ((c.y0 <= 1 || c.y1 >= h - 1) && bh <= edge))
  })
  // The box comes from substantial marks; small ones (dust, a stray dot on the lid) join only when near it.
  const big = marks.filter((c) => c.core / mm2 >= SIGNIFICANT_MARK_MM2)
  let x0 = w
  let y0 = h
  let x1 = 0
  let y1 = 0
  const add = (c: Component): void => {
    x0 = Math.min(x0, c.x0)
    y0 = Math.min(y0, c.y0)
    x1 = Math.max(x1, c.x1)
    y1 = Math.max(y1, c.y1)
  }
  for (const c of big.length ? big : marks) add(c)
  if (big.length) {
    const near = NEAR_MARK_MM * a.pxPerMm
    const [bx0, by0, bx1, by1] = [x0 - near, y0 - near, x1 + near, y1 + near]
    for (const c of marks) if (c.x1 >= bx0 && c.x0 <= bx1 && c.y1 >= by0 && c.y0 <= by1) add(c)
  }
  if (x1 <= x0 || y1 <= y0) return { content: null, box: null, crop: false }
  if (snapToEdge) {
    // Content this close to the border may continue into the erased edge band: keep up to the border.
    const snap = (EDGE_RUN_MM + 1) * a.pxPerMm
    if (x0 <= snap) x0 = 0
    if (y0 <= snap) y0 = 0
    if (x1 >= w - snap) x1 = w
    if (y1 >= h - snap) y1 = h
  }
  const content = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
  const mg = Math.max(0, marginMm) * a.pxPerMm
  // At least MIN_CROP_MM each way, grown around the centre.
  const minSide = MIN_CROP_MM * a.pxPerMm
  let bx0 = x0 - mg
  let bx1 = x1 + mg
  let by0 = y0 - mg
  let by1 = y1 + mg
  if (bx1 - bx0 < minSide) {
    const c = (bx0 + bx1) / 2
    bx0 = c - minSide / 2
    bx1 = c + minSide / 2
  }
  if (by1 - by0 < minSide) {
    const c = (by0 + by1) / 2
    by0 = c - minSide / 2
    by1 = c + minSide / 2
  }
  bx0 = Math.max(0, Math.floor(bx0))
  by0 = Math.max(0, Math.floor(by0))
  bx1 = Math.min(w, Math.ceil(bx1))
  by1 = Math.min(h, Math.ceil(by1))
  const box = { x: bx0, y: by0, width: bx1 - bx0, height: by1 - by0 }
  return { content, box, crop: box.width * box.height <= CROP_MAX_AREA_SHARE * w * h }
}

// ---- Plan for one page ----------------------------------------------------------------------

export interface CleanupSteps {
  skipBlank: ScanBlankSkip
  deskew: boolean
  cropToContent: boolean
  /** Margin around the content when cropping (mm). */
  cropMarginMm?: number
}

export interface PagePlan {
  /** Blank page check (null when off). */
  blank: BlankResult | null
  /** Skew estimate (null when off or the page is blank). */
  skew: SkewResult | null
  /** Rotation to apply in degrees (clockwise positive); 0 = none. */
  rotation: number
  /** Full-resolution raster after rotation: the original size, grown only as far as needed to keep the content. */
  frame: { width: number; height: number }
  /** Crop inside the frame (full resolution), null = none. */
  crop: Rect | null
  /** Grey level for areas the rotation uncovers (the paper level). */
  fill: number
  /** Does the page have to be re-rendered (rotation or crop)? */
  changed: boolean
}

/**
 * Runs the enabled steps for one page. `gray` is any downscaled copy of the
 * page; `page` is the full-resolution size and the scan dpi. Coordinates in
 * the result are full resolution.
 */
export function planPageCleanup(gray: GrayImage, page: { width: number; height: number; dpi: number }, steps: CleanupSteps): PagePlan {
  const a = analyseGray(gray, page.dpi * (gray.width / page.width))
  const sx = page.width / a.gray.width
  const sy = page.height / a.gray.height
  const plan: PagePlan = {
    blank: null,
    skew: null,
    rotation: 0,
    frame: { width: page.width, height: page.height },
    crop: null,
    fill: Math.round(a.paper),
    changed: false
  }
  if (steps.skipBlank !== 'off') {
    plan.blank = detectBlank(a, steps.skipBlank)
    if (plan.blank.blank) return plan
  }
  let target = a
  let tsx = sx
  let tsy = sy
  if (steps.deskew) {
    plan.skew = estimateSkew(a)
    if (plan.skew.correct) {
      const rot = -plan.skew.angle
      plan.rotation = rot
      // Grow the frame only if the rotated content would not fit the original size.
      const content = findContentBounds(a, 1, false).box
      let fw = a.gray.width
      let fh = a.gray.height
      if (content) {
        const r = (rot * Math.PI) / 180
        const c = Math.cos(r)
        const s = Math.sin(r)
        let hw = 0
        let hh = 0
        for (const px of [content.x, content.x + content.width]) {
          for (const py of [content.y, content.y + content.height]) {
            const dx = px - a.gray.width / 2
            const dy = py - a.gray.height / 2
            hw = Math.max(hw, Math.abs(c * dx - s * dy))
            hh = Math.max(hh, Math.abs(s * dx + c * dy))
          }
        }
        fw = Math.max(fw, 2 * hw)
        fh = Math.max(fh, 2 * hh)
      }
      plan.frame = {
        width: fw > a.gray.width ? Math.ceil(fw * sx) : page.width,
        height: fh > a.gray.height ? Math.ceil(fh * sy) : page.height
      }
      if (steps.cropToContent) {
        const rw = Math.max(1, Math.round(plan.frame.width / sx))
        const rh = Math.max(1, Math.round(plan.frame.height / sy))
        target = analyseGray(rotateGray(a.gray, rot, rw, rh, a.paper), page.dpi / sx, Infinity)
        tsx = plan.frame.width / rw
        tsy = plan.frame.height / rh
      }
    }
  }
  if (steps.cropToContent) {
    const b = findContentBounds(target, steps.cropMarginMm ?? DEFAULT_CROP_MARGIN_MM)
    if (b.crop && b.box) {
      const x0 = Math.max(0, Math.floor(b.box.x * tsx))
      const y0 = Math.max(0, Math.floor(b.box.y * tsy))
      const x1 = Math.min(plan.frame.width, Math.ceil((b.box.x + b.box.width) * tsx))
      const y1 = Math.min(plan.frame.height, Math.ceil((b.box.y + b.box.height) * tsy))
      if (x1 > x0 && y1 > y0) plan.crop = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
    }
  }
  plan.changed = plan.rotation !== 0 || plan.crop !== null
  return plan
}

/** Pixel size of the page a plan produces. */
export function planOutputSize(plan: PagePlan): { width: number; height: number } {
  return plan.crop ? { width: plan.crop.width, height: plan.crop.height } : plan.frame
}
