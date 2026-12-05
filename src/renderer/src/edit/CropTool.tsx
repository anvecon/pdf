import { useId, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icons'
import { RectEditor, pointerToVisual } from './RectEditor'
import { ALL_HANDLES, clampPoint, marginsToRect, mmToPoints, pointsToMm, rectToMargins, type PageView, type Point, type Rect, type Size } from './geometry'

export type CropScope = 'page' | 'selection' | 'all'
export type CropMode = 'rect' | 'margins'

export interface CropState {
  /** 0-based page the rectangle is drawn on. */
  page: number
  /** Crop rectangle in visual points; null until drawn. */
  rect: Rect | null
  mode: CropMode
  scope: CropScope
}

/** Smallest crop rectangle, in points (a click without dragging draws nothing). */
const MIN_CROP = 6

function formatMm(pt: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(Math.round(pointsToMm(pt) * 10) / 10)
}

interface LayerProps {
  index: number
  view: PageView
  crop: CropState
  onChange(next: CropState): void
}

/** Crop overlay of one page: draw a new rectangle, or move/resize the existing one. */
export function CropLayer({ index, view, crop, onChange }: LayerProps) {
  const { t, locale } = useI18n()
  const drawRef = useRef<Point | null>(null)
  const mine = crop.page === index && crop.rect

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = clampPoint(pointerToVisual(e, view), view.page)
    drawRef.current = p
    onChange({ ...crop, page: index, rect: { x: p.x, y: p.y, width: 0, height: 0 } })
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const from = drawRef.current
    if (!from) return
    const p = clampPoint(pointerToVisual(e, view), view.page)
    onChange({
      ...crop,
      page: index,
      rect: { x: Math.min(from.x, p.x), y: Math.min(from.y, p.y), width: Math.abs(p.x - from.x), height: Math.abs(p.y - from.y) }
    })
  }
  const onPointerUp = (e: PointerEvent<HTMLDivElement>): void => {
    if (!drawRef.current) return
    drawRef.current = null
    e.currentTarget.releasePointerCapture(e.pointerId)
    const r = crop.page === index ? crop.rect : null
    if (r && (r.width < MIN_CROP || r.height < MIN_CROP)) onChange({ ...crop, rect: null })
  }

  return (
    <div
      className="page-overlay crop-layer"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {mine && crop.rect && (
        <RectEditor
          view={view}
          rect={crop.rect}
          onChange={(rect) => onChange({ ...crop, rect })}
          handles={ALL_HANDLES}
          aspect={null}
          minSize={MIN_CROP}
          className="crop-frame"
          label={t('sizeMm', { width: formatMm(crop.rect.width, locale), height: formatMm(crop.rect.height, locale) })}
        />
      )}
    </div>
  )
}

interface BarProps {
  crop: CropState
  /** Visual size (points) of the page the crop is drawn on. */
  pageSize: Size
  selectedCount: number
  onChange(next: CropState): void
  onApply(): void
  onCancel(): void
  busy: boolean
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const

/** Floating bar of the crop tool: mode, margins, scope, Apply / Cancel. */
export function CropBar({ crop, pageSize, selectedCount, onChange, onApply, onCancel, busy }: BarProps) {
  const { t, locale } = useI18n()
  const scopeId = useId()
  const rect = crop.rect
  const margins = rect ? rectToMargins(rect, pageSize) : { top: 0, right: 0, bottom: 0, left: 0 }
  const sideLabel = { top: t('marginTop'), right: t('marginRight'), bottom: t('marginBottom'), left: t('marginLeft') }

  const setMode = (mode: CropMode): void => {
    // Margins mode starts from the whole page when nothing is drawn yet.
    const next = mode === 'margins' && !rect ? { x: 0, y: 0, width: pageSize.width, height: pageSize.height } : rect
    onChange({ ...crop, mode, rect: next })
  }
  const setMargin = (side: (typeof SIDES)[number], mm: number): void => {
    if (!Number.isFinite(mm) || mm < 0) return
    const next = marginsToRect({ ...margins, [side]: mmToPoints(mm) }, pageSize)
    if (next) onChange({ ...crop, rect: next })
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      if (rect && !busy) onApply()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onCancel()
    }
  }
  const canApply = !!rect && rect.width >= MIN_CROP && rect.height >= MIN_CROP && !busy

  return (
    <div className="tool-bar" role="toolbar" aria-label={t('cropTool')} onKeyDown={onKeyDown}>
      <span className="tool-title">
        <Icon.crop />
        {t('cropTool')}
      </span>
      <div className="segmented" role="radiogroup">
        <button role="radio" aria-checked={crop.mode === 'rect'} onClick={() => setMode('rect')}>
          {t('cropModeRect')}
        </button>
        <button role="radio" aria-checked={crop.mode === 'margins'} onClick={() => setMode('margins')}>
          {t('cropModeMargins')}
        </button>
      </div>
      {crop.mode === 'margins' ? (
        <span className="margin-inputs">
          {SIDES.map((side) => (
            <label key={side} title={sideLabel[side]}>
              <span className="margin-label">{sideLabel[side]}</span>
              <input
                type="number"
                min={0}
                step={0.5}
                value={Math.round(pointsToMm(margins[side]) * 10) / 10}
                onChange={(e) => setMargin(side, e.target.valueAsNumber)}
              />
            </label>
          ))}
          <span className="tool-unit">{t('unitMm')}</span>
        </span>
      ) : (
        <span className="tool-hint">
          {rect ? t('sizeMm', { width: formatMm(rect.width, locale), height: formatMm(rect.height, locale) }) : t('cropHint')}
        </span>
      )}
      <label className="tool-field" htmlFor={scopeId}>
        {t('applyTo')}
      </label>
      <select id={scopeId} value={crop.scope} onChange={(e) => onChange({ ...crop, scope: e.target.value as CropScope })}>
        <option value="page">{t('scopePage', { page: crop.page + 1 })}</option>
        <option value="selection" disabled={selectedCount === 0}>
          {t('scopeSelection', { count: selectedCount })}
        </option>
        <option value="all">{t('scopeAll')}</option>
      </select>
      <button className="btn primary" onClick={onApply} disabled={!canApply} title={t('applyEnter')}>
        {t('apply')}
      </button>
      <button className="btn" onClick={onCancel} title={t('cancelEsc')}>
        {t('cancel')}
      </button>
    </div>
  )
}
