/**
 * Uzbek (Oʻzbekcha, Latin script) — machine-translated. Native speakers are welcome to review and
 * improve these strings; see ../README.md.
 */
import type { Messages } from '../types'

const uz = {
  // Toolbar
  open: 'Ochish',
  openTooltip: 'PDF ochish (Ctrl+O)',
  openDialogTitle: 'PDF ochish',
  save: 'Saqlash',
  saveTooltip: 'Saqlash (Ctrl+S)',
  saveAs: 'Boshqacha saqlash',
  saveAsTooltip: 'Boshqacha saqlash (Ctrl+Shift+S)',
  saveAsDialogTitle: 'Boshqacha saqlash',
  toggleThumbnails: 'Eskizlar panelini koʻrsatish/yashirish',
  prevPage: 'Oldingi sahifa',
  nextPage: 'Keyingi sahifa',
  pageInput: 'Sahifa raqami',
  pageOf: '/ {total}',
  pageCount: { other: '{count} sahifa' },
  zoomOut: 'Kichraytirish (Ctrl+-)',
  zoomIn: 'Kattalashtirish (Ctrl++)',
  fitWidth: 'Sahifa kengligiga moslash (Ctrl+0)',
  rotate: 'Koʻrinishni burish',
  find: 'Qidirish (Ctrl+F)',
  settings: 'Sozlamalar',

  // Thumbnail sidebar
  thumbnails: 'Eskizlar',
  thumbnailPage: '{page}-sahifa',

  // Find bar
  findPlaceholder: 'Hujjatdan qidirish…',
  findPrev: 'Oldingi (Shift+Enter)',
  findNext: 'Keyingi (Enter)',
  findClose: 'Yopish (Esc)',
  findSearching: 'Qidirilmoqda…',
  findNoResults: 'Natija yoʻq',
  findCount: '{current} / {total}',
  findMatches: { other: '{count} ta natija' },

  // Empty state, drag & drop
  emptyTitle: 'PDF faylni oching',
  emptyHint: 'Faylni shu yerga sudrab olib keling yoki Ctrl+O tugmasini bosing.',
  dropHere: 'PDF faylni qoʻyib yuboring',
  loading: 'Yuklanmoqda…',

  // Settings dialog
  language: 'Til',
  languageSystem: 'Tizim tili ({language})',
  close: 'Yopish',

  // Editing and view menu
  undo: 'Ortga qaytarish (Ctrl+Z)',
  redo: 'Qayta bajarish (Ctrl+Y)',
  rotateLeft: 'Chapga burish: tanlangan sahifalar yoki joriy sahifa',
  rotateRight: 'Oʻngga burish: tanlangan sahifalar yoki joriy sahifa',
  viewMenu: 'Koʻrinish',
  pageLayout: 'Sahifalar joylashuvi',
  layoutSingle: 'Bitta sahifa',
  layoutTwo: 'Yonma-yon ikki sahifa',
  layoutFour: 'Toʻrt sahifa',
  coverPage: 'Muqova alohida',
  rotateViewHint: 'Faqat ekranda; fayl oʻzgarmaydi',

  // Page selection
  selectionCount: { other: '{count} ta sahifa tanlandi' },
  clearSelection: 'Tanlovni tozalash (Esc)',

  // Unsaved changes dialog
  unsavedTitle: 'Saqlanmagan oʻzgarishlar',
  unsavedMessage: '“{name}” faylidagi oʻzgarishlar saqlansinmi?',
  dontSave: 'Saqlamaslik',
  cancel: 'Bekor qilish',

  // Notifications and errors
  saved: 'Saqlandi: {name}',
  untitled: 'Nomsiz.pdf',
  errorDetail: '{message}: {detail}',
  errorOpen: 'Faylni ochib boʻlmadi',
  errorOpenNamed: '{name} ochilmadi',
  errorSave: 'Saqlab boʻlmadi',
  errorEdit: 'Oʻzgarishni qoʻllab boʻlmadi',
  errorDropNotPdf: 'Iltimos, .pdf faylni tanlang.',
  errorPassword: 'Bu PDF parol bilan himoyalangan; parollar hozircha qoʻllab-quvvatlanmaydi.',
  errorInvalid: 'Yaroqsiz yoki shikastlangan PDF fayl.',
  errorNotPdf: 'Faqat .pdf fayllar qoʻllab-quvvatlanadi.',
  errorNotFile: 'Yaroqli fayl emas.',
  errorTooLarge: 'Fayl juda katta.',
  errorInvalidData: 'Yaroqsiz maʼlumot.'
} satisfies Messages

export default uz
