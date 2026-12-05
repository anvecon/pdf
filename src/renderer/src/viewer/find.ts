/**
 * Basic find support using PDF.js text content.
 * Matches are counted per text item (= per text-layer span), so the counts
 * line up with what highlightMatches() can mark in the text layer.
 * Matches that span several text items are not found (known limitation).
 */
import type { PDFDocumentProxy } from './pdfjs'

export interface FindMatch {
  /** 1-based page number. */
  page: number
  /** Index of this match within its page. */
  indexInPage: number
}

const textCache = new WeakMap<PDFDocumentProxy, Promise<string[][]>>()

function normalize(s: string): string {
  return s.toLocaleLowerCase('tr')
}

/** Per page, the list of text item strings (empty items dropped, like the text layer). */
function pageTexts(doc: PDFDocumentProxy): Promise<string[][]> {
  let cached = textCache.get(doc)
  if (!cached) {
    cached = (async () => {
      const result: string[][] = []
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i)
        const content = await page.getTextContent()
        const items: string[] = []
        for (const item of content.items) {
          if ('str' in item && item.str !== '') items.push(normalize(item.str))
        }
        result.push(items)
      }
      return result
    })()
    textCache.set(doc, cached)
  }
  return cached
}

function countIn(haystack: string, needle: string): number {
  let count = 0
  let from = 0
  for (;;) {
    const at = haystack.indexOf(needle, from)
    if (at < 0) return count
    count++
    from = at + needle.length
  }
}

export async function findInDocument(doc: PDFDocumentProxy, query: string): Promise<FindMatch[]> {
  const q = normalize(query.trim())
  if (!q) return []
  const texts = await pageTexts(doc)
  const matches: FindMatch[] = []
  texts.forEach((items, pageIdx) => {
    let n = 0
    for (const s of items) {
      const c = countIn(s, q)
      for (let k = 0; k < c; k++) matches.push({ page: pageIdx + 1, indexInPage: n++ })
    }
  })
  return matches
}

/**
 * Marks query occurrences inside a rendered text layer.
 * Returns the element of the `current` match (if any) so it can be scrolled to.
 */
export function highlightMatches(textLayer: HTMLElement, query: string, current: number): HTMLElement | null {
  // Remove previous highlights
  for (const span of Array.from(textLayer.querySelectorAll<HTMLElement>('span[data-orig]'))) {
    span.textContent = span.dataset.orig ?? span.textContent
    delete span.dataset.orig
  }
  const q = normalize(query.trim())
  if (!q) return null

  let index = 0
  let currentEl: HTMLElement | null = null
  const spans = Array.from(textLayer.querySelectorAll<HTMLElement>('span[role="presentation"]')).filter(
    (s) => s.childElementCount === 0 && s.textContent
  )
  for (const span of spans) {
    const text = span.textContent ?? ''
    const lower = normalize(text)
    if (!lower.includes(q)) continue
    span.dataset.orig = text
    const frag = document.createDocumentFragment()
    let from = 0
    for (;;) {
      const at = lower.indexOf(q, from)
      if (at < 0) break
      if (at > from) frag.append(text.slice(from, at))
      const mark = document.createElement('span')
      mark.className = index === current ? 'find-hit current' : 'find-hit'
      mark.textContent = text.slice(at, at + q.length)
      if (index === current) currentEl = mark
      frag.append(mark)
      index++
      from = at + q.length
    }
    if (from < text.length) frag.append(text.slice(from))
    span.replaceChildren(frag)
  }
  return currentEl
}
