/**
 * Update notification (installer build only): pure helpers shared by main and renderer.
 *
 * The main process asks GitHub's public API for the latest release at most once a day
 * (src/main/updates.ts). Nothing is downloaded or installed: the renderer shows a slim banner and
 * the release page opens in the browser. The Microsoft Store build never checks (the Store updates
 * it). Everything here is pure so it can be unit-tested.
 */

/**
 * Primary endpoint, on a domain Anvecon controls (a Cloudflare Worker, infra/update-worker/). It
 * returns the same JSON shape as GitHub's `releases/latest` (tag_name, html_url, body, draft,
 * prerelease), so one validator serves both. Installed apps keep the URL they shipped with, so this
 * indirection lets the source change later without an app update.
 */
export const PRIMARY_UPDATE_URL = 'https://update.anvecon.com/pdf/latest'
/** Fallback: GitHub's public API, used only when the primary fails. */
export const LATEST_RELEASE_API = 'https://api.github.com/repos/anvecon/pdf/releases/latest'
/** Release pages the banner may open on github.com (also accepted by shared/externalLinks.ts). */
export const RELEASES_PATH_PREFIX = '/anvecon/pdf/releases/'
/** The other allowed release page host: a future download page on anvecon.com. */
export const SITE_RELEASE_HOST = 'anvecon.com'
/** Minimum time between two automatic checks. */
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000
/** Delay of the first automatic check after startup. */
export const FIRST_CHECK_DELAY_MS = 10_000
/** Timeout of one request (primary and fallback each). */
export const REQUEST_TIMEOUT_MS = 8_000
/** Largest response accepted from the API (a release with long notes is a few KB). */
export const MAX_RESPONSE_BYTES = 512 * 1024
/** Release notes longer than this are cut (the release page has the full text). */
export const MAX_NOTES_LENGTH = 20_000

/** What the renderer gets about a newer release. */
export interface UpdateInfo {
  /** Version without the leading "v", e.g. '0.6.1'. */
  version: string
  /** The release page on github.com/anvecon/pdf/releases/… */
  releaseUrl: string
  /** Release notes as plain text / simple markdown ('' when the release has none). */
  notes: string
}

/** Result of a check ("Check now" in Settings shows it inline). */
export type UpdateCheckResult =
  | { status: 'available'; update: UpdateInfo }
  | { status: 'upToDate' }
  | { status: 'error' }
  | { status: 'unsupported' }

/** What the renderer asks once at startup. */
export interface UpdateStatus {
  /** False in the Microsoft Store build (the Store updates the app); Settings explains why. */
  supported: boolean
  /** A newer release from the last check (stored in settings), or null. */
  available: UpdateInfo | null
  /**
   * Set once after the app was updated: the previously used version and the current one. The
   * renderer shows the CHANGELOG entries between them. Null on a first install and in test
   * instances.
   */
  whatsNew: { from: string; to: string } | null
}

export interface UpdateApi {
  getUpdateStatus(): Promise<UpdateStatus>
  /** Runs a check now (Settings > Check now), ignoring the daily limit. */
  checkForUpdatesNow(): Promise<UpdateCheckResult>
  /** Fires when an automatic check finds a newer release. Returns an unsubscribe function. */
  onUpdateAvailable(callback: (update: UpdateInfo) => void): () => void
}

export const UPDATE_IPC = {
  getStatus: 'updates:get-status',
  checkNow: 'updates:check-now',
  available: 'updates:available'
} as const

// ---- Versions ---------------------------------------------------------------------------

export interface SemVer {
  major: number
  minor: number
  patch: number
  /** Pre-release identifiers ('1.0.0-beta.2' → ['beta', '2']); empty for a release. */
  pre: string[]
}

const SEMVER_RE = /^v?(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/

/** Parses '1.2.3', 'v1.2.3', '1.2.3-beta.1' (build metadata is ignored); null if invalid. */
export function parseVersion(text: unknown): SemVer | null {
  if (typeof text !== 'string' || text.length > 64) return null
  const m = SEMVER_RE.exec(text.trim())
  if (!m) return null
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] ? m[4].split('.') : [] }
}

function comparePre(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return a.length === 0 ? (b.length === 0 ? 0 : 1) : -1
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i]
    const y = b[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const xn = /^\d+$/.test(x)
    const yn = /^\d+$/.test(y)
    if (xn && yn) {
      const d = Number(x) - Number(y)
      if (d !== 0) return Math.sign(d)
    } else if (xn !== yn) {
      return xn ? -1 : 1
    } else if (x !== y) {
      return x < y ? -1 : 1
    }
  }
  return 0
}

/** Semver order: negative if a < b, 0 if equal, positive if a > b. Invalid versions sort lowest. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a)
  const y = parseVersion(b)
  if (!x || !y) return x ? 1 : y ? -1 : 0
  return Math.sign(x.major - y.major) || Math.sign(x.minor - y.minor) || Math.sign(x.patch - y.patch) || comparePre(x.pre, y.pre)
}

/** Version text without 'v' and build metadata ('v0.6.1' → '0.6.1'); null if invalid. */
export function normalizeVersion(text: unknown): string | null {
  const v = parseVersion(text)
  if (!v) return null
  return `${v.major}.${v.minor}.${v.patch}${v.pre.length ? `-${v.pre.join('.')}` : ''}`
}

// ---- API response -----------------------------------------------------------------------

/**
 * A release page, normalized; null otherwise. Allowed: https://github.com/anvecon/pdf/releases/…
 * and https://anvecon.com/… (a future download page). No credentials, port, query or fragment.
 */
export function checkReleaseUrl(url: unknown): string | null {
  if (typeof url !== 'string' || url.length === 0 || url.length > 512) return null
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  if (parsed.username !== '' || parsed.password !== '' || parsed.port !== '') return null
  if (parsed.search !== '' || parsed.hash !== '') return null
  if (parsed.hostname === SITE_RELEASE_HOST) return parsed.href
  if (parsed.hostname !== 'github.com') return null
  if (!parsed.pathname.startsWith(RELEASES_PATH_PREFIX) || parsed.pathname.length <= RELEASES_PATH_PREFIX.length) return null
  return parsed.href
}

/** Keeps printable text: drops control characters except tab and newline, normalizes newlines. */
function cleanNotes(body: string): string {
  // eslint-disable-next-line no-control-regex
  const text = body.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim()
  return text.length > MAX_NOTES_LENGTH ? `${text.slice(0, MAX_NOTES_LENGTH).trimEnd()}…` : text
}

/**
 * Validates the JSON of GET /repos/anvecon/pdf/releases/latest strictly. Returns null for anything
 * unexpected: not an object, a draft or prerelease, a tag that is not a release semver, an
 * html_url outside github.com/anvecon/pdf/releases/, or a body that is neither string nor null.
 */
export function parseLatestRelease(json: unknown): UpdateInfo | null {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null
  const r = json as Record<string, unknown>
  if (r.draft !== false || r.prerelease !== false) return null
  const version = parseVersion(r.tag_name)
  if (!version || version.pre.length > 0) return null
  const releaseUrl = checkReleaseUrl(r.html_url)
  if (!releaseUrl) return null
  if (r.body !== null && r.body !== undefined && typeof r.body !== 'string') return null
  return {
    version: `${version.major}.${version.minor}.${version.patch}`,
    releaseUrl,
    notes: typeof r.body === 'string' ? cleanNotes(r.body) : ''
  }
}

/**
 * Tries the endpoints in order (primary, then fallback) and returns the first valid release.
 * An endpoint counts as failed on any fetch error (DNS, network, timeout, non-2xx, malformed JSON)
 * and on a response {@link parseLatestRelease} rejects. One request per endpoint, no retries.
 * Resolves null when all fail; `onFailure` gets each failure (debug log).
 */
export async function fetchLatestRelease(
  urls: readonly string[],
  fetchJson: (url: string) => Promise<unknown>,
  onFailure?: (url: string, error: unknown) => void
): Promise<{ url: string; info: UpdateInfo } | null> {
  for (const url of urls) {
    try {
      const info = parseLatestRelease(await fetchJson(url))
      if (info) return { url, info }
      onFailure?.(url, new Error('unexpected release data'))
    } catch (err) {
      onFailure?.(url, err)
    }
  }
  return null
}

/** Validates an {@link UpdateInfo} read back from settings.json (same rules as the API). */
export function sanitizeUpdateInfo(value: unknown): UpdateInfo | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const version = parseVersion(v.version)
  const releaseUrl = checkReleaseUrl(v.releaseUrl)
  if (!version || version.pre.length > 0 || !releaseUrl || typeof v.notes !== 'string') return null
  return { version: `${version.major}.${version.minor}.${version.patch}`, releaseUrl, notes: cleanNotes(v.notes) }
}

// ---- Decisions --------------------------------------------------------------------------

export interface AutoCheckInput {
  /** Settings > "Check for updates". */
  enabled: boolean
  /** Microsoft Store build (`process.windowsStore`). */
  storeBuild: boolean
  /** Test copy of the app (shared/testInstance.ts). */
  testInstance: boolean
  /** Test instance only: the explicit env flag that allows the check while testing. */
  testOverride: boolean
}

/** Whether automatic checks may run at all: never in the Store build, a test instance or when off. */
export function autoCheckAllowed({ enabled, storeBuild, testInstance, testOverride }: AutoCheckInput): boolean {
  if (storeBuild || !enabled) return false
  return !testInstance || testOverride
}

/**
 * Whether a check is due: never checked, the last check is at least {@link CHECK_INTERVAL_MS} ago,
 * or its time lies in the future (the clock was set back).
 */
export function isCheckDue(now: number, lastCheck: number, interval: number = CHECK_INTERVAL_MS): boolean {
  if (!Number.isFinite(lastCheck) || lastCheck <= 0) return true
  if (lastCheck > now) return true
  return now - lastCheck >= interval
}

/**
 * Whether the banner offers `latest`: newer than the running version and not the version the user
 * skipped (a release newer than the skipped one is offered again).
 */
export function shouldOfferUpdate(latest: string, current: string, skippedVersion: string): boolean {
  if (!parseVersion(latest) || compareVersions(latest, current) <= 0) return false
  if (skippedVersion && parseVersion(skippedVersion) && compareVersions(latest, skippedVersion) <= 0) return false
  return true
}

/**
 * Startup: whether to show "What's new" (and for which range). Only when a previous version is
 * known and older than the running one: not on a first install, not after a downgrade.
 */
export function whatsNewRange(lastSeenVersion: string, current: string): { from: string; to: string } | null {
  if (!lastSeenVersion || !parseVersion(lastSeenVersion) || !parseVersion(current)) return null
  return compareVersions(current, lastSeenVersion) > 0 ? { from: lastSeenVersion, to: current } : null
}

// ---- CHANGELOG --------------------------------------------------------------------------

export interface ChangelogEntry {
  version: string
  /** The section's markdown without its heading. */
  body: string
}

/** Splits CHANGELOG.md into its `## x.y.z` sections (other sections such as "Unreleased" are skipped). */
export function parseChangelog(markdown: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = []
  let current: { version: string; lines: string[] } | null = null
  const flush = (): void => {
    if (current) entries.push({ version: current.version, body: current.lines.join('\n').trim() })
  }
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const heading = /^##\s+(.+?)\s*$/.exec(line)
    if (heading) {
      flush()
      const version = normalizeVersion(heading[1]!.split(/\s/)[0]!.replace(/^\[(.+)\]$/, '$1'))
      current = version ? { version, lines: [] } : null
      continue
    }
    if (current) current.lines.push(line)
  }
  flush()
  return entries
}

/**
 * The entries with from < version <= to, newest first. With `from` null: only the entry of `to`.
 */
export function changelogRange(entries: readonly ChangelogEntry[], from: string | null, to: string): ChangelogEntry[] {
  return entries
    .filter((e) => compareVersions(e.version, to) <= 0 && (from === null ? compareVersions(e.version, to) === 0 : compareVersions(e.version, from) > 0))
    .sort((a, b) => compareVersions(b.version, a.version))
}
