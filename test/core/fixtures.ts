import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, crc32 } from 'node:zlib';
import {
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFArray,
  PDFRawStream,
  StandardFonts,
  degrees,
  decodePDFRawStream,
  type PDFPage,
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { Point, Rect, Rotation } from '../../src/core/pdf-edit/index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
/** Test outputs (gitignored): open them in a viewer to eyeball results. */
export const OUT = join(HERE, '..', '.out');
/** Committed binary fixtures. */
export const FIXTURES = join(HERE, '..', 'fixtures');
/** App-shipped font (Noto Sans Regular, SIL OFL 1.1; see resources/fonts/OFL.txt). */
export const FONT_PATH = join(HERE, '..', '..', 'resources', 'fonts', 'NotoSans-Regular.ttf');
mkdirSync(OUT, { recursive: true });

export function save(name: string, bytes: Uint8Array): void {
  writeFileSync(join(OUT, name), bytes);
}

/** n pages; page i has width 200 + 10*i (identifies it) and text "P<i>". */
export async function makeNumbered(n: number, prefix = 'P'): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('numbered');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < n; i++) {
    const p = doc.addPage([200 + 10 * i, 300]);
    p.drawText(`${prefix}${i}`, { x: 20, y: 250, size: 30, font });
  }
  return doc.save();
}

/**
 * Page 0..3: 400x200, /Rotate 0/90/180/270, with "TOP" drawn at the unrotated top-left.
 * Page 4: MediaBox [100 50 500 350] (non-zero origin), rotate 0.
 * Page 5: MediaBox [100 50 500 350], CropBox [150 100 450 300], rotate 90.
 */
export async function makeGeometry(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const r of [0, 90, 180, 270]) {
    const p = doc.addPage([400, 200]);
    p.setRotation(degrees(r));
    p.drawText(`TOP rot ${r}`, { x: 10, y: 180, size: 14, font });
    p.drawRectangle({ x: 1, y: 1, width: 398, height: 198, borderWidth: 1 });
  }
  const p4 = doc.addPage();
  p4.setMediaBox(100, 50, 400, 300);
  p4.drawText('offset origin', { x: 110, y: 330, size: 14, font });
  const p5 = doc.addPage();
  p5.setMediaBox(100, 50, 400, 300);
  p5.setCropBox(150, 100, 300, 200);
  p5.setRotation(degrees(90));
  p5.drawText('offset + crop + rot90', { x: 160, y: 280, size: 12, font });
  return doc.save();
}

/** 4 pages where pages 2 and 3 sit in an intermediate /Pages node that carries MediaBox and Rotate. */
export async function makeNested(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const pages: PDFPage[] = [];
  for (let i = 0; i < 4; i++) pages.push(doc.addPage([200 + 10 * i, 300]));
  const ctx = doc.context;
  const rootRef = doc.catalog.get(PDFName.of('Pages')) as PDFRef;
  const root = doc.catalog.Pages();
  const mid = ctx.obj({
    Type: 'Pages',
    Parent: rootRef,
    Kids: [pages[2]!.ref, pages[3]!.ref],
    Count: 2,
    MediaBox: [0, 0, 500, 600],
    Rotate: 90,
  });
  const midRef = ctx.register(mid);
  for (const i of [2, 3]) {
    pages[i]!.node.delete(PDFName.of('MediaBox'));
    pages[i]!.node.set(PDFName.of('Parent'), midRef);
  }
  root.set(PDFName.of('Kids'), ctx.obj([pages[0]!.ref, pages[1]!.ref, midRef]));
  root.set(PDFName.of('Count'), PDFNumber.of(4));
  return doc.save();
}

/** Page widths (MediaBox width) in order — identifies numbered pages. */
export async function widths(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => Math.round(p.getMediaBox().width));
}
export const W = (i: number): number => 200 + 10 * i;

/** RGBA PNG (w x h): left half opaque red, right half 50% transparent blue. */
export function makePng(w: number, h: number): Uint8Array {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 4 + 1) + 1 + x * 4;
      const left = x < w / 2;
      raw[o] = left ? 255 : 0;
      raw[o + 1] = 0;
      raw[o + 2] = left ? 0 : 255;
      raw[o + 3] = left ? 255 : 128;
    }
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

/**
 * 48x32 baseline JPEG (quality 80), committed under test/fixtures/.
 * Made once with System.Drawing (orange rect + white circle on blue); non-square on purpose
 * so aspect-ratio checks are meaningful.
 */
export function loadJpeg(): Uint8Array {
  return new Uint8Array(readFileSync(join(FIXTURES, 'sample-48x32.jpg')));
}

/** Noto Sans Regular bytes, or null if the font file is missing. */
export function loadFont(): Uint8Array | null {
  return existsSync(FONT_PATH) ? new Uint8Array(readFileSync(FONT_PATH)) : null;
}

/** Ascent at `size` as pdf-lib reports it (addText puts the first baseline one ascent below the top). */
export async function fontAscent(font: Uint8Array, size: number): Promise<number> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  return (await doc.embedFont(font)).heightAtSize(size, { descender: false });
}

/** Decoded text of the page's content streams (in order). */
export async function contentStreams(bytes: Uint8Array, pageIndex: number): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  const page = doc.getPage(pageIndex);
  const contents = doc.context.lookup(page.node.get(PDFName.of('Contents')));
  const refs = contents instanceof PDFArray ? contents.asArray() : [page.node.get(PDFName.of('Contents'))];
  return refs.map((r) => {
    const s = doc.context.lookup(r);
    if (!(s instanceof PDFRawStream)) return '';
    return Buffer.from(decodePDFRawStream(s).decode()).toString('latin1');
  });
}

export type M6 = [number, number, number, number, number, number];
/** All `a b c d e f cm` operators in a content stream. */
export function cmOps(stream: string): M6[] {
  const re = /(-?[\d.]+(?:e-?\d+)?)\s+(-?[\d.]+(?:e-?\d+)?)\s+(-?[\d.]+(?:e-?\d+)?)\s+(-?[\d.]+(?:e-?\d+)?)\s+(-?[\d.]+(?:e-?\d+)?)\s+(-?[\d.]+(?:e-?\d+)?)\s+cm/g;
  return [...stream.matchAll(re)].map((m) => m.slice(1, 7).map(Number) as M6);
}

export function apply(m: M6, p: Point): Point {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

/**
 * INDEPENDENT reference for user -> visual (does not use coords.ts):
 * rotate the user point clockwise by `rotation` around the origin, take the
 * bounding box of the rotated CropBox, then flip y so the origin is top-left.
 */
export function refUserToVisual(p: Point, crop: Rect, rotation: Rotation): Point {
  const t = (rotation * Math.PI) / 180;
  const rot = (q: Point): Point => ({
    x: q.x * Math.cos(t) + q.y * Math.sin(t),
    y: -q.x * Math.sin(t) + q.y * Math.cos(t),
  });
  const corners = [
    { x: crop.x, y: crop.y },
    { x: crop.x + crop.width, y: crop.y },
    { x: crop.x, y: crop.y + crop.height },
    { x: crop.x + crop.width, y: crop.y + crop.height },
  ].map(rot);
  const minX = Math.min(...corners.map((c) => c.x));
  const maxY = Math.max(...corners.map((c) => c.y));
  const r = rot(p);
  return { x: r.x - minX, y: maxY - r.y };
}

export function close(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}
