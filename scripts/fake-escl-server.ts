/**
 * Standalone fake eSCL scanner on 127.0.0.1 for manual checks of the scan
 * dialog (never a real device). Capabilities: test/fixtures/scan (glass,
 * feeder, duplex feeder).
 *
 *   node --import tsx scripts/fake-escl-server.ts [--port 18080] [--adf-pages 3]
 *        [--delay 1500] [--images <dir with .jpg files>] [--adf-empty] [--max-dpi 300]
 *
 * Device address for the app: http://127.0.0.1:<port>/eSCL
 * Glass jobs yield one page, feeder jobs --adf-pages pages (twice as many
 * duplex), each after --delay ms, so a scan can be cancelled midway.
 * Pages are the JPEGs from --images in turn (default: the 48x32 test JPEG).
 * A file `<name>@<dpi>.jpg` is the same frame at another resolution: a job
 * asking for that dpi (e.g. a 75 dpi preview) gets it instead of `<name>.jpg`.
 * --max-dpi drops the resolutions above it from the capabilities (to try
 * profiles that ask for more than the device offers).
 *
 * Runtime switches (no restart): GET /control?adfEmpty=1|0&delay=ms&adfPages=n&frame=<name>
 * With adfEmpty=1 the status reports ScannerAdfEmpty and feeder jobs get 409.
 * frame=<name> serves that frame for every page until frame= (empty) restores the rotation.
 */
import http from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PAGE_JPEG, fixture } from '../test/scan/fake-escl.ts';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const port = Number(arg('port') ?? 18080);
const state = {
  adfPages: Number(arg('adf-pages') ?? 3),
  delay: Number(arg('delay') ?? 1500),
  adfEmpty: process.argv.includes('--adf-empty'),
  /** Pinned frame name ('' = in turn). */
  frame: '',
};
const imageDir = arg('images');
interface Frame {
  name: string;
  bytes: Uint8Array;
  /** Same frame at other resolutions (dpi → JPEG). */
  variants: Map<number, Uint8Array>;
}
const frames: Frame[] = [];
if (imageDir) {
  const files = readdirSync(resolve(imageDir)).filter((f) => /\.jpe?g$/i.test(f)).sort();
  const read = (f: string): Uint8Array => new Uint8Array(readFileSync(join(resolve(imageDir), f)));
  for (const f of files) if (!f.includes('@')) frames.push({ name: f.replace(/\.jpe?g$/i, ''), bytes: read(f), variants: new Map() });
  for (const f of files) {
    const m = /^(.*)@(\d+)\.jpe?g$/i.exec(f);
    const frame = m ? frames.find((fr) => fr.name === m[1]) : undefined;
    if (m && frame) frame.variants.set(Number(m[2]), read(f));
  }
} else {
  frames.push({ name: 'sample', bytes: PAGE_JPEG, variants: new Map() });
}
if (!frames.length) throw new Error(`no .jpg files in ${imageDir}`);
let nextImage = 0;

const maxDpi = Number(arg('max-dpi') ?? 0);
const CAPS = maxDpi > 0
  ? fixture('capabilities-laser-mfp.xml').replace(
      /\s*<scan:DiscreteResolution><scan:XResolution>(\d+)<\/scan:XResolution>.*?<\/scan:DiscreteResolution>/g,
      (m: string, x: string) => (Number(x) > maxDpi ? '' : m),
    )
  : fixture('capabilities-laser-mfp.xml');
const status = (): string => `<?xml version="1.0" encoding="UTF-8"?>
<scan:ScannerStatus xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03" xmlns:pwg="http://www.pwg.org/schemas/2010/12/sm">
  <pwg:Version>2.63</pwg:Version>
  <pwg:State>Idle</pwg:State>
  <scan:AdfState>${state.adfEmpty ? 'ScannerAdfEmpty' : 'ScannerAdfLoaded'}</scan:AdfState>
</scan:ScannerStatus>
`;

interface Job {
  remaining: number;
  deleted: boolean;
  dpi: number;
}
const jobs = new Map<string, Job>();
let jobCounter = 0;

const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
    const body = Buffer.concat(chunks).toString('utf8');
    const reply = (code: number, headers: Record<string, string> = {}, data?: string | Uint8Array): void => {
      console.log(`${new Date().toISOString().slice(11, 23)} ${req.method} ${url.pathname}${url.search} -> ${code}`);
      res.writeHead(code, headers);
      res.end(data === undefined ? undefined : Buffer.from(data));
    };
    const path = url.pathname;

    if (path === '/control') {
      const q = url.searchParams;
      if (q.has('adfEmpty')) state.adfEmpty = q.get('adfEmpty') === '1';
      if (q.has('delay')) state.delay = Number(q.get('delay'));
      if (q.has('adfPages')) state.adfPages = Number(q.get('adfPages'));
      if (q.has('frame')) state.frame = q.get('frame') ?? '';
      return reply(200, { 'Content-Type': 'application/json' }, JSON.stringify(state));
    }
    if (req.method === 'GET' && path === '/eSCL/ScannerCapabilities') return reply(200, { 'Content-Type': 'text/xml' }, CAPS);
    if (req.method === 'GET' && path === '/eSCL/ScannerStatus') return reply(200, { 'Content-Type': 'text/xml' }, status());
    if (req.method === 'POST' && path === '/eSCL/ScanJobs') {
      const feeder = /<pwg:InputSource>Feeder<\/pwg:InputSource>/.test(body);
      const duplex = /<scan:Duplex>true<\/scan:Duplex>/.test(body);
      if (feeder && state.adfEmpty) return reply(409);
      const id = `job-${++jobCounter}`;
      const dpi = Number(/<scan:XResolution>(\d+)<\/scan:XResolution>/.exec(body)?.[1] ?? 0);
      const intent = /<scan:Intent>([^<]+)<\/scan:Intent>/.exec(body)?.[1] ?? '-';
      jobs.set(id, { remaining: feeder ? state.adfPages * (duplex ? 2 : 1) : 1, deleted: false, dpi });
      console.log(`  new ${id}: ${feeder ? (duplex ? 'feeder duplex' : 'feeder') : 'glass'}, ${jobs.get(id)!.remaining} page(s), ${dpi} dpi, intent ${intent}`);
      return reply(201, { Location: `/eSCL/ScanJobs/${id}` });
    }
    const m = /^\/eSCL\/ScanJobs\/([^/]+)(\/NextDocument)?$/.exec(path);
    const job = m ? jobs.get(m[1]!) : undefined;
    if (m && job && req.method === 'GET' && m[2]) {
      if (job.deleted || job.remaining <= 0) return reply(404);
      setTimeout(() => {
        if (job.deleted) return reply(404);
        job.remaining--;
        const frame = (state.frame && frames.find((f) => f.name === state.frame)) || frames[nextImage++ % frames.length]!;
        const variant = frame.variants.get(job.dpi);
        console.log(`  page: ${frame.name}${variant ? `@${job.dpi}` : ''}`);
        reply(200, { 'Content-Type': 'image/jpeg' }, variant ?? frame.bytes);
      }, state.delay);
      return;
    }
    if (m && job && req.method === 'DELETE' && !m[2]) {
      job.deleted = true;
      return reply(200);
    }
    return reply(404);
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`fake eSCL scanner: http://127.0.0.1:${port}/eSCL  (${frames.length} frame(s), delay ${state.delay} ms, feeder ${state.adfPages} page(s)${state.adfEmpty ? ', feeder EMPTY' : ''}${maxDpi > 0 ? `, max ${maxDpi} dpi` : ''})`);
});
