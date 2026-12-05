import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { statusErrorCode } from '@core/scan/capabilities'
import { isScanErrorCode } from '@core/scan/errors'
import type { InputSourceKey, ScannerCapabilities, ScannerStatus } from '@core/scan/types'
import {
  isScanIpcErrorCode,
  normalizeDeviceUrl,
  type ScanApi,
  type ScanIpcErrorCode,
  type ScannedPageData,
  type ScanPageSizeChoice,
  type ScanPrefs,
  type ScanTarget
} from '../../../shared/scan'
import { Icon } from '../components/Icons'
import { useI18n, type MessageKey } from '../i18n'
import type { SimpleKey } from '../i18n/types'
import { availableSources, availableTargets, canScanFrom, reconcileChoice, resolveTarget, sourceOptions, toScanSettings, type ScanChoice } from './options'
import './scan.css'

export interface ScanDialogProps {
  api: ScanApi
  /** Remembered device address and options. */
  prefs: ScanPrefs
  /** A document is open (append / insert are offered). */
  hasDocument: boolean
  /** 1-based page shown in the viewer, for "insert after the current page". */
  currentPage: number
  /** Persists the address and options. */
  onPrefsChange(prefs: ScanPrefs): void
  /**
   * Puts the scanned pages into a document. Resolves true when done (the
   * dialog closes), false when the user backed out (the pages are kept).
   */
  onScanned(pages: ScannedPageData[], target: ScanTarget): Promise<boolean>
  onClose(): void
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'connecting' }
  | { kind: 'scanning'; received: number; cancelling: boolean }
  | { kind: 'finishing' }

const ERROR_KEYS = {
  'scan.unreachable': 'scanErrUnreachable',
  'scan.timeout': 'scanErrTimeout',
  'scan.tls': 'scanErrTls',
  'scan.busy': 'scanErrBusy',
  'scan.adfEmpty': 'scanErrAdfEmpty',
  'scan.adfJam': 'scanErrAdfJam',
  'scan.coverOpen': 'scanErrCoverOpen',
  'scan.cancelled': 'scanErrCancelled',
  'scan.unsupported': 'scanErrUnsupported',
  'scan.device': 'scanErrDevice',
  'scan.protocol': 'scanErrProtocol',
  'scan.invalidUrl': 'scanErrInvalidUrl',
  'scan.alreadyRunning': 'scanErrAlreadyRunning',
  'scan.invalidRequest': 'scanErrInvalidRequest'
} as const satisfies Record<ScanIpcErrorCode, MessageKey>

const SOURCE_KEYS = {
  platen: 'scanSourcePlaten',
  adfSimplex: 'scanSourceAdfSimplex',
  adfDuplex: 'scanSourceAdfDuplex'
} as const satisfies Record<InputSourceKey, MessageKey>

const COLOR_KEYS: Record<string, SimpleKey> = {
  BlackAndWhite1: 'scanColorBw',
  Grayscale8: 'scanColorGray',
  Grayscale16: 'scanColorGray16',
  RGB24: 'scanColorRgb',
  RGB48: 'scanColorRgb48'
}

const CONTENT_KEYS: Record<string, SimpleKey> = {
  Auto: 'scanContentAuto',
  Photo: 'scanContentPhoto',
  Text: 'scanContentText',
  TextAndPhoto: 'scanContentTextAndPhoto',
  LineArt: 'scanContentLineArt',
  Magazine: 'scanContentMagazine',
  Halftone: 'scanContentHalftone'
}

const INTENT_KEYS: Record<string, SimpleKey> = {
  Document: 'scanIntentDocument',
  TextAndGraphic: 'scanIntentTextAndGraphic',
  Photo: 'scanIntentPhoto',
  Preview: 'scanIntentPreview',
  Object: 'scanIntentObject',
  BusinessCard: 'scanIntentBusinessCard'
}

const TARGET_KEYS = {
  new: 'scanTargetNew',
  append: 'scanTargetAppend',
  insert: 'scanTargetInsert'
} as const satisfies Record<ScanTarget, MessageKey>

const choiceOf = (p: ScanPrefs): ScanChoice => ({
  source: p.source,
  colorMode: p.colorMode,
  resolution: p.resolution,
  pageSize: p.pageSize,
  contentType: p.contentType,
  intent: p.intent
})

/** Modal scan dialog: device, options reported by the device, target, progress. */
export function ScanDialog(props: ScanDialogProps) {
  const { api, prefs, hasDocument, onClose } = props
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const ids = {
    title: useId(),
    url: useId(),
    source: useId(),
    color: useId(),
    res: useId(),
    size: useId(),
    content: useId(),
    intent: useId(),
    target: useId()
  }

  const [url, setUrl] = useState(prefs.deviceUrl)
  /** Capabilities of `connectedUrl`; options are only shown for a connected device. */
  const [caps, setCaps] = useState<ScannerCapabilities | null>(null)
  const [connectedUrl, setConnectedUrl] = useState<string | null>(null)
  const [status, setStatus] = useState<ScannerStatus | null>(null)
  const [choice, setChoice] = useState<ScanChoice>(() => choiceOf(prefs))
  const [target, setTarget] = useState<ScanTarget>(() => resolveTarget(prefs.target, hasDocument))
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  /** Pages scanned so far and not yet delivered (platen: one per scan). */
  const [pages, setPages] = useState<ScannedPageData[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const phaseRef = useRef(phase)
  phaseRef.current = phase
  const busy = phase.kind !== 'idle'
  const scanning = phase.kind === 'scanning'

  const errorText = (code: unknown): string => t(isScanIpcErrorCode(code) ? ERROR_KEYS[code] : 'scanErrBuild')

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    // Closing (or unmounting) while a scan runs cancels the device job.
    return () => {
      if (phaseRef.current.kind === 'scanning') void api.cancelScan()
    }
  }, [api])

  useEffect(
    () =>
      api.onScanProgress((p) =>
        setPhase((ph) => (ph.kind === 'scanning' ? { ...ph, received: Math.max(ph.received, p.pages) } : ph))
      ),
    [api]
  )

  // Remembered device: connect right away.
  useEffect(() => {
    if (prefs.deviceUrl) void connect(prefs.deviceUrl)
    // Only once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keep the target valid if the document is closed or opened meanwhile.
  useEffect(() => setTarget((tg) => resolveTarget(tg, hasDocument)), [hasDocument])

  async function connect(address: string): Promise<void> {
    if (phaseRef.current.kind !== 'idle') return
    setError(null)
    setNotice(null)
    const normalized = normalizeDeviceUrl(address)
    if (!normalized) {
      setError(t('scanErrInvalidUrl'))
      return
    }
    setPhase({ kind: 'connecting' })
    try {
      const res = await api.getScannerCapabilities(normalized)
      if (!res.ok) {
        setCaps(null)
        setConnectedUrl(null)
        setError(errorText(res.error))
        return
      }
      const reconciled = reconcileChoice(res.value, choice)
      setCaps(res.value)
      setConnectedUrl(normalized)
      setUrl(normalized)
      if (!reconciled) {
        setError(t('scanErrNoSources'))
      } else {
        setChoice(reconciled)
        props.onPrefsChange({ ...prefs, ...reconciled, deviceUrl: normalized, target })
      }
      const st = await api.getScannerStatus(normalized)
      setStatus(st.ok ? st.value : null)
    } catch {
      setError(t('scanErrProtocol'))
    } finally {
      setPhase({ kind: 'idle' })
    }
  }

  const sources = useMemo(() => (caps ? availableSources(caps) : []), [caps])
  const opts = useMemo(() => (caps ? sourceOptions(caps, choice.source) : null), [caps, choice.source])
  const connected = !!caps && connectedUrl !== null && normalizeDeviceUrl(url) === connectedUrl
  const formatOk = !!caps && canScanFrom(caps, choice.source)
  const canScan = connected && !!opts && formatOk && !busy

  /** Changes one option; a new source re-validates every other choice. */
  function update(patch: Partial<ScanChoice>): void {
    setChoice((c) => {
      const next = { ...c, ...patch }
      return caps ? (reconcileChoice(caps, next) ?? next) : next
    })
  }

  const statusHint = useMemo(() => {
    if (!status) return null
    const code = statusErrorCode(status, choice.source !== 'platen')
    return code ? t(ERROR_KEYS[code]) : null
  }, [status, choice.source, t])

  async function scan(): Promise<void> {
    if (!caps || !connectedUrl || !canScan) return
    setError(null)
    setNotice(null)
    setStatus(null)
    const used = choice
    props.onPrefsChange({ ...prefs, ...used, deviceUrl: connectedUrl, target })
    setPhase({ kind: 'scanning', received: 0, cancelling: false })
    let collected = pages
    try {
      const res = await api.startScan(connectedUrl, toScanSettings(caps, used))
      if (!res.ok) {
        if (res.error === 'scan.cancelled') setNotice(t('scanErrCancelled'))
        else setError(errorText(res.error))
        setPhase({ kind: 'idle' })
        return
      }
      collected = [...pages, ...res.value.pages]
      setPages(collected)
    } catch {
      setError(t('scanErrProtocol'))
      setPhase({ kind: 'idle' })
      return
    }
    // The glass gives one page per scan: let the user add more. A feeder job is complete.
    if (used.source === 'platen') setPhase({ kind: 'idle' })
    else await finish(collected)
  }

  async function finish(list: ScannedPageData[] = pages): Promise<void> {
    if (!list.length) return
    setError(null)
    setPhase({ kind: 'finishing' })
    try {
      if (await props.onScanned(list, target)) {
        dialogRef.current?.close()
        return
      }
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code
      setError(errorText(isScanErrorCode(code) ? code : undefined))
    }
    setPhase({ kind: 'idle' })
  }

  function cancelScan(): void {
    if (phase.kind !== 'scanning' || phase.cancelling) return
    setPhase({ ...phase, cancelling: true })
    void api.cancelScan()
  }

  function close(): void {
    if (scanning) cancelScan()
    else if (!busy) dialogRef.current?.close()
  }

  const label = (map: Record<string, SimpleKey>, value: string): string => {
    const key = map[value]
    return key ? t(key) : value
  }
  const pending = pages.length > 0
  const platen = choice.source === 'platen'
  const progressText =
    phase.kind === 'finishing'
      ? t('scanBuilding')
      : phase.kind !== 'scanning'
        ? null
        : phase.cancelling
          ? t('scanCancelling')
          : phase.received > 0
            ? t('scanReceived', { count: pages.length + phase.received })
            : t('scanWaiting')

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog scan-dialog"
      aria-labelledby={ids.title}
      onClose={onClose}
      onCancel={(e) => {
        // Esc cancels a running scan; it never drops scanned pages silently.
        if (busy || pending) {
          e.preventDefault()
          if (scanning) cancelScan()
        }
      }}
    >
      <form
        className="settings-content"
        onSubmit={(e) => {
          e.preventDefault()
          void scan()
        }}
      >
        <header className="settings-header">
          <h2 id={ids.title}>{t('scanDialogTitle')}</h2>
          <button type="button" className="tb-btn" title={t('close')} aria-label={t('close')} disabled={busy && !scanning} onClick={close}>
            <Icon.close />
          </button>
        </header>

        <div className="scan-device">
          <label htmlFor={ids.url}>{t('scanDevice')}</label>
          <div className="scan-inline">
            <input
              id={ids.url}
              type="url"
              value={url}
              spellCheck={false}
              placeholder={t('scanDevicePlaceholder')}
              disabled={busy}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void connect(url)
                }
              }}
            />
            <button type="button" className="btn" disabled={busy || !url.trim()} onClick={() => void connect(url)}>
              {connected ? t('scanRefresh') : t('scanConnect')}
            </button>
          </div>
          <div className="scan-hint" aria-live="polite">
            {phase.kind === 'connecting'
              ? t('scanConnecting')
              : connected && caps
                ? t('scanDeviceModel', { model: caps.makeAndModel || connectedUrl })
                : t('scanDeviceHint')}
          </div>
        </div>

        {connected && opts && (
          <fieldset className="scan-fields" disabled={busy}>
            <label htmlFor={ids.source}>{t('scanSource')}</label>
            <select id={ids.source} value={choice.source} onChange={(e) => update({ source: e.target.value as InputSourceKey })}>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {t(SOURCE_KEYS[s])}
                </option>
              ))}
            </select>

            {opts.colorModes.length > 0 && (
              <>
                <label htmlFor={ids.color}>{t('scanColorMode')}</label>
                <select id={ids.color} value={choice.colorMode} onChange={(e) => update({ colorMode: e.target.value })}>
                  {opts.colorModes.map((c) => (
                    <option key={c} value={c}>
                      {label(COLOR_KEYS, c)}
                    </option>
                  ))}
                </select>
              </>
            )}

            <label htmlFor={ids.res}>{t('scanResolution')}</label>
            <select id={ids.res} value={choice.resolution} onChange={(e) => update({ resolution: Number(e.target.value) })}>
              {opts.resolutions.map((r) => (
                <option key={r} value={r}>
                  {t('scanResolutionDpi', { dpi: r })}
                </option>
              ))}
            </select>

            <label htmlFor={ids.size}>{t('scanPageSize')}</label>
            <select id={ids.size} value={choice.pageSize} onChange={(e) => update({ pageSize: e.target.value as ScanPageSizeChoice })}>
              {opts.pageSizes.map((s) => (
                <option key={s} value={s}>
                  {s === 'full' ? t('scanPageSizeFull') : s}
                </option>
              ))}
            </select>

            {opts.contentTypes.length > 0 && (
              <>
                <label htmlFor={ids.content}>{t('scanContentType')}</label>
                <select id={ids.content} value={choice.contentType} onChange={(e) => update({ contentType: e.target.value })}>
                  <option value="">{t('scanDeviceDefault')}</option>
                  {opts.contentTypes.map((c) => (
                    <option key={c} value={c}>
                      {label(CONTENT_KEYS, c)}
                    </option>
                  ))}
                </select>
              </>
            )}

            {opts.intents.length > 0 && (
              <>
                <label htmlFor={ids.intent}>{t('scanIntent')}</label>
                <select id={ids.intent} value={choice.intent} onChange={(e) => update({ intent: e.target.value })}>
                  <option value="">{t('scanDeviceDefault')}</option>
                  {opts.intents.map((c) => (
                    <option key={c} value={c}>
                      {label(INTENT_KEYS, c)}
                    </option>
                  ))}
                </select>
              </>
            )}

            <label htmlFor={ids.target}>{t('scanTarget')}</label>
            <select id={ids.target} value={target} onChange={(e) => setTarget(e.target.value as ScanTarget)}>
              {availableTargets(hasDocument).map((tg) => (
                <option key={tg} value={tg}>
                  {tg === 'insert' ? t('scanTargetInsert', { page: props.currentPage }) : t(TARGET_KEYS[tg])}
                </option>
              ))}
            </select>
          </fieldset>
        )}

        {connected && !formatOk && <div className="scan-error">{t('scanErrNoFormat')}</div>}
        {!busy && statusHint && !error && <div className="scan-hint scan-status">{statusHint}</div>}

        {pending && !busy && (
          <div className="scan-review" role="status">
            {platen ? t('scanPlatenNext', { count: pages.length }) : t('scanPagesReady', { count: pages.length })}
          </div>
        )}

        {notice && <div className="scan-hint scan-status">{notice}</div>}
        {error && (
          <div className="scan-error" role="alert">
            {error}
          </div>
        )}

        {progressText && (
          <div className="scan-progress" role="status" aria-live="polite">
            <progress />
            <span>{progressText}</span>
          </div>
        )}

        <footer className="scan-buttons">
          {phase.kind === 'scanning' ? (
            <button type="button" className="btn" disabled={phase.cancelling} onClick={cancelScan}>
              {t('scanCancel')}
            </button>
          ) : (
            <button type="button" className="btn" disabled={busy} onClick={() => dialogRef.current?.close()}>
              {t('cancel')}
            </button>
          )}
          {pending && (
            <button type="button" className="btn primary" disabled={busy} onClick={() => void finish()}>
              {t('scanFinish')}
            </button>
          )}
          <button type="submit" className={pending ? 'btn' : 'btn primary'} disabled={!canScan}>
            {pending && platen ? t('scanAnother') : t('scanButton')}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
