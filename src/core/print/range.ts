/**
 * Page range parsing for printing (pure, no DOM / Node).
 *
 * Syntax (1-based page numbers, as the user sees them):
 *   "1-3, 5, 8-"   pages 1,2,3,5 and 8 to the end
 *   "-4"           pages 1 to 4
 *   "7-5"          pages 7,6,5 (descending ranges print in that order)
 * Commas, semicolons and whitespace separate items; an en/em dash works like "-".
 * Order is kept as written and repeated pages are printed again.
 */

export type RangeErrorCode = 'empty' | 'syntax' | 'outOfRange';

export type ParsedRange =
  | { ok: true; indices: number[] }
  | { ok: false; error: RangeErrorCode; /** offending item as typed */ token: string };

/** Upper bound on the number of printed pages from one range string (guards "1-1000000"-style input). */
export const MAX_PRINT_PAGES = 100_000;

export function parsePageRange(text: string, pageCount: number): ParsedRange {
  const items = text
    .replace(/[–—−]/g, '-')
    .replace(/\s*-\s*/g, '-') // "1 - 3" -> "1-3"
    .split(/[,;\s]+/)
    .filter((s) => s.length > 0);
  if (items.length === 0) return { ok: false, error: 'empty', token: '' };

  const indices: number[] = [];
  for (const token of items) {
    const m = /^(\d*)-(\d*)$|^(\d+)$/.exec(token);
    if (!m) return { ok: false, error: 'syntax', token };
    let from: number;
    let to: number;
    if (m[3] !== undefined) {
      from = to = Number(m[3]);
    } else {
      if (m[1] === '' && m[2] === '') return { ok: false, error: 'syntax', token };
      from = m[1] === '' ? 1 : Number(m[1]);
      to = m[2] === '' ? pageCount : Number(m[2]);
    }
    if (from < 1 || to < 1 || from > pageCount || to > pageCount) return { ok: false, error: 'outOfRange', token };
    const step = from <= to ? 1 : -1;
    for (let p = from; ; p += step) {
      indices.push(p - 1);
      if (indices.length > MAX_PRINT_PAGES) return { ok: false, error: 'outOfRange', token };
      if (p === to) break;
    }
  }
  return { ok: true, indices };
}

/** Formats 0-based indices as a compact 1-based range string: [0,1,2,4] -> "1-3, 5". Keeps the given order. */
export function formatPageRange(indices: readonly number[]): string {
  const parts: string[] = [];
  let i = 0;
  while (i < indices.length) {
    const start = indices[i]!;
    let end = start;
    while (i + 1 < indices.length && indices[i + 1] === end + 1) {
      end++;
      i++;
    }
    parts.push(start === end ? String(start + 1) : `${start + 1}-${end + 1}`);
    i++;
  }
  return parts.join(', ');
}

export type PrintRangeMode = 'all' | 'current' | 'selection' | 'custom';

export interface RangeContext {
  pageCount: number;
  /** 0-based index of the page shown in the viewer. */
  currentPage: number;
  /** 0-based selected page indices (any order); empty when nothing is selected. */
  selection: readonly number[];
  /** Custom range text (used when mode is 'custom'). */
  custom: string;
}

/** Resolves the page indices to print. Selection is printed in document order. */
export function resolvePrintPages(mode: PrintRangeMode, ctx: RangeContext): ParsedRange {
  const { pageCount } = ctx;
  if (!(pageCount > 0)) return { ok: false, error: 'empty', token: '' };
  switch (mode) {
    case 'all':
      return { ok: true, indices: Array.from({ length: pageCount }, (_, i) => i) };
    case 'current': {
      const c = Math.min(Math.max(0, Math.trunc(ctx.currentPage)), pageCount - 1);
      return { ok: true, indices: [c] };
    }
    case 'selection': {
      const valid = [...new Set(ctx.selection)].filter((i) => Number.isInteger(i) && i >= 0 && i < pageCount);
      if (valid.length === 0) return { ok: false, error: 'empty', token: '' };
      return { ok: true, indices: valid.sort((a, b) => a - b) };
    }
    case 'custom':
      return parsePageRange(ctx.custom, pageCount);
  }
}
