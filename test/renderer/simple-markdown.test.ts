import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseInline, parseSimpleMarkdown } from '../../src/renderer/src/components/simpleMarkdown.ts'

test('simple markdown: blocks, wrapped lines, inline formatting', () => {
  const blocks = parseSimpleMarkdown('## Fixes\n\n- **Banner:** shows `v0.6.1`\n  and wraps.\n- Second\n\nA paragraph\nthat continues.')
  assert.deepEqual(blocks, [
    { kind: 'heading', spans: [{ text: 'Fixes' }] },
    { kind: 'item', spans: [{ text: 'Banner:', bold: true }, { text: ' shows ' }, { text: 'v0.6.1', code: true }, { text: ' and wraps.' }] },
    { kind: 'item', spans: [{ text: 'Second' }] },
    { kind: 'paragraph', spans: [{ text: 'A paragraph that continues.' }] }
  ])
})

test('simple markdown: links keep their text, HTML stays literal text', () => {
  assert.deepEqual(parseInline('See [the docs](https://example.com) and <https://anvecon.com>'), [{ text: 'See the docs and https://anvecon.com' }])
  assert.deepEqual(parseInline('<img src=x onerror=alert(1)>'), [{ text: '<img src=x onerror=alert(1)>' }])
})
