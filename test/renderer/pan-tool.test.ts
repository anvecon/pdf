import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ANNOTATE_TOOLS,
  annotateEndsEditing,
  choosingEndsEditing,
  effectiveTool,
  initialToolState,
  isDrag,
  isSpaceTap,
  pageStep,
  panScroll,
  SPACE_TAP_MS,
  toolReducer,
  type ToolAction,
  type ToolState
} from '../../src/renderer/src/viewer/panTool.ts'
import { sanitizeSettings, DEFAULT_SETTINGS } from '../../src/shared/settings.ts'
import * as panTool from '../../src/renderer/src/viewer/panTool.ts'

const run = (state: ToolState, ...actions: ToolAction[]): ToolState => actions.reduce(toolReducer, state)

test('choose and toggle the base tool', () => {
  const s = initialToolState('select')
  assert.equal(run(s, { type: 'choose', tool: 'hand' }).base, 'hand')
  assert.equal(run(s, { type: 'toggleHand' }).base, 'hand')
  assert.equal(run(s, { type: 'toggleHand' }, { type: 'toggleHand' }).base, 'select')
  assert.equal(run(s, { type: 'choose', tool: 'select' }), s, 'no-op returns the same state')
})

test('Space is a temporary hand and restores the previous tool', () => {
  const sel = initialToolState('select')
  const held = run(sel, { type: 'spaceDown' })
  assert.equal(effectiveTool(held, null), 'hand')
  assert.equal(held.base, 'select')
  const released = run(held, { type: 'spaceUp' })
  assert.equal(effectiveTool(released, null), 'select')

  // Auto-repeat keydowns do not change anything.
  assert.equal(run(held, { type: 'spaceDown' }), held)
  // Switching tools while Space is held: the new tool comes back on release.
  assert.equal(effectiveTool(run(held, { type: 'choose', tool: 'hand' }, { type: 'spaceUp' }), null), 'hand')
})

test('editing tools take precedence over the base tool, Space over both', () => {
  const hand = initialToolState('hand')
  assert.equal(effectiveTool(hand, 'crop'), 'edit')
  assert.equal(effectiveTool(hand, 'place'), 'edit')
  assert.equal(effectiveTool(hand, 'pick'), 'edit')
  assert.equal(effectiveTool(run(hand, { type: 'spaceDown' }), 'crop'), 'hand')
  // The base tool survives the editing tool.
  assert.equal(effectiveTool(hand, null), 'hand')
})

test('choosing a tool ends crop and stamp picking, not a pending placement', () => {
  assert.equal(choosingEndsEditing('crop'), true)
  assert.equal(choosingEndsEditing('pick'), true)
  assert.equal(choosingEndsEditing('place'), false)
  assert.equal(choosingEndsEditing(null), false)
})

test('reset goes back to the default tool and drops a held Space', () => {
  const s = run(initialToolState('select'), { type: 'choose', tool: 'hand' }, { type: 'spaceDown' })
  assert.deepEqual(run(s, { type: 'reset', tool: 'select' }), { base: 'select', space: false, annotate: null })
  // Reset also puts a markup tool away.
  assert.equal(run(s, { type: 'annotate', tool: 'arrow' }, { type: 'reset', tool: 'select' }).annotate, null)
})

test('markup tools sit on top of the base tool and end with select / hand / Esc', () => {
  const hand = initialToolState('hand')
  const pen = run(hand, { type: 'annotate', tool: 'ink' })
  assert.equal(effectiveTool(pen, null), 'annotate')
  assert.equal(pen.base, 'hand', 'the base tool is kept underneath')
  // Another markup tool replaces it; picking the same one is a no-op.
  assert.equal(run(pen, { type: 'annotate', tool: 'arrow' }).annotate, 'arrow')
  assert.equal(run(pen, { type: 'annotate', tool: 'ink' }), pen)
  // Esc / Done: back to the base tool.
  const ended = run(pen, { type: 'endAnnotate' })
  assert.equal(effectiveTool(ended, null), 'hand')
  assert.equal(run(ended, { type: 'endAnnotate' }), ended)
  // Choosing select or hand (even the current base tool) ends the markup tool.
  assert.equal(effectiveTool(run(pen, { type: 'choose', tool: 'hand' }), null), 'hand')
  assert.equal(run(pen, { type: 'choose', tool: 'select' }).annotate, null)
  // The hand button while drawing switches to the hand.
  const toggled = run(run(initialToolState('select'), { type: 'annotate', tool: 'rectangle' }), { type: 'toggleHand' })
  assert.deepEqual([toggled.base, toggled.annotate], ['hand', null])
  // Space pans over a markup tool; an editing tool (pending placement) wins over it.
  assert.equal(effectiveTool(run(pen, { type: 'spaceDown' }), null), 'hand')
  assert.equal(effectiveTool(pen, 'place'), 'edit')
  assert.equal(effectiveTool(run(pen, { type: 'spaceDown', }, { type: 'spaceUp' }), null), 'annotate')
  // Picking a markup tool ends crop and stamp picking like select / hand do.
  assert.equal(annotateEndsEditing('crop'), true)
  assert.equal(annotateEndsEditing('place'), false)
  assert.deepEqual([...ANNOTATE_TOOLS], ['highlight', 'rectangle', 'ellipse', 'arrow', 'line', 'ink'])
})

test('panScroll: content follows the pointer 1:1, both axes, clamped', () => {
  const limits = { maxLeft: 500, maxTop: 2000 }
  assert.deepEqual(panScroll({ left: 100, top: 300 }, 30, 50, limits), { left: 70, top: 250 })
  assert.deepEqual(panScroll({ left: 100, top: 300 }, -30, -50, limits), { left: 130, top: 350 })
  assert.deepEqual(panScroll({ left: 10, top: 10 }, 100, 100, limits), { left: 0, top: 0 })
  assert.deepEqual(panScroll({ left: 490, top: 1990 }, -100, -100, limits), { left: 500, top: 2000 })
  // Nothing to scroll horizontally (fits the window): stays at 0.
  assert.deepEqual(panScroll({ left: 0, top: 0 }, -80, 0, { maxLeft: 0, maxTop: 0 }), { left: 0, top: 0 })
  assert.deepEqual(panScroll({ left: 0, top: 0 }, -80, 0, { maxLeft: -5, maxTop: 0 }), { left: 0, top: 0 })
})

test('isDrag uses the click slop', () => {
  assert.equal(isDrag(0, 0), false)
  assert.equal(isDrag(3, 2), false)
  assert.equal(isDrag(4, 2), true)
})

test('Space tap pages, a hold or a pan does not', () => {
  assert.equal(isSpaceTap(80, false), true)
  assert.equal(isSpaceTap(SPACE_TAP_MS + 1, false), false)
  assert.equal(isSpaceTap(80, true), false)
  assert.equal(pageStep(800), 760)
  assert.equal(pageStep(200), 175)
})

test('defaultTool setting is validated', () => {
  assert.equal(DEFAULT_SETTINGS.defaultTool, 'select')
  assert.equal(sanitizeSettings({ defaultTool: 'hand' }).defaultTool, 'hand')
  assert.equal(sanitizeSettings({ defaultTool: 'lasso' }).defaultTool, undefined)
  assert.equal(sanitizeSettings({ defaultTool: 1 }).defaultTool, undefined)
})

test('shortcutKey: Latin character as typed, physical letter for other layouts, other keys as they are', () => {
  const { shortcutKey } = panTool
  assert.equal(shortcutKey('p', 'KeyP'), 'p')
  assert.equal(shortcutKey('P', 'KeyP'), 'p')
  assert.equal(shortcutKey('з', 'KeyP'), 'p') // Russian layout
  assert.equal(shortcutKey('ә', 'KeyS'), 's') // Kazakh layout
  assert.equal(shortcutKey('q', 'KeyA'), 'q') // AZERTY: the character decides
  assert.equal(shortcutKey('+', 'Equal'), '+')
  assert.equal(shortcutKey('0', 'Digit0'), '0')
  assert.equal(shortcutKey('Tab', 'Tab'), 'tab')
})

test('isLetterKey: Latin character first, physical key for other layouts', () => {
  const { isLetterKey } = panTool
  assert.equal(isLetterKey('h', 'KeyH', 'h'), true)
  assert.equal(isLetterKey('H', 'KeyH', 'h'), true)
  assert.equal(isLetterKey('р', 'KeyH', 'h'), true) // Russian layout
  assert.equal(isLetterKey('j', 'KeyH', 'h'), false) // a Latin layout where that key is J
  assert.equal(isLetterKey('h', 'KeyJ', 'h'), true)
  assert.equal(isLetterKey('м', 'KeyV', 'v'), true)
  assert.equal(isLetterKey(' ', 'Space', 'h'), false)
})
