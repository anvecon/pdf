/**
 * Bounded undo/redo stack of immutable snapshots (framework-free, unit tested).
 *
 * The caller owns the *current* snapshot; the history only keeps what lies
 * behind it (undo) and ahead of it (redo). Two limits keep memory in check:
 * a maximum number of undo steps and a byte budget shared by both stacks.
 * When over budget the oldest undo steps are dropped first, then the
 * farthest redo steps, but the most recent undo step is always kept so a
 * single large edit can still be undone.
 */

export interface HistoryLimits {
  /** Maximum number of undo steps kept. */
  maxSteps: number
  /** Byte budget for all stored snapshots (undo + redo). */
  maxBytes: number
}

export class SnapshotHistory<T> {
  private past: T[] = []
  private future: T[] = []

  constructor(
    private readonly limits: HistoryLimits,
    private readonly sizeOf: (snapshot: T) => number
  ) {}

  get canUndo(): boolean {
    return this.past.length > 0
  }

  get canRedo(): boolean {
    return this.future.length > 0
  }

  /** Number of undo / redo steps currently stored. */
  get depth(): { undo: number; redo: number } {
    return { undo: this.past.length, redo: this.future.length }
  }

  /** Records `previous` (the snapshot being replaced) as an undo step and discards the redo stack. */
  record(previous: T): void {
    this.past.push(previous)
    this.future = []
    this.trim()
  }

  /** Returns the snapshot to restore, storing `current` for redo; null when there is nothing to undo. */
  undo(current: T): T | null {
    const previous = this.past.pop()
    if (previous === undefined) return null
    this.future.push(current)
    this.trim()
    return previous
  }

  /** Returns the snapshot to restore, storing `current` for undo; null when there is nothing to redo. */
  redo(current: T): T | null {
    const next = this.future.pop()
    if (next === undefined) return null
    this.past.push(current)
    this.trim()
    return next
  }

  clear(): void {
    this.past = []
    this.future = []
  }

  /** Bytes held by all stored snapshots (undo + redo). */
  get byteSize(): number {
    let total = 0
    for (const s of this.past) total += this.sizeOf(s)
    for (const s of this.future) total += this.sizeOf(s)
    return total
  }

  /**
   * Drops one step for an outside budget (e.g. all documents together): the
   * oldest undo step, else the redo step farthest from the present. With
   * `keepNewestUndo` the most recent undo step survives. False when nothing
   * could be dropped.
   */
  dropOldest(keepNewestUndo = false): boolean {
    if (this.past.length > (keepNewestUndo ? 1 : 0)) {
      this.past.shift()
      return true
    }
    if (this.future.length > 0) {
      this.future.shift()
      return true
    }
    return false
  }

  private trim(): void {
    while (this.past.length > this.limits.maxSteps) this.past.shift()
    let total = 0
    for (const s of this.past) total += this.sizeOf(s)
    for (const s of this.future) total += this.sizeOf(s)
    // Oldest undo steps go first; the newest undo step always survives.
    while (total > this.limits.maxBytes && this.past.length > 1) total -= this.sizeOf(this.past.shift() as T)
    // Then the redo steps farthest from the present (bottom of the stack).
    while (total > this.limits.maxBytes && this.future.length > 0) total -= this.sizeOf(this.future.shift() as T)
  }
}
