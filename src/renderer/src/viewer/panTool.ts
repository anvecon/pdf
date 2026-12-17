/**
 * Pure logic of the viewer tools: tool state (select, hand, annotate) and the
 * mapping from pointer movement to scroll position. No DOM; see PdfViewer.tsx
 * and App.tsx.
 *
 * Tools:
 *   - `select` (V): a left drag selects text, a click selects the page.
 *   - `hand` (H): a left drag scrolls the view, a click still selects the page.
 *   - Holding Space is a temporary hand on top of any tool, also over the
 *     editing tools; releasing it brings back the tool underneath.
 *   - The editing tools (crop, image placement, stamp picking) own the left
 *     button while active and take precedence over the chosen base tool, which
 *     comes back when they end. Choosing select or hand ends crop and stamp
 *     picking (modes without pending content), but never a pending image
 *     placement, which must be applied or cancelled explicitly.
 *   - An annotate tool (highlight, rectangle, ellipse, arrow, line, pen) draws
 *     with the left button. It sits on top of the base tool and stays active
 *     after each drawing until Esc, V/H, or a base tool is chosen; then the base
 *     tool is back. Starting crop, stamp picking or an image placement ends it.
 *     A pending placement still owns the pointer first (editing beats annotate).
 *   - The middle button always pans, in any tool.
 */

import { VIEWER_TOOLS, type ViewerTool } from '../../../shared/settings'

export const BASE_TOOLS = VIEWER_TOOLS
export type BaseTool = ViewerTool

/** Markup tools; each draws one kind of PDF annotation. */
export const ANNOTATE_TOOLS = ['highlight', 'rectangle', 'ellipse', 'arrow', 'line', 'ink'] as const
export type AnnotateTool = (typeof ANNOTATE_TOOLS)[number]

/** Editing tool that currently owns the pointer, if any. */
export type EditingTool = 'crop' | 'place' | 'pick'

export interface ToolState {
  /** The chosen tool (toolbar button, H/V, default from the settings). */
  readonly base: BaseTool
  /** Space is held: temporary hand. */
  readonly space: boolean
  /** Active markup tool on top of the base tool, if any. */
  readonly annotate: AnnotateTool | null
}

export type ToolAction =
  | { type: 'choose'; tool: BaseTool }
  | { type: 'toggleHand' }
  | { type: 'spaceDown' }
  | { type: 'spaceUp' }
  /** Picks a markup tool (it replaces another markup tool). */
  | { type: 'annotate'; tool: AnnotateTool }
  /** Ends the markup tool (Esc, Done, another editing tool started). */
  | { type: 'endAnnotate' }
  /** Back to the default tool (app start, a file is opened). */
  | { type: 'reset'; tool: BaseTool }

export function initialToolState(base: BaseTool): ToolState {
  return { base, space: false, annotate: null }
}

export function toolReducer(state: ToolState, action: ToolAction): ToolState {
  switch (action.type) {
    case 'choose':
      // Choosing select or hand also puts the markup tool away.
      return state.base === action.tool && !state.annotate ? state : { ...state, base: action.tool, annotate: null }
    case 'toggleHand':
      return { ...state, base: state.base === 'hand' && !state.annotate ? 'select' : 'hand', annotate: null }
    case 'spaceDown':
      return state.space ? state : { ...state, space: true }
    case 'spaceUp':
      return state.space ? { ...state, space: false } : state
    case 'annotate':
      return state.annotate === action.tool ? state : { ...state, annotate: action.tool }
    case 'endAnnotate':
      return state.annotate ? { ...state, annotate: null } : state
    case 'reset':
      return { base: action.tool, space: false, annotate: null }
  }
}

/** What a left drag does now: pan, select text, draw a markup, or belong to the editing tool. */
export function effectiveTool(state: ToolState, editing: EditingTool | null): BaseTool | 'edit' | 'annotate' {
  if (state.space) return 'hand'
  if (editing) return 'edit'
  if (state.annotate) return 'annotate'
  return state.base
}

/** Whether choosing a markup tool ends the active editing tool (same rule as choosing select or hand). */
export function annotateEndsEditing(editing: EditingTool | null): boolean {
  return choosingEndsEditing(editing)
}

/** Whether choosing select or hand ends the active editing tool (crop and stamp picking do, a pending placement does not). */
export function choosingEndsEditing(editing: EditingTool | null): boolean {
  return editing === 'crop' || editing === 'pick'
}

/** Pointer movement (px) above which a press is a drag, not a click. */
export const CLICK_SLOP = 4

export interface ScrollPos {
  readonly left: number
  readonly top: number
}

export interface ScrollLimits {
  /** scrollWidth - clientWidth */
  readonly maxLeft: number
  /** scrollHeight - clientHeight */
  readonly maxTop: number
}

const clamp = (v: number, max: number): number => Math.min(Math.max(v, 0), Math.max(0, max))

/**
 * Scroll position for a pan gesture: the content follows the pointer 1:1, so
 * moving the pointer right/down by d scrolls left/up by d from where the
 * gesture started. Clamped to the scrollable range.
 */
export function panScroll(start: ScrollPos, dx: number, dy: number, limits: ScrollLimits): ScrollPos {
  return { left: clamp(start.left - dx, limits.maxLeft), top: clamp(start.top - dy, limits.maxTop) }
}

/** Whether a press moved far enough to count as a drag. */
export function isDrag(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > CLICK_SLOP
}

/** Longest Space press (ms) that still counts as a tap (page down) when no drag happened. */
export const SPACE_TAP_MS = 300

/** Space released: a short press without a pan pages down (Shift: up), like the browser's own Space. */
export function isSpaceTap(heldMs: number, panned: boolean): boolean {
  return !panned && heldMs <= SPACE_TAP_MS
}

/** Distance of one Space page step, like Chromium: most of the viewport, keeping a little overlap. */
export function pageStep(clientHeight: number): number {
  return Math.max(clientHeight * 0.875, clientHeight - 40)
}

/**
 * Whether a key event is the single-letter shortcut `letter` (lower case). A
 * Latin key character decides; with a non-Latin layout (Russian, Kazakh…) the
 * physical key of the US layout is used, so H and V work in every language.
 */
export function isLetterKey(key: string, code: string, letter: string): boolean {
  if (/^[a-z]$/i.test(key)) return key.toLowerCase() === letter
  return code === `Key${letter.toUpperCase()}`
}

/**
 * The key of a Ctrl shortcut in lower case, by the same rule as
 * {@link isLetterKey}: a Latin key character as typed, else for a letter key
 * of a non-Latin layout the US letter of that physical key (Russian "з" on
 * the P key → "p"); anything else is `key` lower-cased ("+", "0", "tab").
 */
export function shortcutKey(key: string, code: string): string {
  if (/^[a-z]$/i.test(key)) return key.toLowerCase()
  const m = /^Key([A-Z])$/.exec(code)
  return m ? (m[1] as string).toLowerCase() : key.toLowerCase()
}
