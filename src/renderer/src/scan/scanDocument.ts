/**
 * Scanned pages to one PDF (pure, unit tested). JPEG pages are placed with
 * `imagesToPdf` at their scan resolution; a device's own PDF output is
 * appended as is. Other formats are rejected with `scan.unsupported`.
 */
// Module paths, not the core indexes: the pdf-edit index also pulls in fontkit.
import { getPageCount } from '../../../core/pdf-edit/info'
import { detectImageType } from '../../../core/pdf-edit/image'
import { insertPagesFrom } from '../../../core/pdf-edit/pages'
import { ScanError } from '../../../core/scan/errors'
import { imagesToPdf, type ScannedImage } from '../../../core/scan/pdf'
import type { ScannedPageData } from '../../../shared/scan'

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
  const chunks: ({ kind: 'jpeg'; images: ScannedImage[] } | { kind: 'pdf'; bytes: Uint8Array })[] = []
  for (const page of pages) {
    const kind = scannedPageKind(page)
    if (kind === null) throw new ScanError('scan.unsupported', `page format ${page.contentType}`)
    const last = chunks[chunks.length - 1]
    if (kind === 'jpeg') {
      if (last?.kind === 'jpeg') last.images.push({ jpeg: page.bytes, dpi: page.dpi })
      else chunks.push({ kind: 'jpeg', images: [{ jpeg: page.bytes, dpi: page.dpi }] })
    } else {
      chunks.push({ kind: 'pdf', bytes: page.bytes })
    }
  }

  let result: Uint8Array | null = null
  let count = 0
  for (const chunk of chunks) {
    const bytes = chunk.kind === 'jpeg' ? await imagesToPdf(chunk.images) : chunk.bytes
    const n = chunk.kind === 'jpeg' ? chunk.images.length : await getPageCount(bytes)
    result = result ? await insertPagesFrom(result, bytes, 'all', count) : bytes
    count += n
  }
  return result as Uint8Array
}
