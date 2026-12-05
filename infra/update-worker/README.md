# Update endpoint (Cloudflare Worker)

`https://update.anvecon.com/pdf/latest` tells the installer version of Anvecon PDF which release is
the latest. The app asks it at most once a day; if it fails (not deployed, DNS or network error,
timeout, non-2xx, invalid JSON) the app asks GitHub's public API instead
(`https://api.github.com/repos/anvecon/pdf/releases/latest`). The Microsoft Store version never
asks either.

Installed apps keep the URL they shipped with, so this endpoint is an indirection Anvecon
controls: the source of the answer can change later without an app update.

## What it returns

The same JSON shape as GitHub's `releases/latest`, reduced to the fields the app validates
(`src/shared/updates.ts`, `parseLatestRelease`):

```json
{
  "tag_name": "v0.6.0",
  "html_url": "https://github.com/anvecon/pdf/releases/tag/v0.6.0",
  "body": "Release notes (markdown)",
  "draft": false,
  "prerelease": false
}
```

`html_url` must be on `https://github.com/anvecon/pdf/releases/…` or `https://anvecon.com/…`;
anything else is rejected by the app. GitHub's answer is cached at the edge for about 10 minutes
(`Cache-Control: public, max-age=600`). A GitHub error gives `502` with `Cache-Control: no-store`,
so the app falls back to GitHub itself. Other paths give `404`, other methods `405`.

## Privacy

The Worker logs nothing, stores nothing and never reads the client's IP address or request
headers. Workers Logs (observability) is off in `wrangler.toml`; keep it off in the dashboard too.
Cloudflare processes the IP address to deliver the request, as for any website
([Cloudflare privacy policy](https://www.cloudflare.com/privacypolicy/)).

## Deploy

Requirement: the `anvecon.com` zone is on Cloudflare (DNS managed there).

### Option A: dashboard (copy and paste)

1. Cloudflare dashboard > **Workers & Pages** > **Create** > **Create Worker** (start from "Hello
   World").
2. Name it `anvecon-update` and click **Deploy**.
3. **Edit code**, replace everything with the contents of `worker.js`, then **Deploy**.
4. Worker > **Settings** > **Domains & Routes** > **Add** > **Custom domain**: enter
   `update.anvecon.com` and confirm. Cloudflare creates the DNS record and the certificate
   (can take a few minutes).
5. Same **Settings** page: under **Domains & Routes** turn off the `workers.dev` route, and under
   **Observability** make sure Workers Logs is disabled.
6. Check it (see "Verify").

### Option B: wrangler CLI

```bash
cd infra/update-worker
npx wrangler login        # opens the browser once
npx wrangler deploy       # uses wrangler.toml: name, custom domain, logs off
```

### Verify

```bash
curl -i https://update.anvecon.com/pdf/latest
```

Expect `200`, `Content-Type: application/json`, `Cache-Control: public, max-age=600` and the JSON
above with the newest release's tag. `curl -i https://update.anvecon.com/other` must give `404`.

### Update or remove

Edit `worker.js` and deploy again (paste in the dashboard or `npx wrangler deploy`). Deleting the
Worker is safe: the app falls back to GitHub by itself.
