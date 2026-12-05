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
  errorInvalidData: 'Dati non validi.',

  // Print dialog
  print: 'Stampa',
  printTooltip: 'Stampa (Ctrl+P)',
  printDialogTitle: 'Stampa',
  printPrinter: 'Stampante',
  printPrinterDefault: '{name} (predefinita)',
  printNoPrinters: 'Nessuna stampante trovata',
  printLoadingPrinters: 'Ricerca stampanti…',
  printCopies: 'Copie',
  printCollate: 'Fascicola',
  printPages: 'Pagine',
  printRangeAll: 'Tutte le pagine',
  printRangeCurrent: 'Pagina corrente ({page})',
  printRangeSelection: 'Pagine selezionate ({pages})',
  printRangeCustom: 'Personalizzato',
  printRangePlaceholder: 'es. 1-3, 5, 8-',
  printRangeErrorEmpty: 'Inserisci le pagine da stampare',
  printRangeErrorSyntax: 'Voce non valida: «{token}»',
  printRangeErrorOutOfRange: 'Pagina fuori intervallo: «{token}» (1–{total})',
  printPaper: 'Formato carta',
  printPaperPrinter: 'Predefinito stampante ({paper})',
  printPaperPrinterUnknown: 'Predefinito stampante',
  printScale: 'Scala',
  printScaleFit: 'Adatta alla carta',
  printScaleShrink: 'Riduci pagine troppo grandi',
  printScaleActual: 'Dimensioni reali (100%)',
  printScaleCustom: 'Personalizzata',
  printScalePercent: 'Scala in percentuale',
  printOrientation: 'Orientamento',
  printOrientationAuto: 'Automatico (per pagina)',
  printOrientationPortrait: 'Verticale',
  printOrientationLandscape: 'Orizzontale',
  printColorMode: 'Colore',
  printColor: 'A colori',
  printGrayscale: 'Scala di grigi',
  printDuplex: 'Fronte-retro',
  printDuplexSimplex: 'Solo fronte',
  printDuplexLong: 'Capovolgi sul lato lungo',
  printDuplexShort: 'Capovolgi sul lato corto',
  printDuplexUnsupported: 'Questa stampante potrebbe non supportare la stampa fronte-retro.',
  printPreview: 'Anteprima',
  printPaperSizeMm: '{width} × {height} mm',
  printSheetCount: { one: '{count} foglio', other: '{count} fogli' },
  printClipped: 'Parti della pagina sono fuori dal foglio e non verranno stampate.',
  printPreparing: 'Preparazione pagina {current} di {total}…',
  printSending: 'Invio alla stampante…',
  printSystemDialog: 'Finestra di sistema…',
  printSystemDialogTooltip: 'Stampa con la finestra di Windows (impostazioni della stampante)',
  printButton: 'Stampa',
  printError: 'Stampa non riuscita: {message}',
  printSent: 'Inviato alla stampante: {printer}',
  printErrInvalid: 'Impostazioni di stampa non valide',
  printErrPrinterNotFound: 'Stampante non trovata',
  printErrLoad: 'Impossibile preparare il documento per la stampa',
  printErrFailed: 'Stampa non riuscita',
  printErrBusy: 'È in corso l’invio di un’altra stampa'
} satisfies Messages

export default it
