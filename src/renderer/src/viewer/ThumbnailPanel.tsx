import { memo, useEffect, useRef, type RefObject } from 'react'
import type { PDFDocumentProxy, PageSize } from './pdfjs'
import { isCancelError } from './pdfjs'
import { rotatedSize } from './layout'
import { useI18n } from '../i18n'

const THUMB_WIDTH = 120

interface Props {
  doc: PDFDocumentProxy
  pageSizes: PageSize[]
  rotation: number
  currentPage: number
  onSelect(pageNumber: number): void
}

export function ThumbnailPanel({ doc, pageSizes, rotation, currentPage, onSelect }: Props) {
  const panelRef = useRef<HTMLDivElement>(null)

  // Keep the current page's thumbnail in view.
  useEffect(() => {
    const el = panelRef.current?.querySelector<HTMLElement>(`[data-thumb="${currentPage}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [currentPage])

  return (
    <div ref={panelRef} className="thumb-panel">
      {pageSizes.map((size, i) => (
        <Thumbnail
          key={i}
          doc={doc}
          pageNumber={i + 1}
          size={size}
          rotation={rotation}
          selected={currentPage === i + 1}
          onSelect={onSelect}
          rootRef={panelRef}
        />
      ))}
    </div>
  )
}

interface ThumbProps {
  doc: PDFDocumentProxy
  pageNumber: number
  size: PageSize
  rotation: number
  selected: boolean
  onSelect(pageNumber: number): void
  rootRef: RefObject<HTMLDivElement | null>
}

const Thumbnail = memo(function Thumbnail({ doc, pageNumber, size, rotation, selected, onSelect, rootRef }: ThumbProps) {
  const { t } = useI18n()
  const hostRef = useRef<HTMLDivElement>(null)
  const r = rotatedSize(size, rotation)
  const height = Math.round((r.height * THUMB_WIDTH) / r.width)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    host.replaceChildren()
    let cancelled = false
    let task: { cancel(): void } | null = null

    const render = async (): Promise<void> => {
      try {
        const page = await doc.getPage(pageNumber)
        if (cancelled) return
        const viewport = page.getViewport({ scale: THUMB_WIDTH / page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 }).width, rotation: (page.rotate + rotation) % 360 })
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(viewport.width * dpr)
        canvas.height = Math.floor(viewport.height * dpr)
        const rt = page.render({ canvas, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined })
        task = rt
        await rt.promise
        if (!cancelled) host.replaceChildren(canvas)
      } catch (err) {
        if (!isCancelError(err)) console.error(`Küçük resim ${pageNumber} çizilemedi`, err)
      }
    }

    // Lazy: render only once the thumbnail scrolls into (or near) view.
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect()
          void render()
        }
      },
      { root: rootRef.current, rootMargin: '300px 0px' }
    )
    io.observe(host)

    return () => {
      cancelled = true
      io.disconnect()
      task?.cancel()
    }
  }, [doc, pageNumber, rotation, rootRef])

  return (
    <button
      type="button"
      className={selected ? 'thumb selected' : 'thumb'}
      data-thumb={pageNumber}
      onClick={() => onSelect(pageNumber)}
      aria-current={selected ? 'page' : undefined}
      aria-label={t('thumbnailPage', { page: pageNumber })}
    >
      <div ref={hostRef} className="thumb-canvas" style={{ width: THUMB_WIDTH, height }} />
      <span className="thumb-label">{pageNumber}</span>
    </button>
  )
})
