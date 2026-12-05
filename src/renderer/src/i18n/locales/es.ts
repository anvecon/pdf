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
  errorInvalidData: 'Datos no válidos.',

  // Print dialog
  print: 'Imprimir',
  printTooltip: 'Imprimir (Ctrl+P)',
  printDialogTitle: 'Imprimir',
  printPrinter: 'Impresora',
  printPrinterDefault: '{name} (predeterminada)',
  printNoPrinters: 'No se encontraron impresoras',
  printLoadingPrinters: 'Buscando impresoras…',
  printCopies: 'Copias',
  printCollate: 'Intercalar',
  printPages: 'Páginas',
  printRangeAll: 'Todas las páginas',
  printRangeCurrent: 'Página actual ({page})',
  printRangeSelection: 'Páginas seleccionadas ({pages})',
  printRangeCustom: 'Personalizado',
  printRangePlaceholder: 'p. ej. 1-3, 5, 8-',
  printRangeErrorEmpty: 'Introduzca las páginas que desea imprimir',
  printRangeErrorSyntax: 'Entrada no válida: «{token}»',
  printRangeErrorOutOfRange: 'Página fuera de rango: «{token}» (1–{total})',
  printPaper: 'Tamaño de papel',
  printPaperPrinter: 'Predeterminado de la impresora ({paper})',
  printPaperPrinterUnknown: 'Predeterminado de la impresora',
  printScale: 'Escala',
  printScaleFit: 'Ajustar al papel',
  printScaleShrink: 'Reducir páginas grandes',
  printScaleActual: 'Tamaño real (100 %)',
  printScaleCustom: 'Personalizada',
  printScalePercent: 'Escala en porcentaje',
  printOrientation: 'Orientación',
  printOrientationAuto: 'Automática (por página)',
  printOrientationPortrait: 'Vertical',
  printOrientationLandscape: 'Horizontal',
  printColorMode: 'Color',
  printColor: 'Color',
  printGrayscale: 'Escala de grises',
  printDuplex: 'Doble cara',
  printDuplexSimplex: 'Una cara',
  printDuplexLong: 'Voltear por el borde largo',
  printDuplexShort: 'Voltear por el borde corto',
  printDuplexUnsupported: 'Es posible que esta impresora no admita la impresión a doble cara.',
  printPreview: 'Vista previa',
  printPaperSizeMm: '{width} × {height} mm',
  printSheetCount: { one: '{count} hoja', other: '{count} hojas' },
  printClipped: 'Partes de la página quedan fuera del papel y no se imprimirán.',
  printPreparing: 'Preparando página {current} de {total}…',
  printSending: 'Enviando a la impresora…',
  printSystemDialog: 'Diálogo del sistema…',
  printSystemDialogTooltip: 'Imprimir con el diálogo de Windows (ajustes de la impresora)',
  printButton: 'Imprimir',
  printError: 'Error al imprimir: {message}',
  printSent: 'Enviado a la impresora: {printer}',
  printErrInvalid: 'Configuración de impresión no válida',
  printErrPrinterNotFound: 'Impresora no encontrada',
  printErrLoad: 'No se pudo preparar el documento para imprimir',
  printErrFailed: 'Error al imprimir',
  printErrBusy: 'Se está enviando otro trabajo de impresión'
} satisfies Messages

export default es
