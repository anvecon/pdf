/**
 * "Remove white background" for scanned signatures and stamps (pure, unit
 * tested). Works on RGBA pixel data as returned by canvas getImageData().
 *
 * A pixel's "whiteness" is its darkest channel: paper is bright in every
 * channel, while ink (blue, black, red) is dark in at least one. Pixels at or
 * above `threshold` become fully transparent; pixels within `softness` below
 * it fade out linearly, which keeps anti-aliased edges smooth instead of
 * leaving a white fringe. Existing transparency is kept (alpha only drops).
 */

export interface WhiteRemovalOptions {
  /** 0..255; pixels whose darkest channel is at least this become transparent. Default 235. */
  threshold?: number
  /** Width of the fade-out band below the threshold. Default 40. */
  softness?: number
}

export const DEFAULT_WHITE_THRESHOLD = 235
export const DEFAULT_WHITE_SOFTNESS = 40

/** Returns a new RGBA array with near-white pixels made transparent. */
export function removeWhiteBackground(rgba: Uint8ClampedArray, options: WhiteRemovalOptions = {}): Uint8ClampedArray {
  const threshold = options.threshold ?? DEFAULT_WHITE_THRESHOLD
  const softness = Math.max(0, options.softness ?? DEFAULT_WHITE_SOFTNESS)
  const out = new Uint8ClampedArray(rgba)
  const start = threshold - softness
  for (let i = 0; i + 3 < out.length; i += 4) {
    const darkest = Math.min(out[i] as number, out[i + 1] as number, out[i + 2] as number)
    if (darkest >= threshold) {
      out[i + 3] = 0
    } else if (softness > 0 && darkest > start) {
      const keep = (threshold - darkest) / softness // 1 at the start of the band, 0 at the threshold
      out[i + 3] = Math.round((out[i + 3] as number) * keep)
    }
  }
  return out
}
