import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkExternalUrl, EXTERNAL_LINKS } from '../../src/shared/externalLinks.ts'

test('checkExternalUrl: the About dialog links are allowed', () => {
  assert.equal(checkExternalUrl(EXTERNAL_LINKS.website), 'https://anvecon.com/')
  assert.equal(checkExternalUrl(EXTERNAL_LINKS.github), 'https://github.com/anvecon')
  assert.equal(checkExternalUrl(EXTERNAL_LINKS.email), 'mailto:contact@anvecon.com')
  assert.equal(checkExternalUrl(EXTERNAL_LINKS.privacy), 'https://github.com/anvecon/pdf/blob/main/PRIVACY.md')
})

test('checkExternalUrl: allowed hosts and paths', () => {
  assert.equal(checkExternalUrl('https://www.anvecon.com'), 'https://www.anvecon.com/')
  assert.equal(checkExternalUrl('https://anvecon.com/pdf?x=1#y'), 'https://anvecon.com/pdf?x=1#y')
  assert.equal(checkExternalUrl('https://ANVECON.com/'), 'https://anvecon.com/')
  // The default port is dropped by the parser.
  assert.equal(checkExternalUrl('https://anvecon.com:443/'), 'https://anvecon.com/')
  assert.equal(checkExternalUrl('https://github.com/anvecon/'), 'https://github.com/anvecon/')
  assert.equal(checkExternalUrl('https://github.com/anvecon/pdf/issues'), 'https://github.com/anvecon/pdf/issues')
  assert.equal(checkExternalUrl('MAILTO:Contact@Anvecon.com'), 'mailto:contact@anvecon.com')
})

test('checkExternalUrl: other schemes are refused', () => {
  for (const url of [
    'http://anvecon.com',
    'http://www.anvecon.com/',
    'file:///C:/Windows/System32/calc.exe',
    'javascript:alert(1)',
    'data:text/html,hi',
    'ms-settings:defaultapps',
    'ftp://anvecon.com',
    'anvecon.com',
    '//anvecon.com',
    '\\\\anvecon.com\\share'
  ]) {
    assert.equal(checkExternalUrl(url), null, url)
  }
})

test('checkExternalUrl: look-alike hosts and paths are refused', () => {
  for (const url of [
    'https://anvecon.com.evil.example/',
    'https://evilanvecon.com/',
    'https://sub.anvecon.com/',
    'https://anvecon.co/',
    'https://github.com/',
    'https://github.com/anvecon-evil',
    'https://github.com/anveconx/repo',
    'https://github.com/other/anvecon',
    'https://github.com/anvecon/../other',
    'https://github.com/anvecon/%2e%2e/other',
    'https://gist.github.com/anvecon',
    'https://www.github.com/anvecon'
  ]) {
    assert.equal(checkExternalUrl(url), null, url)
  }
})

test('checkExternalUrl: credentials, ports and malformed input are refused', () => {
  for (const url of [
    'https://user@anvecon.com/',
    'https://user:pw@anvecon.com/',
    'https://anvecon.com@evil.example/',
    'https://anvecon.com:8443/',
    'https://github.com:444/anvecon',
    'mailto:contact@anvecon.com?cc=other@example.com',
    'mailto:contact@anvecon.com,other@example.com',
    'mailto:other@example.com',
    'mailto:contact@anvecon.com?subject=hi',
    'https://',
    'not a url',
    ''
  ]) {
    assert.equal(checkExternalUrl(url), null, url)
  }
  assert.equal(checkExternalUrl('https://anvecon.com/' + 'a'.repeat(3000)), null)
  for (const value of [undefined, null, 42, {}, ['https://anvecon.com'], new URL('https://anvecon.com')]) {
    assert.equal(checkExternalUrl(value), null, String(value))
  }
})
