import type { ReactNode } from 'react'
import { parseSimpleMarkdown, type MdBlock, type MdSpan } from './simpleMarkdown'

function Spans({ spans }: { spans: MdSpan[] }) {
  return (
    <>
      {spans.map((s, i) => (s.code ? <code key={i}>{s.text}</code> : s.bold ? <strong key={i}>{s.text}</strong> : <span key={i}>{s.text}</span>))}
    </>
  )
}

/** Release notes / CHANGELOG text in the simple markdown subset, rendered as text nodes only. */
export function MarkdownText({ text }: { text: string }) {
  const blocks = parseSimpleMarkdown(text)
  const out: ReactNode[] = []
  let items: MdBlock[] = []
  const flushItems = (): void => {
    if (items.length === 0) return
    out.push(
      <ul key={`ul${out.length}`}>
        {items.map((b, i) => (
          <li key={i}>
            <Spans spans={b.spans} />
          </li>
        ))}
      </ul>
    )
    items = []
  }
  for (const block of blocks) {
    if (block.kind === 'item') {
      items.push(block)
      continue
    }
    flushItems()
    out.push(
      block.kind === 'heading' ? (
        <h4 key={out.length}>
          <Spans spans={block.spans} />
        </h4>
      ) : (
        <p key={out.length}>
          <Spans spans={block.spans} />
        </p>
      )
    )
  }
  flushItems()
  return <>{out}</>
}
