/**
 * File name templates of the save-to-folder target (pure, unit tested).
 *
 * Tokens: {date} = YYYY-MM-DD, {time} = HH-mm, {profile}, {scanner} are
 * replaced here; {n} is left for the main process, which numbers files and
 * skips numbers already taken (see scanNamePlan in shared/scan.ts). The word
 * "Scan" in the default name is never translated.
 */
import {
  DEFAULT_SCAN_FILE_NAME,
  SCAN_COUNTER_TOKEN,
  cleanScanFileName,
  scanNameCandidate,
  scanNamePlan,
  type ScanFileFormat
} from '../../../shared/scan'

/** File name choices offered before "Custom…"; the first is the default. */
export const SCAN_FILE_NAME_PRESETS = [DEFAULT_SCAN_FILE_NAME, `${DEFAULT_SCAN_FILE_NAME} {date}`, `${DEFAULT_SCAN_FILE_NAME} {date} {time}`] as const

/** Tokens listed in the dialog's hint. */
export const SCAN_TEMPLATE_TOKENS = ['{date}', '{time}', SCAN_COUNTER_TOKEN, '{profile}', '{scanner}'] as const

export interface TemplateContext {
  date: Date
  /** Selected profile name ('' = none). */
  profile: string
  /** Scanner label or model ('' = unknown). */
  scanner: string
}

/** The template actually used: '' means the default. */
export function effectiveTemplate(template: string): string {
  return template.trim() || DEFAULT_SCAN_FILE_NAME
}

/** Index of the preset `template` matches, or -1 for a custom template. */
export function presetIndex(template: string): number {
  return (SCAN_FILE_NAME_PRESETS as readonly string[]).indexOf(effectiveTemplate(template))
}

const pad = (n: number): string => String(n).padStart(2, '0')

export function formatDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function formatTime(d: Date): string {
  return `${pad(d.getHours())}-${pad(d.getMinutes())}`
}

/** A token value: braces removed (so it cannot form a token), file-system characters cleaned. */
function tokenValue(value: string): string {
  return cleanScanFileName(value.replace(/[{}]/g, ''))
}

/**
 * Replaces {date}, {time}, {profile} and {scanner} (case-insensitive); {n}
 * and unknown tokens stay as written. The result still goes through the
 * shared name rules (sanitizing, counter) in main.
 */
export function expandScanTemplate(template: string, ctx: TemplateContext): string {
  const values: Record<string, string> = {
    date: formatDate(ctx.date),
    time: formatTime(ctx.date),
    profile: tokenValue(ctx.profile),
    scanner: tokenValue(ctx.scanner)
  }
  return effectiveTemplate(template)
    .replace(/\{(date|time|profile|scanner)\}/gi, (_m, key: string) => values[key.toLowerCase()] as string)
    .replace(/\{N\}/g, SCAN_COUNTER_TOKEN)
}

/**
 * Names the files would get in an empty folder (the dialog asks main for the
 * real names, which skip existing files). Same rules as main.
 */
export function plannedScanNames(name: string, format: ScanFileFormat, count: number): string[] {
  const plan = scanNamePlan(name, format)
  const n = plan.counter ? Math.max(1, count) : 1
  return Array.from({ length: n }, (_v, i) => scanNameCandidate(plan, i + 1))
}
