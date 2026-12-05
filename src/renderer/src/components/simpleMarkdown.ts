/**
 * A very small markdown subset for release notes and CHANGELOG entries: headings, bullet lists,
 * paragraphs, **bold** and `code`. Links keep only their text. The output is plain data that the
 * UI renders as React text nodes, so no HTML from the notes is ever interpreted.
 */

export interface MdSpan {
  text: string
  bold?: boolean
  code?: boolean
}

export interface MdBlock {
  kind: 'heading' | 'item' | 'paragraph'
  spans: MdSpan[]
}

/** Inline formatting of one block's text. */
export function parseInline(text: string): MdSpan[] {
  // Links and images: keep the text only. Autolinks <https://…> keep the URL as text.
  const plain = text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<(https?:\/\/[^>\s]+)>/g, '$1')
  const spans: MdSpan[] = []
  const re = /\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`/g
  let last = 0
  for (let m = re.exec(plain); m; m = re.exec(plain)) {
    if (m.index > last) spans.push({ text: plain.slice(last, m.index) })
    if (m[3] !== undefined) spans.push({ text: m[3], code: true })
    else spans.push({ text: (m[1] ?? m[2])!, bold: true })
    last = m.index + m[0].length
  }
  if (last < plain.length) spans.push({ text: plain.slice(last) })
  return spans
}

/** Splits markdown into blocks; wrapped lines (indented or not) join the block they continue. */
export function parseSimpleMarkdown(markdown: string): MdBlock[] {
  const blocks: { kind: MdBlock['kind']; text: string }[] = []
  let open: { kind: MdBlock['kind']; text: string } | null = null
  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim()
    if (line === '') {
      open = null
      continue
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line)
    const item = /^[-*+]\s+(.*)$/.exec(line)
    if (heading) {
      blocks.push({ kind: 'heading', text: heading[1]! })
      open = null
    } else if (item) {
      open = { kind: 'item', text: item[1]! }
      blocks.push(open)
    } else if (open) {
      open.text += ` ${line}`
    } else {
      open = { kind: 'paragraph', text: line }
      blocks.push(open)
    }
  }
  return blocks.map((b) => ({ kind: b.kind, spans: parseInline(b.text) }))
}
