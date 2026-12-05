import { useId, type KeyboardEvent, type PointerEvent } from 'react'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icons'
import { RectEditor, pointerToVisual } from './RectEditor'
import { CORNER_HANDLES, placeImageRect, visualRectToScreen, type PageView, type Point, type Rect, type Size } from './geometry'

/** An image ready to be placed: bytes for the PDF, an object URL for the preview. */
export interface LoadedImage {
  bytes: Uint8Array
  url: string
  /** Pixel size. */
  size: Size
}

export interface PlaceState {
  page: number
  /** Visual rect in points. */
  rect: Rect
  image: LoadedImage
  /** 0.1..1 */
  opacity: number
  /** Set when the image comes from the stamps library (its width/opacity are remembered). */
  stampId: string | null
}

interface LayerProps {
  index: number
  view: PageView
  place: PlaceState
  onChange(next: PlaceState): void
}

/** Overlay of one page while an image is being placed. Clicking another page moves the image there. */
export function PlaceLayer({ index, view, place, onChange }: LayerProps) {
  const mine = place.page === index

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    const center = pointerToVisual(e, view)
    onChange({ ...place, page: index, rect: placeImageRect(place.image.size, center, place.rect.width, view.page) })
  }

  let image = null
  if (mine) {
    // The image is upright in page space; with a rotated view it turns with the page.
    const r = visualRectToScreen(place.rect, view)
    const turned = view.viewRotation % 180 !== 0
    image = (
      <img
        className="place-image"
        src={place.image.url}
        alt=""
        draggable={false}
        style={{
          width: turned ? r.height : r.width,
          height: turned ? r.width : r.height,
          opacity: place.opacity,
          transform: `translate(-50%, -50%) rotate(${view.viewRotation}deg)`
        }}
      />
    )
  }

  return (
    <div className="page-overlay place-layer" onPointerDown={onPointerDown}>
      {mine && (
        <RectEditor
          view={view}
          rect={place.rect}
          onChange={(rect) => onChange({ ...place, rect })}
          handles={CORNER_HANDLES}
          aspect={place.image.size.width / place.image.size.height}
          className="place-frame"
        >
          {image}
        </RectEditor>
      )}
    </div>
  )
}

/** Overlay that waits for a click on a page (a stamp picked from the library). */
export function ClickLayer({ index, view, onPick }: { index: number; view: PageView; onPick(index: number, at: Point): void }) {
  return (
    <div
      className="page-overlay pick-layer"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        onPick(index, pointerToVisual(e, view))
      }}
    />
  )
}

interface BarProps {
  place: PlaceState
  onChange(next: PlaceState): void
  onCommit(): void
  onCancel(): void
  busy: boolean
}

/** Floating bar while placing an image: opacity, Place / Cancel. */
export function PlaceBar({ place, onChange, onCommit, onCancel, busy }: BarProps) {
  const { t, locale } = useI18n()
  const opacityId = useId()
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      if (!busy) onCommit()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onCancel()
    }
  }
  return (
    <div className="tool-bar" role="toolbar" aria-label={t('placeTool')} onKeyDown={onKeyDown}>
      <span className="tool-title">
        <Icon.image />
        {t('placeTool')}
      </span>
      <span className="tool-hint">{t('placeHint')}</span>
      <label className="tool-field" htmlFor={opacityId}>
        {t('opacity')}
      </label>
      <input
        id={opacityId}
        type="range"
        min={10}
        max={100}
        step={5}
        value={Math.round(place.opacity * 100)}
        onChange={(e) => onChange({ ...place, opacity: e.target.valueAsNumber / 100 })}
      />
      <span className="tool-unit">{new Intl.NumberFormat(locale, { style: 'percent' }).format(place.opacity)}</span>
      <button className="btn primary" onClick={onCommit} disabled={busy} title={t('applyEnter')}>
        {t('place')}
      </button>
      <button className="btn" onClick={onCancel} title={t('cancelEsc')}>
        {t('cancel')}
      </button>
    </div>
  )
}
