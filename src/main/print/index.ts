/** Print IPC handlers. Call `registerPrintIpc()` once from the main process. */
import { ipcMain, type BrowserWindow } from 'electron'
import { PRINT_IPC, type PrinterDetails, type PrinterSummary, type PrintResult } from '../../shared/print'
import { cleanupPrintTemp, runPrintJob, validateRequest } from './job'
import { getPrinterDetails, listPrinters } from './printers'

export function registerPrintIpc(getWindow: () => BrowserWindow | null): void {
  void cleanupPrintTemp()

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
    return runPrintJob(req, getWindow())
  })
}
