import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { useI18n } from '../i18n'
import { Icon } from './Icons'
import { ViewMenu } from './ViewMenu'
import { MenuButton, type MenuItem } from '../edit/MenuButton'
import type { PageLayoutMode } from '../viewer/layout'
import { ToolbarOverflow, useToolbarFit } from './ToolbarOverflow'
import { splitShortcut, type ToolbarModel } from './toolbarLayout'

type ItemId =
  | 'thumbs'
  | 'open'
  | 'save'
  | 'saveAs'
  | 'print'
  | 'scan'
  | 'undo'
  | 'redo'
  | 'pageNav'
  | 'zoomOut'
  | 'zoom'
  | 'zoomIn'
  | 'fitWidth'
  | 'hand'
  | 'view'
  | 'rotateLeft'
  | 'rotateRight'
  | 'pages'
  | 'insert'
  | 'annotate'
  | 'crop'
  | 'find'
  | 'ocr'
  | 'settings'

const LABELED: ReadonlySet<ItemId> = new Set(['open', 'save', 'saveAs', 'print', 'scan'])

/**
 * Toolbar items and their overflow priority. When the window is too narrow the
 * labels collapse first; then the steps below move items into the More menu,
 * first step first. Open, Save, Print, undo/redo and the page indicator are in
 * no step and always stay.
 */
const MODEL: ToolbarModel<ItemId> = {
  groups: [
    [['thumbs'], ['open', 'save', 'saveAs', 'print', 'scan'], ['undo', 'redo']],
    [['pageNav'], ['zoomOut', 'zoom', 'zoomIn', 'fitWidth', 'hand', 'view'], ['rotateLeft', 'rotateRight', 'pages', 'insert', 'annotate', 'crop']],
    [['ocr', 'find', 'settings']]
  ],
  steps: [['zoom'], ['saveAs'], ['scan'], ['settings'], ['ocr'], ['fitWidth'], ['hand'], ['crop'], ['rotateLeft', 'rotateRight'], ['insert'], ['annotate'], ['pages'], ['view'], ['find'], ['zoomOut', 'zoomIn'], ['thumbs']],
  // The zoom percentage is display only; the zoom buttons' tooltips remain.
  hideOnly: new Set(['zoom'])
}

interface Props {
  hasDocument: boolean
  canSave: boolean
  currentPage: number
  pageCount: number
  scale: number
  fitWidth: boolean
  thumbnailsOpen: boolean
  canUndo: boolean
  canRedo: boolean
  layoutMode: PageLayoutMode
  coverAlone: boolean
  viewRotation: number
  onOpen(): void
  onSave(): void
  onSaveAs(): void
  onPrint(): void
  /** Scanning works without an open document (scan to a new document). */
  onScan(): void
  onGoToPage(page: number): void
  onZoomIn(): void
  onZoomOut(): void
  onFitWidth(): void
  onUndo(): void
  onRedo(): void
  /** Rotates the selected pages (or the current page) in the document. */
  onRotatePages(delta: 90 | -90): void
  onLayoutModeChange(mode: PageLayoutMode): void
  onCoverChange(coverAlone: boolean): void
  /** Rotates the view of all pages (display only). */
  onRotateView(): void
  onToggleThumbnails(): void
  /** Page operations (delete, insert, duplicate, extract, move). */
  pagesMenu: readonly MenuItem[]
  /** Images, paste, signatures and stamps. */
  insertMenu: readonly MenuItem[]
  /** Markup tools (highlight, shapes, arrow, line, pen). */
  annotateMenu: readonly MenuItem[]
  /** Icon of the active markup tool, or the generic one. */
  annotateIcon: () => ReactNode
  cropActive: boolean
  onToggleCrop(): void
  /** The hand tool is the chosen tool (a left drag scrolls the view). */
  handActive: boolean
  /** Switches between the hand and the select tool. */
  onToggleHand(): void
  onFind(): void
  /** Opens the OCR window for the current page. */
  onOcr(): void
  onSettings(): void
}

export function Toolbar(p: Props) {
  const { t, locale } = useI18n()
  const [pageText, setPageText] = useState(String(p.currentPage))
  useEffect(() => setPageText(String(p.currentPage)), [p.currentPage])

  const commitPage = (): void => {
    const n = parseInt(pageText, 10)
    if (Number.isFinite(n) && n >= 1 && n <= p.pageCount) p.onGoToPage(n)
    else setPageText(String(p.currentPage))
  }

  const d = !p.hasDocument
  const { layout, toolbarRef, measureRef } = useToolbarFit(MODEL)

  // Test copies of the app (see shared/testInstance.ts) show a badge so they are not mistaken for the user's window.
  const [testInstance, setTestInstance] = useState(false)
  useEffect(() => {
    let alive = true
    window.api.isTestInstance().then((v) => alive && setTestInstance(v), () => undefined)
    return () => {
      alive = false
    }
  }, [])
  // Not translated on purpose: a developer marker, like the "[TEST] " title prefix.
  const testBadge = testInstance ? <span className="tb-test-badge">TEST</span> : null

  const labeled = (compact: boolean, icon: () => ReactNode, label: string, tooltip: string, onClick: () => void, disabled?: boolean): ReactNode => (
    <button className={compact ? 'tb-btn' : 'tb-btn labeled'} title={tooltip} aria-label={compact ? label : undefined} onClick={onClick} disabled={disabled}>
      {icon()}
      {!compact && <span className="tb-label">{label}</span>}
    </button>
  )

  /** One toolbar item; `compact` drops the label of labelled buttons. */
  const renderItem = (id: ItemId, compact: boolean): ReactNode => {
    switch (id) {
      case 'thumbs':
        return (
          <button className="tb-btn" title={t('toggleThumbnails')} aria-label={t('toggleThumbnails')} onClick={p.onToggleThumbnails} disabled={d} aria-pressed={p.thumbnailsOpen}>
            <Icon.sidebar />
          </button>
        )
      case 'open':
        return labeled(compact, Icon.open, t('open'), t('openTooltip'), p.onOpen)
      case 'save':
        return labeled(compact, Icon.save, t('save'), t('saveTooltip'), p.onSave, !p.canSave)
      case 'saveAs':
        return labeled(compact, Icon.saveAs, t('saveAs'), t('saveAsTooltip'), p.onSaveAs, !p.canSave)
      case 'print':
        return labeled(compact, Icon.print, t('print'), t('printTooltip'), p.onPrint, d)
      case 'scan':
        return labeled(compact, Icon.scan, t('scan'), t('scanTooltip'), p.onScan)
      case 'undo':
        return (
          <button className="tb-btn" title={t('undo')} aria-label={t('undo')} onClick={p.onUndo} disabled={d || !p.canUndo}>
            <Icon.undo />
          </button>
        )
      case 'redo':
        return (
          <button className="tb-btn" title={t('redo')} aria-label={t('redo')} onClick={p.onRedo} disabled={d || !p.canRedo}>
            <Icon.redo />
          </button>
        )
      case 'pageNav':
        return (
          <>
            <button className="tb-btn" title={t('prevPage')} aria-label={t('prevPage')} onClick={() => p.onGoToPage(p.currentPage - 1)} disabled={d || p.currentPage <= 1}>
              <Icon.prev />
            </button>
            <label className="tb-page">
              <span className="sr-only">{t('pageInput')}</span>
              <input
                value={d ? '' : pageText}
                disabled={d}
                inputMode="numeric"
                onChange={(e) => setPageText(e.target.value.replace(/\D/g, ''))}
                onBlur={commitPage}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitPage()
                    ;(e.target as HTMLInputElement).blur()
                  }
                }}
              />
              <span className="tb-page-count" title={d ? undefined : t('pageCount', { count: p.pageCount })}>
                {d ? '' : t('pageOf', { total: p.pageCount })}
              </span>
            </label>
            <button className="tb-btn" title={t('nextPage')} aria-label={t('nextPage')} onClick={() => p.onGoToPage(p.currentPage + 1)} disabled={d || p.currentPage >= p.pageCount}>
              <Icon.next />
            </button>
          </>
        )
      case 'zoomOut':
        return (
          <button className="tb-btn" title={t('zoomOut')} aria-label={t('zoomOut')} onClick={p.onZoomOut} disabled={d}>
            <Icon.zoomOut />
          </button>
        )
      case 'zoom':
        return <span className="tb-zoom">{d ? '' : new Intl.NumberFormat(locale, { style: 'percent' }).format(Math.round(p.scale * 100) / 100)}</span>
      case 'zoomIn':
        return (
          <button className="tb-btn" title={t('zoomIn')} aria-label={t('zoomIn')} onClick={p.onZoomIn} disabled={d}>
            <Icon.zoomIn />
          </button>
        )
      case 'fitWidth':
        return (
          <button className="tb-btn" title={t('fitWidth')} aria-label={t('fitWidth')} onClick={p.onFitWidth} disabled={d} aria-pressed={p.fitWidth}>
            <Icon.fitWidth />
          </button>
        )
      case 'hand':
        return (
          <button
            className="tb-btn"
            title={p.handActive ? t('selectTool') : t('handTool')}
            aria-label={splitShortcut(t('handTool')).label}
            onClick={p.onToggleHand}
            disabled={d}
            aria-pressed={p.handActive}
          >
            <Icon.hand />
          </button>
        )
      case 'view':
        return (
          <ViewMenu
            disabled={d}
            mode={p.layoutMode}
            coverAlone={p.coverAlone}
            viewRotation={p.viewRotation}
            onModeChange={p.onLayoutModeChange}
            onCoverChange={p.onCoverChange}
            onRotateView={p.onRotateView}
          />
        )
      case 'rotateLeft':
        return (
          <button className="tb-btn" title={t('rotateLeft')} aria-label={t('rotateLeft')} onClick={() => p.onRotatePages(-90)} disabled={d}>
            <Icon.rotateLeft />
          </button>
        )
      case 'rotateRight':
        return (
          <button className="tb-btn" title={t('rotateRight')} aria-label={t('rotateRight')} onClick={() => p.onRotatePages(90)} disabled={d}>
            <Icon.rotateRight />
          </button>
        )
      case 'pages':
        return <MenuButton label={t('pagesMenu')} icon={Icon.pages} disabled={d} items={p.pagesMenu} />
      case 'insert':
        return <MenuButton label={t('insertMenu')} icon={Icon.insert} disabled={d} items={p.insertMenu} />
      case 'annotate':
        return <MenuButton label={t('annotateMenu')} icon={p.annotateIcon} disabled={d} items={p.annotateMenu} />
      case 'crop':
        return (
          <button className="tb-btn" title={t('cropTooltip')} aria-label={t('cropTooltip')} onClick={p.onToggleCrop} disabled={d} aria-pressed={p.cropActive}>
            <Icon.crop />
          </button>
        )
      case 'find':
        return (
          <button className="tb-btn" title={t('find')} aria-label={t('find')} onClick={p.onFind} disabled={d}>
            <Icon.search />
          </button>
        )
      case 'ocr':
        return (
          <button className="tb-btn" title={t('ocrTooltip')} aria-label={t('ocrCommand')} onClick={p.onOcr} disabled={d}>
            <Icon.ocr />
          </button>
        )
      case 'settings':
        return (
          <button className="tb-btn" title={t('settings')} aria-label={t('settings')} onClick={p.onSettings}>
            <Icon.settings />
          </button>
        )
    }
  }

  /** An icon button as a More-menu entry: label and shortcut from its tooltip. */
  const entry = (icon: () => ReactNode, tooltip: string, onSelect: () => void, disabled: boolean, checked?: boolean): MenuItem => {
    const { label, shortcut } = splitShortcut(tooltip)
    return { label, icon, onSelect, disabled, title: tooltip, ...(shortcut ? { shortcut } : {}), ...(checked === undefined ? {} : { checked }) }
  }
  /** A labelled button as a More-menu entry. */
  const labeledEntry = (icon: () => ReactNode, label: string, tooltip: string, onSelect: () => void, disabled: boolean): MenuItem => {
    const { shortcut } = splitShortcut(tooltip)
    return { label, icon, onSelect, disabled, title: tooltip, ...(shortcut ? { shortcut } : {}) }
  }
  const submenu = (label: string, items: readonly MenuItem[]): MenuItem[] => [
    { kind: 'heading', label },
    ...items.map((item) => (item.kind === 'separator' || item.kind === 'heading' || !d ? item : { ...item, disabled: true }))
  ]

  /** The same actions and states as the toolbar item, as More-menu entries. */
  const menuEntries = (id: ItemId): MenuItem[] => {
    switch (id) {
      case 'thumbs':
        return [entry(Icon.sidebar, t('toggleThumbnails'), p.onToggleThumbnails, d, p.thumbnailsOpen)]
      case 'open':
        return [labeledEntry(Icon.open, t('open'), t('openTooltip'), p.onOpen, false)]
      case 'save':
        return [labeledEntry(Icon.save, t('save'), t('saveTooltip'), p.onSave, !p.canSave)]
      case 'saveAs':
        return [labeledEntry(Icon.saveAs, t('saveAs'), t('saveAsTooltip'), p.onSaveAs, !p.canSave)]
      case 'print':
        return [labeledEntry(Icon.print, t('print'), t('printTooltip'), p.onPrint, d)]
      case 'scan':
        return [labeledEntry(Icon.scan, t('scan'), t('scanTooltip'), p.onScan, false)]
      case 'undo':
        return [entry(Icon.undo, t('undo'), p.onUndo, d || !p.canUndo)]
      case 'redo':
        return [entry(Icon.redo, t('redo'), p.onRedo, d || !p.canRedo)]
      case 'zoomOut':
        return [entry(Icon.zoomOut, t('zoomOut'), p.onZoomOut, d)]
      case 'zoomIn':
        return [entry(Icon.zoomIn, t('zoomIn'), p.onZoomIn, d)]
      case 'fitWidth':
        return [entry(Icon.fitWidth, t('fitWidth'), p.onFitWidth, d, p.fitWidth)]
      case 'hand':
        return [entry(Icon.hand, t('handTool'), p.onToggleHand, d, p.handActive)]
      case 'view': {
        const modes: { mode: PageLayoutMode; label: string; icon: () => ReactNode }[] = [
          { mode: 'single', label: t('layoutSingle'), icon: Icon.layoutSingle },
          { mode: 'two', label: t('layoutTwo'), icon: Icon.layoutTwo },
          { mode: 'four', label: t('layoutFour'), icon: Icon.layoutFour }
        ]
        return [
          { kind: 'heading', label: t('viewMenu') },
          ...modes.map((m) => entry(m.icon, m.label, () => p.onLayoutModeChange(m.mode), d, p.layoutMode === m.mode)),
          entry(Icon.cover, t('coverPage'), () => p.onCoverChange(!p.coverAlone), d || p.layoutMode !== 'two', p.coverAlone),
          {
            label: t('rotate'),
            icon: Icon.rotate,
            title: t('rotateViewHint'),
            disabled: d,
            onSelect: p.onRotateView,
            ...(p.viewRotation !== 0 ? { shortcut: `${p.viewRotation}°` } : {})
          }
        ]
      }
      case 'rotateLeft':
        return [entry(Icon.rotateLeft, t('rotateLeft'), () => p.onRotatePages(-90), d)]
      case 'rotateRight':
        return [entry(Icon.rotateRight, t('rotateRight'), () => p.onRotatePages(90), d)]
      case 'pages':
        return submenu(t('pagesMenu'), p.pagesMenu)
      case 'insert':
        return submenu(t('insertMenu'), p.insertMenu)
      case 'annotate':
        return submenu(t('annotateMenu'), p.annotateMenu)
      case 'crop':
        return [entry(Icon.crop, t('cropTooltip'), p.onToggleCrop, d, p.cropActive)]
      case 'find':
        return [entry(Icon.search, t('find'), p.onFind, d)]
      case 'ocr':
        return [labeledEntry(Icon.ocr, t('ocrCommand'), t('ocrTooltip'), p.onOcr, d)]
      case 'settings':
        return [entry(Icon.settings, t('settings'), p.onSettings, false)]
      case 'pageNav':
      case 'zoom':
        return []
    }
  }

  // More menu: overflowed items in toolbar order, a separator between toolbar segments and before each submenu.
  const overflowItems: MenuItem[] = []
  for (const segment of MODEL.groups.flat()) {
    let first = true
    for (const id of segment) {
      if (!layout.overflow.includes(id)) continue
      const entries = menuEntries(id)
      if (entries.length === 0) continue
      const last = overflowItems[overflowItems.length - 1]
      if (last && last.kind !== 'separator' && (first || entries[0]?.kind === 'heading')) overflowItems.push({ kind: 'separator' })
      overflowItems.push(...entries)
      first = false
    }
  }

  const renderGroup = (gi: number): ReactNode[] => {
    const out: ReactNode[] = []
    MODEL.groups[gi]?.forEach((segment, si) => {
      const ids = segment.filter((id) => !layout.hidden.has(id))
      if (ids.length === 0) return
      if (out.length > 0) out.push(<span key={`sep-${si}`} className="tb-sep" />)
      for (const id of ids) out.push(<Fragment key={id}>{renderItem(id, layout.compact)}</Fragment>)
    })
    return out
  }

  return (
    <header className={layout.centered ? 'toolbar' : 'toolbar uncentered'} ref={toolbarRef}>
      <div className="tb-group">{renderGroup(0)}</div>
      <div className="tb-group center">{renderGroup(1)}</div>
      <div className="tb-group right">
        {testBadge}
        {renderGroup(2)}
        {overflowItems.length > 0 && <ToolbarOverflow label={t('toolbarMore')} items={overflowItems} />}
      </div>

      {/* Hidden measuring row: every item at full size, read by useToolbarFit. */}
      <div className="tb-measure" aria-hidden="true" inert>
        <div className="tb-group tb-measure-row" ref={measureRef}>
          {MODEL.groups.flat(2).map((id) => (
            <Fragment key={id}>
              <div data-m={id}>{renderItem(id, false)}</div>
              {LABELED.has(id) && <div data-m={`${id}:compact`}>{renderItem(id, true)}</div>}
            </Fragment>
          ))}
          <div data-m="sep">
            <span className="tb-sep" />
          </div>
          {testBadge && <div data-m="lead">{testBadge}</div>}
          <div data-m="more">
            <ToolbarOverflow label={t('toolbarMore')} items={[]} />
          </div>
        </div>
      </div>
    </header>
  )
}
