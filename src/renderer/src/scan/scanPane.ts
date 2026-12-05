/**
 * What the preview pane of the scan dialog shows (pure, unit tested).
 *
 * The pane holds two kinds of content: the low-resolution Preview of the
 * glass (with the item outline) and the pages scanned so far that are still
 * pending (Standard glass pages before Finish, ID card / passport items
 * before the layout review, or feeder pages where the flow pauses: the
 * blank-page review, a failed delivery).
 *
 * Rules:
 * - A real scan shows its last page large; the Preview frame is dropped by
 *   the scan (see scanPreview.ts), so a frame on screen is never older than
 *   the pages.
 * - A fresh Preview is shown large until the next scan or until the user
 *   picks a page in the strip; while pages are pending the strip keeps a
 *   tile for it, so the user can go back to it.
 * - Removing the page shown large shows its neighbour (the next one, or the
 *   previous one at the end); with no page left the Preview frame, if any,
 *   or the empty placeholder.
 * - ID card items pair up by order (side 1, side 2 of card 1, …): removing
 *   anything but the last item would silently pair the wrong sides, so only
 *   the last item can be removed there (it is scanned again next).
 */
import { detectImageType, getImageSize } from '../../../core/pdf-edit/image'
import type { ScanDocType, ScannedPageData } from '../../../shared/scan'

/** What the user picked to see large. */
export type PaneSelection = { kind: 'preview' } | { kind: 'page'; key: string }

export const PREVIEW_SELECTION: PaneSelection = Object.freeze({ kind: 'preview' })

/** What is shown large, resolved against what exists now. */
export type PaneLarge = { kind: 'page'; key: string } | { kind: 'preview' } | { kind: 'empty' }

export type PaneEvent =
  /** A real scan added these pending entries (in scan order). */
  | { type: 'scanned'; added: readonly string[] }
  /** A Preview finished. */
  | { type: 'preview' }
  /** The user picked a strip tile. */
  | { type: 'select'; selection: PaneSelection }
  /** The entry `key` was removed; `before` = the keys before the removal, in order. */
  | { type: 'removed'; key: string; before: readonly string[] }

export function paneReducer(state: PaneSelection, event: PaneEvent): PaneSelection {
  switch (event.type) {
    case 'scanned': {
      const last = event.added[event.added.length - 1]
      return last === undefined ? state : { kind: 'page', key: last }
    }
    case 'preview':
      return PREVIEW_SELECTION
    case 'select':
      return event.selection
    case 'removed': {
      if (state.kind !== 'page' || state.key !== event.key) return state
      const i = event.before.indexOf(event.key)
      const after = event.before.filter((k) => k !== event.key)
      const next = after[Math.min(Math.max(i, 0), after.length - 1)]
      return next === undefined ? PREVIEW_SELECTION : { kind: 'page', key: next }
    }
  }
}

/**
 * What is shown large: the selected page while it is pending, the Preview
 * frame when it is selected (or no page is left), otherwise the most recent
 * page; empty when there is neither.
 */
export function resolveLarge(selection: PaneSelection, keys: readonly string[], hasFrame: boolean): PaneLarge {
  if (selection.kind === 'page' && keys.includes(selection.key)) return { kind: 'page', key: selection.key }
  if (selection.kind === 'preview' && hasFrame) return { kind: 'preview' }
  const last = keys[keys.length - 1]
  if (last !== undefined) return { kind: 'page', key: last }
  return hasFrame ? { kind: 'preview' } : { kind: 'empty' }
}

/**
 * May pending entry `index` (of `count`) be removed before Finish?
 * Standard pages and passport items: any. ID card: only the last item.
 */
export function canRemovePending(docType: ScanDocType, index: number, count: number): boolean {
  if (!Number.isInteger(index) || index < 0 || index >= count) return false
  return docType === 'idCard' ? index === count - 1 : true
}

/**
 * Phases in which the dialog waits for the user, so thumbnails and the
 * large view may be made. While a device job, cleanup or delivery runs only
 * what exists is kept (a feeder stack going straight to delivery never
 * decodes a thumbnail).
 */
export function panePaused(phase: string): boolean {
  return phase === 'idle' || phase === 'connecting' || phase === 'review' || phase === 'layout'
}

/** Stable string keys for objects (pages): the same object always gets the same key. */
export function createObjectKeys(prefix = 'p'): (obj: object) => string {
  const keys = new WeakMap<object, string>()
  let next = 1
  return (obj) => {
    let k = keys.get(obj)
    if (k === undefined) {
      k = `${prefix}${next++}`
      keys.set(obj, k)
    }
    return k
  }
}

/** Key of an ID card / passport item. */
export const itemKey = (id: number): string => `d${id}`

/** Size scaled down (never up) so that the longer side is at most `maxSide`; at least 1 px. */
export function fitSize(width: number, height: number, maxSide: number): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height, 1))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** Physical proportions of a page (pixels over resolution; the vertical resolution may differ). */
export function physicalSize(width: number, height: number, dpi: number, dpiY?: number): { width: number; height: number } {
  const dx = dpi > 0 ? dpi : 1
  const dy = dpiY && dpiY > 0 ? dpiY : dx
  return { width: width / dx, height: height / dy }
}
/** Pixel size of an image page, or null for a page that is not an image the pane can show (a device PDF). */
export function pageImageSize(page: ScannedPageData): { width: number; height: number } | null {
  const type = detectImageType(page.bytes)
  if (type !== 'jpeg' && type !== 'png') return null
  try {
    const size = getImageSize(page.bytes)
    return size.width > 0 && size.height > 0 ? size : null
  } catch {
    return null
  }
}

