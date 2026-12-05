/**
 * Page selection model (pure functions, unit tested). Used by the thumbnail
 * panel and by every page operation that acts on "the selected pages"
 * (rotate today; delete, move, crop, extract later).
 *
 * Indices are 0-based, like the pdf-edit core. A selection is immutable:
 * every function returns a new value.
 */

export interface PageSelection {
  /** Selected page indices, ascending, without duplicates. */
  readonly pages: readonly number[]
  /**
   * Fixed end of Shift+click ranges: the last page clicked without Shift.
   * Null when nothing has been clicked yet.
   */
  readonly anchor: number | null
}

export const EMPTY_SELECTION: PageSelection = Object.freeze({ pages: Object.freeze([]) as readonly number[], anchor: null })

export interface ClickModifiers {
  /** Ctrl (or Cmd on macOS): toggle a single page. */
  toggle?: boolean
  /** Shift: select the range from the anchor to the clicked page. */
  range?: boolean
}

function sortedUnique(indices: Iterable<number>): number[] {
  return [...new Set(indices)].sort((a, b) => a - b)
}

function rangeOf(a: number, b: number): number[] {
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  return Array.from({ length: hi - lo + 1 }, (_, k) => lo + k)
}

/**
 * Applies a click on page `index` the way file managers do:
 * - plain click: select only that page;
 * - Ctrl+click: toggle that page, keep the rest;
 * - Shift+click: select anchor..index (replacing the selection);
 * - Ctrl+Shift+click: add anchor..index to the selection.
 * The anchor moves to the clicked page except on Shift+click.
 */
export function clickPage(selection: PageSelection, index: number, modifiers: ClickModifiers = {}): PageSelection {
  const { toggle = false, range = false } = modifiers
  if (range && selection.anchor !== null) {
    const span = rangeOf(selection.anchor, index)
    return { pages: sortedUnique(toggle ? [...selection.pages, ...span] : span), anchor: selection.anchor }
  }
  if (toggle) {
    const pages = selection.pages.includes(index) ? selection.pages.filter((p) => p !== index) : sortedUnique([...selection.pages, index])
    return { pages, anchor: index }
  }
  return { pages: [index], anchor: index }
}

/** Selects every page of a `pageCount`-page document. */
export function selectAll(pageCount: number, anchor: number | null = null): PageSelection {
  if (pageCount <= 0) return EMPTY_SELECTION
  return { pages: rangeOf(0, pageCount - 1), anchor: anchor ?? 0 }
}

/** Drops indices that no longer exist after the document shrank to `pageCount` pages. */
export function clampSelection(selection: PageSelection, pageCount: number): PageSelection {
  const pages = selection.pages.filter((i) => i < pageCount)
  const anchor = selection.anchor !== null && selection.anchor < pageCount ? selection.anchor : null
  if (pages.length === selection.pages.length && anchor === selection.anchor) return selection
  return { pages, anchor }
}

export function isSelected(selection: PageSelection, index: number): boolean {
  return selection.pages.includes(index)
}

/**
 * The pages an operation should act on: the selection, or the current page
 * (0-based) when nothing is selected.
 */
export function targetPages(selection: PageSelection, currentIndex: number): number[] {
  return selection.pages.length > 0 ? [...selection.pages] : [currentIndex]
}
