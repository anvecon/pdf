/**
 * Renderer side of a print job: compose the print-ready PDF in a worker, then
 * hand it to the main process. Encrypted documents (which pdf-lib cannot
 * rewrite) are printed as they are, with page ranges, as a fallback.
 *
 * Manual two-sided printing sends two jobs (fronts, then backs) and waits for
 * the user to turn the stack over in between.
 */
import { type ManualDuplexOptions, planManualDuplex } from '@core/print/duplex'
import { PAPER_SIZES, type PrintOrientation, type PrintScaleMode } from '@core/print/layout'
import type { DuplexMode, PaperId, PrintApi, PrintJobRequest, PrintResult } from '../../../shared/print'
import { ComposeError, composeInWorker, composeManualInWorker } from './composeClient'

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

export interface ManualPrintHooks {
  onProgress(done: number, total: number): void
  onSending(pass: 'fronts' | 'backs'): void
  /** Resolves true when the user has put the stack back and clicked Continue, false on Cancel. */
  waitForFlip(info: { blankBack: boolean }): Promise<boolean>
  signal: AbortSignal
}

export interface ManualPrintResult extends PrintResult {
  /** True once the fronts were sent (the job counts as printed for remembering the options). */
  frontsSent: boolean
}

/** True when `values` is strictly ascending (what Chromium's page ranges can express). */
function ascending(values: readonly number[]): boolean {
  return values.every((v, i) => i === 0 || v > values[i - 1]!)
}

/**
 * Manual two-sided printing: fronts, prompt, backs. Copies and collation are
 * already in the two PDFs (see planManualDuplex), so each job has copies = 1.
 */
export async function printManualDuplex(
  api: PrintApi,
  job: Omit<PrintJobInput, 'duplex' | 'systemDialog'>,
  manual: Omit<ManualDuplexOptions, 'copies' | 'collate'>,
  hooks: ManualPrintHooks
): Promise<ManualPrintResult> {
  const options: ManualDuplexOptions = { ...manual, copies: job.copies, collate: job.collate }
  const common = {
    deviceName: job.deviceName,
    copies: 1,
    collate: false,
    color: job.color,
    duplex: 'simplex' as const,
    paper: job.paper,
    systemDialog: false
  }
  const aborted = () => new DOMException('Aborted', 'AbortError')
  let fronts: PrintJobRequest
  let backs: PrintJobRequest | null
  let blankBack: boolean
  try {
    const r = await composeManualInWorker(
      job.bytes,
      {
        indices: job.indices,
        paper: PAPER_SIZES[job.paper],
        scaleMode: job.scaleMode,
        customScale: job.customScale,
        orientation: job.orientation
      },
      options,
      hooks.onProgress,
      hooks.signal
    )
    fronts = { ...common, pdf: r.fronts.bytes, pageCount: r.fronts.sheets.length }
    backs = r.backs ? { ...common, pdf: r.backs.bytes, pageCount: r.backs.sheets.length } : null
    blankBack = r.backs?.sheets.some((s) => s.blank) ?? false
  } catch (err) {
    if (!(err instanceof ComposeError && err.encrypted)) throw err
    // Encrypted: print the original with page ranges. Ranges are always printed in ascending
    // order, once, without a blank page or rotation, so only the plain case can work.
    const plan = planManualDuplex(job.indices, options)
    const frontPages = plan.fronts as number[]
    const backPages = plan.backs.filter((s): s is number => typeof s === 'number')
    if (options.copies !== 1 || plan.rotateBacks || options.reverseBacks || !ascending(frontPages) || !ascending(backPages)) {
      throw new Error('ERR_PRINT_INVALID')
    }
    fronts = { ...common, pdf: job.bytes, pageCount: frontPages.length, pageRanges: toPageRanges(frontPages) }
    backs = backPages.length ? { ...common, pdf: job.bytes, pageCount: backPages.length, pageRanges: toPageRanges(backPages) } : null
    blankBack = false
  }

  if (hooks.signal.aborted) throw aborted()
  hooks.onSending('fronts')
  const first = await api.printPdf(fronts)
  if (!first.ok || !backs) return { ...first, frontsSent: first.ok }
  if (!(await hooks.waitForFlip({ blankBack }))) return { ok: false, cancelled: true, frontsSent: true }
  if (hooks.signal.aborted) throw aborted()
  hooks.onSending('backs')
  return { ...(await api.printPdf(backs)), frontsSent: true }
}
