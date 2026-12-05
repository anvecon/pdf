# UI translations (i18n)

ANVECON PDF uses a small built-in i18n module (no external library). All
user-visible text in the renderer comes from the locale files in `locales/`.

| File | Purpose |
|---|---|
| `locales/tr.ts` | Turkish, the **source locale**. It defines the set of message keys. |
| `locales/<code>.ts` | One file per language, same keys as `tr.ts`. |
| `languages.ts` | Registry: code, native name and messages of each language. |
| `types.ts` | `Messages` type derived from `tr.ts`; plural types. |
| `resolve.ts` | Maps OS language tags (`de-AT`, `pt-PT`, `zh-TW`) to a supported locale. |
| `index.ts` | Runtime: `useI18n()`, `t()`, `setLanguage()`, `initI18n()`. |

The chosen language is stored in `settings.json` in the app's user data
folder (`language: "system"` or a locale code). With `"system"` the app uses
the OS language preferences reported by Electron, matched exactly first and
then by base language, and falls back to English.

## Using translations in code

```tsx
import { useI18n } from '../i18n'

function SaveButton() {
  const { t } = useI18n()
  return <button title={t('saveTooltip')}>{t('save')}</button>
}
```

- **Placeholders:** `'Saved: {name}'` → `t('saved', { name })`. Numbers passed
  as parameters are formatted for the active locale.
- **Plurals:** a message can be an object of
  [CLDR plural categories](https://cldr.unicode.org/index/cldr-spec/plural-rules)
  (`zero`, `one`, `two`, `few`, `many`, `other`). The form is picked with
  `Intl.PluralRules` from the `count` parameter, which is required for these
  keys: `t('pageCount', { count: 5 })`. `other` is mandatory and is the
  fallback for any category the language does not define.
- Never build sentences by concatenating translated fragments; add a message
  with placeholders instead (word order differs between languages).

## Adding or changing a message

1. Add the key to `locales/tr.ts` (the source).
2. Run `npm run typecheck`: every other locale now fails to compile until it
   has the key. Add the translation to each file (English is a fine
   placeholder if you cannot translate it, but mark it in your PR).

Removing a key works the same way: remove it from `tr.ts` and the type
checker lists every place still using it.

## Adding a language

1. Copy `locales/en.ts` to `locales/<code>.ts`, using a
   [BCP 47](https://www.rfc-editor.org/info/bcp47) tag (`pl`, `pt-BR`,
   `sr-Latn`). Rename the constant and translate the values. Keep keyboard
   shortcuts as they are labelled on keyboards in that language (e.g. German
   uses `Strg`, French `Maj` for Shift).
2. Provide the plural forms your language needs. You can list them with
   `new Intl.PluralRules('<code>').resolvedOptions().pluralCategories`
   (e.g. Russian and Ukrainian: `one`, `few`, `many`, `other`; Japanese and
   Chinese: only `other`).
3. Register it in `languages.ts`: import the file and add
   `{ code, nativeName, messages }` to `LANGUAGES`. `nativeName` is the
   language's own name (`Polski`, not `Polish`).
4. If the file was machine-translated, say so in a header comment (see
   `locales/de.ts`) so native speakers know it needs review.
5. Check `npm run typecheck`, then run the app, choose the language in
   Settings (gear button) and look for text that is cut off or overflows.

## Translation status

`tr`, `en` and `ru` are maintained by the core team. All other locales are machine-translated
and marked as such in their header; corrections from native speakers are
very welcome.
