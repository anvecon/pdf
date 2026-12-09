import { useEffect, useId, useMemo, useReducer, useRef, useState } from 'react'
import { statusErrorCode } from '@core/scan/capabilities'
import { isScanErrorCode } from '@core/scan/errors'
import type { InputSourceKey, ScannerCapabilities, ScannerStatus } from '@core/scan/types'
import {
  MAX_SCAN_PROFILE_NAME_LENGTH,
  MAX_SCAN_TEMPLATE_LENGTH,
  SCAN_BLANK_SKIP_LEVELS,
  SCAN_DOC_TYPES,
  SCAN_FILE_FORMATS,
  SCAN_PAGE_ROTATIONS,
  SCAN_PASSPORT_LAYOUTS,
  scanRotationDegrees,
  isScanIpcErrorCode,
  isWiaDeviceUrl,
  normalizeDeviceUrl,
  type ScanApi,
  type ScanDestination,
  type ScanDocumentTarget,
  type ScanFileFormat,
  type ScanIpcErrorCode,
  type ScannedPageData,
  type ScannerListEntry,
  type ScanPageSizeChoice,
  type ScanPrefs,
  type ScanBlankSkip,
  type ScanCleanup,
  type ScanDocType,
  type ScanLayoutOptions,
  type ScanPageRotation,
  type ScanPassportLayout,
  type ScanProfileDevice,
  type ScanTarget
} from '../../../shared/scan'
import { Icon } from '../components/Icons'
import { useI18n, type MessageKey } from '../i18n'
import type { SimpleKey } from '../i18n/types'
import { MANUAL_DEVICE, autoPick, deviceOptions, fallbackLabel, findRemembered, manualAddress, rememberedDevice, scannerLabels, type WiaText } from './devices'
import { SCAN_FILE_NAME_PRESETS, effectiveTemplate, expandScanTemplate, plannedScanNames, presetIndex } from './fileName'
import { jpegToPng, rotateJpeg } from './imageConvert'
import { availableSources, availableTargets, canScanFrom, reconcileChoice, resolveTarget, sourceOptions, toScanSettings, type ScanChoice } from './options'
import { applyProfile, canAddProfile, choiceOf, cleanupOf, isProfileModified, layoutOf, makeProfile, newProfileId, pageOptionsOf, sameDevice, seedProfiles, type ScanState } from './profiles'
import { analysePreview, composeDocPage, detectPageObject, extractDocItem, releaseDocItems, type DocItem } from './scanDocCanvas'
import { DOC_MAX_DPI, docLayout, docPrompt, docResolution, docResolutions, docScanChoice, itemLabel, reducedPages, reviewAfterScan, turn, turnedSize } from './scanDocFlow'
import { EMPTY_PREVIEW, acceptScanResult, freshFrame, previewAvailability, previewChoice, previewReducer, releasedImage, type PreviewEvent, type PreviewState } from './scanPreview'
import { classifyObject, firstItemSuggestion, shouldCheckFirstItem, suggestDocType, type DocSuggestion, type FirstItemContext, type SuggestedKind } from './scanSuggest'
import { BitmapCanvas, ScanPreviewPane, type PaneEntry } from './ScanPreviewPane'
import { PREVIEW_SELECTION, canRemovePending, createObjectKeys, itemKey, pageImageSize, paneReducer, panePaused, physicalSize, resolveLarge, type PaneEvent, type PaneSelection } from './scanPane'
import { LARGE_MAX_SIDE, THUMB_MAX_SIDE, makePaneBitmap, type PaneSource } from './scanPaneImages'
import { ThumbStore, type ThumbRequest } from './scanThumbs'
import { DocReview } from './DocReview'
import { layoutModeOf } from './scanLayout'
import { cleanupEnabled, type CleanupResult } from './scanCleanup'
import { cleanScannedPages } from './scanCleanupCanvas'
import { cleanScanPages, cleanupNotes, needsBlankReview, pagesToDeliver, summarizeCleanup, toggleKeep, type CleanupNote } from './scanCleanupFlow'
import { scannedPagesToFiles } from './scanDocument'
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
  onScanned(pages: ScannedPageData[], target: ScanDocumentTarget, note?: ScanResultNote): Promise<boolean>
  /** Opens a PDF just saved to a folder in the app ("open after saving"); the dialog closes first. */
  onOpenSaved?(path: string): void
  onClose(): void
}

/** Text shown with the scan result (cleanup outcome); `important` for a failure the user must notice. */
export interface ScanResultNote {
  text: string
  important: boolean
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'connecting' }
  | { kind: 'scanning'; received: number; cancelling: boolean }
  /** A low-resolution scan of the whole glass for the preview pane (never a pending page). */
  | { kind: 'previewing'; cancelling: boolean }
  | { kind: 'cleaning'; done: number; total: number }
  /** Pages judged blank are shown before they are left out; `keep` = removed pages the user keeps. */
  | { kind: 'review'; list: ScannedPageData[]; result: CleanupResult; keep: ReadonlySet<number> }
  /** ID card / passport: finding the item on the glass. */
  | { kind: 'analysing' }
  /** ID card / passport: the composed pages are shown before they are delivered. */
  | { kind: 'layout' }
  | { kind: 'finishing' }

const SKIP_BLANK_KEYS = {
  off: 'scanSkipBlankOff',
  low: 'scanSkipBlankLow',
  normal: 'scanSkipBlankNormal',
  high: 'scanSkipBlankHigh'
} as const satisfies Record<ScanBlankSkip, MessageKey>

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
  'scan.invalidRequest': 'scanErrInvalidRequest',
  'scan.folderNotFound': 'scanErrFolderNotFound',
  'scan.folderNotAllowed': 'scanErrFolderNotAllowed',
  'scan.writeFailed': 'scanErrWriteFailed'
} as const satisfies Record<ScanIpcErrorCode, MessageKey>

const ROTATION_KEYS = {
  none: 'scanRotateNone',
  left: 'scanRotateLeft',
  right: 'scanRotateRight',
  half: 'scanRotateHalf'
} as const satisfies Record<ScanPageRotation, MessageKey>

const DOC_TYPE_KEYS = {
  standard: 'scanDocTypeStandard',
  idCard: 'scanDocTypeIdCard',
  passport: 'scanDocTypePassport'
} as const satisfies Record<ScanDocType, MessageKey>

const PASSPORT_LAYOUT_KEYS = {
  two: 'scanPassportTwo',
  one: 'scanPassportOne'
} as const satisfies Record<ScanPassportLayout, MessageKey>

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
  insert: 'scanTargetInsert',
  folder: 'scanTargetFolder'
} as const satisfies Record<ScanTarget, MessageKey>

const FORMAT_KEYS = {
  pdf: 'scanFormatPdf',
  jpeg: 'scanFormatJpeg',
  png: 'scanFormatPng'
} as const satisfies Record<ScanFileFormat, MessageKey>

/** "Looks like …" line of a suggestion, by the class of the item. */
const SUGGEST_KEYS = {
  card: 'scanSuggestCard',
  passportPage: 'scanSuggestPassportPage',
  passportSpread: 'scanSuggestPassportSpread',
  sheet: 'scanSuggestSheet'
} as const satisfies Record<SuggestedKind, MessageKey>

/** Button that applies a suggestion (switches the document type only). */
const SUGGEST_USE_KEYS = {
  standard: 'scanSuggestUseStandard',
  idCard: 'scanSuggestUseIdCard',
  passport: 'scanSuggestUsePassport'
} as const satisfies Record<ScanDocType, MessageKey>

/** Button that switches the type and keeps the page just scanned as the first item. */
const SUGGEST_KEEP_KEYS = {
  idCard: 'scanSuggestKeepIdCard',
  passport: 'scanSuggestKeepPassport'
} as const satisfies Record<Exclude<ScanDocType, 'standard'>, MessageKey>

/** Destination fields other than the target. */
type FolderOptions = Omit<ScanDestination, 'target'>

const folderOptionsOf = (p: ScanDestination): FolderOptions => ({
  format: p.format,
  folder: p.folder,
  fileName: effectiveTemplate(p.fileName),
  openAfter: p.openAfter,
  openFolderAfter: p.openFolderAfter
})

/** Inline editor of the profile row. */
type ProfileEdit = { mode: 'new' | 'rename'; name: string; pin: boolean } | { mode: 'delete' } | null

/** Value of the file name preset select for a custom template. */
const CUSTOM_NAME = 'custom'


/** The device the options belong to: picked from the list (id, label) or typed by hand (null). */
type DeviceRef = { id: string; label: string } | null

/** Modal scan dialog: device (picked from the network or typed), options reported by the device, target, progress. */
export function ScanDialog(props: ScanDialogProps) {
  const { api, prefs, hasDocument, onClose } = props
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const ids = {
    title: useId(),
    device: useId(),
    url: useId(),
    source: useId(),
    color: useId(),
    res: useId(),
    size: useId(),
    content: useId(),
    intent: useId(),
    target: useId(),
    profile: useId(),
    profileName: useId(),
    format: useId(),
    folder: useId(),
    nameChoice: useId(),
    nameTemplate: useId(),
    skipBlank: useId(),
    cleanup: useId(),
    rotate: useId(),
    docType: useId(),
    passportLayout: useId()
  }

  /** Address of the selected device (picked or typed). */
  const [url, setUrl] = useState(prefs.deviceUrl)
  /** The scanner picked earlier; stays in the list even when a search does not find it. */
  const [remembered, setRemembered] = useState(() => rememberedDevice(prefs))
  /** Discovered scanners; null until the first search is done. */
  const [devices, setDevices] = useState<ScannerListEntry[] | null>(null)
  const [searching, setSearching] = useState(false)
  /** Dropdown value: a device id, MANUAL_DEVICE, or '' (nothing chosen yet). */
  const [selected, setSelected] = useState(() => (prefs.deviceId && prefs.deviceUrl ? prefs.deviceId : prefs.deviceUrl ? MANUAL_DEVICE : ''))
  /** Capabilities of `connectedUrl`; options are only shown for a connected device. */
  const [caps, setCaps] = useState<ScannerCapabilities | null>(null)
  const [connectedUrl, setConnectedUrl] = useState<string | null>(null)
  const [connectedDevice, setConnectedDevice] = useState<DeviceRef>(null)
  const [status, setStatus] = useState<ScannerStatus | null>(null)
  const [choice, setChoice] = useState<ScanChoice>(() => choiceOf(prefs))
  const [target, setTarget] = useState<ScanTarget>(() => resolveTarget(prefs.target, hasDocument))
  const [folderOpts, setFolderOpts] = useState<FolderOptions>(() => folderOptionsOf(prefs))
  const [cleanup, setCleanup] = useState<ScanCleanup>(() => cleanupOf(prefs))
  /** Fixed turn of every page of a Standard job (applied when the pages are written). */
  const [rotatePages, setRotatePages] = useState<ScanPageRotation>(() => pageOptionsOf(prefs).rotatePages)
  /** Document type (standard / ID card / passport) and the passport layout. */
  const [layout, setLayout] = useState<ScanLayoutOptions>(() => layoutOf(prefs))
  /** ID card / passport: items extracted so far, in scan order. */
  const [docItems, setDocItems] = useState<DocItem[]>([])
  const docItemsRef = useRef(docItems)
  docItemsRef.current = docItems
  /** Selected profile id ('' = none). */
  const [profileId, setProfileId] = useState(() => (prefs.profiles.some((p) => p.id === prefs.profileId) ? prefs.profileId : ''))
  const [profileEdit, setProfileEdit] = useState<ProfileEdit>(null)
  /** The template field is shown (a custom template, or the user picked "Custom…"). */
  const [customName, setCustomName] = useState(() => presetIndex(prefs.fileName) < 0)
  const [defaultFolder, setDefaultFolder] = useState('')
  /** File names saving would write now (from main), or null while unknown. */
  const [preview, setPreview] = useState<{ names: string[]; more: boolean } | null>(null)
  /** Result of the last save to a folder. */
  const [saved, setSaved] = useState<{ count: number; folder: string; note: ScanResultNote | null; open: string | null } | null>(null)
  /** Bumped every 30 s so {date}/{time} in the preview stay current. */
  const [clock, setClock] = useState(0)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  /** Pages scanned so far and not yet delivered (platen: one per scan). */
  const [pages, setPages] = useState<ScannedPageData[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  /** Pages that came from the glass (never removed as blank). */
  const glassPages = useRef(new WeakSet<ScannedPageData>())
  /** Preview of the glass (object URL in memory only; freed when replaced or when the dialog closes). */
  const [previewState, setPreviewState] = useState<PreviewState<string>>(EMPTY_PREVIEW)
  const previewRef = useRef(previewState)
  /** What the preview pane shows large (resolved against the pending pages and the preview frame). */
  const [paneSelection, setPaneSelection] = useState<PaneSelection>(PREVIEW_SELECTION)
  /** Stable keys of pending pages (by identity) for the pane. */
  const pageKey = useRef(createObjectKeys()).current
  /** Pixel size of each pending page (read from its header once). */
  const pageSizes = useRef(new WeakMap<ScannedPageData, { width: number; height: number } | null>())
  /** Bumped when a pane image is made or released. */
  const [, bumpPane] = useReducer((n: number) => n + 1, 0)
  /** Strip thumbnails (made once per page, released when the page goes) and the one large image. */
  const paneStores = useRef<{ thumbs: ThumbStore<PaneSource, ImageBitmap>; large: ThumbStore<PaneSource, ImageBitmap> } | null>(null)
  if (!paneStores.current) {
    const release = (b: ImageBitmap): void => b.close()
    const onChange = (): void => {
      if (mounted.current) bumpPane()
    }
    paneStores.current = {
      thumbs: new ThumbStore({ make: (src) => makePaneBitmap(src, THUMB_MAX_SIDE), release, onChange }),
      large: new ThumbStore({ make: (src) => makePaneBitmap(src, LARGE_MAX_SIDE), release, onChange })
    }
  }
  const { thumbs: thumbStore, large: largeStore } = paneStores.current
  /** Standard glass job: the first page looks like an ID card or passport (offered until it is finished). */
  const [itemSuggestion, setItemSuggestion] = useState<{ page: ScannedPageData; suggestion: DocSuggestion } | null>(null)

  const phaseRef = useRef(phase)
  phaseRef.current = phase
  /** Latest props / state for callbacks that finish after a re-render (connect, search). */
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  const selectedRef = useRef(selected)
  selectedRef.current = selected
  /** Latest choice for connect(), which may run right after a profile changed it. */
  const choiceRef = useRef(choice)
  choiceRef.current = choice
  /** Bumped by every connect; an older connect that finishes later is ignored. */
  const connectGen = useRef(0)
  const mounted = useRef(true)
  const busy = phase.kind !== 'idle'
  const scanning = phase.kind === 'scanning'
  /** A device job runs (a scan or a preview): Cancel / Esc / closing cancel it. */
  const jobRunning = scanning || phase.kind === 'previewing'
  /** The device cannot change while pages are being received or delivered. */
  const locked = jobRunning || phase.kind === 'finishing' || phase.kind === 'cleaning' || phase.kind === 'review' || phase.kind === 'analysing' || phase.kind === 'layout'
  const docMode = layout.docType !== 'standard'
  const docType = layout.docType === 'standard' ? null : layout.docType
  /** Clockwise degrees the pages of a Standard job are turned by when written (0 in the document modes). */
  const turnDegrees = docType ? 0 : scanRotationDegrees(rotatePages)

  /** A Windows (WIA) scanner that does not answer is a cable / power / driver matter, not a network one. */
  const errorText = (code: unknown, deviceUrl: string | null = connectedUrl, detail?: string): string => {
    const message = t(code === 'scan.unreachable' && isWiaDeviceUrl(deviceUrl) ? 'scanErrWiaUnreachable' : isScanIpcErrorCode(code) ? ERROR_KEYS[code] : 'scanErrBuild')
    // The code (and the device's own detail, e.g. a WIA HRESULT) is always shown: it is what a problem report needs.
    return isScanIpcErrorCode(code) ? t('scanErrWithCode', { message, code: detail ? `${code} · ${detail}` : code }) : message
  }
  /** Words that mark a scanner installed in Windows (label detail, hint). */
  const wiaText = useMemo<WiaText>(() => ({ label: t('scanDeviceWiaShort'), hint: t('scanDeviceWia') }), [t])

  /** Saves a change of the remembered options (also visible to later calls before the next render). */
  function persist(patch: Partial<ScanPrefs>): void {
    const next = { ...prefsRef.current, ...patch }
    prefsRef.current = next
    props.onPrefsChange(next)
  }

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    mounted.current = true
    // Closing (or unmounting) while a scan runs cancels the device job.
    return () => {
      mounted.current = false
      if (phaseRef.current.kind === 'scanning' || phaseRef.current.kind === 'previewing') void api.cancelScan()
    }
  }, [api])

  // Extracted item images and the preview image are released when the dialog goes away.
  useEffect(
    () => () => {
      releaseDocItems(docItemsRef.current)
      dispatchPreview({ type: 'closed' })
      thumbStore.dispose()
      largeStore.dispose()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  /** Updates the preview state and frees an image that is no longer shown. */
  function dispatchPreview(event: PreviewEvent<string>): void {
    const prev = previewRef.current
    const next = previewReducer(prev, event)
    if (next === prev) return
    previewRef.current = next
    const gone = releasedImage(prev, next)
    if (gone) URL.revokeObjectURL(gone)
    if (mounted.current) setPreviewState(next)
  }

  function dispatchPane(event: PaneEvent): void {
    setPaneSelection((s) => paneReducer(s, event))
  }

  useEffect(
    () =>
      api.onScanProgress((p) =>
        setPhase((ph) => (ph.kind === 'scanning' ? { ...ph, received: Math.max(ph.received, p.pages) } : ph))
      ),
    [api]
  )

  // First use: create the starting profiles (names in the current language; afterwards ordinary profiles).
  // The default folder is shown when none is chosen.
  useEffect(() => {
    // Older installs receive the built-ins added since, once (deleted ones are not brought back).
    const seeded = seedProfiles(prefsRef.current, {
      colorPdf: t('scanProfileColorPdf'),
      grayPdf: t('scanProfileGrayPdf'),
      photoJpeg: t('scanProfilePhotoJpeg'),
      idCardPdf: t('scanProfileIdCardPdf'),
      passportPdf: t('scanProfilePassportPdf')
    })
    if (seeded) persist(seeded)
    void api.getDefaultScanFolder().then(
      (f) => mounted.current && setDefaultFolder(f),
      () => undefined
    )
    const timer = window.setInterval(() => setClock((c) => c + 1), 30000)
    return () => window.clearInterval(timer)
    // Only once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Remembered device: connect right away; the search (network and Windows scanners) refreshes the list meanwhile.
  useEffect(() => {
    if (prefs.deviceUrl) void connect(prefs.deviceUrl, remembered ? { id: remembered.id, label: remembered.label } : null)
    void search()
    // Only once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keep the target valid if the document is closed or opened meanwhile.
  useEffect(() => setTarget((tg) => resolveTarget(tg, hasDocument)), [hasDocument])

  // The first-page suggestion goes with its page (finished, saved or delivered).
  useEffect(() => {
    if (itemSuggestion && !pages.includes(itemSuggestion.page)) setItemSuggestion(null)
  }, [pages, itemSuggestion])

  // A preview belongs to the scanner it was taken on: another scanner (or none) drops it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => dispatchPreview({ type: 'device', deviceUrl: connectedUrl }), [connectedUrl])

  /**
   * Loads the capabilities of `address`. A newer connect supersedes a running
   * one (e.g. the remembered address is unreachable and the search found the
   * device at a new one); only a running scan blocks it.
   */
  async function connect(address: string, device: DeviceRef): Promise<void> {
    const kind = phaseRef.current.kind
    if (kind === 'scanning' || kind === 'previewing' || kind === 'finishing' || kind === 'cleaning' || kind === 'review' || kind === 'analysing' || kind === 'layout') return
    const gen = ++connectGen.current
    setError(null)
    setNotice(null)
    const normalized = normalizeDeviceUrl(address)
    if (!normalized) {
      setPhase({ kind: 'idle' })
      setError(t('scanErrInvalidUrl'))
      return
    }
    setPhase({ kind: 'connecting' })
    phaseRef.current = { kind: 'connecting' }
    const current = (): boolean => mounted.current && gen === connectGen.current
    try {
      const res = await api.getScannerCapabilities(normalized)
      if (!current()) return
      if (!res.ok) {
        setCaps(null)
        setConnectedUrl(null)
        setConnectedDevice(null)
        setError(errorText(res.error, normalized, res.detail))
        return
      }
      const reconciled = reconcileChoice(res.value, choiceRef.current)
      setCaps(res.value)
      setConnectedUrl(normalized)
      setConnectedDevice(device)
      setUrl(normalized)
      if (!reconciled) {
        setError(t('scanErrNoSources'))
      } else {
        setChoice(reconciled)
        choiceRef.current = reconciled
        persist({ ...reconciled, deviceUrl: normalized, deviceId: device?.id ?? '', deviceLabel: device?.label ?? '' })
      }
      const st = await api.getScannerStatus(normalized)
      if (!current()) return
      setStatus(st.ok ? st.value : null)
    } catch {
      if (current()) setError(t('scanErrProtocol'))
    } finally {
      if (current()) setPhase({ kind: 'idle' })
    }
  }

  /** Searches the network and the scanners installed in Windows (in the background; the dialog stays usable). */
  async function search(): Promise<void> {
    setSearching(true)
    let found: ScannerListEntry[] = []
    try {
      const res = await api.discoverScanners()
      if (res.ok) found = res.value
    } catch {
      // treated as "none found"; the address can still be typed
    }
    if (!mounted.current) return
    setSearching(false)
    setDevices(found)
    onSearchedRef.current(found)
  }

  /** Applies a search result: follow the remembered device to a new address, or pick the only device. */
  function onSearched(found: ScannerListEntry[]): void {
    const labels = scannerLabels(found, wiaText.label)
    const sel = selectedRef.current
    const canConnect = phaseRef.current.kind === 'idle' || phaseRef.current.kind === 'connecting'
    if (sel === MANUAL_DEVICE) {
      // A typed address that belongs to a discovered device becomes that device.
      const entry = connectedUrl && !connectedDevice ? findRemembered({ deviceId: '', deviceUrl: connectedUrl }, found) : null
      if (entry && normalizeDeviceUrl(url) === connectedUrl) {
        const device = { id: entry.id, label: labels.get(entry.id) as string }
        setSelected(entry.id)
        setConnectedDevice(device)
        persist({ deviceUrl: entry.url, deviceId: device.id, deviceLabel: device.label })
      }
      return
    }
    if (sel === '') {
      const only = autoPick(found, sel)
      if (only && canConnect) pick(only.id, found)
      return
    }
    const entry = found.find((e) => e.id === sel)
    if (!entry) return
    const device = { id: entry.id, label: labels.get(entry.id) as string }
    setRemembered((r) => (r && r.id === entry.id ? { ...r, label: device.label, url: entry.url } : r))
    if (entry.url !== connectedUrl && entry.url !== normalizeDeviceUrl(url)) {
      // Same device, new address (DHCP): use the new one (supersedes a connect to the old one).
      if (canConnect) {
        setUrl(entry.url)
        void connect(entry.url, device)
      }
    } else if (connectedDevice?.id === entry.id && connectedDevice.label !== device.label) {
      setConnectedDevice(device)
      persist({ deviceLabel: device.label })
    }
  }
  const onSearchedRef = useRef(onSearched)
  onSearchedRef.current = onSearched

  /** Selects a dropdown entry; a device is connected at once, "manual" reveals the address field. */
  function pick(value: string, list: readonly ScannerListEntry[] | null = devices): void {
    setSelected(value)
    selectedRef.current = value
    // The address box is for network addresses: it does not start from a Windows scanner's.
    if (value === MANUAL_DEVICE && isWiaDeviceUrl(url)) setUrl('')
    if (value === MANUAL_DEVICE || value === '') return
    const option = deviceOptions(list, remembered, (l) => l, wiaText).find((o) => o.id === value)
    if (!option) return
    setUrl(option.url)
    void connect(option.url, { id: option.id, label: option.label })
  }

  /** Connect for a typed address; an address of a discovered device selects that device. */
  function connectTyped(): void {
    // Typed addresses are http(s) only; Windows (WIA) scanners are picked from the list.
    if (isWiaDeviceUrl(url)) {
      setError(t('scanErrInvalidUrl'))
      return
    }
    const normalized = normalizeDeviceUrl(url)
    const entry = normalized && devices ? findRemembered({ deviceId: '', deviceUrl: normalized }, devices) : null
    if (entry) pick(entry.id)
    else void connect(url, null)
  }

  // "(not found)" only while the remembered device is not answering at its saved address either.
  const rememberedWorks = !!remembered && connectedDevice?.id === remembered.id && connectedUrl !== null
  const options = useMemo(
    () => deviceOptions(devices, remembered, (label) => (rememberedWorks ? label : t('scanDeviceStale', { name: label })), wiaText),
    [devices, remembered, rememberedWorks, t, wiaText]
  )
  const selectedOption = options.find((o) => o.id === selected)
  const manual = selected === MANUAL_DEVICE

  const sources = useMemo(() => (caps ? availableSources(caps) : []), [caps])
  /** The source the scan uses: the glass in the document modes. */
  const scanSource: InputSourceKey = docMode ? 'platen' : choice.source
  const opts = useMemo(() => (caps ? sourceOptions(caps, scanSource) : null), [caps, scanSource])
  const connected = !!caps && connectedUrl !== null && normalizeDeviceUrl(url) === connectedUrl
  const formatOk = !!caps && canScanFrom(caps, scanSource)
  const canScan = connected && !!opts && formatOk && !busy
  const resolutions = opts ? (docMode ? docResolutions(opts.resolutions) : opts.resolutions) : []

  /** Changes one option; a new source re-validates every other choice. */
  function update(patch: Partial<ScanChoice>): void {
    setChoice((c) => {
      const next = { ...c, ...patch }
      // Document modes scan from the glass; the standard source stays as it is until Standard is chosen again.
      if (docMode) return next
      return caps ? (reconcileChoice(caps, next) ?? next) : next
    })
  }

  /** Switches the document type; entering ID card / passport picks a sensible resolution, leaving it re-validates the options. */
  function changeLayout(next: ScanLayoutOptions): void {
    setLayout(next)
    setSaved(null)
    if (next.docType !== 'standard' && layout.docType === 'standard' && caps) {
      const glass = sourceOptions(caps, 'platen')
      if (glass) setChoice((c) => ({ ...c, resolution: docResolution(glass.resolutions, c.resolution) }))
    } else if (next.docType === 'standard' && caps) {
      setChoice((c) => reconcileChoice(caps, c) ?? c)
    }
  }

  // ---- Profiles ------------------------------------------------------------------
  const profiles = prefs.profiles
  const profile = profiles.find((p) => p.id === profileId) ?? null
  const state: ScanState = { ...choice, target, ...folderOpts, ...cleanup, rotatePages, ...layout }
  const modified = !!profile && isProfileModified(profile, state, connected ? caps : null, hasDocument)
  /** The scanner a profile would be pinned to: the connected one. */
  const currentDevice: ScanProfileDevice | null = connected && connectedUrl ? { url: connectedUrl, id: connectedDevice?.id ?? '', label: connectedDevice?.label ?? caps?.makeAndModel ?? '' } : null

  function applyState(next: ScanState): void {
    const c = choiceOf(next)
    setChoice(c)
    choiceRef.current = c
    setTarget(next.target)
    const fo = folderOptionsOf(next)
    setFolderOpts(fo)
    setCleanup(cleanupOf(next))
    setRotatePages(pageOptionsOf(next).rotatePages)
    setLayout(layoutOf(next))
    setCustomName(presetIndex(fo.fileName) < 0)
    setSaved(null)
  }

  /** Selects a profile and applies its settings (fallbacks for what the device lacks); '' keeps the current settings. */
  function selectProfile(id: string): void {
    setProfileEdit(null)
    setProfileId(id)
    const p = profiles.find((x) => x.id === id)
    if (!p) {
      persist({ profileId: '' })
      return
    }
    const next = applyProfile(p, connected ? caps : null, hasDocument)
    applyState(next)
    persist({ ...next, profileId: id })
    // A pinned scanner that is not the current one: switch to it.
    const dev = p.device
    if (dev && !locked && !sameDevice(dev, { url: connectedUrl, id: connectedDevice?.id ?? '' })) {
      if (dev.id) {
        setRemembered((r) => (r && r.id === dev.id ? r : (options.find((o) => o.id === dev.id) ?? { id: dev.id, label: dev.label, url: dev.url })))
        setSelected(dev.id)
        selectedRef.current = dev.id
        const found = options.find((o) => o.id === dev.id)
        const address = found?.url ?? dev.url
        setUrl(address)
        void connect(address, { id: dev.id, label: found?.label ?? dev.label })
      } else {
        setSelected(MANUAL_DEVICE)
        selectedRef.current = MANUAL_DEVICE
        setUrl(dev.url)
        void connect(dev.url, null)
      }
    }
  }

  function saveProfile(): void {
    if (!profile) return
    persist({ profiles: prefsRef.current.profiles.map((p) => (p.id === profile.id ? makeProfile(p.id, p.name, state, p.device) : p)) })
  }

  function commitProfileEdit(): void {
    if (!profileEdit || profileEdit.mode === 'delete') return
    const name = profileEdit.name.trim()
    if (!name) return
    if (profileEdit.mode === 'new') {
      const list = prefsRef.current.profiles
      if (!canAddProfile(list)) return
      const created = makeProfile(newProfileId(list), name, state, profileEdit.pin ? currentDevice : null)
      persist({ profiles: [...list, created], profileId: created.id })
      setProfileId(created.id)
    } else if (profile) {
      const device = profileEdit.pin ? (profile.device ?? currentDevice) : null
      persist({ profiles: prefsRef.current.profiles.map((p) => (p.id === profile.id ? { ...p, name: makeProfile(p.id, name, p, null).name, device } : p)) })
    }
    setProfileEdit(null)
  }

  function deleteProfile(): void {
    if (!profile) return
    persist({ profiles: prefsRef.current.profiles.filter((p) => p.id !== profile.id), profileId: '' })
    setProfileId('')
    setProfileEdit(null)
  }

  // ---- Save to folder ---------------------------------------------------------------
  const toFolder = target === 'folder'
  const scannerName = connectedDevice?.label || caps?.makeAndModel || ''
  const expandedName = (date: Date): string => expandScanTemplate(folderOpts.fileName, { date, profile: profile?.name ?? '', scanner: scannerName })
  const previewName = useMemo(
    () => expandScanTemplate(folderOpts.fileName, { date: new Date(), profile: profile?.name ?? '', scanner: scannerName }),
    // clock: refresh {date} / {time}
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [folderOpts.fileName, profile?.name, scannerName, clock]
  )
  /** Per-page formats: show two names when the page count is not known yet. */
  const previewCount = folderOpts.format === 'pdf' ? 1 : Math.max(pages.length, 2)
  const previewMore = folderOpts.format !== 'pdf' && pages.length === 0
  const [previewError, setPreviewError] = useState<string | null>(null)

  useEffect(() => {
    if (!toFolder) return
    let stale = false
    const timer = window.setTimeout(() => {
      api.previewScanFiles({ folder: folderOpts.folder, name: previewName, format: folderOpts.format, count: previewCount }).then(
        (res) => {
          if (stale || !mounted.current) return
          if (res.ok) {
            setPreview({ names: res.value, more: previewMore })
            setPreviewError(null)
          } else {
            setPreview({ names: plannedScanNames(previewName, folderOpts.format, previewCount), more: previewMore })
            setPreviewError(errorText(res.error, undefined, res.detail))
          }
        },
        () => undefined
      )
    }, 200)
    return () => {
      stale = true
      window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, toFolder, folderOpts.folder, folderOpts.format, previewName, previewCount, previewMore, saved])

  function setFolderOpt(patch: Partial<FolderOptions>): void {
    setFolderOpts((o) => ({ ...o, ...patch }))
    setSaved(null)
  }

  async function chooseFolder(): Promise<void> {
    try {
      const res = await api.chooseScanFolder(folderOpts.folder || defaultFolder, t('scanFolderDialogTitle'))
      if (!mounted.current) return
      if (!res.ok) setError(errorText(res.error, undefined, res.detail))
      else if (res.value) {
        setFolderOpt({ folder: res.value })
        persist({ folder: res.value })
      }
    } catch {
      setError(t('scanErrWriteFailed'))
    }
  }

  async function openFolder(folder: string): Promise<void> {
    const res = await api.openScanFolder(folder === defaultFolder ? '' : folder).catch(() => null)
    if (mounted.current && res && !res.ok) setError(errorText(res.error, undefined, res.detail))
  }

  const statusHint = useMemo(() => {
    if (!status) return null
    const code = statusErrorCode(status, scanSource !== 'platen')
    return code ? t(ERROR_KEYS[code]) : null
  }, [status, scanSource, t])

  async function scan(): Promise<void> {
    if (!caps || !connectedUrl || !canScanNow()) return
    setError(null)
    setNotice(null)
    setStatus(null)
    setSaved(null)
    persist({
      ...choice,
      ...folderOpts,
      ...cleanup,
      rotatePages,
      ...layout,
      deviceUrl: connectedUrl,
      deviceId: connectedDevice?.id ?? '',
      deviceLabel: connectedDevice?.label ?? '',
      target
    })
    if (docType) {
      await scanDocItem(docType)
      return
    }
    const used = choice
    /** The first item of a Standard glass job may look like an ID card or passport (unless a fresh preview offered that already). */
    const firstItem: FirstItemContext = { docType: layout.docType, source: used.source, pendingBefore: pages.length, hadFreshPreview: freshFrame(previewRef.current) !== null }
    setPhase({ kind: 'scanning', received: 0, cancelling: false })
    let collected = pages
    try {
      const res = await api.startScan(connectedUrl, toScanSettings(caps, used))
      if (!res.ok) {
        if (res.error === 'scan.cancelled') setNotice(t('scanErrCancelled'))
        else setError(errorText(res.error, undefined, res.detail))
        setPhase({ kind: 'idle' })
        return
      }
      if (used.source === 'platen') for (const p of res.value.pages) glassPages.current.add(p)
      collected = acceptScanResult('pages', pages, res.value).pending
      setPages(collected)
      dispatchPreview({ type: 'scanned' })
      dispatchPane({ type: 'scanned', added: res.value.pages.map(pageKey) })
      const first = res.value.pages[0]
      if (first && res.value.pages.length === 1 && shouldCheckFirstItem(firstItem)) void checkFirstItem(first, firstItem)
    } catch {
      setError(t('scanErrProtocol'))
      setPhase({ kind: 'idle' })
      return
    }
    // The glass gives one page per scan: let the user add more. A feeder job is complete.
    if (used.source === 'platen') setPhase({ kind: 'idle' })
    else await finish(collected)
  }

  /** May a scan start now (also from the layout review: "scan another card")? */
  function canScanNow(): boolean {
    return connected && !!opts && formatOk && (phaseRef.current.kind === 'idle' || phaseRef.current.kind === 'layout')
  }

  /** ID card / passport: one glass scan of the whole area, the item cut out, then the next prompt or the review. */
  async function scanDocItem(type: Exclude<ScanDocType, 'standard'>): Promise<void> {
    if (!caps || !connectedUrl) return
    const used = reconcileChoice(caps, docScanChoice(choice)) ?? docScanChoice(choice)
    setPhase({ kind: 'scanning', received: 0, cancelling: false })
    let received: ScannedPageData[]
    try {
      const res = await api.startScan(connectedUrl, toScanSettings(caps, { ...used, source: 'platen', pageSize: 'full' }))
      if (!res.ok) {
        if (res.error === 'scan.cancelled') setNotice(t('scanErrCancelled'))
        else setError(errorText(res.error, undefined, res.detail))
        setPhase({ kind: 'idle' })
        return
      }
      received = res.value.pages
      dispatchPreview({ type: 'scanned' })
    } catch {
      setError(t('scanErrProtocol'))
      setPhase({ kind: 'idle' })
      return
    }
    if (!mounted.current) return
    setPhase({ kind: 'analysing' })
    const added: DocItem[] = []
    try {
      for (const page of received) added.push(await extractDocItem(page))
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code
      setError(errorText(isScanErrorCode(code) ? code : undefined))
    }
    if (!mounted.current) {
      releaseDocItems(added)
      return
    }
    const list = [...docItemsRef.current, ...added]
    docItemsRef.current = list
    setDocItems(list)
    dispatchPane({ type: 'scanned', added: added.map((it) => itemKey(it.id)) })
    setPhase(added.length && reviewAfterScan(type, list.length) ? { kind: 'layout' } : { kind: 'idle' })
  }

  /** ID card / passport: composes the A4 pages and delivers them like scanned pages. */
  async function finishDoc(): Promise<void> {
    const mode = layoutModeOf(layout.docType, layout.passportLayout)
    const items = docItemsRef.current
    if (!mode || !items.length) return
    setError(null)
    setPhase({ kind: 'finishing' })
    const pagesLayout = docLayout(items, mode)
    const composed: ScannedPageData[] = []
    try {
      for (const page of pagesLayout) composed.push(await composeDocPage(page, items))
    } catch (err) {
      console.error('scan layout failed', err)
      if (mounted.current) {
        setError(t('scanErrBuild'))
        setPhase({ kind: 'layout' })
      }
      return
    }
    if (!mounted.current) return
    const reduced = reducedPages(pagesLayout)
    const note = reduced.length ? { text: t('scanNoteReduced', { pages: reduced.join(', ') }), important: false } : null
    await deliver(composed, null, new Set(), false, note)
  }

  /** Drops every extracted item (after a successful save, or when the user removes them). */
  function clearDocItems(): void {
    releaseDocItems(docItemsRef.current)
    docItemsRef.current = []
    setDocItems([])
  }

  function turnDocItem(id: number, direction: 1 | -1): void {
    const list = docItemsRef.current.map((it) => (it.id === id ? { ...it, rotation: turn(it.rotation, direction) } : it))
    docItemsRef.current = list
    setDocItems(list)
  }

  /** Removes an item (only where canRemovePending allows it: for ID cards the last one). */
  function removeDocItem(id: number): void {
    const before = docItemsRef.current
    const index = before.findIndex((it) => it.id === id)
    if (!canRemovePending(layout.docType, index, before.length)) return
    const gone = before.filter((it) => it.id === id)
    const list = before.filter((it) => it.id !== id)
    releaseDocItems(gone)
    docItemsRef.current = list
    setDocItems(list)
    dispatchPane({ type: 'removed', key: itemKey(id), before: before.map((it) => itemKey(it.id)) })
    // No items left, or an ID card whose side 2 was removed: back to scanning.
    if (!list.length || (layout.docType === 'idCard' && list.length % 2 === 1)) setPhase({ kind: 'idle' })
  }

  /** Removes a pending page or item shown in the pane (only while the dialog waits for the user). */
  function removePending(key: string): void {
    if (phaseRef.current.kind !== 'idle') return
    const item = docItemsRef.current.find((it) => itemKey(it.id) === key)
    if (item) {
      removeDocItem(item.id)
      return
    }
    const before = pages.map(pageKey)
    const index = before.indexOf(key)
    if (!canRemovePending('standard', index, pages.length)) return
    setPages(pages.filter((_, i) => i !== index))
    dispatchPane({ type: 'removed', key, before })
    setNotice(null)
  }

  /** The note for the result, or null when cleanup has nothing to tell. */
  function noteText(notes: CleanupNote[]): ScanResultNote | null {
    if (!notes.length) return null
    const text = notes.map((n) => ('count' in n ? t(n.key, { count: n.count }) : t(n.key))).join(' · ')
    return { text, important: notes.some((n) => n.key === 'scanNoteFailed') }
  }

  /**
   * Cleans the pages (when a cleanup step is on), lets the user review pages
   * judged blank, then delivers. A cleanup failure never loses the scan: the
   * pages are delivered as scanned, with a note.
   */
  async function finish(list: ScannedPageData[] = pages): Promise<void> {
    if (!list.length) return
    setError(null)
    setNotice(null)
    setPhase({ kind: 'finishing' })
    const steps = cleanup
    persist(steps)
    if (!cleanupEnabled(steps)) {
      await deliver(list, null, new Set())
      return
    }
    setPhase({ kind: 'cleaning', done: 0, total: list.length })
    let result: CleanupResult
    try {
      const glass = list.map((p) => glassPages.current.has(p))
      result = await cleanScanPages(list, glass, steps, cleanScannedPages, (done, total) => {
        if (mounted.current) setPhase((ph) => (ph.kind === 'cleaning' ? { kind: 'cleaning', done, total } : ph))
      })
    } catch (err) {
      console.error('scan cleanup failed', err)
      if (!mounted.current) return
      await deliver(list, null, new Set(), true)
      return
    }
    if (!mounted.current) return
    if (needsBlankReview(result)) {
      const firstBlank = list[result.removedBlank[0] as number]
      if (firstBlank) dispatchPane({ type: 'select', selection: { kind: 'page', key: pageKey(firstBlank) } })
      setPhase({ kind: 'review', list, result, keep: new Set() })
      return
    }
    await deliver(list, result, new Set())
  }

  /** Puts the pages into the document or the folder; `keep` = pages judged blank that the user keeps. */
  async function deliver(list: ScannedPageData[], result: CleanupResult | null, keep: ReadonlySet<number>, failed = false, extra: ScanResultNote | null = null): Promise<void> {
    setPhase({ kind: 'finishing' })
    let final = list
    if (result) {
      try {
        final = pagesToDeliver(list, result, keep)
      } catch {
        final = list
        failed = true
      }
    }
    // The fixed page turn comes last (blank-page removal, straightening and crop look at the page as scanned).
    if (!docMode && turnDegrees) final = final.map((p) => ({ ...p, rotate: turnDegrees }))
    const cleanupNote = noteText(cleanupNotes(summarizeCleanup(failed ? null : result, keep, failed)))
    const note = cleanupNote && extra ? { text: `${cleanupNote.text} · ${extra.text}`, important: cleanupNote.important || extra.important } : (cleanupNote ?? extra)
    if (target === 'folder') {
      await saveToFolder(final, note)
      return
    }
    try {
      if (await props.onScanned(final, target, note ?? undefined)) {
        dialogRef.current?.close()
        return
      }
      if (docMode && mounted.current) {
        // The user backed out (e.g. unsaved changes): back to the review, items kept.
        setPhase({ kind: 'layout' })
        return
      }
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code
      setError(errorText(isScanErrorCode(code) ? code : undefined))
    }
    if (mounted.current) setPhase({ kind: 'idle' })
  }

  /** Writes the pages into the folder (main picks free names); on failure the pages are kept. */
  async function saveToFolder(list: ScannedPageData[], note: ScanResultNote | null): Promise<void> {
    const opts = folderOpts
    try {
      const files = await scannedPagesToFiles(list, opts.format, jpegToPng, rotateJpeg)
      const res = await api.saveScanFiles({ folder: opts.folder, name: expandedName(new Date()), format: opts.format, files })
      if (!mounted.current) return
      if (!res.ok) {
        setError(errorText(res.error, undefined, res.detail))
      } else {
        setPages([])
        if (docMode) clearDocItems()
        const first = res.value.paths[0]
        const openable = opts.format === 'pdf' && opts.openAfter && props.onOpenSaved && first ? first : null
        setSaved({ count: res.value.paths.length, folder: res.value.folder, note, open: note ? openable : null })
        // Show the folder written to in the file manager; the save stands even if that fails.
        if (opts.openFolderAfter) void api.openScanFolder(res.value.folder === defaultFolder ? '' : res.value.folder).catch(() => null)
        // With a cleanup note the dialog stays open so the note is read; the file opens from its button.
        if (openable && !note && props.onOpenSaved) {
          dialogRef.current?.close()
          props.onOpenSaved(openable)
          return
        }
      }
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code
      setError(errorText(isScanErrorCode(code) ? code : undefined))
    }
    if (mounted.current) setPhase({ kind: 'idle' })
  }

  // ---- Preview and document-type suggestion ---------------------------------------------

  /**
   * Fast low-resolution scan of the whole glass for the preview pane. Goes
   * through the normal scan IPC (cancellable like a scan); the page is only
   * shown, never added to the pending pages, never written anywhere.
   */
  async function runPreview(): Promise<void> {
    if (!caps || !connectedUrl || !connected || phaseRef.current.kind !== 'idle') return
    const pc = previewChoice(caps)
    if (!pc || previewAvailability(caps, scanSource) !== 'ok') return
    const device = connectedUrl
    setError(null)
    setNotice(null)
    const started = performance.now()
    const running: Phase = { kind: 'previewing', cancelling: false }
    setPhase(running)
    phaseRef.current = running
    dispatchPreview({ type: 'start' })
    try {
      const res = await api.startScan(device, toScanSettings(caps, pc))
      if (!mounted.current) return
      if (!res.ok) {
        dispatchPreview({ type: res.error === 'scan.cancelled' ? 'cancelled' : 'failed' })
        if (res.error === 'scan.cancelled') setNotice(t('scanPreviewCancelled'))
        else setError(errorText(res.error, undefined, res.detail))
        return
      }
      const { preview: page } = acceptScanResult('preview', pages, res.value)
      if (!page) {
        dispatchPreview({ type: 'failed' })
        setError(errorText('scan.unsupported'))
        return
      }
      const shown = await analysePreview(page)
      if (!mounted.current) {
        URL.revokeObjectURL(shown.url)
        return
      }
      dispatchPane({ type: 'preview' })
      dispatchPreview({
        type: 'done',
        frame: { image: shown.url, width: shown.width, height: shown.height, dpi: page.dpi, detection: shown.detection, deviceUrl: device, ms: performance.now() - started }
      })
    } catch (err) {
      console.error('scan preview failed', err)
      if (!mounted.current) return
      dispatchPreview({ type: 'failed' })
      const code = (err as { code?: unknown } | null)?.code
      setError(errorText(isScanErrorCode(code) ? code : 'scan.protocol'))
    } finally {
      if (mounted.current) setPhase({ kind: 'idle' })
    }
  }

  /** Standard glass job: looks at the first page in the background and offers ID card / passport when it fits. */
  async function checkFirstItem(page: ScannedPageData, ctx: FirstItemContext): Promise<void> {
    // Pages finer than the document modes accept could not become an item.
    if (page.dpi > DOC_MAX_DPI) return
    try {
      const suggestion = firstItemSuggestion(ctx, classifyObject(await detectPageObject(page)))
      if (suggestion && mounted.current) setItemSuggestion({ page, suggestion })
    } catch {
      // not a JPEG or too large: nothing to suggest
    }
  }

  /** Applies a suggestion: the same path as choosing the document type by hand. */
  function applySuggestion(s: DocSuggestion): void {
    changeLayout({ ...layout, docType: s.docType })
  }

  /**
   * Switches a Standard glass job to ID card / passport and keeps its only
   * page as the first item (cut out like a document-mode scan). On failure
   * nothing changes: the page stays pending as a standard page.
   */
  async function keepAsDocItem(page: ScannedPageData, s: DocSuggestion): Promise<void> {
    if (s.docType === 'standard' || phaseRef.current.kind !== 'idle' || pages.length !== 1 || pages[0] !== page) return
    setError(null)
    setNotice(null)
    setPhase({ kind: 'analysing' })
    let item: DocItem
    try {
      item = await extractDocItem(page)
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code
      if (mounted.current) {
        setError(errorText(isScanErrorCode(code) ? code : undefined))
        setPhase({ kind: 'idle' })
      }
      return
    }
    if (!mounted.current) {
      releaseDocItems([item])
      return
    }
    setItemSuggestion(null)
    setPages([])
    applySuggestion(s)
    docItemsRef.current = [item]
    setDocItems([item])
    dispatchPane({ type: 'scanned', added: [itemKey(item.id)] })
    setPhase({ kind: 'idle' })
  }

  function cancelScan(): void {
    if ((phase.kind !== 'scanning' && phase.kind !== 'previewing') || phase.cancelling) return
    setPhase({ ...phase, cancelling: true })
    void api.cancelScan()
  }

  function close(): void {
    if (jobRunning) cancelScan()
    else if (!busy) dialogRef.current?.close()
  }

  const label = (map: Record<string, SimpleKey>, value: string): string => {
    const key = map[value]
    return key ? t(key) : value
  }
  const pending = pages.length > 0 || docItems.length > 0
  const platen = scanSource === 'platen'
  const review = phase.kind === 'review' ? phase : null
  const layoutReview = phase.kind === 'layout' && docType ? docType : null
  const prompt = docType ? docPrompt(docType, docItems.length) : null
  const scanLabel =
    prompt === 'idSide2'
      ? t('scanIdSide2Button')
      : prompt === 'idMore'
        ? t('scanIdAnotherCard')
        : prompt === 'passportMore'
          ? t('scanAnother')
          : pending && platen
            ? t('scanAnother')
            : t('scanButton')
  // ---- Preview pane: pending pages (Standard) or items (ID card / passport) ----
  /** Pages of the blank-page review are the ones shown there (feeder jobs pause only here or after a failed delivery). */
  const paneList = review ? review.list : pages
  /** A page's pane image: one per page and turn (a new turn makes new images, once). */
  const pageImageKey = (p: ScannedPageData): string => `${pageKey(p)}@${turnDegrees}`
  const reviewBlank = review ? new Set(review.result.removedBlank) : null
  const paneItems: { entry: Omit<PaneEntry, 'thumb'>; imageKey: string; source: PaneSource }[] =
    docType && docItems.length
      ? docItems.map((it, i) => {
          const l = itemLabel(docType, i)
          const turned = turnedSize(it)
          return {
            entry: {
              key: itemKey(it.id),
              number: i + 1,
              label: l.key === 'scanItemCardSide' ? t(l.key, { card: l.card, side: l.side }) : t(l.key, { page: l.page }),
              width: turned.width,
              height: turned.height,
              blank: false,
              removable: phase.kind === 'idle' && canRemovePending(docType, i, docItems.length)
            },
            // A turned item gets a new image (made once per turn).
            imageKey: `${itemKey(it.id)}@${it.rotation}`,
            source: { kind: 'item', item: it }
          }
        })
      : paneList.map((p, i) => {
          let size = pageSizes.current.get(p)
          if (size === undefined) {
            size = pageImageSize(p)
            pageSizes.current.set(p, size)
          }
          // A device PDF page: A4 proportions for the placeholder. Shown as it will be written (turned).
          const raw = size ? physicalSize(size.width, size.height, p.dpi, p.dpiY) : { width: 210, height: 297 }
          const shape = turnDegrees % 180 ? { width: raw.height, height: raw.width } : raw
          const key = pageKey(p)
          return {
            entry: {
              key,
              number: i + 1,
              label: t('scanBlankPage', { page: i + 1 }),
              width: shape.width,
              height: shape.height,
              blank: !!review && !!reviewBlank?.has(i) && !review.keep.has(i),
              removable: phase.kind === 'idle' && canRemovePending('standard', i, paneList.length)
            },
            imageKey: pageImageKey(p),
            source: { kind: 'page', page: p, rotate: turnDegrees }
          }
        })
  const paneEntries: PaneEntry[] = paneItems.map((x) => ({ ...x.entry, thumb: thumbStore.get(x.imageKey) }))
  const large = resolveLarge(
    paneSelection,
    paneItems.map((x) => x.entry.key),
    !!previewState.frame
  )
  const largeItem = large.kind === 'page' ? paneItems.find((x) => x.entry.key === large.key) : undefined
  const largeImage = largeItem ? largeStore.get(largeItem.imageKey) : undefined
  /** Images are made only while the dialog waits for the user; during a job only what exists is kept. */
  const panePause = panePaused(phase.kind)
  const thumbRequests: ThumbRequest<PaneSource>[] = paneItems.map((x) => ({ key: x.imageKey, source: x.source }))
  const largeRequests: ThumbRequest<PaneSource>[] = largeItem ? [{ key: largeItem.imageKey, source: largeItem.source }] : []
  useEffect(() => {
    // The large image first, so the page just scanned shows sharp soon.
    largeStore.want(largeRequests, panePause)
    thumbStore.want(thumbRequests, panePause)
  })
  /** The preview pane: for a connected scanner that has a glass, and whenever pages are pending. */
  const showPreviewPane = (connected && !!opts && !!caps?.sources.platen) || paneEntries.length > 0
  const previewAvail = caps ? previewAvailability(caps, scanSource) : 'noGlass'
  const glassCaps = caps?.sources.platen
  const glassSize = glassCaps && glassCaps.maxWidth > 0 && glassCaps.maxHeight > 0 ? { width: glassCaps.maxWidth, height: glassCaps.maxHeight } : { width: 216, height: 297 }
  const fresh = freshFrame(previewState)
  /** From a fresh preview, while the type can still be changed. */
  const previewSuggestion = fresh && !pending ? suggestDocType(classifyObject(fresh.detection), layout.docType) : null
  /** From the first page of a Standard glass job, while it is the only page. */
  const pageSuggestion =
    itemSuggestion && layout.docType === 'standard' && docItems.length === 0 && pages.length === 1 && pages[0] === itemSuggestion.page ? itemSuggestion.suggestion : null
  const suggestText = (s: DocSuggestion): string => t(SUGGEST_KEYS[s.kind], { width: s.longMm, height: s.shortMm })
  const progressText =
    phase.kind === 'previewing'
      ? phase.cancelling
        ? t('scanCancelling')
        : t('scanPreviewRunning')
      : phase.kind === 'analysing'
      ? t('scanAnalysing')
      : phase.kind === 'cleaning'
      ? t('scanCleaning', { done: Math.min(phase.done + 1, phase.total), total: phase.total })
      : phase.kind === 'finishing'
        ? toFolder
          ? t('scanSaving')
          : t('scanBuilding')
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
      className={showPreviewPane ? 'settings-dialog scan-dialog with-preview' : 'settings-dialog scan-dialog'}
      aria-labelledby={ids.title}
      onClose={onClose}
      onCancel={(e) => {
        // Esc cancels a running scan or preview; it never drops scanned pages silently.
        if (busy || pending) {
          e.preventDefault()
          if (jobRunning) cancelScan()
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
          <button type="button" className="tb-btn" title={t('close')} aria-label={t('close')} disabled={busy && !jobRunning} onClick={close}>
            <Icon.close />
          </button>
        </header>

        <div className="scan-main">
        <div className="scan-body">
        <div className="scan-profile">
          <label htmlFor={ids.profile}>{t('scanProfile')}</label>
          {profileEdit && profileEdit.mode !== 'delete' ? (
            <div className="scan-profile-edit">
              <div className="scan-inline">
                <input
                  id={ids.profileName}
                  type="text"
                  value={profileEdit.name}
                  maxLength={MAX_SCAN_PROFILE_NAME_LENGTH}
                  placeholder={t('scanProfileName')}
                  aria-label={t('scanProfileName')}
                  autoFocus
                  onChange={(e) => setProfileEdit({ ...profileEdit, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      commitProfileEdit()
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      e.stopPropagation()
                      setProfileEdit(null)
                    }
                  }}
                />
                <button type="button" className="btn primary" disabled={!profileEdit.name.trim()} onClick={commitProfileEdit}>
                  {t('scanProfileOk')}
                </button>
                <button type="button" className="btn" onClick={() => setProfileEdit(null)}>
                  {t('cancel')}
                </button>
              </div>
              <label className="scan-check">
                <input
                  type="checkbox"
                  checked={profileEdit.pin}
                  disabled={!currentDevice && !(profileEdit.mode === 'rename' && profile?.device)}
                  onChange={(e) => setProfileEdit({ ...profileEdit, pin: e.target.checked })}
                />
                {t('scanProfilePin')}
              </label>
            </div>
          ) : profileEdit?.mode === 'delete' && profile ? (
            <div className="scan-inline">
              <span className="scan-profile-question">{t('scanProfileDeleteConfirm', { name: profile.name })}</span>
              <button type="button" className="btn danger" onClick={deleteProfile}>
                {t('scanProfileDelete')}
              </button>
              <button type="button" className="btn" onClick={() => setProfileEdit(null)}>
                {t('cancel')}
              </button>
            </div>
          ) : (
            <div className="scan-inline">
              <select id={ids.profile} value={profileId} disabled={busy || docItems.length > 0} onChange={(e) => selectProfile(e.target.value)}>
                <option value="">{t('scanProfileNone')}</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id === profileId && modified ? `${p.name} (${t('scanProfileModified')})` : p.name}
                  </option>
                ))}
              </select>
              {profile && modified && (
                <button type="button" className="btn" disabled={busy} onClick={saveProfile}>
                  {t('scanProfileSave')}
                </button>
              )}
              <button
                type="button"
                className="btn scan-icon-btn"
                title={t('scanProfileSaveAs')}
                aria-label={t('scanProfileSaveAs')}
                disabled={busy || !canAddProfile(profiles)}
                onClick={() => setProfileEdit({ mode: 'new', name: '', pin: false })}
              >
                <Icon.saveAs />
              </button>
              {profile && (
                <>
                  <button
                    type="button"
                    className="btn scan-icon-btn"
                    title={t('scanProfileRename')}
                    aria-label={t('scanProfileRename')}
                    disabled={busy}
                    onClick={() => setProfileEdit({ mode: 'rename', name: profile.name, pin: !!profile.device })}
                  >
                    <Icon.pencil />
                  </button>
                  <button
                    type="button"
                    className="btn scan-icon-btn"
                    title={t('scanProfileDelete')}
                    aria-label={t('scanProfileDelete')}
                    disabled={busy}
                    onClick={() => setProfileEdit({ mode: 'delete' })}
                  >
                    <Icon.trash />
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="scan-device">
          <label htmlFor={ids.device}>{t('scanScanner')}</label>
          <div className="scan-inline">
            <select id={ids.device} value={selected} disabled={locked} onChange={(e) => pick(e.target.value)}>
              {selected === '' && (
                <option value="" disabled>
                  {searching && !options.length ? t('scanSearching') : options.length ? t('scanChoose') : t('scanNoScannersShort')}
                </option>
              )}
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
              <option value={MANUAL_DEVICE}>{t('scanManualEntry')}</option>
            </select>
            <button type="button" className="btn scan-search" disabled={searching || locked} onClick={() => void search()}>
              {searching ? t('scanSearchingShort') : t('scanSearchAgain')}
            </button>
          </div>

          {manual && (
            <>
              <label htmlFor={ids.url}>{t('scanDevice')}</label>
              <div className="scan-inline">
                <input
                  id={ids.url}
                  type="url"
                  value={manualAddress(url)}
                  spellCheck={false}
                  placeholder={t('scanDevicePlaceholder')}
                  disabled={busy}
                  onChange={(e) => setUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      connectTyped()
                    }
                  }}
                />
                <button type="button" className="btn" disabled={busy || !manualAddress(url).trim()} onClick={connectTyped}>
                  {connected ? t('scanRefresh') : t('scanConnect')}
                </button>
              </div>
            </>
          )}

          <div className="scan-hint" aria-live="polite">
            {phase.kind === 'connecting' ? (
              t('scanConnecting')
            ) : connected && caps ? (
              <>
                {t('scanDeviceModel', { model: caps.makeAndModel || (isWiaDeviceUrl(connectedUrl) ? connectedDevice?.label || fallbackLabel(connectedUrl) : connectedUrl) })}
                {!manual && selectedOption?.hint ? ` · ${selectedOption.hint}` : ''}
              </>
            ) : manual ? (
              t('scanDeviceHint')
            ) : selected === '' && searching && !options.length ? (
              t('scanSearching')
            ) : selected === '' && devices && !options.length ? (
              t('scanNoScanners')
            ) : null}
          </div>
        </div>

        {connected && opts && (
          <fieldset className="scan-fields" disabled={busy}>
            <label htmlFor={ids.docType}>{t('scanDocType')}</label>
            <div className="scan-name">
              <select
                id={ids.docType}
                value={layout.docType}
                disabled={pending}
                onChange={(e) => changeLayout({ ...layout, docType: e.target.value as ScanDocType })}
              >
                {SCAN_DOC_TYPES.map((d) => (
                  <option key={d} value={d}>
                    {t(DOC_TYPE_KEYS[d])}
                  </option>
                ))}
              </select>
              {docMode && <div className="scan-hint">{caps?.sources.platen ? t('scanDocHint') : t('scanDocNoGlass')}</div>}
              {previewSuggestion && (
                <div className="scan-suggest" role="status">
                  <span>{suggestText(previewSuggestion)}</span>
                  <button type="button" className="btn" onClick={() => applySuggestion(previewSuggestion)}>
                    {t(SUGGEST_USE_KEYS[previewSuggestion.docType])}
                  </button>
                </div>
              )}
            </div>

            {layout.docType === 'passport' && (
              <>
                <label htmlFor={ids.passportLayout}>{t('scanPassportLayout')}</label>
                <select
                  id={ids.passportLayout}
                  value={layout.passportLayout}
                  onChange={(e) => changeLayout({ ...layout, passportLayout: e.target.value as ScanPassportLayout })}
                >
                  {SCAN_PASSPORT_LAYOUTS.map((l) => (
                    <option key={l} value={l}>
                      {t(PASSPORT_LAYOUT_KEYS[l])}
                    </option>
                  ))}
                </select>
              </>
            )}

            {!docMode && (
              <>
                <label htmlFor={ids.source}>{t('scanSource')}</label>
                <select id={ids.source} value={choice.source} onChange={(e) => update({ source: e.target.value as InputSourceKey })}>
                  {sources.map((s) => (
                    <option key={s} value={s}>
                      {t(SOURCE_KEYS[s])}
                    </option>
                  ))}
                </select>
              </>
            )}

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
              {resolutions.map((r) => (
                <option key={r} value={r}>
                  {t('scanResolutionDpi', { dpi: r })}
                </option>
              ))}
            </select>

            {!docMode && (
              <>
                <label htmlFor={ids.size}>{t('scanPageSize')}</label>
                <select id={ids.size} value={choice.pageSize} onChange={(e) => update({ pageSize: e.target.value as ScanPageSizeChoice })}>
                  {opts.pageSizes.map((s) => (
                    <option key={s} value={s}>
                      {s === 'full' ? t('scanPageSizeFull') : s}
                    </option>
                  ))}
                </select>
              </>
            )}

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

            {!docMode && (
              <>
            <label htmlFor={ids.skipBlank}>{t('scanSkipBlank')}</label>
            <div className="scan-name">
              <select
                id={ids.skipBlank}
                value={cleanup.skipBlank}
                onChange={(e) => setCleanup((c) => ({ ...c, skipBlank: e.target.value as ScanBlankSkip }))}
              >
                {SCAN_BLANK_SKIP_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {t(SKIP_BLANK_KEYS[level])}
                  </option>
                ))}
              </select>
              {platen && cleanup.skipBlank !== 'off' && <div className="scan-hint">{t('scanSkipBlankGlass')}</div>}
            </div>

            <span id={ids.cleanup} className="scan-group-label">
              {t('scanCleanup')}
            </span>
            <div className="scan-name" role="group" aria-labelledby={ids.cleanup}>
              <div className="scan-checks">
                <label className="scan-check">
                  <input type="checkbox" checked={cleanup.deskew} onChange={(e) => setCleanup((c) => ({ ...c, deskew: e.target.checked }))} />
                  {t('scanDeskew')}
                </label>
                <label className="scan-check">
                  <input
                    type="checkbox"
                    checked={cleanup.cropToContent}
                    onChange={(e) => setCleanup((c) => ({ ...c, cropToContent: e.target.checked }))}
                  />
                  {t('scanCropToContent')}
                </label>
              </div>
              <div className="scan-hint">{t('scanCropHint')}</div>
            </div>

            <label htmlFor={ids.rotate}>{t('scanRotatePages')}</label>
            <select id={ids.rotate} value={rotatePages} onChange={(e) => setRotatePages(e.target.value as ScanPageRotation)}>
              {SCAN_PAGE_ROTATIONS.map((r) => (
                <option key={r} value={r}>
                  {t(ROTATION_KEYS[r])}
                </option>
              ))}
            </select>
              </>
            )}

            <label htmlFor={ids.target}>{t('scanTarget')}</label>
            <select
              id={ids.target}
              value={target}
              onChange={(e) => {
                setTarget(e.target.value as ScanTarget)
                setSaved(null)
              }}
            >
              {availableTargets(hasDocument).map((tg) => (
                <option key={tg} value={tg}>
                  {tg === 'insert' ? t('scanTargetInsert', { page: props.currentPage }) : t(TARGET_KEYS[tg])}
                </option>
              ))}
            </select>

            {toFolder && (
              <>
                <label htmlFor={ids.format}>{t('scanFormat')}</label>
                <select id={ids.format} value={folderOpts.format} onChange={(e) => setFolderOpt({ format: e.target.value as ScanFileFormat })}>
                  {SCAN_FILE_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {t(FORMAT_KEYS[f])}
                    </option>
                  ))}
                </select>

                <label htmlFor={ids.folder}>{t('scanFolder')}</label>
                <div className="scan-inline">
                  <input
                    id={ids.folder}
                    type="text"
                    readOnly
                    value={folderOpts.folder || (defaultFolder ? t('scanFolderDefault', { folder: defaultFolder }) : '')}
                    title={folderOpts.folder || defaultFolder}
                  />
                  <button type="button" className="btn" onClick={() => void chooseFolder()}>
                    {t('scanFolderChoose')}
                  </button>
                </div>

                <label htmlFor={ids.nameChoice} className="scan-label-top">
                  {t('scanFileName')}
                </label>
                <div className="scan-name">
                  <select
                    id={ids.nameChoice}
                    value={customName ? CUSTOM_NAME : String(presetIndex(folderOpts.fileName))}
                    onChange={(e) => {
                      if (e.target.value === CUSTOM_NAME) setCustomName(true)
                      else {
                        setCustomName(false)
                        setFolderOpt({ fileName: SCAN_FILE_NAME_PRESETS[Number(e.target.value)] as string })
                      }
                    }}
                  >
                    {SCAN_FILE_NAME_PRESETS.map((preset, i) => (
                      <option key={preset} value={String(i)}>
                        {preset}
                      </option>
                    ))}
                    <option value={CUSTOM_NAME}>{t('scanFileNameCustom')}</option>
                  </select>
                  {customName && (
                    <>
                      <input
                        id={ids.nameTemplate}
                        type="text"
                        value={folderOpts.fileName}
                        maxLength={MAX_SCAN_TEMPLATE_LENGTH}
                        spellCheck={false}
                        aria-label={t('scanFileName')}
                        onChange={(e) => setFolderOpt({ fileName: e.target.value })}
                      />
                      <div className="scan-hint">{t('scanFileNameTokens')}</div>
                    </>
                  )}
                  {preview && (
                    <div className="scan-hint scan-preview" aria-live="polite">
                      {t('scanFileNamePreview', { names: preview.names.join(', ') + (preview.more ? ', …' : '') })}
                    </div>
                  )}
                  {previewError && <div className="scan-error scan-preview-error">{previewError}</div>}
                  <div className="scan-hint">{t('scanFileNameNoOverwrite')}</div>
                </div>

                {folderOpts.format === 'pdf' && props.onOpenSaved && (
                  <>
                    <span />
                    <label className="scan-check">
                      <input type="checkbox" checked={folderOpts.openAfter} onChange={(e) => setFolderOpt({ openAfter: e.target.checked })} />
                      {t('scanOpenAfter')}
                    </label>
                  </>
                )}
                <span />
                <label className="scan-check">
                  <input type="checkbox" checked={folderOpts.openFolderAfter} onChange={(e) => setFolderOpt({ openFolderAfter: e.target.checked })} />
                  {t('scanOpenFolderAfter')}
                </label>
              </>
            )}
          </fieldset>
        )}
        </div>
        {showPreviewPane && (
          <ScanPreviewPane
            state={previewState}
            availability={previewAvail}
            canRun={!busy}
            glass={glassSize}
            onPreview={() => void runPreview()}
            entries={paneEntries}
            large={large}
            largeImage={largeImage}
            onSelect={(selection) => dispatchPane({ type: 'select', selection })}
            onRemove={removePending}
          />
        )}
        </div>

        <div className="scan-bottom">

        {connected && !formatOk && <div className="scan-error">{t('scanErrNoFormat')}</div>}
        {!busy && statusHint && !error && <div className="scan-hint scan-status">{statusHint}</div>}

        {pending && !busy && (
          <div className="scan-review" role="status">
            {prompt === 'idSide2'
              ? t('scanIdTurn')
              : prompt === 'idMore'
                ? t('scanIdCards', { count: docItems.length / 2 })
                : prompt === 'passportMore'
                  ? t('scanPlatenNext', { count: docItems.length })
                  : platen
                    ? t('scanPlatenNext', { count: pages.length })
                    : toFolder
                      ? t('scanPagesReadyFolder', { count: pages.length })
                      : t('scanPagesReady', { count: pages.length })}
          </div>
        )}

        {pageSuggestion && itemSuggestion && pageSuggestion.docType !== 'standard' && !busy && (
          <div className="scan-suggest scan-suggest-page" role="status">
            <span>{suggestText(pageSuggestion)}</span>
            <button type="button" className="btn" onClick={() => void keepAsDocItem(itemSuggestion.page, pageSuggestion)}>
              {t(SUGGEST_KEEP_KEYS[pageSuggestion.docType])}
            </button>
          </div>
        )}

        {saved && !busy && (
          <div className="scan-review scan-saved" role="status">
            <span>
              {t('scanSavedFiles', { count: saved.count, folder: saved.folder })}
              {saved.note && <span className={saved.note.important ? 'scan-note scan-error' : 'scan-note'}>{saved.note.text}</span>}
            </span>
            <span className="scan-inline">
              {saved.open && props.onOpenSaved && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const path = saved.open as string
                    dialogRef.current?.close()
                    props.onOpenSaved?.(path)
                  }}
                >
                  {t('scanOpenFile')}
                </button>
              )}
              <button type="button" className="btn" onClick={() => void openFolder(saved.folder)}>
                {t('scanOpenFolder')}
              </button>
            </span>
          </div>
        )}

        {review && (
          <BlankReview
            review={review}
            thumbOf={(page) => thumbStore.get(pageImageKey(page))}
            onToggle={(i) => setPhase({ ...review, keep: toggleKeep(review.keep, i) })}
            onShow={(page) => dispatchPane({ type: 'select', selection: { kind: 'page', key: pageKey(page) } })}
          />
        )}
        {layoutReview && (
          <DocReview
            docType={layoutReview}
            items={docItems}
            mode={layoutModeOf(layout.docType, layout.passportLayout) ?? 'passportTwo'}
            onTurn={turnDocItem}
            onRemove={removeDocItem}
          />
        )}

        {notice && <div className="scan-hint scan-status">{notice}</div>}
        {error && (
          <div className="scan-error" role="alert">
            {error}
          </div>
        )}

        {progressText && (
          <div className="scan-progress" role="status" aria-live="polite">
            {phase.kind === 'cleaning' ? <progress value={phase.done} max={phase.total} /> : <progress />}
            <span>{progressText}</span>
          </div>
        )}

        </div>

        <footer className="scan-buttons">
          {layoutReview ? (
            <>
              <button type="button" className="btn" onClick={() => setPhase({ kind: 'idle' })}>
                {t('scanBack')}
              </button>
              <button type="button" className="btn" disabled={!connected || !formatOk} onClick={() => void scan()}>
                {layoutReview === 'idCard' ? t('scanIdAnotherCard') : t('scanAnother')}
              </button>
              <button type="button" className="btn primary" autoFocus disabled={!docItems.length} onClick={() => void finishDoc()}>
                {t('scanBlankContinue')}
              </button>
            </>
          ) : review ? (
            <>
              <button type="button" className="btn" onClick={() => setPhase({ kind: 'idle' })}>
                {t('scanBack')}
              </button>
              <button type="button" className="btn" onClick={() => void deliver(review.list, review.result, new Set(review.result.removedBlank))}>
                {t('scanBlankKeepAll')}
              </button>
              <button type="button" className="btn primary" autoFocus onClick={() => void deliver(review.list, review.result, review.keep)}>
                {t('scanBlankContinue')}
              </button>
            </>
          ) : phase.kind === 'scanning' || phase.kind === 'previewing' ? (
            <button type="button" className="btn" disabled={phase.cancelling} onClick={cancelScan}>
              {t('scanCancel')}
            </button>
          ) : (
            <button type="button" className="btn" disabled={busy} onClick={() => dialogRef.current?.close()}>
              {saved ? t('close') : t('cancel')}
            </button>
          )}
          {pending && !review && !layoutReview && (
            <button type="button" className={prompt === 'idSide2' ? 'btn' : 'btn primary'} disabled={busy} onClick={() => (docMode ? setPhase({ kind: 'layout' }) : void finish())}>
              {t('scanFinish')}
            </button>
          )}
          {!review && !layoutReview && (
            <button type="submit" className={pending && prompt !== 'idSide2' ? 'btn' : 'btn primary'} disabled={!canScan}>
              {scanLabel}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  )
}

/** Thumbnails of the pages judged blank (the pane's thumbnails; the image also opens the page large in the pane); a ticked page is kept. */
function BlankReview(props: {
  review: Extract<Phase, { kind: 'review' }>
  thumbOf(page: ScannedPageData): ImageBitmap | null | undefined
  onToggle(index: number): void
  onShow(page: ScannedPageData): void
}) {
  const { review, thumbOf, onToggle, onShow } = props
  const { t } = useI18n()
  const removed = review.result.removedBlank
  return (
    <div className="scan-review scan-blank-review" role="status">
      <div>{t('scanBlankReview', { count: removed.length })}</div>
      <ul className="scan-blank-list">
        {removed.map((i) => {
          const page = review.list[i]
          const thumb = page ? thumbOf(page) : null
          return (
            <li key={i}>
              <label className={review.keep.has(i) ? 'scan-blank-page kept' : 'scan-blank-page'}>
                {/* Clicking the image also shows the page large in the pane. */}
                <span className="scan-blank-thumb" onClick={() => page && onShow(page)}>
                  {thumb ? <BitmapCanvas bitmap={thumb} /> : <span className="scan-blank-img" />}
                </span>
                <span className="scan-check">
                  <input type="checkbox" checked={review.keep.has(i)} onChange={() => onToggle(i)} />
                  {t('scanBlankPage', { page: i + 1 })}
                </span>
              </label>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
