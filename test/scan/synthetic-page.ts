/**
 * Deterministic synthetic scans for the cleanup tests (no real documents):
 * paper-coloured background with noise, text-like rows of dark strokes,
 * stamps, show-through, punch holes, dust specks, edge shadows, photo-like
 * content, optional rotation by a known angle (bilinear, clockwise positive
 * on screen, the same sense as canvas rotate).
 */
import type { GrayImage } from '../../src/renderer/src/scan/scanImage.ts';

/** Small deterministic PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Sheet {
  readonly w: number;
  readonly h: number;
  readonly px: number;
  readonly v: Float32Array;
  constructor(
    readonly widthMm: number,
    readonly heightMm: number,
    readonly dpi: number,
    readonly paper: number,
  ) {
    this.px = dpi / 25.4;
    this.w = Math.round(widthMm * this.px);
    this.h = Math.round(heightMm * this.px);
    this.v = new Float32Array(this.w * this.h).fill(paper);
  }

  /** Axis-aligned rectangle in mm with exact pixel coverage (anti-aliased). */
  rect(xMm: number, yMm: number, wMm: number, hMm: number, level: number): void {
    const x0 = xMm * this.px;
    const y0 = yMm * this.px;
    const x1 = (xMm + wMm) * this.px;
    const y1 = (yMm + hMm) * this.px;
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(this.h, Math.ceil(y1)); y++) {
      const cy = Math.min(y + 1, y1) - Math.max(y, y0);
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(this.w, Math.ceil(x1)); x++) {
        const cov = cy * (Math.min(x + 1, x1) - Math.max(x, x0));
        const i = y * this.w + x;
        this.v[i] = this.v[i]! * (1 - cov) + level * cov;
      }
    }
  }

  /** Disc or ring (inner radius > 0), 4×4 supersampled. */
  disc(cxMm: number, cyMm: number, rMm: number, level: number, innerMm = 0): void {
    const r = rMm * this.px;
    const ri = innerMm * this.px;
    const cx = cxMm * this.px;
    const cy = cyMm * this.px;
    for (let y = Math.max(0, Math.floor(cy - r - 1)); y < Math.min(this.h, Math.ceil(cy + r + 1)); y++) {
      for (let x = Math.max(0, Math.floor(cx - r - 1)); x < Math.min(this.w, Math.ceil(cx + r + 1)); x++) {
        let hit = 0;
        for (let sy = 0; sy < 4; sy++)
          for (let sx = 0; sx < 4; sx++) {
            const d = Math.hypot(x + (sx + 0.5) / 4 - cx, y + (sy + 0.5) / 4 - cy);
            if (d <= r && d >= ri) hit++;
          }
        if (!hit) continue;
        const cov = hit / 16;
        const i = y * this.w + x;
        this.v[i] = this.v[i]! * (1 - cov) + level * cov;
      }
    }
  }

  /**
   * Text-like rows: "characters" of two strokes (0.35 mm, 2.2 mm tall, like
   * L / T / ⊥), grouped into words. `chars` limits the total count.
   */
  text(opts: { xMm: number; yMm: number; widthMm: number; lines: number; pitchMm?: number; level?: number; chars?: number; seed?: number; mirrored?: boolean }): void {
    const r = rng(opts.seed ?? 1);
    const pitch = opts.pitchMm ?? 5;
    const level = opts.level ?? 30;
    let left = opts.chars ?? Infinity;
    for (let line = 0; line < opts.lines && left > 0; line++) {
      const y = opts.yMm + line * pitch;
      let x = opts.xMm;
      const end = opts.xMm + opts.widthMm * (line === opts.lines - 1 && opts.lines > 1 ? 0.6 : 1);
      while (x < end - 2 && left > 0) {
        const word = 2 + Math.floor(r() * 7);
        for (let c = 0; c < word && x < end - 2 && left > 0; c++, left--) {
          const shape = Math.floor(r() * 4);
          const vx = opts.mirrored ? x + 1.3 - 0.35 : x;
          this.rect(vx + (shape === 1 ? 0.5 : 0), y, 0.35, 2.2, level);
          const hy = shape === 0 ? y + 1.85 : shape === 1 ? y : shape === 2 ? y + 1.85 : y + 1;
          this.rect(x, hy, 1.3, 0.35, level);
          x += 1.9;
        }
        x += 1.6;
      }
    }
  }

  /** Smooth photo-like content filling a rectangle (mm). */
  photo(xMm: number, yMm: number, wMm: number, hMm: number, seed = 7): void {
    const r = rng(seed);
    const blobs = Array.from({ length: 12 }, () => ({ x: r(), y: r(), s: 0.1 + r() * 0.3, a: (r() - 0.5) * 160 }));
    const x0 = Math.round(xMm * this.px);
    const y0 = Math.round(yMm * this.px);
    const x1 = Math.round((xMm + wMm) * this.px);
    const y1 = Math.round((yMm + hMm) * this.px);
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const u = (x - x0) / (x1 - x0);
        const v = (y - y0) / (y1 - y0);
        let val = 120 + 60 * u - 30 * v;
        for (const b of blobs) val += b.a * Math.exp(-((u - b.x) ** 2 + (v - b.y) ** 2) / (b.s * b.s));
        val += (r() - 0.5) * 30;
        this.v[y * this.w + x] = Math.max(20, Math.min(235, val));
      }
  }

  /** Rotates the content by `deg` (clockwise positive) about the centre; uncovered corners get the paper level. */
  rotate(deg: number): void {
    const a = (deg * Math.PI) / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const src = this.v.slice();
    const { w, h } = this;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const dx = x + 0.5 - w / 2;
        const dy = y + 0.5 - h / 2;
        const sx = c * dx + s * dy + w / 2 - 0.5;
        const sy = -s * dx + c * dy + h / 2 - 0.5;
        const ix = Math.floor(sx);
        const iy = Math.floor(sy);
        const fx = sx - ix;
        const fy = sy - iy;
        const at = (xx: number, yy: number): number => (xx >= 0 && yy >= 0 && xx < w && yy < h ? src[yy * w + xx]! : this.paper);
        this.v[y * w + x] = (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy;
      }
  }

  /** Dust on the glass: tiny dark dots (0.1–0.25 mm radius). */
  specks(count: number, seed = 3): void {
    const r = rng(seed);
    for (let i = 0; i < count; i++) this.disc(r() * this.widthMm, r() * this.heightMm, 0.1 + r() * 0.15, 40);
  }

  /** Punch holes of an ADF scan (black backing): 6 mm, centred 12 mm from the left edge. */
  punchHoles(): void {
    for (const dy of [-40, 40]) this.disc(12, this.heightMm / 2 + dy, 3, 35);
  }

  /** Scanner edge shadows: soft dark bands on the left and top, a thin black line on the right. */
  edgeShadow(): void {
    const band = 4 * this.px;
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const d = Math.min(x, y);
        if (d < band) {
          const k = 1 - d / band;
          const i = y * this.w + x;
          this.v[i] = this.v[i]! - 90 * k * k;
        }
      }
    this.rect(this.widthMm - 0.3, 0, 0.3, this.heightMm, 20);
  }

  /** Uneven lighting: the right side darker by `drop` levels. */
  gradient(drop: number): void {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) this.v[y * this.w + x]! -= (drop * x) / this.w;
  }

  /** Gaussian-like noise (sum of 4 uniforms) and quantisation to 8 bits. */
  toGray(noise = 3, seed = 11): GrayImage {
    const r = rng(seed);
    const data = new Uint8Array(this.w * this.h);
    const k = noise * Math.sqrt(3); // 4 uniforms in [-0.5,0.5] have σ = 0.577
    for (let i = 0; i < data.length; i++) {
      const n = (r() + r() + r() + r() - 2) * k;
      data[i] = Math.max(0, Math.min(255, Math.round(this.v[i]! + n)));
    }
    return { width: this.w, height: this.h, data };
  }
}

/** An A4 sheet at `dpi` (default 100, the analysis resolution of a 300 dpi scan). */
export const a4 = (dpi = 100, paper = 235): Sheet => new Sheet(210, 297, dpi, paper);

/** A full page of text (A4, 25 mm margins). */
export function textPage(dpi = 100, seed = 5): Sheet {
  const s = a4(dpi);
  s.text({ xMm: 25, yMm: 30, widthMm: 160, lines: 46, seed });
  return s;
}
