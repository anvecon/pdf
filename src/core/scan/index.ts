/**
 * Anvecon PDF — scanner core (eSCL / AirScan, and the WIA mapping for
 * scanners installed in Windows): pure parsing, request building and
 * scanned-image-to-PDF. No DOM, no Node; see README.md.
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
  type ServicePair,
  type SrvRecord,
  type TxtRecord,
  DNS_TYPE,
  DnsDecodeError,
  ESCL_SERVICES,
  IPP_SERVICES,
  IPPS_SERVICE,
  IPP_SERVICE,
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
  serviceQuery,
  splitDnsName,
} from './mdns';
export {
  type WiaDeviceDescription,
  type WiaPropertyInfo,
  type WiaScanPlan,
  WIA_HANDLING_CAPS,
  WIA_HANDLING_SELECT,
  WIA_HRESULT,
  WIA_MAX_PAGES,
  WIA_SUBTYPE,
  isWiaPaperEmpty,
  wiaCapabilities,
  wiaColorModes,
  wiaDescriptionFrom,
  wiaErrorCode,
  wiaResolutions,
  wiaScanPlan,
} from './wia';
