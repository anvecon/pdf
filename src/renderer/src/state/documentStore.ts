/**
 * Minimal external store for the currently open document.
 *
 * The raw bytes are the single source of truth: the viewer re-parses them with
 * PDF.js whenever `revision` changes. Editing code produces new bytes (e.g.
 * with the pdf-edit core) through `edit()`, or calls `replaceBytes()` directly.
 *
 * Every content change is recorded in a bounded undo/redo history of byte
 * snapshots. Each snapshot carries a version number; the document is dirty
 * when the current version differs from the last saved one, so undoing back
 * to the saved state clears the dirty mark again.
 */
import { useSyncExternalStore } from 'react'
import { SnapshotHistory } from './history'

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
  canUndo: boolean
  canRedo: boolean
}

/** Undo history limits: whichever is reached first applies. */
export const HISTORY_MAX_STEPS = 30
export const HISTORY_MAX_BYTES = 512 * 1024 * 1024

interface Snapshot {
  bytes: Uint8Array
  version: number
}

type Listener = () => void

/** A version number no snapshot ever has (used when the saved bytes are no longer current). */
const NO_VERSION = -1

let state: DocumentState = {
  bytes: null,
  path: null,
  name: '',
  dirty: false,
  revision: 0,
  openId: 0,
  canUndo: false,
  canRedo: false
}
const listeners = new Set<Listener>()

const history = new SnapshotHistory<Snapshot>(
  { maxSteps: HISTORY_MAX_STEPS, maxBytes: HISTORY_MAX_BYTES },
  (s) => s.bytes.byteLength
)
/** Version of the current bytes, and of the bytes last written to (or read from) disk. */
let version = 0
let savedVersion = 0
let nextVersion = 1
/** Serializes edits so each one starts from the result of the previous one. */
let editQueue: Promise<unknown> = Promise.resolve()

function set(next: Partial<DocumentState>): void {
  state = {
    ...state,
    ...next,
    dirty: version !== savedVersion,
    canUndo: history.canUndo,
    canRedo: history.canRedo
  }
  listeners.forEach((l) => l())
}

function restore(snapshot: Snapshot): void {
  version = snapshot.version
  set({ bytes: snapshot.bytes, revision: state.revision + 1 })
}

export function fileNameOf(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || path
}

/** Rejection reason of `edit()` when the document was closed or replaced while the edit ran. */
export class StaleEditError extends Error {
  constructor() {
    super('The document changed while the edit was running')
    this.name = 'StaleEditError'
  }
}

export const documentStore = {
  getState: (): DocumentState => state,

  subscribe(listener: Listener): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },

  /** Loads a freshly opened file and starts a new, empty history. */
  open(bytes: Uint8Array, path: string | null, name?: string): void {
    history.clear()
    version = savedVersion = nextVersion++
    set({
      bytes,
      path,
      name: name ?? (path ? fileNameOf(path) : ''),
      revision: state.revision + 1,
      openId: state.openId + 1
    })
  },

  /**
   * Opens a document that exists only in memory (e.g. a scan): no path, an
   * empty history, and marked as unsaved until it is saved with Save As.
   */
  openUnsaved(bytes: Uint8Array, name: string): void {
    history.clear()
    version = nextVersion++
    savedVersion = NO_VERSION
    set({ bytes, path: null, name, revision: state.revision + 1, openId: state.openId + 1 })
  },

  /** Replaces the document content (after an edit) and records an undo step. */
  replaceBytes(bytes: Uint8Array): void {
    if (state.bytes) history.record({ bytes: state.bytes, version })
    version = nextVersion++
    set({ bytes, revision: state.revision + 1 })
  },

  /**
   * Runs `operation` on the current bytes and applies the result as one undo
   * step. Edits are queued: each starts from the result of the previous one.
   * Rejects with StaleEditError if the document changed in the meantime
   * (another file opened, undo/redo pressed), so no work is applied twice.
   */
  edit(operation: (bytes: Uint8Array) => Promise<Uint8Array>): Promise<void> {
    const run = async (): Promise<void> => {
      const { bytes } = state
      if (!bytes) throw new StaleEditError()
      const result = await operation(bytes)
      if (state.bytes !== bytes) throw new StaleEditError()
      documentStore.replaceBytes(result)
    }
    const task = editQueue.then(run, run)
    editQueue = task.catch(() => undefined)
    return task
  },

  undo(): void {
    if (!state.bytes) return
    const snapshot = history.undo({ bytes: state.bytes, version })
    if (snapshot) restore(snapshot)
  },

  redo(): void {
    if (!state.bytes) return
    const snapshot = history.redo({ bytes: state.bytes, version })
    if (snapshot) restore(snapshot)
  },

  /**
   * Records a successful save of `savedBytes` (default: the current bytes) to
   * `path`. The history is kept, so changes can still be undone after saving.
   */
  markSaved(path: string, savedBytes: Uint8Array | null = state.bytes): void {
    // If an edit landed while writing, the file on disk is not the current version.
    savedVersion = savedBytes === state.bytes ? version : NO_VERSION
    set({ path, name: fileNameOf(path) })
  },

  close(): void {
    history.clear()
    version = savedVersion = nextVersion++
    set({ bytes: null, path: null, name: '', revision: state.revision + 1, openId: state.openId + 1 })
  }
}

export function useDocumentState(): DocumentState {
  return useSyncExternalStore(documentStore.subscribe, documentStore.getState)
}
