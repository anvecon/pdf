/** How MRZ dates are shown and copied (pure; unit tested in test/ocr-ui-view.test.ts). */

export interface MrzDate {
  year: number
  month: number
  day: number
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** Copy format of a date: DD.MM.YYYY (unambiguous for forms in TR, RU and most of Europe). */
export function mrzDateCopy(d: MrzDate): string {
  return `${pad(d.day)}.${pad(d.month)}.${String(d.year).padStart(4, '0')}`
}

/** The value a click copies: dates as DD.MM.YYYY, everything else as read. */
export function mrzCopyValue(field: { value: string; date?: MrzDate | undefined }): string {
  return field.date ? mrzDateCopy(field.date) : field.value
}

/** Date in the UI language's long form (e.g. "12 August 1974", "12 августа 1974 г."). */
export function mrzDisplayDate(d: MrzDate, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(Date.UTC(d.year, d.month - 1, d.day))
  } catch {
    return mrzDateCopy(d)
  }
}
