// npm run dist:store: builds the Microsoft Store package (MSIX, electron-builder's appx target, x64)
// from a clean `git archive` export of HEAD, so uncommitted work in the tree (yours or another
// agent's) never ends up in the package. The package lands in release/.
//
// - Package identity: build/store-identity.json (working-tree copy; see the _readme in it).
// - node_modules: the export gets a junction to this repo's node_modules (nothing is installed).
// - Unsigned: the Store signs at ingestion. Installing it locally needs a test signature; see
//   docs/store/README.md.
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()

// ---- Identity ---------------------------------------------------------------------------------
const identityFile = join(repo, 'build', 'store-identity.json')
const identity = JSON.parse(readFileSync(identityFile, 'utf8'))
const KEYS = ['identityName', 'publisher', 'publisherDisplayName', 'applicationId']
for (const key of KEYS) {
  if (typeof identity[key] !== 'string' || identity[key].trim() === '') {
    console.error(`build/store-identity.json: "${key}" is missing or empty`)
    process.exit(1)
  }
}
if (!/^CN=/.test(identity.publisher)) {
  console.error('build/store-identity.json: "publisher" must be the whole "CN=..." string from Partner Center')
  process.exit(1)
}
const placeholder =
  KEYS.some((k) => identity[k].startsWith('PLACEHOLDER')) || identity.publisher === 'CN=00000000-0000-0000-0000-000000000000'

// ---- Clean export -------------------------------------------------------------------------------
const head = git('rev-parse', '--short', 'HEAD')
const dirty = git('status', '--porcelain')
if (dirty) {
  console.warn('Note: the working tree has uncommitted changes; they are NOT in this build (it uses HEAD ' + head + ').')
}
if (git('status', '--porcelain', '--', 'build/store-identity.json')) {
  console.warn('Note: build/store-identity.json has uncommitted changes; the build uses the working-tree values.')
}

const exportDir = mkdtempSync(join(tmpdir(), `anvecon-pdf-store-${head}-`))
const tarFile = join(exportDir, '..', `${exportDir.split(/[\\/]/).pop()}.tar`)
const modulesLink = join(exportDir, 'node_modules')
console.log('Export of HEAD ' + head + ' -> ' + exportDir)
execFileSync('git', ['archive', '--format=tar', '-o', tarFile, 'HEAD'], { cwd: repo })
// Windows' own bsdtar: a GNU tar from Git Bash earlier in PATH would read "C:" as a remote host.
const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
execFileSync(tar, ['-xf', tarFile, '-C', exportDir])
rmSync(tarFile, { force: true })
symlinkSync(join(repo, 'node_modules'), modulesLink, 'junction')

/** Removes the export; the node_modules junction first, so the repo's node_modules is never touched. */
function cleanup() {
  try {
    if (existsSync(modulesLink) || isLink(modulesLink)) rmSync(modulesLink) // removes the junction itself, not its target
  } catch (err) {
    console.error('Could not remove the node_modules junction; leaving ' + exportDir + ' in place.', err)
    return
  }
  if (isLink(modulesLink) || existsSync(modulesLink)) {
    console.error('node_modules junction still present; leaving ' + exportDir + ' in place.')
    return
  }
  if (!existsSync(join(repo, 'node_modules'))) throw new Error('repo node_modules missing after cleanup')
  rmSync(exportDir, { recursive: true, force: true })
}
function isLink(p) {
  try {
    return lstatSync(p).isSymbolicLink()
  } catch {
    return false
  }
}

let ok = false
try {
  // ---- Build out/ in the export ---------------------------------------------------------------
  const npm = spawnSync('npm', ['run', 'build'], { cwd: exportDir, stdio: 'inherit', shell: process.platform === 'win32' })
  if (npm.status !== 0) throw new Error('npm run build failed in the export')

  // ---- MSIX -----------------------------------------------------------------------------------
  const req = createRequire(join(repo, 'package.json'))
  const { build, Platform, Arch } = req('electron-builder')
  // Windows SDK 10.0.26100 tools (makeappx, makepri) from electron-builder's toolset (winCodeSign
  // 1.0.0, checksum pinned in app-builder-lib; downloaded once into its user cache). Two problems
  // with the defaults on current Windows 11 builds: the legacy winCodeSign 2.6.0 makeappx is old,
  // and makeappx.exe fails with a side-by-side error (its private AppxPackaging.dll assembly is
  // not found) when started from inside %LOCALAPPDATA%/electron-builder/Cache, while the same
  // files work from another folder. So the kit is copied into the export and passed in through
  // ELECTRON_BUILDER_WINDOWS_KITS_PATH. Only this target: the NSIS toolchain stays as it is.
  const { getWindowsKitsBundle } = req('app-builder-lib/out/toolsets/windows')
  const kit = await getWindowsKitsBundle({ winCodeSign: '1.0.0', arch: Arch.x64 })
  const kitCopy = join(exportDir, '.windows-kit')
  cpSync(kit.kit, kitCopy, { recursive: true })
  process.env.ELECTRON_BUILDER_WINDOWS_KITS_PATH = kitCopy
  const artifacts = await build({
    projectDir: exportDir,
    targets: Platform.WINDOWS.createTarget(['appx'], Arch.x64),
    // Merged over electron-builder.yml (loaded from the export). Never add a publish provider:
    // the Store build must never self-update (see src/main/index.ts).
    config: {
      appx: {
        identityName: identity.identityName,
        publisher: identity.publisher,
        publisherDisplayName: identity.publisherDisplayName,
        applicationId: identity.applicationId
      }
    },
    publish: 'never'
  })
  mkdirSync(join(repo, 'release'), { recursive: true })
  for (const file of artifacts.filter((f) => f.endsWith('.msix'))) {
    const target = join(repo, 'release', file.split(/[\\/]/).pop())
    copyFileSync(file, target)
    console.log('Store package: ' + target)
  }
  if (!readdirSync(join(repo, 'release')).some((f) => f.endsWith('.msix'))) throw new Error('no .msix produced')
  ok = true
} finally {
  cleanup()
}

if (ok && placeholder) {
  console.warn(
    '\nWARNING: build/store-identity.json still has placeholder values. This package is for inspection only;\n' +
      'Partner Center rejects it. Fill in the identity from Partner Center and run npm run dist:store again.'
  )
}
