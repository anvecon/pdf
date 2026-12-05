import { useEffect, useRef } from 'react'
import { t } from '../strings'
import { Icon } from '../components/Icons'

interface Props {
  query: string
  onQueryChange(q: string): void
  searching: boolean
  total: number
  current: number
  onNext(): void
  onPrev(): void
  onClose(): void
  focusToken: number
}

export function FindBar({ query, onQueryChange, searching, total, current, onNext, onPrev, onClose, focusToken }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [focusToken])

  let status = ''
  if (query.trim()) status = searching ? t.findSearching : total === 0 ? t.findNoResults : t.findCount(current + 1, total)

  return (
    <div className="find-bar" role="search">
      <Icon.search />
      <input
        ref={inputRef}
        value={query}
        placeholder={t.findPlaceholder}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (e.shiftKey) onPrev()
            else onNext()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            onClose()
          }
        }}
      />
      <span className="find-status">{status}</span>
      <button className="tb-btn" title={t.findPrev} onClick={onPrev} disabled={total === 0}>
        <Icon.prev />
      </button>
      <button className="tb-btn" title={t.findNext} onClick={onNext} disabled={total === 0}>
        <Icon.next />
      </button>
      <button className="tb-btn" title={t.findClose} onClick={onClose}>
        <Icon.close />
      </button>
    </div>
  )
}
