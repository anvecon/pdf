import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  type PageGeometry,
  type Rotation,
  normalizeRotation,
  visualSize,
  visualToUser,
  userToVisual,
  visualRectToUserRect,
  userRectToVisualRect,
  visualRectToImageMatrix,
  visualUprightMatrix,
  applyMatrix,
  centeredRect,
  intersectRects,
} from '../../src/core/pdf-edit/index.ts';
import { refUserToVisual, close } from './fixtures.ts';

const crop = { x: 100, y: 50, width: 400, height: 300 };
const geo = (rotation: Rotation): PageGeometry => ({ cropBox: crop, rotation });
const ROTS: Rotation[] = [0, 90, 180, 270];

test('normalizeRotation', () => {
  assert.equal(normalizeRotation(-90), 270);
  assert.equal(normalizeRotation(450), 90);
  assert.equal(normalizeRotation(360), 0);
  assert.equal(normalizeRotation(-540), 180);
  assert.equal(normalizeRotation(89), 90);
});

test('visualSize swaps for 90/270', () => {
  assert.deepEqual(visualSize(geo(0)), { width: 400, height: 300 });
  assert.deepEqual(visualSize(geo(90)), { width: 300, height: 400 });
  assert.deepEqual(visualSize(geo(180)), { width: 400, height: 300 });
  assert.deepEqual(visualSize(geo(270)), { width: 300, height: 400 });
});

test('visualToUser hand-computed values (crop origin 100,50)', () => {
  assert.deepEqual(visualToUser({ x: 10, y: 20 }, geo(0)), { x: 110, y: 330 });
  assert.deepEqual(visualToUser({ x: 10, y: 20 }, geo(90)), { x: 120, y: 60 });
  assert.deepEqual(visualToUser({ x: 10, y: 20 }, geo(180)), { x: 490, y: 70 });
  assert.deepEqual(visualToUser({ x: 10, y: 20 }, geo(270)), { x: 480, y: 340 });
  // Visual top-left corner
  assert.deepEqual(visualToUser({ x: 0, y: 0 }, geo(0)), { x: 100, y: 350 });
  assert.deepEqual(visualToUser({ x: 0, y: 0 }, geo(90)), { x: 100, y: 50 });
  assert.deepEqual(visualToUser({ x: 0, y: 0 }, geo(180)), { x: 500, y: 50 });
  assert.deepEqual(visualToUser({ x: 0, y: 0 }, geo(270)), { x: 500, y: 350 });
});

test('visualToUser agrees with independent rotation-matrix reference (random points)', () => {
  let seed = 42;
  const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const r of ROTS) {
    const v = visualSize(geo(r));
    for (let k = 0; k < 200; k++) {
      const p = { x: rnd() * v.width, y: rnd() * v.height };
      const u = visualToUser(p, geo(r));
      const back = refUserToVisual(u, crop, r);
      assert.ok(close(back.x, p.x) && close(back.y, p.y), `rot ${r}: ${JSON.stringify(p)} -> ${JSON.stringify(back)}`);
      const inv = userToVisual(u, geo(r));
      assert.ok(close(inv.x, p.x) && close(inv.y, p.y), `userToVisual inverse rot ${r}`);
    }
  }
});

test('visualRectToUserRect hand-computed and round trip', () => {
  const vr = { x: 10, y: 20, width: 100, height: 50 };
  assert.deepEqual(visualRectToUserRect(vr, geo(0)), { x: 110, y: 280, width: 100, height: 50 });
  assert.deepEqual(visualRectToUserRect(vr, geo(90)), { x: 120, y: 60, width: 50, height: 100 });
  assert.deepEqual(visualRectToUserRect(vr, geo(180)), { x: 390, y: 70, width: 100, height: 50 });
  assert.deepEqual(visualRectToUserRect(vr, geo(270)), { x: 430, y: 240, width: 50, height: 100 });
  for (const r of ROTS) {
    assert.deepEqual(userRectToVisualRect(visualRectToUserRect(vr, geo(r)), geo(r)), vr);
  }
  // negative width/height are normalized
  assert.deepEqual(
    visualRectToUserRect({ x: 110, y: 70, width: -100, height: -50 }, geo(0)),
    visualRectToUserRect(vr, geo(0)),
  );
});

test('image matrix maps unit square upright onto visual rect (all rotations)', () => {
  const vr = { x: 30, y: 40, width: 120, height: 60 };
  for (const r of ROTS) {
    const m = visualRectToImageMatrix(vr, geo(r));
    const chk = (img: { x: number; y: number }, vis: { x: number; y: number }): void => {
      const v = refUserToVisual(applyMatrix(m, img), crop, r);
      assert.ok(close(v.x, vis.x) && close(v.y, vis.y), `rot ${r} img ${JSON.stringify(img)} -> ${JSON.stringify(v)}`);
    };
    chk({ x: 0, y: 0 }, { x: 30, y: 100 }); // image bottom-left -> visual bottom-left
    chk({ x: 1, y: 0 }, { x: 150, y: 100 }); // bottom-right
    chk({ x: 0, y: 1 }, { x: 30, y: 40 }); // top-left
    chk({ x: 1, y: 1 }, { x: 150, y: 40 }); // top-right
    // Not mirrored: determinant positive.
    assert.ok(m[0] * m[3] - m[1] * m[2] > 0);
  }
});

test('upright text frame: x axis visually right, y axis visually up', () => {
  for (const r of ROTS) {
    const m = visualUprightMatrix({ x: 50, y: 60 }, 1, 1, geo(r));
    const o = refUserToVisual(applyMatrix(m, { x: 0, y: 0 }), crop, r);
    const px = refUserToVisual(applyMatrix(m, { x: 1, y: 0 }), crop, r);
    const py = refUserToVisual(applyMatrix(m, { x: 0, y: 1 }), crop, r);
    assert.ok(close(o.x, 50) && close(o.y, 60));
    assert.ok(close(px.x - o.x, 1) && close(px.y - o.y, 0));
    assert.ok(close(py.x - o.x, 0) && close(py.y - o.y, -1));
  }
});

test('centeredRect keeps aspect ratio', () => {
  assert.deepEqual(centeredRect({ width: 200, height: 100 }, { x: 100, y: 100 }, 80), {
    x: 60,
    y: 80,
    width: 80,
    height: 40,
  });
  assert.throws(() => centeredRect({ width: 0, height: 1 }, { x: 0, y: 0 }, 1));
});

test('intersectRects', () => {
  assert.deepEqual(intersectRects({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 5, width: 10, height: 10 }), {
    x: 5,
    y: 5,
    width: 5,
    height: 5,
  });
  assert.equal(intersectRects({ x: 0, y: 0, width: 10, height: 10 }, { x: 10, y: 0, width: 5, height: 5 }), null);
});
