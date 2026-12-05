/** Types and IPC channel names shared by main, preload and renderer. */

export interface OpenedFile {
  /** Absolute file system path. */
  path: string
  /** Raw file contents. */
  bytes: Uint8Array
}

export interface SaveResult {
  ok: boolean
  path?: string
  error?: string
}

export interface AnveconApi {
  /** Shows the native "open" dialog; resolves to null when cancelled. */
  openFileDialog(): Promise<OpenedFile | null>
  /** Reads a PDF file from disk. */
  readFile(path: string): Promise<Uint8Array>
  /** Writes bytes to an existing/known path. */
  saveFile(path: string, bytes: Uint8Array): Promise<SaveResult>
  /** Shows the native "save as" dialog and writes the bytes; ok=false when cancelled. */
  saveAsDialog(defaultName: string, bytes: Uint8Array): Promise<SaveResult>
  /** Returns the file the app was launched with (argv), once; null if none. */
  getInitialFile(): Promise<OpenedFile | null>
  /**
   * Fires when a file is opened from outside while the app runs
   * (second instance / Windows "Open with"). Returns an unsubscribe function.
   */
  onOpenFile(callback: (file: OpenedFile) => void): () => void
  /** Resolves the file system path of a dropped File object ('' if unknown). */
  getPathForFile(file: File): string
}

export const IPC = {
  openFileDialog: 'dialog:open',
  readFile: 'file:read',
  saveFile: 'file:save',
  saveAsDialog: 'dialog:save-as',
  getInitialFile: 'app:initial-file',
  openFile: 'app:open-file'
} as const
