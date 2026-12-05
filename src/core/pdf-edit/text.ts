/**
 * Text placement in visual coordinates (text always reads upright to the viewer).
 *
 * FONT NOTE: PDF standard fonts (Helvetica) only cover WinAnsi (Latin-1-ish);
 * they CANNOT draw Cyrillic or Turkish ğ/ş/ı/İ/Ğ/Ş. The app must ship a
 * TTF/OTF with those glyphs (e.g. Noto Sans, SIL OFL) and pass its bytes as
 * `font`. It is embedded (subset by default) via @pdf-lib/fontkit.
 */
import * as fontkitModule from '@pdf-lib/fontkit';
import {
  type PDFDocument,
  type PDFFont,
  StandardFonts,
  concatTransformationMatrix,
  popGraphicsState,
  pushGraphicsState,
  rgb,
} from 'pdf-lib';
import { visualUprightMatrix } from './coords';
import { getGeometry, getPage, loadDoc, saveDoc } from './internal';

export interface RGB {
  /** 0..1 */
  r: number;
  g: number;
  b: number;
}

export interface AddTextOptions {
  /** Visual x of the text box's left edge (points, top-left origin). */
  x: number;
  /** Visual y of the text box's TOP edge; the first baseline is placed one ascent below. */
  y: number;
  /** Font size in points, default 12. */
  size?: number;
  /** '#rrggbb' / '#rgb' or {r,g,b} in 0..1. Default black. */
  color?: RGB | string;
  /** 0..1, default 1. */
  opacity?: number;
  /** Distance between baselines for multi-line text ("\n"), default 1.2 × size. */
  lineHeight?: number;
  /** TTF/OTF bytes. Required for Cyrillic/Turkish; without it Helvetica (WinAnsi only) is used. */
  font?: Uint8Array;
  /** Embed only the used glyphs (default true). */
  subset?: boolean;
}

type FontkitArg = Parameters<PDFDocument['registerFontkit']>[0];

/** Handles both ESM (default export) and CJS/UMD shapes of @pdf-lib/fontkit. */
function getFontkit(): FontkitArg {
  const ns: unknown = fontkitModule;
  const withDefault = ns as { default?: unknown };
  return (withDefault.default ?? ns) as FontkitArg;
}

export function parseColor(color: RGB | string | undefined): RGB {
  if (color === undefined) return { r: 0, g: 0, b: 0 };
  if (typeof color !== 'string') {
    const ok = [color.r, color.g, color.b].every((c) => Number.isFinite(c) && c >= 0 && c <= 1);
    if (!ok) throw new RangeError('pdf-edit: color components must be within 0..1');
    return color;
  }
  let hex = color.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(hex)) hex = hex.replace(/./g, (c) => c + c);
  if (!/^[0-9a-f]{6}$/i.test(hex)) throw new RangeError(`pdf-edit: invalid color "${color}"`);
  const n = parseInt(hex, 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

/** Throws a readable error if the font cannot draw some characters of `text`. */
export function assertFontSupports(font: PDFFont, text: string, isStandardFont: boolean): void {
  const supported = new Set(font.getCharacterSet());
  const missing = new Set<string>();
  for (const ch of text) {
    if (ch === '\n' || ch === '\r') continue;
    const cp = ch.codePointAt(0);
    if (cp !== undefined && !supported.has(cp)) missing.add(ch);
  }
  if (missing.size === 0) return;
  const list = [...missing].map((c) => `"${c}" (U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')})`);
  throw new Error(
    isStandardFont
      ? `pdf-edit: Helvetica cannot draw ${list.join(', ')}. Pass a Unicode TTF (e.g. Noto Sans) via the "font" option for Cyrillic/Turkish text.`
      : `pdf-edit: the provided font has no glyph for ${list.join(', ')}.`,
  );
}

/** Draws `text` on a page at a visual position. Multi-line text is split on "\n". */
export async function addText(
  bytes: Uint8Array,
  pageIndex: number,
  text: string,
  opts: AddTextOptions,
): Promise<Uint8Array> {
  const size = opts.size ?? 12;
  if (!(size > 0)) throw new RangeError('pdf-edit: font size must be positive');
  if (!Number.isFinite(opts.x) || !Number.isFinite(opts.y)) throw new RangeError('pdf-edit: x/y must be finite');
  const opacity = opts.opacity;
  if (opacity !== undefined && !(opacity >= 0 && opacity <= 1)) {
    throw new RangeError('pdf-edit: opacity must be between 0 and 1');
  }
  const color = parseColor(opts.color);

  const doc = await loadDoc(bytes);
  const page = getPage(doc, pageIndex);

  let font: PDFFont;
  if (opts.font) {
    doc.registerFontkit(getFontkit());
    font = await doc.embedFont(opts.font, { subset: opts.subset ?? true });
  } else {
    font = await doc.embedFont(StandardFonts.Helvetica);
  }
  const normalized = text.replace(/\r\n?/g, '\n');
  assertFontSupports(font, normalized, !opts.font);

  const ascent = font.heightAtSize(size, { descender: false });
  const m = visualUprightMatrix({ x: opts.x, y: opts.y + ascent }, 1, 1, getGeometry(page));
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...m));
  page.drawText(normalized, {
    x: 0,
    y: 0,
    size,
    font,
    color: rgb(color.r, color.g, color.b),
    lineHeight: opts.lineHeight ?? size * 1.2,
    ...(opacity === undefined ? {} : { opacity }),
  });
  page.pushOperators(popGraphicsState());
  return saveDoc(doc);
}
