import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { PRINT_IPC } from '../shared/print'
import { SCAN_IPC, type ScanProgress } from '../shared/scan'
import { EDIT_IPC } from '../shared/stamps'
import { UPDATE_IPC, type UpdateInfo } from '../shared/updates'
import { OCR_IPC } from '../shared/ocr'
import { IPC, type AnveconApi, type OpenedFile, type OpenFileError } from '../shared/api'

const api: AnveconApi = {
  openFileDialog: (title, docPath) => ipcRenderer.invoke(IPC.openFileDialog, title, docPath ?? null),
  openDocumentsDialog: (title, docPath) => ipcRenderer.invoke(IPC.openDocumentsDialog, title, docPath ?? null),
  readFile: (path) => ipcRenderer.invoke(IPC.readFile, path),
  openPath: (path) => ipcRenderer.invoke(IPC.openPath, path),
  saveFile: (path, bytes) => ipcRenderer.invoke(IPC.saveFile, path, bytes),
  saveAsDialog: (defaultName, bytes, title, docPath) => ipcRenderer.invoke(IPC.saveAsDialog, defaultName, bytes, title, docPath ?? null),
  readyForFiles: () => ipcRenderer.send(IPC.readyForFiles),
  onOpenFile: (callback, onError) => {
    const listener = (_event: IpcRendererEvent, file: OpenedFile): void => callback(file)
    const errorListener = (_event: IpcRendererEvent, error: OpenFileError): void => onError?.(error)
    ipcRenderer.on(IPC.openFile, listener)
    ipcRenderer.on(IPC.openFileError, errorListener)
    return () => {
      ipcRenderer.removeListener(IPC.openFile, listener)
      ipcRenderer.removeListener(IPC.openFileError, errorListener)
    }
  },
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  },
  getSystemLocales: () => ipcRenderer.invoke(IPC.getSystemLocales),
  isTestInstance: () => ipcRenderer.invoke(IPC.isTestInstance),
  getAppVersion: () => ipcRenderer.invoke(IPC.getAppVersion),
  openExternalLink: (url) => ipcRenderer.invoke(IPC.openExternalLink, url),
  getSettings: () => ipcRenderer.invoke(IPC.getSettings),
  setSettings: (partial) => ipcRenderer.invoke(IPC.setSettings, partial),
  setDocumentDirty: (dirty) => ipcRenderer.send(IPC.setDocumentDirty, dirty === true),
  setOpenDocuments: (paths) => ipcRenderer.send(IPC.setOpenDocuments, paths),
  showInFolder: (path) => ipcRenderer.invoke(IPC.showInFolder, path),
  onCloseRequest: (callback) => {
    const listener = (): void => callback()
    ipcRenderer.on(IPC.closeRequest, listener)
    return () => {
      ipcRenderer.removeListener(IPC.closeRequest, listener)
    }
  },
  closeWindow: () => ipcRenderer.send(IPC.closeWindow),
  listPrinters: () => ipcRenderer.invoke(PRINT_IPC.listPrinters),
  getPrinterDetails: (name) => ipcRenderer.invoke(PRINT_IPC.printerDetails, name),
  printPdf: (request) => ipcRenderer.invoke(PRINT_IPC.printPdf, request),
  findUnaddedPrinters: () => ipcRenderer.invoke(PRINT_IPC.unaddedPrinters),
  openPrinterSettings: () => ipcRenderer.invoke(PRINT_IPC.openPrinterSettings),
  discoverScanners: () => ipcRenderer.invoke(SCAN_IPC.discover),
  getScannerCapabilities: (deviceUrl) => ipcRenderer.invoke(SCAN_IPC.capabilities, deviceUrl),
  getScannerStatus: (deviceUrl) => ipcRenderer.invoke(SCAN_IPC.status, deviceUrl),
  startScan: (deviceUrl, settings) => ipcRenderer.invoke(SCAN_IPC.start, deviceUrl, settings),
  cancelScan: () => ipcRenderer.invoke(SCAN_IPC.cancel),
  getDefaultScanFolder: () => ipcRenderer.invoke(SCAN_IPC.defaultFolder),
  chooseScanFolder: (current, title) => ipcRenderer.invoke(SCAN_IPC.chooseFolder, current, title),
  previewScanFiles: (request) => ipcRenderer.invoke(SCAN_IPC.previewFiles, request),
  saveScanFiles: (request) => ipcRenderer.invoke(SCAN_IPC.saveFiles, request),
  openScanFolder: (folder) => ipcRenderer.invoke(SCAN_IPC.openFolder, folder),
  listStamps: () => ipcRenderer.invoke(EDIT_IPC.listStamps),
  readStampImage: (id) => ipcRenderer.invoke(EDIT_IPC.readStampImage, id),
  addStamp: (name, bytes) => ipcRenderer.invoke(EDIT_IPC.addStamp, name, bytes),
  updateStamp: (id, update) => ipcRenderer.invoke(EDIT_IPC.updateStamp, id, update),
  deleteStamp: (id) => ipcRenderer.invoke(EDIT_IPC.deleteStamp, id),
  openImageDialog: (title) => ipcRenderer.invoke(EDIT_IPC.openImageDialog, title),
  readClipboardImage: () => ipcRenderer.invoke(EDIT_IPC.readClipboardImage),
  saveTextDialog: (defaultName, text, title, docPath) => ipcRenderer.invoke(OCR_IPC.saveTextDialog, defaultName, text, title, docPath ?? null),
  getUpdateStatus: () => ipcRenderer.invoke(UPDATE_IPC.getStatus),
  checkForUpdatesNow: () => ipcRenderer.invoke(UPDATE_IPC.checkNow),
  onUpdateAvailable: (callback) => {
    const listener = (_event: IpcRendererEvent, update: UpdateInfo): void => callback(update)
    ipcRenderer.on(UPDATE_IPC.available, listener)
    return () => {
      ipcRenderer.removeListener(UPDATE_IPC.available, listener)
    }
  },
  onScanProgress: (callback) => {
    const listener = (_event: IpcRendererEvent, progress: ScanProgress): void => callback(progress)
    ipcRenderer.on(SCAN_IPC.progress, listener)
    return () => {
      ipcRenderer.removeListener(SCAN_IPC.progress, listener)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
