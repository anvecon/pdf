import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cropPages, cropPagesByMargins, getPageInfo } from '../../src/core/pdf-edit/index.ts';
import { makeGeometry, save } from './fixtures.ts';

// Geometry pages: 0..3 = 400x200 media at 0,0 with rot 0/90/180/270;
// 4 = media [100 50 500 350] rot 0; 5 = media [100 50 500 350] crop [150 100 450 300] rot 90.

test('cropPages: visual rect -> CropBox, for every rotation and offset origin', async () => {
  const src = await makeGeometry();
  const vr = { x: 10, y: 20, width: 100, height: 50 };
  const out = await cropPages(src, [0, 1, 2, 3, 4, 5], vr);
  const info = await getPageInfo(out);
  // The user sees exactly the rect they drew, whatever the rotation.
  for (const p of info) assert.deepEqual([p.width, p.height], [100, 50], `page ${p.index}`);
  const boxes = info.map((p) => p.cropBox);
  assert.deepEqual(boxes[0], { x: 10, y: 130, width: 100, height: 50 }); // rot 0
  assert.deepEqual(boxes[1], { x: 20, y: 10, width: 50, height: 100 }); // rot 90
  assert.deepEqual(boxes[2], { x: 290, y: 20, width: 100, height: 50 }); // rot 180
  assert.deepEqual(boxes[3], { x: 330, y: 90, width: 50, height: 100 }); // rot 270
  assert.deepEqual(boxes[4], { x: 110, y: 280, width: 100, height: 50 }); // offset origin
  assert.deepEqual(boxes[5], { x: 170, y: 110, width: 50, height: 100 }); // offset + existing crop + rot 90
  // MediaBox unchanged (soft crop), rotation unchanged
  assert.deepEqual(info[4]!.mediaBox, { x: 100, y: 50, width: 400, height: 300 });
  assert.deepEqual(info.map((p) => p.rotation), [0, 90, 180, 270, 0, 90]);
  save('crop.pdf', out);
});

test('cropPages is relative to the current visible area and clipped to it', async () => {
  const src = await makeGeometry();
  const once = await cropPages(src, [1], { x: 10, y: 20, width: 100, height: 50 });
  const twice = await cropPages(once, [1], { x: 5, y: 5, width: 1000, height: 1000 });
  const p = (await getPageInfo(twice))[1]!;
  assert.deepEqual([p.width, p.height], [95, 45]);
  // rot 90, previous crop {20,10,50,100}: visual (5,5) -> user x=20+5, y=10+5
  assert.deepEqual(p.cropBox, { x: 25, y: 15, width: 45, height: 95 });
  await assert.rejects(cropPages(src, [0], { x: 500, y: 0, width: 10, height: 10 }), /does not overlap/);
});

test('cropPages hard: MediaBox follows', async () => {
  const src = await makeGeometry();
  const out = await cropPages(src, [3, 4], { x: 10, y: 20, width: 100, height: 50 }, { hard: true });
  const info = await getPageInfo(out);
  assert.deepEqual(info[3]!.mediaBox, info[3]!.cropBox);
  assert.deepEqual(info[4]!.mediaBox, { x: 110, y: 280, width: 100, height: 50 });
  assert.deepEqual(info[0]!.mediaBox, { x: 0, y: 0, width: 400, height: 200 }); // untouched page
  save('crop-hard.pdf', out);
});

test('cropPagesByMargins uses visual margins', async () => {
  const src = await makeGeometry();
  const m = { top: 10, right: 20, bottom: 30, left: 40 };
  const out = await cropPagesByMargins(src, [0, 1, 5], m);
  const info = await getPageInfo(out);
  assert.deepEqual([info[0]!.width, info[0]!.height], [340, 160]);
  assert.deepEqual(info[0]!.cropBox, { x: 40, y: 30, width: 340, height: 160 });
  // rot 90 page: visual 200x400; visual top margin = user left (x), visual left = user bottom (y)
  assert.deepEqual([info[1]!.width, info[1]!.height], [140, 360]);
  assert.deepEqual(info[1]!.cropBox, { x: 10, y: 40, width: 360, height: 140 });
  // page 5: visual 200x300 (crop 300x200 rotated)
  assert.deepEqual([info[5]!.width, info[5]!.height], [140, 260]);
  assert.deepEqual(info[5]!.cropBox, { x: 160, y: 140, width: 260, height: 140 });
  await assert.rejects(cropPagesByMargins(src, [0], { top: 100, right: 0, bottom: 100, left: 0 }), RangeError);
  await assert.rejects(cropPagesByMargins(src, [0], { top: -1, right: 0, bottom: 0, left: 0 }), RangeError);
  save('crop-margins.pdf', out);
});
