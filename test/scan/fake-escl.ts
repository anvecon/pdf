/**
 * Fake eSCL scanner on an ephemeral 127.0.0.1 port, for client tests.
 * Behaviour is scripted per test; every request is logged.
 */
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';

const HERE = dirname(fileURLToPath(import.meta.url));
export const SCAN_FIXTURES = join(HERE, '..', 'fixtures', 'scan');
export const fixture = (name: string): string => readFileSync(join(SCAN_FIXTURES, name), 'utf8');
export const PAGE_JPEG = new Uint8Array(readFileSync(join(HERE, '..', 'fixtures', 'sample-48x32.jpg')));

export interface LoggedRequest {
  method: string;
  path: string;
  body: string;
}

export interface FakeReply {
  status: number;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  /** Never answer (until the server closes). */
  hang?: boolean;
}

export type FakeHandler = (req: LoggedRequest, log: LoggedRequest[]) => FakeReply | undefined;

export interface FakeScannerOptions {
  /** Pages the job yields before 404. Default 1. */
  pages?: number;
  /** 503 replies before each page. Default 0. */
  warmups?: number;
  caps?: string;
  status?: string;
  /** Location header for the created job (default: relative /eSCL/ScanJobs/job-1). */
  location?: string;
  /** Overrides, consulted first; return undefined to fall through to the default scanner. */
  handler?: FakeHandler;
}

export interface FakeScanner {
  baseUrl: string;
  port: number;
  log: LoggedRequest[];
  close(): Promise<void>;
}

export const JOB_PATH = '/eSCL/ScanJobs/job-1';

export async function startFakeScanner(opts: FakeScannerOptions = {}): Promise<FakeScanner> {
  const log: LoggedRequest[] = [];
  const pages = opts.pages ?? 1;
  let served = 0;
  let warmupsLeft = opts.warmups ?? 0;

  const defaults = (r: LoggedRequest): FakeReply => {
    if (r.method === 'GET' && r.path === '/eSCL/ScannerCapabilities') {
      return { status: 200, headers: { 'Content-Type': 'text/xml' }, body: opts.caps ?? fixture('capabilities-laser-mfp.xml') };
    }
    if (r.method === 'GET' && r.path === '/eSCL/ScannerStatus') {
      return { status: 200, headers: { 'Content-Type': 'text/xml' }, body: opts.status ?? fixture('status-idle.xml') };
    }
    if (r.method === 'POST' && r.path === '/eSCL/ScanJobs') {
      return { status: 201, headers: { Location: opts.location ?? JOB_PATH } };
    }
    if (r.method === 'GET' && r.path === `${JOB_PATH}/NextDocument`) {
      if (served >= pages) return { status: 404 };
      if (warmupsLeft > 0) {
        warmupsLeft--;
        return { status: 503 };
      }
      served++;
      warmupsLeft = opts.warmups ?? 0;
      return { status: 200, headers: { 'Content-Type': 'image/jpeg' }, body: PAGE_JPEG };
    }
    if (r.method === 'DELETE' && r.path === JOB_PATH) return { status: 200 };
    return { status: 404 };
  };

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const entry: LoggedRequest = { method: req.method ?? '', path: (req.url ?? '').split('?')[0] ?? '', body: Buffer.concat(chunks).toString('utf8') };
      log.push(entry);
      const reply = opts.handler?.(entry, log) ?? defaults(entry);
      if (reply.hang) return;
      res.writeHead(reply.status, reply.headers);
      res.end(reply.body === undefined ? undefined : Buffer.from(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    baseUrl: `http://127.0.0.1:${port}/eSCL`,
    port,
    log,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** A 127.0.0.1 port with nothing listening (bound, then released). */
export async function closedPort(): Promise<number> {
  const s = http.createServer();
  await new Promise<void>((resolve) => s.listen(0, '127.0.0.1', resolve));
  const port = (s.address() as AddressInfo).port;
  await new Promise<void>((resolve) => s.close(() => resolve()));
  return port;
}
