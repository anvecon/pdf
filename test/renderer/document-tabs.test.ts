import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cycleTab,
  dirtyTabs,
  findByPath,
  moveTab,
  nextActiveAfterClose,
  pathKey,
  pickHistoryTrim,
  tabByNumber
} from '../../src/renderer/src/state/documentTabs.ts'
import { createDocumentStore, StaleEditError } from '../../src/renderer/src/state/documents.ts'
import { createSelectionStore } from '../../src/renderer/src/state/selectionStore.ts'

const bytes = (n: number, fill = 1): Uint8Array => new Uint8Array(n).fill(fill)
const limits = { maxSteps: 30, maxBytes: 1000, maxTotalBytes: 1000 }

// ---- Pure helpers ---------------------------------------------------------------

test('pathKey / findByPath: Windows paths match case- and separator-insensitively', () => {
  assert.equal(pathKey('C:/Work/A.pdf'), pathKey('c:\\work\\a.PDF'))
  const items = [
    { id: 'a', path: 'C:\\Work\\A.pdf' },
    { id: 'b', path: null }
  ]
  assert.equal(findByPath(items, 'c:/work/a.pdf')?.id, 'a')
  assert.equal(findByPath(items, 'C:\\Work\\B.pdf'), undefined)
  assert.equal(findByPath(items, null), undefined, 'an unsaved document never matches')
})

test('nextActiveAfterClose: right neighbour, else left; inactive closes keep the active tab', () => {
  const order = ['a', 'b', 'c']
  assert.equal(nextActiveAfterClose(order, 'b', 'b'), 'c')
  assert.equal(nextActiveAfterClose(order, 'c', 'c'), 'b')
  assert.equal(nextActiveAfterClose(order, 'a', 'a'), 'b')
  assert.equal(nextActiveAfterClose(order, 'a', 'c'), 'c')
  assert.equal(nextActiveAfterClose(['a'], 'a', 'a'), null)
})

test('cycleTab and tabByNumber wrap and pick like browsers', () => {
  const order = ['a', 'b', 'c']
  assert.equal(cycleTab(order, 'c', 1), 'a')
  assert.equal(cycleTab(order, 'a', -1), 'c')
  assert.equal(cycleTab(order, 'b', 1), 'c')
  assert.equal(cycleTab([], null, 1), null)
  assert.equal(tabByNumber(order, 1), 'a')
  assert.equal(tabByNumber(order, 9), 'c')
  assert.equal(tabByNumber(order, 5), null)
  assert.equal(tabByNumber(order, 0), null)
})

test('moveTab: reorders and clamps; no-op keeps the array', () => {
  const order = ['a', 'b', 'c']
  assert.deepEqual(moveTab(order, 'a', 2), ['b', 'c', 'a'])
  assert.deepEqual(moveTab(order, 'c', -5), ['c', 'a', 'b'])
  assert.equal(moveTab(order, 'b', 1), order)
  assert.equal(moveTab(order, 'x', 0), order)
})

test('dirtyTabs keeps tab order', () => {
  assert.deepEqual(
    dirtyTabs([
      { id: 'a', dirty: true },
      { id: 'b', dirty: false },
      { id: 'c', dirty: true }
    ]).map((t) => t.id),
    ['a', 'c']
  )
})

test('pickHistoryTrim: largest inactive history first, the active tab keeps its last undo step', () => {
  const usage = [
    { id: 'a', bytes: 100, undo: 2, redo: 0 },
    { id: 'b', bytes: 300, undo: 3, redo: 0 },
    { id: 'c', bytes: 900, undo: 5, redo: 0 }
  ]
  assert.equal(pickHistoryTrim(usage, 'c'), 'b')
  assert.equal(pickHistoryTrim([{ id: 'c', bytes: 900, undo: 2, redo: 0 }], 'c'), 'c')
  assert.equal(pickHistoryTrim([{ id: 'c', bytes: 900, undo: 1, redo: 0 }], 'c'), null)
  assert.equal(pickHistoryTrim([{ id: 'a', bytes: 0, undo: 0, redo: 0 }], 'c'), null)
})

// ---- Document store ---------------------------------------------------------------

test('open adds tabs and activates them; the same path switches to the existing tab', () => {
  const s = createDocumentStore(limits)
  const a = s.open(bytes(10), 'C:\\d\\a.pdf')
  const b = s.open(bytes(10), 'C:\\d\\b.pdf')
  assert.equal(a.existed, false)
  assert.deepEqual(
    s.getTabs().tabs.map((t) => t.name),
    ['a.pdf', 'b.pdf']
  )
  assert.equal(s.getState().id, b.id)
  const again = s.open(bytes(99), 'c:/D/A.PDF')
  assert.deepEqual(again, { id: a.id, existed: true })
  assert.equal(s.getTabs().tabs.length, 2)
  assert.equal(s.getState().id, a.id)
  assert.equal(s.getState().bytes!.length, 10, 'the open tab keeps its content')
})

test('each tab has its own history and dirty flag; undo only affects the active tab', () => {
  const s = createDocumentStore(limits)
  const a = s.open(bytes(10, 1), 'C:\\a.pdf').id
  const b = s.open(bytes(10, 2), 'C:\\b.pdf').id
  s.replaceBytes(bytes(11, 2))
  assert.equal(s.getState().dirty, true)
  assert.equal(s.getTabs().dirtyCount, 1)
  s.activate(a)
  assert.equal(s.getState().dirty, false)
  assert.equal(s.getState().canUndo, false)
  s.undo() // nothing to undo in a
  assert.equal(s.getDocument(b)!.bytes!.length, 11, 'b untouched by undo in a')
  s.activate(b)
  assert.equal(s.getState().canUndo, true)
  s.undo()
  assert.equal(s.getState().bytes!.length, 10)
  assert.equal(s.getState().dirty, false, 'undo back to the saved state clears dirty')
  assert.equal(s.getTabs().dirtyCount, 0)
})

test('revision and openId change on every switch, so the viewer reloads the active document', () => {
  const s = createDocumentStore(limits)
  const a = s.open(bytes(1), 'C:\\a.pdf').id
  const ra = s.getState().revision
  const oa = s.getState().openId
  s.open(bytes(1), 'C:\\b.pdf')
  assert.notEqual(s.getState().revision, ra)
  s.activate(a)
  assert.equal(s.getState().revision, ra, 'same content, same revision')
  assert.notEqual(s.getState().openId, oa)
})

test('closing tabs picks the next active tab and leaves the empty state at the end', () => {
  const s = createDocumentStore(limits)
  const a = s.open(bytes(1), 'C:\\a.pdf').id
  const b = s.open(bytes(1), 'C:\\b.pdf').id
  const c = s.open(bytes(1), 'C:\\c.pdf').id
  s.activate(b)
  s.closeDocument(b)
  assert.equal(s.getState().id, c)
  s.closeDocument(a) // inactive
  assert.equal(s.getState().id, c)
  s.close()
  assert.equal(s.getState().id, null)
  assert.equal(s.getState().bytes, null)
  assert.deepEqual(s.getTabs().tabs, [])
})

test('openUnsaved is dirty without a path and never matches an open path', () => {
  const s = createDocumentStore(limits)
  const scan = s.openUnsaved(bytes(5), 'Scan.pdf')
  assert.equal(s.getState().dirty, true)
  assert.equal(s.getState().path, null)
  s.markSaved('C:\\scans\\Scan 1.pdf')
  assert.equal(s.getDocument(scan)!.dirty, false)
  assert.equal(s.getDocument(scan)!.name, 'Scan 1.pdf')
  assert.equal(s.open(bytes(1), 'C:\\scans\\scan 1.pdf').existed, true)
})

test('markSaved can target a background document', () => {
  const s = createDocumentStore(limits)
  const a = s.open(bytes(1), 'C:\\a.pdf').id
  s.replaceBytes(bytes(2))
  s.open(bytes(1), 'C:\\b.pdf')
  s.markSaved('C:\\a2.pdf', s.getDocument(a)!.bytes, a)
  assert.equal(s.getDocument(a)!.dirty, false)
  assert.equal(s.getDocument(a)!.name, 'a2.pdf')
})

test('an edit lands on the document it started on, even after a tab switch', async () => {
  const s = createDocumentStore(limits)
  const a = s.open(bytes(10, 1), 'C:\\a.pdf').id
  const b = s.open(bytes(10, 2), 'C:\\b.pdf').id
  s.activate(a)
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  const editing = s.edit(async (input) => {
    await gate
    return bytes(input.length + 1, 1)
  })
  s.activate(b)
  release()
  await editing
  assert.equal(s.getDocument(a)!.bytes!.length, 11)
  assert.equal(s.getDocument(a)!.dirty, true)
  assert.equal(s.getDocument(b)!.bytes!.length, 10)
  assert.equal(s.getState().id, b)
})

test('an edit on a document closed meanwhile is stale', async () => {
  const s = createDocumentStore(limits)
  const a = s.open(bytes(10), 'C:\\a.pdf').id
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  const editing = s.edit(async (input) => {
    await gate
    return input
  })
  s.closeDocument(a)
  release()
  await assert.rejects(editing, StaleEditError)
})

test('all histories together stay under the global budget; inactive tabs give up steps first', () => {
  const s = createDocumentStore({ maxSteps: 30, maxBytes: 1000, maxTotalBytes: 500 })
  const a = s.open(bytes(100), 'C:\\a.pdf').id
  s.replaceBytes(bytes(100))
  s.replaceBytes(bytes(100))
  s.replaceBytes(bytes(100)) // a: 300 bytes of history
  s.open(bytes(100), 'C:\\b.pdf')
  s.replaceBytes(bytes(100))
  s.replaceBytes(bytes(100))
  s.replaceBytes(bytes(100)) // b: 300 → total 600 > 500
  assert.ok(s.historyBytes() <= 500, `total ${s.historyBytes()}`)
  assert.equal(s.getState().canUndo, true)
  s.undo()
  s.undo()
  s.undo()
  assert.equal(s.getState().canUndo, false, 'the active tab kept all three steps')
  s.activate(a)
  s.undo()
  s.undo()
  assert.equal(s.getState().canUndo, false, 'a lost its oldest step')
})

test('moveTab reorders the tab list', () => {
  const s = createDocumentStore(limits)
  const a = s.open(bytes(1), 'C:\\a.pdf').id
  s.open(bytes(1), 'C:\\b.pdf')
  s.moveTab(a, 1)
  assert.deepEqual(
    s.getTabs().tabs.map((t) => t.name),
    ['b.pdf', 'a.pdf']
  )
})

// ---- Selection per tab ---------------------------------------------------------------

test('page selection is kept per tab and forgotten when the tab closes', () => {
  const docs = createDocumentStore(limits)
  const sel = createSelectionStore(docs)
  const a = docs.open(bytes(1), 'C:\\a.pdf').id
  sel.select([2, 3])
  const b = docs.open(bytes(1), 'C:\\b.pdf').id
  assert.deepEqual(sel.getState().pages, [], 'a new tab starts without selection')
  sel.select([0])
  docs.activate(a)
  assert.deepEqual(sel.getState().pages, [2, 3])
  docs.activate(b)
  assert.deepEqual(sel.getState().pages, [0])
  docs.closeDocument(a)
  docs.open(bytes(1), 'C:\\a.pdf')
  assert.deepEqual(sel.getState().pages, [], 'reopened file starts fresh')
})
