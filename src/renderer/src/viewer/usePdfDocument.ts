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

/**
 * Parses `bytes` with PDF.js whenever `revision` changes and collects page sizes
 * (CSS px at scale 1, including the page's own /Rotate).
 */
export function usePdfDocument(bytes: Uint8Array | null, revision: number): PdfDocumentState {
  const [state, setState] = useState<PdfDocumentState>(EMPTY)
  /** Previous document: destroyed only once its replacement is on screen (no blank flash on edits). */
  const retiredRef = useRef<PDFDocumentProxy | null>(null)
  const retire = (): void => {
    void retiredRef.current?.loadingTask.destroy()
    retiredRef.current = null
  }

  useEffect(() => {
    if (!bytes) {
      setState(EMPTY)
      retire()
      return
    }
    let cancelled = false
    const task = loadPdf(bytes)
    let loaded: PDFDocumentProxy | null = null
    setState((s) => ({ ...s, loading: true, error: null }))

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
        setState({ doc, pageSizes: sizes, loading: false, error: null })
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
        setState({ ...EMPTY, error: isPasswordError(err) ? 'password' : 'invalid' })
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

  return state
}
