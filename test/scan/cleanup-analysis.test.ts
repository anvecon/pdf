/**
 * Scan cleanup analysis on synthetic rasters: blank pages, skew, content
 * bounds, and the per-page plan. Measured values are printed as diagnostics.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyseGray,
  detectBlank,
  estimateSkew,
  findContentBounds,
  planPageCleanup,
  rotateGray,
  rgbaToGray,
  downscaleGray,
  type BlankSensitivity,
} from '../../src/renderer/src/scan/scanImage.ts';
import { a4, rng, textPage, type Sheet } from './synthetic-page.ts';

const LEVELS: BlankSensitivity[] = ['low', 'normal', 'high'];
const DPI = 100;

function blankRow(name: string, sheet: Sheet, noise = 3): Record<BlankSensitivity, ReturnType<typeof detectBlank>> {
  const a = analyseGray(sheet.toGray(noise), DPI);
  const out = {} as Record<BlankSensitivity, ReturnType<typeof detectBlank>>;
  for (const l of LEVELS) out[l] = detectBlank(a, l);
  return Object.assign(out, { name });
}

const fmt = (name: string, r: Record<BlankSensitivity, ReturnType<typeof detectBlank>>): string =>
  `${name.padEnd(34)} ` + LEVELS.map((l) => `${l}: ${r[l].blank ? 'blank' : 'ink  '} score ${r[l].score.toFixed(2).padStart(7)}`).join(' | ');

const blankCases: [string, () => Sheet, number][] = [
  ['clean paper', () => a4(), 3],
  ['grey paper (200)', () => a4(DPI, 200), 3],
  ['uneven lighting (−40 across)', () => {
    const s = a4();
    s.gradient(40);
    return s;
  }, 3],
  ['noise + specks + edge shadow + holes', () => {
    const s = a4();
    s.specks(60);
    s.punchHoles();
    s.edgeShadow();
    return s;
  }, 5],
  ['show-through (contrast 25)', () => {
    const s = a4();
    s.text({ xMm: 25, yMm: 30, widthMm: 160, lines: 46, level: 235 - 25, mirrored: true });
    return s;
  }, 4],
  ['show-through (35) + specks + shadow', () => {
    const s = a4();
    s.text({ xMm: 25, yMm: 30, widthMm: 160, lines: 46, level: 235 - 35, mirrored: true });
    s.specks(40, 8);
    s.edgeShadow();
    return s;
  }, 4],
];

const inkCases: [string, () => Sheet, number][] = [
  ['one short line (12 chars)', () => {
    const s = a4();
    s.text({ xMm: 30, yMm: 40, widthMm: 150, lines: 1, chars: 12 });
    return s;
  }, 3],
  ['one short line + show-through + dust', () => {
    const s = a4();
    s.text({ xMm: 25, yMm: 30, widthMm: 160, lines: 46, level: 235 - 30, mirrored: true });
    s.text({ xMm: 30, yMm: 260, widthMm: 150, lines: 1, chars: 12, seed: 4 });
    s.specks(60);
    s.edgeShadow();
    return s;
  }, 4],
  ['small stamp (20 mm ring)', () => {
    const s = a4();
    s.disc(150, 250, 10, 90, 9.2);
    return s;
  }, 3],
  ['full text page', () => textPage(), 3],
  ['photo', () => {
    const s = a4();
    s.photo(20, 20, 170, 200);
    return s;
  }, 3],
];

test('blank pages: paper tone, lighting, noise, dust, edge shadows, punch holes, show-through → blank at every sensitivity', (t) => {
  for (const [name, make, noise] of blankCases) {
    const r = blankRow(name, make(), noise);
    t.diagnostic(fmt(name, r));
    for (const l of LEVELS) assert.ok(r[l].blank, `${name} @${l}: score ${r[l].score}`);
  }
});

test('pages with a little content are not blank at any sensitivity', (t) => {
  for (const [name, make, noise] of inkCases) {
    const r = blankRow(name, make(), noise);
    t.diagnostic(fmt(name, r));
    for (const l of LEVELS) assert.ok(!r[l].blank, `${name} @${l}: score ${r[l].score}`);
  }
});

test('sensitivity orders the score: a four-character word is ink at low and normal', (t) => {
  const s = a4();
  s.text({ xMm: 90, yMm: 140, widthMm: 50, lines: 1, chars: 4 });
  const r = blankRow('word', s);
  t.diagnostic(fmt('four-character word', r));
  assert.ok(!r.low.blank && !r.normal.blank);
  assert.ok(r.low.score > r.normal.score && r.normal.score > r.high.score);
});

test('blank detection at scan resolution (300 dpi raster, downscaled inside)', (t) => {
  const blank = a4(300);
  blank.specks(60);
  blank.edgeShadow();
  const line = a4(300);
  line.text({ xMm: 30, yMm: 40, widthMm: 150, lines: 1, chars: 12 });
  const rb = detectBlank(analyseGray(blank.toGray(5), 300), 'normal');
  const rl = detectBlank(analyseGray(line.toGray(5), 300), 'normal');
  t.diagnostic(`300 dpi: dusty blank score ${rb.score.toFixed(2)}, one line score ${rl.score.toFixed(2)}`);
  assert.ok(rb.blank);
  assert.ok(!rl.blank);
});

const SKEW_ANGLES = [-8, -5, -2.5, -1, -0.5, 0.5, 1.5, 3, 5, 8];

test('skew of a text page within ±0.3° for angles in ±8°', (t) => {
  for (const deg of SKEW_ANGLES) {
    const s = textPage(DPI, 9);
    s.specks(30);
    s.rotate(deg);
    s.edgeShadow();
    const r = estimateSkew(analyseGray(s.toGray(4), DPI));
    t.diagnostic(`true ${String(deg).padStart(5)}°  estimated ${r.angle.toFixed(2).padStart(6)}°  confidence ${r.confidence.toFixed(2)}  correct ${r.correct}`);
    assert.ok(Math.abs(r.angle - deg) <= 0.3, `${deg}: ${r.angle}`);
    assert.ok(r.correct, `${deg}: should correct`);
  }
});

test('no correction for a straight page, a tiny skew, a photo and random marks', (t) => {
  const straight = estimateSkew(analyseGray(textPage(DPI, 9).toGray(4), DPI));
  const tinySheet = textPage(DPI, 9);
  tinySheet.rotate(0.1);
  const tiny = estimateSkew(analyseGray(tinySheet.toGray(4), DPI));
  const photoSheet = a4();
  photoSheet.photo(20, 20, 170, 200);
  photoSheet.rotate(4);
  const photo = estimateSkew(analyseGray(photoSheet.toGray(4), DPI));
  const marks = a4();
  const r = rng(5);
  for (let i = 0; i < 400; i++) marks.disc(20 + r() * 170, 20 + r() * 257, 0.5 + r() * 1.5, 40 + r() * 100);
  const random = estimateSkew(analyseGray(marks.toGray(4), DPI));
  for (const [name, res] of [['straight', straight], ['0.1°', tiny], ['photo (rotated 4°)', photo], ['random marks', random]] as const) {
    t.diagnostic(`${name.padEnd(20)} estimated ${res.angle.toFixed(2)}°  confidence ${res.confidence.toFixed(2)}  correct ${res.correct}`);
    assert.equal(res.correct, false, name);
  }
  assert.ok(Math.abs(straight.angle) < 0.2);
});

test('content bounds: small original on the lid, with margin; specks and edge shadows ignored', (t) => {
  const s = a4();
  s.specks(80);
  s.edgeShadow();
  s.text({ xMm: 70, yMm: 100, widthMm: 60, lines: 8 }); // ≈ 60 × 37 mm
  const a = analyseGray(s.toGray(4), DPI);
  const px = DPI / 25.4;
  const b = findContentBounds(a, 3);
  t.diagnostic(`content ${JSON.stringify(b.content)}  box ${JSON.stringify(b.box)}  crop ${b.crop}`);
  assert.ok(b.content && b.box && b.crop);
  assert.ok(Math.abs(b.content.x - 70 * px) <= 2 && Math.abs(b.content.y - 100 * px) <= 2);
  assert.ok(b.content.width <= 61 * px && b.content.width >= 55 * px);
  assert.ok(Math.abs(b.box.x - (b.content.x - 3 * px)) <= 1.5 && Math.abs(b.box.y - (b.content.y - 3 * px)) <= 1.5);
  assert.ok(Math.abs(b.box.width - (b.content.width + 6 * px)) <= 2);
});

test('content bounds: full page → no crop; blank page → nothing, never an empty crop', () => {
  const full = findContentBounds(analyseGray(textPage().toGray(3), DPI));
  assert.ok(full.content && !full.crop);
  const blank = a4();
  blank.specks(50);
  blank.edgeShadow();
  const none = findContentBounds(analyseGray(blank.toGray(4), DPI));
  assert.deepEqual(none, { content: null, box: null, crop: false });
  // A single dot of content still gives a usable (minimum 10 mm) crop.
  const dot = a4();
  dot.disc(100, 100, 1, 30);
  const one = findContentBounds(analyseGray(dot.toGray(3), DPI), 0);
  assert.ok(one.box && one.box.width >= 10 * (DPI / 25.4) - 1 && one.box.height >= 10 * (DPI / 25.4) - 1);
});

test('plan: deskew + crop of a rotated receipt; frame keeps the page size; corrected raster is straight', (t) => {
  const s = a4(DPI, 240);
  s.text({ xMm: 70, yMm: 60, widthMm: 70, lines: 30 });
  s.rotate(4);
  const gray = s.toGray(3);
  const full = { width: gray.width * 3, height: gray.height * 3, dpi: 300 }; // as if the raster were a 300 dpi page's downscale
  const plan = planPageCleanup(gray, full, { skipBlank: 'normal', deskew: true, cropToContent: true });
  t.diagnostic(`rotation ${plan.rotation}  frame ${JSON.stringify(plan.frame)}  crop ${JSON.stringify(plan.crop)}  fill ${plan.fill}`);
  assert.ok(plan.changed && plan.blank && !plan.blank.blank);
  assert.ok(Math.abs(plan.rotation + 4) <= 0.3);
  assert.deepEqual(plan.frame, { width: full.width, height: full.height });
  assert.ok(plan.crop);
  // The receipt is ≈ 70 × 147 mm; at 300 dpi plus margins.
  const mm = 300 / 25.4;
  assert.ok(plan.crop.width > 70 * mm && plan.crop.width < 82 * mm, `w ${plan.crop.width / mm} mm`);
  assert.ok(plan.crop.height > 145 * mm && plan.crop.height < 160 * mm, `h ${plan.crop.height / mm} mm`);
  const straight = rotateGray(gray, plan.rotation, gray.width, gray.height, plan.fill);
  const again = estimateSkew(analyseGray(straight, DPI));
  t.diagnostic(`after correction: ${again.angle}° (correct ${again.correct})`);
  assert.ok(Math.abs(again.angle) <= 0.2 && !again.correct);
});

test('plan: content up to the margins grows the frame instead of clipping it', () => {
  const s = a4();
  s.text({ xMm: 4, yMm: 8, widthMm: 202, lines: 56 });
  s.rotate(6);
  const gray = s.toGray(3);
  const plan = planPageCleanup(gray, { width: gray.width, height: gray.height, dpi: DPI }, { skipBlank: 'off', deskew: true, cropToContent: false });
  assert.ok(plan.rotation !== 0);
  assert.ok(plan.frame.width > gray.width || plan.frame.height > gray.height, JSON.stringify(plan.frame));
});

test('plan: a blank page stops early; a clean straight page is unchanged', () => {
  const blank = planPageCleanup(a4().toGray(3), { width: 827, height: 1169, dpi: DPI }, { skipBlank: 'normal', deskew: true, cropToContent: true });
  assert.ok(blank.blank?.blank && !blank.changed && blank.skew === null);
  const page = textPage().toGray(3);
  const plain = planPageCleanup(page, { width: page.width, height: page.height, dpi: DPI }, { skipBlank: 'normal', deskew: true, cropToContent: true });
  assert.equal(plain.changed, false);
  assert.equal(plain.rotation, 0);
  assert.equal(plain.crop, null);
});

test('raster helpers: RGBA → grey, box downscale', () => {
  const g = rgbaToGray({ width: 2, height: 1, data: new Uint8ClampedArray([255, 255, 255, 255, 255, 0, 0, 255]) });
  assert.deepEqual([...g.data], [255, 77]);
  const d = downscaleGray({ width: 3, height: 3, data: new Uint8Array([0, 100, 50, 100, 0, 50, 10, 10, 10]) }, 2);
  assert.deepEqual([d.width, d.height, ...d.data], [2, 2, 50, 50, 10, 10]);
});

test('timing: analysis of an A4 300 dpi raster', (t) => {
  const s = textPage(300, 2);
  s.rotate(2);
  const gray = s.toGray(4);
  const runs: number[] = [];
  let angle = 0;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    const a = analyseGray(gray, 300);
    detectBlank(a, 'normal');
    angle = estimateSkew(a).angle;
    findContentBounds(a);
    runs.push(performance.now() - t0);
  }
  const t0 = performance.now();
  planPageCleanup(gray, { width: gray.width, height: gray.height, dpi: 300 }, { skipBlank: 'normal', deskew: true, cropToContent: true });
  const planMs = performance.now() - t0;
  t.diagnostic(`A4 300 dpi ${gray.width}×${gray.height}: analyse+blank+skew+bounds ${runs.map((r) => r.toFixed(0)).join(' / ')} ms; full plan (deskew + crop on rotated copy) ${planMs.toFixed(0)} ms; skew ${angle}°`);
  assert.ok(Math.abs(angle - 2) <= 0.3);
});
