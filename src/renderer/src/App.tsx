import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
// The module itself, not the core index: the index also pulls in fontkit (~1 MB) for addText.
import { deletePages, extractPages, insertBlankPage, insertPagesFrom, movePages, rotatePages } from '@core/pdf-edit/pages'
import { cropPages, cropPagesByMargins } from '@core/pdf-edit/crop'
import { addImage } from '@core/pdf-edit/image'
import { getPageCount } from '@core/pdf-edit/info'
import { addAnnotation, addHighlight, deleteAnnotation, listAnnotations, updateAnnotation, type AnnotationGeometry, type AnnotationPatch, type AnnotationStyle } from '@core/pdf-edit/annotations'
import { useI18n, getI18n, errorText } from './i18n'
import { documentStore, useDocumentState, useDocumentTabs, fileNameOf, StaleEditError, type DocumentState } from './state/documentStore'
import { selectionStore, useSelection } from './state/selectionStore'
import { targetPages, type ClickModifiers } from './state/selection'
import { settingsStore, useSettings } from './state/settingsStore'
import { Toolbar } from './components/Toolbar'
import { UnsavedChangesDialog, type UnsavedChoice } from './components/UnsavedChangesDialog'
import { TabBar } from './components/TabBar'
import { Icon } from './components/Icons'
import { PdfViewer, type PdfViewerHandle, type ViewAnchor } from './viewer/PdfViewer'
import { ThumbnailPanel } from './viewer/ThumbnailPanel'
import { FindBar } from './viewer/FindBar'
import { SettingsDialog } from './components/SettingsDialog'
import { AboutDialog } from './components/AboutDialog'
import { UpdateBanner } from './components/UpdateBanner'
import { WhatsNewDialog } from './components/WhatsNewDialog'
import { shouldOfferUpdate, type UpdateInfo } from '../../shared/updates'
import { PrintDialog } from './print/PrintDialog'
import { ScanDialog, type ScanResultNote } from './scan/ScanDialog'
import { OcrDialog } from './ocr/OcrDialog'
import { insertIndex, scanFileName } from './scan/options'
import { scannedPagesToPdf } from './scan/scanDocument'
import type { ScannedPageData, ScanTarget } from '../../shared/scan'
import { usePdfDocument } from './viewer/usePdfDocument'
import { findInDocument, type FindMatch } from './viewer/find'
import { clampScale, DEFAULT_SCALE, nextZoom, type LayoutOptions, type PageLayoutMode } from './viewer/layout'
import type { PDFDocumentProxy } from './viewer/pdfjs'
import type { MenuItem } from './edit/MenuButton'
import { ContextMenu } from './edit/ContextMenu'
import { ConfirmDialog } from './edit/ConfirmDialog'
import { InsertPagesDialog, type InsertChoice } from './edit/InsertPagesDialog'
import { CropBar, CropLayer, type CropState } from './edit/CropTool'
import { ClickLayer, PlaceBar, PlaceLayer, type PlaceState } from './edit/PlaceTool'
import { StampPanel } from './edit/StampPanel'
import { defaultImageWidth, fileBytes, isImageFile, isPdfFile, loadImage, releaseImage } from './edit/imageUtils'
import { indicesAfterMove, insertionIndex, isNoopMove, stepMoveTarget } from './edit/pageMoves'
import { placeImageRect, rectToMargins, type PageView, type Point } from './edit/geometry'
import { DEFAULT_STAMP_WIDTH, type StampInfo } from '../../shared/stamps'
import { ANNOTATE_TOOLS, choosingEndsEditing, effectiveTool, initialToolState, isLetterKey, isSpaceTap, pageStep, shortcutKey, toolReducer, type AnnotateTool, type BaseTool, type EditingTool } from './viewer/panTool'
import { AnnotateBar, AnnotDrawLayer, AnnotSelectLayer, selectionTextRects, TOOL_ICON, TOOL_LABEL, type AnnotSelection } from './edit/AnnotateTool'
import {
  DEFAULT_MARKUP_STYLE,
  hitShapeFromInfo,
  hitShapeFromPdfjs,
  hitTest,
  markupOptions,
  mergeLineRects,
  TRANSLUCENT_FILL,
  type HitShape,
  type MarkupStyle,
  type PdfjsAnnotationData
} from './edit/annotate'
import type { Rect } from './edit/geometry'

const APP_NAME = 'Anvecon PDF'
const UNSAVED_MARK = '•'

/** A short message; `action` adds a button (e.g. "Recognise text (OCR)" after a scan). */
type Toast = { kind: 'info' | 'error'; text: string; action?: { label: string; run(): void } } | null

/** Hit tolerance for clicking an annotation, in screen pixels. */
const ANNOT_HIT_PX = 5

/** Page numbers (0-based in) as compact 1-based text: [0,1,2,4] → "1-3, 5". */
function pagesLabel(indices: readonly number[]): string {
  const sorted = [...new Set(indices)].sort((a, b) => a - b)
  const parts: string[] = []
  for (let i = 0; i < sorted.length; ) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++
    parts.push(j > i ? `${sorted[i]! + 1}-${sorted[j]! + 1}` : String(sorted[i]! + 1))
    i = j + 1
  }
  return parts.join(', ')
}

/** Reads a dropped file: through main when it has a path (large files), else from the File itself. */
async function droppedFileBytes(file: File): Promise<Uint8Array> {
  const path = window.api.getPathForFile(file)
  return path && isPdfFile(file) ? window.api.readFile(path) : fileBytes(file)
}

/** View of a document that is restored when its tab becomes active again. */
interface TabView {
  scale: number
  fitWidth: boolean
  rotation: number
  currentPage: number
}

/** Copies text to the clipboard (the async API first, then the classic fallback). */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  }
}

/** Is the event target a text field (where Ctrl+Z, Esc etc. belong to the field)? */
function isTextField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

export default function App() {
  const { t } = useI18n()
  const docState = useDocumentState()
  const tabsState = useDocumentTabs()
  // Only the active tab is parsed; inactive tabs keep just their bytes and history.
  const { doc, pageSizes, loading, error } = usePdfDocument(docState.bytes, docState.revision, docState.id)
  const selection = useSelection()
  const settings = useSettings()
  const layoutOptions = useMemo<LayoutOptions>(
    () => ({ mode: settings.pageLayout, coverAlone: settings.coverPage }),
    [settings.pageLayout, settings.coverPage]
  )

  const [scale, setScale] = useState(DEFAULT_SCALE)
  const [fitWidth, setFitWidth] = useState(false)
  const [rotation, setRotation] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [thumbsOpen, setThumbsOpen] = useState(true)
  const [dragOver, setDragOver] = useState(false)
  const [toast, setToast] = useState<Toast>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)
  const [scanOpen, setScanOpen] = useState(false)
  const [ocrOpen, setOcrOpen] = useState(false)
  // Update notification (installer build) and "What's new" after an update.
  const [appVersion, setAppVersion] = useState('')
  const [updatesSupported, setUpdatesSupported] = useState(true)
  const [update, setUpdate] = useState<UpdateInfo | null>(null)
  /** "Later": hidden until the next start or the next daily check finds a release. */
  const [updateLater, setUpdateLater] = useState(false)
  const [whatsNew, setWhatsNew] = useState<{ from: string | null; to: string } | null>(null)
  /** The open "unsaved changes" question (documents and how to answer); null when none is shown. */
  const [unsavedPrompt, setUnsavedPrompt] = useState<{ names: string[]; answer(choice: UnsavedChoice): void } | null>(null)
  /** Right click on a tab. */
  const [tabMenu, setTabMenu] = useState<{ id: string; x: number; y: number } | null>(null)

  // Editing tools and dialogs
  const [crop, setCrop] = useState<CropState | null>(null)
  /** Select or hand tool, and Space held (temporary hand); starts with the default from the settings. */
  const [tool, dispatchTool] = useReducer(toolReducer, settings.defaultTool, initialToolState)
  const [place, setPlace] = useState<PlaceState | null>(null)
  const [armed, setArmed] = useState<{ stamp: StampInfo; bytes: Uint8Array } | null>(null)
  /** Style of the markup tools (this session). */
  const [markupStyle, setMarkupStyle] = useState<MarkupStyle>(DEFAULT_MARKUP_STYLE)
  /** The annotation selected for moving, resizing, restyling or deleting. */
  const [annotSel, setAnnotSel] = useState<AnnotSelection | null>(null)
  const annotSelRef = useRef(annotSel)
  annotSelRef.current = annotSel
  /** Right click on selected text: menu position and the highlight rects captured then. */
  const [textMenu, setTextMenu] = useState<{ x: number; y: number; rects: Map<number, Rect[]> } | null>(null)
  const [toolBusy, setToolBusy] = useState(false)
  const [stampsOpen, setStampsOpen] = useState(false)
  const [stampRefresh, setStampRefresh] = useState(0)
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<number[] | null>(null)
  const [insertSource, setInsertSource] = useState<{ name: string; bytes: Uint8Array; pageCount: number } | null>(null)
  /** Page to show once the edited document has been re-parsed (the doc it was requested on is replaced). */
  const [pendingGoTo, setPendingGoTo] = useState<{ page: number; from: PDFDocumentProxy | null } | null>(null)
  const [dragZone, setDragZone] = useState<'main' | 'thumbs'>('main')

  const [findOpen, setFindOpen] = useState(false)
  const [findFocus, setFindFocus] = useState(0)
  const [findQuery, setFindQuery] = useState('')
  const [findMatches, setFindMatches] = useState<FindMatch[]>([])
  const [findIndex, setFindIndex] = useState(0)
  const [findSearching, setFindSearching] = useState(false)

  const viewerRef = useRef<PdfViewerHandle>(null)
  const pageCount = doc?.numPages ?? 0

  // ---- Per-tab view state ------------------------------------------------------------
  // Page, zoom / fit, view rotation and scroll position belong to each tab. When
  // another tab becomes active, the outgoing tab's view is saved and the incoming
  // one restored before paint. The incoming tab's document is still being parsed
  // then (usePdfDocument reports no document for a new owner), so the viewer is
  // never drawn with the wrong view. Layout mode (1/2/4-up) and the thumbnail panel
  // stay global (settings / UI).
  const viewStates = useRef(new Map<string, TabView>())
  /** Latest scroll position the viewer reported, per document. */
  const anchors = useRef(new Map<string, ViewAnchor>())
  /** The document whose view the view state holds; differs from docState.id only until the layout effect below ran. */
  const [viewFor, setViewFor] = useState<string | null>(docState.id)
  const [initialAnchor, setInitialAnchor] = useState<ViewAnchor | null>(null)
  /** The active document was just opened (no saved view): tools start from the defaults. */
  const freshDocRef = useRef(true)
  const currentView: TabView = { scale, fitWidth, rotation, currentPage }
  const currentViewRef = useRef(currentView)
  currentViewRef.current = currentView
  useLayoutEffect(() => {
    if (viewFor === docState.id) return
    if (viewFor && documentStore.getDocument(viewFor)) viewStates.current.set(viewFor, currentViewRef.current)
    const saved = docState.id ? viewStates.current.get(docState.id) : undefined
    setScale(saved?.scale ?? DEFAULT_SCALE)
    setFitWidth(saved?.fitWidth ?? false)
    setRotation(saved?.rotation ?? 0)
    setCurrentPage(saved?.currentPage ?? 1)
    setInitialAnchor((docState.id && anchors.current.get(docState.id)) || null)
    freshDocRef.current = !saved
    setViewFor(docState.id)
  }, [docState.id, viewFor])
  const viewReady = viewFor === docState.id
  const activeDocId = docState.id
  const onViewAnchor = useCallback(
    (anchor: ViewAnchor) => {
      if (activeDocId) anchors.current.set(activeDocId, anchor)
    },
    [activeDocId]
  )
  // Closed tabs: forget their views.
  useEffect(() => {
    const open = new Set(tabsState.tabs.map((tab) => tab.id))
    for (const id of viewStates.current.keys()) if (!open.has(id)) viewStates.current.delete(id)
    for (const id of anchors.current.keys()) if (!open.has(id)) anchors.current.delete(id)
  }, [tabsState.tabs])

  // ---- Notifications -------------------------------------------------------
  const showToast = useCallback((kind: 'info' | 'error', text: string, action?: { label: string; run(): void }) => setToast(action ? { kind, text, action } : { kind, text }), [])
  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(null), toast.action ? 12000 : toast.kind === 'error' ? 6000 : 2500)
    return () => window.clearTimeout(id)
  }, [toast])

  useEffect(() => {
    if (error === 'password') showToast('error', t('errorPassword'))
    else if (error === 'invalid') showToast('error', t('errorDetail', { message: t('errorOpen'), detail: t('errorInvalid') }))
    // A file that cannot be shown at all gets no tab (unless it has changes to keep).
    const failed = documentStore.getState()
    if (error && failed.id && !failed.canUndo && !failed.dirty) documentStore.closeDocument(failed.id)
    // Only when a new error appears, not on language change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error, showToast])

  // ---- Window title -----------------------------------------------------------
  useEffect(() => {
    document.title = docState.bytes
      ? `${docState.dirty ? UNSAVED_MARK + ' ' : ''}${docState.name || t('untitled')} — ${APP_NAME}`
      : APP_NAME
  }, [docState.bytes, docState.name, docState.dirty, t])

  // Another tab (or none): find results belong to the previous document.
  useEffect(() => {
    setFindMatches([])
    setFindIndex(0)
  }, [docState.openId])

  // ---- File operations ----------------------------------------------------------
  /** Saves document `id` (default: the active one) under a new name; resolves true when written. */
  const saveAs = useCallback(async (id: string | null = documentStore.getState().id): Promise<boolean> => {
    const target = documentStore.getDocument(id)
    if (!target?.bytes) return false
    const { bytes, name, path } = target
    const res = await window.api.saveAsDialog(name || t('untitled'), bytes, t('saveAsDialogTitle'), path)
    if (res.ok && res.path) {
      documentStore.markSaved(res.path, bytes, target.id)
      showToast('info', t('saved', { name: fileNameOf(res.path) }))
      return true
    }
    if (res.error) showToast('error', t('errorDetail', { message: t('errorSave'), detail: errorText(t, res.error) }))
    return false
  }, [showToast, t])

  /** Saves document `id` (default: the active one) to its path (or asks for one); resolves true when written. */
  const save = useCallback(async (id: string | null = documentStore.getState().id): Promise<boolean> => {
    const target = documentStore.getDocument(id)
    if (!target?.bytes) return false
    const { bytes, path } = target
    if (!path) return saveAs(target.id)
    const res = await window.api.saveFile(path, bytes)
    if (res.ok) {
      documentStore.markSaved(path, bytes, target.id)
      showToast('info', t('saved', { name: fileNameOf(path) }))
      return true
    }
    showToast('error', res.error ? t('errorDetail', { message: t('errorSave'), detail: errorText(t, res.error) }) : t('errorSave'))
    return false
  }, [saveAs, showToast, t])

  /**
   * Resolves true when documents `ids` may be closed: none has unsaved changes,
   * or the user chose "Save" (and every save succeeded) or "Don't save". A
   * single dirty document is asked about by name, with its tab activated; several
   * are asked about once, listed (Save all / Don't save / Cancel). "Save all"
   * activates and saves each in turn and stops at the first one not saved
   * (Save As cancelled or failed). While a question is open, another close
   * request is refused instead of stacking a second question.
   */
  const pendingConfirm = useRef<Promise<boolean> | null>(null)
  const confirmClose = useCallback(
    (ids: readonly string[]): Promise<boolean> => {
      const dirty = ids.map((id) => documentStore.getDocument(id)).filter((d): d is DocumentState => !!d?.dirty)
      if (dirty.length === 0) return Promise.resolve(true)
      if (pendingConfirm.current) return Promise.resolve(false)
      const run = async (): Promise<boolean> => {
        if (dirty.length === 1) documentStore.activate(dirty[0]!.id!)
        const choice = await new Promise<UnsavedChoice>((resolve) =>
          setUnsavedPrompt({
            names: dirty.map((d) => d.name || t('untitled')),
            answer: (answer) => {
              setUnsavedPrompt(null)
              resolve(answer)
            }
          })
        )
        if (choice !== 'save') return choice === 'discard'
        for (const d of dirty) {
          if (!documentStore.getDocument(d.id)) continue
          documentStore.activate(d.id!)
          if (!(await save(d.id))) return false
        }
        return true
      }
      const result = run().finally(() => {
        pendingConfirm.current = null
      })
      pendingConfirm.current = result
      return result
    },
    [save, t]
  )
  // Event subscriptions below read the latest version through this ref.
  const confirmRef = useRef(confirmClose)
  confirmRef.current = confirmClose

  /** Closes tabs after resolving their unsaved changes; closing the last tab leaves the start screen. */
  const closeTabs = useCallback(
    async (ids: readonly string[]): Promise<void> => {
      if (ids.length === 0 || !(await confirmClose(ids))) return
      for (const id of ids) documentStore.closeDocument(id)
    },
    [confirmClose]
  )
  /** Closes tab `id` (default: the active one). */
  const closeTab = useCallback(
    (id: string | null = documentStore.getState().id) => {
      if (id) void closeTabs([id])
    },
    [closeTabs]
  )

  /** Opens a file in a new tab, or switches to its tab when it is already open. */
  const openDocument = useCallback((bytes: Uint8Array, path: string | null, name?: string): void => {
    documentStore.open(bytes, path, name)
  }, [])

  const openFile = useCallback(async () => {
    try {
      const file = await window.api.openFileDialog(t('openDialogTitle'), documentStore.getState().path)
      if (file) documentStore.open(file.bytes, file.path)
    } catch (err) {
      showToast('error', t('errorDetail', { message: t('errorOpen'), detail: errorText(t, err) }))
    }
  }, [showToast, t])

  // Closing the window: the main process asks us while any tab is dirty.
  useEffect(() => {
    window.api.setDocumentDirty(tabsState.dirtyCount > 0)
  }, [tabsState.dirtyCount])
  // Paths of the open tabs: "Show in folder" is allowed for these only.
  const openPaths = tabsState.tabs
    .map((tab) => tab.path)
    .filter((p): p is string => !!p)
    .join('\n')
  useEffect(() => {
    window.api.setOpenDocuments(openPaths ? openPaths.split('\n') : [])
  }, [openPaths])
  useEffect(
    () =>
      window.api.onCloseRequest(() => {
        void confirmRef.current(documentStore.getTabs().tabs.map((tab) => tab.id)).then((ok) => {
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
      (file) => openDocument(file.bytes, file.path),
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
      const zone = (e.target as Element | null)?.closest?.('.thumb-panel') ? 'thumbs' : 'main'
      setDragZone((z) => (z === zone ? z : zone))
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
      // Dropped on the thumbnails: the panel inserts the pages at the drop position.
      if ((e.target as Element | null)?.closest?.('.thumb-panel')) return
      const files = Array.from(e.dataTransfer?.files ?? [])
      const pdfs = files.filter(isPdfFile)
      const image = files.find(isImageFile)
      if (pdfs.length === 0 && image && documentStore.getState().bytes) {
        dropImageRef.current(image, e.clientX, e.clientY)
        return
      }
      if (pdfs.length === 0) {
        if (e.dataTransfer?.files.length) showToast('error', t('errorDropNotPdf'))
        return
      }
      // Each dropped PDF opens in its own tab, in drop order; the last one stays active.
      for (const file of pdfs) {
        try {
          const path = window.api.getPathForFile(file)
          // With a path, main reads it and remembers its folder for the next Open dialog.
          if (path) {
            const opened = await window.api.openPath(path)
            openDocument(opened.bytes, opened.path)
          } else openDocument(await fileBytes(file), null, file.name)
        } catch (err) {
          showToast('error', t('errorDetail', { message: t('errorOpenNamed', { name: file.name }), detail: errorText(t, err) }))
        }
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

  // ---- Page operations -------------------------------------------------------------
  const editError = useCallback(
    (err: unknown) => {
      if (err instanceof StaleEditError) return
      console.error('Düzenleme uygulanamadı', err)
      showToast('error', t('errorDetail', { message: t('errorEdit'), detail: errorText(t, err) }))
    },
    [showToast, t]
  )

  /**
   * Applies one edit (one undo step). Afterwards selects `select` and shows
   * page `goTo` (1-based) once the new document is on screen.
   */
  const runEdit = useCallback(
    async (operation: (bytes: Uint8Array) => Promise<Uint8Array>, after: { select?: number[] | null; goTo?: number } = {}): Promise<boolean> => {
      const editedId = documentStore.getState().id
      try {
        await documentStore.edit(operation)
      } catch (err) {
        editError(err)
        return false
      }
      // The edit landed on its own document; if another tab is shown now, leave that tab's view alone.
      if (documentStore.getState().id !== editedId) return true
      if (after.select === null) selectionStore.clear()
      else if (after.select) selectionStore.select(after.select)
      if (after.goTo) setPendingGoTo({ page: after.goTo, from: doc })
      return true
    },
    [doc, editError]
  )

  useEffect(() => {
    if (!pendingGoTo || !doc || doc === pendingGoTo.from) return
    viewerRef.current?.scrollToPage(Math.min(Math.max(1, pendingGoTo.page), doc.numPages))
    setPendingGoTo(null)
  }, [doc, pendingGoTo])

  const currentTargets = useCallback(() => targetPages(selectionStore.getState(), currentPage - 1), [currentPage])

  const doDelete = useCallback(
    (indices: number[]) => {
      const first = Math.min(...indices)
      void runEdit((bytes) => deletePages(bytes, indices), { select: null, goTo: first + 1 }).then((ok) => {
        if (ok) showToast('info', t('pagesDeleted', { count: indices.length }))
      })
    },
    [runEdit, showToast, t]
  )
  /** Deletes the target pages; asks first when more than one page goes. */
  const deleteTargets = useCallback(() => {
    if (!doc) return
    const indices = currentTargets()
    if (indices.length >= doc.numPages) {
      showToast('error', t('errorDeleteAll'))
      return
    }
    if (indices.length > 1) setConfirmDelete(indices)
    else doDelete(indices)
  }, [doc, currentTargets, doDelete, showToast, t])

  const insertBlank = useCallback(
    (position: 'before' | 'after') => {
      if (!doc) return
      const at = insertionIndex(position, currentTargets())
      void runEdit((bytes) => insertBlankPage(bytes, at), { select: [at], goTo: at + 1 })
    },
    [doc, currentTargets, runEdit]
  )

  const duplicateTargets = useCallback(() => {
    if (!doc) return
    const indices = currentTargets()
    const at = Math.max(...indices) + 1
    const inserted = indices.map((_, k) => at + k)
    void runEdit((bytes) => insertPagesFrom(bytes, bytes, indices, at), { select: inserted, goTo: at + 1 })
  }, [doc, currentTargets, runEdit])

  /** Inserts pages of another PDF at `at` (0..pageCount). */
  const insertPdf = useCallback(
    async (sources: { bytes: Uint8Array; pages: number[] | 'all' }[], at: number): Promise<void> => {
      let counts: number[]
      try {
        counts = await Promise.all(sources.map(async (s) => (s.pages === 'all' ? getPageCount(s.bytes) : s.pages.length)))
      } catch (err) {
        showToast('error', t('errorDetail', { message: t('errorOpen'), detail: t('errorInvalid') }))
        console.error('Eklenecek PDF okunamadı', err)
        return
      }
      const total = counts.reduce((a, b) => a + b, 0)
      const ok = await runEdit(
        async (bytes) => {
          let out = bytes
          let pos = at
          for (const [k, s] of sources.entries()) {
            out = await insertPagesFrom(out, s.bytes, s.pages, pos)
            pos += counts[k]!
          }
          return out
        },
        { select: Array.from({ length: total }, (_, k) => at + k), goTo: at + 1 }
      )
      if (ok) showToast('info', t('pagesInserted', { count: total }))
    },
    [runEdit, showToast, t]
  )

  const insertFromFile = useCallback(async () => {
    if (!doc) return
    try {
      const file = await window.api.openFileDialog(t('insertDialogTitle'), documentStore.getState().path)
      if (!file) return
      const pageCount = await getPageCount(file.bytes)
      setInsertSource({ name: fileNameOf(file.path), bytes: file.bytes, pageCount })
    } catch (err) {
      showToast('error', t('errorDetail', { message: t('errorOpen'), detail: errorText(t, err) }))
    }
  }, [doc, showToast, t])

  const onInsertChosen = useCallback(
    (choice: InsertChoice) => {
      const source = insertSource
      setInsertSource(null)
      if (!source) return
      void insertPdf([{ bytes: source.bytes, pages: choice.pages }], insertionIndex(choice.position, currentTargets()))
    },
    [insertSource, insertPdf, currentTargets]
  )

  const onThumbDropFiles = useCallback(
    async (files: File[], at: number) => {
      const pdfs = files.filter(isPdfFile)
      if (pdfs.length === 0) {
        showToast('error', t('errorDropNotPdf'))
        return
      }
      try {
        const sources = await Promise.all(pdfs.map(async (f) => ({ bytes: await droppedFileBytes(f), pages: 'all' as const })))
        await insertPdf(sources, at)
      } catch (err) {
        showToast('error', t('errorDetail', { message: t('errorOpen'), detail: errorText(t, err) }))
      }
    },
    [insertPdf, showToast, t]
  )

  const extractTargets = useCallback(async () => {
    const { bytes, name, path } = documentStore.getState()
    if (!bytes) return
    const indices = currentTargets().sort((a, b) => a - b)
    try {
      const out = await extractPages(bytes, indices)
      const stem = (name || t('untitled')).replace(/\.pdf$/i, '')
      const res = await window.api.saveAsDialog(t('extractFileName', { name: stem, pages: pagesLabel(indices) }) + '.pdf', out, t('extractDialogTitle'), path)
      if (res.ok && res.path) showToast('info', t('pagesExtracted', { count: indices.length, name: fileNameOf(res.path) }))
      else if (res.error) showToast('error', t('errorDetail', { message: t('errorSave'), detail: errorText(t, res.error) }))
    } catch (err) {
      editError(err)
    }
  }, [currentTargets, editError, showToast, t])

  const movePagesTo = useCallback(
    (pages: number[], to: number) => {
      if (!doc || isNoopMove(doc.numPages, pages, to)) return
      const after = indicesAfterMove(doc.numPages, pages, to)
      void runEdit((bytes) => movePages(bytes, pages, to), { select: after, goTo: after[0]! + 1 })
    },
    [doc, runEdit]
  )
  const moveStep = useCallback(
    (direction: -1 | 1) => {
      if (!doc) return
      const pages = currentTargets()
      const to = stepMoveTarget(doc.numPages, pages, direction)
      if (to !== null) movePagesTo(pages, to)
    },
    [doc, currentTargets, movePagesTo]
  )

  // ---- Crop tool ------------------------------------------------------------------------
  const startCrop = useCallback(() => {
    if (!doc) return
    setPlace((p) => (releaseImage(p?.image), null))
    setArmed(null)
    dispatchTool({ type: 'endAnnotate' })
    setAnnotSel(null)
    setCrop({ page: currentPage - 1, rect: null, mode: 'rect', scope: selectionStore.getState().pages.length > 1 ? 'selection' : 'page' })
  }, [doc, currentPage])

  const applyCrop = useCallback(async () => {
    if (!crop?.rect || !doc) return
    const size = pageSizes[crop.page]
    if (!size) return
    const indices =
      crop.scope === 'page' ? [crop.page] : crop.scope === 'all' ? Array.from({ length: doc.numPages }, (_, i) => i) : currentTargets()
    const rect = crop.rect
    const margins = rectToMargins(rect, size)
    setToolBusy(true)
    const ok = await runEdit((bytes) => (crop.mode === 'margins' ? cropPagesByMargins(bytes, indices, margins) : cropPages(bytes, indices, rect)))
    setToolBusy(false)
    if (ok) {
      setCrop(null)
      showToast('info', t('pagesCropped', { count: indices.length }))
    }
  }, [crop, doc, pageSizes, currentTargets, runEdit, showToast, t])

  // ---- Image placement (paste, image files, stamps) ----------------------------------------
  /** Shows the placement overlay for an image on page `page`, centred on `center` (default: page centre). */
  const startPlace = useCallback(
    (bytes: Uint8Array, page: number, options: { center?: Point; width?: number; opacity?: number; stampId?: string | null } = {}) => {
      const size = pageSizes[page]
      if (!size) return
      let image
      try {
        image = loadImage(bytes)
      } catch (err) {
        showToast('error', t('errorDetail', { message: t('errorImage'), detail: errorText(t, err) }))
        return
      }
      const center = options.center ?? { x: size.width / 2, y: size.height / 2 }
      const width = options.width ?? defaultImageWidth(image.size, size)
      setCrop(null)
      dispatchTool({ type: 'endAnnotate' })
      setAnnotSel(null)
      setPlace((old) => {
        releaseImage(old?.image)
        return { page, rect: placeImageRect(image.size, center, width, size), image, opacity: options.opacity ?? 1, stampId: options.stampId ?? null }
      })
    },
    [pageSizes, showToast, t]
  )

  const cancelPlace = useCallback(() => {
    setPlace((p) => (releaseImage(p?.image), null))
  }, [])

  const commitPlace = useCallback(async () => {
    const p = place
    if (!p) return
    setToolBusy(true)
    const ok = await runEdit((bytes) => addImage(bytes, p.page, p.image.bytes, p.rect, p.opacity < 1 ? { opacity: p.opacity } : {}))
    setToolBusy(false)
    if (!ok) return
    releaseImage(p.image)
    setPlace(null)
    if (p.stampId) {
      window.api
        .updateStamp(p.stampId, { width: p.rect.width, opacity: p.opacity })
        .then(() => setStampRefresh((n) => n + 1))
        .catch((err: unknown) => console.error('Kaşe ayarı saklanamadı', err))
    }
  }, [place, runEdit])

  const pasteImage = useCallback(async () => {
    if (!doc) return
    try {
      const bytes = await window.api.readClipboardImage()
      if (!bytes) {
        showToast('error', t('pasteNoImage'))
        return
      }
      setArmed(null)
      startPlace(bytes, currentPage - 1)
    } catch (err) {
      showToast('error', t('errorDetail', { message: t('errorImage'), detail: errorText(t, err) }))
    }
  }, [doc, currentPage, startPlace, showToast, t])

  const imageFromFile = useCallback(async () => {
    if (!doc) return
    try {
      const picked = await window.api.openImageDialog(t('imageDialogTitle'))
      if (picked) {
        setArmed(null)
        startPlace(picked.bytes, currentPage - 1)
      }
    } catch (err) {
      showToast('error', t('errorDetail', { message: t('errorImage'), detail: errorText(t, err) }))
    }
  }, [doc, currentPage, startPlace, showToast, t])

  // Image files dropped on the main view go onto the page under the pointer.
  const dropImageRef = useRef<(file: File, x: number, y: number) => void>(() => undefined)
  dropImageRef.current = (file, x, y) => {
    const hit = viewerRef.current?.pageAt(x, y)
    fileBytes(file)
      .then((bytes) => startPlace(bytes, hit ? hit.index : currentPage - 1, hit ? { center: hit.point } : {}))
      .catch((err: unknown) => showToast('error', t('errorDetail', { message: t('errorImage'), detail: errorText(t, err) })))
  }

  const pickStamp = useCallback((stamp: StampInfo, bytes: Uint8Array) => {
    setCrop(null)
    dispatchTool({ type: 'endAnnotate' })
    setAnnotSel(null)
    setPlace((p) => (releaseImage(p?.image), null))
    setArmed((a) => (a?.stamp.id === stamp.id ? null : { stamp, bytes }))
  }, [])

  const placeArmedAt = useCallback(
    (page: number, at: Point) => {
      if (!armed) return
      const { stamp, bytes } = armed
      setArmed(null)
      startPlace(bytes, page, { center: at, width: stamp.width ?? DEFAULT_STAMP_WIDTH, opacity: stamp.opacity, stampId: stamp.id })
    },
    [armed, startPlace]
  )

  // Tools end when their page disappears (undo, delete) or another file is opened.
  useEffect(() => {
    const count = doc?.numPages ?? 0
    setCrop((c) => (c && c.page >= count ? null : c))
    setPlace((p) => (p && p.page >= count ? (releaseImage(p.image), null) : p))
  }, [doc])
  // Another tab: unfinished tool work (crop frame, image being placed, armed stamp,
  // selected annotation) ends. The chosen tool and markup style carry over, except
  // that a newly opened document starts with the default tool, as before tabs.
  useEffect(() => {
    setCrop(null)
    setPlace((p) => (releaseImage(p?.image), null))
    setArmed(null)
    setAnnotSel(null)
    setTextMenu(null)
    setContextMenu(null)
    setPendingGoTo(null)
    if (freshDocRef.current) dispatchTool({ type: 'reset', tool: settingsStore.getState().defaultTool })
  }, [docState.openId])

  // ---- Select / hand tool (see viewer/panTool.ts) ----------------------------------------
  const editing: EditingTool | null = crop ? 'crop' : place ? 'place' : armed ? 'pick' : null
  const handTool = effectiveTool(tool, editing) === 'hand'
  /** The hand button is pressed while the hand is the chosen tool, unless crop or stamp picking overrides it. */
  const handActive = tool.base === 'hand' && !choosingEndsEditing(editing)
  const chooseTool = useCallback(
    (next: BaseTool) => {
      if (choosingEndsEditing(editing)) {
        setCrop(null)
        setArmed(null)
      }
      setAnnotSel(null)
      dispatchTool({ type: 'choose', tool: next })
    },
    [editing]
  )

  // ---- Markup annotations (see edit/AnnotateTool.tsx, core/pdf-edit/annotations.ts) -------
  /** Highlight rects (visual points) per page of the current text selection in the viewer. */
  const selectionHighlights = useCallback((): Map<number, Rect[]> | null => {
    const sel = window.getSelection()
    const viewer = viewerRef.current
    const root = viewer?.element()
    if (!sel || sel.isCollapsed || !viewer || !root || !sel.anchorNode || !root.contains(sel.anchorNode)) return null
    const byPage = new Map<number, Rect[]>()
    for (const r of selectionTextRects(sel)) {
      const hit = viewer.clientRectToPage(r)
      if (!hit) continue
      const list = byPage.get(hit.index) ?? []
      list.push(hit.rect)
      byPage.set(hit.index, list)
    }
    for (const [page, rects] of byPage) {
      const merged = mergeLineRects(rects)
      if (merged.length > 0) byPage.set(page, merged)
      else byPage.delete(page)
    }
    return byPage.size > 0 ? byPage : null
  }, [])

  /** Adds text highlights (one undo step for all pages). */
  const addHighlights = useCallback(
    (byPage: Map<number, Rect[]>) => {
      const opts = markupOptions('highlight', markupStyle)
      void runEdit(async (bytes) => {
        let out = bytes
        for (const [page, rects] of byPage) out = await addHighlight(out, page, rects, opts)
        return out
      })
    },
    [markupStyle, runEdit]
  )

  /** Highlights the selected text, if any; true when something was highlighted. */
  const highlightSelection = useCallback((): boolean => {
    const byPage = selectionHighlights()
    if (!byPage) return false
    addHighlights(byPage)
    window.getSelection()?.removeAllRanges()
    return true
  }, [selectionHighlights, addHighlights])
  const highlightSelectionRef = useRef(highlightSelection)
  highlightSelectionRef.current = highlightSelection

  const chooseAnnotate = useCallback(
    (next: AnnotateTool) => {
      if (choosingEndsEditing(editing)) {
        setCrop(null)
        setArmed(null)
      }
      setAnnotSel(null)
      dispatchTool({ type: 'annotate', tool: next })
      // Picking the highlighter with text selected highlights it at once.
      if (next === 'highlight') highlightSelection()
    },
    [editing, highlightSelection]
  )
  const endAnnotate = useCallback(() => dispatchTool({ type: 'endAnnotate' }), [])

  /** A shape drawn with a markup tool. */
  const addMarkup = useCallback(
    (page: number, geometry: AnnotationGeometry) => {
      const opts = markupOptions(geometry.kind, markupStyle)
      void runEdit((bytes) => addAnnotation(bytes, page, geometry, opts))
    },
    [markupStyle, runEdit]
  )

  // Highlighter: text selected with it becomes a highlight when the button is released.
  useEffect(() => {
    if (tool.annotate !== 'highlight' || editing) return
    const onUp = (e: PointerEvent): void => {
      if (e.button !== 0) return
      window.setTimeout(() => highlightSelectionRef.current(), 0)
    }
    window.addEventListener('pointerup', onUp)
    return () => window.removeEventListener('pointerup', onUp)
  }, [tool.annotate, editing])

  // Select / hand tool with text selected in the viewer: a small Highlight button next to it.
  const [selChip, setSelChip] = useState<{ x: number; y: number } | null>(null)
  const chipAllowed = !!doc && !tool.annotate && !editing && !annotSel
  useEffect(() => {
    if (!chipAllowed) {
      setSelChip(null)
      return
    }
    let frame = 0
    const update = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const sel = window.getSelection()
        const root = viewerRef.current?.element()
        const inText = (n: Node | null | undefined): boolean => {
          const el = n instanceof Element ? n : n?.parentElement
          return !!el && !!root && root.contains(el) && !!el.closest('.textLayer')
        }
        if (!sel || sel.isCollapsed || !root || !inText(sel.anchorNode) || !inText(sel.focusNode)) {
          setSelChip(null)
          return
        }
        const rects = selectionTextRects(sel).filter((r) => r.width > 0 && r.height > 0)
        const last = rects[rects.length - 1]
        const box = root.getBoundingClientRect()
        if (!last || last.bottom < box.top || last.top > box.bottom) {
          setSelChip(null)
          return
        }
        setSelChip({ x: Math.min(Math.max(last.right, box.left + 8), box.right - 8), y: Math.min(last.bottom + 6, box.bottom - 36) })
      })
    }
    update()
    document.addEventListener('selectionchange', update)
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', update)
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [chipAllowed, scale, rotation])

  /** The annotation under a click: a cheap pdf.js pre-check, then the exact shapes from the core. */
  const hitAnnotation = useCallback(
    async (index: number, point: Point): Promise<AnnotSelection | null> => {
      if (!doc) return null
      const page = await doc.getPage(index + 1)
      const vp = page.getViewport({ scale: 1 })
      const toVisual = (x: number, y: number): Point => {
        const [vx, vy] = vp.convertToViewportPoint(x, y) as [number, number]
        return { x: vx, y: vy }
      }
      const tolerance = ANNOT_HIT_PX / Math.max(scale, 0.05)
      const coarse = ((await page.getAnnotations()) as PdfjsAnnotationData[]).map((a) => hitShapeFromPdfjs(a, toVisual)).filter((x): x is HitShape => !!x)
      if (!hitTest(coarse, point, tolerance * 2)) return null
      const bytes = documentStore.getState().bytes
      if (!bytes) return null
      const infos = await listAnnotations(bytes, index)
      const best = hitTest(infos.map(hitShapeFromInfo), point, tolerance)
      const info = best ? infos.find((i) => (i.ref ?? i.id) === best.ref) : undefined
      return info ? { page: index, info } : null
    },
    [doc, scale]
  )

  /** A click on a page: selects the annotation under it, else the page. */
  const onViewerPageClick = useCallback(
    (index: number, modifiers: ClickModifiers, point?: Point) => {
      if (!point || modifiers.toggle || modifiers.range) {
        selectionStore.click(index, modifiers)
        return
      }
      hitAnnotation(index, point)
        .catch((err: unknown) => {
          console.error('İşaret bulunamadı', err)
          return null
        })
        .then((hit) => {
          if (hit) setAnnotSel(hit)
          else selectionStore.click(index, modifiers)
        })
    },
    [hitAnnotation]
  )

  /** A press beside the selected annotation: deselect it, and select the one under the press if there is one. */
  const reselectAnnot = useCallback(
    (index: number, point: Point) => {
      setAnnotSel(null)
      hitAnnotation(index, point)
        .then((hit) => {
          if (hit) setAnnotSel(hit)
        })
        .catch((err: unknown) => console.error('İşaret bulunamadı', err))
    },
    [hitAnnotation]
  )

  const commitAnnot = useCallback(
    (patch: AnnotationPatch) => {
      const sel = annotSelRef.current
      if (!sel) return
      void runEdit((bytes) => updateAnnotation(bytes, sel.page, sel.info.id, patch))
    },
    [runEdit]
  )
  const deleteSelectedAnnot = useCallback(() => {
    const sel = annotSelRef.current
    if (!sel) return
    setAnnotSel(null)
    void runEdit((bytes) => deleteAnnotation(bytes, sel.page, sel.info.id))
  }, [runEdit])

  /** Style change from the bar: the tools take it, and so does the selected annotation. */
  const onMarkupStyle = useCallback(
    (patch: Partial<MarkupStyle>) => {
      setMarkupStyle((st) => ({ ...st, ...patch }))
      const sel = annotSelRef.current
      if (!sel?.info.kind) return
      const cur = sel.info.style
      const style: AnnotationStyle = {}
      if (patch.highlightColor !== undefined) style.color = patch.highlightColor
      if (patch.color !== undefined) {
        style.color = patch.color
        if (cur.fill) style.fill = patch.color
      }
      if (patch.width !== undefined) style.width = patch.width
      if (patch.fill !== undefined) {
        style.fill = patch.fill ? (patch.color ?? cur.color) : null
        style.fillOpacity = TRANSLUCENT_FILL
      }
      if (patch.arrowHead !== undefined) style.arrowHead = patch.arrowHead
      if (Object.keys(style).length > 0) commitAnnot({ style })
    },
    [commitAnnot]
  )

  // The selected annotation follows edits, undo and redo; it is dropped when it is gone.
  useEffect(() => {
    const bytes = docState.bytes
    const sel = annotSelRef.current
    if (!sel) return
    if (!bytes) {
      setAnnotSel(null)
      return
    }
    let cancelled = false
    listAnnotations(bytes, sel.page)
      .then((list) => list.find((i) => i.id === sel.info.id) ?? null)
      .catch(() => null)
      .then((info) => {
        if (cancelled) return
        setAnnotSel((cur) => (cur && cur.page === sel.page && cur.info.id === sel.info.id ? (info ? { page: sel.page, info } : null) : cur))
      })
    return () => {
      cancelled = true
    }
  }, [docState.bytes])
  // A changed default applies at once, too.
  const isFirstDefault = useRef(true)
  useEffect(() => {
    if (isFirstDefault.current) {
      isFirstDefault.current = false
      return
    }
    dispatchTool({ type: 'choose', tool: settings.defaultTool })
  }, [settings.defaultTool])

  // Space held: temporary hand. A short tap without a drag pages down (Shift: up), as the
  // browser's own Space did in the viewer; the browser's scrolling itself is prevented.
  const spaceRef = useRef<{ down: number; panned: boolean } | null>(null)
  const onPanPress = useCallback(() => {
    if (spaceRef.current) spaceRef.current.panned = true
  }, [])
  useEffect(() => {
    if (!doc) return
    const takesSpace = (e: KeyboardEvent): boolean => {
      if (e.ctrlKey || e.altKey || e.metaKey) return false
      if (document.querySelector('dialog[open]')) return false
      const el = e.target instanceof HTMLElement ? e.target : null
      if (!el) return true
      if (isTextField(el) || el.closest('[role="menu"], dialog')) return false
      // A keyboard-focused button keeps Space for itself; one focused by a mouse click does not.
      if (el !== document.body && !el.closest('.viewer-scroll') && el.matches(':focus-visible')) return false
      return true
    }
    const release = (): { down: number; panned: boolean } | null => {
      const held = spaceRef.current
      if (held) {
        spaceRef.current = null
        dispatchTool({ type: 'spaceUp' })
      }
      return held
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.code !== 'Space') return
      if (spaceRef.current) {
        e.preventDefault() // auto-repeat
        return
      }
      if (!takesSpace(e)) return
      e.preventDefault()
      spaceRef.current = { down: e.timeStamp, panned: false }
      dispatchTool({ type: 'spaceDown' })
    }
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.code !== 'Space' || !spaceRef.current) return
      e.preventDefault()
      const held = release()
      const el = viewerRef.current?.element()
      if (held && el && isSpaceTap(e.timeStamp - held.down, held.panned)) {
        el.scrollBy({ top: (e.shiftKey ? -1 : 1) * pageStep(el.clientHeight), behavior: 'smooth' })
      }
    }
    const onBlur = (): void => void release()
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', onBlur)
      release()
    }
  }, [doc])

  const renderOverlay = useMemo(() => {
    if (crop) return (index: number, view: PageView) => <CropLayer index={index} view={view} crop={crop} onChange={setCrop} />
    if (place) return (index: number, view: PageView) => <PlaceLayer index={index} view={view} place={place} onChange={setPlace} />
    if (armed) return (index: number, view: PageView) => <ClickLayer index={index} view={view} onPick={placeArmedAt} />
    const markup = tool.annotate
    if (markup) return (index: number, view: PageView) => <AnnotDrawLayer index={index} view={view} tool={markup} style={markupStyle} onDraw={addMarkup} />
    if (annotSel)
      return (index: number, view: PageView) => (
        <AnnotSelectLayer index={index} view={view} selection={annotSel} onCommit={commitAnnot} onDeselect={reselectAnnot} />
      )
    return null
  }, [crop, place, armed, placeArmedAt, tool.annotate, markupStyle, addMarkup, annotSel, commitAnnot, reselectAnnot])
  const textSelectable = !crop && !place && !armed && tool.annotate === 'highlight'

  // ---- Menus ------------------------------------------------------------------------------
  const pagesMenu = useMemo<MenuItem[]>(
    () => [
      { label: t('deletePages'), icon: Icon.trash, shortcut: t('shortcutDelete'), danger: true, onSelect: deleteTargets },
      { kind: 'separator' },
      { label: t('insertBlankBefore'), icon: Icon.pageBefore, onSelect: () => insertBlank('before') },
      { label: t('insertBlankAfter'), icon: Icon.pageAfter, onSelect: () => insertBlank('after') },
      { label: t('insertFromFile'), icon: Icon.fileInsert, onSelect: () => void insertFromFile() },
      { label: t('duplicatePages'), icon: Icon.duplicate, onSelect: duplicateTargets },
      { label: t('extractPages'), icon: Icon.extract, onSelect: () => void extractTargets() },
      { kind: 'separator' },
      { label: t('moveUp'), icon: Icon.moveUp, shortcut: t('shortcutMoveUp'), onSelect: () => moveStep(-1) },
      { label: t('moveDown'), icon: Icon.moveDown, shortcut: t('shortcutMoveDown'), onSelect: () => moveStep(1) }
    ],
    [t, deleteTargets, insertBlank, insertFromFile, duplicateTargets, extractTargets, moveStep]
  )
  const annotateMenu = useMemo<MenuItem[]>(
    () =>
      ANNOTATE_TOOLS.map((tl) => ({
        label: t(TOOL_LABEL[tl]),
        icon: TOOL_ICON[tl],
        checked: tool.annotate === tl,
        onSelect: () => (tool.annotate === tl ? endAnnotate() : chooseAnnotate(tl))
      })),
    [t, tool.annotate, endAnnotate, chooseAnnotate]
  )
  const textMenuItems = useMemo<MenuItem[]>(
    () => [
      {
        label: t('highlightSelection'),
        icon: Icon.highlight,
        onSelect: () => {
          if (!textMenu) return
          addHighlights(textMenu.rects)
          window.getSelection()?.removeAllRanges()
        }
      }
    ],
    [t, textMenu, addHighlights]
  )
  const onTextContextMenu = useCallback(
    (x: number, y: number) => {
      const rects = selectionHighlights()
      if (rects) setTextMenu({ x, y, rects })
    },
    [selectionHighlights]
  )
  const insertMenu = useMemo<MenuItem[]>(
    () => [
      { label: t('imageFromFile'), icon: Icon.image, onSelect: () => void imageFromFile() },
      { label: t('pasteImage'), icon: Icon.clipboard, shortcut: t('shortcutPaste'), onSelect: () => void pasteImage() },
      { kind: 'separator' },
      { label: t('stampsMenu'), icon: Icon.stamp, onSelect: () => setStampsOpen(true) }
    ],
    [t, imageFromFile, pasteImage]
  )
  const contextItems = useMemo<MenuItem[]>(
    () => [
      ...pagesMenu,
      { kind: 'separator' },
      { label: t('rotateLeft'), icon: Icon.rotateLeft, onSelect: () => rotateSelectedPages(-90) },
      { label: t('rotateRight'), icon: Icon.rotateRight, onSelect: () => rotateSelectedPages(90) },
      { label: t('cropTooltip'), icon: Icon.crop, onSelect: startCrop }
    ],
    [pagesMenu, t, rotateSelectedPages, startCrop]
  )

  /** Right click on a tab: close it / the others / all, copy its path, show it in Explorer. */
  const tabMenuItems = useMemo<MenuItem[]>(() => {
    const tab = tabMenu ? tabsState.tabs.find((x) => x.id === tabMenu.id) : undefined
    if (!tab) return []
    const all = tabsState.tabs.map((x) => x.id)
    const others = all.filter((id) => id !== tab.id)
    const path = tab.path
    return [
      {
        label: t('closeTab'),
        icon: Icon.close,
        ...(tab.id === tabsState.activeId ? { shortcut: t('shortcutCloseTab') } : {}),
        onSelect: () => closeTab(tab.id)
      },
      { label: t('closeOtherTabs'), disabled: others.length === 0, onSelect: () => void closeTabs(others) },
      { label: t('closeAllTabs'), onSelect: () => void closeTabs(all) },
      { kind: 'separator' },
      {
        label: t('copyPath'),
        icon: Icon.clipboard,
        disabled: !path,
        onSelect: () => {
          if (path) void copyText(path).then((ok) => ok && showToast('info', t('pathCopied')))
        }
      },
      {
        label: t('showInFolder'),
        icon: Icon.folder,
        disabled: !path,
        onSelect: () => {
          if (path) void window.api.showInFolder(path)
        }
      }
    ]
  }, [tabMenu, tabsState, t, closeTab, closeTabs, showToast])
  const closeTabMenu = useCallback(() => setTabMenu(null), [])

  /** Right click on a page or thumbnail: an unselected page becomes the selection first. */
  const openContextMenu = useCallback((index: number, x: number, y: number) => {
    if (!selectionStore.getState().pages.includes(index)) selectionStore.click(index)
    setContextMenu({ x, y })
  }, [])
  const closeContextMenu = useCallback(() => setContextMenu(null), [])

  /**
   * Puts scanned pages into a new unsaved document or into the open one (one
   * undo step). Resolves false when the user keeps the current document.
   */
  const placeScannedPages = useCallback(
    async (pages: ScannedPageData[], target: ScanTarget, note?: ScanResultNote): Promise<boolean> => {
      const pdf = await scannedPagesToPdf(pages)
      // Cleanup outcome (blank pages removed, cleanup failed…) follows the result.
      // The fresh scan is one click away from text recognition (ID cards and passports above all).
      const ocrAction = { label: t('ocrCommand'), run: () => setOcrOpen(true) }
      const report = (text: string): void => showToast(note?.important ? 'error' : 'info', note ? `${text} · ${note.text}` : text, ocrAction)
      if (target === 'new' || !documentStore.getState().bytes) {
        documentStore.openUnsaved(pdf, scanFileName())
        report(t('scanDone', { count: pages.length }))
        return true
      }
      const current = currentPage - 1
      await documentStore.edit(async (bytes) => {
        const at = insertIndex(target, await getPageCount(bytes), current) ?? 0
        return insertPagesFrom(bytes, pdf, 'all', at)
      })
      report(t('scanAdded', { count: pages.length }))
      return true
    },
    [currentPage, showToast, t]
  )

  /** Opens a PDF the scan dialog just saved to a folder (same path as opening a file). */
  const openSavedScan = useCallback(
    async (path: string): Promise<void> => {
      try {
        const opened = await window.api.openPath(path)
        openDocument(opened.bytes, opened.path)
        showToast('info', t('ocrScanOpened', { name: fileNameOf(opened.path) }), { label: t('ocrCommand'), run: () => setOcrOpen(true) })
      } catch (err) {
        showToast('error', t('errorDetail', { message: t('errorOpenNamed', { name: path }), detail: errorText(t, err) }))
      }
    },
    [openDocument, showToast, t]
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

  // F1 opens About, with or without a document (not over another modal dialog).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'F1' || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return
      e.preventDefault()
      if (e.repeat || document.querySelector('dialog[open]')) return
      setAboutOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ---- Keyboard shortcuts ------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (document.querySelector('dialog[open]')) return // modal dialogs handle their own keys
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl) {
        // Russian, Kazakh … layouts: the physical key (Ctrl+P on the "з" key still prints).
        const k = shortcutKey(e.key, e.code)
        // Tabs: Ctrl+Tab / Ctrl+Shift+Tab, Ctrl+PageDown / PageUp, Ctrl+1..9, Ctrl+W.
        if ((e.key === 'Tab' || e.key === 'PageDown' || e.key === 'PageUp') && !e.altKey) {
          e.preventDefault()
          documentStore.activateNext(e.key === 'PageUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1)
          return
        }
        if (!e.shiftKey && !e.altKey && /^Digit[1-9]$/.test(e.code)) {
          e.preventDefault()
          documentStore.activateNumber(Number(e.code.slice(5)))
          return
        }
        if ((k === 'w' || e.code === 'KeyW') && !e.shiftKey && !e.altKey) {
          e.preventDefault()
          closeTab()
          return
        }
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
        } else if ((k === 'e' || e.code === 'KeyE') && !e.shiftKey && !e.altKey) {
          e.preventDefault()
          if (doc) setOcrOpen(true)
        } else if (k === 'v' && !e.shiftKey && !e.altKey) {
          if (isTextField(e.target) || !doc) return
          e.preventDefault()
          void pasteImage()
        }
        return
      }
      if (isTextField(e.target)) return
      if (!doc) return
      if (!e.altKey && !e.shiftKey && !e.repeat && (isLetterKey(e.key, e.code, 'h') || isLetterKey(e.key, e.code, 'v'))) {
        e.preventDefault()
        chooseTool(isLetterKey(e.key, e.code, 'h') ? 'hand' : 'select')
        return
      }
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        moveStep(e.key === 'ArrowUp' ? -1 : 1)
        return
      }
      if (e.key === 'Enter' && (crop || place)) {
        e.preventDefault()
        if (toolBusy) return
        if (place) void commitPlace()
        else void applyCrop()
        return
      }
      if (e.key === 'Escape') {
        if (place) cancelPlace()
        else if (crop) setCrop(null)
        else if (armed) setArmed(null)
        else if (annotSel) setAnnotSel(null)
        else if (tool.annotate) endAnnotate()
        else if (findOpen) setFindOpen(false)
        else selectionStore.clear()
      } else if (e.key === 'Delete') {
        if (crop || place) return
        e.preventDefault()
        if (annotSel) deleteSelectedAnnot()
        else deleteTargets()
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
  }, [
    doc,
    closeTab,
    findOpen,
    goToPage,
    openFile,
    openFind,
    pageCount,
    save,
    saveAs,
    zoom,
    pasteImage,
    moveStep,
    crop,
    place,
    armed,
    toolBusy,
    commitPlace,
    applyCrop,
    cancelPlace,
    deleteTargets,
    chooseTool,
    annotSel,
    tool.annotate,
    endAnnotate,
    deleteSelectedAnnot
  ])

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

  useEffect(() => {
    let alive = true
    void Promise.all([window.api.getAppVersion(), window.api.getUpdateStatus()])
      .then(([version, status]) => {
        if (!alive) return
        setAppVersion(version)
        setUpdatesSupported(status.supported)
        if (status.available) setUpdate(status.available)
        if (status.whatsNew) setWhatsNew(status.whatsNew)
      })
      .catch((err: unknown) => console.debug('update status unavailable', err))
    const off = window.api.onUpdateAvailable((info) => {
      setUpdate(info)
      setUpdateLater(false)
    })
    return () => {
      alive = false
      off()
    }
  }, [])
  // Never while printing or scanning: the banner waits until those dialogs are closed.
  const showUpdate =
    !!update &&
    !!appVersion &&
    updatesSupported &&
    settings.checkForUpdates &&
    !updateLater &&
    !printOpen &&
    !scanOpen &&
    !ocrOpen &&
    shouldOfferUpdate(update.version, appVersion, settings.skippedVersion)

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
        onSave={() => void save()}
        onSaveAs={() => void saveAs()}
        onPrint={() => setPrintOpen(true)}
        onScan={() => setScanOpen(true)}
        onOcr={() => setOcrOpen(true)}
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
        pagesMenu={pagesMenu}
        insertMenu={insertMenu}
        annotateMenu={annotateMenu}
        annotateIcon={tool.annotate ? TOOL_ICON[tool.annotate] : Icon.markup}
        cropActive={!!crop}
        onToggleCrop={() => (crop ? setCrop(null) : startCrop())}
        handActive={handActive}
        onToggleHand={() => chooseTool(handActive ? 'select' : 'hand')}
        onFind={openFind}
        onSettings={() => setSettingsOpen(true)}
      />

      {showUpdate && update && (
        <UpdateBanner
          update={update}
          onLater={() => setUpdateLater(true)}
          onSkip={() => settingsStore.update({ skippedVersion: update.version })}
        />
      )}

      {tabsState.tabs.length > 0 && (
        <TabBar
          tabs={tabsState.tabs}
          activeId={tabsState.activeId}
          onActivate={documentStore.activate}
          onClose={closeTab}
          onMove={documentStore.moveTab}
          onContextMenu={(id, x, y) => setTabMenu({ id, x, y })}
          onOpen={() => void openFile()}
        />
      )}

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
              onMovePages={movePagesTo}
              onDropFiles={(files, at) => void onThumbDropFiles(files, at)}
              onPageContextMenu={openContextMenu}
            />
          </aside>
        )}

        <main className="main">
          {doc && crop && pageSizes[crop.page] && (
            <CropBar
              crop={crop}
              pageSize={pageSizes[crop.page]!}
              selectedCount={selection.pages.length}
              onChange={setCrop}
              onApply={() => void applyCrop()}
              onCancel={() => setCrop(null)}
              busy={toolBusy}
            />
          )}
          {doc && place && <PlaceBar place={place} onChange={setPlace} onCommit={() => void commitPlace()} onCancel={cancelPlace} busy={toolBusy} />}
          {doc && armed && !place && (
            <div className="tool-bar" role="status">
              <span className="tool-title">
                <Icon.stamp />
                {armed.stamp.name}
              </span>
              <span className="tool-hint">{t('stampClickHint')}</span>
              <button className="btn" onClick={() => setArmed(null)} title={t('cancelEsc')}>
                {t('cancel')}
              </button>
            </div>
          )}
          {doc && !crop && !place && !armed && (tool.annotate || annotSel) && (
            <AnnotateBar
              mode={tool.annotate ? { kind: 'tool', tool: tool.annotate } : { kind: 'selection', info: annotSel!.info }}
              style={markupStyle}
              onStyle={onMarkupStyle}
              onDelete={deleteSelectedAnnot}
              onDone={() => (tool.annotate ? endAnnotate() : setAnnotSel(null))}
            />
          )}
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

          {doc && viewReady ? (
            <PdfViewer
              key={docState.id ?? ''}
              ref={viewerRef}
              initialAnchor={initialAnchor}
              onViewAnchor={onViewAnchor}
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
              onPageClick={onViewerPageClick}
              onPageContextMenu={openContextMenu}
              onTextContextMenu={onTextContextMenu}
              textSelectable={textSelectable}
              renderOverlay={renderOverlay}
              handTool={handTool}
              onPanPress={onPanPress}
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
        {stampsOpen && (
          <StampPanel
            api={window.api}
            armedId={armed?.stamp.id ?? (place?.stampId || null)}
            onPick={pickStamp}
            onClose={() => {
              setStampsOpen(false)
              setArmed(null)
            }}
            onError={(text) => showToast('error', text)}
            refreshToken={stampRefresh}
          />
        )}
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

      {dragOver && dragZone === 'main' && (
        <div className="drop-overlay">
          <div className="drop-box">{t('dropHere')}</div>
        </div>
      )}
      {toast && (
        <div className={toast.action ? `toast ${toast.kind} with-action` : `toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          <span>{toast.text}</span>
          {toast.action && (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                const run = toast.action?.run
                setToast(null)
                run?.()
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
      {settingsOpen && (
        <SettingsDialog
          onClose={() => setSettingsOpen(false)}
          updatesSupported={updatesSupported}
          onAbout={() => {
            setSettingsOpen(false)
            setAboutOpen(true)
          }}
        />
      )}
      {aboutOpen && (
        <AboutDialog
          onClose={() => setAboutOpen(false)}
          onWhatsNew={() => {
            setAboutOpen(false)
            if (appVersion) setWhatsNew({ from: null, to: appVersion })
          }}
        />
      )}
      {whatsNew && <WhatsNewDialog from={whatsNew.from} to={whatsNew.to} onClose={() => setWhatsNew(null)} />}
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
      {ocrOpen && doc && docState.bytes && (
        <OcrDialog
          key={docState.id ?? ''}
          doc={doc}
          bytes={docState.bytes}
          initialPage={currentPage - 1}
          docName={docState.name || t('untitled')}
          docPath={docState.path}
          language={settings.ocrLanguage}
          onLanguageChange={(ocrLanguage) => settingsStore.update({ ocrLanguage })}
          onClose={() => setOcrOpen(false)}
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
          onOpenSaved={(path) => void openSavedScan(path)}
          onClose={() => setScanOpen(false)}
        />
      )}
      {selChip && chipAllowed && !textMenu && (
        <button
          className="selection-chip"
          style={{ left: selChip.x, top: selChip.y }}
          title={t('highlightSelection')}
          // Keep the text selection: no focus change on press.
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            highlightSelection()
            setSelChip(null)
          }}
        >
          <Icon.highlight />
          {t('annotateHighlight')}
        </button>
      )}
      {textMenu && doc && (
        <ContextMenu x={textMenu.x} y={textMenu.y} items={textMenuItems} label={t('annotateMenu')} onClose={() => setTextMenu(null)} />
      )}
      {contextMenu && doc && (
        <ContextMenu x={contextMenu.x} y={contextMenu.y} items={contextItems} label={t('pagesMenu')} onClose={closeContextMenu} />
      )}
      {confirmDelete && (
        <ConfirmDialog
          title={t('deleteConfirmTitle')}
          message={t('deleteConfirmMessage', { count: confirmDelete.length })}
          confirmLabel={t('delete')}
          danger
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            const indices = confirmDelete
            setConfirmDelete(null)
            doDelete(indices)
          }}
        />
      )}
      {insertSource && (
        <InsertPagesDialog
          fileName={insertSource.name}
          sourcePageCount={insertSource.pageCount}
          beforePage={Math.min(...currentTargets()) + 1}
          afterPage={Math.max(...currentTargets()) + 1}
          onInsert={onInsertChosen}
          onCancel={() => setInsertSource(null)}
        />
      )}
      {tabMenu && tabMenuItems.length > 0 && (
        <ContextMenu x={tabMenu.x} y={tabMenu.y} items={tabMenuItems} label={t('tabsLabel')} onClose={closeTabMenu} />
      )}
      {unsavedPrompt && <UnsavedChangesDialog names={unsavedPrompt.names} onChoose={unsavedPrompt.answer} />}
    </div>
  )
}
