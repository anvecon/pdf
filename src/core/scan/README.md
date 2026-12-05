# scan — eSCL scanner core

Pure TypeScript (strict, ES modules) for network scanners speaking eSCL (AirScan / Mopria: HTTP + XML). No DOM, no Node APIs, no React; only `pdf-lib` (for `imagesToPdf`). Usable from main and renderer. The HTTP client lives in `src/main/scan/` (`EsclClient`).

**Units:** eSCL lengths are 1/300 inch (`ThreeHundredthsOfInches`); capabilities report them as-is. Settings may give a region in mm, in eSCL units, or as a named page size.

## API

```ts
// Parsing (capabilities.ts) — throw ScanError('scan.protocol') on malformed XML
parseCapabilities(xml: string): ScannerCapabilities
parseStatus(xml: string): ScannerStatus
statusErrorCode(status, feeder: boolean): ScanErrorCode | null   // adfEmpty / adfJam / coverOpen / device / busy
findJob(status, jobUri): ScanJobInfo | undefined                 // matched by path, host ignored

// Request (request.ts)
buildScanRequest(settings: ScanSettings, caps): { ok: true; xml; resolved } | { ok: false; code; detail }
resolveScanSettings(settings, caps)                              // same validation, without XML
scanSettingsXml(resolved): string
supportedResolutions(sourceCaps): number[]                       // discrete list + common values inside ranges
sourceKeyOf({ source, duplex }): 'platen' | 'adfSimplex' | 'adfDuplex'
mmToEscl(mm), esclToMm(units)

// PDF (pdf.ts)
imagesToPdf(pages: { jpeg: Uint8Array; dpi: number; dpiY?: number }[]): Promise<Uint8Array>
scannedPageSizes(pages): { width, height, pixelWidth, pixelHeight }[]   // points = px / dpi * 72

// Errors (errors.ts)
SCAN_ERROR_CODES, type ScanErrorCode, class ScanError { code }, isScanError, isScanErrorCode
```

`ScannerCapabilities.sources` has `platen`, `adfSimplex`, `adfDuplex` (each optional). Per source: min/max width/height, color modes, discrete resolutions and/or ranges, document formats (DocumentFormat + DocumentFormatExt), intents, content types, color spaces. Values from all setting profiles of a source are merged. If the ADF reports the `Duplex` option without `AdfDuplexInputCaps`, `adfDuplex` copies the simplex caps.

## Settings validation

`ScanSettings` = `source` (`platen` | `adf`), `duplex`, `colorMode`, `resolution` (dpi, X = Y), optional `region`, `intent`, `contentType`, `documentFormat` (default `image/jpeg` if offered).

- Unknown source, duplex on the platen, unsupported color mode / resolution / format / intent / content type → `{ ok: false, code: 'scan.unsupported' }`.
- Region omitted → the source's maximum area. A region larger than the source is clamped (`resolved.regionClamped = true`); a region below the minimum size is rejected.
- The request echoes the device's eSCL version; `scan:Duplex` is sent only for the feeder.

## Error codes

`scan.unreachable`, `scan.timeout`, `scan.tls`, `scan.busy`, `scan.adfEmpty`, `scan.adfJam`, `scan.coverOpen`, `scan.cancelled`, `scan.unsupported`, `scan.device`, `scan.protocol`. Main returns the code; the renderer translates it.

## XML

`xml.ts` is a tiny reader (elements, attributes, text, CDATA, comments). Namespace prefixes are not resolved: elements are matched by local name, so `scan:`/`pwg:` or any other prefix (or none) parse the same.

## Known limits

- JPEG pages only in `imagesToPdf`; a device's own PDF output (`application/pdf`) can be inserted with `pdf-edit`'s `insertPagesFrom` instead.
- JPEG EXIF orientation is ignored (as in PDF).
- Single scan region; brightness/contrast/threshold and blank-page detection are not modelled yet.
