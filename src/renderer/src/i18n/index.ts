/**
 * Minimal i18n runtime: a tiny external store holding the active locale and a
 * `t()` function bound to it. Components read it with `useI18n()`; changing
 * the language re-renders them immediately.
 *
 *   const { t } = useI18n()
 *   t('saved', { name })              // "Kaydedildi: a.pdf"
 *   t('pageCount', { count: 3 })      // plural form chosen by Intl.PluralRules
 */
import { useSyncExternalStore } from 'react'
import { fileErrorCode, type FileErrorCode } from '../../../shared/api'
import { DEFAULT_SETTINGS } from '../../../shared/settings'
import { FALLBACK_LOCALE, LANGUAGES, findLanguage, type LocaleCode } from './languages'
import { resolveLocale } from './resolve'
import type { MessageKey, MessageParams, PluralKey, SimpleKey } from './types'

export { LANGUAGES, type LocaleCode } from './languages'
export type { MessageKey, Messages } from './types'

/** Settings value meaning "follow the operating system language". */
export const SYSTEM_LANGUAGE = 'system'

export interface Translate {
  (key: SimpleKey, params?: MessageParams): string
  (key: PluralKey, params: MessageParams & { count: number }): string
}

export interface I18nState {
  /** The stored preference: SYSTEM_LANGUAGE or a supported locale code. */
  setting: string
  /** Best supported match for the OS languages. */
  systemLocale: LocaleCode
  /** The locale in use. */
  locale: LocaleCode
  t: Translate
}

/** Replaces `{name}` placeholders; numbers are formatted for the locale. Unknown placeholders stay as is. */
export function interpolate(text: string, params: MessageParams, numberFormat?: Intl.NumberFormat): string {
  return text.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name]
    if (value === undefined) return match
    return typeof value === 'number' && numberFormat ? numberFormat.format(value) : String(value)
  })
}

function createTranslate(locale: LocaleCode): Translate {
  const messages = findLanguage(locale)!.messages
  const pluralRules = new Intl.PluralRules(locale)
  const numberFormat = new Intl.NumberFormat(locale)
  return ((key: MessageKey, params?: MessageParams): string => {
    const message = messages[key]
    const text = typeof message === 'string' ? message : (message[pluralRules.select(Number(params?.count ?? 0))] ?? message.other)
    return params ? interpolate(text, params, numberFormat) : text
  }) as Translate
}

function createState(setting: string, systemLocale: LocaleCode): I18nState {
  const chosen = setting !== SYSTEM_LANGUAGE ? findLanguage(setting) : undefined
  const locale = (chosen?.code as LocaleCode | undefined) ?? systemLocale
  return { setting: chosen ? chosen.code : SYSTEM_LANGUAGE, systemLocale, locale, t: createTranslate(locale) }
}

let state: I18nState = createState(SYSTEM_LANGUAGE, FALLBACK_LOCALE)
const listeners = new Set<() => void>()

function apply(next: I18nState): void {
  state = next
  document.documentElement.lang = next.locale
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Loads the language setting and OS languages. Call once before the first render. */
export async function initI18n(): Promise<void> {
  const [settings, systemLocales] = await Promise.all([
    window.api.getSettings().catch(() => ({ ...DEFAULT_SETTINGS })),
    window.api.getSystemLocales().catch(() => [] as string[])
  ])
  const supported = LANGUAGES.map((l) => l.code)
  const systemLocale = resolveLocale([...systemLocales, ...navigator.languages], supported, FALLBACK_LOCALE)
  apply(createState(settings.language, systemLocale))
}

/** Switches the UI language at once and persists the choice. */
export async function setLanguage(setting: string): Promise<void> {
  apply(createState(setting, state.systemLocale))
  await window.api.setSettings({ language: state.setting })
}

/** Current i18n state outside React (e.g. in event handlers of non-component code). */
export function getI18n(): I18nState {
  return state
}

/** React hook: the current locale and `t()`; re-renders on language change. */
export function useI18n(): I18nState {
  return useSyncExternalStore(subscribe, getI18n)
}

const FILE_ERROR_KEYS: Record<FileErrorCode, SimpleKey> = {
  ERR_NOT_PDF: 'errorNotPdf',
  ERR_NOT_FILE: 'errorNotFile',
  ERR_TOO_LARGE: 'errorTooLarge',
  ERR_INVALID_DATA: 'errorInvalidData',
  ERR_NOT_IMAGE: 'errorNotImage',
  ERR_STAMP_NOT_FOUND: 'errorStampNotFound'
}

/**
 * Human-readable text for an error from the main process: known codes are
 * translated, other messages (OS errors) are shown without Electron's
 * "Error invoking remote method ..." wrapper.
 */
export function errorText(t: Translate, err: unknown): string {
  const code = fileErrorCode(err)
  if (code) return t(FILE_ERROR_KEYS[code])
  const message = err instanceof Error ? err.message : String(err)
  return message.replace(/^Error invoking remote method '[^']*':\s*/, '').replace(/^Error:\s*/, '')
}
