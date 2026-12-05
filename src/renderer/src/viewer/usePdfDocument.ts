import { useEffect, useRef, useState } from 'react'
import { loadPdf, isPasswordError, type PDFDocumentProxy, type PDFPageProxy, type PageSize } from './pdfjs'

export interface PdfDocumentState {
  doc: PDFDocumentProxy | null
  pageSizes: PageSize[]
  loading: boolean
  error: 'password' | 'invalid' | null
}

/** Time spent reading exact page sizes before the document is first shown. */
const SIZE_BUDGET_MS = 150

function pageSize(page: PDFPageProxy): PageSize {
  const { width, height } = page.getViewport({ scale: 1 })
  return { width, height }
}

const EMPTY: PdfDocumentState = { doc: null, pageSizes: [], loading: false, error: null }
const LOADING: PdfDocumentState = { ...EMPTY, loading: true }

/**
 * Parses `bytes` with PDF.js whenever `revision` changes and collects page sizes
 * (CSS px at scale 1, including the page's own /Rotate).
 *
 * `owner` is the id of the document (tab) the bytes belong to. While the
 * parsed document belongs to another owner (just after a tab switch) the hook
 * reports "loading" instead of showing the previous tab's pages; after an edit
 * of the same document the previous version stays on screen until the new one
 * is ready.
 */
export function usePdfDocument(bytes: Uint8Array | null, revision: number, owner: string | null = null): PdfDocumentState {
  const [current, setState] = useState<PdfDocumentState & { owner: string | null }>({ ...EMPTY, owner: null })
  /** Previous document: destroyed only once its replacement is on screen (no blank flash on edits). */
  const retiredRef = useRef<PDFDocumentProxy | null>(null)
  /** Owner of the document being shown or loaded. */
  const loadedOwner = useRef<string | null>(null)
  const retire = (): void => {
    void retiredRef.current?.loadingTask.destroy()
    retiredRef.current = null
  }

  useEffect(() => {
    if (!bytes) {
      loadedOwner.current = owner
      setState({ ...EMPTY, owner })
      retire()
      return
    }
    let cancelled = false
    const task = loadPdf(bytes)
    let loaded: PDFDocumentProxy | null = null
    if (loadedOwner.current === owner) {
      setState((s) => ({ ...s, loading: true, error: null }))
    } else {
      // Another document: the previous one is not shown any more, so free it now.
      loadedOwner.current = owner
      setState({ ...LOADING, owner })
      retire()
    }

    task.promise
      .then(async (doc) => {
        loaded = doc
        if (cancelled) return
        // Read real page sizes for up to SIZE_BUDGET_MS before the first paint, so
        // re-renders after an edit keep their layout; the rest is refined afterwards
        // (long documents) starting from a guess: the first page's size.
        const started = performance.now()
        const sizes: PageSize[] = []
        let next = 1
        for (; next <= doc.numPages; next++) {
          if (next > 1 && performance.now() - started > SIZE_BUDGET_MS) break
          sizes.push(pageSize(await doc.getPage(next)))
          if (cancelled) return
        }
        const guess = sizes[0] as PageSize
        while (sizes.length < doc.numPages) sizes.push(guess)
        setState({ doc, pageSizes: sizes, loading: false, error: null, owner })
        retire()

        if (next <= doc.numPages) {
          const refined = sizes.slice()
          let differs = false
          for (; next <= doc.numPages; next++) {
            const size = pageSize(await doc.getPage(next))
            if (cancelled) return
            if (size.width !== guess.width || size.height !== guess.height) differs = true
            refined[next - 1] = size
          }
          if (differs && !cancelled) setState((s) => (s.doc === doc ? { ...s, pageSizes: refined } : s))
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return
        console.error('PDF yüklenemedi', err)
        setState({ ...EMPTY, error: isPasswordError(err) ? 'password' : 'invalid', owner })
        retire()
      })

    return () => {
      cancelled = true
      if (loaded) {
        retire()
        retiredRef.current = loaded
      } else {
        void task.destroy()
      }
    }
    // revision is the reload key; bytes identity changes with it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision])

  if (current.owner !== owner) return bytes ? LOADING : EMPTY
  return current
}
