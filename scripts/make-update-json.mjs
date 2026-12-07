// node scripts/make-update-json.mjs v0.7.0
// Writes release/update.json for a published GitHub release (needs the gh CLI, signed in).
// Upload it to that release: gh release upload v0.7.0 release/update.json --clobber
// The update endpoint (infra/update-worker) reads it from releases/latest/download/update.json.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const tag = process.argv[2]
if (!/^v\d+\.\d+\.\d+$/.test(tag ?? '')) {
  console.error('Usage: node scripts/make-update-json.mjs v<major>.<minor>.<patch>')
  process.exit(1)
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const release = JSON.parse(
  execFileSync('gh', ['release', 'view', tag, '--repo', 'anvecon/pdf', '--json', 'tagName,url,body,isDraft,isPrerelease'], { encoding: 'utf8' })
)
if (release.isDraft || release.isPrerelease) {
  console.error(`${tag} is a draft or a prerelease; update.json is only for published releases.`)
  process.exit(1)
}
const out = { tag_name: release.tagName, html_url: release.url, body: release.body ?? '', draft: false, prerelease: false }
mkdirSync(join(root, 'release'), { recursive: true })
const file = join(root, 'release', 'update.json')
writeFileSync(file, JSON.stringify(out, null, 2) + '\n')
console.log('Wrote ' + file)
