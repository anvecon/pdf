/**
 * Fixed page rotation of Standard scans: the left/right → degrees
 * convention, prefs and profile sanitising and the "modified" state, the
 * lossless PDF path (/Rotate, visible size swapped, JPEG embedded
 * unchanged) and the JPEG / PNG files path with injected fake encoders.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, degrees } from 'pdf-lib';
import { getPageInfo } from '../../src/core/pdf-edit/info.ts';
import { imagesToPdf } from '../../src/core/scan/index.ts';
import {
  DEFAULT_SCAN_PREFS,
  SCAN_PAGE_ROTATIONS,
  sanitizeScanPrefs,
  sanitizeScanProfile,
  scanRotationDegrees,
  type ScanQuarterTurn,
  type ScannedPageData,
} from '../../src/shared/scan.ts';
import { builtinProfiles, isProfileModified, makeProfile, pageOptionsOf, stateOf, type ScanState } from '../../src/renderer/src/scan/profiles.ts';
import { scannedPagesToFiles, scannedPagesToPdf } from '../../src/renderer/src/scan/scanDocument.ts';
import { PAGE_JPEG } from './fake-escl.ts';

test('convention: "90° right" = clockwise as seen by the reader = /Rotate 90; left = 270', () => {
  assert.deepEqual(SCAN_PAGE_ROTATIONS, ['none', 'left', 'right', 'half']);
  assert.equal(scanRotationDegrees('none'), 0);
  assert.equal(scanRotationDegrees('right'), 90);
  assert.equal(scanRotationDegrees('half'), 180);
  assert.equal(scanRotationDegrees('left'), 270);
});

test('prefs: remembered, invalid values dropped, default none', () => {
  assert.equal(DEFAULT_SCAN_PREFS.rotatePages, 'none');
  assert.equal(sanitizeScanPrefs({ rotatePages: 'left' }).rotatePages, 'left');
  for (const bad of ['90', 90, 'clockwise', null, '']) assert.equal('rotatePages' in sanitizeScanPrefs({ rotatePages: bad }), false, String(bad));
  assert.equal('rotatePages' in sanitizeScanPrefs({ resolution: 300 }), false, 'older settings: nothing, the default applies');
});

test('profiles: carry the rotation; older profiles and invalid values get none', () => {
  assert.equal(sanitizeScanProfile({ id: 'p1', name: 'Landscape', rotatePages: 'right' })?.rotatePages, 'right');
  assert.equal(sanitizeScanProfile({ id: 'p1', name: 'Old' })?.rotatePages, 'none');
  assert.equal(sanitizeScanProfile({ id: 'p1', name: 'Bad', rotatePages: 'sideways' })?.rotatePages, 'none');
  const base: ScanState = { source: 'adfSimplex', colorMode: 'RGB24', resolution: 300, pageSize: 'A4', contentType: '', intent: '', target: 'new', format: 'pdf', folder: '', fileName: '', openAfter: false, openFolderAfter: true };
  assert.equal(makeProfile('p2', 'Turned', { ...base, rotatePages: 'left' }, null).rotatePages, 'left');
  assert.equal(stateOf(base).rotatePages, 'none', 'a state without the field: none');
  assert.equal(pageOptionsOf({}).rotatePages, 'none');
  const names = { colorPdf: 'a', grayPdf: 'b', photoJpeg: 'c', idCardPdf: 'd', passportPdf: 'e' };
  let n = 0;
  for (const p of builtinProfiles(names, () => `b${n++}`)) assert.equal(p.rotatePages, 'none', p.name);
});

test('modified state: the rotation counts for Standard, not for ID card / passport', () => {
  const base: ScanState = { source: 'platen', colorMode: 'RGB24', resolution: 300, pageSize: 'A4', contentType: '', intent: '', target: 'new', format: 'pdf', folder: '', fileName: '', openAfter: false, openFolderAfter: true };
  const std = makeProfile('p1', 'Std', { ...base, rotatePages: 'right' }, null);
  assert.equal(isProfileModified(std, { ...base, rotatePages: 'right' }, null, false), false);
  assert.equal(isProfileModified(std, { ...base, rotatePages: 'none' }, null, false), true);
  assert.equal(isProfileModified(std, base, null, false), true, 'missing = none');
  const id = makeProfile('p2', 'ID', { ...base, docType: 'idCard', rotatePages: 'none' }, null);
  assert.equal(isProfileModified(id, { ...base, docType: 'idCard', rotatePages: 'left' }, null, false), false, 'not used in the ID card mode');
});

const page = (rotate?: ScanQuarterTurn, dpi = 72): ScannedPageData => ({ bytes: PAGE_JPEG, contentType: 'image/jpeg', dpi, ...(rotate ? { rotate } : {}) });

test('PDF: /Rotate set, visible size swapped for a quarter turn, the JPEG embedded unchanged', async () => {
  const pdf = await scannedPagesToPdf([page(), page(90), page(180), page(270)]);
  const info = await getPageInfo(pdf);
  assert.deepEqual(info.map((p) => p.rotation), [0, 90, 180, 270]);
  // 48 × 32 px at 72 dpi = 48 × 32 pt; the page box stays as scanned, the visible size turns.
  assert.deepEqual(info.map((p) => [p.mediaBox.width, p.mediaBox.height]), [[48, 32], [48, 32], [48, 32], [48, 32]]);
  assert.deepEqual(info.map((p) => [p.width, p.height]), [[48, 32], [32, 48], [48, 32], [32, 48]]);
  // Lossless: the scanner's JPEG is in the file byte for byte (once per page).
  const buf = Buffer.from(pdf);
  let count = 0;
  for (let at = buf.indexOf(PAGE_JPEG); at >= 0; at = buf.indexOf(PAGE_JPEG, at + 1)) count++;
  assert.equal(count, 4);
});

test('PDF: core imagesToPdf takes the rotation; invalid values are refused', async () => {
  const doc = await PDFDocument.load(await imagesToPdf([{ jpeg: PAGE_JPEG, dpi: 72, rotate: 270 }]));
  assert.equal(doc.getPage(0).getRotation().angle, 270);
  await assert.rejects(imagesToPdf([{ jpeg: PAGE_JPEG, dpi: 72, rotate: 45 }]), RangeError);
});

test('PDF: a device PDF page gets the turn added to its own /Rotate', async () => {
  const src = await PDFDocument.create();
  src.addPage([100, 200]).setRotation(degrees(90));
  const devicePdf: ScannedPageData = { bytes: await src.save(), contentType: 'application/pdf', dpi: 300, rotate: 180 };
  const info = await getPageInfo(await scannedPagesToPdf([page(90), devicePdf]));
  assert.deepEqual(info.map((p) => p.rotation), [90, 270]);
});

test('files: JPEG pages without a turn stay byte-identical; turned pages are re-encoded by the injected encoder', async () => {
  const calls: unknown[][] = [];
  const toPng = async (jpeg: Uint8Array, dpi: number, rotate?: ScanQuarterTurn, dpiY?: number) => {
    calls.push(['png', jpeg.length, dpi, rotate ?? 0, dpiY]);
    return new Uint8Array([0x89, rotate ?? 0]);
  };
  const rotateJpeg = async (jpeg: Uint8Array, rotate: ScanQuarterTurn, dpi: number, dpiY?: number) => {
    calls.push(['jpeg', jpeg.length, rotate, dpi, dpiY]);
    return new Uint8Array([0xff, rotate]);
  };
  const plain = page(undefined, 300);
  const files = await scannedPagesToFiles([plain, page(90, 300), { ...page(270, 300), dpiY: 150 }], 'jpeg', toPng, rotateJpeg);
  assert.equal(files[0], plain.bytes, 'the very same bytes');
  assert.deepEqual(files.slice(1).map((f) => [...f]), [[0xff, 90], [0xff, 270 & 0xff]]);
  assert.deepEqual(calls, [['jpeg', PAGE_JPEG.length, 90, 300, undefined], ['jpeg', PAGE_JPEG.length, 270, 300, 150]]);
  calls.length = 0;
  const png = await scannedPagesToFiles([plain, page(180, 300)], 'png', toPng, rotateJpeg);
  assert.deepEqual(png.map((f) => [...f]), [[0x89, 0], [0x89, 180]]);
  assert.deepEqual(calls, [['png', PAGE_JPEG.length, 300, 0, undefined], ['png', PAGE_JPEG.length, 300, 180, undefined]]);
  // A turned JPEG without an encoder is refused rather than written unturned.
  await assert.rejects(scannedPagesToFiles([page(90)], 'jpeg', toPng), { code: 'scan.unsupported' });
});
