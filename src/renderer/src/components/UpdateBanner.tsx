import { useId, useState } from 'react'
import { useI18n } from '../i18n'
import type { UpdateInfo } from '../../../shared/updates'
import { MarkdownText } from './MarkdownText'

interface Props {
  update: UpdateInfo
  /** Later: hide until the next start or the next daily check. */
  onLater(): void
  /** Skip this version: a newer release shows again. */
  onSkip(): void
}

/**
 * Slim bar below the toolbar announcing a newer release. Never modal and never takes focus;
 * Download opens the release page through the allowlisted openExternalLink.
 */
export function UpdateBanner({ update, onLater, onSkip }: Props) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const notesId = useId()

  return (
    <section className="update-banner" role="status" aria-label={t('updateBannerLabel')}>
      <div className="update-banner-row">
        <span className="update-banner-text">{t('updateAvailable', { version: update.version })}</span>
        <button className="update-link" aria-expanded={expanded} aria-controls={notesId} onClick={() => setExpanded((v) => !v)}>
          {t('updateWhatsNew')}
        </button>
        <span className="update-banner-spacer" />
        <button className="btn primary update-btn" title={t('updateDownloadTooltip')} onClick={() => void window.api.openExternalLink(update.releaseUrl)}>
          {t('updateDownload')}
        </button>
        <button className="btn update-btn" title={t('updateLaterTooltip')} onClick={onLater}>
          {t('updateLater')}
        </button>
        <button className="btn update-btn" title={t('updateSkipTooltip')} onClick={onSkip}>
          {t('updateSkip')}
        </button>
      </div>
      {expanded && (
        <div id={notesId} className="update-notes" lang="en" tabIndex={0}>
          {update.notes ? <MarkdownText text={update.notes} /> : <p>{t('updateNoNotes')}</p>}
        </div>
      )}
    </section>
  )
}
