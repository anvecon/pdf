/**
 * Builds a print-ready PDF (pure, pdf-lib only): one output page ("sheet") per
 * printed page, each exactly the paper size, with the source page placed on it
 * as a vector Form XObject (scaled, centered, /Rotate and CropBox applied).
 *
 * Because every sheet already has the paper's size and orientation, the
 * printer path does no further scaling: 100 % means physically exact.
 *
 * - Content streams are reused as they are (a single stream is not even
 *   decoded), so text, vector lines and images keep their full quality.
 * - Annotation appearances (filled form fields, stamps, comments) that have
 *   the Print flag are drawn onto the sheet, as a PDF viewer prints them.
 * - Optional content (layers) stays as in the source (/OCProperties kept).
 * - Navigation, scripts, forms and structure are removed from the result.
 *
 * The input bytes are never modified.
 */
import {
  PDFArray,
  PDFContentStream,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  type PDFOperator,
  type PDFPage,
  concatTransformationMatrix,
  decodePDFRawStream,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from 'pdf-lib';
import { type Matrix, type Rect, type Size, applyMatrix, visualSize } from '../pdf-edit/coords';
import { getGeometry, pruneUnreachable, rebuildPageTree } from '../pdf-edit/internal';
import { type LayoutOptions, type SheetPlan, placementMatrix, planSheet } from './layout';

/**
 * One output sheet: a 0-based source page index, or a blank sheet laid out like
 * source page `blankFor` (same size and orientation; used as the empty back of
 * the last sheet in manual two-sided printing).
 */
export type PrintSlot = number | { readonly blankFor: number };

export interface ComposeOptions extends LayoutOptions {
  /** Sheets in print order: source page indices (repeats allowed) or blanks. */
  indices: readonly PrintSlot[];
  /** Turn every sheet's content 180° on the sheet (sheet size unchanged). */
  rotate180?: boolean;
  /** Paper size in points (either orientation; the sheet orientation comes from `orientation`). */
  paper: Size;
  /** Draw printable annotation appearances (default true). */
  annotations?: boolean;
}

export interface SheetInfo extends SheetPlan {
  /** Source page index (for a blank sheet: the page whose layout it copies). */
  source: number;
  /** True for a blank sheet. */
  blank?: boolean;
  /** True when the content was turned 180°. */
  rotated?: boolean;
}

export interface ComposeResult {
  bytes: Uint8Array;
  sheets: SheetInfo[];
}

export interface ComposeHooks {
  /** Called after each sheet; may be async. */
  onProgress?: (done: number, total: number) => void | Promise<void>;
  signal?: AbortSignal;
}

/** Thrown for encrypted input (pdf-lib cannot rewrite it); callers may print the original instead. */
export class PrintEncryptedError extends Error {
  constructor() {
    super('print: document is encrypted');
    this.name = 'PrintEncryptedError';
  }
}

const ANNOT_HIDDEN = 1 << 1;
const ANNOT_PRINT = 1 << 2;

/** Catalog entries that are meaningless or risky in a print-only copy. */
const CATALOG_DROP = ['Outlines', 'OpenAction', 'AA', 'Names', 'Dests', 'AcroForm', 'StructTreeRoot', 'MarkInfo', 'PageLabels', 'Threads', 'PageMode', 'ViewerPreferences', 'Collection'];

function abortError(): Error {
  const err = new Error('print: aborted');
  err.name = 'AbortError';
  return err;
}

export async function composePrintPdf(
  bytes: Uint8Array,
  opts: ComposeOptions,
  hooks: ComposeHooks = {},
): Promise<ComposeResult> {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('print: expected PDF bytes as Uint8Array');
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (err) {
    if (err instanceof Error && /encrypt/i.test(err.message + err.name)) throw new PrintEncryptedError();
    throw err;
  }
  if (doc.isEncrypted) throw new PrintEncryptedError();

  const pages = doc.getPages();
  const total = opts.indices.length;
  if (total === 0) throw new RangeError('print: nothing to print');
  const slotIndex = (slot: PrintSlot): number => (typeof slot === 'number' ? slot : slot?.blankFor);
  for (const slot of opts.indices) {
    const i = slotIndex(slot);
    if (!Number.isInteger(i) || i < 0 || i >= pages.length) throw new RangeError(`print: page index ${String(i)} out of range`);
  }

  const formCache = new Map<number, PDFRef | null>();
  const annotCache = new Map<number, AnnotDraw[]>();
  const sheets: PDFPage[] = [];
  const infos: SheetInfo[] = [];

  for (let k = 0; k < total; k++) {
    if (hooks.signal?.aborted) throw abortError();
    const slot = opts.indices[k]!;
    const blank = typeof slot !== 'number';
    const index = slotIndex(slot);
    const page = pages[index]!;
    const geom = getGeometry(page);
    const plan = planSheet(visualSize(geom), opts.paper, opts);
    const m = placementMatrix(geom, plan);

    if (!blank && !formCache.has(index)) formCache.set(index, pageForm(doc, page, geom.cropBox));
    if (!blank && opts.annotations !== false && !annotCache.has(index)) annotCache.set(index, printableAnnotations(doc, page));
    const form = blank ? null : (formCache.get(index) ?? null);
    const annots = !blank && opts.annotations !== false ? (annotCache.get(index) ?? []) : [];

    const sheet = doc.addPage([plan.width, plan.height]);
    const ops: PDFOperator[] = [];
    // 180° turn about the sheet centre: (x, y) -> (w - x, h - y).
    if (opts.rotate180 && (form || annots.length > 0)) ops.push(pushGraphicsState(), concatTransformationMatrix(-1, 0, 0, -1, plan.width, plan.height));
    if (form) {
      const name = sheet.node.newXObject('P', form);
      ops.push(pushGraphicsState(), concatTransformationMatrix(...m), drawObject(name), popGraphicsState());
    }
    for (const a of annots) {
      const name = sheet.node.newXObject('A', a.ref);
      ops.push(
        pushGraphicsState(),
        concatTransformationMatrix(...m),
        concatTransformationMatrix(...a.matrix),
        drawObject(name),
        popGraphicsState(),
      );
    }
    if (opts.rotate180 && (form || annots.length > 0)) ops.push(popGraphicsState());
    if (ops.length > 0) sheet.pushOperators(...ops);
    sheets.push(sheet);
    infos.push({ ...plan, source: index, ...(blank ? { blank: true } : {}), ...(opts.rotate180 ? { rotated: true } : {}) });
    await hooks.onProgress?.(k + 1, total);
  }

  if (hooks.signal?.aborted) throw abortError();
  for (const key of CATALOG_DROP) doc.catalog.delete(PDFName.of(key));
  rebuildPageTree(doc, pages, sheets);
  pruneUnreachable(doc);
  const out = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
  return { bytes: out, sheets: infos };
}

// ---- Page content as a Form XObject -----------------------------------------

/** Wraps the page's content in a Form XObject clipped to its CropBox; null for a page without content. */
function pageForm(doc: PDFDocument, page: PDFPage, cropBox: Rect): PDFRef | null {
  const ctx = doc.context;
  const node = page.node;
  const contents = ctx.lookup(node.get(PDFName.of('Contents')));
  const resources = node.getInheritableAttribute(PDFName.of('Resources'));

  const dict = ctx.obj({
    Type: 'XObject',
    Subtype: 'Form',
    FormType: 1,
    BBox: [cropBox.x, cropBox.y, cropBox.x + cropBox.width, cropBox.y + cropBox.height],
  });
  dict.set(PDFName.of('Resources'), resources ?? ctx.obj({}));
  const group = node.get(PDFName.of('Group'));
  if (group) dict.set(PDFName.of('Group'), group);

  if (contents instanceof PDFRawStream) {
    // Reuse the encoded bytes; keep the filter chain so nothing is re-encoded.
    for (const key of ['Filter', 'DecodeParms']) {
      const v = contents.dict.get(PDFName.of(key));
      if (v !== undefined) dict.set(PDFName.of(key), v);
    }
    return ctx.register(PDFRawStream.of(dict, contents.contents));
  }

  const parts: Uint8Array[] = [];
  const pushStream = (s: unknown) => {
    if (s instanceof PDFRawStream) parts.push(decodePDFRawStream(s).decode());
    else if (s instanceof PDFContentStream) parts.push(s.getUnencodedContents());
    else if (s instanceof PDFStream) parts.push(s.getContents());
  };
  if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) pushStream(ctx.lookup(contents.get(i)));
  } else {
    pushStream(contents);
  }
  if (parts.length === 0) return null;
  const length = parts.reduce((n, p) => n + p.length + 1, 0);
  const joined = new Uint8Array(length);
  let off = 0;
  for (const p of parts) {
    joined.set(p, off);
    off += p.length;
    joined[off++] = 0x0a;
  }
  const stream = ctx.flateStream(joined);
  for (const [k, v] of dict.entries()) stream.dict.set(k, v);
  return ctx.register(stream);
}

// ---- Annotations ------------------------------------------------------------

interface AnnotDraw {
  ref: PDFRef;
  /** Maps the appearance (after its own /Matrix) onto the annotation /Rect, in page user space. */
  matrix: Matrix;
}

function numbers(arr: unknown, doc: PDFDocument, n: number): number[] | null {
  if (!(arr instanceof PDFArray) || arr.size() !== n) return null;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const v = doc.context.lookup(arr.get(i));
    if (!(v instanceof PDFNumber)) return null;
    out.push(v.asNumber());
  }
  return out;
}

/** Normal appearances of the page's printable annotations (PDF 32000-1, 12.5.5, algorithm for AP placement). */
function printableAnnotations(doc: PDFDocument, page: PDFPage): AnnotDraw[] {
  const ctx = doc.context;
  const annots = ctx.lookup(page.node.get(PDFName.of('Annots')));
  if (!(annots instanceof PDFArray)) return [];
  const out: AnnotDraw[] = [];
  for (let i = 0; i < annots.size(); i++) {
    const annot = ctx.lookup(annots.get(i));
    if (!(annot instanceof PDFDict)) continue;
    const flagsObj = ctx.lookup(annot.get(PDFName.of('F')));
    const flags = flagsObj instanceof PDFNumber ? flagsObj.asNumber() : 0;
    if (!(flags & ANNOT_PRINT) || flags & ANNOT_HIDDEN) continue;

    const ap = ctx.lookup(annot.get(PDFName.of('AP')));
    if (!(ap instanceof PDFDict)) continue;
    let nRef = ap.get(PDFName.of('N'));
    const n = ctx.lookup(nRef);
    if (n instanceof PDFDict && !(n instanceof PDFStream)) {
      // Appearance states (check boxes, radio buttons): pick /AS.
      const as = ctx.lookup(annot.get(PDFName.of('AS')));
      if (!(as instanceof PDFName)) continue;
      nRef = n.get(as);
    }
    if (!(nRef instanceof PDFRef)) continue;
    const stream = ctx.lookup(nRef);
    if (!(stream instanceof PDFStream)) continue;
    // Some writers omit these; Do needs a Form XObject.
    stream.dict.set(PDFName.of('Type'), PDFName.of('XObject'));
    stream.dict.set(PDFName.of('Subtype'), PDFName.of('Form'));

    const rect = numbers(ctx.lookup(annot.get(PDFName.of('Rect'))), doc, 4);
    const bbox = numbers(ctx.lookup(stream.dict.get(PDFName.of('BBox'))), doc, 4);
    if (!rect || !bbox) continue;
    const fm = (numbers(ctx.lookup(stream.dict.get(PDFName.of('Matrix'))), doc, 6) ?? [1, 0, 0, 1, 0, 0]) as Matrix;

    const corners = [
      applyMatrix(fm, { x: bbox[0]!, y: bbox[1]! }),
      applyMatrix(fm, { x: bbox[2]!, y: bbox[1]! }),
      applyMatrix(fm, { x: bbox[0]!, y: bbox[3]! }),
      applyMatrix(fm, { x: bbox[2]!, y: bbox[3]! }),
    ];
    const tx1 = Math.min(...corners.map((p) => p.x));
    const ty1 = Math.min(...corners.map((p) => p.y));
    const tw = Math.max(...corners.map((p) => p.x)) - tx1;
    const th = Math.max(...corners.map((p) => p.y)) - ty1;
    const rx1 = Math.min(rect[0]!, rect[2]!);
    const ry1 = Math.min(rect[1]!, rect[3]!);
    const rw = Math.abs(rect[2]! - rect[0]!);
    const rh = Math.abs(rect[3]! - rect[1]!);
    if (!(tw > 0 && th > 0 && rw > 0 && rh > 0)) continue;
    const sx = rw / tw;
    const sy = rh / th;
    out.push({ ref: nRef, matrix: [sx, 0, 0, sy, rx1 - tx1 * sx, ry1 - ty1 * sy] });
  }
  return out;
}
