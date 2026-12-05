/** Builds the print-ready PDF off the UI thread (see src/core/print). */
import { type ComposeOptions, PrintEncryptedError, composePrintPdf } from '@core/print'
import type { ComposeRequest, ComposeResponse } from './composeClient'

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<ComposeRequest>) => void) | null
  postMessage(message: ComposeResponse, transfer?: Transferable[]): void
}

scope.onmessage = (e) => {
  const { bytes, options } = e.data
  let last = 0
  composePrintPdf(bytes, options as ComposeOptions, {
    onProgress: (done, total) => {
      // Throttle progress messages to ~1 per percent.
      if (done === total || done - last >= Math.max(1, Math.floor(total / 100))) {
        last = done
        scope.postMessage({ type: 'progress', done, total })
      }
    }
  })
    .then(({ bytes: out, sheets }) => {
      scope.postMessage({ type: 'done', bytes: out, sheets }, [out.buffer as ArrayBuffer])
    })
    .catch((err: unknown) => {
      scope.postMessage({
        type: 'error',
        encrypted: err instanceof PrintEncryptedError,
        message: err instanceof Error ? err.message : String(err)
      })
    })
}
