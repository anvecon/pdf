/**
 * Scanner backends for the main process: eSCL over HTTP/HTTPS for network
 * devices and WIA for scanners installed in Windows. The renderer reaches
 * them through the scan IPC handlers (`registerScanIpc`, see ipc.ts).
 */
export { registerScanIpc } from './ipc'
export {
  type CreatedJob,
  EsclClient,
  type EsclClientOptions,
  type ScanPage,
  type ScanResult,
  type ScanRunOptions,
  type ScannedDocument
} from './escl-client'
export {
  type DiscoverOptions,
  type DiscoveredScanner,
  type DiscoverySocket,
  type DiscoveryTarget,
  createDgramSocket,
  defaultDiscoveryTargets,
  discoverScanners
} from './discovery'
export {
  type WiaPage,
  type WiaRunOptions,
  type WiaScanOptions,
  type WiaScanResult,
  type WiaSpawn,
  getWiaCapabilities,
  getWiaStatus,
  listWiaDevices,
  scanWia
} from './wia'
