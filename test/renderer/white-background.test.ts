import { test } from 'node:test'
import assert from 'node:assert/strict'
import { removeWhiteBackground } from '../../src/renderer/src/edit/whiteBackground.ts'

const px = (...values: number[][]): Uint8ClampedArray => new Uint8ClampedArray(values.flat())

test('white and near-white become transparent, ink stays opaque', () => {
  const input = px([255, 255, 255, 255], [240, 245, 250, 255], [20, 30, 160, 255], [0, 0, 0, 255])
  const out = removeWhiteBackground(input, { threshold: 235, softness: 0 })
  assert.deepEqual([out[3], out[7], out[11], out[15]], [0, 0, 255, 255])
  // colours themselves are untouched
  assert.deepEqual(Array.from(out.slice(8, 11)), [20, 30, 160])
})

test('a soft band fades anti-aliased edges', () => {
  const out = removeWhiteBackground(px([215, 215, 215, 255], [195, 220, 230, 255]), { threshold: 235, softness: 40 })
  assert.equal(out[3], Math.round(255 * (20 / 40)))
  assert.equal(out[7], 255) // darkest channel 195 is at the start of the band
})

test('existing transparency is kept and the input is not modified', () => {
  const input = px([100, 100, 100, 0], [230, 230, 230, 128])
  const out = removeWhiteBackground(input)
  assert.equal(out[3], 0)
  assert.ok((out[7] as number) < 128)
  assert.equal(input[7], 128)
})
