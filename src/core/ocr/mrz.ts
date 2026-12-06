/**
 * ICAO Doc 9303 machine readable zone: detection among OCR lines, repair of OCR noise and parsing.
 *
 * Formats: TD3 (passport, 2×44), TD2 (2×36), TD1 (ID card, 3×30), MRV-A (visa, 2×44) and
 * MRV-B (visa, 2×36). Non-ICAO zones (e.g. the Russian internal passport) are out of scope.
 *
 * Pipeline: each candidate line is normalised (spaces removed, upper case, Cyrillic/Greek
 * look-alikes → Latin, `«‹(` … → `<`), its length is fixed to the format length (fillers inserted
 * or removed, or one arbitrary insertion/deletion), then characters are repaired by field type
 * (digits in date/check positions, letters in name/country positions) and, in alphanumeric
 * fields, by trying the usual confusions (0/O, 1/I/L, 8/B, 5/S, 2/Z, 6/G, filler K/C/L) against
 * the check digits: the variant with the fewest changes that makes the check digit pass wins, and
 * an alternative is never chosen when it fails a check another candidate passes. Line
 * combinations (any order) are scored by passing check digits, then fewest corrections.
 */
import type { OcrLine } from './types'

export type MrzFormat = 'TD1' | 'TD2' | 'TD3' | 'MRVA' | 'MRVB'
export type MrzDocumentType = 'passport' | 'idCard' | 'visa' | 'other'
export type MrzCheckName = 'documentNumber' | 'birthDate' | 'expiryDate' | 'optionalData' | 'composite'

export type MrzFieldName =
  | 'documentCode'
  | 'issuingState'
  | 'name'
  | 'surname'
  | 'givenNames'
  | 'documentNumber'
  | 'documentNumberOverflow'
  | 'documentNumberCheck'
  | 'nationality'
  | 'birthDate'
  | 'birthDateCheck'
  | 'sex'
  | 'expiryDate'
  | 'expiryDateCheck'
  | 'optionalData'
  | 'optionalDataCheck'
  | 'optionalData2'
  | 'compositeCheck'

/** Where a field sits: `line` indexes `MrzResult.lines`, `start`/`end` (exclusive) its corrected text. */
export interface MrzFieldLocation {
  line: number
  start: number
  end: number
  /** Index of the input line the MRZ line came from. */
  sourceLine: number
  /** Character range in the input line's raw text, when it can be mapped (absent for inserted fillers only). */
  sourceStart?: number
  sourceEnd?: number
}

export type MrzFields = { [K in MrzFieldName]?: MrzFieldLocation }

export interface MrzDate {
  /** YYMMDD as in the zone (after repair). */
  raw: string
  /**
   * YYYY-MM-DD, or null when not a valid date. Expiry: 20YY. Birth: 20YY unless that is after
   * `today`, then 19YY.
   */
  iso: string | null
}

export interface MrzLine {
  /** Corrected line, exactly the format length. */
  text: string
  /** Index of the input line. */
  source: number
  /** The input line's raw text. */
  raw: string
  /** Positions in `text` that differ from the OCR text (repaired or inserted characters). */
  corrected: number[]
}

export interface MrzChecks {
  documentNumber: boolean
  birthDate: boolean
  expiryDate: boolean
  /** TD3 only (personal number check digit). */
  optionalData?: boolean
  /** TD1, TD2, TD3 (visas have none). */
  composite?: boolean
}

export interface MrzResult {
  format: MrzFormat
  documentType: MrzDocumentType
  /** e.g. `P`, `I`, `ID`, `AC`, `V` (trailing filler removed). */
  documentCode: string
  issuingState: string
  /** `<` inside a name part becomes a space (ICAO also writes hyphens as `<`). */
  surname: string
  givenNames: string
  /** The name field is full (no trailing filler): ICAO truncates long names this way. */
  nameTruncated: boolean
  /** Full number, including the TD1/TD2 overflow into the optional data. */
  documentNumber: string
  nationality: string
  birthDate: MrzDate
  /** `''` when unspecified (`<`). */
  sex: 'M' | 'F' | 'X' | ''
  expiryDate: MrzDate
  /** TD3: personal number; TD1: line 1 optional data (after an overflow); TD2/MRV: optional data. Fillers at the ends removed, inner fillers → spaces. */
  optionalData: string
  /** TD1 line 2 optional data; `''` for other formats. */
  optionalData2: string
  checks: MrzChecks
  /** Every check digit of the format passes. */
  valid: boolean
  lines: MrzLine[]
  fields: MrzFields
  /** Characters changed, inserted or removed during repair. */
  corrections: number
}

export interface MrzOptions {
  /** Reference date for the birth-date century: `Date` or `YYYY-MM-DD`. Default: the current date. */
  today?: Date | string
}

// ---------------------------------------------------------------- check digits

/** ICAO character value: digits 0–9, A–Z 10–35, `<` 0; -1 for any other character. */
export function mrzCharValue(c: string): number {
  if (c === '<') return 0
  if (c.length !== 1) return -1
  const code = c.charCodeAt(0)
  if (code >= 48 && code <= 57) return code - 48
  if (code >= 65 && code <= 90) return code - 55
  return -1
}

/** ICAO 9303 check digit (weights 7, 3, 1); null if `data` has a character outside `0-9A-Z<`. */
export function mrzCheckDigit(data: string): number | null {
  const weights = [7, 3, 1]
  let sum = 0
  for (let i = 0; i < data.length; i++) {
    const v = mrzCharValue(data.charAt(i))
    if (v < 0) return null
    sum += v * weights[i % 3]!
  }
  return sum % 10
}

// ---------------------------------------------------------------- normalisation

const LOOKALIKE: Record<string, string> = {
  // Cyrillic
  А: 'A', В: 'B', С: 'C', Е: 'E', Н: 'H', К: 'K', М: 'M', О: 'O', Р: 'P', Т: 'T', Х: 'X', У: 'Y', І: 'I', Ј: 'J', Ѕ: 'S', З: '3',
  // Greek
  Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X',
  // filler look-alikes
  '«': '<', '‹': '<', '»': '<', '›': '<', '(': '<', '{': '<', '[': '<', '≤': '<', '≪': '<',
  '|': 'I',
}

/** Normalised MRZ text plus, for every output character, its index in the raw text. */
function normalizeWithMap(raw: string): { text: string; map: number[]; doubles: number[] } {
  let text = ''
  const map: number[] = []
  /** Output positions that came from a double-angle glyph (`«`, `»`, `≪`), which often stands for `<<`. */
  const doubles: number[] = []
  let i = 0
  for (const ch of raw) {
    if (!/\s/u.test(ch)) {
      const d = ch.normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase()
      for (const c0 of d) {
        const c = LOOKALIKE[c0] ?? c0
        if (/^[A-Z0-9<]$/.test(c)) {
          if (c0 === '«' || c0 === '»' || c0 === '≪') doubles.push(text.length)
          text += c
          map.push(i)
        }
      }
    }
    i += ch.length
  }
  return { text, map, doubles }
}

/** Normalises one OCR line to MRZ characters (`A-Z0-9<`): no spaces, upper case, look-alikes mapped, other characters dropped. */
export function normalizeMrzLine(raw: string): string {
  return normalizeWithMap(raw).text
}

// ---------------------------------------------------------------- layouts

/**
 * Character classes: A letter or `<` (codes, countries), M name, N digit (dates), X any
 * (numbers, optional data), C check digit, S sex.
 */
interface CheckRes {
  data: number[]
  at: number
  fillerOk: boolean
}
interface CheckSpec {
  name: MrzCheckName
  resolve(c: readonly string[]): CheckRes
}
interface LineSpec {
  cls: string
  checks: CheckSpec[]
}
interface Layout {
  format: MrzFormat
  length: number
  lines: LineSpec[]
  /** TD1 composite spans lines: [line, start, end) parts and the check position. */
  cross?: { parts: [number, number, number][]; at: [number, number] }
}

const range = (a: number, b: number): number[] => Array.from({ length: b - a }, (_, i) => a + i)
const rep = (c: string, n: number): string => c.repeat(n)

function fixed(name: MrzCheckName, data: number[], at: number, fillerOk = false): CheckSpec {
  const res = { data, at, fillerOk }
  return { name, resolve: () => res }
}

/** Document number check with TD1/TD2 overflow: `<` in the check position, the rest of the number plus its check digit start the optional data. */
function overflowDocCheck(start: number, at: number, optStart: number, optEnd: number): CheckSpec {
  return {
    name: 'documentNumber',
    resolve: (c) => {
      if (c[at] === '<' && c[optStart] !== '<') {
        let end = optStart
        while (end < optEnd && c[end] !== '<') end++
        if (end - optStart >= 2) return { data: [...range(start, at), ...range(optStart, end - 1)], at: end - 1, fillerOk: false }
      }
      return { data: range(start, at), at, fillerOk: false }
    },
  }
}

const L2_HEAD = rep('X', 9) + 'C' + 'AAA' + rep('N', 6) + 'C' + 'S' + rep('N', 6) + 'C'
const BIRTH = fixed('birthDate', range(13, 19), 19)
const EXPIRY = fixed('expiryDate', range(21, 27), 27)

const LAYOUTS: readonly Layout[] = [
  {
    format: 'TD3',
    length: 44,
    lines: [
      { cls: 'AAAAA' + rep('M', 39), checks: [] },
      {
        cls: L2_HEAD + rep('X', 14) + 'CC',
        checks: [
          fixed('documentNumber', range(0, 9), 9),
          BIRTH,
          EXPIRY,
          fixed('optionalData', range(28, 42), 42, true),
          fixed('composite', [...range(0, 10), ...range(13, 20), ...range(21, 43)], 43),
        ],
      },
    ],
  },
  {
    format: 'MRVA',
    length: 44,
    lines: [
      { cls: 'AAAAA' + rep('M', 39), checks: [] },
      { cls: L2_HEAD + rep('X', 16), checks: [fixed('documentNumber', range(0, 9), 9), BIRTH, EXPIRY] },
    ],
  },
  {
    format: 'TD2',
    length: 36,
    lines: [
      { cls: 'AAAAA' + rep('M', 31), checks: [] },
      {
        cls: L2_HEAD + rep('X', 7) + 'C',
        checks: [overflowDocCheck(0, 9, 28, 35), BIRTH, EXPIRY, fixed('composite', [...range(0, 10), ...range(13, 20), ...range(21, 35)], 35)],
      },
    ],
  },
  {
    format: 'MRVB',
    length: 36,
    lines: [
      { cls: 'AAAAA' + rep('M', 31), checks: [] },
      { cls: L2_HEAD + rep('X', 8), checks: [fixed('documentNumber', range(0, 9), 9), BIRTH, EXPIRY] },
    ],
  },
  {
    format: 'TD1',
    length: 30,
    lines: [
      { cls: 'AAAAA' + rep('X', 9) + 'C' + rep('X', 15), checks: [overflowDocCheck(5, 14, 15, 30)] },
      { cls: rep('N', 6) + 'C' + 'S' + rep('N', 6) + 'C' + 'AAA' + rep('X', 11) + 'C', checks: [fixed('birthDate', range(0, 6), 6), fixed('expiryDate', range(8, 14), 14)] },
      { cls: rep('M', 30), checks: [] },
    ],
    cross: {
      parts: [
        [0, 5, 30],
        [1, 0, 7],
        [1, 8, 15],
        [1, 18, 29],
      ],
      at: [1, 29],
    },
  },
]

// ---------------------------------------------------------------- repair

const ALPHA_MAP: Record<string, string> = { '0': 'O', '1': 'I', '2': 'Z', '4': 'A', '5': 'S', '6': 'G', '7': 'T', '8': 'B' }
const NUM_MAP: Record<string, string> = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', J: '1', Z: '2', S: '5', G: '6', T: '7', B: '8', A: '4' }
const SEX_MAP: Record<string, string> = { E: 'F', P: 'F', H: 'M', N: 'M' }
/** Confusions tried against check digits in alphanumeric fields. */
const X_ALT: Record<string, string[]> = {
  '0': ['O'], O: ['0'], Q: ['0'], D: ['0'],
  '1': ['I'], I: ['1'], L: ['1'],
  '8': ['B'], B: ['8'],
  '5': ['S'], S: ['5'],
  '2': ['Z'], Z: ['2'],
  '6': ['G'], G: ['6'],
}
/** Letters OCR returns for the `<` filler. */
const FILLER_LETTERS = new Set(['K', 'C', 'L'])

const isDigit = (c: string): boolean => c >= '0' && c <= '9'
const isLetter = (c: string): boolean => c >= 'A' && c <= 'Z'

function forceClass(cls: string, c: string): string {
  switch (cls) {
    case 'A':
    case 'M':
      return isDigit(c) ? (ALPHA_MAP[c] ?? c) : c
    case 'N':
      return isLetter(c) ? (NUM_MAP[c] ?? c) : c
    case 'C':
      return isLetter(c) ? (NUM_MAP[c] ?? '<') : c
    case 'S':
      return 'MFX<'.includes(c) ? c : (SEX_MAP[c] ?? '<')
    default:
      return c
  }
}

function conforms(cls: string, c: string): boolean {
  switch (cls) {
    case 'A':
    case 'M':
      return isLetter(c) || c === '<'
    case 'N':
    case 'C':
      return isDigit(c) || c === '<'
    case 'S':
      return 'MFX<'.includes(c)
    default:
      return mrzCharValue(c) >= 0
  }
}

/** Filler look-alikes in name fields: K/C/L runs of 3+ at a token end, and K/C/L-only tokens after `<<<`. */
function fixNameFillers(chars: string[], cls: string): void {
  const s = cls.indexOf('M')
  if (s < 0) return
  const e = cls.lastIndexOf('M') + 1
  const tokens: [number, number][] = []
  for (let i = s; i < e; ) {
    if (chars[i] === '<') {
      i++
      continue
    }
    let j = i
    while (j < e && chars[j] !== '<') j++
    tokens.push([i, j])
    i = j
  }
  for (const [a, b] of tokens) {
    let k = b
    while (k > a && FILLER_LETTERS.has(chars[k - 1]!)) k--
    if (b - k >= 3) for (let p = k; p < b; p++) chars[p] = '<'
  }
  // K/C/L-only tokens after the name has ended: after `<<<`, or after a second `<<` (only one
  // `<<`, between primary and secondary identifier, is legitimate)
  const seg = chars.slice(s, e).join('')
  const end3 = seg.indexOf('<<<')
  const sep = seg.indexOf('<<')
  for (const [a, b] of tokens) {
    const afterEnd = end3 >= 0 && a >= s + end3
    const secondSep = sep >= 0 && a > s + sep + 2 && chars[a - 1] === '<' && chars[a - 2] === '<'
    if (!afterEnd && !secondSep) continue
    let all = true
    for (let p = a; p < b; p++) if (!FILLER_LETTERS.has(chars[p]!)) all = false
    if (all) for (let p = a; p < b; p++) chars[p] = '<'
  }
}

/** Is everything after `pos` in its alphanumeric field a filler or filler look-alike? */
function trailingFiller(chars: readonly string[], cls: string, pos: number): boolean {
  for (let q = pos + 1; q < cls.length && cls[q] === 'X'; q++) {
    const c = chars[q]!
    if (c !== '<' && !FILLER_LETTERS.has(c)) return false
  }
  return true
}

/**
 * Priors for alphanumeric fields where check digits cannot help, because the two readings have
 * the same value mod 10 (weights 7, 3, 1 are coprime to 10): `K` (20) vs `<` (0), `L` (21) vs
 * `1`, `G` (16) vs `6`.
 * - a filler look-alike after a `<` at the end of a field → `<`;
 * - `K` followed only by fillers (at least two) to the end of the field → `<`;
 * - `L` / `G` between two digits → `1` / `6`.
 */
function fixAlphanumeric(chars: string[], cls: string): void {
  for (let p = 0; p < cls.length; p++) {
    if (cls[p] !== 'X') continue
    const c = chars[p]!
    const prev = cls[p - 1] === 'X' ? (chars[p - 1] ?? '') : ''
    const next = cls[p + 1] === 'X' ? (chars[p + 1] ?? '') : ''
    if (FILLER_LETTERS.has(c) && trailingFiller(chars, cls, p)) {
      let after = 0
      for (let q = p + 1; q < cls.length && cls[q] === 'X'; q++) after++
      if (prev === '<' || (c === 'K' && after >= 2)) {
        chars[p] = '<'
        continue
      }
    }
    if ((c === 'L' || c === 'G') && isDigit(prev) && isDigit(next)) chars[p] = c === 'L' ? '1' : '6'
  }
}

/** Plausibility cost of one confusion: filler fixes are cheap, a letter among digits (or the reverse) is dear. */
function changeCost(chars: readonly string[], p: number, alt: string): number {
  if (alt === '<') return 0.5
  const prev = chars[p - 1] ?? ''
  const next = chars[p + 1] ?? ''
  if (isLetter(alt) && isDigit(prev) && isDigit(next)) return 1.5
  if (isDigit(alt) && isLetter(prev) && isLetter(next)) return 1.5
  return 1
}

function checkPasses(chars: readonly string[], res: CheckRes): boolean {
  const ch = chars[res.at] ?? ''
  const data = res.data.map((p) => chars[p] ?? '')
  if (ch === '<') return res.fillerOk && data.every((c) => c === '<')
  if (!isDigit(ch)) return false
  return mrzCheckDigit(data.join('')) === Number(ch)
}

function alternatives(chars: readonly string[], cls: string, p: number): string[] {
  const c = chars[p]!
  if (cls[p] !== 'X') return [c]
  const out = [c, ...(X_ALT[c] ?? [])]
  if (FILLER_LETTERS.has(c) && trailingFiller(chars, cls, p)) out.push('<')
  return [...new Set(out)]
}

interface CheckOption {
  assign: [number, string][]
  changes: number
  cost: number
  pass: boolean
}

const NO_OPTION: CheckOption = { assign: [], changes: 0, cost: 0, pass: false }

/**
 * Passing variants of a check with at most `maxChanges` confusions tried (fewest changes first,
 * at most 3); `[NO_OPTION]` when none passes. The unchanged text, when it passes, comes first.
 */
function enumerateCheck(chars: readonly string[], cls: string, res: CheckRes, maxChanges: number, skip?: ReadonlySet<number>): CheckOption[] {
  const amb: { pos: number; alts: string[] }[] = []
  if (maxChanges > 0) {
    for (const p of [...res.data, res.at]) {
      if (skip?.has(p)) continue
      const alts = alternatives(chars, cls, p)
      if (alts.length > 1) amb.push({ pos: p, alts: alts.slice(1) })
    }
  }
  const work = chars.slice()
  const found: CheckOption[] = []
  const assign: [number, string][] = []
  const visit = (from: number): void => {
    if (checkPasses(work, res)) {
      const cost = assign.reduce((sum, [p, c]) => sum + changeCost(chars, p, c), 0)
      found.push({ assign: assign.slice(), changes: assign.length, cost, pass: true })
    }
    if (assign.length >= maxChanges) return
    for (let k = from; k < amb.length; k++) {
      const a = amb[k]!
      const keep = work[a.pos]!
      for (const alt of a.alts) {
        work[a.pos] = alt
        assign.push([a.pos, alt])
        visit(k + 1)
        assign.pop()
      }
      work[a.pos] = keep
    }
  }
  visit(0)
  if (found.length === 0) return [NO_OPTION]
  found.sort((a, b) => a.cost - b.cost)
  return found.slice(0, 3)
}

interface RepairedLine {
  chars: string[]
  passed: number
  changes: number
  /** Changes made by trying confusions against check digits (not by field type). */
  checkRepairs: number
  bad: number
}

function repairLine(text: string, spec: LineSpec, maxChanges: number): RepairedLine {
  const orig = Array.from(text)
  const cls = spec.cls
  const chars = orig.map((c, i) => forceClass(cls[i]!, c))
  fixNameFillers(chars, cls)
  fixAlphanumeric(chars, cls)

  const plain = spec.checks.filter((c) => c.name !== 'composite')
  const composite = spec.checks.find((c) => c.name === 'composite')
  const lists = plain.map((c) => enumerateCheck(chars, cls, c.resolve(chars), maxChanges))
  let best: { assign: [number, string][]; passed: number; changes: number; cost: number } | null = null
  const covered = new Set<number>()
  for (const c of plain) {
    const r = c.resolve(chars)
    for (const p of [...r.data, r.at]) covered.add(p)
  }
  const pick = new Array<number>(lists.length).fill(0)
  for (;;) {
    const assign: [number, string][] = []
    let passed = 0
    let changes = 0
    let cost = 0
    pick.forEach((oi, li) => {
      const o = lists[li]![oi]!
      assign.push(...o.assign)
      if (o.pass) passed++
      changes += o.changes
      cost += o.cost
    })
    if (composite) {
      const trial = chars.slice()
      for (const [p, c] of assign) trial[p] = c
      const o = enumerateCheck(trial, cls, composite.resolve(trial), maxChanges, covered)[0]!
      assign.push(...o.assign)
      if (o.pass) passed++
      changes += o.changes
      cost += o.cost
    }
    if (!best || passed > best.passed || (passed === best.passed && cost < best.cost)) best = { assign, passed, changes, cost }
    if (!composite) break
    let k = 0
    while (k < pick.length) {
      pick[k]!++
      if (pick[k]! < lists[k]!.length) break
      pick[k] = 0
      k++
    }
    if (k === pick.length) break
  }
  for (const [p, c] of best!.assign) chars[p] = c
  let changes = 0
  let bad = 0
  chars.forEach((c, i) => {
    if (c !== orig[i]) changes++
    if (!conforms(cls[i]!, c)) bad++
  })
  return { chars, passed: best!.passed, changes, checkRepairs: best!.changes, bad }
}

// ---------------------------------------------------------------- length fixing

interface Variant {
  text: string
  map: number[]
  edits: number
}

function fillerRuns(text: string): [number, number][] {
  const runs: [number, number][] = []
  for (let i = 0; i < text.length; ) {
    if (text[i] !== '<') {
      i++
      continue
    }
    let j = i
    while (j < text.length && text[j] === '<') j++
    runs.push([i, j - i])
    i = j
  }
  return runs
}

/** Variants of a normalised line with exactly `target` characters (preferred edits first). */
function lengthVariants(text: string, map: number[], target: number, doubles: readonly number[] = []): Variant[] {
  const d = target - text.length
  if (d === 0) return [{ text, map, edits: 0 }]
  if (Math.abs(d) > 4) return []
  const out = new Map<string, Variant>()
  const add = (t: string, m: number[]): void => {
    if (!out.has(t)) out.set(t, { text: t, map: m, edits: Math.abs(d) })
  }
  const insert = (pos: number, n: number): void =>
    add(text.slice(0, pos) + rep('<', n) + text.slice(pos), [...map.slice(0, pos), ...new Array<number>(n).fill(-1), ...map.slice(pos)])
  const remove = (pos: number, n: number): void => add(text.slice(0, pos) + text.slice(pos + n), [...map.slice(0, pos), ...map.slice(pos + n)])
  const runs = fillerRuns(text).sort((a, b) => b[1] - a[1])
  if (d > 0) {
    // `«` usually stands for `<<`: expand double-angle glyphs first, the rest goes into filler runs
    const used = Math.min(d, doubles.length)
    if (used > 0 && doubles.length <= 8) {
      for (const subset of subsets(doubles, used)) {
        let t = text
        let m = map
        for (const pos of subset.slice().sort((a, b) => b - a)) {
          t = t.slice(0, pos) + '<' + t.slice(pos)
          m = [...m.slice(0, pos), -1, ...m.slice(pos)]
        }
        const rest = d - used
        if (rest === 0) add(t, m)
        else {
          for (const [rs] of fillerRuns(t).sort((a, b) => b[1] - a[1])) add(t.slice(0, rs) + rep('<', rest) + t.slice(rs), [...m.slice(0, rs), ...new Array<number>(rest).fill(-1), ...m.slice(rs)])
          add(t + rep('<', rest), [...m, ...new Array<number>(rest).fill(-1)])
        }
      }
    }
    for (const [s] of runs) insert(s, d)
    insert(text.length, d)
    insert(0, d)
    if (d === 1) for (let p = 0; p <= text.length; p++) insert(p, 1)
  } else {
    const k = -d
    for (const [s, n] of runs) if (n >= k) remove(s, k)
    remove(text.length - k, k)
    remove(0, k)
    if (k === 1) for (let p = 0; p < text.length; p++) remove(p, 1)
  }
  return [...out.values()]
}

function subsets<T>(items: readonly T[], k: number): T[][] {
  if (k === 0) return [[]]
  const out: T[][] = []
  items.forEach((it, i) => {
    for (const rest of subsets(items.slice(i + 1), k - 1)) out.push([it, ...rest])
  })
  return out
}

// ---------------------------------------------------------------- evaluation

interface Prepared {
  index: number
  raw: string
  text: string
  map: number[]
  doubles: number[]
}

interface LineCandidate {
  variant: Variant
  rep: RepairedLine
  score: number
}

function computeChecks(layout: Layout, lines: readonly string[][]): Map<MrzCheckName, boolean> {
  const out = new Map<MrzCheckName, boolean>()
  layout.lines.forEach((spec, li) => {
    for (const c of spec.checks) out.set(c.name, checkPasses(lines[li]!, c.resolve(lines[li]!)))
  })
  if (layout.cross) {
    let data = ''
    for (const [li, a, b] of layout.cross.parts) data += lines[li]!.slice(a, b).join('')
    const ch = lines[layout.cross.at[0]]![layout.cross.at[1]] ?? ''
    out.set('composite', isDigit(ch) && mrzCheckDigit(data) === Number(ch))
  }
  return out
}

function validDate(raw: string): boolean {
  if (!/^\d{6}$/.test(raw)) return false
  const m = Number(raw.slice(2, 4))
  const d = Number(raw.slice(4, 6))
  return m >= 1 && m <= 12 && d >= 1 && d <= 31
}

const DATE_POS: Record<MrzFormat, { birth: [number, number]; expiry: [number, number] }> = {
  TD3: { birth: [1, 13], expiry: [1, 21] },
  MRVA: { birth: [1, 13], expiry: [1, 21] },
  TD2: { birth: [1, 13], expiry: [1, 21] },
  MRVB: { birth: [1, 13], expiry: [1, 21] },
  TD1: { birth: [1, 0], expiry: [1, 8] },
}

interface Evaluated {
  layout: Layout
  sources: Prepared[]
  chosen: LineCandidate[]
  score: number
  passed: number
}

const STATE_RE = /^[A-Z]{1,3}<{0,2}$/

/** Plausibility of one line's fixed fields: document code, country codes, dates. */
function lineStructure(layout: Layout, role: number, chars: readonly string[]): number {
  const t = chars.join('')
  let score = 0
  const visa = layout.format === 'MRVA' || layout.format === 'MRVB'
  if (role === 0) {
    const code = t.charAt(0)
    if ('PIACV'.includes(code)) score += 3
    if ((code === 'V') !== visa) score -= 5
    if (STATE_RE.test(t.slice(2, 5))) score += 2
    if (t.charAt(1) === '<') score += 0.5
  }
  const dp = DATE_POS[layout.format]
  for (const [li, s] of [dp.birth, dp.expiry]) if (li === role && validDate(t.slice(s, s + 6))) score += 1
  const nat = layout.format === 'TD1' ? [1, 15] : [1, 10]
  if (nat[0] === role && STATE_RE.test(t.slice(nat[1], nat[1]! + 3))) score += 1
  return score
}

function evaluate(layout: Layout, sources: Prepared[], chosen: LineCandidate[]): Evaluated {
  const lines = chosen.map((c) => c.rep.chars)
  const checks = computeChecks(layout, lines)
  const passed = [...checks.values()].filter(Boolean).length
  let score = 10 * passed
  for (const c of chosen) score -= c.rep.changes + 3 * c.variant.edits + 2 * c.rep.bad
  // Check-digit-driven repairs are trusted only when the composite check confirms them (formats
  // with a composite); otherwise a misread check digit would "repair" the data into a wrong value.
  if (checks.has('composite') && !checks.get('composite')) for (const c of chosen) score -= 15 * c.rep.checkRepairs
  lines.forEach((l, role) => (score += lineStructure(layout, role, l)))
  for (let k = 1; k < sources.length; k++) if (sources[k]!.index === sources[k - 1]!.index + 1) score += 2
  return { layout, sources, chosen, score, passed }
}

function lineCandidates(p: Prepared, layout: Layout, role: number, cache: Map<string, LineCandidate[]>): LineCandidate[] {
  const key = `${p.index}|${layout.format}|${role}`
  const hit = cache.get(key)
  if (hit) return hit
  const spec = layout.lines[role]!
  const variants = lengthVariants(p.text, p.map, layout.length, p.doubles)
  const top: LineCandidate[] = []
  // Confusions tried per check digit: 2 when a composite check can confirm them, else 1.
  const maxChanges = layout.format === 'MRVA' || layout.format === 'MRVB' ? 1 : 2
  for (const tries of [maxChanges, 0]) {
    const scored = variants.map((variant, order) => {
      const r = repairLine(variant.text, spec, tries)
      return { variant, rep: r, score: 10 * r.passed - r.changes - 3 * variant.edits - 2 * r.bad + lineStructure(layout, role, r.chars), order }
    })
    scored.sort((a, b) => b.score - a.score || a.order - b.order)
    for (const { variant, rep, score } of scored.slice(0, 2)) {
      if (tries === 0 && rep.checkRepairs === 0 && top.some((t) => t.rep.checkRepairs === 0 && t.variant.text === variant.text)) continue
      top.push({ variant, rep, score })
    }
  }
  cache.set(key, top)
  return top
}

function permutations<T>(items: readonly T[], k: number): T[][] {
  if (k === 0) return [[]]
  const out: T[][] = []
  items.forEach((it, i) => {
    const rest = items.filter((_, j) => j !== i)
    for (const p of permutations(rest, k - 1)) out.push([it, ...p])
  })
  return out
}

function product<T>(lists: readonly T[][]): T[][] {
  return lists.reduce<T[][]>((acc, list) => acc.flatMap((a) => list.map((x) => [...a, x])), [[]])
}

function bestFor(layout: Layout, prepared: readonly Prepared[], ordered: boolean, cache: Map<string, LineCandidate[]>): Evaluated | null {
  const n = layout.lines.length
  const fits = prepared.filter((p) => Math.abs(p.text.length - layout.length) <= 4)
  if (fits.length < n) return null
  let combos: Prepared[][]
  if (ordered) combos = [fits.slice(0, n)]
  else {
    // keep the most MRZ-like lines (fillers, exact length) so permutations stay cheap
    const likeness = (p: Prepared): number => (p.text.match(/</g) ?? []).length - 3 * Math.abs(p.text.length - layout.length)
    const pool = fits
      .map((p) => ({ p, k: likeness(p) }))
      .sort((a, b) => b.k - a.k)
      .slice(0, n === 3 ? 8 : 12)
      .map((x) => x.p)
      .sort((a, b) => a.index - b.index)
    combos = permutations(pool, n)
  }
  let best: Evaluated | null = null
  for (const sources of combos) {
    const lists = sources.map((p, role) => lineCandidates(p, layout, role, cache))
    if (lists.some((l) => l.length === 0)) continue
    for (const chosen of product(lists)) {
      const e = evaluate(layout, sources, chosen)
      if (!best || e.score > best.score) best = e
    }
  }
  return best
}

// ---------------------------------------------------------------- parsing

function todayIso(today: Date | string | undefined): string {
  if (typeof today === 'string') return today.slice(0, 10)
  const d = today ?? new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function isoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1) return null
  const dim = [31, year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!
  if (day > dim) return null
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Expiry: 20YY. Birth: 20YY unless that date is after `today`, then 19YY. */
function mrzDate(raw: string, kind: 'birth' | 'expiry', today: string): MrzDate {
  if (!/^\d{6}$/.test(raw)) return { raw, iso: null }
  const yy = Number(raw.slice(0, 2))
  const mm = Number(raw.slice(2, 4))
  const dd = Number(raw.slice(4, 6))
  if (kind === 'expiry') return { raw, iso: isoDate(2000 + yy, mm, dd) }
  const recent = isoDate(2000 + yy, mm, dd)
  if (recent && recent <= today) return { raw, iso: recent }
  return { raw, iso: isoDate(1900 + yy, mm, dd) }
}

const clean = (s: string): string => s.replace(/^<+|<+$/g, '').replace(/<+/g, ' ')

interface Spot {
  line: number
  start: number
  end: number
}

interface FieldSpec {
  code: Spot
  state: Spot
  name: Spot
  doc: Spot
  docCheck: Spot
  nationality: Spot
  birth: Spot
  birthCheck: Spot
  sex: Spot
  expiry: Spot
  expiryCheck: Spot
  optional: Spot
  optionalCheck?: Spot
  optional2?: Spot
  composite?: Spot
  overflow: boolean
}

const sp = (line: number, start: number, end: number = start + 1): Spot => ({ line, start, end })

function fieldSpec(format: MrzFormat): FieldSpec {
  if (format === 'TD1') {
    return {
      code: sp(0, 0, 2), state: sp(0, 2, 5), doc: sp(0, 5, 14), docCheck: sp(0, 14), optional: sp(0, 15, 30),
      birth: sp(1, 0, 6), birthCheck: sp(1, 6), sex: sp(1, 7), expiry: sp(1, 8, 14), expiryCheck: sp(1, 14),
      nationality: sp(1, 15, 18), optional2: sp(1, 18, 29), composite: sp(1, 29), name: sp(2, 0, 30), overflow: true,
    }
  }
  const len = LAYOUTS.find((l) => l.format === format)!.length
  const base = {
    code: sp(0, 0, 2), state: sp(0, 2, 5), name: sp(0, 5, len), doc: sp(1, 0, 9), docCheck: sp(1, 9),
    nationality: sp(1, 10, 13), birth: sp(1, 13, 19), birthCheck: sp(1, 19), sex: sp(1, 20), expiry: sp(1, 21, 27), expiryCheck: sp(1, 27),
  }
  switch (format) {
    case 'TD3':
      return { ...base, optional: sp(1, 28, 42), optionalCheck: sp(1, 42), composite: sp(1, 43), overflow: false }
    case 'MRVA':
      return { ...base, optional: sp(1, 28, 44), overflow: false }
    case 'TD2':
      return { ...base, optional: sp(1, 28, 35), composite: sp(1, 35), overflow: true }
    default:
      return { ...base, optional: sp(1, 28, 36), overflow: false }
  }
}

function buildResult(best: Evaluated, options: MrzOptions): MrzResult {
  const { layout, sources, chosen } = best
  const texts = chosen.map((c) => c.rep.chars.join(''))
  const fs = fieldSpec(layout.format)
  const get = (s: Spot): string => texts[s.line]!.slice(s.start, s.end)
  const fields: MrzFields = {}
  const locate = (name: MrzFieldName, s: Spot): void => {
    if (s.end <= s.start) return
    const loc: MrzFieldLocation = { line: s.line, start: s.start, end: s.end, sourceLine: sources[s.line]!.index }
    const mapped = chosen[s.line]!.variant.map.slice(s.start, s.end).filter((m) => m >= 0)
    if (mapped.length) {
      loc.sourceStart = Math.min(...mapped)
      const last = Math.max(...mapped)
      loc.sourceEnd = last + (sources[s.line]!.raw.codePointAt(last)! > 0xffff ? 2 : 1)
    }
    fields[name] = loc
  }

  // document number, with overflow into the optional data
  let documentNumber = get(fs.doc).replace(/<+$/, '')
  let docCheck = fs.docCheck
  let optional = fs.optional
  if (fs.overflow && get(fs.docCheck) === '<' && get(sp(optional.line, optional.start)) !== '<') {
    const t = texts[optional.line]!
    let end = optional.start
    while (end < optional.end && t[end] !== '<') end++
    if (end - optional.start >= 2) {
      const ovf = sp(optional.line, optional.start, end - 1)
      documentNumber = get(fs.doc).replace(/<+/g, '') + get(ovf)
      locate('documentNumberOverflow', ovf)
      docCheck = sp(optional.line, end - 1)
      optional = sp(optional.line, end, optional.end)
    }
  }

  // name
  const nameText = get(fs.name)
  const trimmed = nameText.replace(/<+$/, '').length
  const sep = nameText.indexOf('<<')
  let surnameEnd = trimmed
  let givenStart = trimmed
  if (sep >= 0 && sep < trimmed) {
    surnameEnd = sep
    givenStart = sep + 2
    while (givenStart < trimmed && nameText[givenStart] === '<') givenStart++
  }
  const n0 = fs.name.start
  locate('name', fs.name)
  locate('surname', sp(fs.name.line, n0, n0 + surnameEnd))
  locate('givenNames', sp(fs.name.line, n0 + givenStart, n0 + trimmed))

  locate('documentCode', fs.code)
  locate('issuingState', fs.state)
  locate('documentNumber', fs.doc)
  locate('documentNumberCheck', docCheck)
  locate('nationality', fs.nationality)
  locate('birthDate', fs.birth)
  locate('birthDateCheck', fs.birthCheck)
  locate('sex', fs.sex)
  locate('expiryDate', fs.expiry)
  locate('expiryDateCheck', fs.expiryCheck)
  locate('optionalData', optional)
  if (fs.optionalCheck) locate('optionalDataCheck', fs.optionalCheck)
  if (fs.optional2) locate('optionalData2', fs.optional2)
  if (fs.composite) locate('compositeCheck', fs.composite)

  const computed = computeChecks(
    layout,
    chosen.map((c) => c.rep.chars),
  )
  const checks: MrzChecks = {
    documentNumber: computed.get('documentNumber') ?? false,
    birthDate: computed.get('birthDate') ?? false,
    expiryDate: computed.get('expiryDate') ?? false,
  }
  if (computed.has('optionalData')) checks.optionalData = computed.get('optionalData')!
  if (computed.has('composite')) checks.composite = computed.get('composite')!

  const code = get(fs.code).replace(/<+$/, '')
  const documentType: MrzDocumentType = code.startsWith('P') ? 'passport' : code.startsWith('V') ? 'visa' : /^[IAC]/.test(code) ? 'idCard' : 'other'
  const sexChar = get(fs.sex)
  const today = todayIso(options.today)

  const lines: MrzLine[] = chosen.map((c, li) => {
    const corrected: number[] = []
    for (let i = 0; i < texts[li]!.length; i++) if (c.variant.map[i] === -1 || c.variant.text[i] !== texts[li]![i]) corrected.push(i)
    return { text: texts[li]!, source: sources[li]!.index, raw: sources[li]!.raw, corrected }
  })

  return {
    format: layout.format,
    documentType,
    documentCode: code,
    issuingState: clean(get(fs.state)),
    surname: clean(nameText.slice(0, surnameEnd)),
    givenNames: clean(nameText.slice(givenStart, trimmed)),
    nameTruncated: !nameText.endsWith('<'),
    documentNumber,
    nationality: clean(get(fs.nationality)),
    birthDate: mrzDate(get(fs.birth), 'birth', today),
    sex: sexChar === 'M' || sexChar === 'F' || sexChar === 'X' ? sexChar : '',
    expiryDate: mrzDate(get(fs.expiry), 'expiry', today),
    optionalData: clean(get(optional)),
    optionalData2: fs.optional2 ? clean(get(fs.optional2)) : '',
    checks,
    valid: [...computed.values()].every(Boolean),
    lines,
    fields,
    corrections: chosen.reduce((s, c) => s + c.rep.changes + c.variant.edits, 0),
  }
}

// ---------------------------------------------------------------- public entry points

function prepare(lines: readonly (string | OcrLine)[]): Prepared[] {
  return lines.map((l, index) => {
    const raw = typeof l === 'string' ? l : l.text
    const { text, map, doubles } = normalizeWithMap(raw)
    return { index, raw, text, map, doubles }
  })
}

function looksLikeMrz(p: Prepared): boolean {
  if (p.text.length < 26 || p.text.length > 48) return false
  const nonSpace = p.raw.replace(/\s+/gu, '').length
  if (p.text.length < 0.8 * nonSpace) return false
  const fillers = (p.text.match(/</g) ?? []).length
  const digits = (p.text.match(/\d/g) ?? []).length
  return fillers >= 2 || digits >= 6 || /([KCL])\1\1/.test(p.text)
}

function accept(e: Evaluated | null): e is Evaluated {
  if (!e) return false
  if (!isLetter(e.chosen[0]!.rep.chars[0]!)) return false
  const fillers = e.chosen.reduce((s, c) => s + c.rep.chars.filter((ch) => ch === '<').length, 0)
  const total = e.chosen.reduce((s, c) => s + c.rep.chars.length, 0)
  const corrections = e.chosen.reduce((s, c) => s + c.rep.changes + c.variant.edits, 0)
  const bad = e.chosen.reduce((s, c) => s + c.rep.bad, 0)
  if (corrections > 0.25 * total || fillers < 3 || bad > 2) return false
  // without two passing check digits, require a filler-rich zone that starts with a known document code
  return e.passed >= 2 || (fillers >= 8 && 'PIACV'.includes(e.chosen[0]!.rep.chars[0]!))
}

/**
 * Finds and parses a machine readable zone among OCR lines (any order, other text around it).
 * Returns the best candidate or null when nothing looks like an MRZ. Inputs are not mutated.
 */
export function findMrz(lines: readonly (string | OcrLine)[], options: MrzOptions = {}): MrzResult | null {
  const prepared = prepare(lines).filter(looksLikeMrz)
  const cache = new Map<string, LineCandidate[]>()
  let best: Evaluated | null = null
  for (const layout of LAYOUTS) {
    const e = bestFor(layout, prepared, false, cache)
    if (accept(e) && (!best || e.score > best.score)) best = e
  }
  return best ? buildResult(best, options) : null
}

/**
 * Indices of the lines that look like MRZ lines (length, fillers, digits), the same pre-filter
 * `findMrz` applies. Cheap; used to locate an MRZ zone that `findMrz` could not parse yet.
 */
export function mrzCandidateLines(lines: readonly (string | OcrLine)[]): number[] {
  return prepare(lines)
    .filter(looksLikeMrz)
    .map((p) => p.index)
}

/**
 * Parses MRZ lines given in order (2 or 3 lines, OCR noise allowed). The format is chosen by line
 * count and length. Returns null when the lines cannot be an MRZ.
 */
export function parseMrz(lines: readonly (string | OcrLine)[], options: MrzOptions = {}): MrzResult | null {
  const prepared = prepare(lines)
  const cache = new Map<string, LineCandidate[]>()
  let best: Evaluated | null = null
  for (const layout of LAYOUTS) {
    if (layout.lines.length !== prepared.length) continue
    const e = bestFor(layout, prepared, true, cache)
    if (e && (!best || e.score > best.score)) best = e
  }
  return best && isLetter(best.chosen[0]!.rep.chars[0]!) ? buildResult(best, options) : null
}

/** Line length of each format. */
export const MRZ_LINE_LENGTH: Readonly<Record<MrzFormat, number>> = { TD1: 30, TD2: 36, TD3: 44, MRVA: 44, MRVB: 36 }
