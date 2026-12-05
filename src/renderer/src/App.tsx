import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
// The module itself, not the core index: the index also pulls in fontkit (~1 MB) for addText.
import { insertPagesFrom, rotatePages } from '@core/pdf-edit/pages'
import { getPageCount } from '@core/pdf-edit/info'
import { useI18n, getI18n, errorText } from './i18n'
import { documentStore, useDocumentState, fileNameOf, StaleEditError } from './state/documentStore'
import { selectionStore, useSelection } from './state/selectionStore'
import { targetPages, type ClickModifiers } from './state/selection'
import { settingsStore, useSettings } from './state/settingsStore'
import { Toolbar } from './components/Toolbar'
import { UnsavedChangesDialog, type UnsavedChoice } from './components/UnsavedChangesDialog'
import { Icon } from './components/Icons'
import { PdfViewer, type PdfViewerHandle } from './viewer/PdfViewer'
import { ThumbnailPanel } from './viewer/ThumbnailPanel'
import { FindBar } from './viewer/FindBar'
import { SettingsDialog } from './components/SettingsDialog'
import { PrintDialog } from './print/PrintDialog'
import { ScanDialog } from './scan/ScanDialog'
import { insertIndex, scanFileName } from './scan/options'
import { scannedPagesToPdf } from './scan/scanDocument'
import type { ScannedPageData, ScanTarget } from '../../shared/scan'
import { usePdfDocument } from './viewer/usePdfDocument'
import { findInDocument, type FindMatch } from './viewer/find'
import { clampScale, nextZoom, type LayoutOptions, type PageLayoutMode } from './viewer/layout'

const APP_NAME = 'ANVECON PDF'
const UNSAVED_MARK = '•'

type Toast = { kind: 'info' | 'error'; text: string } | null

/** Is the event target a text field (where Ctrl+Z, Esc etc. belong to the field)? */
function isTextField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

export default function App() {
  const { t } = useI18n()
  const docState = useDocumentState()
  const { doc, pageSizes, loading, error } = usePdfDocument(docState.bytes, docState.revision)
  const selection = useSelection()
  const settings = useSettings()
  const layoutOptions = useMemo<LayoutOptions>(
    () => ({ mode: settings.pageLayout, coverAlone: settings.coverPage }),
    [settings.pageLayout, settings.coverPage]
  )

  const [scale, setScale] = useState(1)
  const [fitWidth, setFitWidth] = useState(true)
  const [rotation, setRotation] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [thumbsOpen, setThumbsOpen] = useState(true)
  const [dragOver, setDragOver] = useState(false)
  const [toast, setToast] = useState<Toast>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)
  const [scanOpen, setScanOpen] = useState(false)
  /** Resolves the open "unsaved changes" question; null when no question is shown. */
  const [unsavedPrompt, setUnsavedPrompt] = useState<{ answer(choice: UnsavedChoice): void } | null>(null)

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
  /** Saves under a new name; resolves true when written. */
  const saveAs = useCallback(async (): Promise<boolean> => {
    const { bytes, name } = documentStore.getState()
    if (!bytes) return false
    const res = await window.api.saveAsDialog(name || t('untitled'), bytes, t('saveAsDialogTitle'))
    if (res.ok && res.path) {
      documentStore.markSaved(res.path, bytes)
      showToast('info', t('saved', { name: fileNameOf(res.path) }))
      return true
    }
    if (res.error) showToast('error', t('errorDetail', { message: t('errorSave'), detail: errorText(t, res.error) }))
    return false
  }, [showToast, t])

  /** Saves to the current path (or asks for one); resolves true when written. */
  const save = useCallback(async (): Promise<boolean> => {
    const { bytes, path } = documentStore.getState()
    if (!bytes) return false
    if (!path) return saveAs()
    const res = await window.api.saveFile(path, bytes)
    if (res.ok) {
      documentStore.markSaved(path, bytes)
      showToast('info', t('saved', { name: fileNameOf(path) }))
      return true
    }
    showToast('error', res.error ? t('errorDetail', { message: t('errorSave'), detail: errorText(t, res.error) }) : t('errorSave'))
    return false
  }, [saveAs, showToast, t])

  /**
   * Resolves true when the current document may be replaced or closed: it has
   * no unsaved changes, or the user chose "Save" (and it saved) or "Don't save".
   * Concurrent callers (e.g. a close request while asking) share one question.
   */
  const pendingConfirm = useRef<Promise<boolean> | null>(null)
  const confirmDiscard = useCallback((): Promise<boolean> => {
    if (!documentStore.getState().dirty) return Promise.resolve(true)
    if (pendingConfirm.current) return pendingConfirm.current
    const ask = new Promise<UnsavedChoice>((resolve) =>
      setUnsavedPrompt({
        answer: (choice) => {
          setUnsavedPrompt(null)
          resolve(choice)
        }
      })
    )
    const result = ask
      .then((choice) => (choice === 'save' ? save() : choice === 'discard'))
      .finally(() => {
        pendingConfirm.current = null
      })
    pendingConfirm.current = result
    return result
  }, [save])
  // Event subscriptions below read the latest version through this ref.
  const confirmRef = useRef(confirmDiscard)
  confirmRef.current = confirmDiscard

  /** Opens a file after resolving unsaved changes of the current one. */
  const openDocument = useCallback(async (bytes: Uint8Array, path: string | null, name?: string): Promise<void> => {
    if (await confirmRef.current()) documentStore.open(bytes, path, name)
  }, [])

  const openFile = useCallback(async () => {
    if (!(await confirmDiscard())) return
    try {
      const file = await window.api.openFileDialog(t('openDialogTitle'))
      if (file) documentStore.open(file.bytes, file.path)
    } catch (err) {
      showToast('error', t('errorDetail', { message: t('errorOpen'), detail: errorText(t, err) }))
    }
  }, [confirmDiscard, showToast, t])

  // Closing the window: the main process asks us while the document is dirty.
  useEffect(() => {
    window.api.setDocumentDirty(docState.dirty)
  }, [docState.dirty])
  useEffect(
    () =>
      window.api.onCloseRequest(() => {
        void confirmRef.current().then((ok) => {
          if (ok) window.api.closeWindow()
        })
      }),
    []
  )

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
      (file) => void openDocument(file.bytes, file.path),
      (failure) => openError(failure.error, failure.name)
    )
    return () => {
      disposed = true
      off()
    }
  }, [openDocument, showToast])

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
        await openDocument(bytes, path || null, file.name)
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
  }, [openDocument, showToast, t])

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

  const setLayoutMode = useCallback((mode: PageLayoutMode) => {
    settingsStore.update({ pageLayout: mode })
    setFitWidth(true)
  }, [])
  const setCoverPage = useCallback((coverPage: boolean) => settingsStore.update({ coverPage }), [])

  // ---- Page selection and editing -----------------------------------------------------
  useEffect(() => {
    if (doc) selectionStore.clamp(doc.numPages)
  }, [doc])

  const onThumbClick = useCallback(
    (index: number, modifiers: ClickModifiers) => {
      selectionStore.click(index, modifiers)
      if (!modifiers.toggle && !modifiers.range) goToPage(index + 1)
    },
    [goToPage]
  )
  const selectAllPages = useCallback(() => selectionStore.selectAll(pageCount), [pageCount])

  /** Rotates the selected pages (or the current page) in the document itself. */
  const rotateSelectedPages = useCallback(
    (delta: 90 | -90) => {
      if (!doc) return
      const indices = targetPages(selectionStore.getState(), currentPage - 1)
      documentStore.edit((bytes) => rotatePages(bytes, indices, delta)).catch((err: unknown) => {
        if (err instanceof StaleEditError) return
        console.error('Döndürme uygulanamadı', err)
        showToast('error', t('errorDetail', { message: t('errorEdit'), detail: errorText(t, err) }))
      })
    },
    [doc, currentPage, showToast, t]
  )

  /**
   * Puts scanned pages into a new unsaved document or into the open one (one
   * undo step). Resolves false when the user keeps the current document.
   */
  const placeScannedPages = useCallback(
    async (pages: ScannedPageData[], target: ScanTarget): Promise<boolean> => {
      const pdf = await scannedPagesToPdf(pages)
      if (target === 'new' || !documentStore.getState().bytes) {
        if (!(await confirmRef.current())) return false
        documentStore.openUnsaved(pdf, scanFileName(t('scanDocumentName'), new Date()))
        showToast('info', t('scanDone', { count: pages.length }))
        return true
      }
      const current = currentPage - 1
      await documentStore.edit(async (bytes) => {
        const at = insertIndex(target, await getPageCount(bytes), current) ?? 0
        return insertPagesFrom(bytes, pdf, 'all', at)
      })
      showToast('info', t('scanAdded', { count: pages.length }))
      return true
    },
    [currentPage, showToast, t]
  )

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
      if (document.querySelector('dialog[open]')) return // modal dialogs handle their own keys
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl) {
        const k = e.key.toLowerCase()
        if ((k === 'z' || k === 'y') && !e.altKey) {
          if (isTextField(e.target)) return // native text undo in inputs
          e.preventDefault()
          if (k === 'y' || e.shiftKey) documentStore.redo()
          else documentStore.undo()
        } else if (k === 'o') {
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
        } else if (k === 'p') {
          e.preventDefault()
          if (doc) setPrintOpen(true)
        }
        return
      }
      if (isTextField(e.target)) return
      if (!doc) return
      if (e.key === 'Escape') {
        if (findOpen) setFindOpen(false)
        else selectionStore.clear()
      } else if (e.key === 'Home') {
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
        canUndo={docState.canUndo}
        canRedo={docState.canRedo}
        layoutMode={layoutOptions.mode}
        coverAlone={layoutOptions.coverAlone}
        viewRotation={rotation}
        onOpen={openFile}
        onSave={save}
        onSaveAs={saveAs}
        onPrint={() => setPrintOpen(true)}
        onScan={() => setScanOpen(true)}
        onGoToPage={goToPage}
        onZoomIn={() => zoom(1)}
        onZoomOut={() => zoom(-1)}
        onFitWidth={() => setFitWidth(true)}
        onUndo={documentStore.undo}
        onRedo={documentStore.redo}
        onRotatePages={rotateSelectedPages}
        onLayoutModeChange={setLayoutMode}
        onCoverChange={setCoverPage}
        onRotateView={() => setRotation((r) => (r + 90) % 360)}
        onToggleThumbnails={() => setThumbsOpen((v) => !v)}
        onFind={openFind}
        onSettings={() => setSettingsOpen(true)}
      />

      <div className="workspace">
        {doc && thumbsOpen && (
          <aside className="sidebar" aria-label={t('thumbnails')}>
            <ThumbnailPanel
              doc={doc}
              pageSizes={pageSizes}
              rotation={rotation}
              currentPage={currentPage}
              selection={selection}
              onPageClick={onThumbClick}
              onSelectAll={selectAllPages}
            />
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
              layoutOptions={layoutOptions}
              fitWidth={fitWidth}
              onFitScale={onFitScale}
              onCurrentPageChange={setCurrentPage}
              findQuery={findOpen ? findQuery : ''}
              findMatch={currentMatch}
              selection={selection}
              currentPage={currentPage}
              onPageClick={selectionStore.click}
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

      {doc && (
        <footer className="statusbar" role="status">
          {selection.pages.length > 0 && (
            <>
              <span className="status-selection">{t('selectionCount', { count: selection.pages.length })}</span>
              <button className="status-link" onClick={() => selectionStore.clear()}>
                {t('clearSelection')}
              </button>
            </>
          )}
          <span className="status-spacer" />
          <span>{t('pageCount', { count: pageCount })}</span>
        </footer>
      )}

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
      {printOpen && doc && docState.bytes && (
        <PrintDialog
          bytes={docState.bytes}
          pageCount={pageCount}
          currentPage={currentPage - 1}
          selectedPages={selection.pages}
          pdf={doc}
          api={window.api}
          initialSettings={settings.print}
          onPrinted={(print, printer) => {
            settingsStore.update({ print })
            showToast('info', t('printSent', { printer: printer.displayName }))
          }}
          onClose={() => setPrintOpen(false)}
        />
      )}
      {scanOpen && (
        <ScanDialog
          api={window.api}
          prefs={settings.scan}
          hasDocument={!!docState.bytes}
          currentPage={currentPage}
          onPrefsChange={(scan) => settingsStore.update({ scan })}
          onScanned={placeScannedPages}
          onClose={() => setScanOpen(false)}
        />
      )}
      {unsavedPrompt && <UnsavedChangesDialog name={docState.name || t('untitled')} onChoose={unsavedPrompt.answer} />}
    </div>
  )
}
