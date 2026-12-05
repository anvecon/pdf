/**
 * eSCL (AirScan / Mopria) data model. Lengths in capabilities and requests are
 * in eSCL units: 1/300 inch ("ThreeHundredthsOfInches").
 */

/** eSCL length unit per inch. */
export const ESCL_UNITS_PER_INCH = 300;

/** Input source as offered to the user. `adfDuplex` is the feeder with Duplex=true. */
export type InputSourceKey = 'platen' | 'adfSimplex' | 'adfDuplex';

/** Common eSCL color modes; devices may report others, which are kept as strings. */
export type ColorMode = 'BlackAndWhite1' | 'Grayscale8' | 'Grayscale16' | 'RGB24' | 'RGB48' | (string & {});

/** Common eSCL intents (scan:Intent); others are kept as strings. */
export type ScanIntent = 'Document' | 'TextAndGraphic' | 'Photo' | 'Preview' | 'Object' | 'BusinessCard' | (string & {});

export interface DiscreteResolution {
  x: number;
  y: number;
}

export interface ResolutionAxisRange {
  min: number;
  max: number;
  step: number;
  normal?: number;
}

export interface ResolutionRange {
  x: ResolutionAxisRange;
  y: ResolutionAxisRange;
}

export interface InputSourceCaps {
  /** Scan area limits in 1/300 inch. */
  minWidth: number;
  maxWidth: number;
  minHeight: number;
  maxHeight: number;
  maxScanRegions?: number;
  /** Union over all setting profiles of this source. */
  colorModes: ColorMode[];
  /** pwg:ContentType values (e.g. Photo, Text, TextAndPhoto). */
  contentTypes: string[];
  /** MIME types from pwg:DocumentFormat and scan:DocumentFormatExt (deduplicated). */
  documentFormats: string[];
  colorSpaces: string[];
  discreteResolutions: DiscreteResolution[];
  resolutionRanges: ResolutionRange[];
  /** scan:SupportedIntents. */
  intents: ScanIntent[];
  maxOpticalXResolution?: number;
  maxOpticalYResolution?: number;
}

export interface AdfInfo {
  /** scan:AdfOptions values, e.g. DetectPaperLoaded, Duplex, SelectSinglePage. */
  options: string[];
  feederCapacity?: number;
  /** True if the device reports duplex (Duplex option or AdfDuplexInputCaps). */
  duplex: boolean;
}

export interface ScannerCapabilities {
  /** eSCL version reported by the device (pwg:Version), e.g. "2.63". */
  version: string;
  makeAndModel: string;
  serialNumber?: string;
  uuid?: string;
  adminUri?: string;
  iconUri?: string;
  sources: Partial<Record<InputSourceKey, InputSourceCaps>>;
  adf?: AdfInfo;
}

export type ScannerState = 'Idle' | 'Processing' | 'Testing' | 'Stopped' | 'Down' | 'Unknown';

export interface ScanJobInfo {
  jobUri: string;
  jobUuid?: string;
  age?: number;
  imagesCompleted?: number;
  imagesToTransfer?: number;
  /** pwg:JobState, e.g. Pending, Processing, Completed, Canceled, Aborted. */
  jobState?: string;
  jobStateReasons: string[];
}

export interface ScannerStatus {
  version?: string;
  state: ScannerState;
  /** Raw pwg:State text (useful when `state` is Unknown). */
  rawState: string;
  /** scan:AdfState, e.g. ScannerAdfLoaded, ScannerAdfEmpty, ScannerAdfJam. */
  adfState?: string;
  jobs: ScanJobInfo[];
}

export type NamedPageSize = 'A4' | 'A5' | 'Letter' | 'Legal';

/** Named page sizes in millimetres (portrait). */
export const PAGE_SIZES_MM: Readonly<Record<NamedPageSize, { width: number; height: number }>> = {
  A4: { width: 210, height: 297 },
  A5: { width: 148, height: 210 },
  Letter: { width: 215.9, height: 279.4 },
  Legal: { width: 215.9, height: 355.6 },
};

/**
 * Scan area. Offsets default to 0 (top-left of the glass / leading edge).
 * Omitted region = the source's maximum area.
 */
export type ScanRegion =
  | { pageSize: NamedPageSize }
  | { unit: 'mm' | 'escl'; x?: number; y?: number; width: number; height: number };

export interface ScanSettings {
  /** `platen` (glass) or `adf` (document feeder). */
  source: 'platen' | 'adf';
  /** Feeder only: scan both sides. `duplex: true` with the platen is rejected as unsupported. */
  duplex?: boolean;
  colorMode: ColorMode;
  /** Resolution in dpi, same for X and Y. */
  resolution: number;
  region?: ScanRegion;
  intent?: ScanIntent;
  /** pwg:ContentType (older devices), e.g. Photo, Text, TextAndPhoto. */
  contentType?: string;
  /** MIME type; default image/jpeg if supported, else the first reported format. */
  documentFormat?: string;
}

/** Settings after validation, in eSCL units, as sent to the device. */
export interface ResolvedScanSettings {
  sourceKey: InputSourceKey;
  inputSource: 'Platen' | 'Feeder';
  duplex: boolean;
  colorMode: ColorMode;
  xResolution: number;
  yResolution: number;
  /** Region in 1/300 inch. */
  region: { x: number; y: number; width: number; height: number };
  /** True if the requested region was reduced to fit the source limits. */
  regionClamped: boolean;
  intent?: ScanIntent;
  contentType?: string;
  documentFormat: string;
  version: string;
}
