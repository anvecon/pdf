/** All user-facing UI strings (Turkish). */
export const t = {
  appName: 'ANVECON PDF',

  open: 'Aç',
  openTitle: 'PDF aç (Ctrl+O)',
  save: 'Kaydet',
  saveTitle: 'Kaydet (Ctrl+S)',
  saveAs: 'Farklı Kaydet',
  saveAsTitle: 'Farklı kaydet (Ctrl+Shift+S)',

  page: 'Sayfa',
  pageOf: (total: number) => `/ ${total}`,
  prevPage: 'Önceki sayfa',
  nextPage: 'Sonraki sayfa',

  zoomIn: 'Yakınlaştır (Ctrl++)',
  zoomOut: 'Uzaklaştır (Ctrl+-)',
  fitWidth: 'Sayfa genişliğine sığdır (Ctrl+0)',
  fitWidthShort: 'Genişliğe sığdır',
  rotate: 'Görünümü döndür',
  thumbnails: 'Küçük resimler',
  toggleThumbnails: 'Küçük resim panelini aç/kapat',
  find: 'Bul (Ctrl+F)',

  findPlaceholder: 'Belgede ara…',
  findPrev: 'Önceki (Shift+Enter)',
  findNext: 'Sonraki (Enter)',
  findClose: 'Kapat (Esc)',
  findNoResults: 'Sonuç yok',
  findSearching: 'Aranıyor…',
  findCount: (current: number, total: number) => `${current} / ${total}`,

  emptyTitle: 'Bir PDF dosyası açın',
  emptyHint: 'Dosyayı buraya sürükleyip bırakın ya da Ctrl+O ile açın.',
  dropHere: 'PDF dosyasını bırakın',
  loading: 'Yükleniyor…',

  errorOpen: 'Dosya açılamadı',
  errorSave: 'Kaydedilemedi',
  errorNotPdf: 'Lütfen bir .pdf dosyası seçin.',
  errorPassword: 'Bu PDF parola korumalı; parola desteği henüz yok.',
  errorInvalid: 'Geçersiz ya da bozuk PDF dosyası.',
  saved: (name: string) => `Kaydedildi: ${name}`,
  untitled: 'Adsız.pdf',
  unsavedMark: '•'
} as const
