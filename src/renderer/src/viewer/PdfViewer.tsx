import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PDFDocumentProxy, PageSize } from './pdfjs'
import { PageView } from './PageView'
import { computeLayout, pageIndexAt, rotatedSize, VIEW_PADDING } from './layout'
import type { FindMatch } from './find'

export interface PdfViewerHandle {
  scrollToPage(pageNumber: number): void
  /** The scroll container (for wheel-zoom etc.). */
  element(): HTMLDivElement | null
}

interface Props {
  doc: PDFDocumentProxy
  pageSizes: PageSize[]
  scale: number
  rotation: number
  fitWidth: boolean
  onFitScale(scale: number): void
  onCurrentPageChange(pageNumber: number): void
  findQuery: string
  findMatch: FindMatch | null
}

/** Continuous vertical scroll view with lazy page rendering. */
export const PdfViewer = forwardRef<PdfViewerHandle, Props>(function PdfViewer(
  { doc, pageSizes, scale, rotation, fitWidth, onFitScale, onCurrentPageChange, findQuery, findMatch },
  ref
) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState<[number, number]>([0, 2])
  /** Scroll anchor: page index and fraction of that page at the top of the viewport. */
  const anchorRef = useRef({ index: 0, fraction: 0 })
  const currentRef = useRef(1)

  const layout = useMemo(() => computeLayout(pageSizes, scale, rotation), [pageSizes, scale, rotation])
  const layoutRef = useRef(layout)
  layoutRef.current = layout

  const update = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const { boxes } = layoutRef.current
    if (boxes.length === 0) return
    const top = el.scrollTop
    const h = el.clientHeight
    const first = pageIndexAt(boxes, top - h)
    const last = pageIndexAt(boxes, top + 2 * h)
    setRange((r) => (r[0] === first && r[1] === last ? r : [first, last]))

    const idx = pageIndexAt(boxes, top)
    const box = boxes[idx]
    anchorRef.current = { index: idx, fraction: box.height ? (top - box.top) / box.height : 0 }

    const current = pageIndexAt(boxes, top + h / 3) + 1
    if (current !== currentRef.current) {
      currentRef.current = current
      onCurrentPageChange(current)
    }
  }, [onCurrentPageChange])

  // Keep the same document position when scale / rotation / page sizes change.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const { index, fraction } = anchorRef.current
    const box = layout.boxes[Math.min(index, layout.boxes.length - 1)]
    if (box) el.scrollTop = index === 0 && fraction <= 0 ? 0 : box.top + fraction * box.height
    update()
  }, [layout, update])

  // Scroll handler (rAF-throttled)
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let frame = 0
    const onScroll = (): void => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        update()
      })
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(frame)
    }
  }, [update])

  // Fit-width: recompute on container resize.
  useEffect(() => {
    const el = scrollRef.current
    if (!el || !fitWidth || pageSizes.length === 0) return
    const compute = (): void => {
      const maxBase = Math.max(...pageSizes.map((s) => rotatedSize(s, rotation).width))
      const available = el.clientWidth - VIEW_PADDING * 2
      if (maxBase > 0 && available > 50) onFitScale(Math.round((available / maxBase) * 1000) / 1000)
    }
    compute()
    const ro = new ResizeObserver(compute)
    ro.observe(el)
    return () => ro.disconnect()
  }, [fitWidth, pageSizes, rotation, onFitScale])

  useImperativeHandle(
    ref,
    () => ({
      scrollToPage(pageNumber: number) {
        const el = scrollRef.current
        const box = layoutRef.current.boxes[pageNumber - 1]
        if (el && box) el.scrollTop = box.top - VIEW_PADDING / 2
      },
      element: () => scrollRef.current
    }),
    []
  )

  // Bring the page of the current find match into range; PageView scrolls to the exact hit.
  useEffect(() => {
    if (!findMatch) return
    const el = scrollRef.current
    const box = layoutRef.current.boxes[findMatch.page - 1]
    if (!el || !box) return
    if (box.top + box.height < el.scrollTop || box.top > el.scrollTop + el.clientHeight) {
      el.scrollTop = box.top - VIEW_PADDING / 2
    }
  }, [findMatch])

  return (
    <div ref={scrollRef} className="viewer-scroll" tabIndex={-1}>
      <div className="viewer-content" style={{ height: layout.totalHeight, minWidth: layout.maxWidth + VIEW_PADDING * 2 }}>
        {layout.boxes.map((box, i) => {
          if (i < range[0] - 2 || i > range[1] + 2) return null // keep the DOM small for long documents
          const pageNumber = i + 1
          return (
            <div key={pageNumber} className="page-slot" style={{ top: box.top, height: box.height }}>
              <PageView
                doc={doc}
                pageNumber={pageNumber}
                scale={scale}
                rotation={rotation}
                width={box.width}
                height={box.height}
                active={i >= range[0] && i <= range[1]}
                findQuery={findQuery}
                findCurrent={findMatch && findMatch.page === pageNumber ? findMatch.indexInPage : -1}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
})
