/**
 * Appearance streams (/AP /N) for markup annotations (pure, pdf-lib only).
 *
 * Every appearance is built in the page's DEFAULT USER SPACE: /BBox equals the
 * annotation /Rect and /Matrix is the identity, so a viewer (and the print
 * composer, which maps BBox→Rect) draws it 1:1 at the right spot on rotated
 * and cropped pages alike. Callers convert visual geometry to user space first.
 *
 * Opacity is baked into the appearance via ExtGState (/CA, /ca), not written as
 * the annotation's /CA: pdf.js ignores /CA when an appearance exists while
 * Acrobat multiplies it in, so baking it is the only way all viewers agree.
 */
import type { PDFContext, PDFRef } from 'pdf-lib';
import type { Point, Rect } from './coords';

export interface RGB {
  /** 0..1 */
  r: number;
  g: number;
  b: number;
}

export type LineEnding = 'None' | 'OpenArrow' | 'ClosedArrow';

/** Geometry in default user space (y up). */
export type UserGeometry =
  | { kind: 'highlight'; quads: Point[][] }
  | { kind: 'rectangle' | 'ellipse'; rect: Rect }
  | { kind: 'line'; from: Point; to: Point; startHead: LineEnding; endHead: LineEnding }
  | { kind: 'ink'; paths: Point[][] };

export interface ApStyle {
  color: RGB;
  width: number;
  opacity: number;
  fill: RGB | null;
  fillOpacity: number;
}

/** Arrowhead half-angle and length for a stroke width. */
const HEAD_ANGLE = Math.PI / 6;
export function arrowHeadLength(width: number, lineLength: number): number {
  return Math.min(Math.max(6, 4 * width), lineLength);
}

/** Bezier constant for a quarter circle. */
const KAPPA = 0.5522847498;

function n(x: number): string {
  const s = Number(x.toFixed(4)).toString();
  return s === '-0' ? '0' : s;
}
function pt(p: Point): string {
  return `${n(p.x)} ${n(p.y)}`;
}
function rgbOp(c: RGB, op: 'rg' | 'RG'): string {
  return `${n(c.r)} ${n(c.g)} ${n(c.b)} ${op}`;
}

/** Arrowhead wing points (user space) for a head at `tip` coming from `from`. */
export function arrowWings(from: Point, tip: Point, width: number): { left: Point; right: Point; base: Point } {
  const dx = tip.x - from.x;
  const dy = tip.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const h = arrowHeadLength(width, len);
  const wing = (a: number): Point => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    // Rotate the backwards direction by ±a.
    const bx = -ux * c + uy * s;
    const by = -ux * s - uy * c;
    return { x: tip.x + h * bx, y: tip.y + h * by };
  };
  const base = { x: tip.x - ux * h * Math.cos(HEAD_ANGLE), y: tip.y - uy * h * Math.cos(HEAD_ANGLE) };
  return { left: wing(HEAD_ANGLE), right: wing(-HEAD_ANGLE), base };
}

/** All points the appearance touches (before padding by half the stroke width). */
export function geometryPoints(g: UserGeometry, width: number): Point[] {
  switch (g.kind) {
    case 'highlight':
      return g.quads.flat();
    case 'rectangle':
    case 'ellipse':
      return [
        { x: g.rect.x, y: g.rect.y },
        { x: g.rect.x + g.rect.width, y: g.rect.y + g.rect.height },
      ];
    case 'line': {
      const pts = [g.from, g.to];
      if (g.endHead !== 'None') {
        const w = arrowWings(g.from, g.to, width);
        pts.push(w.left, w.right);
      }
      if (g.startHead !== 'None') {
        const w = arrowWings(g.to, g.from, width);
        pts.push(w.left, w.right);
      }
      return pts;
    }
    case 'ink':
      return g.paths.flat();
  }
}

/** Annotation /Rect (user space): geometry bounds padded by half the stroke width (none for highlights). */
export function annotationRect(g: UserGeometry, width: number): Rect {
  const pts = geometryPoints(g, width);
  // Shapes: exactly half the stroke (matches /RD). Lines and ink: a full stroke width, so even a
  // horizontal line's /Rect is at least 2 widths tall (pdf.js otherwise warns and drops /BS /W).
  const pad = g.kind === 'highlight' ? 0 : g.kind === 'line' || g.kind === 'ink' ? width : width / 2;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x1 = Math.min(...xs) - pad;
  const y1 = Math.min(...ys) - pad;
  // Keep a non-empty rect so viewers do not drop it (e.g. a highlight quad of zero height).
  const x2 = Math.max(Math.max(...xs) + pad, x1 + 0.01);
  const y2 = Math.max(Math.max(...ys) + pad, y1 + 0.01);
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

function ellipsePath(r: Rect): string {
  const cx = r.x + r.width / 2;
  const cy = r.y + r.height / 2;
  const rx = r.width / 2;
  const ry = r.height / 2;
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return [
    `${n(cx + rx)} ${n(cy)} m`,
    `${n(cx + rx)} ${n(cy + ky)} ${n(cx + kx)} ${n(cy + ry)} ${n(cx)} ${n(cy + ry)} c`,
    `${n(cx - kx)} ${n(cy + ry)} ${n(cx - rx)} ${n(cy + ky)} ${n(cx - rx)} ${n(cy)} c`,
    `${n(cx - rx)} ${n(cy - ky)} ${n(cx - kx)} ${n(cy - ry)} ${n(cx)} ${n(cy - ry)} c`,
    `${n(cx + kx)} ${n(cy - ry)} ${n(cx + rx)} ${n(cy - ky)} ${n(cx + rx)} ${n(cy)} c`,
    'h',
  ].join('\n');
}

/** Content stream operators for the geometry. Resources: /GS (stroke + heads), /GF (fill). */
export function appearanceContent(g: UserGeometry, s: ApStyle): string {
  const out: string[] = [];
  const w = n(s.width);
  switch (g.kind) {
    case 'highlight': {
      out.push('q /GS gs', rgbOp(s.color, 'rg'));
      for (const q of g.quads) {
        const [a, b, c, d] = q as [Point, Point, Point, Point];
        // QuadPoints order is TL, TR, BL, BR ("Z"); the polygon goes TL TR BR BL.
        out.push(`${pt(a)} m ${pt(b)} l ${pt(d)} l ${pt(c)} l h`);
      }
      out.push('f Q');
      break;
    }
    case 'rectangle':
    case 'ellipse': {
      const path = g.kind === 'rectangle' ? `${n(g.rect.x)} ${n(g.rect.y)} ${n(g.rect.width)} ${n(g.rect.height)} re` : ellipsePath(g.rect);
      if (s.fill) out.push('q /GF gs', rgbOp(s.fill, 'rg'), path, 'f Q');
      out.push('q /GS gs', rgbOp(s.color, 'RG'), `${w} w`, path, 'S Q');
      break;
    }
    case 'line': {
      let from = g.from;
      let to = g.to;
      const heads: string[] = [];
      const head = (tail: Point, tip: Point, kind: LineEnding): Point => {
        if (kind === 'None') return tip;
        const wg = arrowWings(tail, tip, s.width);
        if (kind === 'OpenArrow') {
          heads.push(`${pt(wg.left)} m ${pt(tip)} l ${pt(wg.right)} l S`);
          return tip;
        }
        heads.push(`${pt(wg.left)} m ${pt(tip)} l ${pt(wg.right)} l h B`);
        return wg.base; // the shaft stops at the head's base so it does not poke through the tip
      };
      const newTo = head(g.from, g.to, g.endHead);
      const newFrom = head(g.to, g.from, g.startHead);
      from = newFrom;
      to = newTo;
      out.push('q /GS gs 1 J 1 j', rgbOp(s.color, 'RG'), rgbOp(s.color, 'rg'), `${w} w`, `${pt(from)} m ${pt(to)} l S`, ...heads, 'Q');
      break;
    }
    case 'ink': {
      out.push('q /GS gs 1 J 1 j', rgbOp(s.color, 'RG'), `${w} w`);
      for (const path of g.paths) {
        const [first, ...rest] = path as [Point, ...Point[]];
        out.push(`${pt(first)} m ${(rest.length > 0 ? rest : [first]).map((p) => `${pt(p)} l`).join(' ')} S`);
      }
      out.push('Q');
      break;
    }
  }
  return out.join('\n');
}

/** Registers a Form XObject appearance whose /BBox is `rect` (user space) and returns its ref. */
export function buildAppearance(ctx: PDFContext, g: UserGeometry, s: ApStyle, rect: Rect): PDFRef {
  const multiply = g.kind === 'highlight';
  const stream = ctx.flateStream(appearanceContent(g, s), {
    Type: 'XObject',
    Subtype: 'Form',
    FormType: 1,
    BBox: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height],
    Matrix: [1, 0, 0, 1, 0, 0],
    Resources: {
      ExtGState: {
        GS: { Type: 'ExtGState', CA: s.opacity, ca: s.opacity, BM: multiply ? 'Multiply' : 'Normal' },
        GF: { Type: 'ExtGState', CA: s.opacity, ca: s.opacity * s.fillOpacity, BM: 'Normal' },
      },
    },
  });
  return ctx.register(stream);
}
