/**
 * PP-OCRv5 text detection (DB) and recognition (CTC) around an ONNX runtime, used to re-read
 * the machine readable zone of ID cards and passports (see mrz-zone.ts). Pure: works on raw RGBA
 * pixels, no canvas, no DOM, no Node; the model runs are injected (`PpocrModels`), so the same
 * code runs with onnxruntime-web in the renderer worker and in the Node tests.
 *
 * Settings from the spike (RapidOCR / PaddleOCR defaults): detection input at most 1600 px on the
 * long side (multiples of 32), normalised (x / 255 - 0.5) / 0.5 in BGR order, threshold 0.3, box
 * threshold 0.5, unclip ratio 1.6; recognition height 48, one line per run. Without OpenCV the
 * DB post-processing uses connected components, a convex hull and rotating calipers; unclip is
 * the minimum-area rectangle grown by area × ratio / perimeter.
 */
import type { OcrBox } from './types'

export interface RgbaImage {
  data: ArrayLike<number>
  width: number
  height: number
}

export interface PpocrModels {
  /** Runs detection on a [1, 3, height, width] input; returns the probability map (height × width). */
  detect(input: Float32Array, width: number, height: number): Promise<ArrayLike<number>>
  /** Runs recognition on a [1, 3, 48, width] input; returns logits [steps, classes] (batch 1). */
  recognize(input: Float32Array, width: number): Promise<{ data: ArrayLike<number>; steps: number; classes: number }>
}

export interface PpocrOptions {
  detLimitSide: number
  thresh: number
  boxThresh: number
  unclipRatio: number
  minSize: number
  recHeight: number
  recMaxWidth: number
}

export const PPOCR_DEFAULTS: Readonly<PpocrOptions> = {
  detLimitSide: 1600,
  thresh: 0.3,
  boxThresh: 0.5,
  unclipRatio: 1.6,
  minSize: 3,
  recHeight: 48,
  recMaxWidth: 3200,
}

/** The characters of the MRZ (ICAO 9303). */
export const MRZ_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<'

/** A detected text line: rotated rectangle (centre, size, angle in radians) and its bounding box. */
export interface DetectedBox {
  cx: number
  cy: number
  w: number
  h: number
  angle: number
  score: number
  /** Bounding box of the rotated rectangle (grown by the unclip ratio, as the recogniser sees it). */
  box: OcrBox
  /** Bounding box of the text itself (unclip ratio 1): tight, for display and text layers. */
  textBox: OcrBox
}

export interface RecognizedLine {
  text: string
  /** Mean probability of the decoded characters (0..1, softmax output of the model). */
  confidence: number
  box: OcrBox
}

/**
 * The recognition dictionary from the model's `character` metadata (one character per line):
 * index 0 is the CTC blank and a space is appended (PaddleOCR `use_space_char`).
 */
export function parseRecDictionary(text: string): string[] {
  const t = text.replace(/\r/g, '')
  const lines = t.endsWith('\n') ? t.slice(0, -1).split('\n') : t.split('\n')
  return ['', ...lines, ' ']
}

/** A copy of a rectangle of an RGBA image (clamped to the image; integer pixels). */
export function cropRgba(img: RgbaImage, box: OcrBox): RgbaImage & { data: Uint8ClampedArray; x: number; y: number } {
  const x0 = Math.max(0, Math.floor(box.x))
  const y0 = Math.max(0, Math.floor(box.y))
  const x1 = Math.min(img.width, Math.ceil(box.x + box.width))
  const y1 = Math.min(img.height, Math.ceil(box.y + box.height))
  const w = Math.max(0, x1 - x0)
  const h = Math.max(0, y1 - y0)
  const data = new Uint8ClampedArray(w * h * 4)
  const src = img.data
  for (let y = 0; y < h; y++) {
    const from = ((y0 + y) * img.width + x0) * 4
    if (ArrayBuffer.isView(src)) data.set((src as unknown as Uint8ClampedArray).subarray(from, from + w * 4), y * w * 4)
    else for (let i = 0; i < w * 4; i++) data[y * w * 4 + i] = src[from + i]!
  }
  return { data, width: w, height: h, x: x0, y: y0 }
}

// ---------------------------------------------------------------- ONNX runtime adapter

/** The part of onnxruntime's API used here (structural, so this module does not import it). */
interface OrtTensorLike {
  data: unknown
  dims: readonly number[]
}
export interface OrtSessionLike {
  inputNames: readonly string[]
  outputNames: readonly string[]
  run(feeds: Record<string, never>): Promise<Record<string, OrtTensorLike>>
}
export type OrtTensorConstructor = new (type: 'float32', data: Float32Array, dims: readonly number[]) => unknown

/** PpocrModels on onnxruntime (web or node) sessions of the PP-OCRv5 det and rec models. */
export function ortModels(Tensor: OrtTensorConstructor, det: OrtSessionLike, rec: OrtSessionLike, recHeight = PPOCR_DEFAULTS.recHeight): PpocrModels {
  const run = async (session: OrtSessionLike, input: Float32Array, dims: number[]): Promise<OrtTensorLike> => {
    const feeds = { [session.inputNames[0]!]: new Tensor('float32', input, dims) } as Record<string, never>
    const out = await session.run(feeds)
    return out[session.outputNames[0]!]!
  }
  return {
    async detect(input, width, height) {
      return (await run(det, input, [1, 3, height, width])).data as ArrayLike<number>
    },
    async recognize(input, width) {
      const t = await run(rec, input, [1, 3, recHeight, width])
      return { data: t.data as ArrayLike<number>, steps: t.dims[1]!, classes: t.dims[2]! }
    },
  }
}

// ---------------------------------------------------------------- sampling

/** Bilinear sample of channel c at (x, y) (pixel centres at +0.5), edges clamped. */
function sample(img: RgbaImage, x: number, y: number, c: number): number {
  const { data, width, height } = img
  const fx = Math.min(Math.max(x - 0.5, 0), width - 1)
  const fy = Math.min(Math.max(y - 0.5, 0), height - 1)
  const x0 = Math.floor(fx)
  const y0 = Math.floor(fy)
  const x1 = Math.min(x0 + 1, width - 1)
  const y1 = Math.min(y0 + 1, height - 1)
  const ax = fx - x0
  const ay = fy - y0
  const p00 = data[(y0 * width + x0) * 4 + c]!
  const p10 = data[(y0 * width + x1) * 4 + c]!
  const p01 = data[(y1 * width + x0) * 4 + c]!
  const p11 = data[(y1 * width + x1) * 4 + c]!
  return (p00 * (1 - ax) + p10 * ax) * (1 - ay) + (p01 * (1 - ax) + p11 * ax) * ay
}

/**
 * Fills a planar BGR float tensor ((v / 255 - 0.5) / 0.5) of outW × outH (row stride `stride`)
 * by sampling the image through `map` (output pixel centre → image point). Downscaling averages
 * `ss` × `ss` sub-samples per output pixel to avoid aliasing.
 */
function fillTensor(img: RgbaImage, out: Float32Array, outW: number, outH: number, stride: number, map: (u: number, v: number) => [number, number], ss: number): void {
  const plane = stride * outH
  const inv = 1 / (ss * ss)
  for (let v = 0; v < outH; v++)
    for (let u = 0; u < outW; u++) {
      let r = 0
      let g = 0
      let b = 0
      for (let j = 0; j < ss; j++)
        for (let i = 0; i < ss; i++) {
          const [x, y] = map(u + (i + 0.5) / ss, v + (j + 0.5) / ss)
          r += sample(img, x, y, 0)
          g += sample(img, x, y, 1)
          b += sample(img, x, y, 2)
        }
      const q = v * stride + u
      out[q] = (b * inv) / 127.5 - 1
      out[plane + q] = (g * inv) / 127.5 - 1
      out[2 * plane + q] = (r * inv) / 127.5 - 1
    }
}

// ---------------------------------------------------------------- detection

/** Detects text lines (rotated rectangles in image pixels), top to bottom then left to right. */
export async function detectTextBoxes(img: RgbaImage, models: PpocrModels, options: Partial<PpocrOptions> = {}): Promise<DetectedBox[]> {
  const o = { ...PPOCR_DEFAULTS, ...options }
  const { width: w, height: h } = img
  const scale = o.detLimitSide && Math.max(w, h) > o.detLimitSide ? o.detLimitSide / Math.max(w, h) : 1
  const dw = Math.max(32, Math.round((w * scale) / 32) * 32)
  const dh = Math.max(32, Math.round((h * scale) / 32) * 32)
  const sx = w / dw
  const sy = h / dh
  const input = new Float32Array(3 * dw * dh)
  fillTensor(img, input, dw, dh, dw, (u, v) => [u * sx, v * sy], Math.max(1, Math.min(4, Math.ceil(Math.max(sx, sy) - 0.01))))
  const prob = await models.detect(input, dw, dh)
  return dbPostprocess(prob, dw, dh, sx, sy, o)
}

type Pt = [number, number]

/** DB post-processing of a probability map (dw × dh) into boxes scaled by (fx, fy) to the image. */
export function dbPostprocess(prob: ArrayLike<number>, W: number, H: number, fx: number, fy: number, o: PpocrOptions): DetectedBox[] {
  const n = W * H
  const raw = new Uint8Array(n)
  for (let i = 0; i < n; i++) raw[i] = prob[i]! > o.thresh ? 1 : 0
  // 2×2 dilation (cv2.dilate with a 2×2 kernel: up and left neighbours)
  const bin = new Uint8Array(n)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      bin[i] = raw[i]! | (x > 0 ? raw[i - 1]! : 0) | (y > 0 ? raw[i - W]! : 0) | (x > 0 && y > 0 ? raw[i - W - 1]! : 0)
    }
  const label = new Int32Array(n)
  const stack = new Int32Array(n)
  const boxes: DetectedBox[] = []
  let nl = 0
  for (let s = 0; s < n; s++) {
    if (!bin[s] || label[s]) continue
    nl++
    let sp = 0
    stack[sp++] = s
    label[s] = nl
    let sum = 0
    let cnt = 0
    const rows = new Map<number, [number, number]>()
    while (sp) {
      const i = stack[--sp]!
      const x = i % W
      const y = (i - x) / W
      sum += prob[i]!
      cnt++
      const r = rows.get(y)
      if (!r) rows.set(y, [x, x])
      else {
        if (x < r[0]) r[0] = x
        if (x > r[1]) r[1] = x
      }
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= H) continue
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= W) continue
          const j = yy * W + xx
          if (bin[j] && !label[j]) {
            label[j] = nl
            stack[sp++] = j
          }
        }
      }
    }
    if (cnt < 4) continue
    const pts: Pt[] = []
    for (const [y, [x0, x1]] of rows) pts.push([x0, y], [x1 + 1, y], [x0, y + 1], [x1 + 1, y + 1])
    const rect = minAreaRect(convexHull(pts))
    if (Math.min(rect.w, rect.h) < o.minSize) continue
    const score = sum / cnt
    if (score < o.boxThresh) continue
    const dist = (rect.w * rect.h * o.unclipRatio) / (2 * (rect.w + rect.h))
    // DB detects a shrunk text kernel; a ratio of 1 (instead of 1.6) gives about the glyph extent
    const tightDist = dist / o.unclipRatio
    const tight = { w: rect.w + 2 * tightDist, h: rect.h + 2 * tightDist }
    let w = rect.w + 2 * dist
    let h = rect.h + 2 * dist
    let angle = rect.angle
    let tw = tight.w
    let th = tight.h
    if (Math.min(w, h) < o.minSize + 2) continue
    // upright horizontal text: angle in (-45°, 45°], swapping w and h per quarter turn
    while (angle > Math.PI / 4) {
      angle -= Math.PI / 2
      ;[w, h] = [h, w]
      ;[tw, th] = [th, tw]
    }
    while (angle <= -Math.PI / 4) {
      angle += Math.PI / 2
      ;[w, h] = [h, w]
      ;[tw, th] = [th, tw]
    }
    const cx = rect.cx * fx
    const cy = rect.cy * fy
    const sw = w * Math.hypot(Math.cos(angle) * fx, Math.sin(angle) * fy)
    const sh = h * Math.hypot(Math.sin(angle) * fx, Math.cos(angle) * fy)
    const k = (a: number, b: number): number => Math.hypot(Math.cos(angle) * a, Math.sin(angle) * b)
    const textBox = quadBox(cx, cy, tw * k(fx, fy), th * Math.hypot(Math.sin(angle) * fx, Math.cos(angle) * fy), angle)
    boxes.push({ cx, cy, w: sw, h: sh, angle, score, box: quadBox(cx, cy, sw, sh, angle), textBox })
  }
  boxes.sort((a, b) => a.box.y - b.box.y)
  const lines: DetectedBox[][] = []
  for (const b of boxes) {
    const last = lines[lines.length - 1]
    if (last && Math.abs(b.cy - last[0]!.cy) < Math.min(b.h, last[0]!.h) * 0.5) last.push(b)
    else lines.push([b])
  }
  return lines.flatMap((l) => l.sort((a, b) => a.cx - b.cx))
}

function quadBox(cx: number, cy: number, w: number, h: number, a: number): OcrBox {
  const c = Math.cos(a)
  const s = Math.sin(a)
  const xs: number[] = []
  const ys: number[] = []
  for (const [x, y] of [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ] as const) {
    xs.push(cx + x * c - y * s)
    ys.push(cy + x * s + y * c)
  }
  const x0 = Math.min(...xs)
  const y0 = Math.min(...ys)
  return { x: x0, y: y0, width: Math.max(...xs) - x0, height: Math.max(...ys) - y0 }
}

function convexHull(points: Pt[]): Pt[] {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (pts.length <= 2) return pts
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

/** Minimum-area enclosing rectangle by rotating calipers over the hull edges. */
function minAreaRect(hull: Pt[]): { cx: number; cy: number; w: number; h: number; angle: number } {
  if (hull.length < 3) {
    const xs = hull.map((p) => p[0])
    const ys = hull.map((p) => p[1])
    const x0 = Math.min(...xs)
    const y0 = Math.min(...ys)
    const w = Math.max(...xs) - x0
    const h = Math.max(...ys) - y0
    return { cx: x0 + w / 2, cy: y0 + h / 2, w, h, angle: 0 }
  }
  let best = { area: Infinity, cx: 0, cy: 0, w: 0, h: 0, angle: 0 }
  for (let i = 0; i < hull.length; i++) {
    const p = hull[i]!
    const q = hull[(i + 1) % hull.length]!
    const a = Math.atan2(q[1] - p[1], q[0] - p[0])
    const c = Math.cos(a)
    const s = Math.sin(a)
    let minU = Infinity
    let maxU = -Infinity
    let minV = Infinity
    let maxV = -Infinity
    for (const r of hull) {
      const u = r[0] * c + r[1] * s
      const v = -r[0] * s + r[1] * c
      if (u < minU) minU = u
      if (u > maxU) maxU = u
      if (v < minV) minV = v
      if (v > maxV) maxV = v
    }
    const area = (maxU - minU) * (maxV - minV)
    if (area < best.area) {
      const uc = (minU + maxU) / 2
      const vc = (minV + maxV) / 2
      best = { area, cx: uc * c - vc * s, cy: uc * s + vc * c, w: maxU - minU, h: maxV - minV, angle: a }
    }
  }
  return best
}

// ---------------------------------------------------------------- recognition

/**
 * Recognises one detected line: the rotated rectangle is resampled upright to height 48, the
 * logits are CTC-decoded greedily. With `allowed`, every other class is masked out.
 */
export async function recognizeBox(img: RgbaImage, box: DetectedBox, models: PpocrModels, dict: readonly string[], allowed?: string, options: Partial<PpocrOptions> = {}): Promise<RecognizedLine> {
  const o = { ...PPOCR_DEFAULTS, ...options }
  const H = o.recHeight
  const { cx, cy, w, h, angle } = box
  const outW = Math.max(8, Math.min(o.recMaxWidth, Math.ceil((H * w) / h)))
  const W = Math.ceil(Math.max(outW, Math.ceil((H * 320) / 48)) / 8) * 8
  const sx = outW / w
  const sy = H / h
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const map = (u: number, v: number): [number, number] => {
    const x = u / sx - w / 2
    const y = v / sy - h / 2
    return [cx + x * cos - y * sin, cy + x * sin + y * cos]
  }
  // zero padding to the right = mid grey after normalisation (PaddleOCR's padding)
  const input = new Float32Array(3 * H * W)
  fillTensor(img, input, outW, H, W, map, Math.max(1, Math.min(4, Math.ceil(Math.max(1 / sx, 1 / sy) - 0.01))))
  const out = await models.recognize(input, W)
  const mask = allowed ? dict.map((ch, i) => i === 0 || allowed.includes(ch)) : null
  const { text, confidence } = ctcDecode(out.data, out.steps, out.classes, dict, mask)
  return { text, confidence, box: box.textBox }
}

/**
 * Detects and recognises every line of an image (e.g. a crop of the MRZ zone). Boxes are moved
 * by `origin` (the crop's position in the page image). `checkCancel` runs between model runs and
 * may throw to stop.
 */
export async function readTextLines(
  img: RgbaImage,
  models: PpocrModels,
  dict: readonly string[],
  params: { allowed?: string; origin?: { x: number; y: number }; options?: Partial<PpocrOptions>; checkCancel?: () => void } = {},
): Promise<RecognizedLine[]> {
  const ox = params.origin?.x ?? 0
  const oy = params.origin?.y ?? 0
  const boxes = await detectTextBoxes(img, models, params.options)
  const out: RecognizedLine[] = []
  for (const b of boxes) {
    params.checkCancel?.()
    const line = await recognizeBox(img, b, models, dict, params.allowed, params.options)
    if (line.text) out.push({ ...line, box: { ...line.box, x: line.box.x + ox, y: line.box.y + oy } })
  }
  return out
}

/** Greedy CTC decoding of logits [steps, classes]; class 0 is the blank. */
export function ctcDecode(data: ArrayLike<number>, steps: number, classes: number, dict: readonly string[], mask: readonly boolean[] | null): { text: string; confidence: number } {
  let text = ''
  let sum = 0
  let count = 0
  let prev = -1
  for (let t = 0; t < steps; t++) {
    const off = t * classes
    let best = 0
    let bv = -Infinity
    for (let c = 0; c < classes; c++) {
      if (mask && !mask[c]) continue
      const v = data[off + c]!
      if (v > bv) {
        bv = v
        best = c
      }
    }
    if (best !== 0 && best !== prev) {
      text += dict[best] ?? ''
      sum += bv
      count++
    }
    prev = best
  }
  return { text, confidence: count ? Math.max(0, Math.min(1, sum / count)) : 0 }
}
