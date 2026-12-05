import { useEffect, useRef, useState } from 'react'
import { planSheet, type LayoutOptions, type SheetPlan } from '@core/print'
import type { Size } from '@core/pdf-edit/coords'
import { isCancelError, loadPdf, type PDFDocumentProxy } from '../viewer/pdfjs'
import type { PrintTranslate } from './messages'

interface Props {
  bytes: Uint8Array
  /** The viewer's document; when null the bytes are loaded here. */
  pdf: PDFDocumentProxy | null
  /** 0-based page on the first sheet; null = nothing to show. */
  pageIndex: number | null
  paper: Size
  layout: LayoutOptions
  t: PrintTranslate
}

/** Longest side of the preview in CSS pixels. */
const BOX = 200

/** Thumbnail of the first sheet, laid out exactly as it will print. */
export function PrintPreview({ bytes, pdf, pageIndex, paper, layout, t }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [own, setOwn] = useState<PDFDocumentProxy | null>(null)
  const [plan, setPlan] = useState<SheetPlan | null>(null)
  const doc = pdf ?? own

  useEffect(() => {
    if (pdf) return
    const task = loadPdf(bytes)
    task.promise.then(setOwn, () => undefined)
    return () => {
      void task.destroy()
      setOwn(null)
    }
  }, [pdf, bytes])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!doc || pageIndex === null || !canvas || pageIndex >= doc.numPages) return
    let cancelled = false
    let renderTask: { cancel(): void; promise: Promise<void> } | null = null
    void (async () => {
      const page = await doc.getPage(pageIndex + 1)
      if (cancelled) return
      const base = page.getViewport({ scale: 1 }) // CropBox and /Rotate applied
      const p = planSheet({ width: base.width, height: base.height }, paper, layout)
      setPlan(p)
      const k = BOX / Math.max(p.width, p.height)
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.round(p.width * k * dpr)
      canvas.height = Math.round(p.height * k * dpr)
      canvas.style.width = `${Math.round(p.width * k)}px`
      canvas.style.height = `${Math.round(p.height * k)}px`
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      const s = k * dpr
      renderTask = page.render({
        canvas,
        canvasContext: ctx,
        viewport: page.getViewport({ scale: p.scale * s }),
        transform: [1, 0, 0, 1, p.x * s, p.y * s],
        background: 'rgba(0,0,0,0)'
      })
      await renderTask.promise
    })().catch((err: unknown) => {
      if (!isCancelError(err)) console.warn('print preview failed', err)
    })
    return () => {
      cancelled = true
      renderTask?.cancel()
    }
  }, [doc, pageIndex, paper.width, paper.height, layout.scaleMode, layout.customScale, layout.orientation])

  return (
    <div className="print-preview">
      <div className="print-preview-box">
        <canvas ref={canvasRef} className="print-preview-sheet" role="img" aria-label={t('printPreview')} />
      </div>
      {plan?.clipped && <div className="print-hint">{t('printClipped')}</div>}
    </div>
  )
}
