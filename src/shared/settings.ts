/**
 * Persistent user settings, shared by main (storage) and renderer (UI).
 *
 * To add a setting: add the field to `AppSettings`, give it a default in
 * `DEFAULT_SETTINGS` and validate it in `sanitizeSettings()`. Unknown or
 * invalid values in the settings file are dropped and fall back to defaults.
 */

export interface AppSettings {
  /** UI language: 'system' (follow the OS) or a supported locale code such as 'de' or 'pt-BR'. */
  language: string
}

export const DEFAULT_SETTINGS: Readonly<AppSettings> = Object.freeze({
  language: 'system'
})

/** BCP 47-ish tag ('de', 'pt-BR', 'zh-CN') or 'system'. */
const LANGUAGE_RE = /^(system|[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*)$/

/**
 * Returns only the valid, known fields of `input` (anything else is ignored).
 * Used for both the file on disk and partial updates coming from the renderer.
 */
export function sanitizeSettings(input: unknown): Partial<AppSettings> {
  const out: Partial<AppSettings> = {}
  if (!input || typeof input !== 'object') return out
  const src = input as Record<string, unknown>
  if (typeof src.language === 'string' && src.language.length <= 35 && LANGUAGE_RE.test(src.language)) {
    out.language = src.language
  }
  return out
}
