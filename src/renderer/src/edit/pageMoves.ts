/**
 * Pure helpers for moving pages by drag & drop and with Alt+Up/Down (unit tested).
 * Indices are 0-based. A drop index is an insertion point 0..pageCount: the
 * moved pages go before the page that is at that index now (pageCount = end),
 * the same meaning as `computeMoveOrder` / `movePages` in the core.
 */
import { computeMoveOrder } from '../../../core/pdf-edit/pages'

/**
 * Insertion index for a pointer at `y`, given the vertical centre of every
 * item (ascending, same coordinate system): the number of items whose centre
 * lies above the pointer.
 */
export function dropIndexAt(centers: readonly number[], y: number): number {
  let lo = 0
  let hi = centers.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((centers[mid] as number) < y) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** True when moving `pages` to `toIndex` would leave the order unchanged. */
export function isNoopMove(pageCount: number, pages: readonly number[], toIndex: number): boolean {
  if (pages.length === 0) return true
  const order = computeMoveOrder(pageCount, pages, toIndex)
  return order.every((p, i) => p === i)
}

/** Indices the moved pages occupy after the move (ascending). */
export function indicesAfterMove(pageCount: number, pages: readonly number[], toIndex: number): number[] {
  const moving = new Set(pages)
  const order = computeMoveOrder(pageCount, pages, toIndex)
  const out: number[] = []
  order.forEach((original, position) => {
    if (moving.has(original)) out.push(position)
  })
  return out
}

/**
 * Drop index for moving the pages one step up (-1) or down (+1) as a block,
 * or null at the start / end of the document.
 */
export function stepMoveTarget(pageCount: number, pages: readonly number[], direction: -1 | 1): number | null {
  if (pages.length === 0) return null
  const first = Math.min(...pages)
  const last = Math.max(...pages)
  const contiguous = last - first + 1 === new Set(pages).size
  if (direction < 0) {
    // A scattered selection first gathers at its first page; then it moves.
    if (!contiguous) return first
    return first > 0 ? first - 1 : null
  }
  if (!contiguous) return last + 1
  return last < pageCount - 1 ? last + 2 : null
}

/**
 * Where an operation that inserts "before / after the current page" puts
 * the new pages: an insertion index 0..pageCount.
 */
export function insertionIndex(position: 'before' | 'after', pages: readonly number[]): number {
  return position === 'before' ? Math.min(...pages) : Math.max(...pages) + 1
}
