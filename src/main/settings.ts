/**
 * Settings storage: a small JSON file in the user data folder
 * (%APPDATA%/ANVECON PDF/settings.json on Windows).
 *
 * Writes go to a temp file that is then renamed over the old one, so a crash
 * mid-write never leaves a truncated file. Writes are serialized.
 */
import { app } from 'electron'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, sanitizeSettings, type AppSettings } from '../shared/settings'

let cache: AppSettings | null = null
let writeChain: Promise<void> = Promise.resolve()

function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

export async function loadSettings(): Promise<AppSettings> {
  if (cache) return { ...cache }
  let stored: Partial<AppSettings> = {}
  try {
    stored = sanitizeSettings(JSON.parse(await readFile(settingsPath(), 'utf8')))
  } catch {
    // Missing or unreadable file: use defaults.
  }
  cache = { ...DEFAULT_SETTINGS, ...stored }
  return { ...cache }
}

export async function updateSettings(partial: unknown): Promise<AppSettings> {
  const next: AppSettings = { ...(await loadSettings()), ...sanitizeSettings(partial) }
  cache = next
  const path = settingsPath()
  const json = JSON.stringify(next, null, 2) + '\n'
  writeChain = writeChain
    .catch(() => undefined)
    .then(async () => {
      const tmp = `${path}.${process.pid}.tmp`
      await writeFile(tmp, json, 'utf8')
      await rename(tmp, path)
    })
  await writeChain
  return { ...next }
}

/**
 * Remembers the folder of a file the user opened or saved (`lastFolder`) or
 * picked as an image (`lastImageFolder`). Writes only on change; never throws.
 */
export async function rememberFolder(key: 'lastFolder' | 'lastImageFolder', folder: string | null): Promise<void> {
  if (!folder) return
  try {
    if ((await loadSettings())[key] === folder) return
    await updateSettings({ [key]: folder })
  } catch (err) {
    console.error('Could not remember folder', err)
  }
}
