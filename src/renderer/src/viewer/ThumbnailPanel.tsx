import { memo, useEffect, useMemo, useRef, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'
import type { PDFDocumentProxy, PageSize } from './pdfjs'
import { isCancelError } from './pdfjs'
import { rotatedSize } from './layout'
import { useI18n } from '../i18n'
import type { ClickModifiers, PageSelection } from '../state/selection'

const THUMB_WIDTH = 120

interface Props {
  doc: PDFDocumentProxy
  pageSizes: PageSize[]
  rotation: number
  currentPage: number
  selection: PageSelection
  /** Click on a thumbnail (0-based page index) with the selection modifiers held. */
  onPageClick(index: number, modifiers: ClickModifiers): void
  onSelectAll(): void
}

/**
 * Page thumbnails. Click selects a page, Ctrl+click toggles, Shift+click
 * selects a range, Ctrl+A selects all (Esc, handled by the app, clears).
 */
export function ThumbnailPanel({ doc, pageSizes, rotation, currentPage, selection, onPageClick, onSelectAll }: Props) {
  const panelRef = useRef<HTMLDivElement>(null)
  const selected = useMemo(() => new Set(selection.pages), [selection])

  // Keep the current page's thumbnail in view.
  useEffect(() => {
    const el = panelRef.current?.querySelector<HTMLElement>(`[data-thumb="${currentPage}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [currentPage])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
      e.preventDefault()
      onSelectAll()
    }
  }

  return (
    <div ref={panelRef} className="thumb-panel" role="group" onKeyDown={onKeyDown}>
      {pageSizes.map((size, i) => (
        <Thumbnail
          key={i}
          doc={doc}
          index={i}
          size={size}
          rotation={rotation}
          current={currentPage === i + 1}
          selected={selected.has(i)}
          onClick={onPageClick}
          rootRef={panelRef}
        />
      ))}
    </div>
  )
}

interface ThumbProps {
  doc: PDFDocumentProxy
  index: number
  size: PageSize
  rotation: number
  current: boolean
  selected: boolean
  onClick(index: number, modifiers: ClickModifiers): void
  rootRef: RefObject<HTMLDivElement | null>
}

const Thumbnail = memo(function Thumbnail({ doc, index, size, rotation, current, selected, onClick, rootRef }: ThumbProps) {
  const { t } = useI18n()
  const hostRef = useRef<HTMLDivElement>(null)
  const pageNumber = index + 1
  const r = rotatedSize(size, rotation)
  const height = Math.round((r.height * THUMB_WIDTH) / r.width)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let cancelled = false
    let task: { cancel(): void } | null = null

    const render = async (): Promise<void> => {
      try {
        const page = await doc.getPage(pageNumber)
        if (cancelled) return
        const pageRotation = (page.rotate + rotation) % 360
        const scale = THUMB_WIDTH / page.getViewport({ scale: 1, rotation: pageRotation }).width
        const viewport = page.getViewport({ scale, rotation: pageRotation })
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(viewport.width * dpr)
        canvas.height = Math.floor(viewport.height * dpr)
        const rt = page.render({ canvas, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined })
        task = rt
        await rt.promise
        // Swap only when ready: after an edit the old image stays until the new one is drawn.
        if (!cancelled) host.replaceChildren(canvas)
      } catch (err) {
        if (!isCancelError(err) && !cancelled) console.error(`Küçük resim ${pageNumber} çizilemedi`, err)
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

  const handleClick = (e: MouseEvent<HTMLButtonElement>): void => {
    onClick(index, { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey })
  }

  const className = ['thumb', current && 'current', selected && 'selected'].filter(Boolean).join(' ')
  return (
    <button
      type="button"
      className={className}
      data-thumb={pageNumber}
      onClick={handleClick}
      aria-current={current ? 'page' : undefined}
      aria-pressed={selected}
      aria-label={t('thumbnailPage', { page: pageNumber })}
    >
      <div ref={hostRef} className="thumb-canvas" style={{ width: THUMB_WIDTH, height }} />
      <span className="thumb-label">{pageNumber}</span>
    </button>
  )
})
