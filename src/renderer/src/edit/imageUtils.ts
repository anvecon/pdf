/** Browser-side image helpers for placing images and stamps (canvas, object URLs). */
import { getImageSize } from '@core/pdf-edit/image'
import { imageKindOf } from '../../../shared/stamps'
import { removeWhiteBackground, type WhiteRemovalOptions } from './whiteBackground'
import type { LoadedImage } from './PlaceTool'
import type { Size } from './geometry'

/** Error message for bytes that are neither PNG nor JPEG (translated via errorText). */
export const NOT_IMAGE = 'ERR_NOT_IMAGE'

function mimeOf(bytes: Uint8Array): string {
  const kind = imageKindOf(bytes)
  if (!kind) throw new Error(NOT_IMAGE)
  return kind === 'png' ? 'image/png' : 'image/jpeg'
}

function blobOf(bytes: Uint8Array): Blob {
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mimeOf(bytes) })
}

/** Prepares PNG/JPEG bytes for the placement overlay. Revoke `url` with {@link releaseImage}. */
export function loadImage(bytes: Uint8Array): LoadedImage {
  const blob = blobOf(bytes)
  const size = getImageSize(bytes)
  if (!(size.width > 0 && size.height > 0)) throw new Error(NOT_IMAGE)
  return { bytes, size, url: URL.createObjectURL(blob) }
}

export function releaseImage(image: LoadedImage | null | undefined): void {
  if (image) URL.revokeObjectURL(image.url)
}

/** Re-encodes an image as PNG with near-white pixels made transparent. */
export async function whiteToTransparentPng(bytes: Uint8Array, options?: WhiteRemovalOptions): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(blobOf(bytes))
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2D canvas unavailable')
    ctx.drawImage(bitmap, 0, 0)
    const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
    data.data.set(removeWhiteBackground(data.data, options))
    ctx.putImageData(data, 0, 0)
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    return new Uint8Array(await blob.arrayBuffer())
  } finally {
    bitmap.close()
  }
}

/** First placement width (points) of an image: its size at 96 dpi, at most 60 % of the page width. */
export function defaultImageWidth(image: Size, page: Size): number {
  return Math.max(24, Math.min(image.width * 0.75, page.width * 0.6))
}

/** Reads a dropped / picked File as bytes. */
export async function fileBytes(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer())
}

export function isImageFile(file: File): boolean {
  return /\.(png|jpe?g)$/i.test(file.name) || file.type === 'image/png' || file.type === 'image/jpeg'
}

export function isPdfFile(file: File): boolean {
  return /\.pdf$/i.test(file.name) || file.type === 'application/pdf'
}
