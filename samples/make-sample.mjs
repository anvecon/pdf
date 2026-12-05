// Generates samples/sample.pdf: a multi-page test document (mixed sizes, rotation, text).
import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const out = join(dirname(fileURLToPath(import.meta.url)), 'sample.pdf')
const pdf = await PDFDocument.create()
pdf.setTitle('Anvecon PDF sample')
const font = await pdf.embedFont(StandardFonts.Helvetica)
const bold = await pdf.embedFont(StandardFonts.HelveticaBold)

const A4 = [595.28, 841.89]
const sizes = [A4, A4, A4, [841.89, 595.28], A4, [612, 792], A4, A4, A4, A4, A4, A4]

sizes.forEach(([w, h], i) => {
  const page = pdf.addPage([w, h])
  const n = i + 1
  page.drawRectangle({ x: 30, y: h - 110, width: w - 60, height: 80, color: rgb(0.15, 0.39, 0.92) })
  page.drawText(`Page ${n} / ${sizes.length}`, { x: 50, y: h - 80, size: 28, font: bold, color: rgb(1, 1, 1) })
  page.drawText(`Size ${Math.round(w)} x ${Math.round(h)} pt`, { x: 50, y: h - 140, size: 12, font })
  for (let line = 0; line < 30; line++) {
    page.drawText(`Line ${line + 1}: The quick brown fox jumps over the lazy dog. Search word: anvecon${n}`, {
      x: 50,
      y: h - 180 - line * 18,
      size: 11,
      font,
      color: rgb(0.2, 0.2, 0.2)
    })
    if (h - 180 - line * 18 < 60) break
  }
  page.drawCircle({ x: w - 90, y: 90, size: 40, borderColor: rgb(0.9, 0.3, 0.1), borderWidth: 3 })
  if (n === 6) page.setRotation(degrees(90))
})

writeFileSync(out, await pdf.save())
console.log('wrote', out)
