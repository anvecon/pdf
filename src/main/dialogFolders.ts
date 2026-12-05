/**
 * Start folders of the native file dialogs (pure logic, unit tested).
 *
 * The folder the user chose last wins: Open and Save As start in the last
 * folder a document was opened from or saved to (dialog, drag & drop, Open
 * with), then in the folder of the current document, then in Documents. Image pickers use their own last folder, then Pictures, then
 * Documents. A candidate is used only if it still exists: a deleted folder or
 * a disconnected network / Google Drive path is skipped. Nothing here throws.
 *
 * The existence check is injected, so tests need no file system;
 * {@link folderExists} is the real one (with a timeout for slow network paths).
 */
import { stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'

/** Resolves true when `folder` is an existing directory; must never reject. */
export type FolderExists = (folder: string) => Promise<boolean>

const MAX_PATH_LENGTH = 1024

/** An absolute, resolved folder path, or null for anything else (empty, relative, control characters, too long). */
export function cleanFolder(input: unknown): string | null {
  if (typeof input !== 'string' || !input || input.length > MAX_PATH_LENGTH) return null
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(input)) return null
  if (!isAbsolute(input)) return null
  return resolve(input)
}

/** Folder of a document path (the path must be absolute); null when there is none. */
export function folderOfFile(path: unknown): string | null {
  const full = cleanFolder(path)
  if (!full) return null
  const dir = dirname(full)
  return dir === full ? null : dir
}

/** The first candidate that is a valid folder and exists; null when none does. */
export async function firstExistingFolder(candidates: readonly unknown[], exists: FolderExists): Promise<string | null> {
  for (const candidate of candidates) {
    const folder = cleanFolder(candidate)
    if (!folder) continue
    let ok = false
    try {
      ok = await exists(folder)
    } catch {
      ok = false
    }
    if (ok) return folder
  }
  return null
}

export interface DocumentFolderInput {
  /** Path of the open document; null/'' for none or an unsaved document (e.g. a scan). */
  docPath?: unknown
  /** Last folder the user opened from or saved to (settings). */
  lastFolder?: unknown
  /** The user's Documents folder. */
  documents?: unknown
}

/**
 * Start folder of the Open dialog (and insert pages from PDF): last folder,
 * current document's folder, Documents; undefined lets the OS choose.
 */
export async function openDialogFolder(input: DocumentFolderInput, exists: FolderExists): Promise<string | undefined> {
  return (await firstExistingFolder([input.lastFolder, folderOfFile(input.docPath), input.documents], exists)) ?? undefined
}

/** A safe file name for a save dialog: the base name only, with a .pdf extension. */
export function pdfFileName(name: unknown, fallback = 'document.pdf'): string {
  let file = typeof name === 'string' ? basename(name.replace(/[\u0000-\u001f\u007f]/g, '')).trim() : ''
  if (!file || file === '.' || file === '..') file = fallback
  if (!/\.pdf$/i.test(file)) file += '.pdf'
  return file
}

/**
 * `defaultPath` of a Save As / Extract dialog: folder (last folder, current
 * document's folder, Documents) joined with the suggested file name. Without any
 * existing folder only the file name is returned and the OS picks the folder.
 */
export async function saveDialogPath(input: DocumentFolderInput & { fileName?: unknown }, exists: FolderExists): Promise<string> {
  const name = pdfFileName(input.fileName)
  const folder = await openDialogFolder(input, exists)
  return folder ? join(folder, name) : name
}

export interface ImageFolderInput {
  /** Last folder an image or stamp was picked from (settings). */
  lastImageFolder?: unknown
  pictures?: unknown
  documents?: unknown
}

/** Start folder of the stamp / image file pickers; undefined lets the OS choose. */
export async function imageDialogFolder(input: ImageFolderInput, exists: FolderExists): Promise<string | undefined> {
  return (await firstExistingFolder([input.lastImageFolder, input.pictures, input.documents], exists)) ?? undefined
}

/**
 * Real existence check: true for an existing directory. Errors and slow
 * answers (a disconnected network drive can take many seconds) count as
 * "does not exist", so a dialog never waits long and never fails.
 */
export function folderExists(folder: string, timeoutMs = 1500): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const check = stat(folder).then(
    (info) => info.isDirectory(),
    () => false
  )
  const timeout = new Promise<boolean>((done) => {
    timer = setTimeout(() => done(false), timeoutMs)
  })
  return Promise.race([check, timeout]).finally(() => clearTimeout(timer))
}
