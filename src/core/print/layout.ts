/**
 * Print layout math (pure): paper sizes, where a page lands on a sheet, and
 * the matrix that maps page user space onto the sheet.
 *
 * Units are PDF points (1/72 in). Sheets are produced at the exact paper size,
 * so a sheet prints 1:1 on the paper and "actual size" is physically exact
 * (an A4 page at 100 % prints at 210 x 297 mm).
 */
import { type Matrix, type PageGeometry, type Size, userToVisual } from '../pdf-edit/coords';

export const MM_TO_PT = 72 / 25.4;

/** Paper sizes offered in the print dialog (portrait, points). */
export const PAPER_SIZES = {
  A3: { width: 297 * MM_TO_PT, height: 420 * MM_TO_PT },
  A4: { width: 210 * MM_TO_PT, height: 297 * MM_TO_PT },
  A5: { width: 148 * MM_TO_PT, height: 210 * MM_TO_PT },
  Letter: { width: 612, height: 792 },
  Legal: { width: 612, height: 1008 },
  Tabloid: { width: 792, height: 1224 },
} as const satisfies Record<string, Size>;

export type PaperName = keyof typeof PAPER_SIZES;
export const PAPER_NAMES = Object.keys(PAPER_SIZES) as PaperName[];

export function isPaperName(v: unknown): v is PaperName {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(PAPER_SIZES, v);
}

/**
 * - fit: scale every page up or down to fill the sheet (aspect kept, centered).
 * - shrink: like fit, but pages smaller than the sheet stay at 100 %.
 * - actual: 100 %, centered; oversized pages are clipped at the sheet edge.
 * - custom: `customScale` percent, centered.
 */
export type PrintScaleMode = 'fit' | 'shrink' | 'actual' | 'custom';

/** auto: landscape sheet for landscape pages (after /Rotate), portrait otherwise. */
export type PrintOrientation = 'auto' | 'portrait' | 'landscape';

export interface LayoutOptions {
  scaleMode: PrintScaleMode;
  /** Percent, used when scaleMode is 'custom'. */
  customScale?: number;
  orientation: PrintOrientation;
}

export const MIN_CUSTOM_SCALE = 10;
export const MAX_CUSTOM_SCALE = 400;

export interface SheetPlan {
  /** Sheet (= paper in its orientation) size in points. */
  width: number;
  height: number;
  landscape: boolean;
  /** Scale applied to the visible page. */
  scale: number;
  /** Top-left corner of the placed page on the sheet, y measured downward from the sheet top. */
  x: number;
  y: number;
  /** True when part of the page falls outside the sheet. */
  clipped: boolean;
}

/** Plans one sheet for a page whose visible size (after CropBox and /Rotate) is `page`. */
export function planSheet(page: Size, paper: Size, opts: LayoutOptions): SheetPlan {
  if (!(page.width > 0 && page.height > 0)) throw new RangeError('print: page size must be positive');
  if (!(paper.width > 0 && paper.height > 0)) throw new RangeError('print: paper size must be positive');
  const short = Math.min(paper.width, paper.height);
  const long = Math.max(paper.width, paper.height);
  const landscape =
    opts.orientation === 'landscape' || (opts.orientation === 'auto' && page.width > page.height);
  const width = landscape ? long : short;
  const height = landscape ? short : long;

  const fit = Math.min(width / page.width, height / page.height);
  let scale: number;
  switch (opts.scaleMode) {
    case 'fit':
      scale = fit;
      break;
    case 'shrink':
      scale = Math.min(1, fit);
      break;
    case 'actual':
      scale = 1;
      break;
    case 'custom': {
      const pct = Number(opts.customScale);
      scale = (Number.isFinite(pct) ? Math.min(MAX_CUSTOM_SCALE, Math.max(MIN_CUSTOM_SCALE, pct)) : 100) / 100;
      break;
    }
  }
  const w = page.width * scale;
  const h = page.height * scale;
  // Tolerance for rounded paper sizes (595.28 vs 595.2756 pt for A4): 0.5 pt is about 0.2 mm.
  const eps = 0.5;
  return {
    width,
    height,
    landscape,
    scale,
    x: (width - w) / 2,
    y: (height - h) / 2,
    clipped: w > width + eps || h > height + eps,
  };
}

/**
 * Matrix (PDF `cm`) mapping the page's user space onto the sheet so that the
 * visible page (CropBox, /Rotate applied) appears upright at the planned spot.
 */
export function placementMatrix(geom: PageGeometry, plan: SheetPlan): Matrix {
  const f = (x: number, y: number) => {
    const v = userToVisual({ x, y }, geom);
    return { x: plan.x + plan.scale * v.x, y: plan.height - (plan.y + plan.scale * v.y) };
  };
  const o = f(0, 0);
  const px = f(1, 0);
  const py = f(0, 1);
  return [px.x - o.x, px.y - o.y, py.x - o.x, py.y - o.y, o.x, o.y];
}

/** Paper size in microns (Electron `pageSize` object form). */
export function paperMicrons(size: Size): { width: number; height: number } {
  return { width: Math.round((size.width / MM_TO_PT) * 1000), height: Math.round((size.height / MM_TO_PT) * 1000) };
}
