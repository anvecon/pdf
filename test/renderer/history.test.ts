import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SnapshotHistory } from '../../src/renderer/src/state/history.ts'

const make = (maxSteps = 30, maxBytes = Infinity): SnapshotHistory<string> => new SnapshotHistory<string>({ maxSteps, maxBytes }, (s) => s.length)

test('undo and redo walk back and forth through recorded snapshots', () => {
  const h = make()
  assert.equal(h.canUndo, false)
  assert.equal(h.undo('a'), null, 'nothing to undo')
  // a -> b -> c
  h.record('a')
  h.record('b')
  let current = 'c'
  assert.deepEqual(h.depth, { undo: 2, redo: 0 })
  current = h.undo(current) ?? current
  assert.equal(current, 'b')
  current = h.undo(current) ?? current
  assert.equal(current, 'a')
  assert.equal(h.canUndo, false)
  assert.equal(h.undo(current), null)
  current = h.redo(current) ?? current
  assert.equal(current, 'b')
  current = h.redo(current) ?? current
  assert.equal(current, 'c')
  assert.equal(h.canRedo, false)
  assert.equal(h.redo(current), null)
})

test('recording a new change discards the redo stack', () => {
  const h = make()
  h.record('a')
  const back = h.undo('b')
  assert.equal(back, 'a')
  assert.equal(h.canRedo, true)
  h.record('a') // a -> x
  assert.equal(h.canRedo, false)
  assert.equal(h.undo('x'), 'a')
})

test('step limit drops the oldest undo steps', () => {
  const h = make(3)
  for (const s of ['1', '2', '3', '4', '5']) h.record(s)
  assert.deepEqual(h.depth, { undo: 3, redo: 0 })
  assert.equal(h.undo('6'), '5')
  assert.equal(h.undo('5'), '4')
  assert.equal(h.undo('4'), '3')
  assert.equal(h.undo('3'), null)
})

test('byte budget drops oldest undo steps but always keeps the newest one', () => {
  const h = make(30, 10)
  h.record('aaaa') // 4
  h.record('bbbb') // 8
  h.record('cccc') // 12 > 10: drop 'aaaa'
  assert.deepEqual(h.depth, { undo: 2, redo: 0 })
  h.record('x'.repeat(50)) // far over budget on its own: still kept
  assert.deepEqual(h.depth, { undo: 1, redo: 0 })
  assert.equal(h.undo('now'), 'x'.repeat(50))
})

test('byte budget trims the farthest redo steps after undo steps', () => {
  const h = make(30, 10)
  h.record('aaa')
  h.record('bbb')
  h.record('ccc') // 9 bytes stored, current 'ddd'
  let current = 'ddd'
  current = h.undo(current) ?? current // past aaa,bbb  future ddd  (9)
  current = h.undo(current) ?? current // past aaa      future ddd,ccc (9)
  assert.equal(current, 'bbb')
  current = h.undo(current) ?? current // past -        future ddd,ccc,bbb (9)
  assert.equal(current, 'aaa')
  h.record('aaa') // new branch clears redo
  assert.deepEqual(h.depth, { undo: 1, redo: 0 })
})

test('clear empties both stacks', () => {
  const h = make()
  h.record('a')
  h.undo('b')
  h.record('c')
  h.clear()
  assert.deepEqual(h.depth, { undo: 0, redo: 0 })
})
