/**
 * WIA backend in main, with the helper process replaced by a fake: output
 * parsing, page files, cleanup, errors, cancel and timeout. No device needed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { ChildProcess } from 'node:child_process';
import { ScanError } from '../../src/core/scan/errors.ts';
import { wiaCapabilities } from '../../src/core/scan/wia.ts';
import { WIA_SCRIPTS, type WiaSpawn, clearWiaCapabilitiesCache, getWiaCapabilities, getWiaStatus, listWiaDevices, scanWia } from '../../src/main/scan/wia.ts';

const DEVICE = '{6BDD1FC6-810F-11D0-BEC7-08002BE2092F}\\0001';
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
const CAPS = wiaCapabilities({ name: 'Fake', documentHandling: 7, bedWidth: 8500, bedHeight: 11693, feedWidth: 8500, feedHeight: 14000 });

interface FakeRun {
  args: string[];
  env: NodeJS.ProcessEnv;
  killed: boolean;
  line(text: string): void;
  exit(code: number): void;
}

/** A spawner whose child is driven by `script`. */
function fakeSpawn(script: (run: FakeRun) => void | Promise<void>): { spawn: WiaSpawn; runs: FakeRun[] } {
  const runs: FakeRun[] = [];
  const spawn: WiaSpawn = (_file, args, options) => {
    const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; kill: () => boolean };
    child.stdout = new PassThrough();
    const run: FakeRun = {
      args,
      env: options.env ?? {},
      killed: false,
      line: (text) => void child.stdout.write(`${text}\r\n`),
      exit: (code) => {
        child.stdout.end();
        setImmediate(() => child.emit('close', code));
      },
    };
    child.kill = () => {
      run.killed = true;
      return true;
    };
    runs.push(run);
    setImmediate(() => void script(run));
    return child as unknown as ChildProcess;
  };
  return { spawn, runs };
}

const rejectsWith = (promise: Promise<unknown>, code: string): Promise<void> =>
  assert.rejects(promise, (err: unknown) => err instanceof ScanError && err.code === code);

test('the helper scripts can be passed as one -Command argument', () => {
  for (const script of Object.values(WIA_SCRIPTS)) {
    assert.equal(script.includes('"'), false);
    assert.equal(script.includes('`'), false);
    // Variable input only through the environment.
    assert.equal(/\$\{/.test(script), false);
  }
  assert.ok(WIA_SCRIPTS.scan.includes('$env:ANVECON_WIA_DEVICE'));
});

test('listWiaDevices parses the device list and never fails', async () => {
  const json = JSON.stringify([
    { id: DEVICE, name: 'Taray\\u0131c\\u0131', manufacturer: 'HP', description: '', port: 'AUTO', pnpId: 'x' },
    { id: 'bad\nid', name: 'dropped' },
    'junk',
  ]).replace(/\\\\u/g, '\\u');
  const ok = fakeSpawn((run) => {
    run.line('noise');
    run.line(`DEVICES ${json}`);
    run.exit(0);
  });
  assert.deepEqual(await listWiaDevices({ spawn: ok.spawn, platform: 'win32' }), [{ id: DEVICE, name: 'Tarayıcı', manufacturer: 'HP', port: 'AUTO', pnpId: 'x' }]);
  assert.equal(ok.runs[0]!.args.at(-1), WIA_SCRIPTS.list);
  assert.ok(ok.runs[0]!.args.includes('-NonInteractive'));

  // A single entry printed without the array, garbage, a failing or missing process.
  const single = fakeSpawn((run) => (run.line(`DEVICES {"id":"a\\\\1","name":"One"}`), run.exit(0)));
  assert.deepEqual(await listWiaDevices({ spawn: single.spawn, platform: 'win32' }), [{ id: 'a\\1', name: 'One' }]);
  const garbage = fakeSpawn((run) => (run.line('DEVICES {oops'), run.exit(1)));
  assert.deepEqual(await listWiaDevices({ spawn: garbage.spawn, platform: 'win32' }), []);
  assert.deepEqual(await listWiaDevices({ spawn: () => { throw new Error('ENOENT'); }, platform: 'win32' }), []);
  const silent = fakeSpawn(() => undefined);
  assert.deepEqual(await listWiaDevices({ spawn: silent.spawn, platform: 'win32', timeoutMs: 20 }), []);
  assert.equal(silent.runs[0]!.killed, true);
  // Other platforms: nothing is started.
  assert.deepEqual(await listWiaDevices({ spawn: () => { throw new Error('must not run'); }, platform: 'linux' }), []);
});

test('listWiaDevices rejects on abort and stops the helper', async () => {
  const controller = new AbortController();
  const hanging = fakeSpawn(() => controller.abort());
  await rejectsWith(listWiaDevices({ spawn: hanging.spawn, platform: 'win32', signal: controller.signal }), 'scan.cancelled');
  assert.equal(hanging.runs[0]!.killed, true);
});

test('getWiaCapabilities maps the description, caches success only', async () => {
  clearWiaCapabilitiesCache();
  let fail = true;
  const fake = fakeSpawn((run) => {
    if (fail) {
      run.line('ERROR -2145320939'); // 0x80210015: no device available
      run.exit(1);
    } else {
      run.line('DEVICE {"name":"Fake","documentHandling":3,"bedWidth":8500,"bedHeight":11693,"resolution":{"subType":2,"values":[100,300]},"dataType":{"subType":2,"values":[3,2]}}');
      run.exit(0);
    }
  });
  const opts = { spawn: fake.spawn, platform: 'win32' as const };
  await rejectsWith(getWiaCapabilities(DEVICE, opts), 'scan.unreachable');
  // The HRESULT is kept, as hex, for the detail shown next to the message.
  await assert.rejects(getWiaCapabilities(DEVICE, opts), (err: unknown) => err instanceof ScanError && err.message === 'scan.unreachable: WIA 0x80210015');
  fake.runs.length = 1;
  fail = false;
  const caps = await getWiaCapabilities(DEVICE, opts);
  assert.equal(fake.runs[1]!.env.ANVECON_WIA_DEVICE, DEVICE);
  assert.deepEqual(Object.keys(caps.sources), ['platen', 'adfSimplex']);
  assert.deepEqual(caps.sources.platen!.discreteResolutions, [{ x: 100, y: 100 }, { x: 300, y: 300 }]);
  assert.deepEqual(caps.sources.platen!.colorModes, ['RGB24', 'Grayscale8']);
  await getWiaCapabilities(DEVICE, opts);
  assert.equal(fake.runs.length, 2);
  clearWiaCapabilitiesCache();

  const missing = fakeSpawn((run) => (run.line('ERROR nodevice'), run.exit(2)));
  await rejectsWith(getWiaCapabilities(DEVICE, { spawn: missing.spawn, platform: 'win32' }), 'scan.unreachable');
  const junk = fakeSpawn((run) => (run.line('DEVICE nope'), run.exit(0)));
  await rejectsWith(getWiaCapabilities(DEVICE, { spawn: junk.spawn, platform: 'win32' }), 'scan.protocol');
  await rejectsWith(getWiaCapabilities(DEVICE, { platform: 'darwin' }), 'scan.unsupported');
  await rejectsWith(getWiaCapabilities('a\nb', { platform: 'win32' }), 'scan.unreachable');
  assert.deepEqual(await getWiaStatus(DEVICE, { platform: 'win32' }), { state: 'Idle', rawState: 'Idle', jobs: [] });
  await rejectsWith(getWiaStatus(DEVICE, { platform: 'linux' }), 'scan.unsupported');
});

const pageFile = (run: FakeRun, n: number): string => join(run.env.ANVECON_WIA_OUT!, `page-${String(n).padStart(4, '0')}.jpg`);

test('scanWia returns the pages in order and removes its temp folder', async () => {
  const fake = fakeSpawn((run) => {
    for (const n of [1, 2, 3]) {
      writeFileSync(pageFile(run, n), Uint8Array.from([...JPEG, n]));
      run.line(`PAGE ${n}`);
    }
    run.line('DONE');
    run.exit(0);
  });
  const seen: number[] = [];
  const result = await scanWia(DEVICE, { source: 'adf', duplex: true, colorMode: 'Grayscale8', resolution: 200, region: { pageSize: 'A4' } }, {
    spawn: fake.spawn,
    platform: 'win32',
    caps: CAPS,
    onPage: (p) => void seen.push(p.index),
  });
  assert.deepEqual(seen, [0, 1, 2]);
  assert.deepEqual(result.pages.map((p) => [p.index, p.bytes.at(-1), p.contentType, p.dpi]), [[0, 1, 'image/jpeg', 200], [1, 2, 'image/jpeg', 200], [2, 3, 'image/jpeg', 200]]);
  assert.equal(result.regionClamped, false);
  const run = fake.runs[0]!;
  assert.equal(run.args.at(-1), WIA_SCRIPTS.scan);
  assert.equal(run.env.ANVECON_WIA_DEVICE, DEVICE);
  assert.deepEqual(JSON.parse(run.env.ANVECON_WIA_PLAN!), { select: 5, feeder: true, duplex: true, intent: 2, dataType: 2, dpi: 200, region: { x: 0, y: 0, width: 1653, height: 2338 }, maxPages: 500 });
  assert.equal(existsSync(run.env.ANVECON_WIA_OUT!), false);
});

test('scanWia maps helper errors and cleans up', async () => {
  const cases: [string[], number, string][] = [
    [['ERROR -2145320957'], 1, 'scan.adfEmpty'],
    [['ERROR 2149646338'], 1, 'scan.adfJam'],
    [['ERROR -2145320938'], 1, 'scan.coverOpen'],
    [['ERROR resolution'], 3, 'scan.unsupported'],
    [['ERROR source'], 3, 'scan.unsupported'],
    [['ERROR nodevice'], 2, 'scan.unreachable'],
    [['ERROR what'], 1, 'scan.device'],
    [[], 1, 'scan.device'],
    [['DONE'], 0, 'scan.protocol'],
    [['PAGE 2', 'DONE'], 0, 'scan.protocol'],
    [['PAGE 1', 'DONE'], 0, 'scan.protocol'], // the page file is missing
  ];
  for (const [lines, exit, code] of cases) {
    const fake = fakeSpawn((run) => {
      for (const l of lines) run.line(l);
      run.exit(exit);
    });
    await rejectsWith(scanWia(DEVICE, { source: 'adf', colorMode: 'RGB24', resolution: 300 }, { spawn: fake.spawn, platform: 'win32', caps: CAPS }), code);
    assert.equal(existsSync(fake.runs[0]!.env.ANVECON_WIA_OUT!), false, lines.join());
  }
  // A page that is not a JPEG, and a page after which the job fails.
  const notJpeg = fakeSpawn((run) => {
    writeFileSync(pageFile(run, 1), 'BM....');
    run.line('PAGE 1');
    run.line('DONE');
    run.exit(0);
  });
  await rejectsWith(scanWia(DEVICE, { source: 'platen', colorMode: 'RGB24', resolution: 300 }, { spawn: notJpeg.spawn, platform: 'win32', caps: CAPS }), 'scan.protocol');
  const jam = fakeSpawn((run) => {
    writeFileSync(pageFile(run, 1), JPEG);
    run.line('PAGE 1');
    run.line('ERROR -2145320958');
    run.exit(1);
  });
  await rejectsWith(scanWia(DEVICE, { source: 'adf', colorMode: 'RGB24', resolution: 300 }, { spawn: jam.spawn, platform: 'win32', caps: CAPS }), 'scan.adfJam');
  // Unsupported settings never start the helper.
  const never = fakeSpawn(() => undefined);
  await rejectsWith(scanWia(DEVICE, { source: 'platen', colorMode: 'RGB24', resolution: 123 }, { spawn: never.spawn, platform: 'win32', caps: CAPS }), 'scan.unsupported');
  assert.equal(never.runs.length, 0);
  await rejectsWith(scanWia(DEVICE, { source: 'platen', colorMode: 'RGB24', resolution: 300 }, { platform: 'linux', caps: CAPS }), 'scan.unsupported');
});

test('scanWia: cancel kills the helper, silence times out', async () => {
  const controller = new AbortController();
  const fake = fakeSpawn((run) => {
    writeFileSync(pageFile(run, 1), JPEG);
    run.line('PAGE 1');
  });
  const scan = scanWia(DEVICE, { source: 'adf', colorMode: 'RGB24', resolution: 300 }, {
    spawn: fake.spawn,
    platform: 'win32',
    caps: CAPS,
    signal: controller.signal,
    onPage: () => controller.abort(),
  });
  await rejectsWith(scan, 'scan.cancelled');
  assert.equal(fake.runs[0]!.killed, true);
  assert.equal(existsSync(fake.runs[0]!.env.ANVECON_WIA_OUT!), false);

  const silent = fakeSpawn(() => undefined);
  await rejectsWith(scanWia(DEVICE, { source: 'platen', colorMode: 'RGB24', resolution: 300 }, { spawn: silent.spawn, platform: 'win32', caps: CAPS, timeoutMs: 20 }), 'scan.timeout');
  assert.equal(silent.runs[0]!.killed, true);
  assert.equal(existsSync(silent.runs[0]!.env.ANVECON_WIA_OUT!), false);

  const aborted = new AbortController();
  aborted.abort();
  await rejectsWith(scanWia(DEVICE, { source: 'platen', colorMode: 'RGB24', resolution: 300 }, { spawn: silent.spawn, platform: 'win32', caps: CAPS, signal: aborted.signal }), 'scan.cancelled');
});
