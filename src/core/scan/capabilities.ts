/**
 * Parsers for eSCL ScannerCapabilities and ScannerStatus documents.
 */
import { ScanError, type ScanErrorCode } from './errors';
import type {
  AdfInfo,
  DiscreteResolution,
  InputSourceCaps,
  InputSourceKey,
  ResolutionAxisRange,
  ResolutionRange,
  ScanJobInfo,
  ScannerCapabilities,
  ScannerState,
  ScannerStatus,
} from './types';
import { type XmlElement, child, childInt, childText, childrenNamed, descendants, parseXml, path } from './xml';

function parseRoot(xml: string, expected: string): XmlElement {
  let root: XmlElement;
  try {
    root = parseXml(xml);
  } catch (e) {
    throw new ScanError('scan.protocol', e instanceof Error ? e.message : String(e), { cause: e });
  }
  if (root.name !== expected) throw new ScanError('scan.protocol', `expected <${expected}>, got <${root.qname}>`);
  return root;
}

function uniq<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function texts(el: XmlElement | undefined, name: string): string[] {
  return el ? descendants(el, name).map((e) => e.text).filter((t) => t !== '') : [];
}

function axisRange(el: XmlElement | undefined): ResolutionAxisRange | undefined {
  const min = childInt(el, 'Min');
  const max = childInt(el, 'Max');
  if (min === undefined || max === undefined || min <= 0 || max < min) return undefined;
  const step = childInt(el, 'Step');
  const normal = childInt(el, 'Normal');
  return { min, max, step: step && step > 0 ? step : 1, ...(normal === undefined ? {} : { normal }) };
}

function parseSourceCaps(caps: XmlElement): InputSourceCaps {
  const profiles = descendants(caps, 'SettingProfile');
  // Some devices put the profile content directly under the caps element.
  const scopes = profiles.length ? profiles : [caps];

  const discrete: DiscreteResolution[] = [];
  const ranges: ResolutionRange[] = [];
  for (const scope of scopes) {
    for (const d of descendants(scope, 'DiscreteResolution')) {
      const x = childInt(d, 'XResolution');
      const y = childInt(d, 'YResolution') ?? x;
      if (x && y && !discrete.some((r) => r.x === x && r.y === y)) discrete.push({ x, y });
    }
    for (const r of descendants(scope, 'ResolutionRange')) {
      const x = axisRange(child(r, 'XResolutionRange'));
      const y = axisRange(child(r, 'YResolutionRange')) ?? x;
      if (x && y) ranges.push({ x, y });
    }
  }
  discrete.sort((a, b) => a.x - b.x || a.y - b.y);

  const merged = (name: string): string[] => uniq(scopes.flatMap((s) => texts(s, name)));
  const formats = uniq([...merged('DocumentFormat'), ...merged('DocumentFormatExt')]);
  const maxOx = childInt(caps, 'MaxOpticalXResolution');
  const maxOy = childInt(caps, 'MaxOpticalYResolution');
  const maxRegions = childInt(caps, 'MaxScanRegions');

  return {
    minWidth: childInt(caps, 'MinWidth') ?? 1,
    maxWidth: childInt(caps, 'MaxWidth') ?? 0,
    minHeight: childInt(caps, 'MinHeight') ?? 1,
    maxHeight: childInt(caps, 'MaxHeight') ?? 0,
    ...(maxRegions === undefined ? {} : { maxScanRegions: maxRegions }),
    colorModes: merged('ColorMode'),
    contentTypes: merged('ContentType'),
    documentFormats: formats,
    colorSpaces: merged('ColorSpace'),
    discreteResolutions: discrete,
    resolutionRanges: ranges,
    intents: uniq(texts(child(caps, 'SupportedIntents'), 'Intent')),
    ...(maxOx === undefined ? {} : { maxOpticalXResolution: maxOx }),
    ...(maxOy === undefined ? {} : { maxOpticalYResolution: maxOy }),
  };
}

/** Parses a ScannerCapabilities document. Throws ScanError('scan.protocol') on malformed XML. */
export function parseCapabilities(xml: string): ScannerCapabilities {
  const root = parseRoot(xml, 'ScannerCapabilities');
  const sources: Partial<Record<InputSourceKey, InputSourceCaps>> = {};

  const platen = path(root, 'Platen', 'PlatenInputCaps');
  if (platen) sources.platen = parseSourceCaps(platen);

  const adfEl = child(root, 'Adf');
  let adf: AdfInfo | undefined;
  if (adfEl) {
    const simplex = child(adfEl, 'AdfSimplexInputCaps');
    const duplex = child(adfEl, 'AdfDuplexInputCaps');
    if (simplex) sources.adfSimplex = parseSourceCaps(simplex);
    const options = uniq(texts(child(adfEl, 'AdfOptions'), 'AdfOption'));
    if (duplex) sources.adfDuplex = parseSourceCaps(duplex);
    else if (options.includes('Duplex') && simplex) sources.adfDuplex = parseSourceCaps(simplex);
    const capacity = childInt(adfEl, 'FeederCapacity');
    adf = { options, duplex: sources.adfDuplex !== undefined, ...(capacity === undefined ? {} : { feederCapacity: capacity }) };
  }

  const opt = (key: string, name: string): Record<string, string> => {
    const v = childText(root, name);
    return v === undefined ? {} : { [key]: v };
  };
  return {
    version: childText(root, 'Version') ?? '2.0',
    makeAndModel: childText(root, 'MakeAndModel') ?? '',
    ...opt('serialNumber', 'SerialNumber'),
    ...opt('uuid', 'UUID'),
    ...opt('adminUri', 'AdminURI'),
    ...opt('iconUri', 'IconURI'),
    sources,
    ...(adf ? { adf } : {}),
  };
}

const STATES: readonly ScannerState[] = ['Idle', 'Processing', 'Testing', 'Stopped', 'Down'];

/** Parses a ScannerStatus document. Throws ScanError('scan.protocol') on malformed XML. */
export function parseStatus(xml: string): ScannerStatus {
  const root = parseRoot(xml, 'ScannerStatus');
  const rawState = childText(root, 'State') ?? '';
  const state = (STATES as readonly string[]).includes(rawState) ? (rawState as ScannerState) : 'Unknown';
  const jobs: ScanJobInfo[] = childrenNamed(child(root, 'Jobs'), 'JobInfo').map((j) => {
    const jobUuid = childText(j, 'JobUuid');
    const age = childInt(j, 'Age');
    const done = childInt(j, 'ImagesCompleted');
    const left = childInt(j, 'ImagesToTransfer');
    const jobState = childText(j, 'JobState');
    return {
      jobUri: childText(j, 'JobUri') ?? '',
      ...(jobUuid === undefined ? {} : { jobUuid }),
      ...(age === undefined ? {} : { age }),
      ...(done === undefined ? {} : { imagesCompleted: done }),
      ...(left === undefined ? {} : { imagesToTransfer: left }),
      ...(jobState === undefined ? {} : { jobState }),
      jobStateReasons: texts(child(j, 'JobStateReasons'), 'JobStateReason'),
    };
  });
  const version = childText(root, 'Version');
  const adfState = childText(root, 'AdfState');
  return {
    ...(version === undefined ? {} : { version }),
    state,
    rawState,
    ...(adfState === undefined ? {} : { adfState }),
    jobs,
  };
}

/**
 * Error code implied by a status, or null if the status shows no problem.
 * ADF states are considered only when `feeder` is true (the ADF state of an
 * idle feeder is irrelevant to a platen scan).
 */
export function statusErrorCode(status: ScannerStatus, feeder: boolean): ScanErrorCode | null {
  const adf = status.adfState ?? '';
  if (feeder) {
    if (adf === 'ScannerAdfEmpty') return 'scan.adfEmpty';
    if (/Jam|Mispick|Multipick|PageTooShort|PageTooLong|InputTrayFailed|Overloaded/i.test(adf)) return 'scan.adfJam';
    if (/HatchOpen/i.test(adf)) return 'scan.coverOpen';
  }
  if (status.state === 'Down' || status.state === 'Stopped') return 'scan.device';
  if (status.state === 'Processing' || status.state === 'Testing') return 'scan.busy';
  return null;
}

/** Status of a job by URI (matched on the path, so host differences do not matter). */
export function findJob(status: ScannerStatus, jobUri: string): ScanJobInfo | undefined {
  const tail = (u: string): string => u.replace(/^[a-z]+:\/\/[^/]+/i, '').replace(/\/+$/, '');
  const want = tail(jobUri);
  return status.jobs.find((j) => tail(j.jobUri) === want || (j.jobUuid !== undefined && want.endsWith(`/${j.jobUuid}`)));
}
