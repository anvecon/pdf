/** Runs `composePrintPdf` (or `composeManualDuplex`) in a Web Worker with progress and cancellation. */
import type { ComposeOptions, ComposeResult, SheetInfo } from '@core/print/compose'
import type { ManualDuplexOptions } from '@core/print/duplex'

export interface ComposeRequest {
  bytes: Uint8Array
  options: ComposeOptions
  /** Manual two-sided: build fronts and backs (options.indices are then plain page indices). */
  manual?: ManualDuplexOptions
}

export interface ManualComposeResult {
  fronts: ComposeResult
  /** null when there is no back pass (one printed page). */
  backs: ComposeResult | null
}

export type ComposeResponse =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; bytes: Uint8Array; sheets: SheetInfo[]; backs?: { bytes: Uint8Array; sheets: SheetInfo[] } | null }
  | { type: 'error'; encrypted: boolean; message: string }

export class ComposeError extends Error {
  constructor(
    message: string,
    readonly encrypted: boolean
  ) {
    super(message)
    this.name = 'ComposeError'
  }
}

export function composeInWorker(
  bytes: Uint8Array,
  options: ComposeOptions,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal
): Promise<ComposeResult> {
  return runWorker(bytes, options, undefined, onProgress, signal).then((r) => r.fronts)
}

export function composeManualInWorker(
  bytes: Uint8Array,
  options: ComposeOptions & { indices: readonly number[] },
  manual: ManualDuplexOptions,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal
): Promise<ManualComposeResult> {
  return runWorker(bytes, options, manual, onProgress, signal)
}

function runWorker(
  bytes: Uint8Array,
  options: ComposeOptions,
  manual: ManualDuplexOptions | undefined,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal
): Promise<ManualComposeResult> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'))
    const worker = new Worker(new URL('./compose.worker.ts', import.meta.url), { type: 'module' })
    const finish = () => {
      worker.terminate()
      signal?.removeEventListener('abort', onAbort)
    }
    const onAbort = () => {
      finish()
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    worker.onmessage = (e: MessageEvent<ComposeResponse>) => {
      const msg = e.data
      if (msg.type === 'progress') {
        onProgress?.(msg.done, msg.total)
      } else if (msg.type === 'done') {
        finish()
        resolve({ fronts: { bytes: msg.bytes, sheets: msg.sheets }, backs: msg.backs ?? null })
      } else {
        finish()
        reject(new ComposeError(msg.message, msg.encrypted))
      }
    }
    worker.onerror = (e) => {
      finish()
      reject(new ComposeError(e.message || 'worker error', false))
    }
    // The worker gets a copy; the document's bytes stay with the caller.
    const copy = bytes.slice()
    worker.postMessage({ bytes: copy, options, ...(manual ? { manual } : {}) } satisfies ComposeRequest, [copy.buffer])
  })
}
