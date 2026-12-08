/**
 * Pure logic of the scanner picker (framework-free, unit tested): display
 * labels that tell several devices of the same model apart, the entries of
 * the "Scanner" dropdown, and finding the remembered scanner among the
 * discovered ones (also when its address changed).
 */
import { isWiaDeviceUrl, normalizeDeviceUrl, wiaDeviceIdOf, type ScannerListEntry, type ScanPrefs } from '../../../shared/scan'

/** Dropdown value of "Enter address manually…". */
export const MANUAL_DEVICE = '__manual__'

/** The scanner remembered in the settings (picked from the list earlier). */
export interface RememberedDevice {
  id: string
  label: string
  url: string
}

/** One entry of the "Scanner" dropdown. */
export interface DeviceOption {
  id: string
  label: string
  url: string
  /** Secondary text (location, address; "Windows driver" for WIA); '' if none. */
  hint: string
  /** The discovered device; absent for a remembered device the last search did not find. */
  entry?: ScannerListEntry
}

/**
 * Translated words for a scanner installed in Windows (WIA), passed in by the
 * dialog: `label` goes in parentheses after a name that a network scanner
 * also has, `hint` is the secondary text. '' = leave it out.
 */
export interface WiaText {
  label: string
  hint: string
}

const NO_WIA_TEXT: WiaText = { label: '', hint: '' }

const lower = (s: string): string => s.toLocaleLowerCase('en-US')

const isWia = (e: ScannerListEntry): boolean => e.kind === 'wia'

/** "scanner.local" → "scanner"; '' stays ''. */
function shortHost(host: string): string {
  return host.replace(/\.local\.?$/i, '')
}

/**
 * What the instance name adds to the model: "HP LaserJet M428f [A1B2C3]" with
 * model "HP LaserJet M428f" → "A1B2C3". The whole name when it does not start
 * with the model; '' when there is no model (the name is then the label).
 */
export function nameSuffix(entry: Pick<ScannerListEntry, 'name' | 'model'>): string {
  if (!entry.model) return ''
  const name = entry.name.trim()
  if (lower(name) === lower(entry.model)) return ''
  if (!lower(name).startsWith(lower(entry.model))) return name
  return name
    .slice(entry.model.length)
    .replace(/^[\s\-–—:/,·([{]+/, '')
    .replace(/[\s\-–—:/,·)\]}]+$/, '')
    .trim()
}

const base = (e: ScannerListEntry): string => e.model || e.name

type Pick1 = (e: ScannerListEntry) => string
/** Disambiguators, in order of preference. */
const KINDS: Pick1[] = [nameSuffix, (e) => e.note ?? '', (e) => shortHost(e.host), (e) => e.address ?? '']

function distinct(values: string[]): boolean {
  return values.every((v) => v !== '') && new Set(values.map(lower)).size === values.length
}

/**
 * Display label per entry id. A model shown once is labelled by the model
 * alone. Entries sharing a model get the first detail that tells them all
 * apart: the instance name suffix, the location, the host name, the address.
 * If none does, the available details are combined, and a number is added as
 * a last resort, so labels are always unique.
 * A Windows (WIA) scanner has none of these details (its note is the
 * manufacturer): it gets `wiaLabel` when a network scanner shares its name,
 * and Windows scanners of the same name are numbered.
 */
export function scannerLabels(entries: readonly ScannerListEntry[], wiaLabel = ''): Map<string, string> {
  const groups = new Map<string, ScannerListEntry[]>()
  for (const e of entries) {
    const key = lower(base(e))
    const g = groups.get(key)
    if (g) g.push(e)
    else groups.set(key, [e])
  }
  const labels = new Map<string, string>()
  for (const all of groups.values()) {
    const group = all.filter((e) => !isWia(e))
    for (const e of all) {
      if (isWia(e)) labels.set(e.id, group.length && wiaLabel ? `${base(e)} (${wiaLabel})` : base(e))
    }
    if (group.length === 1) {
      const e = group[0] as ScannerListEntry
      labels.set(e.id, base(e))
      continue
    }
    const kind = KINDS.find((k) => distinct(group.map(k)))
    for (const e of group) {
      const detail = kind ? kind(e) : [...new Set(KINDS.map((k) => k(e)).filter(Boolean))].join(' · ')
      labels.set(e.id, detail ? `${base(e)} (${detail})` : base(e))
    }
  }
  // Last resort: still equal labels get a running number.
  const seen = new Map<string, number>()
  for (const e of entries) {
    const label = labels.get(e.id) as string
    const n = (seen.get(lower(label)) ?? 0) + 1
    seen.set(lower(label), n)
    if (n > 1) labels.set(e.id, `${label} #${n}`)
  }
  return labels
}

/**
 * Secondary text for a device: location and address (or host name). For a
 * Windows (WIA) scanner: `wiaHint` and the manufacturer, unless the name
 * already says it.
 */
export function deviceHint(entry: ScannerListEntry, wiaHint = ''): string {
  if (isWia(entry)) {
    const maker = entry.note && !lower(entry.name).includes(lower(entry.note)) ? entry.note : ''
    return [wiaHint, maker].filter(Boolean).join(' · ')
  }
  return [entry.note, entry.address || shortHost(entry.host)].filter(Boolean).join(' · ')
}

/** The device picked from the list earlier, or null (none, or an address typed by hand). */
export function rememberedDevice(prefs: Pick<ScanPrefs, 'deviceId' | 'deviceLabel' | 'deviceUrl'>): RememberedDevice | null {
  if (!prefs.deviceId || !prefs.deviceUrl) return null
  return { id: prefs.deviceId, label: prefs.deviceLabel || fallbackLabel(prefs.deviceUrl), url: prefs.deviceUrl }
}

/** Host name of a device URL (the device id of a Windows scanner), for a remembered device without a label. */
export function fallbackLabel(url: string): string {
  if (isWiaDeviceUrl(url)) return wiaDeviceIdOf(url) ?? url
  try {
    return new URL(url).hostname || url
  } catch {
    return url
  }
}

/**
 * The discovered entry for the remembered scanner. A device picked from the
 * list is matched by identity only, so it is found at a new address and a
 * different device that took over its old address is not mistaken for it.
 * A typed address (no identity) is matched by URL.
 */
export function findRemembered(
  prefs: Pick<ScanPrefs, 'deviceId' | 'deviceUrl'>,
  entries: readonly ScannerListEntry[]
): ScannerListEntry | null {
  if (prefs.deviceId) return entries.find((e) => e.id === prefs.deviceId) ?? null
  const url = normalizeDeviceUrl(prefs.deviceUrl)
  if (!url) return null
  return entries.find((e) => e.url === url) ?? null
}

/**
 * Dropdown entries: the discovered devices sorted by label, plus the
 * remembered device when the search did not (or not yet) report it, so it
 * stays selectable. `staleLabel` decorates that entry once a search is done.
 */
export function deviceOptions(
  entries: readonly ScannerListEntry[] | null,
  remembered: RememberedDevice | null,
  staleLabel: (label: string) => string,
  wia: WiaText = NO_WIA_TEXT
): DeviceOption[] {
  const list = entries ?? []
  const labels = scannerLabels(list, wia.label)
  const options: DeviceOption[] = list
    .map((entry) => ({ id: entry.id, label: labels.get(entry.id) as string, url: entry.url, hint: deviceHint(entry, wia.hint), entry }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }))
  if (remembered && !list.some((e) => e.id === remembered.id)) {
    options.unshift({
      id: remembered.id,
      label: entries === null ? remembered.label : staleLabel(remembered.label),
      url: remembered.url,
      hint: isWiaDeviceUrl(remembered.url) ? wia.hint : ''
    })
  }
  return options
}

/**
 * What the "address" text box shows for a device address: a Windows (WIA)
 * address is not a network address and is never shown or typed there.
 */
export function manualAddress(url: string): string {
  return isWiaDeviceUrl(url) ? '' : url
}

/** The device to pick by itself after a search: only when nothing is chosen and exactly one was found. */
export function autoPick(entries: readonly ScannerListEntry[], selected: string): ScannerListEntry | null {
  return selected === '' && entries.length === 1 ? (entries[0] as ScannerListEntry) : null
}
