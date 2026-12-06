# ocr — OCR result model and pure helpers

Pure TypeScript (strict, ES modules): no DOM, no Node, no React. Inputs are never mutated. The engine (renderer worker) produces an `OcrPageResult`; the OCR window and, later, the PDF text layer use these helpers.

## Model and coordinates

`types.ts` holds the shared contract: `OcrPageResult { imageWidth, imageHeight, pointsPerPixel?, lines }`, `OcrLine { text, box, words, confidence }`, `OcrWord { text, box, confidence }`. Boxes are axis-aligned image pixels, top-left origin, y down. The image is the page as the user sees it (after /Rotate and CropBox), so `box × pointsPerPixel` gives the **visual PDF points** of `src/core/pdf-edit` (see `coords.ts` there). `lines` are in reading order.

Items are referenced as `OcrItemRef { line, word? }` (a whole line when `word` is absent). For `Set<string>` selections use `ocrItemKey(ref)` → `"3"` / `"3:2"` and `parseOcrItemKey`. Helpers that take items accept either form.

## API

```ts
// geometry.ts
unionBoxes(boxes): OcrBox | null;  intersectBoxes(a, b): OcrBox | null
scaleBox(b, sx, sy = sx); inflateBox(b, d); boxContains(b, x, y, tolerance = 0); boxArea; boxCenter
pixelBoxToPoints(b, pointsPerPixel); pointsBoxToPixels(b, pointsPerPixel); pageSizeInPoints(result)
hitTest(lines, x, y, tolerance = 0): OcrItemRef | null      // smallest word, else smallest line
itemsInRect(lines, rect, minCoverage = 0.5): OcrItemRef[]   // rubber-band selection
itemBox(lines, ref): OcrBox | null

// reading-order.ts — for engines that return unordered boxes
groupWordsIntoLines(words, { gutterFactor?, wordGapFactor? }): OcrLine[]
orderLines(lines, options): OcrLine[];  lineFromWords(words): OcrLine

// text.ts
ocrPageText(result, { newline?: '\n' | '\r\n', blockSeparators?, blockGapFactor? }): string
ocrSelectionText(result, items, { newline? }): string       // reading order; words ' ', lines newline
searchOcr(result, query, { maxMatches? }): { line, start, end, words }[]
foldForSearch(s); foldWithMap(s); ocrWordRanges(line)

// mrz.ts
findMrz(lines: (string | OcrLine)[], { today? }): MrzResult | null   // any order, other text around
parseMrz(lines, { today? }): MrzResult | null                         // given MRZ lines in order
mrzCheckDigit(data): number | null;  normalizeMrzLine(raw);  MRZ_LINE_LENGTH
```

**Reading order.** Words are chained into line fragments left to right (each word compared with the last word of a fragment, so skewed lines group), split at wide gaps. Fragments are ordered by a recursive XY cut: a vertical gutter wider than `gutterFactor` (1.2) × median line height with two or more lines on two sides splits columns; otherwise horizontal gaps split bands, and bands that together still show a gutter stay together, so baseline-aligned columns are not interleaved while a full-width heading still comes first. Limitation: a key/value table with a wide empty gap reads as two columns.

**Search.** Case-insensitive and diacritic-tolerant: `İ I ı i` all match, `ё` = `е` (`й` stays distinct), `ç ş ğ ö ü` = `c s g o u`, whitespace runs collapse. Ranges are in `line.text`; `words` are the overlapping word indices.

## MRZ (ICAO Doc 9303)

Formats: TD3 (2×44 passport), TD2 (2×36), TD1 (3×30 ID card), MRV-A (2×44 visa), MRV-B (2×36 visa). The result carries every field (with TD1/TD2 long-number overflow), each check digit's validity, `valid`, the corrected `lines` (with source line index, raw text and corrected positions) and, per field, the corrected-line range plus the source line and raw-text range for highlighting.

Dates: `raw` YYMMDD and `iso`. Expiry is 20YY. Birth is 20YY unless that date is after `today` (option, `Date` or `YYYY-MM-DD`, default the current date), then 19YY.

Repair, in order: normalisation (spaces, case, Cyrillic/Greek look-alikes, `« ‹ ( { [` → `<`); line length fixed to the format (fillers inserted or removed, `«` expanded to `<<`, or one arbitrary edit); field-type mapping (letters in digit positions, digits in letter positions); filler look-alikes `K C L` in name and number tails; then confusions `0/O 1/I/L 8/B 5/S 2/Z 6/G` in alphanumeric fields are tried against the check digits (at most 2 per check, 1 for visas), preferring the unchanged text, then the most plausible change. The best line combination is chosen by passing check digits, then fewest corrections.

Limits worth knowing:
- Some confusions are invisible to check digits because the values are equal mod 10: `K`/`<`/`0`/`A`, `L`/`1`, `G`/`6`. These are decided by priors (a `K` before trailing fillers is a filler; `L`/`G` between digits are `1`/`6`).
- A repaired value that passes its check digit is likely, not certain. `MrzLine.corrected` lists every changed position so the UI can mark them.
- The TD3/TD2 composite check does not independently confirm the document or personal number (its weights line up with theirs).
- Out of scope: the Russian internal passport zone and other non-ICAO zones (e.g. the old French 2×36 ID card). Such text is either not found or comes back with `valid: false`.

## Planned invisible text layer

The OCR result will be written into the PDF as invisible text (render mode 3) so the page becomes searchable and selectable. That needs, per word: text, box in visual points (`pixelBoxToPoints`), and the page's visual→user transform from `pdf-edit/coords.ts`. Glyph widths are scaled horizontally so each word fills its box. The font must cover Latin, Turkish and Cyrillic (bundled Noto Sans). Word boxes should be tight and in reading order, which this model already provides.
