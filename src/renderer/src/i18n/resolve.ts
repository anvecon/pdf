/** Matching of OS language tags to the supported locales (pure, no DOM). */

const baseOf = (tag: string): string => tag.split('-')[0]

/** 'pt_br' / 'PT-br' → 'pt-br' (lower case, '-' separator) for comparison. */
const normalize = (tag: string): string => tag.trim().replace(/_/g, '-').toLowerCase()

/**
 * Picks the best supported locale for a list of preferred tags (most
 * preferred first). For each tag, an exact match wins, then a match on the
 * base language (pt-PT → pt-BR, zh-TW → zh-CN, kk-KZ → kk, az-Latn-AZ → az).
 * Returns `fallback` when nothing matches.
 */
export function resolveLocale<T extends string>(preferred: readonly string[], supported: readonly T[], fallback: T): T {
  for (const raw of preferred) {
    if (typeof raw !== 'string' || !raw.trim()) continue
    const tag = normalize(raw)
    const exact = supported.find((code) => normalize(code) === tag)
    if (exact) return exact
    const base = baseOf(tag)
    const sameBase = supported.find((code) => baseOf(normalize(code)) === base)
    if (sameBase) return sameBase
  }
  return fallback
}
