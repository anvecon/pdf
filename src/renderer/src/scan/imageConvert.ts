/**
 * JPEG page → PNG in the renderer (canvas; no extra dependency). The scan
 * resolution is kept as a pHYs chunk.
 */
import { setPngDpi } from './png'

export async function jpegToPng(jpeg: Uint8Array, dpi: number): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(new Blob([jpeg as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('scan: no 2d context')
    ctx.drawImage(bitmap, 0, 0)
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    return setPngDpi(new Uint8Array(await blob.arrayBuffer()), dpi)
  } finally {
    bitmap.close()
  }
}
