/**
 * ANVECON PDF — PDF editing core (pdf-lib based, framework-free).
 * All operations: Uint8Array in -> Promise<Uint8Array> out; input never mutated.
 * Page indices are 0-based. Coordinates: see coords.ts / README.md.
 */
export * from './coords';
export {
  A4,
  type PageSize,
  computeMoveOrder,
  deletePages,
  extractPages,
  insertBlankPage,
  insertPagesFrom,
  movePages,
  reorderPages,
  rotatePages,
} from './pages';
export { type CropOptions, type Margins, cropPages, cropPagesByMargins } from './crop';
export {
  type AddImageOptions,
  type ImageKind,
  type StampOptions,
  addImage,
  addStamp,
  detectImageType,
  getImageSize,
  stampRect,
} from './image';
export { type AddTextOptions, type RGB, addText, assertFontSupports, parseColor } from './text';
export { type PageInfo, getPageCount, getPageInfo } from './info';
export {
  type AnnotationGeometry,
  type AnnotationInfo,
  type AnnotationKind,
  type AnnotationOptions,
  type AnnotationPatch,
  type AnnotationStyle,
  type ArrowHead,
  type Quad,
  type ResolvedAnnotationStyle,
  addAnnotation,
  addArrow,
  addEllipse,
  addHighlight,
  addInk,
  addLine,
  addRectangle,
  deleteAnnotation,
  geometryBounds,
  listAnnotations,
  mapGeometry,
  updateAnnotation,
} from './annotations';
