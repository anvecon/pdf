/**
 * OCR text helpers: page text, selection text, tolerant search, reading order and line grouping
 * on synthetic word boxes.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  foldForSearch,
  groupWordsIntoLines,
  lineFromWords,
  ocrItemKey,
  ocrPageText,
  ocrSelectionText,
  ocrWordRanges,
  orderLines,
  parseOcrItemKey,
  searchOcr,
  type OcrLine,
  type OcrPageResult,
  type OcrWord,
} from '../src/core/ocr/index.ts'

const H = 20 // line height in px
const CHAR = 10 // char width in px

/** Words of one line starting at (x, y); optional slope in px per px for skew. */
function wordsAt(text: string, x: number, y: number, slope = 0): OcrWord[] {
  const out: OcrWord[] = []
  let cx = x
  for (const t of text.split(' ')) {
    const w = t.length * CHAR
    out.push({ text: t, box: { x: cx, y: y + (cx - x) * slope, width: w, height: H }, confidence: 0.9 })
    cx += w + CHAR // one space
  }
  return out
}

const line = (text: string, x: number, y: number): OcrLine => lineFromWords(wordsAt(text, x, y))
const page = (lines: OcrLine[]): OcrPageResult => ({ imageWidth: 1000, imageHeight: 1400, lines })

// ---------------------------------------------------------------- page text

test('page text: lines in order, blank line between blocks, CRLF option', () => {
  const p = page([line('Title of the page', 50, 50), line('first paragraph line one', 50, 100), line('first paragraph line two', 50, 125), line('second paragraph', 50, 200)])
  assert.equal(ocrPageText(p), 'Title of the page\n\nfirst paragraph line one\nfirst paragraph line two\n\nsecond paragraph')
  assert.equal(ocrPageText(p, { newline: '\r\n' }), 'Title of the page\r\n\r\nfirst paragraph line one\r\nfirst paragraph line two\r\n\r\nsecond paragraph')
  assert.equal(ocrPageText(p, { blockSeparators: false }), 'Title of the page\nfirst paragraph line one\nfirst paragraph line two\nsecond paragraph')
  assert.equal(ocrPageText(page([])), '')
})

test('page text: a jump up to the next column starts a block; empty lines are skipped', () => {
  const p = page([line('left one', 50, 100), line('left two', 50, 125), { ...line('x', 0, 0), text: '  ', words: [] }, line('right one', 500, 100), line('right two', 500, 125)])
  assert.equal(ocrPageText(p), 'left one\nleft two\n\nright one\nright two')
})

// ---------------------------------------------------------------- selection

test('selection text: reading order, words of a line joined by spaces, keys or refs, duplicates', () => {
  const p = page([line('alpha beta gamma', 50, 50), line('delta epsilon', 50, 80), line('zeta eta theta', 50, 110)])
  assert.equal(ocrSelectionText(p, ['2:2', '0:2', '0:0', { line: 2, word: 0 }, '0:0']), 'alpha gamma\nzeta theta')
  assert.equal(ocrSelectionText(p, [{ line: 1 }, '1:0', '0:1']), 'beta\ndelta epsilon')
  assert.equal(ocrSelectionText(p, ['0', '2'], { newline: '\r\n' }), 'alpha beta gamma\r\nzeta eta theta')
  assert.equal(ocrSelectionText(p, ['9', '0:9', 'bad', '-1']), '')
  assert.equal(ocrSelectionText(p, []), '')
})

test('item keys round-trip', () => {
  assert.equal(ocrItemKey({ line: 3 }), '3')
  assert.equal(ocrItemKey({ line: 3, word: 2 }), '3:2')
  assert.deepEqual(parseOcrItemKey('3:2'), { line: 3, word: 2 })
  assert.deepEqual(parseOcrItemKey('3'), { line: 3 })
  assert.equal(parseOcrItemKey('x'), null)
  assert.equal(parseOcrItemKey('1:'), null)
})

// ---------------------------------------------------------------- search

test('fold: case, diacritics, Turkish dotted/dotless i, Russian ё', () => {
  assert.equal(foldForSearch('İSTANBUL'), 'istanbul')
  assert.equal(foldForSearch('ıspanak'), 'ispanak')
  assert.equal(foldForSearch('Çağrı Şükrü Öztürk'), 'cagri sukru ozturk')
  assert.equal(foldForSearch('Ёлка  ЕЛКА'), 'елка елка')
  assert.equal(foldForSearch('Йошкар-Ола'), 'йошкар-ола')
  assert.equal(foldForSearch('Café\tCrème'), 'cafe creme')
})

test('search: tolerant matches with character ranges and word indices', () => {
  const p = page([line('İstanbul Büyükşehir Belediyesi', 50, 50), line('Ёжик в тумане', 50, 80), line('ISTANBUL istanbul', 50, 110)])
  const m = searchOcr(p, 'istanbul')
  assert.deepEqual(
    m.map((x) => [x.line, x.start, x.end, x.words]),
    [
      [0, 0, 8, [0]],
      [2, 0, 8, [0]],
      [2, 9, 17, [1]],
    ],
  )
  assert.deepEqual(searchOcr(p, 'ежик').map((x) => [x.line, x.words]), [[1, [0]]])
  assert.deepEqual(searchOcr(p, 'buyuksehir bel').map((x) => [x.line, x.start, x.end, x.words]), [[0, 9, 23, [1, 2]]])
  assert.deepEqual(searchOcr(p, '  ŞEHİR  ').map((x) => [x.start, x.end]), [[14, 19]])
  assert.equal(searchOcr(p, '').length, 0)
  assert.equal(searchOcr(p, 'istanbul', { maxMatches: 2 }).length, 2)
  assert.equal(searchOcr(p, 'nothing here').length, 0)
})

test('search: ranges map back through characters that fold to nothing or across extra spaces', () => {
  const l: OcrLine = { text: 'a  b̈c', box: { x: 0, y: 0, width: 50, height: H }, words: [], confidence: 1 }
  const m = searchOcr(page([l]), 'a bc')
  assert.deepEqual(
    m.map((x) => [x.start, x.end]),
    [[0, 6]],
  )
})

test('word ranges inside the line text', () => {
  const l = line('one two three', 0, 0)
  assert.deepEqual(ocrWordRanges(l), [
    { start: 0, end: 3 },
    { start: 4, end: 7 },
    { start: 8, end: 13 },
  ])
  const odd: OcrLine = { ...l, text: 'one  two' }
  assert.deepEqual(ocrWordRanges(odd).slice(0, 2), [
    { start: 0, end: 3 },
    { start: 5, end: 8 },
  ])
})

// ---------------------------------------------------------------- reading order

function shuffle<T>(items: T[], seed = 7): T[] {
  const a = items.slice()
  let s = seed
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 16807) % 2147483647
    const j = s % (i + 1)
    ;[a[i], a[j]] = [a[j]!, a[i]!]
  }
  return a
}

test('group words: shuffled single column becomes ordered lines', () => {
  const words = [...wordsAt('The first line of text', 50, 100), ...wordsAt('and the second one', 50, 130), ...wordsAt('third', 50, 160)]
  const lines = groupWordsIntoLines(shuffle(words))
  assert.deepEqual(
    lines.map((l) => l.text),
    ['The first line of text', 'and the second one', 'third'],
  )
  assert.deepEqual(lines[0]!.box, { x: 50, y: 100, width: 220, height: H })
  assert.equal(lines[0]!.confidence, 0.9)
})

test('group words: two baseline-aligned columns are not interleaved; a full-width heading comes first', () => {
  const words: OcrWord[] = [...wordsAt('A heading that spans both of the two columns here', 50, 40)]
  for (let i = 0; i < 4; i++) {
    words.push(...wordsAt(`left column row ${i}`, 50, 100 + i * 30))
    words.push(...wordsAt(`right column row ${i}`, 400, 100 + i * 30))
  }
  words.push(...wordsAt('footer across the page width under the columns', 50, 300))
  const lines = groupWordsIntoLines(shuffle(words, 3))
  assert.deepEqual(
    lines.map((l) => l.text),
    [
      'A heading that spans both of the two columns here',
      'left column row 0',
      'left column row 1',
      'left column row 2',
      'left column row 3',
      'right column row 0',
      'right column row 1',
      'right column row 2',
      'right column row 3',
      'footer across the page width under the columns',
    ],
  )
})

test('group words: slightly skewed lines still group correctly', () => {
  const slope = Math.tan((2 * Math.PI) / 180) // 2°
  const words = [...wordsAt('a slightly skewed line of scanned text goes here', 50, 100, slope), ...wordsAt('and the next skewed line below it continues', 50, 130, slope), ...wordsAt('last line', 50, 160, slope)]
  const lines = groupWordsIntoLines(shuffle(words, 11))
  assert.deepEqual(
    lines.map((l) => l.text),
    ['a slightly skewed line of scanned text goes here', 'and the next skewed line below it continues', 'last line'],
  )
})

test('group words: a wide gap on one row of one column is joined back into one line', () => {
  const words = [...wordsAt('Name:', 50, 100), ...wordsAt('Value', 250, 100), ...wordsAt('a normal full width line of text below', 50, 130)]
  assert.deepEqual(
    groupWordsIntoLines(words).map((l) => l.text),
    ['Name: Value', 'a normal full width line of text below'],
  )
})

test('order lines: columns, input not mutated, empty input', () => {
  const lines = [line('right b', 400, 130), line('left a', 50, 100), line('right a', 400, 100), line('left b', 50, 130)]
  const copy = structuredClone(lines)
  assert.deepEqual(
    orderLines(lines).map((l) => l.text),
    ['left a', 'left b', 'right a', 'right b'],
  )
  assert.deepEqual(lines, copy)
  assert.deepEqual(orderLines([]), [])
  assert.deepEqual(groupWordsIntoLines([]), [])
  assert.deepEqual(groupWordsIntoLines([{ text: ' ', box: { x: 0, y: 0, width: 1, height: 1 }, confidence: 1 }]), [])
})
