/**
 * Scan profiles: stored shape and sanitizing, applying a profile with the
 * device fallback, "modified" detection, built-in starting profiles; PNG
 * resolution chunk and the files of a save to folder.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCapabilities } from '../../src/core/scan/index.ts';
import {
  DEFAULT_SCAN_PREFS,
  MAX_SCAN_PROFILES,
  sanitizeScanPrefs,
  sanitizeScanProfile,
  sanitizeScanProfiles,
  type ScanProfile,
} from '../../src/shared/scan.ts';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../src/shared/settings.ts';
import { applyProfile, builtinProfiles, isProfileModified, makeProfile, newProfileId, sameDevice, stateOf } from '../../src/renderer/src/scan/profiles.ts';
import { crc32, setPngDpi } from '../../src/renderer/src/scan/png.ts';
import { scannedPagesToFiles } from '../../src/renderer/src/scan/scanDocument.ts';
import { fixture, PAGE_JPEG } from './fake-escl.ts';

const LASER = parseCapabilities(fixture('capabilities-laser-mfp.xml'));

function profile(over: Partial<ScanProfile> = {}): ScanProfile {
  return {
    id: 'p1',
    name: 'Docs',
    ...stateOf(DEFAULT_SCAN_PREFS),
    target: 'folder',
    format: 'pdf',
    folder: '',
    fileName: 'Scan',
    openAfter: false,
    openFolderAfter: true,
    device: null,
    ...over,
  };
}

test('old settings files load unchanged: new fields take their defaults', () => {
  const old = { deviceUrl: 'http://h:8080/eSCL', deviceId: '', deviceLabel: '', source: 'adfDuplex', colorMode: 'Grayscale8', resolution: 600, pageSize: 'Legal', contentType: 'Text', intent: '', target: 'append' };
  const loaded = sanitizeSettings({ scan: old }).scan!;
  assert.deepEqual(loaded, { ...DEFAULT_SCAN_PREFS, ...old });
  assert.deepEqual(loaded.profiles, []);
  assert.equal(loaded.profileId, '');
  assert.equal(loaded.profilesSeeded, false);
  assert.equal(loaded.format, 'pdf');
  assert.equal(loaded.fileName, '');
  assert.deepEqual(DEFAULT_SETTINGS.scan, DEFAULT_SCAN_PREFS);
});

test('sanitizeScanPrefs: destination fields, profile list and selection', () => {
  const p = profile();
  const out = sanitizeScanPrefs({ target: 'folder', format: 'png', folder: 'C:\\Scans', fileName: 'Scan {date}', openAfter: true, profiles: [p], profileId: 'p1', profilesSeeded: true, junk: 1 });
  assert.deepEqual(out, { target: 'folder', format: 'png', folder: 'C:\\Scans', fileName: 'Scan {date}', openAfter: true, profiles: [p], profileId: 'p1', profilesSeeded: true });
  assert.deepEqual(sanitizeScanPrefs({ format: 'gif', folder: 'a\u0000b', fileName: 5, openAfter: 'yes', profiles: 'x', profileId: '../x', profilesSeeded: 1 }), {});
  assert.deepEqual(sanitizeScanPrefs({ folder: 'x'.repeat(2000) }), {});
});

test('openFolderAfter: on by default, also for older prefs and profiles; off round-trips', () => {
  assert.equal(DEFAULT_SCAN_PREFS.openFolderAfter, true);
  assert.equal(DEFAULT_SETTINGS.scan.openFolderAfter, true);
  // Stored by an older version: no such field.
  const { openFolderAfter: _gone, ...oldProfile } = profile();
  assert.equal(sanitizeScanProfile(oldProfile)?.openFolderAfter, true);
  const loaded = sanitizeSettings({ scan: { target: 'folder', format: 'png', profiles: [oldProfile] } }).scan!;
  assert.equal(loaded.openFolderAfter, true);
  assert.equal(loaded.profiles[0]?.openFolderAfter, true);
  // Switched off: kept.
  assert.deepEqual(sanitizeScanPrefs({ openFolderAfter: false }), { openFolderAfter: false });
  assert.equal(sanitizeSettings({ scan: { openFolderAfter: false } }).scan?.openFolderAfter, false);
  assert.equal(sanitizeScanProfile(profile({ openFolderAfter: false }))?.openFolderAfter, false);
  assert.deepEqual(sanitizeScanPrefs({ openFolderAfter: 'no' }), {});
  assert.equal(stateOf(profile({ openFolderAfter: false })).openFolderAfter, false);
  assert.equal(makeProfile('p9', 'X', stateOf(profile({ openFolderAfter: false })), null).openFolderAfter, false);
});

test('sanitizeScanProfile: id and name required, invalid values fall back, unknown fields dropped', () => {
  assert.equal(sanitizeScanProfile({ id: 'p1' }), null);
  assert.equal(sanitizeScanProfile({ id: 'bad id!', name: 'x' }), null);
  assert.equal(sanitizeScanProfile({ id: 'p1', name: '   ' }), null);
  const p = sanitizeScanProfile({ id: 'p1', name: '  A\nB  ', resolution: -5, source: 'camera', target: 'print', format: 'jpeg', extra: true, device: { url: 'http://u:p@h/' } })!;
  assert.equal(p.name, 'A B');
  assert.equal(p.resolution, DEFAULT_SCAN_PREFS.resolution);
  assert.equal(p.source, DEFAULT_SCAN_PREFS.source);
  assert.equal(p.target, 'new');
  assert.equal(p.format, 'jpeg');
  assert.equal(p.device, null);
  assert.ok(!('extra' in p));
  assert.equal(sanitizeScanProfile({ id: 'p1', name: 'x'.repeat(100) })!.name.length, 60);
  const pinned = sanitizeScanProfile({ id: 'p2', name: 'P', device: { url: 'http://127.0.0.1:18080/eSCL', id: 'uuid:abc', label: 'Fake', more: 1 } })!;
  assert.deepEqual(pinned.device, { url: 'http://127.0.0.1:18080/eSCL', id: 'uuid:abc', label: 'Fake' });
});

test('sanitizeScanProfiles: duplicates dropped, list capped', () => {
  const many = Array.from({ length: MAX_SCAN_PROFILES + 10 }, (_v, i) => profile({ id: `p${i}` }));
  assert.equal(sanitizeScanProfiles(many).length, MAX_SCAN_PROFILES);
  assert.deepEqual(sanitizeScanProfiles([profile(), profile({ name: 'dup' }), null, 'x']).map((p) => p.name), ['Docs']);
});

test('builtin profiles: localized names, folder target, plain "Scan" name, distinct ids', () => {
  let n = 0;
  const list = builtinProfiles({ colorPdf: 'Renkli PDF', grayPdf: 'Gri PDF', photoJpeg: 'Fotoğraf', idCardPdf: 'Kimlik', passportPdf: 'Pasaport' }, () => `b${++n}`);
  assert.deepEqual(list.map((p) => [p.id, p.name, p.format, p.resolution, p.colorMode, p.source]), [
    ['b1', 'Renkli PDF', 'pdf', 300, 'RGB24', 'adfSimplex'],
    ['b2', 'Gri PDF', 'pdf', 200, 'Grayscale8', 'adfSimplex'],
    ['b3', 'Fotoğraf', 'jpeg', 600, 'RGB24', 'platen'],
    ['b4', 'Kimlik', 'pdf', 300, 'RGB24', 'platen'],
    ['b5', 'Pasaport', 'pdf', 300, 'RGB24', 'platen'],
  ]);
  assert.deepEqual(list.map((p) => p.docType), ['standard', 'standard', 'standard', 'idCard', 'passport']);
  for (const p of list) {
    assert.equal(p.target, 'folder');
    assert.equal(p.fileName, 'Scan');
    assert.equal(p.folder, '');
    assert.equal(p.device, null);
    assert.deepEqual(sanitizeScanProfile(JSON.parse(JSON.stringify(p))), p);
  }
});

test('applyProfile falls back through reconcileChoice for what the device lacks', () => {
  // 4800 dpi and an unknown color mode: nearest resolution and a sensible color.
  const want = profile({ resolution: 4800, colorMode: 'CMYK32', source: 'adfDuplex', contentType: 'Hologram' });
  const got = applyProfile(want, LASER, false);
  const sources = Object.keys(LASER.sources);
  assert.ok(sources.includes(got.source));
  assert.notEqual(got.resolution, 4800);
  assert.ok(['RGB24', 'Grayscale8'].includes(got.colorMode));
  assert.equal(got.contentType, '');
  // Without a device the profile is applied as stored.
  assert.equal(applyProfile(want, null, false).resolution, 4800);
  // Append / insert need an open document.
  assert.equal(applyProfile(profile({ target: 'append' }), null, false).target, 'new');
  assert.equal(applyProfile(profile({ target: 'append' }), null, true).target, 'append');
});

test('isProfileModified: compares with the reconciled profile; folder fields only for the folder target', () => {
  const p = profile({ resolution: 4800 });
  const applied = applyProfile(p, LASER, false);
  assert.equal(isProfileModified(p, applied, LASER, false), false, 'the fallback itself is not a change');
  assert.equal(isProfileModified(p, { ...applied, colorMode: applied.colorMode === 'RGB24' ? 'Grayscale8' : 'RGB24' }, LASER, false), true);
  assert.equal(isProfileModified(p, { ...applied, format: 'png' }, LASER, false), true);
  assert.equal(isProfileModified(p, { ...applied, fileName: 'Scan {date}' }, LASER, false), true);
  assert.equal(isProfileModified(p, { ...applied, folder: 'C:\\Other' }, LASER, false), true);
  assert.equal(isProfileModified(p, { ...applied, openAfter: true }, LASER, false), true);
  assert.equal(isProfileModified(p, { ...applied, target: 'new' }, LASER, false), true);
  // '' and the default template are the same name.
  assert.equal(isProfileModified(profile({ fileName: '' }), { ...applyProfile(profile({ fileName: '' }), null, false), fileName: 'Scan' }, null, false), false);
  // A document target ignores the (hidden) folder fields.
  const doc = profile({ target: 'new' });
  assert.equal(isProfileModified(doc, { ...applyProfile(doc, null, false), format: 'jpeg', folder: 'X' }, null, false), false);
  // "open after saving" only matters for PDF.
  const jpg = profile({ format: 'jpeg' });
  assert.equal(isProfileModified(jpg, { ...applyProfile(jpg, null, false), openAfter: true }, null, false), false);
  // "open the folder afterwards" matters for every format of the folder target, not for a document target.
  const png = profile({ format: 'png' });
  assert.equal(isProfileModified(png, applyProfile(png, null, false), null, false), false);
  assert.equal(isProfileModified(png, { ...applyProfile(png, null, false), openFolderAfter: false }, null, false), true);
  assert.equal(isProfileModified(p, { ...applied, openFolderAfter: false }, LASER, false), true);
  assert.equal(isProfileModified(doc, { ...applyProfile(doc, null, false), openFolderAfter: false }, null, false), false);
});

test('makeProfile / newProfileId / sameDevice', () => {
  const ids = new Set<string>();
  const list: { id: string }[] = [];
  for (let i = 0; i < 50; i++) {
    const id = newProfileId(list);
    assert.match(id, /^[A-Za-z0-9_-]{1,40}$/);
    assert.ok(!ids.has(id));
    ids.add(id);
    list.push({ id });
  }
  const made = makeProfile('x1', '  My\tprofile ', stateOf(DEFAULT_SCAN_PREFS), null);
  assert.equal(made.name, 'My profile');
  const dev = { url: 'http://127.0.0.1:18080/eSCL', id: 'uuid:1', label: 'Fake' };
  assert.equal(sameDevice(dev, { url: 'http://other/eSCL', id: 'uuid:1' }), true);
  assert.equal(sameDevice(dev, { url: dev.url, id: 'uuid:2' }), false);
  assert.equal(sameDevice({ ...dev, id: '' }, { url: dev.url, id: '' }), true);
  assert.equal(sameDevice({ ...dev, id: '' }, { url: null, id: '' }), false);
});

test('setPngDpi inserts a valid pHYs chunk after IHDR', () => {
  // Minimal 1x1 PNG.
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const out = setPngDpi(png, 300);
  assert.equal(out.length, png.length + 21);
  const at = 8 + 25; // signature + IHDR chunk
  assert.equal(Buffer.from(out.subarray(at + 4, at + 8)).toString('latin1'), 'pHYs');
  const view = new DataView(out.buffer, out.byteOffset);
  assert.equal(view.getUint32(at + 8), Math.round(300 / 0.0254));
  assert.equal(out[at + 16], 1);
  assert.equal(view.getUint32(at + 17), crc32(out.subarray(at + 4, at + 17)));
  // Replacing an existing pHYs keeps a single one.
  const twice = setPngDpi(out, 600);
  assert.equal(twice.length, out.length);
  assert.equal(new DataView(twice.buffer, twice.byteOffset).getUint32(at + 8), Math.round(600 / 0.0254));
  // Not a PNG: unchanged.
  assert.equal(setPngDpi(PAGE_JPEG, 300), PAGE_JPEG);
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('scannedPagesToFiles: PDF = one file; JPEG = scanner bytes unchanged; PNG via converter; PDF pages cannot become images', async () => {
  const page = { bytes: PAGE_JPEG, contentType: 'image/jpeg', dpi: 300 };
  const toPng = async (_j: Uint8Array, dpi: number) => new Uint8Array([dpi]);
  const pdf = await scannedPagesToFiles([page, page], 'pdf', toPng);
  assert.equal(pdf.length, 1);
  assert.equal(Buffer.from(pdf[0]!.subarray(0, 5)).toString('latin1'), '%PDF-');
  const jpgs = await scannedPagesToFiles([page, page], 'jpeg', toPng);
  assert.equal(jpgs.length, 2);
  assert.equal(jpgs[0], PAGE_JPEG);
  assert.deepEqual(await scannedPagesToFiles([page], 'png', toPng), [new Uint8Array([300])]);
  const pdfPage = { bytes: pdf[0]!, contentType: 'application/pdf', dpi: 300 };
  await assert.rejects(scannedPagesToFiles([pdfPage], 'jpeg', toPng), (e: { code?: string }) => e.code === 'scan.unsupported');
});
