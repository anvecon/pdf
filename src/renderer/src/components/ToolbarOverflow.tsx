import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { MenuButton, type MenuItem } from '../edit/MenuButton'
import { fitToolbar, initialLayout, sameLayout, type ToolbarLayout, type ToolbarMetrics, type ToolbarModel } from './toolbarLayout'

/**
 * Measures the toolbar and picks its layout (see toolbarLayout.ts).
 *
 * The toolbar renders a hidden measuring row (`measureRef`) with every item at
 * full size: one child per item with `data-m="<id>"`, labelled items also as
 * `data-m="<id>:compact"`, plus `data-m="sep"`, `data-m="more"` and, if the
 * last group starts with a fixed element, `data-m="lead"`. Its content
 * never depends on the chosen layout, so there is no feedback loop. A
 * ResizeObserver on the toolbar and on every measured child re-fits when the
 * window, the language or a text (page count) changes; the update is flushed
 * synchronously, before paint, so the toolbar never shows an overlapping frame.
 */
export function useToolbarFit<Id extends string>(model: ToolbarModel<Id>) {
  const toolbarRef = useRef<HTMLElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<ToolbarLayout<Id>>(initialLayout)

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current
    const row = measureRef.current
    if (!toolbar || !row) return
    const update = (): void => {
      const next = fitToolbar(model, readMetrics(toolbar, row))
      setLayout((prev) => (sameLayout(prev, next) ? prev : next))
    }
    update()
    const observer = new ResizeObserver(() => flushSync(update))
    observer.observe(toolbar)
    // The row itself catches children added later (the TEST badge); each child catches width changes.
    observer.observe(row)
    for (const child of Array.from(row.children)) observer.observe(child)
    return () => observer.disconnect()
  }, [model])

  return { layout, toolbarRef, measureRef }
}

/** Rounding headroom so sub-pixel widths never make neighbours touch. */
const SAFETY_PX = 2

function readMetrics(toolbar: HTMLElement, row: HTMLElement): ToolbarMetrics {
  const full: Record<string, number> = {}
  const compact: Record<string, number> = {}
  let separator = 0
  let more = 0
  let lead = 0
  for (const el of Array.from(row.querySelectorAll<HTMLElement>(':scope > [data-m]'))) {
    const width = el.getBoundingClientRect().width
    const [id = '', variant] = (el.dataset.m ?? '').split(':')
    if (id === 'sep') separator = width
    else if (id === 'more') more = width
    else if (id === 'lead') lead = width
    else if (variant === 'compact') compact[id] = width
    else full[id] = width
  }
  const style = getComputedStyle(toolbar)
  const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
  return {
    full,
    compact,
    separator,
    more,
    lead,
    itemGap: parseFloat(getComputedStyle(row).columnGap) || 0,
    groupGap: parseFloat(style.columnGap) || 0,
    available: toolbar.clientWidth - padding - SAFETY_PX
  }
}

function MoreIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.7" />
      <circle cx="12" cy="12" r="1.7" />
      <circle cx="19" cy="12" r="1.7" />
    </svg>
  )
}

/** The "More" (⋯) button at the end of the toolbar with the items that did not fit. */
export function ToolbarOverflow({ label, items }: { label: string; items: readonly MenuItem[] }) {
  return <MenuButton label={label} icon={MoreIcon} chevron={false} menuClassName="menu-end tb-overflow-menu" items={items} />
}
