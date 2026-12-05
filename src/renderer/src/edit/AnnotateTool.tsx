/**
 * Markup tools on the page: drawing a new annotation, editing the selected
 * one (move, resize, line end points), and the floating style bar. The PDF
 * work happens in the core (core/pdf-edit/annotations.ts) through App.tsx; this
 * file only turns pointer input into visual geometry and draws previews.
 */
import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react'
// The module itself, not the core index (which pulls in fontkit).
import type { AnnotationGeometry, AnnotationInfo, AnnotationPatch } from '@core/pdf-edit/annotations'
import { geometryBounds, mapGeometry } from '@core/pdf-edit/annotations'
import { useI18n } from '../i18n'
import type { SimpleKey } from '../i18n/types'
import { Icon } from '../components/Icons'
import { RectEditor, pointerToVisual } from './RectEditor'
import { ALL_HANDLES, visualRectToScreen, visualToScreen, type PageView, type Point } from './geometry'
import { appendInkPoint, clampToPage, draftGeometry, normalizeHex, PALETTE, snapAngle, STROKE_WIDTHS, type MarkupStyle } from './annotate'
import type { AnnotateTool } from '../viewer/panTool'

// ---- Labels and icons ----------------------------------------------------------------------

export const TOOL_LABEL: Record<AnnotateTool, SimpleKey> = {
  highlight: 'annotateHighlight',
  rectangle: 'annotateRectangle',
  ellipse: 'annotateEllipse',
  arrow: 'annotateArrow',
  line: 'annotateLine',
  ink: 'annotatePen'
}

export const TOOL_ICON: Record<AnnotateTool, () => ReactNode> = {
  highlight: Icon.highlight,
  rectangle: Icon.square,
  ellipse: Icon.ellipse,
  arrow: Icon.arrow,
  line: Icon.line,
  ink: Icon.pen
}

const TOOL_HINT: Record<AnnotateTool, SimpleKey> = {
  highlight: 'annotateHintHighlight',
  rectangle: 'annotateHintShape',
  ellipse: 'annotateHintShape',
  arrow: 'annotateHintLine',
  line: 'annotateHintLine',
  ink: 'annotateHintPen'
}

const COLOR_LABEL: Record<(typeof PALETTE)[number]['id'], SimpleKey> = {
  red: 'colorRed',
  blue: 'colorBlue',
  green: 'colorGreen',
  yellow: 'colorYellow',
  black: 'colorBlack'
}

// ---- Preview --------------------------------------------------------------------------------

export interface PreviewStyle {
  color: string
  width: number
  fill: string | null
  fillOpacity: number
  opacity: number
  arrowHead: 'open' | 'closed'
}

/** Preview style of a tool drawing with `style`. */
export function toolPreviewStyle(tool: AnnotateTool, style: MarkupStyle): PreviewStyle {
  if (tool === 'highlight') return { color: style.highlightColor, width: 0, fill: null, fillOpacity: 0, opacity: 0.5, arrowHead: 'open' }
  return {
    color: style.color,
    width: style.width,
    fill: style.fill && (tool === 'rectangle' || tool === 'ellipse') ? style.color : null,
    fillOpacity: 0.25,
    opacity: 1,
    arrowHead: style.arrowHead
  }
}

function infoPreviewStyle(info: AnnotationInfo): PreviewStyle {
  const s = info.style
  return { color: s.color, width: s.width, fill: s.fill, fillOpacity: s.fillOpacity, opacity: s.opacity, arrowHead: s.arrowHead }
}

/** Pixels per point on screen. */
function screenScale(view: PageView): number {
  const a = visualToScreen({ x: 0, y: 0 }, view)
  const b = visualToScreen({ x: 1, y: 0 }, view)
  return Math.hypot(b.x - a.x, b.y - a.y)
}

const pts = (list: Point[]): string => list.map((p) => `${p.x},${p.y}`).join(' ')

/** SVG preview of a geometry, drawn over the page box (screen pixels). */
export function AnnotPreview({ geometry, style, view }: { geometry: AnnotationGeometry; style: PreviewStyle; view: PageView }) {
  const s = screenScale(view)
  const P = (p: Point): Point => visualToScreen(p, view)
  const w = Math.max(1, style.width * s)
  const stroke = { stroke: style.color, strokeWidth: w, strokeOpacity: style.opacity }
  let content: ReactNode = null
  switch (geometry.kind) {
    case 'highlight':
      content = geometry.quads.map((q, i) => (
        <polygon key={i} points={pts([P(q[0]), P(q[1]), P(q[3]), P(q[2])])} fill={style.color} fillOpacity={style.opacity} style={{ mixBlendMode: 'multiply' }} />
      ))
      break
    case 'rectangle':
    case 'ellipse': {
      const r = visualRectToScreen(geometry.rect, view)
      const fill = style.fill ?? 'none'
      const fillOpacity = style.fill ? style.fillOpacity * style.opacity : 0
      content =
        geometry.kind === 'rectangle' ? (
          <rect x={r.x} y={r.y} width={r.width} height={r.height} fill={fill} fillOpacity={fillOpacity} {...stroke} />
        ) : (
          <ellipse cx={r.x + r.width / 2} cy={r.y + r.height / 2} rx={r.width / 2} ry={r.height / 2} fill={fill} fillOpacity={fillOpacity} {...stroke} />
        )
      break
    }
    case 'line':
    case 'arrow': {
      const a = P(geometry.from)
      const b = P(geometry.to)
      let head: ReactNode = null
      let end = b
      if (geometry.kind === 'arrow') {
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
        const ux = (b.x - a.x) / len
        const uy = (b.y - a.y) / len
        const h = Math.min(Math.max(6, 4 * style.width) * s, len)
        const wing = (ang: number): Point => {
          const c = Math.cos(ang)
          const sn = Math.sin(ang)
          return { x: b.x + h * (-ux * c + uy * sn), y: b.y + h * (-ux * sn - uy * c) }
        }
        const l = wing(Math.PI / 6)
        const r = wing(-Math.PI / 6)
        if (style.arrowHead === 'closed') {
          end = { x: b.x - ux * h * Math.cos(Math.PI / 6), y: b.y - uy * h * Math.cos(Math.PI / 6) }
          head = <polygon points={pts([l, b, r])} fill={style.color} fillOpacity={style.opacity} {...stroke} strokeLinejoin="round" />
        } else {
          head = <polyline points={pts([l, b, r])} fill="none" {...stroke} strokeLinecap="round" strokeLinejoin="round" />
        }
      }
      content = (
        <>
          <line x1={a.x} y1={a.y} x2={end.x} y2={end.y} {...stroke} strokeLinecap="round" />
          {head}
        </>
      )
      break
    }
    case 'ink':
      content = geometry.paths.map((path, i) =>
        path.length === 1 ? (
          <circle key={i} cx={P(path[0]!).x} cy={P(path[0]!).y} r={w / 2} fill={style.color} fillOpacity={style.opacity} />
        ) : (
          <polyline key={i} points={pts(path.map(P))} fill="none" {...stroke} strokeLinecap="round" strokeLinejoin="round" />
        )
      )
      break
  }
  return (
    <svg className="annot-preview" width={view.box.width} height={view.box.height} aria-hidden="true">
      {content}
    </svg>
  )
}

// ---- Drawing --------------------------------------------------------------------------------

interface DrawLayerProps {
  index: number
  view: PageView
  tool: AnnotateTool
  style: MarkupStyle
  /** A finished shape on page `index`. */
  onDraw(index: number, geometry: AnnotationGeometry): void
}

/**
 * Overlay of one page while a markup tool is active. A drag draws the shape;
 * Shift constrains it (square, circle, 45° lines); Esc cancels the drag. The
 * highlight tool lets presses on text through, so the text can be selected
 * (App turns the selection into highlights); elsewhere it draws a free
 * highlighter rectangle.
 */
export function AnnotDrawLayer({ index, view, tool, style, onDraw }: DrawLayerProps) {
  const layerRef = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<AnnotationGeometry | null>(null)
  const [drawing, setDrawing] = useState(false)
  const latest = useRef({ index, view, tool, onDraw })
  latest.current = { index, view, tool, onDraw }
  const cancelRef = useRef<() => void>(() => undefined)

  useEffect(() => {
    const layer = layerRef.current
    // The highlight tool listens on the page slot, so presses on the (selectable) text layer reach it too.
    const surface = tool === 'highlight' ? layer?.parentElement : layer
    if (!layer || !surface) return
    let drag: { pointerId: number; from: Point; ink: readonly Point[] } | null = null

    const toPage = (e: globalThis.PointerEvent): Point => {
      const { view } = latest.current
      return clampToPage(pointerToVisual({ clientX: e.clientX, clientY: e.clientY, currentTarget: layer }, view), view.page)
    }
    const current = (e: globalThis.PointerEvent): AnnotationGeometry | null => {
      if (!drag) return null
      const t = latest.current.tool
      if (t === 'ink') return drag.ink.length >= 2 ? { kind: 'ink', paths: [[...drag.ink]] } : null
      return draftGeometry(t, drag.from, toPage(e), e.shiftKey)
    }
    const stop = (): void => {
      if (drag && surface.hasPointerCapture(drag.pointerId)) surface.releasePointerCapture(drag.pointerId)
      drag = null
      setDraft(null)
      setDrawing(false)
    }
    cancelRef.current = stop

    const onDown = (e: globalThis.PointerEvent): void => {
      if (e.button !== 0 || drag) return
      const target = e.target as Element | null
      if (latest.current.tool === 'highlight' && target?.closest('.textLayer span')) return // text selection
      if (target?.closest('.rect-editor, .tool-bar')) return
      e.preventDefault()
      e.stopPropagation()
      surface.setPointerCapture(e.pointerId)
      const p = toPage(e)
      drag = { pointerId: e.pointerId, from: p, ink: [p] }
      setDrawing(true)
      setDraft(null)
    }
    const onMove = (e: globalThis.PointerEvent): void => {
      if (!drag || e.pointerId !== drag.pointerId) return
      if (latest.current.tool === 'ink') {
        for (const ev of e.getCoalescedEvents?.() ?? [e]) drag.ink = appendInkPoint(drag.ink, toPage(ev))
      }
      setDraft(current(e))
    }
    const onUp = (e: globalThis.PointerEvent): void => {
      if (!drag || e.pointerId !== drag.pointerId) return
      const geometry = current(e)
      stop()
      if (geometry) latest.current.onDraw(latest.current.index, geometry)
    }
    const onCancel = (e: globalThis.PointerEvent): void => {
      if (drag && e.pointerId === drag.pointerId) stop()
    }
    surface.addEventListener('pointerdown', onDown)
    surface.addEventListener('pointermove', onMove)
    surface.addEventListener('pointerup', onUp)
    surface.addEventListener('pointercancel', onCancel)
    return () => {
      surface.removeEventListener('pointerdown', onDown)
      surface.removeEventListener('pointermove', onMove)
      surface.removeEventListener('pointerup', onUp)
      surface.removeEventListener('pointercancel', onCancel)
      stop()
    }
  }, [tool])

  // Esc cancels a drawing in progress (before App's Esc ends the tool).
  useEffect(() => {
    if (!drawing) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      cancelRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [drawing])

  return (
    <div ref={layerRef} className={tool === 'highlight' ? 'page-overlay annot-layer text-through' : 'page-overlay annot-layer'}>
      {draft && <AnnotPreview geometry={draft} style={toolPreviewStyle(tool, style)} view={view} />}
    </div>
  )
}

// ---- Editing the selected annotation ---------------------------------------------------------

export interface AnnotSelection {
  page: number
  info: AnnotationInfo
}

interface SelectLayerProps {
  index: number
  view: PageView
  selection: AnnotSelection
  onCommit(patch: AnnotationPatch): void
  /** A press outside the selected annotation, at a visual point of page `index` (App may select another one there). */
  onDeselect(index: number, point: Point): void
}

function sameGeometry(a: AnnotationGeometry, b: AnnotationGeometry): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * Overlay while an annotation is selected: on its page a frame to move and
 * resize it (lines: end point handles); a press anywhere else deselects it
 * (and selects the annotation under the press, if any).
 */
export function AnnotSelectLayer({ index, view, selection, onCommit, onDeselect }: SelectLayerProps) {
  const { info } = selection
  const mine = selection.page === index
  const [draft, setDraft] = useState<AnnotationGeometry | null>(info.geometry)
  useEffect(() => setDraft(info.geometry), [info])

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    onDeselect(index, pointerToVisual(e, view))
  }
  const onPointerUp = (): void => {
    if (draft && info.geometry && !sameGeometry(draft, info.geometry)) onCommit({ geometry: draft })
  }

  let editor: ReactNode = null
  if (mine) {
    const g = info.geometry
    if (!g || !info.kind) {
      const r = visualRectToScreen(info.rect, view)
      editor = <div className="annot-frame" style={{ left: r.x, top: r.y, width: r.width, height: r.height }} />
    } else if (draft && (draft.kind === 'line' || draft.kind === 'arrow')) {
      editor = <LineEditor view={view} from={draft.from} to={draft.to} onChange={(from, to) => setDraft({ ...draft, from, to })} />
    } else if (draft) {
      const bounds = geometryBounds(draft)
      editor = (
        <RectEditor
          view={view}
          rect={bounds}
          onChange={(rect) => setDraft(mapGeometry(g, info.bounds, rect))}
          handles={g.kind === 'highlight' ? [] : ALL_HANDLES}
          aspect={null}
          minSize={2}
          className="annot-frame"
        />
      )
    }
  }

  return (
    <div className="page-overlay annot-select-layer" onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
      {mine && draft && info.geometry && !sameGeometry(draft, info.geometry) && <AnnotPreview geometry={draft} style={infoPreviewStyle(info)} view={view} />}
      {editor}
    </div>
  )
}

type LineDrag = { kind: 'from' | 'to' | 'move'; from: Point; to: Point; start: Point }

/** End point handles and a draggable body for a line or arrow (Shift on an end point: 45° steps). */
function LineEditor({ view, from, to, onChange }: { view: PageView; from: Point; to: Point; onChange(from: Point, to: Point): void }) {
  const dragRef = useRef<LineDrag | null>(null)
  const a = visualToScreen(from, view)
  const b = visualToScreen(to, view)

  const begin = (kind: LineDrag['kind']) => (e: PointerEvent<Element>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { kind, from, to, start: pointerToVisual(e, view) }
  }
  const move = (e: PointerEvent<Element>): void => {
    const d = dragRef.current
    if (!d) return
    const p = clampToPage(pointerToVisual(e, view), view.page)
    if (d.kind === 'move') {
      const dx = p.x - d.start.x
      const dy = p.y - d.start.y
      onChange({ x: d.from.x + dx, y: d.from.y + dy }, { x: d.to.x + dx, y: d.to.y + dy })
    } else if (d.kind === 'from') {
      onChange(e.shiftKey ? snapAngle(d.to, p) : p, d.to)
    } else {
      onChange(d.from, e.shiftKey ? snapAngle(d.from, p) : p)
    }
  }
  const end = (e: PointerEvent<Element>): void => {
    if (!dragRef.current) return
    dragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }
  const handlers = { onPointerMove: move, onPointerUp: end, onPointerCancel: end }
  return (
    <svg className="annot-line-editor" width={view.box.width} height={view.box.height}>
      <line className="annot-line-body" x1={a.x} y1={a.y} x2={b.x} y2={b.y} onPointerDown={begin('move')} {...handlers} />
      <line className="annot-line-guide" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
      <circle className="annot-line-handle" cx={a.x} cy={a.y} r={6} onPointerDown={begin('from')} {...handlers} />
      <circle className="annot-line-handle" cx={b.x} cy={b.y} r={6} onPointerDown={begin('to')} {...handlers} />
    </svg>
  )
}

// ---- Style bar ------------------------------------------------------------------------------

export type AnnotateBarMode = { kind: 'tool'; tool: AnnotateTool } | { kind: 'selection'; info: AnnotationInfo }

interface BarProps {
  mode: AnnotateBarMode
  /** Style of the tools (shown in tool mode). */
  style: MarkupStyle
  onStyle(patch: Partial<MarkupStyle>): void
  onDelete(): void
  onDone(): void
}

/** The style a selected annotation shows in the bar. */
export function styleOfInfo(info: AnnotationInfo, base: MarkupStyle): MarkupStyle {
  const s = info.style
  return info.kind === 'highlight'
    ? { ...base, highlightColor: s.color }
    : { ...base, color: s.color, width: s.width, fill: !!s.fill, arrowHead: s.arrowHead }
}

/** Floating bar of the markup tools: colour, width, fill, arrowhead; Delete for a selection. */
export function AnnotateBar({ mode, style, onStyle, onDelete, onDone }: BarProps) {
  const { t, locale } = useI18n()
  const widthId = useId()
  const tool: AnnotateTool | null = mode.kind === 'tool' ? mode.tool : mode.info.kind
  const shown = mode.kind === 'selection' ? styleOfInfo(mode.info, style) : style
  const isHighlight = tool === 'highlight'
  const color = isHighlight ? shown.highlightColor : shown.color
  const setColor = (c: string): void => onStyle(isHighlight ? { highlightColor: c } : { color: c })

  // The native colour picker reports every move; apply once it rests.
  const [custom, setCustom] = useState(color)
  useEffect(() => setCustom(color), [color])
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const onCustom = (value: string): void => {
    setCustom(value)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      const hex = normalizeHex(value)
      if (hex && hex !== color) setColor(hex)
    }, 250)
  }

  const title = tool ? t(TOOL_LABEL[tool]) : t('annotateSelected')
  const TitleIcon = tool ? TOOL_ICON[tool] : Icon.markup
  const inPalette = PALETTE.some((p) => p.color === color)
  const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })

  return (
    <div
      className="tool-bar annotate-bar"
      role="toolbar"
      aria-label={t('annotateMenu')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          onDone()
        }
      }}
    >
      <span className="tool-title">
        <TitleIcon />
        {title}
      </span>
      {tool && (
        <span className="swatches" role="group" aria-label={t('annotateColor')}>
          {PALETTE.map((p) => (
            <button
              key={p.id}
              className="swatch"
              style={{ background: p.color }}
              title={t(COLOR_LABEL[p.id])}
              aria-label={t(COLOR_LABEL[p.id])}
              aria-pressed={color === p.color}
              onClick={() => setColor(p.color)}
            />
          ))}
          <label className={inPalette ? 'swatch custom' : 'swatch custom active'} title={t('annotateCustomColor')} style={inPalette ? undefined : { background: color }}>
            <input type="color" value={custom} aria-label={t('annotateCustomColor')} onChange={(e) => onCustom(e.target.value)} />
          </label>
        </span>
      )}
      {tool && !isHighlight && (
        <>
          <label className="tool-field" htmlFor={widthId}>
            {t('annotateWidth')}
          </label>
          <select id={widthId} value={shown.width} onChange={(e) => onStyle({ width: Number(e.target.value) })}>
            {[...new Set([...STROKE_WIDTHS, shown.width])]
              .sort((x, y) => x - y)
              .map((w) => (
                <option key={w} value={w}>
                  {t('unitPt', { value: num.format(w) })}
                </option>
              ))}
          </select>
        </>
      )}
      {(tool === 'rectangle' || tool === 'ellipse') && (
        <label className="tool-check">
          <input type="checkbox" checked={shown.fill} onChange={(e) => onStyle({ fill: e.target.checked })} />
          {t('annotateFill')}
        </label>
      )}
      {tool === 'arrow' && (
        <div className="segmented" role="radiogroup" aria-label={t('annotateArrowHead')}>
          <button role="radio" aria-checked={shown.arrowHead === 'open'} onClick={() => onStyle({ arrowHead: 'open' })}>
            {t('arrowOpen')}
          </button>
          <button role="radio" aria-checked={shown.arrowHead === 'closed'} onClick={() => onStyle({ arrowHead: 'closed' })}>
            {t('arrowClosed')}
          </button>
        </div>
      )}
      {mode.kind === 'tool' && <span className="tool-hint">{t(TOOL_HINT[mode.tool])}</span>}
      {mode.kind === 'selection' && !tool && <span className="tool-hint">{t('annotateReadOnly')}</span>}
      {mode.kind === 'selection' && (
        <button className="btn danger" onClick={onDelete} title={t('annotateDeleteDel')}>
          <Icon.trash />
          {t('delete')}
        </button>
      )}
      <button className="btn" onClick={onDone} title={t('annotateDoneEsc')}>
        {t('annotateDone')}
      </button>
    </div>
  )
}

// ---- Text selection --------------------------------------------------------------------------

/**
 * Client rects of the selected text only (one per text node part), without
 * the boxes of elements the range happens to contain whole (a whole page's
 * text layer would otherwise become one big rect).
 */
export function selectionTextRects(selection: Selection): DOMRect[] {
  const out: DOMRect[] = []
  for (let i = 0; i < selection.rangeCount; i++) {
    const range = selection.getRangeAt(i)
    const root = range.commonAncestorContainer
    if (root.nodeType === Node.TEXT_NODE) {
      out.push(...Array.from(range.getClientRects()))
      continue
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!range.intersectsNode(node)) continue
      const part = document.createRange()
      part.selectNodeContents(node)
      if (node === range.startContainer) part.setStart(node, range.startOffset)
      if (node === range.endContainer) part.setEnd(node, range.endOffset)
      out.push(...Array.from(part.getClientRects()))
    }
  }
  return out
}
