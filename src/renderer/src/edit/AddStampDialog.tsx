import { useEffect, useId, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { whiteToTransparentPng } from './imageUtils'

interface Props {
  bytes: Uint8Array
  defaultName: string
  onSave(name: string, bytes: Uint8Array): Promise<void>
  onCancel(): void
}

/** Name a new stamp; optionally make its white background transparent (scanned signatures). */
export function AddStampDialog({ bytes, defaultName, onSave, onCancel }: Props) {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const nameId = useId()
  const [name, setName] = useState(defaultName)
  const [removeWhite, setRemoveWhite] = useState(false)
  const [processed, setProcessed] = useState<Uint8Array | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  // The image actually saved: the original, or the transparent PNG.
  useEffect(() => {
    let cancelled = false
    if (!removeWhite) {
      setProcessed(null)
      return
    }
    whiteToTransparentPng(bytes)
      .then((png) => {
        if (!cancelled) setProcessed(png)
      })
      .catch((err: unknown) => console.error('Beyaz arka plan kaldırılamadı', err))
    return () => {
      cancelled = true
    }
  }, [bytes, removeWhite])

  const current = removeWhite ? processed : bytes
  useEffect(() => {
    if (!current) return
    const url = URL.createObjectURL(new Blob([current as Uint8Array<ArrayBuffer>]))
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [current])

  const save = async (): Promise<void> => {
    if (!current || !name.trim() || busy) return
    setBusy(true)
    try {
      await onSave(name.trim(), current)
    } finally {
      setBusy(false)
    }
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
          void save()
        }}
      >
        <h2 id={titleId} className="confirm-title">
          {t('stampAddTitle')}
        </h2>
        <div className="stamp-preview checker">{preview && <img src={preview} alt="" />}</div>
        <label className="field-row" htmlFor={nameId}>
          {t('stampName')}
        </label>
        <input id={nameId} className="text-input" value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} />
        <label className="radio-row">
          <input type="checkbox" checked={removeWhite} onChange={(e) => setRemoveWhite(e.target.checked)} />
          <span>
            {t('stampRemoveWhite')}
            <span className="menu-hint">{t('stampRemoveWhiteHint')}</span>
          </span>
        </label>
        <div className="confirm-buttons">
          <button type="submit" className="btn primary" disabled={!current || !name.trim() || busy}>
            {t('save')}
          </button>
          <button type="button" className="btn" onClick={onCancel}>
            {t('cancel')}
          </button>
        </div>
      </form>
    </dialog>
  )
}
