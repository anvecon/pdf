/**
 * OCR window support in main: saving recognised text as a .txt file. Recognition runs in the
 * renderer; this is the only privileged surface it needs (see src/shared/ocr.ts).
 */
import { dialog, ipcMain, type BrowserWindow } from 'electron'
import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SaveResult } from '../shared/api'
import { checkTextSaveArgs, OCR_IPC, textFileContents, withTxtExtension } from '../shared/ocr'
import { openDialogStart, rememberFileFolder } from './dialogStart'

export function registerOcrIpc(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle(
    OCR_IPC.saveTextDialog,
    async (event, defaultName: unknown, text: unknown, title: unknown, docPath: unknown): Promise<SaveResult> => {
      const win = getWindow()
      if (!win || event.sender !== win.webContents) return { ok: false, error: 'ERR_INVALID_DATA' }
      const args = checkTextSaveArgs(defaultName, text)
      if (!args) return { ok: false, error: 'ERR_INVALID_DATA' }
      // Same start folder as Save As: last folder, the document's folder, Documents.
      const folder = await openDialogStart(docPath, 'text')
      const result = await dialog.showSaveDialog(win, {
        title: typeof title === 'string' ? title.slice(0, 200) : undefined,
        defaultPath: folder ? join(folder, args.name) : args.name,
        filters: [{ name: 'Text', extensions: ['txt'] }]
      })
      if (result.canceled || !result.filePath) return { ok: false }
      const target = withTxtExtension(result.filePath)
      try {
        const tmp = `${target}.${process.pid}.tmp`
        await writeFile(tmp, textFileContents(args.text), 'utf8')
        await rename(tmp, target)
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
      await rememberFileFolder(target)
      return { ok: true, path: target }
    }
  )
}
