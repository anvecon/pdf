/** Russian (Русский). */
import type { Messages } from '../types'

const ru = {
  // Toolbar
  open: 'Открыть',
  openTooltip: 'Открыть PDF (Ctrl+O)',
  openDialogTitle: 'Открыть PDF',
  save: 'Сохранить',
  saveTooltip: 'Сохранить (Ctrl+S)',
  saveAs: 'Сохранить как',
  saveAsTooltip: 'Сохранить как (Ctrl+Shift+S)',
  saveAsDialogTitle: 'Сохранить как',
  toggleThumbnails: 'Показать/скрыть миниатюры',
  prevPage: 'Предыдущая страница',
  nextPage: 'Следующая страница',
  pageInput: 'Номер страницы',
  pageOf: '/ {total}',
  pageCount: { one: '{count} страница', few: '{count} страницы', many: '{count} страниц', other: '{count} страницы' },
  zoomOut: 'Уменьшить (Ctrl+-)',
  zoomIn: 'Увеличить (Ctrl++)',
  fitWidth: 'По ширине страницы (Ctrl+0)',
  rotate: 'Повернуть вид',
  find: 'Найти (Ctrl+F)',
  settings: 'Настройки',

  // Thumbnail sidebar
  thumbnails: 'Миниатюры',
  thumbnailPage: 'Страница {page}',

  // Find bar
  findPlaceholder: 'Поиск в документе…',
  findPrev: 'Предыдущее (Shift+Enter)',
  findNext: 'Следующее (Enter)',
  findClose: 'Закрыть (Esc)',
  findSearching: 'Поиск…',
  findNoResults: 'Нет совпадений',
  findCount: '{current} / {total}',
  findMatches: {
    one: '{count} совпадение',
    few: '{count} совпадения',
    many: '{count} совпадений',
    other: '{count} совпадения'
  },

  // Empty state, drag & drop
  emptyTitle: 'Откройте PDF-файл',
  emptyHint: 'Перетащите файл сюда или нажмите Ctrl+O.',
  dropHere: 'Отпустите PDF-файл',
  loading: 'Загрузка…',

  // Settings dialog
  language: 'Язык',
  languageSystem: 'Язык системы ({language})',
  close: 'Закрыть',

  // Editing and view menu
  undo: 'Отменить (Ctrl+Z)',
  redo: 'Повторить (Ctrl+Y)',
  rotateLeft: 'Повернуть влево: выбранные страницы или текущую',
  rotateRight: 'Повернуть вправо: выбранные страницы или текущую',
  viewMenu: 'Вид',
  pageLayout: 'Расположение страниц',
  layoutSingle: 'Одна страница',
  layoutTwo: 'Две страницы рядом',
  layoutFour: 'Четыре страницы',
  coverPage: 'Обложка отдельно',
  rotateViewHint: 'Только на экране; файл не изменяется',

  // Page selection
  selectionCount: { one: 'Выбрана {count} страница', few: 'Выбрано {count} страницы', many: 'Выбрано {count} страниц', other: 'Выбрано {count} страницы' },
  clearSelection: 'Снять выделение (Esc)',

  // Unsaved changes dialog
  unsavedTitle: 'Несохранённые изменения',
  unsavedMessage: 'Сохранить изменения в «{name}»?',
  dontSave: 'Не сохранять',
  cancel: 'Отмена',

  // Notifications and errors
  saved: 'Сохранено: {name}',
  untitled: 'Без имени.pdf',
  errorDetail: '{message}: {detail}',
  errorOpen: 'Не удалось открыть файл',
  errorOpenNamed: 'Не удалось открыть {name}',
  errorSave: 'Не удалось сохранить',
  errorEdit: 'Не удалось применить изменение',
  errorDropNotPdf: 'Выберите файл .pdf.',
  errorPassword: 'Этот PDF защищён паролем; пароли пока не поддерживаются.',
  errorInvalid: 'Недопустимый или повреждённый PDF-файл.',
  errorNotPdf: 'Поддерживаются только файлы .pdf.',
  errorNotFile: 'Недопустимый файл.',
  errorTooLarge: 'Файл слишком большой.',
  errorInvalidData: 'Недопустимые данные.'
} satisfies Messages

export default ru
