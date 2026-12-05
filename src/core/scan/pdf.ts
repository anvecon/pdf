/**
 * Scanned JPEG pages to PDF. Each page is sized so that the image prints at
 * its scan resolution: points = pixels / dpi * 72.
 */
import { PDFDocument, degrees } from 'pdf-lib';
import { detectImageType, getImageSize } from '../pdf-edit/image';

export interface ScannedImage {
  jpeg: Uint8Array;
  /** Scan resolution; `dpiY` defaults to `dpi`. */
  dpi: number;
  dpiY?: number;
  /** Clockwise /Rotate of the page (0, 90, 180, 270); the image itself is embedded unchanged. */
  rotate?: number;
}

export interface ScannedPageSize {
  /** Page size in PDF points. */
  width: number;
  height: number;
  /** Image size in pixels. */
  pixelWidth: number;
  pixelHeight: number;
}

function check(page: ScannedImage, index: number): void {
  if (detectImageType(page.jpeg) !== 'jpeg') throw new Error(`scan: page ${index} is not a JPEG`);
  const dpiY = page.dpiY ?? page.dpi;
  if (!(page.dpi > 0) || !(dpiY > 0)) throw new RangeError(`scan: page ${index} has an invalid dpi`);
  if (page.rotate !== undefined && !(Number.isInteger(page.rotate) && page.rotate % 90 === 0)) throw new RangeError(`scan: page ${index} has an invalid rotation`);
}

/** Page sizes (points) that {@link imagesToPdf} will use, without building the PDF. */
export function scannedPageSizes(pages: readonly ScannedImage[]): ScannedPageSize[] {
  return pages.map((p, i) => {
    check(p, i);
    const { width: pw, height: ph } = getImageSize(p.jpeg);
    return { width: (pw / p.dpi) * 72, height: (ph / (p.dpiY ?? p.dpi)) * 72, pixelWidth: pw, pixelHeight: ph };
  });
}

/** Builds a new PDF with one page per JPEG, each image filling its page. */
export async function imagesToPdf(pages: readonly ScannedImage[]): Promise<Uint8Array> {
  if (!pages.length) throw new RangeError('scan: no pages');
  const sizes = scannedPageSizes(pages);
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages.length; i++) {
    const { width, height } = sizes[i] as ScannedPageSize;
    // pdf-lib's JPEG embedder reads `jpeg.buffer` from offset 0, so pass a view that owns its buffer.
    const jpeg = (pages[i] as ScannedImage).jpeg;
    const image = await doc.embedJpg(jpeg.byteOffset === 0 && jpeg.byteLength === jpeg.buffer.byteLength ? jpeg : jpeg.slice());
    const page = doc.addPage([width, height]);
    page.drawImage(image, { x: 0, y: 0, width, height });
    const rotate = (pages[i] as ScannedImage).rotate ?? 0;
    if (rotate % 360 !== 0) page.setRotation(degrees(((rotate % 360) + 360) % 360));
  }
  return doc.save();
}
