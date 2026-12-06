/**
 * Box helpers for OCR results. Boxes are axis-aligned `{ x, y, width, height }`, top-left origin,
 * y down. OCR boxes are image pixels; with `pointsPerPixel` they map to the visual PDF points of
 * `src/core/pdf-edit` (top-left origin of the visible page, after /Rotate and CropBox).
 */
import type { OcrBox, OcrLine, OcrPageResult } from './types'
import type { OcrItemRef } from './items'

export function boxRight(b: OcrBox): number {
  return b.x + b.width
}

export function boxBottom(b: OcrBox): number {
  return b.y + b.height
}

export function boxArea(b: OcrBox): number {
  return Math.max(0, b.width) * Math.max(0, b.height)
}

export function boxCenter(b: OcrBox): { x: number; y: number } {
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

/** Smallest box containing all boxes; `null` for none. */
export function unionBoxes(boxes: Iterable<OcrBox>): OcrBox | null {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const b of boxes) {
    x0 = Math.min(x0, b.x)
    y0 = Math.min(y0, b.y)
    x1 = Math.max(x1, b.x + b.width)
    y1 = Math.max(y1, b.y + b.height)
  }
  if (x0 === Infinity) return null
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** Overlap of two boxes; `null` when they do not overlap (touching edges count as no overlap). */
export function intersectBoxes(a: OcrBox, b: OcrBox): OcrBox | null {
  const x0 = Math.max(a.x, b.x)
  const y0 = Math.max(a.y, b.y)
  const x1 = Math.min(a.x + a.width, b.x + b.width)
  const y1 = Math.min(a.y + a.height, b.y + b.height)
  if (x1 <= x0 || y1 <= y0) return null
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** Multiply all coordinates (sy defaults to sx). */
export function scaleBox(b: OcrBox, sx: number, sy: number = sx): OcrBox {
  return { x: b.x * sx, y: b.y * sy, width: b.width * sx, height: b.height * sy }
}

/** Grow (or shrink, negative) on every side. */
export function inflateBox(b: OcrBox, d: number): OcrBox {
  return { x: b.x - d, y: b.y - d, width: b.width + 2 * d, height: b.height + 2 * d }
}

/** Point inside the box (edges included), optionally grown by `tolerance` on every side. */
export function boxContains(b: OcrBox, x: number, y: number, tolerance = 0): boolean {
  return x >= b.x - tolerance && x <= b.x + b.width + tolerance && y >= b.y - tolerance && y <= b.y + b.height + tolerance
}

/** Image pixel box → visual PDF points. */
export function pixelBoxToPoints(b: OcrBox, pointsPerPixel: number): OcrBox {
  return scaleBox(b, pointsPerPixel)
}

/** Visual PDF points → image pixels (inverse of `pixelBoxToPoints`). */
export function pointsBoxToPixels(b: OcrBox, pointsPerPixel: number): OcrBox {
  if (!(pointsPerPixel > 0)) throw new RangeError('pointsPerPixel must be > 0')
  return { x: b.x / pointsPerPixel, y: b.y / pointsPerPixel, width: b.width / pointsPerPixel, height: b.height / pointsPerPixel }
}

/** Visual page size in PDF points, when the result comes from a rendered PDF page. */
export function pageSizeInPoints(result: Pick<OcrPageResult, 'imageWidth' | 'imageHeight' | 'pointsPerPixel'>): { width: number; height: number } | null {
  const p = result.pointsPerPixel
  if (p === undefined || !(p > 0)) return null
  return { width: result.imageWidth * p, height: result.imageHeight * p }
}

/**
 * Item under an image point: the smallest word box containing it (`{ line, word }`), else the
 * smallest line box (`{ line }`), else `null`. `tolerance` grows the boxes (pixels).
 */
export function hitTest(lines: readonly OcrLine[], x: number, y: number, tolerance = 0): OcrItemRef | null {
  let best: OcrItemRef | null = null
  let bestArea = Infinity
  for (let li = 0; li < lines.length; li++) {
    const words = lines[li]!.words
    for (let wi = 0; wi < words.length; wi++) {
      const b = words[wi]!.box
      if (boxContains(b, x, y, tolerance) && boxArea(b) < bestArea) {
        best = { line: li, word: wi }
        bestArea = boxArea(b)
      }
    }
  }
  if (best) return best
  for (let li = 0; li < lines.length; li++) {
    const b = lines[li]!.box
    if (boxContains(b, x, y, tolerance) && boxArea(b) < bestArea) {
      best = { line: li }
      bestArea = boxArea(b)
    }
  }
  return best
}

/**
 * Items covered by a rectangle (rubber-band selection): every word whose area is covered at
 * least `minCoverage` (0..1) by `rect`; a line without words counts by its own box. Reading order.
 */
export function itemsInRect(lines: readonly OcrLine[], rect: OcrBox, minCoverage = 0.5): OcrItemRef[] {
  const out: OcrItemRef[] = []
  const covered = (b: OcrBox): boolean => {
    const i = intersectBoxes(b, rect)
    if (!i) return false
    const a = boxArea(b)
    return a === 0 ? true : boxArea(i) / a >= minCoverage
  }
  lines.forEach((line, li) => {
    if (line.words.length === 0) {
      if (covered(line.box)) out.push({ line: li })
      return
    }
    line.words.forEach((w, wi) => {
      if (covered(w.box)) out.push({ line: li, word: wi })
    })
  })
  return out
}

/** Box of a ref (word box or line box); `null` when the ref is out of range. */
export function itemBox(lines: readonly OcrLine[], ref: OcrItemRef): OcrBox | null {
  const line = lines[ref.line]
  if (!line) return null
  if (ref.word === undefined) return line.box
  return line.words[ref.word]?.box ?? null
}
