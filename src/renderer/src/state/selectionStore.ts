/**
 * Page selection of the active document (see selection.ts for the model).
 * Each open document keeps its own selection: switching tabs restores it,
 * closing a tab forgets it, and a newly opened document starts empty.
 */
import { useSyncExternalStore } from 'react'
import { documentStore } from './documentStore'
import type { DocumentStore } from './documents'
import { EMPTY_SELECTION, clampSelection, clickPage, selectAll, type ClickModifiers, type PageSelection } from './selection'

export function createSelectionStore(documents: Pick<DocumentStore, 'getTabs' | 'subscribe'>) {
  let selection: PageSelection = EMPTY_SELECTION
  /** Selections of the inactive documents. */
  const saved = new Map<string, PageSelection>()
  const listeners = new Set<() => void>()
  let activeId = documents.getTabs().activeId

  function set(next: PageSelection): void {
    if (next === selection) return
    selection = next
    listeners.forEach((l) => l())
  }

  documents.subscribe(() => {
    const { tabs, activeId: nextId } = documents.getTabs()
    if (nextId === activeId) return
    if (activeId && tabs.some((t) => t.id === activeId)) saved.set(activeId, selection)
    for (const id of saved.keys()) if (!tabs.some((t) => t.id === id)) saved.delete(id)
    activeId = nextId
    const restored = (nextId && saved.get(nextId)) || EMPTY_SELECTION
    if (nextId) saved.delete(nextId)
    set(restored)
  })

  return {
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
}

export const selectionStore = createSelectionStore(documentStore)

export function useSelection(): PageSelection {
  return useSyncExternalStore(selectionStore.subscribe, selectionStore.getState)
}
