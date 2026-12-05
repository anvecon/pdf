import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { Icon } from './Icons'
import { ViewMenu } from './ViewMenu'
import { MenuButton, type MenuItem } from '../edit/MenuButton'
import type { PageLayoutMode } from '../viewer/layout'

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
  cropActive: boolean
  onToggleCrop(): void
  onFind(): void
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

  // Button labels are hidden when they do not fit (narrow window, long translations).
  const compact = useCompactLabels(locale)

  return (
    <header className={compact.value ? 'toolbar compact' : 'toolbar'} ref={compact.toolbarRef}>
      <div className="tb-group" ref={compact.groupRef}>
        <button className="tb-btn" title={t('toggleThumbnails')} aria-label={t('toggleThumbnails')} onClick={p.onToggleThumbnails} disabled={d} aria-pressed={p.thumbnailsOpen}>
          <Icon.sidebar />
        </button>
        <span className="tb-sep" />
        <button className="tb-btn labeled" title={t('openTooltip')} onClick={p.onOpen}>
          <Icon.open />
          <span className="tb-label">{t('open')}</span>
        </button>
        <button className="tb-btn labeled" title={t('saveTooltip')} onClick={p.onSave} disabled={!p.canSave}>
          <Icon.save />
          <span className="tb-label">{t('save')}</span>
        </button>
        <button className="tb-btn labeled" title={t('saveAsTooltip')} onClick={p.onSaveAs} disabled={!p.canSave}>
          <Icon.saveAs />
          <span className="tb-label">{t('saveAs')}</span>
        </button>
        <button className="tb-btn labeled" title={t('printTooltip')} onClick={p.onPrint} disabled={d}>
          <Icon.print />
          <span className="tb-label">{t('print')}</span>
        </button>
        <button className="tb-btn labeled" title={t('scanTooltip')} onClick={p.onScan}>
          <Icon.scan />
          <span className="tb-label">{t('scan')}</span>
        </button>
        <span className="tb-sep" />
        <button className="tb-btn" title={t('undo')} aria-label={t('undo')} onClick={p.onUndo} disabled={d || !p.canUndo}>
          <Icon.undo />
        </button>
        <button className="tb-btn" title={t('redo')} aria-label={t('redo')} onClick={p.onRedo} disabled={d || !p.canRedo}>
          <Icon.redo />
        </button>
      </div>

      <div className="tb-group center">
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
        <span className="tb-sep" />
        <button className="tb-btn" title={t('zoomOut')} aria-label={t('zoomOut')} onClick={p.onZoomOut} disabled={d}>
          <Icon.zoomOut />
        </button>
        <span className="tb-zoom">{d ? '' : new Intl.NumberFormat(locale, { style: 'percent' }).format(Math.round(p.scale * 100) / 100)}</span>
        <button className="tb-btn" title={t('zoomIn')} aria-label={t('zoomIn')} onClick={p.onZoomIn} disabled={d}>
          <Icon.zoomIn />
        </button>
        <button className="tb-btn" title={t('fitWidth')} aria-label={t('fitWidth')} onClick={p.onFitWidth} disabled={d} aria-pressed={p.fitWidth}>
          <Icon.fitWidth />
        </button>
        <ViewMenu
          disabled={d}
          mode={p.layoutMode}
          coverAlone={p.coverAlone}
          viewRotation={p.viewRotation}
          onModeChange={p.onLayoutModeChange}
          onCoverChange={p.onCoverChange}
          onRotateView={p.onRotateView}
        />
        <span className="tb-sep" />
        <button className="tb-btn" title={t('rotateLeft')} aria-label={t('rotateLeft')} onClick={() => p.onRotatePages(-90)} disabled={d}>
          <Icon.rotateLeft />
        </button>
        <button className="tb-btn" title={t('rotateRight')} aria-label={t('rotateRight')} onClick={() => p.onRotatePages(90)} disabled={d}>
          <Icon.rotateRight />
        </button>
        <MenuButton label={t('pagesMenu')} icon={Icon.pages} disabled={d} items={p.pagesMenu} />
        <MenuButton label={t('insertMenu')} icon={Icon.insert} disabled={d} items={p.insertMenu} />
        <button className="tb-btn" title={t('cropTooltip')} aria-label={t('cropTooltip')} onClick={p.onToggleCrop} disabled={d} aria-pressed={p.cropActive}>
          <Icon.crop />
        </button>
      </div>

      <div className="tb-group right">
        <button className="tb-btn" title={t('find')} aria-label={t('find')} onClick={p.onFind} disabled={d}>
          <Icon.search />
        </button>
        <button className="tb-btn" title={t('settings')} aria-label={t('settings')} onClick={p.onSettings}>
          <Icon.settings />
        </button>
      </div>
    </header>
  )
}

/**
 * Watches the labelled button group: switches to icon-only ("compact") when the
 * labels overflow, and back when the group is wide enough again for the width
 * measured with labels. Re-measures when the language changes.
 */
function useCompactLabels(locale: string) {
  const toolbarRef = useRef<HTMLElement>(null)
  const groupRef = useRef<HTMLDivElement>(null)
  const fullWidth = useRef(0)
  const [value, setValue] = useState(false)

  useLayoutEffect(() => setValue(false), [locale])

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current
    const group = groupRef.current
    if (!toolbar || !group) return
    const check = (): void => {
      if (!value) {
        if (group.scrollWidth > group.clientWidth + 1) {
          fullWidth.current = group.scrollWidth
          setValue(true)
        }
      } else if (group.clientWidth >= fullWidth.current) {
        setValue(false)
      }
    }
    check()
    const observer = new ResizeObserver(check)
    observer.observe(toolbar)
    return () => observer.disconnect()
  }, [value, locale])

  return { value, toolbarRef, groupRef }
}
