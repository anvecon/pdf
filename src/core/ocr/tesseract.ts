/**
 * Tesseract (tesseract.js) parameters and post-processing shared by the renderer engine and the
 * Node tests. Pure: no DOM, no Node, no tesseract.js import (the output is described by the
 * structural types below).
 *
 * Settings come from a measured spike on the generated specimens: tessdata_fast models, LSTM
 * only, page segmentation 11 (sparse text: finds isolated fields on ID cards and invoices that
 * the block modes miss). PSM 11 gives no reliable reading order, so lines are rebuilt from the
 * word boxes with `groupWordsIntoLines` (reading-order.ts).
 */
import type { OcrLanguage, OcrPageResult, OcrProgress, OcrWord } from './types'
import { groupWordsIntoLines } from './reading-order'

/** tesseract.js `OEM.LSTM_ONLY`. */
export const TESSERACT_OEM_LSTM_ONLY = 1

/** Language codes of the bundled traineddata files (tessdata_fast). */
export const TESSERACT_MODELS = ['rus', 'tur', 'eng'] as const

/** The tesseract language string for a language choice. */
export function tesseractLanguages(language: OcrLanguage): string {
  switch (language) {
    case 'ru':
      return 'rus+eng'
    case 'tr':
      return 'tur+eng'
    case 'en':
      return 'eng'
    default:
      return 'rus+tur+eng'
  }
}

/** Parameters set once per worker (`worker.setParameters`). */
export const TESSERACT_PARAMETERS: Readonly<Record<string, string>> = {
  // 11 = sparse text: as much text as possible, in no particular order.
  tessedit_pageseg_mode: '11',
  preserve_interword_spaces: '1',
  // Tesseract's diagnostics ("Estimating resolution as …") would go to the console as errors.
  debug_file: '/dev/null',
}

// ---------------------------------------------------------------- input image

// Tesseract reads the image with Leptonica, which needs an encoded file. A binary PPM (P6) is
// the cheapest to produce (no compression) and keeps the colour: Tesseract thresholds colour
// input itself, which measured better on the specimens than handing it a greyscale image
// (luminance or minimum channel; mean CER 6.1 % against 6.6–6.8 %).

/** Header of a binary 8-bit RGB PPM (P6) image. */
export function ppmHeader(width: number, height: number): Uint8Array {
  return new TextEncoder().encode(`P6\n${width} ${height}\n255\n`)
}

/**
 * Writes rows [y0, y1) of an RGBA image as RGB into `out` at `offset + y * width * 3`.
 * Transparent pixels are composited over white.
 */
export function writeRgbRows(rgba: ArrayLike<number>, width: number, y0: number, y1: number, out: Uint8Array, offset: number): void {
  let o = offset + y0 * width * 3
  const end = y1 * width * 4
  for (let p = y0 * width * 4; p < end; p += 4) {
    const a = rgba[p + 3]!
    if (a === 255) {
      out[o++] = rgba[p]!
      out[o++] = rgba[p + 1]!
      out[o++] = rgba[p + 2]!
    } else {
      const k = 255 - a
      out[o++] = ((rgba[p]! * a) / 255 + k) | 0
      out[o++] = ((rgba[p + 1]! * a) / 255 + k) | 0
      out[o++] = ((rgba[p + 2]! * a) / 255 + k) | 0
    }
  }
}

/** The whole RGBA image as a PPM file (the engine does the same in slices, see writeRgbRows). */
export function rgbaToPpm(rgba: ArrayLike<number>, width: number, height: number): Uint8Array {
  const header = ppmHeader(width, height)
  const out = new Uint8Array(header.length + width * height * 3)
  out.set(header, 0)
  writeRgbRows(rgba, width, 0, height, out, header.length)
  return out
}

// ---------------------------------------------------------------- output

/** The part of tesseract.js's `blocks` output that is used. */
export interface TesseractBox {
  x0: number
  y0: number
  x1: number
  y1: number
}
export interface TesseractWord {
  text: string
  /** 0..100 */
  confidence: number
  bbox: TesseractBox
}
export interface TesseractBlock {
  paragraphs: { lines: { words: TesseractWord[] }[] }[]
}

export interface TesseractResultOptions {
  imageWidth: number
  imageHeight: number
  pointsPerPixel?: number
}

/**
 * Converts tesseract.js `blocks` into an OcrPageResult: words (trimmed, empty ones dropped,
 * confidence 0..1) grouped into lines in reading order. Each line's text is its words joined by
 * single spaces, words left to right.
 */
export function pageResultFromTesseract(blocks: readonly TesseractBlock[] | null | undefined, options: TesseractResultOptions): OcrPageResult {
  const words: OcrWord[] = []
  for (const block of blocks ?? [])
    for (const par of block.paragraphs ?? [])
      for (const line of par.lines ?? [])
        for (const w of line.words ?? []) {
          const text = (w.text ?? '').replace(/\s+/gu, ' ').trim()
          if (!text) continue
          const { x0, y0, x1, y1 } = w.bbox
          if (!(x1 > x0 && y1 > y0)) continue
          // A word with inner spaces (rare) is kept as one word; spaces are part of its text.
          words.push({ text, box: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, confidence: Math.max(0, Math.min(1, w.confidence / 100)) })
        }
  const result: OcrPageResult = { imageWidth: options.imageWidth, imageHeight: options.imageHeight, lines: groupWordsIntoLines(words) }
  if (options.pointsPerPixel !== undefined) result.pointsPerPixel = options.pointsPerPixel
  return result
}

/** Maps a tesseract.js logger message to OCR progress (recognition as a percentage). */
export function tesseractProgress(status: string, progress: number): OcrProgress {
  if (status === 'recognizing text') {
    const done = Math.max(0, Math.min(100, Math.round(progress * 100)))
    return { stage: 'recognizing', done, total: 100 }
  }
  return { stage: 'loading', done: 0, total: 0 }
}
