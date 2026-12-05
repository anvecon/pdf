/**
 * Cropping in visual coordinates (what the user sees: top-left origin, points,
 * after the current /Rotate and CropBox are applied).
 */
import { PDFArray, PDFName, type PDFPage } from 'pdf-lib';
import { type Rect, intersectRects, normalizeRect, visualRectToUserRect, visualSize } from './coords';
import { boxArray, getGeometry, loadDoc, saveDoc, uniqueSortedIndices } from './internal';

export interface CropOptions {
  /**
   * Also shrink the MediaBox (and clip Bleed/Trim/ArtBox) to the new box.
   * The hidden content stays in the file either way; `hard` only changes the
   * page boundary so other tools cannot simply "un-crop". Default false.
   */
  hard?: boolean;
}

export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

function applyCrop(page: PDFPage, rect: Rect, hard: boolean, index: number): void {
  const geom = getGeometry(page);
  const wanted = visualRectToUserRect(rect, geom);
  const box = intersectRects(wanted, geom.cropBox);
  if (!box) throw new RangeError(`pdf-edit: crop rect does not overlap the visible area of page ${index}`);

  const doc = page.doc;
  const leaf = page.node;
  leaf.set(PDFName.of('CropBox'), boxArray(doc, box));
  if (hard) {
    leaf.set(PDFName.of('MediaBox'), boxArray(doc, box));
    for (const key of ['BleedBox', 'TrimBox', 'ArtBox']) {
      const name = PDFName.of(key);
      if (!leaf.has(name)) continue;
      const current = page.doc.context.lookup(leaf.get(name));
      const r = readArrayRect(current);
      const clipped = r ? intersectRects(r, box) : null;
      if (clipped) leaf.set(name, boxArray(doc, clipped));
      else leaf.delete(name);
    }
  }
}

function readArrayRect(obj: unknown): Rect | null {
  if (!(obj instanceof PDFArray)) return null;
  try {
    return normalizeRect(obj.asRectangle());
  } catch {
    return null;
  }
}

/**
 * Crops pages to `rect`, given in each page's visual space (top-left origin,
 * relative to what is currently visible). The rect is clipped to the visible area.
 */
export async function cropPages(
  bytes: Uint8Array,
  indices: readonly number[],
  rect: Rect,
  opts: CropOptions = {},
): Promise<Uint8Array> {
  const doc = await loadDoc(bytes);
  const pages = doc.getPages();
  for (const i of uniqueSortedIndices(indices, pages.length)) {
    applyCrop(pages[i] as PDFPage, rect, opts.hard ?? false, i);
  }
  return saveDoc(doc);
}

/** Crops the given visual margins (points) off each page, as seen by the user. */
export async function cropPagesByMargins(
  bytes: Uint8Array,
  indices: readonly number[],
  margins: Margins,
  opts: CropOptions = {},
): Promise<Uint8Array> {
  const { top, right, bottom, left } = margins;
  if ([top, right, bottom, left].some((m) => !Number.isFinite(m) || m < 0)) {
    throw new RangeError('pdf-edit: margins must be finite and >= 0');
  }
  const doc = await loadDoc(bytes);
  const pages = doc.getPages();
  for (const i of uniqueSortedIndices(indices, pages.length)) {
    const page = pages[i] as PDFPage;
    const v = visualSize(getGeometry(page));
    const width = v.width - left - right;
    const height = v.height - top - bottom;
    if (width <= 0 || height <= 0) throw new RangeError(`pdf-edit: margins larger than page ${i}`);
    applyCrop(page, { x: left, y: top, width, height }, opts.hard ?? false, i);
  }
  return saveDoc(doc);
}
