import { extname, resolve } from 'node:path'

export function isPdfPath(p: string): boolean {
  return extname(p).toLowerCase() === '.pdf'
}

/** All existing .pdf paths on a command line, in order; relative paths are resolved against `cwd`. */
export function pdfsFromArgv(argv: readonly string[], cwd: string, exists: (path: string) => boolean): string[] {
  // Skip the executable (and the app path in dev: `electron .`)
  return argv
    .slice(1)
    .filter((arg) => arg && !arg.startsWith('-') && isPdfPath(arg))
    .map((arg) => resolve(cwd, arg))
    .filter(exists)
}

/**
 * Files waiting to be opened as tabs. With several PDFs selected, Explorer starts one process per
 * file, so the paths arrive as separate second-instance events, often before the window exists or
 * its renderer listens. They wait here until `setReady(true)` and are then delivered one at a
 * time, in arrival order.
 */
export class OpenQueue {
  private paths: string[] = []
  private ready = false
  private running = false

  /** `deliver` reads one file and hands it to the renderer; it reports its own errors. */
  constructor(private readonly deliver: (path: string) => Promise<void>) {}

  add(paths: readonly string[]): void {
    this.paths.push(...paths)
    void this.drain()
  }

  setReady(ready: boolean): void {
    this.ready = ready
    void this.drain()
  }

  private async drain(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      while (this.ready && this.paths.length > 0) {
        try {
          await this.deliver(this.paths.shift()!)
        } catch {
          // One failed file must not hold back the others.
        }
      }
    } finally {
      this.running = false
    }
  }
}
