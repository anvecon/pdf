/**
 * Shared page selection of the open document (see selection.ts for the model).
 * Cleared automatically when a different file is opened.
 */
import { useSyncExternalStore } from 'react'
import { documentStore } from './documentStore'
import { EMPTY_SELECTION, clampSelection, clickPage, selectAll, type ClickModifiers, type PageSelection } from './selection'

let selection: PageSelection = EMPTY_SELECTION
const listeners = new Set<() => void>()

function set(next: PageSelection): void {
  if (next === selection) return
  selection = next
  listeners.forEach((l) => l())
}

let lastOpenId = documentStore.getState().openId
documentStore.subscribe(() => {
  const { openId } = documentStore.getState()
  if (openId !== lastOpenId) {
    lastOpenId = openId
    set(EMPTY_SELECTION)
  }
})

export const selectionStore = {
  getState: (): PageSelection => selection,

  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },

  click(index: number, modifiers?: ClickModifiers): void {
    set(clickPage(selection, index, modifiers))
  },

  selectAll(pageCount: number): void {
    set(selectAll(pageCount, selection.anchor))
  },

  /** Selects exactly `pages` (e.g. pages just moved or inserted); the first becomes the anchor. */
  select(pages: readonly number[]): void {
    const sorted = [...new Set(pages)].sort((a, b) => a - b)
    set(sorted.length > 0 ? { pages: sorted, anchor: sorted[0]! } : EMPTY_SELECTION)
  },

  clear(): void {
    if (selection.pages.length > 0 || selection.anchor !== null) set(EMPTY_SELECTION)
  },

  /** Keeps the selection valid after the page count changed. */
  clamp(pageCount: number): void {
    set(clampSelection(selection, pageCount))
  }
}

export function useSelection(): PageSelection {
  return useSyncExternalStore(selectionStore.subscribe, selectionStore.getState)
}
