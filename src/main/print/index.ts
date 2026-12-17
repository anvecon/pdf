/** Print IPC handlers. Call `registerPrintIpc()` once from the main process. */
import { ipcMain, shell, type BrowserWindow } from 'electron'
import { PRINT_IPC, type NetworkPrinterSummary, type PrinterDetails, type PrinterSummary, type PrintResult } from '../../shared/print'
import { cleanupPrintTemp, runPrintJob, validateRequest } from './job'
import { findUnaddedPrinters } from './network'
import { getPrinterDetails, listPrinters } from './printers'

const PRINTER_SETTINGS_URL = 'ms-settings:printers'

/**
 * @param logExternal Test instances: log the Settings link instead of opening it
 *   (same switch as the About dialog links).
 */
export function registerPrintIpc(getWindow: () => BrowserWindow | null, logExternal = false): void {
  void cleanupPrintTemp()

  ipcMain.handle(PRINT_IPC.unaddedPrinters, async (): Promise<NetworkPrinterSummary[]> => {
    try {
      return await findUnaddedPrinters()
    } catch {
      return []
    }
  })

  ipcMain.handle(PRINT_IPC.openPrinterSettings, async (event): Promise<boolean> => {
    if (process.platform !== 'win32' || event.sender !== getWindow()?.webContents) return false
    if (logExternal) {
      console.log(`[test] openExternal ${PRINTER_SETTINGS_URL}`)
      return true
    }
    try {
      await shell.openExternal(PRINTER_SETTINGS_URL)
      return true
    } catch {
      return false
    }
  })

  ipcMain.handle(PRINT_IPC.listPrinters, async (event): Promise<PrinterSummary[]> => listPrinters(event.sender))

  ipcMain.handle(PRINT_IPC.printerDetails, async (event, name: unknown): Promise<PrinterDetails> => {
    const printers = await event.sender.getPrintersAsync()
    if (typeof name !== 'string' || !printers.some((p) => p.name === name)) {
      return { paper: null, duplex: null, color: null }
    }
    return getPrinterDetails(name)
  })

  ipcMain.handle(PRINT_IPC.printPdf, async (event, request: unknown): Promise<PrintResult> => {
    const printers = await event.sender.getPrintersAsync()
    const names = printers.map((p) => p.name)
    const req = validateRequest(request, names)
    if (!req) {
      const device = (request as { deviceName?: unknown } | null)?.deviceName
      return { ok: false, error: typeof device === 'string' && !names.includes(device) ? 'ERR_PRINTER_NOT_FOUND' : 'ERR_PRINT_INVALID' }
    }
    if (req.duplex !== 'simplex' && (await getPrinterDetails(req.deviceName)).duplex === false) {
      // Chromium passes duplex in the DEVMODE, but DocumentProperties() drops it when the
      // driver reports no duplex capability (e.g. Microsoft IPP Class Driver on a WSD port
      // that did not learn the device's duplex unit). Only the queue's driver can fix that.
      console.warn(`[print] ${req.duplex} requested, but the driver of "${req.deviceName}" reports no duplex support; the job will likely print one-sided`)
    }
    return runPrintJob(req, getWindow())
  })
}
