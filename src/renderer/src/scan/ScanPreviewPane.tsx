import { useLayoutEffect, useRef } from 'react'
import type React from 'react'
import { Icon } from '../components/Icons'
import { useI18n, type MessageKey } from '../i18n'
import { rectCorners } from './scanObject'
import type { PaneLarge, PaneSelection } from './scanPane'
import type { PreviewAvailability, PreviewFrame, PreviewState } from './scanPreview'

/** One pending page or item in the strip. */
export interface PaneEntry {
  /** Stable key (selection, React key). */
  key: string
  /** Number shown on the tile (scan order, 1-based). */
  number: number
  /** Full label: caption of the large view, tile name for assistive technology. */
  label: string
  /** Proportions of the page (any unit). */
  width: number
  height: number
  /** Thumbnail: undefined while it is being made, null when there is no image (device PDF page). */
  thumb: ImageBitmap | null | undefined
  /** Judged blank in the blank-page review and not kept: will be left out. */
  blank: boolean
  /** May be removed now. */
  removable: boolean
}

export interface ScanPreviewPaneProps {
  state: PreviewState<string>
  availability: PreviewAvailability
  /** A preview may start now (connected, idle). */
  canRun: boolean
  /** Glass size in any unit, for the placeholder's aspect ratio. */
  glass: { width: number; height: number }
  onPreview(): void
  /** Pending pages / items in scan order (empty: only the preview). */
  entries: readonly PaneEntry[]
  /** What is shown large. */
  large: PaneLarge
  /** Image of the large page: undefined while it is being made, null when there is none. */
  largeImage: ImageBitmap | null | undefined
  onSelect(selection: PaneSelection): void
  onRemove(key: string): void
}

/** Room in the pane for the caption and the Preview button below the frame (px). */
const CAPTION_RESERVE = 96
/** Extra room taken by the strip of pending pages (px). */
const STRIP_RESERVE = 112
/** Room around the empty placeholder (its button is inside the frame). */
const EMPTY_RESERVE = 8

/**
 * Aspect ratio of the content; as wide as the pane and no taller than the
 * pane allows (the pane is a size container, so a tall message area below
 * shrinks the frame instead of pushing the strip and button out of view;
 * in the narrow stacked layout `cqh` falls back to the viewport).
 */
const frameStyle = (width: number, height: number, reserve: number): React.CSSProperties => ({
  aspectRatio: `${width} / ${height}`,
  width: `min(100%, max(60px, calc((100cqh - ${reserve}px) * ${(width / height).toFixed(4)})))`
})

/** Why the Preview button is off (the pane is only shown for a scanner with a glass). */
const REASON_KEYS = {
  feeder: 'scanPreviewFeeder',
  noGlass: 'scanPreviewNoFormat',
  noFormat: 'scanPreviewNoFormat'
} as const satisfies Record<Exclude<PreviewAvailability, 'ok'>, MessageKey>

/** Draws a bitmap into a canvas of its own size (CSS scales it); the bitmap belongs to the caller. */
export function BitmapCanvas(props: { bitmap: ImageBitmap; label?: string }) {
  const { bitmap, label } = props
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    try {
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
    } catch {
      // released meanwhile: the next render brings its replacement
    }
  }, [bitmap])
  return <canvas ref={ref} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />
}

/**
 * The pane beside the scan options: the Preview of the whole glass (item
 * outlined, its size), or the scanned page shown large; while pages are
 * pending a strip of them in scan order (click to show one large, remove
 * the shown one), and the Preview button.
 */
export function ScanPreviewPane(props: ScanPreviewPaneProps) {
  const { state, availability, canRun, glass, onPreview, entries, large, largeImage, onSelect, onRemove } = props
  const { t } = useI18n()
  const frame = state.frame
  const ok = availability === 'ok'
  const reason = ok ? null : t(REASON_KEYS[availability])
  const reserve = CAPTION_RESERVE + (entries.length ? STRIP_RESERVE : 0)
  const button = (
    <button type="button" className={frame || entries.length ? 'btn' : 'btn primary'} disabled={!ok || !canRun} title={reason ?? undefined} onClick={onPreview}>
      {t('scanPreviewButton')}
    </button>
  )
  if (large.kind === 'empty') {
    return (
      <aside className="scan-preview-pane" aria-label={t('scanPreviewButton')}>
        <div className="scan-preview-frame scan-preview-empty" style={frameStyle(glass.width, glass.height, EMPTY_RESERVE)}>
          <div className="scan-preview-placeholder">
            <span className="scan-hint">{reason ?? t('scanPreviewHint')}</span>
            {button}
          </div>
        </div>
      </aside>
    )
  }
  const shown = large.kind === 'page' ? entries.find((e) => e.key === large.key) : undefined
  return (
    <aside className="scan-preview-pane" aria-label={t('scanPreviewButton')} data-preview-ms={frame ? Math.round(frame.ms) : undefined}>
      {shown ? (
        <>
          <div className={shown.blank ? 'scan-preview-frame scan-page-frame blank' : 'scan-preview-frame scan-page-frame'} style={frameStyle(shown.width, shown.height, reserve)} data-page={shown.key}>
            {largeImage ? (
              <BitmapCanvas bitmap={largeImage} label={shown.label} />
            ) : shown.thumb ? (
              // Until the large image is ready the thumbnail stands in.
              <BitmapCanvas bitmap={shown.thumb} label={shown.label} />
            ) : (
              <div className="scan-preview-placeholder">
                <span className="scan-hint">{shown.label}</span>
              </div>
            )}
          </div>
          <div className="scan-preview-caption scan-page-caption" aria-live="polite">
            <span className="scan-hint">{shown.label}</span>
            {shown.removable && (
              <button type="button" className="btn scan-icon-btn" title={t('scanItemRemove')} aria-label={`${shown.label}: ${t('scanItemRemove')}`} onClick={() => onRemove(shown.key)}>
                <Icon.trash />
              </button>
            )}
          </div>
        </>
      ) : frame ? (
        <PreviewView frame={frame} reserve={reserve} reason={reason} />
      ) : null}
      {entries.length > 0 && (
        <ul className="scan-strip">
          {frame && (
            <li>
              <button
                type="button"
                className={large.kind === 'preview' ? 'scan-thumb selected' : 'scan-thumb'}
                aria-pressed={large.kind === 'preview'}
                title={t('scanPreviewButton')}
                onClick={() => onSelect({ kind: 'preview' })}
              >
                <span className="scan-thumb-img">
                  <img src={frame.image} alt="" draggable={false} />
                </span>
                <span className="scan-thumb-num scan-thumb-icon" aria-hidden="true">
                  <Icon.search />
                </span>
                <span className="sr-only">{t('scanPreviewButton')}</span>
              </button>
            </li>
          )}
          {entries.map((e) => {
            const selected = large.kind === 'page' && large.key === e.key
            const cls = ['scan-thumb', selected ? 'selected' : '', e.blank ? 'blank' : ''].filter(Boolean).join(' ')
            return (
              <li key={e.key}>
                <button type="button" className={cls} aria-pressed={selected} title={e.label} data-page={e.key} onClick={() => onSelect({ kind: 'page', key: e.key })}>
                  <span className="scan-thumb-img">{e.thumb ? <BitmapCanvas bitmap={e.thumb} /> : <span className={e.thumb === null ? 'scan-thumb-none' : 'scan-thumb-wait'} />}</span>
                  <span className="scan-thumb-num" aria-hidden="true">
                    {e.number}
                  </span>
                  <span className="sr-only">{e.label}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <div className="scan-preview-actions">{button}</div>
    </aside>
  )
}

/** The Preview frame: the image with the item outline, and the caption. */
function PreviewView(props: { frame: PreviewFrame<string>; reserve: number; reason: string | null }) {
  const { frame, reserve, reason } = props
  const { t } = useI18n()
  const d = frame.detection
  const long = Math.round(Math.max(d.mm.width, d.mm.height))
  const short = Math.round(Math.min(d.mm.width, d.mm.height))
  const size = { width: long, height: short }
  const caption = d.empty
    ? t('scanPreviewEmpty')
    : d.touchesEdge
      ? t('scanPreviewEdge', size)
      : d.reliable
        ? t('scanPreviewSize', size)
        : t('scanPreviewUnreliable', size)
  const points = d.empty ? null : rectCorners(d.rect).map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const outlineClass = d.reliable && !d.touchesEdge ? 'scan-preview-outline' : 'scan-preview-outline doubtful'
  return (
    <>
      <div className="scan-preview-frame" style={frameStyle(frame.width, frame.height, reserve)}>
        <img src={frame.image} alt={t('scanPreviewAlt')} draggable={false} />
        {points && (
          <svg viewBox={`0 0 ${frame.width} ${frame.height}`} preserveAspectRatio="none" aria-hidden="true">
            <polygon className={outlineClass} points={points} />
          </svg>
        )}
      </div>
      <div className="scan-preview-caption" aria-live="polite">
        <span className={d.empty || d.touchesEdge || !d.reliable ? 'scan-hint scan-preview-warn' : 'scan-hint'}>{caption}</span>
        {reason && <span className="scan-hint">{reason}</span>}
      </div>
    </>
  )
}
