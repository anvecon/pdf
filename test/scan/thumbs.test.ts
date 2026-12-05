/**
 * Pane image bookkeeping with injected fakes: each page's image is made
 * once, one at a time, and released when the page is removed or delivered,
 * when the dialog closes, or on arrival when it is no longer wanted.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ThumbStore, type ThumbRequest } from '../../src/renderer/src/scan/scanThumbs.ts';

interface FakeImage {
  id: string;
  closed: boolean;
}

/** A store whose `make` calls wait until the test resolves them. */
function harness(opts: { concurrency?: number } = {}) {
  const made: string[] = [];
  const released: string[] = [];
  const pending = new Map<string, { resolve(v: FakeImage | null): void; reject(e: unknown): void }>();
  let changes = 0;
  const store = new ThumbStore<string, FakeImage>({
    make: (src) =>
      new Promise((resolve, reject) => {
        made.push(src);
        pending.set(src, { resolve, reject });
      }),
    release: (img) => {
      assert.equal(img.closed, false, `released twice: ${img.id}`);
      img.closed = true;
      released.push(img.id);
    },
    onChange: () => changes++,
    ...opts,
  });
  const finish = async (src: string, value: FakeImage | null | Error = { id: src, closed: false }): Promise<void> => {
    const p = pending.get(src);
    assert.ok(p, `not started: ${src}`);
    pending.delete(src);
    if (value instanceof Error) p.reject(value);
    else p.resolve(value);
    await new Promise((r) => setImmediate(r));
  };
  const req = (...keys: string[]): ThumbRequest<string>[] => keys.map((k) => ({ key: k, source: k }));
  return { store, made, released, pending, finish, req, changes: () => changes };
}

test('made once, one at a time, in order', async () => {
  const h = harness();
  h.store.want(h.req('a', 'b', 'c'));
  assert.deepEqual(h.made, ['a'], 'one at a time');
  h.store.want(h.req('a', 'b', 'c'));
  assert.deepEqual(h.made, ['a'], 'a repeated want does not start it again');
  await h.finish('a');
  assert.equal(h.store.get('a')?.id, 'a');
  assert.equal(h.store.get('b'), undefined, 'not made yet');
  assert.deepEqual(h.made, ['a', 'b']);
  await h.finish('b');
  await h.finish('c');
  h.store.want(h.req('a', 'b', 'c', 'd'));
  assert.deepEqual(h.made, ['a', 'b', 'c', 'd'], 'existing images are never made again');
  assert.equal(h.store.size, 3);
  assert.ok(h.changes() >= 3);
});

test('released when the page is removed or the pages are delivered', async () => {
  const h = harness();
  h.store.want(h.req('a', 'b', 'c'));
  await h.finish('a');
  await h.finish('b');
  await h.finish('c');
  h.store.want(h.req('a', 'c'));
  assert.deepEqual(h.released, ['b']);
  assert.equal(h.store.get('b'), undefined);
  h.store.want([]);
  assert.deepEqual(h.released.sort(), ['a', 'b', 'c']);
  assert.equal(h.store.size, 0);
});

test('a result that arrives after its page was removed is released at once', async () => {
  const h = harness();
  h.store.want(h.req('a', 'b'));
  h.store.want(h.req('b'));
  assert.deepEqual(h.made, ['a'], 'a was already being made');
  await h.finish('a');
  assert.deepEqual(h.released, ['a']);
  assert.equal(h.store.get('a'), undefined);
  assert.deepEqual(h.made, ['a', 'b'], 'the next one starts');
});

test('closing the dialog releases everything, also what is still being made', async () => {
  const h = harness({ concurrency: 2 });
  h.store.want(h.req('a', 'b', 'c'));
  assert.deepEqual(h.made, ['a', 'b']);
  await h.finish('a');
  assert.deepEqual(h.made, ['a', 'b', 'c'], 'c took the free slot');
  h.store.dispose();
  assert.deepEqual(h.released, ['a']);
  await h.finish('b');
  await h.finish('c');
  assert.deepEqual(h.released, ['a', 'b', 'c'], 'late results released');
  assert.equal(h.store.size, 0);
  // The store stays usable (React may mount the dialog again).
  h.store.want(h.req('d'));
  assert.deepEqual(h.made, ['a', 'b', 'c', 'd']);
  await h.finish('d');
  assert.equal(h.store.get('d')?.id, 'd');
});

test('no image (device PDF) or a failure: null, not retried, nothing to release', async () => {
  const h = harness();
  h.store.want(h.req('pdf', 'bad', 'ok'));
  await h.finish('pdf', null);
  await h.finish('bad', new Error('decode failed'));
  await h.finish('ok');
  assert.equal(h.store.get('pdf'), null);
  assert.equal(h.store.get('bad'), null);
  h.store.want(h.req('pdf', 'bad', 'ok'));
  assert.deepEqual(h.made, ['pdf', 'bad', 'ok'], 'not retried');
  h.store.want([]);
  assert.deepEqual(h.released, ['ok']);
});

test('while a job runs nothing new is made; what exists is kept', async () => {
  const h = harness();
  h.store.want(h.req('a'));
  await h.finish('a');
  // A feeder job delivers 12 pages and goes straight to delivery: no thumbnails.
  const feeder = Array.from({ length: 12 }, (_, i) => `f${i}`);
  h.store.want(h.req('a', ...feeder), false);
  assert.deepEqual(h.made, ['a']);
  assert.equal(h.store.get('a')?.id, 'a', 'kept');
  // The flow pauses (blank-page review): now they are made, in order.
  h.store.want(h.req('a', ...feeder), true);
  assert.deepEqual(h.made, ['a', 'f0']);
  for (const f of feeder) await h.finish(f);
  assert.equal(h.store.size, 13);
  // Delivered: all released.
  h.store.want([]);
  assert.equal(h.released.length, 13);
});
