import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitToolbar, splitShortcut, type ToolbarMetrics, type ToolbarModel } from '../../src/renderer/src/components/toolbarLayout.ts'

type Id = 'a' | 'b' | 'c' | 'd' | 'e' | 'f'

const model: ToolbarModel<Id> = {
  groups: [[['a', 'b']], [['c'], ['d']], [['e', 'f']]],
  steps: [['d'], ['f'], ['c']],
  hideOnly: new Set(['d'])
}

const metrics = (available: number): ToolbarMetrics => ({
  full: { a: 100, b: 100, c: 50, d: 50, e: 30, f: 30 },
  compact: { a: 30, b: 30 },
  separator: 10,
  more: 30,
  itemGap: 2,
  groupGap: 8,
  available
})

test('fitToolbar: everything fits, centred', () => {
  // left 202, centre 50+10+50+4 = 114, right 62; centred: 114 + 2*202 + 16 = 534
  const l = fitToolbar(model, metrics(534))
  assert.equal(l.compact, false)
  assert.equal(l.hidden.size, 0)
  assert.equal(l.centered, true)
  assert.equal(l.fits, true)
})

test('fitToolbar: keeps labels and drops centring when labelled row fits uncentred', () => {
  const l = fitToolbar(model, metrics(400)) // uncentred with labels: 202 + 114 + 62 + 16 = 394
  assert.equal(l.compact, false)
  assert.equal(l.centered, false)
  assert.equal(l.hidden.size, 0)
})

test('fitToolbar: collapses labels (centred) when even the uncentred labelled row does not fit', () => {
  const l = fitToolbar(model, metrics(380)) // 394 > 380; compact centred: 114 + 2*62 + 16 = 254
  assert.equal(l.compact, true)
  assert.equal(l.centered, true)
  assert.equal(l.hidden.size, 0)
})

const wideRightMetrics = (available: number): ToolbarMetrics => ({ ...metrics(available), full: { ...metrics(0).full, e: 150, f: 150 } })

test('fitToolbar: drops centring and keeps labels when centring no longer fits', () => {
  // right 302 > left; centred needs 114 + 604 + 16 = 734; uncentred with labels 202 + 114 + 302 + 16 = 634
  const l = fitToolbar(model, wideRightMetrics(640))
  assert.equal(l.compact, false)
  assert.equal(l.centered, false)
  assert.equal(l.hidden.size, 0)
})

test('fitToolbar: labels collapse before items overflow', () => {
  const l = fitToolbar(model, metrics(260)) // 62 + 114 + 62 + 16 = 254, centred too
  assert.equal(l.compact, true)
  assert.equal(l.hidden.size, 0)
  assert.deepEqual(l.overflow, [])
})

test('fitToolbar: hide-only items leave without a More button', () => {
  const l = fitToolbar(model, metrics(200)) // centre 50: 62 + 50 + 62 + 16 = 190
  assert.deepEqual([...l.hidden], ['d'])
  assert.deepEqual(l.overflow, [])
  assert.equal(l.fits, true)
})

test('fitToolbar: overflowed items go to the More menu in toolbar order', () => {
  // step 2 hides f: right = 30 + 2 + 30 (More) = 62 → same width, still 190 > 180
  // step 3 hides c: centre empty → 62 + 0 + 62 + 16 = 140
  const l = fitToolbar(model, metrics(180))
  assert.deepEqual(l.overflow, ['c', 'f'])
  assert.equal(l.fits, true)
})

test('fitToolbar: reports when even the smallest layout does not fit', () => {
  const l = fitToolbar(model, metrics(50))
  assert.equal(l.fits, false)
  assert.equal(l.compact, true)
  assert.equal(l.hidden.size, 3)
})

test('splitShortcut', () => {
  assert.deepEqual(splitShortcut('Find (Ctrl+F)'), { label: 'Find', shortcut: 'Ctrl+F' })
  assert.deepEqual(splitShortcut('Zoom in (Ctrl++)'), { label: 'Zoom in', shortcut: 'Ctrl++' })
  assert.deepEqual(splitShortcut('検索（Ctrl+F）'), { label: '検索', shortcut: 'Ctrl+F' })
  assert.deepEqual(splitShortcut('Settings'), { label: 'Settings' })
  assert.deepEqual(splitShortcut('Rotate (view)'), { label: 'Rotate (view)' })
  assert.deepEqual(splitShortcut('Hand tool (H)'), { label: 'Hand tool', shortcut: 'H' })
  assert.deepEqual(splitShortcut('手のひらツール（H）'), { label: '手のひらツール', shortcut: 'H' })
  assert.deepEqual(splitShortcut('Page (a)'), { label: 'Page (a)' })
})
