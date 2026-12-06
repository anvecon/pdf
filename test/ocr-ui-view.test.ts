import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { OcrLine, OcrPageResult } from '../src/core/ocr/types.ts'
import {
  EMPTY_SELECTION,
  OCR_MAX_PIXELS,
  OCR_MAX_SIDE,
  clampZoom,
  displayZoom,
  fitZoom,
  lineStarts,
  lineWordIndices,
  ocrRenderScale,
  ocrTextFileName,
  percentBox,
  previewText,
  selectWords,
  selectedRefs,
  stepZoom,
  wordRefs,
  zoomScroll
} from '../src/renderer/src/ocr/ocrView.ts'
import { mrzCopyValue, mrzDateCopy, mrzDisplayDate } from '../src/renderer/src/ocr/mrzFormat.ts'
import { ocrStore } from '../src/renderer/src/ocr/ocrStore.ts'

function line(words: string[], y: number): OcrLine {
  return {
    text: words.join(' '),
    box: { x: 0, y, width: 100, height: 10 },
    confidence: 0.9,
    words: words.map((text, i) => ({ text, box: { x: i * 20, y, width: 18, height: 10 }, confidence: 0.9 }))
  }
}

const result: OcrPageResult = {
  imageWidth: 200,
  imageHeight: 100,
  lines: [line(['Hello', 'world'], 0), line(['second', 'line', 'here'], 20), line(['end'], 40)]
}

test('render scale: 300 dpi for A4, capped for large pages', () => {
  assert.equal(ocrRenderScale(595, 842), 300 / 72)
  const big = ocrRenderScale(2384, 3370) // A0
  assert.ok(2384 * 3370 * big * big <= OCR_MAX_PIXELS + 1)
  const strip = ocrRenderScale(10000, 100)
  assert.ok(10000 * strip <= OCR_MAX_SIDE + 1e-6)
  assert.equal(ocrRenderScale(0, 0), 300 / 72)
})

test('zoom: fit, steps, clamping and anchored scrolling', () => {
  assert.equal(fitZoom(1000, 2000, 532, 1032, 16), 0.5)
  assert.equal(clampZoom(100), 4)
  assert.equal(clampZoom(0), 0.05)
  assert.ok(Math.abs(stepZoom(1, 1) - 1.25) < 1e-9)
  assert.ok(Math.abs(stepZoom(1.25, -1) - 1) < 1e-9)
  // The image point under the pointer stays put: (scroll + view - pad) / scale is unchanged.
  const scroll = zoomScroll(100, 50, 16, 1, 2)
  assert.equal((scroll + 50 - 16) / 2, (100 + 50 - 16) / 1)
  assert.equal(zoomScroll(0, 16, 16, 1, 0.5), 0)
  // A 300 dpi image at 0.32 CSS px per pixel is shown at 100% of the page size.
  assert.ok(Math.abs(displayZoom(0.32, 72 / 300) - 1) < 1e-9)
  assert.equal(displayZoom(0.5, undefined), 0.5)
})

test('word indexing in reading order', () => {
  const refs = wordRefs(result)
  assert.equal(refs.length, 6)
  assert.deepEqual(refs[2], { line: 1, word: 0 })
  const starts = lineStarts(result)
  assert.deepEqual(starts, [0, 2, 5, 6])
  assert.deepEqual(lineWordIndices(starts, 1), [2, 3, 4])
  assert.deepEqual(lineWordIndices(starts, 9), [])
  assert.deepEqual(wordRefs(null), [])
})

test('selection: Ctrl toggles, Shift extends in reading order', () => {
  let sel = selectWords(EMPTY_SELECTION, [1], { toggle: true })
  assert.deepEqual([...sel.selected], [1])
  sel = selectWords(sel, [4], { range: true })
  assert.deepEqual([...sel.selected].sort(), [1, 2, 3, 4])
  assert.equal(sel.anchor, 1)
  // Shift from the same anchor backwards replaces the range.
  sel = selectWords(sel, [0], { range: true })
  assert.deepEqual([...sel.selected].sort(), [0, 1])
  // Ctrl on a selected word removes it; Ctrl on a whole line toggles all of it.
  sel = selectWords(sel, [1], { toggle: true })
  assert.deepEqual([...sel.selected], [0])
  sel = selectWords(sel, [2, 3, 4], { toggle: true })
  assert.deepEqual([...sel.selected].sort(), [0, 2, 3, 4])
  sel = selectWords(sel, [2, 3, 4], { toggle: true })
  assert.deepEqual([...sel.selected], [0])
  // A plain click does not change the selection (it copies).
  assert.equal(selectWords(sel, [5], {}), sel)
  assert.deepEqual(
    selectedRefs(selectWords(selectWords(EMPTY_SELECTION, [5], { toggle: true }), [0], { toggle: true }), wordRefs(result)),
    [
      { line: 0, word: 0 },
      { line: 2, word: 0 }
    ]
  )
})

test('preview text, file names and percent boxes', () => {
  assert.equal(previewText('  a\n b  '), 'a b')
  assert.equal(previewText('x'.repeat(100), 10), `${'x'.repeat(9)}…`)
  assert.equal(ocrTextFileName('scan.pdf', null, 'Untitled'), 'scan-ocr.txt')
  assert.equal(ocrTextFileName('Report.PDF', 3, 'Untitled'), 'Report-p3-ocr.txt')
  assert.equal(ocrTextFileName('', null, 'Untitled'), 'Untitled-ocr.txt')
  assert.deepEqual(percentBox({ x: 50, y: 25, width: 100, height: 10 }, 200, 100), { left: '25%', top: '25%', width: '50%', height: '10%' })
})

test('MRZ dates: copied as DD.MM.YYYY, shown in the UI language', () => {
  const d = { year: 1974, month: 8, day: 12 }
  assert.equal(mrzDateCopy(d), '12.08.1974')
  assert.equal(mrzCopyValue({ value: '1974-08-12', date: d }), '12.08.1974')
  assert.equal(mrzCopyValue({ value: 'L898902C3' }), 'L898902C3')
  assert.match(mrzDisplayDate(d, 'en'), /August 12, 1974|12 August 1974/)
  assert.match(mrzDisplayDate(d, 'ru'), /12 августа 1974/)
})

test('result cache: keyed by bytes object, page and language', () => {
  const a = new Uint8Array([1, 2, 3])
  const b = new Uint8Array([1, 2, 3])
  const before = ocrStore.version()
  let notified = 0
  const off = ocrStore.subscribe(() => notified++)
  ocrStore.set(a, 0, 'auto', result)
  ocrStore.set(a, 2, 'auto', result)
  ocrStore.set(a, 0, 'ru', result)
  off()
  assert.equal(notified, 3)
  assert.equal(ocrStore.version(), before + 3)
  assert.equal(ocrStore.get(a, 0, 'auto'), result)
  assert.equal(ocrStore.get(a, 0, 'tr'), undefined)
  // Equal content but another version of the document: no stale result.
  assert.equal(ocrStore.get(b, 0, 'auto'), undefined)
  assert.deepEqual([...ocrStore.pages(a, 'auto').keys()].sort(), [0, 2])
})
