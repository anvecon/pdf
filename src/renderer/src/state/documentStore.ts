/**
 * Minimal external store for the currently open document.
 *
 * The raw bytes are the single source of truth: the viewer re-parses them with
 * PDF.js whenever `revision` changes. Editing code can produce new bytes
 * (e.g. with pdf-lib) and call `replaceBytes()` to update and re-render.
 */
import { useSyncExternalStore } from 'react'

export interface DocumentState {
  /** Current document bytes; null when nothing is open. Treat as immutable. */
  bytes: Uint8Array | null
  /** Absolute path on disk, or null for unsaved/new documents. */
  path: string | null
  /** Display file name. */
  name: string
  /** True when bytes differ from what is on disk. */
  dirty: boolean
  /** Increments on every bytes change; use as a reload key. */
  revision: number
  /** Increments only when a different file is opened (resets view position). */
  openId: number
}

type Listener = () => void

let state: DocumentState = { bytes: null, path: null, name: '', dirty: false, revision: 0, openId: 0 }
const listeners = new Set<Listener>()

function set(next: Partial<DocumentState>): void {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}

export function fileNameOf(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || path
}

export const documentStore = {
  getState: (): DocumentState => state,

  subscribe(listener: Listener): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },

  /** Loads a freshly opened file. */
  open(bytes: Uint8Array, path: string | null, name?: string): void {
    set({
      bytes,
      path,
      name: name ?? (path ? fileNameOf(path) : ''),
      dirty: false,
      revision: state.revision + 1,
      openId: state.openId + 1
    })
  },

  /** Replaces the document content (after an edit). Marks the doc dirty by default. */
  replaceBytes(bytes: Uint8Array, options: { markDirty?: boolean } = {}): void {
    set({ bytes, dirty: options.markDirty ?? true, revision: state.revision + 1 })
  },

  /** Records a successful save to `path`. */
  markSaved(path: string): void {
    set({ path, name: fileNameOf(path), dirty: false })
  },

  close(): void {
    set({ bytes: null, path: null, name: '', dirty: false, revision: state.revision + 1, openId: state.openId + 1 })
  }
}

export function useDocumentState(): DocumentState {
  return useSyncExternalStore(documentStore.subscribe, documentStore.getState)
}
