import { type Rect, type Rotation, visualSize } from './coords';
import { getGeometry, loadDoc } from './internal';

export interface PageInfo {
  index: number;
  /** Visual width (after CropBox and /Rotate), points. */
  width: number;
  /** Visual height (after CropBox and /Rotate), points. */
  height: number;
  rotation: Rotation;
  /** User space, lower-left x/y, normalized. */
  mediaBox: Rect;
  /** Effective CropBox (defaults to MediaBox, clipped to it), user space. */
  cropBox: Rect;
}

export async function getPageInfo(bytes: Uint8Array): Promise<PageInfo[]> {
  const doc = await loadDoc(bytes);
  return doc.getPages().map((page, index) => {
    const g = getGeometry(page);
    const v = visualSize(g);
    return { index, width: v.width, height: v.height, rotation: g.rotation, mediaBox: g.mediaBox, cropBox: g.cropBox };
  });
}

export async function getPageCount(bytes: Uint8Array): Promise<number> {
  return (await loadDoc(bytes)).getPageCount();
}
