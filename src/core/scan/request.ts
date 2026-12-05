/**
 * Validation of user scan settings against device capabilities, and the eSCL
 * ScanSettings request document.
 */
import type { ScanErrorCode } from './errors';
import {
  ESCL_UNITS_PER_INCH,
  type InputSourceCaps,
  type InputSourceKey,
  PAGE_SIZES_MM,
  type ResolvedScanSettings,
  type ScanRegion,
  type ScanSettings,
  type ScannerCapabilities,
} from './types';
import { escapeXml } from './xml';

export const ESCL_SCAN_NS = 'http://schemas.hp.com/imaging/escl/2011/05/03';
export const PWG_NS = 'http://www.pwg.org/schemas/2010/12/sm';

export type BuildScanRequestResult =
  | { ok: true; xml: string; resolved: ResolvedScanSettings }
  | { ok: false; code: ScanErrorCode; detail: string };

/** Millimetres to eSCL units (1/300 inch), rounded. */
export function mmToEscl(mm: number): number {
  return Math.round((mm / 25.4) * ESCL_UNITS_PER_INCH);
}

/** eSCL units (1/300 inch) to millimetres. */
export function esclToMm(units: number): number {
  return (units / ESCL_UNITS_PER_INCH) * 25.4;
}

/** Capability key for the given settings' source + duplex. */
export function sourceKeyOf(settings: Pick<ScanSettings, 'source' | 'duplex'>): InputSourceKey {
  if (settings.source === 'platen') return 'platen';
  return settings.duplex ? 'adfDuplex' : 'adfSimplex';
}

function resolutionSupported(caps: InputSourceCaps, dpi: number): boolean {
  if (!caps.discreteResolutions.length && !caps.resolutionRanges.length) return true;
  if (caps.discreteResolutions.some((r) => r.x === dpi && r.y === dpi)) return true;
  const inAxis = (a: { min: number; max: number; step: number }): boolean =>
    dpi >= a.min && dpi <= a.max && (dpi - a.min) % a.step === 0;
  return caps.resolutionRanges.some((r) => inAxis(r.x) && inAxis(r.y));
}

const COMMON_DPI = [75, 100, 150, 200, 240, 300, 400, 600, 1200, 2400];

/**
 * Resolutions (dpi, equal X/Y) to offer for a source: the discrete list plus,
 * for ranges, common values inside the range (and the range's min/normal/max).
 */
export function supportedResolutions(caps: InputSourceCaps): number[] {
  const out = new Set<number>();
  for (const r of caps.discreteResolutions) if (r.x === r.y) out.add(r.x);
  for (const r of caps.resolutionRanges) {
    const candidates = [...COMMON_DPI, r.x.min, r.x.max, ...(r.x.normal === undefined ? [] : [r.x.normal])];
    for (const d of candidates) if (resolutionSupported({ ...caps, discreteResolutions: [], resolutionRanges: [r] }, d)) out.add(d);
  }
  return [...out].sort((a, b) => a - b);
}

function regionToEscl(region: ScanRegion | undefined, caps: InputSourceCaps): { x: number; y: number; width: number; height: number } {
  if (!region) return { x: 0, y: 0, width: caps.maxWidth, height: caps.maxHeight };
  if ('pageSize' in region) {
    const s = PAGE_SIZES_MM[region.pageSize];
    return { x: 0, y: 0, width: mmToEscl(s.width), height: mmToEscl(s.height) };
  }
  const conv = region.unit === 'mm' ? mmToEscl : Math.round;
  return { x: conv(region.x ?? 0), y: conv(region.y ?? 0), width: conv(region.width), height: conv(region.height) };
}

const fail = (code: ScanErrorCode, detail: string): BuildScanRequestResult => ({ ok: false, code, detail });

/**
 * Validates `settings` against `caps` and resolves them to eSCL values.
 * Unsupported source / color mode / resolution / format / intent → error
 * `scan.unsupported`; a region larger than the source is clamped
 * (`regionClamped`), a region with no usable area is an error.
 */
export function resolveScanSettings(
  settings: ScanSettings,
  caps: ScannerCapabilities,
): { ok: true; resolved: ResolvedScanSettings } | { ok: false; code: ScanErrorCode; detail: string } {
  if (settings.source === 'platen' && settings.duplex) return { ok: false, code: 'scan.unsupported', detail: 'duplex requires the feeder' };
  const sourceKey = sourceKeyOf(settings);
  const src = caps.sources[sourceKey];
  if (!src) return { ok: false, code: 'scan.unsupported', detail: `source ${sourceKey} not available` };

  if (src.colorModes.length && !src.colorModes.includes(settings.colorMode)) {
    return { ok: false, code: 'scan.unsupported', detail: `color mode ${settings.colorMode} not supported by ${sourceKey}` };
  }
  const dpi = settings.resolution;
  if (!Number.isInteger(dpi) || dpi <= 0 || !resolutionSupported(src, dpi)) {
    return { ok: false, code: 'scan.unsupported', detail: `resolution ${dpi} not supported by ${sourceKey}` };
  }

  let documentFormat = settings.documentFormat;
  if (documentFormat === undefined) {
    documentFormat = src.documentFormats.includes('image/jpeg') || !src.documentFormats.length ? 'image/jpeg' : (src.documentFormats[0] as string);
  } else if (src.documentFormats.length && !src.documentFormats.includes(documentFormat)) {
    return { ok: false, code: 'scan.unsupported', detail: `document format ${documentFormat} not supported by ${sourceKey}` };
  }
  if (settings.intent !== undefined && src.intents.length && !src.intents.includes(settings.intent)) {
    return { ok: false, code: 'scan.unsupported', detail: `intent ${settings.intent} not supported by ${sourceKey}` };
  }
  if (settings.contentType !== undefined && src.contentTypes.length && !src.contentTypes.includes(settings.contentType)) {
    return { ok: false, code: 'scan.unsupported', detail: `content type ${settings.contentType} not supported by ${sourceKey}` };
  }

  const want = regionToEscl(settings.region, src);
  if (![want.x, want.y, want.width, want.height].every(Number.isFinite) || want.width <= 0 || want.height <= 0) {
    return { ok: false, code: 'scan.unsupported', detail: 'scan region must have a positive size' };
  }
  const maxW = src.maxWidth > 0 ? src.maxWidth : want.x + want.width;
  const maxH = src.maxHeight > 0 ? src.maxHeight : want.y + want.height;
  const x = Math.min(Math.max(0, want.x), maxW);
  const y = Math.min(Math.max(0, want.y), maxH);
  const width = Math.min(want.width, maxW - x);
  const height = Math.min(want.height, maxH - y);
  if (width < src.minWidth || height < src.minHeight || width <= 0 || height <= 0) {
    return { ok: false, code: 'scan.unsupported', detail: `scan region ${width}x${height} below the source minimum` };
  }
  const regionClamped = x !== want.x || y !== want.y || width !== want.width || height !== want.height;

  return {
    ok: true,
    resolved: {
      sourceKey,
      inputSource: settings.source === 'platen' ? 'Platen' : 'Feeder',
      duplex: sourceKey === 'adfDuplex',
      colorMode: settings.colorMode,
      xResolution: dpi,
      yResolution: dpi,
      region: { x, y, width, height },
      regionClamped,
      ...(settings.intent === undefined ? {} : { intent: settings.intent }),
      ...(settings.contentType === undefined ? {} : { contentType: settings.contentType }),
      documentFormat,
      version: caps.version || '2.0',
    },
  };
}

/** eSCL ScanSettings XML for already resolved settings. */
export function scanSettingsXml(r: ResolvedScanSettings): string {
  const e = (tag: string, value: string | number): string => `  <${tag}>${escapeXml(String(value))}</${tag}>`;
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<scan:ScanSettings xmlns:scan="${ESCL_SCAN_NS}" xmlns:pwg="${PWG_NS}">`,
    e('pwg:Version', r.version),
    ...(r.intent === undefined ? [] : [e('scan:Intent', r.intent)]),
    '  <pwg:ScanRegions>',
    '    <pwg:ScanRegion>',
    '      <pwg:ContentRegionUnits>escl:ThreeHundredthsOfInches</pwg:ContentRegionUnits>',
    `      <pwg:XOffset>${r.region.x}</pwg:XOffset>`,
    `      <pwg:YOffset>${r.region.y}</pwg:YOffset>`,
    `      <pwg:Width>${r.region.width}</pwg:Width>`,
    `      <pwg:Height>${r.region.height}</pwg:Height>`,
    '    </pwg:ScanRegion>',
    '  </pwg:ScanRegions>',
    ...(r.contentType === undefined ? [] : [e('pwg:ContentType', r.contentType)]),
    e('pwg:InputSource', r.inputSource),
    ...(r.inputSource === 'Feeder' ? [e('scan:Duplex', r.duplex ? 'true' : 'false')] : []),
    e('scan:ColorMode', r.colorMode),
    e('scan:XResolution', r.xResolution),
    e('scan:YResolution', r.yResolution),
    e('pwg:DocumentFormat', r.documentFormat),
    e('scan:DocumentFormatExt', r.documentFormat),
    '</scan:ScanSettings>',
    '',
  ];
  return lines.join('\n');
}

/** Validates settings and builds the eSCL ScanSettings request (see {@link resolveScanSettings}). */
export function buildScanRequest(settings: ScanSettings, caps: ScannerCapabilities): BuildScanRequestResult {
  const res = resolveScanSettings(settings, caps);
  if (!res.ok) return fail(res.code, res.detail);
  return { ok: true, xml: scanSettingsXml(res.resolved), resolved: res.resolved };
}
