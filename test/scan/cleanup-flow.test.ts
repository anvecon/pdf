/**
 * How the scan dialog uses cleanup: glass pages are never removed as blank,
 * runs of glass / feeder pages keep their order, pages the user keeps after
 * review go back in place, and the result note.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CleanupResult } from '../../src/renderer/src/scan/scanCleanup.ts';
import {
  cleanScanPages,
  cleanupForRun,
  cleanupNotes,
  needsBlankReview,
  pagesToDeliver,
  summarizeCleanup,
  toggleKeep,
  type PageCleaner,
} from '../../src/renderer/src/scan/scanCleanupFlow.ts';
import { DEFAULT_SCAN_PREFS, sanitizeScanPrefs, type ScanCleanup, type ScannedPageData } from '../../src/shared/scan.ts';
import { applyProfile, builtinProfiles, cleanupOf, isProfileModified, makeProfile, stateOf } from '../../src/renderer/src/scan/profiles.ts';

/** Page i; byte 0 = 0 marks a "blank" page for the stub cleaner. */
const page = (i: number, blank = false): ScannedPageData => ({ bytes: new Uint8Array([blank ? 0 : 1, i]), contentType: 'image/jpeg', dpi: 200 });
const tagOf = (p: ScannedPageData): number => p.bytes[1] as number;

const ALL: ScanCleanup = { skipBlank: 'normal', deskew: true, cropToContent: false };

/** Removes "blank" pages when skipping is on, "straightens" the others (new object), records its calls. */
function stubCleaner() {
  const calls: { tags: number[]; options: ScanCleanup }[] = [];
  const clean: PageCleaner = async (pages, options, onProgress) => {
    calls.push({ tags: pages.map(tagOf), options });
    const r: CleanupResult = { pages: [], removedBlank: [], allBlankKept: false, deskewed: 0, cropped: 0, skipped: 0, details: [] };
    pages.forEach((p, i) => {
      onProgress?.(i, pages.length);
      if (options.skipBlank !== 'off' && p.bytes[0] === 0) {
        r.removedBlank.push(i);
        r.details.push({ status: 'removed' });
      } else if (options.deskew) {
        r.pages.push({ ...p, bytes: new Uint8Array([2, tagOf(p)]) });
        r.deskewed++;
        r.details.push({ status: 'changed' });
      } else {
        r.pages.push(p);
        r.details.push({ status: 'unchanged' });
      }
    });
    if (r.removedBlank.length === pages.length) {
      r.removedBlank = [];
      r.allBlankKept = true;
      r.pages = [...pages];
    }
    return r;
  };
  return { clean, calls };
}

test('glass runs never skip blank pages but keep straighten / crop', () => {
  assert.deepEqual(cleanupForRun(ALL, true), { skipBlank: 'off', deskew: true, cropToContent: false });
  assert.equal(cleanupForRun(ALL, false), ALL);
});

test('feeder pages: blank pages removed, indices refer to the input', async () => {
  const { clean } = stubCleaner();
  const pages = [page(0), page(1, true), page(2), page(3, true)];
  const r = await cleanScanPages(pages, [false, false, false, false], ALL, clean);
  assert.deepEqual(r.removedBlank, [1, 3]);
  assert.deepEqual(r.pages.map(tagOf), [0, 2]);
  assert.equal(r.details.length, 4);
  assert.ok(needsBlankReview(r));
});

test('glass pages scanned one by one are never removed, even when they look blank', async () => {
  const { clean, calls } = stubCleaner();
  const pages = [page(0, true), page(1), page(2, true)];
  const r = await cleanScanPages(pages, [true, true, true], ALL, clean);
  assert.deepEqual(r.removedBlank, []);
  assert.deepEqual(r.pages.map(tagOf), [0, 1, 2]);
  assert.equal(calls[0]?.options.skipBlank, 'off');
  assert.equal(r.deskewed, 3);
  assert.equal(needsBlankReview(r), false);
});

test('glass with only blank skipping on: the pages are not even analysed', async () => {
  const { clean, calls } = stubCleaner();
  const pages = [page(0, true), page(1)];
  const r = await cleanScanPages(pages, [true, true], { skipBlank: 'high', deskew: false, cropToContent: false }, clean);
  assert.equal(calls.length, 0);
  assert.equal(r.pages[0], pages[0]);
  assert.equal(r.pages[1], pages[1]);
});

test('mixed glass and feeder pages: runs in order, indices and progress offset', async () => {
  const { clean, calls } = stubCleaner();
  const pages = [page(0, true), page(1, true), page(2), page(3, true), page(4, true)];
  const progress: [number, number][] = [];
  const r = await cleanScanPages(pages, [true, false, false, true, true], ALL, clean, (d, t) => progress.push([d, t]));
  assert.deepEqual(calls.map((c) => [c.tags, c.options.skipBlank]), [
    [[0], 'off'],
    [[1, 2], 'normal'],
    [[3, 4], 'off'],
  ]);
  assert.deepEqual(r.removedBlank, [1]);
  assert.deepEqual(r.pages.map(tagOf), [0, 2, 3, 4]);
  assert.deepEqual(progress[progress.length - 1], [5, 5]);
  assert.ok(progress.every(([d, t]) => t === 5 && d >= 0 && d <= 5));
  assert.deepEqual(progress.slice(0, -1).map(([d]) => d), [0, 1, 2, 3, 4]);
});

test('every feeder page blank: all kept, reported', async () => {
  const { clean } = stubCleaner();
  const pages = [page(0, true), page(1, true)];
  const r = await cleanScanPages(pages, [false, false], { ...ALL, deskew: false }, clean);
  assert.equal(r.allBlankKept, true);
  assert.deepEqual(r.pages, pages);
  assert.deepEqual(cleanupNotes(summarizeCleanup(r, new Set())), [{ key: 'scanNoteAllBlank' }]);
});

test('a cleaner returning an inconsistent result is an error (the dialog falls back to the scan)', async () => {
  const bad: PageCleaner = async (pages) => ({ pages: [], removedBlank: [], allBlankKept: false, deskewed: 0, cropped: 0, skipped: 0, details: pages.map(() => ({ status: 'unchanged' as const })) });
  await assert.rejects(cleanScanPages([page(0)], [false], ALL, bad));
});

test('pagesToDeliver: kept blank pages go back in place, as scanned; other pages as cleaned', async () => {
  const { clean } = stubCleaner();
  const pages = [page(0), page(1, true), page(2), page(3, true), page(4)];
  const r = await cleanScanPages(pages, pages.map(() => false), ALL, clean);
  const none = pagesToDeliver(pages, r, new Set());
  assert.deepEqual(none.map(tagOf), [0, 2, 4]);
  assert.ok(none.every((p) => p.bytes[0] === 2), 'cleaned pages');
  const one = pagesToDeliver(pages, r, new Set([3]));
  assert.deepEqual(one.map(tagOf), [0, 2, 3, 4]);
  assert.equal(one[2], pages[3], 'the restored page is the scanned page');
  const all = pagesToDeliver(pages, r, new Set(r.removedBlank));
  assert.deepEqual(all.map(tagOf), [0, 1, 2, 3, 4]);
  // An index that was not removed changes nothing.
  assert.deepEqual(pagesToDeliver(pages, r, new Set([0])).map(tagOf), [0, 2, 4]);
});

test('pagesToDeliver rejects a result that does not belong to the pages', () => {
  const r: CleanupResult = { pages: [page(0)], removedBlank: [], allBlankKept: false, deskewed: 0, cropped: 0, skipped: 0, details: [] };
  assert.throws(() => pagesToDeliver([page(0), page(1)], r, new Set()));
});

test('notes: removed count after review, skipped pages, failure alone', () => {
  const r: CleanupResult = { pages: [], removedBlank: [1, 3, 5], allBlankKept: false, deskewed: 2, cropped: 0, skipped: 1, details: [] };
  assert.deepEqual(cleanupNotes(summarizeCleanup(r, new Set())), [
    { key: 'scanNoteBlankRemoved', count: 3 },
    { key: 'scanNoteSkipped', count: 1 },
  ]);
  assert.deepEqual(cleanupNotes(summarizeCleanup(r, new Set([3]))), [
    { key: 'scanNoteBlankRemoved', count: 2 },
    { key: 'scanNoteSkipped', count: 1 },
  ]);
  assert.deepEqual(cleanupNotes(summarizeCleanup({ ...r, skipped: 0 }, new Set([1, 3, 5]))), []);
  assert.deepEqual(cleanupNotes(summarizeCleanup(null, new Set(), true)), [{ key: 'scanNoteFailed' }]);
  assert.deepEqual(cleanupNotes(summarizeCleanup(null, new Set())), []);
});

test('toggleKeep returns a new set', () => {
  const a = new Set<number>();
  const b = toggleKeep(a, 2);
  assert.deepEqual([...b], [2]);
  assert.equal(a.size, 0);
  assert.deepEqual([...toggleKeep(b, 2)], []);
});

test('dialog option state: cleanup is saved in a profile, applied back and marks it modified', () => {
  const state = { ...stateOf(DEFAULT_SCAN_PREFS), target: 'new' as const, skipBlank: 'high' as const, deskew: true, cropToContent: false };
  const p = makeProfile('p1', 'Duplex', state, null);
  assert.deepEqual(cleanupOf(p), { skipBlank: 'high', deskew: true, cropToContent: false });
  assert.deepEqual(cleanupOf(applyProfile(p, null, false)), { skipBlank: 'high', deskew: true, cropToContent: false });
  assert.equal(isProfileModified(p, state, null, false), false);
  assert.equal(isProfileModified(p, { ...state, skipBlank: 'normal' }, null, false), true);
  assert.equal(isProfileModified(p, { ...state, deskew: false }, null, false), true);
  assert.equal(isProfileModified(p, { ...state, cropToContent: true }, null, false), true);
});

test('last-used cleanup options survive the settings round trip; starting profiles have cleanup off', () => {
  const prefs = sanitizeScanPrefs(JSON.parse(JSON.stringify({ ...DEFAULT_SCAN_PREFS, skipBlank: 'low', deskew: true, cropToContent: true })));
  assert.deepEqual(cleanupOf(prefs), { skipBlank: 'low', deskew: true, cropToContent: true });
  let n = 0;
  for (const b of builtinProfiles({ colorPdf: 'a', grayPdf: 'b', photoJpeg: 'c', idCardPdf: 'd', passportPdf: 'e' }, () => `b${n++}`)) {
    assert.deepEqual(cleanupOf(b), { skipBlank: 'off', deskew: false, cropToContent: false });
  }
});
