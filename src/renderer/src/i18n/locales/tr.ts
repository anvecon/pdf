/**
 * Turkish (source locale). This file defines the set of message keys: every
 * other locale must provide exactly these keys (see ../types.ts).
 *
 * - `{name}` is a placeholder filled in by `t(key, { name })`.
 * - An object `{ one, few, many, other, ... }` is a plural message; `{count}`
 *   selects the form via Intl.PluralRules. Turkish needs only `other`.
 */
const tr = {
  // Toolbar
  open: 'Aç',
  openTooltip: 'PDF aç (Ctrl+O)',
  openDialogTitle: 'PDF Aç',
  save: 'Kaydet',
  saveTooltip: 'Kaydet (Ctrl+S)',
  saveAs: 'Farklı Kaydet',
  saveAsTooltip: 'Farklı kaydet (Ctrl+Shift+S)',
  saveAsDialogTitle: 'Farklı Kaydet',
  toggleThumbnails: 'Küçük resim panelini aç/kapat',
  prevPage: 'Önceki sayfa',
  nextPage: 'Sonraki sayfa',
  pageInput: 'Sayfa numarası',
  pageOf: '/ {total}',
  pageCount: { other: '{count} sayfa' },
  zoomOut: 'Uzaklaştır (Ctrl+-)',
  zoomIn: 'Yakınlaştır (Ctrl++)',
  fitWidth: 'Sayfa genişliğine sığdır (Ctrl+0)',
  rotate: 'Görünümü döndür',
  find: 'Bul (Ctrl+F)',
  settings: 'Ayarlar',

  // Thumbnail sidebar
  thumbnails: 'Küçük resimler',
  thumbnailPage: 'Sayfa {page}',

  // Find bar
  findPlaceholder: 'Belgede ara…',
  findPrev: 'Önceki (Shift+Enter)',
  findNext: 'Sonraki (Enter)',
  findClose: 'Kapat (Esc)',
  findSearching: 'Aranıyor…',
  findNoResults: 'Sonuç yok',
  findCount: '{current} / {total}',
  findMatches: { other: '{count} sonuç' },

  // Empty state, drag & drop
  emptyTitle: 'Bir PDF dosyası açın',
  emptyHint: 'Dosyayı buraya sürükleyip bırakın ya da Ctrl+O ile açın.',
  dropHere: 'PDF dosyasını bırakın',
  loading: 'Yükleniyor…',

  // Settings dialog
  language: 'Dil',
  languageSystem: 'Sistem dili ({language})',
  close: 'Kapat',

  // Editing and view menu
  undo: 'Geri al (Ctrl+Z)',
  redo: 'Yinele (Ctrl+Y)',
  rotateLeft: 'Sola döndür: seçili sayfalar ya da geçerli sayfa',
  rotateRight: 'Sağa döndür: seçili sayfalar ya da geçerli sayfa',
  viewMenu: 'Görünüm',
  pageLayout: 'Sayfa düzeni',
  layoutSingle: 'Tek sayfa',
  layoutTwo: 'İki sayfa yan yana',
  layoutFour: 'Dört sayfa',
  coverPage: 'Kapak sayfası ayrı',
  rotateViewHint: 'Yalnız ekranda; dosya değişmez',

  // Page selection
  selectionCount: { other: '{count} sayfa seçili' },
  clearSelection: 'Seçimi temizle (Esc)',

  // Unsaved changes dialog
  unsavedTitle: 'Kaydedilmemiş değişiklikler',
  unsavedMessage: '“{name}” dosyasındaki değişiklikler kaydedilsin mi?',
  dontSave: 'Kaydetme',
  cancel: 'Vazgeç',

  // Notifications and errors
  saved: 'Kaydedildi: {name}',
  untitled: 'Adsız.pdf',
  errorDetail: '{message}: {detail}',
  errorOpen: 'Dosya açılamadı',
  errorOpenNamed: '{name} açılamadı',
  errorSave: 'Kaydedilemedi',
  errorEdit: 'Değişiklik uygulanamadı',
  errorDropNotPdf: 'Lütfen bir .pdf dosyası seçin.',
  errorPassword: 'Bu PDF parola korumalı; parola desteği henüz yok.',
  errorInvalid: 'Geçersiz ya da bozuk PDF dosyası.',
  errorNotPdf: 'Yalnızca .pdf dosyaları desteklenir.',
  errorNotFile: 'Geçerli bir dosya değil.',
  errorTooLarge: 'Dosya çok büyük.',
  errorInvalidData: 'Geçersiz veri.'
} as const

export default tr
