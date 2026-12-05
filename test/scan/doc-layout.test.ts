/**
 * ID card / passport layout on A4 at real size, the dialog flow helpers,
 * the JFIF resolution helper and exact-A4 PDF pages.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  A4_MM,
  ID_CARD_GAP_MM,
  LAYOUT_TOP_MARGIN_MM,
  PASSPORT_GAP_MM,
  a4Raster,
  fitItem,
  layoutModeOf,
  layoutPages,
  pageDpi,
  placementPx,
  type LayoutItem,
} from '../../src/renderer/src/scan/scanLayout.ts';
import {
  docPrompt,
  docResolution,
  docResolutions,
  docScanChoice,
  itemLabel,
  itemWarning,
  layoutItemsOf,
  reducedPages,
  reviewAfterScan,
  turn,
  turnedSize,
  type DocItemInfo,
} from '../../src/renderer/src/scan/scanDocFlow.ts';
import { readJpegDpi, setJpegDpi } from '../../src/renderer/src/scan/jpegDpi.ts';
import { scannedPagesToPdf } from '../../src/renderer/src/scan/scanDocument.ts';
import { PAGE_JPEG } from './fake-escl.ts';

const mm = (px: number, dpi: number): number => (px / dpi) * 25.4;
const px = (mmv: number, dpi: number): number => Math.round((mmv / 25.4) * dpi);
/** A card of 85.6 × 54 mm at 300 dpi. */
const card = (dpi = 300): LayoutItem => ({ width: px(85.6, dpi), height: px(54, dpi), dpi });
const near = (a: number, b: number, tol = 1e-6): boolean => Math.abs(a - b) <= tol;

test('A4 raster: exact page size per axis', () => {
  for (const dpi of [150, 200, 300, 600]) {
    const r = a4Raster(dpi);
    assert.ok(near((r.width / r.dpiX) * 25.4, 210, 1e-9) && near((r.height / r.dpiY) * 25.4, 297, 1e-9));
    assert.ok(Math.abs(r.dpiX - dpi) / dpi < 0.001 && Math.abs(r.dpiY - dpi) / dpi < 0.001);
  }
  assert.deepEqual([a4Raster(300).width, a4Raster(300).height], [2480, 3508]);
});

test('ID card: front at the top margin, back below after the gap, centred horizontally, real size', () => {
  const items = [card(), card()];
  const [page] = layoutPages(items, 'idCard');
  assert.equal(page!.placements.length, 2);
  const [front, back] = page!.placements as [NonNullable<typeof page>['placements'][0], NonNullable<typeof page>['placements'][0]];
  for (const p of [front, back]) {
    assert.equal(p.scale, 1);
    assert.equal(p.turned, false);
    assert.ok(near(p.widthMm, mm(items[0]!.width, 300)) && near(p.heightMm, mm(items[0]!.height, 300)));
    assert.ok(near(p.xMm + p.widthMm / 2, A4_MM.width / 2));
  }
  assert.equal(front.item, 0);
  assert.equal(back.item, 1);
  assert.ok(near(back.yMm - (front.yMm + front.heightMm), ID_CARD_GAP_MM));
  assert.equal(LAYOUT_TOP_MARGIN_MM, 20);
  assert.ok(near(front.yMm, LAYOUT_TOP_MARGIN_MM), 'top-aligned, not centred vertically');
  assert.equal(page!.reduced, false);
});

test('ID card: several cards → one page each; an odd last side sits alone at the top margin', () => {
  const pages = layoutPages([card(), card(), card(), card(), card()], 'idCard');
  assert.equal(pages.length, 3);
  assert.deepEqual(pages.map((p) => p.placements.map((q) => q.item)), [[0, 1], [2, 3], [4]]);
  const alone = pages[2]!.placements[0]!;
  assert.ok(near(alone.yMm, LAYOUT_TOP_MARGIN_MM) && near(alone.xMm + alone.widthMm / 2, 105));
});

test('passport two per page: first at the top margin, second below after the gap; 3 items → 2 pages; one per page at the top', () => {
  const spread: LayoutItem = { width: px(176, 300), height: px(125, 300), dpi: 300 };
  const pages = layoutPages([spread, spread, spread], 'passportTwo');
  assert.equal(pages.length, 2);
  assert.deepEqual(pages.map((p) => p.placements.map((q) => q.item)), [[0, 1], [2]]);
  const [a, b] = pages[0]!.placements as [(typeof pages)[0]['placements'][0], (typeof pages)[0]['placements'][0]];
  assert.ok(near(a.yMm, LAYOUT_TOP_MARGIN_MM));
  assert.ok(near(b.yMm, a.yMm + a.heightMm + PASSPORT_GAP_MM));
  for (const p of [a, b]) assert.ok(p.scale === 1 && !p.turned && near(p.xMm + p.widthMm / 2, 105));
  // Two real-size spreads stay within the equal bottom margin.
  assert.ok(b.yMm + b.heightMm <= A4_MM.height - LAYOUT_TOP_MARGIN_MM + 1e-6);
  const lone = pages[1]!.placements[0]!;
  assert.ok(near(lone.yMm, LAYOUT_TOP_MARGIN_MM));
  const one = layoutPages([spread, spread], 'passportOne');
  assert.equal(one.length, 2);
  for (const p of one) {
    const q = p.placements[0]!;
    assert.ok(near(q.xMm + q.widthMm / 2, 105) && near(q.yMm, LAYOUT_TOP_MARGIN_MM) && q.scale === 1);
  }
});

test('does not fit: turned when that fits, else scaled down and the page marked reduced', () => {
  // Usable area: 190 × 257 mm (top margin 20 mm, the same at the bottom).
  const usableH = A4_MM.height - 2 * LAYOUT_TOP_MARGIN_MM;
  const spread: LayoutItem = { width: px(176, 300), height: px(125, 300), dpi: 300 };
  const portrait: LayoutItem = { width: px(125, 300), height: px(176, 300), dpi: 300 };
  // Alone, a portrait spread fits the area as it is.
  const [alone] = layoutPages([portrait], 'passportTwo');
  assert.deepEqual([alone!.placements[0]!.turned, alone!.placements[0]!.scale], [false, 1]);
  // With a second spread the stack (176 + 5 + 125) is too tall: each gets half the area and the portrait one is turned.
  const [p1] = layoutPages([portrait, spread], 'passportTwo');
  assert.equal(p1!.placements[0]!.turned, true);
  assert.equal(p1!.placements[0]!.scale, 1);
  assert.equal(p1!.reduced, false);
  assert.ok(near(p1!.placements[1]!.yMm, p1!.placements[0]!.yMm + p1!.placements[0]!.heightMm + PASSPORT_GAP_MM));
  // Too large either way: an A4 sheet next to a card is reduced into its half of the area.
  const sheet: LayoutItem = { width: px(210, 300), height: px(297, 300), dpi: 300 };
  const [p2] = layoutPages([sheet, card()], 'passportTwo');
  const big = p2!.placements[0]!;
  assert.ok(big.scale < 1);
  assert.equal(p2!.reduced, true);
  assert.ok(big.widthMm <= 190 + 1e-6 && big.heightMm <= (usableH - PASSPORT_GAP_MM) / 2 + 1e-6);
  assert.ok(near(big.yMm, LAYOUT_TOP_MARGIN_MM));
  assert.equal(p2!.placements[1]!.scale, 1, 'the other item keeps its real size');
  // One per page: an A4 sheet is reduced into the whole area.
  const [p3] = layoutPages([sheet], 'passportOne');
  const s3 = p3!.placements[0]!;
  assert.ok(s3.scale < 1 && near(s3.heightMm, usableH) && near(s3.yMm, LAYOUT_TOP_MARGIN_MM));
  assert.deepEqual(reducedPages([p1!, p2!, p3!]), [2, 3]);
  // fitItem prefers the turn that loses less.
  assert.deepEqual(fitItem({ width: 300, height: 100 }, { width: 100, height: 200 }), { turned: true, scale: 2 / 3 });
  assert.deepEqual(fitItem({ width: 50, height: 50 }, { width: 100, height: 200 }), { turned: false, scale: 1 });
});

test('placement in pixels keeps the item pixels 1:1 at real size', () => {
  const items = [card(), card()];
  const [page] = layoutPages(items, 'idCard');
  const dpi = pageDpi(page!, items);
  const raster = a4Raster(dpi);
  for (const p of page!.placements) {
    const box = placementPx(p, items[p.item]!, raster, dpi);
    assert.deepEqual([box.width, box.height], [items[p.item]!.width, items[p.item]!.height]);
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= raster.width && box.y + box.height <= raster.height);
    // Physical position matches the mm layout within a pixel.
    assert.ok(Math.abs(mm(box.x, raster.dpiX) - p.xMm) < 25.4 / dpi);
  }
  // Mixed resolutions: the page uses the higher one, the 150 dpi item is scaled up to its real size.
  const mixed = [card(300), card(150)];
  const [pm] = layoutPages(mixed, 'idCard');
  assert.equal(pageDpi(pm!, mixed), 300);
  const b = placementPx(pm!.placements[1]!, mixed[1]!, a4Raster(300), 300);
  assert.ok(Math.abs(mm(b.width, 300) - mm(mixed[1]!.width, 150)) < 0.2);
});

test('layout modes', () => {
  assert.equal(layoutModeOf('standard', 'two'), null);
  assert.equal(layoutModeOf('idCard', 'one'), 'idCard');
  assert.equal(layoutModeOf('passport', 'two'), 'passportTwo');
  assert.equal(layoutModeOf('passport', 'one'), 'passportOne');
});

test('flow: prompts, review after side 2, labels, warnings, turns, resolutions', () => {
  assert.deepEqual([0, 1, 2, 3].map((n) => docPrompt('idCard', n)), ['idSide1', 'idSide2', 'idMore', 'idSide2']);
  assert.deepEqual([0, 1, 2].map((n) => docPrompt('passport', n)), ['passportFirst', 'passportMore', 'passportMore']);
  assert.deepEqual([1, 2, 3, 4].map((n) => reviewAfterScan('idCard', n)), [false, true, false, true]);
  assert.equal(reviewAfterScan('passport', 2), false);
  assert.deepEqual(itemLabel('idCard', 3), { key: 'scanItemCardSide', card: 2, side: 2 });
  assert.deepEqual(itemLabel('passport', 2), { key: 'scanItemPassport', page: 3 });
  const ok = { reliable: true, empty: false, touchesEdge: false, method: 'outline' as const, confidence: 1 };
  assert.equal(itemWarning(ok), null);
  assert.equal(itemWarning({ ...ok, reliable: false }), 'scanItemUnreliable');
  assert.equal(itemWarning({ ...ok, reliable: false, touchesEdge: true }), 'scanItemEdge');
  assert.equal(itemWarning({ ...ok, reliable: false, empty: true, method: 'none' }), 'scanItemEmpty');
  assert.equal(turn(0, -1), 270);
  assert.equal(turn(270, 1), 0);
  const item: DocItemInfo = { width: 100, height: 60, dpi: 300, rotation: 90, detection: ok };
  assert.deepEqual(turnedSize(item), { width: 60, height: 100 });
  assert.deepEqual(layoutItemsOf([item]), [{ width: 60, height: 100, dpi: 300 }]);
  assert.deepEqual(docResolutions([75, 150, 300, 600, 1200]), [75, 150, 300, 600]);
  assert.equal(docResolution([75, 150, 300, 600, 1200], 1200), 300);
  assert.equal(docResolution([75, 150, 300, 600], 600), 600);
  assert.equal(docResolution([75, 100, 200], 75), 200);
  assert.deepEqual(docScanChoice({ source: 'adfDuplex', colorMode: 'RGB24', resolution: 300, pageSize: 'A4', contentType: '', intent: '' }), {
    source: 'platen',
    colorMode: 'RGB24',
    resolution: 300,
    pageSize: 'full',
    contentType: '',
    intent: '',
  });
});

test('JFIF resolution: replaced in place, inserted when missing, non-JPEG untouched', () => {
  const out = setJpegDpi(PAGE_JPEG, 299.96, 300.01);
  assert.deepEqual(readJpegDpi(out), { x: 300, y: 300 });
  const hadJfif = PAGE_JPEG[2] === 0xff && PAGE_JPEG[3] === 0xe0 && PAGE_JPEG[6] === 0x4a;
  assert.equal(out.length, PAGE_JPEG.length + (hadJfif ? 0 : 18));
  // Without APP0: inserted after SOI.
  const bare = Uint8Array.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x02, 0xff, 0xd9]);
  const ins = setJpegDpi(bare, 600);
  assert.equal(ins.length, bare.length + 18);
  assert.deepEqual(readJpegDpi(ins), { x: 600, y: 600 });
  assert.deepEqual(Array.from(ins.subarray(20)), Array.from(bare.subarray(2)));
  const notJpeg = new Uint8Array([1, 2, 3, 4]);
  assert.equal(setJpegDpi(notJpeg, 300), notJpeg);
});

test('composed pages with dpiY become exactly A4 PDF pages', async () => {
  const r = a4Raster(300);
  // Any JPEG works for the box maths: the PDF page size comes from the dpi given, scaled from the image size.
  const page = { bytes: PAGE_JPEG, contentType: 'image/jpeg', dpi: 1, dpiY: 1 };
  const pdf1 = await PDFDocument.load(await scannedPagesToPdf([page]));
  const w0 = pdf1.getPage(0).getWidth();
  const h0 = pdf1.getPage(0).getHeight();
  // PAGE_JPEG is small; give it the dpi that makes it A4 in both axes.
  const wPx = (w0 / 72) * 1;
  const hPx = (h0 / 72) * 1;
  const exact = { bytes: PAGE_JPEG, contentType: 'image/jpeg', dpi: (wPx * 25.4) / 210, dpiY: (hPx * 25.4) / 297 };
  const pdf = await PDFDocument.load(await scannedPagesToPdf([exact, exact]));
  assert.equal(pdf.getPageCount(), 2);
  for (const p of pdf.getPages()) {
    assert.ok(near((p.getWidth() / 72) * 25.4, 210, 1e-6) && near((p.getHeight() / 72) * 25.4, 297, 1e-6));
  }
  assert.ok(r.dpiX > 0);
});
