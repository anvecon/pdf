/**
 * Cleanup of scanned pages before they become a document or files (pure,
 * unit tested): blank pages are dropped, slightly rotated pages are
 * straightened, small originals on the glass are cropped to their content.
 *
 * Decoding and encoding are injected (`CleanupCodec`); the renderer uses the
 * canvas codec of scanCleanupCanvas.ts. Only JPEG pages are touched. A page
 * nothing changes for keeps the scanner's bytes (the same object), so
 * save-to-folder JPEG output stays byte-identical. Pages are handled one at
 * a time with a yield to the event loop in between.
 */
import { getImageSize } from '../../../core/pdf-edit/image'
import type { ScanCleanup, ScannedPageData } from '../../../shared/scan'
import { scannedPageKind } from './scanDocument'
import { ANALYSIS_MAX_SIDE, planOutputSize, planPageCleanup, type GrayImage, type PagePlan } from './scanImage'

export type ScanCleanupOptions = ScanCleanup

/** Is any cleanup step on? */
export function cleanupEnabled(o: ScanCleanupOptions): boolean {
  return o.skipBlank !== 'off' || o.deskew || o.cropToContent
}

export interface CleanupCodec {
  /** Decodes a JPEG to grayscale, scaled to `size` (the analysis size, see analysisSize). */
  decodeGray(jpeg: Uint8Array, size: { width: number; height: number }): Promise<GrayImage>
  /** Renders the plan at full resolution and returns the new JPEG. */
  render(jpeg: Uint8Array, plan: PagePlan): Promise<Uint8Array>
}

export interface CleanupLimits {
  /** Pages with more pixels are not analysed at all (decoding them is too costly). */
  maxAnalysePixels: number
  /** Pages whose source or output has more pixels are analysed but not re-rendered. */
  maxRenderPixels: number
}

/**
 * A4 at 600 dpi is ~35 MP (≈ 140 MB as a bitmap, the same again for the
 * canvas): rendered. A4 at 1200 dpi (~140 MP) is neither decoded nor rendered.
 */
export const DEFAULT_CLEANUP_LIMITS: Readonly<CleanupLimits> = Object.freeze({ maxAnalysePixels: 80_000_000, maxRenderPixels: 50_000_000 })

export type PageCleanupStatus =
  /** Analysed; nothing to change. */
  | 'unchanged'
  /** Rotated and/or cropped. */
  | 'changed'
  /** Judged blank and removed. */
  | 'removed'
  /** Judged blank but kept (every page was blank). */
  | 'blankKept'
  /** Not a JPEG (a device PDF page): passed through. */
  | 'notImage'
  /** Too large to analyse. */
  | 'tooLarge'
  /** Analysed, a change was due, but too large to render: kept as is. */
  | 'renderTooLarge'
  /** Decoding, analysis or encoding failed: kept as is. */
  | 'failed'

export interface PageCleanupInfo {
  status: PageCleanupStatus
  plan?: PagePlan
}

export interface CleanupResult {
  pages: ScannedPageData[]
  /** 0-based indices (into the input) of the pages removed as blank. */
  removedBlank: number[]
  /** Every page was judged blank, so all were kept. */
  allBlankKept: boolean
  deskewed: number
  cropped: number
  /** Pages cleanup could not run on (not JPEG, too large, failed). */
  skipped: number
  /** Per input page, for diagnostics and threshold tuning. */
  details: PageCleanupInfo[]
}

export type CleanupProgress = (done: number, total: number) => void

/** Size of the copy a page is analysed on: longer side at most ANALYSIS_MAX_SIDE, aspect kept. */
export function analysisSize(size: { width: number; height: number }): { width: number; height: number } {
  const scale = Math.min(1, ANALYSIS_MAX_SIDE / Math.max(size.width, size.height))
  return { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) }
}

const yieldToEventLoop = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/**
 * Cleans the pages in order. Never returns zero pages for a non-empty input:
 * when every page is judged blank, all are kept (`allBlankKept`).
 */
export async function cleanScannedPagesWith(
  codec: CleanupCodec,
  pages: readonly ScannedPageData[],
  options: ScanCleanupOptions,
  onProgress?: CleanupProgress,
  limits: CleanupLimits = DEFAULT_CLEANUP_LIMITS,
  yieldFn: () => Promise<void> = yieldToEventLoop
): Promise<CleanupResult> {
  const result: CleanupResult = { pages: [...pages], removedBlank: [], allBlankKept: false, deskewed: 0, cropped: 0, skipped: 0, details: [] }
  if (!cleanupEnabled(options) || !pages.length) {
    result.details = pages.map(() => ({ status: 'unchanged' }))
    return result
  }
  const out: (ScannedPageData | null)[] = []
  const steps = { skipBlank: options.skipBlank, deskew: options.deskew, cropToContent: options.cropToContent }
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i] as ScannedPageData
    onProgress?.(i, pages.length)
    if (i > 0) await yieldFn()
    const info = await cleanOne(codec, page, steps, limits)
    result.details.push(info.info)
    out.push(info.page)
    if (info.info.status === 'removed') result.removedBlank.push(i)
    else if (info.info.status === 'changed' && info.info.plan) {
      if (info.info.plan.rotation !== 0) result.deskewed++
      if (info.info.plan.crop) result.cropped++
    } else if (info.info.status === 'notImage' || info.info.status === 'tooLarge' || info.info.status === 'renderTooLarge' || info.info.status === 'failed') {
      result.skipped++
    }
  }
  onProgress?.(pages.length, pages.length)

  if (result.removedBlank.length === pages.length) {
    // Never return nothing: keep every page as the scanner sent it.
    result.allBlankKept = true
    result.removedBlank = []
    for (const d of result.details) d.status = 'blankKept'
    result.pages = [...pages]
    return result
  }
  result.pages = out.filter((p): p is ScannedPageData => p !== null)
  return result
}

async function cleanOne(
  codec: CleanupCodec,
  page: ScannedPageData,
  steps: ScanCleanupOptions,
  limits: CleanupLimits
): Promise<{ page: ScannedPageData | null; info: PageCleanupInfo }> {
  if (scannedPageKind(page) !== 'jpeg') return { page, info: { status: 'notImage' } }
  let size: { width: number; height: number }
  try {
    size = getImageSize(page.bytes)
  } catch {
    return { page, info: { status: 'failed' } }
  }
  const pixels = size.width * size.height
  if (!(pixels > 0) || pixels > limits.maxAnalysePixels) return { page, info: { status: 'tooLarge' } }
  let plan: PagePlan
  try {
    const gray = await codec.decodeGray(page.bytes, analysisSize(size))
    plan = planPageCleanup(gray, { width: size.width, height: size.height, dpi: page.dpi }, steps)
  } catch {
    return { page, info: { status: 'failed' } }
  }
  if (plan.blank?.blank) return { page: null, info: { status: 'removed', plan } }
  if (!plan.changed) return { page, info: { status: 'unchanged', plan } }
  const outSize = planOutputSize(plan)
  const frame = plan.frame.width * plan.frame.height
  if (pixels > limits.maxRenderPixels || frame > limits.maxRenderPixels || outSize.width * outSize.height > limits.maxRenderPixels) {
    return { page, info: { status: 'renderTooLarge', plan } }
  }
  try {
    const bytes = await codec.render(page.bytes, plan)
    // The dpi stays: a cropped page becomes a physically smaller page, not a rescaled one.
    return { page: { bytes, contentType: 'image/jpeg', dpi: page.dpi }, info: { status: 'changed', plan } }
  } catch {
    return { page, info: { status: 'failed', plan } }
  }
}
