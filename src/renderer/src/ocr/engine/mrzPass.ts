/**
 * Client of the PP-OCR worker (ppocr.worker.ts) for the MRZ second pass. The worker is started
 * only when a page shows an MRZ, kept with the tesseract worker and released with it. Failures
 * are not errors for the caller: they resolve to null and the first reading stays.
 */
import { cropRgba, type RecognizedLine } from '@core/ocr/ppocr'
import type { MrzZone } from '@core/ocr/mrz-zone'
import type { PpocrRequest, PpocrResponse } from './ppocr.worker'

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, (res: PpocrResponse) => void>()

function failAll(error: string): void {
  for (const [id, resolve] of pending) resolve({ id, error })
  pending.clear()
}

function getWorker(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('./ppocr.worker.ts', import.meta.url), { type: 'module', name: 'ocr-mrz' })
  w.onmessage = (e: MessageEvent<PpocrResponse>) => {
    const resolve = pending.get(e.data.id)
    pending.delete(e.data.id)
    resolve?.(e.data)
  }
  w.onerror = (e) => {
    e.preventDefault()
    failAll(e.message || 'worker error')
    terminateMrzPass()
  }
  worker = w
  return w
}

export function terminateMrzPass(): void {
  worker?.terminate()
  worker = null
  failAll('terminated')
}

function abortError(): DOMException {
  return new DOMException('Aborted', 'AbortError')
}

/**
 * Re-reads the MRZ zone of `image` (lines in image pixels), or null when the second pass failed.
 * Rejects with an AbortError when `signal` aborts (the worker is terminated).
 */
export async function readMrzZone(image: ImageData, zone: MrzZone, signal?: AbortSignal): Promise<RecognizedLine[] | null> {
  if (signal?.aborted) throw abortError()
  const crop = cropRgba(image, zone.box)
  if (crop.width < 32 || crop.height < 8) return null
  const id = nextId++
  const w = getWorker()
  const request: PpocrRequest = {
    id,
    base: new URL('ocr/', window.location.href).href,
    image: { data: crop.data, width: crop.width, height: crop.height },
    origin: { x: crop.x, y: crop.y },
  }
  const response = new Promise<PpocrResponse>((resolve) => pending.set(id, resolve))
  w.postMessage(request, [crop.data.buffer])
  let onAbort: (() => void) | undefined
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => {
      pending.delete(id)
      terminateMrzPass()
      reject(abortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
  try {
    const res = await Promise.race([response, aborted])
    if (signal?.aborted) throw abortError()
    if ('error' in res) {
      console.warn('OCR MRZ pass failed:', res.error)
      return null
    }
    return res.lines
  } finally {
    if (onAbort) signal?.removeEventListener('abort', onAbort)
  }
}
