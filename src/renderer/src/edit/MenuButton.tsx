import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Icon } from '../components/Icons'

export interface MenuEntry {
  kind?: 'item'
  label: string
  /** Shortcut shown on the right (e.g. "Del"). */
  shortcut?: string
  icon?: () => ReactNode
  disabled?: boolean
  danger?: boolean
  /** Toggle state; shown as a check mark and exposed as a menu checkbox. */
  checked?: boolean
  /** Tooltip. */
  title?: string
  onSelect(): void
}
export type MenuItem = MenuEntry | { kind: 'separator' } | { kind: 'heading'; label: string }

/** Keyboard navigation shared by dropdown and context menus. */
export function menuKeyDown(e: KeyboardEvent<HTMLElement>, menu: HTMLElement | null, close: () => void): void {
  const items = Array.from(menu?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [])
  const i = items.indexOf(document.activeElement as HTMLElement)
  const focus = (k: number): void => items[(k + items.length) % items.length]?.focus()
  if (e.key === 'ArrowDown') focus(i + 1)
  else if (e.key === 'ArrowUp') focus(i - 1)
  else if (e.key === 'Home') focus(0)
  else if (e.key === 'End') focus(items.length - 1)
  else if (e.key === 'Escape') close()
  else if (e.key === 'Tab') close()
  else return
  if (e.key !== 'Tab') e.preventDefault()
  e.stopPropagation()
}

/** Renders menu entries (used by dropdowns and the context menu). */
export function MenuItems({ items, onDone }: { items: readonly MenuItem[]; onDone(): void }) {
  return (
    <>
      {items.map((item, i) => {
        if (item.kind === 'separator') return <div key={i} className="menu-separator" role="separator" />
        if (item.kind === 'heading')
          return (
            <div key={i} className="menu-heading" role="presentation">
              {item.label}
            </div>
          )
        return (
          <button
            key={i}
            className={item.danger ? 'menu-item danger' : 'menu-item'}
            role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={item.checked}
            title={item.title}
            disabled={item.disabled}
            onClick={() => {
              onDone()
              item.onSelect()
            }}
          >
            <span className="menu-icon">{item.icon?.()}</span>
            <span className="menu-label">{item.label}</span>
            {item.shortcut && <span className="menu-shortcut">{item.shortcut}</span>}
            {item.checked !== undefined && <span className="menu-checkmark">{item.checked && <Icon.check />}</span>}
          </button>
        )
      })}
    </>
  )
}

interface Props {
  label: string
  icon: () => ReactNode
  disabled?: boolean
  items: readonly MenuItem[]
  /** Show the dropdown chevron after the icon (default true). */
  chevron?: boolean
  /** Extra classes for the dropdown (e.g. `menu-end` to align it to the button's end). */
  menuClassName?: string
}

/** Icon toolbar button with a dropdown menu (same look as the View menu). */
export function MenuButton({ label, icon, disabled, items, chevron = true, menuClassName }: Props) {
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
    menuRef.current?.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')?.focus()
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

  return (
    <div className="menu-root" ref={rootRef}>
      <button
        ref={buttonRef}
        className={chevron ? 'tb-btn menu-button' : 'tb-btn menu-button icon-only'}
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        {icon()}
        {chevron && <Icon.chevronDown />}
      </button>
      {open && (
        <div ref={menuRef} className={menuClassName ? `menu ${menuClassName}` : 'menu'} role="menu" aria-label={label} onKeyDown={(e) => menuKeyDown(e, menuRef.current, close)}>
          <MenuItems items={items} onDone={() => setOpen(false)} />
        </div>
      )}
    </div>
  )
}
