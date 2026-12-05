/**
 * German (Deutsch) — machine-translated. Native speakers are welcome to review and
 * improve these strings; see ../README.md.
 */
import type { Messages } from '../types'

const de = {
  // Toolbar
  open: 'Öffnen',
  openTooltip: 'PDF öffnen (Strg+O)',
  openDialogTitle: 'PDF öffnen',
  save: 'Speichern',
  saveTooltip: 'Speichern (Strg+S)',
  saveAs: 'Speichern unter',
  saveAsTooltip: 'Speichern unter (Strg+Umschalt+S)',
  saveAsDialogTitle: 'Speichern unter',
  toggleThumbnails: 'Miniaturansichten ein-/ausblenden',
  prevPage: 'Vorherige Seite',
  nextPage: 'Nächste Seite',
  pageInput: 'Seitenzahl',
  pageOf: '/ {total}',
  pageCount: { one: '{count} Seite', other: '{count} Seiten' },
  zoomOut: 'Verkleinern (Strg+-)',
  zoomIn: 'Vergrößern (Strg++)',
  fitWidth: 'An Seitenbreite anpassen (Strg+0)',
  rotate: 'Ansicht drehen',
  find: 'Suchen (Strg+F)',
  settings: 'Einstellungen',

  // Thumbnail sidebar
  thumbnails: 'Miniaturansichten',
  thumbnailPage: 'Seite {page}',

  // Find bar
  findPlaceholder: 'Im Dokument suchen…',
  findPrev: 'Vorheriger Treffer (Umschalt+Enter)',
  findNext: 'Nächster Treffer (Enter)',
  findClose: 'Schließen (Esc)',
  findSearching: 'Suche läuft…',
  findNoResults: 'Keine Treffer',
  findCount: '{current} / {total}',
  findMatches: { one: '{count} Treffer', other: '{count} Treffer' },

  // Empty state, drag & drop
  emptyTitle: 'PDF-Datei öffnen',
  emptyHint: 'Datei hierher ziehen oder Strg+O drücken.',
  dropHere: 'PDF-Datei hier ablegen',
  loading: 'Wird geladen…',

  // Settings dialog
  language: 'Sprache',
  languageSystem: 'Systemsprache ({language})',
  close: 'Schließen',

  // Editing and view menu
  undo: 'Rückgängig (Strg+Z)',
  redo: 'Wiederholen (Strg+Y)',
  rotateLeft: 'Nach links drehen: ausgewählte Seiten oder aktuelle Seite',
  rotateRight: 'Nach rechts drehen: ausgewählte Seiten oder aktuelle Seite',
  viewMenu: 'Ansicht',
  pageLayout: 'Seitenlayout',
  layoutSingle: 'Einzelseite',
  layoutTwo: 'Zwei Seiten nebeneinander',
  layoutFour: 'Vier Seiten',
  coverPage: 'Deckblatt einzeln anzeigen',
  rotateViewHint: 'Nur Anzeige; die Datei bleibt unverändert',

  // Page selection
  selectionCount: { one: '{count} Seite ausgewählt', other: '{count} Seiten ausgewählt' },
  clearSelection: 'Auswahl aufheben (Esc)',

  // Unsaved changes dialog
  unsavedTitle: 'Nicht gespeicherte Änderungen',
  unsavedMessage: 'Änderungen an „{name}“ speichern?',
  dontSave: 'Nicht speichern',
  cancel: 'Abbrechen',

  // Notifications and errors
  saved: 'Gespeichert: {name}',
  untitled: 'Unbenannt.pdf',
  errorDetail: '{message}: {detail}',
  errorOpen: 'Datei konnte nicht geöffnet werden',
  errorOpenNamed: '{name} konnte nicht geöffnet werden',
  errorSave: 'Speichern fehlgeschlagen',
  errorEdit: 'Die Änderung konnte nicht angewendet werden',
  errorDropNotPdf: 'Bitte eine .pdf-Datei auswählen.',
  errorPassword: 'Diese PDF ist passwortgeschützt; Passwörter werden noch nicht unterstützt.',
  errorInvalid: 'Ungültige oder beschädigte PDF-Datei.',
  errorNotPdf: 'Nur .pdf-Dateien werden unterstützt.',
  errorNotFile: 'Keine gültige Datei.',
  errorTooLarge: 'Die Datei ist zu groß.',
  errorInvalidData: 'Ungültige Daten.'
} satisfies Messages

export default de
