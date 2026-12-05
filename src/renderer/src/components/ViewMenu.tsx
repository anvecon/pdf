import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useI18n } from '../i18n'
import type { SimpleKey } from '../i18n/types'
import type { PageLayoutMode } from '../viewer/layout'
import { Icon } from './Icons'

interface Props {
  disabled: boolean
  mode: PageLayoutMode
  coverAlone: boolean
  /** Extra view-only rotation in degrees. */
  viewRotation: number
  onModeChange(mode: PageLayoutMode): void
  onCoverChange(coverAlone: boolean): void
  onRotateView(): void
}

const MODES: { mode: PageLayoutMode; label: SimpleKey; icon: () => ReactNode }[] = [
  { mode: 'single', label: 'layoutSingle', icon: Icon.layoutSingle },
  { mode: 'two', label: 'layoutTwo', icon: Icon.layoutTwo },
  { mode: 'four', label: 'layoutFour', icon: Icon.layoutFour }
]

/** Toolbar dropdown with the page layout modes and the view-only rotation. */
export function ViewMenu({ disabled, mode, coverAlone, viewRotation, onModeChange, onCoverChange, onRotateView }: Props) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onBlur = (): void => setOpen(false)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('blur', onBlur)
    menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [open])

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  const close = (): void => {
    setOpen(false)
    buttonRef.current?.focus()
  }

  const onMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [])
    const i = items.indexOf(document.activeElement as HTMLElement)
    const focus = (k: number): void => items[(k + items.length) % items.length]?.focus()
    if (e.key === 'ArrowDown') focus(i + 1)
    else if (e.key === 'ArrowUp') focus(i - 1)
    else if (e.key === 'Home') focus(0)
    else if (e.key === 'End') focus(items.length - 1)
    else if (e.key === 'Escape') close()
    else if (e.key === 'Tab') setOpen(false)
    else return
    if (e.key !== 'Tab') e.preventDefault()
    e.stopPropagation()
  }

  const current = MODES.find((m) => m.mode === mode) ?? MODES[0]!

  return (
    <div className="menu-root" ref={rootRef}>
      <button
        ref={buttonRef}
        className="tb-btn menu-button"
        title={t('viewMenu')}
        aria-label={t('viewMenu')}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        {current.icon()}
        <Icon.chevronDown />
      </button>
      {open && (
        <div ref={menuRef} className="menu" role="menu" aria-label={t('viewMenu')} onKeyDown={onMenuKeyDown}>
          <div className="menu-heading" role="presentation">
            {t('pageLayout')}
          </div>
          {MODES.map((m) => (
            <button
              key={m.mode}
              className="menu-item"
              role="menuitemradio"
              aria-checked={mode === m.mode}
              onClick={() => {
                onModeChange(m.mode)
                close()
              }}
            >
              <span className="menu-check">{mode === m.mode && <Icon.check />}</span>
              {m.icon()}
              <span className="menu-label">{t(m.label)}</span>
            </button>
          ))}
          <button
            className="menu-item"
            role="menuitemcheckbox"
            aria-checked={coverAlone}
            disabled={mode !== 'two'}
            onClick={() => onCoverChange(!coverAlone)}
          >
            <span className="menu-check">{coverAlone && <Icon.check />}</span>
            <Icon.cover />
            <span className="menu-label">{t('coverPage')}</span>
          </button>
          <div className="menu-separator" role="separator" />
          <button
            className="menu-item"
            role="menuitem"
            onClick={onRotateView}
          >
            <span className="menu-check" />
            <Icon.rotate />
            <span className="menu-label">
              {t('rotate')}
              <span className="menu-hint">{t('rotateViewHint')}</span>
            </span>
            {viewRotation !== 0 && <span className="menu-badge">{viewRotation}°</span>}
          </button>
        </div>
      )}
    </div>
  )
}
