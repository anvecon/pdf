/**
 * Start folders of the native file dialogs, wired to the settings and the OS
 * folders (the choice itself is the pure logic in dialogFolders.ts).
 * Test instances log each start folder, so it can be checked without a dialog.
 */
import { app } from 'electron'
import { dirname, resolve } from 'node:path'
import { loadSettings, rememberFolder } from './settings'
import { folderExists, imageDialogFolder, openDialogFolder, saveDialogPath } from './dialogFolders'
import { isTestInstance } from '../shared/testInstance'

const log = (kind: string, value: string | undefined): void => {
  if (isTestInstance({ argv: process.argv, env: process.env, appName: app.getName() })) {
    console.log(`[dialog] ${kind} start: ${value ?? '(OS default)'}`)
  }
}

function osFolder(name: 'documents' | 'pictures'): string | undefined {
  try {
    return app.getPath(name)
  } catch {
    return undefined
  }
}

async function lastFolders(): Promise<{ lastFolder: string; lastImageFolder: string }> {
  try {
    const { lastFolder, lastImageFolder } = await loadSettings()
    return { lastFolder, lastImageFolder }
  } catch {
    return { lastFolder: '', lastImageFolder: '' }
  }
}

/** `defaultPath` of the Open / insert-pages dialog: last folder, current document's folder, Documents. */
export async function openDialogStart(docPath: unknown, kind = 'open'): Promise<string | undefined> {
  const { lastFolder } = await lastFolders()
  const start = await openDialogFolder({ docPath, lastFolder, documents: osFolder('documents') }, folderExists)
  log(kind, start)
  return start
}

/** `defaultPath` of the Save As / Extract dialog: folder as for Open, plus the suggested file name. */
export async function saveDialogStart(docPath: unknown, fileName: unknown, kind = 'save'): Promise<string> {
  const { lastFolder } = await lastFolders()
  const start = await saveDialogPath({ docPath, fileName, lastFolder, documents: osFolder('documents') }, folderExists)
  log(kind, start)
  return start
}

/** `defaultPath` of the stamp / image pickers: last image folder, Pictures, Documents. */
export async function imageDialogStart(): Promise<string | undefined> {
  const { lastImageFolder } = await lastFolders()
  const start = await imageDialogFolder({ lastImageFolder, pictures: osFolder('pictures'), documents: osFolder('documents') }, folderExists)
  log('image', start)
  return start
}

/** After a document was opened (dialog, drag & drop, Open with, second instance) or saved: remember its folder. */
export const rememberFileFolder = (path: string): Promise<void> => rememberFolder('lastFolder', dirname(resolve(path)))
/** After a successful image pick: remember its folder. */
export const rememberImageFolder = (path: string): Promise<void> => rememberFolder('lastImageFolder', dirname(resolve(path)))
