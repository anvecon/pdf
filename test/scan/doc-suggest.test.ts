/**
 * Document-type suggestion: size classes (orientation-free), what is
 * suggested against the current type, the first-item check of a Standard
 * glass job, and the whole chain on synthetic full-glass previews at the
 * preview resolution (75 dpi) and at a 300 dpi scan's analysis resolution.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectObject } from '../../src/renderer/src/scan/scanObject.ts';
import {
  classifyObject,
  docTypeOfKind,
  firstItemSuggestion,
  shouldCheckFirstItem,
  suggestDocType,
  type ClassifiableDetection,
  type ObjectKind,
} from '../../src/renderer/src/scan/scanSuggest.ts';
import { Glass, type ObjectSpec } from './synthetic-glass.ts';

/** A detection with the given size and flags (defaults: a reliable outline). */
function det(width: number, height: number, flags: Partial<ClassifiableDetection> = {}): ClassifiableDetection {
  return { method: 'outline', reliable: true, empty: false, touchesEdge: false, mm: { cx: 100, cy: 100, width, height }, ...flags };
}

test('classification table: sizes in both orientations', () => {
  const table: [string, number, number, ObjectKind][] = [
    ['ID-1 card', 85.6, 54, 'card'],
    ['laminated permit card', 94, 67, 'card'],
    ['card at the low end', 80, 50, 'card'],
    ['card at the high end', 105, 75, 'card'],
    ['ID-3 passport page', 125, 88, 'passportPage'],
    ['open passport spread', 176, 125, 'passportSpread'],
    ['A5 sheet', 210, 148, 'sheet'],
    ['A4 sheet', 297, 210, 'sheet'],
    ['Letter sheet', 279.4, 215.9, 'sheet'],
    ['tiny label', 58, 40, 'other'],
    ['square note', 110, 110, 'other'],
    ['between card and passport page', 110, 78, 'other'],
  ];
  for (const [name, a, b, kind] of table) {
    assert.equal(classifyObject(det(a, b)).kind, kind, `${name} ${a} × ${b}`);
    assert.equal(classifyObject(det(b, a)).kind, kind, `${name} ${b} × ${a} (turned)`);
  }
  const c = classifyObject(det(67.2, 93.8));
  assert.deepEqual(c, { kind: 'card', longMm: 94, shortMm: 67 });
});

test('classification: unreliable, edge, content fallback and empty glass', () => {
  assert.equal(classifyObject(det(94, 67, { reliable: false })).kind, 'unreliable');
  assert.equal(classifyObject(det(94, 67, { touchesEdge: true })).kind, 'unreliable');
  assert.equal(classifyObject(det(94, 67, { method: 'content', reliable: false })).kind, 'unreliable');
  assert.equal(classifyObject(det(125, 88, { reliable: false })).kind, 'unreliable');
  // A sheet is recognised from its size alone: lying in the corner it touches the edge, and paper on a white lid is rarely reliable.
  assert.equal(classifyObject(det(210, 297, { reliable: false, touchesEdge: true })).kind, 'sheet');
  assert.equal(classifyObject(det(180, 255, { method: 'content', reliable: false })).kind, 'sheet');
  assert.deepEqual(classifyObject(det(216, 297, { method: 'none', reliable: false, empty: true })), { kind: 'none', longMm: 0, shortMm: 0 });
});

test('suggestion against the current type', () => {
  const card = classifyObject(det(94, 67));
  const page = classifyObject(det(125, 88));
  const spread = classifyObject(det(125, 176));
  const sheet = classifyObject(det(210, 297, { reliable: false, touchesEdge: true }));
  const label = classifyObject(det(58, 40));
  const empty = classifyObject(det(216, 297, { method: 'none', empty: true, reliable: false }));
  const vague = classifyObject(det(94, 67, { reliable: false }));

  assert.deepEqual(suggestDocType(card, 'standard'), { kind: 'card', docType: 'idCard', longMm: 94, shortMm: 67 });
  assert.equal(suggestDocType(card, 'idCard'), null, 'already ID card: nothing');
  assert.equal(suggestDocType(card, 'passport')?.docType, 'idCard');
  assert.equal(suggestDocType(page, 'standard')?.docType, 'passport');
  assert.equal(suggestDocType(spread, 'idCard')?.docType, 'passport');
  assert.equal(suggestDocType(spread, 'passport'), null);
  assert.equal(suggestDocType(sheet, 'idCard')?.docType, 'standard');
  assert.equal(suggestDocType(sheet, 'passport')?.docType, 'standard');
  assert.equal(suggestDocType(sheet, 'standard'), null);
  for (const cls of [label, empty, vague]) for (const cur of ['standard', 'idCard', 'passport'] as const) assert.equal(suggestDocType(cls, cur), null, `${cls.kind} / ${cur}`);
  assert.equal(docTypeOfKind('other'), null);
});

test('first scanned item: only a Standard glass job without a fresh preview, only ID card / passport', () => {
  const ctx = { docType: 'standard', source: 'platen', pendingBefore: 0, hadFreshPreview: false } as const;
  const card = classifyObject(det(85.6, 54));
  assert.equal(shouldCheckFirstItem(ctx), true);
  assert.equal(firstItemSuggestion(ctx, card)?.docType, 'idCard');
  assert.equal(firstItemSuggestion(ctx, classifyObject(det(176, 125)))?.docType, 'passport');
  assert.equal(firstItemSuggestion(ctx, classifyObject(det(210, 297))), null, 'a sheet is what Standard is for');
  assert.equal(firstItemSuggestion({ ...ctx, source: 'adfSimplex' }, card), null, 'feeder');
  assert.equal(firstItemSuggestion({ ...ctx, pendingBefore: 1 }, card), null, 'not the first item');
  assert.equal(firstItemSuggestion({ ...ctx, hadFreshPreview: true }, card), null, 'the preview already offered it');
  assert.equal(firstItemSuggestion({ ...ctx, docType: 'idCard' }, card), null, 'not Standard');
});

type GlassOpts = { lid?: number; noise?: number; specks?: number; text?: [number, number, number, number] };

/** One synthetic full glass at `dpi` with the objects (and print) drawn on it. */
function glassScan(dpi: number, objects: ObjectSpec[], opts: GlassOpts = {}) {
  const g = new Glass(dpi, opts.lid ?? 255);
  for (const o of objects) g.object(o);
  if (opts.text) g.textLines(...opts.text);
  if (opts.specks) g.specks(opts.specks);
  return detectObject(g.toGray(opts.noise ?? 2), dpi);
}

const sheet = (cxMm: number, cyMm: number, widthMm: number, heightMm: number): ObjectSpec => ({ cxMm, cyMm, widthMm, heightMm, angle: 0, level: 245, cornerMm: 0.3, content: false });

const FRAMES: { name: string; objects: ObjectSpec[]; kind: ObjectKind; opts?: GlassOpts }[] = [
  { name: 'ID-1 card at 12°', objects: [{ cxMm: 90, cyMm: 110, widthMm: 85.6, heightMm: 54, angle: 12, level: 110, shadowMm: 0.4, shadowLevel: 170 }], kind: 'card', opts: { specks: 30 } },
  { name: 'laminated card 94 × 67 at -25°', objects: [{ cxMm: 120, cyMm: 180, widthMm: 94, heightMm: 67, angle: -25, level: 150 }], kind: 'card' },
  { name: 'laminated card upright (portrait)', objects: [{ cxMm: 100, cyMm: 150, widthMm: 94, heightMm: 67, angle: 90, level: 130 }], kind: 'card' },
  { name: 'ID-3 page at 5°', objects: [{ cxMm: 108, cyMm: 120, widthMm: 125, heightMm: 88, angle: 5, level: 190 }], kind: 'passportPage' },
  { name: 'passport spread landscape', objects: [{ cxMm: 108, cyMm: 110, widthMm: 176, heightMm: 125, angle: 3, level: 190, gutter: true }], kind: 'passportSpread' },
  { name: 'passport spread portrait', objects: [{ cxMm: 108, cyMm: 150, widthMm: 176, heightMm: 125, angle: 92, level: 190, gutter: true }], kind: 'passportSpread' },
  { name: 'A5 sheet on a grey lid', objects: [sheet(80, 112, 148, 210)], kind: 'sheet', opts: { lid: 200, text: [20, 25, 110, 170] } },
  { name: 'A4 sheet in the corner, grey lid', objects: [sheet(105, 148.5, 210, 297)], kind: 'sheet', opts: { lid: 200, text: [20, 20, 170, 250] } },
  // White paper on a white lid: only the print differs from the lid.
  { name: 'A4 printed page, white on white', objects: [], kind: 'sheet', opts: { text: [20, 20, 170, 250] } },
  { name: 'tiny label 58 × 40', objects: [{ cxMm: 100, cyMm: 100, widthMm: 58, heightMm: 40, angle: 8, level: 120, content: false }], kind: 'other' },
];

for (const dpi of [75, 100]) {
  test(`synthetic glass at ${dpi} dpi: detection and class`, (t) => {
    for (const f of FRAMES) {
      const d = glassScan(dpi, f.objects, f.opts);
      const c = classifyObject(d);
      t.diagnostic(`${f.name}: ${c.kind} ${c.longMm} × ${c.shortMm} mm (method ${d.method}, reliable ${d.reliable}, edge ${d.touchesEdge}, confidence ${d.confidence})`);
      assert.equal(c.kind, f.kind, f.name);
    }
    const empty = glassScan(dpi, [], { specks: 20 });
    assert.equal(classifyObject(empty).kind, 'none');
  });
}
