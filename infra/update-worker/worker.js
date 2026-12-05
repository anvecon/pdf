/**
 * Anvecon PDF update endpoint: https://update.anvecon.com/pdf/latest
 *
 * Returns the latest GitHub release of anvecon/pdf in the same shape as GitHub's
 * `GET /repos/anvecon/pdf/releases/latest`, reduced to the fields the app validates:
 * { tag_name, html_url, body, draft, prerelease }. The app falls back to GitHub itself when this
 * endpoint fails, so any GitHub error becomes a 502.
 *
 * Privacy: this Worker logs nothing, stores nothing and never reads the client's IP address or
 * headers. Only GitHub's response is cached at the edge (about 10 minutes).
 */

const GITHUB_LATEST = 'https://api.github.com/repos/anvecon/pdf/releases/latest'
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

async function latestFromGitHub() {
  const res = await fetch(GITHUB_LATEST, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': USER_AGENT, 'X-GitHub-Api-Version': '2022-11-28' }
  })
  if (!res.ok) return null
  let r
  try {
    r = await res.json()
  } catch {
    return null
  }
  if (!r || typeof r !== 'object' || typeof r.tag_name !== 'string' || typeof r.html_url !== 'string') return null
  return {
    tag_name: r.tag_name,
    html_url: r.html_url,
    body: typeof r.body === 'string' ? r.body : null,
    draft: r.draft === true,
    prerelease: r.prerelease === true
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

    const release = await latestFromGitHub().catch(() => null)
    if (!release) return json({ message: 'Upstream error' }, 502, 'no-store')

    const response = json(release, 200, `public, max-age=${EDGE_TTL_SECONDS}`)
    ctx.waitUntil(cache.put(CACHE_KEY, response.clone()))
    return response
  }
}
