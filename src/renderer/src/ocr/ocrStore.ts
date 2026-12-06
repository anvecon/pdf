/**
 * Session cache of OCR results, independent of the OCR window so later commands (e.g. writing
 * an invisible text layer into the PDF) can reuse what was already recognised.
 *
 * Results are keyed by the document's bytes (the Uint8Array object), page index and language.
 * Bytes are immutable in the document store: every edit produces a new array and undo/redo
 * restore the earlier array object. So an edited document never shows stale results, and undoing
 * back to a recognised version finds them again. A WeakMap lets closed documents and history
 * snapshots that were dropped take their results with them.
 */
import type { OcrLanguage, OcrPageResult } from '../../../core/ocr/types'

type PageKey = `${number}:${OcrLanguage}`

const cache = new WeakMap<Uint8Array, Map<PageKey, OcrPageResult>>()
const listeners = new Set<() => void>()
let version = 0

const keyOf = (pageIndex: number, language: OcrLanguage): PageKey => `${pageIndex}:${language}`

export const ocrStore = {
  /** The cached result of a page (0-based) for these bytes and language, if any. */
  get(bytes: Uint8Array, pageIndex: number, language: OcrLanguage): OcrPageResult | undefined {
    return cache.get(bytes)?.get(keyOf(pageIndex, language))
  },

  set(bytes: Uint8Array, pageIndex: number, language: OcrLanguage, result: OcrPageResult): void {
    let pages = cache.get(bytes)
    if (!pages) {
      pages = new Map()
      cache.set(bytes, pages)
    }
    pages.set(keyOf(pageIndex, language), result)
    version++
    listeners.forEach((l) => l())
  },

  /** All cached pages of these bytes for a language, by page index (for a future text-layer command). */
  pages(bytes: Uint8Array, language: OcrLanguage): Map<number, OcrPageResult> {
    const out = new Map<number, OcrPageResult>()
    for (const [key, result] of cache.get(bytes) ?? []) {
      const [page, lang] = key.split(':')
      if (lang === language) out.set(Number(page), result)
    }
    return out
  },

  /** Changes whenever a result is added (for useSyncExternalStore). */
  version: (): number => version,

  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
}
