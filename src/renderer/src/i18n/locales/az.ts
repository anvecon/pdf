/**
 * Azerbaijani (Azərbaycanca, Latin script) — machine-translated. Native speakers are welcome to review and
 * improve these strings; see ../README.md.
 */
import type { Messages } from '../types'

const az = {
  // Toolbar
  open: 'Aç',
  openTooltip: 'PDF aç (Ctrl+O)',
  openDialogTitle: 'PDF aç',
  save: 'Yadda saxla',
  saveTooltip: 'Yadda saxla (Ctrl+S)',
  saveAs: 'Fərqli saxla',
  saveAsTooltip: 'Fərqli saxla (Ctrl+Shift+S)',
  saveAsDialogTitle: 'Fərqli saxla',
  toggleThumbnails: 'Miniatür panelini göstər/gizlət',
  prevPage: 'Əvvəlki səhifə',
  nextPage: 'Növbəti səhifə',
  pageInput: 'Səhifə nömrəsi',
  pageOf: '/ {total}',
  pageCount: { other: '{count} səhifə' },
  zoomOut: 'Kiçilt (Ctrl+-)',
  zoomIn: 'Böyüt (Ctrl++)',
  fitWidth: 'Səhifə eninə sığdır (Ctrl+0)',
  rotate: 'Görünüşü döndər',
  find: 'Axtar (Ctrl+F)',
  settings: 'Parametrlər',

  // Thumbnail sidebar
  thumbnails: 'Miniatürlər',
  thumbnailPage: 'Səhifə {page}',

  // Find bar
  findPlaceholder: 'Sənəddə axtar…',
  findPrev: 'Əvvəlki (Shift+Enter)',
  findNext: 'Növbəti (Enter)',
  findClose: 'Bağla (Esc)',
  findSearching: 'Axtarılır…',
  findNoResults: 'Nəticə yoxdur',
  findCount: '{current} / {total}',
  findMatches: { other: '{count} nəticə' },

  // Empty state, drag & drop
  emptyTitle: 'PDF faylı açın',
  emptyHint: 'Faylı bura sürüşdürüb buraxın və ya Ctrl+O düyməsini basın.',
  dropHere: 'PDF faylını buraxın',
  loading: 'Yüklənir…',

  // Settings dialog
  language: 'Dil',
  languageSystem: 'Sistem dili ({language})',
  close: 'Bağla',

  // Notifications and errors
  saved: 'Yadda saxlandı: {name}',
  untitled: 'Adsız.pdf',
  errorDetail: '{message}: {detail}',
  errorOpen: 'Fayl açıla bilmədi',
  errorOpenNamed: '{name} açıla bilmədi',
  errorSave: 'Yadda saxlanıla bilmədi',
  errorDropNotPdf: 'Zəhmət olmasa, .pdf faylı seçin.',
  errorPassword: 'Bu PDF parolla qorunur; parol dəstəyi hələ yoxdur.',
  errorInvalid: 'Yanlış və ya zədələnmiş PDF faylı.',
  errorNotPdf: 'Yalnız .pdf faylları dəstəklənir.',
  errorNotFile: 'Etibarlı fayl deyil.',
  errorTooLarge: 'Fayl çox böyükdür.',
  errorInvalidData: 'Yanlış məlumat.'
} satisfies Messages

export default az
