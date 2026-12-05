/**
 * EsclClient against a fake eSCL server on 127.0.0.1 (no real device).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ScanError, type ScanErrorCode, type ScanSettings, imagesToPdf, parseXml } from '../../src/core/scan/index.ts';
import { EsclClient, type EsclClientOptions } from '../../src/main/scan/index.ts';
import { JOB_PATH, PAGE_JPEG, type FakeScanner, closedPort, fixture, startFakeScanner } from './fake-escl.ts';

const FAST: EsclClientOptions = { timeoutMs: 2_000, documentTimeoutMs: 2_000, warmupTimeoutMs: 2_000, jobRetryTimeoutMs: 150, retryDelayMs: 10, maxRetryDelayMs: 30 };
const PLATEN: ScanSettings = { source: 'platen', colorMode: 'RGB24', resolution: 300, region: { pageSize: 'A4' }, intent: 'Document' };
const ADF: ScanSettings = { source: 'adf', colorMode: 'Grayscale8', resolution: 200 };

async function withScanner(
  opts: Parameters<typeof startFakeScanner>[0],
  fn: (s: FakeScanner, c: EsclClient) => Promise<void>,
  clientOpts: EsclClientOptions = FAST,
): Promise<void> {
  const s = await startFakeScanner(opts);
  const c = new EsclClient(s.baseUrl, clientOpts);
  try {
    await fn(s, c);
  } finally {
    c.close();
    await s.close();
  }
}

const rejectsWith = (p: Promise<unknown>, code: ScanErrorCode) =>
  assert.rejects(p, (e: unknown) => {
    assert.ok(e instanceof ScanError, String(e));
    assert.equal(e.code, code, e.message);
    return true;
  });

const calls = (s: FakeScanner) => s.log.map((r) => `${r.method} ${r.path}`);

test('client: capabilities and status', async () => {
  await withScanner({}, async (_s, c) => {
    const caps = await c.getCapabilities();
    assert.equal(caps.sources.platen?.maxHeight, 3508);
    const st = await c.getStatus();
    assert.equal(st.state, 'Idle');
  });
});

test('client: single platen page; Location on another host keeps the base host', async () => {
  await withScanner({ location: `http://scanner.example.invalid:8080${JOB_PATH}` }, async (s, c) => {
    const pages: number[] = [];
    const res = await c.scan(PLATEN, { onPage: (p) => void pages.push(p.index) });
    assert.equal(res.pages.length, 1);
    assert.deepEqual(pages, [0]);
    assert.deepEqual(res.pages[0]?.bytes, PAGE_JPEG);
    assert.equal(res.pages[0]?.contentType, 'image/jpeg');
    assert.equal(res.pages[0]?.dpi, 300);
    assert.equal(res.jobUri, `http://127.0.0.1:${s.port}${JOB_PATH}`);
    assert.deepEqual(calls(s), [
      'GET /eSCL/ScannerCapabilities',
      'POST /eSCL/ScanJobs',
      `GET ${JOB_PATH}/NextDocument`,
      `GET ${JOB_PATH}/NextDocument`,
    ]);
    const post = parseXml(s.log[1]!.body);
    assert.equal(post.name, 'ScanSettings');
    assert.equal(post.children.find((e) => e.name === 'InputSource')?.text, 'Platen');
  });
});

test('client: resolveJobUri handles relative and absolute locations', async () => {
  await withScanner({}, async (s, c) => {
    const base = `http://127.0.0.1:${s.port}`;
    assert.equal(c.resolveJobUri('/eSCL/ScanJobs/a'), `${base}/eSCL/ScanJobs/a`);
    assert.equal(c.resolveJobUri('b/'), `${base}/eSCL/b`);
    assert.equal(c.resolveJobUri(`${base}/eSCL/ScanJobs/c`), `${base}/eSCL/ScanJobs/c`);
    assert.equal(c.resolveJobUri('https://10.0.0.99/eSCL/ScanJobs/d'), `${base}/eSCL/ScanJobs/d`);
  });
});

test('client: multi-page ADF duplex until 404', async () => {
  await withScanner({ pages: 3 }, async (s, c) => {
    const res = await c.scan({ ...ADF, duplex: true });
    assert.equal(res.pages.length, 3);
    assert.deepEqual(res.pages.map((p) => p.index), [0, 1, 2]);
    const pdf = await imagesToPdf(res.pages.map((p) => ({ jpeg: p.bytes, dpi: p.dpi })));
    assert.equal(new TextDecoder().decode(pdf.subarray(0, 5)), '%PDF-');
    assert.ok(s.log[1]!.body.includes('<scan:Duplex>true</scan:Duplex>'));
    assert.equal(s.log.filter((r) => r.path.endsWith('/NextDocument')).length, 4);
    assert.ok(!s.log.some((r) => r.method === 'DELETE'));
  });
});

test('client: 503 warm-up is retried, then pages arrive', async () => {
  await withScanner({ pages: 2, warmups: 3 }, async (s, c) => {
    const res = await c.scan(ADF);
    assert.equal(res.pages.length, 2);
    assert.equal(s.log.filter((r) => r.path.endsWith('/NextDocument')).length, 2 * 4 + 1);
  });
});

test('client: endless 503 is bounded → scan.timeout and the job is deleted', async () => {
  await withScanner({ handler: (r) => (r.path.endsWith('/NextDocument') ? { status: 503 } : undefined) }, async (s, c) => {
    await rejectsWith(c.scan(PLATEN), 'scan.timeout');
    assert.equal(s.log.at(-1)?.method, 'DELETE');
  }, { ...FAST, warmupTimeoutMs: 200 });
});

test('client: ADF empty: 409 on job create + status ScannerAdfEmpty → scan.adfEmpty', async () => {
  await withScanner(
    { status: fixture('status-adf-empty.xml'), handler: (r) => (r.method === 'POST' ? { status: 409 } : undefined) },
    async (s, c) => {
      await rejectsWith(c.scan(ADF), 'scan.adfEmpty');
      assert.deepEqual(calls(s), ['GET /eSCL/ScannerCapabilities', 'POST /eSCL/ScanJobs', 'GET /eSCL/ScannerStatus']);
    },
  );
});

test('client: ADF job ending without pages → scan.adfEmpty', async () => {
  await withScanner({ pages: 0 }, async (_s, c) => {
    await rejectsWith(c.scan(ADF), 'scan.adfEmpty');
  });
});

test('client: 409 on NextDocument with jam status → scan.adfJam', async () => {
  await withScanner(
    { status: fixture('status-adf-jam.xml'), pages: 3, handler: (r, log) => (r.path.endsWith('/NextDocument') && log.filter((x) => x.path.endsWith('/NextDocument')).length === 2 ? { status: 409 } : undefined) },
    async (s, c) => {
      const got: number[] = [];
      await rejectsWith(c.scan(ADF, { onPage: (p) => void got.push(p.index) }), 'scan.adfJam');
      assert.deepEqual(got, [0]);
      assert.equal(s.log.at(-1)?.method, 'DELETE');
    },
  );
});

test('client: busy scanner (503 on job create, status Processing) → scan.busy', async () => {
  await withScanner(
    { status: fixture('status-adf-jam.xml').replace('ScannerAdfJam', 'ScannerAdfLoaded'), handler: (r) => (r.method === 'POST' ? { status: 503 } : undefined) },
    async (_s, c) => {
      await rejectsWith(c.scan(PLATEN), 'scan.busy');
    },
  );
});

test('client: 503 on job create right after a previous job is retried, then the scan runs', async () => {
  await withScanner(
    { handler: (r, log) => (r.method === 'POST' && log.filter((x) => x.method === 'POST').length <= 2 ? { status: 503 } : undefined) },
    async (s, c) => {
      const res = await c.scan(PLATEN);
      assert.equal(res.pages.length, 1);
      assert.equal(s.log.filter((r) => r.method === 'POST').length, 3);
    },
  );
});

test('client: 409 on job create from an idle device → scan.unsupported', async () => {
  await withScanner({ handler: (r) => (r.method === 'POST' ? { status: 409 } : undefined) }, async (_s, c) => {
    await rejectsWith(c.scan(PLATEN), 'scan.unsupported');
  });
});

test('client: cancel mid-job deletes the job and rejects with scan.cancelled', async () => {
  await withScanner(
    { pages: 5, handler: (r, log) => (r.path.endsWith('/NextDocument') && log.filter((x) => x.path.endsWith('/NextDocument')).length >= 2 ? { status: 200, hang: true } : undefined) },
    async (s, c) => {
      const ac = new AbortController();
      const got: number[] = [];
      const t0 = Date.now();
      await rejectsWith(
        c.scan(ADF, {
          signal: ac.signal,
          onPage: (p) => {
            got.push(p.index);
            setTimeout(() => ac.abort(), 50); // abort while the second page request hangs
          },
        }),
        'scan.cancelled',
      );
      assert.ok(Date.now() - t0 < 1_500, 'cancel must not wait for the request timeout');
      assert.deepEqual(got, [0]);
      assert.deepEqual(calls(s).at(-1), `DELETE ${JOB_PATH}`);
    },
  );
});

test('client: already aborted signal → scan.cancelled without contacting the device', async () => {
  await withScanner({}, async (s, c) => {
    const ac = new AbortController();
    ac.abort();
    await rejectsWith(c.scan(PLATEN, { signal: ac.signal }), 'scan.cancelled');
    assert.equal(s.log.length, 0);
  });
});

test('client: unsupported settings are rejected before any job is created', async () => {
  await withScanner({}, async (s, c) => {
    await rejectsWith(c.scan({ ...PLATEN, resolution: 333 }), 'scan.unsupported');
    assert.ok(!s.log.some((r) => r.method === 'POST'));
  });
});

test('client: unreachable host → scan.unreachable', async () => {
  const port = await closedPort();
  const c = new EsclClient(`http://127.0.0.1:${port}/eSCL`, FAST);
  try {
    await rejectsWith(c.getCapabilities(), 'scan.unreachable');
    await rejectsWith(c.scan(PLATEN), 'scan.unreachable');
  } finally {
    c.close();
  }
});

test('client: hanging device → scan.timeout', async () => {
  await withScanner({ handler: () => ({ status: 200, hang: true }) }, async (_s, c) => {
    await rejectsWith(c.getStatus(), 'scan.timeout');
  }, { ...FAST, timeoutMs: 150 });
});

test('client: malformed capabilities → scan.protocol; non-http base URL rejected', async () => {
  await withScanner({ caps: '<scan:ScannerCapabilities><oops></scan:ScannerCapabilities>' }, async (_s, c) => {
    await rejectsWith(c.getCapabilities(), 'scan.protocol');
  });
  assert.throws(() => new EsclClient('ftp://example.invalid/eSCL'), TypeError);
});
