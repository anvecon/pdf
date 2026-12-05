/**
 * Images of the preview pane, made in memory only (createImageBitmap /
 * OffscreenCanvas, nothing written anywhere): a downscaled copy of a
 * scanned page or of an ID card / passport item, bounded in size so a
 * 600 dpi page never stays decoded at full size. The bookkeeping (made
 * once, released when no longer needed) is in scanThumbs.ts.
 */
import { detectImageType } from '../../../core/pdf-edit/image'
import type { ScannedPageData, ScanQuarterTurn } from '../../../shared/scan'
import type { DocItem } from './scanDocCanvas'
import { turnedSize } from './scanDocFlow'
import { fitSize, pageImageSize } from './scanPane'

/** Longer side of a strip thumbnail (px; about twice the tile on a HiDPI screen). */
export const THUMB_MAX_SIDE = 160
/** Longer side of the large view (px). */
export const LARGE_MAX_SIDE = 1600

/** A pending page (shown turned clockwise by `rotate`, as it will be written) or an ID card / passport item. */
export type PaneSource = { kind: 'page'; page: ScannedPageData; rotate: ScanQuarterTurn } | { kind: 'item'; item: DocItem }

async function pageBitmap(page: ScannedPageData, maxSide: number, rotate: ScanQuarterTurn): Promise<ImageBitmap | null> {
  const size = pageImageSize(page)
  if (!size) return null
  const fit = fitSize(size.width, size.height, maxSide)
  const type = detectImageType(page.bytes) === 'png' ? 'image/png' : 'image/jpeg'
  const blob = new Blob([page.bytes as Uint8Array<ArrayBuffer>], { type })
  const small = await createImageBitmap(blob, { resizeWidth: fit.width, resizeHeight: fit.height, resizeQuality: 'medium' })
  if (!rotate) return small
  try {
    return turned(small, fit.width, fit.height, rotate)
  } finally {
    small.close()
  }
}

/** The image turned clockwise by `rotate` (drawn at its own size `w` × `h`). */
function turned(image: CanvasImageSource, w: number, h: number, rotate: number): ImageBitmap {
  const odd = rotate % 180 !== 0
  const canvas = new OffscreenCanvas(odd ? h : w, odd ? w : h)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('scan: no 2d context')
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((rotate * Math.PI) / 180)
  ctx.drawImage(image, -w / 2, -h / 2, w, h)
  return canvas.transferToImageBitmap()
}

async function itemBitmap(item: DocItem, maxSide: number): Promise<ImageBitmap> {
  const turned = turnedSize(item)
  const fit = fitSize(turned.width, turned.height, maxSide)
  if (item.rotation === 0) return createImageBitmap(item.image, { resizeWidth: fit.width, resizeHeight: fit.height, resizeQuality: 'medium' })
  const canvas = new OffscreenCanvas(fit.width, fit.height)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('scan: no 2d context')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'medium'
  ctx.translate(fit.width / 2, fit.height / 2)
  ctx.rotate((item.rotation * Math.PI) / 180)
  const odd = item.rotation % 180 !== 0
  const dw = odd ? fit.height : fit.width
  const dh = odd ? fit.width : fit.height
  ctx.drawImage(item.image, -dw / 2, -dh / 2, dw, dh)
  return canvas.transferToImageBitmap()
}

/** A bitmap of at most `maxSide` px for the source, or null when there is nothing to show (placeholder). */
export function makePaneBitmap(source: PaneSource, maxSide: number): Promise<ImageBitmap | null> {
  return source.kind === 'page' ? pageBitmap(source.page, maxSide, source.rotate) : itemBitmap(source.item, maxSide)
}
