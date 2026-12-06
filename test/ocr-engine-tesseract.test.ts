/**
 * OCR engine end to end in Node, with the same parameters and post-processing as the renderer
 * engine (src/renderer/src/ocr/engine): tesseract.js (wasm core from node_modules, bundled
 * traineddata from resources/ocr/tessdata), then the PP-OCR MRZ second pass on onnxruntime-web
 * (wasm) with the bundled models. Everything is local: no CDN, no network.
 *
 * Images are decoded with @napi-rs/canvas (installed with pdfjs-dist, also used by
 * scripts/make-ocr-specimens.mjs); without it the tests are skipped.
 */
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createWorker, type Worker } from 'tesseract.js'
import * as ort from 'onnxruntime-web'
import { findMrz } from '../src/core/ocr/mrz.ts'
import { findMrzZone, mergeMrzReading } from '../src/core/ocr/mrz-zone.ts'
import { MRZ_CHARSET, cropRgba, ortModels, parseRecDictionary, readTextLines, type PpocrModels, type RgbaImage } from '../src/core/ocr/ppocr.ts'
import { pageResultFromTesseract, rgbaToPpm, tesseractLanguages, TESSERACT_OEM_LSTM_ONLY, TESSERACT_PARAMETERS, type TesseractBlock } from '../src/core/ocr/tesseract.ts'
import type { OcrPageResult } from '../src/core/ocr/types.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const FIX = join(root, 'test', 'fixtures', 'ocr')
const PPOCR = join(root, 'resources', 'ocr', 'ppocr')

interface Truth {
  dpi: number
  lines: { kind: string; text: string }[]
  mrz?: { lines: string[] }
  fields?: Record<string, string>
}

type LoadImage = (src: Buffer) => Promise<{ width: number; height: number }>
interface CanvasModule {
  loadImage: LoadImage
  createCanvas(w: number, h: number): { getContext(t: '2d'): { drawImage(...a: unknown[]): void; getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } } }
}
let canvas: CanvasModule | null = null
try {
  canvas = createRequire(import.meta.url)('@napi-rs/canvas') as CanvasModule
} catch {
  canvas = null
}

/** The image at 300 dpi or more, as the OCR window renders PDF pages (it never goes below 300 dpi). */
async function loadRgba(file: string, dpi: number): Promise<RgbaImage> {
  const img = await canvas!.loadImage(readFileSync(join(FIX, file)))
  const k = dpi < 300 ? 300 / dpi : 1
  const width = Math.round(img.width * k)
  const height = Math.round(img.height * k)
  const c = canvas!.createCanvas(width, height)
  const ctx = c.getContext('2d') as unknown as { imageSmoothingQuality: string; drawImage(...a: unknown[]): void; getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } }
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, width, height)
  return { data: ctx.getImageData(0, 0, width, height).data, width, height }
}

const truthOf = (file: string): Truth => JSON.parse(readFileSync(join(FIX, file.replace(/\.(png|jpg)$/, '.truth.json')), 'utf8')) as Truth

describe('OCR engine (tesseract.js + PP-OCR MRZ pass)', { skip: canvas ? false : '@napi-rs/canvas not installed' }, () => {
  let worker: Worker
  let models: PpocrModels
  let dict: string[]

  // Nothing may go to the network (tesseract.js defaults to a CDN when a path is missing).
  const realFetch = globalThis.fetch
  before(async () => {
    globalThis.fetch = (input: unknown) => Promise.reject(new Error(`network access in OCR test: ${String(input)}`))
    worker = await createWorker(tesseractLanguages('auto'), TESSERACT_OEM_LSTM_ONLY, {
      langPath: join(root, 'resources', 'ocr', 'tessdata'),
      gzip: false,
      cacheMethod: 'none',
    })
    await worker.setParameters(TESSERACT_PARAMETERS as never)
    ort.env.wasm.numThreads = 1
    const options = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' as const }
    const det = await ort.InferenceSession.create(readFileSync(join(PPOCR, 'ch_PP-OCRv5_det_mobile.onnx')), options)
    const rec = await ort.InferenceSession.create(readFileSync(join(PPOCR, 'latin_PP-OCRv5_rec_mobile.onnx')), options)
    models = ortModels(ort.Tensor as never, det as never, rec as never)
    dict = parseRecDictionary(readFileSync(join(PPOCR, 'latin_PP-OCRv5_rec_mobile.dict.txt'), 'utf8'))
  })
  after(async () => {
    globalThis.fetch = realFetch
    await worker?.terminate()
  })

  /** What the renderer engine does: tesseract, then the MRZ second pass when a zone is found. */
  async function recognize(img: RgbaImage): Promise<{ first: OcrPageResult; final: OcrPageResult; hybrid: boolean }> {
    const { data } = await worker.recognize(Buffer.from(rgbaToPpm(img.data, img.width, img.height)), {}, { blocks: true, text: false })
    const first = pageResultFromTesseract(data.blocks as unknown as TesseractBlock[], { imageWidth: img.width, imageHeight: img.height })
    const zone = findMrzZone(first)
    if (!zone) return { first, final: first, hybrid: false }
    const crop = cropRgba(img, zone.box)
    const reading = await readTextLines(crop, models, dict, { allowed: MRZ_CHARSET, origin: crop })
    const merged = mergeMrzReading(first, zone, reading)
    return { first, final: merged ?? first, hybrid: !!merged }
  }

  function assertLineInvariants(result: OcrPageResult): void {
    for (const line of result.lines) {
      assert.equal(line.text, line.words.map((w) => w.text).join(' '))
      for (let i = 1; i < line.words.length; i++) assert.ok(line.words[i]!.box.x >= line.words[i - 1]!.box.x)
    }
  }

  test('language mapping', () => {
    assert.equal(tesseractLanguages('auto'), 'rus+tur+eng')
    assert.equal(tesseractLanguages('ru'), 'rus+eng')
    assert.equal(tesseractLanguages('tr'), 'tur+eng')
    assert.equal(tesseractLanguages('en'), 'eng')
  })

  test('invoice: Russian and Turkish text, no MRZ pass', async () => {
    const file = 'invoice-ru-tr.png'
    const truth = truthOf(file)
    const { final, hybrid } = await recognize(await loadRgba(file, truth.dpi))
    assert.equal(hybrid, false)
    assertLineInvariants(final)
    const words = final.lines.flatMap((l) => l.words.map((w) => w.text))
    for (const w of ['СЧЁТ-ФАКТУРА', 'Продавец:', 'Satıcı:', 'Örnek', 'Gölçeşme', 'Şeffaf', 'Картридж', 'лазерный', '14.03.2026', '9', '900,00'])
      assert.ok(words.includes(w), `word ${w}`)
    // word recall over the whole page (measured 0.91; threshold leaves room for engine updates)
    const pool = new Map<string, number>()
    for (const w of words) pool.set(w, (pool.get(w) ?? 0) + 1)
    let hit = 0
    let total = 0
    for (const l of truth.lines)
      for (const w of l.text.split(/\s+/).filter(Boolean)) {
        total++
        const n = pool.get(w) ?? 0
        if (n > 0) {
          hit++
          pool.set(w, n - 1)
        }
      }
    assert.ok(hit / total >= 0.8, `word recall ${(hit / total).toFixed(3)}`)
  })

  for (const file of ['passport-td3.png', 'passport-td3.scan.jpg', 'passport-td3.lowres.jpg', 'id-td1.png', 'id-td1.scan.jpg', 'id-td1.lowres.jpg']) {
    test(`MRZ ${file}: all fields, names included`, async () => {
      const truth = truthOf(file)
      const { final } = await recognize(await loadRgba(file, truth.dpi))
      assertLineInvariants(final)
      const mrz = findMrz(final.lines, { today: '2026-12-01' })
      assert.ok(mrz, 'MRZ found')
      assert.equal(mrz.valid, true)
      assert.deepEqual(
        mrz.lines.map((l) => l.text),
        truth.mrz!.lines
      )
      // the text list and copy carry the same (repaired) MRZ lines
      for (const line of truth.mrz!.lines) assert.ok(final.lines.some((l) => l.text === line), `line ${line}`)
      const f = truth.fields!
      assert.equal(mrz.documentNumber, f.documentNumber)
      assert.equal(mrz.birthDate.iso, f.dateOfBirth)
      assert.equal(mrz.expiryDate.iso, f.dateOfExpiry)
      assert.equal(mrz.surname, f.surnameLatin)
      assert.equal(mrz.givenNames, f.givenNamesLatin)
    })
  }
})
