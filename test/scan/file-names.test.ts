/**
 * Save to folder: file name templates, sanitizing, numbering and collision
 * names (shared rules used by main and by the dialog's preview).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SCAN_FILE_NAME,
  MAX_SCAN_FILE_NAME_LENGTH,
  allocateScanNames,
  cleanScanFileName,
  finalizeScanFileName,
  scanNameCandidate,
  scanNamePlan,
} from '../../src/shared/scan.ts';
import {
  SCAN_FILE_NAME_PRESETS,
  effectiveTemplate,
  expandScanTemplate,
  formatDate,
  formatTime,
  plannedScanNames,
  presetIndex,
} from '../../src/renderer/src/scan/fileName.ts';

const date = new Date(2026, 0, 5, 9, 7, 3);
const ctx = { date, profile: 'Belge PDF', scanner: 'HP LaserJet M428' };

test('default name is the plain, untranslated "Scan"; presets offer the dated variants', () => {
  assert.equal(DEFAULT_SCAN_FILE_NAME, 'Scan');
  assert.deepEqual([...SCAN_FILE_NAME_PRESETS], ['Scan', 'Scan {date}', 'Scan {date} {time}']);
  assert.equal(effectiveTemplate(''), 'Scan');
  assert.equal(effectiveTemplate('   '), 'Scan');
  assert.equal(presetIndex(''), 0);
  assert.equal(presetIndex('Scan {date} {time}'), 2);
  assert.equal(presetIndex('Fatura {n}'), -1);
});

test('expandScanTemplate replaces every token; dates are YYYY-MM-DD, time HH-mm', () => {
  assert.equal(formatDate(date), '2026-01-05');
  assert.equal(formatTime(date), '09-07');
  assert.equal(expandScanTemplate('Scan {date} {time}', ctx), 'Scan 2026-01-05 09-07');
  assert.equal(expandScanTemplate('{profile} - {scanner} {n}', ctx), 'Belge PDF - HP LaserJet M428 {n}');
  assert.equal(expandScanTemplate('{DATE}_{Time}_{N}', ctx), '2026-01-05_09-07_{n}');
  assert.equal(expandScanTemplate('', ctx), 'Scan');
  // Unknown tokens and stray braces stay as written.
  assert.equal(expandScanTemplate('x {foo} {date', ctx), 'x {foo} {date');
  // Token values cannot inject a counter token or path separators.
  assert.equal(expandScanTemplate('{profile}', { ...ctx, profile: 'a/{n}\\b' }), 'a_n_b');
  assert.equal(expandScanTemplate('{scanner}', { ...ctx, scanner: '' }), '');
});

test('cleanScanFileName strips path separators and reserved characters', () => {
  assert.equal(cleanScanFileName('a/b\\c:d*e?f"g<h>i|j'), 'a_b_c_d_e_f_g_h_i_j');
  assert.equal(cleanScanFileName('  many   spaces\tand\nlines  '), 'many spaces and lines');
  assert.equal(cleanScanFileName('ctrl\u0000\u001f\u007fchars'), 'ctrl___chars');
  assert.equal(cleanScanFileName('..\\..\\Windows\\evil'), '.._.._Windows_evil');
  assert.equal(cleanScanFileName(42), '');
});

test('cleanScanFileName caps long names without splitting {n} or a surrogate pair', () => {
  const long = 'a'.repeat(MAX_SCAN_FILE_NAME_LENGTH + 50);
  assert.equal(cleanScanFileName(long).length, MAX_SCAN_FILE_NAME_LENGTH);
  const cut = cleanScanFileName('b'.repeat(MAX_SCAN_FILE_NAME_LENGTH - 2) + '{n}');
  assert.equal(cut, 'b'.repeat(MAX_SCAN_FILE_NAME_LENGTH - 2));
  const emoji = cleanScanFileName('😀'.repeat(MAX_SCAN_FILE_NAME_LENGTH + 5));
  assert.equal(Array.from(emoji).length, MAX_SCAN_FILE_NAME_LENGTH);
  assert.ok(!/[\uD800-\uDBFF]$/.test(emoji));
});

test('finalizeScanFileName: reserved Windows names, dots, trailing spaces, empty', () => {
  for (const name of ['CON', 'con', 'PRN', 'AUX', 'NUL', 'COM1', 'com9', 'LPT1', 'lpt³', 'NUL.txt', 'con .x', 'CONIN$']) {
    assert.ok(finalizeScanFileName(name).startsWith('_'), name);
  }
  for (const name of ['CONSOLE', 'Scan CON', 'COM10', 'nullable']) assert.equal(finalizeScanFileName(name), name);
  assert.equal(finalizeScanFileName('name...'), 'name');
  assert.equal(finalizeScanFileName('name . . '), 'name');
  assert.equal(finalizeScanFileName('..'), 'Scan');
  assert.equal(finalizeScanFileName('.hidden'), 'hidden');
  assert.equal(finalizeScanFileName('   '), 'Scan');
  assert.equal(finalizeScanFileName(''), 'Scan');
});

test('plan: PDF without {n} gets " (2)", " (3)"; per-page formats are always numbered', () => {
  const pdf = scanNamePlan('Scan', 'pdf');
  assert.equal(pdf.counter, false);
  assert.deepEqual([1, 2, 3].map((a) => scanNameCandidate(pdf, a)), ['Scan.pdf', 'Scan (2).pdf', 'Scan (3).pdf']);
  const jpg = scanNamePlan('Scan', 'jpeg');
  assert.equal(jpg.counter, true);
  assert.deepEqual([1, 2].map((a) => scanNameCandidate(jpg, a)), ['Scan 1.jpg', 'Scan 2.jpg']);
  assert.equal(scanNameCandidate(scanNamePlan('Page {n} of Scan', 'png'), 4), 'Page 4 of Scan.png');
  assert.equal(scanNameCandidate(scanNamePlan('Scan {n}', 'pdf'), 7), 'Scan 7.pdf');
  // Nothing usable left: the fallback name.
  assert.equal(scanNameCandidate(scanNamePlan('...', 'pdf'), 1), 'Scan.pdf');
  assert.equal(scanNameCandidate(scanNamePlan('NUL', 'pdf'), 1), '_NUL.pdf');
  assert.equal(scanNameCandidate(scanNamePlan('../x', 'pdf'), 1), '_x.pdf');
});

test('allocateScanNames: plain name collisions and per-page numbering continue after taken names', async () => {
  const taken = new Set(['Scan.pdf', 'Scan (2).pdf']);
  const free = async (name: string) => !taken.has(name) && (taken.add(name), true);
  assert.deepEqual(await allocateScanNames(scanNamePlan('Scan', 'pdf'), 1, free), ['Scan (3).pdf']);
  assert.deepEqual(await allocateScanNames(scanNamePlan('Scan', 'jpeg'), 2, free), ['Scan 1.jpg', 'Scan 2.jpg']);
  // A later run never reuses a number.
  assert.deepEqual(await allocateScanNames(scanNamePlan('Scan', 'jpeg'), 3, free), ['Scan 3.jpg', 'Scan 4.jpg', 'Scan 5.jpg']);
  // A gap is filled in order, later pages skip taken numbers.
  taken.delete('Scan 2.jpg');
  assert.deepEqual(await allocateScanNames(scanNamePlan('Scan', 'jpeg'), 2, free), ['Scan 2.jpg', 'Scan 6.jpg']);
  // Gives up after the attempt limit.
  assert.equal(await allocateScanNames(scanNamePlan('Scan', 'pdf'), 1, async () => false, 5), null);
});

test('plannedScanNames (offline preview) matches the main rules for an empty folder', () => {
  assert.deepEqual(plannedScanNames('Scan', 'pdf', 3), ['Scan.pdf']);
  assert.deepEqual(plannedScanNames('Scan', 'jpeg', 3), ['Scan 1.jpg', 'Scan 2.jpg', 'Scan 3.jpg']);
  assert.deepEqual(plannedScanNames('Scan 2026-01-05 {n}', 'png', 1), ['Scan 2026-01-05 1.png']);
});
