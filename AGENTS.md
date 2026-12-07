# AGENTS.md — Anvecon PDF

Instructions for any AI coding agent (and human contributor) working in this repository.

Anvecon PDF is a desktop PDF viewer and editor: view, find, select pages, rotate, delete/insert/reorder pages, crop, paste images, place signatures and stamps. In-place editing of existing text is out of scope.

## Commands

```bash
npm install          # npm 11 blocks dependency install scripts; see "Dependencies"
npm run dev          # electron-vite dev with hot reload
npm run typecheck    # node + web + test tsconfigs
npm test             # node:test via tsx, tests in test/**/*.test.ts
npm run build        # production build into out/
npm start            # preview the built app
npm run sample       # regenerate samples/sample.pdf
npm run dist:win     # unsigned NSIS installer into release/ (icons: build/icon.ico, build/file-pdf.ico)
npm run dist:store   # Microsoft Store MSIX into release/, built from a git archive of HEAD (see docs/store/README.md)
npm run store:assets # regenerate build/appx/ (MSIX logos) from _shared/brand/anvecon-pdf
```

Before every commit: `npm run typecheck`, `npm test` and `npm run build` must pass.

## Layout

| Path | What |
|---|---|
| `src/main/` | Electron main process: window, single-instance lock, file IPC, settings store |
| `src/preload/` | Typed bridge exposed as `window.api` (contextIsolation, sandbox) |
| `src/shared/` | Types shared by main and renderer (IPC API, settings) |
| `src/renderer/src/viewer/` | PDF.js viewer: pages, thumbnails, layout, find |
| `src/renderer/src/state/` | Document store (bytes, dirty, history) and UI state |
| `src/renderer/src/i18n/` | Built-in i18n; see its README |
| `src/renderer/src/edit/` | Editing UI: page operations, crop tool, image placement, stamps panel |
| `src/core/pdf-edit/` | Pure editing core on pdf-lib; see its README |
| `src/renderer/src/ocr/` | OCR window (Ctrl+E) and the offline engine in `engine/` (tesseract.js worker, PP-OCR MRZ worker on onnxruntime-web); see its README |
| `src/core/ocr/` | Pure OCR core: result model, reading order, text/search, MRZ parser, Tesseract and PP-OCR pipeline parts; see its README |
| `test/` | Unit tests; `test/fixtures/` generated fixtures; `test/.out/` ignored outputs |
| `resources/fonts/` | Bundled fonts (Noto Sans, OFL) |
| `resources/ocr/` | OCR models, committed and SHA-256 checked: tessdata_fast `tessdata/`, PP-OCRv5 `ppocr/` (READMEs there). `scripts/copy-ocr-assets.mjs` copies them and the tesseract.js worker/core into `src/renderer/public/ocr/` (git-ignored) → `out/renderer/ocr/` |
| `resources/icons/` | Window icon (`app.ico`, `app-256.png`); masters in `_shared/brand/anvecon-pdf` |
| `build/` | electron-builder resources: `icon.ico` (app), `file-pdf.ico` (.pdf association), `installer.nsh` (NSIS hooks: license page, upgrade notice on the directory page, shortcut / PDF options page, remembered choices, uninstall cleanup) |
| `build/appx/`, `build/appx-manifest.xml`, `build/store-identity.json` | Microsoft Store (MSIX) package: generated logos (PNG only in that folder), manifest template, package identity from Partner Center. Store build differences: `isStorePackage` in `src/main/index.ts` |
| `samples/` | Generated sample PDFs only |
| `docs/screenshots/` | README screenshots: English UI, 1280×800, generated demo documents only, no real printer or scanner names |
| `infra/update-worker/` | Cloudflare Worker behind `update.anvecon.com/pdf/latest` (update check endpoint; GitHub API is the app's fallback). Deployed by hand, see its README. It reads the `update.json` asset of the latest release: after every `gh release create`, run `node scripts/make-update-json.mjs v<version>` and upload `release/update.json` to that release |
| `docs/store/` | Store listing drafts (14 languages), Store screenshots (1920×1080, same rules), Partner Center steps |

## Rules

- **Editing core stays pure.** `src/core/pdf-edit/` takes `Uint8Array` and returns new bytes. No DOM, no Node, no React, and it never mutates its input. The renderer keeps undo history as byte snapshots. Coordinates are visual: top-left origin, after `/Rotate` and CropBox, in PDF points.
- **Security.** Keep `contextIsolation: true`, `nodeIntegration: false` and `sandbox: true`. New privileged features go through a narrow, typed preload API. Validate paths in main.
- **i18n.** No hardcoded user-visible strings. Add every new key to `locales/tr.ts` (source) and to **all** other locales. The type check enforces this. The main process returns error codes; the renderer translates them.
- **Dependencies.** Only MIT, Apache-2.0, BSD or ISC (fonts: OFL). No GPL or AGPL code or packages. Exception: fonts under GPL with the font exception, shipped as separate files (e.g. pdf.js's Liberation Sans in `standard_fonts`), are allowed; list them in NOTICE and the About dialog. Second exception: MPL-2.0 code is allowed only inside a dependency that is used unmodified (e.g. Eigen, compiled into the onnxruntime-web wasm); never modify or copy MPL files into this repo, and list them in NOTICE and the About dialog. npm 11 blocks install scripts by default (`allowScripts` in package.json). Approve only a specific package that really needs its script, pinned; never `--all`.
- **No real documents in the repo.** Generate samples and fixtures. Never commit invoices, scans or personal data.
- **Running the app while testing.** The app holds a single-instance lock and writes `settings.json` to userData. To avoid touching the user's own window or settings, copy `out/` to a temp folder with a different `productName` and run `node_modules/electron/dist/electron.exe <copy> --test-instance --user-data-dir=<temp dir> samples/sample.pdf`. A test instance (`--test-instance`, `ANVECON_TEST=1`, a renamed copy or `--user-data-dir`; see `src/shared/testInstance.ts`) shows `[TEST] ` before the window title and a TEST badge in the toolbar, so it is never mistaken for the user's window. Stop only the processes you started (by PID, never by window title).
- **Product name.** Write "Anvecon PDF" (title case) in every user-visible text, docs and config. All caps "ANVECON" is only the logo wordmark in the icon and the trademark sentence ("Anvecon, ANVECON and the Anvecon logo are trademarks of their owner"). Internal identifiers keep their spelling: `appId` `com.anvecon.pdf` (update path; never change), `ANVECON_TEST`, `ANVECON_PRINTER` and the `/ANVECON` dictionary key in annotations (files written by older versions must still be read). Until 0.5.0 the product name was "ANVECON PDF"; Windows paths and registry names are case-insensitive, so the userData folder and registry keys are the same.
- **Commits.** Small and focused, English messages. Stage explicit paths, because several agents may work in the tree at once.
