/**
 * ICAO 9303 MRZ: check digits, the published Doc 9303 specimens (UTOPIA / ERIKSSON ANNA MARIA,
 * STEVENSON PETER JOHN), invented documents, and OCR noise repair. No real personal data.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findMrz, mrzCheckDigit, normalizeMrzLine, parseMrz, type MrzResult } from '../src/core/ocr/index.ts'
import type { OcrLine } from '../src/core/ocr/types.ts'

const TODAY = { today: '2026-12-06' }

// Doc 9303 specimens
const TD3 = ['P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', 'L898902C36UTO7408122F1204159ZE184226B<<<<<10'] as const
const TD2 = ['I<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<', 'D231458907UTO7408122F1204159<<<<<<<6'] as const
const TD1 = ['I<UTOD231458907<<<<<<<<<<<<<<<', '7408122F1204159UTO<<<<<<<<<<<6', 'ERIKSSON<<ANNA<MARIA<<<<<<<<<<'] as const
const TD1_LONG = ['I<UTOD23145890<7349<<<<<<<<<<<', '3407127M9507122UTO<<<<<<<<<<<2', 'STEVENSON<<PETER<JOHN<<<<<<<<<'] as const
const MRVA = ['V<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', 'L8988901C4XXX4009078F96121096ZE184226B<<<<<<'] as const
const MRVB = ['V<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<', 'L8988901C4XXX4009078F9612109<<<<<<<<'] as const

// ---------------------------------------------------------------- builders for invented documents

const cd = (s: string): string => String(mrzCheckDigit(s))
const pad = (s: string, n: number): string => (s + '<'.repeat(n)).slice(0, n)

interface Td3Fields {
  code?: string
  state?: string
  name: string
  num: string
  nat?: string
  dob: string
  sex?: string
  exp: string
  personal?: string
}

function td3(f: Td3Fields): [string, string] {
  const l1 = pad(pad(f.code ?? 'P', 2) + (f.state ?? 'UTO') + f.name, 44)
  const num = pad(f.num, 9)
  const pn = pad(f.personal ?? '', 14)
  const body = num + cd(num) + (f.nat ?? 'UTO') + f.dob + cd(f.dob) + (f.sex ?? 'M') + f.exp + cd(f.exp) + pn + (f.personal ? cd(pn) : '<')
  return [l1, body + cd(body.slice(0, 10) + body.slice(13, 20) + body.slice(21, 43))]
}

function td2(f: { name: string; num: string; dob: string; exp: string; optional?: string }): [string, string] {
  const l1 = pad('I<UTO' + f.name, 36)
  let head: string
  let opt: string
  if (f.num.length > 9) {
    head = f.num.slice(0, 9) + '<'
    opt = pad(f.num.slice(9) + cd(f.num) + '<' + (f.optional ?? ''), 7)
  } else {
    const n = pad(f.num, 9)
    head = n + cd(n)
    opt = pad(f.optional ?? '', 7)
  }
  const body = head + 'UTO' + f.dob + cd(f.dob) + 'F' + f.exp + cd(f.exp) + opt
  return [l1, body + cd(body.slice(0, 10) + body.slice(13, 20) + body.slice(21, 35))]
}

function td1(f: { name: string; num: string; dob: string; exp: string; sex?: string; opt1?: string; opt2?: string }): [string, string, string] {
  let l1: string
  if (f.num.length > 9) l1 = pad('I<UTO' + f.num.slice(0, 9) + '<' + f.num.slice(9) + cd(f.num) + '<' + (f.opt1 ?? ''), 30)
  else {
    const n = pad(f.num, 9)
    l1 = pad('I<UTO' + n + cd(n) + (f.opt1 ?? ''), 30)
  }
  const l2 = f.dob + cd(f.dob) + (f.sex ?? 'F') + f.exp + cd(f.exp) + 'UTO' + pad(f.opt2 ?? '', 11)
  return [l1, l2 + cd(l1.slice(5, 30) + l2.slice(0, 7) + l2.slice(8, 15) + l2.slice(18, 29)), pad(f.name, 30)]
}

const setAt = (s: string, i: number, c: string): string => s.slice(0, i) + c + s.slice(i + 1)

function mustFind(lines: readonly (string | OcrLine)[]): MrzResult {
  const r = findMrz(lines, TODAY)
  assert.ok(r, 'MRZ expected')
  return r
}

function assertSpecimenTd3(r: MrzResult): void {
  assert.equal(r.format, 'TD3')
  assert.equal(r.surname, 'ERIKSSON')
  assert.equal(r.givenNames, 'ANNA MARIA')
  assert.equal(r.documentNumber, 'L898902C3')
  assert.equal(r.birthDate.iso, '1974-08-12')
  assert.equal(r.expiryDate.iso, '2012-04-15')
  assert.equal(r.optionalData, 'ZE184226B')
  assert.equal(r.valid, true, JSON.stringify(r.checks) + ' ' + r.lines.map((l) => l.text).join(' / '))
  assert.deepEqual(
    r.lines.map((l) => l.text),
    [...TD3],
  )
}

// ---------------------------------------------------------------- check digits

test('check digit: ICAO examples, filler, invalid characters', () => {
  assert.equal(mrzCheckDigit('L898902C3'), 6)
  assert.equal(mrzCheckDigit('740812'), 2)
  assert.equal(mrzCheckDigit('120415'), 9)
  assert.equal(mrzCheckDigit('ZE184226B<<<<<'), 1)
  assert.equal(mrzCheckDigit('D23145890'), 7)
  assert.equal(mrzCheckDigit('<<<<'), 0)
  assert.equal(mrzCheckDigit(''), 0)
  assert.equal(mrzCheckDigit('AB-1'), null)
  assert.equal(mrzCheckDigit('ab1'), null)
})

test('normalizeMrzLine: spaces, case, look-alikes, filler glyphs', () => {
  assert.equal(normalizeMrzLine(' p<ut o «ANNA‹(x{ '), 'P<UTO<ANNA<<X<')
  assert.equal(normalizeMrzLine('РАСЕНКМОТХ'), 'PACEHKMOTX') // Cyrillic
  assert.equal(normalizeMrzLine('ÖZTÜRK<<İSMAİL'), 'OZTURK<<ISMAIL')
  assert.equal(normalizeMrzLine('ＡＢ＜１'), 'AB<1') // full width
})

// ---------------------------------------------------------------- specimens

test('TD3 specimen', () => {
  const r = mustFind([...TD3])
  assertSpecimenTd3(r)
  assert.equal(r.documentType, 'passport')
  assert.equal(r.documentCode, 'P')
  assert.equal(r.issuingState, 'UTO')
  assert.equal(r.nationality, 'UTO')
  assert.equal(r.sex, 'F')
  assert.equal(r.nameTruncated, false)
  assert.deepEqual(r.checks, { documentNumber: true, birthDate: true, expiryDate: true, optionalData: true, composite: true })
  assert.equal(r.corrections, 0)
  assert.deepEqual(
    r.lines.map((l) => l.corrected),
    [[], []],
  )
})

test('TD3 field locations point at the corrected line and the source text', () => {
  const r = mustFind(['header', 'P<UTO ERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', TD3[1]])
  assert.deepEqual(
    r.lines.map((l) => l.source),
    [1, 2],
  )
  assert.deepEqual(r.fields.documentNumber, { line: 1, start: 0, end: 9, sourceLine: 2, sourceStart: 0, sourceEnd: 9 })
  assert.deepEqual(r.fields.surname, { line: 0, start: 5, end: 13, sourceLine: 1, sourceStart: 6, sourceEnd: 14 })
  assert.deepEqual(r.fields.givenNames, { line: 0, start: 15, end: 25, sourceLine: 1, sourceStart: 16, sourceEnd: 26 })
  assert.deepEqual(r.fields.compositeCheck, { line: 1, start: 43, end: 44, sourceLine: 2, sourceStart: 43, sourceEnd: 44 })
  assert.equal(r.fields.birthDate?.start, 13)
  assert.equal(r.fields.optionalDataCheck?.start, 42)
  assert.equal(r.fields.optionalData2, undefined)
})

test('TD2 specimen', () => {
  const r = mustFind([...TD2])
  assert.equal(r.format, 'TD2')
  assert.equal(r.documentType, 'idCard')
  assert.equal(r.documentCode, 'I')
  assert.equal(r.surname, 'ERIKSSON')
  assert.equal(r.givenNames, 'ANNA MARIA')
  assert.equal(r.documentNumber, 'D23145890')
  assert.equal(r.birthDate.iso, '1974-08-12')
  assert.equal(r.expiryDate.iso, '2012-04-15')
  assert.equal(r.optionalData, '')
  assert.deepEqual(r.checks, { documentNumber: true, birthDate: true, expiryDate: true, composite: true })
  assert.equal(r.valid, true)
})

test('TD1 specimen', () => {
  const r = mustFind([...TD1])
  assert.equal(r.format, 'TD1')
  assert.equal(r.documentType, 'idCard')
  assert.equal(r.surname, 'ERIKSSON')
  assert.equal(r.givenNames, 'ANNA MARIA')
  assert.equal(r.documentNumber, 'D23145890')
  assert.equal(r.nationality, 'UTO')
  assert.equal(r.sex, 'F')
  assert.equal(r.birthDate.iso, '1974-08-12')
  assert.equal(r.expiryDate.iso, '2012-04-15')
  assert.deepEqual(r.checks, { documentNumber: true, birthDate: true, expiryDate: true, composite: true })
  assert.equal(r.valid, true)
  assert.deepEqual(r.fields.surname, { line: 2, start: 0, end: 8, sourceLine: 2, sourceStart: 0, sourceEnd: 8 })
  assert.equal(r.fields.optionalData2?.start, 18)
})

test('TD1 specimen with a long document number (overflow into the optional data)', () => {
  const r = mustFind([...TD1_LONG])
  assert.equal(r.format, 'TD1')
  assert.equal(r.documentNumber, 'D23145890734')
  assert.equal(r.surname, 'STEVENSON')
  assert.equal(r.givenNames, 'PETER JOHN')
  assert.equal(r.sex, 'M')
  assert.equal(r.birthDate.iso, '1934-07-12')
  assert.equal(r.expiryDate.iso, '2095-07-12')
  assert.equal(r.optionalData, '')
  assert.equal(r.valid, true)
  assert.deepEqual(r.fields.documentNumberOverflow, { line: 0, start: 15, end: 18, sourceLine: 0, sourceStart: 15, sourceEnd: 18 })
  assert.equal(r.fields.documentNumberCheck?.start, 18)
})

test('MRV-A and MRV-B visa specimens', () => {
  const a = mustFind([...MRVA])
  assert.equal(a.format, 'MRVA')
  assert.equal(a.documentType, 'visa')
  assert.equal(a.documentNumber, 'L8988901C')
  assert.equal(a.nationality, 'XXX')
  assert.equal(a.birthDate.iso, '1940-09-07')
  assert.equal(a.optionalData, '6ZE184226B')
  assert.deepEqual(a.checks, { documentNumber: true, birthDate: true, expiryDate: true })
  assert.equal(a.valid, true)
  const b = mustFind([...MRVB])
  assert.equal(b.format, 'MRVB')
  assert.equal(b.documentNumber, 'L8988901C')
  assert.equal(b.valid, true)
})

test('parseMrz takes ordered lines; OcrLine input is accepted', () => {
  assertSpecimenTd3(parseMrz([...TD3], TODAY)!)
  const asLines: OcrLine[] = TD1.map((text, i) => ({ text, box: { x: 0, y: i * 20, width: 300, height: 18 }, words: [], confidence: 0.9 }))
  assert.equal(parseMrz(asLines, TODAY)?.format, 'TD1')
  assert.equal(findMrz(asLines, TODAY)?.valid, true)
  assert.equal(parseMrz(['hello', 'world'], TODAY), null)
})

// ---------------------------------------------------------------- dates

test('dates: birth century relative to today, expiry 20YY, invalid dates', () => {
  const mk = (dob: string, exp: string): MrzResult => parseMrz(td3({ name: 'TEST<<A', num: 'X1234567', dob, exp }), TODAY)!
  assert.equal(mk('150101', '300101').birthDate.iso, '2015-01-01')
  assert.equal(mk('261206', '300101').birthDate.iso, '2026-12-06') // today
  assert.equal(mk('261207', '300101').birthDate.iso, '1926-12-07') // tomorrow → last century
  assert.equal(mk('300101', '300101').birthDate.iso, '1930-01-01')
  assert.equal(mk('300101', '300101').expiryDate.iso, '2030-01-01')
  assert.equal(mk('000229', '990101').birthDate.iso, '2000-02-29')
  assert.equal(mk('741332', '300101').birthDate.iso, null)
  assert.equal(mk('741332', '300101').birthDate.raw, '741332')
  assert.equal(parseMrz(td3({ name: 'TEST<<A', num: 'X1', dob: '740812', exp: '300101' }), { today: new Date(1980, 0, 1) })!.birthDate.iso, '1974-08-12')
})

// ---------------------------------------------------------------- names

test('names: multiple separators, hyphenated (written as <), truncated, empty given names', () => {
  const multi = parseMrz(td3({ name: 'VAN<DER<BERG<<JAN<PIETER<KLAAS', num: 'NL0000001', dob: '800101', exp: '300101' }), TODAY)!
  assert.equal(multi.surname, 'VAN DER BERG')
  assert.equal(multi.givenNames, 'JAN PIETER KLAAS')
  assert.equal(multi.valid, true)

  const hyphen = parseMrz(td3({ name: 'SMITH<JONES<<MARY<ANN', num: 'AA1234567', dob: '800101', exp: '300101' }), TODAY)!
  assert.equal(hyphen.surname, 'SMITH JONES')
  assert.equal(hyphen.givenNames, 'MARY ANN')

  const long = td3({ name: 'ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEF<<GHIJKLMNOP', num: 'Z9', dob: '800101', exp: '300101' })
  const trunc = parseMrz(long, TODAY)!
  assert.equal(trunc.nameTruncated, true)
  assert.equal(trunc.surname, 'ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEF')
  assert.equal(trunc.givenNames, 'GHIJK')

  const noGiven = parseMrz(td3({ name: 'BLOGGS', num: 'Q12', dob: '800101', exp: '300101' }), TODAY)!
  assert.equal(noGiven.surname, 'BLOGGS')
  assert.equal(noGiven.givenNames, '')
  assert.equal(noGiven.fields.givenNames, undefined)

  const onlyGiven = parseMrz(td3({ name: '<<MONONYM', num: 'Q12', dob: '800101', exp: '300101' }), TODAY)!
  assert.equal(onlyGiven.surname, '')
  assert.equal(onlyGiven.givenNames, 'MONONYM')
})

// ---------------------------------------------------------------- invented long numbers

test('TD2 long document number overflow (invented)', () => {
  const lines = td2({ name: 'TESTER<<ALPHA', num: 'AB1234567890', dob: '850315', exp: '310630' })
  const r = mustFind(lines)
  assert.equal(r.format, 'TD2')
  assert.equal(r.documentNumber, 'AB1234567890')
  assert.equal(r.optionalData, '')
  assert.equal(r.valid, true)
  const withOpt = mustFind(td2({ name: 'TESTER<<ALPHA', num: 'AB1234567890', dob: '850315', exp: '310630', optional: 'X1' }))
  assert.equal(withOpt.optionalData, 'X1')
  assert.equal(withOpt.valid, true)
})

test('TD1 long document number overflow and optional data (invented)', () => {
  const r = mustFind(td1({ name: 'DOE<<JANE', num: 'XY98765432101', dob: '900101', exp: '280101', opt1: 'A7', opt2: '12345678901' }))
  assert.equal(r.documentNumber, 'XY98765432101')
  assert.equal(r.optionalData, 'A7')
  assert.equal(r.optionalData2, '12345678901')
  assert.equal(r.valid, true)
})

// ---------------------------------------------------------------- noise

test('noise: spaces, lower case and other lines around, in any order', () => {
  const spaced = (s: string): string => s.replace(/(.{5})/g, '$1 ').toLowerCase()
  assertSpecimenTd3(mustFind(['REPUBLIC OF UTOPIA', 'Passport No. L898902C3', spaced(TD3[1]), 'Signature', spaced(TD3[0]), 'end']))
  const r = mustFind(['Identity card', TD1[2], 'x', TD1[0], TD1[1]])
  assert.equal(r.format, 'TD1')
  assert.equal(r.valid, true)
  assert.deepEqual(
    r.lines.map((l) => l.source),
    [3, 4, 1],
  )
})

test('noise: filler read as « ‹ ( { [', () => {
  for (const g of ['«', '‹', '(', '{', '[']) {
    assertSpecimenTd3(mustFind([TD3[0].replace(/<(?=<)/g, g), TD3[1].replace(/</g, g)]))
  }
})

test('noise: « standing for << is expanded', () => {
  const r = mustFind(['P<UTOERIKSSON«ANNA<MARIA<<<<<<<<<<<<<<<<<<<', TD3[1]])
  assertSpecimenTd3(r)
  assert.equal(r.lines[0]!.corrected.length, 1)
  assert.equal(r.corrections, 1)
})

test('noise: filler read as K, C or L', () => {
  for (const g of ['K', 'C', 'L']) {
    const l1 = TD3[0].slice(0, 30) + g + g + g + TD3[0].slice(33)
    const l2 = setAt(setAt(TD3[1], 37, g), 39, g) // ZE184226B<K<K<<10 style
    assertSpecimenTd3(mustFind([l1, l2]))
    const l1b = TD3[0].slice(0, 26) + '<' + g + TD3[0].slice(28) // lone look-alike after the name
    assertSpecimenTd3(mustFind([l1b, setAt(TD3[1], 37, g)]))
  }
  // TD1: fillers in the number and optional fields
  const r = mustFind(['I<UTOD231458907<<K<<<<<<<<<<<', '7408122F1204159UTO<<<K<<<<<<6', 'ERIKSSON<<ANNA<MARIA<<<<<KKKK'])
  assert.equal(r.valid, true)
  assert.deepEqual(
    r.lines.map((l) => l.text),
    [...TD1],
  )
})

test('noise: digit/letter confusions repaired by field type', () => {
  // letters in digit fields (dates, check digits), digits in letter fields (names, countries)
  const l1 = 'P<UT0ER1K55ON<<ANNA<MAR1A<<<<<<<<<<<<<<<<<<<'
  const l2 = 'L898902C3GUT0740BI2ZFI2O4I59ZE184226B<<<<<IO'
  assertSpecimenTd3(mustFind([l1, l2]))
  const r = mustFind([TD3[0].replace('KSSON', 'K55ON').replace('ANNA', 'ANN4'), TD3[1]])
  assert.equal(r.surname, 'ERIKSSON')
  assert.equal(r.givenNames, 'ANNA MARIA')
})

test('noise: 0/O, 1/I/L, 8/B, 5/S, 2/Z, 6/G in the document number, repaired by check digit', () => {
  const lines = td3({ name: 'TEST<<CASE', num: '512608190', dob: '800101', exp: '300101' })
  const cases: [number, string][] = [
    [0, 'S'],
    [1, 'I'],
    [1, 'L'],
    [2, 'Z'],
    [3, 'G'],
    [4, 'O'],
    [5, 'B'],
    [8, 'O'],
  ]
  for (const [pos, ch] of cases) {
    const r = mustFind([lines[0], setAt(lines[1], pos, ch)])
    assert.equal(r.documentNumber, '512608190', `${ch} at ${pos}`)
    assert.equal(r.valid, true)
    assert.deepEqual(r.lines[1]!.corrected, [pos])
  }
  // and the reverse: a letter read as a digit
  const letters = td3({ name: 'TEST<<CASE', num: 'BOSZGIL', dob: '800101', exp: '300101' })
  const r = mustFind([letters[0], letters[1].replace('BOSZGIL', 'B0SZGIL')])
  assert.equal(r.documentNumber, 'BOSZGIL')
  assert.equal(r.valid, true)
})

test('noise: a valid letter is kept when the check digit already passes', () => {
  const lines = td3({ name: 'TEST<<CASE', num: 'AO1S2Z8B', dob: '800101', exp: '300101' })
  const r = mustFind(lines)
  assert.equal(r.documentNumber, 'AO1S2Z8B')
  assert.equal(r.corrections, 0)
})

test('noise: Cyrillic look-alikes instead of Latin', () => {
  const cyr = (s: string): string => s.replace(/[ABCEHKMOPTX]/g, (c) => 'АВСЕНКМОРТХ'['ABCEHKMOPTX'.indexOf(c)]!)
  assertSpecimenTd3(mustFind([cyr(TD3[0]), cyr(TD3[1])]))
  assert.equal(mustFind(TD1.map(cyr)).valid, true)
})

test('noise: dropped, duplicated and extra characters change the length', () => {
  // dropped fillers (name tail, personal number tail)
  assertSpecimenTd3(mustFind([TD3[0].slice(0, 40), TD3[1].replace('B<<<<<1', 'B<<<<1')]))
  // duplicated fillers
  assertSpecimenTd3(mustFind([TD3[0] + '<<<', TD3[1].replace('B<<<<<1', 'B<<<<<<<1')]))
  // duplicated character in line 2
  assertSpecimenTd3(mustFind([TD3[0], 'L8898902C36UTO7408122F1204159ZE184226B<<<<<10']))
  // a stray mark before the line
  assertSpecimenTd3(mustFind(['|' + TD3[0], TD3[1]]))
  // TD2 and TD1 with short / long filler runs
  assert.equal(mustFind([TD2[0].slice(0, 33), TD2[1]]).valid, true)
  const r = mustFind([TD1[0] + '<<', TD1[1].replace('UTO<<<<', 'UTO<<<'), TD1[2].slice(0, 27)])
  assert.equal(r.valid, true)
  assert.deepEqual(
    r.lines.map((l) => l.text),
    [...TD1],
  )
})

test('noise: everything at once', () => {
  const l1 = 'p‹ut0 eriks5on«anna‹maria ‹‹‹‹‹‹‹‹‹‹‹ K‹‹‹‹‹‹'
  const l2 = 'L8989O2C3 6UT0 74O8122 F12O4159 ZE184226B‹‹‹‹K 1O'
  assertSpecimenTd3(mustFind(['Some page title', l2, 'more text 123', l1]))
})

// ---------------------------------------------------------------- invalid data

test('wrong check digits are reported, data is not "repaired" into a different value', () => {
  const badDob = mustFind([TD3[0], setAt(TD3[1], 19, '3')])
  assert.equal(badDob.valid, false)
  assert.equal(badDob.checks.birthDate, false)
  assert.equal(badDob.checks.documentNumber, true)
  assert.equal(badDob.checks.expiryDate, true)
  assert.equal(badDob.checks.composite, false) // the composite covers the check digit

  const badDoc = mustFind([TD3[0], setAt(TD3[1], 9, '5')])
  assert.equal(badDoc.valid, false)
  assert.equal(badDoc.checks.documentNumber, false)
  assert.equal(badDoc.documentNumber, 'L898902C3')

  const badComposite = mustFind([TD3[0], setAt(TD3[1], 43, '1')])
  assert.equal(badComposite.checks.composite, false)
  assert.equal(badComposite.checks.documentNumber, true)
  assert.equal(badComposite.documentNumber, 'L898902C3')

  const badTd1 = mustFind([TD1[0], setAt(TD1[1], 29, '7'), TD1[2]])
  assert.equal(badTd1.checks.composite, false)
  assert.equal(badTd1.valid, false)

  const badOptional = mustFind([TD3[0], setAt(TD3[1], 42, '7')])
  assert.equal(badOptional.checks.optionalData, false)
})

test('no MRZ: prose, single lines, empty input', () => {
  assert.equal(findMrz([], TODAY), null)
  assert.equal(findMrz(['The quick brown fox jumps over the lazy dog again', 'Lorem ipsum dolor sit amet consectetur adipiscing'], TODAY), null)
  assert.equal(findMrz(['Invoice 2024-11-05 number 1234567 total 99.00 EUR', 'Customer 778899 order 445566 date 2024-11-05'], TODAY), null)
  assert.equal(findMrz([TD3[1]], TODAY), null)
})

test('many MRZ-like junk lines: the real zone is still found, junk alone is rejected', () => {
  const junk: string[] = []
  for (let i = 0; i < 12; i++) junk.push(`AB${i}C<<DEF${i}123456<<GHI${i}7890<<JK`)
  for (let i = 0; i < 12; i++) junk.push('X' + (i % 10) + '<' + 'ABCDEFGH1234<<'.repeat(3))
  const r = mustFind([...junk, 'Some text', ...TD1])
  assert.equal(r.format, 'TD1')
  assert.equal(r.valid, true)
  assert.equal(findMrz(junk, TODAY), null)
})

test('a heavily damaged zone is still returned, flagged invalid', () => {
  const l2 = TD3[1].slice(0, 13) + '7A0B1Z3F1ZO41S8' + TD3[1].slice(28)
  const r = mustFind([TD3[0], l2])
  assert.equal(r.format, 'TD3')
  assert.equal(r.valid, false)
  assert.equal(r.surname, 'ERIKSSON')
})

test('inputs are not mutated', () => {
  const lines = Object.freeze([...TD3.map((s) => s.toLowerCase())])
  assert.ok(findMrz(lines, TODAY))
  assert.deepEqual(lines, TD3.map((s) => s.toLowerCase()))
})
