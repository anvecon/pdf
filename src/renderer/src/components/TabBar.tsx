import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { useI18n } from '../i18n'
import { Icon } from './Icons'
import type { TabInfo } from '../state/documentStore'

/** Drag data type of a tab being reordered (never confused with dropped files). */
const TAB_DRAG_TYPE = 'application/x-anvecon-tab'
const UNSAVED_MARK = '•'
/** Scroll step of the arrow buttons, in px. */
const SCROLL_STEP = 160

interface Props {
  tabs: readonly TabInfo[]
  activeId: string | null
  onActivate(id: string): void
  onClose(id: string): void
  /** Moves a tab to position `to` (drag & drop). */
  onMove(id: string, to: number): void
  onContextMenu(id: string, x: number, y: number): void
  onOpen(): void
}

/**
 * Document tabs above the viewer. Tabs shrink down to a minimum width, then
 * the strip scrolls (wheel or arrow buttons). Middle click or × closes a tab;
 * tabs can be reordered by dragging.
 */
export function TabBar({ tabs, activeId, onActivate, onClose, onMove, onContextMenu, onOpen }: Props) {
  const { t } = useI18n()
  const stripRef = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState({ left: false, right: false })
  const [dropAt, setDropAt] = useState<number | null>(null)
  const dragId = useRef<string | null>(null)

  const measure = useCallback(() => {
    const el = stripRef.current
    if (!el) return
    const left = el.scrollLeft > 1
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setOverflow((o) => (o.left === left && o.right === right ? o : { left, right }))
  }, [])

  /** Scrolls the active tab into view (after a switch, an added tab or a narrower window). */
  const revealActive = useCallback(() => {
    stripRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [])

  useLayoutEffect(measure, [measure, tabs])
  useEffect(() => {
    const el = stripRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      revealActive()
      measure()
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [measure, revealActive])

  useEffect(revealActive, [revealActive, activeId, tabs.length])

  const scrollBy = (dx: number): void => stripRef.current?.scrollBy({ left: dx, behavior: 'smooth' })

  /** Insertion index for a drag over tab `index` at `clientX`. */
  const dropIndex = (e: DragEvent<HTMLElement>, index: number): number => {
    const r = e.currentTarget.getBoundingClientRect()
    return e.clientX < r.left + r.width / 2 ? index : index + 1
  }
  const isTabDrag = (e: DragEvent): boolean => Array.from(e.dataTransfer.types).includes(TAB_DRAG_TYPE)

  const onDrop = (e: DragEvent<HTMLElement>, index: number): void => {
    if (!isTabDrag(e)) return
    e.preventDefault()
    e.stopPropagation()
    const id = dragId.current
    const at = dropIndex(e, index)
    setDropAt(null)
    dragId.current = null
    if (!id) return
    const from = tabs.findIndex((tab) => tab.id === id)
    // Removing the tab first shifts later positions one to the left.
    onMove(id, from >= 0 && from < at ? at - 1 : at)
  }

  const onTabKeyDown = (e: KeyboardEvent<HTMLDivElement>, index: number): void => {
    let next = -1
    if (e.key === 'ArrowLeft') next = index - 1
    else if (e.key === 'ArrowRight') next = index + 1
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = tabs.length - 1
    else if (e.key === 'Delete') {
      e.preventDefault()
      onClose(tabs[index]!.id)
      return
    } else return
    e.preventDefault()
    const tab = tabs[Math.max(0, Math.min(next, tabs.length - 1))]
    if (!tab) return
    onActivate(tab.id)
    requestAnimationFrame(() => stripRef.current?.querySelector<HTMLElement>(`[data-tab-id="${tab.id}"]`)?.focus())
  }

  return (
    <div className="tabbar">
      {(overflow.left || overflow.right) && (
        <button className="tabbar-arrow" title={t('scrollTabsLeft')} aria-label={t('scrollTabsLeft')} disabled={!overflow.left} onClick={() => scrollBy(-SCROLL_STEP)}>
          <Icon.chevronLeft />
        </button>
      )}
      <div
        ref={stripRef}
        className="tabbar-strip"
        role="tablist"
        aria-label={t('tabsLabel')}
        onScroll={measure}
        onWheel={(e) => {
          if (e.deltaY === 0 || !stripRef.current) return
          stripRef.current.scrollLeft += e.deltaY
        }}
      >
        {tabs.map((tab, index) => {
          const active = tab.id === activeId
          const name = tab.name || t('untitled')
          return (
            <div
              key={tab.id}
              data-tab-id={tab.id}
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              className={[
                'tab',
                active && 'active',
                tab.dirty && 'dirty',
                dropAt === index && 'drop-before',
                dropAt === index + 1 && index === tabs.length - 1 && 'drop-after'
              ]
                .filter(Boolean)
                .join(' ')}
              title={tab.path ?? name}
              draggable
              onMouseDown={(e) => {
                if (e.button === 0) onActivate(tab.id)
                if (e.button === 1) e.preventDefault() // no autoscroll
              }}
              onAuxClick={(e) => {
                if (e.button !== 1) return
                e.preventDefault()
                onClose(tab.id)
              }}
              onContextMenu={(e) => {
                e.preventDefault()
                onContextMenu(tab.id, e.clientX, e.clientY)
              }}
              onKeyDown={(e) => onTabKeyDown(e, index)}
              onDragStart={(e) => {
                dragId.current = tab.id
                e.dataTransfer.setData(TAB_DRAG_TYPE, tab.id)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={() => {
                dragId.current = null
                setDropAt(null)
              }}
              onDragOver={(e) => {
                if (!isTabDrag(e)) return
                e.preventDefault()
                e.stopPropagation()
                e.dataTransfer.dropEffect = 'move'
                const at = dropIndex(e, index)
                setDropAt((d) => (d === at ? d : at))
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null)
              }}
              onDrop={(e) => onDrop(e, index)}
            >
              <span className="tab-name">{name}</span>
              {tab.dirty && (
                <span className="tab-dirty" aria-hidden="true">
                  {UNSAVED_MARK}
                </span>
              )}
              <button
                className="tab-close"
                tabIndex={-1}
                title={`${t('closeTab')} (${t('shortcutCloseTab')})`}
                aria-label={t('closeTab')}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  onClose(tab.id)
                }}
              >
                <Icon.close />
              </button>
            </div>
          )
        })}
      </div>
      {(overflow.left || overflow.right) && (
        <button className="tabbar-arrow" title={t('scrollTabsRight')} aria-label={t('scrollTabsRight')} disabled={!overflow.right} onClick={() => scrollBy(SCROLL_STEP)}>
          <Icon.chevronRight />
        </button>
      )}
      <button className="tabbar-add" title={t('openTooltip')} aria-label={t('openTooltip')} onClick={onOpen}>
        <Icon.plus />
      </button>
    </div>
  )
}
