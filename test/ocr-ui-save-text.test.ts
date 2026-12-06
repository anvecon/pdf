import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_TEXT_CHARS, checkTextSaveArgs, textFileContents, txtFileName, withTxtExtension } from '../src/shared/ocr.ts'
import { sanitizeRendererSettings, sanitizeSettings, DEFAULT_SETTINGS } from '../src/shared/settings.ts'

test('txt file names: base name only, .txt enforced, unsafe characters replaced', () => {
  assert.equal(txtFileName('scan-ocr.txt'), 'scan-ocr.txt')
  assert.equal(txtFileName('scan-ocr'), 'scan-ocr.txt')
  assert.equal(txtFileName('C:\\Users\\x\\..\\evil.exe'), 'evil.exe.txt')
  assert.equal(txtFileName('../../a.TXT'), 'a.TXT')
  assert.equal(txtFileName('a:b?.txt'), 'a_b_.txt')
  assert.equal(txtFileName(''), 'text.txt')
  assert.equal(txtFileName(42), 'text.txt')
  assert.equal(txtFileName('a\u0000b'), 'ab.txt')
})

test('chosen path gets .txt; contents are BOM + CRLF', () => {
  assert.equal(withTxtExtension('C:\\a\\b'), 'C:\\a\\b.txt')
  assert.equal(withTxtExtension('C:\\a\\b.TXT'), 'C:\\a\\b.TXT')
  assert.equal(textFileContents('a\nb\r\nc\rd'), '\uFEFFa\r\nb\r\nc\r\nd')
})

test('save arguments are validated', () => {
  assert.deepEqual(checkTextSaveArgs('x', 'hello'), { name: 'x.txt', text: 'hello' })
  assert.equal(checkTextSaveArgs('x', 5), null)
  assert.equal(checkTextSaveArgs({}, 'a'), null)
  assert.equal(checkTextSaveArgs('x'.repeat(2000), 'a'), null)
  assert.equal(checkTextSaveArgs('x', 'a'.repeat(MAX_TEXT_CHARS + 1)), null)
  assert.deepEqual(checkTextSaveArgs(null, ''), { name: 'text.txt', text: '' })
})

test('ocrLanguage setting: default auto, only known languages accepted', () => {
  assert.equal(DEFAULT_SETTINGS.ocrLanguage, 'auto')
  assert.equal(sanitizeSettings({ ocrLanguage: 'ru' }).ocrLanguage, 'ru')
  assert.equal(sanitizeRendererSettings({ ocrLanguage: 'tr' }).ocrLanguage, 'tr')
  assert.equal(sanitizeSettings({ ocrLanguage: 'de' }).ocrLanguage, undefined)
  assert.equal(sanitizeSettings({ ocrLanguage: 1 }).ocrLanguage, undefined)
})
