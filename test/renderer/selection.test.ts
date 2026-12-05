import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  EMPTY_SELECTION,
  clampSelection,
  clickPage,
  isSelected,
  selectAll,
  targetPages,
  type PageSelection
} from '../../src/renderer/src/state/selection.ts'

test('plain click selects exactly one page and sets the anchor', () => {
  let s = clickPage(EMPTY_SELECTION, 3)
  assert.deepEqual(s, { pages: [3], anchor: 3 })
  s = clickPage(s, 1)
  assert.deepEqual(s, { pages: [1], anchor: 1 })
})

test('Ctrl+click toggles pages and keeps the list sorted', () => {
  let s = clickPage(EMPTY_SELECTION, 4)
  s = clickPage(s, 1, { toggle: true })
  s = clickPage(s, 7, { toggle: true })
  assert.deepEqual(s.pages, [1, 4, 7])
  assert.equal(s.anchor, 7)
  s = clickPage(s, 4, { toggle: true })
  assert.deepEqual(s.pages, [1, 7])
  assert.equal(s.anchor, 4, 'anchor follows the toggled page even when deselected')
})

test('Shift+click selects the range from the anchor in either direction', () => {
  let s = clickPage(EMPTY_SELECTION, 2)
  s = clickPage(s, 5, { range: true })
  assert.deepEqual(s, { pages: [2, 3, 4, 5], anchor: 2 })
  s = clickPage(s, 0, { range: true })
  assert.deepEqual(s, { pages: [0, 1, 2], anchor: 2 }, 'range is replaced, anchor kept')
})

test('Shift+click without an anchor behaves like a plain click', () => {
  assert.deepEqual(clickPage(EMPTY_SELECTION, 6, { range: true }), { pages: [6], anchor: 6 })
})

test('Ctrl+Shift+click adds the range to the existing selection', () => {
  let s = clickPage(EMPTY_SELECTION, 0)
  s = clickPage(s, 5, { toggle: true }) // {0,5}, anchor 5
  s = clickPage(s, 7, { toggle: true, range: true })
  assert.deepEqual(s, { pages: [0, 5, 6, 7], anchor: 5 })
})

test('selectAll, clamp and targets', () => {
  assert.deepEqual(selectAll(4).pages, [0, 1, 2, 3])
  assert.equal(selectAll(4, 2).anchor, 2)
  assert.deepEqual(selectAll(0), EMPTY_SELECTION)

  const s: PageSelection = { pages: [1, 4, 6], anchor: 6 }
  assert.deepEqual(clampSelection(s, 5), { pages: [1, 4], anchor: null })
  assert.equal(clampSelection(s, 10), s, 'unchanged selection keeps its identity')

  assert.deepEqual(targetPages(s, 0), [1, 4, 6])
  assert.deepEqual(targetPages(EMPTY_SELECTION, 3), [3], 'no selection: the current page')
  assert.equal(isSelected(s, 4), true)
  assert.equal(isSelected(s, 5), false)
})
