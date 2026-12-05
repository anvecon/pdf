/**
 * Scan dialog logic: selectable options per source, fallback when the source
 * changes, the request sent to main, targets and file names.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCapabilities, type InputSourceCaps, type ScannerCapabilities } from '../../src/core/scan/index.ts';
import {
  availableSources,
  availableTargets,
  canScanFrom,
  insertIndex,
  pageSizeFits,
  reconcileChoice,
  resolveTarget,
  scanFileName,
  sourceOptions,
  toScanSettings,
  type ScanChoice,
} from '../../src/renderer/src/scan/options.ts';
import { fixture } from './fake-escl.ts';

const LASER = parseCapabilities(fixture('capabilities-laser-mfp.xml'));
const RANGE = parseCapabilities(fixture('capabilities-range-prefixes.xml'));

/** Laser MFP whose feeder offers fewer resolutions / colors than the glass, and no duplex. */
function feederLimited(): ScannerCapabilities {
  const adf = structuredClone(LASER.sources.adfSimplex) as InputSourceCaps;
  adf.discreteResolutions = [150, 200, 300, 600].map((d) => ({ x: d, y: d }));
  adf.colorModes = ['Grayscale8', 'BlackAndWhite1'];
  adf.contentTypes = ['Text'];
  adf.intents = [];
  return { ...LASER, sources: { platen: LASER.sources.platen!, adfSimplex: adf } };
}

const base: ScanChoice = { source: 'platen', colorMode: 'RGB24', resolution: 300, pageSize: 'A4', contentType: '', intent: '' };

test('availableSources lists only reported sources, in display order', () => {
  assert.deepEqual(availableSources(LASER), ['platen', 'adfSimplex', 'adfDuplex']);
  assert.deepEqual(availableSources(feederLimited()), ['platen', 'adfSimplex']);
  assert.deepEqual(availableSources({ ...LASER, sources: { adfSimplex: LASER.sources.adfSimplex! } }), ['adfSimplex']);
});

test('sourceOptions: everything the source reports, page sizes that fit, nothing else', () => {
  const platen = sourceOptions(LASER, 'platen')!;
  assert.deepEqual(platen.colorModes, ['Grayscale8', 'RGB24']);
  assert.deepEqual(platen.resolutions, [75, 100, 150, 200, 300, 400, 600, 1200]);
  // Glass is 2550 x 3508 (8.5 x 11.69 in): Legal does not fit, Letter and A4 do.
  assert.deepEqual(platen.pageSizes, ['A4', 'A5', 'Letter', 'full']);
  assert.deepEqual(platen.contentTypes, ['Photo', 'Text', 'TextAndPhoto']);
  assert.deepEqual(platen.intents, ['Document', 'Photo', 'Preview', 'TextAndGraphic']);

  // The feeder is 14 in long: Legal fits there.
  assert.deepEqual(sourceOptions(LASER, 'adfSimplex')!.pageSizes, ['A4', 'A5', 'Letter', 'Legal', 'full']);

  const limited = sourceOptions(feederLimited(), 'adfSimplex')!;
  assert.deepEqual(limited.resolutions, [150, 200, 300, 600]);
  assert.deepEqual(limited.colorModes, ['Grayscale8']);
  assert.equal(sourceOptions(feederLimited(), 'adfDuplex'), null);
});

test('sourceOptions: resolution ranges become common values inside the range', () => {
  const opts = sourceOptions(RANGE, 'platen')!;
  assert.ok(opts.resolutions.includes(300) && opts.resolutions.includes(50) && opts.resolutions.includes(600));
  assert.ok(opts.resolutions.every((r) => r >= 50 && r <= 600));
});

test('pageSizeFits allows ~1 mm of rounding but not more, and respects the minimum', () => {
  const src = { ...LASER.sources.platen!, maxWidth: 2480, maxHeight: 3500 }; // A4 is 2480 x 3508
  assert.equal(pageSizeFits(src, 'A4'), true);
  assert.equal(pageSizeFits({ ...src, maxHeight: 3400 }, 'A4'), false);
  assert.equal(pageSizeFits({ ...src, minWidth: 2000 }, 'A5'), false);
  assert.equal(pageSizeFits({ ...src, maxWidth: 0, maxHeight: 0 }, 'Legal'), true);
});

test('reconcileChoice keeps valid choices unchanged', () => {
  const want: ScanChoice = { source: 'adfDuplex', colorMode: 'Grayscale8', resolution: 600, pageSize: 'Legal', contentType: 'Text', intent: 'Document' };
  assert.deepEqual(reconcileChoice(LASER, want), want);
});

test('reconcileChoice falls back sensibly when the source changes', () => {
  const caps = feederLimited();
  // Glass → feeder: color and 1200 dpi are not offered there, nor the Photo content type or intents.
  const onFeeder = reconcileChoice(caps, { ...base, source: 'adfSimplex', resolution: 1200, contentType: 'Photo', intent: 'Photo' })!;
  assert.deepEqual(onFeeder, { source: 'adfSimplex', colorMode: 'Grayscale8', resolution: 600, pageSize: 'A4', contentType: '', intent: '' });

  // Feeder (Legal) → glass: Legal no longer fits; A4 is the first fallback.
  const onGlass = reconcileChoice(LASER, { ...base, source: 'platen', pageSize: 'Legal' })!;
  assert.equal(onGlass.pageSize, 'A4');

  // A remembered duplex choice on a device without duplex → simplex feeder, not the glass.
  assert.equal(reconcileChoice(caps, { ...base, source: 'adfDuplex' })!.source, 'adfSimplex');
  // Feeder remembered, glass-only device.
  assert.equal(reconcileChoice({ ...LASER, sources: { platen: LASER.sources.platen! } }, { ...base, source: 'adfSimplex' })!.source, 'platen');
  // Nearest resolution, ties go up.
  assert.equal(reconcileChoice(caps, { ...base, source: 'adfSimplex', resolution: 250 })!.resolution, 300);
  assert.equal(reconcileChoice(caps, { ...base, source: 'adfSimplex', resolution: 75 })!.resolution, 150);
  // No source at all.
  assert.equal(reconcileChoice({ ...LASER, sources: {} }, base), null);
});

test('reconcileChoice: a small glass falls back to Letter, then A5, then the full area', () => {
  const letterOnly = { ...LASER, sources: { platen: { ...LASER.sources.platen!, maxWidth: 2550, maxHeight: 3300 } } };
  assert.equal(reconcileChoice(letterOnly, base)!.pageSize, 'Letter');
  const tiny = { ...LASER, sources: { platen: { ...LASER.sources.platen!, maxWidth: 1200, maxHeight: 1800 } } };
  assert.equal(reconcileChoice(tiny, base)!.pageSize, 'full');
});

test('toScanSettings builds the request for the chosen source', () => {
  assert.deepEqual(toScanSettings(LASER, base), {
    source: 'platen',
    colorMode: 'RGB24',
    resolution: 300,
    region: { pageSize: 'A4' },
    documentFormat: 'image/jpeg',
  });
  assert.deepEqual(
    toScanSettings(LASER, { source: 'adfDuplex', colorMode: 'Grayscale8', resolution: 200, pageSize: 'full', contentType: 'Text', intent: 'Document' }),
    { source: 'adf', duplex: true, colorMode: 'Grayscale8', resolution: 200, contentType: 'Text', intent: 'Document', documentFormat: 'image/jpeg' },
  );
  assert.equal(toScanSettings(LASER, { ...base, source: 'adfSimplex' }).duplex, false);
});

test('canScanFrom requires JPEG or PDF output (or no formats reported)', () => {
  const platen = LASER.sources.platen!;
  const pdfOnly = { ...LASER, sources: { platen: { ...platen, documentFormats: ['application/pdf'] } } };
  assert.equal(canScanFrom(pdfOnly, 'platen'), true);
  assert.equal(toScanSettings(pdfOnly, base).documentFormat, 'application/pdf');
  assert.equal(canScanFrom({ ...LASER, sources: { platen: { ...platen, documentFormats: ['image/png'] } } }, 'platen'), false);
  const unreported = { ...LASER, sources: { platen: { ...platen, documentFormats: [] } } };
  assert.equal(canScanFrom(unreported, 'platen'), true);
  assert.equal(toScanSettings(unreported, base).documentFormat, undefined);
  assert.equal(canScanFrom(LASER, 'adfDuplex'), true);
  assert.equal(canScanFrom(feederLimited(), 'adfDuplex'), false);
});

test('targets: append / insert only with an open document', () => {
  assert.deepEqual(availableTargets(false), ['new', 'folder']);
  assert.deepEqual(availableTargets(true), ['new', 'append', 'insert', 'folder']);
  assert.equal(resolveTarget('folder', false), 'folder');
  assert.equal(resolveTarget('append', false), 'new');
  assert.equal(resolveTarget('insert', true), 'insert');
  assert.equal(insertIndex('new', 5, 2), null);
  assert.equal(insertIndex('append', 5, 2), 5);
  assert.equal(insertIndex('insert', 5, 2), 3);
  assert.equal(insertIndex('insert', 5, 9), 5);
});

test('scanFileName is the plain, untranslated "Scan.pdf"', () => {
  assert.equal(scanFileName(), 'Scan.pdf');
});

test('sourceOptions: 1-bit black and white is hidden unless it is the only mode', () => {
  const caps = parseCapabilities(fixture('capabilities-laser-mfp.xml'));
  assert.ok(!sourceOptions(caps, 'platen')!.colorModes.includes('BlackAndWhite1'));
  caps.sources.platen!.colorModes = ['BlackAndWhite1'];
  assert.deepEqual(sourceOptions(caps, 'platen')!.colorModes, ['BlackAndWhite1']);
});
