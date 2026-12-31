import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import { readFile, stat, writeFile, rename } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, isAbsolute, join, resolve } from 'node:path'
import { IPC, type OpenedFile, type OpenFileError, type SaveResult } from '../shared/api'
import { loadSettings, updateSettings } from './settings'
import { isPdfPath, OpenQueue, pdfsFromArgv } from './openQueue'
import { openDialogStart, rememberFileFolder, saveDialogStart } from './dialogStart'
import { sanitizeRendererSettings } from '../shared/settings'
import { registerPrintIpc } from './print'
import { registerScanIpc } from './scan'
import { registerStampIpc } from './stamps'
import { registerUpdates } from './updates'
import { registerOcrIpc } from './ocr'
import { isTestInstance, OFFICIAL_APP_NAME, testTitle } from '../shared/testInstance'
import { checkExternalUrl } from '../shared/externalLinks'
// Window and taskbar icon, also for dev runs (the packaged exe carries build/icon.ico too).
// On Windows the .ico, so the 16 px title bar gets the small variant instead of a downscaled 256 px.
// resources/ is electron-vite's publicDir: these are paths to resources/icons/ beside out/
// (packaged: app.asar.unpacked, see files and asarUnpack in electron-builder.yml).
import appIconIco from '../../resources/icons/app.ico?asset&asarUnpack'
import appIconPng from '../../resources/icons/app-256.png?asset&asarUnpack'

const isDev = !app.isPackaged
/**
 * Microsoft Store build (MSIX, `npm run dist:store`): Electron sets `process.windowsStore` when the
 * app runs with package identity. What differs from the NSIS build:
 * - The Store installs, updates and uninstalls the app. build/installer.nsh (license page, options
 *   page, upgrade notice, Default apps prompt, uninstall cleanup) does not exist there; the app
 *   itself shows none of these, so nothing in the UI needs hiding today. Anything NSIS-only added
 *   to the app later must check this flag.
 * - Never self-update: the Store build must not check for, download or install updates by itself
 *   (Store policy). The NSIS build's update notification (src/main/updates.ts, a daily look at
 *   GitHub's latest release) stays off when this is true; Settings explains why.
 * - %APPDATA% writes are redirected to the package's private folder, so userData (settings.json,
 *   stamps/, scan-folders.json) is separate from an NSIS install's and is removed on uninstall.
 * - The AppUserModelID comes from the package (<PackageFamilyName>!AnveconPDF); see whenReady.
 * Unaffected: the single-instance lock, "Open with" (the path arrives in argv, as with NSIS), file
 * dialogs, shell.showItemInFolder, shell.openExternal and isTestInstance (no flag, same app name).
 */
const isStorePackage = process.windowsStore === true
/** Test copy (flag, env, renamed app or own user data dir): the window title starts with "[TEST] ". */
const testInstance = isTestInstance({ argv: process.argv, env: process.env, appName: app.getName() })
let mainWindow: BrowserWindow | null = null
/** Files to open as tabs (argv, second instances, Open dialog); held until the renderer listens. */
const openQueue = new OpenQueue(sendOpenFile)
/** Whether the renderer reports unsaved changes in any tab; closing then asks the renderer first. */
let documentDirty = false
/** Paths main itself read as a document or wrote (keys: see docKey); "Show in folder" accepts only these. */
const knownDocuments = new Set<string>()
/** Paths of the documents open in the renderer's tabs right now (keys: see docKey). */
let openDocuments = new Set<string>()
const MAX_OPEN_DOCUMENTS = 1000

/** Comparison key of a document path (Windows paths are case-insensitive). */
function docKey(path: string): string {
  return resolve(path).toLowerCase()
}
/** Set once the renderer has resolved unsaved changes and asked to close. */
let closeConfirmed = false

const MAX_FILE_BYTES = 1024 * 1024 * 1024 // 1 GiB safety limit

async function readPdf(path: string): Promise<Uint8Array> {
  if (typeof path !== 'string' || !isPdfPath(path)) {
    throw new Error('ERR_NOT_PDF')
  }
  const info = await stat(path)
  if (!info.isFile()) throw new Error('ERR_NOT_FILE')
  if (info.size > MAX_FILE_BYTES) throw new Error('ERR_TOO_LARGE')
  const buf = await readFile(path)
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
}

async function openedFile(path: string): Promise<OpenedFile> {
  return { path, bytes: await readPdf(path) }
}

/** "Show in folder": an absolute .pdf path that is open in a tab and was opened or saved by main. */
function showablePath(path: unknown): string | null {
  if (typeof path !== 'string' || !path || path.length > 1024 || !isAbsolute(path) || !isPdfPath(path)) return null
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(path)) return null
  const key = docKey(path)
  return knownDocuments.has(key) && openDocuments.has(key) && existsSync(path) ? resolve(path) : null
}

/**
 * Reads a file that becomes an open document (dialog, drag & drop, Open with,
 * second instance) and remembers its folder: the next Open dialog starts in
 * the folder of the last document the user opened, however it was opened.
 */
async function openDocumentFile(path: string): Promise<OpenedFile> {
  const file = await openedFile(path)
  knownDocuments.add(docKey(file.path))
  await rememberFileFolder(file.path)
  return file
}

/** Writes via a temp file + rename so a failed write never truncates the original. */
async function writePdf(path: string, bytes: Uint8Array): Promise<SaveResult> {
  try {
    if (typeof path !== 'string' || !isPdfPath(path)) {
      return { ok: false, error: 'ERR_NOT_PDF' }
    }
    if (!(bytes instanceof Uint8Array)) return { ok: false, error: 'ERR_INVALID_DATA' }
    const tmp = `${path}.${process.pid}.tmp`
    await writeFile(tmp, bytes)
    await rename(tmp, path)
    knownDocuments.add(docKey(path))
    return { ok: true, path }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

async function sendOpenFile(path: string): Promise<void> {
  try {
    const file = await openDocumentFile(path)
    mainWindow?.webContents.send(IPC.openFile, file)
  } catch (err) {
    const info: OpenFileError = { name: basename(path), error: err instanceof Error ? err.message : String(err) }
    mainWindow?.webContents.send(IPC.openFileError, info)
  }
}

function focusWindow(): void {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 720,
    minHeight: 480,
    show: false,
    title: testInstance ? testTitle(OFFICIAL_APP_NAME) : OFFICIAL_APP_NAME,
    icon: process.platform === 'win32' ? appIconIco : appIconPng,
    backgroundColor: '#eef0f4',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false
    }
  })

  // Opens maximized; width / height above are the size after "restore down".
  mainWindow.once('ready-to-show', () => {
    mainWindow?.maximize()
    mainWindow?.show()
  })
  // The renderer sets document.title; a test instance gets the prefix on every change.
  if (testInstance) {
    mainWindow.on('page-title-updated', (event, title) => {
      event.preventDefault()
      mainWindow?.setTitle(testTitle(title))
    })
  }
  mainWindow.on('closed', () => {
    mainWindow = null
    openQueue.setReady(false)
  })

  const wc = mainWindow.webContents

  // With unsaved changes the renderer decides: it shows Save / Don't save /
  // Cancel and answers with IPC.closeWindow (see registerIpc).
  mainWindow.on('close', (event) => {
    if (closeConfirmed || !documentDirty) return
    event.preventDefault()
    wc.send(IPC.closeRequest)
  })
  // A reloaded, crashed or hung renderer can no longer answer: never block closing on it.
  const forgetDirty = (): void => {
    documentDirty = false
  }
  wc.on('did-start-loading', forgetDirty)
  wc.on('render-process-gone', forgetDirty)
  mainWindow.on('unresponsive', forgetDirty)
  // A new or crashed page does not listen (yet): hold files until it reports IPC.readyForFiles.
  const holdFiles = (): void => openQueue.setReady(false)
  wc.on('did-navigate', holdFiles)
  wc.on('render-process-gone', holdFiles)

  // Never navigate away from the app (e.g. a PDF dropped outside the drop zone).
  wc.on('will-navigate', (event, url) => {
    if (url !== wc.getURL()) event.preventDefault()
  })
  // External links open in the default browser; no new Electron windows.
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  wc.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))

  if (isDev) {
    // Mirror renderer console into the main-process console during development.
    wc.on('console-message', (details) => {
      console.log(`[renderer:${details.level}] ${details.message}`)
    })
    wc.on('before-input-event', (_event, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') wc.toggleDevTools()
    })
  }

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function registerIpc(): void {
  // Dialog titles come from the renderer, which owns the UI language.
  // The start folder is the remembered folder, then the current document's (`docPath`; dialogStart.ts).
  ipcMain.handle(IPC.openFileDialog, async (_e, title: unknown, docPath: unknown): Promise<OpenedFile | null> => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: typeof title === 'string' ? title : undefined,
      defaultPath: await openDialogStart(docPath),
      properties: ['openFile'],
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return openDocumentFile(result.filePaths[0])
  })

  // Documents to open as tabs: several can be selected; each arrives through IPC.openFile.
  ipcMain.handle(IPC.openDocumentsDialog, async (_e, title: unknown, docPath: unknown): Promise<void> => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: typeof title === 'string' ? title : undefined,
      defaultPath: await openDialogStart(docPath),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    })
    if (!result.canceled) openQueue.add(result.filePaths)
  })

  ipcMain.handle(IPC.readFile, (_e, path: string) => readPdf(path))
  ipcMain.handle(IPC.openPath, (_e, path: unknown) => {
    if (typeof path !== 'string' || !isAbsolute(path)) throw new Error('ERR_NOT_FILE')
    return openDocumentFile(resolve(path))
  })

  ipcMain.handle(IPC.saveFile, async (_e, path: string, bytes: Uint8Array) => {
    const res = await writePdf(path, bytes)
    if (res.ok && res.path) await rememberFileFolder(res.path)
    return res
  })

  ipcMain.handle(
    IPC.saveAsDialog,
    async (_e, defaultName: string, bytes: Uint8Array, title: unknown, docPath: unknown): Promise<SaveResult> => {
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: typeof title === 'string' ? title : undefined,
        defaultPath: await saveDialogStart(docPath, defaultName),
        filters: [{ name: 'PDF', extensions: ['pdf'] }]
      })
      if (result.canceled || !result.filePath) return { ok: false }
      let target = result.filePath
      if (!isPdfPath(target)) target += '.pdf'
      const res = await writePdf(target, bytes)
      if (res.ok && res.path) await rememberFileFolder(res.path)
      return res
    }
  )

  ipcMain.on(IPC.readyForFiles, (event) => {
    if (event.sender === mainWindow?.webContents) openQueue.setReady(true)
  })

  ipcMain.handle(IPC.getSystemLocales, (): string[] => {
    const locales = [...app.getPreferredSystemLanguages(), app.getLocale()]
    return [...new Set(locales.filter((l) => typeof l === 'string' && l.length > 0))]
  })

  ipcMain.on(IPC.setDocumentDirty, (event, dirty: unknown) => {
    if (event.sender === mainWindow?.webContents) documentDirty = dirty === true
  })
  ipcMain.on(IPC.setOpenDocuments, (event, paths: unknown) => {
    if (event.sender !== mainWindow?.webContents || !Array.isArray(paths)) return
    openDocuments = new Set(
      paths
        .slice(0, MAX_OPEN_DOCUMENTS)
        .filter((p): p is string => typeof p === 'string' && p.length > 0 && p.length <= 1024 && isAbsolute(p))
        .map(docKey)
    )
  })
  ipcMain.handle(IPC.showInFolder, (event, path: unknown): boolean => {
    if (event.sender !== mainWindow?.webContents) return false
    const target = showablePath(path)
    if (!target) return false
    shell.showItemInFolder(target)
    return true
  })
  ipcMain.on(IPC.closeWindow, (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return
    closeConfirmed = true
    mainWindow.close()
  })

  ipcMain.handle(IPC.isTestInstance, () => testInstance)
  ipcMain.handle(IPC.getAppVersion, () => app.getVersion())
  // About dialog links: only the allowlist in shared/externalLinks.ts, only from the app window.
  // Navigation and window.open stay denied (see createWindow).
  ipcMain.handle(IPC.openExternalLink, async (event, url: unknown): Promise<boolean> => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return false
    const safe = checkExternalUrl(url)
    if (!safe) return false
    // Test instances only: log instead of opening the developer's browser.
    if (testInstance && process.env.ANVECON_TEST_LOG_EXTERNAL === '1') {
      console.log(`[test] openExternal ${safe}`)
      return true
    }
    try {
      await shell.openExternal(safe)
      return true
    } catch {
      return false
    }
  })
  ipcMain.handle(IPC.getSettings, () => loadSettings())
  // lastFolder / lastImageFolder are written only here in main, after a dialog.
  ipcMain.handle(IPC.setSettings, (_e, partial: unknown) => updateSettings(sanitizeRendererSettings(partial)))
}

// ---- Single instance ------------------------------------------------------

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  openQueue.add(pdfsFromArgv(process.argv, process.cwd(), existsSync))

  app.on('second-instance', (_event, argv, workingDirectory) => {
    focusWindow()
    openQueue.add(pdfsFromArgv(argv, workingDirectory, existsSync))
  })

  app.whenReady().then(() => {
    // NSIS: the appId, which the installer's shortcuts carry too. MSIX: keep the package's own
    // AUMID; overriding it would split the taskbar button from the Start entry and its pin.
    if (!isStorePackage) app.setAppUserModelId('com.anvecon.pdf')
    Menu.setApplicationMenu(null)
    registerIpc()
    registerPrintIpc(() => mainWindow, testInstance && process.env.ANVECON_TEST_LOG_EXTERNAL === '1')
    registerScanIpc()
    registerStampIpc(() => mainWindow)
    registerOcrIpc(() => mainWindow)
    registerUpdates({ storeBuild: isStorePackage, testInstance, env: process.env, getWindow: () => mainWindow })
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
