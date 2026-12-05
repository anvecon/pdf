import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dropIndexAt, indicesAfterMove, insertionIndex, isNoopMove, stepMoveTarget } from '../../src/renderer/src/edit/pageMoves.ts'
import { parsePageRange } from '../../src/renderer/src/edit/pageRange.ts'

test('dropIndexAt: insertion point from item centres', () => {
  const centers = [50, 150, 250]
  assert.equal(dropIndexAt(centers, 0), 0)
  assert.equal(dropIndexAt(centers, 49), 0)
  assert.equal(dropIndexAt(centers, 51), 1)
  assert.equal(dropIndexAt(centers, 200), 2)
  assert.equal(dropIndexAt(centers, 999), 3)
  assert.equal(dropIndexAt([], 10), 0)
})

test('isNoopMove: dropping a block onto its own place', () => {
  assert.equal(isNoopMove(5, [1, 2], 1), true)
  assert.equal(isNoopMove(5, [1, 2], 2), true)
  assert.equal(isNoopMove(5, [1, 2], 3), true)
  assert.equal(isNoopMove(5, [1, 2], 4), false)
  assert.equal(isNoopMove(5, [1, 3], 2), false) // gathers the scattered pages
})

test('indicesAfterMove: where the moved pages end up', () => {
  assert.deepEqual(indicesAfterMove(5, [0], 3), [2])
  assert.deepEqual(indicesAfterMove(5, [3, 4], 0), [0, 1])
  assert.deepEqual(indicesAfterMove(6, [0, 4], 3), [2, 3])
})

test('stepMoveTarget: Alt+Up / Alt+Down', () => {
  assert.equal(stepMoveTarget(5, [2], -1), 1)
  assert.equal(stepMoveTarget(5, [2], 1), 4)
  assert.equal(stepMoveTarget(5, [0, 1], -1), null)
  assert.equal(stepMoveTarget(5, [3, 4], 1), null)
  assert.equal(stepMoveTarget(5, [1, 3], -1), 1) // gather first
  assert.deepEqual(indicesAfterMove(5, [1, 3], 1), [1, 2])
  assert.deepEqual(indicesAfterMove(5, [2], stepMoveTarget(5, [2], 1)!), [3])
})

test('insertionIndex before / after the target pages', () => {
  assert.equal(insertionIndex('before', [3, 1]), 1)
  assert.equal(insertionIndex('after', [3, 1]), 4)
})

test('parsePageRange: numbers, runs and open ends', () => {
  assert.deepEqual(parsePageRange('1-3, 5, 8-', 9), { ok: true, pages: [0, 1, 2, 4, 7, 8] })
  assert.deepEqual(parsePageRange('-2; 4 – 3', 5), { ok: true, pages: [0, 1, 3, 2] })
  assert.deepEqual(parsePageRange('2 2', 3), { ok: true, pages: [1, 1] })
  assert.deepEqual(parsePageRange('1 - 2', 3), { ok: true, pages: [0, 1] })
})

test('parsePageRange: errors', () => {
  assert.deepEqual(parsePageRange('  ', 3), { ok: false, error: { kind: 'empty' } })
  assert.deepEqual(parsePageRange('1, x', 3), { ok: false, error: { kind: 'syntax', token: 'x' } })
  assert.deepEqual(parsePageRange('-', 3), { ok: false, error: { kind: 'syntax', token: '-' } })
  assert.deepEqual(parsePageRange('2-4', 3), { ok: false, error: { kind: 'outOfRange', token: '2-4' } })
  assert.deepEqual(parsePageRange('0', 3), { ok: false, error: { kind: 'outOfRange', token: '0' } })
})
