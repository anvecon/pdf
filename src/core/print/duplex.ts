/**
 * Manual (driver-independent) two-sided printing: which sheets go into the
 * front pass and which into the back pass (pure, no pdf-lib).
 *
 * The user prints the fronts, turns the printed stack over (like a book page,
 * around the paper's long side, top edge staying where it was), puts it back
 * into the tray and prints the backs.
 *
 * - Pairs: printed page 1 is the front of sheet 1, page 2 its back, page 3 the
 *   front of sheet 2, and so on.
 * - Odd page count: the last sheet gets a blank back. Without it the back pass
 *   would be one page short, and with "reverse order" every back would land on
 *   the wrong sheet; the blank page also pulls the last sheet through the
 *   printer, so the finished stack comes out complete.
 * - Copies: expanded here (every copy padded to whole sheets), so both passes
 *   are sent with copies = 1 and one turn of the stack serves every copy. With
 *   collate on the sheets go copy after copy (1 2 3, 1 2 3); with collate off
 *   each sheet repeats (1 1, 2 2, 3 3). Doing it here instead of in the driver
 *   keeps the two passes identical whatever the driver does with copies.
 * - Order: face-down output (most lasers, HP LaserJet included) gives back the
 *   stack in its original order once it is turned over, so the backs print in
 *   normal order; `reverseBacks` is for printers that need the opposite.
 * - Rotation: the physical turn is the same for both bindings. It binds on the
 *   paper's long edge, so short-edge backs are turned 180°; `rotateBacks`
 *   flips that choice for paper paths that turn the sheet the other way.
 */
import { type ComposeHooks, type ComposeOptions, type ComposeResult, type PrintSlot, composePrintPdf } from './compose';

export type ManualDuplexEdge = 'long' | 'short';

export interface ManualDuplexOptions {
  edge: ManualDuplexEdge;
  copies: number;
  collate: boolean;
  /** Print the backs last-to-first. */
  reverseBacks: boolean;
  /** Toggle the 180° turn of the backs (relative to what `edge` needs). */
  rotateBacks: boolean;
}

export interface ManualDuplexPlan {
  /** Front pass, in print order. */
  fronts: PrintSlot[];
  /** Back pass, in print order; empty when there is nothing to print on the backs (one page). */
  backs: PrintSlot[];
  /** Turn the backs' content 180°. */
  rotateBacks: boolean;
  /** Physical sheets per copy. */
  sheetsPerCopy: number;
  /** True when the last sheet of each copy gets a blank back. */
  blankBack: boolean;
}

/** Upper bound on sheets per pass (pages x copies), so a 999-copy job cannot build a huge PDF. */
export const MAX_MANUAL_DUPLEX_SHEETS = 20_000;

/** Physical sheets per pass for `pageCount` printed pages and `copies` copies. */
export function manualDuplexSheetCount(pageCount: number, copies: number): number {
  return Math.ceil(Math.max(0, pageCount) / 2) * Math.max(1, Math.trunc(copies) || 1);
}

/** True when the backs need a 180° turn. */
export function backsRotated(edge: ManualDuplexEdge, rotateBacks: boolean): boolean {
  return (edge === 'short') !== rotateBacks;
}

/**
 * Splits printed pages (0-based source indices, in print order, repeats
 * allowed) into the front and back passes.
 */
export function planManualDuplex(indices: readonly number[], opts: ManualDuplexOptions): ManualDuplexPlan {
  if (indices.length === 0) throw new RangeError('print: nothing to print');
  const copies = Math.trunc(opts.copies);
  if (!(copies >= 1)) throw new RangeError('print: copies must be at least 1');
  const sheetsPerCopy = Math.ceil(indices.length / 2);
  if (sheetsPerCopy * copies > MAX_MANUAL_DUPLEX_SHEETS) throw new RangeError('print: too many sheets for manual two-sided printing');

  const pairs: { front: PrintSlot; back: PrintSlot }[] = [];
  for (let k = 0; k < sheetsPerCopy; k++) {
    const front = indices[2 * k]!;
    const back = 2 * k + 1 < indices.length ? indices[2 * k + 1]! : { blankFor: front };
    pairs.push({ front, back });
  }

  const sheets: { front: PrintSlot; back: PrintSlot }[] = [];
  if (opts.collate) {
    for (let c = 0; c < copies; c++) sheets.push(...pairs);
  } else {
    for (const p of pairs) for (let c = 0; c < copies; c++) sheets.push(p);
  }

  const fronts = sheets.map((s) => s.front);
  // A single printed page has no back: skip the second pass entirely.
  const backs = indices.length === 1 ? [] : sheets.map((s) => s.back);
  if (opts.reverseBacks) backs.reverse();
  return {
    fronts,
    backs,
    rotateBacks: backsRotated(opts.edge, opts.rotateBacks),
    sheetsPerCopy,
    blankBack: indices.length % 2 === 1 && indices.length > 1,
  };
}

export interface ManualDuplexResult {
  plan: ManualDuplexPlan;
  fronts: ComposeResult;
  /** null when there is no back pass (one printed page). */
  backs: ComposeResult | null;
}

/**
 * Builds the two print-ready PDFs (fronts, backs) for manual two-sided
 * printing. `opts.indices` are the printed pages; `copies` and `collate` come
 * from `manual` and are already applied, so both PDFs print with copies = 1.
 */
export async function composeManualDuplex(
  bytes: Uint8Array,
  opts: Omit<ComposeOptions, 'indices' | 'rotate180'> & { indices: readonly number[] },
  manual: ManualDuplexOptions,
  hooks: ComposeHooks = {},
): Promise<ManualDuplexResult> {
  const plan = planManualDuplex(opts.indices, manual);
  const total = plan.fronts.length + plan.backs.length;
  const signal = hooks.signal ? { signal: hooks.signal } : {};
  const fronts = await composePrintPdf(bytes, { ...opts, indices: plan.fronts }, {
    ...signal,
    onProgress: (done) => hooks.onProgress?.(done, total),
  });
  const backs =
    plan.backs.length === 0
      ? null
      : await composePrintPdf(bytes, { ...opts, indices: plan.backs, rotate180: plan.rotateBacks }, {
          ...signal,
          onProgress: (done) => hooks.onProgress?.(plan.fronts.length + done, total),
        });
  return { plan, fronts, backs };
}
