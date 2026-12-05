import { useEffect, useId, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { parsePageRange } from './pageRange'

export interface InsertChoice {
  /** 0-based source pages, or 'all'. */
  pages: number[] | 'all'
  position: 'before' | 'after'
}

interface Props {
  fileName: string
  sourcePageCount: number
  /** 1-based page the new pages go before / after (first / last target page). */
  beforePage: number
  afterPage: number
  onInsert(choice: InsertChoice): void
  onCancel(): void
}

/** Small picker after choosing a PDF to insert: all pages or a range; before or after the current page. */
export function InsertPagesDialog({ fileName, sourcePageCount, beforePage, afterPage, onInsert, onCancel }: Props) {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const rangeId = useId()
  const errorId = useId()
  const [which, setWhich] = useState<'all' | 'range'>('all')
  const [rangeText, setRangeText] = useState('')
  const [position, setPosition] = useState<'before' | 'after'>('after')
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const parsed = which === 'range' ? parsePageRange(rangeText, sourcePageCount) : null
  let error: string | null = null
  if (parsed && !parsed.ok) {
    const e = parsed.error
    error =
      e.kind === 'empty'
        ? t('rangeErrorEmpty')
        : e.kind === 'syntax'
          ? t('rangeErrorSyntax', { token: e.token })
          : t('rangeErrorOutOfRange', { token: e.token, total: sourcePageCount })
  }
  const valid = which === 'all' || (parsed?.ok ?? false)

  const submit = (): void => {
    setTouched(true)
    if (!valid) return
    onInsert({ pages: which === 'all' || !parsed?.ok ? 'all' : parsed.pages, position })
  }

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog edit-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        onCancel()
      }}
    >
      <form
        className="settings-content"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <h2 id={titleId} className="confirm-title">
          {t('insertPagesTitle')}
        </h2>
        <p className="dialog-file" title={fileName}>
          {fileName} — {t('pageCount', { count: sourcePageCount })}
        </p>
        <fieldset className="dialog-fieldset">
          <legend>{t('insertWhichPages')}</legend>
          <label className="radio-row">
            <input type="radio" name="which" checked={which === 'all'} onChange={() => setWhich('all')} />
            {t('insertAllPages')}
          </label>
          <label className="radio-row">
            <input type="radio" name="which" checked={which === 'range'} onChange={() => setWhich('range')} />
            <span id={rangeId}>{t('insertPageRange')}</span>
            <input
              type="text"
              className="range-input"
              aria-labelledby={rangeId}
              aria-invalid={touched && !!error}
              aria-describedby={error ? errorId : undefined}
              placeholder={t('rangePlaceholder')}
              value={rangeText}
              onFocus={() => setWhich('range')}
              onChange={(e) => {
                setWhich('range')
                setRangeText(e.target.value)
              }}
            />
          </label>
          {which === 'range' && touched && error && (
            <p id={errorId} className="field-error" role="alert">
              {error}
            </p>
          )}
        </fieldset>
        <fieldset className="dialog-fieldset">
          <legend>{t('insertPosition')}</legend>
          <label className="radio-row">
            <input type="radio" name="position" checked={position === 'before'} onChange={() => setPosition('before')} />
            {t('insertBeforePage', { page: beforePage })}
          </label>
          <label className="radio-row">
            <input type="radio" name="position" checked={position === 'after'} onChange={() => setPosition('after')} />
            {t('insertAfterPage', { page: afterPage })}
          </label>
        </fieldset>
        <div className="confirm-buttons">
          <button type="submit" className="btn primary" autoFocus>
            {t('insert')}
          </button>
          <button type="button" className="btn" onClick={onCancel}>
            {t('cancel')}
          </button>
        </div>
      </form>
    </dialog>
  )
}
