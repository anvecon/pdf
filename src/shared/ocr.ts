/**
 * OCR window: the one privileged member it needs (saving recognised text as a .txt file),
 * IPC channel names and the pure helpers main uses to validate and encode the file.
 * Recognition itself runs entirely in the renderer (src/renderer/src/ocr/); nothing is sent anywhere.
 */
import type { SaveResult } from './api'

export interface OcrApi {
  /**
   * Shows the native "save as" dialog for a plain-text file and writes `text` as UTF-8 with a BOM
   * and Windows line breaks (CRLF). The dialog suggests `defaultName` (a `.txt` extension is
   * enforced) in the last used folder, else in the folder of `docPath`, else in Documents.
   * ok=false without an error when cancelled.
   */
  saveTextDialog(defaultName: string, text: string, title: string, docPath?: string | null): Promise<SaveResult>
}

export const OCR_IPC = {
  saveTextDialog: 'dialog:save-text'
} as const

/** Largest text accepted for a .txt save (characters); far above any page of recognised text. */
export const MAX_TEXT_CHARS = 32 * 1024 * 1024

/** A safe file name for the text save dialog: the base name only, with a .txt extension. */
export function txtFileName(name: unknown, fallback = 'text.txt'): string {
  // eslint-disable-next-line no-control-regex
  let file = typeof name === 'string' ? name.replace(/[\u0000-\u001f\u007f]/g, '') : ''
  file = (file.split(/[\\/]/).pop() ?? '').replace(/[<>:"|?*]/g, '_').trim()
  if (!file || file === '.' || file === '..') file = fallback
  if (!/\.txt$/i.test(file)) file += '.txt'
  return file
}

/** Ensures a chosen path ends in .txt (the dialog's filter is only a suggestion). */
export function withTxtExtension(path: string): string {
  return /\.txt$/i.test(path) ? path : `${path}.txt`
}

/** File contents for a .txt save: a UTF-8 BOM and CRLF line breaks (Notepad and Excel read it right). */
export function textFileContents(text: string): string {
  return '﻿' + text.replace(/\r\n?|\n/g, '\r\n')
}

/** Validates the renderer's arguments; null when they are not acceptable. */
export function checkTextSaveArgs(defaultName: unknown, text: unknown): { name: string; text: string } | null {
  if (typeof text !== 'string' || text.length > MAX_TEXT_CHARS) return null
  if (defaultName !== undefined && defaultName !== null && (typeof defaultName !== 'string' || defaultName.length > 1024)) return null
  return { name: txtFileName(defaultName), text }
}
