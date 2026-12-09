/**
 * WIA backend: scanners installed in Windows (USB and other driver-based
 * devices). WIA is only reachable through COM, so every operation runs a
 * fixed Windows PowerShell 5.1 script (STA, required by the WIA automation
 * objects) and reads its line-based, ASCII-only output:
 *
 *   DEVICES <json>   list of scanners
 *   DEVICE <json>    one device's description
 *   PAGE <n>         page n was saved as <out dir>\page-000n.jpg
 *   DONE             the job ended normally
 *   ERROR <reason>   an HRESULT (decimal), or nodevice / resolution / source
 *
 * Variable input (device id, scan plan, output folder) travels in environment
 * variables, never in the script text, and a script only acts on the device
 * whose id equals ANVECON_WIA_DEVICE exactly. The mapping to the capability
 * model, the scan plan and the error codes are in src/core/scan/wia.ts.
 */
import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'
// Module paths, not the core index (the index pulls in pdf-lib).
import { ScanError, type ScanErrorCode } from '../../core/scan/errors'
import type { ScannerCapabilities, ScannerStatus, ScanSettings } from '../../core/scan/types'
import { wiaCapabilities, wiaDescriptionFrom, wiaErrorCode, wiaScanPlan } from '../../core/scan/wia'
import { cleanDeviceText, cleanWiaDeviceId, type WiaDeviceInfo } from '../../shared/scan'

/** Starts the helper process; replaceable in tests. */
export type WiaSpawn = (file: string, args: string[], options: SpawnOptions) => ChildProcess

export interface WiaRunOptions {
  signal?: AbortSignal
  /** Longest wait for the next output line (for a scan: for the next page). */
  timeoutMs?: number
  /** Test seams. */
  spawn?: WiaSpawn
  platform?: NodeJS.Platform
}

export interface WiaPage {
  /** 0-based page index within the job. */
  index: number
  bytes: Uint8Array
  contentType: 'image/jpeg'
  /** Requested resolution (dpi). */
  dpi: number
}

export interface WiaScanOptions extends WiaRunOptions {
  /** Called after each page arrives, in order. */
  onPage?: (page: WiaPage) => void | Promise<void>
  /** Use these capabilities instead of fetching (or reusing cached) ones. */
  caps?: ScannerCapabilities
}

export interface WiaScanResult {
  pages: WiaPage[]
  regionClamped: boolean
}

const LIST_TIMEOUT_MS = 10_000
const CAPS_TIMEOUT_MS = 30_000
/** A scan may wait this long for the next page (slow high-resolution passes, warm-up). */
const SCAN_IDLE_TIMEOUT_MS = 5 * 60_000
const MAX_OUTPUT_LINE = 256 * 1024

// The scripts contain no double quotes (they are passed as one -Command argument).

/** Shared helpers. Properties are addressed by WIA property id, which does not depend on the driver's naming. */
const PRELUDE = String.raw`
$ErrorActionPreference = 'Stop'
function Out-Line([string]$s) { [Console]::Out.WriteLine($s); [Console]::Out.Flush() }
function Get-Json($o) {
  $json = ConvertTo-Json -InputObject $o -Compress -Depth 5
  [regex]::Replace($json, '[^\x20-\x7e]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })
}
function Get-Prop($props, [int]$id) { foreach ($p in $props) { if ($p.PropertyID -eq $id) { return $p } }; return $null }
function Get-Value($props, [int]$id) { $p = Get-Prop $props $id; if ($null -ne $p) { return $p.Value }; return $null }
function Set-Prop($props, [int]$id, $value) {
  $p = Get-Prop $props $id
  if ($null -eq $p) { return $false }
  try { $p.Value = $value; return $true } catch { return $false }
}
function Get-HResult($err) {
  for ($e = $err.Exception; $null -ne $e; $e = $e.InnerException) {
    if ($e -is [System.Runtime.InteropServices.COMException]) { return $e.ErrorCode }
  }
  return $err.Exception.HResult
}
function Find-Device {
  $want = [string]$env:ANVECON_WIA_DEVICE
  $dm = New-Object -ComObject WIA.DeviceManager
  foreach ($info in $dm.DeviceInfos) {
    if ([string]::Equals([string]$info.DeviceID, $want, [StringComparison]::Ordinal)) { return $info }
  }
  return $null
}
`

/**
 * Scanners only: device type 1, and the entries of Windows' eSCL class driver
 * (`SWD\Escl\…`, also used for driverless USB scanners), which report no type.
 * Properties: 2 Unique Device ID, 3 Manufacturer, 4 Description, 6 Port, 7 Name, 16 PnP ID String.
 */
const LIST_SCRIPT =
  PRELUDE +
  String.raw`
$list = New-Object System.Collections.ArrayList
try {
  $dm = New-Object -ComObject WIA.DeviceManager
  foreach ($info in $dm.DeviceInfos) {
    try {
      $id = [string]$info.DeviceID
      if ($info.Type -ne 1 -and -not $id.StartsWith('SWD\Escl\', [StringComparison]::OrdinalIgnoreCase)) { continue }
      $p = $info.Properties
      [void]$list.Add(@{
        id = $id
        name = [string](Get-Value $p 7)
        manufacturer = [string](Get-Value $p 3)
        description = [string](Get-Value $p 4)
        port = [string](Get-Value $p 6)
        pnpId = [string](Get-Value $p 16)
      })
    } catch {}
  }
} catch {}
Out-Line ('DEVICES ' + (Get-Json $list.ToArray()))
`

/**
 * Device: 3086 Document Handling Capabilities, 3074/3075 Horizontal/Vertical
 * Bed Size, 3076/3077 Sheet Feed Size, 3090/3091 Optical Resolution.
 * First item: 6147 Horizontal Resolution, 4103 Data Type.
 */
const DESCRIBE_SCRIPT =
  PRELUDE +
  String.raw`
function Get-Info($p) {
  if ($null -eq $p) { return $null }
  $o = @{ value = $p.Value; subType = [int]$p.SubType }
  try { if ($p.SubType -eq 1) { $o.min = $p.SubTypeMin; $o.max = $p.SubTypeMax; $o.step = $p.SubTypeStep } } catch {}
  try { if ($p.SubType -eq 2 -or $p.SubType -eq 3) { $o.values = @($p.SubTypeValues) } } catch {}
  return $o
}
try {
  $info = Find-Device
  if ($null -eq $info) { Out-Line 'ERROR nodevice'; exit 2 }
  $dev = $info.Connect()
  $d = $dev.Properties
  $o = @{
    name = [string](Get-Value $d 7)
    manufacturer = [string](Get-Value $d 3)
    documentHandling = Get-Value $d 3086
    bedWidth = Get-Value $d 3074
    bedHeight = Get-Value $d 3075
    feedWidth = Get-Value $d 3076
    feedHeight = Get-Value $d 3077
    opticalX = Get-Value $d 3090
    opticalY = Get-Value $d 3091
    resolution = $null
    dataType = $null
  }
  if ($dev.Items.Count -ge 1) {
    $i = $dev.Items.Item(1).Properties
    $o.resolution = Get-Info (Get-Prop $i 6147)
    $o.dataType = Get-Info (Get-Prop $i 4103)
  }
  Out-Line ('DEVICE ' + (Get-Json $o))
} catch {
  Out-Line ('ERROR ' + (Get-HResult $_))
  exit 1
}
`

/**
 * Device: 3088 Document Handling Select, 3096 Pages. Item: 6146 Current
 * Intent, 4103 Data Type, 6147/6148 Resolution, 6149/6150 Start Position,
 * 6151/6152 Extent, 4125 Item Category. A property the driver rejects is
 * skipped, except the resolution (the page size depends on it) and the
 * feeder selection (the loop below would scan the glass again and again).
 * -2145320957 = 0x80210003, WIA_ERROR_PAPER_EMPTY.
 */
const SCAN_SCRIPT =
  PRELUDE +
  String.raw`
$jpeg = '{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}'
$flatbedItem = '{FB607B1F-43F3-488B-855B-FB703EC342A6}'
$feederItem = '{FE131934-F84C-42AD-8DA4-6129CDDD7288}'
try {
  $plan = ConvertFrom-Json ([string]$env:ANVECON_WIA_PLAN)
  $out = [string]$env:ANVECON_WIA_OUT
  $feeder = [bool]$plan.feeder
  $info = Find-Device
  if ($null -eq $info) { Out-Line 'ERROR nodevice'; exit 2 }
  $dev = $info.Connect()
  [void](Set-Prop $dev.Properties 3088 ([int]$plan.select))
  [void](Set-Prop $dev.Properties 3096 1)
  if ($dev.Items.Count -lt 1) { Out-Line 'ERROR source'; exit 3 }

  # Drivers with one item per source: take the matching one, else the first.
  $item = $null
  $want = $flatbedItem
  if ($feeder) { $want = $feederItem }
  foreach ($it in $dev.Items) {
    try { if ([string](Get-Value $it.Properties 4125) -eq $want) { $item = $it; break } } catch {}
  }
  if ($feeder -and $null -eq $item) {
    $selected = Get-Value $dev.Properties 3088
    if ($null -eq $selected -or (([int]$selected) -band 1) -eq 0) { Out-Line 'ERROR source'; exit 3 }
  }
  if ($null -eq $item) { $item = $dev.Items.Item(1) }

  $p = $item.Properties
  [void](Set-Prop $p 6146 ([int]$plan.intent))
  [void](Set-Prop $p 4103 ([int]$plan.dataType))
  $dpi = [int]$plan.dpi
  [void](Set-Prop $p 6147 $dpi)
  [void](Set-Prop $p 6148 $dpi)
  if ([int](Get-Value $p 6147) -ne $dpi -or [int](Get-Value $p 6148) -ne $dpi) { Out-Line 'ERROR resolution'; exit 3 }
  [void](Set-Prop $p 6149 ([int]$plan.region.x))
  [void](Set-Prop $p 6150 ([int]$plan.region.y))
  [void](Set-Prop $p 6151 ([int]$plan.region.width))
  [void](Set-Prop $p 6152 ([int]$plan.region.height))

  $n = 0
  while ($n -lt [int]$plan.maxPages) {
    $img = $null
    try { $img = $item.Transfer($jpeg) } catch {
      $hr = Get-HResult $_
      if ($feeder -and $n -gt 0 -and $hr -eq -2145320957) { break }
      Out-Line ('ERROR ' + $hr)
      exit 1
    }
    if ($null -eq $img) { break }
    if ([string]$img.FormatID -ne $jpeg) {
      $ip = New-Object -ComObject WIA.ImageProcess
      $ip.Filters.Add($ip.FilterInfos.Item('Convert').FilterID)
      $ip.Filters.Item(1).Properties.Item('FormatID').Value = $jpeg
      $ip.Filters.Item(1).Properties.Item('Quality').Value = 90
      $img = $ip.Apply($img)
    }
    $n++
    $img.SaveFile((Join-Path $out ('page-{0:d4}.jpg' -f $n)))
    Out-Line ('PAGE ' + $n)
    if (-not $feeder) { break }
  }
  Out-Line 'DONE'
} catch {
  Out-Line ('ERROR ' + (Get-HResult $_))
  exit 1
}
`

/** For tests: the fixed scripts. */
export const WIA_SCRIPTS: Readonly<Record<'list' | 'describe' | 'scan', string>> = Object.freeze({
  list: LIST_SCRIPT,
  describe: DESCRIBE_SCRIPT,
  scan: SCAN_SCRIPT
})

/** Windows PowerShell 5.1 by full path (not whatever `powershell` is on PATH). */
function powershellPath(): string {
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows'
  return join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

/**
 * Runs one script and feeds its output lines to `onLine`. Resolves with the
 * exit code. Abort → scan.cancelled, no output for `timeoutMs` → scan.timeout,
 * a process that cannot start → scan.device; the child is killed in each case.
 */
function runHelper(
  script: string,
  env: Record<string, string>,
  onLine: (line: string) => void,
  options: WiaRunOptions & { timeoutMs: number }
): Promise<number | null> {
  const { signal, timeoutMs } = options
  if (signal?.aborted) return Promise.reject(new ScanError('scan.cancelled', 'wia'))
  return new Promise((resolve, reject) => {
    let child: ChildProcess
    try {
      child = (options.spawn ?? nodeSpawn)(
        powershellPath(),
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
        { env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
      )
    } catch (err) {
      reject(new ScanError('scan.device', 'wia helper did not start', { cause: err }))
      return
    }
    let settled = false
    let timer: NodeJS.Timeout | undefined
    let pending = ''
    const finish = (err: ScanError | null, code: number | null = null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      if (err) {
        try {
          child.kill()
        } catch {
          // already gone
        }
        reject(err)
      } else resolve(code)
    }
    const onAbort = (): void => finish(new ScanError('scan.cancelled', 'wia'))
    const arm = (): void => {
      clearTimeout(timer)
      timer = setTimeout(() => finish(new ScanError('scan.timeout', 'wia helper is silent')), timeoutMs)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    arm()
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      if (settled) return
      arm()
      pending += chunk
      let nl: number
      while ((nl = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, nl).trim()
        pending = pending.slice(nl + 1)
        if (line) onLine(line)
      }
      if (pending.length > MAX_OUTPUT_LINE) finish(new ScanError('scan.protocol', 'wia helper output too long'))
    })
    child.once('error', (err) => finish(new ScanError('scan.device', 'wia helper failed', { cause: err })))
    child.once('close', (code) => {
      const rest = pending.trim()
      pending = ''
      if (rest && !settled) onLine(rest)
      finish(null, code)
    })
  })
}

/** Error for an `ERROR <reason>` line; an HRESULT is kept in the detail as hex ("WIA 0x80210006"). */
function helperError(reason: string): ScanError {
  const numeric = /^-?\d+$/.test(reason)
  const code: ScanErrorCode =
    reason === 'nodevice' ? 'scan.unreachable' : reason === 'resolution' || reason === 'source' ? 'scan.unsupported' : numeric ? wiaErrorCode(Number(reason)) : 'scan.device'
  const shown = numeric ? `0x${(Number(reason) >>> 0).toString(16).toUpperCase().padStart(8, '0')}` : reason.slice(0, 40)
  return new ScanError(code, `WIA ${shown}`)
}

/** The text after `prefix` of the last line that starts with it. */
function lineAfter(lines: readonly string[], prefix: string): string | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i] as string
    if (line.startsWith(prefix)) return line.slice(prefix.length).trim()
  }
  return null
}

function parseDeviceList(json: string | null): WiaDeviceInfo[] {
  if (json === null) return []
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return []
  }
  // PowerShell may print a single entry without the surrounding array.
  const items = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : []
  const out: WiaDeviceInfo[] = []
  for (const item of items.slice(0, 64)) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const id = cleanWiaDeviceId(r.id)
    if (!id) continue
    const manufacturer = cleanDeviceText(r.manufacturer)
    const description = cleanDeviceText(r.description)
    const port = cleanDeviceText(r.port, 400)
    const pnpId = cleanDeviceText(r.pnpId, 400)
    out.push({
      id,
      name: cleanDeviceText(r.name),
      ...(manufacturer ? { manufacturer } : {}),
      ...(description ? { description } : {}),
      ...(port ? { port } : {}),
      ...(pnpId ? { pnpId } : {})
    })
  }
  return out
}

/**
 * Scanners installed in Windows. Never rejects except on abort
 * (scan.cancelled): no WIA service, no PowerShell or another platform → [].
 */
export async function listWiaDevices(options: WiaRunOptions = {}): Promise<WiaDeviceInfo[]> {
  if ((options.platform ?? process.platform) !== 'win32') return []
  const lines: string[] = []
  try {
    await runHelper(LIST_SCRIPT, {}, (line) => lines.push(line), { ...options, timeoutMs: options.timeoutMs ?? LIST_TIMEOUT_MS })
  } catch (err) {
    if (options.signal?.aborted) throw err
    return []
  }
  return parseDeviceList(lineAfter(lines, 'DEVICES '))
}

/** Capabilities by device id, for this session; failures are not kept. */
const capsCache = new Map<string, ScannerCapabilities>()

/** For tests. */
export function clearWiaCapabilitiesCache(): void {
  capsCache.clear()
}

function checkedDevice(deviceId: string, options: WiaRunOptions): string {
  if ((options.platform ?? process.platform) !== 'win32') throw new ScanError('scan.unsupported', 'wia needs Windows')
  const id = cleanWiaDeviceId(deviceId)
  if (!id) throw new ScanError('scan.unreachable', 'invalid wia device id')
  return id
}

/** Connects to the device and maps what its driver reports to the shared capability model. */
export async function getWiaCapabilities(deviceId: string, options: WiaRunOptions = {}): Promise<ScannerCapabilities> {
  const id = checkedDevice(deviceId, options)
  const cached = capsCache.get(id)
  if (cached) return structuredClone(cached)
  const lines: string[] = []
  await runHelper(DESCRIBE_SCRIPT, { ANVECON_WIA_DEVICE: id }, (line) => lines.push(line), {
    ...options,
    timeoutMs: options.timeoutMs ?? CAPS_TIMEOUT_MS
  })
  const error = lineAfter(lines, 'ERROR ')
  if (error !== null) throw helperError(error)
  let raw: unknown
  try {
    raw = JSON.parse(lineAfter(lines, 'DEVICE ') ?? '')
  } catch (err) {
    throw new ScanError('scan.protocol', 'wia device description unreadable', { cause: err })
  }
  const desc = wiaDescriptionFrom(raw)
  if (!desc) throw new ScanError('scan.protocol', 'wia device description malformed')
  const caps = wiaCapabilities({ ...desc, name: cleanDeviceText(desc.name) })
  capsCache.set(id, caps)
  return structuredClone(caps)
}

/**
 * WIA has no cheap status query (it would mean another connect), so a device
 * counts as idle; feeder and cover problems surface as the scan's error.
 */
export async function getWiaStatus(deviceId: string, options: WiaRunOptions = {}): Promise<ScannerStatus> {
  checkedDevice(deviceId, options)
  return { state: 'Idle', rawState: 'Idle', jobs: [] }
}

const isJpeg = (bytes: Uint8Array): boolean => bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8

/**
 * Runs one scan job. The helper saves each page into a private temp folder
 * (always removed) and reports it; pages are read as they arrive. Abort →
 * the helper is killed and the promise rejects with scan.cancelled.
 */
export async function scanWia(deviceId: string, settings: ScanSettings, options: WiaScanOptions = {}): Promise<WiaScanResult> {
  const id = checkedDevice(deviceId, options)
  const { signal, onPage } = options
  if (signal?.aborted) throw new ScanError('scan.cancelled', 'wia')
  const caps = options.caps ?? (await getWiaCapabilities(id, { ...options, timeoutMs: CAPS_TIMEOUT_MS }))
  const plan = wiaScanPlan(settings, caps)
  const { regionClamped, ...helperPlan } = plan

  const dir = await mkdtemp(join(os.tmpdir(), 'anvecon-scan-'))
  try {
    const pages: WiaPage[] = []
    let error: ScanError | null = null
    let done = false
    let reported = 0
    // Pages are read and announced one after the other, in order.
    let queue: Promise<void> = Promise.resolve()
    const failed = (err: unknown): void => {
      error ??= err instanceof ScanError ? err : new ScanError('scan.protocol', 'wia page unreadable', { cause: err })
    }
    const onLine = (line: string): void => {
      const page = /^PAGE (\d+)$/.exec(line)
      if (page) {
        const n = Number(page[1])
        // Only the next page of this job: the file name is never taken from the output.
        if (n !== reported + 1 || n > plan.maxPages) return failed(new ScanError('scan.protocol', `unexpected wia page ${n}`))
        reported = n
        queue = queue.then(async () => {
          if (error) return
          const bytes = new Uint8Array(await readFile(join(dir, `page-${String(n).padStart(4, '0')}.jpg`)))
          if (!isJpeg(bytes)) throw new ScanError('scan.protocol', 'wia page is not a JPEG')
          const entry: WiaPage = { index: n - 1, bytes, contentType: 'image/jpeg', dpi: plan.dpi }
          pages.push(entry)
          await onPage?.(entry)
        }).catch(failed)
      } else if (line.startsWith('ERROR ')) failed(helperError(line.slice(6).trim()))
      else if (line === 'DONE') done = true
    }
    const code = await runHelper(
      SCAN_SCRIPT,
      { ANVECON_WIA_DEVICE: id, ANVECON_WIA_PLAN: JSON.stringify(helperPlan), ANVECON_WIA_OUT: dir },
      onLine,
      { ...options, timeoutMs: options.timeoutMs ?? SCAN_IDLE_TIMEOUT_MS }
    )
    await queue
    if (signal?.aborted) throw new ScanError('scan.cancelled', 'wia')
    if (error) throw error
    if (!done || code !== 0) throw new ScanError('scan.device', `WIA helper exit ${code}`)
    if (!pages.length) throw new ScanError('scan.protocol', 'wia job delivered no page')
    return { pages, regionClamped }
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => undefined)
  }
}
