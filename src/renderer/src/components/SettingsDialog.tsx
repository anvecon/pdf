import { useEffect, useId, useRef, useState } from 'react'
import { LANGUAGES, SYSTEM_LANGUAGE, setLanguage, useI18n } from '../i18n'
import { Icon } from './Icons'
import { settingsStore, useSettings } from '../state/settingsStore'
import { VIEWER_TOOLS, type ViewerTool } from '../../../shared/settings'
import type { UpdateCheckResult } from '../../../shared/updates'

interface Props {
  onClose(): void
  /** Opens the About dialog (the link next to the version line). */
  onAbout(): void
  /** False in the Microsoft Store build: the Store updates the app, so the update options are off. */
  updatesSupported: boolean
}

/** Modal settings dialog (native <dialog>: focus trap and Esc come for free). */
export function SettingsDialog({ onClose, onAbout, updatesSupported }: Props) {
  const { t, setting, systemLocale } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const languageId = useId()
  const toolId = useId()
  const settings = useSettings()
  const updatesId = useId()
  const updatesHintId = useId()
  const [version, setVersion] = useState('')
  const [check, setCheck] = useState<'checking' | UpdateCheckResult | null>(null)

  const checkNow = (): void => {
    setCheck('checking')
    window.api.checkForUpdatesNow().then(setCheck, () => setCheck({ status: 'error' }))
  }
  const checkText =
    check === null
      ? ''
      : check === 'checking'
        ? t('updateChecking')
        : check.status === 'available'
          ? t('updateVersionAvailable', { version: check.update.version })
          : check.status === 'upToDate'
            ? t('updateUpToDate')
            : t('updateCheckFailed')

  useEffect(() => {
    void window.api.getAppVersion().then(setVersion)
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const systemName = LANGUAGES.find((l) => l.code === systemLocale)?.nativeName ?? systemLocale

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        // Click on the backdrop (outside the content box) closes the dialog.
        if (e.target === e.currentTarget) e.currentTarget.close()
      }}
    >
      <div className="settings-content">
        <header className="settings-header">
          <h2 id={titleId}>{t('settings')}</h2>
          <button className="tb-btn" title={t('close')} aria-label={t('close')} onClick={() => dialogRef.current?.close()}>
            <Icon.close />
          </button>
        </header>

        <div className="settings-grid">
          <div className="settings-row">
            <label htmlFor={languageId}>{t('language')}</label>
            <select id={languageId} autoFocus value={setting} onChange={(e) => void setLanguage(e.target.value)}>
              <option value={SYSTEM_LANGUAGE}>{t('languageSystem', { language: systemName })}</option>
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code} lang={l.code}>
                  {l.nativeName}
                </option>
              ))}
            </select>
          </div>

          <div className="settings-row">
            <label htmlFor={toolId}>{t('defaultTool')}</label>
            <select
              id={toolId}
              value={settings.defaultTool}
              onChange={(e) => {
                const tool = e.target.value as ViewerTool
                if (VIEWER_TOOLS.includes(tool)) settingsStore.update({ defaultTool: tool })
              }}
            >
              <option value="select">{t('toolSelect')}</option>
              <option value="hand">{t('toolHand')}</option>
            </select>
          </div>
        </div>

        <section className="settings-updates" aria-labelledby={updatesId}>
          <h3 id={updatesId}>{t('updatesSection')}</h3>
          {updatesSupported ? (
            <>
              <label className="settings-check">
                <input
                  type="checkbox"
                  checked={settings.checkForUpdates}
                  aria-describedby={updatesHintId}
                  onChange={(e) => settingsStore.update({ checkForUpdates: e.target.checked })}
                />
                {t('checkForUpdates')}
              </label>
              <p id={updatesHintId} className="settings-hint">
                {t('checkForUpdatesHint')}
              </p>
              <div className="settings-check-now">
                <button className="btn" disabled={check === 'checking'} onClick={checkNow}>
                  {t('updateCheckNow')}
                </button>
                <span className={`settings-check-result${check !== null && check !== 'checking' && check.status === 'error' ? ' error' : ''}`} role="status">
                  {checkText}
                </span>
              </div>
            </>
          ) : (
            <>
              <label className="settings-check disabled">
                <input type="checkbox" checked={false} disabled aria-describedby={updatesHintId} />
                {t('checkForUpdates')}
              </label>
              <p id={updatesHintId} className="settings-hint">
                {t('updatesStoreNote')}
              </p>
            </>
          )}
        </section>

        <div className="settings-footer">
          {version && <p className="settings-version">Anvecon PDF {version}</p>}
          <button className="about-link" title={t('aboutTooltip')} onClick={onAbout}>
            {t('about')}
          </button>
        </div>
      </div>
    </dialog>
  )
}
