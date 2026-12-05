/**
 * Parses a page range typed by the user, such as "1-3, 5, 8-" (pure, unit
 * tested). Page numbers are 1-based in the text; the result is 0-based, in
 * the typed order (duplicates kept: "1, 1" copies page 1 twice).
 *
 * Accepted: numbers, "a-b" (also "b-a" for a reversed run), "a-" (to the
 * end) and "-b" (from the start), separated by commas, semicolons or spaces.
 * En and em dashes count as hyphens.
 */

export type PageRangeError = { kind: 'empty' } | { kind: 'syntax'; token: string } | { kind: 'outOfRange'; token: string }

export type RangeResult = { ok: true; pages: number[] } | { ok: false; error: PageRangeError }

const TOKEN = /^(\d*)-(\d*)$|^(\d+)$/

export function parsePageRange(text: string, pageCount: number): RangeResult {
  const tokens = text
    .replace(/[‒-―−]/g, '-')
    .replace(/\s*-\s*/g, '-')
    .split(/[\s,;]+/)
    .filter((t) => t.length > 0)
  if (tokens.length === 0) return { ok: false, error: { kind: 'empty' } }
  const pages: number[] = []
  for (const token of tokens) {
    const m = TOKEN.exec(token)
    if (!m || token === '-') return { ok: false, error: { kind: 'syntax', token } }
    let from: number
    let to: number
    if (m[3] !== undefined) {
      from = to = Number(m[3])
    } else {
      from = m[1] ? Number(m[1]) : 1
      to = m[2] ? Number(m[2]) : pageCount
    }
    if (from < 1 || to < 1 || from > pageCount || to > pageCount) {
      return { ok: false, error: { kind: 'outOfRange', token } }
    }
    const step = from <= to ? 1 : -1
    for (let p = from; p !== to + step; p += step) pages.push(p - 1)
  }
  return { ok: true, pages }
}
