/**
 * Renderer-side copy of the persisted settings. Loaded once before the first
 * render (`loadSettings()`), updated optimistically and written through to
 * the main process. The language is handled by the i18n module.
 */
import { useSyncExternalStore } from 'react'
import { DEFAULT_SETTINGS, type AppSettings } from '../../../shared/settings'

let settings: AppSettings = { ...DEFAULT_SETTINGS }
const listeners = new Set<() => void>()

function set(next: AppSettings): void {
  settings = next
  listeners.forEach((l) => l())
}

export const settingsStore = {
  getState: (): AppSettings => settings,

  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },

  /** Merges `partial` at once and persists it; a failed write keeps the in-memory value. */
  update(partial: Partial<AppSettings>): void {
    set({ ...settings, ...partial })
    window.api.setSettings(partial).catch((err: unknown) => console.error('Ayarlar kaydedilemedi', err))
  }
}

/** Reads the stored settings; call once before the first render. */
export async function loadSettings(): Promise<void> {
  try {
    set(await window.api.getSettings())
  } catch {
    // Keep the defaults.
  }
}

export function useSettings(): AppSettings {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.getState)
}
