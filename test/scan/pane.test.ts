/**
 * Scan dialog preview pane: what is shown large after a preview, a scan, a
 * removal, a delivery and a scanner change; which pending pages may be
 * removed per document type; when images may be made; stable page keys.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PREVIEW_SELECTION,
  canRemovePending,
  createObjectKeys,
  fitSize,
  itemKey,
  paneReducer,
  panePaused,
  pageImageSize,
  physicalSize,
  resolveLarge,
  type PaneEvent,
  type PaneSelection,
} from '../../src/renderer/src/scan/scanPane.ts';
import { docPrompt } from '../../src/renderer/src/scan/scanDocFlow.ts';
import { EMPTY_PREVIEW, previewReducer, type PreviewFrame, type PreviewState } from '../../src/renderer/src/scan/scanPreview.ts';
import type { ScannedPageData } from '../../src/shared/scan.ts';
import { PAGE_JPEG } from './fake-escl.ts';

const frame = (image: string): PreviewFrame<string> => ({
  image,
  width: 638,
  height: 877,
  dpi: 75,
  deviceUrl: 'http://a/eSCL',
  ms: 500,
  detection: { method: 'outline', reliable: true, empty: false, touchesEdge: false, confidence: 1, mm: { cx: 90, cy: 110, width: 86, height: 54 }, rect: { cx: 266, cy: 325, width: 254, height: 160, angle: 0 } },
});

/** The dialog in miniature: pending keys, the preview state and the pane selection, driven by the same events. */
class Model {
  keys: string[] = [];
  preview: PreviewState<string> = EMPTY_PREVIEW;
  sel: PaneSelection = PREVIEW_SELECTION;
  private n = 0;
  private pane(e: PaneEvent): void {
    this.sel = paneReducer(this.sel, e);
  }
  runPreview(image: string): void {
    this.preview = previewReducer(previewReducer(this.preview, { type: 'start' }), { type: 'done', frame: frame(image) });
    this.pane({ type: 'preview' });
  }
  scan(count = 1): string[] {
    const added = Array.from({ length: count }, () => `p${++this.n}`);
    this.keys = [...this.keys, ...added];
    this.preview = previewReducer(this.preview, { type: 'scanned' });
    this.pane({ type: 'scanned', added });
    return added;
  }
  /** One glass page; its key. */
  scan1(): string {
    return this.scan(1)[0] as string;
  }
  remove(key: string): void {
    const before = this.keys;
    this.keys = before.filter((k) => k !== key);
    this.pane({ type: 'removed', key, before });
  }
  select(sel: PaneSelection): void {
    this.pane({ type: 'select', selection: sel });
  }
  deliver(): void {
    this.keys = [];
  }
  device(url: string | null): void {
    this.preview = previewReducer(this.preview, { type: 'device', deviceUrl: url });
  }
  get large() {
    return resolveLarge(this.sel, this.keys, !!this.preview.frame);
  }
}

test('pane: empty, then the preview, then the scanned page replaces it', () => {
  const m = new Model();
  assert.deepEqual(m.large, { kind: 'empty' });
  m.runPreview('u1');
  assert.deepEqual(m.large, { kind: 'preview' });
  const p1 = m.scan1();
  assert.deepEqual(m.large, { kind: 'page', key: p1 }, 'scan without a newer preview shows the page');
  assert.equal(m.preview.frame, null, 'the preview frame is dropped by the scan (no stale state)');
});

test('pane: scan without preview shows the page; each new scan shows its last page', () => {
  const m = new Model();
  const p1 = m.scan1();
  assert.deepEqual(m.large, { kind: 'page', key: p1 });
  m.scan();
  const p3 = m.scan1();
  assert.deepEqual(m.large, { kind: 'page', key: p3 });
  // A feeder job of several pages: its last page.
  const feeder = m.scan(4);
  assert.deepEqual(m.large, { kind: 'page', key: feeder[3] as string });
});

test('pane: a preview between pages is shown until a page is picked or the next scan', () => {
  const m = new Model();
  const p1 = m.scan1();
  m.runPreview('u2');
  assert.deepEqual(m.large, { kind: 'preview' });
  m.select({ kind: 'page', key: p1 });
  assert.deepEqual(m.large, { kind: 'page', key: p1 });
  m.select({ kind: 'preview' });
  assert.deepEqual(m.large, { kind: 'preview' }, 'the strip tile brings the preview back');
  const p2 = m.scan1();
  assert.deepEqual(m.large, { kind: 'page', key: p2 });
  // The preview tile is gone with the frame: selecting it shows the last page.
  m.select({ kind: 'preview' });
  assert.deepEqual(m.large, { kind: 'page', key: p2 });
});

test('pane: three pages, remove the middle one while shown; neighbours and order', () => {
  const m = new Model();
  const [p1, p2, p3] = [m.scan1(), m.scan1(), m.scan1()];
  m.select({ kind: 'page', key: p2 });
  m.remove(p2);
  assert.deepEqual(m.keys, [p1, p3], 'scan order kept');
  assert.deepEqual(m.large, { kind: 'page', key: p3 }, 'the next page');
  m.remove(p3);
  assert.deepEqual(m.large, { kind: 'page', key: p1 }, 'at the end: the previous page');
  // Removing a page that is not shown keeps the view.
  const p4 = m.scan1();
  m.select({ kind: 'page', key: p1 });
  m.remove(p4);
  assert.deepEqual(m.large, { kind: 'page', key: p1 });
  m.remove(p1);
  assert.deepEqual(m.large, { kind: 'empty' }, 'no page and no preview');
});

test('pane: removing the last page brings back a preview taken after it', () => {
  const m = new Model();
  const p1 = m.scan1();
  m.runPreview('u3');
  m.select({ kind: 'page', key: p1 });
  m.remove(p1);
  assert.deepEqual(m.large, { kind: 'preview' });
});

test('pane: delivery empties the strip; a scanner change drops only the preview', () => {
  const m = new Model();
  m.scan();
  m.scan();
  m.deliver();
  assert.deepEqual(m.large, { kind: 'empty' });
  m.runPreview('u4');
  const p = m.scan1();
  m.runPreview('u5');
  m.device('http://b/eSCL');
  assert.equal(m.preview.frame, null);
  assert.deepEqual(m.large, { kind: 'page', key: p }, 'pending pages stay with a scanner change');
  m.device('http://b/eSCL');
  m.deliver();
  assert.deepEqual(m.large, { kind: 'empty' });
});

test('pane: an unknown or removed selection falls back to the last page', () => {
  assert.deepEqual(resolveLarge({ kind: 'page', key: 'gone' }, ['a', 'b'], true), { kind: 'page', key: 'b' });
  assert.deepEqual(resolveLarge({ kind: 'page', key: 'gone' }, [], true), { kind: 'preview' });
  assert.deepEqual(resolveLarge({ kind: 'page', key: 'gone' }, [], false), { kind: 'empty' });
  assert.equal(paneReducer(PREVIEW_SELECTION, { type: 'scanned', added: [] }), PREVIEW_SELECTION, 'a scan with no page changes nothing');
});

test('removal rules: Standard and passport any page; ID card only the last item', () => {
  for (let i = 0; i < 3; i++) {
    assert.equal(canRemovePending('standard', i, 3), true);
    assert.equal(canRemovePending('passport', i, 3), true);
  }
  assert.equal(canRemovePending('idCard', 0, 3), false, 'side 1 of card 1 would pair side 2 with the next card');
  assert.equal(canRemovePending('idCard', 1, 3), false);
  assert.equal(canRemovePending('idCard', 2, 3), true, 'side 1 of card 2: scan it again');
  assert.equal(canRemovePending('idCard', 0, 1), true, 'only side 1: back to the start');
  for (const bad of [-1, 3, 1.5, Number.NaN]) assert.equal(canRemovePending('standard', bad, 3), false);
  // After removing the last item the prompt matches what is left.
  assert.equal(docPrompt('idCard', 2 - 1), 'idSide2', 'side 2 removed: turn the card and scan side 2 again');
  assert.equal(docPrompt('idCard', 3 - 1), 'idMore', 'side 1 of card 2 removed: a complete card is left');
  assert.equal(docPrompt('idCard', 1 - 1), 'idSide1');
});

test('images are made only while the dialog waits for the user', () => {
  for (const p of ['idle', 'connecting', 'review', 'layout']) assert.equal(panePaused(p), true, p);
  for (const p of ['scanning', 'previewing', 'cleaning', 'analysing', 'finishing']) assert.equal(panePaused(p), false, p);
});

test('page keys are stable per object; item keys by id', () => {
  const key = createObjectKeys();
  const a = { bytes: new Uint8Array(1) };
  const b = { bytes: new Uint8Array(1) };
  assert.equal(key(a), key(a));
  assert.notEqual(key(a), key(b));
  assert.equal(itemKey(7), 'd7');
  assert.notEqual(key(a), itemKey(1));
});

test('sizes: scaled down only, aspect kept; physical proportions use both resolutions', () => {
  assert.deepEqual(fitSize(5100, 7020, 160), { width: 116, height: 160 });
  assert.deepEqual(fitSize(48, 32, 160), { width: 48, height: 32 }, 'never enlarged');
  assert.deepEqual(fitSize(0, 0, 160), { width: 1, height: 1 });
  assert.deepEqual(physicalSize(600, 300, 300, 150), { width: 2, height: 2 });
  assert.deepEqual(physicalSize(600, 300, 300), { width: 2, height: 1 });
});

test('page image size: JPEG read from the header; a device PDF page has none (placeholder)', () => {
  const jpeg: ScannedPageData = { bytes: PAGE_JPEG, contentType: 'image/jpeg', dpi: 75 };
  assert.deepEqual(pageImageSize(jpeg), { width: 48, height: 32 });
  const pdf: ScannedPageData = { bytes: new TextEncoder().encode('%PDF-1.4\n%%EOF'), contentType: 'application/pdf', dpi: 300 };
  assert.equal(pageImageSize(pdf), null);
  assert.equal(pageImageSize({ bytes: new Uint8Array([0xff, 0xd8, 0xff]), contentType: 'image/jpeg', dpi: 300 }), null, 'truncated');
});
