/**
 * OCR result model shared by the OCR engine (renderer worker), the OCR window and the pure
 * helpers in this folder. Pure data: no DOM, no Node.
 *
 * Coordinates are pixels of the recognised image, top-left origin, x to the right and y down.
 * The image is a render of one page as the user sees it (after /Rotate and CropBox), so with
 * `pointsPerPixel` a box maps straight to the visual PDF points used by `src/core/pdf-edit`
 * (needed later for an invisible text layer).
 */

/** Recognition language choice. 'auto' lets the engine pick per line (Cyrillic or Latin model). */
export type OcrLanguage = 'auto' | 'ru' | 'tr' | 'en'

export const OCR_LANGUAGES: readonly OcrLanguage[] = ['auto', 'ru', 'tr', 'en']

/** Axis-aligned box in image pixels. */
export interface OcrBox {
  x: number
  y: number
  width: number
  height: number
}

export interface OcrWord {
  text: string
  box: OcrBox
  /** 0..1 */
  confidence: number
}

export interface OcrLine {
  /** Exactly the words joined with single spaces (helpers map character ranges to words). */
  text: string
  box: OcrBox
  /** Left to right. */
  words: OcrWord[]
  /** 0..1 */
  confidence: number
}

export interface OcrPageResult {
  /** Size of the recognised image in pixels. */
  imageWidth: number
  imageHeight: number
  /**
   * PDF points per image pixel (72 / render dpi) when the image is a rendered PDF page;
   * absent for a plain image.
   */
  pointsPerPixel?: number
  /** Lines in reading order (top to bottom, then left to right). */
  lines: OcrLine[]
}

/** 'mrz': the machine readable zone of an ID card or passport is read a second time. */
export type OcrStage = 'loading' | 'detecting' | 'recognizing' | 'mrz'

export interface OcrProgress {
  stage: OcrStage
  /** Units done / total within the stage (e.g. text lines recognised); total 0 = unknown. */
  done: number
  total: number
}
