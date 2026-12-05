import type React from 'react'
import { useI18n, type MessageKey } from '../i18n'
import { rectCorners } from './scanObject'
import type { PreviewAvailability, PreviewState } from './scanPreview'

export interface ScanPreviewPaneProps {
  state: PreviewState<string>
  availability: PreviewAvailability
  /** A preview may start now (connected, idle). */
  canRun: boolean
  /** Glass size in any unit, for the placeholder's aspect ratio. */
  glass: { width: number; height: number }
  onPreview(): void
}

/** Room left for the header, buttons and caption when the frame is fitted to the window height. */
const FRAME_RESERVE = '230px'

/** Glass aspect ratio; as wide as the pane and no taller than the window allows. */
const frameStyle = (width: number, height: number): React.CSSProperties => ({
  aspectRatio: `${width} / ${height}`,
  width: `min(100%, calc((100vh - ${FRAME_RESERVE}) * ${(width / height).toFixed(4)}))`
})

/** Why the Preview button is off (the pane is only shown for a scanner with a glass). */
const REASON_KEYS = {
  feeder: 'scanPreviewFeeder',
  noGlass: 'scanPreviewNoFormat',
  noFormat: 'scanPreviewNoFormat'
} as const satisfies Record<Exclude<PreviewAvailability, 'ok'>, MessageKey>

/**
 * Preview of the whole glass beside the scan options: the image at the
 * glass aspect ratio with the detected item outlined and its size, or a
 * placeholder with the Preview button.
 */
export function ScanPreviewPane(props: ScanPreviewPaneProps) {
  const { state, availability, canRun, glass, onPreview } = props
  const { t } = useI18n()
  const frame = state.frame
  const ok = availability === 'ok'
  const reason = ok ? null : t(REASON_KEYS[availability])
  const button = (
    <button type="button" className={frame ? 'btn' : 'btn primary'} disabled={!ok || !canRun} title={reason ?? undefined} onClick={onPreview}>
      {t('scanPreviewButton')}
    </button>
  )
  if (!frame) {
    return (
      <aside className="scan-preview-pane" aria-label={t('scanPreviewButton')}>
        <div className="scan-preview-frame scan-preview-empty" style={frameStyle(glass.width, glass.height)}>
          <div className="scan-preview-placeholder">
            <span className="scan-hint">{reason ?? t('scanPreviewHint')}</span>
            {button}
          </div>
        </div>
      </aside>
    )
  }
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
    <aside className="scan-preview-pane" aria-label={t('scanPreviewButton')} data-preview-ms={Math.round(frame.ms)}>
      <div className={state.stale ? 'scan-preview-frame stale' : 'scan-preview-frame'} style={frameStyle(frame.width, frame.height)}>
        <img src={frame.image} alt={t('scanPreviewAlt')} draggable={false} />
        {points && (
          <svg viewBox={`0 0 ${frame.width} ${frame.height}`} preserveAspectRatio="none" aria-hidden="true">
            <polygon className={outlineClass} points={points} />
          </svg>
        )}
      </div>
      <div className="scan-preview-caption" aria-live="polite">
        <span className={d.empty || d.touchesEdge || !d.reliable ? 'scan-hint scan-preview-warn' : 'scan-hint'}>{caption}</span>
        {state.stale && <span className="scan-hint">{t('scanPreviewStale')}</span>}
        {reason && <span className="scan-hint">{reason}</span>}
      </div>
      <div className="scan-preview-actions">{button}</div>
    </aside>
  )
}
