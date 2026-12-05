import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  autoCheckAllowed,
  changelogRange,
  CHECK_INTERVAL_MS,
  checkReleaseUrl,
  compareVersions,
  fetchLatestRelease,
  isCheckDue,
  LATEST_RELEASE_API,
  normalizeVersion,
  parseChangelog,
  parseLatestRelease,
  parseVersion,
  PRIMARY_UPDATE_URL,
  sanitizeUpdateInfo,
  shouldOfferUpdate,
  whatsNewRange
} from '../../src/shared/updates.ts'
import { checkExternalUrl } from '../../src/shared/externalLinks.ts'
import { DEFAULT_SETTINGS, sanitizeRendererSettings, sanitizeSettings } from '../../src/shared/settings.ts'

const release = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  tag_name: 'v0.6.1',
  html_url: 'https://github.com/anvecon/pdf/releases/tag/v0.6.1',
  body: '- Fixed things',
  draft: false,
  prerelease: false,
  ...over
})

test('semver: parse and compare', () => {
  assert.deepEqual(parseVersion('v1.2.3'), { major: 1, minor: 2, patch: 3, pre: [] })
  assert.deepEqual(parseVersion('1.2.3-beta.2+build.5'), { major: 1, minor: 2, patch: 3, pre: ['beta', '2'] })
  for (const bad of ['1.2', '01.2.3', '1.2.3.4', 'v', '', 'x1.2.3', '1.2.3-', null, 5]) assert.equal(parseVersion(bad), null, String(bad))
  assert.ok(compareVersions('0.6.0', '0.5.3') > 0)
  assert.ok(compareVersions('0.5.10', '0.5.9') > 0)
  assert.ok(compareVersions('1.0.0', '0.99.99') > 0)
  assert.equal(compareVersions('v0.6.0', '0.6.0'), 0)
  assert.equal(compareVersions('0.6.0+a', '0.6.0+b'), 0)
  // Pre-releases sort below the release, by identifiers (numeric < alphanumeric).
  assert.ok(compareVersions('1.0.0-beta', '1.0.0') < 0)
  assert.ok(compareVersions('1.0.0-alpha.1', '1.0.0-alpha.beta') < 0)
  assert.ok(compareVersions('1.0.0-beta.2', '1.0.0-beta.11') < 0)
  assert.ok(compareVersions('1.0.0-alpha', '1.0.0-alpha.1') < 0)
  assert.ok(compareVersions('garbage', '0.0.1') < 0)
  assert.equal(normalizeVersion('v0.6.1'), '0.6.1')
})

test('release validator: accepts the GitHub / Worker shape', () => {
  assert.deepEqual(parseLatestRelease(release()), {
    version: '0.6.1',
    releaseUrl: 'https://github.com/anvecon/pdf/releases/tag/v0.6.1',
    notes: '- Fixed things'
  })
  assert.equal(parseLatestRelease(release({ body: null }))?.notes, '')
  assert.equal(parseLatestRelease(release({ body: undefined }))?.notes, '')
  // A future download page on anvecon.com.
  assert.equal(parseLatestRelease(release({ html_url: 'https://anvecon.com/pdf/download' }))?.releaseUrl, 'https://anvecon.com/pdf/download')
  // Extra fields of GitHub's JSON are ignored; control characters are dropped from notes.
  assert.equal(parseLatestRelease(release({ assets: [], author: {}, body: 'a\r\nb\u0007c' }))?.notes, 'a\nbc')
  assert.ok(parseLatestRelease(release({ body: 'x'.repeat(50_000) }))!.notes.length <= 20_001)
})

test('release validator: rejects unexpected data', () => {
  const bad: unknown[] = [
    null,
    'text',
    [],
    42,
    release({ draft: true }),
    release({ prerelease: true }),
    release({ draft: undefined }),
    release({ tag_name: 'v0.7.0-beta.1' }),
    release({ tag_name: 'latest' }),
    release({ tag_name: 7 }),
    release({ body: 12 }),
    release({ html_url: 'http://github.com/anvecon/pdf/releases/tag/v0.6.1' }),
    release({ html_url: 'https://github.com/evil/pdf/releases/tag/v0.6.1' }),
    release({ html_url: 'https://github.com/anvecon/pdf-other/releases/x' }),
    release({ html_url: 'https://github.com/anvecon/pdf/releases/' }),
    release({ html_url: 'https://github.com.evil.com/anvecon/pdf/releases/tag/v1' }),
    release({ html_url: 'https://user@github.com/anvecon/pdf/releases/tag/v1' }),
    release({ html_url: 'https://github.com:8443/anvecon/pdf/releases/tag/v1' }),
    release({ html_url: 'https://github.com/anvecon/pdf/releases/tag/v1?x=1' }),
    release({ html_url: 'https://www.anvecon.com/pdf' }),
    release({ html_url: 'https://evil-anvecon.com/pdf' }),
    release({ html_url: 'javascript:alert(1)' }),
    release({ html_url: 42 })
  ]
  for (const b of bad) assert.equal(parseLatestRelease(b), null, JSON.stringify(b))
})

test('release URLs are on the external-links allowlist', () => {
  for (const url of ['https://github.com/anvecon/pdf/releases/tag/v0.6.1', 'https://anvecon.com/pdf/download']) {
    assert.equal(checkReleaseUrl(url), url)
    assert.equal(checkExternalUrl(url), url)
  }
})

test('stored release: same rules when read back from settings', () => {
  const info = parseLatestRelease(release())!
  assert.deepEqual(sanitizeUpdateInfo(info), info)
  assert.equal(sanitizeUpdateInfo({ ...info, releaseUrl: 'https://example.com/' }), null)
  assert.equal(sanitizeUpdateInfo({ ...info, notes: 1 }), null)
  assert.deepEqual(sanitizeSettings({ latestRelease: info }), { latestRelease: info })
  assert.deepEqual(sanitizeSettings({ latestRelease: { ...info, version: 'x' } }), {})
  assert.deepEqual(sanitizeSettings({ latestRelease: null }), { latestRelease: null })
})

test('settings: update fields, renderer may not write the main-only ones', () => {
  assert.equal(DEFAULT_SETTINGS.checkForUpdates, true)
  assert.equal(DEFAULT_SETTINGS.skippedVersion, '')
  assert.deepEqual(sanitizeSettings({ checkForUpdates: false, skippedVersion: 'v0.6.1', lastSeenVersion: '0.5.2', lastUpdateCheck: 5 }), {
    checkForUpdates: false,
    skippedVersion: '0.6.1',
    lastSeenVersion: '0.5.2',
    lastUpdateCheck: 5
  })
  assert.deepEqual(sanitizeSettings({ checkForUpdates: 'yes', skippedVersion: 'bad', lastUpdateCheck: -1, lastSeenVersion: 3 }), {})
  assert.deepEqual(
    sanitizeRendererSettings({ skippedVersion: '0.6.1', lastUpdateCheck: 5, lastSeenVersion: '0.1.0', latestRelease: null }),
    { skippedVersion: '0.6.1' }
  )
})

test('scheduling: at most once per 24 h, never in Store / test / off', () => {
  const now = 1_800_000_000_000
  assert.equal(isCheckDue(now, 0), true)
  assert.equal(isCheckDue(now, now - CHECK_INTERVAL_MS), true)
  assert.equal(isCheckDue(now, now - CHECK_INTERVAL_MS + 1), false)
  assert.equal(isCheckDue(now, now - 60_000), false)
  assert.equal(isCheckDue(now, now + 60_000), true, 'clock set back')
  assert.equal(isCheckDue(now, Number.NaN), true)

  const base = { enabled: true, storeBuild: false, testInstance: false, testOverride: false }
  assert.equal(autoCheckAllowed(base), true)
  assert.equal(autoCheckAllowed({ ...base, enabled: false }), false)
  assert.equal(autoCheckAllowed({ ...base, storeBuild: true }), false)
  assert.equal(autoCheckAllowed({ ...base, storeBuild: true, testInstance: true, testOverride: true }), false)
  assert.equal(autoCheckAllowed({ ...base, testInstance: true }), false)
  assert.equal(autoCheckAllowed({ ...base, testInstance: true, testOverride: true }), true)
  assert.equal(autoCheckAllowed({ ...base, enabled: false, testInstance: true, testOverride: true }), false)
})

test('skippedVersion: the skipped release hides, a newer one shows', () => {
  assert.equal(shouldOfferUpdate('0.6.1', '0.6.0', ''), true)
  assert.equal(shouldOfferUpdate('0.6.0', '0.6.0', ''), false)
  assert.equal(shouldOfferUpdate('0.5.2', '0.6.0', ''), false)
  assert.equal(shouldOfferUpdate('0.6.1', '0.6.0', '0.6.1'), false)
  assert.equal(shouldOfferUpdate('0.6.2', '0.6.0', '0.6.1'), true)
  assert.equal(shouldOfferUpdate('0.6.1', '0.6.0', '0.7.0'), false)
  assert.equal(shouldOfferUpdate('0.6.1', '0.6.0', 'garbage'), true)
})

test("what's new: only after an upgrade with a known previous version", () => {
  assert.deepEqual(whatsNewRange('0.5.2', '0.6.0'), { from: '0.5.2', to: '0.6.0' })
  assert.equal(whatsNewRange('', '0.6.0'), null, 'first install')
  assert.equal(whatsNewRange('0.6.0', '0.6.0'), null)
  assert.equal(whatsNewRange('0.7.0', '0.6.0'), null, 'downgrade')
})

const CHANGELOG = `# Changelog

Intro text.

## Unreleased

- not yet

## 0.6.0

- **Update notification:** a banner.
  Continues here.

## 0.5.3

- Store listing.

## [0.5.2] - 2026-11-01

- Store package.

## 0.5.1

- Name.
`

test('CHANGELOG: sections and range extraction', () => {
  const entries = parseChangelog(CHANGELOG)
  assert.deepEqual(entries.map((e) => e.version), ['0.6.0', '0.5.3', '0.5.2', '0.5.1'])
  assert.equal(entries[0]!.body, '- **Update notification:** a banner.\n  Continues here.')
  assert.deepEqual(changelogRange(entries, '0.5.2', '0.6.0').map((e) => e.version), ['0.6.0', '0.5.3'])
  assert.deepEqual(changelogRange(entries, '0.5.0', '0.5.3').map((e) => e.version), ['0.5.3', '0.5.2', '0.5.1'])
  assert.deepEqual(changelogRange(entries, null, '0.6.0').map((e) => e.version), ['0.6.0'])
  assert.deepEqual(changelogRange(entries, '0.6.0', '0.6.0'), [])
})

test('CHANGELOG.md of the repo has an entry for the package version', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }
  const entries = parseChangelog(readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8'))
  assert.ok(entries.some((e) => e.version === pkg.version), `no "## ${pkg.version}" section`)
})

test('fallback order: primary fails, then GitHub, then the result', async () => {
  const calls: string[] = []
  const failures: string[] = []
  const responses: Record<string, () => unknown> = {
    [PRIMARY_UPDATE_URL]: () => {
      throw new Error('getaddrinfo ENOTFOUND update.anvecon.com')
    },
    [LATEST_RELEASE_API]: () => release()
  }
  const got = await fetchLatestRelease(
    [PRIMARY_UPDATE_URL, LATEST_RELEASE_API],
    async (url) => {
      calls.push(url)
      return responses[url]!()
    },
    (url) => failures.push(url)
  )
  assert.deepEqual(calls, [PRIMARY_UPDATE_URL, LATEST_RELEASE_API])
  assert.deepEqual(failures, [PRIMARY_UPDATE_URL])
  assert.equal(got?.url, LATEST_RELEASE_API)
  assert.equal(got?.info.version, '0.6.1')
})

test('fallback order: a working primary is the only request; invalid data falls back; all fail → null', async () => {
  const calls: string[] = []
  const fetchOk = async (url: string): Promise<unknown> => {
    calls.push(url)
    return release({ tag_name: 'v0.7.0' })
  }
  assert.equal((await fetchLatestRelease([PRIMARY_UPDATE_URL, LATEST_RELEASE_API], fetchOk))?.info.version, '0.7.0')
  assert.deepEqual(calls, [PRIMARY_UPDATE_URL])

  const invalidPrimary = async (url: string): Promise<unknown> => (url === PRIMARY_UPDATE_URL ? { message: 'Not Found' } : release())
  assert.equal((await fetchLatestRelease([PRIMARY_UPDATE_URL, LATEST_RELEASE_API], invalidPrimary))?.url, LATEST_RELEASE_API)

  let n = 0
  const allFail = async (): Promise<unknown> => {
    n++
    throw new Error('offline')
  }
  assert.equal(await fetchLatestRelease([PRIMARY_UPDATE_URL, LATEST_RELEASE_API], allFail), null)
  assert.equal(n, 2, 'one request per endpoint, no retries')
})
