import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MenuItems, menuKeyDown, type MenuItem } from './MenuButton'

interface Props {
  x: number
  y: number
  items: readonly MenuItem[]
  label: string
  onClose(): void
}

/** In-app context menu at a screen position (the app has no native menus); kept inside the window. */
export function ContextMenu({ x, y, items, label, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    setPos({
      left: Math.max(4, Math.min(x, window.innerWidth - width - 4)),
      top: Math.max(4, Math.min(y, window.innerHeight - height - 4))
    })
    el.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()
  }, [x, y])

  useEffect(() => {
    const onPointerDown = (e: PointerEvent): void => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const onOther = (): void => onClose()
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('blur', onOther)
    window.addEventListener('resize', onOther)
    window.addEventListener('wheel', onOther, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('blur', onOther)
      window.removeEventListener('resize', onOther)
      window.removeEventListener('wheel', onOther)
    }
  }, [onClose])

  return (
    <div
      ref={ref}
      className="menu context-menu"
      role="menu"
      aria-label={label}
      style={pos}
      onKeyDown={(e) => menuKeyDown(e, ref.current, onClose)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <MenuItems items={items} onDone={onClose} />
    </div>
  )
}
