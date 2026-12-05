/**
 * Document type in prefs and profiles (sanitising, backwards compatibility,
 * "modified") and the one-time seeding of the new built-in profiles on
 * existing installs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SCAN_PREFS, MAX_SCAN_PROFILES, SCAN_PROFILE_SEED_VERSION, sanitizeScanPrefs, sanitizeScanProfile, type ScanPrefs, type ScanProfile } from '../../src/shared/scan.ts';
import { sanitizeSettings } from '../../src/shared/settings.ts';
import { applyProfile, isProfileModified, layoutOf, makeProfile, seedProfiles, stateOf } from '../../src/renderer/src/scan/profiles.ts';

const NAMES = { colorPdf: 'Renkli', grayPdf: 'Gri', photoJpeg: 'Foto', idCardPdf: 'Kimlik', passportPdf: 'Pasaport' };

function ids(): (used: readonly { id: string }[]) => string {
  let n = 0;
  return () => `s${++n}`;
}

test('docType / passportLayout: sanitised, defaults for old files and profiles', () => {
  assert.equal(DEFAULT_SCAN_PREFS.docType, 'standard');
  assert.equal(DEFAULT_SCAN_PREFS.passportLayout, 'two');
  assert.deepEqual(sanitizeScanPrefs({ docType: 'passport', passportLayout: 'one' }), { docType: 'passport', passportLayout: 'one' });
  assert.deepEqual(sanitizeScanPrefs({ docType: 'visa', passportLayout: 3 }), {});
  // An old settings file (no new fields) loads as Standard.
  const old = sanitizeSettings({ scan: { resolution: 600, profilesSeeded: true } }).scan!;
  assert.equal(old.docType, 'standard');
  assert.equal(old.profilesSeedVersion, 0);
  const oldProfile = sanitizeScanProfile({ id: 'p1', name: 'Eski', resolution: 200 })!;
  assert.deepEqual(layoutOf(oldProfile), { docType: 'standard', passportLayout: 'two' });
  const p = sanitizeScanProfile({ id: 'p2', name: 'Kimlik', docType: 'idCard', passportLayout: 'bogus' })!;
  assert.deepEqual(layoutOf(p), { docType: 'idCard', passportLayout: 'two' });
  // Round trip keeps them.
  const made = makeProfile('p3', 'Pas', { ...stateOf(DEFAULT_SCAN_PREFS), docType: 'passport', passportLayout: 'one' }, null);
  assert.deepEqual(sanitizeScanProfile(JSON.parse(JSON.stringify(made))), made);
  // Seed version: integers 0–1000 only.
  assert.deepEqual(sanitizeScanPrefs({ profilesSeedVersion: 2 }), { profilesSeedVersion: 2 });
  assert.deepEqual(sanitizeScanPrefs({ profilesSeedVersion: -1 }), {});
  assert.deepEqual(sanitizeScanPrefs({ profilesSeedVersion: 1.5 }), {});
});

test('modified: document type and passport layout count; in document modes source, page size and cleanup do not', () => {
  const base = { ...stateOf(DEFAULT_SCAN_PREFS), target: 'folder' as const };
  const id = makeProfile('p1', 'Kimlik', { ...base, source: 'platen', pageSize: 'full', docType: 'idCard' }, null);
  const applied = applyProfile(id, null, false);
  assert.equal(isProfileModified(id, applied, null, false), false);
  assert.equal(isProfileModified(id, { ...applied, docType: 'standard' }, null, false), true);
  assert.equal(isProfileModified(id, { ...applied, docType: 'passport' }, null, false), true);
  assert.equal(isProfileModified(id, { ...applied, resolution: 600 }, null, false), true);
  assert.equal(isProfileModified(id, { ...applied, colorMode: 'Grayscale8' }, null, false), true);
  assert.equal(isProfileModified(id, { ...applied, source: 'adfDuplex', pageSize: 'A4', deskew: true }, null, false), false);
  // The passport layout matters only for passports.
  assert.equal(isProfileModified(id, { ...applied, passportLayout: 'one' }, null, false), false);
  const pas = makeProfile('p2', 'Pas', { ...base, docType: 'passport', passportLayout: 'two' }, null);
  assert.equal(isProfileModified(pas, { ...applyProfile(pas, null, false), passportLayout: 'one' }, null, false), true);
  // Standard profiles behave as before (cleanup counts).
  const std = makeProfile('p3', 'Std', base, null);
  assert.equal(isProfileModified(std, { ...applyProfile(std, null, false), deskew: true }, null, false), true);
});

test('seeding: fresh install gets all five built-ins once', () => {
  const fresh: Pick<ScanPrefs, 'profiles' | 'profilesSeeded' | 'profilesSeedVersion'> = { profiles: [], profilesSeeded: false, profilesSeedVersion: 0 };
  const patch = seedProfiles(fresh, NAMES, ids())!;
  assert.deepEqual(patch.profiles.map((p) => p.name), ['Renkli', 'Gri', 'Foto', 'Kimlik', 'Pasaport']);
  assert.equal(patch.profilesSeeded, true);
  assert.equal(patch.profilesSeedVersion, SCAN_PROFILE_SEED_VERSION);
  const id = patch.profiles[3]!;
  assert.deepEqual([id.docType, id.source, id.pageSize, id.target, id.format, id.fileName, id.folder], ['idCard', 'platen', 'full', 'folder', 'pdf', 'Scan', '']);
  assert.deepEqual([id.skipBlank, id.deskew, id.cropToContent], ['off', false, false]);
  assert.equal(patch.profiles[4]!.docType, 'passport');
  // Second start: nothing to do.
  assert.equal(seedProfiles({ ...fresh, ...patch }, NAMES, ids()), null);
});

test('seeding upgrade: an existing install receives only the two new built-ins, once; deleted ones stay deleted', () => {
  // Settings file of the previous version: seeded, the user deleted "Gri" and added their own profile.
  const userProfile = makeProfile('mine', 'Benim', { ...stateOf(DEFAULT_SCAN_PREFS), resolution: 150 }, null);
  const file = {
    scan: {
      ...DEFAULT_SCAN_PREFS,
      profiles: [makeProfile('b1', 'Renkli', stateOf(DEFAULT_SCAN_PREFS), null), makeProfile('b3', 'Foto', stateOf(DEFAULT_SCAN_PREFS), null), userProfile],
      profilesSeeded: true,
    },
  } as Record<string, unknown>;
  delete (file.scan as Record<string, unknown>).profilesSeedVersion;
  delete (file.scan as Record<string, unknown>).docType;
  delete (file.scan as Record<string, unknown>).passportLayout;
  const loaded = sanitizeSettings(JSON.parse(JSON.stringify(file))).scan!;
  assert.equal(loaded.profilesSeedVersion, 0);
  const patch = seedProfiles(loaded, NAMES, ids())!;
  assert.deepEqual(patch.profiles.map((p) => p.name), ['Renkli', 'Foto', 'Benim', 'Kimlik', 'Pasaport']);
  assert.ok(!patch.profiles.some((p) => p.name === 'Gri'), 'a deleted built-in is not resurrected');
  // Persist and load again (second start): no duplicates.
  const again = sanitizeSettings(JSON.parse(JSON.stringify({ scan: { ...loaded, ...patch } }))).scan!;
  assert.equal(seedProfiles(again, NAMES, ids()), null);
  // The user deletes the new ID card profile later: it does not come back either.
  const without = { ...again, profiles: again.profiles.filter((p) => p.name !== 'Kimlik') };
  assert.equal(seedProfiles(without, NAMES, ids()), null);
});

test('seeding respects the profile limit and unique ids', () => {
  const full: ScanProfile[] = Array.from({ length: MAX_SCAN_PROFILES - 1 }, (_v, i) => makeProfile(`u${i}`, `U${i}`, stateOf(DEFAULT_SCAN_PREFS), null));
  const patch = seedProfiles({ profiles: full, profilesSeeded: true, profilesSeedVersion: 0 }, NAMES)!;
  assert.equal(patch.profiles.length, MAX_SCAN_PROFILES);
  assert.equal(patch.profiles[MAX_SCAN_PROFILES - 1]!.name, 'Kimlik');
  assert.equal(new Set(patch.profiles.map((p) => p.id)).size, patch.profiles.length);
});
