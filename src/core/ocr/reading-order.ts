/**
 * Reading order for engines that return unordered word or line boxes.
 *
 * Words are first chained into line fragments left to right, each word compared with the last
 * word of a fragment (so slightly skewed lines still group), breaking at wide gaps. Fragments are
 * then ordered by a recursive XY cut: a vertical gutter wider than `gutterFactor` × the median
 * line height, with at least two lines on two of its sides, splits columns (read left column
 * first); otherwise horizontal gaps split bands top to bottom. Bands that together still show a
 * gutter are kept together, so baseline-aligned two-column text is not interleaved while a
 * full-width heading still comes first. What remains is read row by row.
 *
 * Limitation: a key/value table with a wide empty gap between the columns reads as two columns.
 */
import type { OcrBox, OcrLine, OcrWord } from './types'
import { unionBoxes } from './geometry'

export interface ReadingOrderOptions {
  /** Minimum column gutter, in median line heights. Default 1.2. */
  gutterFactor?: number
  /** Words further apart than this many line heights start a new fragment. Default 1.2. */
  wordGapFactor?: number
}

const DEFAULT_GUTTER = 1.2
const DEFAULT_WORD_GAP = 1.2

function median(values: number[]): number {
  if (values.length === 0) return 0
  const s = values.slice().sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

function verticalOverlap(a: OcrBox, b: OcrBox): number {
  return Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
}

/** Builds a line from words (sorted left to right); text joined with single spaces. */
export function lineFromWords(words: readonly OcrWord[]): OcrLine {
  const sorted = words.slice().sort((a, b) => a.box.x - b.box.x)
  const box = unionBoxes(sorted.map((w) => w.box)) ?? { x: 0, y: 0, width: 0, height: 0 }
  const confidence = sorted.length ? sorted.reduce((s, w) => s + w.confidence, 0) / sorted.length : 0
  return { text: sorted.map((w) => w.text).join(' '), box, words: sorted, confidence }
}

function xGroups<T>(items: readonly T[], boxOf: (t: T) => OcrBox, gutter: number): T[][] {
  const sorted = items.slice().sort((a, b) => boxOf(a).x - boxOf(b).x)
  const groups: T[][] = []
  let right = -Infinity
  for (const it of sorted) {
    const b = boxOf(it)
    if (groups.length === 0 || b.x - right >= gutter) groups.push([it])
    else groups[groups.length - 1]!.push(it)
    right = Math.max(right, b.x + b.width)
  }
  return groups
}

function yGroups<T>(items: readonly T[], boxOf: (t: T) => OcrBox): T[][] {
  const sorted = items.slice().sort((a, b) => boxOf(a).y - boxOf(b).y)
  const groups: T[][] = []
  let bottom = -Infinity
  for (const it of sorted) {
    const b = boxOf(it)
    if (groups.length === 0 || b.y >= bottom) groups.push([it])
    else groups[groups.length - 1]!.push(it)
    bottom = Math.max(bottom, b.y + b.height)
  }
  return groups
}

function leafRows<T>(items: readonly T[], boxOf: (t: T) => OcrBox): T[][] {
  const sorted = items.slice().sort((a, b) => {
    const A = boxOf(a)
    const B = boxOf(b)
    return A.y + A.height / 2 - (B.y + B.height / 2) || A.x - B.x
  })
  const rows: T[][] = []
  let last: OcrBox | null = null
  for (const it of sorted) {
    const b = boxOf(it)
    if (last && verticalOverlap(last, b) >= 0.5 * Math.min(last.height, b.height)) rows[rows.length - 1]!.push(it)
    else rows.push([it])
    last = b
  }
  for (const r of rows) r.sort((a, b) => boxOf(a).x - boxOf(b).x)
  return rows
}

/** XY-cut ordering; returns rows (items on one visual row, left to right) in reading order. */
export function readingOrderRows<T>(items: readonly T[], boxOf: (t: T) => OcrBox, gutter: number): T[][] {
  const node = (set: readonly T[]): T[][] => {
    if (set.length <= 1) return set.length ? [set.slice()] : []
    const cols = xGroups(set, boxOf, gutter)
    if (cols.length >= 2 && cols.filter((g) => g.length >= 2).length >= 2) return cols.flatMap(node)
    const bands = yGroups(set, boxOf)
    if (bands.length >= 2) {
      const runs: T[][] = []
      let run = bands[0]!
      for (const band of bands.slice(1)) {
        const merged = run.concat(band)
        if (xGroups(merged, boxOf, gutter).length >= 2) run = merged
        else {
          runs.push(run)
          run = band
        }
      }
      runs.push(run)
      if (runs.length >= 2) return runs.flatMap(node)
    }
    return leafRows(set, boxOf)
  }
  return node(items)
}

/** Lines sorted in reading order (two clearly separated columns are not interleaved). Input is not mutated. */
export function orderLines(lines: readonly OcrLine[], options: ReadingOrderOptions = {}): OcrLine[] {
  const h = median(lines.map((l) => l.box.height))
  const gutter = (options.gutterFactor ?? DEFAULT_GUTTER) * h
  return readingOrderRows(lines, (l) => l.box, gutter).flat()
}

/**
 * Groups unordered word boxes into lines in reading order. Words on one visual row of one column
 * become one line (words left to right, text joined with spaces). Input is not mutated.
 */
export function groupWordsIntoLines(words: readonly OcrWord[], options: ReadingOrderOptions = {}): OcrLine[] {
  const usable = words.filter((w) => w.text.trim() !== '')
  if (usable.length === 0) return []
  const gapFactor = options.wordGapFactor ?? DEFAULT_WORD_GAP
  const sorted = usable.slice().sort((a, b) => a.box.x - b.box.x || a.box.y - b.box.y)
  const fragments: OcrWord[][] = []
  for (const w of sorted) {
    const cy = w.box.y + w.box.height / 2
    let best = -1
    let bestDy = Infinity
    for (let i = 0; i < fragments.length; i++) {
      const f = fragments[i]!
      const last = f[f.length - 1]!.box
      const minH = Math.min(last.height, w.box.height)
      if (verticalOverlap(last, w.box) < 0.5 * minH) continue
      const gap = w.box.x - (last.x + last.width)
      if (gap > gapFactor * Math.max(last.height, w.box.height)) continue
      if (gap < -0.5 * Math.min(last.width, w.box.width)) continue
      const dy = Math.abs(last.y + last.height / 2 - cy)
      if (dy < bestDy) {
        bestDy = dy
        best = i
      }
    }
    if (best >= 0) fragments[best]!.push(w)
    else fragments.push([w])
  }
  const lines = fragments.map(lineFromWords)
  const h = median(lines.map((l) => l.box.height))
  const gutter = (options.gutterFactor ?? DEFAULT_GUTTER) * h
  return readingOrderRows(lines, (l) => l.box, gutter).map((row) => (row.length === 1 ? row[0]! : lineFromWords(row.flatMap((l) => l.words))))
}
