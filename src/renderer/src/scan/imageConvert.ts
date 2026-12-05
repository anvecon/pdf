/**
 * JPEG page → PNG, and turned JPEG pages, in the renderer (canvas; no extra
 * dependency). The scan resolution is kept (pHYs chunk / JFIF header),
 * swapped for a quarter turn.
 */
import type { ScanQuarterTurn } from '../../../shared/scan'
import { setJpegDpi } from './jpegDpi'
import { setPngDpi } from './png'

/** JPEG quality of re-encoded pages (as composed ID card / passport pages). */
export const ROTATED_JPEG_QUALITY = 0.92

/** Draws the JPEG turned clockwise by `rotate` onto a canvas of the turned size. */
async function turnedCanvas(jpeg: Uint8Array, rotate: ScanQuarterTurn): Promise<OffscreenCanvas> {
  const bitmap = await createImageBitmap(new Blob([jpeg as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))
  try {
    const odd = rotate % 180 !== 0
    const canvas = new OffscreenCanvas(odd ? bitmap.height : bitmap.width, odd ? bitmap.width : bitmap.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('scan: no 2d context')
    if (rotate) {
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate((rotate * Math.PI) / 180)
      ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
    } else {
      ctx.drawImage(bitmap, 0, 0)
    }
    return canvas
  } finally {
    bitmap.close()
  }
}

/** Resolution after a turn: X and Y swap for a quarter turn. */
function turnedDpi(dpi: number, dpiY: number | undefined, rotate: ScanQuarterTurn): { x: number; y: number } {
  const y = dpiY ?? dpi
  return rotate % 180 !== 0 ? { x: y, y: dpi } : { x: dpi, y }
}

export async function jpegToPng(jpeg: Uint8Array, dpi: number, rotate: ScanQuarterTurn = 0, dpiY?: number): Promise<Uint8Array> {
  const canvas = await turnedCanvas(jpeg, rotate)
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  // pHYs carries one value here: the horizontal resolution of the written image.
  return setPngDpi(new Uint8Array(await blob.arrayBuffer()), turnedDpi(dpi, dpiY, rotate).x)
}

export async function rotateJpeg(jpeg: Uint8Array, rotate: ScanQuarterTurn, dpi: number, dpiY?: number): Promise<Uint8Array> {
  const canvas = await turnedCanvas(jpeg, rotate)
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: ROTATED_JPEG_QUALITY })
  const d = turnedDpi(dpi, dpiY, rotate)
  return setJpegDpi(new Uint8Array(await blob.arrayBuffer()), d.x, d.y)
}
