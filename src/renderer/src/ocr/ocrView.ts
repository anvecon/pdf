/**
 * Pure logic of the OCR window (no DOM, no React; unit tested in test/ocr-ui-view.test.ts):
 * render size, zoom, word indexing and the multi-selection rules, file names and previews.
 * Text joining, search and MRZ parsing live in the core (`@core/ocr`).
 */
import type { OcrPageResult } from '../../../core/ocr/types'

/** Target resolution of the page image handed to the engine. */
export const OCR_DPI = 300
/** Pixel budget of that image (a 300 dpi A4 page is about 8.7 MP). */
export const OCR_MAX_PIXELS = 12_000_000
/** Longest side of that image, in pixels. */
export const OCR_MAX_SIDE = 6000

/** Render scale (pixels per PDF point) for a page of `width` × `height` points. */
export function ocrRenderScale(width: number, height: number): number {
  let scale = OCR_DPI / 72
  if (!(width > 0) || !(height > 0)) return scale
  const pixels = width * height * scale * scale
  if (pixels > OCR_MAX_PIXELS) scale *= Math.sqrt(OCR_MAX_PIXELS / pixels)
  const side = Math.max(width, height) * scale
  if (side > OCR_MAX_SIDE) scale *= OCR_MAX_SIDE / side
  return scale
}

// ---- Zoom ------------------------------------------------------------------------------

export const OCR_ZOOM_MIN = 0.05
export const OCR_ZOOM_MAX = 4
const ZOOM_FACTOR = 1.25

export function clampZoom(scale: number): number {
  return Math.min(OCR_ZOOM_MAX, Math.max(OCR_ZOOM_MIN, scale))
}

/** Scale at which the whole image fits the viewport (minus `margin` px on each side). */
export function fitZoom(imageWidth: number, imageHeight: number, viewWidth: number, viewHeight: number, margin = 16): number {
  if (imageWidth <= 0 || imageHeight <= 0) return 1
  const w = Math.max(1, viewWidth - 2 * margin)
  const h = Math.max(1, viewHeight - 2 * margin)
  return clampZoom(Math.min(w / imageWidth, h / imageHeight))
}

/** One zoom step in or out. */
export function stepZoom(scale: number, direction: 1 | -1): number {
  return clampZoom(direction > 0 ? scale * ZOOM_FACTOR : scale / ZOOM_FACTOR)
}

/**
 * Zoom as the viewer shows it (100% = a PDF point is 4/3 CSS px, as in the main view) for an image
 * shown at `scale` CSS px per image pixel with `pointsPerPixel` points per image pixel.
 */
export function displayZoom(scale: number, pointsPerPixel: number | undefined): number {
  return pointsPerPixel && pointsPerPixel > 0 ? (scale * 0.75) / pointsPerPixel : scale
}

/**
 * Scroll position that keeps the image point under (`viewX`, `viewY`) (viewport coordinates)
 * in place when the scale changes from `from` to `to`. `scroll` is the current scroll offset and
 * `pad` the padding around the image inside the scroll area.
 */
export function zoomScroll(scroll: number, view: number, pad: number, from: number, to: number): number {
  const imagePoint = (scroll + view - pad) / from
  return Math.max(0, imagePoint * to + pad - view)
}

// ---- Words -----------------------------------------------------------------------------

export interface WordRef {
  line: number
  word: number
}

/** Every word in reading order; the position in this list is the word's "flat index". */
export function wordRefs(result: OcrPageResult | null | undefined): WordRef[] {
  const out: WordRef[] = []
  result?.lines.forEach((line, li) => line.words.forEach((_, wi) => out.push({ line: li, word: wi })))
  return out
}

/** Flat index of the first word of each line (and the total count at the end). */
export function lineStarts(result: OcrPageResult | null | undefined): number[] {
  const starts: number[] = []
  let n = 0
  for (const line of result?.lines ?? []) {
    starts.push(n)
    n += line.words.length
  }
  starts.push(n)
  return starts
}

/** Flat indices of the words of line `line`. */
export function lineWordIndices(starts: readonly number[], line: number): number[] {
  const from = starts[line] ?? 0
  const to = starts[line + 1] ?? from
  return Array.from({ length: to - from }, (_, k) => from + k)
}

/** Words below this confidence get a different border. */
export const LOW_CONFIDENCE = 0.6

// ---- Multi-selection -------------------------------------------------------------------

export interface WordSelection {
  /** Selected flat word indices. */
  readonly selected: ReadonlySet<number>
  /** Where a Shift+click range starts (the last plain or Ctrl click). */
  readonly anchor: number | null
}

export const EMPTY_SELECTION: WordSelection = { selected: new Set(), anchor: null }

export interface SelectModifiers {
  /** Ctrl (Cmd): toggle the clicked words. */
  toggle?: boolean
  /** Shift: extend from the anchor to the clicked words, in reading order. */
  range?: boolean
}

/**
 * Next selection after a modified click on `indices` (one word, or all words of a line in line
 * mode). Without modifiers the selection is not changed (a plain click copies instead).
 */
export function selectWords(sel: WordSelection, indices: readonly number[], mods: SelectModifiers): WordSelection {
  if (indices.length === 0) return sel
  const first = Math.min(...indices)
  const last = Math.max(...indices)
  if (mods.range) {
    const anchor = sel.anchor ?? first
    const from = Math.min(anchor, first)
    const to = Math.max(anchor, last)
    const next = new Set(mods.toggle ? sel.selected : [])
    for (let i = from; i <= to; i++) next.add(i)
    return { selected: next, anchor }
  }
  if (mods.toggle) {
    const next = new Set(sel.selected)
    const allIn = indices.every((i) => next.has(i))
    for (const i of indices) {
      if (allIn) next.delete(i)
      else next.add(i)
    }
    return { selected: next, anchor: first }
  }
  return sel
}

/** The selected words in reading order, as (line, word) pairs. */
export function selectedRefs(sel: WordSelection, refs: readonly WordRef[]): WordRef[] {
  return [...sel.selected]
    .sort((a, b) => a - b)
    .map((i) => refs[i])
    .filter((r): r is WordRef => !!r)
}

// ---- Text helpers ----------------------------------------------------------------------

/** Short single-line preview of copied text for the "Copied" toast. */
export function previewText(text: string, max = 60): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat
}

/** Suggested .txt name: `<document>-ocr.txt`, or `<document>-p3-ocr.txt` for one page of several. */
export function ocrTextFileName(docName: string, page: number | null, fallback: string): string {
  const stem = (docName || fallback).replace(/\.pdf$/i, '').trim() || fallback
  return page === null ? `${stem}-ocr.txt` : `${stem}-p${page}-ocr.txt`
}

/** Percent box of an image-pixel rectangle (positions stay aligned at every zoom). */
export function percentBox(box: { x: number; y: number; width: number; height: number }, imageWidth: number, imageHeight: number) {
  const w = imageWidth || 1
  const h = imageHeight || 1
  return {
    left: `${(box.x / w) * 100}%`,
    top: `${(box.y / h) * 100}%`,
    width: `${(box.width / w) * 100}%`,
    height: `${(box.height / h) * 100}%`
  }
}
