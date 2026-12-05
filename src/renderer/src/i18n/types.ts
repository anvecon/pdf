import type tr from './locales/tr'

/** CLDR plural categories, as returned by `Intl.PluralRules#select()`. */
export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other'

/**
 * Plural variants of one message. `other` is required and used as the
 * fallback for any category a language does not define.
 */
export type PluralForms = { other: string } & Partial<Record<Exclude<PluralCategory, 'other'>, string>>

/**
 * The shape every locale must have. It is derived from the Turkish source
 * locale: the same keys, each either a plain string or plural forms.
 * Locales are declared with `satisfies Messages`, so a missing or an
 * unknown key is a compile error.
 */
export type Messages = { -readonly [K in keyof typeof tr]: (typeof tr)[K] extends string ? string : PluralForms }

export type MessageKey = keyof Messages

/** Keys whose message has plural forms; `t()` requires a `count` for these. */
export type PluralKey = { [K in MessageKey]: Messages[K] extends string ? never : K }[MessageKey]

export type SimpleKey = Exclude<MessageKey, PluralKey>

/** Values for `{name}` placeholders. Numbers are formatted for the active locale. */
export type MessageParams = Record<string, string | number>
