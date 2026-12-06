import { useI18n } from '../i18n'
import type { SimpleKey } from '../i18n/types'
import { Icon } from '../components/Icons'
import type { MrzFieldKey, MrzFieldView, MrzView } from './coreAdapter'
import { mrzCopyValue, mrzDisplayDate } from './mrzFormat'

const FIELD_KEYS: Record<MrzFieldKey, SimpleKey> = {
  surname: 'ocrMrzSurname',
  givenNames: 'ocrMrzGivenNames',
  documentNumber: 'ocrMrzDocNumber',
  nationality: 'ocrMrzNationality',
  issuer: 'ocrMrzIssuer',
  birthDate: 'ocrMrzBirthDate',
  sex: 'ocrMrzSex',
  expiryDate: 'ocrMrzExpiryDate',
  optional: 'ocrMrzOptional',
  documentType: 'ocrMrzDocType'
}

/** Order of the rows (the ones people copy most come first). */
const ORDER: readonly MrzFieldKey[] = ['surname', 'givenNames', 'documentNumber', 'nationality', 'issuer', 'birthDate', 'sex', 'expiryDate', 'optional', 'documentType']

/**
 * MRZ fields of an ID card or passport: one row per field with its check-digit mark; a click
 * copies the value (dates as DD.MM.YYYY, said in the tooltip). Hovering a field highlights the
 * MRZ line it was read from on the page image; hovering the raw lines highlights all of them.
 */
export function MrzPanel(props: { mrz: MrzView; locale: string; onCopy(text: string): void; onHoverLines(lines: readonly number[] | null): void }) {
  const { mrz, locale, onCopy, onHoverLines } = props
  const { t } = useI18n()
  const byKey = new Map(mrz.fields.map((f) => [f.key, f]))
  const rows = ORDER.map((k) => byKey.get(k)).filter((f): f is MrzFieldView => !!f && f.value !== '')

  const sexText = (v: string): string => (v === 'M' ? t('ocrMrzSexMale') : v === 'F' ? t('ocrMrzSexFemale') : t('ocrMrzSexOther'))
  const shown = (f: MrzFieldView): { main: string; sub?: string } => {
    if (f.date) return { main: mrzDisplayDate(f.date, locale), sub: mrzCopyValue(f) }
    if (f.key === 'sex') return { main: sexText(f.value), sub: f.value }
    return { main: f.value }
  }
  const markTitle = (f: MrzFieldView): string => (f.check === 'valid' ? t('ocrMrzValid') : f.check === 'invalid' ? t('ocrMrzInvalid') : t('ocrMrzNoCheck'))
  const allFields = rows.map((f) => `${t(FIELD_KEYS[f.key])}: ${f.date ? mrzCopyValue(f) : f.key === 'sex' ? sexText(f.value) : f.value}`).join('\n')

  return (
    <div className="ocr-mrz" onPointerLeave={() => onHoverLines(null)}>
      <div className={mrz.allValid ? 'ocr-mrz-banner ok' : 'ocr-mrz-banner warn'} role={mrz.allValid ? 'status' : 'alert'}>
        {mrz.allValid ? `✓ ${t('ocrMrzAllValid')}` : `⚠ ${t('ocrMrzWarning')}`}
      </div>
      <ul className="ocr-mrz-fields">
        {rows.map((f) => {
          const s = shown(f)
          const label = t(FIELD_KEYS[f.key])
          return (
            <li key={f.key}>
              <button
                type="button"
                className="ocr-mrz-field"
                title={f.date ? t('ocrMrzDateHint', { value: mrzCopyValue(f) }) : t('ocrMrzFieldHint')}
                aria-label={`${label}: ${s.main}. ${markTitle(f)}`}
                onPointerEnter={() => onHoverLines(f.sourceLine === undefined ? mrz.sourceLines : [f.sourceLine])}
                onFocus={() => onHoverLines(f.sourceLine === undefined ? mrz.sourceLines : [f.sourceLine])}
                onBlur={() => onHoverLines(null)}
                onClick={() => onCopy(f.date ? mrzCopyValue(f) : f.value)}
              >
                <span className={`ocr-mark ${f.check}`} title={markTitle(f)} aria-hidden="true">
                  {f.check === 'valid' ? '✓' : f.check === 'invalid' ? '⚠' : '·'}
                </span>
                <span className="ocr-mrz-label">{label}</span>
                <span className="ocr-mrz-value">
                  {s.main}
                  {s.sub && s.sub !== s.main && <span className="ocr-mrz-sub">{s.sub}</span>}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <div className="ocr-actions">
        <button type="button" className="btn" onClick={() => onCopy(allFields)}>
          <Icon.clipboard />
          {t('ocrMrzCopyAll')}
        </button>
      </div>
      <div className="ocr-mrz-head">
        <span>
          {t('ocrMrzRaw')} · {t('ocrMrzFormat', { format: mrz.format })}
        </span>
        <button type="button" className="tb-btn" title={t('ocrMrzCopyRaw')} aria-label={t('ocrMrzCopyRaw')} onClick={() => onCopy(mrz.lines.join('\n'))}>
          <Icon.clipboard />
        </button>
      </div>
      <pre className="ocr-mrz-raw" onPointerEnter={() => onHoverLines(mrz.sourceLines)}>{mrz.lines.join('\n')}</pre>
    </div>
  )
}
