/**
 * Renders one PDF page for OCR: about 300 dpi, as the user sees it (the page's own /Rotate and
 * CropBox; not the viewer's display rotation), capped to a pixel budget.
 */
import type { PDFDocumentProxy } from '../viewer/pdfjs'
import { isCancelError } from '../viewer/pdfjs'
import { ocrRenderScale } from './ocrView'

export interface RenderedPage {
  /** The rendered page; shown as is in the OCR window. */
  canvas: HTMLCanvasElement
  width: number
  height: number
  /** PDF points per image pixel (72 / effective dpi). */
  pointsPerPixel: number
  /** Whether the page already has selectable text (a non-empty pdf.js text layer). */
  hasText: boolean
}

function abortError(): DOMException {
  return new DOMException('Aborted', 'AbortError')
}

export async function renderPageForOcr(doc: PDFDocumentProxy, pageIndex: number, signal?: AbortSignal): Promise<RenderedPage> {
  if (signal?.aborted) throw abortError()
  const page = await doc.getPage(pageIndex + 1)
  const base = page.getViewport({ scale: 1 })
  const scale = ocrRenderScale(base.width, base.height)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(viewport.width))
  canvas.height = Math.max(1, Math.floor(viewport.height))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('canvas')
  // Transparent pages would read as black for the engine.
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const task = page.render({ canvas, viewport, background: '#ffffff' })
  const onAbort = (): void => task.cancel()
  signal?.addEventListener('abort', onAbort)
  try {
    await task.promise
  } catch (err) {
    if (signal?.aborted || isCancelError(err)) throw abortError()
    throw err
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
  if (signal?.aborted) throw abortError()
  let hasText = false
  try {
    const content = await page.getTextContent()
    hasText = content.items.some((item) => 'str' in item && item.str.trim().length > 0)
  } catch {
    hasText = false
  }
  return { canvas, width: canvas.width, height: canvas.height, pointsPerPixel: base.width / canvas.width, hasText }
}

/** A fresh copy of the pixels for the engine (it may transfer the buffer to its worker). */
export function imageDataOf(canvas: HTMLCanvasElement): ImageData {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('canvas')
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}
