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

  // Editing and view menu
  undo: 'Geri al (Ctrl+Z)',
  redo: 'Təkrarla (Ctrl+Y)',
  rotateLeft: 'Sola döndər: seçilmiş səhifələr və ya cari səhifə',
  rotateRight: 'Sağa döndər: seçilmiş səhifələr və ya cari səhifə',
  viewMenu: 'Görünüş',
  pageLayout: 'Səhifə düzümü',
  layoutSingle: 'Tək səhifə',
  layoutTwo: 'Yan-yana iki səhifə',
  layoutFour: 'Dörd səhifə',
  coverPage: 'Üz qabığı ayrıca',
  rotateViewHint: 'Yalnız ekranda; fayl dəyişmir',

  // Page selection
  selectionCount: { other: '{count} səhifə seçilib' },
  clearSelection: 'Seçimi təmizlə (Esc)',

  // Unsaved changes dialog
  unsavedTitle: 'Yadda saxlanmamış dəyişikliklər',
  unsavedMessage: '“{name}” faylındakı dəyişikliklər yadda saxlanılsın?',
  dontSave: 'Yadda saxlama',
  cancel: 'Ləğv et',

  // Notifications and errors
  saved: 'Yadda saxlandı: {name}',
  untitled: 'Adsız.pdf',
  errorDetail: '{message}: {detail}',
  errorOpen: 'Fayl açıla bilmədi',
  errorOpenNamed: '{name} açıla bilmədi',
  errorSave: 'Yadda saxlanıla bilmədi',
  errorEdit: 'Dəyişiklik tətbiq edilə bilmədi',
  errorDropNotPdf: 'Zəhmət olmasa, .pdf faylı seçin.',
  errorPassword: 'Bu PDF parolla qorunur; parol dəstəyi hələ yoxdur.',
  errorInvalid: 'Yanlış və ya zədələnmiş PDF faylı.',
  errorNotPdf: 'Yalnız .pdf faylları dəstəklənir.',
  errorNotFile: 'Etibarlı fayl deyil.',
  errorTooLarge: 'Fayl çox böyükdür.',
  errorInvalidData: 'Yanlış məlumat.',

  // Print dialog
  print: 'Çap et',
  printTooltip: 'Çap et (Ctrl+P)',
  printDialogTitle: 'Çap et',
  printPrinter: 'Printer',
  printPrinterDefault: '{name} (standart)',
  printNoPrinters: 'Printer tapılmadı',
  printLoadingPrinters: 'Printerlər axtarılır…',
  printCopies: 'Nüsxə',
  printCollate: 'Nüsxələri ardıcıl çap et',
  printPages: 'Səhifələr',
  printRangeAll: 'Bütün səhifələr',
  printRangeCurrent: 'Cari səhifə ({page})',
  printRangeSelection: 'Seçilmiş səhifələr ({pages})',
  printRangeCustom: 'Xüsusi',
  printRangePlaceholder: 'məs. 1-3, 5, 8-',
  printRangeErrorEmpty: 'Çap ediləcək səhifələri daxil edin',
  printRangeErrorSyntax: 'Yanlış daxiletmə: “{token}”',
  printRangeErrorOutOfRange: 'Səhifə aralıqdan kənardır: “{token}” (1–{total})',
  printPaper: 'Kağız ölçüsü',
  printPaperPrinter: 'Printerin standartı ({paper})',
  printPaperPrinterUnknown: 'Printerin standartı',
  printScale: 'Miqyas',
  printScaleFit: 'Kağıza sığdır',
  printScaleShrink: 'Böyük səhifələri kiçilt',
  printScaleActual: 'Həqiqi ölçü (100%)',
  printScaleCustom: 'Xüsusi',
  printScalePercent: 'Faizlə miqyas',
  printOrientation: 'İstiqamət',
  printOrientationAuto: 'Avtomatik (səhifəyə görə)',
  printOrientationPortrait: 'Şaquli',
  printOrientationLandscape: 'Üfüqi',
  printColorMode: 'Rəng',
  printColor: 'Rəngli',
  printGrayscale: 'Boz tonlar',
  printDuplex: 'İkitərəfli',
  printDuplexSimplex: 'Birtərəfli',
  printDuplexLong: 'Uzun kənardan çevir',
  printDuplexShort: 'Qısa kənardan çevir',
  printDuplexUnsupported: 'Bu printer ikitərəfli çapı dəstəkləməyə bilər.',
  printPreview: 'Önbaxış',
  printPaperSizeMm: '{width} × {height} mm',
  printSheetCount: { other: '{count} vərəq' },
  printClipped: 'Səhifənin bir hissəsi kağızdan kənarda qalır və çap olunmayacaq.',
  printPreparing: 'Səhifə {current} / {total} hazırlanır…',
  printSending: 'Printerə göndərilir…',
  printSystemDialog: 'Sistem pəncərəsi…',
  printSystemDialogTooltip: 'Windows çap pəncərəsi ilə çap et (printerə xas ayarlar)',
  printButton: 'Çap et',
  printError: 'Çap alınmadı: {message}',
  printSent: 'Printerə göndərildi: {printer}',
  printErrInvalid: 'Yanlış çap ayarları',
  printErrPrinterNotFound: 'Printer tapılmadı',
  printErrLoad: 'Sənəd çapa hazırlana bilmədi',
  printErrFailed: 'Çap alınmadı',
  printErrBusy: 'Başqa çap işi göndərilir'
} satisfies Messages

export default az
