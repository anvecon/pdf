/**
 * Typed scan error codes. The main process returns these codes; the renderer
 * translates them into user-visible text.
 */

export const SCAN_ERROR_CODES = [
  /** Host not reachable (connection refused, DNS failure, reset...). */
  'scan.unreachable',
  /** A request did not finish within its timeout. */
  'scan.timeout',
  /** TLS failure (e.g. a self-signed certificate without the explicit opt-in). */
  'scan.tls',
  /** The scanner is busy with another job. */
  'scan.busy',
  /** The document feeder has no paper. */
  'scan.adfEmpty',
  /** Paper jam / mispick / multipick in the feeder. */
  'scan.adfJam',
  /** Cover or ADF hatch open. */
  'scan.coverOpen',
  /** The scan was cancelled by the caller. */
  'scan.cancelled',
  /** The requested settings are not supported by the device. */
  'scan.unsupported',
  /** The device is stopped / down or reported an unexpected failure. */
  'scan.device',
  /** Malformed or unexpected protocol response. */
  'scan.protocol',
] as const;

export type ScanErrorCode = (typeof SCAN_ERROR_CODES)[number];

export function isScanErrorCode(value: unknown): value is ScanErrorCode {
  return typeof value === 'string' && (SCAN_ERROR_CODES as readonly string[]).includes(value);
}

/** Error carrying a {@link ScanErrorCode}; `message` is technical detail for logs only. */
export class ScanError extends Error {
  readonly code: ScanErrorCode;

  constructor(code: ScanErrorCode, detail?: string, options?: { cause?: unknown }) {
    super(detail ? `${code}: ${detail}` : code, options);
    this.name = 'ScanError';
    this.code = code;
  }
}

export function isScanError(value: unknown): value is ScanError {
  return value instanceof ScanError;
}
