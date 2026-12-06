# Tesseract trained data (tessdata_fast)

LSTM models used by the OCR engine (tesseract.js, `src/renderer/src/ocr/engine`). They are
copied into `out/renderer/ocr/tessdata/` by `scripts/copy-ocr-assets.mjs`, which checks the
hashes below and fails the build on a mismatch. Nothing is downloaded at build or run time.

| File | Size (bytes) | SHA-256 |
|---|---|---|
| `rus.traineddata` | 3861738 | `e16e5e036cce1d9ec2b00063cf8b54472625b9e14d893a169e2b0dedeb4df225` |
| `tur.traineddata` | 4550554 | `7393381111e1152420fc4092cb44eef4237580d21b92bf30d7d221aad192c6b7` |
| `eng.traineddata` | 4113088 | `7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2` |

Source: <https://github.com/tesseract-ocr/tessdata_fast> (`https://github.com/tesseract-ocr/tessdata_fast/raw/main/<lang>.traineddata`),
unmodified. Licence: Apache License 2.0 (Google and the tesseract-ocr contributors), see the
`LICENSE` file of that repository.

The `@tesseract.js-data/*` npm packages were checked and not used: they carry the `4.0.0`
(legacy + LSTM) and `4.0.0_best_int` models, which differ from tessdata_fast (other hashes,
larger files), and declare MIT for Apache-licensed data.

To update: download the new files from the URL above, put them here, and update the hashes
here and in `scripts/copy-ocr-assets.mjs`; then check the accuracy with
`test/ocr-engine-tesseract.test.ts`.
