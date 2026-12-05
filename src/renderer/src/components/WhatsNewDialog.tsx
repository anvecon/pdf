import { useEffect, useId, useMemo, useRef } from 'react'
import { useI18n } from '../i18n'
import { Icon } from './Icons'
import { MarkdownText } from './MarkdownText'
import { changelogRange, parseChangelog } from '../../../shared/updates'
// The repo's CHANGELOG.md, bundled as text (English, like the release notes).
import changelogText from '../../../../CHANGELOG.md?raw'

const ENTRIES = parseChangelog(changelogText)

interface Props {
  /** The version used before the update; null shows only the current version's entry (About). */
  from: string | null
  /** The running version. */
  to: string
  onClose(): void
}

/** Small modal with the CHANGELOG entries after `from` up to `to`, newest first. */
export function WhatsNewDialog({ from, to, onClose }: Props) {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const entries = useMemo(() => changelogRange(ENTRIES, from, to), [from, to])

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    // showModal() focuses the first control (the X); the Close button is the expected default.
    closeRef.current?.focus()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog whats-new-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close()
      }}
    >
      <div className="settings-content">
        <header className="settings-header">
          <h2 id={titleId}>{t('whatsNewTitle')}</h2>
          <button className="tb-btn" title={t('close')} aria-label={t('close')} onClick={() => dialogRef.current?.close()}>
            <Icon.close />
          </button>
        </header>
        {from !== null && <p className="whats-new-intro">{t('whatsNewIntro', { version: to })}</p>}
        <div className="whats-new-body" lang="en" tabIndex={0}>
          {entries.length === 0 ? (
            <p>{t('whatsNewEmpty')}</p>
          ) : (
            entries.map((e) => (
              <section key={e.version} className="whats-new-entry">
                <h3>{e.version}</h3>
                <MarkdownText text={e.body} />
              </section>
            ))
          )}
        </div>
        <div className="confirm-buttons">
          <button ref={closeRef} className="btn primary" onClick={() => dialogRef.current?.close()}>
            {t('close')}
          </button>
        </div>
      </div>
    </dialog>
  )
}
