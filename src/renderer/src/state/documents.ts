/**
 * The open documents (tabs) and the active one (framework-free, unit tested;
 * the app's instance and React hooks are in documentStore.ts).
 *
 * Each document keeps its own bytes, path, name, undo/redo history and dirty
 * state. The raw bytes are the single source of truth: the viewer re-parses
 * the active document with PDF.js whenever `revision` changes, so an inactive
 * tab holds only its bytes and history, no parsed document or canvases.
 *
 * Tools keep working against "the active document": `getState()`, `edit()`,
 * `replaceBytes()`, `undo()` and `redo()` act on it, as they did when only one
 * document could be open. An edit stays bound to the document it started on,
 * so switching tabs while it runs never applies it to another document.
 *
 * Every content change is recorded in a bounded history of byte snapshots per
 * document (steps and bytes per document), and all histories together stay
 * under a global byte budget: inactive tabs give up their oldest steps first.
 * A document is dirty when its current version differs from the last saved one,
 * so undoing back to the saved state clears the dirty mark again.
 */
import { SnapshotHistory } from './history'
import { cycleTab, findByPath, moveTab, nextActiveAfterClose, pickHistoryTrim, tabByNumber } from './documentTabs'

export interface DocumentState {
  /** Id of the document (tab); null when nothing is open. */
  id: string | null
  /** Current document bytes; null when nothing is open. Treat as immutable. */
  bytes: Uint8Array | null
  /** Absolute path on disk, or null for unsaved/new documents. */
  path: string | null
  /** Display file name. */
  name: string
  /** True when bytes differ from what is on disk. */
  dirty: boolean
  /** Changes on every bytes change and when another document becomes active; use as a reload key. */
  revision: number
  /** Changes whenever another document becomes active (or the active one is closed). */
  openId: number
  canUndo: boolean
  canRedo: boolean
}

export interface TabInfo {
  id: string
  name: string
  path: string | null
  dirty: boolean
}

export interface TabsState {
  /** Open documents in tab order. */
  tabs: readonly TabInfo[]
  activeId: string | null
  /** Number of documents with unsaved changes. */
  dirtyCount: number
}

export interface DocumentLimits {
  /** Undo steps per document. */
  maxSteps: number
  /** History bytes per document. */
  maxBytes: number
  /** History bytes of all documents together. */
  maxTotalBytes: number
}

/** Undo history limits: whichever is reached first applies. */
export const HISTORY_MAX_STEPS = 30
export const HISTORY_MAX_BYTES = 512 * 1024 * 1024
/** All tabs together: about two documents' worth of full per-document history. */
export const HISTORY_MAX_TOTAL_BYTES = 1024 * 1024 * 1024

const DEFAULT_LIMITS: DocumentLimits = { maxSteps: HISTORY_MAX_STEPS, maxBytes: HISTORY_MAX_BYTES, maxTotalBytes: HISTORY_MAX_TOTAL_BYTES }

interface Snapshot {
  bytes: Uint8Array
  version: number
}

interface Entry {
  id: string
  bytes: Uint8Array
  path: string | null
  name: string
  history: SnapshotHistory<Snapshot>
  /** Version of the current bytes, and of the bytes last written to (or read from) disk. */
  version: number
  savedVersion: number
  revision: number
  /** Serializes edits so each one starts from the result of the previous one. */
  editQueue: Promise<unknown>
}

/** A version number no snapshot ever has (used when the saved bytes are no longer current). */
const NO_VERSION = -1

const EMPTY_STATE: DocumentState = {
  id: null,
  bytes: null,
  path: null,
  name: '',
  dirty: false,
  revision: 0,
  openId: 0,
  canUndo: false,
  canRedo: false
}

export function fileNameOf(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || path
}

/** Rejection reason of `edit()` when the document was closed or changed while the edit ran. */
export class StaleEditError extends Error {
  constructor() {
    super('The document changed while the edit was running')
    this.name = 'StaleEditError'
  }
}

export interface OpenResult {
  id: string
  /** True when the path was already open and that tab was activated instead. */
  existed: boolean
}

export type DocumentStore = ReturnType<typeof createDocumentStore>

export function createDocumentStore(limits: DocumentLimits = DEFAULT_LIMITS) {
  const entries = new Map<string, Entry>()
  let order: readonly string[] = []
  let activeId: string | null = null
  let state: DocumentState = EMPTY_STATE
  let tabsState: TabsState = { tabs: [], activeId: null, dirtyCount: 0 }
  const listeners = new Set<() => void>()
  let nextId = 1
  let nextVersion = 1
  let revisionCounter = 0
  let openCounter = 0

  const active = (): Entry | null => (activeId ? (entries.get(activeId) ?? null) : null)
  const isDirty = (e: Entry): boolean => e.version !== e.savedVersion

  function stateOf(e: Entry, openId: number): DocumentState {
    return {
      id: e.id,
      bytes: e.bytes,
      path: e.path,
      name: e.name,
      dirty: isDirty(e),
      revision: e.revision,
      openId,
      canUndo: e.history.canUndo,
      canRedo: e.history.canRedo
    }
  }

  /** Rebuilds the snapshots read by React and notifies; `switched` when the active document changed. */
  function emit(switched = false): void {
    if (switched) openCounter++
    const e = active()
    state = e ? stateOf(e, openCounter) : { ...EMPTY_STATE, revision: ++revisionCounter, openId: openCounter }
    const tabs = order.map((id) => {
      const x = entries.get(id)!
      return { id, name: x.name, path: x.path, dirty: isDirty(x) }
    })
    tabsState = { tabs, activeId, dirtyCount: tabs.filter((t) => t.dirty).length }
    listeners.forEach((l) => l())
  }

  /** Keeps all histories together under the global budget (inactive tabs first). */
  function trimTotal(): void {
    for (;;) {
      const usage = order.map((id) => {
        const h = entries.get(id)!.history
        return { id, bytes: h.byteSize, ...h.depth }
      })
      const total = usage.reduce((sum, u) => sum + u.bytes, 0)
      if (total <= limits.maxTotalBytes) return
      const victim = pickHistoryTrim(usage, activeId)
      if (!victim || !entries.get(victim)!.history.dropOldest(victim === activeId)) return
    }
  }

  function add(bytes: Uint8Array, path: string | null, name: string, saved: boolean): string {
    const id = `doc-${nextId++}`
    const version = nextVersion++
    entries.set(id, {
      id,
      bytes,
      path,
      name,
      history: new SnapshotHistory<Snapshot>({ maxSteps: limits.maxSteps, maxBytes: limits.maxBytes }, (s) => s.bytes.byteLength),
      version,
      savedVersion: saved ? version : NO_VERSION,
      revision: ++revisionCounter,
      editQueue: Promise.resolve()
    })
    order = [...order, id]
    activeId = id
    emit(true)
    return id
  }

  function replaceOn(e: Entry, bytes: Uint8Array): void {
    e.history.record({ bytes: e.bytes, version: e.version })
    e.version = nextVersion++
    e.bytes = bytes
    e.revision = ++revisionCounter
    trimTotal()
    emit()
  }

  function restore(e: Entry, snapshot: Snapshot): void {
    e.version = snapshot.version
    e.bytes = snapshot.bytes
    e.revision = ++revisionCounter
    emit()
  }

  const store = {
    /** The active document (an empty state when nothing is open). */
    getState: (): DocumentState => state,
    /** Tab list, active id and dirty count; a new object only when something changed. */
    getTabs: (): TabsState => tabsState,

    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    /** State of any open document (e.g. to save a background tab); null when it is not open. */
    getDocument(id: string | null | undefined): DocumentState | null {
      const e = id ? entries.get(id) : undefined
      return e ? stateOf(e, e.id === activeId ? openCounter : -1) : null
    },

    /** Id of the open document with this path, if any. */
    findByPath(path: string | null | undefined): string | null {
      return findByPath([...entries.values()], path)?.id ?? null
    },

    /**
     * Opens a file in a new tab and activates it. A path that is already open
     * activates that tab instead (its content, and any unsaved changes, stay).
     */
    open(bytes: Uint8Array, path: string | null, name?: string): OpenResult {
      const existing = store.findByPath(path)
      if (existing) {
        store.activate(existing)
        return { id: existing, existed: true }
      }
      return { id: add(bytes, path, name ?? (path ? fileNameOf(path) : ''), true), existed: false }
    },

    /**
     * Opens a document that exists only in memory (e.g. a scan) in a new tab:
     * no path, an empty history, and unsaved until it is saved with Save As.
     */
    openUnsaved(bytes: Uint8Array, name: string): string {
      return add(bytes, null, name, false)
    },

    activate(id: string): void {
      if (id === activeId || !entries.has(id)) return
      activeId = id
      emit(true)
    },

    /** Activates the tab `step` places away, wrapping around. */
    activateNext(step: number): void {
      const id = cycleTab(order, activeId, step)
      if (id) store.activate(id)
    },

    /** Ctrl+1..8: that tab; Ctrl+9: the last one. */
    activateNumber(digit: number): void {
      const id = tabByNumber(order, digit)
      if (id) store.activate(id)
    },

    /** Moves a tab to position `to` in the tab order. */
    moveTab(id: string, to: number): void {
      const next = moveTab(order, id, to)
      if (next === order) return
      order = next
      emit()
    },

    /** Closes a document without asking (the caller has resolved unsaved changes). */
    closeDocument(id: string): void {
      const e = entries.get(id)
      if (!e) return
      const nextActive = nextActiveAfterClose(order, id, activeId)
      e.history.clear()
      entries.delete(id)
      order = order.filter((x) => x !== id)
      const switched = nextActive !== activeId
      activeId = nextActive
      emit(switched)
    },

    /** Closes the active document. */
    close(): void {
      if (activeId) store.closeDocument(activeId)
    },

    /** Replaces the active document's content (after an edit) and records an undo step. */
    replaceBytes(bytes: Uint8Array): void {
      const e = active()
      if (e) replaceOn(e, bytes)
    },

    /**
     * Runs `operation` on the active document's bytes and applies the result
     * to that same document as one undo step. Edits of a document are queued:
     * each starts from the result of the previous one. Rejects with
     * StaleEditError if the document was closed or changed in the meantime
     * (undo/redo pressed), so no work is applied twice. Switching tabs does
     * not cancel it: the edit lands on the document it started on.
     */
    edit(operation: (bytes: Uint8Array) => Promise<Uint8Array>): Promise<void> {
      const e = active()
      if (!e) return Promise.reject(new StaleEditError())
      const run = async (): Promise<void> => {
        if (entries.get(e.id) !== e) throw new StaleEditError()
        const bytes = e.bytes
        const result = await operation(bytes)
        if (entries.get(e.id) !== e || e.bytes !== bytes) throw new StaleEditError()
        replaceOn(e, result)
      }
      const task = e.editQueue.then(run, run)
      e.editQueue = task.catch(() => undefined)
      return task
    },

    undo(): void {
      const e = active()
      const snapshot = e?.history.undo({ bytes: e.bytes, version: e.version })
      if (e && snapshot) restore(e, snapshot)
    },

    redo(): void {
      const e = active()
      const snapshot = e?.history.redo({ bytes: e.bytes, version: e.version })
      if (e && snapshot) restore(e, snapshot)
    },

    /**
     * Records a successful save of `savedBytes` (default: the current bytes) of
     * document `id` (default: the active one) to `path`. The history is kept,
     * so changes can still be undone after saving.
     */
    markSaved(path: string, savedBytes?: Uint8Array | null, id: string | null = activeId): void {
      const e = id ? entries.get(id) : undefined
      if (!e) return
      // If an edit landed while writing, the file on disk is not the current version.
      e.savedVersion = savedBytes === undefined || savedBytes === e.bytes ? e.version : NO_VERSION
      e.path = path
      e.name = fileNameOf(path)
      emit()
    },

    /** History bytes of all documents together (for tests and diagnostics). */
    historyBytes(): number {
      let total = 0
      for (const e of entries.values()) total += e.history.byteSize
      return total
    }
  }
  return store
}
