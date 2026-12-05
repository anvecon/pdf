/**
 * How the scan dialog uses the cleanup engine (pure, unit tested): pages
 * from the glass are never removed as blank (the user placed each one on
 * purpose), the pages the user decides to keep after all are put back in
 * their place, and the short note shown with the result is built from the
 * cleanup result.
 */
import type { ScanCleanup, ScannedPageData } from '../../../shared/scan'
import { cleanupEnabled, type CleanupProgress, type CleanupResult } from './scanCleanup'

export type PageCleaner = (pages: readonly ScannedPageData[], options: ScanCleanup, onProgress?: CleanupProgress) => Promise<CleanupResult>

/** Cleanup steps for a run of pages: glass pages keep straighten / crop but are never skipped as blank. */
export function cleanupForRun(options: ScanCleanup, glass: boolean): ScanCleanup {
  return glass ? { ...options, skipBlank: 'off' } : options
}

/**
 * Cleans the pages in order, glass and feeder pages each with their own
 * steps (consecutive pages of one kind form a run). Indices in the result
 * refer to `pages`. `glass[i]` tells whether page i came from the glass.
 */
export async function cleanScanPages(
  pages: readonly ScannedPageData[],
  glass: readonly boolean[],
  options: ScanCleanup,
  clean: PageCleaner,
  onProgress?: CleanupProgress
): Promise<CleanupResult> {
  const merged: CleanupResult = { pages: [], removedBlank: [], allBlankKept: false, deskewed: 0, cropped: 0, skipped: 0, details: [] }
  let start = 0
  while (start < pages.length) {
    const isGlass = !!glass[start]
    let end = start + 1
    while (end < pages.length && !!glass[end] === isGlass) end++
    const run = pages.slice(start, end)
    const steps = cleanupForRun(options, isGlass)
    const offset = start
    if (!cleanupEnabled(steps)) {
      merged.pages.push(...run)
      for (let i = 0; i < run.length; i++) merged.details.push({ status: 'unchanged' })
    } else {
      const r = await clean(run, steps, onProgress ? (done) => onProgress(offset + done, pages.length) : undefined)
      if (r.pages.length !== run.length - r.removedBlank.length) throw new Error('scan cleanup: page count mismatch')
      merged.pages.push(...r.pages)
      merged.removedBlank.push(...r.removedBlank.map((i) => i + offset))
      merged.allBlankKept ||= r.allBlankKept
      merged.deskewed += r.deskewed
      merged.cropped += r.cropped
      merged.skipped += r.skipped
      merged.details.push(...r.details)
    }
    start = end
  }
  onProgress?.(pages.length, pages.length)
  return merged
}

/**
 * The pages to deliver: the cleaned pages, with the removed pages whose
 * index is in `keep` put back in their original place (as scanned).
 */
export function pagesToDeliver(original: readonly ScannedPageData[], result: CleanupResult, keep: ReadonlySet<number>): ScannedPageData[] {
  const removed = new Set(result.removedBlank)
  if (result.pages.length !== original.length - removed.size) throw new Error('scan cleanup: page count mismatch')
  const out: ScannedPageData[] = []
  let j = 0
  for (let i = 0; i < original.length; i++) {
    if (removed.has(i)) {
      if (keep.has(i)) out.push(original[i] as ScannedPageData)
    } else {
      out.push(result.pages[j++] as ScannedPageData)
    }
  }
  return out
}

/** What the result note says. */
export interface CleanupSummary {
  /** Blank pages actually left out (after the user kept some). */
  removed: number
  /** Every page looked blank, so none were removed. */
  allBlankKept: boolean
  /** Pages cleanup could not run on (too large, not an image, failed). */
  skipped: number
  /** Cleanup threw: the pages were delivered as scanned. */
  failed: boolean
}

export function summarizeCleanup(result: CleanupResult | null, keep: ReadonlySet<number>, failed = false): CleanupSummary {
  if (!result) return { removed: 0, allBlankKept: false, skipped: 0, failed }
  const removed = result.removedBlank.filter((i) => !keep.has(i)).length
  return { removed, allBlankKept: result.allBlankKept, skipped: result.skipped, failed }
}

export type CleanupNote =
  | { key: 'scanNoteFailed' }
  | { key: 'scanNoteBlankRemoved'; count: number }
  | { key: 'scanNoteAllBlank' }
  | { key: 'scanNoteSkipped'; count: number }

/** Parts of the note, in display order; empty when there is nothing to tell. */
export function cleanupNotes(s: CleanupSummary): CleanupNote[] {
  if (s.failed) return [{ key: 'scanNoteFailed' }]
  const notes: CleanupNote[] = []
  if (s.removed > 0) notes.push({ key: 'scanNoteBlankRemoved', count: s.removed })
  if (s.allBlankKept) notes.push({ key: 'scanNoteAllBlank' })
  if (s.skipped > 0) notes.push({ key: 'scanNoteSkipped', count: s.skipped })
  return notes
}

/** Should the user review the pages judged blank before they are left out? */
export const needsBlankReview = (result: CleanupResult): boolean => result.removedBlank.length > 0

/** Toggles a page in the set of removed pages the user keeps. */
export function toggleKeep(keep: ReadonlySet<number>, index: number): Set<number> {
  const next = new Set(keep)
  if (next.has(index)) next.delete(index)
  else next.add(index)
  return next
}
