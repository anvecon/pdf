import { useEffect, useId, useMemo, useRef, useState } from 'react'
// Layout, range and duplex planning only: the composer (pdf-lib work) runs in the worker.
import { MAX_MANUAL_DUPLEX_SHEETS, manualDuplexSheetCount } from '@core/print/duplex'
import { MAX_CUSTOM_SCALE, MIN_CUSTOM_SCALE, PAPER_SIZES, type LayoutOptions } from '@core/print/layout'
import { formatPageRange, resolvePrintPages } from '@core/print/range'
import {
  DEFAULT_PRINT_SETTINGS,
  isManualDuplex,
  MAX_COPIES,
  PAPER_CHOICES,
  PRINT_ERROR_CODES,
  type DuplexMode,
  type NetworkPrinterSummary,
  type PaperId,
  type PrintApi,
  type PrintErrorCode,
  type PrinterDetails,
  type PrinterSummary,
  type PrintSettings
} from '../../../shared/print'
import { Icon } from '../components/Icons'
import type { PDFDocumentProxy } from '../viewer/pdfjs'
import { useI18n } from '../i18n'
import { ManualDuplexPrompt } from './ManualDuplexPrompt'
import { PrintPreview } from './PrintPreview'
import { printDocument, printManualDuplex } from './printDocument'
import './print.css'

export interface PrintDialogProps {
  /** Current document bytes (with all edits). */
  bytes: Uint8Array
  pageCount: number
  /** 0-based page shown in the viewer. */
  currentPage: number
  /** 0-based selected pages (thumbnail selection); empty or absent = none. */
  selectedPages?: readonly number[]
  /** The viewer's PDF.js document, reused for the preview. */
  pdf: PDFDocumentProxy | null
  api: PrintApi
  initialSettings?: Partial<PrintSettings>
  /** Called with the options used, when a job was sent (to persist them). */
  onPrinted?(settings: PrintSettings, printer: PrinterSummary): void
  onClose(): void
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'preparing'; done: number; total: number }
  | { kind: 'sending'; pass?: 'fronts' | 'backs' }
  /** Manual two-sided: waiting for the user to turn the stack over. */
  | { kind: 'flip'; blankBack: boolean }

/** Fallback when the printer's default paper is unknown. */
function localeDefaultPaper(): PaperId {
  const region = new Intl.Locale(navigator.language).maximize().region
  return region === 'US' || region === 'CA' || region === 'MX' ? 'Letter' : 'A4'
}

const ERROR_KEYS = {
  ERR_PRINT_INVALID: 'printErrInvalid',
  ERR_PRINTER_NOT_FOUND: 'printErrPrinterNotFound',
  ERR_PRINT_LOAD: 'printErrLoad',
  ERR_PRINT_FAILED: 'printErrFailed',
  ERR_PRINT_BUSY: 'printErrBusy'
} as const satisfies Record<PrintErrorCode, string>

const mm = (pt: number) => Math.round((pt / 72) * 25.4)

/** Modal print dialog: printer, pages, paper, scaling, orientation, color, duplex, preview. */
export function PrintDialog(props: PrintDialogProps) {
  const { bytes, pageCount, currentPage, pdf, api, onClose } = props
  const { t } = useI18n()
  const selection = props.selectedPages ?? []
  const dialogRef = useRef<HTMLDialogElement>(null)
  const ids = { title: useId(), printer: useId(), copies: useId(), range: useId(), paper: useId(), scale: useId(), pct: useId(), orient: useId(), color: useId(), duplex: useId() }

  const [settings, setSettings] = useState<PrintSettings>(() => {
    const s = { ...DEFAULT_PRINT_SETTINGS, ...props.initialSettings }
    if (selection.length > 1) s.rangeMode = 'selection'
    else if (s.rangeMode === 'selection' || s.rangeMode === 'current') s.rangeMode = 'all'
    return s
  })
  const [customRange, setCustomRange] = useState(() => (selection.length > 0 ? formatPageRange([...selection].sort((a, b) => a - b)) : ''))
  const [printers, setPrinters] = useState<PrinterSummary[] | null>(null)
  const [unadded, setUnadded] = useState<NetworkPrinterSummary[]>([])
  const [details, setDetails] = useState<PrinterDetails | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const flipRef = useRef<((go: boolean) => void) | null>(null)
  const printButtonRef = useRef<HTMLButtonElement>(null)
  const set = <K extends keyof PrintSettings>(key: K, value: PrintSettings[K]) => setSettings((s) => ({ ...s, [key]: value }))

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      abortRef.current?.abort()
      flipRef.current?.(false)
    }
  }, [])

  // Network printers that Windows has no queue for (slower: a network search). Hint only.
  useEffect(() => {
    let alive = true
    api
      .findUnaddedPrinters()
      .then((list) => alive && setUnadded(list))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [api])

  // Printers: keep the remembered one if it still exists, else the system default.
  useEffect(() => {
    let alive = true
    api
      .listPrinters()
      .then((list) => {
        if (!alive) return
        setPrinters(list)
        setSettings((s) => {
          if (list.some((p) => p.name === s.deviceName)) return s
          const pick = list.find((p) => p.isDefault) ?? list[0]
          return { ...s, deviceName: pick?.name ?? '' }
        })
      })
      .catch(() => alive && setPrinters([]))
    return () => {
      alive = false
    }
  }, [api])

  // The Print button is disabled until the printers are known; focus it then.
  useEffect(() => {
    if (printers?.length) printButtonRef.current?.focus()
  }, [printers])

  useEffect(() => {
    if (!settings.deviceName) return
    let alive = true
    setDetails(null)
    api
      .getPrinterDetails(settings.deviceName)
      .then((d) => alive && setDetails(d))
      .catch(() => alive && setDetails({ paper: null, duplex: null, color: null }))
    return () => {
      alive = false
    }
  }, [api, settings.deviceName])

  const range = useMemo(
    () => resolvePrintPages(settings.rangeMode, { pageCount, currentPage, selection, custom: customRange }),
    [settings.rangeMode, pageCount, currentPage, selection.join(','), customRange]
  )
  const paperId: PaperId = settings.paper === 'printer' ? (details?.paper ?? localeDefaultPaper()) : settings.paper
  const paper = PAPER_SIZES[paperId]
  const layout: LayoutOptions = { scaleMode: settings.scaleMode, customScale: settings.customScale, orientation: settings.orientation }
  const busy = phase.kind !== 'idle'
  const printer = printers?.find((p) => p.name === settings.deviceName)
  const manual = isManualDuplex(settings.duplex)
  const manualSheets = manual && range.ok ? manualDuplexSheetCount(range.indices.length, settings.copies) : 0
  const manualTooMany = manualSheets > MAX_MANUAL_DUPLEX_SHEETS
  const canPrint = !busy && range.ok && !!printer && !manualTooMany
  // The driver would drop two-sided printing (see src/main/print/index.ts).
  const driverDuplexMissing = details?.duplex === false && (settings.duplex === 'longEdge' || settings.duplex === 'shortEdge')

  const rangeError = range.ok
    ? null
    : range.error === 'empty'
      ? settings.rangeMode === 'custom'
        ? t('printRangeErrorEmpty')
        : null
      : range.error === 'syntax'
        ? t('printRangeErrorSyntax', { token: range.token })
        : t('printRangeErrorOutOfRange', { token: range.token, total: pageCount })

  const errorText = (e: string): string => {
    const code = PRINT_ERROR_CODES.find((c) => e.includes(c))
    return code ? t(ERROR_KEYS[code]) : t('printError', { message: e })
  }

  async function start(systemDialog: boolean): Promise<void> {
    if (!range.ok || !printer || busy) return
    setError(null)
    const ac = new AbortController()
    abortRef.current = ac
    setPhase({ kind: 'preparing', done: 0, total: range.indices.length })
    if (manual) return startManual(ac)
    try {
      const result = await printDocument(
        api,
        {
          bytes,
          indices: range.indices,
          deviceName: printer.name,
          paper: paperId,
          scaleMode: settings.scaleMode,
          customScale: settings.customScale,
          orientation: settings.orientation,
          copies: settings.copies,
          collate: settings.collate,
          color: settings.color,
          duplex: settings.duplex as DuplexMode,
          systemDialog
        },
        (done, total) => setPhase({ kind: 'preparing', done, total }),
        () => setPhase({ kind: 'sending' }),
        ac.signal
      )
      if (ac.signal.aborted) return
      if (result.ok) {
        props.onPrinted?.(settings, printer)
        dialogRef.current?.close()
        return
      }
      setPhase({ kind: 'idle' })
      if (!result.cancelled) setError(errorText(result.error ?? 'ERR_PRINT_FAILED'))
    } catch (err) {
      setPhase({ kind: 'idle' })
      if (err instanceof DOMException && err.name === 'AbortError') return
      setError(errorText(err instanceof Error ? err.message : String(err)))
    } finally {
      if (abortRef.current === ac) abortRef.current = null
    }
  }

  async function startManual(ac: AbortController): Promise<void> {
    if (!range.ok || !printer) return
    try {
      const result = await printManualDuplex(
        api,
        {
          bytes,
          indices: range.indices,
          deviceName: printer.name,
          paper: paperId,
          scaleMode: settings.scaleMode,
          customScale: settings.customScale,
          orientation: settings.orientation,
          copies: settings.copies,
          collate: settings.collate,
          color: settings.color
        },
        {
          edge: settings.duplex === 'manualShort' ? 'short' : 'long',
          reverseBacks: settings.manualReverseBacks,
          rotateBacks: settings.manualRotateBacks
        },
        {
          onProgress: (done, total) => setPhase({ kind: 'preparing', done, total }),
          onSending: (pass) => setPhase({ kind: 'sending', pass }),
          waitForFlip: ({ blankBack }) =>
            new Promise<boolean>((resolve) => {
              flipRef.current = (go) => {
                flipRef.current = null
                resolve(go)
              }
              setPhase({ kind: 'flip', blankBack })
            }),
          signal: ac.signal
        }
      )
      if (ac.signal.aborted) return
      if (result.ok || (result.cancelled && result.frontsSent)) {
        props.onPrinted?.(settings, printer)
        dialogRef.current?.close()
        return
      }
      setPhase({ kind: 'idle' })
      if (!result.cancelled) setError(errorText(result.error ?? 'ERR_PRINT_FAILED'))
    } catch (err) {
      setPhase({ kind: 'idle' })
      if (err instanceof DOMException && err.name === 'AbortError') return
      setError(errorText(err instanceof Error ? err.message : String(err)))
    } finally {
      if (abortRef.current === ac) abortRef.current = null
    }
  }

  function cancel(): void {
    if (phase.kind === 'flip') {
      flipRef.current?.(false)
      return
    }
    if (phase.kind === 'preparing') {
      abortRef.current?.abort()
      setPhase({ kind: 'idle' })
    } else if (!busy) {
      dialogRef.current?.close()
    }
  }

  const sheetCount = range.ok ? (manual ? manualDuplexSheetCount(range.indices.length, 1) : range.indices.length) : 0
  const percent = phase.kind === 'preparing' && phase.total > 0 ? Math.round((phase.done / phase.total) * 100) : 0

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog print-dialog"
      aria-labelledby={ids.title}
      onClose={onClose}
      onCancel={(e) => {
        // Esc while sending would orphan the job's UI; while preparing it cancels.
        if (busy) {
          e.preventDefault()
          cancel()
        }
      }}
    >
      <form
        className="settings-content"
        onSubmit={(e) => {
          e.preventDefault()
          void start(false)
        }}
      >
        <header className="settings-header">
          <h2 id={ids.title}>{t('printDialogTitle')}</h2>
          <button type="button" className="tb-btn" title={t('close')} aria-label={t('close')} disabled={busy && phase.kind !== 'flip'} onClick={cancel}>
            <Icon.close />
          </button>
        </header>

        {phase.kind === 'flip' && (
          <ManualDuplexPrompt
            edge={settings.duplex === 'manualShort' ? 'short' : 'long'}
            blankBack={phase.blankBack}
            onContinue={() => flipRef.current?.(true)}
            onCancel={() => flipRef.current?.(false)}
          />
        )}

        <div className="print-body" hidden={phase.kind === 'flip'}>
          <fieldset className="print-fields" disabled={busy}>
            <label htmlFor={ids.printer} className="print-label-top">
              {t('printPrinter')}
            </label>
            <div>
              <select
                id={ids.printer}
                value={settings.deviceName}
                onChange={(e) => set('deviceName', e.target.value)}
                disabled={!printers || printers.length === 0}
              >
                {!printers && <option value={settings.deviceName}>{t('printLoadingPrinters')}</option>}
                {printers?.length === 0 && <option value="">{t('printNoPrinters')}</option>}
                {printers?.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.isDefault ? t('printPrinterDefault', { name: p.displayName }) : p.displayName}
                  </option>
                ))}
              </select>
              {unadded.length > 0 && (
                <details className="print-unadded">
                  <summary>{t('printUnaddedTitle', { count: unadded.length })}</summary>
                  <div className="print-unadded-body">
                    <ul>
                      {unadded.map((p) => (
                        <li key={`${p.name}|${p.address ?? ''}`}>
                          {p.name}
                          {p.address && <span className="print-unadded-address"> · {p.address}</span>}
                        </li>
                      ))}
                    </ul>
                    <span className="print-hint">{t('printUnaddedHint')}</span>
                    <button type="button" className="btn" onClick={() => void api.openPrinterSettings()}>
                      {t('printOpenPrinterSettings')}
                    </button>
                  </div>
                </details>
              )}
            </div>

            <label htmlFor={ids.copies}>{t('printCopies')}</label>
            <div className="print-inline">
              <input
                id={ids.copies}
                type="number"
                min={1}
                max={MAX_COPIES}
                value={settings.copies}
                onChange={(e) => set('copies', Math.min(MAX_COPIES, Math.max(1, Math.trunc(Number(e.target.value)) || 1)))}
              />
              <label className="print-check">
                <input type="checkbox" checked={settings.collate} disabled={settings.copies < 2} onChange={(e) => set('collate', e.target.checked)} />
                {t('printCollate')}
              </label>
            </div>

            <span id={ids.range} className="print-label">
              {t('printPages')}
            </span>
            <div className="print-radios" role="radiogroup" aria-labelledby={ids.range}>
              <label className="print-check">
                <input type="radio" name="range" checked={settings.rangeMode === 'all'} onChange={() => set('rangeMode', 'all')} />
                {t('printRangeAll')}
              </label>
              <label className="print-check">
                <input type="radio" name="range" checked={settings.rangeMode === 'current'} onChange={() => set('rangeMode', 'current')} />
                {t('printRangeCurrent', { page: currentPage + 1 })}
              </label>
              <label className="print-check">
                <input
                  type="radio"
                  name="range"
                  disabled={selection.length === 0}
                  checked={settings.rangeMode === 'selection'}
                  onChange={() => set('rangeMode', 'selection')}
                />
                {t('printRangeSelection', { pages: selection.length ? formatPageRange([...selection].sort((a, b) => a - b)) : '–' })}
              </label>
              <label className="print-check print-custom">
                <input type="radio" name="range" checked={settings.rangeMode === 'custom'} onChange={() => set('rangeMode', 'custom')} />
                {t('printRangeCustom')}
                <input
                  type="text"
                  value={customRange}
                  placeholder={t('printRangePlaceholder')}
                  aria-label={t('printRangeCustom')}
                  aria-invalid={settings.rangeMode === 'custom' && !!rangeError}
                  onFocus={() => set('rangeMode', 'custom')}
                  onChange={(e) => setCustomRange(e.target.value)}
                />
              </label>
              {rangeError && <div className="print-error">{rangeError}</div>}
            </div>

            <label htmlFor={ids.paper}>{t('printPaper')}</label>
            <select id={ids.paper} value={settings.paper} onChange={(e) => set('paper', e.target.value as PrintSettings['paper'])}>
              {PAPER_CHOICES.map((p) => (
                <option key={p} value={p}>
                  {p === 'printer' ? (details?.paper ? t('printPaperPrinter', { paper: details.paper }) : t('printPaperPrinterUnknown')) : p}
                </option>
              ))}
            </select>

            <label htmlFor={ids.scale}>{t('printScale')}</label>
            <div className="print-inline">
              <select id={ids.scale} value={settings.scaleMode} onChange={(e) => set('scaleMode', e.target.value as PrintSettings['scaleMode'])}>
                <option value="fit">{t('printScaleFit')}</option>
                <option value="shrink">{t('printScaleShrink')}</option>
                <option value="actual">{t('printScaleActual')}</option>
                <option value="custom">{t('printScaleCustom')}</option>
              </select>
              {settings.scaleMode === 'custom' && (
                <span className="print-pct">
                  <input
                    id={ids.pct}
                    type="number"
                    min={MIN_CUSTOM_SCALE}
                    max={MAX_CUSTOM_SCALE}
                    value={settings.customScale}
                    aria-label={t('printScalePercent')}
                    onChange={(e) => set('customScale', Math.min(MAX_CUSTOM_SCALE, Math.max(MIN_CUSTOM_SCALE, Math.round(Number(e.target.value)) || 100)))}
                  />
                  %
                </span>
              )}
            </div>

            <label htmlFor={ids.orient}>{t('printOrientation')}</label>
            <select id={ids.orient} value={settings.orientation} onChange={(e) => set('orientation', e.target.value as PrintSettings['orientation'])}>
              <option value="auto">{t('printOrientationAuto')}</option>
              <option value="portrait">{t('printOrientationPortrait')}</option>
              <option value="landscape">{t('printOrientationLandscape')}</option>
            </select>

            <label htmlFor={ids.color}>{t('printColorMode')}</label>
            <select id={ids.color} value={settings.color ? 'color' : 'gray'} onChange={(e) => set('color', e.target.value === 'color')}>
              <option value="color">{t('printColor')}</option>
              <option value="gray">{t('printGrayscale')}</option>
            </select>

            <label htmlFor={ids.duplex} className="print-label-top">
              {t('printDuplex')}
            </label>
            <div>
              <select id={ids.duplex} value={settings.duplex} onChange={(e) => set('duplex', e.target.value as PrintSettings['duplex'])}>
                <option value="simplex">{t('printDuplexSimplex')}</option>
                <option value="longEdge">{t('printDuplexLong')}</option>
                <option value="shortEdge">{t('printDuplexShort')}</option>
                <option value="manualLong">{t('printDuplexManualLong')}</option>
                <option value="manualShort">{t('printDuplexManualShort')}</option>
              </select>
              {driverDuplexMissing && (
                <div className="print-warning" role="status">
                  <span>{t('printDuplexUnsupported')}</span>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => set('duplex', settings.duplex === 'shortEdge' ? 'manualShort' : 'manualLong')}
                  >
                    {t('printDuplexUseManual')}
                  </button>
                </div>
              )}
              {manual && (
                <div className="print-manual">
                  <div className="print-hint">{t('printManualInfo')}</div>
                  <label className="print-check">
                    <input type="checkbox" checked={settings.manualReverseBacks} onChange={(e) => set('manualReverseBacks', e.target.checked)} />
                    {t('printManualReverse')}
                  </label>
                  <label className="print-check">
                    <input type="checkbox" checked={settings.manualRotateBacks} onChange={(e) => set('manualRotateBacks', e.target.checked)} />
                    {t('printManualRotate')}
                  </label>
                  {manualTooMany && <div className="print-error">{t('printManualTooMany', { count: manualSheets })}</div>}
                </div>
              )}
            </div>
          </fieldset>

          <aside className="print-side" aria-label={t('printPreview')}>
            <PrintPreview
              bytes={bytes}
              pdf={pdf}
              pageIndex={range.ok ? range.indices[0]! : null}
              paper={paper}
              layout={layout}
            />
            <div className="print-meta">
              <div>
                {paperId} · {t('printPaperSizeMm', { width: mm(paper.width), height: mm(paper.height) })}
              </div>
              {range.ok && <div>{t('printSheetCount', { count: sheetCount })}</div>}
            </div>
          </aside>
        </div>

        {error && (
          <div className="print-error print-error-banner" role="alert">
            {error}
          </div>
        )}

        {busy && phase.kind !== 'flip' && (
          <div className="print-progress" role="status" aria-live="polite">
            <progress max={100} value={phase.kind === 'preparing' ? percent : undefined} />
            <span>
              {phase.kind === 'preparing'
                ? t('printPreparing', { current: phase.done, total: phase.total })
                : phase.kind === 'sending' && phase.pass
                  ? t(phase.pass === 'fronts' ? 'printManualSendingFronts' : 'printManualSendingBacks')
                  : t('printSending')}
            </span>
          </div>
        )}

        <footer className="print-buttons" hidden={phase.kind === 'flip'}>
          <button type="button" className="btn print-system" disabled={!canPrint || manual} title={t('printSystemDialogTooltip')} onClick={() => void start(true)}>
            {t('printSystemDialog')}
          </button>
          <button type="button" className="btn" disabled={phase.kind === 'sending'} onClick={cancel}>
            {t('cancel')}
          </button>
          <button ref={printButtonRef} type="submit" className="btn btn-primary" disabled={!canPrint}>
            {t('printButton')}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
