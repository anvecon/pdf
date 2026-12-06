/**
 * OCR engine entry point for the renderer. Runs fully offline in a Web Worker.
 *
 * PLACEHOLDER: the real engine replaces the body of `recognizeImage`; the signature is the
 * contract the OCR window is written against.
 */
import type { OcrLanguage, OcrPageResult, OcrProgress } from '@core/ocr/types'

export interface RecognizeOptions {
  language: OcrLanguage
  /** PDF points per image pixel, copied into the result (see OcrPageResult.pointsPerPixel). */
  pointsPerPixel?: number
  onProgress?: (progress: OcrProgress) => void
  /** Aborting rejects with a DOMException named 'AbortError'. */
  signal?: AbortSignal
}

export async function recognizeImage(image: ImageData, options: RecognizeOptions): Promise<OcrPageResult> {
  if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  return { imageWidth: image.width, imageHeight: image.height, pointsPerPixel: options.pointsPerPixel, lines: [] }
}
