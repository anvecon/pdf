/**
 * Pure helpers of the document collection (framework-free, unit tested):
 * path matching for "already open", tab order, which tab becomes active
 * after a close, and which tab gives up undo history when the history of all
 * tabs together is over budget.
 */

/**
 * Comparison key of a file path: Windows paths are case-insensitive and accept
 * both separators, so `C:\A\b.pdf` and `c:/a/B.PDF` are the same document.
 */
export function pathKey(path: string): string {
  return path.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
}

/** The entry whose path is `path` (see {@link pathKey}); undefined when none is. */
export function findByPath<T extends { path: string | null }>(items: readonly T[], path: string | null | undefined): T | undefined {
  if (!path) return undefined
  const key = pathKey(path)
  return items.find((item) => item.path !== null && pathKey(item.path) === key)
}

/**
 * The tab that becomes active when `closing` closes. Closing an inactive tab
 * keeps the active one; closing the active tab activates its right neighbour,
 * else its left one (as browsers do); null when no tab is left.
 */
export function nextActiveAfterClose(order: readonly string[], closing: string, active: string | null): string | null {
  const left = order.filter((id) => id !== closing)
  if (left.length === 0) return null
  if (active !== closing && active !== null && left.includes(active)) return active
  const at = order.indexOf(closing)
  if (at < 0) return left[0]!
  return left[Math.min(at, left.length - 1)]!
}

/** The tab `step` places after `active`, wrapping around (Ctrl+Tab: +1, Ctrl+Shift+Tab: -1). */
export function cycleTab(order: readonly string[], active: string | null, step: number): string | null {
  if (order.length === 0) return null
  const at = active === null ? -1 : order.indexOf(active)
  if (at < 0) return order[step < 0 ? order.length - 1 : 0]!
  const n = order.length
  return order[(((at + step) % n) + n) % n]!
}

/** Ctrl+1..8 picks that tab, Ctrl+9 the last one (as browsers do); null when there is no such tab. */
export function tabByNumber(order: readonly string[], digit: number): string | null {
  if (!Number.isInteger(digit) || digit < 1 || digit > 9 || order.length === 0) return null
  if (digit === 9) return order[order.length - 1]!
  return order[digit - 1] ?? null
}

/** `order` with `id` moved to position `to` (clamped); the same array when nothing moves. */
export function moveTab(order: readonly string[], id: string, to: number): readonly string[] {
  const from = order.indexOf(id)
  if (from < 0) return order
  const target = Math.max(0, Math.min(Math.trunc(to), order.length - 1))
  if (target === from) return order
  const next = order.filter((x) => x !== id)
  next.splice(target, 0, id)
  return next
}

/** The documents with unsaved changes, in tab order. */
export function dirtyTabs<T extends { dirty: boolean }>(tabs: readonly T[]): T[] {
  return tabs.filter((tab) => tab.dirty)
}

export interface HistoryUsage {
  id: string
  /** Bytes held by the undo and redo snapshots. */
  bytes: number
  undo: number
  redo: number
}

/**
 * The tab that should drop its oldest history step when all histories
 * together exceed the global budget, or null when nothing may be dropped.
 * Inactive tabs give up history first (largest first); the active tab only
 * down to its most recent undo step, so the last edit can always be undone.
 */
export function pickHistoryTrim(usage: readonly HistoryUsage[], activeId: string | null): string | null {
  let best: HistoryUsage | null = null
  for (const u of usage) {
    if (u.id === activeId || u.undo + u.redo === 0) continue
    if (!best || u.bytes > best.bytes) best = u
  }
  if (best) return best.id
  const active = usage.find((u) => u.id === activeId)
  return active && (active.undo > 1 || active.redo > 0) ? active.id : null
}
