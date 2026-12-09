/**
 * Shared helpers for Windows (WIA) scanners: addresses, identities, list entries.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  type ScannerListEntry,
  type WiaDeviceInfo,
  cleanWiaDeviceId,
  isScannerIdentity,
  isWiaDeviceUrl,
  normalizeDeviceUrl,
  sanitizeScanPrefs,
  scanErrorDetail,
  toWiaListEntries,
  wiaDeviceIdOf,
  wiaDeviceUrl,
  wiaScannerIdentity,
} from '../../src/shared/scan.ts';

const STI_ID = '{6BDD1FC6-810F-11D0-BEC7-08002BE2092F}\\0000';
const ESCL_ID = 'SWD\\Escl\\e239cd2c-e502-5ff7-18a1-e26194f192d0';

test('wia device addresses round-trip through normalizeDeviceUrl', () => {
  for (const id of [STI_ID, ESCL_ID, 'Scanner 1 (ä)']) {
    const url = wiaDeviceUrl(id)!;
    assert.ok(url.startsWith('wia:'), url);
    assert.ok(/^[\x21-\x7e]+$/.test(url), url);
    assert.equal(isWiaDeviceUrl(url), true);
    assert.equal(normalizeDeviceUrl(url), url);
    assert.equal(normalizeDeviceUrl(`  ${url}  `), url);
    assert.equal(wiaDeviceIdOf(url), id);
    assert.equal(wiaDeviceIdOf(normalizeDeviceUrl(url)), id);
  }
  assert.equal(wiaDeviceUrl(STI_ID), 'wia:%7B6BDD1FC6-810F-11D0-BEC7-08002BE2092F%7D%5C0000');
  // A hand-written, unencoded address is brought into the canonical form.
  assert.equal(normalizeDeviceUrl(`WIA:${ESCL_ID}`), wiaDeviceUrl(ESCL_ID));
  assert.equal(sanitizeScanPrefs({ deviceUrl: wiaDeviceUrl(STI_ID) }).deviceUrl, wiaDeviceUrl(STI_ID));
});

test('wia addresses with control characters, bad encoding or overlong ids are rejected', () => {
  for (const bad of ['wia:', 'wia:   ', 'wia:%00abc', 'wia:a%0Ab', 'wia:%E0%A4%A', 'wia:%', `wia:${'a'.repeat(201)}`, 'wia:a%C2%85b', 'wia:a%E2%80%A8b']) {
    assert.equal(normalizeDeviceUrl(bad), null, bad);
    assert.equal(wiaDeviceIdOf(bad), null, bad);
  }
  // Surrounding whitespace (also encoded) is trimmed, never kept.
  assert.equal(normalizeDeviceUrl('wia:a%0d'), 'wia:a');
  assert.equal(wiaDeviceIdOf(`wia:${'a'.repeat(200)}`), 'a'.repeat(200));
  assert.equal(cleanWiaDeviceId('a\u0000b'), '');
  assert.equal(cleanWiaDeviceId('a\nb'), '');
  assert.equal(cleanWiaDeviceId('a'.repeat(201)), '');
  assert.equal(cleanWiaDeviceId(7), '');
  assert.equal(wiaDeviceUrl('a\tb'), null);
  assert.equal(wiaDeviceUrl(''), null);
  assert.equal(wiaDeviceIdOf('http://host/eSCL'), null);
  assert.equal(wiaDeviceIdOf(null), null);
});

test('http addresses behave as before', () => {
  assert.equal(isWiaDeviceUrl('http://192.168.1.20/eSCL'), false);
  assert.equal(normalizeDeviceUrl('http://192.168.1.20:8080/eSCL'), 'http://192.168.1.20:8080/eSCL');
  assert.equal(normalizeDeviceUrl('http://host/eSCL?x=1#frag'), 'http://host/eSCL');
  assert.equal(normalizeDeviceUrl('http://wia:pw@host/'), null);
  assert.equal(normalizeDeviceUrl('file:///C:/x'), null);
  assert.equal(normalizeDeviceUrl('wiax://host/'), null);
});

test('wia identities are well-formed scanner identities', () => {
  const id = wiaScannerIdentity(STI_ID);
  assert.equal(id, 'wia:{6bdd1fc6-810f-11d0-bec7-08002be2092f}\\0000');
  assert.equal(isScannerIdentity(id), true);
  assert.equal(isScannerIdentity(wiaScannerIdentity(ESCL_ID)), true);
  assert.equal(wiaScannerIdentity('a\nb'), '');
  assert.equal(wiaScannerIdentity(''), '');
  assert.equal(isScannerIdentity('wia:'), false);
  assert.equal(isScannerIdentity('wia: x'), false);
  assert.equal(isScannerIdentity(`wia:${'a'.repeat(300)}`), false);
  assert.equal(sanitizeScanPrefs({ deviceId: id }).deviceId, id);
});

/** The three Windows entries of one network MFP, as WIA lists them. */
const DEVICES: WiaDeviceInfo[] = [
  {
    id: STI_ID,
    name: 'EXAMPLE (Example MFP)',
    manufacturer: 'Microsoft',
    description: 'WSD Scan Device',
    port: 'urn:uuid:e239cd2c-e502-5ff7-18a1-e26194f192d0/http://e239cd2c-e502-5ff7-18a1-e26194f192d0/ScanService',
    pnpId: '\\\\?\\swd#dafwsdprovider#urn:uuid:e239cd2c-e502-5ff7-18a1-e26194f192d0#scanservice',
  },
  { id: '{6BDD1FC6-810F-11D0-BEC7-08002BE2092F}\\0001', name: 'Example MFP (NET)', manufacturer: 'Example', port: 'AUTO', pnpId: '\\\\?\\root#scanner#0000' },
  { id: ESCL_ID, name: 'Example MFP [ABCDEF]', manufacturer: 'Microsoft', port: ESCL_ID },
];

test('toWiaListEntries builds renderer entries', () => {
  const entries = toWiaListEntries(DEVICES);
  // The WSD and eSCL entries carry the same UUID: only the first is kept.
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[1], {
    id: 'wia:{6bdd1fc6-810f-11d0-bec7-08002be2092f}\\0001',
    kind: 'wia',
    name: 'Example MFP (NET)',
    note: 'Example',
    host: '',
    url: 'wia:%7B6BDD1FC6-810F-11D0-BEC7-08002BE2092F%7D%5C0001',
  });
  for (const e of entries) {
    assert.equal(isScannerIdentity(e.id), true);
    assert.equal(normalizeDeviceUrl(e.url), e.url);
  }
  // Unusable ids and nameless entries are dropped, repeated ids listed once, the description stands in for the name.
  const odd = toWiaListEntries([
    { id: 'a\nb', name: 'x' },
    { id: 'ok\\1', name: '' },
    { id: 'ok\\2', name: '', description: 'Described' },
    { id: 'OK\\2', name: 'Again' },
  ]);
  assert.deepEqual(odd.map((e) => e.name), ['Described']);
});

test('toWiaListEntries drops the Windows entries of a scanner the network list has', () => {
  const network: ScannerListEntry[] = [{ id: 'uuid:e239cd2ce5025ff718a1e26194f192d0', name: 'Example MFP [ABCDEF]', host: 'example.local', url: 'http://192.168.1.20/eSCL' }];
  assert.deepEqual(toWiaListEntries(DEVICES, network).map((e) => e.name), ['Example MFP (NET)']);
  // Another device's UUID, or a name-based identity, removes nothing.
  assert.equal(toWiaListEntries(DEVICES, [{ ...network[0]!, id: 'uuid:00000000000000000000000000000000' }]).length, 2);
  assert.equal(toWiaListEntries(DEVICES, [{ ...network[0]!, id: 'name:example mfp [abcdef]' }]).length, 2);
});

test('toWiaListEntries: Windows entries of one network device (WSD and eSCL) collapse to the first', () => {
  const uuid = 'e239cd2c-e502-5ff7-18a1-e26194f192d0'
  const out = toWiaListEntries([
    { id: '{6BDD1FC6-810F-11D0-BEC7-08002BE2092F}\\0000', name: 'WSD entry', port: `urn:uuid:${uuid}/http://${uuid}/ScanService`, pnpId: `\\\\?\\swd#dafwsdprovider#urn:uuid:${uuid}#{6bdd1fc6-810f-11d0-bec7-08002be2092f}` },
    { id: '{6BDD1FC6-810F-11D0-BEC7-08002BE2092F}\\0001', name: 'Vendor entry', port: 'AUTO', pnpId: '\\\\?\\root#scanner#0000#{6bdd1fc6-810f-11d0-bec7-08002be2092f}' },
    { id: `SWD\\Escl\\${uuid}`, name: 'eSCL entry', port: `SWD\\Escl\\${uuid}` },
    { id: '{6BDD1FC6-810F-11D0-BEC7-08002BE2092F}\\0002', name: 'USB scanner', port: '\\\\.\\Usbscan0', pnpId: '\\\\?\\usb#vid_03f0&pid_0000#x#{6bdd1fc6-810f-11d0-bec7-08002be2092f}' }
  ])
  assert.deepEqual(out.map((e) => e.name), ['WSD entry', 'Vendor entry', 'USB scanner'])
})

test('scanErrorDetail: the technical part of an error message, one line and capped', () => {
  assert.equal(scanErrorDetail('scan.busy', 'scan.busy: WIA 0x80210006'), 'WIA 0x80210006');
  assert.equal(scanErrorDetail('scan.device', 'scan.device'), '');
  assert.equal(scanErrorDetail('scan.protocol', 'Unexpected token'), 'Unexpected token');
  assert.equal(scanErrorDetail('scan.unreachable', 'scan.unreachable: host:\n ECONNREFUSED'), 'host: ECONNREFUSED');
  assert.equal(scanErrorDetail('scan.device', `scan.device: ${'x'.repeat(500)}`).length, 160);
  assert.equal(scanErrorDetail('scan.device', undefined), '');
});
