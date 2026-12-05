import { memo, useEffect, useRef } from 'react'
import { TextLayer } from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy } from './pdfjs'
import { isCancelError } from './pdfjs'
import { highlightMatches } from './find'

/** Max canvas backing store in pixels; beyond this the device pixel ratio is reduced. */
const MAX_CANVAS_PIXELS = 16_777_216

interface Props {
  doc: PDFDocumentProxy
  pageNumber: number
  scale: number
  rotation: number
  width: number
  height: number
  /** Whether the page is near the viewport and should be rendered. */
  active: boolean
  findQuery: string
  /** Index of the current find match within this page, or -1. */
  findCurrent: number
  /** Frame state: 'selected' (strong frame), 'current' (faint frame) or none. */
  mark: PageMark
}

export type PageMark = 'selected' | 'current' | null

function PageViewImpl({ doc, pageNumber, scale, rotation, width, height, active, findQuery, findCurrent, mark }: Props) {
  const canvasHostRef = useRef<HTMLDivElement>(null)
  const textLayerRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const textReadyRef = useRef(0)

  // Canvas + text layer rendering
  useEffect(() => {
    const host = canvasHostRef.current
    const textDiv = textLayerRef.current
    if (!host || !textDiv) return
    if (!active) {
      host.replaceChildren()
      textDiv.replaceChildren()
      return
    }

    let cancelled = false
    let renderTask: ReturnType<PDFPageProxy['render']> | null = null
    let textLayer: TextLayer | null = null

    // Small delay so fast scrolling / zoom steps don't start many renders.
    const timer = window.setTimeout(async () => {
      try {
        const page = await doc.getPage(pageNumber)
        if (cancelled) return
        const viewport = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 })

        let dpr = window.devicePixelRatio || 1
        const pixels = viewport.width * viewport.height * dpr * dpr
        if (pixels > MAX_CANVAS_PIXELS) dpr = Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height))

        const canvas = document.createElement('canvas')
        canvas.className = 'page-canvas'
        canvas.width = Math.floor(viewport.width * dpr)
        canvas.height = Math.floor(viewport.height * dpr)
        renderTask = page.render({
          canvas,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined
        })
        await renderTask.promise
        if (cancelled) return
        host.replaceChildren(canvas) // swap only after render: no blank flash on zoom

        // Text layer (selectable text)
        const pageDiv = pageRef.current
        if (pageDiv) {
          pageDiv.style.setProperty('--scale-factor', String(scale))
          pageDiv.style.setProperty('--user-unit', String(page.userUnit ?? 1))
        }
        const fresh = document.createElement('div')
        textLayer = new TextLayer({ textContentSource: page.streamTextContent(), container: fresh, viewport })
        await textLayer.render()
        if (cancelled) return
        textDiv.replaceChildren(...Array.from(fresh.childNodes))
        // Unrotated layer size; CSS rotates it via data-main-rotation.
        textDiv.style.width = fresh.style.width
        textDiv.style.height = fresh.style.height
        textDiv.setAttribute('data-main-rotation', String(viewport.rotation))
        textReadyRef.current++
        textDiv.dispatchEvent(new Event('textlayerready'))
      } catch (err) {
        if (!isCancelError(err) && !cancelled) console.error(`Sayfa ${pageNumber} çizilemedi`, err)
      }
    }, 30)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
      renderTask?.cancel()
      textLayer?.cancel()
    }
  }, [doc, pageNumber, scale, rotation, active])

  // Find highlighting: reapply when the query/current match changes or the text layer re-renders.
  useEffect(() => {
    const textDiv = textLayerRef.current
    if (!textDiv) return
    const apply = (): void => {
      const hit = highlightMatches(textDiv, findQuery, findCurrent)
      if (hit) hit.scrollIntoView({ block: 'center', inline: 'nearest' })
    }
    apply()
    textDiv.addEventListener('textlayerready', apply)
    return () => textDiv.removeEventListener('textlayerready', apply)
  }, [findQuery, findCurrent])

  return (
    <div
      ref={pageRef}
      className={mark ? `page ${mark}` : 'page'}
      data-page={pageNumber}
      aria-selected={mark === 'selected'}
      style={{ width, height }}
    >
      <div ref={canvasHostRef} className="page-canvas-host" />
      <div ref={textLayerRef} className="textLayer" />
    </div>
  )
}

export const PageView = memo(PageViewImpl)
