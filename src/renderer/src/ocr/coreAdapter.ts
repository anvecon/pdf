/**
 * The OCR window's view of the pure core (`src/core/ocr`): page text, selection text, search and
 * MRZ fields, shaped for the UI. All logic lives in the core; this file only maps types.
 */
import { findMrz as coreFindMrz, ocrPageText, ocrSelectionText, searchOcr, type MrzDate, type MrzFieldName, type OcrPageResult } from '@core/ocr'
import type { WordRef } from './ocrView'

/** Whole page as text (copy all, .txt; main converts line breaks to CRLF for the file). */
export function pageText(result: OcrPageResult): string {
  return ocrPageText(result)
}

/** Selected words joined in reading order: spaces within a line, newlines between lines. */
export function joinSelection(result: OcrPageResult, refs: readonly WordRef[]): string {
  return ocrSelectionText(result, refs)
}

export interface SearchHit {
  line: number
  /** Character range in the line's text (end exclusive). */
  start: number
  end: number
  /** Words overlapping the hit. */
  words: number[]
}

export function searchResult(result: OcrPageResult, query: string): SearchHit[] {
  return searchOcr(result, query, { maxMatches: 5000 })
}

// ---- MRZ ------------------------------------------------------------------------------------

export type MrzFieldKey =
  | 'documentType'
  | 'surname'
  | 'givenNames'
  | 'documentNumber'
  | 'nationality'
  | 'issuer'
  | 'birthDate'
  | 'sex'
  | 'expiryDate'
  | 'optional'

export type MrzCheck = 'valid' | 'invalid' | 'none'

export interface MrzFieldView {
  key: MrzFieldKey
  /** Value as read (names with spaces, codes as is); '' when empty. */
  value: string
  /** Parsed date for the date fields (full year), when valid. */
  date?: { year: number; month: number; day: number }
  check: MrzCheck
  /** OCR line the field was read from (to highlight it on the image), when known. */
  sourceLine?: number
}

export interface MrzView {
  /** 'TD1', 'TD2', 'TD3' … */
  format: string
  /** Corrected MRZ lines. */
  lines: string[]
  fields: MrzFieldView[]
  /** Every check digit (including the composite one) is correct. */
  allValid: boolean
  /** Indices of the OCR lines the MRZ was read from (to highlight them on the image). */
  sourceLines: number[]
}

function dateField(key: 'birthDate' | 'expiryDate', d: MrzDate, ok: boolean): MrzFieldView {
  const m = d.iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(d.iso) : null
  const field: MrzFieldView = { key, value: d.iso ?? d.raw, check: ok ? 'valid' : 'invalid' }
  if (m) field.date = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }
  return field
}

/** The MRZ of the page (see core `findMrz`), or null when it has none. */
export function findMrz(result: OcrPageResult): MrzView | null {
  const mrz = coreFindMrz(result.lines)
  if (!mrz) return null
  const c = mrz.checks
  const optional = [mrz.optionalData, mrz.optionalData2].filter(Boolean).join(' ')
  const fields: MrzFieldView[] = [
    { key: 'documentType', value: mrz.documentCode, check: 'none' },
    { key: 'surname', value: mrz.surname, check: 'none' },
    { key: 'givenNames', value: mrz.givenNames, check: 'none' },
    { key: 'documentNumber', value: mrz.documentNumber, check: c.documentNumber ? 'valid' : 'invalid' },
    { key: 'nationality', value: mrz.nationality, check: 'none' },
    { key: 'issuer', value: mrz.issuingState, check: 'none' },
    dateField('birthDate', mrz.birthDate, c.birthDate),
    { key: 'sex', value: mrz.sex || '<', check: 'none' },
    dateField('expiryDate', mrz.expiryDate, c.expiryDate),
    { key: 'optional', value: optional, check: c.optionalData === undefined ? 'none' : c.optionalData ? 'valid' : 'invalid' }
  ]
  const source: Record<MrzFieldKey, MrzFieldName> = {
    documentType: 'documentCode',
    surname: 'surname',
    givenNames: 'givenNames',
    documentNumber: 'documentNumber',
    nationality: 'nationality',
    issuer: 'issuingState',
    birthDate: 'birthDate',
    sex: 'sex',
    expiryDate: 'expiryDate',
    optional: 'optionalData'
  }
  for (const f of fields) {
    const at = mrz.fields[source[f.key]]
    if (at) f.sourceLine = at.sourceLine
  }
  return {
    format: mrz.format,
    lines: mrz.lines.map((l) => l.text),
    fields,
    allValid: mrz.valid,
    sourceLines: [...new Set(mrz.lines.map((l) => l.source))]
  }
}
