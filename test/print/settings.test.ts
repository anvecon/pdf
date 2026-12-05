import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PRINT_SETTINGS, sanitizePrintSettings } from '../../src/shared/print.ts';
import { sanitizeSettings } from '../../src/shared/settings.ts';

test('sanitizePrintSettings keeps valid fields only', () => {
  assert.deepEqual(
    sanitizePrintSettings({ copies: 3, collate: false, scaleMode: 'actual', customScale: 55.4, paper: 'A3', duplex: 'longEdge', orientation: 'landscape', color: false, deviceName: 'HP', rangeMode: 'custom' }),
    { copies: 3, collate: false, scaleMode: 'actual', customScale: 55, paper: 'A3', duplex: 'longEdge', orientation: 'landscape', color: false, deviceName: 'HP', rangeMode: 'custom' },
  );
  assert.deepEqual(sanitizePrintSettings({ copies: 0, scaleMode: 'zoom', customScale: 5, paper: 'B5', duplex: true, extra: 1 }), {});
  assert.deepEqual(sanitizePrintSettings(null), {});
});

test('app settings carry print options with defaults filled in', () => {
  const s = sanitizeSettings({ print: { copies: 2, paper: 'nope' } });
  assert.deepEqual(s.print, { ...DEFAULT_PRINT_SETTINGS, copies: 2 });
  assert.equal(sanitizeSettings({ print: 'x' }).print, undefined);
});

test('sanitizePrintSettings: manual two-sided choices and toggles', () => {
  assert.deepEqual(sanitizePrintSettings({ duplex: 'manualShort', manualReverseBacks: true, manualRotateBacks: false }), {
    duplex: 'manualShort',
    manualReverseBacks: true,
    manualRotateBacks: false,
  });
  assert.deepEqual(sanitizePrintSettings({ duplex: 'manual', manualReverseBacks: 1, manualRotateBacks: 'yes' }), {});
  assert.equal(DEFAULT_PRINT_SETTINGS.manualReverseBacks, false);
  assert.equal(DEFAULT_PRINT_SETTINGS.manualRotateBacks, false);
});
