/**
 * Print-ready PDF: sheet sizes, page placement (checked with pdf.js as an
 * independent engine), annotations, encrypted input and a 200-page document.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { PDFDocument, PDFName, StandardFonts, degrees, rgb } from 'pdf-lib';
import { getDocument, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PAPER_SIZES, PrintEncryptedError, composePrintPdf } from '../../src/core/print/index.ts';
import { makeGeometry, makeNested, save } from '../core/fixtures.ts';

const STANDARD_FONTS = join(dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'standard_fonts') + '/';
const open = (bytes: Uint8Array) => getDocument({ data: bytes.slice(), useSystemFonts: false, standardFontDataUrl: STANDARD_FONTS }).promise;
const close = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) <= eps;
const A4 = PAPER_SIZES.A4;

type Doc = Awaited<ReturnType<typeof open>>;

/** Device-space transforms (y down, visual page origin) of the text items of a page. */
async function textTransforms(doc: Doc, pageNo: number): Promise<Map<string, number[]>> {
  const page = await doc.getPage(pageNo);
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const out = new Map<string, number[]>();
  for (const it of tc.items) {
    if ('str' in it && it.str.trim()) out.set(it.str, Util.transform(vp.transform, it.transform) as number[]);
  }
  return out;
}

test('compose: sheets have paper size, content lands where planned (pdf.js oracle)', async () => {
  const src = await makeGeometry(); // rotations 0/90/180/270, offset MediaBox, CropBox + rot90
  const indices = [0, 1, 2, 3, 4, 5];
  for (const scaleMode of ['fit', 'actual', 'shrink'] as const) {
    for (const orientation of ['auto', 'portrait', 'landscape'] as const) {
      const { bytes, sheets } = await composePrintPdf(src, { indices, paper: A4, scaleMode, orientation });
      const out = await open(bytes);
      const inp = await open(src);
      assert.equal(out.numPages, indices.length);
      for (let k = 0; k < indices.length; k++) {
        const plan = sheets[k]!;
        const vp = (await out.getPage(k + 1)).getViewport({ scale: 1 });
        const landscape = orientation === 'landscape' || (orientation === 'auto' && plan.landscape);
        assert.ok(close(vp.width, landscape ? A4.height : A4.width) && close(vp.height, landscape ? A4.width : A4.height), `${scaleMode}/${orientation} sheet ${k}: ${vp.width}x${vp.height}`);
        const srcText = await textTransforms(inp, indices[k]! + 1);
        const outText = await textTransforms(out, k + 1);
        assert.ok(srcText.size > 0);
        for (const [str, s] of srcText) {
          const o = outText.get(str);
          assert.ok(o, `${scaleMode}/${orientation} sheet ${k}: text "${str}" missing`);
          const expected = [s[0]! * plan.scale, s[1]! * plan.scale, s[2]! * plan.scale, s[3]! * plan.scale, plan.x + s[4]! * plan.scale, plan.y + s[5]! * plan.scale];
          for (let j = 0; j < 6; j++) assert.ok(close(o[j]!, expected[j]!, 1e-2), `${scaleMode}/${orientation} sheet ${k} "${str}": got ${o} expected ${expected}`);
        }
      }
    }
  }
});

test('compose: inherited attributes, repeats, subset order', async () => {
  const { bytes, sheets } = await composePrintPdf(await makeNested(), { indices: [3, 0, 3], paper: PAPER_SIZES.Letter, scaleMode: 'actual', orientation: 'auto' });
  assert.deepEqual(sheets.map((s) => s.source), [3, 0, 3]);
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 3);
  // Page 3 inherits MediaBox 500x600 and /Rotate 90 -> visual 600x500 -> landscape Letter.
  const [w, h] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()];
  assert.ok(close(w, 792) && close(h, 612), `${w}x${h}`);
  for (const p of doc.getPages()) assert.equal(p.getRotation().angle, 0);
});

test('compose: A4 at 100 % keeps exact physical size and an identity placement', async () => {
  const d = await PDFDocument.create();
  d.addPage([A4.width, A4.height]).drawRectangle({ x: 10, y: 10, width: 100, height: 100 });
  const { bytes, sheets } = await composePrintPdf(await d.save(), { indices: [0], paper: A4, scaleMode: 'actual', orientation: 'auto' });
  const out = await PDFDocument.load(bytes);
  const { width, height } = out.getPage(0).getSize();
  assert.ok(close((width / 72) * 25.4, 210, 1e-6) && close((height / 72) * 25.4, 297, 1e-6));
  assert.equal(sheets[0]!.scale, 1);
  assert.equal(out.catalog.get(PDFName.of('AcroForm')), undefined);
});

test('compose: printable annotation appearances are drawn, hidden / non-print ones are not', async () => {
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Helvetica);
  const page = d.addPage([A4.width, A4.height]);
  page.drawText('Invoice', { x: 50, y: 780, size: 20, font });
  const form = d.getForm();
  const printed = form.createTextField('printed');
  printed.setText('FILLED-VALUE');
  printed.addToPage(page, { x: 50, y: 600, width: 200, height: 24, font });
  const hidden = form.createTextField('hidden');
  hidden.setText('HIDDEN-VALUE');
  hidden.addToPage(page, { x: 50, y: 500, width: 200, height: 24, font });
  const noprint = form.createTextField('noprint');
  noprint.setText('NOPRINT-VALUE');
  noprint.addToPage(page, { x: 50, y: 400, width: 200, height: 24, font });
  form.updateFieldAppearances(font);
  // Widget flags: printed = Print (4), hidden = Print|Hidden, noprint = 0.
  printed.acroField.getWidgets()[0]!.dict.set(PDFName.of('F'), d.context.obj(4));
  hidden.acroField.getWidgets()[0]!.dict.set(PDFName.of('F'), d.context.obj(6));
  noprint.acroField.getWidgets()[0]!.dict.set(PDFName.of('F'), d.context.obj(0));
  page.setRotation(degrees(180));
  const src = await d.save();

  const { bytes } = await composePrintPdf(src, { indices: [0], paper: A4, scaleMode: 'fit', orientation: 'auto' });
  save('print-annotations.pdf', bytes);
  const out = await open(bytes);
  const text = await textTransforms(out, 1);
  assert.ok(text.has('FILLED-VALUE'), `got ${[...text.keys()]}`);
  assert.ok(!text.has('HIDDEN-VALUE') && !text.has('NOPRINT-VALUE'));
  // The field value appears where a viewer shows it on the rotated source page.
  const srcText = await (async () => {
    const s = await open(src);
    const pg = await s.getPage(1);
    const anns = await pg.getAnnotations();
    return { anns, vp: pg.getViewport({ scale: 1 }) };
  })();
  const widget = srcText.anns.find((a: { fieldName?: string }) => a.fieldName === 'printed') as { rect: number[] };
  const a = srcText.vp.convertToViewportPoint(widget.rect[0]!, widget.rect[1]!) as [number, number];
  const b = srcText.vp.convertToViewportPoint(widget.rect[2]!, widget.rect[3]!) as [number, number];
  const box = { x1: Math.min(a[0], b[0]), x2: Math.max(a[0], b[0]), y1: Math.min(a[1], b[1]), y2: Math.max(a[1], b[1]) };
  const filled = text.get('FILLED-VALUE')!;
  // Rotated 180: the text runs right-to-left (as on screen) and starts inside the widget's visual box.
  assert.ok(filled[0]! < 0, 'text must be rotated with the page');
  assert.ok(filled[4]! >= box.x1 && filled[4]! <= box.x2, `x ${filled[4]} vs ${JSON.stringify(box)}`);
  assert.ok(filled[5]! >= box.y1 && filled[5]! <= box.y2, `y ${filled[5]} vs ${JSON.stringify(box)}`);
  // No widgets/annotations remain on the sheet.
  assert.equal((await (await out.getPage(1)).getAnnotations()).length, 0);
});

test('compose: blank page (no /Contents) gives a blank sheet', async () => {
  const d = await PDFDocument.create();
  d.addPage([300, 300]);
  const p = d.addPage([300, 300]);
  p.drawCircle({ x: 150, y: 150, size: 50, color: rgb(1, 0, 0) });
  const { bytes } = await composePrintPdf(await d.save(), { indices: [0, 1], paper: A4, scaleMode: 'fit', orientation: 'auto' });
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 2);
});

test('compose: encrypted input raises PrintEncryptedError', async () => {
  const d = await PDFDocument.create();
  d.addPage();
  d.context.trailerInfo.Encrypt = d.context.obj({ Filter: 'Standard', V: 1, R: 2 });
  const enc = await d.save();
  await assert.rejects(composePrintPdf(enc, { indices: [0], paper: A4, scaleMode: 'fit', orientation: 'auto' }), PrintEncryptedError);
});

test('compose: 200 mixed pages, progress, abort', async () => {
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Helvetica);
  const sizes: [number, number][] = [[A4.width, A4.height], [A4.height, A4.width], [PAPER_SIZES.A3.width, PAPER_SIZES.A3.height], [612, 792]];
  for (let i = 0; i < 200; i++) {
    const [w, h] = sizes[i % sizes.length]!;
    const p = d.addPage([w, h]);
    for (let l = 0; l < 40; l++) p.drawText(`Page ${i + 1} line ${l} — drawing grid ${'#'.repeat(20)}`.replace('—', '-'), { x: 30, y: h - 40 - l * 14, size: 9, font });
    if (i % 7 === 3) p.setRotation(degrees(90));
  }
  const src = await d.save();
  let calls = 0;
  const t0 = performance.now();
  const { bytes, sheets } = await composePrintPdf(src, { indices: Array.from({ length: 200 }, (_, i) => i), paper: A4, scaleMode: 'fit', orientation: 'auto' }, { onProgress: () => void calls++ });
  const ms = performance.now() - t0;
  assert.equal(calls, 200);
  assert.equal(sheets.length, 200);
  const out = await PDFDocument.load(bytes);
  assert.equal(out.getPageCount(), 200);
  for (const [k, p] of out.getPages().entries()) {
    const { width, height } = p.getSize();
    const portrait = close(width, A4.width) && close(height, A4.height);
    const landscape = close(width, A4.height) && close(height, A4.width);
    assert.ok(sheets[k]!.landscape ? landscape : portrait, `sheet ${k}: ${width}x${height}`);
  }
  assert.ok(ms < 20000, `took ${ms} ms`);
  console.log(`200 pages composed in ${Math.round(ms)} ms, ${bytes.length} bytes (source ${src.length})`);

  const ac = new AbortController();
  await assert.rejects(
    composePrintPdf(src, { indices: Array.from({ length: 200 }, (_, i) => i), paper: A4, scaleMode: 'fit', orientation: 'auto' }, { signal: ac.signal, onProgress: (n) => { if (n === 10) ac.abort(); } }),
    { name: 'AbortError' },
  );
});
