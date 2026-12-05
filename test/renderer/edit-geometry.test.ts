import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  marginsToRect,
  mmToPoints,
  placeImageRect,
  pointsToMm,
  rectToMargins,
  resizeRect,
  screenRectToVisual,
  screenToVisual,
  visualRectToScreen,
  visualToScreen,
  type PageView,
  type Point
} from '../../src/renderer/src/edit/geometry.ts'

const PAGE = { width: 600, height: 800 } // visual page, points

function view(scale: number, viewRotation: number): PageView {
  const turned = viewRotation % 180 !== 0
  const w = turned ? PAGE.height : PAGE.width
  const h = turned ? PAGE.width : PAGE.height
  return { page: PAGE, box: { width: w * scale, height: h * scale }, viewRotation }
}

function near(a: Point, b: Point): void {
  assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9, `${JSON.stringify(a)} != ${JSON.stringify(b)}`)
}

test('no view rotation: screen px divide by the zoom', () => {
  near(screenToVisual({ x: 150, y: 300 }, view(1.5, 0)), { x: 100, y: 200 })
  near(visualToScreen({ x: 100, y: 200 }, view(1.5, 0)), { x: 150, y: 300 })
})

test('view rotated 90° clockwise: the page top-left is at the box top-right', () => {
  const v = view(2, 90) // box 1600 × 1200
  near(visualToScreen({ x: 0, y: 0 }, v), { x: 1600, y: 0 })
  near(visualToScreen({ x: 600, y: 0 }, v), { x: 1600, y: 1200 })
  near(screenToVisual({ x: 0, y: 0 }, v), { x: 0, y: 800 }) // box top-left = page bottom-left
})

test('view rotated 180° and 270°', () => {
  near(screenToVisual({ x: 0, y: 0 }, view(1, 180)), { x: 600, y: 800 })
  const v = view(1, 270) // box 800 × 600; page top-left at box bottom-left
  near(visualToScreen({ x: 0, y: 0 }, v), { x: 0, y: 600 })
  near(screenToVisual({ x: 800, y: 0 }, v), { x: 600, y: 800 })
})

test('round trip at every rotation and several zooms', () => {
  for (const r of [0, 90, 180, 270, 450, -90]) {
    for (const s of [0.25, 1, 1.337, 4]) {
      const v = view(s, ((r % 360) + 360) % 360 === r ? r : r)
      const p = { x: 123.4, y: 567.8 }
      near(screenToVisual(visualToScreen(p, v), v), p)
    }
  }
})

test('box sizes floored by the layout still map the corners exactly', () => {
  const v: PageView = { page: { width: 595.28, height: 841.89 }, box: { width: 595, height: 841 }, viewRotation: 0 }
  near(screenToVisual({ x: 595, y: 841 }, v), { x: 595.28, y: 841.89 })
})

test('rects convert with positive size in both directions', () => {
  const v = view(1, 90)
  const r = { x: 100, y: 50, width: 200, height: 300 }
  const s = visualRectToScreen(r, v)
  assert.deepEqual(s, { x: 800 - 350, y: 100, width: 300, height: 200 })
  assert.deepEqual(screenRectToVisual(s, v), r)
})

test('mm ↔ points', () => {
  assert.equal(Math.round(pointsToMm(595.28) * 10) / 10, 210)
  assert.ok(Math.abs(mmToPoints(25.4) - 72) < 1e-9)
})

test('resizeRect: free edge drag, minimum size and page bounds', () => {
  const r = { x: 100, y: 100, width: 100, height: 100 }
  assert.deepEqual(resizeRect(r, 'e', { x: 300, y: 0 }), { x: 100, y: 100, width: 200, height: 100 })
  assert.deepEqual(resizeRect(r, 'w', { x: 500, y: 0 }, { minSize: 10 }), { x: 190, y: 100, width: 10, height: 100 })
  assert.deepEqual(resizeRect(r, 'se', { x: 900, y: 900 }, { bounds: PAGE }), { x: 100, y: 100, width: 500, height: 700 })
})

test('resizeRect: corner drag keeps the aspect ratio', () => {
  const r = { x: 100, y: 100, width: 200, height: 100 } // 2:1
  const out = resizeRect(r, 'se', { x: 500, y: 150 }, { aspect: 2 })
  assert.deepEqual(out, { x: 100, y: 100, width: 400, height: 200 })
  const nw = resizeRect(r, 'nw', { x: 250, y: 0 }, { aspect: 2 })
  assert.equal(nw.x + nw.width, 300)
  assert.equal(nw.y + nw.height, 200)
  assert.equal(nw.width / nw.height, 2)
})

test('margins ↔ rect', () => {
  const rect = { x: 10, y: 20, width: 500, height: 700 }
  const m = rectToMargins(rect, PAGE)
  assert.deepEqual(m, { top: 20, left: 10, right: 90, bottom: 80 })
  assert.deepEqual(marginsToRect(m, PAGE), rect)
  assert.equal(marginsToRect({ top: 400, bottom: 400, left: 0, right: 0 }, PAGE), null)
})

test('placeImageRect keeps the image on the page with its aspect', () => {
  const r = placeImageRect({ width: 400, height: 200 }, { x: 590, y: 10 }, 200, PAGE)
  assert.deepEqual(r, { x: 400, y: 0, width: 200, height: 100 })
  const big = placeImageRect({ width: 100, height: 1000 }, { x: 300, y: 400 }, 600, PAGE)
  assert.equal(big.height, 800)
  assert.equal(big.width, 80)
})
