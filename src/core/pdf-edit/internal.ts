/**
 * Internal helpers shared by pdf-edit operations (not part of the public API).
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFObject,
  PDFPage,
  PDFRef,
  PDFStream,
} from 'pdf-lib';
import {
  type PageGeometry,
  type Rect,
  intersectRects,
  normalizeRect,
  normalizeRotation,
} from './coords';

/** US Letter, the PDF spec default when a page has no MediaBox. */
const DEFAULT_MEDIA_BOX: Rect = { x: 0, y: 0, width: 612, height: 792 };

export async function loadDoc(bytes: Uint8Array): Promise<PDFDocument> {
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError('pdf-edit: expected PDF bytes as Uint8Array');
  }
  // updateMetadata:false keeps the original Producer/Creator; we only bump ModDate on save.
  return PDFDocument.load(bytes, { updateMetadata: false });
}

export async function saveDoc(doc: PDFDocument): Promise<Uint8Array> {
  doc.setModificationDate(new Date());
  return doc.save({ updateFieldAppearances: false });
}

export function assertIndex(index: number, count: number, what = 'page index'): void {
  if (!Number.isInteger(index) || index < 0 || index >= count) {
    throw new RangeError(`pdf-edit: ${what} ${String(index)} out of range (0..${count - 1})`);
  }
}

/** Validates indices; returns them de-duplicated and sorted ascending. */
export function uniqueSortedIndices(indices: readonly number[], count: number): number[] {
  if (!Array.isArray(indices)) throw new TypeError('pdf-edit: indices must be an array');
  for (const i of indices) assertIndex(i, count);
  return [...new Set(indices)].sort((a, b) => a - b);
}

export function getPage(doc: PDFDocument, index: number): PDFPage {
  const pages = doc.getPages();
  assertIndex(index, pages.length);
  const page = pages[index];
  if (!page) throw new RangeError(`pdf-edit: page ${index} not found`);
  return page;
}

function readBox(page: PDFPage, key: string): Rect | undefined {
  const ctx = page.doc.context;
  const raw = ctx.lookup(page.node.getInheritableAttribute(PDFName.of(key)));
  if (!(raw instanceof PDFArray) || raw.size() !== 4) return undefined;
  const n: number[] = [];
  for (let i = 0; i < 4; i++) {
    const v = ctx.lookup(raw.get(i));
    if (!(v instanceof PDFNumber)) return undefined;
    n.push(v.asNumber());
  }
  const [x1, y1, x2, y2] = n as [number, number, number, number];
  return normalizeRect({ x: x1, y: y1, width: x2 - x1, height: y2 - y1 });
}

export interface FullGeometry extends PageGeometry {
  mediaBox: Rect;
}

/** Effective MediaBox, CropBox (clipped to MediaBox) and normalized rotation of a page. */
export function getGeometry(page: PDFPage): FullGeometry {
  const mediaBox = readBox(page, 'MediaBox') ?? DEFAULT_MEDIA_BOX;
  const rawCrop = readBox(page, 'CropBox');
  const cropBox = (rawCrop && intersectRects(rawCrop, mediaBox)) ?? mediaBox;
  const rotation = normalizeRotation(page.getRotation().angle);
  return { mediaBox, cropBox, rotation };
}

export function boxArray(doc: PDFDocument, r: Rect): PDFArray {
  return doc.context.obj([r.x, r.y, r.x + r.width, r.y + r.height]);
}

const INHERITABLE_KEYS = ['Resources', 'MediaBox', 'CropBox', 'Rotate'] as const;

/** Copies inherited attributes onto the page leaf so it no longer depends on its parent node. */
export function materializeInherited(page: PDFPage): void {
  const leaf = page.node;
  for (const key of INHERITABLE_KEYS) {
    const name = PDFName.of(key);
    if (leaf.has(name)) continue;
    const value = leaf.getInheritableAttribute(name);
    if (value !== undefined) leaf.set(name, value);
  }
}

/**
 * Replaces the page tree with a flat one containing `pages` in the given order.
 * Inherited attributes of `originalPages` are materialized first, so flattening
 * a nested tree does not change how any page looks. Document-level structures
 * (outlines, forms, metadata) are left untouched.
 *
 * NOTE: pdf-lib's internal page cache is not refreshed; callers must not use
 * doc.getPages() after this, only save.
 */
export function rebuildPageTree(
  doc: PDFDocument,
  originalPages: readonly PDFPage[],
  pages: readonly PDFPage[],
): void {
  for (const p of originalPages) materializeInherited(p);

  const pagesRef = doc.catalog.get(PDFName.of('Pages'));
  if (!(pagesRef instanceof PDFRef)) throw new Error('pdf-edit: catalog /Pages is not an indirect reference');
  const pagesDict = doc.catalog.Pages();

  const refs = pages.map((p) => p.ref);
  if (new Set(refs).size !== refs.length) throw new Error('pdf-edit: a page object can appear only once');

  pagesDict.set(PDFName.of('Kids'), doc.context.obj(refs));
  pagesDict.set(PDFName.of('Count'), PDFNumber.of(refs.length));
  for (const p of pages) p.node.set(PDFName.of('Parent'), pagesRef);
}

/** Deletes indirect objects not reachable from the trailer (e.g. removed pages), so files shrink. */
export function pruneUnreachable(doc: PDFDocument): void {
  const ctx = doc.context;
  const seen = new Set<PDFRef>();
  const stack: PDFObject[] = [];
  const t = ctx.trailerInfo;
  for (const o of [t.Root, t.Info, t.Encrypt, t.ID]) if (o) stack.push(o);

  while (stack.length > 0) {
    const obj = stack.pop();
    if (obj instanceof PDFRef) {
      if (seen.has(obj)) continue;
      seen.add(obj);
      const target = ctx.lookup(obj);
      if (target) stack.push(target);
    } else if (obj instanceof PDFDict) {
      for (const [, v] of obj.entries()) stack.push(v);
    } else if (obj instanceof PDFArray) {
      for (let i = 0; i < obj.size(); i++) stack.push(obj.get(i));
    } else if (obj instanceof PDFStream) {
      stack.push(obj.dict);
    }
  }

  for (const [ref] of ctx.enumerateIndirectObjects()) {
    if (!seen.has(ref)) ctx.delete(ref);
  }
}

/**
 * doc.copyPages, but each occurrence of a repeated index yields a separate page
 * object (pdf-lib's copier would return the same object twice, which is invalid
 * in a page tree). Shared resources are copied once for the first occurrences.
 */
export async function copyPagesAllowDuplicates(
  target: PDFDocument,
  src: PDFDocument,
  indices: readonly number[],
): Promise<PDFPage[]> {
  const unique = [...new Set(indices)];
  const first = await target.copyPages(src, unique);
  const byIndex = new Map<number, PDFPage>(unique.map((idx, k) => [idx, first[k] as PDFPage]));
  const result: PDFPage[] = [];
  for (const idx of indices) {
    const page = byIndex.get(idx);
    if (page) {
      result.push(page);
      byIndex.delete(idx);
    } else {
      const [extra] = await target.copyPages(src, [idx]);
      if (!extra) throw new Error(`pdf-edit: failed to copy page ${idx}`);
      result.push(extra);
    }
  }
  return result;
}
