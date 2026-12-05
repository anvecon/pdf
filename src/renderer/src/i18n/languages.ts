/**
 * Registry of supported UI languages. To add a language, create
 * `locales/<code>.ts` and add one entry below (see README.md).
 */
import type { Messages } from './types'
import tr from './locales/tr'
import en from './locales/en'
import ru from './locales/ru'
import uk from './locales/uk'
import az from './locales/az'
import kk from './locales/kk'
import uz from './locales/uz'
import de from './locales/de'
import fr from './locales/fr'
import es from './locales/es'
import it from './locales/it'
import ptBR from './locales/pt-BR'
import zhCN from './locales/zh-CN'
import ja from './locales/ja'

export interface Language {
  /** BCP 47 tag; also the file name under locales/. */
  code: string
  /** Name of the language in that language, shown in the language picker. */
  nativeName: string
  messages: Messages
}

/** Listed in this order in the settings dialog. */
export const LANGUAGES = [
  { code: 'tr', nativeName: 'Türkçe', messages: tr },
  { code: 'en', nativeName: 'English', messages: en },
  { code: 'ru', nativeName: 'Русский', messages: ru },
  { code: 'uk', nativeName: 'Українська', messages: uk },
  { code: 'az', nativeName: 'Azərbaycanca', messages: az },
  { code: 'kk', nativeName: 'Қазақша', messages: kk },
  { code: 'uz', nativeName: 'Oʻzbekcha', messages: uz },
  { code: 'de', nativeName: 'Deutsch', messages: de },
  { code: 'fr', nativeName: 'Français', messages: fr },
  { code: 'es', nativeName: 'Español', messages: es },
  { code: 'it', nativeName: 'Italiano', messages: it },
  { code: 'pt-BR', nativeName: 'Português (Brasil)', messages: ptBR },
  { code: 'zh-CN', nativeName: '简体中文', messages: zhCN },
  { code: 'ja', nativeName: '日本語', messages: ja }
] as const satisfies readonly Language[]

export type LocaleCode = (typeof LANGUAGES)[number]['code']

/** Used when no system language is supported. */
export const FALLBACK_LOCALE: LocaleCode = 'en'

export function findLanguage(code: string): Language | undefined {
  return LANGUAGES.find((l) => l.code === code)
}
