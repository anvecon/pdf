/**
 * Spanish (Español) — machine-translated. Native speakers are welcome to review and
 * improve these strings; see ../README.md.
 */
import type { Messages } from '../types'

const es = {
  // Toolbar
  open: 'Abrir',
  openTooltip: 'Abrir PDF (Ctrl+O)',
  openDialogTitle: 'Abrir PDF',
  save: 'Guardar',
  saveTooltip: 'Guardar (Ctrl+S)',
  saveAs: 'Guardar como',
  saveAsTooltip: 'Guardar como (Ctrl+Mayús+S)',
  saveAsDialogTitle: 'Guardar como',
  toggleThumbnails: 'Mostrar/ocultar miniaturas',
  prevPage: 'Página anterior',
  nextPage: 'Página siguiente',
  pageInput: 'Número de página',
  pageOf: '/ {total}',
  pageCount: { one: '{count} página', other: '{count} páginas' },
  zoomOut: 'Alejar (Ctrl+-)',
  zoomIn: 'Acercar (Ctrl++)',
  fitWidth: 'Ajustar al ancho de página (Ctrl+0)',
  rotate: 'Girar vista',
  find: 'Buscar (Ctrl+F)',
  settings: 'Configuración',

  // Thumbnail sidebar
  thumbnails: 'Miniaturas',
  thumbnailPage: 'Página {page}',

  // Find bar
  findPlaceholder: 'Buscar en el documento…',
  findPrev: 'Anterior (Mayús+Intro)',
  findNext: 'Siguiente (Intro)',
  findClose: 'Cerrar (Esc)',
  findSearching: 'Buscando…',
  findNoResults: 'Sin resultados',
  findCount: '{current} / {total}',
  findMatches: { one: '{count} resultado', other: '{count} resultados' },

  // Empty state, drag & drop
  emptyTitle: 'Abre un archivo PDF',
  emptyHint: 'Arrastra y suelta un archivo aquí o pulsa Ctrl+O.',
  dropHere: 'Suelta el archivo PDF',
  loading: 'Cargando…',

  // Settings dialog
  language: 'Idioma',
  languageSystem: 'Idioma del sistema ({language})',
  close: 'Cerrar',

  // Editing and view menu
  undo: 'Deshacer (Ctrl+Z)',
  redo: 'Rehacer (Ctrl+Y)',
  rotateLeft: 'Girar a la izquierda: páginas seleccionadas o la página actual',
  rotateRight: 'Girar a la derecha: páginas seleccionadas o la página actual',
  viewMenu: 'Ver',
  pageLayout: 'Diseño de página',
  layoutSingle: 'Una página',
  layoutTwo: 'Dos páginas lado a lado',
  layoutFour: 'Cuatro páginas',
  coverPage: 'Portada aparte',
  rotateViewHint: 'Solo en pantalla; el archivo no cambia',

  // Page selection
  selectionCount: { one: '{count} página seleccionada', other: '{count} páginas seleccionadas' },
  clearSelection: 'Borrar selección (Esc)',

  // Unsaved changes dialog
  unsavedTitle: 'Cambios sin guardar',
  unsavedMessage: '¿Desea guardar los cambios en «{name}»?',
  dontSave: 'No guardar',
  cancel: 'Cancelar',

  // Notifications and errors
  saved: 'Guardado: {name}',
  untitled: 'Sin título.pdf',
  errorDetail: '{message}: {detail}',
  errorOpen: 'No se pudo abrir el archivo',
  errorOpenNamed: 'No se pudo abrir {name}',
  errorSave: 'No se pudo guardar',
  errorEdit: 'No se pudo aplicar el cambio',
  errorDropNotPdf: 'Elige un archivo .pdf.',
  errorPassword: 'Este PDF está protegido con contraseña; aún no se admiten contraseñas.',
  errorInvalid: 'Archivo PDF no válido o dañado.',
  errorNotPdf: 'Solo se admiten archivos .pdf.',
  errorNotFile: 'No es un archivo válido.',
  errorTooLarge: 'El archivo es demasiado grande.',
  errorInvalidData: 'Datos no válidos.'
} satisfies Messages

export default es
