/**
 * Renderer side of a print job: compose the print-ready PDF in a worker, then
 * hand it to the main process. Encrypted documents (which pdf-lib cannot
 * rewrite) are printed as they are, with page ranges, as a fallback.
 */
import { PAPER_SIZES, type PrintOrientation, type PrintScaleMode } from '@core/print/layout'
import type { DuplexMode, PaperId, PrintApi, PrintJobRequest, PrintResult } from '../../../shared/print'
import { ComposeError, composeInWorker } from './composeClient'

export interface PrintJobInput {
  bytes: Uint8Array
  /** 0-based page indices in print order. */
  indices: readonly number[]
  deviceName: string
  paper: PaperId
  scaleMode: PrintScaleMode
  customScale: number
  orientation: PrintOrientation
  copies: number
  collate: boolean
  color: boolean
  duplex: DuplexMode
  systemDialog: boolean
}

/** Groups indices into ascending 0-based ranges ([0,1,2,5] -> 0-2, 5-5); order and repeats are not kept. */
export function toPageRanges(indices: readonly number[]): { from: number; to: number }[] {
  const sorted = [...new Set(indices)].sort((a, b) => a - b)
  const out: { from: number; to: number }[] = []
  for (const i of sorted) {
    const last = out[out.length - 1]
    if (last && i === last.to + 1) last.to = i
    else out.push({ from: i, to: i })
  }
  return out
}

export async function printDocument(
  api: PrintApi,
  job: PrintJobInput,
  onProgress: (done: number, total: number) => void,
  onSending: () => void,
  signal: AbortSignal
): Promise<PrintResult> {
  const common = {
    deviceName: job.deviceName,
    copies: job.copies,
    collate: job.collate,
    color: job.color,
    duplex: job.duplex,
    paper: job.paper,
    systemDialog: job.systemDialog
  }
  let request: PrintJobRequest
  try {
    const { bytes, sheets } = await composeInWorker(
      job.bytes,
      {
        indices: job.indices,
        paper: PAPER_SIZES[job.paper],
        scaleMode: job.scaleMode,
        customScale: job.customScale,
        orientation: job.orientation
      },
      onProgress,
      signal
    )
    request = { ...common, pdf: bytes, pageCount: sheets.length }
  } catch (err) {
    if (!(err instanceof ComposeError && err.encrypted)) throw err
    request = { ...common, pdf: job.bytes, pageCount: job.indices.length, pageRanges: toPageRanges(job.indices) }
  }
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  onSending()
  return api.printPdf(request)
}
