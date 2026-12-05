/**
 * Object on the glass (ID card / passport scans): outline detection as a
 * rotated rectangle and the upright extraction, on synthetic full-glass
 * rasters (216 × 297 mm at 100 dpi, the analysis resolution of a 300 dpi
 * scan). Errors are reported with t.diagnostic.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convexHull, detectObject, extractGray, extractionPlan, minAreaRect, minChannelGray, normalizeRect, rectCorners, type ObjectDetection } from '../../src/renderer/src/scan/scanObject.ts';
import { Glass, angleError, type ObjectSpec } from './synthetic-glass.ts';

const DPI = 100;

function errors(d: ObjectDetection, s: ObjectSpec) {
  const sizeErr = Math.min(
    Math.max(Math.abs(d.mm.width - s.widthMm), Math.abs(d.mm.height - s.heightMm)),
    Math.max(Math.abs(d.mm.width - s.heightMm), Math.abs(d.mm.height - s.widthMm)),
  );
  return { centreErr: Math.hypot(d.mm.cx - s.cxMm, d.mm.cy - s.cyMm), sizeErr, angleErr: angleError(d.rect.angle, s.angle) };
}

const fmt = (e: { centreErr: number; sizeErr: number; angleErr: number }): string =>
  `centre ${e.centreErr.toFixed(2)} mm, size ${e.sizeErr.toFixed(2)} mm, angle ${e.angleErr.toFixed(2)}°`;

/** Do all corners of the true object lie inside the detected rectangle (with `tol` mm)? */
function covers(d: ObjectDetection, s: ObjectSpec, tol = 0): boolean {
  const truth = rectCorners({ cx: s.cxMm, cy: s.cyMm, width: s.widthMm, height: s.heightMm, angle: s.angle });
  const a = (d.rect.angle * Math.PI) / 180;
  return truth.every(([x, y]) => {
    const dx = x - d.mm.cx;
    const dy = y - d.mm.cy;
    const u = Math.cos(a) * dx + Math.sin(a) * dy;
    const v = -Math.sin(a) * dx + Math.cos(a) * dy;
    return Math.abs(u) <= d.mm.width / 2 + tol && Math.abs(v) <= d.mm.height / 2 + tol;
  });
}

function scan(spec: ObjectSpec, opts: { lid?: number; noise?: number; specks?: number; frame?: boolean } = {}) {
  const g = new Glass(DPI, opts.lid ?? 255);
  if (opts.frame) g.frame(1.2, 80);
  g.object(spec);
  if (opts.specks) g.specks(opts.specks);
  return detectObject(g.toGray(opts.noise ?? 2), DPI);
}

test('geometry helpers: hull, minimum-area rectangle, normalisation', () => {
  const pts: [number, number][] = [];
  const a = (-20 * Math.PI) / 180;
  for (let i = 0; i <= 50; i++)
    for (const [u, v] of [
      [(i / 50) * 86 - 43, -27],
      [(i / 50) * 86 - 43, 27],
      [-43, (i / 50) * 54 - 27],
      [43, (i / 50) * 54 - 27],
    ] as const)
      pts.push([500 + u * Math.cos(a) - v * Math.sin(a), 500 + u * Math.sin(a) + v * Math.cos(a)]);
  assert.equal(convexHull(pts).length >= 4, true);
  const r = minAreaRect(pts)!;
  assert.ok(Math.abs(r.width - 86) < 1e-6 && Math.abs(r.height - 54) < 1e-6 && Math.abs(r.angle + 20) < 1e-6);
  assert.deepEqual(normalizeRect({ cx: 0, cy: 0, width: 10, height: 5, angle: 60 }), { cx: 0, cy: 0, width: 5, height: 10, angle: -30 });
  assert.deepEqual(normalizeRect({ cx: 0, cy: 0, width: 10, height: 5, angle: 135 }), { cx: 0, cy: 0, width: 10, height: 5, angle: -45 });
});

test('dark card at many angles and positions: outline within 1 mm / 0.5°', (t) => {
  const angles = [0, 7, 30, 45, 90, 135, -20, -44, 62, 179];
  const spots = [
    [120, 170],
    [65, 65],
    [150, 235],
  ];
  let worst = { centreErr: 0, sizeErr: 0, angleErr: 0 };
  for (const angle of angles)
    for (const [cx, cy] of spots) {
      const spec = { cxMm: cx!, cyMm: cy!, widthMm: 85.6, heightMm: 54, angle, level: 90 };
      const d = scan(spec);
      const e = errors(d, spec);
      assert.equal(d.method, 'outline', `${angle}° at ${cx},${cy}`);
      assert.equal(d.reliable, true, `${angle}° at ${cx},${cy}: confidence ${d.confidence}`);
      assert.ok(e.centreErr < 1 && e.sizeErr < 1 && e.angleErr < 0.5, `${angle}° at ${cx},${cy}: ${fmt(e)}`);
      worst = { centreErr: Math.max(worst.centreErr, e.centreErr), sizeErr: Math.max(worst.sizeErr, e.sizeErr), angleErr: Math.max(worst.angleErr, e.angleErr) };
    }
  t.diagnostic(`dark card, ${angles.length * spots.length} placements, worst: ${fmt(worst)}`);
});

test('grey noisy lid, dust specks, edge shadow and a scanner frame line', (t) => {
  for (const angle of [25, -12, 80]) {
    const spec = { cxMm: 110, cyMm: 160, widthMm: 85.6, heightMm: 54, angle, level: 110, shadowMm: 0.6, shadowLevel: 150 };
    const d = scan(spec, { lid: 200, noise: 5, specks: 80, frame: true });
    const e = errors(d, spec);
    t.diagnostic(`shadow/specks/frame ${angle}°: ${fmt(e)}, confidence ${d.confidence}, side contrast ${d.sideContrast.join('/')}`);
    assert.equal(d.reliable, true);
    // The shadow belongs to the outline on two sides: up to ~1 mm larger.
    assert.ok(e.centreErr < 1 && e.sizeErr < 1.5 && e.angleErr < 0.5, fmt(e));
  }
});

test('tinted light card (pink-like): the darkest channel separates it far better than luminance', (t) => {
  // Pink on a white lid: R 250, G 190, B 205 → luminance ≈ 211, darkest channel 190.
  const spec = { cxMm: 100, cyMm: 120, widthMm: 93, heightMm: 65, angle: -8, level: 0, content: false };
  const lum = new Glass(DPI);
  lum.object({ ...spec, level: 211 });
  const min = new Glass(DPI);
  min.object({ ...spec, level: 190 });
  const dl = detectObject(lum.toGray(1), DPI);
  const dm = detectObject(min.toGray(1), DPI);
  t.diagnostic(`luminance: ${fmt(errors(dl, spec))}, contrast ${dl.sideContrast.join('/')}; darkest channel: ${fmt(errors(dm, spec))}, contrast ${dm.sideContrast.join('/')}`);
  assert.ok(dm.reliable && errors(dm, spec).sizeErr < 1);
  assert.ok(Math.min(...dm.sideContrast) > Math.min(...dl.sideContrast));
  // minChannelGray picks the darkest of R, G, B.
  const rgba = { width: 2, height: 1, data: Uint8Array.from([250, 190, 205, 255, 10, 200, 30, 255]) };
  assert.deepEqual(Array.from(minChannelGray(rgba).data), [190, 10]);
});

test('card touching the glass edge is found but not trusted', (t) => {
  const spec = { cxMm: 40, cyMm: 30, widthMm: 85.6, heightMm: 54, angle: 12, level: 120 };
  const d = scan(spec);
  t.diagnostic(`edge: touchesEdge ${d.touchesEdge}, reliable ${d.reliable}, confidence ${d.confidence}, size ${d.mm.width.toFixed(1)} × ${d.mm.height.toFixed(1)} mm (visible part)`);
  assert.equal(d.touchesEdge, true);
  assert.equal(d.reliable, false);
  assert.equal(d.empty, false);
});

test('white card whose edge is only a faint shadow: flagged, safe margin', (t) => {
  // White lid (clipped 255), card 252, shadow line 0.3 mm on the right and bottom.
  const white = { cxMm: 120, cyMm: 170, widthMm: 85.6, heightMm: 54, angle: 15, level: 252, shadowMm: 0.3, shadowLevel: 225 };
  const d1 = scan(white, { noise: 0 });
  t.diagnostic(`white on white: ${d1.method}, reliable ${d1.reliable}, confidence ${d1.confidence}, ${fmt(errors(d1, white))}, covers card: ${covers(d1, white)}`);
  assert.equal(d1.reliable, false);
  assert.equal(covers(d1, white), true, 'the margin keeps the whole card');
  // Grey lid and an off-white card: only print and the shadow differ from the lid.
  const grey = { ...white, level: 236, shadowLevel: 205 };
  const d2 = scan(grey, { lid: 230, noise: 3 });
  t.diagnostic(`off-white on grey lid: ${d2.method}, reliable ${d2.reliable}, confidence ${d2.confidence}, ${fmt(errors(d2, grey))}, covers card: ${covers(d2, grey)}, within 2 mm: ${covers(d2, grey, 2)}`);
  assert.equal(d2.reliable, false);
});

test('empty glass: nothing found, whole frame, flagged', () => {
  const g = new Glass(DPI);
  g.specks(30);
  const d = detectObject(g.toGray(2), DPI);
  assert.equal(d.empty, true);
  assert.equal(d.method, 'none');
  assert.equal(d.reliable, false);
  assert.ok(Math.abs(d.mm.width - 216) < 1 && Math.abs(d.mm.height - 297) < 1);
});

test('open passport spread, landscape and portrait on the glass', (t) => {
  for (const [angle, cx, cy] of [
    [4, 110, 150],
    [93, 108, 148],
    [-8, 105, 160],
  ] as const) {
    const spec = { cxMm: cx, cyMm: cy, widthMm: 176, heightMm: 125, angle, level: 200, gutter: true };
    const d = scan(spec);
    const e = errors(d, spec);
    t.diagnostic(`passport ${angle}°: ${fmt(e)}, confidence ${d.confidence}`);
    assert.equal(d.reliable, true);
    assert.ok(e.centreErr < 1 && e.sizeErr < 1.5 && e.angleErr < 0.5, fmt(e));
  }
});

test('upright extraction: size at the scan resolution, the card fills the copy', (t) => {
  const spec = { cxMm: 100, cyMm: 140, widthMm: 85.6, heightMm: 54, angle: 30, level: 80, content: false, cornerMm: 0.5 };
  const g = new Glass(DPI);
  g.object(spec);
  const gray = g.toGray(2);
  // Detection on a half-size copy, extraction from the full raster.
  const half = { width: Math.ceil(gray.width / 2), height: Math.ceil(gray.height / 2), data: new Uint8Array(Math.ceil(gray.width / 2) * Math.ceil(gray.height / 2)) };
  for (let y = 0; y < half.height; y++)
    for (let x = 0; x < half.width; x++) half.data[y * half.width + x] = gray.data[Math.min(gray.height - 1, 2 * y) * gray.width + Math.min(gray.width - 1, 2 * x)]!;
  const d = detectObject(half, DPI / 2);
  const plan = extractionPlan(d, half, gray);
  const out = extractGray(gray, plan);
  const wMm = (out.width / DPI) * 25.4;
  const hMm = (out.height / DPI) * 25.4;
  t.diagnostic(`extracted ${out.width} × ${out.height} px = ${wMm.toFixed(1)} × ${hMm.toFixed(1)} mm (truth 85.6 × 54), angle ${plan.angle.toFixed(2)}°`);
  assert.ok(Math.abs(wMm - 85.6) < 2 && Math.abs(hMm - 54) < 2);
  // 1.5 mm inside the border the copy is all card.
  const inset = Math.round(1.5 * (DPI / 25.4));
  let lid = 0;
  for (let y = inset; y < out.height - inset; y++)
    for (const x of [inset, out.width - 1 - inset]) if (out.data[y * out.width + x]! > 160) lid++;
  for (let x = inset; x < out.width - inset; x++)
    for (const y of [inset, out.height - 1 - inset]) if (out.data[y * out.width + x]! > 160) lid++;
  assert.equal(lid, 0, 'no lid inside the crop');
});

// ---- Empty glass with scanner artefacts (modelled on a real empty-glass preview; synthetic only) ----

/** Empty glass as an office MFP returns it: a dark reference strip along the top fifth of the left border, a speck, a hair, faint smudges. */
function dirtyGlass(dpi: number, lid = 255): Glass {
  const g = new Glass(dpi, lid);
  g.leftStrip(0, 125, 0.7, 15);
  g.specks(1, 3, 40);
  g.hair(135, 95, 148, 128, 0.15, 150);
  g.smudge(150, 112, 6, 4);
  g.smudge(40, 262, 5, 10);
  g.smudge(180, 40, 4, 3);
  return g;
}

for (const dpi of [75, 100]) {
  test(`empty glass with a frame strip, a speck, a hair and faint smudges: nothing found (${dpi} dpi)`, (t) => {
    const d = detectObject(dirtyGlass(dpi).toGray(0.7), dpi);
    t.diagnostic(`${d.method}, empty ${d.empty}, ink ${d.inkMm2} mm², size ${d.mm.width.toFixed(1)} × ${d.mm.height.toFixed(1)} mm`);
    assert.equal(d.empty, true);
    assert.equal(d.method, 'none');
  });

  test(`frame artefacts next to a card do not change its outline (${dpi} dpi)`, (t) => {
    const cases: [string, ObjectSpec][] = [
      ['card in the middle', { cxMm: 125, cyMm: 200, widthMm: 94, heightMm: 67, angle: -20, level: 120, shadowMm: 0.4, shadowLevel: 170 }],
      // 2 mm clear of the strip (and of the border): the strip must not be grouped with it.
      ['card beside the strip', { cxMm: 2.7 + 85.6 / 2 + 2, cyMm: 60, widthMm: 85.6, heightMm: 54, angle: 0, level: 110, cornerMm: 1 }],
    ];
    for (const [name, spec] of cases) {
      const clean = new Glass(dpi);
      clean.object(spec);
      const dirty = dirtyGlass(dpi);
      dirty.object(spec);
      const a = detectObject(clean.toGray(0.7), dpi);
      const b = detectObject(dirty.toGray(0.7), dpi);
      const dw = Math.abs(a.mm.width - b.mm.width);
      const dh = Math.abs(a.mm.height - b.mm.height);
      t.diagnostic(`${name}: clean ${a.mm.width.toFixed(2)} × ${a.mm.height.toFixed(2)}, with artefacts ${b.mm.width.toFixed(2)} × ${b.mm.height.toFixed(2)} mm, reliable ${b.reliable}, edge ${b.touchesEdge}`);
      assert.equal(b.method, 'outline', name);
      assert.equal(b.reliable, a.reliable, name);
      assert.equal(b.touchesEdge, false, name);
      assert.ok(dw < 0.3 && dh < 0.3 && Math.hypot(a.mm.cx - b.mm.cx, a.mm.cy - b.mm.cy) < 0.3, name);
      assert.ok(errors(b, spec).sizeErr < 1.5, name);
    }
  });

  test(`a card in the same corner, touching the strip and the border, is still found and flagged (${dpi} dpi)`, (t) => {
    const spec = { cxMm: 85.6 / 2 - 1, cyMm: 54 / 2 + 15, widthMm: 85.6, heightMm: 54, angle: 0, level: 110 };
    const g = dirtyGlass(dpi);
    g.object(spec);
    const d = detectObject(g.toGray(0.7), dpi);
    const plain = new Glass(dpi);
    plain.object(spec);
    const p = detectObject(plain.toGray(0.7), dpi);
    t.diagnostic(`corner card: ${d.method}, edge ${d.touchesEdge}, reliable ${d.reliable}, ${d.mm.width.toFixed(1)} × ${d.mm.height.toFixed(1)} mm; same card on clean glass ${p.mm.width.toFixed(1)} × ${p.mm.height.toFixed(1)} mm (visible part)`);
    assert.equal(d.empty, false);
    assert.equal(d.touchesEdge, true);
    assert.equal(d.reliable, false);
    // The strip it touches does not become part of its outline: the same rectangle as on clean glass.
    assert.ok(Math.abs(d.mm.width - p.mm.width) < 0.3 && Math.abs(d.mm.height - p.mm.height) < 0.3 && Math.hypot(d.mm.cx - p.mm.cx, d.mm.cy - p.mm.cy) < 0.3);
    assert.ok(d.mm.height > 50 && d.mm.height < 58 && d.mm.width > 75, 'the card, not the strip');
  });
}
