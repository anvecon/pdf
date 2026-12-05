/**
 * Ukrainian (Українська) — machine-translated. Native speakers are welcome to review and
 * improve these strings; see ../README.md.
 */
import type { Messages } from '../types'

const uk = {
  // Toolbar
  open: 'Відкрити',
  openTooltip: 'Відкрити PDF (Ctrl+O)',
  openDialogTitle: 'Відкрити PDF',
  save: 'Зберегти',
  saveTooltip: 'Зберегти (Ctrl+S)',
  saveAs: 'Зберегти як',
  saveAsTooltip: 'Зберегти як (Ctrl+Shift+S)',
  saveAsDialogTitle: 'Зберегти як',
  toggleThumbnails: 'Показати/сховати мініатюри',
  prevPage: 'Попередня сторінка',
  nextPage: 'Наступна сторінка',
  pageInput: 'Номер сторінки',
  pageOf: '/ {total}',
  pageCount: { one: '{count} сторінка', few: '{count} сторінки', many: '{count} сторінок', other: '{count} сторінки' },
  zoomOut: 'Зменшити (Ctrl+-)',
  zoomIn: 'Збільшити (Ctrl++)',
  fitWidth: 'За шириною сторінки (Ctrl+0)',
  rotate: 'Повернути вигляд',
  find: 'Знайти (Ctrl+F)',
  settings: 'Налаштування',

  // Thumbnail sidebar
  thumbnails: 'Мініатюри',
  thumbnailPage: 'Сторінка {page}',

  // Find bar
  findPlaceholder: 'Пошук у документі…',
  findPrev: 'Попередній (Shift+Enter)',
  findNext: 'Наступний (Enter)',
  findClose: 'Закрити (Esc)',
  findSearching: 'Пошук…',
  findNoResults: 'Немає збігів',
  findCount: '{current} / {total}',
  findMatches: { one: '{count} збіг', few: '{count} збіги', many: '{count} збігів', other: '{count} збігу' },

  // Empty state, drag & drop
  emptyTitle: 'Відкрийте PDF-файл',
  emptyHint: 'Перетягніть файл сюди або натисніть Ctrl+O.',
  dropHere: 'Відпустіть PDF-файл',
  loading: 'Завантаження…',

  // Settings dialog
  language: 'Мова',
  languageSystem: 'Мова системи ({language})',
  close: 'Закрити',

  // Editing and view menu
  undo: 'Скасувати (Ctrl+Z)',
  redo: 'Повторити (Ctrl+Y)',
  rotateLeft: 'Повернути ліворуч: вибрані сторінки або поточну',
  rotateRight: 'Повернути праворуч: вибрані сторінки або поточну',
  viewMenu: 'Вигляд',
  pageLayout: 'Розташування сторінок',
  layoutSingle: 'Одна сторінка',
  layoutTwo: 'Дві сторінки поруч',
  layoutFour: 'Чотири сторінки',
  coverPage: 'Обкладинка окремо',
  rotateViewHint: 'Лише на екрані; файл не змінюється',

  // Page selection
  selectionCount: { one: 'Вибрано {count} сторінку', few: 'Вибрано {count} сторінки', many: 'Вибрано {count} сторінок', other: 'Вибрано {count} сторінки' },
  clearSelection: 'Зняти виділення (Esc)',

  // Unsaved changes dialog
  unsavedTitle: 'Незбережені зміни',
  unsavedMessage: 'Зберегти зміни у «{name}»?',
  dontSave: 'Не зберігати',
  cancel: 'Скасувати',

  // Notifications and errors
  saved: 'Збережено: {name}',
  untitled: 'Без назви.pdf',
  errorDetail: '{message}: {detail}',
  errorOpen: 'Не вдалося відкрити файл',
  errorOpenNamed: 'Не вдалося відкрити {name}',
  errorSave: 'Не вдалося зберегти',
  errorEdit: 'Не вдалося застосувати зміну',
  errorDropNotPdf: 'Виберіть файл .pdf.',
  errorPassword: 'Цей PDF захищено паролем; паролі поки не підтримуються.',
  errorInvalid: 'Недійсний або пошкоджений PDF-файл.',
  errorNotPdf: 'Підтримуються лише файли .pdf.',
  errorNotFile: 'Недійсний файл.',
  errorTooLarge: 'Файл завеликий.',
  errorInvalidData: 'Недійсні дані.',

  // Print dialog
  print: 'Друк',
  printTooltip: 'Друк (Ctrl+P)',
  printDialogTitle: 'Друк',
  printPrinter: 'Принтер',
  printPrinterDefault: '{name} (за замовчуванням)',
  printNoPrinters: 'Принтери не знайдено',
  printLoadingPrinters: 'Пошук принтерів…',
  printCopies: 'Копії',
  printCollate: 'Розібрати по копіях',
  printPages: 'Сторінки',
  printRangeAll: 'Усі сторінки',
  printRangeCurrent: 'Поточна сторінка ({page})',
  printRangeSelection: 'Вибрані сторінки ({pages})',
  printRangeCustom: 'Вибірково',
  printRangePlaceholder: 'напр. 1-3, 5, 8-',
  printRangeErrorEmpty: 'Укажіть сторінки для друку',
  printRangeErrorSyntax: 'Неправильне введення: «{token}»',
  printRangeErrorOutOfRange: 'Сторінка поза діапазоном: «{token}» (1–{total})',
  printPaper: 'Розмір паперу',
  printPaperPrinter: 'За замовчуванням принтера ({paper})',
  printPaperPrinterUnknown: 'За замовчуванням принтера',
  printScale: 'Масштаб',
  printScaleFit: 'За розміром паперу',
  printScaleShrink: 'Зменшувати великі сторінки',
  printScaleActual: 'Фактичний розмір (100%)',
  printScaleCustom: 'Власний',
  printScalePercent: 'Масштаб у відсотках',
  printOrientation: 'Орієнтація',
  printOrientationAuto: 'Автоматично (за сторінкою)',
  printOrientationPortrait: 'Книжкова',
  printOrientationLandscape: 'Альбомна',
  printColorMode: 'Колір',
  printColor: 'Кольоровий',
  printGrayscale: 'Відтінки сірого',
  printDuplex: 'Двобічний друк',
  printDuplexSimplex: 'Однобічний',
  printDuplexLong: 'Перегортання по довгому краю',
  printDuplexShort: 'Перегортання по короткому краю',
  printDuplexUnsupported: 'Цей принтер може не підтримувати двобічний друк.',
  printPreview: 'Попередній перегляд',
  printPaperSizeMm: '{width} × {height} мм',
  printSheetCount: { one: '{count} аркуш', few: '{count} аркуші', many: '{count} аркушів', other: '{count} аркуша' },
  printClipped: 'Частина сторінки виходить за межі паперу й не буде надрукована.',
  printPreparing: 'Підготовка сторінки {current} з {total}…',
  printSending: 'Надсилання на принтер…',
  printSystemDialog: 'Системне вікно…',
  printSystemDialogTooltip: 'Друк через вікно Windows (налаштування принтера)',
  printButton: 'Друк',
  printError: 'Помилка друку: {message}',
  printSent: 'Надіслано на принтер: {printer}',
  printErrInvalid: 'Неправильні параметри друку',
  printErrPrinterNotFound: 'Принтер не знайдено',
  printErrLoad: 'Не вдалося підготувати документ до друку',
  printErrFailed: 'Помилка друку',
  printErrBusy: 'Надсилається інше завдання друку'
} satisfies Messages

export default uk
