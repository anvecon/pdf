import { useEffect, useState } from 'react'
import { t } from '../strings'
import { Icon } from './Icons'

interface Props {
  hasDocument: boolean
  canSave: boolean
  currentPage: number
  pageCount: number
  scale: number
  fitWidth: boolean
  thumbnailsOpen: boolean
  onOpen(): void
  onSave(): void
  onSaveAs(): void
  onGoToPage(page: number): void
  onZoomIn(): void
  onZoomOut(): void
  onFitWidth(): void
  onRotate(): void
  onToggleThumbnails(): void
  onFind(): void
}

export function Toolbar(p: Props) {
  const [pageText, setPageText] = useState(String(p.currentPage))
  useEffect(() => setPageText(String(p.currentPage)), [p.currentPage])

  const commitPage = (): void => {
    const n = parseInt(pageText, 10)
    if (Number.isFinite(n) && n >= 1 && n <= p.pageCount) p.onGoToPage(n)
    else setPageText(String(p.currentPage))
  }

  const d = !p.hasDocument

  return (
    <header className="toolbar">
      <div className="tb-group">
        <button className="tb-btn" title={t.toggleThumbnails} onClick={p.onToggleThumbnails} disabled={d} aria-pressed={p.thumbnailsOpen}>
          <Icon.sidebar />
        </button>
        <span className="tb-sep" />
        <button className="tb-btn labeled" title={t.openTitle} onClick={p.onOpen}>
          <Icon.open />
          <span>{t.open}</span>
        </button>
        <button className="tb-btn labeled" title={t.saveTitle} onClick={p.onSave} disabled={!p.canSave}>
          <Icon.save />
          <span>{t.save}</span>
        </button>
        <button className="tb-btn labeled" title={t.saveAsTitle} onClick={p.onSaveAs} disabled={!p.canSave}>
          <Icon.saveAs />
          <span>{t.saveAs}</span>
        </button>
      </div>

      <div className="tb-group center">
        <button className="tb-btn" title={t.prevPage} onClick={() => p.onGoToPage(p.currentPage - 1)} disabled={d || p.currentPage <= 1}>
          <Icon.prev />
        </button>
        <label className="tb-page">
          <span className="sr-only">{t.page}</span>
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
          <span className="tb-page-count">{d ? '' : t.pageOf(p.pageCount)}</span>
        </label>
        <button className="tb-btn" title={t.nextPage} onClick={() => p.onGoToPage(p.currentPage + 1)} disabled={d || p.currentPage >= p.pageCount}>
          <Icon.next />
        </button>
        <span className="tb-sep" />
        <button className="tb-btn" title={t.zoomOut} onClick={p.onZoomOut} disabled={d}>
          <Icon.zoomOut />
        </button>
        <span className="tb-zoom">{d ? '' : `${Math.round(p.scale * 100)}%`}</span>
        <button className="tb-btn" title={t.zoomIn} onClick={p.onZoomIn} disabled={d}>
          <Icon.zoomIn />
        </button>
        <button className="tb-btn" title={t.fitWidth} onClick={p.onFitWidth} disabled={d} aria-pressed={p.fitWidth}>
          <Icon.fitWidth />
        </button>
        <button className="tb-btn" title={t.rotate} onClick={p.onRotate} disabled={d}>
          <Icon.rotate />
        </button>
      </div>

      <div className="tb-group right">
        <button className="tb-btn" title={t.find} onClick={p.onFind} disabled={d}>
          <Icon.search />
        </button>
      </div>
    </header>
  )
}
