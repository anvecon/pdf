/** Types and IPC channel names shared by main, preload and renderer. */
import type { AppSettings } from './settings'
import type { PrintApi } from './print'
import type { ScanApi } from './scan'
import type { EditApi } from './stamps'
import type { UpdateApi } from './updates'
import type { OcrApi } from './ocr'

export type { AppSettings } from './settings'

export interface OpenedFile {
  /** Absolute file system path. */
  path: string
  /** Raw file contents. */
  bytes: Uint8Array
}

/**
 * Language-neutral error codes produced by the main process. The renderer
 * translates them; anything else (e.g. an OS error message) is shown as is.
 */
export const FILE_ERROR_CODES = ['ERR_NOT_PDF', 'ERR_NOT_FILE', 'ERR_TOO_LARGE', 'ERR_INVALID_DATA', 'ERR_NOT_IMAGE', 'ERR_STAMP_NOT_FOUND'] as const
export type FileErrorCode = (typeof FILE_ERROR_CODES)[number]

/** Finds a known error code in an error or message (IPC wraps thrown errors in extra text). */
export function fileErrorCode(err: unknown): FileErrorCode | null {
  const message = err instanceof Error ? err.message : String(err)
  return FILE_ERROR_CODES.find((code) => message.includes(code)) ?? null
}

export interface SaveResult {
  ok: boolean
  path?: string
  /** Error code or raw error message; absent when the user cancelled. */
  error?: string
}

/** Sent when a file passed from outside (second instance / "Open with") cannot be read. */
export interface OpenFileError {
  /** File name (without directory). */
  name: string
  /** Error code or raw error message. */
  error: string
}

/**
 * `window.api`; printing, scanning and stamp/image members come from {@link PrintApi} (print.ts),
 * {@link ScanApi} (scan.ts), {@link EditApi} (stamps.ts), {@link UpdateApi} (updates.ts) and {@link OcrApi} (ocr.ts).
 */
export interface AnveconApi extends PrintApi, ScanApi, EditApi, UpdateApi, OcrApi {
  /**
   * Shows the native "open" dialog; resolves to null when cancelled. It starts in the last used
   * folder, else in the folder of `docPath` (the open document), else in Documents.
   */
  openFileDialog(title: string, docPath?: string | null): Promise<OpenedFile | null>
  /**
   * Same dialog for opening documents, with multiple selection; each chosen file then arrives
   * through {@link onOpenFile}.
   */
  openDocumentsDialog(title: string, docPath?: string | null): Promise<void>
  /** Reads a PDF file from disk (e.g. pages to insert); does not count as opening a document. */
  readFile(path: string): Promise<Uint8Array>
  /**
   * Reads a PDF that is opened as a document from a known path (drag & drop, a saved scan) and
   * remembers its folder for the next Open dialog, like a file picked in the dialog.
   */
  openPath(path: string): Promise<OpenedFile>
  /** Writes bytes to an existing/known path. */
  saveFile(path: string, bytes: Uint8Array): Promise<SaveResult>
  /**
   * Shows the native "save as" dialog and writes the bytes; ok=false when cancelled. It suggests
   * `defaultName` in the last used folder, else in the folder of `docPath`, else in Documents.
   */
  saveAsDialog(defaultName: string, bytes: Uint8Array, title: string, docPath?: string | null): Promise<SaveResult>
  /** Tells main that {@link onOpenFile} is subscribed; files that arrived earlier are delivered now. */
  readyForFiles(): void
  /**
   * Fires for every document to open: launch arguments, second instances
   * (Windows "Open with") and {@link openDocumentsDialog}. `onError` fires when such a
   * file cannot be read. Returns an unsubscribe function.
   */
  onOpenFile(callback: (file: OpenedFile) => void, onError?: (error: OpenFileError) => void): () => void
  /** Resolves the file system path of a dropped File object ('' if unknown). */
  getPathForFile(file: File): string
  /** OS language preferences, most preferred first (e.g. ['de-DE', 'en-US']). */
  getSystemLocales(): Promise<string[]>
  /** True for a test copy of the app (see shared/testInstance.ts); the UI then shows a TEST badge. */
  isTestInstance(): Promise<boolean>
  /** The app version from package.json (e.g. '0.2.0'). */
  getAppVersion(): Promise<string>
  /**
   * Opens an allowlisted link (see shared/externalLinks.ts) in the system browser or mail
   * client. Resolves false if the main process refused the URL or could not open it.
   */
  openExternalLink(url: string): Promise<boolean>
  /** Reads the persisted settings (defaults filled in). */
  getSettings(): Promise<AppSettings>
  /** Merges and persists a partial update; resolves to the full new settings. */
  setSettings(partial: Partial<AppSettings>): Promise<AppSettings>
  /**
   * Tells the main process whether any open document (tab) has unsaved
   * changes. While one does, closing the window is routed through
   * `onCloseRequest` instead.
   */
  setDocumentDirty(dirty: boolean): void
  /** Tells the main process the paths of the open documents (for {@link showInFolder}). */
  setOpenDocuments(paths: string[]): void
  /**
   * Shows a file in Explorer. Only the path of an open document that the app itself opened or
   * saved is accepted; resolves false otherwise or when the file is gone.
   */
  showInFolder(path: string): Promise<boolean>
  /**
   * Fires when the user tries to close the window with unsaved changes. The
   * renderer asks the user and calls `closeWindow()` to proceed; doing
   * nothing cancels the close. Returns an unsubscribe function.
   */
  onCloseRequest(callback: () => void): () => void
  /** Closes the window without asking again. */
  closeWindow(): void
}

export const IPC = {
  openFileDialog: 'dialog:open',
  openDocumentsDialog: 'dialog:open-documents',
  readFile: 'file:read',
  openPath: 'file:open-path',
  saveFile: 'file:save',
  saveAsDialog: 'dialog:save-as',
  readyForFiles: 'app:ready-for-files',
  openFile: 'app:open-file',
  openFileError: 'app:open-file-error',
  getSystemLocales: 'app:system-locales',
  isTestInstance: 'app:is-test-instance',
  getAppVersion: 'app:version',
  openExternalLink: 'app:open-external-link',
  getSettings: 'settings:get',
  setSettings: 'settings:set',
  setDocumentDirty: 'window:document-dirty',
  setOpenDocuments: 'window:open-documents',
  showInFolder: 'file:show-in-folder',
  closeRequest: 'window:close-request',
  closeWindow: 'window:close'
} as const
