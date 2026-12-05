/** PDF.js setup: worker, asset URLs and document loading. */
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFDocumentLoadingTask } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

/** Absolute URL of a folder copied to the renderer public dir (see scripts/copy-pdfjs-assets.mjs). */
function assetDir(dir: string): string {
  return new URL(`pdfjs/${dir}/`, document.baseURI).href
}

export type { PDFDocumentProxy, PDFPageProxy, PageViewport } from 'pdfjs-dist'
export type { PageSize } from './layout'
export { pdfjs }

export interface LoadedPdf {
  doc: PDFDocumentProxy
  task: PDFDocumentLoadingTask
}

/**
 * Starts loading a document from bytes. PDF.js transfers (detaches) the buffer
 * it receives, so a copy is passed and the caller's bytes stay intact.
 */
export function loadPdf(bytes: Uint8Array): PDFDocumentLoadingTask {
  return pdfjs.getDocument({
    data: bytes.slice(),
    cMapUrl: assetDir('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: assetDir('standard_fonts'),
    wasmUrl: assetDir('wasm'),
    iccUrl: assetDir('iccs'),
    enableXfa: false
  })
}

export function isPasswordError(err: unknown): boolean {
  return err instanceof Error && err.name === 'PasswordException'
}

export function isCancelError(err: unknown): boolean {
  return err instanceof Error && err.name === 'RenderingCancelledException'
}
