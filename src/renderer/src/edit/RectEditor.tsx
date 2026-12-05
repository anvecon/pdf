import { useRef, type PointerEvent, type ReactNode } from 'react'
import {
  moveRectWithin,
  resizeRect,
  screenToVisual,
  visualRectToScreen,
  visualToScreen,
  type Handle,
  type PageView,
  type Point,
  type Rect
} from './geometry'

/** Visual position of a handle on the rect. */
function handlePoint(r: Rect, h: Handle): Point {
  const x = h.includes('w') ? r.x : h.includes('e') ? r.x + r.width : r.x + r.width / 2
  const y = h.includes('n') ? r.y : h.includes('s') ? r.y + r.height : r.y + r.height / 2
  return { x, y }
}

/** Pointer position as a visual page point; the overlay layer covers the page box exactly. */
export function pointerToVisual(e: { clientX: number; clientY: number; currentTarget: Element }, view: PageView): Point {
  const layer = e.currentTarget.closest('.page-overlay') ?? e.currentTarget
  const box = layer.getBoundingClientRect()
  return screenToVisual({ x: e.clientX - box.left, y: e.clientY - box.top }, view)
}

/** Resize cursor for a handle at offset (dx, dy) from the frame centre on screen (works when the view is rotated). */
function cursorFor(dx: number, dy: number): string {
  const sx = Math.abs(dx) < 1 ? 0 : Math.sign(dx)
  const sy = Math.abs(dy) < 1 ? 0 : Math.sign(dy)
  if (sx === 0) return 'ns-resize'
  if (sy === 0) return 'ew-resize'
  return sx === sy ? 'nwse-resize' : 'nesw-resize'
}

interface Props {
  view: PageView
  rect: Rect
  onChange(rect: Rect): void
  handles: readonly Handle[]
  /** width / height to keep on corner drags (Shift frees it); null = free. */
  aspect: number | null
  minSize?: number
  className?: string
  /** Drawn inside the frame (e.g. the image being placed). */
  children?: ReactNode
  label?: ReactNode
}

type Drag = { kind: 'move' | Handle; start: Rect; from: Point }

/**
 * A rectangle on a page that can be moved and resized with handles. All
 * maths happens in visual page points, so it works at any zoom and view
 * rotation; only drawing converts to screen pixels.
 */
export function RectEditor({ view, rect, onChange, handles, aspect, minSize = 4, className, children, label }: Props) {
  const dragRef = useRef<Drag | null>(null)
  const screen = visualRectToScreen(rect, view)

  const begin = (kind: Drag['kind']) => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { kind, start: rect, from: pointerToVisual(e, view) }
  }
  const move = (e: PointerEvent<HTMLElement>): void => {
    const drag = dragRef.current
    if (!drag) return
    const p = pointerToVisual(e, view)
    if (drag.kind === 'move') {
      onChange(moveRectWithin(drag.start, p.x - drag.from.x, p.y - drag.from.y, view.page))
    } else {
      onChange(resizeRect(drag.start, drag.kind, p, { aspect: e.shiftKey ? null : aspect, minSize, bounds: view.page }))
    }
  }
  const end = (e: PointerEvent<HTMLElement>): void => {
    if (!dragRef.current) return
    dragRef.current = null
    e.currentTarget.releasePointerCapture(e.pointerId)
  }

  return (
    <div
      className={className ? `rect-editor ${className}` : 'rect-editor'}
      style={{ left: screen.x, top: screen.y, width: screen.width, height: screen.height }}
      onPointerDown={begin('move')}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {children}
      {label && <div className="rect-label">{label}</div>}
      {handles.map((h) => {
        const p = visualToScreen(handlePoint(rect, h), view)
        return (
          <div
            key={h}
            className={`rect-handle h-${h.length === 2 ? 'corner' : 'edge'}`}
            data-handle={h}
            style={{ left: p.x - screen.x, top: p.y - screen.y, cursor: cursorFor(p.x - screen.x - screen.width / 2, p.y - screen.y - screen.height / 2) }}
            onPointerDown={begin(h)}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
          />
        )
      })}
    </div>
  )
}
