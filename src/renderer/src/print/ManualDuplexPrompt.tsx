import { useEffect, useId, useRef } from 'react'
import { useI18n } from '../i18n'

export interface ManualDuplexPromptProps {
  edge: 'long' | 'short'
  /** The last sheet gets a blank back (odd page count). */
  blankBack: boolean
  onContinue(): void
  onCancel(): void
}

/**
 * Between the two passes of manual two-sided printing: how to turn the stack
 * over, and what the finished sheets look like for the chosen binding edge.
 *
 * The physical turn is the same for both edges (over the long side, like a
 * book page, top edge staying where it was); for short-edge binding the backs
 * are printed turned 180° (see src/core/print/duplex.ts).
 */
export function ManualDuplexPrompt({ edge, blankBack, onContinue, onCancel }: ManualDuplexPromptProps) {
  const { t } = useI18n()
  const titleId = useId()
  const continueRef = useRef<HTMLButtonElement>(null)
  useEffect(() => continueRef.current?.focus(), [])

  return (
    <section className="print-flip" role="alertdialog" aria-labelledby={titleId} aria-describedby={`${titleId}-text`}>
      <h3 id={titleId}>{t('printManualFlipTitle')}</h3>
      <p id={`${titleId}-text`}>{t('printManualFlipText')}</p>
      <div className="print-flip-diagrams">
        <figure>
          <FlipDiagram top={t('printManualTop')} />
          <figcaption>{t('printManualDiagram')}</figcaption>
        </figure>
        <figure>
          <ResultDiagram edge={edge} />
          <figcaption>{edge === 'long' ? t('printManualFlipLong') : t('printManualFlipShort')}</figcaption>
        </figure>
      </div>
      {blankBack && <p className="print-hint">{t('printManualOddNote')}</p>}
      <p className="print-hint">{t('printManualFlipHint')}</p>
      <div className="print-buttons">
        <button type="button" className="btn" onClick={onCancel}>
          {t('cancel')}
        </button>
        <button ref={continueRef} type="button" className="btn btn-primary" onClick={onContinue}>
          {t('printManualContinue')}
        </button>
      </div>
    </section>
  )
}

/** Printed stack (front "1" up) turned over around its long side; the top edge stays at the top. */
function FlipDiagram({ top }: { top: string }) {
  return (
    <svg className="print-flip-svg" viewBox="0 0 240 150" aria-hidden="true">
      <defs>
        <marker id="flip-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill="currentColor" />
        </marker>
      </defs>
      {/* Front side up */}
      <rect x="20" y="30" width="64" height="90" rx="3" className="sheet sheet-front" />
      <text x="52" y="85" className="sheet-num">1</text>
      <path d="M52 24 V8" className="edge-arrow" markerEnd="url(#flip-arrow)" />
      <text x="60" y="16" className="sheet-label">{top}</text>
      {/* Turn over around the long (vertical) side */}
      <path d="M92 70 C 110 40, 130 40, 148 70" className="flip-arrow" markerEnd="url(#flip-arrow)" />
      <path d="M120 30 V118" className="axis" />
      {/* Blank back side up, top edge still at the top */}
      <rect x="156" y="30" width="64" height="90" rx="3" className="sheet sheet-back" />
      <path d="M188 24 V8" className="edge-arrow" markerEnd="url(#flip-arrow)" />
      <text x="196" y="16" className="sheet-label">{top}</text>
    </svg>
  )
}

/** Finished sheet: front "1" and back "2", turned like a book (long edge) or a calendar (short edge). */
function ResultDiagram({ edge }: { edge: 'long' | 'short' }) {
  if (edge === 'long') {
    return (
      <svg className="print-flip-svg" viewBox="0 0 240 150" aria-hidden="true">
        <rect x="52" y="30" width="64" height="90" rx="3" className="sheet sheet-front" />
        <text x="84" y="85" className="sheet-num">1</text>
        <rect x="124" y="30" width="64" height="90" rx="3" className="sheet sheet-front" />
        <text x="156" y="85" className="sheet-num">2</text>
        <path d="M120 24 V126" className="hinge" />
      </svg>
    )
  }
  return (
    <svg className="print-flip-svg" viewBox="0 0 240 150" aria-hidden="true">
      <rect x="92" y="2" width="56" height="70" rx="3" className="sheet sheet-front" />
      <text x="120" y="47" className="sheet-num">2</text>
      <rect x="92" y="78" width="56" height="70" rx="3" className="sheet sheet-front" />
      <text x="120" y="123" className="sheet-num">1</text>
      <path d="M84 75 H156" className="hinge" />
    </svg>
  )
}
