import { useEffect, useState } from 'react'
import type { ScanDocType } from '../../../shared/scan'
import { Icon } from '../components/Icons'
import { useI18n } from '../i18n'
import { previewDocPage, type DocItem } from './scanDocCanvas'
import { docLayout, itemLabel, itemWarning } from './scanDocFlow'
import { canRemovePending } from './scanPane'
import type { LayoutMode } from './scanLayout'

/** Width of a page preview (px). */
const PREVIEW_WIDTH = 150

/**
 * Layout review of ID card / passport scans: the composed A4 pages as small
 * previews, and per item a quarter turn either way, remove, and a warning
 * when its outline was not found clearly. ID card sides pair up by order,
 * so there only the last item can be removed (see canRemovePending).
 */
export function DocReview(props: {
  docType: Exclude<ScanDocType, 'standard'>
  items: readonly DocItem[]
  mode: LayoutMode
  onTurn(id: number, direction: 1 | -1): void
  onRemove(id: number): void
}) {
  const { docType, items, mode, onTurn, onRemove } = props
  const { t } = useI18n()
  const pages = docLayout(items, mode)
  const [urls, setUrls] = useState<string[]>([])
  useEffect(() => {
    let stale = false
    const made: string[] = []
    void (async () => {
      for (const page of docLayout(items, mode)) {
        const url = await previewDocPage(page, items, PREVIEW_WIDTH)
        if (stale) {
          URL.revokeObjectURL(url)
          return
        }
        made.push(url)
      }
      if (!stale) setUrls([...made])
    })()
    return () => {
      stale = true
      made.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [items, mode])

  return (
    <div className="scan-review scan-doc-review" role="status">
      <div>{t('scanLayoutReview')}</div>
      <ul className="scan-doc-pages">
        {pages.map((page, i) => (
          <li key={i}>
            {urls[i] ? <img src={urls[i]} alt={t('scanLayoutPage', { page: i + 1 })} /> : <span className="scan-doc-page-img" />}
            <span className="scan-hint">
              {t('scanLayoutPage', { page: i + 1 })}
              {page.reduced && <span className="scan-error"> · {t('scanLayoutReduced')}</span>}
            </span>
          </li>
        ))}
      </ul>
      <ul className="scan-doc-items">
        {items.map((item, i) => {
          const label = itemLabel(docType, i)
          const text = label.key === 'scanItemCardSide' ? t(label.key, { card: label.card, side: label.side }) : t(label.key, { page: label.page })
          const warning = itemWarning(item.detection)
          return (
            <li key={item.id}>
              <span className="scan-doc-item-name">{text}</span>
              <button type="button" className="btn scan-icon-btn" title={t('scanItemRotateLeft')} aria-label={`${text}: ${t('scanItemRotateLeft')}`} onClick={() => onTurn(item.id, -1)}>
                <Icon.rotateLeft />
              </button>
              <button type="button" className="btn scan-icon-btn" title={t('scanItemRotateRight')} aria-label={`${text}: ${t('scanItemRotateRight')}`} onClick={() => onTurn(item.id, 1)}>
                <Icon.rotateRight />
              </button>
              {canRemovePending(docType, i, items.length) && (
                <button type="button" className="btn scan-icon-btn" title={t('scanItemRemove')} aria-label={`${text}: ${t('scanItemRemove')}`} onClick={() => onRemove(item.id)}>
                  <Icon.trash />
                </button>
              )}
              {warning && <span className="scan-error scan-doc-warning">{t(warning)}</span>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
