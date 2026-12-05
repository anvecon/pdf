/**
 * Italian (Italiano) — machine-translated. Native speakers are welcome to review and
 * improve these strings; see ../README.md.
 */
import type { Messages } from '../types'

const it = {
  // Toolbar
  open: 'Apri',
  openTooltip: 'Apri PDF (Ctrl+O)',
  openDialogTitle: 'Apri PDF',
  save: 'Salva',
  saveTooltip: 'Salva (Ctrl+S)',
  saveAs: 'Salva con nome',
  saveAsTooltip: 'Salva con nome (Ctrl+Maiusc+S)',
  saveAsDialogTitle: 'Salva con nome',
  toggleThumbnails: 'Mostra/nascondi miniature',
  prevPage: 'Pagina precedente',
  nextPage: 'Pagina successiva',
  pageInput: 'Numero di pagina',
  pageOf: '/ {total}',
  pageCount: { one: '{count} pagina', other: '{count} pagine' },
  zoomOut: 'Riduci (Ctrl+-)',
  zoomIn: 'Ingrandisci (Ctrl++)',
  fitWidth: 'Adatta alla larghezza della pagina (Ctrl+0)',
  rotate: 'Ruota vista',
  find: 'Trova (Ctrl+F)',
  settings: 'Impostazioni',

  // Thumbnail sidebar
  thumbnails: 'Miniature',
  thumbnailPage: 'Pagina {page}',

  // Find bar
  findPlaceholder: 'Cerca nel documento…',
  findPrev: 'Precedente (Maiusc+Invio)',
  findNext: 'Successivo (Invio)',
  findClose: 'Chiudi (Esc)',
  findSearching: 'Ricerca in corso…',
  findNoResults: 'Nessun risultato',
  findCount: '{current} / {total}',
  findMatches: { one: '{count} risultato', other: '{count} risultati' },

  // Empty state, drag & drop
  emptyTitle: 'Apri un file PDF',
  emptyHint: 'Trascina qui un file o premi Ctrl+O.',
  dropHere: 'Rilascia il file PDF',
  loading: 'Caricamento…',

  // Settings dialog
  language: 'Lingua',
  languageSystem: 'Lingua di sistema ({language})',
  close: 'Chiudi',

  // Editing and view menu
  undo: 'Annulla (Ctrl+Z)',
  redo: 'Ripeti (Ctrl+Y)',
  rotateLeft: 'Ruota a sinistra: pagine selezionate o pagina corrente',
  rotateRight: 'Ruota a destra: pagine selezionate o pagina corrente',
  viewMenu: 'Visualizza',
  pageLayout: 'Layout di pagina',
  layoutSingle: 'Pagina singola',
  layoutTwo: 'Due pagine affiancate',
  layoutFour: 'Quattro pagine',
  coverPage: 'Copertina separata',
  rotateViewHint: 'Solo visualizzazione; il file non cambia',

  // Page selection
  selectionCount: { one: '{count} pagina selezionata', other: '{count} pagine selezionate' },
  clearSelection: 'Deseleziona (Esc)',

  // Unsaved changes dialog
  unsavedTitle: 'Modifiche non salvate',
  unsavedMessage: 'Salvare le modifiche a “{name}”?',
  dontSave: 'Non salvare',
  cancel: 'Annulla',

  // Notifications and errors
  saved: 'Salvato: {name}',
  untitled: 'Senza titolo.pdf',
  errorDetail: '{message}: {detail}',
  errorOpen: 'Impossibile aprire il file',
  errorOpenNamed: 'Impossibile aprire {name}',
  errorSave: 'Impossibile salvare',
  errorEdit: 'Impossibile applicare la modifica',
  errorDropNotPdf: 'Seleziona un file .pdf.',
  errorPassword: 'Questo PDF è protetto da password; le password non sono ancora supportate.',
  errorInvalid: 'File PDF non valido o danneggiato.',
  errorNotPdf: 'Sono supportati solo file .pdf.',
  errorNotFile: 'Non è un file valido.',
  errorTooLarge: 'Il file è troppo grande.',
  errorInvalidData: 'Dati non validi.'
} satisfies Messages

export default it
