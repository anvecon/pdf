/** English. */
import type { Messages } from '../types'

const en = {
  // Toolbar
  open: 'Open',
  openTooltip: 'Open PDF (Ctrl+O)',
  openDialogTitle: 'Open PDF',
  save: 'Save',
  saveTooltip: 'Save (Ctrl+S)',
  saveAs: 'Save As',
  saveAsTooltip: 'Save as (Ctrl+Shift+S)',
  saveAsDialogTitle: 'Save As',
  toggleThumbnails: 'Show/hide thumbnails',
  prevPage: 'Previous page',
  nextPage: 'Next page',
  pageInput: 'Page number',
  pageOf: '/ {total}',
  pageCount: { one: '{count} page', other: '{count} pages' },
  zoomOut: 'Zoom out (Ctrl+-)',
  zoomIn: 'Zoom in (Ctrl++)',
  fitWidth: 'Fit to page width (Ctrl+0)',
  rotate: 'Rotate view',
  find: 'Find (Ctrl+F)',
  settings: 'Settings',

  // Thumbnail sidebar
  thumbnails: 'Thumbnails',
  thumbnailPage: 'Page {page}',

  // Find bar
  findPlaceholder: 'Search in document…',
  findPrev: 'Previous (Shift+Enter)',
  findNext: 'Next (Enter)',
  findClose: 'Close (Esc)',
  findSearching: 'Searching…',
  findNoResults: 'No results',
  findCount: '{current} / {total}',
  findMatches: { one: '{count} match', other: '{count} matches' },

  // Empty state, drag & drop
  emptyTitle: 'Open a PDF file',
  emptyHint: 'Drag and drop a file here or press Ctrl+O.',
  dropHere: 'Drop the PDF file',
  loading: 'Loading…',

  // Settings dialog
  language: 'Language',
  languageSystem: 'System language ({language})',
  close: 'Close',

  // Notifications and errors
  saved: 'Saved: {name}',
  untitled: 'Untitled.pdf',
  errorDetail: '{message}: {detail}',
  errorOpen: 'Could not open the file',
  errorOpenNamed: 'Could not open {name}',
  errorSave: 'Could not save',
  errorDropNotPdf: 'Please choose a .pdf file.',
  errorPassword: 'This PDF is password-protected; passwords are not supported yet.',
  errorInvalid: 'Invalid or damaged PDF file.',
  errorNotPdf: 'Only .pdf files are supported.',
  errorNotFile: 'Not a valid file.',
  errorTooLarge: 'The file is too large.',
  errorInvalidData: 'Invalid data.'
} satisfies Messages

export default en
