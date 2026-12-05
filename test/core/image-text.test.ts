import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, concatTransformationMatrix } from 'pdf-lib';
import {
  type Rotation,
  addImage,
  addStamp,
  addText,
  cropPages,
  detectImageType,
  getImageSize,
  getPageInfo,
  stampRect,
} from '../../src/core/pdf-edit/index.ts';
import {
  makeGeometry,
  makePng,
  loadJpeg,
  loadFont,
  fontAscent,
  contentStreams,
  cmOps,
  apply,
  refUserToVisual,
  close,
  save,
} from './fixtures.ts';

/** Checks the first `cm` of the last content stream maps the image unit square onto `rect` (visual). */
async function assertImageAt(bytes: Uint8Array, pageIndex: number, rect: { x: number; y: number; width: number; height: number }): Promise<void> {
  const info = (await getPageInfo(bytes))[pageIndex]!;
  const streams = await contentStreams(bytes, pageIndex);
  const last = streams[streams.length - 1]!;
  assert.match(last, /Do/);
  const m = cmOps(last)[0]!;
  const rot = info.rotation as Rotation;
  const at = (ix: number, iy: number) => refUserToVisual(apply(m, { x: ix, y: iy }), info.cropBox, rot);
  const expect = (p: { x: number; y: number }, x: number, y: number, label: string): void =>
    assert.ok(close(p.x, x, 1e-3) && close(p.y, y, 1e-3), `page ${pageIndex} ${label}: got ${JSON.stringify(p)} want ${x},${y}`);
  expect(at(0, 0), rect.x, rect.y + rect.height, 'image bottom-left');
  expect(at(1, 0), rect.x + rect.width, rect.y + rect.height, 'image bottom-right');
  expect(at(0, 1), rect.x, rect.y, 'image top-left');
  expect(at(1, 1), rect.x + rect.width, rect.y, 'image top-right');
}

test('detectImageType / getImageSize', () => {
  const png = makePng(40, 20);
  assert.equal(detectImageType(png), 'png');
  assert.deepEqual(getImageSize(png), { width: 40, height: 20 });
  assert.equal(detectImageType(new Uint8Array([1, 2, 3, 4])), null);
  assert.throws(() => getImageSize(new Uint8Array([1, 2, 3])), /unsupported/);
});

test('addImage PNG lands upright at the visual rect on rotated / offset / cropped pages', async () => {
  let bytes = await makeGeometry();
  bytes = await cropPages(bytes, [2], { x: 30, y: 10, width: 300, height: 150 }); // existing crop + rot 180
  const png = makePng(40, 20);
  const rect = { x: 20, y: 30, width: 80, height: 40 };
  for (let i = 0; i < 6; i++) {
    bytes = await addImage(bytes, i, png, rect, { opacity: 0.5 });
    await assertImageAt(bytes, i, rect);
  }
  // opacity -> ExtGState with ca 0.5
  const doc = await PDFDocument.load(bytes);
  const text = Buffer.from(await doc.save({ useObjectStreams: false })).toString('latin1');
  assert.match(text, /\/ca 0\.5/);
  assert.match(text, /\/SMask/); // PNG alpha kept
  save('image-png.pdf', bytes);
});

test('addImage isolates from unbalanced CTM in existing content', async () => {
  const doc = await PDFDocument.create();
  const p = doc.addPage([300, 300]);
  p.pushOperators(concatTransformationMatrix(2, 0, 0, 2, 0, 0)); // no q/Q!
  const src = await doc.save();
  const out = await addImage(src, 0, makePng(10, 10), { x: 10, y: 10, width: 50, height: 50 });
  const streams = await contentStreams(out, 0);
  assert.equal(streams[0]!.trim(), 'q');
  assert.equal(streams[streams.length - 2]!.trim(), 'Q');
  await assertImageAt(out, 0, { x: 10, y: 10, width: 50, height: 50 });
});

test('addImage JPEG fixture + addStamp aspect ratio', async () => {
  const jpg = loadJpeg();
  assert.equal(detectImageType(jpg), 'jpeg');
  const size = getImageSize(jpg);
  const probe = await PDFDocument.create();
  const emb = await probe.embedJpg(jpg);
  assert.deepEqual(size, { width: emb.width, height: emb.height }, 'header parse matches pdf-lib');

  let bytes = await makeGeometry();
  const rect = stampRect(jpg, { x: 100, y: 100 }, 120);
  assert.ok(close(rect.width / rect.height, size.width / size.height));
  for (const i of [0, 1, 3]) {
    bytes = await addStamp(bytes, i, jpg, { center: { x: 100, y: 100 }, width: 120 });
    await assertImageAt(bytes, i, rect);
  }
  save('image-jpeg-stamp.pdf', bytes);
});

test('addText: Helvetica fallback rejects Turkish/Cyrillic with a clear error', async () => {
  const src = await makeGeometry();
  await assert.rejects(addText(src, 0, 'Çalışma şantiye', { x: 10, y: 10 }), /Helvetica cannot draw .*"ş".*Noto Sans/);
  await assert.rejects(addText(src, 0, 'Привет', { x: 10, y: 10 }), /Helvetica cannot draw/);
  const ok = await addText(src, 0, 'Hello Çü', { x: 10, y: 10, size: 14, color: '#c00' });
  save('text-helvetica.pdf', ok);
});

test('addText with TTF via fontkit: Cyrillic + Turkish, upright on rotated pages', async (t) => {
  const font = loadFont();
  if (!font) {
    t.skip('resources/fonts/NotoSans-Regular.ttf not found');
    return;
  }
  const ascent = await fontAscent(font, 12);
  let bytes = await makeGeometry();
  const text = 'İĞÜŞÖÇ ığüşöç — Акт приёмки №5\nвторая строка';
  for (let i = 0; i < 6; i++) {
    bytes = await addText(bytes, i, text, { x: 20, y: 40, size: 12, font, color: { r: 0, g: 0, b: 0.8 } });
    const streams = await contentStreams(bytes, i);
    const m = cmOps(streams[streams.length - 1]!)[0]!;
    const info = (await getPageInfo(bytes))[i]!;
    const rot = info.rotation as Rotation;
    const o = refUserToVisual(apply(m, { x: 0, y: 0 }), info.cropBox, rot);
    const px = refUserToVisual(apply(m, { x: 1, y: 0 }), info.cropBox, rot);
    const py = refUserToVisual(apply(m, { x: 0, y: 1 }), info.cropBox, rot);
    assert.ok(close(o.x, 20, 1e-3) && close(o.y, 40 + ascent, 1e-3), `baseline origin page ${i}: ${JSON.stringify(o)}`);
    assert.ok(close(px.x - o.x, 1, 1e-6) && close(px.y - o.y, 0, 1e-6), `x axis right, page ${i}`);
    assert.ok(close(py.x - o.x, 0, 1e-6) && close(py.y - o.y, -1, 1e-6), `y axis up, page ${i}`);
  }
  const raw = Buffer.from(await (await PDFDocument.load(bytes)).save({ useObjectStreams: false })).toString('latin1');
  assert.match(raw, /\/FontFile2/);
  assert.match(raw, /\/ToUnicode/);
  // non-subset embedding works too
  await addText(await makeGeometry(), 0, 'Тест ş', { x: 10, y: 10, font, subset: false });
  // missing glyph in custom font -> clear error
  await assert.rejects(addText(bytes, 0, '漢字', { x: 0, y: 0, font }), /no glyph for/);
  save('text-ttf.pdf', bytes);
});

test('addText validates options', async () => {
  const src = await makeGeometry();
  await assert.rejects(addText(src, 0, 'x', { x: 0, y: 0, size: 0 }), RangeError);
  await assert.rejects(addText(src, 0, 'x', { x: 0, y: 0, color: '#zzz' }), RangeError);
  await assert.rejects(addText(src, 9, 'x', { x: 0, y: 0 }), RangeError);
});
