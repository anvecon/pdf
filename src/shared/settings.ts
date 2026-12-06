/**
 * Persistent user settings, shared by main (storage) and renderer (UI).
 *
 * To add a setting: add the field to `AppSettings`, give it a default in
 * `DEFAULT_SETTINGS` and validate it in `sanitizeSettings()`. Unknown or
 * invalid values in the settings file are dropped and fall back to defaults.
 */

import { DEFAULT_PRINT_SETTINGS, sanitizePrintSettings, type PrintSettings } from './print'
import { DEFAULT_SCAN_PREFS, sanitizeScanPrefs, type ScanPrefs } from './scan'
import { normalizeVersion, sanitizeUpdateInfo, type UpdateInfo } from './updates'
import { OCR_LANGUAGES, type OcrLanguage } from '../core/ocr/types'

export interface AppSettings {
  /** UI language: 'system' (follow the OS) or a supported locale code such as 'de' or 'pt-BR'. */
  language: string
  /** Page layout of the viewer: one column, two pages side by side, or a 2×2 grid. */
  pageLayout: PageLayoutSetting
  /** Two-page layout: show page 1 alone, like a book cover. */
  coverPage: boolean
  /** Viewer tool on app start and when a file is opened: select text, or the hand (drag scrolls). */
  defaultTool: ViewerTool
  /** Last used print dialog options. */
  print: PrintSettings
  /** Last used scanner address and scan dialog options. */
  scan: ScanPrefs
  /** Last folder a PDF was opened from or saved to ('' = none). Written by main only. */
  lastFolder: string
  /** Last folder a stamp or image file was picked from ('' = none). Written by main only. */
  lastImageFolder: string
  /** Installer build: look for a new version on GitHub once a day (src/main/updates.ts). */
  checkForUpdates: boolean
  /** Version the user chose to skip in the update banner ('' = none); a newer one shows again. */
  skippedVersion: string
  /** Time of the last update check (ms since 1970, 0 = never). Written by main only. */
  lastUpdateCheck: number
  /** Newest release found by the last check, or null. Written by main only. */
  latestRelease: UpdateInfo | null
  /** Version that last ran ('' = first start); "What's new" compares it. Written by main only. */
  lastSeenVersion: string
  /** Recognition language of the OCR window ('auto' picks per line). */
  ocrLanguage: OcrLanguage
}

/** Settings only the main process writes (after a dialog); updates from the renderer drop them. */
export const MAIN_ONLY_SETTINGS = ['lastFolder', 'lastImageFolder', 'lastUpdateCheck', 'latestRelease', 'lastSeenVersion'] as const

export const PAGE_LAYOUTS = ['single', 'two', 'four'] as const
export type PageLayoutSetting = (typeof PAGE_LAYOUTS)[number]

export const VIEWER_TOOLS = ['select', 'hand'] as const
export type ViewerTool = (typeof VIEWER_TOOLS)[number]

export const DEFAULT_SETTINGS: Readonly<AppSettings> = Object.freeze({
  language: 'system',
  pageLayout: 'single',
  coverPage: false,
  defaultTool: 'select',
  print: DEFAULT_PRINT_SETTINGS,
  scan: DEFAULT_SCAN_PREFS,
  lastFolder: '',
  lastImageFolder: '',
  checkForUpdates: true,
  skippedVersion: '',
  lastUpdateCheck: 0,
  latestRelease: null,
  lastSeenVersion: '',
  ocrLanguage: 'auto'
})

/** BCP 47-ish tag ('de', 'pt-BR', 'zh-CN') or 'system'. */
const LANGUAGE_RE = /^(system|[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*)$/

const MAX_FOLDER_LENGTH = 1024

/** An absolute folder path (Windows drive or UNC, or POSIX), or '' to forget it. */
function isFolderSetting(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > MAX_FOLDER_LENGTH) return false
  if (value === '') return true
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return false
  return /^([a-zA-Z]:[\\/]|\\\\[^\\/]|\/)/.test(value)
}

/**
 * Returns only the valid, known fields of `input` (anything else is ignored).
 * Used for the file on disk; updates from the renderer go through {@link sanitizeRendererSettings}.
 */
export function sanitizeSettings(input: unknown): Partial<AppSettings> {
  const out: Partial<AppSettings> = {}
  if (!input || typeof input !== 'object') return out
  const src = input as Record<string, unknown>
  if (typeof src.language === 'string' && src.language.length <= 35 && LANGUAGE_RE.test(src.language)) {
    out.language = src.language
  }
  if (typeof src.pageLayout === 'string' && (PAGE_LAYOUTS as readonly string[]).includes(src.pageLayout)) {
    out.pageLayout = src.pageLayout as PageLayoutSetting
  }
  if (typeof src.coverPage === 'boolean') out.coverPage = src.coverPage
  if (typeof src.defaultTool === 'string' && (VIEWER_TOOLS as readonly string[]).includes(src.defaultTool)) {
    out.defaultTool = src.defaultTool as ViewerTool
  }
  if (src.print && typeof src.print === 'object') out.print = { ...DEFAULT_PRINT_SETTINGS, ...sanitizePrintSettings(src.print) }
  if (src.scan && typeof src.scan === 'object') out.scan = { ...DEFAULT_SCAN_PREFS, ...sanitizeScanPrefs(src.scan) }
  if (isFolderSetting(src.lastFolder)) out.lastFolder = src.lastFolder
  if (isFolderSetting(src.lastImageFolder)) out.lastImageFolder = src.lastImageFolder
  if (typeof src.checkForUpdates === 'boolean') out.checkForUpdates = src.checkForUpdates
  if (src.skippedVersion === '') out.skippedVersion = ''
  else if (normalizeVersion(src.skippedVersion)) out.skippedVersion = normalizeVersion(src.skippedVersion)!
  if (typeof src.lastUpdateCheck === 'number' && Number.isFinite(src.lastUpdateCheck) && src.lastUpdateCheck >= 0) {
    out.lastUpdateCheck = src.lastUpdateCheck
  }
  if (src.latestRelease === null) out.latestRelease = null
  else if (sanitizeUpdateInfo(src.latestRelease)) out.latestRelease = sanitizeUpdateInfo(src.latestRelease)
  if (src.lastSeenVersion === '') out.lastSeenVersion = ''
  else if (normalizeVersion(src.lastSeenVersion)) out.lastSeenVersion = normalizeVersion(src.lastSeenVersion)!
  if (typeof src.ocrLanguage === 'string' && (OCR_LANGUAGES as readonly string[]).includes(src.ocrLanguage)) {
    out.ocrLanguage = src.ocrLanguage as OcrLanguage
  }
  return out
}

/** Like {@link sanitizeSettings}, without the {@link MAIN_ONLY_SETTINGS}: for updates coming from the renderer. */
export function sanitizeRendererSettings(input: unknown): Partial<AppSettings> {
  const out = sanitizeSettings(input)
  for (const key of MAIN_ONLY_SETTINGS) delete out[key]
  return out
}
