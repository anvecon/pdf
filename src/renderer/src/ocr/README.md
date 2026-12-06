# OCR window and engine

The OCR window (`OcrDialog.tsx`, Ctrl+E) shows a page rendered at 300 dpi (`renderPage.ts`) with
every recognised word as a box in its place, a text list with search, copy and "save as .txt", and
the MRZ fields of an ID card or passport. Results are cached per document version (`ocrStore.ts`).
The data model and every pure helper live in `src/core/ocr` (see its README).

## Engine (`engine/`)

Fully offline; nothing is fetched from the network and nothing is cached in IndexedDB.

1. **Tesseract** (tesseract.js 7, LSTM only, tessdata_fast `rus`/`tur`/`eng`) reads the page in
   its own classic Web Worker (`engine/tesseract.ts`). Language choice → models: auto
   `rus+tur+eng`, ru `rus+eng`, tr `tur+eng`, en `eng`. Page segmentation 11 (sparse text); the
   words are regrouped into lines in reading order by `@core/ocr` (`pageResultFromTesseract`).
   The page goes to Tesseract as an RGB PPM, converted in slices that yield to the UI.
2. **MRZ second pass**: if the result shows a machine readable zone (`findMrzZone`), that band of
   the image is read again by PP-OCRv5 (detection + Latin recognition restricted to `A–Z 0–9 <`)
   on onnxruntime-web, single-threaded wasm, in a module worker (`engine/ppocr.worker.ts`,
   pipeline in `@core/ocr/ppocr`). `mergeMrzReading` keeps the reading with the better check
   digits (both valid: PP-OCR). Any failure of this pass keeps the Tesseract reading.

The workers stay alive between pages, are re-created when the language set changes, and are
terminated after 90 s idle, on cancel (abort → `AbortError`, no CPU use afterwards) and when the
window closes (`disposeOcrEngine`). Errors are `Error('ERR_OCR_ENGINE_LOAD' | 'ERR_OCR_RECOGNIZE')`,
translated by the window.

The Tesseract worker starts from a blob URL, so it inherits the page's Content Security Policy
(`connect-src 'self' data: blob:`): a request off the app would be blocked. The CSP needed no
change.

## Runtime files

`scripts/copy-ocr-assets.mjs` (run by `predev` / `prebuild`) copies into
`src/renderer/public/ocr/` (git-ignored), from where Vite serves them in dev and copies them to
`out/renderer/ocr/`:

| Path | From |
|---|---|
| `tesseract/worker.min.js` | `node_modules/tesseract.js/dist` |
| `tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js`, `tesseract-core-lstm.wasm.js` | `node_modules/tesseract.js-core` (relaxed SIMD is what current Chromium uses; the plain build is the fallback, chosen with wasm-feature-detect) |
| `tessdata/*.traineddata` | `resources/ocr/tessdata` (committed, SHA-256 checked) |
| `ppocr/*` | `resources/ocr/ppocr` (committed, SHA-256 checked) |

The onnxruntime-web wasm (`ort-wasm-simd-threaded.wasm`) is emitted by Vite into
`out/renderer/assets/` with the worker bundle (`onnxruntime-web/wasm`, glue code included; no
WebGPU/JSEP build). All of it is read from inside `app.asar` in the packaged app (no
`asarUnpack` needed).

## Tests and specimens

`test/ocr-engine-tesseract.test.ts` runs the same parameters and post-processing in Node
(tesseract.js core from node_modules, onnxruntime-web wasm, the committed models; `fetch` is
blocked during the test) on the specimens in `test/fixtures/ocr/`. Regenerate the specimens with
`node scripts/make-ocr-specimens.mjs` (synthetic documents, fictional data; each image has a
`.truth.json`).

In development builds the mock engine (`mockEngine.ts`) can replace the real one; see
`engineSelect.ts`.
