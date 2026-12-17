/**
 * Network printers that Windows has not added: an IPP / AirPrint search over
 * mDNS (the same discovery as eSCL scanners) compared with the Windows print
 * queues and their ports. Best effort: any failure yields an empty list, so
 * the print dialog never shows a wrong "not added" hint.
 */
import { join } from 'node:path'
import { IPP_SERVICES } from '../../core/scan/mdns'
import { type WindowsPrintQueue, unaddedNetworkPrinters } from '../../core/print/network'
import type { NetworkPrinterSummary } from '../../shared/print'
import { discoverScanners } from '../scan/discovery'
import { run } from './printers'

const DISCOVERY_TIMEOUT_MS = 2500
const QUEUES_TIMEOUT_MS = 10_000

// One -Command argument: no double quotes. Non-ASCII is escaped as \uXXXX,
// because Windows PowerShell writes stdout in the OEM code page.
const QUEUES_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ports = @{}
foreach ($p in @(Get-PrinterPort)) {
  $ports[$p.Name] = @(@($p.PrinterHostAddress, $p.PrinterHostIP, $p.HostName, $p.DeviceURL) | Where-Object { $_ } | ForEach-Object { [string]$_ })
}
$list = @(Get-Printer | ForEach-Object { [pscustomobject]@{ name = [string]$_.Name; driver = [string]$_.DriverName; port = [string]$_.PortName; details = @($ports[[string]$_.PortName]) } })
$json = ConvertTo-Json -InputObject $list -Compress -Depth 4
[Console]::Out.Write([regex]::Replace($json, '[^\x20-\x7e]', { param($m) '\u{0:x4}' -f [int][char]$m.Value }))
`

function powershellPath(): string {
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows'
  return join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined)

/** Parses the script output; throws on anything that is not a list of queues. */
export function parseQueues(stdout: string): WindowsPrintQueue[] {
  const json: unknown = JSON.parse(stdout.trim())
  const items = Array.isArray(json) ? json : [json]
  return items.map((item): WindowsPrintQueue => {
    if (!item || typeof item !== 'object') throw new Error('print queue: not an object')
    const o = item as Record<string, unknown>
    const name = str(o.name)
    if (!name) throw new Error('print queue: no name')
    const details = (Array.isArray(o.details) ? o.details : [o.details]).filter((d): d is string => typeof d === 'string' && d !== '')
    const driver = str(o.driver)
    const port = str(o.port)
    return { name, ...(driver ? { driver } : {}), ...(port ? { port } : {}), portDetails: details }
  })
}

/** Windows print queues with their port details; null if they could not be read. */
async function listQueues(): Promise<WindowsPrintQueue[] | null> {
  if (process.platform !== 'win32') return null
  try {
    const out = await run(powershellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', QUEUES_SCRIPT], process.env, QUEUES_TIMEOUT_MS)
    // An empty list prints nothing ("[]" only from newer PowerShell).
    return out.trim() === '' ? [] : parseQueues(out)
  } catch (err) {
    console.warn(`[print] reading Windows print queues failed: ${err instanceof Error ? err.message : String(err)}`)
    return null
  }
}

export async function findUnaddedPrinters(): Promise<NetworkPrinterSummary[]> {
  if (process.platform !== 'win32') return []
  const [found, queues] = await Promise.all([
    discoverScanners({ timeoutMs: DISCOVERY_TIMEOUT_MS, services: IPP_SERVICES }).catch(() => []),
    listQueues()
  ])
  if (!queues || found.length === 0) return []
  return unaddedNetworkPrinters(found, queues)
}
