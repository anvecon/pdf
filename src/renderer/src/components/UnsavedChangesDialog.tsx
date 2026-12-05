import { useEffect, useId, useRef } from 'react'
import { useI18n } from '../i18n'

export type UnsavedChoice = 'save' | 'discard' | 'cancel'

interface Props {
  /** Display name of the document. */
  name: string
  onChoose(choice: UnsavedChoice): void
}

/** Modal "Save / Don't save / Cancel" question before unsaved changes would be lost. Esc cancels. */
export function UnsavedChangesDialog({ name, onChoose }: Props) {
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
          {t('unsavedMessage', { name })}
        </p>
        <div className="confirm-buttons">
          <button className="btn primary" autoFocus onClick={() => onChoose('save')}>
            {t('save')}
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
