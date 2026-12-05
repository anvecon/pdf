/**
 * Scanned JPEGs to PDF: page count and page size from pixels and dpi.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { imagesToPdf, scannedPageSizes } from '../../src/core/scan/index.ts';
import { PAGE_JPEG } from './fake-escl.ts';

const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;

test('imagesToPdf: one page per image, sized px / dpi * 72', async () => {
  const pages = [
    { jpeg: PAGE_JPEG, dpi: 300 },
    { jpeg: PAGE_JPEG, dpi: 72 },
    { jpeg: PAGE_JPEG, dpi: 150, dpiY: 75 },
  ];
  const sizes = scannedPageSizes(pages);
  assert.deepEqual(sizes[0], { width: (48 / 300) * 72, height: (32 / 300) * 72, pixelWidth: 48, pixelHeight: 32 });
  assert.deepEqual([sizes[1]?.width, sizes[1]?.height], [48, 32]);
  assert.deepEqual([sizes[2]?.width, sizes[2]?.height], [(48 / 150) * 72, (32 / 75) * 72]);

  const input = PAGE_JPEG.slice();
  const doc = await PDFDocument.load(await imagesToPdf(pages));
  assert.equal(doc.getPageCount(), 3);
  doc.getPages().forEach((p, i) => {
    const { width, height } = p.getSize();
    assert.ok(close(width, sizes[i]!.width) && close(height, sizes[i]!.height), `page ${i}: ${width}x${height}`);
  });
  assert.deepEqual(PAGE_JPEG, input, 'input not mutated');
});

test('imagesToPdf: accepts a JPEG view at a non-zero offset of a larger buffer', async () => {
  const big = new Uint8Array(PAGE_JPEG.length + 16);
  big.set(PAGE_JPEG, 7);
  const view = big.subarray(7, 7 + PAGE_JPEG.length);
  const doc = await PDFDocument.load(await imagesToPdf([{ jpeg: view, dpi: 72 }]));
  assert.deepEqual(doc.getPages()[0]?.getSize(), { width: 48, height: 32 });
});

test('imagesToPdf: rejects empty input, non-JPEG data and bad dpi', async () => {
  await assert.rejects(imagesToPdf([]), RangeError);
  await assert.rejects(imagesToPdf([{ jpeg: new Uint8Array([1, 2, 3]), dpi: 300 }]));
  assert.throws(() => scannedPageSizes([{ jpeg: PAGE_JPEG, dpi: 0 }]), RangeError);
});
