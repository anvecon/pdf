/**
 * Scan profiles (pure, unit tested): named presets of the scan options and
 * the destination. Applying a profile goes through the same device fallback
 * as remembered options (`reconcileChoice`), and "modified" compares against
 * that reconciled profile, so a profile asking for more than the device
 * offers is not shown as changed just because of the fallback.
 */
import type { ScannerCapabilities } from '../../../core/scan/types'
import {
  DEFAULT_SCAN_FILE_NAME,
  DEFAULT_SCAN_PREFS,
  MAX_SCAN_PROFILES,
  SCAN_PROFILE_SEED_VERSION,
  cleanProfileName,
  type ScanCleanup,
  type ScanDestination,
  type ScanLayoutOptions,
  type ScanOptionValues,
  type ScanPageOptions,
  type ScanPrefs,
  type ScanProfile,
  type ScanProfileDevice
} from '../../../shared/scan'
import { effectiveTemplate } from './fileName'
import { reconcileChoice, resolveTarget, type ScanChoice } from './options'

/**
 * What the dialog shows: options, destination and image cleanup. Cleanup
 * fields that are missing count as off (the dialog may not carry them).
 */
export type ScanState = ScanOptionValues & ScanDestination & Partial<ScanCleanup> & Partial<ScanPageOptions> & Partial<ScanLayoutOptions>

/** The page rotation of a state (missing = none). */
export function pageOptionsOf(src: Partial<ScanPageOptions>): ScanPageOptions {
  return { rotatePages: src.rotatePages ?? DEFAULT_SCAN_PREFS.rotatePages }
}

/** Document type and passport layout of a state, missing fields filled with the defaults (standard). */
export function layoutOf(src: Partial<ScanLayoutOptions>): ScanLayoutOptions {
  return { docType: src.docType ?? DEFAULT_SCAN_PREFS.docType, passportLayout: src.passportLayout ?? DEFAULT_SCAN_PREFS.passportLayout }
}

/** ID card and passport scans: always the whole glass, no cleanup. */
export const isDocMode = (src: Partial<ScanLayoutOptions>): boolean => layoutOf(src).docType !== 'standard'

/** The cleanup settings of a state, missing fields filled with the defaults (off). */
export function cleanupOf(src: Partial<ScanCleanup>): ScanCleanup {
  return {
    skipBlank: src.skipBlank ?? DEFAULT_SCAN_PREFS.skipBlank,
    deskew: src.deskew ?? DEFAULT_SCAN_PREFS.deskew,
    cropToContent: src.cropToContent ?? DEFAULT_SCAN_PREFS.cropToContent
  }
}

const sameCleanup = (a: ScanCleanup, b: ScanCleanup): boolean =>
  a.skipBlank === b.skipBlank && a.deskew === b.deskew && a.cropToContent === b.cropToContent

export function stateOf(src: ScanState): ScanState & ScanCleanup & ScanPageOptions & ScanLayoutOptions {
  return {
    source: src.source,
    colorMode: src.colorMode,
    resolution: src.resolution,
    pageSize: src.pageSize,
    contentType: src.contentType,
    intent: src.intent,
    target: src.target,
    format: src.format,
    folder: src.folder,
    fileName: src.fileName,
    openAfter: src.openAfter,
    openFolderAfter: src.openFolderAfter,
    ...cleanupOf(src),
    ...pageOptionsOf(src),
    ...layoutOf(src)
  }
}

export function choiceOf(src: ScanOptionValues): ScanChoice {
  return {
    source: src.source,
    colorMode: src.colorMode,
    resolution: src.resolution,
    pageSize: src.pageSize,
    contentType: src.contentType,
    intent: src.intent
  }
}

/**
 * The state a profile gives on this device: options reconciled with the
 * capabilities (unchanged when not connected), the target made valid for
 * whether a document is open.
 */
export function applyProfile(profile: ScanProfile, caps: ScannerCapabilities | null, hasDocument: boolean): ScanState & ScanCleanup & ScanPageOptions & ScanLayoutOptions {
  const state = stateOf(profile)
  const choice = caps ? (reconcileChoice(caps, choiceOf(state)) ?? choiceOf(state)) : choiceOf(state)
  return { ...state, ...choice, target: resolveTarget(state.target, hasDocument) }
}

const sameChoice = (a: ScanChoice, b: ScanChoice): boolean =>
  a.source === b.source &&
  a.colorMode === b.colorMode &&
  a.resolution === b.resolution &&
  a.pageSize === b.pageSize &&
  a.contentType === b.contentType &&
  a.intent === b.intent

/**
 * Does the dialog state differ from the profile? Folder, format, name and
 * "open the folder afterwards" only count for the folder target, "open after
 * saving" only for PDF to a folder.
 * Cleanup settings and the page rotation count for the Standard type (the
 * ID card / passport modes do not use them).
 */
export function isProfileModified(profile: ScanProfile, state: ScanState, caps: ScannerCapabilities | null, hasDocument: boolean): boolean {
  const want = applyProfile(profile, caps, hasDocument)
  const wl = layoutOf(want)
  const sl = layoutOf(state)
  if (wl.docType !== sl.docType || (wl.docType === 'passport' && wl.passportLayout !== sl.passportLayout)) return true
  if (wl.docType !== 'standard') {
    // ID card / passport: source, page size and cleanup are not used (the whole glass, no cleanup).
    const a = choiceOf(want)
    const b = choiceOf(state)
    if (a.colorMode !== b.colorMode || a.resolution !== b.resolution || a.contentType !== b.contentType || a.intent !== b.intent) return true
    if (want.target !== state.target) return true
  } else {
    if (!sameChoice(choiceOf(want), choiceOf(state)) || want.target !== state.target) return true
    if (!sameCleanup(cleanupOf(want), cleanupOf(state))) return true
    if (pageOptionsOf(want).rotatePages !== pageOptionsOf(state).rotatePages) return true
  }
  if (want.target !== 'folder') return false
  if (want.format !== state.format || want.folder !== state.folder || want.openFolderAfter !== state.openFolderAfter) return true
  if (effectiveTemplate(want.fileName) !== effectiveTemplate(state.fileName)) return true
  return want.format === 'pdf' && want.openAfter !== state.openAfter
}

/** A new id not used by `existing` (letters, digits). */
export function newProfileId(existing: readonly { id: string }[], random: () => number = Math.random): string {
  const used = new Set(existing.map((p) => p.id))
  for (;;) {
    const id = `p${Date.now().toString(36)}${Math.floor(random() * 36 ** 6)
      .toString(36)
      .padStart(6, '0')}`
    if (!used.has(id)) return id
  }
}

export function makeProfile(id: string, name: string, state: ScanState, device: ScanProfileDevice | null): ScanProfile {
  return { id, name: cleanProfileName(name), ...stateOf(state), device }
}

/** Is there room for one more profile? */
export const canAddProfile = (profiles: readonly ScanProfile[]): boolean => profiles.length < MAX_SCAN_PROFILES

/** Localized names of the starting profiles. */
export interface BuiltinNames {
  colorPdf: string
  grayPdf: string
  photoJpeg: string
  idCardPdf: string
  passportPdf: string
}

/**
 * Starting profiles created on first use (names localized then; afterwards
 * they are ordinary profiles). Documents from the feeder (falls back to the
 * glass on devices without one), photos, ID cards and passports from the
 * glass; all save to the default folder with the plain "Scan" name.
 * `since`: only the profiles added after that seed version (0 = all).
 */
export function builtinProfiles(names: BuiltinNames, makeId: () => string, since = 0): ScanProfile[] {
  const dest: ScanDestination = { target: 'folder', format: 'pdf', folder: '', fileName: DEFAULT_SCAN_FILE_NAME, openAfter: false, openFolderAfter: true }
  const doc = { pageSize: 'A4', contentType: '', intent: 'Document' } as const
  const glass = { source: 'platen', colorMode: 'RGB24', resolution: 300, pageSize: 'full', contentType: '', intent: '' } as const
  const list: { version: number; make: () => ScanProfile }[] = [
    { version: 1, make: () => makeProfile(makeId(), names.colorPdf, { source: 'adfSimplex', colorMode: 'RGB24', resolution: 300, ...doc, ...dest }, null) },
    { version: 1, make: () => makeProfile(makeId(), names.grayPdf, { source: 'adfSimplex', colorMode: 'Grayscale8', resolution: 200, ...doc, ...dest }, null) },
    {
      version: 1,
      make: () =>
        makeProfile(
          makeId(),
          names.photoJpeg,
          { source: 'platen', colorMode: 'RGB24', resolution: 600, pageSize: 'full', contentType: 'Photo', intent: 'Photo', ...dest, format: 'jpeg' },
          null
        )
    },
    { version: 2, make: () => makeProfile(makeId(), names.idCardPdf, { ...glass, ...dest, docType: 'idCard', passportLayout: 'two' }, null) },
    { version: 2, make: () => makeProfile(makeId(), names.passportPdf, { ...glass, ...dest, docType: 'passport', passportLayout: 'two' }, null) }
  ]
  return list.filter((b) => b.version > since).map((b) => b.make())
}

/**
 * The built-in profiles still due for these prefs, as a prefs patch, or null
 * when there is nothing to do. A fresh install gets all of them; an install
 * seeded by an older version gets only the ones added since, once. Profiles
 * the user deleted are never brought back; the list limit is respected.
 */
export function seedProfiles(
  prefs: Pick<ScanPrefs, 'profiles' | 'profilesSeeded' | 'profilesSeedVersion'>,
  names: BuiltinNames,
  newId: (used: readonly { id: string }[]) => string = (used) => newProfileId(used)
): Pick<ScanPrefs, 'profiles' | 'profilesSeeded' | 'profilesSeedVersion'> | null {
  if (prefs.profilesSeeded && prefs.profilesSeedVersion >= SCAN_PROFILE_SEED_VERSION) return null
  const since = prefs.profilesSeeded ? Math.max(1, prefs.profilesSeedVersion) : 0
  const used: { id: string }[] = [...prefs.profiles]
  const added = builtinProfiles(names, () => {
    const id = newId(used)
    used.push({ id })
    return id
  }, since)
  const room = Math.max(0, MAX_SCAN_PROFILES - prefs.profiles.length)
  return { profiles: [...prefs.profiles, ...added.slice(0, room)], profilesSeeded: true, profilesSeedVersion: SCAN_PROFILE_SEED_VERSION }
}

/** Is the pinned device the one connected? (identity when both have one, else the address) */
export function sameDevice(pinned: ScanProfileDevice, connected: { url: string | null; id: string }): boolean {
  if (pinned.id && connected.id) return pinned.id === connected.id
  return !!connected.url && pinned.url === connected.url
}
