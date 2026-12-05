/**
 * Markup annotations: geometry on rotated / cropped pages (checked with pdf.js
 * as an independent engine: getAnnotations and the rendered operator list),
 * appearance streams, list/update/delete round trip, foreign annotations and
 * the print composer.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFStream, PDFHexString, PDFRef } from 'pdf-lib';
import { getDocument, OPS, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  addArrow,
  addEllipse,
  addHighlight,
  addInk,
  addLine,
  addRectangle,
  deleteAnnotation,
  listAnnotations,
  updateAnnotation,
  type AnnotationInfo,
  type Quad,
} from '../../src/core/pdf-edit/annotations.ts';
import type { Point, Rect } from '../../src/core/pdf-edit/coords.ts';
import { composePrintPdf, PAPER_SIZES } from '../../src/core/print/index.ts';
import { makeGeometry, save } from './fixtures.ts';

const STANDARD_FONTS = join(dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'standard_fonts') + '/';
const open = (bytes: Uint8Array) => getDocument({ data: bytes.slice(), useSystemFonts: false, standardFontDataUrl: STANDARD_FONTS }).promise;
const close = (a: number, b: number, eps = 1e-2) => Math.abs(a - b) <= eps;

function rectClose(a: Rect, b: Rect, eps = 1e-2): boolean {
  return close(a.x, b.x, eps) && close(a.y, b.y, eps) && close(a.width, b.width, eps) && close(a.height, b.height, eps);
}
function bbox(pts: Point[]): Rect {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}
function inside(inner: Rect, outer: Rect, eps = 1e-2): boolean {
  return inner.x >= outer.x - eps && inner.y >= outer.y - eps && inner.x + inner.width <= outer.x + outer.width + eps && inner.y + inner.height <= outer.y + outer.height + eps;
}
type Viewport = { convertToViewportPoint(x: number, y: number): number[] };
/** Visual rect of a user-space [x1 y1 x2 y2] rect (pdf.js 6 has no convertToViewportRectangle). */
function vpRect(vp: Viewport, r: number[]): Rect {
  const a = vp.convertToViewportPoint(r[0]!, r[1]!);
  const b = vp.convertToViewportPoint(r[2]!, r[3]!);
  return bbox([{ x: a[0]!, y: a[1]! }, { x: b[0]!, y: b[1]! }]);
}
const fmt = (r: Rect) => `${r.x.toFixed(2)},${r.y.toFixed(2)} ${r.width.toFixed(2)}x${r.height.toFixed(2)}`;

// Visual inputs, inside the smallest visible page of makeGeometry (page 5: 200x150 visual).
const RECT: Rect = { x: 20, y: 15, width: 60, height: 30 };
const ELLIPSE: Rect = { x: 100, y: 15, width: 50, height: 40 };
const HIGHLIGHT: Rect = { x: 10, y: 70, width: 90, height: 12 };
const FROM: Point = { x: 20, y: 120 };
const TO: Point = { x: 90, y: 95 };
const LINE_FROM: Point = { x: 110, y: 130 };
const LINE_TO: Point = { x: 180, y: 130 };
const INK: Point[][] = [
  [
    { x: 120, y: 70 },
    { x: 140, y: 90 },
    { x: 160, y: 75 },
  ],
  [{ x: 170, y: 100 }],
];
const WIDTH = 3;

async function annotateAll(src: Uint8Array, pages: number[]): Promise<Uint8Array> {
  let b = src;
  for (const i of pages) {
    b = await addRectangle(b, i, RECT, { color: '#0000ff', width: WIDTH, fill: '#0000ff', id: `rect-${i}` });
    b = await addEllipse(b, i, ELLIPSE, { color: '#00a000', width: WIDTH, id: `ell-${i}` });
    b = await addHighlight(b, i, HIGHLIGHT, { id: `hl-${i}` });
    b = await addArrow(b, i, FROM, TO, { width: WIDTH, id: `arr-${i}` });
    b = await addLine(b, i, LINE_FROM, LINE_TO, { color: '#000000', width: WIDTH, id: `line-${i}` });
    b = await addInk(b, i, INK, { width: WIDTH, id: `ink-${i}` });
  }
  return b;
}

const ALL_PAGES = [0, 1, 2, 3, 4, 5];
let cached: Promise<Uint8Array> | null = null;
const annotated = () => (cached ??= makeGeometry().then((src) => annotateAll(src, ALL_PAGES)));

/** Annotation segments of a rendered operator list: rect + bbox of every path, in the annotation's form space mapped by its transform. */
interface Segment {
  id: string;
  rect: number[];
  paths: Point[][]; // corners of each path's minMax, in page user space
}
async function renderedAnnotations(page: Awaited<ReturnType<Awaited<ReturnType<typeof open>>['getPage']>>): Promise<Segment[]> {
  const ol = await page.getOperatorList();
  const out: Segment[] = [];
  let cur: Segment | null = null;
  let transform: number[] = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [];
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i];
    const args = ol.argsArray[i] as unknown[];
    if (fn === OPS.beginAnnotation) {
      transform = (args[2] as number[]) ?? [1, 0, 0, 1, 0, 0];
      // pdf.js composes [transform] with the appearance /Matrix (args[3]).
      transform = Util.transform(transform, args[3] as number[]) as number[];
      cur = { id: String(args[0]), rect: Array.from(args[1] as number[]), paths: [] };
      out.push(cur);
    } else if (fn === OPS.endAnnotation) {
      cur = null;
    } else if (cur && fn === OPS.save) {
      stack.push(transform);
    } else if (cur && fn === OPS.restore) {
      transform = stack.pop() ?? transform;
    } else if (cur && fn === OPS.transform) {
      transform = Util.transform(transform, args as number[]) as number[];
    } else if (cur && fn === OPS.constructPath) {
      const mm = args[2] as number[] | null;
      if (!mm) continue;
      const corners = [
        [mm[0]!, mm[1]!],
        [mm[2]!, mm[1]!],
        [mm[0]!, mm[3]!],
        [mm[2]!, mm[3]!],
      ].map(([x, y]) => {
        const p = [x!, y!];
        Util.applyTransform(p, transform);
        return { x: p[0]!, y: p[1]! };
      });
      cur.paths.push(corners);
    }
  }
  return out;
}

test('annotations: list returns the visual geometry on rotated, offset and cropped pages', async () => {
  const bytes = await annotated();
  save('annotations.pdf', bytes);
  for (const i of ALL_PAGES) {
    const list = await listAnnotations(bytes, i);
    assert.deepEqual(
      list.map((a) => [a.id, a.kind, a.subtype, a.ours]),
      [
        [`rect-${i}`, 'rectangle', 'Square', true],
        [`ell-${i}`, 'ellipse', 'Circle', true],
        [`hl-${i}`, 'highlight', 'Highlight', true],
        [`arr-${i}`, 'arrow', 'Line', true],
        [`line-${i}`, 'line', 'Line', true],
        [`ink-${i}`, 'ink', 'Ink', true],
      ],
      `page ${i}`,
    );
    const [rect, ell, hl, arr, line, ink] = list as [AnnotationInfo, AnnotationInfo, AnnotationInfo, AnnotationInfo, AnnotationInfo, AnnotationInfo];
    assert.ok(rectClose(rect.bounds, RECT), `page ${i} rect bounds ${fmt(rect.bounds)}`);
    assert.ok(rectClose(rect.rect, { x: RECT.x - WIDTH / 2, y: RECT.y - WIDTH / 2, width: RECT.width + WIDTH, height: RECT.height + WIDTH }), `page ${i} rect /Rect ${fmt(rect.rect)}`);
    assert.ok(rectClose(ell.bounds, ELLIPSE), `page ${i} ellipse ${fmt(ell.bounds)}`);
    assert.ok(rectClose(hl.bounds, HIGHLIGHT) && rectClose(hl.rect, HIGHLIGHT), `page ${i} highlight ${fmt(hl.rect)}`);
    // Quad order survives: top-left, top-right, bottom-left, bottom-right (visual).
    const q = (hl.geometry as { quads: Quad[] }).quads[0]!;
    const want = [
      [HIGHLIGHT.x, HIGHLIGHT.y],
      [HIGHLIGHT.x + HIGHLIGHT.width, HIGHLIGHT.y],
      [HIGHLIGHT.x, HIGHLIGHT.y + HIGHLIGHT.height],
      [HIGHLIGHT.x + HIGHLIGHT.width, HIGHLIGHT.y + HIGHLIGHT.height],
    ];
    q.forEach((p, k) => assert.ok(close(p.x, want[k]![0]!) && close(p.y, want[k]![1]!), `page ${i} quad ${k}: ${p.x},${p.y}`));
    const ag = arr.geometry as { from: Point; to: Point };
    assert.ok(close(ag.from.x, FROM.x) && close(ag.from.y, FROM.y) && close(ag.to.x, TO.x) && close(ag.to.y, TO.y), `page ${i} arrow ${JSON.stringify(ag)}`);
    assert.ok(inside(bbox([FROM, TO]), arr.rect) && arr.rect.width > bbox([FROM, TO]).width, `page ${i} arrow rect includes head`);
    const lg = line.geometry as { from: Point; to: Point };
    assert.ok(close(lg.from.x, LINE_FROM.x) && close(lg.to.y, LINE_TO.y), `page ${i} line`);
    const ig = ink.geometry as { paths: Point[][] };
    assert.equal(ig.paths.length, 2);
    assert.ok(close(ig.paths[0]![1]!.x, 140) && close(ig.paths[0]![1]!.y, 90), `page ${i} ink`);
    assert.equal(rect.style.color, '#0000ff');
    assert.equal(rect.style.fill, '#0000ff');
    assert.equal(rect.style.fillOpacity, 0.25);
    assert.equal(rect.style.width, WIDTH);
    assert.equal(hl.style.color, '#ffff00');
    assert.equal(hl.style.opacity, 0.5);
    assert.equal(arr.style.arrowHead, 'open');
    assert.equal(rect.author, 'ANVECON PDF');
  }
});

test('annotations: pdf.js sees them where we put them (getAnnotations)', async () => {
  const doc = await open(await annotated());
  for (const i of ALL_PAGES) {
    const page = await doc.getPage(i + 1);
    const vp = page.getViewport({ scale: 1 });
    const anns = await page.getAnnotations();
    assert.deepEqual(
      anns.map((a: { subtype: string }) => a.subtype),
      ['Square', 'Circle', 'Highlight', 'Line', 'Line', 'Ink'],
    );
    const list = await listAnnotations(await annotated(), i);
    anns.forEach((a: { id: string; rect: number[]; subtype: string; hasAppearance?: boolean }, k: number) => {
      assert.equal(list[k]!.ref, a.id, `page ${i}: ref matches the pdf.js id`);
      const got = vpRect(vp, a.rect);
      assert.ok(rectClose(got, list[k]!.rect), `page ${i} ${a.subtype}: pdf.js ${fmt(got)} vs ${fmt(list[k]!.rect)}`);
    });
    const line = anns[4] as { lineCoordinates: number[] };
    const lc = line.lineCoordinates;
    const lp = [vp.convertToViewportPoint(lc[0]!, lc[1]!), vp.convertToViewportPoint(lc[2]!, lc[3]!)].map((p: number[]) => ({ x: p[0]!, y: p[1]! }));
    assert.ok(rectClose(bbox(lp), bbox([LINE_FROM, LINE_TO])), `page ${i} line coords ${JSON.stringify(lp)}`);
    const ink = anns[5] as { inkLists: { length: number }[] };
    assert.equal(ink.inkLists.length, 2);
  }
});

test('annotations: rendered appearance lands on the visual geometry (pdf.js operator list)', async () => {
  const doc = await open(await annotated());
  for (const i of ALL_PAGES) {
    const page = await doc.getPage(i + 1);
    const vp = page.getViewport({ scale: 1 });
    const segs = await renderedAnnotations(page);
    assert.equal(segs.length, 6, `page ${i}: ${segs.length} annotations rendered`);
    const toVisual = (pts: Point[]): Rect => bbox(pts.map((p) => {
      const v = vp.convertToViewportPoint(p.x, p.y) as number[];
      return { x: v[0]!, y: v[1]! };
    }));
    const [rect, ell, hl, arr, line, ink] = segs as [Segment, Segment, Segment, Segment, Segment, Segment];
    // Rectangle: fill path + stroke path, both exactly the shape rect.
    assert.equal(rect.paths.length, 2);
    for (const p of rect.paths) assert.ok(rectClose(toVisual(p), RECT), `page ${i} rect path ${fmt(toVisual(p))}`);
    assert.ok(rectClose(toVisual(ell.paths[0]!), ELLIPSE), `page ${i} ellipse path ${fmt(toVisual(ell.paths[0]!))}`);
    assert.ok(rectClose(toVisual(hl.paths[0]!), HIGHLIGHT), `page ${i} highlight path ${fmt(toVisual(hl.paths[0]!))}`);
    // Arrow: shaft from FROM to TO, head wings around TO.
    assert.ok(rectClose(toVisual(arr.paths[0]!), bbox([FROM, TO])), `page ${i} arrow shaft ${fmt(toVisual(arr.paths[0]!))}`);
    const head = toVisual(arr.paths[1]!);
    assert.ok(inside(bbox([TO]), head) && head.width > 0, `page ${i} arrow head ${fmt(head)} around tip`);
    assert.ok(rectClose(toVisual(line.paths[0]!), bbox([LINE_FROM, LINE_TO])), `page ${i} line`);
    assert.ok(rectClose(toVisual(ink.paths[0]!), bbox(INK[0]!)), `page ${i} ink stroke`);
    // Everything stays inside the annotation's own /Rect.
    for (const s of segs) {
      const rr = vpRect(vp, s.rect);
      for (const p of s.paths) assert.ok(inside(toVisual(p), rr), `page ${i} path outside its /Rect`);
    }
  }
});

test('annotations: appearance streams, Print flag and metadata are written', async () => {
  const doc = await PDFDocument.load(await annotated());
  const ctx = doc.context;
  const annots = ctx.lookup(doc.getPage(1).node.get(PDFName.of('Annots'))) as PDFArray;
  assert.equal(annots.size(), 6);
  for (let k = 0; k < annots.size(); k++) {
    const a = ctx.lookup(annots.get(k)) as PDFDict;
    const ap = ctx.lookup(a.get(PDFName.of('AP'))) as PDFDict;
    const n = ctx.lookup(ap.get(PDFName.of('N')));
    assert.ok(n instanceof PDFStream, 'AP /N is a stream');
    assert.equal((ctx.lookup(n.dict.get(PDFName.of('Subtype'))) as PDFName).decodeText(), 'Form');
    assert.equal((a.get(PDFName.of('F')) as PDFNumber).asNumber() & 4, 4, 'Print flag');
    for (const key of ['NM', 'T', 'M', 'CreationDate', 'Rect', 'C', 'P']) assert.ok(a.has(PDFName.of(key)), `has /${key}`);
    assert.ok(!a.has(PDFName.of('CA')), 'opacity is baked into /AP, not /CA');
  }
  const hl = ctx.lookup(annots.get(2)) as PDFDict;
  const hlAp = ctx.lookup((ctx.lookup(hl.get(PDFName.of('AP'))) as PDFDict).get(PDFName.of('N'))) as PDFStream;
  const gs = ctx.lookup((ctx.lookup((ctx.lookup(hlAp.dict.get(PDFName.of('Resources'))) as PDFDict).get(PDFName.of('ExtGState'))) as PDFDict).get(PDFName.of('GS'))) as PDFDict;
  assert.equal((gs.get(PDFName.of('BM')) as PDFName).decodeText(), 'Multiply');
  assert.equal((gs.get(PDFName.of('ca')) as PDFNumber).asNumber(), 0.5);
  const line = ctx.lookup(annots.get(3)) as PDFDict;
  assert.equal(String(line.get(PDFName.of('LE'))), '[ /None /OpenArrow ]');
});

test('annotations: update moves, resizes and restyles; delete removes; input untouched', async () => {
  const src = await annotated();
  const copy = src.slice();
  const page = 1; // /Rotate 90

  // Move + resize the rectangle by its bounds.
  const target = { x: 30, y: 40, width: 80, height: 20 };
  let b = await updateAnnotation(src, page, `rect-${page}`, { bounds: target, style: { color: '#ff0000', fill: null, width: 1 } });
  let list = await listAnnotations(b, page);
  const r = list.find((a) => a.id === `rect-${page}`)!;
  assert.ok(rectClose(r.bounds, target), `moved rect ${fmt(r.bounds)}`);
  assert.equal(r.style.color, '#ff0000');
  assert.equal(r.style.fill, null);
  assert.equal(r.style.width, 1);
  assert.equal(r.author, 'ANVECON PDF');

  // Arrow: closed head, moved by 10 / 5.
  const a0 = list.find((a) => a.id === `arr-${page}`)!;
  b = await updateAnnotation(b, page, a0.id, { bounds: { ...a0.bounds, x: a0.bounds.x + 10, y: a0.bounds.y + 5 }, style: { arrowHead: 'closed' } });
  list = await listAnnotations(b, page);
  const a1 = list.find((a) => a.id === `arr-${page}`)!;
  const g1 = a1.geometry as { from: Point; to: Point };
  assert.ok(close(g1.from.x, FROM.x + 10) && close(g1.from.y, FROM.y + 5) && close(g1.to.x, TO.x + 10) && close(g1.to.y, TO.y + 5), `moved arrow ${JSON.stringify(g1)}`);
  assert.equal(a1.style.arrowHead, 'closed');
  assert.equal(a1.kind, 'arrow');

  // Horizontal line (zero height bounds) can still move vertically.
  const l0 = list.find((a) => a.id === `line-${page}`)!;
  b = await updateAnnotation(b, page, l0.id, { bounds: { ...l0.bounds, y: l0.bounds.y - 20 } });
  const l1 = (await listAnnotations(b, page)).find((a) => a.id === l0.id)!;
  assert.ok(close((l1.geometry as { from: Point }).from.y, LINE_FROM.y - 20));

  // Comment text with Cyrillic / Turkish survives.
  b = await updateAnnotation(b, page, `hl-${page}`, { contents: 'Проверка ğüş', style: { color: '#00ff00' } });
  const h = (await listAnnotations(b, page)).find((a) => a.id === `hl-${page}`)!;
  assert.equal(h.contents, 'Проверка ğüş');
  assert.equal(h.style.color, '#00ff00');
  assert.equal(h.style.opacity, 0.5);

  // pdf.js still renders the edited rectangle at its new place.
  const pdf = await open(b);
  const pg = await pdf.getPage(page + 1);
  const vp = pg.getViewport({ scale: 1 });
  const segs = await renderedAnnotations(pg);
  const p = segs[0]!.paths.at(-1)!.map((q) => {
    const v = vp.convertToViewportPoint(q.x, q.y) as number[];
    return { x: v[0]!, y: v[1]! };
  });
  assert.equal(segs[0]!.paths.length, 1, 'no fill path after fill: null');
  assert.ok(rectClose(bbox(p), target), `rendered moved rect ${fmt(bbox(p))}`);

  // Delete.
  b = await deleteAnnotation(b, page, `ink-${page}`);
  list = await listAnnotations(b, page);
  assert.deepEqual(list.map((a) => a.id), [`rect-${page}`, `ell-${page}`, `hl-${page}`, `arr-${page}`, `line-${page}`]);
  await assert.rejects(deleteAnnotation(b, page, 'nope'), RangeError);
  // Other pages untouched.
  assert.equal((await listAnnotations(b, 0)).length, 6);

  assert.deepEqual(src, copy, 'input bytes not mutated');
});

test('annotations: foreign annotations are listed; supported ones are editable, others only deletable', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 300]);
  const ctx = doc.context;
  // A Square from another tool: no /AP, no /RD, /Border width, /CA, /IC.
  const sq = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [50, 50, 150, 100], C: [1, 0, 0], IC: [0, 0, 1], CA: 0.6, Border: [0, 0, 4] }));
  const free = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'FreeText', Rect: [10, 200, 100, 230], DA: '/Helv 12 Tf 0 g' }));
  const popup = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [200, 200, 290, 290], Parent: free }));
  (ctx.lookup(free) as PDFDict).set(PDFName.of('Popup'), popup);
  (ctx.lookup(free) as PDFDict).set(PDFName.of('T'), PDFHexString.fromText('Someone'));
  page.node.set(PDFName.of('Annots'), ctx.obj([sq, free, popup]));
  const src = await doc.save();

  const list = await listAnnotations(src, 0);
  assert.equal(list.length, 2, 'popup skipped');
  const [s, f] = list as [AnnotationInfo, AnnotationInfo];
  assert.equal(s.id, `ref:${sq.objectNumber}-0`);
  assert.equal(s.kind, 'rectangle');
  assert.equal(s.ours, false);
  // Without /RD the border sits inside /Rect: geometry inset by half the width.
  assert.ok(rectClose(s.bounds, { x: 52, y: 202, width: 96, height: 46 }), fmt(s.bounds));
  assert.equal(s.style.width, 4);
  assert.equal(s.style.opacity, 0.6);
  assert.equal(s.style.fill, '#0000ff');
  assert.equal(s.style.fillOpacity, 1);
  assert.equal(f.kind, null);
  assert.equal(f.author, 'Someone');
  await assert.rejects(updateAnnotation(src, 0, f.id, { style: { color: '#000000' } }), /cannot be edited/);

  // Editing the foreign square bakes /CA into a fresh appearance and keeps it in place.
  const b = await updateAnnotation(src, 0, s.id, { style: { color: '#00ff00' } });
  const s2 = (await listAnnotations(b, 0))[0]!;
  assert.equal(s2.id, s.id, 'id stable across edits');
  assert.ok(rectClose(s2.bounds, s.bounds));
  assert.equal(s2.style.opacity, 0.6);
  const d2 = await PDFDocument.load(b);
  const annots2 = d2.context.lookup(d2.getPage(0).node.get(PDFName.of('Annots'))) as PDFArray;
  const a2 = d2.context.lookup(annots2.get(0)) as PDFDict;
  assert.ok(!a2.has(PDFName.of('CA')) && a2.has(PDFName.of('AP')));

  // Deleting the FreeText also removes its popup.
  const c = await deleteAnnotation(src, 0, f.id);
  const d3 = await PDFDocument.load(c);
  const annots = d3.context.lookup(d3.getPage(0).node.get(PDFName.of('Annots'))) as PDFArray;
  assert.equal(annots.size(), 1);
  assert.equal(annots.get(0) instanceof PDFRef && (annots.get(0) as PDFRef).objectNumber, sq.objectNumber);
});

test('annotations: invalid input is rejected', async () => {
  const src = await makeGeometry();
  await assert.rejects(addRectangle(src, 0, { x: 0, y: 0, width: 0, height: 10 }), RangeError);
  await assert.rejects(addArrow(src, 0, { x: 5, y: 5 }, { x: 5, y: 5 }), RangeError);
  await assert.rejects(addHighlight(src, 0, []), RangeError);
  await assert.rejects(addInk(src, 0, [[]]), RangeError);
  await assert.rejects(addRectangle(src, 0, RECT, { color: 'red' }), RangeError);
  await assert.rejects(addRectangle(src, 0, RECT, { opacity: 2 }), RangeError);
  await assert.rejects(addRectangle(src, 9, RECT), RangeError);
});

test('annotations: text highlight from several selection rects', async () => {
  const rects: Rect[] = [
    { x: 10, y: 10, width: 100, height: 12 },
    { x: 10, y: 24, width: 60, height: 12 },
  ];
  const b = await addHighlight(await makeGeometry(), 2, rects, { color: '#00ff00', opacity: 0.4 });
  const [h] = await listAnnotations(b, 2);
  assert.equal((h!.geometry as { quads: Quad[] }).quads.length, 2);
  assert.ok(rectClose(h!.bounds, { x: 10, y: 10, width: 100, height: 26 }));
  assert.equal(h!.style.opacity, 0.4);
  assert.ok(h!.id.startsWith('anv-'));
});

test('annotations: the print composer draws them at the right spot on the sheet', async () => {
  const bytes = await annotated();
  const { bytes: out, sheets } = await composePrintPdf(bytes, { indices: ALL_PAGES, paper: PAPER_SIZES.A4, scaleMode: 'fit', orientation: 'auto' });
  save('annotations-print.pdf', out);
  const pdf = await open(out);
  for (const i of ALL_PAGES) {
    const plan = sheets[i]!;
    const page = await pdf.getPage(i + 1);
    const vp = page.getViewport({ scale: 1 });
    const ol = await page.getOperatorList();
    // Track the CTM; collect each form XObject's bbox in sheet user space.
    let ctm: number[] = [1, 0, 0, 1, 0, 0];
    const stack: number[][] = [];
    const forms: Rect[] = [];
    for (let k = 0; k < ol.fnArray.length; k++) {
      const fn = ol.fnArray[k];
      const args = ol.argsArray[k] as unknown[];
      if (fn === OPS.save) stack.push(ctm);
      else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
      else if (fn === OPS.transform) ctm = Util.transform(ctm, args as number[]) as number[];
      else if (fn === OPS.paintFormXObjectBegin) {
        stack.push(ctm);
        const m = (args[0] as number[] | null) ?? [1, 0, 0, 1, 0, 0];
        ctm = Util.transform(ctm, m) as number[];
        const bb = args[1] as number[];
        const pts = [
          [bb[0]!, bb[1]!],
          [bb[2]!, bb[3]!],
        ].map(([x, y]) => {
          const u = [x!, y!];
          Util.applyTransform(u, ctm);
          const v = vp.convertToViewportPoint(u[0]!, u[1]!) as number[];
          return { x: v[0]!, y: v[1]! };
        });
        forms.push(bbox(pts));
      } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    }
    const list = await listAnnotations(bytes, i);
    // First form = the page itself, then one per annotation in /Annots order.
    assert.equal(forms.length, 1 + list.length, `sheet ${i}: ${forms.length} forms`);
    list.forEach((a, k) => {
      const want = { x: plan.x + a.rect.x * plan.scale, y: plan.y + a.rect.y * plan.scale, width: a.rect.width * plan.scale, height: a.rect.height * plan.scale };
      assert.ok(rectClose(forms[k + 1]!, want, 0.05), `sheet ${i} ${a.kind}: ${fmt(forms[k + 1]!)} want ${fmt(want)}`);
    });
  }
});

test('annotations: the module stays free of fontkit (the renderer imports it directly)', () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'core', 'pdf-edit');
  for (const f of ['annotations.ts', 'annotations-appearance.ts', 'coords.ts', 'internal.ts']) {
    const src = readFileSync(join(dir, f), 'utf8');
    assert.ok(!/from '[^']*fontkit'|from '\.\/(text|index)'/.test(src), `${f} must not import fontkit, text.ts or index.ts`);
  }
});
