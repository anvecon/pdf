import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from 'react'
import type { PDFDocumentProxy, PageSize } from './pdfjs'
import { isCancelError } from './pdfjs'
import { rotatedSize } from './layout'
import { shortcutKey } from './panTool'
import { useI18n } from '../i18n'
import type { ClickModifiers, PageSelection } from '../state/selection'
import { dropIndexAt, isNoopMove } from '../edit/pageMoves'

const THUMB_WIDTH = 120
/** Pointer travel (px) before a press on a thumbnail becomes a drag. */
const DRAG_SLOP = 6
/** Distance from the panel edge (px) where dragging scrolls the panel, and the top speed (px per frame). */
const AUTO_SCROLL_ZONE = 48
const AUTO_SCROLL_SPEED = 18

interface Props {
  doc: PDFDocumentProxy
  pageSizes: PageSize[]
  rotation: number
  currentPage: number
  selection: PageSelection
  /** Click on a thumbnail (0-based page index) with the selection modifiers held. */
  onPageClick(index: number, modifiers: ClickModifiers): void
  onSelectAll(): void
  /** Drag & drop reorder: move `pages` before the page now at `toIndex` (0..pageCount). */
  onMovePages(pages: number[], toIndex: number): void
  /** PDF files dropped between thumbnails, to be inserted at `atIndex`. */
  onDropFiles(files: File[], atIndex: number): void
  /** Right click on a thumbnail. */
  onPageContextMenu(index: number, clientX: number, clientY: number): void
}

interface DragState {
  pages: number[]
  /** Insertion index under the pointer. */
  index: number
  x: number
  y: number
}

/**
 * Page thumbnails. Click selects a page, Ctrl+click toggles, Shift+click
 * selects a range, Ctrl+A selects all (Esc, handled by the app, clears).
 * Dragging thumbnails reorders pages (a selected thumbnail drags the whole
 * selection); dropping a PDF file between thumbnails inserts its pages there.
 */
export function ThumbnailPanel({
  doc,
  pageSizes,
  rotation,
  currentPage,
  selection,
  onPageClick,
  onSelectAll,
  onMovePages,
  onDropFiles,
  onPageContextMenu
}: Props) {
  const { t } = useI18n()
  const panelRef = useRef<HTMLDivElement>(null)
  const selected = useMemo(() => new Set(selection.pages), [selection])
  const [drag, setDrag] = useState<DragState | null>(null)
  const [fileDropIndex, setFileDropIndex] = useState<number | null>(null)
  const pressRef = useRef<{ index: number; x: number; y: number; pointerId: number } | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const suppressClickRef = useRef(false)
  const scrollFrameRef = useRef(0)

  // Keep the current page's thumbnail in view.
  useEffect(() => {
    const el = panelRef.current?.querySelector<HTMLElement>(`[data-thumb="${currentPage}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [currentPage])

  /** Insertion index for a pointer at clientY (thumbnail centres, in screen coordinates). */
  const indexAt = useCallback((clientY: number): number => {
    const thumbs = panelRef.current?.querySelectorAll<HTMLElement>('[data-thumb]') ?? []
    const centers = Array.from(thumbs, (el) => {
      const r = el.getBoundingClientRect()
      return r.top + r.height / 2
    })
    return dropIndexAt(centers, clientY)
  }, [])

  /** Y offset (in the panel's scroll content) of the gap before thumbnail `index`. */
  const gapTop = (index: number): number => {
    const panel = panelRef.current
    if (!panel) return 0
    const thumbs = panel.querySelectorAll<HTMLElement>('[data-thumb]')
    const before = thumbs[index - 1]
    const after = thumbs[index]
    if (before && after) return (before.offsetTop + before.offsetHeight + after.offsetTop) / 2
    if (after) return after.offsetTop - 5
    if (before) return before.offsetTop + before.offsetHeight + 5
    return 0
  }

  const updateDrag = (next: DragState | null): void => {
    dragRef.current = next
    setDrag(next)
  }

  const stopAutoScroll = (): void => {
    cancelAnimationFrame(scrollFrameRef.current)
    scrollFrameRef.current = 0
  }

  // Scroll while the pointer is held near the top or bottom edge.
  const autoScroll = (): void => {
    const panel = panelRef.current
    const d = dragRef.current
    if (!panel || !d) return stopAutoScroll()
    const r = panel.getBoundingClientRect()
    let speed = 0
    if (d.y < r.top + AUTO_SCROLL_ZONE) speed = -Math.ceil(((r.top + AUTO_SCROLL_ZONE - d.y) / AUTO_SCROLL_ZONE) * AUTO_SCROLL_SPEED)
    else if (d.y > r.bottom - AUTO_SCROLL_ZONE) speed = Math.ceil(((d.y - (r.bottom - AUTO_SCROLL_ZONE)) / AUTO_SCROLL_ZONE) * AUTO_SCROLL_SPEED)
    if (speed !== 0) {
      panel.scrollTop += speed
      const index = indexAt(d.y)
      if (index !== d.index) updateDrag({ ...d, index })
    }
    scrollFrameRef.current = requestAnimationFrame(autoScroll)
  }

  useEffect(() => stopAutoScroll, [])

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    const thumb = (e.target as HTMLElement).closest<HTMLElement>('[data-thumb]')
    if (!thumb) return
    pressRef.current = { index: Number(thumb.dataset.thumb) - 1, x: e.clientX, y: e.clientY, pointerId: e.pointerId }
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const press = pressRef.current
    const d = dragRef.current
    if (d) {
      updateDrag({ ...d, x: e.clientX, y: e.clientY, index: indexAt(e.clientY) })
      return
    }
    if (!press || press.pointerId !== e.pointerId) return
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < DRAG_SLOP) return
    // Start dragging: the whole selection when the pressed page is part of it.
    const pages = selected.has(press.index) ? [...selection.pages] : [press.index]
    panelRef.current?.setPointerCapture(e.pointerId)
    updateDrag({ pages, index: indexAt(e.clientY), x: e.clientX, y: e.clientY })
    if (!scrollFrameRef.current) scrollFrameRef.current = requestAnimationFrame(autoScroll)
  }

  const endDrag = (e: PointerEvent<HTMLDivElement>, commit: boolean): void => {
    pressRef.current = null
    const d = dragRef.current
    if (!d) return
    stopAutoScroll()
    updateDrag(null)
    if (panelRef.current?.hasPointerCapture(e.pointerId)) panelRef.current.releasePointerCapture(e.pointerId)
    suppressClickRef.current = true // the click that ends a drag is not a selection click
    window.setTimeout(() => (suppressClickRef.current = false), 0)
    if (commit && !isNoopMove(pageSizes.length, d.pages, d.index)) onMovePages(d.pages, d.index)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && shortcutKey(e.key, e.code) === 'a') {
      e.preventDefault()
      onSelectAll()
    } else if (e.key === 'Escape' && dragRef.current) {
      e.preventDefault()
      e.stopPropagation()
      stopAutoScroll()
      updateDrag(null)
      pressRef.current = null
    }
  }

  // External files (PDF) dragged over the panel: show where they would go.
  const hasFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer.types).includes('Files')
  const onDragOver = (e: DragEvent<HTMLDivElement>): void => {
    if (!hasFiles(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    const index = indexAt(e.clientY)
    setFileDropIndex((i) => (i === index ? i : index))
  }
  const onDragLeave = (e: DragEvent<HTMLDivElement>): void => {
    if (!panelRef.current?.contains(e.relatedTarget as Node | null)) setFileDropIndex(null)
  }
  const onDrop = (e: DragEvent<HTMLDivElement>): void => {
    if (!hasFiles(e)) return
    e.preventDefault()
    const index = indexAt(e.clientY)
    setFileDropIndex(null)
    onDropFiles(Array.from(e.dataTransfer.files), index)
  }

  const onThumbClick = useCallback(
    (index: number, modifiers: ClickModifiers) => {
      if (suppressClickRef.current) return
      onPageClick(index, modifiers)
    },
    [onPageClick]
  )
  const onThumbContextMenu = useCallback(
    (index: number, e: MouseEvent) => {
      e.preventDefault()
      onPageContextMenu(index, e.clientX, e.clientY)
    },
    [onPageContextMenu]
  )

  const indicator = drag ? (isNoopMove(pageSizes.length, drag.pages, drag.index) ? null : drag.index) : fileDropIndex
  const dragging = useMemo(() => new Set(drag?.pages ?? []), [drag])

  return (
    <div
      ref={panelRef}
      className={drag ? 'thumb-panel dragging' : 'thumb-panel'}
      role="group"
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => endDrag(e, true)}
      onPointerCancel={(e) => endDrag(e, false)}
      onLostPointerCapture={(e) => endDrag(e, true)}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {pageSizes.map((size, i) => (
        <Thumbnail
          key={i}
          doc={doc}
          index={i}
          size={size}
          rotation={rotation}
          current={currentPage === i + 1}
          selected={selected.has(i)}
          dragged={dragging.has(i)}
          onClick={onThumbClick}
          onContextMenu={onThumbContextMenu}
          rootRef={panelRef}
        />
      ))}
      {indicator !== null && <div className="thumb-drop-indicator" style={{ top: gapTop(indicator) }} aria-hidden="true" />}
      {drag && (
        <div className="thumb-drag-badge" style={{ left: drag.x + 14, top: drag.y + 10 }} aria-hidden="true">
          {t('pageCount', { count: drag.pages.length })}
        </div>
      )}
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
  dragged: boolean
  onClick(index: number, modifiers: ClickModifiers): void
  onContextMenu(index: number, e: MouseEvent): void
  rootRef: RefObject<HTMLDivElement | null>
}

const Thumbnail = memo(function Thumbnail({ doc, index, size, rotation, current, selected, dragged, onClick, onContextMenu, rootRef }: ThumbProps) {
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

  const className = ['thumb', current && 'current', selected && 'selected', dragged && 'dragged'].filter(Boolean).join(' ')
  return (
    <button
      type="button"
      className={className}
      data-thumb={pageNumber}
      onClick={handleClick}
      onContextMenu={(e) => onContextMenu(index, e)}
      aria-current={current ? 'page' : undefined}
      aria-pressed={selected}
      aria-label={t('thumbnailPage', { page: pageNumber })}
    >
      <div ref={hostRef} className="thumb-canvas" style={{ width: THUMB_WIDTH, height }} />
      <span className="thumb-label">{pageNumber}</span>
    </button>
  )
})
