/**
 * OCR box geometry: union, intersection, scaling, pixel ↔ point conversion, hit testing and
 * rubber-band selection.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  boxContains,
  hitTest,
  inflateBox,
  intersectBoxes,
  itemBox,
  itemsInRect,
  pageSizeInPoints,
  pixelBoxToPoints,
  pointsBoxToPixels,
  scaleBox,
  unionBoxes,
  type OcrLine,
} from '../src/core/ocr/index.ts'

const b = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })

test('union and intersection', () => {
  assert.deepEqual(unionBoxes([b(10, 10, 5, 5), b(0, 20, 2, 2), b(12, 0, 1, 1)]), b(0, 0, 15, 22))
  assert.equal(unionBoxes([]), null)
  assert.deepEqual(intersectBoxes(b(0, 0, 10, 10), b(5, 5, 10, 10)), b(5, 5, 5, 5))
  assert.equal(intersectBoxes(b(0, 0, 10, 10), b(10, 0, 5, 5)), null) // touching
})

test('scale, inflate, contains', () => {
  assert.deepEqual(scaleBox(b(1, 2, 3, 4), 2), b(2, 4, 6, 8))
  assert.deepEqual(scaleBox(b(1, 2, 3, 4), 2, 3), b(2, 6, 6, 12))
  assert.deepEqual(inflateBox(b(10, 10, 4, 4), 2), b(8, 8, 8, 8))
  assert.equal(boxContains(b(0, 0, 10, 10), 10, 10), true)
  assert.equal(boxContains(b(0, 0, 10, 10), 11, 5), false)
  assert.equal(boxContains(b(0, 0, 10, 10), 11, 5, 1), true)
})

test('pixel box ↔ visual PDF points', () => {
  const ppp = 72 / 300
  const px = b(300, 600, 150, 30)
  const near = (a: Record<string, number>, e: Record<string, number>): void => {
    for (const k of Object.keys(e)) assert.ok(Math.abs(a[k]! - e[k]!) < 1e-9, `${k}: ${a[k]} vs ${e[k]}`)
  }
  near({ ...pixelBoxToPoints(px, ppp) }, b(72, 144, 36, 7.2))
  near({ ...pointsBoxToPixels(pixelBoxToPoints(px, ppp), ppp) }, px)
  assert.deepEqual(pointsBoxToPixels(b(72, 144, 36, 18), 0.5), b(144, 288, 72, 36))
  assert.throws(() => pointsBoxToPixels(px, 0), RangeError)
  near(pageSizeInPoints({ imageWidth: 2480, imageHeight: 3508, pointsPerPixel: ppp })!, { width: 595.2, height: 841.92 })
  assert.equal(pageSizeInPoints({ imageWidth: 100, imageHeight: 100 }), null)
})

const lines: OcrLine[] = [
  {
    text: 'hello world',
    box: b(10, 10, 110, 20),
    confidence: 0.9,
    words: [
      { text: 'hello', box: b(10, 10, 50, 20), confidence: 0.9 },
      { text: 'world', box: b(70, 10, 50, 20), confidence: 0.9 },
    ],
  },
  { text: 'no words', box: b(10, 50, 80, 20), confidence: 0.5, words: [] },
]

test('hit test: word first, then line, tolerance, miss', () => {
  assert.deepEqual(hitTest(lines, 20, 15), { line: 0, word: 0 })
  assert.deepEqual(hitTest(lines, 100, 15), { line: 0, word: 1 })
  assert.deepEqual(hitTest(lines, 65, 15), { line: 0 }) // between the words, inside the line
  assert.deepEqual(hitTest(lines, 20, 60), { line: 1 })
  assert.equal(hitTest(lines, 500, 500), null)
  assert.deepEqual(hitTest(lines, 9, 15, 2), { line: 0, word: 0 })
})

test('items in rect and item box', () => {
  assert.deepEqual(itemsInRect(lines, b(0, 0, 65, 100)), [{ line: 0, word: 0 }, { line: 1 }])
  assert.deepEqual(itemsInRect(lines, b(0, 0, 30, 100), 0.5), [])
  assert.deepEqual(itemsInRect(lines, b(0, 0, 30, 100), 0.2), [{ line: 0, word: 0 }, { line: 1 }])
  assert.deepEqual(itemBox(lines, { line: 0, word: 1 }), b(70, 10, 50, 20))
  assert.deepEqual(itemBox(lines, { line: 1 }), b(10, 50, 80, 20))
  assert.equal(itemBox(lines, { line: 5 }), null)
  assert.equal(itemBox(lines, { line: 0, word: 9 }), null)
})
