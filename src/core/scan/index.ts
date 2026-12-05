/**
 * ANVECON PDF — scanner core (eSCL / AirScan): pure parsing, request building
 * and scanned-image-to-PDF. No DOM, no Node; see README.md.
 */
export * from './types';
export { SCAN_ERROR_CODES, type ScanErrorCode, ScanError, isScanError, isScanErrorCode } from './errors';
export { findJob, parseCapabilities, parseStatus, statusErrorCode } from './capabilities';
export {
  type BuildScanRequestResult,
  ESCL_SCAN_NS,
  PWG_NS,
  buildScanRequest,
  esclToMm,
  mmToEscl,
  resolveScanSettings,
  scanSettingsXml,
  sourceKeyOf,
  supportedResolutions,
} from './request';
export { type ScannedImage, type ScannedPageSize, imagesToPdf, scannedPageSizes } from './pdf';
export { type XmlElement, XmlParseError, parseXml } from './xml';
