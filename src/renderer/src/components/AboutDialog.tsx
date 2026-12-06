import { useEffect, useId, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { Icon } from './Icons'
import { EXTERNAL_LINKS } from '../../../shared/externalLinks'
// The repo's LICENSE (Apache-2.0), bundled as text: shown inside the dialog, never in a new window.
import licenseText from '../../../../LICENSE?raw'
import appIcon from '../../../../resources/icons/app-256.png'

/**
 * Components bundled into the app, with their licenses (names and license ids stay untranslated).
 * Keep in step with NOTICE and package.json: the renderer bundle (pdf.js, pdf-lib and its
 * dependencies, React), pdf.js runtime assets copied into out/renderer/pdfjs (decoders, fonts,
 * ICC profile; their license files ship next to them), the OCR engine (tesseract.js and its wasm
 * core, onnxruntime-web and its wasm, traineddata and PP-OCR models in out/renderer/ocr) and the
 * Electron runtime.
 */
const THIRD_PARTY: readonly { name: string; license: string }[] = [
  { name: 'PDF.js', license: 'Apache-2.0' },
  { name: 'PDFium (JBIG2 decoder, Foxit fonts)', license: 'BSD-3-Clause' },
  { name: 'OpenJPEG', license: 'BSD-2-Clause' },
  { name: 'qcms', license: 'MIT' },
  { name: 'QuickJS', license: 'MIT' },
  { name: 'Liberation Sans fonts', license: 'GPL-2.0 with font exception' },
  { name: 'CGATS001 ICC profile', license: 'CC0-1.0' },
  { name: 'pdf-lib', license: 'MIT' },
  { name: '@pdf-lib/fontkit', license: 'MIT' },
  { name: '@pdf-lib/standard-fonts', license: 'MIT' },
  { name: '@pdf-lib/upng', license: 'MIT' },
  { name: 'pako', license: 'MIT AND Zlib' },
  { name: 'tslib', license: '0BSD' },
  { name: 'React, React DOM, Scheduler', license: 'MIT' },
  { name: 'tesseract.js, tesseract.js-core', license: 'Apache-2.0' },
  { name: 'Tesseract OCR', license: 'Apache-2.0' },
  { name: 'Tesseract trained data (tessdata_fast: rus, tur, eng)', license: 'Apache-2.0' },
  { name: 'Leptonica', license: 'BSD-2-Clause' },
  { name: 'libpng', license: 'libpng-2.0' },
  { name: 'zlib', license: 'Zlib' },
  { name: 'libjpeg (Independent JPEG Group)', license: 'IJG' },
  { name: 'libtiff', license: 'libtiff' },
  { name: 'wasm-feature-detect, idb-keyval', license: 'Apache-2.0' },
  { name: 'buffer, base64-js, regenerator-runtime, zlib.js, bmp-js, is-url', license: 'MIT' },
  { name: 'ieee754', license: 'BSD-3-Clause' },
  { name: 'ONNX Runtime Web', license: 'MIT' },
  { name: 'ONNX, Abseil, FlatBuffers', license: 'Apache-2.0' },
  { name: 'Protocol Buffers, RE2', license: 'BSD-3-Clause' },
  { name: 'nlohmann/json, SafeInt, Emscripten runtime', license: 'MIT' },
  { name: 'Eigen', license: 'MPL-2.0' },
  { name: 'PaddleOCR PP-OCRv5 models', license: 'Apache-2.0' },
  { name: 'RapidOCR (ONNX model conversion)', license: 'Apache-2.0' },
  { name: 'Electron', license: 'MIT' }
]

/**
 * The license as paragraphs: LICENSE is hard-wrapped at 80 columns, which wraps badly in a
 * narrow box. Only whitespace changes; the words stay exactly as in the file.
 */
const LICENSE_PARAGRAPHS: readonly string[] = licenseText
  .split(/\r?\n\s*\r?\n/)
  .map((p) => p.split(/\r?\n/).map((line) => line.trim()).join(' ').trim())
  .filter((p) => p.length > 0)

interface Props {
  onClose(): void
  /** Reopens "What's new" (the CHANGELOG entry of this version). */
  onWhatsNew(): void
}

/** Modal About dialog (native <dialog>, like SettingsDialog). */
export function AboutDialog({ onClose, onWhatsNew }: Props) {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const licenseId = useId()
  const [version, setVersion] = useState('')
  const [showLicense, setShowLicense] = useState(false)

  useEffect(() => {
    void window.api.getAppVersion().then(setVersion)
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  /** Opened by the main process only if allowlisted (shared/externalLinks.ts). */
  const link = (url: string, text: string) => (
    <button className="about-link" title={url} onClick={() => void window.api.openExternalLink(url)}>
      {text}
    </button>
  )

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog about-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        // Click on the backdrop (outside the content box) closes the dialog.
        if (e.target === e.currentTarget) e.currentTarget.close()
      }}
    >
      <div className="settings-content">
        <header className="settings-header">
          <h2 id={titleId}>{t('about')}</h2>
          <button className="tb-btn" title={t('close')} aria-label={t('close')} onClick={() => dialogRef.current?.close()}>
            <Icon.close />
          </button>
        </header>

        <div className="about-product">
          <img src={appIcon} width={56} height={56} alt="" />
          <div>
            <div className="about-name">Anvecon PDF</div>
            {version && (
              <div className="about-muted">
                {t('aboutVersion', { version })}
                {' · '}
                <button className="about-link" onClick={onWhatsNew}>
                  {t('aboutWhatsNew')}
                </button>
              </div>
            )}
            <div className="about-muted">Copyright © 2026 Anvecon</div>
          </div>
        </div>

        <section className="about-section">
          <div className="about-license-row">
            <span>{t('aboutLicensed')}</span>
            <button
              className="about-link"
              autoFocus
              aria-expanded={showLicense}
              aria-controls={licenseId}
              onClick={() => setShowLicense((v) => !v)}
            >
              {showLicense ? t('aboutHideLicense') : t('aboutShowLicense')}
            </button>
          </div>
          {showLicense && (
            <div id={licenseId} className="about-license" lang="en" tabIndex={0} role="document" aria-label={t('aboutLicenseText')}>
              {LICENSE_PARAGRAPHS.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          )}
        </section>

        <section className="about-section">
          <h3>{t('aboutThirdParty')}</h3>
          <ul className="about-components" lang="en">
            {THIRD_PARTY.map((c) => (
              <li key={c.name}>
                <span>{c.name}</span>
                <span className="about-muted">{c.license}</span>
              </li>
            ))}
          </ul>
          <p className="about-note">{t('aboutChromiumLicenses')}</p>
        </section>

        <dl className="about-links">
          <dt>{t('aboutWebsite')}</dt>
          <dd>{link(EXTERNAL_LINKS.website, 'anvecon.com')}</dd>
          <dt>{t('aboutContact')}</dt>
          <dd>{link(EXTERNAL_LINKS.email, 'contact@anvecon.com')}</dd>
          <dt>{t('aboutPrivacy')}</dt>
          <dd>{link(EXTERNAL_LINKS.privacy, t('aboutPrivacyPolicy'))}</dd>
        </dl>

        <p className="about-note">{t('aboutTrademark')}</p>
      </div>
    </dialog>
  )
}
