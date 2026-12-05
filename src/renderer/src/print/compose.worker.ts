/** Builds the print-ready PDF(s) off the UI thread (see src/core/print). */
import { type ComposeOptions, PrintEncryptedError, composeManualDuplex, composePrintPdf } from '@core/print'
import type { ComposeRequest, ComposeResponse } from './composeClient'

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<ComposeRequest>) => void) | null
  postMessage(message: ComposeResponse, transfer?: Transferable[]): void
}

scope.onmessage = (e) => {
  const { bytes, options, manual } = e.data
  let last = 0
  const hooks = {
    onProgress: (done: number, total: number) => {
      // Throttle progress messages to ~1 per percent.
      if (done === total || done - last >= Math.max(1, Math.floor(total / 100))) {
        last = done
        scope.postMessage({ type: 'progress', done, total })
      }
    }
  }
  const work: Promise<ComposeResponse & { type: 'done' }> = manual
    ? composeManualDuplex(bytes, { ...options, indices: options.indices as number[] }, manual, hooks).then((r) => ({
        type: 'done',
        bytes: r.fronts.bytes,
        sheets: r.fronts.sheets,
        backs: r.backs ? { bytes: r.backs.bytes, sheets: r.backs.sheets } : null
      }))
    : composePrintPdf(bytes, options as ComposeOptions, hooks).then((r) => ({ type: 'done', bytes: r.bytes, sheets: r.sheets }))
  work
    .then((msg) => {
      const transfer = [msg.bytes.buffer as ArrayBuffer]
      if (msg.backs) transfer.push(msg.backs.bytes.buffer as ArrayBuffer)
      scope.postMessage(msg, transfer)
    })
    .catch((err: unknown) => {
      scope.postMessage({
        type: 'error',
        encrypted: err instanceof PrintEncryptedError,
        message: err instanceof Error ? err.message : String(err)
      })
    })
}
