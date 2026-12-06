/**
 * References to OCR items (a whole line or one word of a line) for selection, hit testing and
 * search results. Indices point into `OcrPageResult.lines` and `OcrLine.words`.
 */

/** A whole line (`word` absent) or one word of a line. */
export interface OcrItemRef {
  line: number
  word?: number
}

/** Stable string key for a ref, for `Set<string>` selections: `"3"` (line 3) or `"3:2"` (word 2 of line 3). */
export function ocrItemKey(ref: OcrItemRef): string {
  return ref.word === undefined ? String(ref.line) : `${ref.line}:${ref.word}`
}

/** Inverse of `ocrItemKey`; `null` for a malformed key. */
export function parseOcrItemKey(key: string): OcrItemRef | null {
  const m = /^(\d+)(?::(\d+))?$/.exec(key)
  if (!m) return null
  const line = Number(m[1])
  return m[2] === undefined ? { line } : { line, word: Number(m[2]) }
}

/** Reading order of refs (lines are stored in reading order): by line, then word; a whole line first. */
export function compareOcrItems(a: OcrItemRef, b: OcrItemRef): number {
  if (a.line !== b.line) return a.line - b.line
  return (a.word ?? -1) - (b.word ?? -1)
}

/** Accepts a ref or its string key. */
export function toOcrItemRef(item: OcrItemRef | string): OcrItemRef | null {
  return typeof item === 'string' ? parseOcrItemKey(item) : item
}
