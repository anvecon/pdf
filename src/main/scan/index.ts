/**
 * Scanner backend for the main process (eSCL over HTTP/HTTPS). The renderer
 * reaches it through the scan IPC handlers (`registerScanIpc`, see ipc.ts).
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
