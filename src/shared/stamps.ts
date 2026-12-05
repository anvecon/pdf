/**
 * Signatures and stamps library, image file dialog and clipboard images:
 * types, IPC channel names and validation shared by main, preload and
 * renderer. The library lives in `<userData>/stamps/`: one image file per
 * stamp plus `stamps.json` with names and remembered placement options.
 */

export type StampImageKind = 'png' | 'jpeg'

export interface StampInfo {
  /** Random UUID; also the image file name. */
  id: string
  /** User-visible name ("Signature", "PAID" …). */
  name: string
  kind: StampImageKind
  /** Last width used on a page, in points; null until first placed. */
  width: number | null
  /** Last opacity used, 0.1..1. */
  opacity: number
  /** Creation time (ms since epoch); the list is sorted by it. */
  createdAt: number
}

export interface StampUpdate {
  name?: string
  width?: number
  opacity?: number
}

export interface PickedImage {
  /** File name without directory. */
  name: string
  bytes: Uint8Array
}


export interface EditApi {
  /** All saved stamps, oldest first. */
  listStamps(): Promise<StampInfo[]>
  /** Image bytes (PNG or JPEG) of a saved stamp. */
  readStampImage(id: string): Promise<Uint8Array>
  /** Saves a new stamp from PNG/JPEG bytes. */
  addStamp(name: string, bytes: Uint8Array): Promise<StampInfo>
  /** Renames a stamp or remembers its placement options. */
  updateStamp(id: string, update: StampUpdate): Promise<StampInfo>
  deleteStamp(id: string): Promise<void>
  /** Native open dialog for one PNG/JPEG file; null when cancelled. */
  openImageDialog(title: string): Promise<PickedImage | null>
  /** The clipboard image as PNG (or JPEG) bytes, or null when the clipboard holds no image. */
  readClipboardImage(): Promise<Uint8Array | null>
}

export const EDIT_IPC = {
  listStamps: 'stamps:list',
  readStampImage: 'stamps:read',
  addStamp: 'stamps:add',
  updateStamp: 'stamps:update',
  deleteStamp: 'stamps:delete',
  openImageDialog: 'dialog:open-image',
  readClipboardImage: 'clipboard:read-image'
} as const

/** Largest image accepted for a stamp or a placed image. */
export const MAX_IMAGE_BYTES = 40 * 1024 * 1024
export const MAX_STAMP_NAME = 80
export const MIN_STAMP_OPACITY = 0.1
/** Default width of a stamp placed for the first time, in points (~53 mm). */
export const DEFAULT_STAMP_WIDTH = 150

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function isStampId(value: unknown): value is string {
  return typeof value === 'string' && ID_RE.test(value)
}

/** Detects PNG / JPEG by magic bytes. */
export function imageKindOf(bytes: Uint8Array): StampImageKind | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  return null
}

/** Trimmed, control characters removed, length-limited; null when nothing is left. */
export function sanitizeStampName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  // eslint-disable-next-line no-control-regex
  const name = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_STAMP_NAME)
  return name.length > 0 ? name : null
}

/** Valid fields of an update (anything else is dropped). */
export function sanitizeStampUpdate(input: unknown): StampUpdate {
  const out: StampUpdate = {}
  if (!input || typeof input !== 'object') return out
  const src = input as Record<string, unknown>
  const name = sanitizeStampName(src.name)
  if (name) out.name = name
  if (typeof src.width === 'number' && Number.isFinite(src.width) && src.width >= 1 && src.width <= 10_000) out.width = src.width
  if (typeof src.opacity === 'number' && Number.isFinite(src.opacity)) {
    out.opacity = Math.min(1, Math.max(MIN_STAMP_OPACITY, src.opacity))
  }
  return out
}

/** Valid entries of a stored `stamps.json` (broken entries are dropped). */
export function sanitizeStampIndex(input: unknown): StampInfo[] {
  if (!Array.isArray(input)) return []
  const out: StampInfo[] = []
  for (const item of input) {
    if (!item || typeof item !== 'object') continue
    const src = item as Record<string, unknown>
    const name = sanitizeStampName(src.name)
    if (!isStampId(src.id) || !name || (src.kind !== 'png' && src.kind !== 'jpeg')) continue
    const update = sanitizeStampUpdate(src)
    out.push({
      id: src.id,
      name,
      kind: src.kind,
      width: update.width ?? null,
      opacity: update.opacity ?? 1,
      createdAt: typeof src.createdAt === 'number' && Number.isFinite(src.createdAt) ? src.createdAt : 0
    })
  }
  return out.sort((a, b) => a.createdAt - b.createdAt)
}
