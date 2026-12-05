/**
 * Page-level structural operations. Every function takes PDF bytes and resolves
 * to NEW bytes; the input array is never modified. Page indices are 0-based.
 */
import { PDFDocument, PDFPage, degrees } from 'pdf-lib';
import { visualSize } from './coords';
import {
  assertIndex,
  copyPagesAllowDuplicates,
  getGeometry,
  loadDoc,
  pruneUnreachable,
  rebuildPageTree,
  saveDoc,
  uniqueSortedIndices,
} from './internal';

/** Page size in points: [width, height]. */
export type PageSize = [number, number];

/** A4 portrait in points, used when the document has no page to copy a size from. */
export const A4: PageSize = [595.28, 841.89];

/** Applies a new page order (list of PDFPage objects) and saves. */
async function commitOrder(doc: PDFDocument, original: PDFPage[], order: PDFPage[]): Promise<Uint8Array> {
  rebuildPageTree(doc, original, order);
  pruneUnreachable(doc);
  return saveDoc(doc);
}

/** Removes the given pages. Throws if that would leave the document empty. */
export async function deletePages(bytes: Uint8Array, indices: readonly number[]): Promise<Uint8Array> {
  const doc = await loadDoc(bytes);
  const pages = doc.getPages();
  const remove = new Set(uniqueSortedIndices(indices, pages.length));
  if (remove.size === 0) return saveDoc(doc);
  if (remove.size >= pages.length) throw new RangeError('pdf-edit: cannot delete every page of a document');
  return commitOrder(doc, pages, pages.filter((_, i) => !remove.has(i)));
}

/**
 * Inserts a blank page so that it ends up at index `atIndex` (0..pageCount).
 * Default size: the visual size of the neighbouring page (the page before, or
 * the page after when inserting at 0), else A4.
 */
export async function insertBlankPage(
  bytes: Uint8Array,
  atIndex: number,
  size?: PageSize,
): Promise<Uint8Array> {
  const doc = await loadDoc(bytes);
  const pages = doc.getPages();
  assertIndex(atIndex, pages.length + 1, 'insert index');

  let dims: PageSize = A4;
  if (size) {
    if (!(size[0] > 0 && size[1] > 0)) throw new RangeError('pdf-edit: page size must be positive');
    dims = size;
  } else {
    const neighbour = pages[atIndex - 1] ?? pages[atIndex];
    if (neighbour) {
      const v = visualSize(getGeometry(neighbour));
      dims = [v.width, v.height];
    }
  }

  const blank = PDFPage.create(doc);
  blank.setSize(dims[0], dims[1]);
  const order = [...pages];
  order.splice(atIndex, 0, blank);
  return commitOrder(doc, pages, order);
}

/**
 * Copies pages from another PDF (`sourceIndices` in the given order, or 'all')
 * and inserts them so the first copied page lands at `atIndex` (0..pageCount).
 * The source may be the same document's bytes (duplicating pages).
 */
export async function insertPagesFrom(
  bytes: Uint8Array,
  sourceBytes: Uint8Array,
  sourceIndices: readonly number[] | 'all',
  atIndex: number,
): Promise<Uint8Array> {
  const doc = await loadDoc(bytes);
  const pages = doc.getPages();
  assertIndex(atIndex, pages.length + 1, 'insert index');

  const src = await loadDoc(sourceBytes);
  const srcCount = src.getPageCount();
  let wanted: number[];
  if (sourceIndices === 'all') {
    wanted = Array.from({ length: srcCount }, (_, i) => i);
  } else {
    for (const i of sourceIndices) assertIndex(i, srcCount, 'source page index');
    wanted = [...sourceIndices];
  }
  if (wanted.length === 0) return saveDoc(doc);

  const copied = await copyPagesAllowDuplicates(doc, src, wanted);
  const order = [...pages];
  order.splice(atIndex, 0, ...copied);
  return commitOrder(doc, pages, order);
}

/**
 * Pure helper: the new order produced by moving `fromIndices` so they are
 * inserted before the ORIGINAL page `toIndex` (0..pageCount; pageCount = end).
 * Moved pages keep their relative order. Returns newOrder where
 * newOrder[k] = original index of the page now at position k.
 *
 * Example: 5 pages, move [0] to 3 -> [1, 2, 0, 3, 4].
 */
export function computeMoveOrder(pageCount: number, fromIndices: readonly number[], toIndex: number): number[] {
  const moving = uniqueSortedIndices(fromIndices, pageCount);
  assertIndex(toIndex, pageCount + 1, 'target index');
  const movingSet = new Set(moving);
  const rest: number[] = [];
  let insertAt = 0;
  for (let i = 0; i < pageCount; i++) {
    if (movingSet.has(i)) continue;
    if (i < toIndex) insertAt++;
    rest.push(i);
  }
  rest.splice(insertAt, 0, ...moving);
  return rest;
}

/** Moves pages; see {@link computeMoveOrder} for the exact `toIndex` semantics. */
export async function movePages(
  bytes: Uint8Array,
  fromIndices: readonly number[],
  toIndex: number,
): Promise<Uint8Array> {
  const doc = await loadDoc(bytes);
  const pages = doc.getPages();
  const order = computeMoveOrder(pages.length, fromIndices, toIndex);
  return commitOrder(doc, pages, order.map((i) => pages[i] as PDFPage));
}

/**
 * Reorders pages. `newOrder` must be a permutation of 0..pageCount-1;
 * newOrder[k] = original index of the page that should be at position k.
 */
export async function reorderPages(bytes: Uint8Array, newOrder: readonly number[]): Promise<Uint8Array> {
  const doc = await loadDoc(bytes);
  const pages = doc.getPages();
  if (newOrder.length !== pages.length || uniqueSortedIndices(newOrder, pages.length).length !== pages.length) {
    throw new RangeError(`pdf-edit: newOrder must be a permutation of 0..${pages.length - 1}`);
  }
  return commitOrder(doc, pages, newOrder.map((i) => pages[i] as PDFPage));
}

/** Adds `deltaDegrees` (multiple of 90, may be negative) to each page's current /Rotate. */
export async function rotatePages(
  bytes: Uint8Array,
  indices: readonly number[],
  deltaDegrees: number,
): Promise<Uint8Array> {
  if (!Number.isInteger(deltaDegrees) || deltaDegrees % 90 !== 0) {
    throw new RangeError('pdf-edit: rotation must be a multiple of 90 degrees');
  }
  const doc = await loadDoc(bytes);
  const pages = doc.getPages();
  for (const i of uniqueSortedIndices(indices, pages.length)) {
    const page = pages[i] as PDFPage;
    const current = getGeometry(page).rotation;
    page.setRotation(degrees((((current + deltaDegrees) % 360) + 360) % 360));
  }
  return saveDoc(doc);
}

/** Returns a NEW document containing only the given pages, in the given order (duplicates allowed). */
export async function extractPages(bytes: Uint8Array, indices: readonly number[]): Promise<Uint8Array> {
  const src = await loadDoc(bytes);
  const count = src.getPageCount();
  if (indices.length === 0) throw new RangeError('pdf-edit: nothing to extract');
  for (const i of indices) assertIndex(i, count);
  const out = await PDFDocument.create();
  const copied = await copyPagesAllowDuplicates(out, src, indices);
  for (const p of copied) out.addPage(p);
  const title = src.getTitle();
  if (title) out.setTitle(title);
  return saveDoc(out);
}
