/**
 * OCR engine entry point for the renderer. Fully offline: Tesseract (tesseract.js, wasm, in its
 * own worker) reads the page; when the page shows a machine readable zone (ID card, passport),
 * that zone is read again by PP-OCRv5 restricted to the MRZ alphabet (onnxruntime-web in a module
 * worker) and the better reading by check digits is kept. See ../README.md.
 *
 * Errors are `Error`s with a code as message (ERR_OCR_ENGINE_LOAD, ERR_OCR_RECOGNIZE); the OCR
 * window translates them. Aborting rejects with a DOMException named 'AbortError' and terminates
 * the workers, so no CPU is used afterwards; the next call starts new ones.
 */
import type { OcrLanguage, OcrPageResult, OcrProgress } from '@core/ocr/types'
import { pageResultFromTesseract, ppmHeader, tesseractLanguages, writeRgbRows, type TesseractBlock } from '@core/ocr/tesseract'
import { findMrzZone, mergeMrzReading } from '@core/ocr/mrz-zone'
import { ERR_OCR_RECOGNIZE, scheduleTesseractIdle, setTesseractProgress, terminateTesseract, tesseractWorker } from './tesseract'
import { readMrzZone, terminateMrzPass } from './mrzPass'

export { ERR_OCR_ENGINE_LOAD, ERR_OCR_RECOGNIZE } from './tesseract'

export interface RecognizeOptions {
  language: OcrLanguage
  /** PDF points per image pixel, copied into the result (see OcrPageResult.pointsPerPixel). */
  pointsPerPixel?: number
  onProgress?: (progress: OcrProgress) => void
  /** Aborting rejects with a DOMException named 'AbortError'. */
  signal?: AbortSignal
}

function abortError(): DOMException {
  return new DOMException('Aborted', 'AbortError')
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

/** Rows converted per slice: about 2 MP, a few milliseconds, so the UI keeps painting. */
const SLICE_PIXELS = 2_000_000

/** The image as a binary PPM for Leptonica, converted in slices that yield to the UI. */
async function toPpm(image: ImageData, signal: AbortSignal | undefined): Promise<Uint8Array> {
  const { width, height, data } = image
  const header = ppmHeader(width, height)
  const out = new Uint8Array(header.length + width * height * 3)
  out.set(header, 0)
  const rows = Math.max(1, Math.floor(SLICE_PIXELS / Math.max(1, width)))
  for (let y = 0; y < height; y += rows) {
    writeRgbRows(data, width, y, Math.min(height, y + rows), out, header.length)
    if (y + rows < height) {
      await yieldToUi()
      if (signal?.aborted) throw abortError()
    }
  }
  return out
}

/** Rejects the job in progress (used when the engine is disposed under it). */
let cancelCurrent: (() => void) | undefined

/** Recognition runs one page at a time; a new call waits for the previous one to settle. */
let queue: Promise<unknown> = Promise.resolve()

export function recognizeImage(image: ImageData, options: RecognizeOptions): Promise<OcrPageResult> {
  const run = queue.then(
    () => recognizeNow(image, options),
    () => recognizeNow(image, options)
  )
  queue = run.catch(() => undefined)
  return run
}

async function recognizeNow(image: ImageData, options: RecognizeOptions): Promise<OcrPageResult> {
  const { signal, onProgress } = options
  if (signal?.aborted) throw abortError()
  let onAbort: (() => void) | undefined
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => {
      // Stops the wasm mid-recognition; tesseract.js leaves the pending promise unsettled.
      terminateTesseract()
      terminateMrzPass()
      reject(abortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
  aborted.catch(() => undefined)
  cancelCurrent = onAbort
  try {
    const worker = await Promise.race([tesseractWorker(tesseractLanguages(options.language), onProgress), aborted])
    setTesseractProgress(onProgress)
    const ppm = await Promise.race([toPpm(image, signal), aborted])
    let blocks: TesseractBlock[] | null
    try {
      const { data } = await Promise.race([worker.recognize(ppm, {}, { blocks: true, text: false }), aborted])
      blocks = data.blocks as unknown as TesseractBlock[] | null
    } catch (err) {
      if (signal?.aborted) throw abortError()
      console.error('OCR recognition failed', err)
      // A failed job may leave the worker in a bad state.
      terminateTesseract()
      throw new Error(ERR_OCR_RECOGNIZE)
    }
    setTesseractProgress(undefined)
    let result = pageResultFromTesseract(blocks, {
      imageWidth: image.width,
      imageHeight: image.height,
      ...(options.pointsPerPixel !== undefined ? { pointsPerPixel: options.pointsPerPixel } : {}),
    })
    const zone = findMrzZone(result)
    if (zone) {
      onProgress?.({ stage: 'mrz', done: 0, total: 0 })
      const reading = await Promise.race([readMrzZone(image, zone, signal), aborted])
      if (reading) result = mergeMrzReading(result, zone, reading) ?? result
    }
    if (signal?.aborted) throw abortError()
    return result
  } finally {
    if (onAbort) signal?.removeEventListener('abort', onAbort)
    if (cancelCurrent === onAbort) cancelCurrent = undefined
    setTesseractProgress(undefined)
    scheduleTesseractIdle(disposeOcrEngine)
  }
}

/** Releases the OCR workers and their memory (OCR window closed); the next call starts again. */
export function disposeOcrEngine(): void {
  cancelCurrent?.()
  cancelCurrent = undefined
  terminateTesseract()
  terminateMrzPass()
}
