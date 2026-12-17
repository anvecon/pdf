import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { OCR_LANGUAGES, type OcrLanguage, type OcrPageResult, type OcrProgress } from '@core/ocr/types'
import { errorText as fileErrorText, useI18n } from '../i18n'
import type { SimpleKey } from '../i18n/types'
import { Icon } from '../components/Icons'
import type { PDFDocumentProxy } from '../viewer/pdfjs'
import { shortcutKey } from '../viewer/panTool'
import { copyText } from './clipboard'
import { findMrz, joinSelection, pageText, searchResult, type SearchHit } from './coreAdapter'
import { disposeOcrEngine, recognize } from './engineSelect'
import { MrzPanel } from './MrzPanel'
import { ocrStore } from './ocrStore'
import {
  EMPTY_SELECTION,
  LOW_CONFIDENCE,
  clampZoom,
  fitZoom,
  lineStarts,
  lineWordIndices,
  ocrTextFileName,
  percentBox,
  previewText,
  selectWords,
  selectedRefs,
  displayZoom,
  stepZoom,
  wordRefs,
  zoomScroll,
  type WordSelection
} from './ocrView'
import { imageDataOf, renderPageForOcr, type RenderedPage } from './renderPage'
import './ocr.css'

export interface OcrDialogProps {
  doc: PDFDocumentProxy
  /** Bytes of the document version `doc` was parsed from (the cache key, see ocrStore.ts). */
  bytes: Uint8Array
  /** 0-based page to start on. */
  initialPage: number
  docName: string
  docPath: string | null
  language: OcrLanguage
  onLanguageChange(language: OcrLanguage): void
  onClose(): void
}

type Status =
  | { kind: 'idle' }
  | { kind: 'running'; page: number; progress: OcrProgress | null; all: { index: number; total: number } | null }
  | { kind: 'error'; page: number; message: string }

type Overlay = 'words' | 'lines'
type Tab = 'text' | 'mrz'
type Hover = { line: number; word: number | null; from: 'image' | 'list' } | null

const LANGUAGE_KEYS: Record<OcrLanguage, SimpleKey> = { auto: 'ocrLangAuto', ru: 'ocrLangRu', tr: 'ocrLangTr', en: 'ocrLangEn' }
/** Error codes thrown by the engine (./engine). */
const ENGINE_ERROR_KEYS: Partial<Record<string, SimpleKey>> = { ERR_OCR_ENGINE_LOAD: 'ocrErrorEngineLoad', ERR_OCR_RECOGNIZE: 'ocrErrorRecognize' }
/** A click on a word waits this long for a second click (a double-click copies the line instead). */
const CLICK_DELAY_MS = 200
/** Rendered pages kept for display and re-runs (each about 35 MB of pixels at 300 dpi). */
const MAX_RENDERED = 3
/** Padding around the page image inside the scroll area (keep in sync with ocr.css). */
const VIEW_PAD = 16

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError'
}

function isTextField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

/** Line text with the search hits (character ranges) wrapped in <mark>. */
function markRanges(text: string, ranges: readonly { start: number; end: number }[] | undefined): ReactNode {
  if (!ranges || ranges.length === 0) return text
  const out: ReactNode[] = []
  let at = 0
  ranges.forEach((r, i) => {
    if (r.start > at) out.push(text.slice(at, r.start))
    out.push(<mark key={i}>{text.slice(r.start, r.end)}</mark>)
    at = r.end
  })
  if (at < text.length) out.push(text.slice(at))
  return out
}

/**
 * The OCR window: the page image with every recognised word as a box in its place (hover,
 * click to copy, multi-select), and a side panel with the text (search, copy, save as .txt) and
 * the MRZ fields of an ID card or passport when the page has one. Recognition runs offline in
 * the renderer (engine in ./engine); results are cached per document version (ocrStore.ts).
 */
export function OcrDialog(props: OcrDialogProps) {
  const { doc, bytes, docName, docPath, language, onLanguageChange, onClose } = props
  const { t, locale } = useI18n()
  const pageCount = doc.numPages
  const ids = { title: useId(), lang: useId(), search: useId(), tabText: useId(), tabMrz: useId(), panel: useId() }
  const dialogRef = useRef<HTMLDialogElement>(null)
  const viewRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)

  const [page, setPage] = useState(() => Math.min(Math.max(0, props.initialPage), pageCount - 1))
  const [rendered, setRendered] = useState<RenderedPage | null>(null)
  const [renderError, setRenderError] = useState<string | null>(null)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [overlay, setOverlay] = useState<Overlay>('words')
  const [tab, setTab] = useState<Tab>('text')
  const [query, setQuery] = useState('')
  const [selection, setSelection] = useState<WordSelection>(EMPTY_SELECTION)
  const [hover, setHover] = useState<Hover>(null)
  const [focusIndex, setFocusIndex] = useState(0)
  const [zoom, setZoom] = useState<{ scale: number; fit: boolean }>({ scale: 0.25, fit: true })
  const [toast, setToast] = useState<{ text: string; error?: boolean; id: number } | null>(null)
  const [mrzHover, setMrzHover] = useState<readonly number[] | null>(null)

  // ---- Results (session cache) ------------------------------------------------------------
  useSyncExternalStore(ocrStore.subscribe, ocrStore.version)
  const result: OcrPageResult | undefined = ocrStore.get(bytes, page, language)
  const refs = useMemo(() => wordRefs(result), [result])
  const starts = useMemo(() => lineStarts(result), [result])
  const mrz = useMemo(() => (result ? findMrz(result) : null), [result])
  const hits: SearchHit[] = useMemo(() => (result && query.trim() ? searchResult(result, query) : []), [result, query])
  /** Hit words per line (word indices). */
  const hitWords = useMemo(() => {
    const map = new Map<number, Set<number>>()
    for (const hit of hits) {
      const set = map.get(hit.line) ?? new Set<number>()
      hit.words.forEach((w) => set.add(w))
      map.set(hit.line, set)
    }
    return map
  }, [hits])
  const hitRanges = useMemo(() => {
    const map = new Map<number, SearchHit[]>()
    for (const hit of hits) map.set(hit.line, [...(map.get(hit.line) ?? []), hit])
    return map
  }, [hits])
  const searching = query.trim().length > 0

  // A new result (page, language, re-run) starts without selection or hover.
  useEffect(() => {
    setSelection(EMPTY_SELECTION)
    setHover(null)
    setFocusIndex(0)
  }, [result])
  // A page with an MRZ (ID card, passport) opens on its fields; without one the tab goes away.
  useEffect(() => {
    if (mrz) setTab('mrz')
  }, [mrz])
  useEffect(() => {
    if (!mrz && tab === 'mrz') setTab('text')
  }, [mrz, tab])
  // A line hovered on the image is scrolled into view in the list.
  const listRef = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (hover?.from !== 'image') return
    listRef.current?.querySelector(`[data-line="${hover.line}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [hover])

  // ---- Toast ------------------------------------------------------------------------------
  const showToast = useCallback((text: string, error = false) => setToast({ text, error, id: Date.now() }), [])
  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(null), toast.error ? 5000 : 2000)
    return () => window.clearTimeout(id)
  }, [toast])

  const copy = useCallback(
    async (text: string) => {
      if (!text) return
      if (await copyText(text)) showToast(t('ocrCopied', { text: previewText(text) }))
      else showToast(t('ocrCopyFailed'), true)
    },
    [showToast, t]
  )

  // ---- Page rendering (display and engine input) --------------------------------------------
  const renderCache = useRef(new Map<number, Promise<RenderedPage>>())
  const getRendered = useCallback(
    (index: number): Promise<RenderedPage> => {
      const cache = renderCache.current
      let job = cache.get(index)
      if (!job) {
        job = renderPageForOcr(doc, index)
        cache.set(index, job)
        job.catch(() => cache.delete(index))
        // Keep the newest few (Map keeps insertion order).
        while (cache.size > MAX_RENDERED) cache.delete(cache.keys().next().value as number)
      } else {
        // Most recently used goes last.
        cache.delete(index)
        cache.set(index, job)
      }
      return job
    },
    [doc]
  )

  useEffect(() => {
    let stale = false
    setRendered(null)
    setRenderError(null)
    getRendered(page).then(
      (r) => !stale && setRendered(r),
      (err: unknown) => {
        if (stale) return
        console.error('OCR page render failed', err)
        setRenderError(err instanceof Error ? err.message : String(err))
      }
    )
    return () => {
      stale = true
    }
  }, [page, getRendered])

  // The rendered canvas is shown as is (no copy); it scales with the page box through CSS.
  useLayoutEffect(() => {
    const host = hostRef.current
    if (!host) return
    if (rendered) host.replaceChildren(rendered.canvas)
    else host.replaceChildren()
  }, [rendered])

  // ---- Recognition ---------------------------------------------------------------------------
  const abortRef = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      abortRef.current?.abort()
      renderCache.current.clear()
      // The engine's workers and their memory go with the window.
      disposeOcrEngine()
    },
    []
  )

  const recognizePage = useCallback(
    async (index: number, signal: AbortSignal, onProgress: (p: OcrProgress) => void): Promise<void> => {
      const r = await getRendered(index)
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
      const res = await recognize(imageDataOf(r.canvas), { language, pointsPerPixel: r.pointsPerPixel, onProgress, signal })
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
      ocrStore.set(bytes, index, language, res)
    },
    [bytes, getRendered, language]
  )

  const errorMessage = useCallback(
    (err: unknown) => {
      const key = err instanceof Error ? ENGINE_ERROR_KEYS[err.message] : undefined
      return key ? t(key) : fileErrorText(t, err)
    },
    [t]
  )

  const runPages = useCallback(
    async (indices: readonly number[], all: boolean) => {
      abortRef.current?.abort()
      const ac = new AbortController()
      abortRef.current = ac
      for (const [k, index] of indices.entries()) {
        const allInfo = all ? { index: k, total: indices.length } : null
        setStatus({ kind: 'running', page: index, progress: null, all: allInfo })
        try {
          await recognizePage(index, ac.signal, (progress) => {
            if (!ac.signal.aborted) setStatus({ kind: 'running', page: index, progress, all: allInfo })
          })
        } catch (err) {
          if (abortRef.current !== ac) return
          abortRef.current = null
          if (isAbort(err)) setStatus({ kind: 'idle' })
          else {
            console.error('OCR failed', err)
            setStatus({ kind: 'error', page: index, message: errorMessage(err) })
          }
          return
        }
      }
      if (abortRef.current !== ac) return
      abortRef.current = null
      setStatus({ kind: 'idle' })
      if (all) showToast(t('ocrAllDone'))
    },
    [errorMessage, recognizePage, showToast, t]
  )

  const runCurrent = useCallback(() => void runPages([page], false), [page, runPages])
  const runAll = useCallback(() => {
    const todo = Array.from({ length: pageCount }, (_, i) => i).filter((i) => !ocrStore.get(bytes, i, language))
    // The current page first, then the rest in order.
    todo.sort((a, b) => (a === page ? -1 : b === page ? 1 : a - b))
    if (todo.length) void runPages(todo, true)
    else showToast(t('ocrAllDone'))
  }, [bytes, language, page, pageCount, runPages, showToast, t])
  const cancelRun = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setStatus({ kind: 'idle' })
  }, [])

  // A page without a result is recognised when shown (on open, on page change, on a new
  // language), unless another run is busy (e.g. "Recognise all pages") or it just failed.
  const busy = status.kind === 'running'
  const failedHere = status.kind === 'error' && status.page === page
  useEffect(() => {
    if (busy || failedHere || ocrStore.get(bytes, page, language)) return
    runCurrent()
    // Only when the page or language changes; not after a cancel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, language])

  const changeLanguage = (next: OcrLanguage): void => {
    if (next === language) return
    // A run in another language is stopped; the new one starts from the effect above.
    abortRef.current?.abort()
    abortRef.current = null
    setStatus({ kind: 'idle' })
    onLanguageChange(next)
  }

  const goTo = (index: number): void => {
    const next = Math.min(Math.max(0, index), pageCount - 1)
    if (next === page) return
    // A single-page run of the page being left is not wanted any more; "all pages" keeps going.
    if (status.kind === 'running' && !status.all) cancelRun()
    if (status.kind === 'error') setStatus({ kind: 'idle' })
    setPage(next)
  }

  // ---- Zoom and pan ---------------------------------------------------------------------------
  const imageW = rendered?.width ?? result?.imageWidth ?? 0
  const imageH = rendered?.height ?? result?.imageHeight ?? 0
  const pendingScroll = useRef<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    const view = viewRef.current
    if (!view || !zoom.fit || !imageW) return
    const fit = (): void => {
      const next = fitZoom(imageW, imageH, view.clientWidth, view.clientHeight, VIEW_PAD)
      setZoom((z) => (z.fit && Math.abs(z.scale - next) > 1e-4 ? { scale: next, fit: true } : z))
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(view)
    return () => observer.disconnect()
  }, [zoom.fit, imageW, imageH])

  useLayoutEffect(() => {
    const view = viewRef.current
    const scroll = pendingScroll.current
    if (!view || !scroll) return
    pendingScroll.current = null
    view.scrollLeft = scroll.left
    view.scrollTop = scroll.top
  }, [zoom.scale])

  /** Zooms to `to`, keeping the image point under (clientX, clientY) (default: the view centre) in place. */
  const zoomTo = useCallback(
    (to: number, clientX?: number, clientY?: number) => {
      const view = viewRef.current
      const next = clampZoom(to)
      if (view) {
        const rect = view.getBoundingClientRect()
        const vx = clientX === undefined ? view.clientWidth / 2 : clientX - rect.left
        const vy = clientY === undefined ? view.clientHeight / 2 : clientY - rect.top
        pendingScroll.current = {
          left: zoomScroll(view.scrollLeft, vx, VIEW_PAD, zoom.scale, next),
          top: zoomScroll(view.scrollTop, vy, VIEW_PAD, zoom.scale, next)
        }
      }
      setZoom({ scale: next, fit: false })
    },
    [zoom.scale]
  )

  // Ctrl + wheel zooms (non-passive listener, so the page itself is not zoomed or scrolled).
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey) return
      e.preventDefault()
      zoomTo(stepZoom(zoom.scale, e.deltaY < 0 ? 1 : -1), e.clientX, e.clientY)
    }
    view.addEventListener('wheel', onWheel, { passive: false })
    return () => view.removeEventListener('wheel', onWheel)
  }, [zoom.scale, zoomTo])

  // Drag on the image background (or with the middle button anywhere) pans.
  const panRef = useRef<{ x: number; y: number; left: number; top: number; id: number } | null>(null)
  const [panning, setPanning] = useState(false)
  const onViewPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    const onBox = (e.target as Element).closest('.ocr-box')
    if (!(e.button === 1 || (e.button === 0 && !onBox))) return
    const view = viewRef.current
    if (!view) return
    e.preventDefault()
    view.setPointerCapture(e.pointerId)
    panRef.current = { x: e.clientX, y: e.clientY, left: view.scrollLeft, top: view.scrollTop, id: e.pointerId }
    setPanning(true)
  }
  const onViewPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const pan = panRef.current
    const view = viewRef.current
    if (!pan || !view || pan.id !== e.pointerId) return
    view.scrollLeft = pan.left - (e.clientX - pan.x)
    view.scrollTop = pan.top - (e.clientY - pan.y)
  }
  const endPan = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (panRef.current?.id !== e.pointerId) return
    panRef.current = null
    setPanning(false)
  }

  // ---- Words: copy, select, hover ---------------------------------------------------------------
  const lines = result?.lines ?? []
  const wordText = (flat: number): string => {
    const ref = refs[flat]
    return ref ? (lines[ref.line]?.words[ref.word]?.text ?? '') : ''
  }
  const selectionText = (): string => (result ? joinSelection(result, selectedRefs(selection, refs)) : '')
  const copySelection = (): void => void copy(selectionText())

  /** Click or Enter on a box: plain copies, Ctrl toggles, Shift extends the selection. */
  const activateBox = (index: number, mods: { toggle: boolean; range: boolean }, kind: Overlay): void => {
    const indices = kind === 'words' ? [index] : lineWordIndices(starts, index)
    if (mods.toggle || mods.range) {
      setSelection((sel) => selectWords(sel, indices, mods))
      return
    }
    if (kind === 'words') void copy(wordText(index))
    else void copy(lines[index]?.text ?? '')
  }

  const boxIndexOf = (target: EventTarget | null): number | null => {
    const el = (target as Element | null)?.closest?.('.ocr-box') as HTMLElement | null
    const raw = el?.dataset.i
    return raw === undefined ? null : Number(raw)
  }

  // A plain click on a word copies it after CLICK_DELAY_MS unless a second click follows, so a
  // double-click copies only the line (without the word copy and its toast first).
  const clickTimer = useRef<number | undefined>(undefined)
  const cancelPendingClick = (): void => {
    window.clearTimeout(clickTimer.current)
    clickTimer.current = undefined
  }
  useEffect(() => () => window.clearTimeout(clickTimer.current), [])
  const onOverlayClick = (e: React.MouseEvent): void => {
    const i = boxIndexOf(e.target)
    if (i === null) return
    setFocusIndex(i)
    const mods = { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey }
    cancelPendingClick()
    if (overlay !== 'words' || mods.toggle || mods.range) {
      activateBox(i, mods, overlay)
      return
    }
    // The second click of a double-click: onOverlayDoubleClick copies the line.
    if (e.detail >= 2) return
    clickTimer.current = window.setTimeout(() => {
      clickTimer.current = undefined
      activateBox(i, mods, 'words')
    }, CLICK_DELAY_MS)
  }
  const onOverlayDoubleClick = (e: React.MouseEvent): void => {
    cancelPendingClick()
    const i = boxIndexOf(e.target)
    if (i === null || e.ctrlKey || e.metaKey || e.shiftKey || overlay !== 'words') return
    const ref = refs[i]
    if (ref) void copy(lines[ref.line]?.text ?? '')
  }
  const onOverlayOver = (e: React.PointerEvent): void => {
    const i = boxIndexOf(e.target)
    if (i === null) return
    if (overlay === 'words') {
      const ref = refs[i]
      if (ref) setHover({ line: ref.line, word: ref.word, from: 'image' })
    } else setHover({ line: i, word: null, from: 'image' })
  }

  const boxCount = overlay === 'words' ? refs.length : lines.length
  const focusBox = (i: number): void => {
    if (boxCount === 0) return
    const next = Math.min(Math.max(0, i), boxCount - 1)
    setFocusIndex(next)
    const el = overlayRef.current?.querySelector<HTMLElement>(`.ocr-box[data-i="${next}"]`)
    el?.focus({ preventScroll: false })
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const onOverlayKeyDown = (e: React.KeyboardEvent): void => {
    const i = boxIndexOf(e.target)
    if (i === null) return
    const lineOf = (flat: number): number => refs[flat]?.line ?? 0
    switch (e.key) {
      case 'ArrowRight':
        focusBox(i + 1)
        break
      case 'ArrowLeft':
        focusBox(i - 1)
        break
      case 'ArrowDown':
        focusBox(overlay === 'words' ? (starts[lineOf(i) + 1] ?? i) : i + 1)
        break
      case 'ArrowUp':
        focusBox(overlay === 'words' ? (starts[Math.max(0, lineOf(i) - 1)] ?? 0) : i - 1)
        break
      case 'Home':
        focusBox(0)
        break
      case 'End':
        focusBox(boxCount - 1)
        break
      case 'Enter':
      case ' ':
        activateBox(i, { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey }, overlay)
        break
      default:
        return
    }
    e.preventDefault()
  }
  // The roving tab stop follows the result and overlay mode.
  useEffect(() => setFocusIndex(0), [overlay])

  // ---- Dialog keys -------------------------------------------------------------------------------
  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    // Start on the page image (not the first header button): Tab then reaches the word boxes.
    viewRef.current?.focus({ preventScroll: true })
  }, [])

  const onKeyDown = (e: React.KeyboardEvent<HTMLDialogElement>): void => {
    const ctrl = e.ctrlKey || e.metaKey
    const k = shortcutKey(e.key, e.code)
    if (e.key === 'Escape') {
      // Esc clears the selection first, then the search, then closes.
      if (selection.selected.size > 0) {
        e.preventDefault()
        setSelection(EMPTY_SELECTION)
      } else if (e.target === searchRef.current && query) {
        e.preventDefault()
        setQuery('')
      }
      return
    }
    if (ctrl && !e.altKey) {
      if (k === 'f') {
        e.preventDefault()
        setTab('text')
        requestAnimationFrame(() => searchRef.current?.select())
      } else if (k === 'c' && selection.selected.size > 0) {
        // Text selected in an input keeps the normal copy.
        const el = e.target as HTMLInputElement
        if (isTextField(el) && el.selectionStart !== el.selectionEnd) return
        e.preventDefault()
        copySelection()
      } else if (k === '+' || k === '=' || e.code === 'NumpadAdd') {
        e.preventDefault()
        zoomTo(stepZoom(zoom.scale, 1))
      } else if (k === '-' || e.code === 'NumpadSubtract') {
        e.preventDefault()
        zoomTo(stepZoom(zoom.scale, -1))
      } else if (k === '0' || e.code === 'Numpad0') {
        e.preventDefault()
        setZoom((z) => ({ ...z, fit: true }))
      }
      return
    }
    if (isTextField(e.target)) return
    if (e.key === 'PageDown' || e.key === 'PageUp') {
      e.preventDefault()
      goTo(page + (e.key === 'PageDown' ? 1 : -1))
    }
  }

  // ---- Save / copy all ------------------------------------------------------------------------------
  const saveTxt = async (): Promise<void> => {
    if (!result) return
    const name = ocrTextFileName(docName, pageCount > 1 ? page + 1 : null, t('untitled').replace(/\.pdf$/i, ''))
    try {
      const res = await window.api.saveTextDialog(name, pageText(result), t('ocrSaveTxtTitle'), docPath)
      if (res.ok && res.path) showToast(t('saved', { name: res.path.split(/[\\/]/).pop() ?? res.path }))
      else if (res.error) showToast(t('errorDetail', { message: t('errorSave'), detail: fileErrorText(t, res.error) }), true)
    } catch (err) {
      showToast(t('errorDetail', { message: t('errorSave'), detail: fileErrorText(t, err) }), true)
    }
  }

  // ---- Render ------------------------------------------------------------------------------------------
  const progressText = (p: OcrProgress | null): string => {
    if (!p) return t('ocrStageRendering')
    if (p.stage === 'loading') return t('ocrStageLoading')
    if (p.stage === 'detecting') return t('ocrStageDetecting')
    if (p.stage === 'mrz') return t('ocrStageMrz')
    return p.total > 0
      ? t('ocrStageRecognizing', { percent: new Intl.NumberFormat(locale, { style: 'percent' }).format(Math.min(1, p.done / p.total)) })
      : t('ocrStageRecognizingAny')
  }
  const progressValue = (p: OcrProgress | null): number | undefined =>
    p && p.stage === 'recognizing' && p.total > 0 ? Math.round((p.done / p.total) * 100) : undefined

  const runningHere = status.kind === 'running' && status.page === page
  const mrzLines = new Set(tab === 'mrz' && mrzHover ? mrzHover : [])
  const selectedCount = selection.selected.size

  const renderBoxes = (): ReactNode => {
    if (!result || !imageW) return null
    if (overlay === 'lines') {
      return lines.map((line, li) => {
        const cls = ['ocr-box', 'line']
        if (hover?.line === li) cls.push('hover')
        if (lineWordIndices(starts, li).every((i) => selection.selected.has(i)) && line.words.length > 0) cls.push('selected')
        if (searching && hitWords.has(li)) cls.push('match')
        if (mrzLines.has(li)) cls.push('mrz')
        if (line.confidence < LOW_CONFIDENCE) cls.push('low')
        return (
          <div
            key={li}
            className={cls.join(' ')}
            data-i={li}
            role="button"
            tabIndex={focusIndex === li ? 0 : -1}
            aria-label={line.confidence < LOW_CONFIDENCE ? t('ocrLowConfidence', { text: line.text }) : line.text}
            aria-pressed={cls.includes('selected')}
            title={t('ocrLineHint')}
            style={percentBox(line.box, imageW, imageH)}
          />
        )
      })
    }
    return refs.map((ref, i) => {
      const line = lines[ref.line]
      const word = line?.words[ref.word]
      if (!line || !word) return null
      const cls = ['ocr-box', 'word']
      if (hover?.line === ref.line) cls.push(hover.word === ref.word || hover.word === null ? 'hover' : 'line-hover')
      if (selection.selected.has(i)) cls.push('selected')
      if (searching && hitWords.get(ref.line)?.has(ref.word)) cls.push('match')
      if (mrzLines.has(ref.line)) cls.push('mrz')
      const low = word.confidence < LOW_CONFIDENCE
      if (low) cls.push('low')
      return (
        <div
          key={i}
          className={cls.join(' ')}
          data-i={i}
          role="button"
          tabIndex={focusIndex === i ? 0 : -1}
          aria-label={low ? t('ocrLowConfidence', { text: word.text }) : word.text}
          aria-pressed={selection.selected.has(i)}
          title={low ? `${t('ocrLowConfidence', { text: word.text })}\n${t('ocrWordHint')}` : t('ocrWordHint')}
          style={percentBox(word.box, imageW, imageH)}
        />
      )
    })
  }

  const listLines = lines.map((line, li) => ({ line, li })).filter(({ li }) => !searching || hitWords.has(li))

  const statusBar = (): ReactNode => {
    if (runningHere || (status.kind === 'running' && status.all)) {
      const s = status as Extract<Status, { kind: 'running' }>
      return (
        <div className="ocr-status" role="status" aria-live="polite">
          <progress max={100} value={progressValue(s.progress)} />
          <span className="ocr-status-text">
            {s.all ? `${t('ocrAllProgress', { page: s.all.index + 1, total: s.all.total })} · ` : ''}
            {progressText(s.progress)}
          </span>
          <button type="button" className="btn" onClick={cancelRun}>
            {t('cancel')}
          </button>
        </div>
      )
    }
    if (status.kind === 'error' && status.page === page) {
      return (
        <div className="ocr-status error" role="alert">
          <span className="ocr-status-text">{t('ocrError', { message: status.message })}</span>
          <button type="button" className="btn" onClick={runCurrent}>
            {t('ocrRetry')}
          </button>
        </div>
      )
    }
    return null
  }

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog ocr-dialog"
      aria-labelledby={ids.title}
      onClose={onClose}
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        if (selection.selected.size > 0) {
          e.preventDefault()
          setSelection(EMPTY_SELECTION)
        }
      }}
    >
      <div className="ocr-content">
        <header className="settings-header ocr-header">
          <h2 id={ids.title}>
            {t('ocrTitle')}
            <span className="ocr-docname" title={docName}>
              {docName}
            </span>
          </h2>
          <div className="ocr-tools">
            {pageCount > 1 && (
              <div className="ocr-group" role="group" aria-label={t('ocrPageOf', { page: page + 1, total: pageCount })}>
                <button type="button" className="tb-btn" title={t('prevPage')} aria-label={t('prevPage')} disabled={page <= 0} onClick={() => goTo(page - 1)}>
                  <Icon.chevronLeft />
                </button>
                <span className="ocr-pageof">{t('ocrPageOf', { page: page + 1, total: pageCount })}</span>
                <button type="button" className="tb-btn" title={t('nextPage')} aria-label={t('nextPage')} disabled={page >= pageCount - 1} onClick={() => goTo(page + 1)}>
                  <Icon.chevronRight />
                </button>
              </div>
            )}
            <div className="ocr-group">
              <button type="button" className="tb-btn" title={t('zoomOut')} aria-label={t('zoomOut')} onClick={() => zoomTo(stepZoom(zoom.scale, -1))}>
                <Icon.zoomOut />
              </button>
              <span className="ocr-zoom">{new Intl.NumberFormat(locale, { style: 'percent' }).format(Math.round(displayZoom(zoom.scale, rendered?.pointsPerPixel) * 100) / 100)}</span>
              <button type="button" className="tb-btn" title={t('zoomIn')} aria-label={t('zoomIn')} onClick={() => zoomTo(stepZoom(zoom.scale, 1))}>
                <Icon.zoomIn />
              </button>
              <button
                type="button"
                className="tb-btn"
                title={`${t('ocrFit')} (Ctrl+0)`}
                aria-label={t('ocrFit')}
                aria-pressed={zoom.fit}
                onClick={() => setZoom((z) => ({ ...z, fit: true }))}
              >
                <Icon.fitWidth />
              </button>
            </div>
            <div className="ocr-group ocr-segmented" role="group">
              <button type="button" className="btn" aria-pressed={overlay === 'words'} onClick={() => setOverlay('words')}>
                {t('ocrShowWords')}
              </button>
              <button type="button" className="btn" aria-pressed={overlay === 'lines'} onClick={() => setOverlay('lines')}>
                {t('ocrShowLines')}
              </button>
            </div>
            <label className="ocr-group ocr-lang" htmlFor={ids.lang}>
              <span>{t('ocrLanguage')}</span>
              <select id={ids.lang} value={language} onChange={(e) => changeLanguage(e.target.value as OcrLanguage)}>
                {OCR_LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {t(LANGUAGE_KEYS[l])}
                  </option>
                ))}
              </select>
            </label>
            {pageCount > 1 && (
              <button type="button" className="btn" disabled={status.kind === 'running' && !!status.all} onClick={runAll}>
                {t('ocrRecogniseAll')}
              </button>
            )}
          </div>
          <button type="button" className="tb-btn" title={t('close')} aria-label={t('close')} onClick={() => dialogRef.current?.close()}>
            <Icon.close />
          </button>
        </header>

        <div className="ocr-body">
          <section className="ocr-main" aria-label={t('ocrImageLabel')}>
            {statusBar()}
            {rendered?.hasText && <div className="ocr-hint">{t('ocrHasTextHint')}</div>}
            <div
              ref={viewRef}
              tabIndex={-1}
              className={panning ? 'ocr-view panning' : 'ocr-view'}
              onPointerDown={onViewPointerDown}
              onPointerMove={onViewPointerMove}
              onPointerUp={endPan}
              onPointerCancel={endPan}
              onPointerLeave={() => hover?.from === 'image' && setHover(null)}
            >
              <div className="ocr-page" style={imageW ? { width: imageW * zoom.scale, height: imageH * zoom.scale } : undefined}>
                <div ref={hostRef} className="ocr-canvas-host" />
                <div
                  ref={overlayRef}
                  className={`ocr-overlay ${overlay}`}
                  role="group"
                  aria-label={t('ocrImageLabel')}
                  onClick={onOverlayClick}
                  onDoubleClick={onOverlayDoubleClick}
                  onPointerOver={onOverlayOver}
                  onKeyDown={onOverlayKeyDown}
                  onFocus={(e) => {
                    const i = boxIndexOf(e.target)
                    if (i !== null) setFocusIndex(i)
                  }}
                >
                  {renderBoxes()}
                </div>
              </div>
              {!rendered && !renderError && <div className="ocr-placeholder">{t('loading')}</div>}
              {renderError && (
                <div className="ocr-placeholder error" role="alert">
                  {t('ocrError', { message: renderError })}
                </div>
              )}
            </div>
          </section>

          <aside className="ocr-side">
            <div className="ocr-tabs" role="tablist">
              <button type="button" role="tab" id={ids.tabText} aria-selected={tab === 'text'} aria-controls={ids.panel} onClick={() => setTab('text')}>
                {t('ocrTabText')}
              </button>
              {mrz && (
                <button type="button" role="tab" id={ids.tabMrz} aria-selected={tab === 'mrz'} aria-controls={ids.panel} onClick={() => setTab('mrz')}>
                  {t('ocrTabMrz')}
                  {!mrz.allValid && <span className="ocr-warn-dot" aria-hidden="true" />}
                </button>
              )}
            </div>

            <div className="ocr-panel" id={ids.panel} role="tabpanel" aria-labelledby={tab === 'mrz' ? ids.tabMrz : ids.tabText}>
              {tab === 'mrz' && mrz ? (
                <MrzPanel mrz={mrz} locale={locale} onCopy={(text) => void copy(text)} onHoverLines={setMrzHover} />
              ) : (
                <>
                  <div className="ocr-search">
                    <label htmlFor={ids.search} className="sr-only">
                      {t('ocrSearchLabel')}
                    </label>
                    <Icon.search />
                    <input
                      ref={searchRef}
                      id={ids.search}
                      type="search"
                      value={query}
                      placeholder={t('ocrSearchPlaceholder')}
                      disabled={!result || lines.length === 0}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    {searching && <span className="ocr-count">{t('ocrMatchCount', { count: hits.length })}</span>}
                  </div>
                  <div className="ocr-actions">
                    <button type="button" className="btn" disabled={!result || lines.length === 0} onClick={() => result && void copy(pageText(result))}>
                      <Icon.clipboard />
                      {t('ocrCopyAll')}
                    </button>
                    <button type="button" className="btn" disabled={!result || lines.length === 0} onClick={() => void saveTxt()}>
                      <Icon.saveAs />
                      {t('ocrSaveTxt')}
                    </button>
                  </div>
                  {selectedCount > 0 && (
                    <div className="ocr-selection" role="status">
                      <span>{t('ocrSelectionCount', { count: selectedCount })}</span>
                      <button type="button" className="btn primary" onClick={copySelection}>
                        {t('ocrCopySelection')}
                      </button>
                      <button type="button" className="about-link" onClick={() => setSelection(EMPTY_SELECTION)}>
                        {t('clearSelection')}
                      </button>
                    </div>
                  )}
                  {result && lines.length === 0 && !runningHere && (
                    <div className="ocr-empty">
                      <p>{t('ocrEmpty')}</p>
                      <button type="button" className="btn" onClick={runCurrent}>
                        {t('ocrRecognisePage')}
                      </button>
                    </div>
                  )}
                  {!result && !runningHere && !(status.kind === 'error' && status.page === page) && (
                    <div className="ocr-empty">
                      <p>{t('ocrNotYet')}</p>
                      <button type="button" className="btn primary" onClick={runCurrent}>
                        {t('ocrRecognisePage')}
                      </button>
                    </div>
                  )}
                  {lines.length > 0 && (
                    <ul ref={listRef} className="ocr-lines" aria-label={t('ocrLinesLabel')} onPointerLeave={() => hover?.from === 'list' && setHover(null)}>
                      {listLines.map(({ line, li }) => (
                        <li key={li}>
                          <button
                            type="button"
                            className={hover?.line === li ? 'ocr-line hover' : 'ocr-line'}
                            data-line={li}
                            title={t('ocrLineHint')}
                            onPointerEnter={() => setHover({ line: li, word: null, from: 'list' })}
                            onFocus={() => setHover({ line: li, word: null, from: 'list' })}
                            onBlur={() => setHover((h) => (h?.from === 'list' ? null : h))}
                            onClick={(e) => {
                              if (e.ctrlKey || e.metaKey || e.shiftKey) {
                                setSelection((sel) => selectWords(sel, lineWordIndices(starts, li), { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey }))
                              } else void copy(line.text)
                            }}
                          >
                            {markRanges(line.text, hitRanges.get(li))}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
            <p className="ocr-privacy">{t('ocrPrivacy')}</p>
          </aside>
        </div>
      </div>
      {toast && (
        <div key={toast.id} className={toast.error ? 'ocr-toast error' : 'ocr-toast'} role={toast.error ? 'alert' : 'status'}>
          {toast.text}
        </div>
      )}
    </dialog>
  )
}
