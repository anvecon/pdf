// Generates synthetic OCR specimens into test/fixtures/ocr/: a fictional passport data page (TD3 MRZ),
// a fictional ID card (TD1 MRZ) and a Russian/Turkish invoice, each as a clean 300 dpi PNG plus
// scan-like variants (rotation, blur, grey paper, noise, JPEG, 150 dpi). Every image gets a
// <image>.truth.json with the text lines, word boxes, MRZ lines and field values.
//
// Everything is invented: the issuing state "UTOPIA" (UTO) does not exist, the persons, numbers,
// companies and bank details are made up (the IBAN uses the invalid check digits "00"). No photos:
// the portrait is a drawn silhouette.
//
// Deterministic: noise uses a seeded PRNG, so regenerating gives the same pixels on the same machine
// (font rasterisation can differ slightly between Skia / font versions).
//
// Fonts: resources/fonts/NotoSans-Regular.ttf (bundled, OFL) for text. The MRZ uses a monospaced
// Windows system font (Consolas, else Courier New) registered at run time; it is not copied into the repo.
//
// Usage: node scripts/make-ocr-specimens.mjs
import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'test', 'fixtures', 'ocr')

// ---------------------------------------------------------------- fonts
GlobalFonts.registerFromPath(join(root, 'resources', 'fonts', 'NotoSans-Regular.ttf'), 'SpecSans')
const monoCandidates = [
  'C:/Windows/Fonts/consola.ttf',
  'C:/Windows/Fonts/cour.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
  '/System/Library/Fonts/Menlo.ttc'
]
const monoPath = monoCandidates.find((p) => existsSync(p))
if (!monoPath) throw new Error('No monospaced system font found for the MRZ (tried Consolas, Courier New, DejaVu Sans Mono, Menlo)')
GlobalFonts.registerFromPath(monoPath, 'SpecMono')
const SANS = 'SpecSans'
const MONO = 'SpecMono'

// ---------------------------------------------------------------- helpers
const DPI = 300
const mm = (v) => Math.round((v / 25.4) * DPI)
const pt = (v) => (v * DPI) / 72

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ICAO 9303 check digit: weights 7-3-1, 0-9 = 0-9, A-Z = 10-35, '<' = 0.
function checkDigit(s) {
  const w = [7, 3, 1]
  let sum = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    let v
    if (c >= '0' && c <= '9') v = c.charCodeAt(0) - 48
    else if (c >= 'A' && c <= 'Z') v = c.charCodeAt(0) - 55
    else if (c === '<') v = 0
    else throw new Error(`invalid MRZ character ${JSON.stringify(c)}`)
    sum += v * w[i % 3]
  }
  return String(sum % 10)
}

const pad = (s, n) => {
  if (s.length > n) throw new Error(`MRZ field too long: ${s}`)
  return s + '<'.repeat(n - s.length)
}

// ICAO 9303 transliteration (Cyrillic and Turkish letters used in these specimens).
const TRANSLIT = {
  А: 'A', Б: 'B', В: 'V', Г: 'G', Д: 'D', Е: 'E', Ё: 'E', Ж: 'ZH', З: 'Z', И: 'I', Й: 'I', К: 'K',
  Л: 'L', М: 'M', Н: 'N', О: 'O', П: 'P', Р: 'R', С: 'S', Т: 'T', У: 'U', Ф: 'F', Х: 'KH', Ц: 'TS',
  Ч: 'CH', Ш: 'SH', Щ: 'SHCH', Ъ: 'IE', Ы: 'Y', Ь: '', Э: 'E', Ю: 'IU', Я: 'IA',
  Ç: 'C', Ğ: 'G', İ: 'I', Ö: 'O', Ş: 'S', Ü: 'U'
}
const mrzName = (s) =>
  [...s.toUpperCase()].map((c) => (c in TRANSLIT ? TRANSLIT[c] : /[A-Z]/.test(c) ? c : '<')).join('')

function td3({ docType = 'P', state, surname, given, number, nationality, dob, sex, expiry, personal }) {
  const name = `${mrzName(surname)}<<${mrzName(given)}`
  const l1 = pad(`${pad(docType, 2)}${state}${name}`, 44).slice(0, 44)
  const num = pad(number, 9)
  const pers = pad(personal, 14)
  const persCd = /^<+$/.test(pers) ? '<' : checkDigit(pers)
  const parts = [num + checkDigit(num), dob + checkDigit(dob), expiry + checkDigit(expiry), pers + persCd]
  const composite = checkDigit(parts[0] + parts[1] + parts[2] + parts[3])
  const l2 = `${parts[0]}${nationality}${parts[1]}${sex}${parts[2]}${parts[3]}${composite}`
  if (l2.length !== 44) throw new Error('TD3 line 2 length')
  return [l1, l2]
}

function td1({ docType = 'ID', state, number, opt1 = '', dob, sex, expiry, nationality, opt2 = '', surname, given }) {
  const num = pad(number, 9)
  const l1 = `${pad(docType, 2)}${state}${num}${checkDigit(num)}${pad(opt1, 15)}`
  const l2head = `${dob}${checkDigit(dob)}${sex}${expiry}${checkDigit(expiry)}${nationality}${pad(opt2, 11)}`
  const composite = checkDigit(l1.slice(5, 30) + l2head.slice(0, 7) + l2head.slice(8, 15) + l2head.slice(18, 29))
  const l2 = l2head + composite
  const l3 = pad(`${mrzName(surname)}<<${mrzName(given)}`, 30).slice(0, 30)
  for (const l of [l1, l2, l3]) if (l.length !== 30) throw new Error('TD1 line length')
  return [l1, l2, l3]
}

// ---------------------------------------------------------------- page model
// A page is drawn on a canvas; every text run is recorded with its line and word boxes (pixels).
class Page {
  constructor(w, h, bg = '#ffffff') {
    this.w = w
    this.h = h
    this.canvas = createCanvas(w, h)
    this.ctx = this.canvas.getContext('2d')
    this.ctx.fillStyle = bg
    this.ctx.fillRect(0, 0, w, h)
    this.lines = []
  }

  // Draws one line of text with its left baseline at (x, y). kind: label | value | text | mrz | heading.
  text(x, y, str, { size, font = SANS, color = '#111', kind = 'text', bold = false, spacing = 0, record = true } = {}) {
    const ctx = this.ctx
    ctx.font = `${size}px ${font}`
    ctx.fillStyle = color
    ctx.textBaseline = 'alphabetic'
    const words = []
    let cx = x
    const chars = [...str]
    // draw character by character only when letter spacing is set (MRZ pitch); else whole string
    if (spacing) {
      for (const ch of chars) {
        ctx.fillText(ch, cx, y)
        if (bold) {
          ctx.lineWidth = size * 0.035
          ctx.strokeStyle = color
          ctx.strokeText(ch, cx, y)
        }
        cx += spacing
      }
    } else {
      ctx.fillText(str, x, y)
      if (bold) {
        ctx.lineWidth = size * 0.04
        ctx.strokeStyle = color
        ctx.strokeText(str, x, y)
      }
    }
    const advance = (s) => (spacing ? [...s].length * spacing : ctx.measureText(s).width)
    // word boxes from prefix widths and the glyph extents of each word
    let i = 0
    for (const m of str.matchAll(/\S+/g)) {
      const pre = str.slice(0, m.index)
      const wx0 = x + advance(pre)
      const mt = ctx.measureText(m[0])
      const wx1 = spacing ? wx0 + advance(m[0]) - (spacing - mt.width / [...m[0]].length) : wx0 + mt.width
      words.push({
        text: m[0],
        bbox: [wx0, y - mt.actualBoundingBoxAscent, wx1, y + mt.actualBoundingBoxDescent].map((v) => Math.round(v))
      })
      i++
    }
    if (record && words.length) {
      const bbox = [
        Math.min(...words.map((w) => w.bbox[0])),
        Math.min(...words.map((w) => w.bbox[1])),
        Math.max(...words.map((w) => w.bbox[2])),
        Math.max(...words.map((w) => w.bbox[3]))
      ]
      this.lines.push({ text: str, kind, sizePt: +((size * 72) / DPI).toFixed(2), bbox, words })
    }
    return advance(str)
  }

  rect(x, y, w, h, { fill, stroke, lw = 2 } = {}) {
    const ctx = this.ctx
    if (fill) {
      ctx.fillStyle = fill
      ctx.fillRect(x, y, w, h)
    }
    if (stroke) {
      ctx.strokeStyle = stroke
      ctx.lineWidth = lw
      ctx.strokeRect(x, y, w, h)
    }
  }

  line(x0, y0, x1, y1, color = '#333', lw = 2) {
    const ctx = this.ctx
    ctx.strokeStyle = color
    ctx.lineWidth = lw
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.lineTo(x1, y1)
    ctx.stroke()
  }

  // Light security-print style background: thin sine waves.
  guilloche(x, y, w, h, color, seed) {
    const ctx = this.ctx
    const rnd = mulberry32(seed)
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, w, h)
    ctx.clip()
    ctx.strokeStyle = color
    ctx.lineWidth = 1.2
    for (let k = 0; k < 26; k++) {
      const amp = 12 + rnd() * 30
      const per = 120 + rnd() * 260
      const ph = rnd() * Math.PI * 2
      const base = y + (k / 26) * h
      ctx.beginPath()
      for (let px = x; px <= x + w; px += 4) {
        const py = base + amp * Math.sin((px / per) * Math.PI * 2 + ph)
        if (px === x) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.stroke()
    }
    ctx.restore()
  }

  // Portrait placeholder: grey box with a drawn silhouette (no photo).
  silhouette(x, y, w, h) {
    const ctx = this.ctx
    this.rect(x, y, w, h, { fill: '#d9dde3', stroke: '#8a919c', lw: 2 })
    ctx.fillStyle = '#9aa2ad'
    ctx.beginPath()
    ctx.ellipse(x + w / 2, y + h * 0.38, w * 0.2, h * 0.17, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.ellipse(x + w / 2, y + h * 0.98, w * 0.42, h * 0.36, 0, Math.PI, 0)
    ctx.fill()
  }
}

// ---------------------------------------------------------------- MRZ layout
function drawMrz(page, lines, { x, yFirst, pitch, lineGap }) {
  // font size chosen so the monospaced advance equals the ICAO pitch (2.54 mm)
  const ctx = page.ctx
  ctx.font = `100px ${MONO}`
  const adv100 = ctx.measureText('M').width
  const size = (pitch / adv100) * 100 * 0.98
  lines.forEach((l, i) => page.text(x, yFirst + i * lineGap, l, { size, font: MONO, kind: 'mrz', spacing: pitch, color: '#000' }))
}

// ---------------------------------------------------------------- specimens
function passport() {
  // TD3 data page: 125 x 88 mm
  const W = mm(125)
  const H = mm(88)
  const p = new Page(W, H, '#fbfaf6')
  p.guilloche(0, 0, W, mm(66), 'rgba(80,130,170,0.18)', 11)
  const person = {
    surnameCyr: 'ЩЕРБАКОВА',
    givenCyr: 'ЮЛИЯ ФЁДОРОВНА',
    number: 'UT7B03914',
    dob: '881107',
    sex: 'F',
    expiry: '310301',
    personal: '44172209'
  }
  const mrz = td3({
    state: 'UTO',
    surname: person.surnameCyr,
    given: person.givenCyr,
    number: person.number,
    nationality: 'UTO',
    dob: person.dob,
    sex: person.sex,
    expiry: person.expiry,
    personal: person.personal
  })
  const surnameLat = mrzName(person.surnameCyr) // SHCHERBAKOVA
  const givenLat = mrzName(person.givenCyr).replace(/</g, ' ') // IULIIA FEDOROVNA

  const L = pt(5.5)
  const V = pt(7.5)
  // MRZ zone (bottom 22 mm) first, so no recorded text is ever painted over
  p.rect(0, mm(66), W, H - mm(66), { fill: '#ffffff' })
  p.text(mm(5), mm(7), 'REPUBLIC OF UTOPIA  РЕСПУБЛИКА УТОПИЯ', { size: pt(9), kind: 'heading', bold: true, color: '#1d3557' })
  p.text(mm(5), mm(12), 'PASSPORT  ПАСПОРТ', { size: pt(8), kind: 'heading', color: '#1d3557' })
  // SPECIMEN stamp
  p.rect(mm(92), mm(3), mm(29), mm(8), { stroke: '#c0392b', lw: 4 })
  p.text(mm(94.2), mm(9.3), 'SPECIMEN', { size: pt(11), kind: 'heading', color: '#c0392b', bold: true })

  p.silhouette(mm(5), mm(16), mm(31), mm(40))

  const cx = mm(41)
  const cx2 = mm(70)
  const cx3 = mm(96)
  const field = (x, yy, label, value, extra) => {
    p.text(x, yy, label, { size: L, kind: 'label', color: '#3a4a5a' })
    p.text(x, yy + mm(3.5), value, { size: V, kind: 'value' })
    if (extra) p.text(x, yy + mm(7), extra, { size: V, kind: 'value' })
  }
  field(cx, mm(18), 'Type / Тип', 'P')
  field(cx2, mm(18), 'Code / Код', 'UTO')
  field(cx3, mm(18), 'Passport No. / № паспорта', person.number)
  field(cx, mm(25), 'Surname / Фамилия', person.surnameCyr, surnameLat)
  field(cx, mm(35), 'Given names / Имя, отчество', person.givenCyr, givenLat)
  field(cx, mm(45), 'Nationality / Гражданство', 'UTOPIA / УТОПИЯ')
  field(cx3, mm(45), 'Sex / Пол', 'F / Ж')
  field(cx, mm(52), 'Date of birth / Дата рождения', '07.11.1988')
  field(cx2 + mm(6), mm(52), 'Place of birth / Место рождения', 'НОВОГРАД / NOVOGRAD')
  field(cx, mm(59), 'Date of issue / Дата выдачи', '02.03.2021')
  field(cx2 + mm(6), mm(59), 'Date of expiry / Действителен до', '01.03.2031')
  p.text(mm(5), mm(60.5), 'Authority / Орган выдачи:', { size: L, kind: 'label', color: '#3a4a5a' })
  p.text(mm(5), mm(64), 'MFA UTO 0417', { size: L, kind: 'value' })

  // MRZ, first character 6 mm from the left edge
  drawMrz(p, mrz, { x: mm(6), yFirst: mm(76), pitch: (2.54 / 25.4) * DPI, lineGap: mm(6.5) })
  return {
    name: 'passport-td3',
    page: p,
    meta: {
      document: 'Fictional passport data page (ICAO 9303 TD3), issuing state UTOPIA (UTO)',
      mrz: { format: 'TD3', lines: mrz },
      fields: {
        documentType: 'P',
        issuingState: 'UTO',
        documentNumber: person.number,
        surname: person.surnameCyr,
        surnameLatin: surnameLat,
        givenNames: person.givenCyr,
        givenNamesLatin: givenLat,
        nationality: 'UTO',
        dateOfBirth: '1988-11-07',
        sex: 'F',
        dateOfExpiry: '2031-03-01',
        dateOfIssue: '2021-03-02',
        personalNumber: person.personal
      }
    }
  }
}

function idCard() {
  // TD1: 85.6 x 54 mm
  const W = mm(85.6)
  const H = mm(54)
  const p = new Page(W, H, '#f6f8fb')
  p.guilloche(0, 0, W, mm(31), 'rgba(160,90,60,0.16)', 23)
  const person = {
    surname: 'ŞAHİNOĞLU',
    given: 'GÜLÇİN IŞIL',
    number: 'A0K391726',
    dob: '950214',
    sex: 'F',
    expiry: '330813'
  }
  const mrz = td1({
    state: 'UTO',
    number: person.number,
    dob: person.dob,
    sex: person.sex,
    expiry: person.expiry,
    nationality: 'UTO',
    surname: person.surname,
    given: person.given
  })
  const L = pt(4.8)
  const V = pt(7)
  p.rect(0, mm(37.5), W, H - mm(37.5), { fill: '#ffffff' })
  p.text(mm(3), mm(4.5), 'ÜTOPYA CUMHURİYETİ / REPUBLIC OF UTOPIA', { size: pt(6.5), kind: 'heading', bold: true, color: '#7a2e12' })
  p.text(mm(3), mm(8), 'KİMLİK KARTI / IDENTITY CARD', { size: pt(5.5), kind: 'heading', color: '#7a2e12' })
  p.rect(mm(62), mm(5.2), mm(21), mm(5), { stroke: '#c0392b', lw: 3 })
  p.text(mm(63.3), mm(9), 'SPECIMEN', { size: pt(7.5), kind: 'heading', color: '#c0392b', bold: true })
  p.silhouette(mm(3), mm(10.5), mm(18), mm(20))
  const field = (x, yy, label, value) => {
    p.text(x, yy, label, { size: L, kind: 'label', color: '#4a3a32' })
    p.text(x, yy + mm(2.8), value, { size: V, kind: 'value' })
  }
  const c1 = mm(23.5)
  const c2 = mm(55)
  field(c1, mm(12.5), 'Soyadı / Surname', person.surname)
  field(c2, mm(12.5), 'Seri No / Document No', person.number)
  field(c1, mm(18.5), 'Adı / Given name(s)', person.given)
  field(c2, mm(18.5), 'Cinsiyeti / Sex', 'K / F')
  field(c1, mm(24.5), 'Doğum Tarihi / Date of birth', '14.02.1995')
  field(c2, mm(24.5), 'Son Geçerlilik / Valid until', '13.08.2033')
  p.text(mm(3), mm(33.3), 'Doğum yeri: Şirinçağıl, Gölçeşme   Uyruğu / Nationality: UTO', { size: L, kind: 'text' })
  p.text(mm(3), mm(36.1), 'Türkçe: ç ğ ı İ ö ş ü  Ç Ğ I i Ö Ş Ü', { size: L, kind: 'text' })
  // MRZ: three lines, 30 characters at 2.54 mm pitch
  drawMrz(p, mrz, { x: mm(4.5), yFirst: mm(42.6), pitch: (2.54 / 25.4) * DPI, lineGap: mm(4.6) })
  return {
    name: 'id-td1',
    page: p,
    meta: {
      document: 'Fictional identity card (ICAO 9303 TD1), issuing state UTOPIA (UTO), Turkish/English labels',
      mrz: { format: 'TD1', lines: mrz },
      fields: {
        documentType: 'ID',
        issuingState: 'UTO',
        documentNumber: person.number,
        surname: person.surname,
        surnameLatin: mrzName(person.surname),
        givenNames: person.given,
        givenNamesLatin: mrzName(person.given).replace(/</g, ' '),
        nationality: 'UTO',
        dateOfBirth: '1995-02-14',
        sex: 'F',
        dateOfExpiry: '2033-08-13'
      }
    }
  }
}

function invoice() {
  // A4 width, upper ~60 % of the page, 300 dpi
  const W = mm(210)
  const H = mm(150)
  const p = new Page(W, H, '#ffffff')
  const x0 = mm(14)
  const S = pt(9)
  p.text(x0, mm(16), 'СЧЁТ-ФАКТУРА № 0417/26 от 14.03.2026', { size: pt(14), kind: 'heading', bold: true })
  p.text(x0, mm(23), 'FATURA No: UTO-2026-000417   Tarih: 14.03.2026   Vade: 13.04.2026', { size: pt(10), kind: 'heading' })
  p.text(mm(150), mm(16), 'SPECIMEN / ÖRNEK', { size: pt(10), kind: 'heading', color: '#c0392b', bold: true })

  p.text(x0, mm(32), 'Продавец: ООО «Северный Ветер», ИНН 7700000417, г. Новоград, ул. Полевая, д. 12', { size: S })
  p.text(x0, mm(37), 'Satıcı: Örnek Dağıtım Ticaret A.Ş., Vergi No: 0004170417, Gölçeşme Mah. Işık Sok. No: 7', { size: S })
  p.text(x0, mm(42), 'Покупатель / Alıcı: Utopia Lojistik Hizmetleri Ltd. Şti., Çağlayan Cad. 19, Şirinçağıl', { size: S })

  // table
  const cols = [mm(14), mm(24), mm(106), mm(126), mm(142), mm(168), mm(196)]
  const head = ['№', 'Наименование / Ürün adı', 'Кол-во', 'Ед.', 'Цена', 'Сумма']
  const head2 = ['', '', 'Miktar', 'Birim', 'Fiyat', 'Tutar']
  const rows = [
    ['1', 'Бумага офисная А4, 80 г/м² (500 л.)', '24', 'пач.', '412,50', '9 900,00'],
    ['2', 'Kâğıt havlu, çift katlı (12 rulo)', '6', 'koli', '1 185,00', '7 110,00'],
    ['3', 'Картридж лазерный ЧБ, 3 000 стр.', '3', 'шт.', '4 870,00', '14 610,00'],
    ['4', 'Şeffaf dosya, delikli (100 adet)', '15', 'paket', '96,40', '1 446,00'],
    ['5', 'Услуги доставки по городу', '1', 'усл.', '2 500,00', '2 500,00'],
    ['6', 'Güvenlik etiketi, numaralı', '250', 'adet', '3,15', '787,50']
  ]
  const rowH = mm(7)
  let ty = mm(48)
  const tableTop = ty
  const headH = mm(10)
  p.rect(cols[0], ty, cols[6] - cols[0], headH, { fill: '#eef1f5' })
  const right = (i) => i >= 2 && i !== 3
  const cellText = (i, yy, s, opts) => {
    if (!s) return
    p.ctx.font = `${opts.size}px ${SANS}`
    const w = p.ctx.measureText(s).width
    const x = right(i) ? cols[i + 1] - mm(1.5) - w : cols[i] + mm(1.5)
    p.text(x, yy, s, opts)
  }
  head.forEach((h, i) => cellText(i, ty + mm(4.3), h, { size: pt(8), kind: 'label' }))
  head2.forEach((h, i) => cellText(i, ty + mm(8.4), h, { size: pt(7), kind: 'label', color: '#444' }))
  ty += headH
  for (const r of rows) {
    r.forEach((c, i) => cellText(i, ty + mm(4.9), c, { size: pt(8), kind: 'value' }))
    ty += rowH
  }
  const tableBottom = ty
  for (const x of cols) p.line(x, tableTop, x, tableBottom, '#555', 2)
  p.line(cols[0], tableTop, cols[6], tableTop, '#555', 2)
  p.line(cols[0], tableTop + headH, cols[6], tableTop + headH, '#555', 2)
  for (let k = 1; k <= rows.length; k++) p.line(cols[0], tableTop + headH + k * rowH, cols[6], tableTop + headH + k * rowH, '#999', 1)

  let y = tableBottom + mm(7)
  const tot = (label, val) => {
    p.ctx.font = `${pt(9)}px ${SANS}`
    const w = p.ctx.measureText(val).width
    p.text(mm(110), y, label, { size: pt(9), kind: 'text' })
    p.text(cols[6] - mm(1.5) - w, y, val, { size: pt(9), kind: 'value' })
    y += mm(5)
  }
  tot('Итого без НДС / Ara toplam:', '36 353,50')
  tot('НДС 20% / KDV %20:', '7 270,70')
  tot('Всего к оплате / Genel toplam:', '43 624,20')

  y += mm(2)
  p.text(x0, y, 'IBAN: TR00 1234 5678 9012 3456 7890 12   БИК 000000417   Banka: Örnek Katılım Bankası', { size: pt(8) })
  y += mm(6)
  const small = [
    'Оплата производится в течение 30 (тридцати) календарных дней с даты выставления счёта. При просрочке начисляется',
    'пеня 0,1% от суммы задолженности за каждый день. Товар получен в полном объёме, претензий по количеству нет.',
    'Ödeme, fatura tarihinden itibaren 30 gün içinde yapılmalıdır. Gecikme halinde günlük %0,1 faiz uygulanır. İtirazlar',
    'fatura tebliğinden itibaren 8 gün içinde yazılı olarak bildirilmelidir. Bu belge örnektir; geçerli bir fatura değildir.'
  ]
  for (const s of small) {
    p.text(x0, y, s, { size: pt(6.5), kind: 'small' })
    y += mm(3.4)
  }
  y += mm(1)
  p.text(x0, y, 'Мелкий шрифт 6 pt: счёт № 0417/26, дата 14.03.2026, сумма 43 624,20 ₽ — Küçük yazı: ğüşıöç İĞÜŞÖÇ', { size: pt(6), kind: 'small' })
  return {
    name: 'invoice-ru-tr',
    page: p,
    meta: {
      document: 'Fictional invoice, Russian and Turkish text, table and 6-6.5 pt small print',
      fields: {
        invoiceNumberRu: '0417/26',
        invoiceNumberTr: 'UTO-2026-000417',
        date: '2026-03-14',
        dueDate: '2026-04-13',
        subtotal: '36 353,50',
        vat: '7 270,70',
        total: '43 624,20'
      }
    }
  }
}

// ---------------------------------------------------------------- scan simulation
function grey(ctx, w, h) {
  return ctx.getImageData(0, 0, w, h)
}

function gaussianBlur(img, sigma) {
  if (sigma <= 0) return img
  const { width: w, height: h, data } = img
  const r = Math.ceil(sigma * 2.5)
  const k = []
  let ks = 0
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma))
    k.push(v)
    ks += v
  }
  for (let i = 0; i < k.length; i++) k[i] /= ks
  const tmp = new Float32Array(w * h * 3)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 3; c++) {
        let s = 0
        for (let i = -r; i <= r; i++) {
          const xx = Math.min(w - 1, Math.max(0, x + i))
          s += data[(y * w + xx) * 4 + c] * k[i + r]
        }
        tmp[(y * w + x) * 3 + c] = s
      }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 3; c++) {
        let s = 0
        for (let i = -r; i <= r; i++) {
          const yy = Math.min(h - 1, Math.max(0, y + i))
          s += tmp[(yy * w + x) * 3 + c] * k[i + r]
        }
        data[(y * w + x) * 4 + c] = s
      }
  return img
}

// Renders a variant: scale, rotate about the centre, grey paper, blur, noise. Returns canvas + transform.
function variant(page, { scale = 1, angleDeg = 0, paper = 255, blur = 0, noise = 0, seed = 1 }) {
  const w = Math.round(page.w * scale)
  const h = Math.round(page.h * scale)
  const c = createCanvas(w, h)
  const ctx = c.getContext('2d')
  ctx.fillStyle = `rgb(${paper},${paper},${paper - 4})`
  ctx.fillRect(0, 0, w, h)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  const a = (angleDeg * Math.PI) / 180
  ctx.save()
  ctx.translate(w / 2, h / 2)
  ctx.rotate(a)
  ctx.scale(scale, scale)
  ctx.translate(-page.w / 2, -page.h / 2)
  // multiply the page onto the paper tone so white becomes grey
  ctx.globalCompositeOperation = 'multiply'
  ctx.drawImage(page.canvas, 0, 0)
  ctx.restore()
  let img = grey(ctx, w, h)
  img = gaussianBlur(img, blur)
  if (noise) {
    const rnd = mulberry32(seed)
    const d = img.data
    for (let i = 0; i < d.length; i += 4) {
      // approx. normal noise (sum of uniforms), same on all channels
      const n = (rnd() + rnd() + rnd() - 1.5) * 2 * noise
      for (let ch = 0; ch < 3; ch++) d[i + ch] = Math.max(0, Math.min(255, d[i + ch] + n))
    }
  }
  ctx.putImageData(img, 0, 0)
  const map = (x, y) => {
    const dx = (x - page.w / 2) * scale
    const dy = (y - page.h / 2) * scale
    return [w / 2 + dx * Math.cos(a) - dy * Math.sin(a), h / 2 + dx * Math.sin(a) + dy * Math.cos(a)]
  }
  return { canvas: c, w, h, map }
}

function mapBox(map, [x0, y0, x1, y1]) {
  const pts = [map(x0, y0), map(x1, y0), map(x1, y1), map(x0, y1)]
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((v) => Math.round(v))
}

// ---------------------------------------------------------------- output
const VARIANTS = [
  { suffix: '', fmt: 'png', opts: {}, describe: 'clean, 300 dpi' },
  {
    suffix: '.scan',
    fmt: 'jpeg',
    quality: 55,
    opts: { angleDeg: 1.6, paper: 226, blur: 1.1, noise: 9 },
    describe: 'scan-like: 1.6° rotation, blur sigma 1.1 px, grey paper, noise, JPEG q55, 300 dpi'
  },
  {
    suffix: '.lowres',
    fmt: 'jpeg',
    quality: 70,
    opts: { scale: 0.5, angleDeg: -1.1, paper: 236, blur: 0.6, noise: 5 },
    describe: 'low resolution: 150 dpi, -1.1° rotation, slight blur, grey paper, noise, JPEG q70'
  }
]

mkdirSync(outDir, { recursive: true })
for (const f of readdirSync(outDir)) rmSync(join(outDir, f))

const specimens = [passport(), idCard(), invoice()]
let total = 0
specimens.forEach((spec, si) => {
  VARIANTS.forEach((v, vi) => {
    const r = variant(spec.page, { ...v.opts, seed: 1000 + si * 10 + vi })
    const ext = v.fmt === 'png' ? 'png' : 'jpg'
    const file = `${spec.name}${v.suffix}.${ext}`
    const buf = v.fmt === 'png' ? r.canvas.toBuffer('image/png') : r.canvas.toBuffer('image/jpeg', v.quality)
    writeFileSync(join(outDir, file), buf)
    const scale = v.opts.scale ?? 1
    const truth = {
      image: file,
      specimen: spec.name,
      variant: v.describe,
      widthPx: r.w,
      heightPx: r.h,
      dpi: Math.round(DPI * scale),
      ...spec.meta,
      // lines in reading order of drawing; bbox = [x0, y0, x1, y1] in this image's pixels (axis-aligned
      // box of the rotated glyph box)
      lines: spec.page.lines.map((l) => ({
        text: l.text,
        kind: l.kind,
        sizePt: l.sizePt,
        bbox: mapBox(r.map, l.bbox),
        words: l.words.map((w) => ({ text: w.text, bbox: mapBox(r.map, w.bbox) }))
      }))
    }
    const json = JSON.stringify(truth, null, 1) + '\n'
    writeFileSync(join(outDir, `${spec.name}${v.suffix}.truth.json`), json)
    total += buf.length + Buffer.byteLength(json)
    console.log(`${file.padEnd(28)} ${r.w}x${r.h}  ${(buf.length / 1024).toFixed(0)} KB`)
  })
})
console.log(`MRZ font: ${monoPath}`)
console.log(`total ${(total / 1024 / 1024).toFixed(2)} MB in ${outDir}`)
