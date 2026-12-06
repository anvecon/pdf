/**
 * The recognizer the OCR window calls: the real engine (./engine), or in development builds
 * only, the mock engine when `?ocrMock` is in the URL, localStorage `ocrMock` is set ('1', or
 * 'empty' / 'error' to see those states) or the dev server was started with `VITE_OCR_MOCK=1`.
 * In production `import.meta.env.DEV` is false, so the mock branch and its module are removed
 * from the bundle.
 */
import type { OcrPageResult } from '@core/ocr/types'
import { recognizeImage, type RecognizeOptions } from './engine'

export { disposeOcrEngine } from './engine'

function mockRequested(): boolean {
  try {
    if (import.meta.env.VITE_OCR_MOCK === '1') return true
    return new URLSearchParams(location.search).has('ocrMock') || !!localStorage.getItem('ocrMock')
  } catch {
    return false
  }
}

export async function recognize(image: ImageData, options: RecognizeOptions): Promise<OcrPageResult> {
  if (import.meta.env.DEV && mockRequested()) {
    const { recognizeImageMock } = await import('./mockEngine')
    return recognizeImageMock(image, options)
  }
  return recognizeImage(image, options)
}
