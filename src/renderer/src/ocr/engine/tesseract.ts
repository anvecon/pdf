/**
 * The tesseract.js worker: created on first use, kept between pages, re-created when the
 * language set changes, terminated after an idle period, on cancel and when the OCR window
 * closes. tesseract.js runs Tesseract (wasm) in its own classic Web Worker, so recognition never
 * blocks the UI.
 *
 * Everything is loaded from the app's own files (out/renderer/ocr, copied by
 * scripts/copy-ocr-assets.mjs): the worker script, the wasm core and the traineddata. tesseract.js
 * would otherwise fetch all three from a CDN; with cacheMethod 'none' nothing is stored in
 * IndexedDB either. The worker is started from a blob URL (tesseract.js's default), so it
 * inherits the page's Content Security Policy: connect-src 'self' blocks any request off the app.
 */
import { createWorker, type Worker } from 'tesseract.js'
import { relaxedSimd } from 'wasm-feature-detect'
import { TESSERACT_OEM_LSTM_ONLY, TESSERACT_PARAMETERS, tesseractProgress } from '@core/ocr/tesseract'
import type { OcrProgress } from '@core/ocr/types'

/** Idle time after which the worker (and its ~100–300 MB of wasm memory) is released. */
const IDLE_MS = 90_000

export const ERR_OCR_ENGINE_LOAD = 'ERR_OCR_ENGINE_LOAD'
export const ERR_OCR_RECOGNIZE = 'ERR_OCR_RECOGNIZE'

function assetUrl(path: string): string {
  return new URL(`ocr/${path}`, window.location.href).href
}

let corePathPromise: Promise<string> | null = null
/** The LSTM-only core for this CPU: relaxed SIMD (any current x64 Chromium) or the plain build. */
function corePath(): Promise<string> {
  corePathPromise ??= relaxedSimd()
    .catch(() => false)
    .then((ok) => assetUrl(`tesseract/core/tesseract-core-${ok ? 'relaxedsimd-' : ''}lstm.wasm.js`))
  return corePathPromise
}

interface Slot {
  langs: string
  worker: Promise<Worker>
}

let slot: Slot | null = null
let idleTimer: number | undefined
/** Receives the logger output of the job in progress. */
let progressSink: ((p: OcrProgress) => void) | undefined

function clearIdle(): void {
  if (idleTimer !== undefined) window.clearTimeout(idleTimer)
  idleTimer = undefined
}

/** Terminates the worker (if any); the next recognition creates a new one. */
export function terminateTesseract(): void {
  clearIdle()
  const s = slot
  slot = null
  progressSink = undefined
  if (s) void s.worker.then((w) => w.terminate()).catch(() => undefined)
}

/** Calls onIdle (default: terminate the worker) unless another job starts within IDLE_MS. */
export function scheduleTesseractIdle(onIdle: () => void = terminateTesseract): void {
  clearIdle()
  idleTimer = window.setTimeout(onIdle, IDLE_MS)
}

async function startWorker(langs: string): Promise<Worker> {
  // createWorker only rejects when the core fails to load; a traineddata or initialisation error
  // reaches the error handler only, so that rejects the start as well.
  let failLoad: (err: unknown) => void = () => undefined
  const failed = new Promise<never>((_, reject) => (failLoad = reject))
  failed.catch(() => undefined)
  try {
    const worker = await Promise.race([
      createWorker(langs, TESSERACT_OEM_LSTM_ONLY, {
        workerPath: assetUrl('tesseract/worker.min.js'),
        corePath: await corePath(),
        langPath: assetUrl('tessdata'),
        gzip: false,
        cacheMethod: 'none',
        logger: (m: { status: string; progress: number }) => progressSink?.(tesseractProgress(m.status, m.progress)),
        // Without a handler tesseract.js rethrows worker errors as uncaught exceptions.
        errorHandler: (err: unknown) => failLoad(err),
      }),
      failed,
    ])
    await worker.setParameters(TESSERACT_PARAMETERS as never)
    return worker
  } catch (err) {
    console.error('OCR engine failed to load', err)
    throw new Error(ERR_OCR_ENGINE_LOAD)
  }
}

/** The worker for `langs`, created or re-created as needed. */
export function tesseractWorker(langs: string, onProgress: ((p: OcrProgress) => void) | undefined): Promise<Worker> {
  clearIdle()
  progressSink = onProgress
  if (slot && slot.langs !== langs) {
    const old = slot
    slot = null
    void old.worker.then((w) => w.terminate()).catch(() => undefined)
  }
  if (!slot) {
    const s: Slot = { langs, worker: startWorker(langs) }
    slot = s
    // A failed load is not kept: the next call tries again.
    s.worker.catch(() => {
      if (slot === s) slot = null
    })
    onProgress?.({ stage: 'loading', done: 0, total: 0 })
  }
  return slot.worker
}

/** Routes logger output to a new job's progress callback. */
export function setTesseractProgress(onProgress: ((p: OcrProgress) => void) | undefined): void {
  progressSink = onProgress
}
