/**
 * Text helpers on an `OcrPageResult`: page text for "copy all" / ".txt", selection text for
 * multi-select copy, and tolerant search. Lines are taken in stored order, which the result
 * model defines as reading order (use `orderLines` / `groupWordsIntoLines` first for engines
 * that do not guarantee it).
 */
import type { OcrLine, OcrPageResult } from './types'
import { type OcrItemRef, toOcrItemRef } from './items'

export type Newline = '\n' | '\r\n'

export interface PageTextOptions {
  /** Line separator; `'\r\n'` for Windows .txt files. Default `'\n'`. */
  newline?: Newline
  /** Put a blank line between clearly separated blocks. Default true. */
  blockSeparators?: boolean
  /** A vertical gap larger than this many median line heights starts a block. Default 0.75. */
  blockGapFactor?: number
}

function lineText(line: OcrLine): string {
  const t = line.text.trim()
  return t !== '' ? t : line.words.map((w) => w.text.trim()).filter(Boolean).join(' ')
}

function medianHeight(lines: readonly OcrLine[]): number {
  const s = lines.map((l) => l.box.height).sort((a, b) => a - b)
  if (s.length === 0) return 0
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

/**
 * Whole page as plain text: one line per OCR line in reading order; a blank line where the next
 * line is far below the previous one or starts above it (a new column). No trailing newline.
 */
export function ocrPageText(result: Pick<OcrPageResult, 'lines'>, options: PageTextOptions = {}): string {
  const nl = options.newline ?? '\n'
  const lines = result.lines.filter((l) => lineText(l) !== '')
  const h = medianHeight(lines)
  const factor = options.blockGapFactor ?? 0.75
  const out: string[] = []
  let prev: OcrLine | null = null
  for (const line of lines) {
    if (prev && options.blockSeparators !== false) {
      const gap = line.box.y - (prev.box.y + prev.box.height)
      const above = line.box.y + line.box.height <= prev.box.y
      if (gap > factor * h || above) out.push('')
    }
    out.push(lineText(line))
    prev = line
  }
  return out.join(nl)
}

/**
 * Text of a selection (refs or their `ocrItemKey` strings, in any order, duplicates allowed).
 * Items are sorted in reading order; words of one line are joined with a space, lines with
 * `newline`. A whole-line ref takes the full line. Out-of-range refs are ignored.
 */
export function ocrSelectionText(result: Pick<OcrPageResult, 'lines'>, items: Iterable<OcrItemRef | string>, options: { newline?: Newline } = {}): string {
  const whole = new Set<number>()
  const words = new Map<number, Set<number>>()
  for (const item of items) {
    const ref = toOcrItemRef(item)
    if (!ref) continue
    const line = result.lines[ref.line]
    if (!line) continue
    if (ref.word === undefined) whole.add(ref.line)
    else if (ref.word >= 0 && ref.word < line.words.length) {
      let set = words.get(ref.line)
      if (!set) words.set(ref.line, (set = new Set()))
      set.add(ref.word)
    }
  }
  const indices = [...new Set([...whole, ...words.keys()])].sort((a, b) => a - b)
  const out: string[] = []
  for (const li of indices) {
    const line = result.lines[li]!
    if (whole.has(li)) {
      out.push(lineText(line))
      continue
    }
    const picked = [...words.get(li)!].sort((a, b) => a - b)
    out.push(picked.map((wi) => line.words[wi]!.text.trim()).filter(Boolean).join(' '))
  }
  return out.filter((t) => t !== '').join(options.newline ?? '\n')
}

/** Character ranges of the words inside `line.text` (located left to right; estimated if a word is not found). */
export function ocrWordRanges(line: OcrLine): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = []
  let cursor = 0
  for (const w of line.words) {
    const found = w.text === '' ? -1 : line.text.indexOf(w.text, cursor)
    const start = found >= 0 ? found : Math.min(cursor, line.text.length)
    const end = Math.min(line.text.length, start + w.text.length)
    out.push({ start, end })
    cursor = found >= 0 ? end : Math.min(line.text.length, end + 1)
  }
  return out
}

/**
 * Folds text for search: lower case, diacritics removed (ç→c, ş→s, ğ→g, ö→o, ü→u, é→e), Turkish
 * İ/I/ı/i all → i, Russian ё → е (й stays й), whitespace runs → one space. `map[k]` is the index
 * in `s` of folded character `k`.
 */
export function foldWithMap(s: string): { text: string; map: number[] } {
  let text = ''
  const map: number[] = []
  let i = 0
  for (const ch of s) {
    if (/\s/u.test(ch)) {
      if (text !== '' && !text.endsWith(' ')) {
        text += ' '
        map.push(i)
      }
    } else {
      let f: string
      if (ch === 'ı') f = 'i'
      else if (ch === 'й' || ch === 'Й') f = 'й'
      else if (ch === 'ё' || ch === 'Ё') f = 'е'
      else f = ch.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
      for (const c of f) {
        text += c
        map.push(i)
      }
    }
    i += ch.length
  }
  return { text, map }
}

/** `foldWithMap(s).text`. */
export function foldForSearch(s: string): string {
  return foldWithMap(s).text
}

export interface OcrSearchMatch {
  /** Line index. */
  line: number
  /** Character range in `line.text` (end exclusive). */
  start: number
  end: number
  /** Indices of the words overlapping the match (for box highlighting). */
  words: number[]
}

/**
 * Case-insensitive, diacritic-tolerant search over line texts (see `foldForSearch`). A query may
 * span words of one line, not lines. Matches are in reading order and do not overlap.
 */
export function searchOcr(result: Pick<OcrPageResult, 'lines'>, query: string, options: { maxMatches?: number } = {}): OcrSearchMatch[] {
  const q = foldForSearch(query).trim()
  if (q === '') return []
  const max = options.maxMatches ?? Infinity
  const out: OcrSearchMatch[] = []
  result.lines.forEach((line, li) => {
    if (out.length >= max) return
    const { text, map } = foldWithMap(line.text)
    let ranges: { start: number; end: number }[] | null = null
    let from = 0
    for (;;) {
      const k = text.indexOf(q, from)
      if (k < 0 || out.length >= max) break
      const start = map[k]!
      const lastSrc = map[k + q.length - 1]!
      const end = lastSrc + (line.text.codePointAt(lastSrc)! > 0xffff ? 2 : 1)
      ranges ??= ocrWordRanges(line)
      const words: number[] = []
      ranges.forEach((r, wi) => {
        if (r.start < end && r.end > start) words.push(wi)
      })
      out.push({ line: li, start, end, words })
      from = k + q.length
    }
  })
  return out
}
