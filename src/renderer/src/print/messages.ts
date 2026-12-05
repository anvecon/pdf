/**
 * Message keys used by the print UI. They live in the normal locale files
 * (src/renderer/src/i18n/locales); this list documents them and types the
 * `t` function the dialog receives.
 */
export const PRINT_SIMPLE_KEYS = [
  'close',
  'printTooltip',
  'printDialogTitle',
  'printPrinter',
  'printPrinterDefault',
  'printNoPrinters',
  'printLoadingPrinters',
  'printCopies',
  'printCollate',
  'printPages',
  'printRangeAll',
  'printRangeCurrent',
  'printRangeSelection',
  'printRangeCustom',
  'printRangePlaceholder',
  'printRangeErrorEmpty',
  'printRangeErrorSyntax',
  'printRangeErrorOutOfRange',
  'printPaper',
  'printPaperPrinter',
  'printPaperPrinterUnknown',
  'printScale',
  'printScaleFit',
  'printScaleShrink',
  'printScaleActual',
  'printScaleCustom',
  'printScalePercent',
  'printOrientation',
  'printOrientationAuto',
  'printOrientationPortrait',
  'printOrientationLandscape',
  'printColorMode',
  'printColor',
  'printGrayscale',
  'printDuplex',
  'printDuplexSimplex',
  'printDuplexLong',
  'printDuplexShort',
  'printDuplexUnsupported',
  'printPreview',
  'printPaperSizeMm',
  'printClipped',
  'printPreparing',
  'printSending',
  'printSystemDialog',
  'printSystemDialogTooltip',
  'printCancel',
  'printButton',
  'printError',
  'ERR_PRINT_INVALID',
  'ERR_PRINTER_NOT_FOUND',
  'ERR_PRINT_LOAD',
  'ERR_PRINT_FAILED',
  'ERR_PRINT_BUSY'
] as const

export const PRINT_PLURAL_KEYS = ['printSheetCount'] as const

export type PrintSimpleKey = (typeof PRINT_SIMPLE_KEYS)[number]
export type PrintPluralKey = (typeof PRINT_PLURAL_KEYS)[number]

export interface PrintTranslate {
  (key: PrintSimpleKey, params?: Record<string, string | number>): string
  (key: PrintPluralKey, params: Record<string, string | number> & { count: number }): string
}
