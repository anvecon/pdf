/** Runs `composePrintPdf` in a Web Worker with progress and cancellation. */
import type { ComposeOptions, ComposeResult, SheetInfo } from '@core/print/compose'

export interface ComposeRequest {
  bytes: Uint8Array
  options: ComposeOptions
}

export type ComposeResponse =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; bytes: Uint8Array; sheets: SheetInfo[] }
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
        resolve({ bytes: msg.bytes, sheets: msg.sheets })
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
    worker.postMessage({ bytes: copy, options } satisfies ComposeRequest, [copy.buffer])
  })
}
