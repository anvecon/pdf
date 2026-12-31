import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { OpenQueue, pdfsFromArgv } from '../../src/main/openQueue'

const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 20))

test('pdfsFromArgv returns every existing PDF, in order', () => {
  const cwd = resolve('work')
  const argv = ['app.exe', '--flag=x.pdf', 'a.pdf', 'notes.txt', 'missing.pdf', 'B.PDF', '']
  const found = pdfsFromArgv(argv, cwd, (p) => !p.endsWith('missing.pdf'))
  assert.deepEqual(found, [resolve(cwd, 'a.pdf'), resolve(cwd, 'B.PDF')])
})

test('files that arrive before the renderer is ready are all delivered, in order', async () => {
  const got: string[] = []
  const queue = new OpenQueue(async (p) => void got.push(p))
  queue.add(['1'])
  queue.add(['2'])
  queue.add(['3', '4'])
  await settle()
  assert.deepEqual(got, [])
  queue.setReady(true)
  await settle()
  assert.deepEqual(got, ['1', '2', '3', '4'])
})

test('delivery is one at a time, keeps arrival order and survives a failure', async () => {
  const got: string[] = []
  let active = 0
  const queue = new OpenQueue(async (p) => {
    assert.equal(++active, 1)
    await new Promise((done) => setTimeout(done, p === 'slow' ? 8 : 0))
    active--
    if (p === 'bad') throw new Error('x')
    got.push(p)
  })
  queue.setReady(true)
  queue.add(['slow', 'bad'])
  queue.add(['last'])
  await new Promise((done) => setTimeout(done, 80))
  assert.deepEqual(got, ['slow', 'last'])
})

test('files wait again while the renderer reloads', async () => {
  const got: string[] = []
  const queue = new OpenQueue(async (p) => void got.push(p))
  queue.setReady(true)
  queue.setReady(false)
  queue.add(['1'])
  await settle()
  assert.deepEqual(got, [])
  queue.setReady(true)
  await settle()
  assert.deepEqual(got, ['1'])
})
