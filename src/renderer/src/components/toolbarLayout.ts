/**
 * Pure fitting model for the toolbar's priority overflow (no DOM; see
 * ToolbarOverflow.tsx for the measuring side).
 *
 * The toolbar has three groups (left, centre, right). Each group is a list of
 * segments; a separator sits between two non-empty segments. When the items do
 * not fit, the toolbar degrades in this order:
 *   1. labels collapse to icon-only buttons (while that keeps the centre group
 *      centred in the window),
 *   2. the centre group is no longer centred (labels come back if they fit),
 *   3. labels collapse again, then removal steps are applied one by one (lowest
 *      priority first); removed items move into the "More" menu at the end of
 *      the last group.
 */

export interface ToolbarModel<Id extends string> {
  /** Groups in toolbar order, each a list of segments (item ids in order). */
  readonly groups: readonly (readonly (readonly Id[])[])[]
  /** Removal steps, the first leaves first. Items in no step always stay. */
  readonly steps: readonly (readonly Id[])[]
  /** Items that are only hidden and get no entry in the More menu. */
  readonly hideOnly: ReadonlySet<Id>
}

export interface ToolbarMetrics {
  /** Width of each item with its label. */
  readonly full: Readonly<Record<string, number>>
  /** Width of labelled items without their label. */
  readonly compact: Readonly<Record<string, number>>
  /** Width of a separator including its margins. */
  readonly separator: number
  /** Width of the More button. */
  readonly more: number
  /** Width of a fixed element at the start of the last group (the TEST badge), 0 if none. */
  readonly lead?: number
  /** Flex gap between the entries of a group. */
  readonly itemGap: number
  /** Grid gap between the groups. */
  readonly groupGap: number
  /** Content width of the toolbar (without padding). */
  readonly available: number
}

export interface ToolbarLayout<Id extends string> {
  /** Labels collapsed to icon-only buttons. */
  readonly compact: boolean
  /** Items not shown in the toolbar. */
  readonly hidden: ReadonlySet<Id>
  /** Hidden items that belong in the More menu (the button is shown when non-empty). */
  readonly overflow: readonly Id[]
  /** The centre group is centred in the toolbar. */
  readonly centered: boolean
  /** False only when even the smallest layout does not fit. */
  readonly fits: boolean
}

export function initialLayout<Id extends string>(): ToolbarLayout<Id> {
  return { compact: false, hidden: new Set(), overflow: [], centered: true, fits: true }
}

/** Picks the richest layout that fits the available width. */
export function fitToolbar<Id extends string>(model: ToolbarModel<Id>, m: ToolbarMetrics): ToolbarLayout<Id> {
  const candidates: { compact: boolean; removed: number; mustCenter?: boolean }[] = [
    // Labels win over centring: a labelled, uncentred row beats a centred icon-only row.
    { compact: false, removed: 0, mustCenter: true },
    { compact: false, removed: 0 },
    { compact: true, removed: 0, mustCenter: true }
  ]
  for (let k = 0; k <= model.steps.length; k++) candidates.push({ compact: true, removed: k })

  let last: ToolbarLayout<Id> | null = null
  for (const c of candidates) {
    const hidden = new Set<Id>(model.steps.slice(0, c.removed).flat())
    const overflow = model.groups.flat(2).filter((id) => hidden.has(id) && !model.hideOnly.has(id))
    const width = (id: Id): number => (c.compact ? (m.compact[id] ?? m.full[id]) : m.full[id]) ?? 0

    const groupWidths = model.groups.map((segments, gi) => {
      const entries: number[] = gi === model.groups.length - 1 && m.lead ? [m.lead] : []
      for (const segment of segments) {
        const visible = segment.filter((id) => !hidden.has(id))
        if (visible.length === 0) continue
        if (entries.length > 0) entries.push(m.separator)
        for (const id of visible) entries.push(width(id))
      }
      if (gi === model.groups.length - 1 && overflow.length > 0) entries.push(m.more)
      return entries.length === 0 ? 0 : entries.reduce((a, b) => a + b, 0) + m.itemGap * (entries.length - 1)
    })

    const [left = 0, center = 0, right = 0] = groupWidths
    const gaps = m.groupGap * Math.max(0, groupWidths.length - 1)
    const centered = center + 2 * Math.max(left, right) + gaps <= m.available
    const fits = left + center + right + gaps <= m.available
    last = { compact: c.compact, hidden, overflow, centered, fits }
    if (c.mustCenter ? centered : fits) return last
  }
  return last ?? initialLayout()
}

export function sameLayout<Id extends string>(a: ToolbarLayout<Id>, b: ToolbarLayout<Id>): boolean {
  return (
    a.compact === b.compact &&
    a.centered === b.centered &&
    a.fits === b.fits &&
    a.hidden.size === b.hidden.size &&
    [...a.hidden].every((id) => b.hidden.has(id))
  )
}

/**
 * Splits a trailing key combination off a tooltip: "Find (Ctrl+F)" → label
 * "Find", shortcut "Ctrl+F". A single capital letter counts too: "Hand tool (H)".
 */
export function splitShortcut(text: string): { label: string; shortcut?: string } {
  const match = /^(.*\S)\s*[(（]([^()（）]*\+[^()（）]*|[A-Z])[)）]$/.exec(text)
  return match ? { label: match[1]!, shortcut: match[2]! } : { label: text }
}
