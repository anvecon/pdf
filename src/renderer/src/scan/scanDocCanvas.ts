/**
 * Renderer side of ID card / passport scans: finds the item on a full-glass
 * JPEG, cuts out an upright copy at the scan resolution and composes A4
 * pages (createImageBitmap / OffscreenCanvas, no extra dependency). The
 * decisions are made in scanObject.ts, scanLayout.ts and scanDocFlow.ts.
 */
import { getImageSize } from '../../../core/pdf-edit/image'
import type { ScannedPageData } from '../../../shared/scan'
import { setJpegDpi } from './jpegDpi'
import { scannedPageKind } from './scanDocument'
import { turnedSize, type DocItemInfo } from './scanDocFlow'
import { a4Raster, pageDpi, placementPx, type LayoutItem, type LayoutPage } from './scanLayout'
import { OBJECT_ANALYSIS_MAX_SIDE, detectObject, extractionPlan, minChannelGray, type ObjectDetection } from './scanObject'

/** JPEG quality of composed pages. */
export const DOC_JPEG_QUALITY = 0.92
/** Full-glass scans larger than this are not processed (≈ A4 at 600 dpi is 35 MP). */
const MAX_SOURCE_PIXELS = 60_000_000

/** One extracted item: the upright image and what the dialog shows about it. */
export interface DocItem extends DocItemInfo {
  /** Unique within the dialog (React key). */
  id: number
  image: ImageBitmap
  /** The full detection (diagnostics). */
  full: ObjectDetection
}

function context(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('scan: no 2d context')
  return ctx
}

const jpegBlob = (bytes: Uint8Array): Blob => new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })

let nextId = 1

/** Finds the item on one scanned page and cuts out its upright copy. Throws ScanError-like errors for unusable pages. */
export async function extractDocItem(page: ScannedPageData): Promise<DocItem> {
  if (scannedPageKind(page) !== 'jpeg') throw Object.assign(new Error('scan: not a JPEG page'), { code: 'scan.unsupported' })
  const size = getImageSize(page.bytes)
  if (size.width * size.height > MAX_SOURCE_PIXELS) throw Object.assign(new Error('scan: page too large'), { code: 'scan.unsupported' })
  const scale = Math.min(1, OBJECT_ANALYSIS_MAX_SIDE / Math.max(size.width, size.height))
  const aw = Math.max(1, Math.round(size.width * scale))
  const ah = Math.max(1, Math.round(size.height * scale))
  const small = await createImageBitmap(jpegBlob(page.bytes), { resizeWidth: aw, resizeHeight: ah, resizeQuality: 'medium' })
  let det: ObjectDetection
  try {
    const canvas = new OffscreenCanvas(aw, ah)
    const ctx = context(canvas)
    ctx.drawImage(small, 0, 0)
    det = detectObject(minChannelGray(ctx.getImageData(0, 0, aw, ah)), page.dpi * (aw / size.width))
  } finally {
    small.close()
  }
  const plan = extractionPlan(det, { width: aw, height: ah }, size)
  const full = await createImageBitmap(jpegBlob(page.bytes))
  try {
    const canvas = new OffscreenCanvas(plan.width, plan.height)
    const ctx = context(canvas)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, plan.width, plan.height)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.translate(plan.width / 2, plan.height / 2)
    if (plan.angle) ctx.rotate((-plan.angle * Math.PI) / 180)
    ctx.translate(-plan.cx, -plan.cy)
    ctx.drawImage(full, 0, 0)
    const image = canvas.transferToImageBitmap()
    return {
      id: nextId++,
      image,
      width: plan.width,
      height: plan.height,
      dpi: page.dpi,
      rotation: 0,
      detection: { reliable: det.reliable, empty: det.empty, touchesEdge: det.touchesEdge, method: det.method, confidence: det.confidence },
      full: det
    }
  } finally {
    full.close()
  }
}

/** Draws the items of a layout page onto a context sized `raster` (page pixels, `dpi` = composing resolution, `k` = extra scale for previews). */
function drawPage(ctx: OffscreenCanvasRenderingContext2D, page: LayoutPage, items: readonly DocItem[], layoutItems: readonly LayoutItem[], dpi: number, k: number): void {
  const raster = a4Raster(dpi)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, Math.ceil(raster.width * k), Math.ceil(raster.height * k))
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  for (const p of page.placements) {
    const item = items[p.item] as DocItem
    const box = placementPx(p, layoutItems[p.item] as LayoutItem, raster, dpi)
    const quarter = (item.rotation + (p.turned ? 90 : 0)) % 360
    ctx.save()
    ctx.translate((box.x + box.width / 2) * k, (box.y + box.height / 2) * k)
    ctx.rotate((quarter * Math.PI) / 180)
    // Along the image's own axes the box is swapped for odd quarter turns.
    const odd = quarter % 180 !== 0
    const dw = (odd ? box.height : box.width) * k
    const dh = (odd ? box.width : box.height) * k
    ctx.drawImage(item.image, -dw / 2, -dh / 2, dw, dh)
    ctx.restore()
  }
}

/** One composed A4 page as a JPEG scan page (exactly 210 × 297 mm in a PDF). */
export async function composeDocPage(page: LayoutPage, items: readonly DocItem[]): Promise<ScannedPageData> {
  const layoutItems = items.map((it) => ({ ...turnedSize(it), dpi: it.dpi }))
  const dpi = pageDpi(page, layoutItems)
  const raster = a4Raster(dpi)
  const canvas = new OffscreenCanvas(raster.width, raster.height)
  drawPage(context(canvas), page, items, layoutItems, dpi, 1)
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: DOC_JPEG_QUALITY })
  const bytes = setJpegDpi(new Uint8Array(await blob.arrayBuffer()), raster.dpiX, raster.dpiY)
  return { bytes, contentType: 'image/jpeg', dpi: raster.dpiX, dpiY: raster.dpiY }
}

/** A small preview of a composed page (object URL; the caller revokes it). */
export async function previewDocPage(page: LayoutPage, items: readonly DocItem[], widthPx: number): Promise<string> {
  const layoutItems = items.map((it) => ({ ...turnedSize(it), dpi: it.dpi }))
  const dpi = pageDpi(page, layoutItems)
  const raster = a4Raster(dpi)
  const k = widthPx / raster.width
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(raster.width * k)), Math.max(1, Math.round(raster.height * k)))
  drawPage(context(canvas), page, items, layoutItems, dpi, k)
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return URL.createObjectURL(blob)
}

export function releaseDocItems(items: readonly DocItem[]): void {
  for (const it of items) it.image.close()
}
