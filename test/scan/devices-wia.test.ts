/**
 * Scanner picker with scanners installed in Windows (WIA): entries without
 * host or address, `wia:` addresses, and the words the dialog passes in.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDeviceUrl, wiaDeviceUrl, type ScannerListEntry } from '../../src/shared/scan.ts';
import {
  autoPick,
  deviceHint,
  deviceOptions,
  fallbackLabel,
  findRemembered,
  manualAddress,
  rememberedDevice,
  scannerLabels,
} from '../../src/renderer/src/scan/devices.ts';

// Made-up device ids and names only.
const ID_A = '{6BDD1FC6-810F-11D0-BEC7-08002BE2092F}\\0000';
const ID_B = '{6BDD1FC6-810F-11D0-BEC7-08002BE2092F}\\0001';
const URL_A = wiaDeviceUrl(ID_A) as string;
const URL_B = wiaDeviceUrl(ID_B) as string;
const WIA = { label: 'Windows driver', hint: 'Windows driver (WIA)' };
const stale = (l: string): string => `${l} (not found)`;

function wia(deviceId: string, name: string, note?: string): ScannerListEntry {
  return { id: `wia:${deviceId.toLowerCase()}`, kind: 'wia', name, ...(note ? { note } : {}), host: '', url: wiaDeviceUrl(deviceId) as string };
}

function net(over: Partial<ScannerListEntry> & { id: string; name: string }): ScannerListEntry {
  return { host: 'scanner.local', url: 'http://192.0.2.10/eSCL', ...over };
}

test('wia addresses used here are canonical', () => {
  assert.ok(URL_A.startsWith('wia:%7B'));
  assert.equal(normalizeDeviceUrl(URL_A), URL_A);
});

test('scannerLabels: a single Windows scanner is labelled by its name alone', () => {
  const labels = scannerLabels([wia(ID_A, 'Example ScanJet 2600', 'Example'), net({ id: 'uuid:1', name: 'Other MFP' })], WIA.label);
  assert.equal(labels.get(`wia:${ID_A.toLowerCase()}`), 'Example ScanJet 2600');
  assert.equal(labels.get('uuid:1'), 'Other MFP');
});

test('scannerLabels: two Windows scanners of the same name are numbered, without empty or manufacturer details', () => {
  const a = wia(ID_A, 'Example ScanJet 2600', 'Example');
  const b = wia(ID_B, 'Example ScanJet 2600', 'Example');
  const labels = scannerLabels([a, b], WIA.label);
  assert.equal(labels.get(a.id), 'Example ScanJet 2600');
  assert.equal(labels.get(b.id), 'Example ScanJet 2600 #2');
});

test('scannerLabels: a Windows scanner sharing its name with a network scanner gets the WIA word', () => {
  const w = wia(ID_A, 'Example ScanJet 2600', 'Example');
  const n = net({ id: 'uuid:1', name: 'Example ScanJet 2600 [A1B2C3]', model: 'Example ScanJet 2600', note: 'Office' });
  let labels = scannerLabels([n, w], WIA.label);
  assert.equal(labels.get(n.id), 'Example ScanJet 2600');
  assert.equal(labels.get(w.id), 'Example ScanJet 2600 (Windows driver)');
  // Several network scanners of that model are still told apart among themselves.
  const n2 = net({ id: 'uuid:2', name: 'Example ScanJet 2600 [D4E5F6]', model: 'Example ScanJet 2600' });
  const w2 = wia(ID_B, 'example scanjet 2600');
  labels = scannerLabels([n, w, n2, w2], WIA.label);
  assert.equal(labels.get(n.id), 'Example ScanJet 2600 (A1B2C3)');
  assert.equal(labels.get(n2.id), 'Example ScanJet 2600 (D4E5F6)');
  assert.equal(labels.get(w.id), 'Example ScanJet 2600 (Windows driver)');
  assert.equal(labels.get(w2.id), 'example scanjet 2600 (Windows driver) #2');
  // Without the word the labels are still unique.
  labels = scannerLabels([n, w]);
  assert.equal(labels.get(n.id), 'Example ScanJet 2600');
  assert.equal(labels.get(w.id), 'Example ScanJet 2600 #2');
});

test('deviceHint: the WIA word, and the manufacturer when the name does not say it', () => {
  assert.equal(deviceHint(wia(ID_A, 'ScanJet 2600', 'Example Inc.'), WIA.hint), 'Windows driver (WIA) · Example Inc.');
  assert.equal(deviceHint(wia(ID_A, 'Example ScanJet 2600', 'EXAMPLE'), WIA.hint), 'Windows driver (WIA)');
  assert.equal(deviceHint(wia(ID_A, 'ScanJet 2600'), WIA.hint), 'Windows driver (WIA)');
  assert.equal(deviceHint(wia(ID_A, 'ScanJet 2600')), '');
  // Network entries are unchanged by the word.
  assert.equal(deviceHint(net({ id: 'a', name: 'n', note: 'Office', address: '192.0.2.1' }), WIA.hint), 'Office · 192.0.2.1');
});

test('fallbackLabel shows the decoded device id of a wia address', () => {
  assert.equal(fallbackLabel(URL_A), ID_A);
  assert.equal(fallbackLabel('http://scan.local:8080/eSCL'), 'scan.local');
  assert.deepEqual(rememberedDevice({ deviceId: `wia:${ID_A.toLowerCase()}`, deviceLabel: '', deviceUrl: URL_A }), {
    id: `wia:${ID_A.toLowerCase()}`,
    label: ID_A,
    url: URL_A,
  });
  assert.equal(rememberedDevice({ deviceId: `wia:${ID_A.toLowerCase()}`, deviceLabel: 'ScanJet', deviceUrl: URL_A })?.label, 'ScanJet');
});

test('findRemembered finds a Windows scanner by identity, or by its wia address', () => {
  const list = [net({ id: 'uuid:1', name: 'N' }), wia(ID_A, 'A'), wia(ID_B, 'B')];
  assert.equal(findRemembered({ deviceId: `wia:${ID_B.toLowerCase()}`, deviceUrl: URL_B }, list)?.name, 'B');
  assert.equal(findRemembered({ deviceId: 'wia:gone', deviceUrl: URL_B }, list), null);
  assert.equal(findRemembered({ deviceId: '', deviceUrl: URL_A }, list)?.name, 'A');
  // Not in canonical encoding.
  assert.equal(findRemembered({ deviceId: '', deviceUrl: ` WIA:${ID_A}` }, list)?.name, 'A');
  assert.equal(findRemembered({ deviceId: '', deviceUrl: 'wia:' }, list), null);
});

test('deviceOptions: Windows scanners get the WIA hint; an unplugged remembered one stays selectable', () => {
  const remembered = { id: `wia:${ID_A.toLowerCase()}`, label: 'ScanJet 2600', url: URL_A };
  // Before the first search: as remembered.
  assert.deepEqual(deviceOptions(null, remembered, stale, WIA), [{ id: remembered.id, label: 'ScanJet 2600', url: URL_A, hint: 'Windows driver (WIA)' }]);
  // Not found (unplugged): kept, marked, still with its wia address.
  const others = [net({ id: 'uuid:1', name: 'Net', address: '192.0.2.1' }), wia(ID_B, 'Other', 'Maker')];
  const opts = deviceOptions(others, remembered, stale, WIA);
  assert.deepEqual(
    opts.map((o) => [o.label, o.hint, o.url]),
    [
      ['ScanJet 2600 (not found)', 'Windows driver (WIA)', URL_A],
      ['Net', '192.0.2.1', 'http://192.0.2.10/eSCL'],
      ['Other', 'Windows driver (WIA) · Maker', URL_B],
    ],
  );
  // Found again: listed once.
  const back = deviceOptions([wia(ID_A, 'ScanJet 2600')], remembered, stale, WIA);
  assert.equal(back.length, 1);
  assert.equal(back[0]?.entry?.kind, 'wia');
  // A remembered network device keeps its empty hint; the words are optional.
  assert.equal(deviceOptions([], { id: 'uuid:9', label: 'Old', url: 'http://192.0.2.99/eSCL' }, stale, WIA)[0]?.hint, '');
  assert.equal(deviceOptions([wia(ID_A, 'X')], null, stale)[0]?.hint, '');
});

test('autoPick picks a Windows scanner when it is the only device', () => {
  assert.equal(autoPick([wia(ID_A, 'A')], '')?.kind, 'wia');
  assert.equal(autoPick([wia(ID_A, 'A'), net({ id: 'uuid:1', name: 'N' })], ''), null);
});

test('manualAddress never puts a wia address into the address box', () => {
  assert.equal(manualAddress(URL_A), '');
  assert.equal(manualAddress(' WIA:x'), '');
  assert.equal(manualAddress('http://192.0.2.1/eSCL'), 'http://192.0.2.1/eSCL');
  assert.equal(manualAddress(''), '');
});
