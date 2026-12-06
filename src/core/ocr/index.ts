/**
 * Anvecon PDF — OCR core: result model, geometry, reading order, text/search helpers and
 * ICAO 9303 MRZ parsing. The Tesseract and PP-OCR pipeline parts (tesseract.ts, ppocr.ts) are
 * imported directly by the engine. Pure: no DOM, no Node; see README.md.
 */
export * from './types'
export { type OcrItemRef, compareOcrItems, ocrItemKey, parseOcrItemKey, toOcrItemRef } from './items'
export {
  boxArea,
  boxBottom,
  boxCenter,
  boxContains,
  boxRight,
  hitTest,
  inflateBox,
  intersectBoxes,
  itemBox,
  itemsInRect,
  pageSizeInPoints,
  pixelBoxToPoints,
  pointsBoxToPixels,
  scaleBox,
  unionBoxes,
} from './geometry'
export { type ReadingOrderOptions, groupWordsIntoLines, lineFromWords, orderLines, readingOrderRows } from './reading-order'
export {
  type Newline,
  type OcrSearchMatch,
  type PageTextOptions,
  foldForSearch,
  foldWithMap,
  ocrPageText,
  ocrSelectionText,
  ocrWordRanges,
  searchOcr,
} from './text'
export {
  type MrzCheckName,
  type MrzChecks,
  type MrzDate,
  type MrzDocumentType,
  type MrzFieldLocation,
  type MrzFieldName,
  type MrzFields,
  type MrzFormat,
  type MrzLine,
  type MrzOptions,
  type MrzResult,
  MRZ_LINE_LENGTH,
  findMrz,
  mrzCandidateLines,
  mrzCharValue,
  mrzCheckDigit,
  normalizeMrzLine,
  parseMrz,
} from './mrz'
export { type MrzZone, findMrzZone, mergeMrzReading, mrzRows } from './mrz-zone'
