/**
 * Image / stamp placement in visual coordinates. The image always appears
 * upright to the viewer, whatever the page's /Rotate.
 */
import { type PDFImage, type PDFPage, concatTransformationMatrix, popGraphicsState, pushGraphicsState } from 'pdf-lib';
import { type Matrix, type Point, type Rect, type Size, centeredRect, visualRectToImageMatrix } from './coords';
import { getGeometry, getPage, loadDoc, saveDoc } from './internal';

export type ImageKind = 'png' | 'jpeg';

export interface AddImageOptions {
  /** 0..1, default 1. */
  opacity?: number;
}

export interface StampOptions extends AddImageOptions {
  /** Visual center point of the stamp (top-left origin, points). */
  center: Point;
  /** Visual width in points; height follows the image aspect ratio. */
  width: number;
}

/** Detects PNG / JPEG by magic bytes; null for anything else. */
export function detectImageType(bytes: Uint8Array): ImageKind | null {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((b, i) => bytes[i] === b)) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  return null;
}

function u16(b: Uint8Array, o: number): number {
  return ((b[o] ?? 0) << 8) | (b[o + 1] ?? 0);
}
function u32(b: Uint8Array, o: number): number {
  return (((b[o] ?? 0) << 24) >>> 0) + (((b[o + 1] ?? 0) << 16) | ((b[o + 2] ?? 0) << 8) | (b[o + 3] ?? 0));
}

/**
 * Pixel size of a PNG/JPEG without embedding it (header parse only).
 * Note: JPEG EXIF orientation is ignored (as in the PDF itself).
 */
export function getImageSize(bytes: Uint8Array): Size {
  const kind = detectImageType(bytes);
  if (kind === 'png') {
    if (bytes.length < 24) throw new Error('pdf-edit: truncated PNG');
    return { width: u32(bytes, 16), height: u32(bytes, 20) };
  }
  if (kind === 'jpeg') {
    let o = 2;
    while (o + 9 < bytes.length) {
      if (bytes[o] !== 0xff) {
        o++;
        continue;
      }
      const marker = bytes[o + 1] ?? 0;
      if (marker === 0xff) {
        o++;
        continue;
      }
      // Standalone markers without length.
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        o += 2;
        continue;
      }
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) return { width: u16(bytes, o + 7), height: u16(bytes, o + 5) };
      o += 2 + u16(bytes, o + 2);
    }
    throw new Error('pdf-edit: JPEG size marker (SOF) not found');
  }
  throw new Error('pdf-edit: unsupported image format (only PNG and JPEG)');
}

/** Draws a form/image XObject with an explicit matrix, isolated in q/Q. */
export function drawImageWithMatrix(page: PDFPage, image: PDFImage, m: Matrix, opacity?: number): void {
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...m));
  page.drawImage(image, { x: 0, y: 0, width: 1, height: 1, ...(opacity === undefined ? {} : { opacity }) });
  page.pushOperators(popGraphicsState());
}

/**
 * Places a PNG (alpha kept) or JPEG on a page. `rect` is in visual space
 * (top-left origin, points, after /Rotate and CropBox). The image is stretched
 * to the rect; use {@link stampRect}/{@link addStamp} to keep the aspect ratio.
 */
export async function addImage(
  bytes: Uint8Array,
  pageIndex: number,
  imageBytes: Uint8Array,
  rect: Rect,
  opts: AddImageOptions = {},
): Promise<Uint8Array> {
  const kind = detectImageType(imageBytes);
  if (!kind) throw new Error('pdf-edit: unsupported image format (only PNG and JPEG)');
  if (!(Math.abs(rect.width) > 0 && Math.abs(rect.height) > 0)) {
    throw new RangeError('pdf-edit: image rect must have a non-zero size');
  }
  const opacity = opts.opacity;
  if (opacity !== undefined && !(opacity >= 0 && opacity <= 1)) {
    throw new RangeError('pdf-edit: opacity must be between 0 and 1');
  }

  const doc = await loadDoc(bytes);
  const page = getPage(doc, pageIndex);
  const image = kind === 'png' ? await doc.embedPng(imageBytes) : await doc.embedJpg(imageBytes);
  drawImageWithMatrix(page, image, visualRectToImageMatrix(rect, getGeometry(page)), opacity);
  return saveDoc(doc);
}

/** Visual rect for an image of `imageBytes` centered at `center` with the given width (aspect kept). */
export function stampRect(imageBytes: Uint8Array, center: Point, width: number): Rect {
  return centeredRect(getImageSize(imageBytes), center, width);
}

/** Stamp/signature: like addImage but positioned by center point + width, aspect ratio kept. */
export async function addStamp(
  bytes: Uint8Array,
  pageIndex: number,
  imageBytes: Uint8Array,
  opts: StampOptions,
): Promise<Uint8Array> {
  const rect = stampRect(imageBytes, opts.center, opts.width);
  return addImage(bytes, pageIndex, imageBytes, rect, opts.opacity === undefined ? {} : { opacity: opts.opacity });
}
