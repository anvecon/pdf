# PP-OCRv5 models (MRZ second pass)

ONNX models used to re-read the machine-readable zone of ID cards and passports
(`src/core/ocr/ppocr.ts`, `src/renderer/src/ocr/engine/ppocr.worker.ts`). Copied into
`out/renderer/ocr/ppocr/` by `scripts/copy-ocr-assets.mjs`, which checks the hashes below and
fails the build on a mismatch. Nothing is downloaded at build or run time.

| File | Size (bytes) | SHA-256 |
|---|---|---|
| `ch_PP-OCRv5_det_mobile.onnx` | 4819576 | `4d97c44a20d30a81aad087d6a396b08f786c4635742afc391f6621f5c6ae78ae` |
| `latin_PP-OCRv5_rec_mobile.onnx` | 7904513 | `b20bd37c168a570f583afbc8cd7925603890efbcdc000a59e22c269d160b5f5a` |
| `latin_PP-OCRv5_rec_mobile.dict.txt` | 1634 | `3c0a8a79b612653c25f765271714f71281e4e955962c153e272b7b8c1d2b13ff` |

Sources (RapidOCR v3.10.0 ONNX conversions of PaddleOCR PP-OCRv5 weights, unmodified):

- `https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv5/det/ch_PP-OCRv5_det_mobile.onnx`
- `https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv5/rec/latin_PP-OCRv5_rec_mobile.onnx`

The dictionary is the model's own `character` metadata entry (ONNX `metadata_props`), saved as a
file byte for byte (one character per line); the recogniser adds the CTC blank in front and a
space at the end (`parseRecDictionary`).

Licences: PaddleOCR models, Apache License 2.0 (PaddlePaddle Authors,
<https://github.com/PaddlePaddle/PaddleOCR>); RapidOCR conversion, Apache License 2.0 (RapidAI,
<https://github.com/RapidAI/RapidOCR>).

The files are marked binary / `-text` in `.gitattributes` so checkouts keep the exact bytes.
