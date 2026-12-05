/**
 * External links the app may open in the system browser or mail client (About dialog).
 * The main process opens a URL only if {@link checkExternalUrl} accepts it; anything else
 * is refused, so a compromised renderer cannot launch arbitrary URLs or protocols.
 */

export const EXTERNAL_LINKS = {
  website: 'https://anvecon.com',
  github: 'https://github.com/anvecon',
  /** Privacy policy (also the Microsoft Store privacy policy URL until anvecon.com hosts it). */
  privacy: 'https://github.com/anvecon/pdf/blob/main/PRIVACY.md',
  email: 'mailto:contact@anvecon.com'
} as const

/** Hosts whose whole site may be opened over https. */
const SITE_HOSTS: ReadonlySet<string> = new Set(['anvecon.com', 'www.anvecon.com'])
/** GitHub: only the organisation page and paths below it. */
const GITHUB_HOST = 'github.com'
const GITHUB_ORG_PATH = '/anvecon'
const CONTACT_MAILTO = 'mailto:contact@anvecon.com'
const MAX_URL_LENGTH = 2048

/**
 * Returns the normalized URL to open when `url` is on the allowlist, otherwise null:
 * - https://anvecon.com and https://www.anvecon.com (any path),
 * - https://github.com/anvecon and paths below it (not /anvecon-other),
 * - mailto:contact@anvecon.com (no extra recipients or headers).
 * No credentials, no explicit port, no other scheme.
 */
export function checkExternalUrl(url: unknown): string | null {
  if (typeof url !== 'string' || url.length === 0 || url.length > MAX_URL_LENGTH) return null
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol === 'mailto:') {
    return parsed.href.toLowerCase() === CONTACT_MAILTO ? CONTACT_MAILTO : null
  }
  if (parsed.protocol !== 'https:') return null
  if (parsed.username !== '' || parsed.password !== '' || parsed.port !== '') return null
  const host = parsed.hostname.toLowerCase()
  if (SITE_HOSTS.has(host)) return parsed.href
  if (host === GITHUB_HOST) {
    const path = parsed.pathname
    if (path === GITHUB_ORG_PATH || path.startsWith(`${GITHUB_ORG_PATH}/`)) return parsed.href
  }
  return null
}
