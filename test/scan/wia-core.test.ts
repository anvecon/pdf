/**
 * WIA core: capability mapping, scan plan and HRESULT mapping (pure, no device).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ScanError } from '../../src/core/scan/errors.ts';
import { supportedResolutions } from '../../src/core/scan/request.ts';
import type { ScanSettings } from '../../src/core/scan/types.ts';
import {
  type WiaDeviceDescription,
  wiaCapabilities,
  wiaColorModes,
  wiaDescriptionFrom,
  wiaErrorCode,
  wiaResolutions,
  wiaScanPlan,
  isWiaPaperEmpty,
} from '../../src/core/scan/wia.ts';

/** As a network MFP's WIA driver reports it: flatbed + duplex feeder, list resolutions. */
const MFP: WiaDeviceDescription = {
  name: 'Example MFP',
  documentHandling: 7,
  bedWidth: 8500,
  bedHeight: 11693,
  feedWidth: 8500,
  feedHeight: 14000,
  opticalX: 1200,
  opticalY: 1200,
  resolution: { value: 200, subType: 2, values: [75, 100, 150, 200, 300, 400, 600, 1200] },
  dataType: { value: 3, subType: 2, values: [3, 2, 0] },
};

const unsupported = (fn: () => unknown): void => {
  assert.throws(fn, (err: unknown) => err instanceof ScanError && err.code === 'scan.unsupported');
};

test('wiaCapabilities maps a flatbed + duplex feeder device', () => {
  const caps = wiaCapabilities(MFP);
  assert.equal(caps.version, 'WIA');
  assert.equal(caps.makeAndModel, 'Example MFP');
  assert.deepEqual(Object.keys(caps.sources), ['platen', 'adfSimplex', 'adfDuplex']);
  assert.deepEqual(caps.adf, { options: [], duplex: true });
  const platen = caps.sources.platen!;
  // 1/1000 inch → 1/300 inch, rounded down.
  assert.equal(platen.maxWidth, 2550);
  assert.equal(platen.maxHeight, 3507);
  assert.equal(caps.sources.adfSimplex!.maxHeight, 4200);
  assert.deepEqual(platen.colorModes, ['RGB24', 'Grayscale8', 'BlackAndWhite1']);
  assert.deepEqual(platen.documentFormats, ['image/jpeg']);
  assert.deepEqual(supportedResolutions(platen), [75, 100, 150, 200, 300, 400, 600, 1200]);
  assert.equal(platen.maxOpticalXResolution, 1200);
});

test('wiaCapabilities: flatbed-only drivers (no handling property) and feeder-only devices', () => {
  const flatbed = wiaCapabilities({ name: 'Flatbed', bedWidth: 8500, bedHeight: 11700 });
  assert.deepEqual(Object.keys(flatbed.sources), ['platen']);
  assert.equal(flatbed.adf, undefined);
  assert.ok(supportedResolutions(flatbed.sources.platen!).length > 0);

  const sheetfed = wiaCapabilities({ name: 'Sheetfed', documentHandling: 1, feedWidth: 8500, feedHeight: 14000 });
  assert.deepEqual(Object.keys(sheetfed.sources), ['adfSimplex']);
  assert.deepEqual(sheetfed.adf, { options: [], duplex: false });

  const duplex = wiaCapabilities({ name: 'Duplex', documentHandling: 5 });
  assert.deepEqual(Object.keys(duplex.sources), ['adfSimplex', 'adfDuplex']);
  // No size reported: a Legal feeder is assumed.
  assert.equal(duplex.sources.adfDuplex!.maxHeight, 4200);

  // Neither FEED nor FLAT: still a flatbed.
  assert.deepEqual(Object.keys(wiaCapabilities({ name: 'Odd', documentHandling: 0 }).sources), ['platen']);
});

test('wiaResolutions: list, range and missing', () => {
  assert.deepEqual(wiaResolutions({ subType: 2, values: [600, 300, 300, 0, -1, 150.5, 75] }), [75, 300, 600]);
  assert.deepEqual(wiaResolutions({ subType: 1, min: 50, max: 600, step: 1 }), [75, 100, 150, 200, 300, 400, 600]);
  assert.deepEqual(wiaResolutions({ subType: 1, min: 100, max: 600, step: 100 }), [100, 200, 300, 400, 600]);
  // A range without a common value keeps its ends.
  assert.deepEqual(wiaResolutions({ subType: 1, min: 90, max: 96, step: 6 }), [90, 96]);
  assert.deepEqual(wiaResolutions(null), [75, 100, 150, 200, 300, 600]);
  assert.deepEqual(wiaResolutions(undefined, 300), [75, 100, 150, 200, 300]);
  assert.deepEqual(wiaResolutions({ value: 250 }, 300), [75, 100, 150, 200, 250, 300]);
  const range = wiaCapabilities({ ...MFP, resolution: { subType: 1, min: 75, max: 1200, step: 1 } });
  assert.deepEqual(supportedResolutions(range.sources.platen!), [75, 100, 150, 200, 300, 400, 600, 1200]);
});

test('wiaColorModes intersects with the listed data types', () => {
  assert.deepEqual(wiaColorModes(null), ['RGB24', 'Grayscale8', 'BlackAndWhite1']);
  assert.deepEqual(wiaColorModes({ values: [2, 0] }), ['Grayscale8', 'BlackAndWhite1']);
  assert.deepEqual(wiaColorModes({ values: [99] }), ['RGB24', 'Grayscale8', 'BlackAndWhite1']);
});

test('wiaDescriptionFrom tolerates malformed helper output', () => {
  assert.equal(wiaDescriptionFrom(null), null);
  assert.equal(wiaDescriptionFrom([]), null);
  const d = wiaDescriptionFrom({ name: 5, documentHandling: '7', bedWidth: 8500, bedHeight: 11693, resolution: { subType: 2, values: 300 }, dataType: 'x' }, 'Fallback')!;
  assert.equal(d.name, 'Fallback');
  assert.equal(d.documentHandling, null);
  assert.deepEqual(d.resolution?.values, [300]);
  assert.equal(d.dataType, null);
  assert.deepEqual(Object.keys(wiaCapabilities(d).sources), ['platen']);
});

test('wiaScanPlan resolves source flags, color and the pixel region', () => {
  const caps = wiaCapabilities(MFP);
  const base: ScanSettings = { source: 'platen', colorMode: 'RGB24', resolution: 300 };
  assert.deepEqual(wiaScanPlan(base, caps), {
    select: 2,
    feeder: false,
    duplex: false,
    intent: 1,
    dataType: 3,
    dpi: 300,
    region: { x: 0, y: 0, width: 2550, height: 3507 },
    regionClamped: false,
    maxPages: 500,
  });
  // A4 on an A4 glass: the hair that is missing does not count as clamped.
  const a4 = wiaScanPlan({ ...base, colorMode: 'Grayscale8', resolution: 75, region: { pageSize: 'A4' } }, caps);
  assert.deepEqual(a4.region, { x: 0, y: 0, width: 620, height: 876 });
  assert.equal(a4.regionClamped, false);
  assert.equal(a4.intent, 2);
  assert.equal(a4.dataType, 2);
  // Legal does not fit the glass.
  const legal = wiaScanPlan({ ...base, region: { pageSize: 'Legal' } }, caps);
  assert.deepEqual(legal.region, { x: 0, y: 0, width: 2550, height: 3507 });
  assert.equal(legal.regionClamped, true);

  const feeder = wiaScanPlan({ source: 'adf', colorMode: 'BlackAndWhite1', resolution: 200, region: { pageSize: 'Legal' } }, caps);
  assert.equal(feeder.select, 1);
  assert.equal(feeder.feeder, true);
  assert.equal(feeder.intent, 4);
  assert.equal(feeder.dataType, 0);
  assert.deepEqual(feeder.region, { x: 0, y: 0, width: 1700, height: 2800 });
  assert.equal(feeder.regionClamped, false);
  const duplex = wiaScanPlan({ source: 'adf', duplex: true, colorMode: 'RGB24', resolution: 300 }, caps);
  assert.equal(duplex.select, 5);
  assert.equal(duplex.duplex, true);
  // Intent and content type have no WIA counterpart and are ignored.
  assert.equal(wiaScanPlan({ ...base, intent: 'Photo', contentType: 'Text', documentFormat: 'image/jpeg' }, caps).dpi, 300);
});

test('wiaScanPlan rejects what the device cannot do', () => {
  const caps = wiaCapabilities(MFP);
  const flatbed = wiaCapabilities({ name: 'Flatbed', bedWidth: 8500, bedHeight: 11700 });
  unsupported(() => wiaScanPlan({ source: 'adf', colorMode: 'RGB24', resolution: 300 }, flatbed));
  unsupported(() => wiaScanPlan({ source: 'platen', duplex: true, colorMode: 'RGB24', resolution: 300 }, caps));
  unsupported(() => wiaScanPlan({ source: 'adf', duplex: true, colorMode: 'RGB24', resolution: 300 }, wiaCapabilities({ ...MFP, documentHandling: 3 })));
  unsupported(() => wiaScanPlan({ source: 'platen', colorMode: 'RGB48', resolution: 300 }, caps));
  unsupported(() => wiaScanPlan({ source: 'platen', colorMode: 'RGB24', resolution: 250 }, caps));
  unsupported(() => wiaScanPlan({ source: 'platen', colorMode: 'RGB24', resolution: 300, documentFormat: 'application/pdf' }, caps));
  unsupported(() => wiaScanPlan({ source: 'platen', colorMode: 'RGB24', resolution: 300 }, wiaCapabilities({ ...MFP, dataType: { values: [2] } })));
});

test('wiaErrorCode maps WIA HRESULTs, signed or unsigned', () => {
  const cases: [number, string][] = [
    [0x80210003, 'scan.adfEmpty'],
    [0x80210002, 'scan.adfJam'],
    [0x80210004, 'scan.adfJam'],
    [0x80210016, 'scan.coverOpen'],
    [0x80210006, 'scan.busy'],
    [0x80210007, 'scan.busy'],
    [0x80210005, 'scan.unreachable'],
    [0x8021000a, 'scan.unreachable'],
    [0x80210015, 'scan.unreachable'],
    [0x80210064, 'scan.cancelled'],
    [0x80210001, 'scan.device'],
    [0x80004005, 'scan.device'],
    [0, 'scan.device'],
    [Number.NaN, 'scan.device'],
  ];
  for (const [hr, code] of cases) {
    assert.equal(wiaErrorCode(hr), code, hr.toString(16));
    if (Number.isFinite(hr)) assert.equal(wiaErrorCode(hr | 0), code, `signed ${hr.toString(16)}`);
  }
  assert.equal(wiaErrorCode(-2145320957), 'scan.adfEmpty');
  assert.equal(isWiaPaperEmpty(-2145320957), true);
  assert.equal(isWiaPaperEmpty(0x80210003), true);
  assert.equal(isWiaPaperEmpty(0x80210002), false);
});
