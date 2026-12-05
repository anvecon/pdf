/**
 * Signatures and stamps library in `<userData>/stamps/`, plus the image file
 * dialog and clipboard image reader. Every path is built here from a
 * validated UUID; nothing from the renderer is used as a path.
 */
import { app, BrowserWindow, clipboard, dialog, ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join, resolve, sep } from 'node:path'
import { imageDialogStart, rememberImageFolder } from './dialogStart'
import {
  EDIT_IPC,
  MAX_IMAGE_BYTES,
  imageKindOf,
  isStampId,
  sanitizeStampIndex,
  sanitizeStampName,
  sanitizeStampUpdate,
  type PickedImage,
  type StampImageKind,
  type StampInfo
} from '../shared/stamps'

const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg']

function stampsDir(): string {
  return join(app.getPath('userData'), 'stamps')
}

function indexPath(): string {
  return join(stampsDir(), 'stamps.json')
}

/** Image file of a stamp; refuses anything that is not a UUID inside the stamps folder. */
function imagePath(id: unknown, kind: StampImageKind): string {
  if (!isStampId(id)) throw new Error('ERR_STAMP_NOT_FOUND')
  const dir = resolve(stampsDir())
  const path = resolve(dir, `${id}.${kind === 'png' ? 'png' : 'jpg'}`)
  if (!path.startsWith(dir + sep)) throw new Error('ERR_STAMP_NOT_FOUND')
  return path
}

function checkImage(bytes: unknown): { bytes: Uint8Array; kind: StampImageKind } {
  if (!(bytes instanceof Uint8Array)) throw new Error('ERR_INVALID_DATA')
  if (bytes.byteLength > MAX_IMAGE_BYTES) throw new Error('ERR_TOO_LARGE')
  const kind = imageKindOf(bytes)
  if (!kind) throw new Error('ERR_NOT_IMAGE')
  return { bytes, kind }
}

async function loadIndex(): Promise<StampInfo[]> {
  try {
    return sanitizeStampIndex(JSON.parse(await readFile(indexPath(), 'utf8')))
  } catch {
    return []
  }
}

let writeChain: Promise<unknown> = Promise.resolve()

/** Runs index changes one after another (read, modify, write via temp file + rename). */
function changeIndex<T>(change: (stamps: StampInfo[]) => Promise<{ stamps: StampInfo[]; result: T }>): Promise<T> {
  const run = async (): Promise<T> => {
    await mkdir(stampsDir(), { recursive: true })
    const { stamps, result } = await change(await loadIndex())
    const tmp = `${indexPath()}.${process.pid}.tmp`
    await writeFile(tmp, JSON.stringify(stamps, null, 2) + '\n', 'utf8')
    await rename(tmp, indexPath())
    return result
  }
  const task = writeChain.then(run, run)
  writeChain = task.catch(() => undefined)
  return task
}

function find(stamps: StampInfo[], id: unknown): StampInfo {
  const stamp = isStampId(id) ? stamps.find((s) => s.id === id) : undefined
  if (!stamp) throw new Error('ERR_STAMP_NOT_FOUND')
  return stamp
}

async function readImageFile(path: string): Promise<Uint8Array> {
  if (!IMAGE_EXTENSIONS.includes(extname(path).toLowerCase())) throw new Error('ERR_NOT_IMAGE')
  const info = await stat(path)
  if (!info.isFile()) throw new Error('ERR_NOT_FILE')
  if (info.size > MAX_IMAGE_BYTES) throw new Error('ERR_TOO_LARGE')
  const buf = await readFile(path)
  return checkImage(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)).bytes
}

export function registerStampIpc(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle(EDIT_IPC.listStamps, () => loadIndex())

  ipcMain.handle(EDIT_IPC.readStampImage, async (_e, id: unknown): Promise<Uint8Array> => {
    const stamp = find(await loadIndex(), id)
    return new Uint8Array(await readFile(imagePath(stamp.id, stamp.kind)))
  })

  ipcMain.handle(EDIT_IPC.addStamp, (_e, name: unknown, bytes: unknown): Promise<StampInfo> => {
    const image = checkImage(bytes)
    const cleanName = sanitizeStampName(name)
    if (!cleanName) throw new Error('ERR_INVALID_DATA')
    return changeIndex(async (stamps) => {
      const stamp: StampInfo = { id: randomUUID(), name: cleanName, kind: image.kind, width: null, opacity: 1, createdAt: Date.now() }
      await writeFile(imagePath(stamp.id, stamp.kind), image.bytes)
      return { stamps: [...stamps, stamp], result: stamp }
    })
  })

  ipcMain.handle(EDIT_IPC.updateStamp, (_e, id: unknown, update: unknown): Promise<StampInfo> => {
    const patch = sanitizeStampUpdate(update)
    return changeIndex(async (stamps) => {
      const next = { ...find(stamps, id), ...patch }
      return { stamps: stamps.map((s) => (s.id === next.id ? next : s)), result: next }
    })
  })

  ipcMain.handle(EDIT_IPC.deleteStamp, (_e, id: unknown): Promise<void> =>
    changeIndex(async (stamps) => {
      const stamp = find(stamps, id)
      await rm(imagePath(stamp.id, stamp.kind), { force: true })
      return { stamps: stamps.filter((s) => s.id !== stamp.id), result: undefined }
    })
  )

  ipcMain.handle(EDIT_IPC.openImageDialog, async (_e, title: unknown): Promise<PickedImage | null> => {
    const win = getWindow()
    const options: Electron.OpenDialogOptions = {
      title: typeof title === 'string' ? title : undefined,
      defaultPath: await imageDialogStart(),
      properties: ['openFile'],
      filters: [{ name: 'PNG, JPEG', extensions: ['png', 'jpg', 'jpeg'] }]
    }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const path = result.filePaths[0]
    if (result.canceled || !path) return null
    const picked = { name: basename(path), bytes: await readImageFile(path) }
    await rememberImageFolder(path)
    return picked
  })

  // Electron's W3C-style clipboard: the OS bitmap is offered as image/png.
  ipcMain.handle(EDIT_IPC.readClipboardImage, async (): Promise<Uint8Array | null> => {
    for (const item of await clipboard.read()) {
      const type = ['image/png', 'image/jpeg'].find((t) => item.types.includes(t))
      if (!type) continue
      const blob = (await item.getType(type)) as Blob
      if (blob.size > MAX_IMAGE_BYTES) throw new Error('ERR_TOO_LARGE')
      const bytes = new Uint8Array(await blob.arrayBuffer())
      if (imageKindOf(bytes)) return bytes
    }
    return null
  })
}
