import { useCallback, useEffect, useRef, useState } from 'react'
import { useI18n, getI18n, errorText } from './i18n'
import { documentStore, useDocumentState, fileNameOf } from './state/documentStore'
import { Toolbar } from './components/Toolbar'
import { Icon } from './components/Icons'
import { PdfViewer, type PdfViewerHandle } from './viewer/PdfViewer'
import { ThumbnailPanel } from './viewer/ThumbnailPanel'
import { FindBar } from './viewer/FindBar'
import { SettingsDialog } from './components/SettingsDialog'
import { usePdfDocument } from './viewer/usePdfDocument'
import { findInDocument, type FindMatch } from './viewer/find'
import { clampScale, nextZoom } from './viewer/layout'

const APP_NAME = 'ANVECON PDF'
const UNSAVED_MARK = '•'

type Toast = { kind: 'info' | 'error'; text: string } | null

export default function App() {
  const { t } = useI18n()
  const docState = useDocumentState()
  const { doc, pageSizes, loading, error } = usePdfDocument(docState.bytes, docState.revision)

  const [scale, setScale] = useState(1)
  const [fitWidth, setFitWidth] = useState(true)
  const [rotation, setRotation] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [thumbsOpen, setThumbsOpen] = useState(true)
  const [dragOver, setDragOver] = useState(false)
  const [toast, setToast] = useState<Toast>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const [findOpen, setFindOpen] = useState(false)
  const [findFocus, setFindFocus] = useState(0)
  const [findQuery, setFindQuery] = useState('')
  const [findMatches, setFindMatches] = useState<FindMatch[]>([])
  const [findIndex, setFindIndex] = useState(0)
  const [findSearching, setFindSearching] = useState(false)

  const viewerRef = useRef<PdfViewerHandle>(null)
  const pageCount = doc?.numPages ?? 0

  // ---- Notifications -------------------------------------------------------
  const showToast = useCallback((kind: 'info' | 'error', text: string) => setToast({ kind, text }), [])
  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(null), toast.kind === 'error' ? 6000 : 2500)
    return () => window.clearTimeout(id)
  }, [toast])

  useEffect(() => {
    if (error === 'password') showToast('error', t('errorPassword'))
    else if (error === 'invalid') showToast('error', t('errorDetail', { message: t('errorOpen'), detail: t('errorInvalid') }))
    // Only when a new error appears, not on language change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error, showToast])

  // ---- Window title -----------------------------------------------------------
  useEffect(() => {
    document.title = docState.bytes
      ? `${docState.dirty ? UNSAVED_MARK + ' ' : ''}${docState.name || t('untitled')} — ${APP_NAME}`
      : APP_NAME
  }, [docState.bytes, docState.name, docState.dirty, t])

  // Reset view state when a different file is opened.
  useEffect(() => {
    setCurrentPage(1)
    setRotation(0)
    setFitWidth(true)
    setFindMatches([])
    setFindIndex(0)
  }, [docState.openId])

  // ---- File operations ----------------------------------------------------------
  const openFile = useCallback(async () => {
    try {
      const file = await window.api.openFileDialog(t('openDialogTitle'))
      if (file) documentStore.open(file.bytes, file.path)
    } catch (err) {
      showToast('error', t('errorDetail', { message: t('errorOpen'), detail: errorText(t, err) }))
    }
  }, [showToast, t])

  const saveAs = useCallback(async () => {
    const { bytes, name } = documentStore.getState()
    if (!bytes) return
    const res = await window.api.saveAsDialog(name || t('untitled'), bytes, t('saveAsDialogTitle'))
    if (res.ok && res.path) {
      documentStore.markSaved(res.path)
      showToast('info', t('saved', { name: fileNameOf(res.path) }))
    } else if (res.error) {
      showToast('error', t('errorDetail', { message: t('errorSave'), detail: errorText(t, res.error) }))
    }
  }, [showToast, t])

  const save = useCallback(async () => {
    const { bytes, path } = documentStore.getState()
    if (!bytes) return
    if (!path) return saveAs()
    const res = await window.api.saveFile(path, bytes)
    if (res.ok) {
      documentStore.markSaved(path)
      showToast('info', t('saved', { name: fileNameOf(path) }))
    } else {
      showToast('error', res.error ? t('errorDetail', { message: t('errorSave'), detail: errorText(t, res.error) }) : t('errorSave'))
    }
  }, [saveAs, showToast, t])

  // Files from argv (first launch) and from later "Open with" / second instance.
  useEffect(() => {
    let disposed = false
    // Read t() at event time so messages use the language active then.
    const openError = (detail: string, name?: string): void => {
      const tNow = getI18n().t
      const message = name ? tNow('errorOpenNamed', { name }) : tNow('errorOpen')
      showToast('error', tNow('errorDetail', { message, detail: errorText(tNow, detail) }))
    }
    window.api
      .getInitialFile()
      .then((file) => {
        if (file && !disposed) documentStore.open(file.bytes, file.path)
      })
      .catch((err) => {
        if (!disposed) openError(err instanceof Error ? err.message : String(err))
      })
    const off = window.api.onOpenFile(
      (file) => documentStore.open(file.bytes, file.path),
      (failure) => openError(failure.error, failure.name)
    )
    return () => {
      disposed = true
      off()
    }
  }, [showToast])

  // ---- Drag & drop -------------------------------------------------------------
  useEffect(() => {
    let depth = 0
    const hasFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes('Files')
    const onEnter = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth++
      setDragOver(true)
    }
    const onOver = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }
    const onLeave = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragOver(false)
    }
    const onDrop = async (e: DragEvent): Promise<void> => {
      e.preventDefault()
      depth = 0
      setDragOver(false)
      const file = Array.from(e.dataTransfer?.files ?? []).find((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf')
      if (!file) {
        if (e.dataTransfer?.files.length) showToast('error', t('errorDropNotPdf'))
        return
      }
      try {
        const path = window.api.getPathForFile(file)
        const bytes = path ? await window.api.readFile(path) : new Uint8Array(await file.arrayBuffer())
        documentStore.open(bytes, path || null, file.name)
      } catch (err) {
        showToast('error', t('errorDetail', { message: t('errorOpenNamed', { name: file.name }), detail: errorText(t, err) }))
      }
    }
    window.addEventListener('dragenter', onEnter)
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onEnter)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [showToast, t])

  // ---- View controls ---------------------------------------------------------------
  const zoom = useCallback((dir: 1 | -1) => {
    setFitWidth(false)
    setScale((s) => clampScale(nextZoom(s, dir)))
  }, [])
  const goToPage = useCallback(
    (n: number) => {
      const page = Math.min(Math.max(1, n), pageCount)
      if (page >= 1) viewerRef.current?.scrollToPage(page)
    },
    [pageCount]
  )
  const onFitScale = useCallback((s: number) => setScale(clampScale(s)), [])
  const openFind = useCallback(() => {
    setFindOpen(true)
    setFindFocus((x) => x + 1)
  }, [])

  // Ctrl + mouse wheel zoom
  useEffect(() => {
    const el = viewerRef.current?.element()
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey) return
      e.preventDefault()
      zoom(e.deltaY < 0 ? 1 : -1)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [doc, zoom])

  // ---- Keyboard shortcuts ------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl) {
        const k = e.key.toLowerCase()
        if (k === 'o') {
          e.preventDefault()
          void openFile()
        } else if (k === 's') {
          e.preventDefault()
          if (e.shiftKey) void saveAs()
          else void save()
        } else if (k === '+' || k === '=' || e.code === 'NumpadAdd') {
          e.preventDefault()
          if (doc) zoom(1)
        } else if (k === '-' || e.code === 'NumpadSubtract') {
          e.preventDefault()
          if (doc) zoom(-1)
        } else if (k === '0' || e.code === 'Numpad0') {
          e.preventDefault()
          if (doc) setFitWidth(true)
        } else if (k === 'f') {
          e.preventDefault()
          if (doc) openFind()
        }
        return
      }
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return
      if (!doc) return
      if (e.key === 'Escape' && findOpen) setFindOpen(false)
      else if (e.key === 'Home') {
        e.preventDefault()
        goToPage(1)
      } else if (e.key === 'End') {
        e.preventDefault()
        goToPage(pageCount)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [doc, findOpen, goToPage, openFile, openFind, pageCount, save, saveAs, zoom])

  // ---- Find ----------------------------------------------------------------------------
  useEffect(() => {
    if (!doc || !findOpen || !findQuery.trim()) {
      setFindMatches([])
      setFindIndex(0)
      return
    }
    let cancelled = false
    setFindSearching(true)
    const id = window.setTimeout(async () => {
      const matches = await findInDocument(doc, findQuery)
      if (cancelled) return
      setFindMatches(matches)
      // Start at the first match at or after the current page
      const start = matches.findIndex((m) => m.page >= currentPage)
      setFindIndex(start >= 0 ? start : 0)
      setFindSearching(false)
    }, 200)
    return () => {
      cancelled = true
      window.clearTimeout(id)
    }
    // currentPage intentionally not a dependency: only used for the starting point
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, findOpen, findQuery])

  const stepFind = (dir: 1 | -1): void => {
    if (findMatches.length === 0) return
    setFindIndex((i) => (i + dir + findMatches.length) % findMatches.length)
  }
  const currentMatch = findOpen && findMatches.length > 0 ? findMatches[findIndex] : null

  // ---- Render ---------------------------------------------------------------------------
  return (
    <div className="app">
      <Toolbar
        hasDocument={!!doc}
        canSave={!!docState.bytes}
        currentPage={currentPage}
        pageCount={pageCount}
        scale={scale}
        fitWidth={fitWidth}
        thumbnailsOpen={thumbsOpen}
        onOpen={openFile}
        onSave={save}
        onSaveAs={saveAs}
        onGoToPage={goToPage}
        onZoomIn={() => zoom(1)}
        onZoomOut={() => zoom(-1)}
        onFitWidth={() => setFitWidth(true)}
        onRotate={() => setRotation((r) => (r + 90) % 360)}
        onToggleThumbnails={() => setThumbsOpen((v) => !v)}
        onFind={openFind}
        onSettings={() => setSettingsOpen(true)}
      />

      <div className="workspace">
        {doc && thumbsOpen && (
          <aside className="sidebar" aria-label={t('thumbnails')}>
            <ThumbnailPanel doc={doc} pageSizes={pageSizes} rotation={rotation} currentPage={currentPage} onSelect={goToPage} />
          </aside>
        )}

        <main className="main">
          {findOpen && doc && (
            <FindBar
              query={findQuery}
              onQueryChange={setFindQuery}
              searching={findSearching}
              total={findMatches.length}
              current={findIndex}
              onNext={() => stepFind(1)}
              onPrev={() => stepFind(-1)}
              onClose={() => setFindOpen(false)}
              focusToken={findFocus}
            />
          )}

          {doc ? (
            <PdfViewer
              key={docState.openId}
              ref={viewerRef}
              doc={doc}
              pageSizes={pageSizes}
              scale={scale}
              rotation={rotation}
              fitWidth={fitWidth}
              onFitScale={onFitScale}
              onCurrentPageChange={setCurrentPage}
              findQuery={findOpen ? findQuery : ''}
              findMatch={currentMatch}
            />
          ) : (
            <div className="empty">
              {loading ? (
                <p className="empty-hint">{t('loading')}</p>
              ) : (
                <button className="empty-card" onClick={openFile}>
                  <Icon.file />
                  <span className="empty-title">{t('emptyTitle')}</span>
                  <span className="empty-hint">{t('emptyHint')}</span>
                </button>
              )}
            </div>
          )}
        </main>
      </div>

      {dragOver && (
        <div className="drop-overlay">
          <div className="drop-box">{t('dropHere')}</div>
        </div>
      )}
      {toast && (
        <div className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          {toast.text}
        </div>
      )}
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </div>
  )
}
