/**
 * Bookkeeping of the pane images (pure, unit tested with fakes): each
 * wanted key is made once, one at a time by default, and released as soon
 * as it is no longer wanted (page removed or delivered) or the store is
 * disposed (dialog closed). A result that arrives for a key no longer
 * wanted is released at once. `make` may resolve null (no image: a device
 * PDF page) or throw (treated as null); neither is retried while the key
 * stays wanted.
 */

export interface ThumbStoreOptions<S, T> {
  make(source: S): Promise<T | null>
  release(value: T): void
  /** Called after a value was stored or released (the UI re-renders). */
  onChange(): void
  /** Images made at the same time (default 1). */
  concurrency?: number
}

export interface ThumbRequest<S> {
  key: string
  source: S
}

export class ThumbStore<S, T> {
  private readonly opts: ThumbStoreOptions<S, T>
  private readonly done = new Map<string, T | null>()
  private readonly running = new Set<string>()
  private queue: ThumbRequest<S>[] = []
  private wanted = new Set<string>()
  /** Bumped by dispose: results of older runs are released on arrival. */
  private gen = 0

  constructor(opts: ThumbStoreOptions<S, T>) {
    this.opts = opts
  }

  /**
   * The keys to keep, in priority order. With `create` false nothing new is
   * started (only kept or dropped); queued requests that have not started
   * are dropped too and come back with the next call that creates.
   */
  want(requests: readonly ThumbRequest<S>[], create = true): void {
    this.wanted = new Set(requests.map((r) => r.key))
    let changed = false
    for (const [key, value] of this.done) {
      if (this.wanted.has(key)) continue
      this.done.delete(key)
      if (value !== null) this.opts.release(value)
      changed = true
    }
    if (create) {
      const queued = new Set<string>()
      const queue: ThumbRequest<S>[] = []
      for (const r of requests) {
        if (this.done.has(r.key) || this.running.has(r.key) || queued.has(r.key)) continue
        queued.add(r.key)
        queue.push(r)
      }
      this.queue = queue
    } else {
      this.queue = []
    }
    if (changed) this.opts.onChange()
    this.pump()
  }

  /** The image: undefined while not made yet, null when there is none. */
  get(key: string): T | null | undefined {
    return this.done.get(key)
  }

  /** Images held now (for diagnostics and tests). */
  get size(): number {
    let n = 0
    for (const v of this.done.values()) if (v !== null) n++
    return n
  }

  /** Releases everything; results still being made are released when they arrive. The store stays usable. */
  dispose(): void {
    this.gen++
    this.wanted = new Set()
    this.queue = []
    for (const value of this.done.values()) if (value !== null) this.opts.release(value)
    this.done.clear()
    this.running.clear()
  }

  private pump(): void {
    const limit = Math.max(1, this.opts.concurrency ?? 1)
    while (this.running.size < limit) {
      const next = this.queue.shift()
      if (!next) return
      void this.run(next)
    }
  }

  private async run(req: ThumbRequest<S>): Promise<void> {
    const gen = this.gen
    this.running.add(req.key)
    let value: T | null = null
    try {
      value = await this.opts.make(req.source)
    } catch {
      value = null
    }
    if (gen !== this.gen) {
      if (value !== null) this.opts.release(value)
      return
    }
    this.running.delete(req.key)
    if (!this.wanted.has(req.key)) {
      if (value !== null) this.opts.release(value)
    } else {
      this.done.set(req.key, value)
      this.opts.onChange()
    }
    this.pump()
  }
}
