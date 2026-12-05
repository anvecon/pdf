/**
 * Manual two-sided printing: sheet splitting, order, blank backs, copies and
 * rotation (pure plan), plus the composed fronts/backs PDFs checked with pdf.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { getDocument, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  MAX_MANUAL_DUPLEX_SHEETS,
  PAPER_SIZES,
  type ManualDuplexOptions,
  type PrintSlot,
  backsRotated,
  composeManualDuplex,
  manualDuplexSheetCount,
  planManualDuplex,
} from '../../src/core/print/index.ts';

const STANDARD_FONTS = join(dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'standard_fonts') + '/';
const open = (bytes: Uint8Array) => getDocument({ data: bytes.slice(), useSystemFonts: false, standardFontDataUrl: STANDARD_FONTS }).promise;
const OUT = process.env.DUPLEX_OUT ?? join(dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '.out', 'duplex');

const base: ManualDuplexOptions = { edge: 'long', copies: 1, collate: true, reverseBacks: false, rotateBacks: false };
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** Readable form: numbers as 1-based page numbers, blanks as "b<page>". */
const show = (slots: readonly PrintSlot[]) => slots.map((s) => (typeof s === 'number' ? String(s + 1) : `b${s.blankFor + 1}`)).join(' ');

test('manual duplex: even page count pairs 1/2, 3/4 and needs no blank', () => {
  const p = planManualDuplex(range(4), base);
  assert.equal(show(p.fronts), '1 3');
  assert.equal(show(p.backs), '2 4');
  assert.equal(p.sheetsPerCopy, 2);
  assert.equal(p.blankBack, false);
  assert.equal(p.rotateBacks, false);
});

test('manual duplex: odd page count gets a blank back on the last sheet', () => {
  const p = planManualDuplex(range(3), base);
  assert.equal(show(p.fronts), '1 3');
  assert.equal(show(p.backs), '2 b3');
  assert.equal(p.blankBack, true);
  assert.equal(p.fronts.length, p.backs.length);
  const p5 = planManualDuplex(range(5), base);
  assert.equal(show(p5.fronts), '1 3 5');
  assert.equal(show(p5.backs), '2 4 b5');
});

test('manual duplex: reverse order keeps pairs aligned (blank goes first)', () => {
  const p = planManualDuplex(range(3), { ...base, reverseBacks: true });
  assert.equal(show(p.fronts), '1 3');
  assert.equal(show(p.backs), 'b3 2');
  const p6 = planManualDuplex(range(6), { ...base, reverseBacks: true });
  assert.equal(show(p6.backs), '6 4 2');
  // Reversed back k pairs with front (n-1-k).
  for (let k = 0; k < p6.backs.length; k++) {
    const front = p6.fronts[p6.fronts.length - 1 - k] as number;
    assert.equal(p6.backs[k], front + 1);
  }
});

test('manual duplex: one page has no back pass; two pages one sheet', () => {
  const one = planManualDuplex([4], base);
  assert.equal(show(one.fronts), '5');
  assert.deepEqual(one.backs, []);
  assert.equal(one.blankBack, false);
  const oneCopies = planManualDuplex([0], { ...base, copies: 3 });
  assert.equal(show(oneCopies.fronts), '1 1 1');
  assert.deepEqual(oneCopies.backs, []);
  const two = planManualDuplex([0, 1], base);
  assert.equal(show(two.fronts), '1');
  assert.equal(show(two.backs), '2');
});

test('manual duplex: page order and repeats from the range are kept', () => {
  const p = planManualDuplex([6, 5, 4, 2, 2], base);
  assert.equal(show(p.fronts), '7 5 3');
  assert.equal(show(p.backs), '6 3 b3');
});

test('manual duplex: collated copies repeat whole padded copies', () => {
  const p = planManualDuplex(range(3), { ...base, copies: 2, collate: true });
  assert.equal(show(p.fronts), '1 3 1 3');
  assert.equal(show(p.backs), '2 b3 2 b3');
  const r = planManualDuplex(range(3), { ...base, copies: 2, collate: true, reverseBacks: true });
  assert.equal(show(r.backs), 'b3 2 b3 2');
  const e = planManualDuplex(range(4), { ...base, copies: 3 });
  assert.equal(show(e.fronts), '1 3 1 3 1 3');
  assert.equal(show(e.backs), '2 4 2 4 2 4');
});

test('manual duplex: uncollated copies repeat each sheet', () => {
  const p = planManualDuplex(range(3), { ...base, copies: 2, collate: false });
  assert.equal(show(p.fronts), '1 1 3 3');
  assert.equal(show(p.backs), '2 2 b3 b3');
  const r = planManualDuplex(range(4), { ...base, copies: 2, collate: false, reverseBacks: true });
  assert.equal(show(r.backs), '4 4 2 2');
});

test('manual duplex: every sheet front/back pair is consistent for all option combinations', () => {
  for (let n = 1; n <= 9; n++) {
    for (const copies of [1, 2, 3]) {
      for (const collate of [true, false]) {
        for (const reverseBacks of [false, true]) {
          const p = planManualDuplex(range(n), { ...base, copies, collate, reverseBacks });
          assert.equal(p.fronts.length, manualDuplexSheetCount(n, copies));
          if (n === 1) {
            assert.equal(p.backs.length, 0);
            continue;
          }
          assert.equal(p.backs.length, p.fronts.length);
          const backs = reverseBacks ? [...p.backs].reverse() : p.backs;
          for (let s = 0; s < p.fronts.length; s++) {
            const f = p.fronts[s] as number;
            const b = backs[s]!;
            assert.equal(f % 2, 0, `front ${f} must be an odd page`);
            if (typeof b === 'number') assert.equal(b, f + 1);
            else assert.equal(b.blankFor, f, 'blank back belongs to the last front');
          }
        }
      }
    }
  }
});

test('manual duplex: rotation = short edge XOR the rotate toggle', () => {
  assert.equal(backsRotated('long', false), false);
  assert.equal(backsRotated('short', false), true);
  assert.equal(backsRotated('long', true), true);
  assert.equal(backsRotated('short', true), false);
  assert.equal(planManualDuplex(range(2), { ...base, edge: 'short' }).rotateBacks, true);
  assert.equal(planManualDuplex(range(2), { ...base, edge: 'short', rotateBacks: true }).rotateBacks, false);
});

test('manual duplex: invalid input and the sheet cap', () => {
  assert.throws(() => planManualDuplex([], base), RangeError);
  assert.throws(() => planManualDuplex([0], { ...base, copies: 0 }), RangeError);
  assert.equal(manualDuplexSheetCount(3, 2), 4);
  assert.equal(manualDuplexSheetCount(4, 1), 2);
  const pages = range(200);
  const copies = Math.floor(MAX_MANUAL_DUPLEX_SHEETS / 100);
  assert.equal(planManualDuplex(pages, { ...base, copies }).fronts.length, MAX_MANUAL_DUPLEX_SHEETS);
  assert.throws(() => planManualDuplex(pages, { ...base, copies: copies + 1 }), RangeError);
});

// ---- Composed PDFs (pdf.js as an independent reader) ------------------------

/** n A4 pages with the text "PAGE <i+1>" near the top-left; page `landscape` (if any) is landscape. */
async function makePages(n: number, landscape = -1): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const A4 = PAPER_SIZES.A4;
  for (let i = 0; i < n; i++) {
    const [w, h] = i === landscape ? [A4.height, A4.width] : [A4.width, A4.height];
    doc.addPage([w, h]).drawText(`PAGE ${i + 1}`, { x: 40, y: h - 80, size: 24, font });
  }
  return doc.save();
}

interface SheetText {
  text: string;
  /** Text origin in device space (y down) as a fraction of the sheet. */
  fx: number;
  fy: number;
  /** Sign of the text's horizontal direction (1 upright, -1 turned 180°). */
  dir: number;
  width: number;
  height: number;
}

async function readSheets(bytes: Uint8Array): Promise<SheetText[]> {
  const doc = await open(bytes);
  const out: SheetText[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    assert.equal(page.rotate, 0, 'sheets carry no /Rotate');
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const items = tc.items.filter((it): it is Extract<typeof it, { str: string }> => 'str' in it && it.str.trim() !== '');
    if (items.length === 0) {
      out.push({ text: '', fx: 0, fy: 0, dir: 0, width: vp.width, height: vp.height });
      continue;
    }
    const m = Util.transform(vp.transform, items[0]!.transform) as number[];
    out.push({ text: items.map((i) => i.str).join(' '), fx: m[4]! / vp.width, fy: m[5]! / vp.height, dir: Math.sign(m[0]!), width: vp.width, height: vp.height });
  }
  await doc.cleanup();
  return out;
}

function saveOut(name: string, bytes: Uint8Array): void {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, name), bytes);
}

const layout = { paper: PAPER_SIZES.A4, scaleMode: 'fit', orientation: 'auto' } as const;

test('manual duplex PDFs: 3 pages, long edge: fronts 1 3, backs 2 + blank, upright', async () => {
  const src = await makePages(3);
  const r = await composeManualDuplex(src, { ...layout, indices: range(3) }, base);
  saveOut('3p-long-fronts.pdf', r.fronts.bytes);
  saveOut('3p-long-backs.pdf', r.backs!.bytes);
  const fronts = await readSheets(r.fronts.bytes);
  const backs = await readSheets(r.backs!.bytes);
  assert.deepEqual(fronts.map((s) => s.text), ['PAGE 1', 'PAGE 3']);
  assert.deepEqual(backs.map((s) => s.text), ['PAGE 2', '']);
  for (const s of [...fronts, backs[0]!]) {
    assert.equal(s.dir, 1);
    assert.ok(s.fx < 0.5 && s.fy < 0.5, `text near the top-left: ${s.fx},${s.fy}`);
  }
  // The blank back has the sheet size of its front.
  assert.ok(Math.abs(backs[1]!.width - fronts[1]!.width) < 0.01 && Math.abs(backs[1]!.height - fronts[1]!.height) < 0.01);
  assert.equal(r.backs!.sheets[1]!.blank, true);
});

test('manual duplex PDFs: short edge turns backs 180°, reverse order, landscape blank', async () => {
  const src = await makePages(3, 2); // page 3 landscape
  const r = await composeManualDuplex(src, { ...layout, indices: range(3) }, { ...base, edge: 'short', reverseBacks: true });
  saveOut('3p-short-reverse-fronts.pdf', r.fronts.bytes);
  saveOut('3p-short-reverse-backs.pdf', r.backs!.bytes);
  const fronts = await readSheets(r.fronts.bytes);
  const backs = await readSheets(r.backs!.bytes);
  assert.deepEqual(fronts.map((s) => s.text), ['PAGE 1', 'PAGE 3']);
  assert.ok(fronts[1]!.width > fronts[1]!.height, 'page 3 prints on a landscape sheet');
  assert.deepEqual(backs.map((s) => s.text), ['', 'PAGE 2']);
  assert.ok(backs[0]!.width > backs[0]!.height, 'blank back of page 3 is landscape too');
  const b2 = backs[1]!;
  assert.equal(b2.dir, -1, 'back turned 180°');
  assert.ok(b2.fx > 0.5 && b2.fy > 0.5, `turned text lands bottom-right: ${b2.fx},${b2.fy}`);
  assert.ok(r.backs!.sheets.every((s) => s.rotated));
  assert.ok(r.fronts.sheets.every((s) => !s.rotated));
});

test('manual duplex PDFs: rotate toggle on long edge, collated copies', async () => {
  const src = await makePages(4);
  const r = await composeManualDuplex(src, { ...layout, indices: range(4) }, { ...base, rotateBacks: true, copies: 2 });
  saveOut('4p-long-rotate-2copies-fronts.pdf', r.fronts.bytes);
  saveOut('4p-long-rotate-2copies-backs.pdf', r.backs!.bytes);
  const fronts = await readSheets(r.fronts.bytes);
  const backs = await readSheets(r.backs!.bytes);
  assert.deepEqual(fronts.map((s) => s.text), ['PAGE 1', 'PAGE 3', 'PAGE 1', 'PAGE 3']);
  assert.deepEqual(backs.map((s) => s.text), ['PAGE 2', 'PAGE 4', 'PAGE 2', 'PAGE 4']);
  assert.ok(fronts.every((s) => s.dir === 1));
  assert.ok(backs.every((s) => s.dir === -1));
});

test('manual duplex PDFs: a single page has no backs PDF; progress covers both passes', async () => {
  const src = await makePages(5);
  const one = await composeManualDuplex(src, { ...layout, indices: [2] }, base);
  assert.equal(one.backs, null);
  assert.deepEqual((await readSheets(one.fronts.bytes)).map((s) => s.text), ['PAGE 3']);
  const seen: string[] = [];
  await composeManualDuplex(src, { ...layout, indices: range(5) }, base, { onProgress: (d, t) => void seen.push(`${d}/${t}`) });
  assert.deepEqual(seen, ['1/6', '2/6', '3/6', '4/6', '5/6', '6/6']);
});
