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
export {
  type AddressRecord,
  type DecodedQuestion,
  type DiscoveredScanner,
  type DnsPacket,
  type DnsQuestion,
  type DnsRecord,
  type MdnsObservation,
  type PtrRecord,
  type SrvRecord,
  type TxtRecord,
  DNS_TYPE,
  DnsDecodeError,
  MDNS_IPV4_GROUP,
  MDNS_IPV6_GROUP,
  MDNS_PORT,
  USCANS_SERVICE,
  USCAN_SERVICE,
  decodeDnsPacket,
  dnsNameKey,
  encodeDnsQuery,
  foldScanners,
  followUpQuestions,
  joinDnsName,
  normalizeResourcePath,
  packetRecords,
  parseTxt,
  scannerQuery,
  splitDnsName,
} from './mdns';
