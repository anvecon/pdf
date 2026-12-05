/**
 * Coordinate helpers (pure math, no pdf-lib dependency).
 *
 * Two coordinate spaces are used throughout pdf-edit:
 *
 * - **Visual space**: what the user sees on screen. Origin is the top-left
 *   corner of the *visible* page (after the page's CropBox and /Rotate are
 *   applied), x grows to the right, y grows downwards, unit = PDF point.
 *   Visual width/height are the CropBox size, swapped for 90/270 rotation.
 *
 * - **User space**: the PDF's native coordinate system of the page content
 *   (origin bottom-left of the PDF coordinate plane, y up, unrotated). The
 *   MediaBox / CropBox are expressed in this space and need not start at 0,0.
 *
 * /Rotate is the clockwise rotation the viewer applies when displaying the page.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Axis-aligned rectangle. In visual space x/y is the top-left corner; in user space x/y is the lower-left corner. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Rotation = 0 | 90 | 180 | 270;

/** Everything needed to convert between visual and user space for one page. */
export interface PageGeometry {
  /** Effective (visible) CropBox in user space, normalized (positive width/height). */
  cropBox: Rect;
  /** Page /Rotate, normalized to 0/90/180/270. */
  rotation: Rotation;
}

/** 2D affine matrix [a, b, c, d, e, f] as used by the PDF `cm` operator. */
export type Matrix = [number, number, number, number, number, number];

/** Normalizes any angle to 0/90/180/270 (rounded to the nearest multiple of 90). */
export function normalizeRotation(degrees: number): Rotation {
  if (!Number.isFinite(degrees)) return 0;
  const r = (((Math.round(degrees / 90) * 90) % 360) + 360) % 360;
  return r as Rotation;
}

/** Visible page size as the user sees it (CropBox, swapped for 90/270). */
export function visualSize(geom: PageGeometry): Size {
  const { width, height } = geom.cropBox;
  return geom.rotation === 90 || geom.rotation === 270
    ? { width: height, height: width }
    : { width, height };
}

/** Converts a visual point (top-left origin, y down) to a user-space point. */
export function visualToUser(p: Point, geom: PageGeometry): Point {
  const { x: cx, y: cy, width: cw, height: ch } = geom.cropBox;
  const u = p.x;
  const v = p.y;
  switch (geom.rotation) {
    case 0:
      return { x: cx + u, y: cy + ch - v };
    case 90:
      // Unrotated bottom-left corner is shown at the visual top-left.
      return { x: cx + v, y: cy + u };
    case 180:
      return { x: cx + cw - u, y: cy + v };
    case 270:
      // Unrotated top-right corner is shown at the visual top-left.
      return { x: cx + cw - v, y: cy + ch - u };
  }
}

/** Inverse of {@link visualToUser}. */
export function userToVisual(p: Point, geom: PageGeometry): Point {
  const { x: cx, y: cy, width: cw, height: ch } = geom.cropBox;
  switch (geom.rotation) {
    case 0:
      return { x: p.x - cx, y: cy + ch - p.y };
    case 90:
      return { x: p.y - cy, y: p.x - cx };
    case 180:
      return { x: cx + cw - p.x, y: p.y - cy };
    case 270:
      return { x: cy + ch - p.y, y: cx + cw - p.x };
  }
}

function rectFromPoints(a: Point, b: Point): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

/**
 * THE shared conversion used by crop and image placement:
 * visual rect (top-left origin, y down) -> user-space rect (lower-left x/y, positive size).
 */
export function visualRectToUserRect(rect: Rect, geom: PageGeometry): Rect {
  const r = normalizeRect(rect);
  const a = visualToUser({ x: r.x, y: r.y }, geom);
  const b = visualToUser({ x: r.x + r.width, y: r.y + r.height }, geom);
  return rectFromPoints(a, b);
}

/** Inverse of {@link visualRectToUserRect}. */
export function userRectToVisualRect(rect: Rect, geom: PageGeometry): Rect {
  const r = normalizeRect(rect);
  const a = userToVisual({ x: r.x, y: r.y }, geom);
  const b = userToVisual({ x: r.x + r.width, y: r.y + r.height }, geom);
  return rectFromPoints(a, b);
}

/**
 * Matrix for a local frame that looks upright to the viewer: its origin is at
 * `originVisual`, its x axis points visually right (scaled by sx) and its y
 * axis points visually UP (scaled by sy). Content drawn in this frame with
 * normal PDF conventions (y up) appears unrotated on screen.
 */
export function visualUprightMatrix(
  originVisual: Point,
  sx: number,
  sy: number,
  geom: PageGeometry,
): Matrix {
  const o = visualToUser(originVisual, geom);
  const px = visualToUser({ x: originVisual.x + 1, y: originVisual.y }, geom);
  const py = visualToUser({ x: originVisual.x, y: originVisual.y - 1 }, geom);
  return [
    (px.x - o.x) * sx,
    (px.y - o.y) * sx,
    (py.x - o.x) * sy,
    (py.y - o.y) * sy,
    o.x,
    o.y,
  ];
}

/**
 * Matrix mapping the image unit square (PDF image space) onto a visual rect so
 * that the image appears upright inside that rect for the viewer.
 */
export function visualRectToImageMatrix(rect: Rect, geom: PageGeometry): Matrix {
  const r = normalizeRect(rect);
  // Image space (0,0) is the image's bottom-left -> visual (x, y + height).
  return visualUprightMatrix({ x: r.x, y: r.y + r.height }, r.width, r.height, geom);
}

/** Applies a matrix to a point (PDF convention: x' = a x + c y + e, y' = b x + d y + f). */
export function applyMatrix(m: Matrix, p: Point): Point {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

/** Makes width/height positive (moves x/y accordingly). */
export function normalizeRect(r: Rect): Rect {
  return {
    x: r.width < 0 ? r.x + r.width : r.x,
    y: r.height < 0 ? r.y + r.height : r.y,
    width: Math.abs(r.width),
    height: Math.abs(r.height),
  };
}

/** Intersection of two normalized rects, or null if they do not overlap with positive area. */
export function intersectRects(a: Rect, b: Rect): Rect | null {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  if (x2 - x1 <= 0 || y2 - y1 <= 0) return null;
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/**
 * Rect of width `width` centered on `center`, keeping the image aspect ratio
 * (visual space). Use with addImage to place stamps/signatures.
 */
export function centeredRect(imageSize: Size, center: Point, width: number): Rect {
  if (!(imageSize.width > 0) || !(imageSize.height > 0)) {
    throw new RangeError('centeredRect: image size must be positive');
  }
  const height = (width * imageSize.height) / imageSize.width;
  return { x: center.x - width / 2, y: center.y - height / 2, width, height };
}
