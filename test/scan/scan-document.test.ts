/**
 * Scanned pages (JPEG / device PDF) to one PDF, as the renderer does before
 * putting them into a document.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { ScanError, imagesToPdf } from '../../src/core/scan/index.ts';
import { scannedPageKind, scannedPagesToPdf } from '../../src/renderer/src/scan/scanDocument.ts';
import { PAGE_JPEG } from './fake-escl.ts';

const jpeg = (dpi: number) => ({ bytes: PAGE_JPEG, contentType: 'image/jpeg', dpi });

async function pdfPage(width: number, height: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([width, height]);
  return doc.save();
}

test('JPEG pages become one PDF page each, in order', async () => {
  const doc = await PDFDocument.load(await scannedPagesToPdf([jpeg(72), jpeg(144), jpeg(72)]));
  assert.deepEqual(
    doc.getPages().map((p) => [p.getWidth(), p.getHeight()]),
    [
      [48, 32],
      [24, 16],
      [48, 32],
    ],
  );
});

test('device PDF pages and JPEGs are combined in order', async () => {
  const devicePdf = await pdfPage(100, 200);
  const pages = [jpeg(72), { bytes: devicePdf, contentType: 'application/pdf', dpi: 300 }, jpeg(72)];
  const doc = await PDFDocument.load(await scannedPagesToPdf(pages));
  assert.deepEqual(
    doc.getPages().map((p) => p.getWidth()),
    [48, 100, 48],
  );
});

test('content is detected from bytes, not from Content-Type', async () => {
  assert.equal(scannedPageKind({ bytes: PAGE_JPEG, contentType: 'application/octet-stream', dpi: 300 }), 'jpeg');
  assert.equal(scannedPageKind({ bytes: await imagesToPdf([{ jpeg: PAGE_JPEG, dpi: 72 }]), contentType: 'image/jpeg', dpi: 300 }), 'pdf');
  assert.equal(scannedPageKind({ bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]), contentType: 'image/png', dpi: 300 }), null);
});

test('unusable pages are rejected with scan.unsupported; no pages is an error', async () => {
  await assert.rejects(
    scannedPagesToPdf([jpeg(72), { bytes: new Uint8Array([1, 2, 3, 4, 5, 6]), contentType: 'image/tiff', dpi: 300 }]),
    (e: unknown) => e instanceof ScanError && e.code === 'scan.unsupported',
  );
  await assert.rejects(scannedPagesToPdf([]), RangeError);
});
