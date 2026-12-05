/**
 * Scan dialog preview: when it is offered, the request (glass, whole area,
 * low resolution, Preview intent), the rule that a preview never becomes a
 * pending page, and the state rules (dropped by a real scan, gone with
 * another scanner, cancel keeps the previous frame, images released).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCapabilities, type InputSourceCaps, type ScannerCapabilities } from '../../src/core/scan/index.ts';
import { toScanSettings } from '../../src/renderer/src/scan/options.ts';
import {
  EMPTY_PREVIEW,
  acceptScanResult,
  freshFrame,
  previewAvailability,
  previewChoice,
  previewReducer,
  previewResolution,
  releasedImage,
  type PreviewFrame,
  type PreviewState,
} from '../../src/renderer/src/scan/scanPreview.ts';
import type { ScanJobResult, ScannedPageData } from '../../src/shared/scan.ts';
import { fixture } from './fake-escl.ts';

const LASER = parseCapabilities(fixture('capabilities-laser-mfp.xml'));

function withGlass(patch: Partial<InputSourceCaps>): ScannerCapabilities {
  const caps = structuredClone(LASER);
  caps.sources.platen = { ...(caps.sources.platen as InputSourceCaps), ...patch };
  return caps;
}

test('availability: glass only; feeder, no glass and no JPEG are refused', () => {
  assert.equal(previewAvailability(LASER, 'platen'), 'ok');
  assert.equal(previewAvailability(LASER, 'adfSimplex'), 'feeder');
  assert.equal(previewAvailability(LASER, 'adfDuplex'), 'feeder');
  const noGlass = structuredClone(LASER);
  delete noGlass.sources.platen;
  assert.equal(previewAvailability(noGlass, 'adfSimplex'), 'noGlass');
  assert.equal(previewAvailability(withGlass({ documentFormats: ['application/pdf'] }), 'platen'), 'noFormat');
  assert.equal(previewAvailability(withGlass({ documentFormats: [] }), 'platen'), 'ok', 'formats not reported: try');
});

test('resolution: the lowest offered at or above 75 dpi', () => {
  assert.equal(previewResolution([75, 100, 150, 300, 600, 1200]), 75);
  assert.equal(previewResolution([300, 100, 150]), 100);
  assert.equal(previewResolution([150, 300]), 150);
  assert.equal(previewResolution([50, 60]), 60);
  assert.equal(previewResolution([]), 75);
});

test('request: glass, whole area, colour, 75 dpi, Preview intent when listed', () => {
  const choice = previewChoice(LASER)!;
  assert.deepEqual(choice, { source: 'platen', colorMode: 'RGB24', resolution: 75, pageSize: 'full', contentType: '', intent: 'Preview' });
  const settings = toScanSettings(LASER, choice);
  assert.equal(settings.source, 'platen');
  assert.equal(settings.region, undefined, 'whole glass');
  assert.equal(settings.intent, 'Preview');
  assert.equal(settings.resolution, 75);
  // A device without the Preview intent and colour: device default intent, greyscale.
  const plain = withGlass({ intents: ['Document'], colorModes: ['Grayscale8', 'BlackAndWhite1'] });
  assert.deepEqual(previewChoice(plain), { source: 'platen', colorMode: 'Grayscale8', resolution: 75, pageSize: 'full', contentType: '', intent: '' });
  const noGlass = structuredClone(LASER);
  delete noGlass.sources.platen;
  assert.equal(previewChoice(noGlass), null);
});

const page = (n: number, contentType = 'image/jpeg'): ScannedPageData => ({ bytes: new Uint8Array([n]), contentType, dpi: 75 });

test('a preview never becomes a pending page; scanned pages do', () => {
  const pending = [page(1), page(2)];
  const job: ScanJobResult = { pages: [page(3)], regionClamped: false };
  const prev = acceptScanResult('preview', pending, job);
  assert.equal(prev.pending, pending, 'the very same list');
  assert.deepEqual(pending.map((p) => p.bytes[0]), [1, 2]);
  assert.equal(prev.preview, job.pages[0]);
  const scanned = acceptScanResult('pages', pending, job);
  assert.deepEqual(scanned.pending.map((p) => p.bytes[0]), [1, 2, 3]);
  assert.equal(scanned.preview, null);
  // A device that sends a PDF instead: no preview image, still nothing pending added.
  const pdf = acceptScanResult('preview', [], { pages: [page(4, 'application/pdf')], regionClamped: false });
  assert.equal(pdf.preview, null);
  assert.deepEqual(pdf.pending, []);
});

const frame = (image: string, deviceUrl = 'http://a/eSCL'): PreviewFrame<string> => ({
  image,
  width: 638,
  height: 877,
  dpi: 75,
  deviceUrl,
  ms: 900,
  detection: { method: 'outline', reliable: true, empty: false, touchesEdge: false, confidence: 1, mm: { cx: 90, cy: 110, width: 94, height: 67 }, rect: { cx: 266, cy: 325, width: 278, height: 198, angle: 5 } },
});

test('state: shown after a preview, dropped by a real scan, gone with another scanner', () => {
  let s: PreviewState<string> = EMPTY_PREVIEW;
  s = previewReducer(s, { type: 'start' });
  assert.equal(s.running, true);
  assert.equal(freshFrame(s), null);
  s = previewReducer(s, { type: 'done', frame: frame('u1') });
  assert.equal(freshFrame(s)?.image, 'u1');
  // A real scan: the glass may hold something else now; the pane shows the scanned pages instead.
  const afterScan = previewReducer(s, { type: 'scanned' });
  assert.equal(afterScan.frame, null);
  assert.equal(releasedImage(s, afterScan), 'u1', 'image freed');
  assert.equal(freshFrame(afterScan), null, 'no suggestion after a scan');
  assert.equal(previewReducer(afterScan, { type: 'scanned' }), afterScan);
  // A new preview is shown again.
  const again = previewReducer(previewReducer(afterScan, { type: 'start' }), { type: 'done', frame: frame('u2') });
  assert.equal(freshFrame(again)?.image, 'u2');
  assert.equal(releasedImage(afterScan, again), null);
  // Same scanner reconnected: kept. Another scanner: dropped and released.
  assert.equal(previewReducer(again, { type: 'device', deviceUrl: 'http://a/eSCL' }), again);
  const other = previewReducer(again, { type: 'device', deviceUrl: 'http://b/eSCL' });
  assert.equal(other.frame, null);
  assert.equal(releasedImage(again, other), 'u2');
  assert.equal(previewReducer(again, { type: 'device', deviceUrl: null }).frame, null);
});

test('state: cancel or failure keeps the previous frame; closing drops it', () => {
  const ready = previewReducer<string>(EMPTY_PREVIEW, { type: 'done', frame: frame('u1') });
  for (const type of ['cancelled', 'failed'] as const) {
    const s = previewReducer(previewReducer(ready, { type: 'start' }), { type });
    assert.equal(s.running, false);
    assert.equal(s.frame?.image, 'u1');
    assert.equal(releasedImage(ready, s), null);
  }
  const closed = previewReducer(ready, { type: 'closed' });
  assert.deepEqual(closed, { running: false, frame: null });
  assert.equal(releasedImage(ready, closed), 'u1');
  assert.equal(releasedImage(EMPTY_PREVIEW as PreviewState<string>, ready), null);
});
