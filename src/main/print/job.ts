/**
 * Prints a PDF through Chromium's own PDF printer (PDFium).
 *
 * The PDF is written to a private temp file and opened in a hidden window
 * with the built-in PDF viewer; `webContents.print()` then prints the
 * document itself (not a screenshot of the viewer): output stays vector, and
 * pages that already have the paper's size print 1:1 with `margins: none`.
 * Landscape sheets are rotated onto the paper by Chromium automatically.
 */
import { app, BrowserWindow, type WebContentsPrintOptions } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  DUPLEX_MODES,
  MAX_COPIES,
  PAPER_CHOICES,
  type PrintJobRequest,
  type PrintResult
} from '../../shared/print'

const MAX_PDF_BYTES = 2 * 1024 * 1024 * 1024 - 1

function tempDir(): string {
  return join(app.getPath('temp'), 'anvecon-pdf-print')
}

/** Removes temp files left behind by a crash (older than a day). */
export async function cleanupPrintTemp(): Promise<void> {
  try {
    const dir = tempDir()
    const now = Date.now()
    for (const name of await readdir(dir)) {
      const file = join(dir, name)
      const info = await stat(file).catch(() => null)
      if (info && now - info.mtimeMs > 24 * 3600 * 1000) await rm(file, { force: true })
    }
  } catch {
    // no temp dir yet
  }
}

/** Strict validation of a request coming from the renderer. */
export function validateRequest(input: unknown, printerNames: readonly string[]): PrintJobRequest | null {
  if (!input || typeof input !== 'object') return null
  const r = input as Record<string, unknown>
  if (!(r.pdf instanceof Uint8Array) || r.pdf.byteLength < 8 || r.pdf.byteLength > MAX_PDF_BYTES) return null
  if (!Number.isInteger(r.pageCount) || (r.pageCount as number) < 1) return null
  if (typeof r.deviceName !== 'string' || !printerNames.includes(r.deviceName)) return null
  if (!Number.isInteger(r.copies) || (r.copies as number) < 1 || (r.copies as number) > MAX_COPIES) return null
  if (typeof r.collate !== 'boolean' || typeof r.color !== 'boolean' || typeof r.systemDialog !== 'boolean') return null
  if (!(DUPLEX_MODES as readonly unknown[]).includes(r.duplex)) return null
  if (r.paper === 'printer' || !(PAPER_CHOICES as readonly unknown[]).includes(r.paper)) return null
  let pageRanges: { from: number; to: number }[] | undefined
  if (r.pageRanges !== undefined) {
    if (!Array.isArray(r.pageRanges) || r.pageRanges.length === 0 || r.pageRanges.length > 10000) return null
    pageRanges = []
    for (const pr of r.pageRanges as unknown[]) {
      const { from, to } = (pr ?? {}) as { from?: unknown; to?: unknown }
      if (!Number.isInteger(from) || !Number.isInteger(to) || (from as number) < 0 || (to as number) < (from as number)) return null
      pageRanges.push({ from: from as number, to: to as number })
    }
  }
  return {
    pdf: r.pdf,
    pageCount: r.pageCount as number,
    deviceName: r.deviceName,
    copies: r.copies as number,
    collate: r.collate,
    color: r.color,
    duplex: r.duplex as PrintJobRequest['duplex'],
    paper: r.paper as PrintJobRequest['paper'],
    systemDialog: r.systemDialog,
    ...(pageRanges ? { pageRanges } : {})
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Waits until the built-in viewer has loaded the document. The viewer's page
 * count is read from its (internal) element when available; otherwise a short
 * fixed delay after the viewer frame appears is used.
 */
export async function waitForViewer(win: BrowserWindow, pageCount: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  let frameSeenAt = 0
  while (Date.now() < deadline) {
    if (win.isDestroyed()) return false
    const frame = win.webContents.mainFrame.framesInSubtree.find((f) => !f.isDestroyed() && f.url.startsWith('chrome-extension://'))
    if (frame) {
      frameSeenAt ||= Date.now()
      const loaded = await frame
        .executeJavaScript(
          `(() => { const v = document.querySelector('pdf-viewer'); if (!v) return -1;
            const d = v.documentDimensions; if (d && d.pageDimensions) return d.pageDimensions.length;
            return typeof v.docLength_ === 'number' ? v.docLength_ : -2 })()`
        )
        .catch(() => -1)
      if (typeof loaded === 'number' && loaded >= pageCount) return true
      // Unknown viewer internals (-2): fall back to a fixed delay.
      if (loaded === -2 && Date.now() - frameSeenAt > 2000) return true
    }
    await sleep(100)
  }
  return false
}

let busy = false

export async function runPrintJob(req: PrintJobRequest, parent: BrowserWindow | null): Promise<PrintResult> {
  if (busy) return { ok: false, error: 'ERR_PRINT_BUSY' }
  busy = true
  const dir = tempDir()
  const file = join(dir, `${randomUUID()}.pdf`)
  let win: BrowserWindow | null = null
  try {
    await mkdir(dir, { recursive: true })
    await writeFile(file, req.pdf)

    win = new BrowserWindow({
      show: false,
      width: 800,
      height: 1000,
      // A child of the main window so the system print dialog is owned by the app.
      ...(parent && !parent.isDestroyed() ? { parent } : {}),
      webPreferences: {
        plugins: true, // the built-in PDF viewer
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: false
      }
    })
    const wc = win.webContents
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-navigate', (event) => event.preventDefault())

    // For PDFs the navigation is handed to the viewer and loadFile() may reject
    // although the document loads fine; readiness is decided by waitForViewer().
    await win.loadFile(file).catch(() => undefined)
    // Generous for very large files; the viewer usually reports within a second.
    const ready = await waitForViewer(win, req.pageRanges ? 1 : req.pageCount, 20000 + req.pageCount * 100)
    if (!ready) return { ok: false, error: 'ERR_PRINT_LOAD' }
    await sleep(200)

    const options: WebContentsPrintOptions = {
      silent: !req.systemDialog,
      deviceName: req.deviceName,
      copies: req.copies,
      collate: req.collate,
      color: req.color,
      duplexMode: req.duplex,
      pageSize: req.paper,
      landscape: false,
      margins: { marginType: 'none' },
      printBackground: true,
      ...(req.pageRanges ? { pageRanges: req.pageRanges } : {})
    }
    return await new Promise<PrintResult>((resolve) => {
      wc.print(options, (success, failureReason) => {
        if (success) resolve({ ok: true })
        else if (/cancel/i.test(failureReason)) resolve({ ok: false, cancelled: true })
        else resolve({ ok: false, error: failureReason || 'ERR_PRINT_FAILED' })
      })
    })
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'ERR_PRINT_FAILED' }
  } finally {
    busy = false
    if (win && !win.isDestroyed()) win.destroy()
    // The spooler has its own copy once print() has called back.
    await rm(file, { force: true }).catch(() => undefined)
  }
}
