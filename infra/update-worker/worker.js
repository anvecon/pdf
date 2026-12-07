/**
 * Anvecon PDF update endpoint: https://update.anvecon.com/pdf/latest
 *
 * Returns the latest release of anvecon/pdf in the same shape as GitHub's
 * `GET /repos/anvecon/pdf/releases/latest`, reduced to the fields the app validates:
 * { tag_name, html_url, body, draft, prerelease }.
 *
 * Source: the `update.json` asset of the latest release (scripts/make-update-json.mjs writes it;
 * upload it with every release). The GitHub API is not used: unauthenticated API calls are rate
 * limited per IP address, and Workers share their outgoing addresses, so the API answers 403.
 * The app falls back to GitHub itself when this endpoint fails, so any error becomes a 502.
 *
 * Privacy: this Worker logs nothing, stores nothing and never reads the client's IP address or
 * headers. Only the answer is cached at the edge (about 10 minutes).
 */

const UPDATE_JSON = 'https://github.com/anvecon/pdf/releases/latest/download/update.json'
const RELEASE_PREFIX = 'https://github.com/anvecon/pdf/releases/'
const USER_AGENT = 'Anvecon-Update-Worker/1.0 (+https://github.com/anvecon/pdf)'
const EDGE_TTL_SECONDS = 600
/** Cache key: one shared entry, independent of the client's request. */
const CACHE_KEY = 'https://update.anvecon.com/__cache/pdf/latest'

function json(body, status, cacheControl) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff'
    }
  })
}

/** The release, or `{ failed }` with the upstream status code or the step that failed. */
async function latestRelease() {
  const res = await fetch(UPDATE_JSON, { headers: { 'User-Agent': USER_AGENT } })
  if (!res.ok) return { failed: res.status }
  let r
  try {
    r = JSON.parse(await res.text())
  } catch {
    return { failed: 'json' }
  }
  if (!r || typeof r !== 'object' || typeof r.tag_name !== 'string' || typeof r.html_url !== 'string') return { failed: 'shape' }
  if (!r.html_url.startsWith(RELEASE_PREFIX)) return { failed: 'url' }
  return {
    tag_name: r.tag_name,
    html_url: r.html_url,
    body: typeof r.body === 'string' ? r.body : null,
    draft: false,
    prerelease: false
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
    }
    if (url.pathname !== '/pdf/latest') return json({ message: 'Not Found' }, 404, 'public, max-age=3600')

    const cache = caches.default
    const cached = await cache.match(CACHE_KEY)
    if (cached) return cached

    const release = await latestRelease().catch(() => ({ failed: 'fetch' }))
    // `upstream` is for whoever operates the Worker; the app ignores the body of any non-200 answer.
    if ('failed' in release) return json({ message: 'Upstream error', upstream: release.failed }, 502, 'no-store')

    const response = json(release, 200, `public, max-age=${EDGE_TTL_SECONDS}`)
    ctx.waitUntil(cache.put(CACHE_KEY, response.clone()))
    return response
  }
}
