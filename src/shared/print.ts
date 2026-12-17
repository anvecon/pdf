/**
 * Printing: types and IPC channel names shared by main, preload and renderer,
 * plus validation of the persisted print options.
 *
 * Flow: the renderer builds a print-ready PDF (src/core/print, every page
 * already at the paper size) and sends it with a `PrintJobRequest`; the main
 * process prints it through Chromium's PDF printer in a hidden window.
 */

/** Paper choices. 'printer' = the selected printer's default paper. */
export const PAPER_CHOICES = ['printer', 'A3', 'A4', 'A5', 'Letter', 'Legal', 'Tabloid'] as const
export type PaperChoice = (typeof PAPER_CHOICES)[number]
export type PaperId = Exclude<PaperChoice, 'printer'>

export const RANGE_MODES = ['all', 'current', 'selection', 'custom'] as const
export const SCALE_MODES = ['fit', 'shrink', 'actual', 'custom'] as const
export const ORIENTATIONS = ['auto', 'portrait', 'landscape'] as const
/** Two-sided modes the printer driver handles (sent with a print job). */
export const DUPLEX_MODES = ['simplex', 'longEdge', 'shortEdge'] as const
/**
 * Dialog choices: the driver modes plus manual two-sided printing, where the
 * app prints the fronts, asks the user to turn the stack over and prints the
 * backs (works on any printer; see src/core/print/duplex.ts).
 */
export const DUPLEX_CHOICES = [...DUPLEX_MODES, 'manualLong', 'manualShort'] as const
export type PrintRangeModeSetting = (typeof RANGE_MODES)[number]
export type PrintScaleModeSetting = (typeof SCALE_MODES)[number]
export type PrintOrientationSetting = (typeof ORIENTATIONS)[number]
export type DuplexMode = (typeof DUPLEX_MODES)[number]
export type DuplexChoice = (typeof DUPLEX_CHOICES)[number]

export function isManualDuplex(choice: DuplexChoice): choice is 'manualLong' | 'manualShort' {
  return choice === 'manualLong' || choice === 'manualShort'
}

export const MAX_COPIES = 999

/** Print dialog options remembered between sessions (no page range text: it belongs to one document). */
export interface PrintSettings {
  /** Last used printer; '' = system default. */
  deviceName: string
  copies: number
  collate: boolean
  rangeMode: PrintRangeModeSetting
  scaleMode: PrintScaleModeSetting
  /** Percent for scaleMode 'custom'. */
  customScale: number
  orientation: PrintOrientationSetting
  color: boolean
  duplex: DuplexChoice
  /** Manual two-sided: print the backs last-to-first. */
  manualReverseBacks: boolean
  /** Manual two-sided: turn the backs 180° (relative to what the binding edge needs). */
  manualRotateBacks: boolean
  paper: PaperChoice
}

export const DEFAULT_PRINT_SETTINGS: Readonly<PrintSettings> = Object.freeze({
  deviceName: '',
  copies: 1,
  collate: true,
  rangeMode: 'all',
  scaleMode: 'fit',
  customScale: 100,
  orientation: 'auto',
  color: true,
  duplex: 'simplex',
  manualReverseBacks: false,
  manualRotateBacks: false,
  paper: 'printer'
})

function oneOf<T extends string>(list: readonly T[], v: unknown): v is T {
  return typeof v === 'string' && (list as readonly string[]).includes(v)
}

/** Returns only the valid fields of `input`; invalid or unknown values are dropped. */
export function sanitizePrintSettings(input: unknown): Partial<PrintSettings> {
  const out: Partial<PrintSettings> = {}
  if (!input || typeof input !== 'object') return out
  const src = input as Record<string, unknown>
  if (typeof src.deviceName === 'string' && src.deviceName.length <= 512) out.deviceName = src.deviceName
  if (Number.isInteger(src.copies) && (src.copies as number) >= 1 && (src.copies as number) <= MAX_COPIES) out.copies = src.copies as number
  if (typeof src.collate === 'boolean') out.collate = src.collate
  if (oneOf(RANGE_MODES, src.rangeMode)) out.rangeMode = src.rangeMode
  if (oneOf(SCALE_MODES, src.scaleMode)) out.scaleMode = src.scaleMode
  if (typeof src.customScale === 'number' && src.customScale >= 10 && src.customScale <= 400) out.customScale = Math.round(src.customScale)
  if (oneOf(ORIENTATIONS, src.orientation)) out.orientation = src.orientation
  if (typeof src.color === 'boolean') out.color = src.color
  if (oneOf(DUPLEX_CHOICES, src.duplex)) out.duplex = src.duplex
  if (typeof src.manualReverseBacks === 'boolean') out.manualReverseBacks = src.manualReverseBacks
  if (typeof src.manualRotateBacks === 'boolean') out.manualRotateBacks = src.manualRotateBacks
  if (oneOf(PAPER_CHOICES, src.paper)) out.paper = src.paper
  return out
}

export interface PrinterSummary {
  /** System name, used to address the printer. */
  name: string
  displayName: string
  description: string
  isDefault: boolean
}

/** A printer found on the network (IPP / AirPrint) that Windows has no print queue for. */
export interface NetworkPrinterSummary {
  /** Name the device announces, e.g. "HP Color LaserJet MFP M479fdw (E46F47)". */
  name: string
  model?: string
  /** IP address, so the user can add it by address. */
  address?: string
}

export interface PrinterDetails {
  /** The printer's default paper if it is one of ours, else null (unknown / custom). */
  paper: PaperId | null
  /** null = unknown. */
  duplex: boolean | null
  color: boolean | null
}

export interface PrintJobRequest {
  /** Print-ready PDF (sheets at paper size), or the original document when `pageRanges` is set. */
  pdf: Uint8Array
  /** Number of pages in `pdf` that will print (used to know when the PDF has loaded). */
  pageCount: number
  /** Printer system name. */
  deviceName: string
  copies: number
  collate: boolean
  color: boolean
  duplex: DuplexMode
  paper: PaperId
  /** Show the Windows print dialog instead of printing silently. */
  systemDialog: boolean
  /** 0-based inclusive ranges; only for the fallback that prints the original (encrypted) PDF as is. */
  pageRanges?: { from: number; to: number }[]
}

export const PRINT_ERROR_CODES = ['ERR_PRINT_INVALID', 'ERR_PRINTER_NOT_FOUND', 'ERR_PRINT_LOAD', 'ERR_PRINT_FAILED', 'ERR_PRINT_BUSY'] as const
export type PrintErrorCode = (typeof PRINT_ERROR_CODES)[number]

export interface PrintResult {
  ok: boolean
  /** True when the user cancelled the system dialog. */
  cancelled?: boolean
  /** Error code (PrintErrorCode) or a raw message from Chromium. */
  error?: string
}

/** The part of `window.api` used for printing. */
export interface PrintApi {
  listPrinters(): Promise<PrinterSummary[]>
  getPrinterDetails(name: string): Promise<PrinterDetails>
  printPdf(request: PrintJobRequest): Promise<PrintResult>
  /** Network printers without a Windows queue; empty when unknown (never rejects). */
  findUnaddedPrinters(): Promise<NetworkPrinterSummary[]>
  /** Opens Windows Settings → Printers & scanners. */
  openPrinterSettings(): Promise<boolean>
}

export const PRINT_IPC = {
  listPrinters: 'print:list-printers',
  printerDetails: 'print:printer-details',
  printPdf: 'print:print-pdf',
  unaddedPrinters: 'print:unadded-printers',
  openPrinterSettings: 'print:open-printer-settings'
} as const
