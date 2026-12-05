/**
 * Synthetic full-glass scans for the object detection tests (no real
 * documents): a lid-coloured background with noise, one card-like or
 * passport-like object at any position and angle, optional edge shadow,
 * dust specks and a scanner frame line. Everything is drawn with 4×4
 * supersampling from exact geometry, so the truth is known.
 */
import type { GrayImage } from '../../src/renderer/src/scan/scanImage.ts';
import { rng } from './synthetic-page.ts';

export interface ObjectSpec {
  cxMm: number;
  cyMm: number;
  widthMm: number;
  heightMm: number;
  /** Clockwise on screen. */
  angle: number;
  /** Base grey level of the object. */
  level: number;
  cornerMm?: number;
  /** Printed lines and a photo block inside (dark). */
  content?: boolean;
  /** Shadow offset (mm, towards bottom-right of the glass) and its level; 0 = none. */
  shadowMm?: number;
  shadowLevel?: number;
  /** Darker centre line (an open passport's gutter). */
  gutter?: boolean;
}

export class Glass {
  readonly px: number;
  readonly w: number;
  readonly h: number;
  readonly v: Float32Array;
  constructor(
    readonly dpi: number,
    readonly lid = 255,
    readonly widthMm = 216,
    readonly heightMm = 297,
  ) {
    this.px = dpi / 25.4;
    this.w = Math.round(widthMm * this.px);
    this.h = Math.round(heightMm * this.px);
    this.v = new Float32Array(this.w * this.h).fill(lid);
  }

  /** Paints `level(u, v)` (object coordinates in mm from its top-left) inside a rounded rotated rectangle. */
  private paint(s: ObjectSpec, dx: number, dy: number, level: (u: number, v: number) => number): void {
    const a = (s.angle * Math.PI) / 180;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const r = s.cornerMm ?? 3;
    const hw = s.widthMm / 2;
    const hh = s.heightMm / 2;
    const ext = Math.hypot(hw, hh) + 1;
    const cx = s.cxMm + dx;
    const cy = s.cyMm + dy;
    const x0 = Math.max(0, Math.floor((cx - ext) * this.px));
    const x1 = Math.min(this.w, Math.ceil((cx + ext) * this.px));
    const y0 = Math.max(0, Math.floor((cy - ext) * this.px));
    const y1 = Math.min(this.h, Math.ceil((cy + ext) * this.px));
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        let hit = 0;
        let sum = 0;
        for (let sy = 0; sy < 4; sy++)
          for (let sx = 0; sx < 4; sx++) {
            const mx = (x + (sx + 0.5) / 4) / this.px - cx;
            const my = (y + (sy + 0.5) / 4) / this.px - cy;
            const u = c * mx + sn * my;
            const v = -sn * mx + c * my;
            const qu = Math.abs(u) - (hw - r);
            const qv = Math.abs(v) - (hh - r);
            const inside = qu <= 0 || qv <= 0 ? Math.abs(u) <= hw && Math.abs(v) <= hh : qu * qu + qv * qv <= r * r;
            if (inside) {
              hit++;
              sum += level(u + hw, v + hh);
            }
          }
        if (!hit) continue;
        const cov = hit / 16;
        const i = y * this.w + x;
        this.v[i] = this.v[i]! * (1 - cov) + (sum / hit) * cov;
      }
  }

  object(s: ObjectSpec): void {
    if (s.shadowMm) this.paint(s, s.shadowMm, s.shadowMm, () => s.shadowLevel ?? 200);
    const content = s.content ?? true;
    this.paint(s, 0, 0, (u, v) => {
      if (s.gutter && Math.abs(u - s.widthMm / 2) < 1.5) return s.level - 50;
      if (!content) return s.level;
      // Photo block on the left, text lines on the right.
      if (u > 5 && u < 5 + s.widthMm * 0.3 && v > 8 && v < s.heightMm - 8) return Math.max(10, s.level - 110 + 40 * Math.sin(u * 0.7) * Math.cos(v * 0.5));
      if (u > s.widthMm * 0.42 && u < s.widthMm - 5 && v > 8 && v < s.heightMm - 6 && ((v - 8) % 6) < 1.4 && ((u * 1.7) % 4) < 3) return Math.max(5, s.level - 150);
      return s.level;
    });
  }

  /** Text-like rows (dashes 1.2 mm high every `pitchMm`) in an axis-aligned block, e.g. the print of a sheet on the glass. */
  textLines(xMm: number, yMm: number, wMm: number, hMm: number, level = 40, pitchMm = 5): void {
    for (let row = yMm; row + 1.2 <= yMm + hMm; row += pitchMm)
      for (let y = Math.floor(row * this.px); y < Math.min(this.h, Math.ceil((row + 1.2) * this.px)); y++)
        for (let x = Math.floor(xMm * this.px); x < Math.min(this.w, Math.ceil((xMm + wMm) * this.px)); x++)
          if ((x / this.px) % 4 < 3) this.v[y * this.w + x] = level;
  }

  specks(count: number, seed = 5, level = 60): void {
    const r = rng(seed);
    for (let n = 0; n < count; n++) {
      const cx = r() * this.w;
      const cy = r() * this.h;
      const rad = (0.15 + r() * 0.25) * this.px;
      for (let y = Math.max(0, Math.floor(cy - rad)); y < Math.min(this.h, Math.ceil(cy + rad)); y++)
        for (let x = Math.max(0, Math.floor(cx - rad)); x < Math.min(this.w, Math.ceil(cx + rad)); x++)
          if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= rad) this.v[y * this.w + x] = level;
    }
  }

  /** A dark scanner frame line along the left and top borders (`mm` thick). */
  frame(mm = 1, level = 90): void {
    const t = Math.round(mm * this.px);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (x < t || y < t) this.v[y * this.w + x] = level;
  }

  toGray(noise = 0, seed = 9): GrayImage {
    const r = rng(seed);
    const data = new Uint8Array(this.w * this.h);
    const k = noise * Math.sqrt(3);
    for (let i = 0; i < data.length; i++) {
      const n = noise ? (r() + r() + r() + r() - 2) * k : 0;
      data[i] = Math.max(0, Math.min(255, Math.round(this.v[i]! + n)));
    }
    return { width: this.w, height: this.h, data };
  }
}

/** Smallest difference between two angles modulo 90° (a rectangle's angle is only defined mod 90 with swapped sides). */
export function angleError(a: number, b: number): number {
  const d = (((a - b) % 90) + 90) % 90;
  return Math.min(d, 90 - d);
}
