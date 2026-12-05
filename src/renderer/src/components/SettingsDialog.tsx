import { useEffect, useId, useRef, useState } from 'react'
import { LANGUAGES, SYSTEM_LANGUAGE, setLanguage, useI18n } from '../i18n'
import { Icon } from './Icons'
import { settingsStore, useSettings } from '../state/settingsStore'
import { VIEWER_TOOLS, type ViewerTool } from '../../../shared/settings'

interface Props {
  onClose(): void
  /** Opens the About dialog (the link next to the version line). */
  onAbout(): void
}

/** Modal settings dialog (native <dialog>: focus trap and Esc come for free). */
export function SettingsDialog({ onClose, onAbout }: Props) {
  const { t, setting, systemLocale } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const languageId = useId()
  const toolId = useId()
  const settings = useSettings()
  const [version, setVersion] = useState('')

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
