import { useEffect, useRef, useState } from 'react'
import { loadPdf, isPasswordError, type PDFDocumentProxy, type PageSize } from './pdfjs'

export interface PdfDocumentState {
  doc: PDFDocumentProxy | null
  pageSizes: PageSize[]
  loading: boolean
  error: 'password' | 'invalid' | null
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
        const first = (await doc.getPage(1)).getViewport({ scale: 1 })
        // Show immediately with the first page's size, then refine.
        let sizes: PageSize[] = Array.from({ length: doc.numPages }, () => ({ width: first.width, height: first.height }))
        if (cancelled) return
        setState({ doc, pageSizes: sizes, loading: false, error: null })
        retire()

        if (doc.numPages > 1) {
          const refined = sizes.slice()
          let differs = false
          for (let i = 2; i <= doc.numPages; i++) {
            const vp = (await doc.getPage(i)).getViewport({ scale: 1 })
            if (cancelled) return
            if (vp.width !== first.width || vp.height !== first.height) differs = true
            refined[i - 1] = { width: vp.width, height: vp.height }
          }
          if (differs && !cancelled) {
            sizes = refined
            setState((s) => (s.doc === doc ? { ...s, pageSizes: sizes } : s))
          }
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
