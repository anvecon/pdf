/**
 * Scanner backend for the main process (eSCL over HTTP/HTTPS). Not wired to
 * IPC yet; the renderer will reach it through a narrow preload API later.
 */
export {
  type CreatedJob,
  EsclClient,
  type EsclClientOptions,
  type ScanPage,
  type ScanResult,
  type ScanRunOptions,
  type ScannedDocument
} from './escl-client'
