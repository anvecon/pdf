/**
 * Scan cleanup pipeline rules with a stub codec (decode / encode injected):
 * blank removal, never zero pages, unchanged pages keep their bytes, size
 * limits, failures, non-JPEG pages, and the save-to-folder JPEG path.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analysisSize, cleanScannedPagesWith, cleanupEnabled, type CleanupCodec } from '../../src/renderer/src/scan/scanCleanup.ts';
import { scannedPagesToFiles } from '../../src/renderer/src/scan/scanDocument.ts';
import type { GrayImage, PagePlan } from '../../src/renderer/src/scan/scanImage.ts';
import type { ScannedPageData } from '../../src/shared/scan.ts';
import { imagesToPdf } from '../../src/core/scan/index.ts';
import { PAGE_JPEG } from './fake-escl.ts';
import { a4, textPage } from './synthetic-page.ts';

/** A JPEG header (SOI + SOF0) claiming `width` × `height`, tagged so each page has distinct bytes. */
function fakeJpeg(width: number, height: number, tag: number): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xfe, 0x00, 0x03, tag, 0xff, 0xd9]);
}

const DPI = 100;
const blankGray = a4().toGray(3);
const textGray = textPage().toGray(3);
const skewedGray = (() => {
  const s = textPage(DPI, 3);
  s.rotate(3);
  return s.toGray(3);
})();
const receiptGray = (() => {
  const s = a4();
  s.text({ xMm: 70, yMm: 100, widthMm: 60, lines: 8 });
  return s.toGray(3);
})();

/** Pages whose fake header has the raster's size; the stub decodes by tag. */
function setup(rasters: GrayImage[]) {
  const pages: ScannedPageData[] = rasters.map((g, i) => ({ bytes: fakeJpeg(g.width, g.height, i), contentType: 'image/jpeg', dpi: DPI }));
  const rendered: { tag: number; plan: PagePlan }[] = [];
  const codec: CleanupCodec = {
    async decodeGray(jpeg, size) {
      const g = rasters[jpeg[25]!]!;
      assert.deepEqual(size, analysisSize(g));
      return g; // already at analysis scale (100 dpi)
    },
    async render(jpeg, plan) {
      rendered.push({ tag: jpeg[25]!, plan });
      return new Uint8Array([0xff, 0xd8, 0xff, 0xee, jpeg[25]!]);
    },
  };
  return { pages, codec, rendered };
}

const noYield = async (): Promise<void> => {};
const ALL = { skipBlank: 'normal', deskew: true, cropToContent: true } as const;

test('everything off: input returned as is, nothing decoded', async () => {
  const { pages, codec, rendered } = setup([textGray, blankGray]);
  let decoded = 0;
  const counting: CleanupCodec = { ...codec, decodeGray: async (j, s) => (decoded++, codec.decodeGray(j, s)) };
  const r = await cleanScannedPagesWith(counting, pages, { skipBlank: 'off', deskew: false, cropToContent: false });
  assert.equal(cleanupEnabled({ skipBlank: 'off', deskew: false, cropToContent: false }), false);
  assert.equal(decoded, 0);
  assert.equal(rendered.length, 0);
  assert.deepEqual(r.pages, pages);
  assert.ok(r.pages.every((p, i) => p === pages[i]));
});

test('blank pages are removed; unchanged pages keep the identical object and bytes; changes keep the dpi', async () => {
  const { pages, codec, rendered } = setup([textGray, blankGray, skewedGray, blankGray, receiptGray]);
  const progress: [number, number][] = [];
  const r = await cleanScannedPagesWith(codec, pages, ALL, (d, t) => progress.push([d, t]), undefined, noYield);
  assert.deepEqual(r.removedBlank, [1, 3]);
  assert.equal(r.allBlankKept, false);
  assert.equal(r.pages.length, 3);
  assert.equal(r.pages[0], pages[0]); // same object: the scanner's bytes
  assert.equal(r.pages[0]!.bytes, pages[0]!.bytes);
  assert.deepEqual(rendered.map((x) => x.tag), [2, 4]);
  assert.ok(Math.abs(rendered[0]!.plan.rotation + 3) <= 0.3);
  assert.ok(rendered[1]!.plan.crop);
  assert.deepEqual([r.deskewed, r.cropped, r.skipped], [1, 1, 0]);
  for (const p of r.pages.slice(1)) assert.equal(p.dpi, DPI);
  assert.deepEqual(r.details.map((d) => d.status), ['unchanged', 'removed', 'changed', 'removed', 'changed']);
  assert.deepEqual(progress.at(-1), [5, 5]);
});

test('never zero pages: when every page is blank, all are kept as they were', async () => {
  const { pages, codec } = setup([blankGray, blankGray, blankGray]);
  const r = await cleanScannedPagesWith(codec, pages, ALL, undefined, undefined, noYield);
  assert.equal(r.allBlankKept, true);
  assert.deepEqual(r.removedBlank, []);
  assert.equal(r.pages.length, 3);
  assert.ok(r.pages.every((p, i) => p === pages[i]));
  assert.ok(r.details.every((d) => d.status === 'blankKept'));
});

test('size limits, failures and device PDF pages: kept unchanged and counted as skipped', async () => {
  const { pages, codec } = setup([skewedGray, skewedGray, skewedGray]);
  const pdf: ScannedPageData = { bytes: await imagesToPdf([{ jpeg: PAGE_JPEG, dpi: 72 }]), contentType: 'application/pdf', dpi: 300 };
  const failing: CleanupCodec = {
    ...codec,
    render: async (jpeg, plan) => {
      if (jpeg[25] === 1) throw new Error('encode failed');
      return codec.render(jpeg, plan);
    },
  };
  const px = skewedGray.width * skewedGray.height;
  // Render limit just below the page size: page 0 is analysed but not rendered.
  const r = await cleanScannedPagesWith(failing, [pages[0]!, pages[1]!, pdf], ALL, undefined, { maxAnalysePixels: px * 2, maxRenderPixels: px - 1 }, noYield);
  assert.deepEqual(r.details.map((d) => d.status), ['renderTooLarge', 'renderTooLarge', 'notImage']);
  assert.equal(r.skipped, 3);
  assert.ok(r.pages.every((p, i) => p === [pages[0], pages[1], pdf][i]));
  const r2 = await cleanScannedPagesWith(failing, [pages[1]!, pages[2]!], ALL, undefined, { maxAnalysePixels: px * 2, maxRenderPixels: px * 2 }, noYield);
  assert.deepEqual(r2.details.map((d) => d.status), ['failed', 'changed']);
  assert.equal(r2.pages[0], pages[1]);
  const r3 = await cleanScannedPagesWith(codec, [pages[0]!], ALL, undefined, { maxAnalysePixels: px - 1, maxRenderPixels: px }, noYield);
  assert.deepEqual(r3.details.map((d) => d.status), ['tooLarge']);
  assert.equal(r3.pages[0], pages[0]);
});

test('yields to the event loop between pages', async () => {
  const { pages, codec } = setup([textGray, textGray, textGray]);
  let yields = 0;
  await cleanScannedPagesWith(codec, pages, ALL, undefined, undefined, async () => {
    yields++;
  });
  assert.equal(yields, 2);
});

test('save to folder as JPEG after cleanup: unchanged pages are written byte-identical', async () => {
  const { pages, codec } = setup([textGray, blankGray, skewedGray]);
  const r = await cleanScannedPagesWith(codec, pages, ALL, undefined, undefined, noYield);
  const files = await scannedPagesToFiles(r.pages, 'jpeg', async () => new Uint8Array());
  assert.equal(files.length, 2);
  assert.equal(files[0], pages[0]!.bytes);
  assert.notEqual(files[1], pages[2]!.bytes);
});
