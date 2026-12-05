/**
 * Kazakh (Қазақша, Cyrillic script) — machine-translated. Native speakers are welcome to review and
 * improve these strings; see ../README.md.
 */
import type { Messages } from '../types'

const kk = {
  // Toolbar
  open: 'Ашу',
  openTooltip: 'PDF ашу (Ctrl+O)',
  openDialogTitle: 'PDF ашу',
  save: 'Сақтау',
  saveTooltip: 'Сақтау (Ctrl+S)',
  saveAs: 'Басқаша сақтау',
  saveAsTooltip: 'Басқаша сақтау (Ctrl+Shift+S)',
  saveAsDialogTitle: 'Басқаша сақтау',
  toggleThumbnails: 'Нобайларды көрсету/жасыру',
  prevPage: 'Алдыңғы бет',
  nextPage: 'Келесі бет',
  pageInput: 'Бет нөмірі',
  pageOf: '/ {total}',
  pageCount: { other: '{count} бет' },
  zoomOut: 'Кішірейту (Ctrl+-)',
  zoomIn: 'Үлкейту (Ctrl++)',
  fitWidth: 'Бет еніне сыйғызу (Ctrl+0)',
  rotate: 'Көріністі бұру',
  find: 'Іздеу (Ctrl+F)',
  settings: 'Баптаулар',

  // Thumbnail sidebar
  thumbnails: 'Нобайлар',
  thumbnailPage: '{page}-бет',

  // Find bar
  findPlaceholder: 'Құжаттан іздеу…',
  findPrev: 'Алдыңғы (Shift+Enter)',
  findNext: 'Келесі (Enter)',
  findClose: 'Жабу (Esc)',
  findSearching: 'Ізделуде…',
  findNoResults: 'Нәтиже жоқ',
  findCount: '{current} / {total}',
  findMatches: { other: '{count} нәтиже' },

  // Empty state, drag & drop
  emptyTitle: 'PDF файлын ашыңыз',
  emptyHint: 'Файлды осында сүйреп әкеліңіз немесе Ctrl+O басыңыз.',
  dropHere: 'PDF файлын осында тастаңыз',
  loading: 'Жүктелуде…',

  // Settings dialog
  language: 'Тіл',
  languageSystem: 'Жүйе тілі ({language})',
  close: 'Жабу',

  // Editing and view menu
  undo: 'Болдырмау (Ctrl+Z)',
  redo: 'Қайталау (Ctrl+Y)',
  rotateLeft: 'Солға бұру: таңдалған беттер немесе ағымдағы бет',
  rotateRight: 'Оңға бұру: таңдалған беттер немесе ағымдағы бет',
  viewMenu: 'Көрініс',
  pageLayout: 'Беттердің орналасуы',
  layoutSingle: 'Бір бет',
  layoutTwo: 'Қатар екі бет',
  layoutFour: 'Төрт бет',
  coverPage: 'Мұқаба бөлек',
  rotateViewHint: 'Тек экранда; файл өзгермейді',

  // Page selection
  selectionCount: { other: '{count} бет таңдалды' },
  clearSelection: 'Таңдауды тазалау (Esc)',

  // Unsaved changes dialog
  unsavedTitle: 'Сақталмаған өзгерістер',
  unsavedMessage: '«{name}» файлындағы өзгерістер сақталсын ба?',
  dontSave: 'Сақтамау',
  cancel: 'Бас тарту',

  // Notifications and errors
  saved: 'Сақталды: {name}',
  untitled: 'Атаусыз.pdf',
  errorDetail: '{message}: {detail}',
  errorOpen: 'Файлды ашу мүмкін болмады',
  errorOpenNamed: '{name} ашылмады',
  errorSave: 'Сақтау мүмкін болмады',
  errorEdit: 'Өзгерісті қолдану мүмкін болмады',
  errorDropNotPdf: '.pdf файлын таңдаңыз.',
  errorPassword: 'Бұл PDF құпиясөзбен қорғалған; құпиясөздерге әзірге қолдау жоқ.',
  errorInvalid: 'Жарамсыз немесе зақымдалған PDF файлы.',
  errorNotPdf: 'Тек .pdf файлдарына қолдау көрсетіледі.',
  errorNotFile: 'Жарамды файл емес.',
  errorTooLarge: 'Файл тым үлкен.',
  errorInvalidData: 'Жарамсыз деректер.'
} satisfies Messages

export default kk
