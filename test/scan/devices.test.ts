/**
 * Scanner picker: renderer-safe discovery entries, labels that tell devices
 * of the same model apart, finding the remembered scanner (also at a new
 * address), and the remembered-device prefs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DiscoveredScanner } from '../../src/core/scan/mdns.ts';
import {
  DEFAULT_SCAN_PREFS,
  cleanDeviceText,
  isScannerIdentity,
  sanitizeScanPrefs,
  scannerIdentity,
  toScannerListEntries,
  type ScannerListEntry,
} from '../../src/shared/scan.ts';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../src/shared/settings.ts';
import {
  MANUAL_DEVICE,
  autoPick,
  deviceHint,
  deviceOptions,
  findRemembered,
  nameSuffix,
  rememberedDevice,
  scannerLabels,
} from '../../src/renderer/src/scan/devices.ts';

// Documentation addresses (RFC 5737) and made-up names only.
function found(over: Partial<DiscoveredScanner> & { name: string }): DiscoveredScanner {
  return {
    host: 'scanner.local',
    port: 80,
    secure: false,
    addresses: ['192.0.2.10'],
    txt: {},
    resourcePath: 'eSCL',
    url: 'http://192.0.2.10/eSCL',
    ...over,
  };
}

function entry(over: Partial<ScannerListEntry> & { id: string; name: string }): ScannerListEntry {
  return { host: 'scanner.local', url: 'http://192.0.2.10/eSCL', ...over };
}

test('scannerIdentity prefers the UUID, normalized, else the instance name', () => {
  assert.equal(scannerIdentity({ name: 'X', uuid: 'urn:uuid:{1234ABCD-0000-1111-2222-333344445555}' }), 'uuid:1234abcd000011112222333344445555');
  assert.equal(scannerIdentity({ name: '  Office  Scanner [A1] ' }), 'name:office scanner [a1]');
  assert.equal(scannerIdentity({ name: 'Y', uuid: '' }), 'name:y');
  assert.ok(isScannerIdentity('uuid:abc'));
  assert.ok(isScannerIdentity('name:office scanner'));
  for (const bad of ['', 'uuid:', 'ip:192.0.2.1', 'name: x', 'name:a\nb', 42, null, `name:${'a'.repeat(300)}`]) {
    assert.equal(isScannerIdentity(bad), false, String(bad));
  }
});

test('cleanDeviceText strips control characters and caps length', () => {
  assert.equal(cleanDeviceText('  a\u0000b\n\tc  '), 'a b c');
  assert.equal(cleanDeviceText('x'.repeat(500)).length, 200);
  assert.equal(cleanDeviceText(5), '');
});

test('toScannerListEntries trims entries, drops bad URLs and duplicate identities', () => {
  const list = toScannerListEntries([
    found({ name: 'HP LaserJet Pro M428f-M429f [AAAAAA]', model: 'HP LaserJet Pro M428f-M429f', note: '2nd floor', uuid: 'U-1', txt: { ty: 'x', adminurl: 'http://x/' } }),
    found({ name: 'Duplicate', uuid: 'u1' }),
    found({ name: 'Bad URL', url: 'file:///C:/x' }),
    found({ name: '   ' }),
    found({ name: 'No model', host: 'other.local', addresses: [], url: 'http://other.local:8080/eSCL' }),
  ]);
  assert.deepEqual(list, [
    {
      id: 'uuid:u1',
      name: 'HP LaserJet Pro M428f-M429f [AAAAAA]',
      model: 'HP LaserJet Pro M428f-M429f',
      note: '2nd floor',
      host: 'scanner.local',
      address: '192.0.2.10',
      url: 'http://192.0.2.10/eSCL',
    },
    { id: 'name:no model', name: 'No model', host: 'other.local', url: 'http://other.local:8080/eSCL' },
  ]);
});

test('nameSuffix returns what the instance name adds to the model', () => {
  assert.equal(nameSuffix({ name: 'HP LaserJet Pro M428f-M429f [A1B2C3]', model: 'HP LaserJet Pro M428f-M429f' }), 'A1B2C3');
  assert.equal(nameSuffix({ name: 'Brother MFC-J3530DW (Office)', model: 'brother mfc-j3530dw' }), 'Office');
  assert.equal(nameSuffix({ name: 'Brother MFC-J3530DW', model: 'Brother MFC-J3530DW' }), '');
  assert.equal(nameSuffix({ name: 'Reception scanner', model: 'Brother MFC-J3530DW' }), 'Reception scanner');
  assert.equal(nameSuffix({ name: 'Only name' }), '');
});

test('scannerLabels: unique models alone, same models told apart by name suffix', () => {
  const labels = scannerLabels([
    entry({ id: 'a', name: 'HP LaserJet Pro M428f-M429f [AAAAAA]', model: 'HP LaserJet Pro M428f-M429f' }),
    entry({ id: 'b', name: 'HP LaserJet Pro M428f-M429f [BBBBBB]', model: 'HP LaserJet Pro M428f-M429f' }),
    entry({ id: 'c', name: 'Canon iR-ADV C3530 (x)', model: 'Canon iR-ADV C3530' }),
    entry({ id: 'd', name: 'Plain name' }),
  ]);
  assert.equal(labels.get('a'), 'HP LaserJet Pro M428f-M429f (AAAAAA)');
  assert.equal(labels.get('b'), 'HP LaserJet Pro M428f-M429f (BBBBBB)');
  assert.equal(labels.get('c'), 'Canon iR-ADV C3530');
  assert.equal(labels.get('d'), 'Plain name');
});

test('scannerLabels falls back to location, then host, then address, then a number', () => {
  // Same suffix ("series"): the location tells them apart.
  let labels = scannerLabels([
    entry({ id: 'a', name: 'Brother MFC-J3530DW series', model: 'Brother MFC-J3530DW', note: 'Office' }),
    entry({ id: 'b', name: 'Brother MFC-J3530DW series 2', model: 'Brother MFC-J3530DW', note: 'Warehouse' }),
  ]);
  assert.equal(labels.get('a'), 'Brother MFC-J3530DW (series)');
  assert.equal(labels.get('b'), 'Brother MFC-J3530DW (series 2)');
  labels = scannerLabels([
    entry({ id: 'a', name: 'M1', model: 'Brother MFC-J3530DW', note: 'Office' }),
    entry({ id: 'b', name: 'M1 ', model: 'Brother MFC-J3530DW', note: 'Warehouse' }),
  ]);
  assert.equal(labels.get('a'), 'Brother MFC-J3530DW (Office)');
  assert.equal(labels.get('b'), 'Brother MFC-J3530DW (Warehouse)');
  labels = scannerLabels([
    entry({ id: 'a', name: 'Brother MFC-J3530DW', model: 'Brother MFC-J3530DW', host: 'brn001.local' }),
    entry({ id: 'b', name: 'brother mfc-j3530dw', model: 'Brother MFC-J3530DW', host: 'brn002.local' }),
  ]);
  assert.equal(labels.get('a'), 'Brother MFC-J3530DW (brn001)');
  assert.equal(labels.get('b'), 'Brother MFC-J3530DW (brn002)');
  labels = scannerLabels([
    entry({ id: 'a', name: 'X', model: 'M', host: 'h.local', address: '192.0.2.1' }),
    entry({ id: 'b', name: 'X', model: 'M', host: 'h.local', address: '192.0.2.2' }),
  ]);
  assert.equal(labels.get('a'), 'M (192.0.2.1)');
  labels = scannerLabels([
    entry({ id: 'a', name: 'X', model: 'M', host: 'h.local' }),
    entry({ id: 'b', name: 'X', model: 'M', host: 'h.local' }),
  ]);
  assert.notEqual(labels.get('a'), labels.get('b'));
  assert.equal(labels.get('b'), 'M (X · h) #2');
});

test('deviceHint shows location and address, never empty parts', () => {
  assert.equal(deviceHint(entry({ id: 'a', name: 'n', note: 'Office', address: '192.0.2.1' })), 'Office · 192.0.2.1');
  assert.equal(deviceHint(entry({ id: 'a', name: 'n', host: 'scan.local' })), 'scan');
});

test('findRemembered matches by identity, also at a changed address', () => {
  const list = [
    entry({ id: 'uuid:1', name: 'A', url: 'http://192.0.2.50/eSCL' }),
    entry({ id: 'uuid:2', name: 'B', url: 'http://192.0.2.10/eSCL' }),
  ];
  // Moved from .10 to .50; another device now has .10: it must not be taken for it.
  assert.equal(findRemembered({ deviceId: 'uuid:1', deviceUrl: 'http://192.0.2.10/eSCL' }, list)?.id, 'uuid:1');
  assert.equal(findRemembered({ deviceId: 'uuid:9', deviceUrl: 'http://192.0.2.10/eSCL' }, list), null);
  // Typed address (older settings): matched by URL.
  assert.equal(findRemembered({ deviceId: '', deviceUrl: 'http://192.0.2.10/eSCL' }, list)?.id, 'uuid:2');
  assert.equal(findRemembered({ deviceId: '', deviceUrl: '' }, list), null);
});

test('deviceOptions keeps a remembered device that the search did not find', () => {
  const remembered = { id: 'uuid:9', label: 'Old scanner', url: 'http://192.0.2.99/eSCL' };
  const stale = (l: string): string => `${l} (not found)`;
  assert.deepEqual(deviceOptions(null, remembered, stale).map((o) => o.label), ['Old scanner']);
  const list = [entry({ id: 'uuid:2', name: 'Zeta' }), entry({ id: 'uuid:1', name: 'Alpha' })];
  assert.deepEqual(deviceOptions(list, remembered, stale).map((o) => o.label), ['Old scanner (not found)', 'Alpha', 'Zeta']);
  // Found: listed once, with the discovered address.
  const moved = [entry({ id: 'uuid:9', name: 'Old scanner', url: 'http://192.0.2.7/eSCL' })];
  const opts = deviceOptions(moved, remembered, stale);
  assert.equal(opts.length, 1);
  assert.equal(opts[0]?.url, 'http://192.0.2.7/eSCL');
  assert.deepEqual(deviceOptions([], null, stale), []);
});

test('autoPick picks the only device, and only when nothing is chosen', () => {
  const one = [entry({ id: 'a', name: 'A' })];
  assert.equal(autoPick(one, '')?.id, 'a');
  assert.equal(autoPick(one, MANUAL_DEVICE), null);
  assert.equal(autoPick(one, 'b'), null);
  assert.equal(autoPick([...one, entry({ id: 'b', name: 'B' })], ''), null);
  assert.equal(autoPick([], ''), null);
});

test('rememberedDevice: only devices picked from the list', () => {
  assert.equal(rememberedDevice({ deviceId: '', deviceLabel: '', deviceUrl: 'http://192.0.2.1/eSCL' }), null);
  assert.equal(rememberedDevice({ deviceId: 'uuid:1', deviceLabel: 'X', deviceUrl: '' }), null);
  assert.deepEqual(rememberedDevice({ deviceId: 'uuid:1', deviceLabel: '', deviceUrl: 'http://scan.local:8080/eSCL' }), {
    id: 'uuid:1',
    label: 'scan.local',
    url: 'http://scan.local:8080/eSCL',
  });
});

test('scan prefs: older settings with only deviceUrl become a typed address', () => {
  const s = sanitizeSettings({ scan: { deviceUrl: 'http://192.0.2.1:8080/eSCL', source: 'adfSimplex' } });
  assert.equal(s.scan?.deviceUrl, 'http://192.0.2.1:8080/eSCL');
  assert.equal(s.scan?.deviceId, '');
  assert.equal(s.scan?.deviceLabel, '');
  assert.equal(DEFAULT_SETTINGS.scan.deviceId, '');
  assert.equal(DEFAULT_SCAN_PREFS.deviceLabel, '');
});

test('scan prefs: device identity and label are sanitized', () => {
  assert.deepEqual(sanitizeScanPrefs({ deviceId: 'uuid:abc', deviceLabel: ' HP\nLaserJet  (A1) ' }), { deviceId: 'uuid:abc', deviceLabel: 'HP LaserJet (A1)' });
  assert.deepEqual(sanitizeScanPrefs({ deviceId: '' }), { deviceId: '' });
  for (const bad of ['ip:1', 'uuid:', 5, null, { x: 1 }, 'name:a\u0001b']) {
    assert.deepEqual(sanitizeScanPrefs({ deviceId: bad }), {}, String(bad));
  }
  assert.deepEqual(sanitizeScanPrefs({ deviceLabel: 5 }), {});
  assert.equal(sanitizeScanPrefs({ deviceLabel: 'x'.repeat(999) }).deviceLabel?.length, 200);
});
