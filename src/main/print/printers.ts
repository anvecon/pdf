/**
 * Printer discovery: the list comes from Chromium; the default printer and a
 * printer's default paper / duplex / color capability come from Windows
 * (registry and the PrintManagement cmdlets), because Electron does not
 * report them. Everything here is best effort: on failure the dialog falls
 * back to sensible defaults.
 */
import { execFile } from 'node:child_process'
import type { WebContents } from 'electron'
import type { PaperId, PrinterDetails, PrinterSummary } from '../../shared/print'

export function run(file: string, args: string[], env: NodeJS.ProcessEnv, timeout: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { env, timeout, windowsHide: true, encoding: 'utf8', maxBuffer: 1024 * 1024 }, (err, stdout) =>
      err ? reject(err) : resolve(stdout)
    )
  })
}

/** Windows default printer: HKCU\...\Windows "Device" = "<name>,winspool,<port>". */
export async function getDefaultPrinterName(): Promise<string | null> {
  if (process.platform !== 'win32') return null
  try {
    const out = await run('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows', '/v', 'Device'], process.env, 3000)
    const m = /Device\s+REG_SZ\s+(.+)\r?$/m.exec(out)
    if (!m) return null
    const parts = m[1]!.trim().split(',')
    // The name itself may contain commas; driver and port are the last two fields.
    return parts.length >= 3 ? parts.slice(0, -2).join(',') : parts[0] || null
  } catch {
    return null
  }
}

export async function listPrinters(wc: WebContents): Promise<PrinterSummary[]> {
  const [printers, defaultName] = await Promise.all([wc.getPrintersAsync(), getDefaultPrinterName()])
  return printers.map((p) => ({
    name: p.name,
    displayName: p.displayName || p.name,
    description: p.description ?? '',
    isDefault: p.name === defaultName
  }))
}

/** Windows PaperSize names (PrintManagement) that match a choice in our dialog. */
const PAPER_BY_WINDOWS_NAME: Record<string, PaperId> = {
  A3: 'A3',
  A4: 'A4',
  A5: 'A5',
  Letter: 'Letter',
  Legal: 'Legal',
  Tabloid: 'Tabloid',
  Ledger: 'Tabloid'
}

// The printer name is passed in an environment variable, never in the script text.
const DETAILS_SCRIPT = [
  '$ErrorActionPreference = "SilentlyContinue"',
  '$n = $env:ANVECON_PRINTER',
  '$c = Get-PrintConfiguration -PrinterName $n',
  '$w = Get-CimInstance Win32_Printer | Where-Object { $_.Name -eq $n } | Select-Object -First 1',
  '[pscustomobject]@{ paper = if ($c) { $c.PaperSize.ToString() } else { $null }; caps = @($w.Capabilities) } | ConvertTo-Json -Compress'
].join('; ')

const detailsCache = new Map<string, Promise<PrinterDetails>>()

const UNKNOWN: PrinterDetails = { paper: null, duplex: null, color: null }

async function queryDetails(name: string): Promise<PrinterDetails> {
  if (process.platform !== 'win32') return UNKNOWN
  try {
    const out = await run(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', DETAILS_SCRIPT],
      { ...process.env, ANVECON_PRINTER: name },
      8000
    )
    const json = JSON.parse(out.trim() || '{}') as { paper?: unknown; caps?: unknown }
    const caps = Array.isArray(json.caps) ? json.caps.filter((c): c is number => typeof c === 'number') : []
    return {
      paper: typeof json.paper === 'string' ? (PAPER_BY_WINDOWS_NAME[json.paper] ?? null) : null,
      // Win32_Printer.Capabilities: 2 = Color, 3 = Duplex. An empty list means "unknown".
      duplex: caps.length ? caps.includes(3) : null,
      color: caps.length ? caps.includes(2) : null
    }
  } catch {
    return UNKNOWN
  }
}

export function getPrinterDetails(name: string): Promise<PrinterDetails> {
  let p = detailsCache.get(name)
  if (!p) {
    p = queryDetails(name)
    detailsCache.set(name, p)
    // Do not cache failures forever (e.g. a network printer that was offline).
    void p.then((d) => {
      if (d === UNKNOWN) detailsCache.delete(name)
    })
  }
  return p
}
