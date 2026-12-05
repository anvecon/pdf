import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  deletePages,
  insertBlankPage,
  insertPagesFrom,
  movePages,
  reorderPages,
  rotatePages,
  extractPages,
  computeMoveOrder,
  getPageInfo,
  getPageCount,
} from '../../src/core/pdf-edit/index.ts';
import { makeNumbered, makeGeometry, makeNested, widths, W, save } from './fixtures.ts';

test('deletePages removes the right pages, never mutates input, shrinks file', async () => {
  const src = await makeNumbered(5);
  const copy = src.slice();
  const out = await deletePages(src, [3, 1, 3]);
  assert.deepEqual(await widths(out), [W(0), W(2), W(4)]);
  assert.deepEqual(src, copy, 'input bytes untouched');
  assert.notEqual(out, src);
  const all = await deletePages(src, [0, 1, 2, 3]);
  assert.ok(all.length < src.length, `pruned file smaller (${all.length} < ${src.length})`);
  assert.deepEqual(await widths(all), [W(4)]);
  await assert.rejects(deletePages(src, [0, 1, 2, 3, 4]), /every page/);
  await assert.rejects(deletePages(src, [5]), RangeError);
  await assert.rejects(deletePages(src, [1.5]), RangeError);
  save('delete.pdf', out);
});

test('insertBlankPage: default neighbour size, explicit size, ends', async () => {
  const src = await makeNumbered(3);
  const a = await insertBlankPage(src, 1);
  assert.deepEqual(await widths(a), [W(0), W(0), W(1), W(2)]); // copies previous page size
  const b = await insertBlankPage(src, 0);
  assert.deepEqual(await widths(b), [W(0), W(0), W(1), W(2)]); // at 0: copies following page
  const c = await insertBlankPage(src, 3, [111, 222]);
  assert.deepEqual(await widths(c), [W(0), W(1), W(2), 111]);
  await assert.rejects(insertBlankPage(src, 4), RangeError);
  // neighbour is rotated 90 (400x200 media) -> blank page gets visual size 200x400, rotation 0
  const geo = await makeGeometry();
  const d = await insertBlankPage(geo, 2);
  const info = await getPageInfo(d);
  assert.equal(info.length, 7);
  assert.deepEqual([info[2]!.width, info[2]!.height, info[2]!.rotation], [200, 400, 0]);
  save('insert-blank.pdf', a);
});

test('insertPagesFrom: all, subset in order, duplicates, same doc', async () => {
  const dst = await makeNumbered(3);
  const other = await makeNumbered(4, 'Q'); // widths 200..230 too, so use count/positions
  const all = await insertPagesFrom(dst, other, 'all', 1);
  assert.equal(await getPageCount(all), 7);
  assert.deepEqual(await widths(all), [W(0), W(0), W(1), W(2), W(3), W(1), W(2)]);
  const sub = await insertPagesFrom(dst, other, [3, 0], 3);
  assert.deepEqual(await widths(sub), [W(0), W(1), W(2), W(3), W(0)]);
  const dup = await insertPagesFrom(dst, dst, [2, 2, 0], 0);
  assert.deepEqual(await widths(dup), [W(2), W(2), W(0), W(0), W(1), W(2)]);
  // duplicated pages must be distinct objects
  const doc = await PDFDocument.load(dup);
  const refs = doc.getPages().map((p) => p.ref.toString());
  assert.equal(new Set(refs).size, refs.length);
  await assert.rejects(insertPagesFrom(dst, other, [4], 0), RangeError);
  save('insert-from.pdf', all);
  save('insert-dup.pdf', dup);
});

test('computeMoveOrder semantics', () => {
  assert.deepEqual(computeMoveOrder(5, [0], 3), [1, 2, 0, 3, 4]);
  assert.deepEqual(computeMoveOrder(5, [4], 0), [4, 0, 1, 2, 3]);
  assert.deepEqual(computeMoveOrder(5, [0], 5), [1, 2, 3, 4, 0]);
  assert.deepEqual(computeMoveOrder(5, [3, 1], 0), [1, 3, 0, 2, 4]);
  assert.deepEqual(computeMoveOrder(5, [1, 2], 2), [0, 1, 2, 3, 4]); // no-op
  assert.deepEqual(computeMoveOrder(6, [0, 4], 3), [1, 2, 0, 4, 3, 5]);
  assert.throws(() => computeMoveOrder(5, [0], 6), RangeError);
});

test('movePages and reorderPages', async () => {
  const src = await makeNumbered(5);
  const m = await movePages(src, [0, 4], 2);
  assert.deepEqual(await widths(m), [W(1), W(0), W(4), W(2), W(3)]);
  const r = await reorderPages(src, [4, 3, 2, 1, 0]);
  assert.deepEqual(await widths(r), [W(4), W(3), W(2), W(1), W(0)]);
  await assert.rejects(reorderPages(src, [0, 0, 1, 2, 3]), RangeError);
  await assert.rejects(reorderPages(src, [0, 1, 2]), RangeError);
  save('move.pdf', m);
  save('reverse.pdf', r);
});

test('rotatePages is cumulative and normalized', async () => {
  const geo = await makeGeometry(); // rotations 0,90,180,270,0,90
  const a = await rotatePages(geo, [0, 1, 2, 3], 90);
  assert.deepEqual((await getPageInfo(a)).map((p) => p.rotation), [90, 180, 270, 0, 0, 90]);
  const b = await rotatePages(a, [0, 5], -180);
  assert.deepEqual((await getPageInfo(b)).map((p) => p.rotation), [270, 180, 270, 0, 0, 270]);
  const c = await rotatePages(geo, [4], 450);
  assert.equal((await getPageInfo(c))[4]!.rotation, 90);
  await assert.rejects(rotatePages(geo, [0], 45), RangeError);
  save('rotate.pdf', a);
});

test('extractPages builds a new document in the given order', async () => {
  const src = await makeNumbered(5);
  const out = await extractPages(src, [4, 1, 1]);
  assert.deepEqual(await widths(out), [W(4), W(1), W(1)]);
  assert.equal((await PDFDocument.load(out)).getTitle(), 'numbered');
  assert.ok(out.length < src.length * 1.5);
  await assert.rejects(extractPages(src, []), RangeError);
  save('extract.pdf', out);
});

test('nested page tree: inherited MediaBox/Rotate survive flattening ops', async () => {
  const nested = await makeNested();
  const before = await getPageInfo(nested);
  assert.deepEqual(before.map((p) => [p.mediaBox.width, p.rotation]), [
    [200, 0],
    [210, 0],
    [500, 90],
    [500, 90],
  ]);
  const r = await reorderPages(nested, [3, 2, 1, 0]);
  const after = await getPageInfo(r);
  assert.deepEqual(after.map((p) => [p.mediaBox.width, p.rotation]), [
    [500, 90],
    [500, 90],
    [210, 0],
    [200, 0],
  ]);
  const d = await deletePages(nested, [0]);
  assert.deepEqual((await getPageInfo(d)).map((p) => p.rotation), [0, 90, 90]);
  save('nested-reordered.pdf', r);
});
