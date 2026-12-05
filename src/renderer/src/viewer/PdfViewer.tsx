import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import type { PDFDocumentProxy, PageSize } from './pdfjs'
import { PageView, type PageMark } from './PageView'
import { computeLayout, fitScale, rowIndexAt, VIEW_PADDING, type LayoutOptions, type RowBox, type ViewLayout } from './layout'
import type { FindMatch } from './find'
import type { ClickModifiers, PageSelection } from '../state/selection'
import { screenToVisual, type PageView as PageGeometryView, type Point, type Rect } from '../edit/geometry'
import { boxRectToPage } from '../edit/annotate'
import { CLICK_SLOP, isDrag, panScroll, type ScrollPos } from './panTool'

export interface PdfViewerHandle {
  scrollToPage(pageNumber: number): void
  /** The scroll container (for wheel-zoom etc.). */
  element(): HTMLDivElement | null
  /** The page under a screen position and the position on it in visual page points. */
  pageAt(clientX: number, clientY: number): { index: number; point: Point } | null
  /** The page under the centre of a screen rect and the rect on it in visual page points (clipped to the page). */
  clientRectToPage(rect: { left: number; top: number; right: number; bottom: number }): { index: number; rect: Rect } | null
}

/** Scroll position as a document position: page index, fraction of its row above the viewport top, horizontal scroll. */
export interface ViewAnchor {
  index: number
  fraction: number
  left: number
}

interface Props {
  doc: PDFDocumentProxy
  pageSizes: PageSize[]
  scale: number
  rotation: number
  layoutOptions: LayoutOptions
  fitWidth: boolean
  onFitScale(scale: number): void
  onCurrentPageChange(pageNumber: number): void
  findQuery: string
  findMatch: FindMatch | null
  /** Shared page selection; selected pages get a frame. */
  selection: PageSelection
  /** 1-based page that gets a faint frame while nothing is selected. */
  currentPage: number
  /** Click on a page (0-based index) without dragging, with the selection modifiers held; `point` is the visual page point clicked. */
  onPageClick(index: number, modifiers: ClickModifiers, point?: Point): void
  /** Right click on a page (0-based index) at a screen position. */
  onPageContextMenu?(index: number, clientX: number, clientY: number): void
  /** Right click on selected text. */
  onTextContextMenu?(clientX: number, clientY: number): void
  /** The text layer stays selectable under the tool overlay (highlight tool). */
  textSelectable?: boolean
  /** Editing tool layer drawn over each rendered page (crop, image placement); pages are not selectable meanwhile. */
  renderOverlay?: ((index: number, view: PageGeometryView) => ReactNode) | null
  /**
   * Hand tool (or Space held): a left drag scrolls the view, also over an
   * editing tool; a click without movement still selects the page (unless an
   * editing tool is active). The middle button pans in any case.
   */
  handTool?: boolean
  /** A pan gesture started (left button in hand mode or middle button). */
  onPanPress?(): void
  /** Position to show first (a tab switched back to); read on mount only. */
  initialAnchor?: ViewAnchor | null
  /** Reports the scroll position whenever it changes (to restore it later). */
  onViewAnchor?(anchor: ViewAnchor): void
}

interface PanGesture {
  pointerId: number
  button: number
  x: number
  y: number
  start: ScrollPos
  moved: boolean
  /** Page element under the press, for a click without movement. */
  page: HTMLElement | null
}

/** Row of the given 1-based page, if it exists. */
function rowOfPage(layout: ViewLayout, pageNumber: number): RowBox | undefined {
  const box = layout.boxes[pageNumber - 1]
  return box ? layout.rows[box.row] : undefined
}

/** Continuous scroll view (one or more pages per row) with lazy page rendering. */
export const PdfViewer = forwardRef<PdfViewerHandle, Props>(function PdfViewer(
  {
    doc,
    pageSizes,
    scale,
    rotation,
    layoutOptions,
    fitWidth,
    onFitScale,
    onCurrentPageChange,
    findQuery,
    findMatch,
    selection,
    currentPage,
    onPageClick,
    onPageContextMenu,
    onTextContextMenu,
    textSelectable = false,
    renderOverlay,
    handTool = false,
    onPanPress,
    initialAnchor,
    onViewAnchor
  },
  ref
) {
  const scrollRef = useRef<HTMLDivElement>(null)
  /** Inclusive range of page indices near the viewport. */
  const [range, setRange] = useState<[number, number]>([0, 2])
  /** Scroll anchor: a page and the fraction of its row above the top of the viewport. */
  const anchorRef = useRef({ index: initialAnchor?.index ?? 0, fraction: initialAnchor?.fraction ?? 0 })
  /** Horizontal scroll to restore once the content is laid out (zoomed-in tab switched back to). */
  const initialLeftRef = useRef(initialAnchor?.left ?? 0)
  const currentRef = useRef(1)
  const onViewAnchorRef = useRef(onViewAnchor)
  onViewAnchorRef.current = onViewAnchor

  const layout = useMemo(() => computeLayout(pageSizes, scale, rotation, layoutOptions), [pageSizes, scale, rotation, layoutOptions])
  const layoutRef = useRef(layout)
  layoutRef.current = layout

  const setCurrent = useCallback(
    (pageNumber: number) => {
      if (pageNumber === currentRef.current) return
      currentRef.current = pageNumber
      onCurrentPageChange(pageNumber)
    },
    [onCurrentPageChange]
  )

  const update = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const { rows } = layoutRef.current
    if (rows.length === 0) return
    const top = el.scrollTop
    const h = el.clientHeight
    const first = rows[rowIndexAt(rows, top - h)]!.first
    const last = rows[rowIndexAt(rows, top + 2 * h)]!.last
    setRange((r) => (r[0] === first && r[1] === last ? r : [first, last]))

    const anchorRow = rows[rowIndexAt(rows, top)]!
    anchorRef.current = { index: anchorRow.first, fraction: anchorRow.height ? (top - anchorRow.top) / anchorRow.height : 0 }
    onViewAnchorRef.current?.({ ...anchorRef.current, left: el.scrollLeft })

    // The current page is in the row a third down the viewport; a page already
    // current in that row stays current (e.g. after jumping to a right-hand page).
    const row = rows[rowIndexAt(rows, top + h / 3)]!
    const current = currentRef.current - 1
    if (current < row.first || current > row.last) setCurrent(row.first + 1)
  }, [setCurrent])

  // Keep the same document position when scale / rotation / layout / page sizes change.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const { index, fraction } = anchorRef.current
    const row = rowOfPage(layout, Math.min(index, layout.boxes.length - 1) + 1)
    if (row) el.scrollTop = index === 0 && fraction <= 0 ? 0 : row.top + fraction * row.height
    if (initialLeftRef.current > 0 && el.scrollWidth > el.clientWidth) {
      el.scrollLeft = initialLeftRef.current
      initialLeftRef.current = 0
    }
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

  // Fit-width: the widest row fills the width (four-page mode: two rows also fit in height).
  useEffect(() => {
    const el = scrollRef.current
    if (!el || !fitWidth || pageSizes.length === 0) return
    const compute = (): void => {
      const width = el.clientWidth - VIEW_PADDING * 2
      const height = el.clientHeight - VIEW_PADDING * 2
      const s = width > 50 ? fitScale(pageSizes, rotation, layoutOptions, width, height) : null
      if (s) onFitScale(Math.floor(s * 1000) / 1000)
    }
    compute()
    const ro = new ResizeObserver(compute)
    ro.observe(el)
    return () => ro.disconnect()
  }, [fitWidth, pageSizes, rotation, layoutOptions, onFitScale])

  /** Visual page point of a screen position on a page element. */
  const pointOn = (el: HTMLElement, clientX: number, clientY: number): Point | undefined => {
    const view = pageViewRef.current(Number(el.dataset.page) - 1)
    if (!view) return undefined
    const r = el.getBoundingClientRect()
    return screenToVisual({ x: clientX - r.left, y: clientY - r.top }, view)
  }

  /** Geometry of page `index` as shown now (visual size, box size, view rotation). */
  const pageView = useCallback(
    (index: number): PageGeometryView | null => {
      const box = layoutRef.current.boxes[index]
      const page = pageSizes[index]
      return box && page ? { page, box: { width: box.width, height: box.height }, viewRotation: rotation } : null
    },
    [pageSizes, rotation]
  )
  const pageViewRef = useRef(pageView)
  pageViewRef.current = pageView

  useImperativeHandle(
    ref,
    () => ({
      pageAt(clientX: number, clientY: number) {
        const el = document
          .elementsFromPoint(clientX, clientY)
          .map((e) => e.closest<HTMLElement>('.viewer-content [data-page]'))
          .find((e) => !!e)
        if (!el) return null
        const index = Number(el.dataset.page) - 1
        const view = pageView(index)
        if (!view) return null
        const r = el.getBoundingClientRect()
        return { index, point: screenToVisual({ x: clientX - r.left, y: clientY - r.top }, view) }
      },
      clientRectToPage(rect) {
        const cx = (rect.left + rect.right) / 2
        const cy = (rect.top + rect.bottom) / 2
        const el = Array.from(scrollRef.current?.querySelectorAll<HTMLElement>('.viewer-content [data-page]') ?? []).find((e) => {
          const r = e.getBoundingClientRect()
          return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom
        })
        if (!el) return null
        const index = Number(el.dataset.page) - 1
        const view = pageView(index)
        if (!view) return null
        const r = el.getBoundingClientRect()
        const onPage = boxRectToPage({ x: rect.left - r.left, y: rect.top - r.top, width: rect.right - rect.left, height: rect.bottom - rect.top }, view)
        return onPage ? { index, rect: onPage } : null
      },
      scrollToPage(pageNumber: number) {
        const el = scrollRef.current
        const row = rowOfPage(layoutRef.current, pageNumber)
        if (!el || !row) return
        setCurrent(pageNumber)
        el.scrollTop = row.top - VIEW_PADDING / 2
      },
      element: () => scrollRef.current
    }),
    [setCurrent, pageView]
  )

  // Page selection by clicking a page. Only a click without pointer movement and
  // without a text selection counts, so selecting text inside a page still works.
  const selected = useMemo(() => new Set(selection.pages), [selection])
  const pressRef = useRef<{ x: number; y: number } | null>(null)
  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    pressRef.current = e.button === 0 ? { x: e.clientX, y: e.clientY } : null
  }
  const onClick = (e: MouseEvent<HTMLDivElement>): void => {
    const press = pressRef.current
    pressRef.current = null
    if (renderOverlay) return // a tool owns the pointer
    if (!press || Math.hypot(e.clientX - press.x, e.clientY - press.y) > CLICK_SLOP) return
    if (e.detail > 1) return // double/triple click selects words and lines
    const textSelection = window.getSelection()
    if (textSelection && !textSelection.isCollapsed) return
    const page = (e.target as HTMLElement).closest<HTMLElement>('[data-page]')
    if (!page) return
    onPageClick(Number(page.dataset.page) - 1, { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey }, pointOn(page, e.clientX, e.clientY))
  }

  // Panning: left drag with the hand tool, middle drag always. Handled in the capture
  // phase on the scroll container, so it wins over text selection and the editing
  // tools' own pointer handling; pointer capture keeps it going outside the window.
  const panRef = useRef<PanGesture | null>(null)
  const [panning, setPanning] = useState(false)
  const onPanPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    const el = scrollRef.current
    if (!el || panRef.current) return
    if (!(e.button === 1 || (e.button === 0 && handTool))) return
    // Presses on the scroll bars keep their own behaviour.
    const r = el.getBoundingClientRect()
    if (e.clientX - r.left >= el.clientLeft + el.clientWidth || e.clientY - r.top >= el.clientTop + el.clientHeight) return
    e.preventDefault() // no text selection, no autoscroll
    e.stopPropagation()
    el.setPointerCapture(e.pointerId)
    if (e.button === 0) {
      window.getSelection()?.removeAllRanges() // like an ordinary click
      el.focus({ preventScroll: true }) // keyboard scrolling keeps working
    }
    pressRef.current = null
    panRef.current = {
      pointerId: e.pointerId,
      button: e.button,
      x: e.clientX,
      y: e.clientY,
      start: { left: el.scrollLeft, top: el.scrollTop },
      moved: false,
      page: (e.target as HTMLElement).closest<HTMLElement>('.viewer-content [data-page]')
    }
    onPanPress?.()
  }
  const onPanPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const pan = panRef.current
    const el = scrollRef.current
    if (!pan || !el || e.pointerId !== pan.pointerId) return
    const dx = e.clientX - pan.x
    const dy = e.clientY - pan.y
    if (!pan.moved) {
      if (!isDrag(dx, dy)) return
      pan.moved = true
      setPanning(true)
    }
    const pos = panScroll(pan.start, dx, dy, { maxLeft: el.scrollWidth - el.clientWidth, maxTop: el.scrollHeight - el.clientHeight })
    el.scrollLeft = pos.left
    el.scrollTop = pos.top
  }
  const endPan = (e: PointerEvent<HTMLDivElement>, click: boolean): void => {
    const pan = panRef.current
    if (!pan || e.pointerId !== pan.pointerId) return
    if (click && pan.moved) onPanPointerMove(e) // the release point, in case its last move was coalesced away
    panRef.current = null
    setPanning(false)
    const el = scrollRef.current
    if (el?.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
    // A click without movement selects the page, as with the select tool.
    if (click && !pan.moved && pan.button === 0 && pan.page && !renderOverlay) {
      onPageClick(Number(pan.page.dataset.page) - 1, { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey }, pointOn(pan.page, e.clientX, e.clientY))
    }
  }

  const onContextMenu = (e: MouseEvent<HTMLDivElement>): void => {
    const textSelection = window.getSelection()
    if (textSelection && !textSelection.isCollapsed && (!renderOverlay || textSelectable)) {
      // Right click on selected text: the text menu (highlight) instead of the page menu.
      if (onTextContextMenu) {
        e.preventDefault()
        onTextContextMenu(e.clientX, e.clientY)
      }
      return
    }
    if (!onPageContextMenu || renderOverlay) return
    const page = (e.target as HTMLElement).closest<HTMLElement>('[data-page]')
    if (!page) return
    e.preventDefault()
    onPageContextMenu(Number(page.dataset.page) - 1, e.clientX, e.clientY)
  }

  // Bring the row of the current find match into view; PageView scrolls to the exact hit.
  useEffect(() => {
    if (!findMatch) return
    const el = scrollRef.current
    const row = rowOfPage(layoutRef.current, findMatch.page)
    if (!el || !row) return
    setCurrent(findMatch.page)
    if (row.top + row.height < el.scrollTop || row.top > el.scrollTop + el.clientHeight) {
      el.scrollTop = row.top - VIEW_PADDING / 2
    }
  }, [findMatch, setCurrent])

  return (
    <div
      ref={scrollRef}
      className={['viewer-scroll', handTool && 'hand', panning && 'panning'].filter(Boolean).join(' ')}
      tabIndex={-1}
      onPointerDownCapture={onPanPointerDown}
      onPointerMove={onPanPointerMove}
      onPointerUp={(e) => endPan(e, true)}
      onPointerCancel={(e) => endPan(e, false)}
      onLostPointerCapture={(e) => endPan(e, false)}
      // Chromium starts its autoscroll mode on a middle press; the middle button pans instead.
      onMouseDown={(e) => {
        if (e.button === 1) e.preventDefault()
      }}
    >
      <div
        className={renderOverlay && !textSelectable ? 'viewer-content tool-active' : 'viewer-content'}
        style={{ height: layout.totalHeight, minWidth: layout.maxWidth + VIEW_PADDING * 2 }}
        onPointerDown={onPointerDown}
        onClick={onClick}
        onContextMenu={onContextMenu}
      >
        {layout.boxes.map((box, i) => {
          if (i < range[0] - 2 || i > range[1] + 2) return null // keep the DOM small for long documents
          const pageNumber = i + 1
          const rowWidth = layout.rows[box.row]!.width
          const mark: PageMark = selected.has(i) ? 'selected' : selected.size === 0 && pageNumber === currentPage ? 'current' : null
          // Rows are centred as a whole; pages keep their key (and canvas) across layout changes.
          return (
            <div key={pageNumber} className="page-slot" style={{ top: box.top, left: `calc(50% - ${rowWidth / 2}px + ${box.left}px)` }}>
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
                mark={mark}
              />
              {renderOverlay && renderOverlay(i, { page: pageSizes[i]!, box: { width: box.width, height: box.height }, viewRotation: rotation })}
            </div>
          )
        })}
      </div>
    </div>
  )
})
