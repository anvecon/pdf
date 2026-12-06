// Copies the OCR engine's runtime files into the renderer public folder (src/renderer/public/ocr,
// git-ignored), so they are served in dev and end up in out/renderer/ocr in the build:
//   tesseract/worker.min.js           tesseract.js worker script (node_modules/tesseract.js/dist)
//   tesseract/core/*.wasm.js          tesseract.js-core, LSTM-only builds: relaxed SIMD (what
//                                     Chromium picks) and the plain build as a fallback
//   tessdata/*.traineddata            tessdata_fast rus, tur, eng (resources/ocr/tessdata)
//   ppocr/*                           PP-OCRv5 det + Latin rec ONNX models and the rec
//                                     dictionary for the MRZ second pass (resources/ocr/ppocr)
// Models are checked against the SHA-256 hashes below (see the READMEs next to them); a mismatch
// fails the build. The onnxruntime-web wasm is not copied here: Vite emits it with the worker
// bundle (src/renderer/src/ocr/engine/ppocr.worker.ts).
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dest = join(root, 'src', 'renderer', 'public', 'ocr')

const MODELS = [
  ['resources/ocr/tessdata/rus.traineddata', 'tessdata/rus.traineddata', 'e16e5e036cce1d9ec2b00063cf8b54472625b9e14d893a169e2b0dedeb4df225'],
  ['resources/ocr/tessdata/tur.traineddata', 'tessdata/tur.traineddata', '7393381111e1152420fc4092cb44eef4237580d21b92bf30d7d221aad192c6b7'],
  ['resources/ocr/tessdata/eng.traineddata', 'tessdata/eng.traineddata', '7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2'],
  ['resources/ocr/ppocr/ch_PP-OCRv5_det_mobile.onnx', 'ppocr/ch_PP-OCRv5_det_mobile.onnx', '4d97c44a20d30a81aad087d6a396b08f786c4635742afc391f6621f5c6ae78ae'],
  ['resources/ocr/ppocr/latin_PP-OCRv5_rec_mobile.onnx', 'ppocr/latin_PP-OCRv5_rec_mobile.onnx', 'b20bd37c168a570f583afbc8cd7925603890efbcdc000a59e22c269d160b5f5a'],
  ['resources/ocr/ppocr/latin_PP-OCRv5_rec_mobile.dict.txt', 'ppocr/latin_PP-OCRv5_rec_mobile.dict.txt', '3c0a8a79b612653c25f765271714f71281e4e955962c153e272b7b8c1d2b13ff'],
]

const ENGINE = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'tesseract/worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract/core/tesseract-core-lstm.wasm.js'],
]

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

/** Copies unless the destination already has the same size and modification time or later. */
function copy(from, to) {
  const src = join(root, from)
  const out = join(dest, to)
  if (!existsSync(src)) throw new Error(`[copy-ocr-assets] missing ${from}`)
  mkdirSync(dirname(out), { recursive: true })
  if (existsSync(out)) {
    const a = statSync(src)
    const b = statSync(out)
    if (a.size === b.size && b.mtimeMs >= a.mtimeMs) return
  }
  copyFileSync(src, out)
}

for (const [from, to, hash] of MODELS) {
  const got = sha256(join(root, from))
  if (got !== hash) {
    rmSync(join(dest, to), { force: true })
    throw new Error(`[copy-ocr-assets] ${from}: SHA-256 ${got}, expected ${hash}`)
  }
  copy(from, to)
}
for (const [from, to] of ENGINE) copy(from, to)
console.log('[copy-ocr-assets] ->', dest)
