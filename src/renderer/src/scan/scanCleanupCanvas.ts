/**
 * Renderer side of scan cleanup: decodes and re-encodes JPEG pages with
 * createImageBitmap / OffscreenCanvas (no extra dependency). Kept thin; the
 * decisions are made in scanImage.ts and scanCleanup.ts.
 */
import type { ScannedPageData } from '../../../shared/scan'
import {
  cleanScannedPagesWith,
  type CleanupCodec,
  type CleanupProgress,
  type CleanupResult,
  type ScanCleanupOptions
} from './scanCleanup'
import { rgbaToGray, type GrayImage, type PagePlan } from './scanImage'

/** JPEG quality of re-encoded pages. */
export const CLEANUP_JPEG_QUALITY = 0.92

const jpegBlob = (bytes: Uint8Array): Blob => new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })

function context(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: false })
  if (!ctx) throw new Error('scan: no 2d context')
  return ctx
}

export const canvasCleanupCodec: CleanupCodec = {
  async decodeGray(jpeg: Uint8Array, size: { width: number; height: number }): Promise<GrayImage> {
    const { width: w, height: h } = size
    // The decoder scales down; only the small copy is kept.
    const bitmap = await createImageBitmap(jpegBlob(jpeg), { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' })
    try {
      const canvas = new OffscreenCanvas(w, h)
      const ctx = context(canvas)
      ctx.drawImage(bitmap, 0, 0)
      return rgbaToGray(ctx.getImageData(0, 0, w, h))
    } finally {
      bitmap.close()
    }
  },

  async render(jpeg: Uint8Array, plan: PagePlan): Promise<Uint8Array> {
    const bitmap = await createImageBitmap(jpegBlob(jpeg))
    try {
      const crop = plan.crop ?? { x: 0, y: 0, ...plan.frame }
      const canvas = new OffscreenCanvas(crop.width, crop.height)
      const ctx = context(canvas)
      const f = Math.min(255, Math.max(0, Math.round(plan.fill)))
      ctx.fillStyle = `rgb(${f}, ${f}, ${f})`
      ctx.fillRect(0, 0, crop.width, crop.height)
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      // Frame coordinates → crop; rotate about the frame centre, the source centred in the frame.
      ctx.translate(-crop.x, -crop.y)
      ctx.translate(plan.frame.width / 2, plan.frame.height / 2)
      if (plan.rotation) ctx.rotate((plan.rotation * Math.PI) / 180)
      ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: CLEANUP_JPEG_QUALITY })
      return new Uint8Array(await blob.arrayBuffer())
    } finally {
      bitmap.close()
    }
  }
}

/**
 * Cleans scanned pages in the renderer (see cleanScannedPagesWith). Call it
 * once on the collected pages, before building the document or the files.
 */
export function cleanScannedPages(pages: readonly ScannedPageData[], options: ScanCleanupOptions, onProgress?: CleanupProgress): Promise<CleanupResult> {
  return cleanScannedPagesWith(canvasCleanupCodec, pages, options, onProgress)
}
