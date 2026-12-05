/**
 * Scanned pages to one PDF (pure, unit tested). JPEG pages are placed with
 * `imagesToPdf` at their scan resolution; a device's own PDF output is
 * appended as is. Other formats are rejected with `scan.unsupported`.
 * A page's `rotate` becomes the PDF page's /Rotate (lossless: the image is
 * embedded as scanned); for JPEG / PNG files the pixels are turned instead.
 */
// Module paths, not the core indexes: the pdf-edit index also pulls in fontkit.
import { getPageCount } from '../../../core/pdf-edit/info'
import { detectImageType } from '../../../core/pdf-edit/image'
import { insertPagesFrom, rotatePages } from '../../../core/pdf-edit/pages'
import { ScanError } from '../../../core/scan/errors'
import { imagesToPdf, type ScannedImage } from '../../../core/scan/pdf'
import type { ScanFileFormat, ScannedPageData, ScanQuarterTurn } from '../../../shared/scan'

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] // %PDF-

function isPdf(bytes: Uint8Array): boolean {
  // The header may follow a few junk bytes (PDF allows up to 1024).
  const limit = Math.min(bytes.length - PDF_MAGIC.length, 1024)
  for (let i = 0; i <= limit; i++) if (PDF_MAGIC.every((b, k) => bytes[i + k] === b)) return true
  return false
}

/** Page kind by content (devices are not always precise with Content-Type). */
export function scannedPageKind(page: ScannedPageData): 'jpeg' | 'pdf' | null {
  if (detectImageType(page.bytes) === 'jpeg') return 'jpeg'
  if (isPdf(page.bytes)) return 'pdf'
  return null
}

/** Builds one PDF from the pages in order. Throws ScanError('scan.unsupported') for unusable pages. */
export async function scannedPagesToPdf(pages: readonly ScannedPageData[]): Promise<Uint8Array> {
  if (!pages.length) throw new RangeError('scan: no pages')
  // Consecutive JPEGs form one chunk; each PDF page is its own chunk.
  const chunks: ({ kind: 'jpeg'; images: ScannedImage[] } | { kind: 'pdf'; bytes: Uint8Array; rotate: number })[] = []
  for (const page of pages) {
    const kind = scannedPageKind(page)
    if (kind === null) throw new ScanError('scan.unsupported', `page format ${page.contentType}`)
    const last = chunks[chunks.length - 1]
    if (kind === 'jpeg') {
      const image: ScannedImage = { jpeg: page.bytes, dpi: page.dpi, ...(page.dpiY ? { dpiY: page.dpiY } : {}), ...(page.rotate ? { rotate: page.rotate } : {}) }
      if (last?.kind === 'jpeg') last.images.push(image)
      else chunks.push({ kind: 'jpeg', images: [image] })
    } else {
      chunks.push({ kind: 'pdf', bytes: page.bytes, rotate: page.rotate ?? 0 })
    }
  }

  let result: Uint8Array | null = null
  let count = 0
  for (const chunk of chunks) {
    let bytes = chunk.kind === 'jpeg' ? await imagesToPdf(chunk.images) : chunk.bytes
    const n = chunk.kind === 'jpeg' ? chunk.images.length : await getPageCount(bytes)
    // A device PDF page: its own /Rotate plus the chosen turn.
    if (chunk.kind === 'pdf' && chunk.rotate) bytes = await rotatePages(bytes, Array.from({ length: n }, (_, i) => i), chunk.rotate)
    result = result ? await insertPagesFrom(result, bytes, 'all', count) : bytes
    count += n
  }
  return result as Uint8Array
}

/**
 * Converts one JPEG page to PNG, turned clockwise by `rotate` (the dialog
 * passes a canvas-based converter). `dpi` / `dpiY` are the scan resolution
 * (the converter swaps them for a quarter turn).
 */
export type JpegToPng = (jpeg: Uint8Array, dpi: number, rotate?: ScanQuarterTurn, dpiY?: number) => Promise<Uint8Array>
/** Turns a JPEG page clockwise by `rotate` (90/180/270) and re-encodes it, keeping the resolution (swapped for a quarter turn). */
export type RotateJpeg = (jpeg: Uint8Array, rotate: ScanQuarterTurn, dpi: number, dpiY?: number) => Promise<Uint8Array>

/**
 * The files of a save-to-folder: one PDF with every page, or one file per
 * page. JPEG pages are written as the scanner sent them (no re-encoding)
 * unless they are to be turned (`rotate`): then `rotateJpeg` re-encodes
 * them. PNG pages are converted from them (turned by the converter).
 * Per-page formats need JPEG pages (a device that only delivers PDF cannot
 * give images): ScanError('scan.unsupported').
 */
export async function scannedPagesToFiles(
  pages: readonly ScannedPageData[],
  format: ScanFileFormat,
  toPng: JpegToPng,
  rotateJpeg?: RotateJpeg
): Promise<Uint8Array[]> {
  if (format === 'pdf') return [await scannedPagesToPdf(pages)]
  if (!pages.length) throw new RangeError('scan: no pages')
  for (const page of pages) {
    if (scannedPageKind(page) !== 'jpeg') throw new ScanError('scan.unsupported', `page format ${page.contentType}`)
  }
  const out: Uint8Array[] = []
  if (format === 'jpeg') {
    for (const page of pages) {
      if (!page.rotate) out.push(page.bytes)
      else if (rotateJpeg) out.push(await rotateJpeg(page.bytes, page.rotate, page.dpi, page.dpiY))
      else throw new ScanError('scan.unsupported', 'no JPEG rotation available')
    }
    return out
  }
  for (const page of pages) out.push(page.rotate ? await toPng(page.bytes, page.dpi, page.rotate, page.dpiY) : await toPng(page.bytes, page.dpi))
  return out
}
