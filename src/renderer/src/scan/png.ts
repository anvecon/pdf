/**
 * PNG helpers (pure, unit tested): write the scan resolution into a PNG as a
 * pHYs chunk, so other programs know the physical size of the page.
 */

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

let crcTable: Uint32Array | null = null

export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (const b of bytes) crc = (crcTable[(crc ^ b) & 0xff] as number) ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length > 8 && PNG_SIGNATURE.every((b, i) => bytes[i] === b)
}

/**
 * Returns a copy of `png` with a pHYs chunk for `dpi` right after IHDR (an
 * existing pHYs is replaced). Returns the input unchanged if it is not a
 * well-formed PNG or the dpi is not positive.
 */
export function setPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  if (!isPng(png) || !(dpi > 0)) return png
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const chunks: { type: string; start: number; end: number }[] = []
  let pos = 8
  while (pos + 12 <= png.length) {
    const len = view.getUint32(pos)
    const type = String.fromCharCode(...png.subarray(pos + 4, pos + 8))
    const end = pos + 12 + len
    if (end > png.length) return png
    chunks.push({ type, start: pos, end })
    pos = end
    if (type === 'IEND') break
  }
  if (chunks[0]?.type !== 'IHDR') return png

  const ppm = Math.round(dpi / 0.0254)
  const phys = new Uint8Array(21)
  const pv = new DataView(phys.buffer)
  pv.setUint32(0, 9)
  phys.set([0x70, 0x48, 0x59, 0x73], 4) // "pHYs"
  pv.setUint32(8, ppm)
  pv.setUint32(12, ppm)
  phys[16] = 1 // unit: metre
  pv.setUint32(17, crc32(phys.subarray(4, 17)))

  const parts: Uint8Array[] = [png.subarray(0, chunks[0].end), phys]
  for (const c of chunks.slice(1)) if (c.type !== 'pHYs') parts.push(png.subarray(c.start, c.end))
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
