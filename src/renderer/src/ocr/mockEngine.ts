/**
 * DEV ONLY: a fake OCR engine for building and testing the OCR window without models.
 * Loaded only when `import.meta.env.DEV` and the flag is set (see engineSelect.ts), so it is
 * never part of a production build. Returns plausible lines (Latin, Turkish, Cyrillic, one
 * low-confidence word) and the ICAO 9303 TD3 specimen MRZ, with fake progress and abort support.
 */
import type { OcrLine, OcrPageResult, OcrWord } from '@core/ocr/types'
import type { RecognizeOptions } from './engine'

/** Lines in relative page coordinates: x, y (top) and height as fractions of the image. */
const LINES: { text: string; x: number; y: number; h: number; low?: number[] }[] = [
  { text: 'PASSPORT PASSEPORT', x: 0.08, y: 0.06, h: 0.022 },
  { text: 'Type P   Code UTO   Passport No. L898902C3', x: 0.08, y: 0.11, h: 0.014 },
  { text: 'Surname ERIKSSON', x: 0.08, y: 0.15, h: 0.016 },
  { text: 'Given names ANNA MARIA', x: 0.08, y: 0.185, h: 0.016 },
  { text: 'Nationality UTOPIAN', x: 0.08, y: 0.22, h: 0.014 },
  { text: 'Date of birth 12 AUG 1974   Sex F', x: 0.08, y: 0.255, h: 0.014, low: [3] },
  { text: 'Date of expiry 15 APR 2012', x: 0.08, y: 0.29, h: 0.014 },
  { text: 'Doğum yeri: İstanbul Şişli Çağlayan', x: 0.08, y: 0.34, h: 0.014 },
  { text: 'Паспорт гражданина Российской Федерации', x: 0.08, y: 0.38, h: 0.014 },
  { text: 'Выдан: ОВД района Хамовники г. Москвы', x: 0.08, y: 0.415, h: 0.014 },
  { text: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.', x: 0.08, y: 0.5, h: 0.013 },
  { text: 'Sed do eiusmod tempor incididunt ut labore et dolore.', x: 0.08, y: 0.53, h: 0.013 },
  { text: 'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', x: 0.06, y: 0.86, h: 0.02 },
  { text: 'L898902C36UTO7408122F1204159ZE184226B<<<<<10', x: 0.06, y: 0.9, h: 0.02 }
]

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'))
    const id = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(id)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export async function recognizeImageMock(image: ImageData, options: RecognizeOptions): Promise<OcrPageResult> {
  const { width, height } = image
  const signal = options.signal
  const total = LINES.length
  options.onProgress?.({ stage: 'loading', done: 0, total: 0 })
  await sleep(400, signal)
  options.onProgress?.({ stage: 'detecting', done: 0, total: 0 })
  await sleep(500, signal)
  if (new URLSearchParams(location.search).has('ocrMockError') || localStorage.getItem('ocrMock') === 'error') {
    throw new Error('Mock engine failure')
  }
  if (localStorage.getItem('ocrMock') === 'empty') return { imageWidth: width, imageHeight: height, pointsPerPixel: options.pointsPerPixel, lines: [] }
  const lines: OcrLine[] = []
  for (const [i, spec] of LINES.entries()) {
    options.onProgress?.({ stage: 'recognizing', done: i, total })
    await sleep(70, signal)
    const lineH = spec.h * height
    const charW = lineH * (spec.text.includes('<') ? 0.62 : 0.5)
    const words: OcrWord[] = []
    let cx = spec.x * width
    for (const [wi, part] of spec.text.split(/\s+/).entries()) {
      const w = part.length * charW
      words.push({
        text: part,
        box: { x: cx, y: spec.y * height, width: w, height: lineH },
        confidence: spec.low?.includes(wi) ? 0.42 : 0.93
      })
      cx += w + charW
    }
    const first = words[0]!.box
    const last = words[words.length - 1]!.box
    lines.push({
      text: words.map((w) => w.text).join(' '),
      box: { x: first.x, y: first.y, width: last.x + last.width - first.x, height: lineH },
      words,
      confidence: words.reduce((a, w) => a + w.confidence, 0) / words.length
    })
  }
  options.onProgress?.({ stage: 'recognizing', done: total, total })
  return { imageWidth: width, imageHeight: height, pointsPerPixel: options.pointsPerPixel, lines }
}
