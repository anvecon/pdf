/**
 * WIA (Windows Image Acquisition) mapping: turns what a WIA driver reports
 * into the eSCL-shaped capability model, scan settings into a plan for the
 * transfer helper, and WIA HRESULTs into scan error codes. Pure: the helper
 * process itself lives in src/main/scan/wia.ts.
 *
 * WIA lengths are 1/1000 inch; the capability model keeps 1/300 inch.
 */
import { ScanError, type ScanErrorCode } from './errors';
import { mmToEscl, resolveScanSettings } from './request';
import {
  type ColorMode,
  type DiscreteResolution,
  ESCL_UNITS_PER_INCH,
  type InputSourceCaps,
  PAGE_SIZES_MM,
  type ScanSettings,
  type ScannerCapabilities,
} from './types';

/** WIA_DPS_DOCUMENT_HANDLING_CAPABILITIES bits. */
export const WIA_HANDLING_CAPS = { FEED: 0x1, FLAT: 0x2, DUP: 0x4 } as const;
/** WIA_DPS_DOCUMENT_HANDLING_SELECT bits. */
export const WIA_HANDLING_SELECT = { FEEDER: 0x1, FLATBED: 0x2, DUPLEX: 0x4 } as const;
/** WIA property SubType values of the automation layer. */
export const WIA_SUBTYPE = { RANGE: 1, LIST: 2, FLAG: 3 } as const;

/** One WIA property with the values its driver accepts, as the helper prints it. */
export interface WiaPropertyInfo {
  value?: number | null;
  /** 1 = range (min / max / step), 2 = list (values), 3 = flags (values). */
  subType?: number | null;
  min?: number | null;
  max?: number | null;
  step?: number | null;
  values?: readonly number[] | null;
}

/** What the helper reads from a connected device. Sizes in 1/1000 inch; anything may be missing. */
export interface WiaDeviceDescription {
  name: string;
  manufacturer?: string | null;
  /** Document Handling Capabilities; missing on flatbed-only drivers. */
  documentHandling?: number | null;
  bedWidth?: number | null;
  bedHeight?: number | null;
  feedWidth?: number | null;
  feedHeight?: number | null;
  opticalX?: number | null;
  opticalY?: number | null;
  /** The scan item's Horizontal Resolution. */
  resolution?: WiaPropertyInfo | null;
  /** The scan item's Data Type (3 = color, 2 = grayscale, 0 = black and white). */
  dataType?: WiaPropertyInfo | null;
}

function propertyInfo(raw: unknown): WiaPropertyInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  // PowerShell prints a one-element list as a bare number on some paths.
  const list = Array.isArray(r.values) ? r.values : num(r.values) !== undefined ? [r.values] : [];
  return {
    value: num(r.value) ?? null,
    subType: num(r.subType) ?? null,
    min: num(r.min) ?? null,
    max: num(r.max) ?? null,
    step: num(r.step) ?? null,
    values: list.filter((v): v is number => num(v) !== undefined).slice(0, 256),
  };
}

/**
 * Checks the shape of the helper's device description (parsed JSON): wrong
 * types become "missing". Returns null when it is not an object at all.
 */
export function wiaDescriptionFrom(raw: unknown, fallbackName = ''): WiaDeviceDescription | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const text = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 200) : '');
  return {
    name: text(r.name) || fallbackName,
    manufacturer: text(r.manufacturer) || null,
    documentHandling: num(r.documentHandling) ?? null,
    bedWidth: num(r.bedWidth) ?? null,
    bedHeight: num(r.bedHeight) ?? null,
    feedWidth: num(r.feedWidth) ?? null,
    feedHeight: num(r.feedHeight) ?? null,
    opticalX: num(r.opticalX) ?? null,
    opticalY: num(r.opticalY) ?? null,
    resolution: propertyInfo(r.resolution),
    dataType: propertyInfo(r.dataType),
  };
}

/** Color modes offered for WIA devices, with the WIA values that select them. */
const WIA_COLOR_MODES: readonly { mode: ColorMode; intent: number; dataType: number }[] = [
  { mode: 'RGB24', intent: 1, dataType: 3 },
  { mode: 'Grayscale8', intent: 2, dataType: 2 },
  { mode: 'BlackAndWhite1', intent: 4, dataType: 0 },
];

const COMMON_DPI = [75, 100, 150, 200, 300, 400, 600, 1200];
/** Offered when the driver does not describe its resolutions. */
const FALLBACK_DPI = [75, 100, 150, 200, 300, 600];
/** Assumed scan areas (1/1000 inch) when the driver reports none: A4/Letter glass, Legal feeder. */
const FALLBACK_BED = { width: 8500, height: 11700 };
const FALLBACK_FEED = { width: 8500, height: 14000 };
/** Upper bound for a plausible size (100 inch) and resolution. */
const MAX_THOUSANDTHS = 100_000;
const MAX_DPI = 19200;

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function posInt(v: unknown, max: number): number | undefined {
  const n = num(v);
  return n !== undefined && Number.isInteger(n) && n > 0 && n <= max ? n : undefined;
}

/** 1/1000 inch → 1/300 inch, rounded down so the result never exceeds the real area. */
function thousandthsToEscl(v: number): number {
  return Math.floor((v * ESCL_UNITS_PER_INCH) / 1000);
}

/** Resolutions (dpi) a WIA resolution property accepts, ascending; never empty. */
export function wiaResolutions(prop: WiaPropertyInfo | null | undefined, opticalDpi?: number | null): number[] {
  const out = new Set<number>();
  const values = Array.isArray(prop?.values) ? prop.values : [];
  if (prop?.subType === WIA_SUBTYPE.RANGE || (!values.length && num(prop?.min) !== undefined && num(prop?.max) !== undefined)) {
    const min = posInt(prop?.min, MAX_DPI);
    const max = posInt(prop?.max, MAX_DPI);
    if (min !== undefined && max !== undefined && min <= max) {
      const step = posInt(prop?.step, MAX_DPI) ?? 1;
      for (const d of COMMON_DPI) if (d >= min && d <= max && (d - min) % step === 0) out.add(d);
      if (!out.size) {
        out.add(min);
        out.add(max);
      }
    }
  } else {
    for (const v of values) {
      const d = posInt(v, MAX_DPI);
      if (d !== undefined) out.add(d);
    }
  }
  if (!out.size) {
    const optical = posInt(opticalDpi, MAX_DPI);
    for (const d of FALLBACK_DPI) if (optical === undefined || d <= optical) out.add(d);
    const current = posInt(prop?.value, MAX_DPI);
    if (current !== undefined) out.add(current);
    if (!out.size) for (const d of FALLBACK_DPI) out.add(d);
  }
  return [...out].sort((a, b) => a - b);
}

/** Color modes to offer: all three, or those whose Data Type the driver lists. */
export function wiaColorModes(dataType: WiaPropertyInfo | null | undefined): ColorMode[] {
  const all = WIA_COLOR_MODES.map((m) => m.mode);
  const values = Array.isArray(dataType?.values) ? dataType.values : [];
  if (!values.length) return all;
  const listed = WIA_COLOR_MODES.filter((m) => values.includes(m.dataType)).map((m) => m.mode);
  return listed.length ? listed : all;
}

/** Maps a WIA device description to the capability model shared with eSCL devices. */
export function wiaCapabilities(desc: WiaDeviceDescription): ScannerCapabilities {
  const handling = num(desc.documentHandling);
  const hasFeeder = handling !== undefined && (handling & WIA_HANDLING_CAPS.FEED) !== 0;
  // A driver without the property, or one that reports neither bit, is a plain flatbed.
  const hasFlatbed = handling === undefined || (handling & WIA_HANDLING_CAPS.FLAT) !== 0 || !hasFeeder;
  const hasDuplex = hasFeeder && (handling & WIA_HANDLING_CAPS.DUP) !== 0;

  const opticalX = posInt(desc.opticalX, MAX_DPI);
  const opticalY = posInt(desc.opticalY, MAX_DPI);
  const discreteResolutions: DiscreteResolution[] = wiaResolutions(desc.resolution, opticalX).map((d) => ({ x: d, y: d }));
  const colorModes = wiaColorModes(desc.dataType);

  const source = (width: number, height: number): InputSourceCaps => ({
    minWidth: 1,
    maxWidth: thousandthsToEscl(width),
    minHeight: 1,
    maxHeight: thousandthsToEscl(height),
    colorModes: [...colorModes],
    contentTypes: [],
    documentFormats: ['image/jpeg'],
    colorSpaces: [],
    discreteResolutions: discreteResolutions.map((r) => ({ ...r })),
    resolutionRanges: [],
    intents: [],
    ...(opticalX === undefined ? {} : { maxOpticalXResolution: opticalX }),
    ...(opticalY === undefined ? {} : { maxOpticalYResolution: opticalY }),
  });

  const bedW = posInt(desc.bedWidth, MAX_THOUSANDTHS);
  const bedH = posInt(desc.bedHeight, MAX_THOUSANDTHS);
  const bed = bedW !== undefined && bedH !== undefined ? { width: bedW, height: bedH } : FALLBACK_BED;
  const feedW = posInt(desc.feedWidth, MAX_THOUSANDTHS);
  const feedH = posInt(desc.feedHeight, MAX_THOUSANDTHS);
  const feed = feedW !== undefined && feedH !== undefined ? { width: feedW, height: feedH } : FALLBACK_FEED;

  const caps: ScannerCapabilities = { version: 'WIA', makeAndModel: desc.name, sources: {} };
  if (hasFlatbed) caps.sources.platen = source(bed.width, bed.height);
  if (hasFeeder) {
    caps.sources.adfSimplex = source(feed.width, feed.height);
    if (hasDuplex) caps.sources.adfDuplex = source(feed.width, feed.height);
    caps.adf = { options: [], duplex: hasDuplex };
  }
  return caps;
}

/** What the transfer helper is asked to do; every value is a plain number or boolean. */
export interface WiaScanPlan {
  /** Document Handling Select flags. */
  select: number;
  feeder: boolean;
  duplex: boolean;
  /** Current Intent: 1 color, 2 grayscale, 4 text. */
  intent: number;
  /** Data Type: 3 color, 2 grayscale, 0 black and white. */
  dataType: number;
  dpi: number;
  /** Scan area in pixels at `dpi`. */
  region: { x: number; y: number; width: number; height: number };
  /** True if the requested region was reduced to fit the source. */
  regionClamped: boolean;
  /** Most pages one job may deliver. */
  maxPages: number;
}

export const WIA_MAX_PAGES = 500;
/**
 * A named page size may exceed the source by this much (1/300 inch, about
 * 0.4 mm) without counting as clamped: an A4 glass reports 11.69 inch, a
 * hair less than A4.
 */
const CLAMP_TOLERANCE = 5;

/**
 * Validates `settings` against WIA capabilities (from {@link wiaCapabilities})
 * and resolves them for the helper. Unsupported source / color mode /
 * resolution / format → ScanError('scan.unsupported'), as for eSCL.
 */
export function wiaScanPlan(settings: ScanSettings, caps: ScannerCapabilities): WiaScanPlan {
  const color = WIA_COLOR_MODES.find((m) => m.mode === settings.colorMode);
  if (!color) throw new ScanError('scan.unsupported', `color mode ${settings.colorMode} not available over WIA`);
  if (settings.documentFormat !== undefined && settings.documentFormat !== 'image/jpeg') {
    throw new ScanError('scan.unsupported', `document format ${settings.documentFormat} not available over WIA`);
  }
  // Intent and content type have no WIA counterpart here: they are ignored.
  const { intent: _intent, contentType: _contentType, ...rest } = settings;
  const res = resolveScanSettings(rest, caps);
  if (!res.ok) throw new ScanError(res.code, res.detail);
  const r = res.resolved;
  const dpi = r.xResolution;
  const px = (units: number): number => Math.floor((units * dpi) / ESCL_UNITS_PER_INCH);
  const region = { x: px(r.region.x), y: px(r.region.y), width: px(r.region.width), height: px(r.region.height) };
  if (region.width < 1 || region.height < 1) throw new ScanError('scan.unsupported', 'scan region too small at this resolution');

  let regionClamped = r.regionClamped;
  if (regionClamped && settings.region && 'pageSize' in settings.region) {
    const page = PAGE_SIZES_MM[settings.region.pageSize];
    regionClamped =
      mmToEscl(page.width) - r.region.width > CLAMP_TOLERANCE || mmToEscl(page.height) - r.region.height > CLAMP_TOLERANCE;
  }

  const feeder = r.inputSource === 'Feeder';
  return {
    select: feeder ? WIA_HANDLING_SELECT.FEEDER | (r.duplex ? WIA_HANDLING_SELECT.DUPLEX : 0) : WIA_HANDLING_SELECT.FLATBED,
    feeder,
    duplex: r.duplex,
    intent: color.intent,
    dataType: color.dataType,
    dpi,
    region,
    regionClamped,
    maxPages: WIA_MAX_PAGES,
  };
}

/** WIA_ERROR_* HRESULTs (facility 0x21), as unsigned 32-bit values. */
export const WIA_HRESULT = {
  GENERAL_ERROR: 0x80210001,
  PAPER_JAM: 0x80210002,
  PAPER_EMPTY: 0x80210003,
  PAPER_PROBLEM: 0x80210004,
  OFFLINE: 0x80210005,
  BUSY: 0x80210006,
  WARMING_UP: 0x80210007,
  USER_INTERVENTION: 0x80210008,
  DEVICE_COMMUNICATION: 0x8021000a,
  DEVICE_LOCKED: 0x8021000d,
  NO_DEVICE_AVAILABLE: 0x80210015,
  COVER_OPEN: 0x80210016,
  USER_CANCELLED: 0x80210064,
} as const;

/** ERROR_CANCELLED as an HRESULT. */
const HRESULT_CANCELLED = 0x800704c7;

/** Is `hresult` (signed or unsigned) the feeder's "no more paper"? */
export function isWiaPaperEmpty(hresult: number): boolean {
  return Number.isFinite(hresult) && hresult >>> 0 === WIA_HRESULT.PAPER_EMPTY;
}

/** Scan error code for a WIA HRESULT, given signed (as .NET prints it) or unsigned. */
export function wiaErrorCode(hresult: number): ScanErrorCode {
  if (!Number.isFinite(hresult)) return 'scan.device';
  switch (hresult >>> 0) {
    case WIA_HRESULT.PAPER_EMPTY:
      return 'scan.adfEmpty';
    case WIA_HRESULT.PAPER_JAM:
    case WIA_HRESULT.PAPER_PROBLEM:
      return 'scan.adfJam';
    case WIA_HRESULT.COVER_OPEN:
      return 'scan.coverOpen';
    case WIA_HRESULT.BUSY:
    case WIA_HRESULT.WARMING_UP:
    case WIA_HRESULT.DEVICE_LOCKED:
      return 'scan.busy';
    case WIA_HRESULT.OFFLINE:
    case WIA_HRESULT.DEVICE_COMMUNICATION:
    case WIA_HRESULT.NO_DEVICE_AVAILABLE:
      return 'scan.unreachable';
    case WIA_HRESULT.USER_CANCELLED:
    case HRESULT_CANCELLED:
      return 'scan.cancelled';
    default:
      return 'scan.device';
  }
}
