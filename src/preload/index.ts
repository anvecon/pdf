import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { IPC, type AnveconApi, type OpenedFile } from '../shared/api'

const api: AnveconApi = {
  openFileDialog: () => ipcRenderer.invoke(IPC.openFileDialog),
  readFile: (path) => ipcRenderer.invoke(IPC.readFile, path),
  saveFile: (path, bytes) => ipcRenderer.invoke(IPC.saveFile, path, bytes),
  saveAsDialog: (defaultName, bytes) => ipcRenderer.invoke(IPC.saveAsDialog, defaultName, bytes),
  getInitialFile: () => ipcRenderer.invoke(IPC.getInitialFile),
  onOpenFile: (callback) => {
    const listener = (_event: IpcRendererEvent, file: OpenedFile): void => callback(file)
    ipcRenderer.on(IPC.openFile, listener)
    return () => {
      ipcRenderer.removeListener(IPC.openFile, listener)
    }
  },
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
