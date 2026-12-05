/**
 * The app's open documents (see documents.ts for the model) and React hooks.
 * `documentStore.getState()` is the active document; tools edit it through
 * `edit()` / `replaceBytes()` and `undo()` / `redo()`.
 */
import { useSyncExternalStore } from 'react'
import { createDocumentStore, type DocumentState, type TabsState } from './documents'

export { fileNameOf, StaleEditError, HISTORY_MAX_BYTES, HISTORY_MAX_STEPS, HISTORY_MAX_TOTAL_BYTES } from './documents'
export type { DocumentState, TabInfo, TabsState } from './documents'

export const documentStore = createDocumentStore()

/** The active document. */
export function useDocumentState(): DocumentState {
  return useSyncExternalStore(documentStore.subscribe, documentStore.getState)
}

/** The tab list, the active tab and the number of documents with unsaved changes. */
export function useDocumentTabs(): TabsState {
  return useSyncExternalStore(documentStore.subscribe, documentStore.getTabs)
}
