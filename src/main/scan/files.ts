/**
 * Save-to-folder for scans: folder checks, the remembered list of folders
 * chosen through the folder dialog, and writing files without ever
 * overwriting one. No Electron imports, so it is unit tested against a temp
 * folder; ipc.ts wires it to the dialog, the Documents folder and the shell.
 *
 * Guarantees:
 * - Only folders on the allowed list (chosen through the dialog, or the
 *   default folder) are written to, and only if they exist as directories.
 * - File names are sanitized (shared rules in src/shared/scan.ts); the final
 *   path must lie directly inside the folder; the extension is fixed by format.
 * - Files are created with the exclusive flag (`wx`): an existing file is
 *   never replaced, the next free name is used instead.
 * - A failed save removes the files it created (all or nothing).
 */
import { lstat, mkdir, open, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, resolve } from 'node:path'
import {
  MAX_SCAN_FOLDER_LENGTH,
  SCAN_FILE_FORMATS,
  allocateScanNames,
  scanNamePlan,
  type ScanFileFormat,
  type ScanIpcErrorCode
} from '../../shared/scan'

export class ScanFileError extends Error {
  constructor(readonly code: ScanIpcErrorCode) {
    super(code)
  }
}

/** Longest list of remembered folders. */
const MAX_REMEMBERED_FOLDERS = 100
/** Most files of one save. */
export const MAX_SCAN_FILES = 999
/** Largest single file (bytes). */
export const MAX_SCAN_FILE_BYTES = 1024 * 1024 * 1024

const caseInsensitive = process.platform === 'win32' || process.platform === 'darwin'

/** Comparable form of an absolute folder path. */
export function folderKey(folder: string): string {
  const full = resolve(folder)
  return caseInsensitive ? full.toLowerCase() : full
}

/** Shape check of a folder path from the renderer: absolute, one line, capped. Returns the resolved path or null. */
export function parseFolder(input: unknown): string | null {
  if (typeof input !== 'string' || !input || input.length > MAX_SCAN_FOLDER_LENGTH) return null
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(input)) return null
  if (!isAbsolute(input)) return null
  return resolve(input)
}

/**
 * Folders the user chose through the folder dialog, kept in a small JSON file
 * in userData. The renderer cannot add to it: only the dialog handler does.
 */
export class ScanFolderStore {
  private cache: string[] | null = null
  private chain: Promise<void> = Promise.resolve()

  constructor(private readonly file: string) {}

  private async load(): Promise<string[]> {
    if (this.cache) return this.cache
    let list: string[] = []
    try {
      const raw: unknown = JSON.parse(await readFile(this.file, 'utf8'))
      const items = raw && typeof raw === 'object' ? (raw as { folders?: unknown }).folders : undefined
      if (Array.isArray(items)) list = items.map(parseFolder).filter((f): f is string => f !== null).slice(0, MAX_REMEMBERED_FOLDERS)
    } catch {
      // missing or unreadable: nothing allowed yet
    }
    this.cache = list
    return list
  }

  async has(folder: string): Promise<boolean> {
    const key = folderKey(folder)
    return (await this.load()).some((f) => folderKey(f) === key)
  }

  /** Remembers a folder returned by the folder dialog (most recent first). */
  async add(folder: string): Promise<void> {
    const full = parseFolder(folder)
    if (!full) return
    const key = folderKey(full)
    const list = [full, ...(await this.load()).filter((f) => folderKey(f) !== key)].slice(0, MAX_REMEMBERED_FOLDERS)
    this.cache = list
    const json = JSON.stringify({ folders: list }, null, 2) + '\n'
    this.chain = this.chain
      .catch(() => undefined)
      .then(async () => {
        await mkdir(dirname(this.file), { recursive: true })
        const tmp = `${this.file}.${process.pid}.tmp`
        await writeFile(tmp, json, 'utf8')
        await rename(tmp, this.file)
      })
    await this.chain
  }
}

/**
 * Resolves the folder of a save request: '' = `defaultFolder`; anything else
 * must be absolute and allowed. The folder must exist and be a directory.
 */
export async function resolveScanFolder(
  input: unknown,
  defaultFolder: string,
  isAllowed: (folder: string) => Promise<boolean>
): Promise<string> {
  let folder: string | null
  if (input === '') folder = resolve(defaultFolder)
  else {
    folder = parseFolder(input)
    if (!folder) throw new ScanFileError('scan.invalidRequest')
    if (folderKey(folder) !== folderKey(defaultFolder) && !(await isAllowed(folder))) throw new ScanFileError('scan.folderNotAllowed')
  }
  try {
    if (!(await stat(folder)).isDirectory()) throw new ScanFileError('scan.folderNotFound')
  } catch (err) {
    if (err instanceof ScanFileError) throw err
    throw new ScanFileError('scan.folderNotFound')
  }
  return folder
}

/** The path for `fileName` in `folder`, or an error if it would not be a direct child (traversal guard). */
export function childPath(folder: string, fileName: string): string {
  const full = resolve(folder, fileName)
  if (folderKey(dirname(full)) !== folderKey(folder) || basename(full) !== fileName || fileName.includes('/') || fileName.includes('\\')) {
    throw new ScanFileError('scan.invalidRequest')
  }
  return full
}

const MAGIC: Record<ScanFileFormat, number[]> = {
  pdf: [0x25, 0x50, 0x44, 0x46, 0x2d],
  jpeg: [0xff, 0xd8, 0xff],
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
}

/** Do the bytes look like `format`? (The extension is chosen by format, so content and name agree.) */
export function matchesFormat(bytes: Uint8Array, format: ScanFileFormat): boolean {
  const magic = MAGIC[format]
  return bytes.length > magic.length && magic.every((b, i) => bytes[i] === b)
}

function isFormat(v: unknown): v is ScanFileFormat {
  return typeof v === 'string' && (SCAN_FILE_FORMATS as readonly string[]).includes(v)
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== 'ENOENT'
  }
}

/** Names saving `count` files would get now (nothing is written). */
export async function previewScanFileNames(folder: string, name: unknown, format: unknown, count: unknown): Promise<string[]> {
  if (typeof name !== 'string' || !isFormat(format) || !Number.isInteger(count) || (count as number) < 1 || (count as number) > MAX_SCAN_FILES) {
    throw new ScanFileError('scan.invalidRequest')
  }
  const claimed = new Set<string>()
  const names = await allocateScanNames(scanNamePlan(name, format), count as number, async (fileName) => {
    const path = childPath(folder, fileName)
    const key = folderKey(path)
    if (claimed.has(key) || (await exists(path))) return false
    claimed.add(key)
    return true
  })
  if (!names) throw new ScanFileError('scan.writeFailed')
  return names
}

/**
 * Writes `files` into `folder` (already resolved by {@link resolveScanFolder})
 * and returns the full paths written, in order. Never overwrites.
 */
export async function writeScanFiles(folder: string, name: unknown, format: unknown, files: unknown): Promise<string[]> {
  if (typeof name !== 'string' || !isFormat(format) || !Array.isArray(files) || !files.length || files.length > MAX_SCAN_FILES) {
    throw new ScanFileError('scan.invalidRequest')
  }
  if (format === 'pdf' && files.length !== 1) throw new ScanFileError('scan.invalidRequest')
  for (const f of files) {
    if (!(f instanceof Uint8Array) || f.byteLength > MAX_SCAN_FILE_BYTES || !matchesFormat(f, format)) throw new ScanFileError('scan.invalidRequest')
  }
  const list = files as Uint8Array[]
  const written: string[] = []
  let index = 0
  try {
    const names = await allocateScanNames(scanNamePlan(name, format), list.length, async (fileName) => {
      const path = childPath(folder, fileName)
      let handle
      try {
        handle = await open(path, 'wx')
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EEXIST') return false
        throw err
      }
      written.push(path)
      try {
        await handle.writeFile(list[index] as Uint8Array)
      } finally {
        await handle.close()
      }
      index++
      return true
    })
    if (!names) throw new ScanFileError('scan.writeFailed')
    return written
  } catch (err) {
    // All or nothing: remove what this save created.
    await Promise.all(written.map((p) => unlink(p).catch(() => undefined)))
    if (err instanceof ScanFileError) throw err
    throw new ScanFileError('scan.writeFailed')
  }
}
