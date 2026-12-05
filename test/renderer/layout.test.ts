import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGE_GAP,
  VIEW_PADDING,
  computeLayout,
  fitScale,
  groupRows,
  rowIndexAt,
  type LayoutOptions,
  type PageSize
} from '../../src/renderer/src/viewer/layout.ts'

const single: LayoutOptions = { mode: 'single', coverAlone: false }
const two: LayoutOptions = { mode: 'two', coverAlone: false }
const twoCover: LayoutOptions = { mode: 'two', coverAlone: true }
const four: LayoutOptions = { mode: 'four', coverAlone: true } // cover flag ignored outside two-page mode

const A4: PageSize = { width: 600, height: 800 }
const LAND: PageSize = { width: 800, height: 600 }

test('groupRows for every mode', () => {
  assert.deepEqual(groupRows(3, single), [
    { first: 0, last: 0 },
    { first: 1, last: 1 },
    { first: 2, last: 2 }
  ])
  assert.deepEqual(groupRows(5, two), [
    { first: 0, last: 1 },
    { first: 2, last: 3 },
    { first: 4, last: 4 }
  ])
  assert.deepEqual(groupRows(5, twoCover), [
    { first: 0, last: 0 },
    { first: 1, last: 2 },
    { first: 3, last: 4 }
  ])
  assert.deepEqual(groupRows(4, four), [
    { first: 0, last: 1 },
    { first: 2, last: 3 }
  ])
  assert.deepEqual(groupRows(0, twoCover), [])
  assert.deepEqual(groupRows(1, twoCover), [{ first: 0, last: 0 }])
})

test('single column layout stacks pages with gaps and padding', () => {
  const l = computeLayout([A4, LAND], 0.5, 0, single)
  assert.deepEqual(l.boxes[0], { top: VIEW_PADDING, left: 0, width: 300, height: 400, row: 0 })
  assert.deepEqual(l.boxes[1], { top: VIEW_PADDING + 400 + PAGE_GAP, left: 0, width: 400, height: 300, row: 1 })
  assert.equal(l.maxWidth, 400)
  assert.equal(l.totalHeight, VIEW_PADDING + 400 + PAGE_GAP + 300 + VIEW_PADDING)
})

test('two-page rows: widths add up with a gap, mixed heights are centred vertically', () => {
  const l = computeLayout([A4, LAND, A4], 1, 0, two)
  assert.equal(l.rows.length, 2)
  const row0 = l.rows[0]!
  assert.deepEqual(row0, { first: 0, last: 1, top: VIEW_PADDING, height: 800, width: 600 + PAGE_GAP + 800 })
  assert.equal(l.boxes[0]!.top, VIEW_PADDING)
  assert.equal(l.boxes[1]!.top, VIEW_PADDING + 100, 'landscape page centred against the portrait one')
  assert.equal(l.boxes[1]!.left, 600 + PAGE_GAP)
  assert.equal(l.boxes[2]!.row, 1)
  assert.equal(l.boxes[2]!.top, VIEW_PADDING + 800 + PAGE_GAP)
  assert.equal(l.maxWidth, 1416)
})

test('view rotation swaps page dimensions in the layout', () => {
  const l = computeLayout([A4, A4], 1, 90, two)
  assert.deepEqual(l.rows[0], { first: 0, last: 1, top: VIEW_PADDING, height: 600, width: 800 * 2 + PAGE_GAP })
})

test('rowIndexAt finds the row covering a scroll offset', () => {
  const l = computeLayout([A4, A4, A4, A4, A4], 1, 0, twoCover)
  assert.equal(rowIndexAt(l.rows, 0), 0)
  assert.equal(rowIndexAt(l.rows, VIEW_PADDING + 799), 0)
  assert.equal(rowIndexAt(l.rows, VIEW_PADDING + 800 + 1), 1, 'inside the gap: the next row')
  assert.equal(rowIndexAt(l.rows, 1e9), 2)
  assert.equal(rowIndexAt([], 100), 0)
})

test('fitScale fits the widest row including gaps', () => {
  // single: widest page decides
  assert.equal(fitScale([A4, LAND], 0, single, 800, 10_000), 1)
  // two: 600 + 800 + gap must fit
  const s = fitScale([A4, LAND], 0, two, 1400 + PAGE_GAP, 10_000)
  assert.equal(s, 1)
  const l = computeLayout([A4, LAND, A4], s!, 0, two)
  assert.ok(l.maxWidth <= 1400 + PAGE_GAP)
  // a cover row alone never limits more than the pair rows
  assert.equal(fitScale([A4, A4, A4], 0, twoCover, 600 * 2 + PAGE_GAP, 10_000), 1)
  assert.equal(fitScale([], 0, two, 1000, 1000), null)
})

test('four-page fit keeps two rows visible in height', () => {
  const pages = [A4, A4, A4, A4, A4, A4]
  // Width alone would allow scale 1; height allows (800 - gap) / 1600.
  const s = fitScale(pages, 0, four, 1200 + PAGE_GAP, 800)
  assert.equal(s, (800 - PAGE_GAP) / 1600)
  const l = computeLayout(pages, s!, 0, four)
  const r0 = l.rows[0]!
  const r1 = l.rows[1]!
  assert.ok(r1.top + r1.height - r0.top <= 800, 'a 2×2 block fits into the viewport')
  // Wide viewport, short page list: width is the limit
  assert.equal(fitScale([A4, A4], 0, four, 1200 + PAGE_GAP, 10_000), 1)
})
