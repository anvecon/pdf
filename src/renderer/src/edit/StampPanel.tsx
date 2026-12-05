import { useCallback, useEffect, useRef, useState } from 'react'
import { useI18n, errorText } from '../i18n'
import { Icon } from '../components/Icons'
import type { AnveconApi } from '../../../shared/api'
import type { StampInfo } from '../../../shared/stamps'
import { AddStampDialog } from './AddStampDialog'
import { ConfirmDialog } from './ConfirmDialog'

type StampApi = Pick<
  AnveconApi,
  'listStamps' | 'readStampImage' | 'addStamp' | 'updateStamp' | 'deleteStamp' | 'openImageDialog' | 'readClipboardImage'
>

interface Props {
  api: StampApi
  /** Id of the stamp waiting for a click on a page. */
  armedId: string | null
  onPick(stamp: StampInfo, bytes: Uint8Array): void
  onClose(): void
  onError(text: string): void
  /** Bumped by the parent after it changed a stamp (e.g. remembered width). */
  refreshToken: number
}

interface Entry {
  stamp: StampInfo
  bytes: Uint8Array | null
  url: string | null
}

/** Side panel with saved signatures and stamps: add (file / clipboard), rename, delete, pick to place. */
export function StampPanel({ api, armedId, onPick, onClose, onError, refreshToken }: Props) {
  const { t } = useI18n()
  const [entries, setEntries] = useState<Entry[]>([])
  const [adding, setAdding] = useState<{ bytes: Uint8Array; name: string } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameText, setRenameText] = useState('')
  const [deleting, setDeleting] = useState<StampInfo | null>(null)
  const urlsRef = useRef(new Map<string, { bytes: Uint8Array; url: string }>())

  const fail = useCallback((err: unknown) => onError(t('errorDetail', { message: t('stampError'), detail: errorText(t, err) })), [onError, t])

  const reload = useCallback(async () => {
    try {
      const stamps = await api.listStamps()
      const cache = urlsRef.current
      const next: Entry[] = await Promise.all(
        stamps.map(async (stamp) => {
          let cached = cache.get(stamp.id)
          if (!cached) {
            try {
              const bytes = await api.readStampImage(stamp.id)
              cached = { bytes, url: URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>])) }
              cache.set(stamp.id, cached)
            } catch {
              return { stamp, bytes: null, url: null }
            }
          }
          return { stamp, bytes: cached.bytes, url: cached.url }
        })
      )
      // Forget images of deleted stamps.
      for (const [id, c] of cache) {
        if (!stamps.some((s) => s.id === id)) {
          URL.revokeObjectURL(c.url)
          cache.delete(id)
        }
      }
      setEntries(next)
    } catch (err) {
      fail(err)
    }
  }, [api, fail])

  useEffect(() => {
    void reload()
  }, [reload, refreshToken])

  useEffect(() => {
    const cache = urlsRef.current
    return () => {
      for (const c of cache.values()) URL.revokeObjectURL(c.url)
      cache.clear()
    }
  }, [])

  const addFromFile = async (): Promise<void> => {
    try {
      const picked = await api.openImageDialog(t('stampFileDialogTitle'))
      if (picked) setAdding({ bytes: picked.bytes, name: picked.name.replace(/\.(png|jpe?g)$/i, '') })
    } catch (err) {
      fail(err)
    }
  }
  const addFromClipboard = async (): Promise<void> => {
    try {
      const bytes = await api.readClipboardImage()
      if (bytes) setAdding({ bytes, name: t('stampDefaultName') })
      else onError(t('pasteNoImage'))
    } catch (err) {
      fail(err)
    }
  }

  const commitRename = async (stamp: StampInfo): Promise<void> => {
    setRenaming(null)
    const name = renameText.trim()
    if (!name || name === stamp.name) return
    try {
      await api.updateStamp(stamp.id, { name })
      await reload()
    } catch (err) {
      fail(err)
    }
  }

  return (
    <aside className="stamp-panel" aria-label={t('stampsTitle')}>
      <header className="stamp-header">
        <h2>{t('stampsTitle')}</h2>
        <button className="tb-btn" title={t('close')} aria-label={t('close')} onClick={onClose}>
          <Icon.close />
        </button>
      </header>
      <div className="stamp-actions">
        <button className="btn" onClick={() => void addFromFile()}>
          <Icon.image />
          {t('stampAddFile')}
        </button>
        <button className="btn" onClick={() => void addFromClipboard()}>
          <Icon.clipboard />
          {t('stampAddClipboard')}
        </button>
      </div>
      <p className="stamp-hint">{entries.length === 0 ? t('stampsEmpty') : t('stampsHint')}</p>
      <ul className="stamp-list">
        {entries.map(({ stamp, bytes, url }) => (
          <li key={stamp.id} className={armedId === stamp.id ? 'stamp-item armed' : 'stamp-item'}>
            <button
              className="stamp-pick checker"
              title={t('stampPickTooltip', { name: stamp.name })}
              aria-pressed={armedId === stamp.id}
              disabled={!bytes}
              onClick={() => bytes && onPick(stamp, bytes)}
            >
              {url && <img src={url} alt="" draggable={false} />}
            </button>
            <div className="stamp-row">
              {renaming === stamp.id ? (
                <input
                  className="text-input"
                  value={renameText}
                  autoFocus
                  maxLength={80}
                  aria-label={t('stampName')}
                  onChange={(e) => setRenameText(e.target.value)}
                  onBlur={() => void commitRename(stamp)}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === 'Enter') void commitRename(stamp)
                    else if (e.key === 'Escape') setRenaming(null)
                  }}
                />
              ) : (
                <span className="stamp-name" title={stamp.name}>
                  {stamp.name}
                </span>
              )}
              <button
                className="tb-btn small"
                title={t('stampRename')}
                aria-label={t('stampRename')}
                onClick={() => {
                  setRenameText(stamp.name)
                  setRenaming(stamp.id)
                }}
              >
                <Icon.pencil />
              </button>
              <button className="tb-btn small" title={t('stampDelete')} aria-label={t('stampDelete')} onClick={() => setDeleting(stamp)}>
                <Icon.trash />
              </button>
            </div>
          </li>
        ))}
      </ul>

      {adding && (
        <AddStampDialog
          bytes={adding.bytes}
          defaultName={adding.name}
          onCancel={() => setAdding(null)}
          onSave={async (name, bytes) => {
            try {
              await api.addStamp(name, bytes)
              setAdding(null)
              await reload()
            } catch (err) {
              fail(err)
            }
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={t('stampDeleteTitle')}
          message={t('stampDeleteMessage', { name: deleting.name })}
          confirmLabel={t('stampDelete')}
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            const id = deleting.id
            setDeleting(null)
            api.deleteStamp(id).then(reload, fail)
          }}
        />
      )}
    </aside>
  )
}
