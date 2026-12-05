import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PAPER_SIZES,
  formatPageRange,
  parsePageRange,
  paperMicrons,
  placementMatrix,
  planSheet,
  resolvePrintPages,
} from '../../src/core/print/index.ts';
import { applyMatrix, type PageGeometry } from '../../src/core/pdf-edit/coords.ts';

const close = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;

test('parsePageRange: lists, open ranges, spaces, dashes', () => {
  assert.deepEqual(parsePageRange('1-3, 5, 8-', 10), { ok: true, indices: [0, 1, 2, 4, 7, 8, 9] });
  assert.deepEqual(parsePageRange('-2', 5), { ok: true, indices: [0, 1] });
  assert.deepEqual(parsePageRange('3 - 4; 1', 5), { ok: true, indices: [2, 3, 0] });
  assert.deepEqual(parsePageRange('4–2', 5), { ok: true, indices: [3, 2, 1] });
  assert.deepEqual(parsePageRange('2 2', 5), { ok: true, indices: [1, 1] });
  assert.deepEqual(parsePageRange('5-', 5), { ok: true, indices: [4] });
});

test('parsePageRange: errors', () => {
  assert.deepEqual(parsePageRange('  ', 5), { ok: false, error: 'empty', token: '' });
  assert.deepEqual(parsePageRange('1, a', 5), { ok: false, error: 'syntax', token: 'a' });
  assert.deepEqual(parsePageRange('-', 5), { ok: false, error: 'syntax', token: '-' });
  assert.deepEqual(parsePageRange('1-2-3', 5), { ok: false, error: 'syntax', token: '1-2-3' });
  assert.deepEqual(parsePageRange('0', 5), { ok: false, error: 'outOfRange', token: '0' });
  assert.deepEqual(parsePageRange('2-6', 5), { ok: false, error: 'outOfRange', token: '2-6' });
});

test('formatPageRange round-trips', () => {
  assert.equal(formatPageRange([0, 1, 2, 4, 7, 8]), '1-3, 5, 8-9');
  assert.equal(formatPageRange([]), '');
  const r = parsePageRange(formatPageRange([3, 4, 5, 9]), 10);
  assert.deepEqual(r, { ok: true, indices: [3, 4, 5, 9] });
});

test('resolvePrintPages modes', () => {
  const ctx = { pageCount: 6, currentPage: 2, selection: [4, 1, 4, 9], custom: '2-3' };
  assert.deepEqual(resolvePrintPages('all', ctx), { ok: true, indices: [0, 1, 2, 3, 4, 5] });
  assert.deepEqual(resolvePrintPages('current', ctx), { ok: true, indices: [2] });
  assert.deepEqual(resolvePrintPages('selection', ctx), { ok: true, indices: [1, 4] });
  assert.deepEqual(resolvePrintPages('custom', ctx), { ok: true, indices: [1, 2] });
  assert.equal(resolvePrintPages('selection', { ...ctx, selection: [] }).ok, false);
});

const A4 = PAPER_SIZES.A4;

test('planSheet: A4 page at 100 % on A4 is exact (210 x 297 mm)', () => {
  const p = planSheet({ width: 595.28, height: 841.89 }, A4, { scaleMode: 'actual', orientation: 'auto' });
  assert.ok(close(p.width, (210 / 25.4) * 72) && close(p.height, (297 / 25.4) * 72));
  assert.equal(p.scale, 1);
  assert.ok(close(p.x, 0, 0.01) && close(p.y, 0, 0.01));
  assert.equal(p.landscape, false);
  assert.deepEqual(paperMicrons(A4), { width: 210000, height: 297000 });
});

test('planSheet: orientation and scaling', () => {
  const land = { width: 841.89, height: 595.28 };
  const auto = planSheet(land, A4, { scaleMode: 'fit', orientation: 'auto' });
  assert.equal(auto.landscape, true);
  assert.ok(auto.width > auto.height);
  assert.ok(close(auto.scale, 1, 1e-3));

  const forced = planSheet(land, A4, { scaleMode: 'fit', orientation: 'portrait' });
  assert.equal(forced.landscape, false);
  assert.ok(close(forced.scale, A4.width / land.width));
  assert.ok(close(forced.x, 0) && forced.y > 0);

  const a3 = PAPER_SIZES.A3;
  const shrink = planSheet(a3, A4, { scaleMode: 'fit', orientation: 'auto' });
  assert.ok(close(shrink.scale, 1 / Math.SQRT2, 1e-3));
  const actual = planSheet(a3, A4, { scaleMode: 'actual', orientation: 'auto' });
  assert.equal(actual.clipped, true);
  assert.ok(actual.x < 0 && actual.y < 0);

  const small = { width: 300, height: 400 };
  assert.equal(planSheet(small, A4, { scaleMode: 'shrink', orientation: 'auto' }).scale, 1);
  assert.ok(planSheet(small, A4, { scaleMode: 'fit', orientation: 'auto' }).scale > 1);
  assert.equal(planSheet(small, A4, { scaleMode: 'custom', customScale: 50, orientation: 'auto' }).scale, 0.5);
  assert.equal(planSheet(small, A4, { scaleMode: 'custom', customScale: 5000, orientation: 'auto' }).scale, 4);
});

test('placementMatrix honours /Rotate and CropBox origin', () => {
  // 400x200 MediaBox at origin 100,50, rotated 90 -> visual 200x400.
  const geom: PageGeometry = { cropBox: { x: 100, y: 50, width: 400, height: 200 }, rotation: 90 };
  const plan = planSheet({ width: 200, height: 400 }, A4, { scaleMode: 'actual', orientation: 'auto' });
  const m = placementMatrix(geom, plan);
  // With /Rotate 90 the unrotated bottom-left corner shows at the visual top-left.
  const tl = applyMatrix(m, { x: 100, y: 50 });
  assert.ok(close(tl.x, plan.x) && close(tl.y, plan.height - plan.y), JSON.stringify({ tl, plan }));
  // Unrotated top-right shows at the visual bottom-right.
  const br = applyMatrix(m, { x: 500, y: 250 });
  assert.ok(close(br.x, plan.x + 200) && close(br.y, plan.height - plan.y - 400));
  for (const r of [0, 90, 180, 270] as const) {
    const g: PageGeometry = { cropBox: { x: 0, y: 0, width: 400, height: 200 }, rotation: r };
    const mm = placementMatrix(g, planSheet(r % 180 ? { width: 200, height: 400 } : { width: 400, height: 200 }, A4, { scaleMode: 'fit', orientation: 'auto' }));
    const det = mm[0] * mm[3] - mm[1] * mm[2];
    assert.ok(det > 0, `rotation ${r}: matrix must not mirror`);
  }
});

test('planSheet: rounded A4 (595.28 x 841.89) at 100 % is not reported as clipped', () => {
  assert.equal(planSheet({ width: 595.28, height: 841.89 }, A4, { scaleMode: 'actual', orientation: 'auto' }).clipped, false);
  assert.equal(planSheet({ width: 612, height: 792 }, A4, { scaleMode: 'actual', orientation: 'auto' }).clipped, true);
});
