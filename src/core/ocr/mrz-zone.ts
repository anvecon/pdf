/**
 * MRZ second pass: locates the machine readable zone in a first OCR result, and merges a better
 * reading of that zone (PP-OCR, see ppocr.ts) back into the result. Pure: no DOM, no Node.
 *
 * Tesseract's general models read the OCR-B MRZ font with errors that check digits cannot always
 * repair, and nothing checks the name line. A recogniser restricted to the MRZ alphabet reads it
 * far better, so the zone is re-read and the reading with the better check digits is kept.
 */
import type { OcrBox, OcrLine, OcrPageResult } from './types'
import { unionBoxes } from './geometry'
import { findMrz, mrzCandidateLines, type MrzResult } from './mrz'
import { orderLines } from './reading-order'
import type { RecognizedLine } from './ppocr'

export interface MrzZone {
  /** Region to re-read, in image pixels (full image width, the MRZ rows ± one row pitch). */
  box: OcrBox
  /** Indices of the result's lines in the zone that looked like MRZ lines. */
  lines: number[]
}

const center = (b: OcrBox): number => b.y + b.height / 2

/** Mostly MRZ characters (Cyrillic capitals that look like Latin ones allowed) and no lower case. */
function mrzAlphabet(text: string): boolean {
  if (/\p{Ll}/u.test(text)) return false
  const chars = [...text.replace(/\s+/gu, '')]
  return chars.filter((c) => /[A-Z0-9<«‹АВЕКМНОРСТХ]/u.test(c)).length >= 0.85 * chars.length
}

/**
 * The MRZ zone of a page, or null when the page shows no MRZ. A zone needs either an MRZ that
 * `findMrz` parses, or at least two MRZ-like lines stacked closely with aligned left edges, or one
 * MRZ-like line with many fillers.
 */
export function findMrzZone(result: OcrPageResult): MrzZone | null {
  const lines = result.lines
  let indices: number[]
  const mrz = findMrz(lines)
  if (mrz) indices = [...new Set(mrz.lines.map((l) => l.source))]
  else {
    const cand = mrzCandidateLines(lines).filter((i) => mrzAlphabet(lines[i]!.text))
    indices = []
    for (const i of cand) {
      const a = lines[i]!.box
      const neighbour = cand.some((j) => {
        if (j === i) return false
        const b = lines[j]!.box
        const h = Math.max(a.height, b.height)
        return Math.abs(center(a) - center(b)) < 3 * h && Math.abs(a.x - b.x) < 3 * h
      })
      const fillers = (lines[i]!.text.match(/</g) ?? []).length
      if (neighbour || fillers >= 5) indices.push(i)
    }
  }
  if (indices.length === 0) return null
  const boxes = indices.map((i) => lines[i]!.box)
  const u = unionBoxes(boxes)!
  const lineHeight = Math.max(...boxes.map((b) => b.height))
  const pitch = indices.length > 1 ? Math.max(lineHeight, u.height / indices.length) : 1.5 * lineHeight
  const y0 = Math.max(0, Math.floor(u.y - pitch))
  const y1 = Math.min(result.imageHeight, Math.ceil(u.y + u.height + pitch))
  if (y1 - y0 < 8) return null
  return { box: { x: 0, y: y0, width: result.imageWidth, height: y1 - y0 }, lines: indices.sort((a, b) => a - b) }
}

/** Joins recognised boxes on one visual row (MRZ text has no spaces), top to bottom. */
export function mrzRows(lines: readonly RecognizedLine[]): RecognizedLine[] {
  const sorted = lines.filter((l) => l.text).sort((a, b) => center(a.box) - center(b.box))
  const rows: RecognizedLine[][] = []
  for (const l of sorted) {
    const last = rows[rows.length - 1]
    const ref = last?.[0]
    if (ref && Math.abs(center(ref.box) - center(l.box)) < 0.5 * Math.min(ref.box.height, l.box.height)) last.push(l)
    else rows.push([l])
  }
  return rows.map((row) => {
    row.sort((a, b) => a.box.x - b.box.x)
    const chars = row.reduce((s, l) => s + l.text.length, 0)
    return {
      text: row.map((l) => l.text).join(''),
      box: unionBoxes(row.map((l) => l.box))!,
      confidence: chars ? row.reduce((s, l) => s + l.confidence * l.text.length, 0) / chars : 0,
    }
  })
}

function mrzScore(mrz: MrzResult | null): number {
  if (!mrz) return -1
  if (mrz.valid) return 100
  return Object.values(mrz.checks).filter((v) => v === true).length
}

function overlapsRow(line: OcrLine, row: OcrBox): boolean {
  const b = line.box
  const dy = Math.min(b.y + b.height, row.y + row.height) - Math.max(b.y, row.y)
  const dx = Math.min(b.x + b.width, row.x + row.width) - Math.max(b.x, row.x)
  return dx > 0 && dy >= 0.5 * Math.min(b.height, row.height)
}

/**
 * Merges a second reading of the MRZ zone into the result when it is better: a reading whose
 * check digits all pass wins; if both pass, or neither does, the one with at least as many
 * passing check digits as the first reading wins, preferring the second reading. Returns the new
 * result (input not mutated), or null to keep the first reading.
 *
 * The MRZ lines of the first reading (and any other line on the same rows) are replaced by the
 * second reading's lines, one word per MRZ line with the detected line box.
 */
export function mergeMrzReading(result: OcrPageResult, zone: MrzZone, reading: readonly RecognizedLine[]): OcrPageResult | null {
  const rows = mrzRows(reading)
  const second = findMrz(rows.map((r) => r.text))
  if (!second) return null
  const first = findMrz(result.lines)
  if (mrzScore(second) < mrzScore(first)) return null
  // With every check digit passing, the repaired lines are used (e.g. a 0 read in a letter field
  // becomes O), so the text list and copy show the same MRZ as the fields.
  const used = second.lines.map((l) => ({ ...rows[l.source]!, text: second.valid ? l.text : rows[l.source]!.text }))
  const drop = new Set(zone.lines)
  result.lines.forEach((line, i) => {
    if (used.some((r) => overlapsRow(line, r.box))) drop.add(i)
  })
  const added: OcrLine[] = used.map((r) => ({
    text: r.text,
    box: r.box,
    words: [{ text: r.text, box: r.box, confidence: r.confidence }],
    confidence: r.confidence,
  }))
  const lines = orderLines([...result.lines.filter((_, i) => !drop.has(i)), ...added])
  return { ...result, lines }
}
