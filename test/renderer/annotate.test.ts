import { test } from 'node:test'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'
import {
  appendInkPoint,
  boxRectToPage,
  clampToPage,
  constrainSquare,
  DEFAULT_MARKUP_STYLE,
  draftGeometry,
  hitShapeFromInfo,
  hitShapeFromPdfjs,
  hitTest,
  markupOptions,
  mergeLineRects,
  normalizeHex,
  snapAngle,
  TRANSLUCENT_FILL,
  type HitShape
} from '../../src/renderer/src/edit/annotate.ts'
import { addArrow, addHighlight, addInk, addRectangle, listAnnotations } from '../../src/core/pdf-edit/annotations.ts'
import { makeGeometry } from '../core/fixtures.ts'
import { screenToVisual, visualRectToScreen, type PageView } from '../../src/renderer/src/edit/geometry.ts'

const STANDARD_FONTS = join(dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'standard_fonts') + '/'
const close = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps

test('constrainSquare grows a square towards the pointer in every quadrant', () => {
  assert.deepEqual(constrainSquare({ x: 10, y: 10 }, { x: 30, y: 15 }), { x: 30, y: 30 })
  assert.deepEqual(constrainSquare({ x: 10, y: 10 }, { x: 5, y: -20 }), { x: -20, y: -20 })
  assert.deepEqual(constrainSquare({ x: 10, y: 10 }, { x: -2, y: 14 }), { x: -2, y: 22 })
})

test('snapAngle snaps to 45° steps and keeps the length', () => {
  const a = snapAngle({ x: 0, y: 0 }, { x: 10, y: 1 })
  assert.ok(close(a.x, Math.hypot(10, 1)) && a.y === 0, JSON.stringify(a))
  const b = snapAngle({ x: 0, y: 0 }, { x: 10, y: 9 })
  assert.ok(close(b.x, b.y) && close(Math.hypot(b.x, b.y), Math.hypot(10, 9)))
  const c = snapAngle({ x: 5, y: 5 }, { x: 4, y: -20 })
  assert.ok(c.x === 5 && c.y < 5, 'vertical up')
  assert.deepEqual(snapAngle({ x: 1, y: 1 }, { x: 1, y: 1 }), { x: 1, y: 1 })
})

test('draftGeometry: shapes, Shift constraints, too-small drags', () => {
  assert.deepEqual(draftGeometry('rectangle', { x: 50, y: 40 }, { x: 10, y: 20 }, false), { kind: 'rectangle', rect: { x: 10, y: 20, width: 40, height: 20 } })
  assert.deepEqual(draftGeometry('ellipse', { x: 0, y: 0 }, { x: 30, y: 10 }, true), { kind: 'ellipse', rect: { x: 0, y: 0, width: 30, height: 30 } })
  assert.equal(draftGeometry('rectangle', { x: 0, y: 0 }, { x: 2, y: 50 }, false), null)
  const hl = draftGeometry('highlight', { x: 0, y: 0 }, { x: 20, y: 10 }, false)
  assert.equal(hl?.kind, 'highlight')
  assert.deepEqual(hl && hl.kind === 'highlight' ? hl.quads[0] : null, [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 0, y: 10 },
    { x: 20, y: 10 }
  ])
  const arrow = draftGeometry('arrow', { x: 0, y: 0 }, { x: 20, y: 1 }, true)
  assert.ok(arrow && arrow.kind === 'arrow' && arrow.to.y === 0)
  assert.equal(draftGeometry('line', { x: 0, y: 0 }, { x: 1, y: 1 }, false), null)
})

test('appendInkPoint skips points closer than the minimum distance', () => {
  const p0 = [{ x: 0, y: 0 }]
  assert.equal(appendInkPoint(p0, { x: 0.5, y: 0 }), p0)
  assert.deepEqual(appendInkPoint(p0, { x: 2, y: 0 }), [{ x: 0, y: 0 }, { x: 2, y: 0 }])
  assert.deepEqual(appendInkPoint([], { x: 3, y: 3 }), [{ x: 3, y: 3 }])
})

test('clampToPage and normalizeHex', () => {
  assert.deepEqual(clampToPage({ x: -5, y: 900 }, { width: 100, height: 200 }), { x: 0, y: 200 })
  assert.equal(normalizeHex('#ABC'), '#aabbcc')
  assert.equal(normalizeHex('1e6fd9'), '#1e6fd9')
  assert.equal(normalizeHex('red'), null)
})

test('markupOptions: highlight colour apart, fill and arrowhead only where they apply', () => {
  const style = { ...DEFAULT_MARKUP_STYLE, color: '#1e6fd9', highlightColor: '#2e9d4a', width: 5, fill: true, arrowHead: 'closed' as const }
  assert.deepEqual(markupOptions('highlight', style), { color: '#2e9d4a' })
  assert.deepEqual(markupOptions('rectangle', style), { color: '#1e6fd9', width: 5, fill: '#1e6fd9', fillOpacity: TRANSLUCENT_FILL })
  assert.deepEqual(markupOptions('arrow', style), { color: '#1e6fd9', width: 5, arrowHead: 'closed' })
  assert.deepEqual(markupOptions('ink', style), { color: '#1e6fd9', width: 5 })
})

test('mergeLineRects joins the rects of one line, keeps lines apart, drops slivers', () => {
  const merged = mergeLineRects([
    { x: 10, y: 100, width: 30, height: 12 },
    { x: 41, y: 100.5, width: 20, height: 11 }, // same line, touching
    { x: 12, y: 101, width: 10, height: 10 }, // duplicate box inside
    { x: 10, y: 114, width: 50, height: 12 }, // next line
    { x: 200, y: 100, width: 20, height: 12 }, // same line, far away: separate run
    { x: 5, y: 5, width: 0.2, height: 12 } // sliver
  ])
  assert.deepEqual(merged, [
    { x: 10, y: 100, width: 51, height: 12 },
    { x: 200, y: 100, width: 20, height: 12 },
    { x: 10, y: 114, width: 50, height: 12 }
  ])
})

test('hitTest: segments for lines, boxes for highlights, smallest area wins', () => {
  const big: HitShape = { ref: '1R', subtype: 'Square', rect: { x: 0, y: 0, width: 200, height: 200 }, width: 2 }
  const small: HitShape = { ref: '2R', subtype: 'Square', rect: { x: 50, y: 50, width: 20, height: 20 }, width: 2 }
  const line: HitShape = { ref: '3R', subtype: 'Line', rect: { x: 0, y: 0, width: 100, height: 100 }, segments: [[{ x: 0, y: 0 }, { x: 100, y: 100 }]], width: 2 }
  const hl: HitShape = { ref: '4R', subtype: 'Highlight', rect: { x: 0, y: 300, width: 100, height: 30 }, boxes: [{ x: 0, y: 300, width: 100, height: 10 }, { x: 0, y: 320, width: 40, height: 10 }], width: 0 }
  assert.equal(hitTest([big, small], { x: 60, y: 60 }, 4)?.ref, '2R')
  assert.equal(hitTest([big, small], { x: 10, y: 10 }, 4)?.ref, '1R')
  assert.equal(hitTest([line], { x: 50, y: 52 }, 2)?.ref, '3R')
  assert.equal(hitTest([line], { x: 80, y: 20 }, 4), null, 'inside the box but far from the line')
  assert.equal(hitTest([hl], { x: 60, y: 325 }, 2), null, 'in the gap of a two-line highlight')
  assert.equal(hitTest([hl], { x: 20, y: 325 }, 2)?.ref, '4R')
  assert.equal(hitTest([big], { x: 500, y: 500 }, 4), null)
})

test('hit shapes from pdf.js data and from the core agree on a rotated page', async () => {
  // Page 1 of the geometry fixture has /Rotate 90.
  let bytes = await makeGeometry()
  bytes = await addRectangle(bytes, 1, { x: 20, y: 20, width: 40, height: 30 })
  bytes = await addArrow(bytes, 1, { x: 100, y: 20 }, { x: 160, y: 80 })
  bytes = await addHighlight(bytes, 1, [{ x: 10, y: 120, width: 80, height: 10 }])
  bytes = await addInk(bytes, 1, [[{ x: 120, y: 150 }, { x: 150, y: 170 }]])
  const infos = await listAnnotations(bytes, 1)
  const exact = infos.map(hitShapeFromInfo)
  assert.equal(hitTest(exact, { x: 30, y: 30 }, 2)?.ref, infos[0]!.ref)
  assert.equal(hitTest(exact, { x: 130, y: 50 }, 2)?.ref, infos[1]!.ref)
  assert.equal(hitTest(exact, { x: 150, y: 30 }, 2), null, 'off the arrow, inside its box')
  assert.equal(hitTest(exact, { x: 50, y: 125 }, 2)?.ref, infos[2]!.ref)
  assert.equal(hitTest(exact, { x: 135, y: 160 }, 2)?.ref, infos[3]!.ref)

  // pdf.js data (user space) mapped with the page's own rotation: same refs, same boxes.
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await getDocument({ data: bytes.slice(), useSystemFonts: false, standardFontDataUrl: STANDARD_FONTS }).promise
  const page = await doc.getPage(2)
  const vp = page.getViewport({ scale: 1 })
  const toVisual = (x: number, y: number) => {
    const [vx, vy] = vp.convertToViewportPoint(x, y) as [number, number]
    return { x: vx, y: vy }
  }
  const coarse = (await page.getAnnotations()).map((a: unknown) => hitShapeFromPdfjs(a as Parameters<typeof hitShapeFromPdfjs>[0], toVisual))
  assert.deepEqual(
    coarse.map((c) => c?.ref),
    infos.map((i) => i.ref)
  )
  coarse.forEach((c, k) => {
    const r = infos[k]!.rect
    assert.ok(c && close(c.rect.x, r.x, 1e-3) && close(c.rect.y, r.y, 1e-3) && close(c.rect.width, r.width, 1e-3), `shape ${k}`)
  })
  assert.equal(hitTest(coarse.filter((c): c is HitShape => !!c), { x: 50, y: 125 }, 2)?.ref, infos[2]!.ref)
  assert.equal(hitShapeFromPdfjs({ id: '9R', subtype: 'Link', rect: [0, 0, 10, 10] }, toVisual), null)
  assert.equal(hitShapeFromPdfjs({ id: '9R', subtype: 'Square', rect: [0, 0, 10, 10], annotationFlags: 2 }, toVisual), null, 'hidden')
})

test('screen → page for markup: a drag and a selection rect on a zoomed, view-rotated page', () => {
  // Visual page 600 × 800 pt at 200 %, view turned 90° clockwise: box 1600 × 1200 px.
  const view: PageView = { page: { width: 600, height: 800 }, box: { width: 1600, height: 1200 }, viewRotation: 90 }
  // The visual top-left corner shows at the box's top-right corner.
  const tl = screenToVisual({ x: 1600, y: 0 }, view)
  assert.ok(close(tl.x, 0) && close(tl.y, 0), JSON.stringify(tl))
  // A drag of 200 px down and 100 px left on screen: 100 × 50 pt to the right and down on the page.
  const from = screenToVisual({ x: 1400, y: 200 }, view)
  const to = screenToVisual({ x: 1300, y: 400 }, view)
  const g = draftGeometry('rectangle', clampToPage(from, view.page), clampToPage(to, view.page), false)
  assert.ok(g && g.kind === 'rectangle')
  assert.ok(close(g.rect.x, 100) && close(g.rect.y, 100) && close(g.rect.width, 100) && close(g.rect.height, 50), JSON.stringify(g.rect))
  // A selection rect round-trips, a rect sticking out is clipped, one off the page is null.
  const r = { x: 40, y: 300, width: 120, height: 14 }
  const back = boxRectToPage(visualRectToScreen(r, view), view)
  assert.ok(back && close(back.x, r.x) && close(back.y, r.y) && close(back.width, r.width) && close(back.height, r.height), JSON.stringify(back))
  const clipped = boxRectToPage(visualRectToScreen({ x: 550, y: -10, width: 100, height: 30 }, view), view)
  assert.ok(clipped && close(clipped.x, 550) && close(clipped.y, 0) && close(clipped.width, 50) && close(clipped.height, 20), JSON.stringify(clipped))
  assert.equal(boxRectToPage({ x: 1700, y: 10, width: 50, height: 20 }, view), null)
})
