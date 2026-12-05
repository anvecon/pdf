/**
 * Manual smoke test against an eSCL scanner.
 *
 *   node --import tsx scripts/scan-smoke.ts <baseUrl> [--scan] [--source platen|adf|adf-duplex]
 *        [--dpi N] [--color rgb|gray|bw] [--insecure]
 *   node --import tsx scripts/scan-smoke.ts --discover [--timeout MS] [--verbose] [--caps]
 *
 * --discover lists eSCL scanners found over mDNS (no base URL needed);
 * --caps also fetches ScannerCapabilities (GET only) from each found URL;
 * --verbose prints socket/packet diagnostics (local and device addresses).
 *
 * <baseUrl> is the device's eSCL root, e.g. http://<host>:<port>/eSCL.
 * Without --scan it only reads capabilities and status. With --scan it runs a
 * scan and writes page-NNN.jpg plus scan.pdf into test/.out/scan-smoke/
 * (git-ignored). --insecure accepts a self-signed https certificate for this
 * run's requests only. Ctrl+C cancels a running scan (the job is deleted).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type ColorMode, ScanError, type ScanSettings, imagesToPdf, supportedResolutions } from '../src/core/scan/index.ts';
import { EsclClient, discoverScanners } from '../src/main/scan/index.ts';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', '.out', 'scan-smoke');

function usage(msg?: string): never {
  if (msg) console.error(msg);
  console.error('usage: node --import tsx scripts/scan-smoke.ts <baseUrl> [--scan] [--source platen|adf|adf-duplex] [--dpi N] [--color rgb|gray|bw] [--insecure]');
  console.error('       node --import tsx scripts/scan-smoke.ts --discover [--timeout MS] [--verbose] [--caps]');
  process.exit(2);
}

function parseArgs(argv: string[]) {
  const args = { baseUrl: '', scan: false, source: 'platen', dpi: 300, color: 'rgb', insecure: false, discover: false, timeout: 2500, verbose: false, caps: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    const value = (): string => argv[++i] ?? usage(`missing value for ${a}`);
    if (a === '--scan') args.scan = true;
    else if (a === '--insecure') args.insecure = true;
    else if (a === '--discover') args.discover = true;
    else if (a === '--verbose') args.verbose = true;
    else if (a === '--caps') args.caps = true;
    else if (a === '--timeout') args.timeout = Number(value());
    else if (a === '--source') args.source = value();
    else if (a === '--dpi') args.dpi = Number(value());
    else if (a === '--color') args.color = value();
    else if (a === '--help' || a === '-h') usage();
    else if (a.startsWith('--')) usage(`unknown option ${a}`);
    else if (!args.baseUrl) args.baseUrl = a;
    else usage(`unexpected argument ${a}`);
  }
  if (args.discover) {
    if (args.baseUrl || args.scan) usage('--discover takes no base URL and no --scan');
    if (!Number.isFinite(args.timeout) || args.timeout <= 0) usage('bad --timeout');
    return args;
  }
  if (!args.baseUrl) usage();
  if (!['platen', 'adf', 'adf-duplex'].includes(args.source)) usage(`bad --source ${args.source}`);
  if (!['rgb', 'gray', 'bw'].includes(args.color)) usage(`bad --color ${args.color}`);
  if (!Number.isInteger(args.dpi) || args.dpi <= 0) usage('bad --dpi');
  return args;
}

const COLOR: Record<string, ColorMode> = { rgb: 'RGB24', gray: 'Grayscale8', bw: 'BlackAndWhite1' };

async function discover(args: ReturnType<typeof parseArgs>): Promise<void> {
  const ac = new AbortController();
  process.once('SIGINT', () => ac.abort());
  const t0 = Date.now();
  const found = await discoverScanners({
    timeoutMs: args.timeout,
    signal: ac.signal,
    ...(args.verbose ? { debug: (m: string) => console.log(`  [${String(Date.now() - t0).padStart(4)} ms] ${m}`) } : {}),
  });
  console.log(`Found ${found.length} scanner(s) in ${Date.now() - t0} ms`);
  for (const s of found) {
    console.log(`
${s.model ?? '(no model)'}`);
    console.log(`  name:      ${s.name}`);
    console.log(`  url:       ${s.url}`);
    if (s.secureUrl) console.log(`  secureUrl: ${s.secureUrl}`);
    if (s.note) console.log(`  note:      ${s.note}`);
    if (!args.caps) continue;
    const client = new EsclClient(s.url, { timeoutMs: 10_000 });
    const c0 = Date.now();
    try {
      const caps = await client.getCapabilities();
      console.log(`  caps:      OK in ${Date.now() - c0} ms: ${caps.makeAndModel} (eSCL ${caps.version}), sources: ${Object.keys(caps.sources).join(', ')}`);
    } catch (e) {
      console.log(`  caps:      FAILED in ${Date.now() - c0} ms: ${e instanceof ScanError ? e.code : String(e)}`);
    } finally {
      client.close();
    }
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.discover) return discover(args);
  const client = new EsclClient(args.baseUrl, { allowSelfSigned: args.insecure });
  try {
    const caps = await client.getCapabilities();
    console.log(`Device:  ${caps.makeAndModel}  (eSCL ${caps.version})`);
    if (caps.serialNumber) console.log(`Serial:  ${caps.serialNumber}`);
    if (caps.adf) console.log(`ADF:     options=[${caps.adf.options.join(', ')}] capacity=${caps.adf.feederCapacity ?? '?'} duplex=${caps.adf.duplex}`);
    for (const [key, s] of Object.entries(caps.sources)) {
      if (!s) continue;
      const mm = (u: number): string => ((u / 300) * 25.4).toFixed(1);
      console.log(`\n[${key}]`);
      console.log(`  area:        ${s.minWidth}x${s.minHeight} .. ${s.maxWidth}x${s.maxHeight} (1/300 in; max ${mm(s.maxWidth)} x ${mm(s.maxHeight)} mm)`);
      console.log(`  colorModes:  ${s.colorModes.join(', ')}`);
      console.log(`  resolutions: ${supportedResolutions(s).join(', ')}`);
      if (s.resolutionRanges.length) console.log(`  ranges:      ${s.resolutionRanges.map((r) => `${r.x.min}-${r.x.max}/${r.x.step}`).join(', ')}`);
      console.log(`  formats:     ${s.documentFormats.join(', ')}`);
      console.log(`  intents:     ${s.intents.join(', ')}`);
      if (s.contentTypes.length) console.log(`  contentTypes: ${s.contentTypes.join(', ')}`);
    }
    const status = await client.getStatus();
    console.log(`\nStatus:  ${status.rawState}${status.adfState ? `, ${status.adfState}` : ''}, ${status.jobs.length} job(s) listed`);

    if (!args.scan) return;

    const settings: ScanSettings = {
      source: args.source === 'platen' ? 'platen' : 'adf',
      duplex: args.source === 'adf-duplex',
      colorMode: COLOR[args.color] as ColorMode,
      resolution: args.dpi,
      documentFormat: 'image/jpeg',
    };
    const ac = new AbortController();
    process.once('SIGINT', () => {
      console.log('\nCancelling...');
      ac.abort();
    });
    mkdirSync(OUT, { recursive: true });
    console.log(`\nScanning: ${JSON.stringify(settings)}`);
    const t0 = Date.now();
    const result = await client.scan(settings, {
      caps,
      signal: ac.signal,
      onPage: (p) => {
        const file = join(OUT, `page-${String(p.index + 1).padStart(3, '0')}.jpg`);
        writeFileSync(file, p.bytes);
        console.log(`  page ${p.index + 1}: ${p.bytes.length} bytes, ${p.contentType} -> ${file}`);
      },
    });
    console.log(`Job ${result.jobUri}: ${result.pages.length} page(s) in ${((Date.now() - t0) / 1000).toFixed(1)} s${result.resolved.regionClamped ? ' (region clamped)' : ''}`);
    const jpegs = result.pages.filter((p) => p.contentType === 'image/jpeg');
    if (jpegs.length) {
      const pdf = await imagesToPdf(jpegs.map((p) => ({ jpeg: p.bytes, dpi: p.dpi })));
      const file = join(OUT, 'scan.pdf');
      writeFileSync(file, pdf);
      console.log(`PDF: ${file} (${pdf.length} bytes)`);
    }
  } finally {
    client.close();
  }
}

main().catch((e: unknown) => {
  if (e instanceof ScanError) console.error(`FAILED: ${e.code} (${e.message})`);
  else console.error(e);
  process.exit(1);
});
