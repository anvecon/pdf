import { useEffect, useId, useRef } from 'react'
import { useI18n } from '../i18n'

export type UnsavedChoice = 'save' | 'discard' | 'cancel'

interface Props {
  /**
   * Display names of the documents with unsaved changes. One name asks about
   * that document; several ask once for all of them (Save all / Don't save /
   * Cancel) and list them.
   */
  names: readonly string[]
  onChoose(choice: UnsavedChoice): void
}

/** Modal "Save / Don't save / Cancel" question before unsaved changes would be lost. Esc cancels. */
export function UnsavedChangesDialog({ names, onChoose }: Props) {
  const many = names.length > 1
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const messageId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog confirm-dialog"
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={messageId}
      onCancel={(e) => {
        e.preventDefault()
        onChoose('cancel')
      }}
    >
      <div className="settings-content">
        <h2 id={titleId} className="confirm-title">
          {t('unsavedTitle')}
        </h2>
        <p id={messageId} className="confirm-message">
          {many ? t('unsavedManyMessage', { count: names.length }) : t('unsavedMessage', { name: names[0] ?? '' })}
        </p>
        {many && (
          <ul className="unsaved-list">
            {names.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        )}
        <div className="confirm-buttons">
          <button className="btn primary" autoFocus onClick={() => onChoose('save')}>
            {many ? t('saveAll') : t('save')}
          </button>
          <button className="btn" onClick={() => onChoose('discard')}>
            {t('dontSave')}
          </button>
          <button className="btn" onClick={() => onChoose('cancel')}>
            {t('cancel')}
          </button>
        </div>
      </div>
    </dialog>
  )
}
