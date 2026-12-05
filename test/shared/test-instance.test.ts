import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isTestInstance, testTitle } from '../../src/shared/testInstance.ts'

const base = { argv: ['electron.exe', '.', 'a.pdf'], env: {}, appName: 'Anvecon PDF' }

test('isTestInstance: the official app is not a test instance', () => {
  assert.equal(isTestInstance(base), false)
  assert.equal(isTestInstance({ ...base, env: { ANVECON_TEST: '0' } }), false)
})

test('isTestInstance: any marker makes it a test instance', () => {
  assert.equal(isTestInstance({ ...base, argv: [...base.argv, '--test-instance'] }), true)
  assert.equal(isTestInstance({ ...base, env: { ANVECON_TEST: '1' } }), true)
  assert.equal(isTestInstance({ ...base, appName: 'Anvecon PDF Toolbar Test' }), true)
  assert.equal(isTestInstance({ ...base, argv: [...base.argv, '--user-data-dir=/tmp/ud'] }), true)
  assert.equal(isTestInstance({ ...base, argv: [...base.argv, '--user-data-dir', '/tmp/ud'] }), true)
})

test('isTestInstance: a Microsoft Store (MSIX) launch is not a test instance', () => {
  // Start menu, and Open with: the package's exe under WindowsApps, then the file path.
  const exe = String.raw`C:\Program Files\WindowsApps\Anvecon.AnveconPDF_0.5.1.0_x64__abc123\app\Anvecon PDF.exe`
  assert.equal(isTestInstance({ ...base, argv: [exe] }), false)
  assert.equal(isTestInstance({ ...base, argv: [exe, String.raw`C:\Users\me\Documents\a.pdf`] }), false)
})

test('testTitle: adds the prefix once', () => {
  assert.equal(testTitle('sample.pdf — Anvecon PDF'), '[TEST] sample.pdf — Anvecon PDF')
  assert.equal(testTitle('[TEST] sample.pdf — Anvecon PDF'), '[TEST] sample.pdf — Anvecon PDF')
})
