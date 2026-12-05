/**
 * JPEG helper (pure, unit tested): writes the resolution into the JFIF
 * header, so a composed A4 page prints at its real size from other programs
 * (the canvas encoder writes "no units, 1:1").
 */

const JFIF = [0x4a, 0x46, 0x49, 0x46, 0x00] // "JFIF\0"

/**
 * Returns a copy of `jpeg` whose JFIF APP0 segment says `dpiX` × `dpiY`
 * dots per inch (rounded). A missing APP0 is inserted after SOI. Input that
 * is not a JPEG is returned unchanged.
 */
export function setJpegDpi(jpeg: Uint8Array, dpiX: number, dpiY = dpiX): Uint8Array {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return jpeg
  const x = Math.max(1, Math.min(65535, Math.round(dpiX)))
  const y = Math.max(1, Math.min(65535, Math.round(dpiY)))
  const hasJfif = jpeg.length >= 20 && jpeg[2] === 0xff && jpeg[3] === 0xe0 && JFIF.every((b, i) => jpeg[6 + i] === b)
  if (hasJfif) {
    const out = jpeg.slice()
    out[13] = 1
    out[14] = x >> 8
    out[15] = x & 0xff
    out[16] = y >> 8
    out[17] = y & 0xff
    return out
  }
  const app0 = Uint8Array.from([0xff, 0xe0, 0x00, 0x10, ...JFIF, 0x01, 0x01, 0x01, x >> 8, x & 0xff, y >> 8, y & 0xff, 0x00, 0x00])
  const out = new Uint8Array(jpeg.length + app0.length)
  out.set(jpeg.subarray(0, 2), 0)
  out.set(app0, 2)
  out.set(jpeg.subarray(2), 2 + app0.length)
  return out
}

/** The JFIF resolution of a JPEG (dots per inch), or null when it has none in inches. */
export function readJpegDpi(jpeg: Uint8Array): { x: number; y: number } | null {
  if (jpeg.length < 20 || jpeg[2] !== 0xff || jpeg[3] !== 0xe0 || !JFIF.every((b, i) => jpeg[6 + i] === b) || jpeg[13] !== 1) return null
  return { x: (jpeg[14]! << 8) | jpeg[15]!, y: (jpeg[16]! << 8) | jpeg[17]! }
}
