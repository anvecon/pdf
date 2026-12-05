/**
 * Main-side save to folder (src/main/scan/files.ts) against a real temp
 * folder: allowed folders, no overwrite, no traversal, all-or-nothing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ScanFileError,
  ScanFolderStore,
  childPath,
  matchesFormat,
  parseFolder,
  previewScanFileNames,
  resolveScanFolder,
  writeScanFiles,
} from '../../src/main/scan/files.ts';
import { PAGE_JPEG } from './fake-escl.ts';

const PDF = new TextEncoder().encode('%PDF-1.7\n%test\n');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'anvecon-scan-'));
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    assert.ok(err instanceof ScanFileError, String(err));
    return err.code;
  }
  return 'no error';
}

test('resolveScanFolder: default folder, allowed folders, missing folder, relative paths', async () => {
  const root = tempDir();
  try {
    const def = join(root, 'Documents');
    const chosen = join(root, 'Chosen');
    const other = join(root, 'Other');
    for (const d of [def, chosen, other]) mkdirSync(d);
    const store = new ScanFolderStore(join(root, 'ud', 'scan-folders.json'));
    await store.add(chosen);
    const allowed = (f: string) => store.has(f);
    assert.equal(await resolveScanFolder('', def, allowed), def);
    assert.equal(await resolveScanFolder(def, def, allowed), def);
    assert.equal(await resolveScanFolder(chosen, def, allowed), chosen);
    assert.equal(await resolveScanFolder(join(chosen, '.'), def, allowed), chosen);
    assert.equal(await code(resolveScanFolder(other, def, allowed)), 'scan.folderNotAllowed');
    assert.equal(await code(resolveScanFolder('relative/dir', def, allowed)), 'scan.invalidRequest');
    assert.equal(await code(resolveScanFolder(42, def, allowed)), 'scan.invalidRequest');
    assert.equal(await code(resolveScanFolder('C:\\x\u0000', def, allowed)), 'scan.invalidRequest');
    // Allowed but gone, or a file instead of a folder.
    rmSync(chosen, { recursive: true });
    assert.equal(await code(resolveScanFolder(chosen, def, allowed)), 'scan.folderNotFound');
    writeFileSync(chosen, 'x');
    assert.equal(await code(resolveScanFolder(chosen, def, allowed)), 'scan.folderNotFound');
    // The store survives a restart (new instance reads the file).
    const again = new ScanFolderStore(join(root, 'ud', 'scan-folders.json'));
    assert.equal(await again.has(chosen), true);
    assert.equal(await again.has(other), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('childPath rejects anything that is not a direct child', () => {
  const dir = tempDir();
  try {
    assert.equal(childPath(dir, 'Scan.pdf'), join(dir, 'Scan.pdf'));
    for (const bad of ['../Scan.pdf', '..\\Scan.pdf', 'sub/Scan.pdf', 'sub\\Scan.pdf', '..', '.', '']) {
      assert.throws(() => childPath(dir, bad), ScanFileError, bad);
    }
    assert.equal(parseFolder('relative'), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('plain "Scan" PDF: second and third saves get (2), (3); nothing is overwritten', async () => {
  const dir = tempDir();
  try {
    const first = await writeScanFiles(dir, 'Scan', 'pdf', [PDF]);
    const second = await writeScanFiles(dir, 'Scan', 'pdf', [new TextEncoder().encode('%PDF-1.7\n%second\n')]);
    const third = await writeScanFiles(dir, 'Scan', 'pdf', [PDF]);
    assert.deepEqual([first, second, third], [[join(dir, 'Scan.pdf')], [join(dir, 'Scan (2).pdf')], [join(dir, 'Scan (3).pdf')]]);
    assert.equal(readFileSync(join(dir, 'Scan.pdf'), 'latin1'), '%PDF-1.7\n%test\n');
    assert.equal(readFileSync(join(dir, 'Scan (2).pdf'), 'latin1'), '%PDF-1.7\n%second\n');
    assert.deepEqual(await previewScanFileNames(dir, 'Scan', 'pdf', 1), ['Scan (4).pdf']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('per-page JPEG: numbered from 1, a later run continues; bytes written unchanged', async () => {
  const dir = tempDir();
  try {
    assert.deepEqual(await previewScanFileNames(dir, 'Scan', 'jpeg', 2), ['Scan 1.jpg', 'Scan 2.jpg']);
    const run1 = await writeScanFiles(dir, 'Scan', 'jpeg', [PAGE_JPEG, PAGE_JPEG]);
    assert.deepEqual(run1, [join(dir, 'Scan 1.jpg'), join(dir, 'Scan 2.jpg')]);
    assert.deepEqual(new Uint8Array(readFileSync(run1[0]!)), PAGE_JPEG);
    assert.deepEqual(await previewScanFileNames(dir, 'Scan', 'jpeg', 2), ['Scan 3.jpg', 'Scan 4.jpg']);
    const run2 = await writeScanFiles(dir, 'Scan', 'jpeg', [PAGE_JPEG]);
    assert.deepEqual(run2, [join(dir, 'Scan 3.jpg')]);
    // A file someone else created with a "free" number is skipped, not replaced.
    writeFileSync(join(dir, 'Scan 4.jpg'), 'keep');
    const run3 = await writeScanFiles(dir, 'Scan', 'png', [PNG]);
    assert.deepEqual(run3, [join(dir, 'Scan 1.png')]);
    const run4 = await writeScanFiles(dir, 'Scan', 'jpeg', [PAGE_JPEG]);
    assert.deepEqual(run4, [join(dir, 'Scan 5.jpg')]);
    assert.equal(readFileSync(join(dir, 'Scan 4.jpg'), 'utf8'), 'keep');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('dated template twice in the same minute: the second file gets a suffix', async () => {
  const dir = tempDir();
  try {
    const name = 'Scan 2026-01-05 09-07';
    assert.deepEqual(await writeScanFiles(dir, name, 'pdf', [PDF]), [join(dir, `${name}.pdf`)]);
    assert.deepEqual(await writeScanFiles(dir, name, 'pdf', [PDF]), [join(dir, `${name} (2).pdf`)]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('hostile names stay inside the folder with a fixed extension', async () => {
  const root = tempDir();
  try {
    const dir = join(root, 'out');
    mkdirSync(dir);
    const names = ['../escape', '..\\escape', '/etc/passwd', 'C:\\Windows\\x', 'CON', 'nul.txt', 'a'.repeat(400), 'trail...   ', '..', 'x.exe'];
    for (const n of names) await writeScanFiles(dir, n, 'pdf', [PDF]);
    const written = readdirSync(dir).sort();
    assert.equal(written.length, names.length);
    for (const f of written) {
      assert.ok(f.endsWith('.pdf'), f);
      assert.ok(!f.includes('/') && !f.includes('\\'), f);
      assert.ok(f.length <= 150 + ' (99).pdf'.length, f);
    }
    assert.ok(written.includes('_CON.pdf'));
    assert.ok(written.includes('_nul.txt.pdf'));
    assert.ok(written.includes('trail.pdf'));
    assert.ok(written.includes('x.exe.pdf'));
    assert.deepEqual(readdirSync(root), ['out']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('invalid requests: wrong bytes for the format, several PDFs, bad format, nothing left behind', async () => {
  const dir = tempDir();
  try {
    assert.equal(await code(writeScanFiles(dir, 'Scan', 'pdf', [PAGE_JPEG])), 'scan.invalidRequest');
    assert.equal(await code(writeScanFiles(dir, 'Scan', 'jpeg', [PAGE_JPEG, PDF])), 'scan.invalidRequest');
    assert.equal(await code(writeScanFiles(dir, 'Scan', 'pdf', [PDF, PDF])), 'scan.invalidRequest');
    assert.equal(await code(writeScanFiles(dir, 'Scan', 'exe', [PDF])), 'scan.invalidRequest');
    assert.equal(await code(writeScanFiles(dir, 'Scan', 'pdf', [])), 'scan.invalidRequest');
    assert.equal(await code(writeScanFiles(dir, 'Scan', 'pdf', ['%PDF-'])), 'scan.invalidRequest');
    assert.equal(await code(writeScanFiles(dir, 7, 'pdf', [PDF])), 'scan.invalidRequest');
    assert.equal(await code(previewScanFileNames(dir, 'Scan', 'pdf', 0)), 'scan.invalidRequest');
    assert.deepEqual(readdirSync(dir), []);
    assert.equal(matchesFormat(PNG, 'png'), true);
    assert.equal(matchesFormat(PNG, 'jpeg'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a failing save removes the files it already wrote', async () => {
  const root = tempDir();
  try {
    const gone = join(root, 'gone');
    mkdirSync(gone);
    rmSync(gone, { recursive: true });
    assert.equal(await code(writeScanFiles(gone, 'Scan', 'jpeg', [PAGE_JPEG])), 'scan.writeFailed');
    assert.deepEqual(readdirSync(root), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
