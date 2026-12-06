/**
 * Module worker for the MRZ second pass: PP-OCRv5 detection + Latin recognition on
 * onnxruntime-web (wasm, single thread: the page is not cross-origin isolated, and one MRZ zone
 * needs well under a second). Models come from the app's own files (out/renderer/ocr/ppocr); the
 * ORT wasm is emitted by Vite next to this bundle. The pipeline itself is pure (@core/ocr/ppocr).
 *
 * Messages: { id, image: { data, width, height }, origin } → { id, lines } or { id, error }.
 * Cancelling terminates the worker.
 */
import * as ort from 'onnxruntime-web/wasm'
import { MRZ_CHARSET, ortModels, parseRecDictionary, readTextLines, type PpocrModels, type RecognizedLine } from '@core/ocr/ppocr'

export interface PpocrRequest {
  id: number
  /** Base URL of the OCR assets (…/ocr/). */
  base: string
  image: { data: Uint8ClampedArray; width: number; height: number }
  origin: { x: number; y: number }
}
export type PpocrResponse = { id: number; lines: RecognizedLine[] } | { id: number; error: string }

ort.env.wasm.numThreads = 1
ort.env.wasm.proxy = false

let engine: Promise<{ models: PpocrModels; dict: string[] }> | null = null

async function bytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return new Uint8Array(await res.arrayBuffer())
}

function load(base: string): Promise<{ models: PpocrModels; dict: string[] }> {
  engine ??= (async () => {
    const options: ort.InferenceSession.SessionOptions = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }
    const det = await ort.InferenceSession.create(await bytes(`${base}ppocr/ch_PP-OCRv5_det_mobile.onnx`), options)
    const rec = await ort.InferenceSession.create(await bytes(`${base}ppocr/latin_PP-OCRv5_rec_mobile.onnx`), options)
    const dictText = new TextDecoder().decode(await bytes(`${base}ppocr/latin_PP-OCRv5_rec_mobile.dict.txt`))
    return { models: ortModels(ort.Tensor as never, det as never, rec as never), dict: parseRecDictionary(dictText) }
  })()
  engine.catch(() => (engine = null))
  return engine
}

self.onmessage = async (e: MessageEvent<PpocrRequest>) => {
  const { id, base, image, origin } = e.data
  try {
    const { models, dict } = await load(base)
    const lines = await readTextLines(image, models, dict, { allowed: MRZ_CHARSET, origin })
    self.postMessage({ id, lines } satisfies PpocrResponse)
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) } satisfies PpocrResponse)
  }
}
