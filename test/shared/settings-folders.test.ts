import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SETTINGS, sanitizeRendererSettings, sanitizeSettings } from '../../src/shared/settings.ts'

test('settings: lastFolder / lastImageFolder default to empty', () => {
  assert.equal(DEFAULT_SETTINGS.lastFolder, '')
  assert.equal(DEFAULT_SETTINGS.lastImageFolder, '')
})

test('settings: absolute folders are kept on load', () => {
  assert.deepEqual(sanitizeSettings({ lastFolder: 'C:\\Work', lastImageFolder: '\\\\server\\share\\img' }), {
    lastFolder: 'C:\\Work',
    lastImageFolder: '\\\\server\\share\\img'
  })
  assert.deepEqual(sanitizeSettings({ lastFolder: 'D:/Docs' }), { lastFolder: 'D:/Docs' })
  assert.deepEqual(sanitizeSettings({ lastFolder: '' }), { lastFolder: '' })
})

test('settings: invalid folders are dropped on load', () => {
  for (const bad of ['relative', 'C:', 'C:\\a\u0000b', 42, null, {}, 'C:\\' + 'a'.repeat(2000)]) {
    assert.deepEqual(sanitizeSettings({ lastFolder: bad, lastImageFolder: bad }), {}, String(bad))
  }
})

test('settings: the renderer cannot set the folders', () => {
  assert.deepEqual(sanitizeRendererSettings({ lastFolder: 'C:\\Work', lastImageFolder: 'C:\\Img', coverPage: true }), { coverPage: true })
})
