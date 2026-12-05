/**
 * Cross-check with pdf.js (an independent PDF engine, as a viewer would see it):
 * - files parse, page viewport sizes match getPageInfo after crop
 * - text added with addText is extracted (ToUnicode OK) and is upright at the requested visual spot
 * - image corners land on the visual rect using pdf.js's own viewport transform
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { getDocument, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { addImage, addText, cropPages, getPageInfo } from '../../src/core/pdf-edit/index.ts';
import { makeGeometry, makePng, contentStreams, cmOps, apply, close, save, loadFont, fontAscent } from './fixtures.ts';

// pdf.js standard font data (silences the 'standardFontDataUrl' warning in Node).
const STANDARD_FONTS = join(dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'standard_fonts') + '/';

async function open(bytes: Uint8Array) {
  return getDocument({ data: bytes.slice(), useSystemFonts: false, standardFontDataUrl: STANDARD_FONTS }).promise;
}

test('pdf.js: crop sizes match', async () => {
  const out = await cropPages(await makeGeometry(), [0, 1, 2, 3, 4, 5], { x: 10, y: 20, width: 100, height: 50 });
  const doc = await open(out);
  assert.equal(doc.numPages, 6);
  for (let i = 1; i <= 6; i++) {
    const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
    assert.ok(close(vp.width, 100) && close(vp.height, 50), `page ${i}: ${vp.width}x${vp.height}`);
  }
});

const FONT = loadFont();

test('pdf.js: text upright at visual position and extractable', { skip: !FONT && 'NotoSans-Regular.ttf not found' }, async () => {
  const font = FONT!;
  const ascent = await fontAscent(font, 12);
  let bytes = await cropPages(await makeGeometry(), [2], { x: 30, y: 10, width: 300, height: 150 });
  const text = 'İĞŞ ığş Привет';
  for (let i = 0; i < 6; i++) bytes = await addText(bytes, i, text, { x: 20, y: 40, size: 12, font });
  save('pdfjs-text.pdf', bytes);
  const doc = await open(bytes);
  for (let i = 1; i <= 6; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const item = tc.items.find((it) => 'str' in it && it.str.includes('Привет'));
    assert.ok(item && 'str' in item, `page ${i}: text not extracted; got ${JSON.stringify(tc.items.map((it) => ('str' in it ? it.str : '')))}`);
    assert.equal(item.str, text);
    const m = Util.transform(vp.transform, item.transform) as number[];
    // Upright in device space (y down): [s, 0, 0, -s, x, y]
    assert.ok(m[0]! > 0 && close(m[1]!, 0, 1e-6) && close(m[2]!, 0, 1e-6) && m[3]! < 0, `page ${i} not upright: ${m}`);
    assert.ok(close(m[4]!, 20, 1e-3), `page ${i} x=${m[4]}`);
    assert.ok(close(m[5]!, 40 + ascent, 1e-3), `page ${i} baseline y=${m[5]}, expected ${40 + ascent}`);
  }
});

test('pdf.js: image corners via pdf.js viewport', async () => {
  let bytes = await makeGeometry();
  const rect = { x: 20, y: 30, width: 80, height: 40 };
  for (let i = 0; i < 6; i++) bytes = await addImage(bytes, i, makePng(8, 4), rect);
  const info = await getPageInfo(bytes);
  const doc = await open(bytes);
  for (let i = 0; i < 6; i++) {
    const vp = (await doc.getPage(i + 1)).getViewport({ scale: 1 });
    assert.ok(close(vp.width, info[i]!.width) && close(vp.height, info[i]!.height));
    const streams = await contentStreams(bytes, i);
    const m = cmOps(streams[streams.length - 1]!)[0]!;
    const corner = (ix: number, iy: number): number[] => {
      const u = apply(m, { x: ix, y: iy });
      return vp.convertToViewportPoint(u.x, u.y) as number[];
    };
    const want: [number, number, number, number][] = [
      [0, 0, rect.x, rect.y + rect.height],
      [1, 0, rect.x + rect.width, rect.y + rect.height],
      [0, 1, rect.x, rect.y],
      [1, 1, rect.x + rect.width, rect.y],
    ];
    for (const [ix, iy, x, y] of want) {
      const [px, py] = corner(ix, iy);
      assert.ok(close(px!, x, 1e-3) && close(py!, y, 1e-3), `page ${i} corner ${ix},${iy}: ${px},${py} want ${x},${y}`);
    }
  }
});
