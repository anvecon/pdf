// npm run store:assets [brandDir]: renders the MSIX visual assets into build/appx/ from the brand
// SVGs (default ../_shared/brand/anvecon-pdf, or ANVECON_BRAND_DIR). Same approach as the brand's
// tools/render.mjs: Edge headless draws each SVG on a canvas and returns PNGs via --dump-dom.
// No dependencies. The PNGs are committed, so `npm run dist:store` does not need the brand folder.
//
// Which artwork where:
// - full-colour app icon (app.svg; app-small.svg at 16-24 px): Square44x44Logo (scale-*, targetsize-*,
//   altform-unplated, altform-lightunplated) and StoreLogo; these show without a plate (taskbar,
//   Start list, Explorer, Store, App Installer);
// - white glyph (app.svg without its blue tile) on a transparent background: the tiles and the splash
//   screen, which Windows draws on the BackgroundColor plate (#2B37B0, electron-builder.yml);
// - PDF file icon (file.svg): FileIcon, the .pdf file type association icon.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const brand = resolve(process.argv[2] ?? process.env.ANVECON_BRAND_DIR ?? join(repo, '..', '_shared', 'brand', 'anvecon-pdf'))
const outDir = join(repo, 'build', 'appx')
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

const svgText = (name) => readFileSync(join(brand, name), 'utf8')
const dataUrl = (svg) => 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
const appSvg = svgText('app.svg')
// The glyph: app.svg without its first <rect> (the gradient tile); the badge's blue letters stay.
const glyphSvg = appSvg.replace(/<rect\b[^>]*fill="url\(#t\)"[^>]*\/>/, '')
if (glyphSvg === appSvg) throw new Error('app.svg: tile <rect fill="url(#t)"> not found; update make-appx-assets.mjs')
const SRC = {
  app: dataUrl(appSvg),
  small: dataUrl(svgText('app-small.svg')),
  glyph: dataUrl(glyphSvg),
  file: dataUrl(svgText('file.svg'))
}
/** Full-colour icon for a pixel size: the small-size variant up to 24 px, as in the .ico files. */
const iconFor = (px) => (px <= 24 ? 'small' : 'app')

const SCALES = [100, 125, 150, 200, 400]
const TARGET_SIZES = [16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 256]
const jobs = []
/** One PNG: `src` drawn as a square of side `side` (default: fills the height), centred on w x h. */
function job(name, w, h, src, side = h) {
  jobs.push({ name, w, h, src, side: Math.round(side) })
}
const scaled = (base, scale) => Math.round((base * scale) / 100)

for (const s of SCALES) {
  const px = scaled(44, s)
  job(`Square44x44Logo.scale-${s}.png`, px, px, iconFor(px))
  job(`StoreLogo.scale-${s}.png`, scaled(50, s), scaled(50, s), 'app')
  job(`Square150x150Logo.scale-${s}.png`, scaled(150, s), scaled(150, s), 'glyph', scaled(150, s) * 0.66)
  job(`Wide310x150Logo.scale-${s}.png`, scaled(310, s), scaled(150, s), 'glyph', scaled(150, s) * 0.66)
  job(`LargeTile.scale-${s}.png`, scaled(310, s), scaled(310, s), 'glyph', scaled(310, s) * 0.5)
  job(`SmallTile.scale-${s}.png`, scaled(71, s), scaled(71, s), 'glyph', scaled(71, s) * 0.8)
  job(`SplashScreen.scale-${s}.png`, scaled(620, s), scaled(300, s), 'glyph', scaled(300, s) * 0.66)
}
for (const s of [100, 200]) job(`FileIcon.scale-${s}.png`, scaled(44, s), scaled(44, s), 'file')
for (const t of TARGET_SIZES) {
  for (const suffix of ['', '_altform-unplated', '_altform-lightunplated']) {
    job(`Square44x44Logo.targetsize-${t}${suffix}.png`, t, t, iconFor(t))
    job(`FileIcon.targetsize-${t}${suffix}.png`, t, t, 'file')
  }
}

const page = `<!doctype html><html><body><pre id="o"></pre><script>
const SRC=${JSON.stringify(SRC)};const JOBS=${JSON.stringify(jobs)};
const load=(u)=>new Promise((ok,err)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=err;i.src=u});
(async()=>{const img={};for(const k in SRC)img[k]=await load(SRC[k]);const out=[];
for(const j of JOBS){const c=document.createElement('canvas');c.width=j.w;c.height=j.h;const x=c.getContext('2d');
x.imageSmoothingQuality='high';x.clearRect(0,0,j.w,j.h);
x.drawImage(img[j.src],Math.round((j.w-j.side)/2),Math.round((j.h-j.side)/2),j.side,j.side);
out.push(j.name+' '+c.toDataURL('image/png').split(',')[1]);}
document.getElementById('o').textContent=out.join('\\n');})();
</script></body></html>`

const work = mkdtempSync(join(tmpdir(), 'appx-assets-'))
try {
  const html = join(work, 'render.html')
  writeFileSync(html, page)
  const profile = join(work, 'profile')
  const dom = execFileSync(
    edge,
    ['--headless=new', '--disable-gpu', '--virtual-time-budget=10000', `--user-data-dir=${profile}`, '--dump-dom', pathToFileURL(html).href],
    { encoding: 'utf8', maxBuffer: 256 << 20 }
  )
  const m = dom.match(/<pre id="o">([\s\S]*?)<\/pre>/)
  if (!m || !m[1].trim()) throw new Error('Edge returned no images')
  mkdirSync(outDir, { recursive: true })
  for (const f of readdirSync(outDir)) if (f.endsWith('.png')) rmSync(join(outDir, f))
  let count = 0
  for (const line of m[1].trim().split('\n')) {
    const [name, b64] = line.split(' ')
    writeFileSync(join(outDir, name), Buffer.from(b64, 'base64'))
    count++
  }
  if (count !== jobs.length) throw new Error(`expected ${jobs.length} images, got ${count}`)
  console.log(`${count} assets in ${outDir}`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
