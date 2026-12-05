/**
 * Shared scan IPC validation: device URLs, scan settings from the renderer,
 * remembered scan options in settings.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SCAN_PREFS, normalizeDeviceUrl, sanitizeScanPrefs, validateScanSettings, isScanIpcErrorCode } from '../../src/shared/scan.ts';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../src/shared/settings.ts';

test('normalizeDeviceUrl accepts http(s) device addresses', () => {
  assert.equal(normalizeDeviceUrl('http://192.168.1.20:8080/eSCL'), 'http://192.168.1.20:8080/eSCL');
  assert.equal(normalizeDeviceUrl('  https://scanner.local/eSCL/  '), 'https://scanner.local/eSCL/');
  assert.equal(normalizeDeviceUrl('http://[fe80::1]:80/eSCL'), 'http://[fe80::1]/eSCL');
  assert.equal(normalizeDeviceUrl('http://host/eSCL?x=1#frag'), 'http://host/eSCL');
  assert.equal(normalizeDeviceUrl('HTTP://Host:8080'), 'http://host:8080/');
});

test('normalizeDeviceUrl rejects other schemes, credentials and junk', () => {
  for (const bad of ['', '   ', 'file:///C:/x', 'ftp://host/eSCL', 'javascript:alert(1)', 'host:8080/eSCL', '192.168.1.20', 'http://user:pw@host/eSCL', 'http://user@host/', 'http://', 42, null, undefined, {}]) {
    assert.equal(normalizeDeviceUrl(bad), null, String(bad));
  }
  assert.equal(normalizeDeviceUrl(`http://host/${'a'.repeat(2100)}`), null);
});

test('validateScanSettings accepts well-formed requests only', () => {
  assert.deepEqual(validateScanSettings({ source: 'platen', colorMode: 'RGB24', resolution: 300, region: { pageSize: 'A4' }, documentFormat: 'image/jpeg' }), {
    source: 'platen',
    colorMode: 'RGB24',
    resolution: 300,
    region: { pageSize: 'A4' },
    documentFormat: 'image/jpeg',
  });
  assert.deepEqual(validateScanSettings({ source: 'adf', duplex: true, colorMode: 'Grayscale8', resolution: 200, contentType: 'Text', intent: 'Document', extra: 'x' }), {
    source: 'adf',
    duplex: true,
    colorMode: 'Grayscale8',
    resolution: 200,
    contentType: 'Text',
    intent: 'Document',
  });
  const bad: unknown[] = [
    null,
    'x',
    { source: 'camera', colorMode: 'RGB24', resolution: 300 },
    { source: 'adf', duplex: 'yes', colorMode: 'RGB24', resolution: 300 },
    { source: 'platen', colorMode: '<x/>', resolution: 300 },
    { source: 'platen', colorMode: 'RGB24', resolution: 300.5 },
    { source: 'platen', colorMode: 'RGB24', resolution: 0 },
    { source: 'platen', colorMode: 'RGB24', resolution: 300, region: { pageSize: 'B5' } },
    { source: 'platen', colorMode: 'RGB24', resolution: 300, region: { pageSize: 'full' } },
    { source: 'platen', colorMode: 'RGB24', resolution: 300, region: { unit: 'mm', width: 1, height: 1 } },
    { source: 'platen', colorMode: 'RGB24', resolution: 300, intent: 5 },
  ];
  for (const b of bad) assert.equal(validateScanSettings(b), null, JSON.stringify(b));
});

test('sanitizeScanPrefs keeps valid fields only', () => {
  assert.deepEqual(
    sanitizeScanPrefs({ deviceUrl: 'http://h:8080/eSCL', source: 'adfDuplex', colorMode: 'Grayscale8', resolution: 600, pageSize: 'Legal', contentType: 'Text', intent: '', target: 'append' }),
    { deviceUrl: 'http://h:8080/eSCL', source: 'adfDuplex', colorMode: 'Grayscale8', resolution: 600, pageSize: 'Legal', contentType: 'Text', intent: '', target: 'append' },
  );
  assert.deepEqual(sanitizeScanPrefs({ deviceUrl: 'http://u:p@h/', source: 'tray', resolution: -1, pageSize: 'B5', target: 'print', colorMode: 7 }), {});
  assert.deepEqual(sanitizeScanPrefs({ deviceUrl: '' }), { deviceUrl: '' });
  assert.deepEqual(sanitizeScanPrefs(null), {});
});

test('settings: scan prefs default and partial files fill in defaults', () => {
  assert.deepEqual(DEFAULT_SETTINGS.scan, DEFAULT_SCAN_PREFS);
  assert.deepEqual(sanitizeSettings({ scan: { resolution: 150, source: 'nope' } }).scan, { ...DEFAULT_SCAN_PREFS, resolution: 150 });
  // Older settings files without "scan" keep the default.
  assert.equal(sanitizeSettings({ language: 'de' }).scan, undefined);
  assert.equal(sanitizeSettings({ scan: 'x' }).scan, undefined);
});

test('IPC error codes include the core codes and the IPC ones', () => {
  for (const c of ['scan.adfEmpty', 'scan.cancelled', 'scan.invalidUrl', 'scan.alreadyRunning', 'scan.invalidRequest']) assert.ok(isScanIpcErrorCode(c), c);
  assert.equal(isScanIpcErrorCode('ERR_NOT_PDF'), false);
});
