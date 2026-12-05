/**
 * Markup annotations: highlight, rectangle, ellipse, line, arrow, ink (pen).
 *
 * Written as STANDARD PDF annotations (/Highlight, /Square, /Circle, /Line,
 * /Ink), not flattened content, so they stay editable here and in other
 * viewers. Each gets an appearance stream (/AP /N, see annotations-appearance.ts)
 * and the Print flag, so pdf.js, Acrobat/Foxit and our print composer draw it
 * identically.
 *
 * Same contract as the rest of pdf-edit: bytes in, new bytes out, the input is
 * never mutated, page indices are 0-based and every coordinate is VISUAL
 * (top-left origin, y down, points, after /Rotate and CropBox).
 *
 * No fontkit here: the renderer may import this module directly.
 */
import {
  PDFArray,
  PDFDict,
  type PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  type PDFObject,
  type PDFPage,
  PDFRef,
  PDFString,
} from 'pdf-lib';
import {
  type PageGeometry,
  type Point,
  type Rect,
  normalizeRect,
  userRectToVisualRect,
  userToVisual,
  visualRectToUserRect,
  visualToUser,
} from './coords';
import {
  type ApStyle,
  type LineEnding,
  type RGB,
  type UserGeometry,
  annotationRect,
  buildAppearance,
} from './annotations-appearance';
import { getGeometry, getPage, loadDoc, pruneUnreachable, saveDoc } from './internal';

// ---- Public types -----------------------------------------------------------

export type AnnotationKind = 'highlight' | 'rectangle' | 'ellipse' | 'line' | 'arrow' | 'ink';

/** Quadrilateral in visual space, in PDF QuadPoints order: top-left, top-right, bottom-left, bottom-right. */
export type Quad = [Point, Point, Point, Point];

export type ArrowHead = 'open' | 'closed';

export interface AnnotationStyle {
  /** Stroke (or highlight) colour, '#rrggbb' / '#rgb'. Default: yellow for highlights, red otherwise. */
  color?: string;
  /** Stroke width in points (ignored for highlights). Default 2. */
  width?: number;
  /** 0..1. Default 0.5 for highlights (drawn with Multiply blend), 1 otherwise. */
  opacity?: number;
  /** Interior fill colour for rectangle/ellipse, or null for none. Default none. UI "translucent" = stroke colour + fillOpacity 0.25. */
  fill?: string | null;
  /** Fill opacity 0..1 (on top of `opacity`). Default 0.25. */
  fillOpacity?: number;
  /** Arrowhead for arrows. Default 'open'. */
  arrowHead?: ArrowHead;
}

export interface AnnotationOptions extends AnnotationStyle {
  /** /T author. Default 'Anvecon PDF'; pass '' to leave it out. */
  author?: string;
  /** /Contents comment text. Default none. */
  contents?: string;
  /** /NM unique name. Default: a random 'anv-<uuid>'. */
  id?: string;
}

/** Geometry in visual space. */
export type AnnotationGeometry =
  | { kind: 'highlight'; quads: Quad[] }
  | { kind: 'rectangle' | 'ellipse'; rect: Rect }
  | { kind: 'line' | 'arrow'; from: Point; to: Point }
  | { kind: 'ink'; paths: Point[][] };

export interface ResolvedAnnotationStyle {
  color: string;
  width: number;
  opacity: number;
  fill: string | null;
  fillOpacity: number;
  arrowHead: ArrowHead;
}

export interface AnnotationInfo {
  /** /NM when present and unique on the page, else 'ref:<obj>-<gen>' (or 'idx:<n>' for a direct dict). */
  id: string;
  /** Object reference in pdf.js's id format ('12R', or '12R3' for generation 3), for matching pdf.js getAnnotations(); absent for a direct dict. */
  ref?: string;
  /** Raw /Subtype, e.g. 'Highlight', 'Square', 'FreeText'. */
  subtype: string;
  /** Editable kind, or null for subtypes we only list and delete. */
  kind: AnnotationKind | null;
  /** Written by Anvecon PDF. */
  ours: boolean;
  /** Visual bounds of /Rect (includes stroke and arrowheads). */
  rect: Rect;
  /** Visual bounds of the geometry itself (what updateAnnotation's `bounds` moves/resizes). Equals rect for unsupported kinds. */
  bounds: Rect;
  geometry: AnnotationGeometry | null;
  style: ResolvedAnnotationStyle;
  author?: string;
  contents?: string;
  /** Raw /M date string (e.g. "D:20261205101500Z"). */
  modified?: string;
}

export interface AnnotationPatch {
  /** New visual bounds of the geometry: the geometry is moved/scaled from its current `bounds` onto this rect. */
  bounds?: Rect;
  /** Replace the geometry outright (its kind must match: line↔arrow is allowed). */
  geometry?: AnnotationGeometry;
  style?: AnnotationStyle;
  /** New /Contents ('' removes it). */
  contents?: string;
}

/** Subtypes that are not markup the user drew; never listed. */
const SKIP_SUBTYPES = new Set(['Popup', 'Widget', 'Link']);

const DEFAULT_AUTHOR = 'Anvecon PDF';
/** Private key holding style values a standard dict cannot express (opacity baked into /AP). */
const ANV_KEY = 'ANVECON';
const FLAG_PRINT = 1 << 2;
const HIGHLIGHT_DEFAULT = '#ffff00';
const STROKE_DEFAULT = '#ff0000';

// ---- Public API ---------------------------------------------------------------

/**
 * Text highlight from selection rects/quads (visual), or a free "highlighter"
 * rectangle (a single Rect, e.g. for scanned pages without text).
 */
export async function addHighlight(
  bytes: Uint8Array,
  pageIndex: number,
  area: Rect | readonly (Rect | Quad)[],
  opts: AnnotationOptions = {},
): Promise<Uint8Array> {
  const items = Array.isArray(area) ? area : [area as Rect];
  const quads = items.map((it) => (isQuad(it) ? it : rectToQuad(it as Rect)));
  return addAnnotation(bytes, pageIndex, { kind: 'highlight', quads }, opts);
}

export async function addRectangle(bytes: Uint8Array, pageIndex: number, rect: Rect, opts: AnnotationOptions = {}): Promise<Uint8Array> {
  return addAnnotation(bytes, pageIndex, { kind: 'rectangle', rect }, opts);
}

export async function addEllipse(bytes: Uint8Array, pageIndex: number, rect: Rect, opts: AnnotationOptions = {}): Promise<Uint8Array> {
  return addAnnotation(bytes, pageIndex, { kind: 'ellipse', rect }, opts);
}

/** Arrow from `from` to `to`; the head is at `to`. */
export async function addArrow(bytes: Uint8Array, pageIndex: number, from: Point, to: Point, opts: AnnotationOptions = {}): Promise<Uint8Array> {
  return addAnnotation(bytes, pageIndex, { kind: 'arrow', from, to }, opts);
}

export async function addLine(bytes: Uint8Array, pageIndex: number, from: Point, to: Point, opts: AnnotationOptions = {}): Promise<Uint8Array> {
  return addAnnotation(bytes, pageIndex, { kind: 'line', from, to }, opts);
}

/** Freehand pen: one or more strokes, each a list of visual points. */
export async function addInk(bytes: Uint8Array, pageIndex: number, paths: readonly (readonly Point[])[], opts: AnnotationOptions = {}): Promise<Uint8Array> {
  return addAnnotation(bytes, pageIndex, { kind: 'ink', paths: paths.map((p) => [...p]) }, opts);
}

/** Generic form of the add* functions. */
export async function addAnnotation(
  bytes: Uint8Array,
  pageIndex: number,
  geometry: AnnotationGeometry,
  opts: AnnotationOptions = {},
): Promise<Uint8Array> {
  validateGeometry(geometry);
  const style = resolveStyle(geometry.kind, opts);
  const doc = await loadDoc(bytes);
  const page = getPage(doc, pageIndex);
  const ctx = doc.context;
  const now = PDFString.fromDate(new Date());
  const dict = ctx.obj({ Type: 'Annot' });
  dict.set(PDFName.of('NM'), PDFHexString.fromText(opts.id ?? newId()));
  const author = opts.author ?? DEFAULT_AUTHOR;
  if (author) dict.set(PDFName.of('T'), PDFHexString.fromText(author));
  if (opts.contents) dict.set(PDFName.of('Contents'), PDFHexString.fromText(opts.contents));
  dict.set(PDFName.of('CreationDate'), now);
  dict.set(PDFName.of('F'), PDFNumber.of(FLAG_PRINT));
  dict.set(PDFName.of('P'), page.ref);
  writeAnnotation(doc, page, dict, geometry, style);
  page.node.addAnnot(ctx.register(dict));
  return saveDoc(doc);
}

/** Markup annotations of a page (ours and foreign; popups, widgets and links are skipped), in /Annots order. */
export async function listAnnotations(bytes: Uint8Array, pageIndex: number): Promise<AnnotationInfo[]> {
  const doc = await loadDoc(bytes);
  const page = getPage(doc, pageIndex);
  const geom = getGeometry(page);
  return entries(doc, page).map((e) => describe(doc, e, geom));
}

/** Removes an annotation (and its popup). Unknown id → RangeError. */
export async function deleteAnnotation(bytes: Uint8Array, pageIndex: number, id: string): Promise<Uint8Array> {
  const doc = await loadDoc(bytes);
  const page = getPage(doc, pageIndex);
  const entry = findEntry(doc, page, id);
  const annots = doc.context.lookup(page.node.get(PDFName.of('Annots')));
  if (!(annots instanceof PDFArray)) throw new Error('pdf-edit: /Annots missing');
  const popup = entry.dict.get(PDFName.of('Popup'));
  for (let i = annots.size() - 1; i >= 0; i--) {
    const item = annots.get(i);
    if (i === entry.index || (popup instanceof PDFRef && item === popup)) annots.remove(i);
  }
  pruneUnreachable(doc);
  return saveDoc(doc);
}

/** Moves/resizes/restyles an annotation and regenerates its appearance. Only editable kinds (`kind !== null`). */
export async function updateAnnotation(bytes: Uint8Array, pageIndex: number, id: string, patch: AnnotationPatch): Promise<Uint8Array> {
  const doc = await loadDoc(bytes);
  const page = getPage(doc, pageIndex);
  const geom = getGeometry(page);
  const entry = findEntry(doc, page, id);
  const info = describe(doc, entry, geom);
  if (!info.kind || !info.geometry) throw new Error(`pdf-edit: annotation ${id} (${info.subtype}) cannot be edited`);

  let geometry = info.geometry;
  if (patch.geometry) {
    const same = patch.geometry.kind === geometry.kind || (isLineKind(patch.geometry.kind) && isLineKind(geometry.kind));
    if (!same) throw new Error(`pdf-edit: cannot change a ${geometry.kind} into a ${patch.geometry.kind}`);
    geometry = patch.geometry;
  }
  if (patch.bounds) geometry = mapGeometry(geometry, geometryBounds(geometry), normalizeRect(patch.bounds));
  validateGeometry(geometry);

  const merged: AnnotationStyle = { ...info.style, ...patch.style };
  // Line vs arrow follows the arrowHead the caller passes for an arrow; kind stays as is.
  const style = resolveStyle(geometry.kind, merged);
  writeAnnotation(doc, page, entry.dict, geometry, style);
  if (patch.contents !== undefined) {
    if (patch.contents) entry.dict.set(PDFName.of('Contents'), PDFHexString.fromText(patch.contents));
    else entry.dict.delete(PDFName.of('Contents'));
  }
  pruneUnreachable(doc);
  return saveDoc(doc);
}

// ---- Writing ------------------------------------------------------------------

interface Style {
  color: RGB;
  width: number;
  opacity: number;
  fill: RGB | null;
  fillOpacity: number;
  arrowHead: ArrowHead;
}

function resolveStyle(kind: AnnotationKind, s: AnnotationStyle): Style {
  const highlight = kind === 'highlight';
  const width = highlight ? 0 : (s.width ?? 2);
  if (!highlight && !(Number.isFinite(width) && width > 0 && width <= 200)) throw new RangeError('pdf-edit: stroke width must be within (0, 200]');
  const opacity = s.opacity ?? (highlight ? 0.5 : 1);
  const fillOpacity = s.fillOpacity ?? 0.25;
  for (const v of [opacity, fillOpacity]) {
    if (!(Number.isFinite(v) && v >= 0 && v <= 1)) throw new RangeError('pdf-edit: opacity must be between 0 and 1');
  }
  const canFill = kind === 'rectangle' || kind === 'ellipse';
  return {
    color: parseHex(s.color ?? (highlight ? HIGHLIGHT_DEFAULT : STROKE_DEFAULT)),
    width,
    opacity,
    fill: canFill && s.fill ? parseHex(s.fill) : null,
    fillOpacity,
    arrowHead: s.arrowHead === 'closed' ? 'closed' : 'open',
  };
}

const SUBTYPE: Record<AnnotationKind, string> = {
  highlight: 'Highlight',
  rectangle: 'Square',
  ellipse: 'Circle',
  line: 'Line',
  arrow: 'Line',
  ink: 'Ink',
};

/** Keys this module owns on the annotation dict; rewritten on every write. */
const OWNED_KEYS = ['Subtype', 'Rect', 'C', 'IC', 'CA', 'BS', 'Border', 'RD', 'QuadPoints', 'L', 'LE', 'InkList', 'AP', 'AS', 'M', ANV_KEY];

function toUserGeometry(g: AnnotationGeometry, geom: PageGeometry, s: Style, keepEndings?: [LineEnding, LineEnding]): UserGeometry {
  const u = (p: Point): Point => visualToUser(p, geom);
  switch (g.kind) {
    case 'highlight':
      return { kind: 'highlight', quads: g.quads.map((q) => q.map(u)) };
    case 'rectangle':
    case 'ellipse':
      return { kind: g.kind, rect: visualRectToUserRect(g.rect, geom) };
    case 'line':
    case 'arrow': {
      const head: LineEnding = s.arrowHead === 'closed' ? 'ClosedArrow' : 'OpenArrow';
      // A double-headed arrow stays double-headed; a start-only head was read with from/to swapped.
      const both = !!keepEndings && keepEndings[0] !== 'None' && keepEndings[1] !== 'None';
      const [startHead, endHead]: [LineEnding, LineEnding] = g.kind === 'arrow' ? [both ? head : 'None', head] : ['None', 'None'];
      return { kind: 'line', from: u(g.from), to: u(g.to), startHead, endHead };
    }
    case 'ink':
      return { kind: 'ink', paths: g.paths.map((p) => p.map(u)) };
  }
}

function writeAnnotation(doc: PDFDocument, page: PDFPage, dict: PDFDict, g: AnnotationGeometry, s: Style): void {
  const ctx = doc.context;
  const geom = getGeometry(page);
  const prevEndings = isLineKind(g.kind) ? readEndings(doc, dict) : undefined;
  const ug = toUserGeometry(g, geom, s, prevEndings);
  const rect = annotationRect(ug, s.width);
  const ap: ApStyle = { color: s.color, width: s.width, opacity: s.opacity, fill: s.fill, fillOpacity: s.fillOpacity };
  const apRef = buildAppearance(ctx, ug, ap, rect);

  for (const key of OWNED_KEYS) dict.delete(PDFName.of(key));
  dict.set(PDFName.of('Subtype'), PDFName.of(SUBTYPE[g.kind]));
  dict.set(PDFName.of('Rect'), ctx.obj([rect.x, rect.y, rect.x + rect.width, rect.y + rect.height].map(round)));
  dict.set(PDFName.of('C'), ctx.obj([s.color.r, s.color.g, s.color.b].map(round)));
  dict.set(PDFName.of('M'), PDFString.fromDate(new Date()));
  dict.set(PDFName.of('AP'), ctx.obj({ N: apRef }));
  const anv: Record<string, number> = { Opacity: round(s.opacity) };
  if (ug.kind !== 'highlight') {
    dict.set(PDFName.of('BS'), ctx.obj({ Type: 'Border', W: round(s.width), S: 'S' }));
  }
  if (s.fill) {
    dict.set(PDFName.of('IC'), ctx.obj([s.fill.r, s.fill.g, s.fill.b].map(round)));
    anv['FillOpacity'] = round(s.fillOpacity);
  }
  switch (ug.kind) {
    case 'highlight':
      dict.set(PDFName.of('QuadPoints'), ctx.obj(ug.quads.flat().flatMap((p) => [round(p.x), round(p.y)])));
      break;
    case 'rectangle':
    case 'ellipse': {
      const d = round(s.width / 2);
      dict.set(PDFName.of('RD'), ctx.obj([d, d, d, d]));
      break;
    }
    case 'line':
      dict.set(PDFName.of('L'), ctx.obj([ug.from.x, ug.from.y, ug.to.x, ug.to.y].map(round)));
      dict.set(PDFName.of('LE'), ctx.obj([ug.startHead, ug.endHead]));
      if (ug.startHead === 'ClosedArrow' || ug.endHead === 'ClosedArrow') {
        // Closed heads are filled with the interior colour in other viewers' regenerated appearances.
        dict.set(PDFName.of('IC'), ctx.obj([s.color.r, s.color.g, s.color.b].map(round)));
      }
      break;
    case 'ink':
      dict.set(PDFName.of('InkList'), ctx.obj(ug.paths.map((p) => p.flatMap((q) => [round(q.x), round(q.y)]))));
      break;
  }
  dict.set(PDFName.of(ANV_KEY), ctx.obj(anv));
}

// ---- Reading ------------------------------------------------------------------

interface Entry {
  /** Position in /Annots. */
  index: number;
  ref: PDFRef | null;
  dict: PDFDict;
  subtype: string;
  nm: string | null;
}

function entries(doc: PDFDocument, page: PDFPage): Entry[] {
  const ctx = doc.context;
  const annots = ctx.lookup(page.node.get(PDFName.of('Annots')));
  if (!(annots instanceof PDFArray)) return [];
  const out: Entry[] = [];
  for (let i = 0; i < annots.size(); i++) {
    const raw = annots.get(i);
    const dict = ctx.lookup(raw);
    if (!(dict instanceof PDFDict)) continue;
    const st = dict.get(PDFName.of('Subtype'));
    const subtype = st instanceof PDFName ? st.decodeText() : '';
    if (SKIP_SUBTYPES.has(subtype)) continue;
    out.push({ index: i, ref: raw instanceof PDFRef ? raw : null, dict, subtype, nm: text(ctx.lookup(dict.get(PDFName.of('NM')))) ?? null });
  }
  // An /NM that is not unique on the page cannot be an id.
  const counts = new Map<string, number>();
  for (const e of out) if (e.nm) counts.set(e.nm, (counts.get(e.nm) ?? 0) + 1);
  for (const e of out) if (e.nm && (counts.get(e.nm) ?? 0) > 1) e.nm = null;
  return out;
}

function entryId(e: Entry): string {
  if (e.nm) return e.nm;
  if (e.ref) return `ref:${e.ref.objectNumber}-${e.ref.generationNumber}`;
  return `idx:${e.index}`;
}

function findEntry(doc: PDFDocument, page: PDFPage, id: string): Entry {
  const e = entries(doc, page).find((x) => entryId(x) === id);
  if (!e) throw new RangeError(`pdf-edit: annotation ${id} not found on this page`);
  return e;
}

function describe(doc: PDFDocument, e: Entry, geom: PageGeometry): AnnotationInfo {
  const ctx = doc.context;
  const d = e.dict;
  const get = (k: string): PDFObject | undefined => ctx.lookup(d.get(PDFName.of(k)));
  const anv = get(ANV_KEY);
  const anvNum = (k: string): number | undefined => (anv instanceof PDFDict ? num(ctx.lookup(anv.get(PDFName.of(k)))) : undefined);

  const userRect = rectOf(nums(get('Rect'))) ?? { x: 0, y: 0, width: 0, height: 0 };
  const rect = userRectToVisualRect(userRect, geom);
  const width = borderWidth(doc, d);
  const endings = readEndings(doc, d);
  const kind = kindOf(e.subtype, endings);
  const color = colorOf(nums(get('C')));
  const fillArr = nums(get('IC'));
  const opacity = anvNum('Opacity') ?? num(get('CA')) ?? 1;
  const closed = endings.includes('ClosedArrow');

  const style: ResolvedAnnotationStyle = {
    color: color ? toHex(color) : kind === 'highlight' ? HIGHLIGHT_DEFAULT : '#000000',
    width: kind === 'highlight' ? 0 : width,
    opacity,
    fill: (kind === 'rectangle' || kind === 'ellipse') && fillArr ? (colorOf(fillArr) ? toHex(colorOf(fillArr)!) : null) : null,
    fillOpacity: 0.25,
    arrowHead: closed ? 'closed' : 'open',
  };
  // A foreign fill without our private opacity is opaque.
  style.fillOpacity = anvNum('FillOpacity') ?? (style.fill ? 1 : 0.25);

  const geometry = kind ? readGeometry(doc, d, kind, userRect, width, geom) : null;
  const info: AnnotationInfo = {
    id: entryId(e),
    subtype: e.subtype,
    kind: geometry ? kind : null,
    ours: anv instanceof PDFDict,
    rect,
    bounds: geometry ? geometryBounds(geometry) : rect,
    geometry,
    style,
  };
  if (e.ref) info.ref = `${e.ref.objectNumber}R${e.ref.generationNumber ? e.ref.generationNumber : ''}`;
  const author = text(get('T'));
  const contents = text(get('Contents'));
  const modified = text(get('M'));
  if (author) info.author = author;
  if (contents) info.contents = contents;
  if (modified) info.modified = modified;
  return info;
}

function kindOf(subtype: string, endings: [LineEnding, LineEnding]): AnnotationKind | null {
  switch (subtype) {
    case 'Highlight':
      return 'highlight';
    case 'Square':
      return 'rectangle';
    case 'Circle':
      return 'ellipse';
    case 'Line':
      return endings[1] !== 'None' || endings[0] !== 'None' ? 'arrow' : 'line';
    case 'Ink':
      return 'ink';
    default:
      return null;
  }
}

function readGeometry(
  doc: PDFDocument,
  d: PDFDict,
  kind: AnnotationKind,
  userRect: Rect,
  width: number,
  geom: PageGeometry,
): AnnotationGeometry | null {
  const ctx = doc.context;
  const v = (p: Point): Point => userToVisual(p, geom);
  switch (kind) {
    case 'highlight': {
      const q = nums(ctx.lookup(d.get(PDFName.of('QuadPoints'))));
      if (!q || q.length < 8 || q.length % 8 !== 0) return null;
      const quads: Quad[] = [];
      for (let i = 0; i < q.length; i += 8) {
        const p = (k: number): Point => v({ x: q[i + 2 * k]!, y: q[i + 2 * k + 1]! });
        quads.push([p(0), p(1), p(2), p(3)]);
      }
      return { kind, quads };
    }
    case 'rectangle':
    case 'ellipse': {
      // /RD gives the inset of the drawn shape; without it the border sits inside /Rect.
      const rd = nums(ctx.lookup(d.get(PDFName.of('RD'))));
      const [l, b, r, t] = rd && rd.length === 4 ? (rd as [number, number, number, number]) : [width / 2, width / 2, width / 2, width / 2];
      const inner = { x: userRect.x + l, y: userRect.y + b, width: userRect.width - l - r, height: userRect.height - b - t };
      if (!(inner.width > 0 && inner.height > 0)) return null;
      return { kind, rect: userRectToVisualRect(inner, geom) };
    }
    case 'line':
    case 'arrow': {
      const l = nums(ctx.lookup(d.get(PDFName.of('L'))));
      if (!l || l.length !== 4) return null;
      const from = v({ x: l[0]!, y: l[1]! });
      const to = v({ x: l[2]!, y: l[3]! });
      // An arrow whose only head is at the start is shown with the head at `to`.
      const endings = readEndings(doc, d);
      if (kind === 'arrow' && endings[1] === 'None') return { kind, from: to, to: from };
      return { kind, from, to };
    }
    case 'ink': {
      const list = ctx.lookup(d.get(PDFName.of('InkList')));
      if (!(list instanceof PDFArray)) return null;
      const paths: Point[][] = [];
      for (let i = 0; i < list.size(); i++) {
        const a = nums(ctx.lookup(list.get(i)));
        if (!a || a.length < 2) continue;
        const path: Point[] = [];
        for (let k = 0; k + 1 < a.length; k += 2) path.push(v({ x: a[k]!, y: a[k + 1]! }));
        paths.push(path);
      }
      return paths.length > 0 ? { kind, paths } : null;
    }
  }
}

function readEndings(doc: PDFDocument, d: PDFDict): [LineEnding, LineEnding] {
  const le = doc.context.lookup(d.get(PDFName.of('LE')));
  const one = (o: PDFObject | undefined): LineEnding => {
    const s = o instanceof PDFName ? o.decodeText() : 'None';
    return s === 'OpenArrow' || s === 'ClosedArrow' ? s : 'None';
  };
  if (!(le instanceof PDFArray) || le.size() < 2) return ['None', 'None'];
  return [one(doc.context.lookup(le.get(0))), one(doc.context.lookup(le.get(1)))];
}

function borderWidth(doc: PDFDocument, d: PDFDict): number {
  const ctx = doc.context;
  const bs = ctx.lookup(d.get(PDFName.of('BS')));
  if (bs instanceof PDFDict) {
    const w = num(ctx.lookup(bs.get(PDFName.of('W'))));
    if (w !== undefined) return w;
  }
  const border = nums(ctx.lookup(d.get(PDFName.of('Border'))));
  if (border && border.length >= 3) return border[2]!;
  return 1;
}

// ---- Geometry helpers ---------------------------------------------------------------

function isLineKind(k: AnnotationKind): boolean {
  return k === 'line' || k === 'arrow';
}

function isQuad(x: Rect | Quad): x is Quad {
  return Array.isArray(x);
}

function rectToQuad(r: Rect): Quad {
  const n = normalizeRect(r);
  return [
    { x: n.x, y: n.y },
    { x: n.x + n.width, y: n.y },
    { x: n.x, y: n.y + n.height },
    { x: n.x + n.width, y: n.y + n.height },
  ];
}

function geometryPointsVisual(g: AnnotationGeometry): Point[] {
  switch (g.kind) {
    case 'highlight':
      return g.quads.flat();
    case 'rectangle':
    case 'ellipse': {
      const r = normalizeRect(g.rect);
      return [
        { x: r.x, y: r.y },
        { x: r.x + r.width, y: r.y + r.height },
      ];
    }
    case 'line':
    case 'arrow':
      return [g.from, g.to];
    case 'ink':
      return g.paths.flat();
  }
}

/** Visual bounding box of the geometry. */
export function geometryBounds(g: AnnotationGeometry): Rect {
  const pts = geometryPointsVisual(g);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Maps a geometry from one visual box onto another (move + scale; a zero-size axis only moves). */
export function mapGeometry(g: AnnotationGeometry, from: Rect, to: Rect): AnnotationGeometry {
  const sx = from.width > 0 ? to.width / from.width : 1;
  const sy = from.height > 0 ? to.height / from.height : 1;
  const m = (p: Point): Point => ({ x: to.x + (p.x - from.x) * sx, y: to.y + (p.y - from.y) * sy });
  switch (g.kind) {
    case 'highlight':
      return { kind: g.kind, quads: g.quads.map((q) => q.map(m) as Quad) };
    case 'rectangle':
    case 'ellipse': {
      const r = normalizeRect(g.rect);
      const a = m({ x: r.x, y: r.y });
      const b = m({ x: r.x + r.width, y: r.y + r.height });
      return { kind: g.kind, rect: normalizeRect({ x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y }) };
    }
    case 'line':
    case 'arrow':
      return { kind: g.kind, from: m(g.from), to: m(g.to) };
    case 'ink':
      return { kind: g.kind, paths: g.paths.map((p) => p.map(m)) };
  }
}

function finitePoint(p: Point): boolean {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
}

function validateGeometry(g: AnnotationGeometry): void {
  const bad = (msg: string): never => {
    throw new RangeError(`pdf-edit: ${msg}`);
  };
  switch (g.kind) {
    case 'highlight':
      if (!Array.isArray(g.quads) || g.quads.length === 0) bad('highlight needs at least one rect or quad');
      for (const q of g.quads) if (!Array.isArray(q) || q.length !== 4 || !q.every(finitePoint)) bad('invalid highlight quad');
      break;
    case 'rectangle':
    case 'ellipse': {
      const r = g.rect;
      if (![r.x, r.y, r.width, r.height].every(Number.isFinite) || r.width === 0 || r.height === 0) bad(`${g.kind} needs a finite rect with non-zero size`);
      break;
    }
    case 'line':
    case 'arrow':
      if (!finitePoint(g.from) || !finitePoint(g.to)) bad(`${g.kind} needs finite points`);
      if (g.from.x === g.to.x && g.from.y === g.to.y) bad(`${g.kind} needs two different points`);
      break;
    case 'ink':
      if (!Array.isArray(g.paths) || g.paths.length === 0) bad('ink needs at least one stroke');
      for (const p of g.paths) if (!Array.isArray(p) || p.length === 0 || !p.every(finitePoint)) bad('invalid ink stroke');
      break;
    default:
      bad('unknown annotation kind');
  }
}

// ---- Small value helpers ---------------------------------------------------------------

function round(x: number): number {
  const r = Math.round(x * 1e4) / 1e4;
  return Object.is(r, -0) ? 0 : r;
}

function num(o: PDFObject | undefined): number | undefined {
  return o instanceof PDFNumber ? o.asNumber() : undefined;
}

function nums(o: PDFObject | undefined): number[] | null {
  if (!(o instanceof PDFArray)) return null;
  const out: number[] = [];
  for (let i = 0; i < o.size(); i++) {
    const v = o.get(i);
    if (!(v instanceof PDFNumber)) return null;
    out.push(v.asNumber());
  }
  return out;
}

function rectOf(a: number[] | null): Rect | null {
  if (!a || a.length !== 4) return null;
  return normalizeRect({ x: a[0]!, y: a[1]!, width: a[2]! - a[0]!, height: a[3]! - a[1]! });
}

function text(o: PDFObject | undefined): string | undefined {
  if (o instanceof PDFString || o instanceof PDFHexString) return o.decodeText();
  return undefined;
}

/** /C or /IC array (gray, RGB or CMYK) → RGB; null for an empty array (transparent). */
function colorOf(a: number[] | null): RGB | null {
  if (!a) return null;
  const c = (x: number) => Math.min(1, Math.max(0, x));
  if (a.length === 1) return { r: c(a[0]!), g: c(a[0]!), b: c(a[0]!) };
  if (a.length === 3) return { r: c(a[0]!), g: c(a[1]!), b: c(a[2]!) };
  if (a.length === 4) {
    const k = c(a[3]!);
    return { r: (1 - c(a[0]!)) * (1 - k), g: (1 - c(a[1]!)) * (1 - k), b: (1 - c(a[2]!)) * (1 - k) };
  }
  return null;
}

function toHex(c: RGB): string {
  const h = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

function parseHex(color: string): RGB {
  let hex = String(color).trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(hex)) hex = hex.replace(/./g, (ch) => ch + ch);
  if (!/^[0-9a-f]{6}$/i.test(hex)) throw new RangeError(`pdf-edit: invalid color "${color}"`);
  const v = parseInt(hex, 16);
  return { r: ((v >> 16) & 255) / 255, g: ((v >> 8) & 255) / 255, b: (v & 255) / 255 };
}

function newId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return `anv-${c.randomUUID()}`;
  let s = '';
  for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
  return `anv-${s}`;
}
