import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  cleanFolder,
  firstExistingFolder,
  folderExists,
  folderOfFile,
  imageDialogFolder,
  openDialogFolder,
  pdfFileName,
  saveDialogPath,
  type FolderExists
} from '../../src/main/dialogFolders.ts'

const DOC_DIR = join('C:\\', 'Work', 'Contracts')
const LAST = join('C:\\', 'Users', 'u', 'Scans')
const DOCS = join('C:\\', 'Users', 'u', 'Documents')
const PICS = join('C:\\', 'Users', 'u', 'Pictures')
const GDRIVE = join('G:\\', 'My Drive', 'Offline')

/** Existence check over a fixed set of folders; records what was asked. */
function fakeExists(existing: string[]): FolderExists & { asked: string[] } {
  const asked: string[] = []
  const fn = async (folder: string): Promise<boolean> => {
    asked.push(folder)
    return existing.includes(folder)
  }
  return Object.assign(fn, { asked })
}

test('cleanFolder: only absolute, sane paths', () => {
  assert.equal(cleanFolder(DOCS), DOCS)
  assert.equal(cleanFolder(''), null)
  assert.equal(cleanFolder('relative\\dir'), null)
  assert.equal(cleanFolder(42), null)
  assert.equal(cleanFolder(null), null)
  assert.equal(cleanFolder(DOCS + '\u0000x'), null)
  assert.equal(cleanFolder('C:\\' + 'a'.repeat(2000)), null)
})

test('folderOfFile: folder of an absolute document path', () => {
  assert.equal(folderOfFile(join(DOC_DIR, 'a.pdf')), DOC_DIR)
  assert.equal(folderOfFile('a.pdf'), null)
  assert.equal(folderOfFile(null), null)
  assert.equal(folderOfFile(''), null)
})

test('open: the last chosen folder comes first, even with a document open elsewhere', async () => {
  const exists = fakeExists([DOC_DIR, LAST, DOCS])
  assert.equal(await openDialogFolder({ docPath: join(DOC_DIR, 'a.pdf'), lastFolder: LAST, documents: DOCS }, exists), LAST)
  assert.deepEqual(exists.asked, [LAST])
})

test('open: without a last folder the current document folder is used', async () => {
  const exists = fakeExists([DOC_DIR, LAST, DOCS])
  assert.equal(await openDialogFolder({ docPath: join(DOC_DIR, 'a.pdf'), lastFolder: '', documents: DOCS }, exists), DOC_DIR)
  assert.equal(await openDialogFolder({ docPath: join(DOC_DIR, 'a.pdf'), documents: DOCS }, exists), DOC_DIR)
})

test('open: a last folder that no longer exists falls back to the document folder', async () => {
  const exists = fakeExists([DOC_DIR, DOCS])
  assert.equal(await openDialogFolder({ docPath: join(DOC_DIR, 'a.pdf'), lastFolder: LAST, documents: DOCS }, exists), DOC_DIR)
  assert.deepEqual(exists.asked, [LAST, DOC_DIR])
})

test('open: without a document (or an unsaved one) the last folder is used', async () => {
  const exists = fakeExists([DOC_DIR, LAST, DOCS])
  assert.equal(await openDialogFolder({ docPath: null, lastFolder: LAST, documents: DOCS }, exists), LAST)
  assert.equal(await openDialogFolder({ lastFolder: LAST, documents: DOCS }, exists), LAST)
})

test('open: folders that no longer exist are skipped, down to Documents', async () => {
  const exists = fakeExists([DOCS])
  assert.equal(await openDialogFolder({ docPath: join(GDRIVE, 'a.pdf'), lastFolder: LAST, documents: DOCS }, exists), DOCS)
})

test('open: nothing usable leaves the choice to the OS', async () => {
  assert.equal(await openDialogFolder({ docPath: null, lastFolder: '', documents: DOCS }, fakeExists([])), undefined)
  assert.equal(await openDialogFolder({}, fakeExists([])), undefined)
})

test('a throwing or rejecting existence check counts as missing', async () => {
  const exists: FolderExists = async (folder) => {
    if (folder === DOC_DIR) throw new Error('EIO')
    if (folder === LAST) return Promise.reject(new Error('ETIMEDOUT'))
    return folder === DOCS
  }
  assert.equal(await openDialogFolder({ docPath: join(DOC_DIR, 'a.pdf'), lastFolder: 'not absolute', documents: DOCS }, exists), DOCS)
  assert.equal(await openDialogFolder({ docPath: join(DOC_DIR, 'a.pdf'), lastFolder: LAST, documents: DOCS }, exists), DOCS)
})

test('firstExistingFolder: invalid candidates are not even checked', async () => {
  const exists = fakeExists([DOCS])
  assert.equal(await firstExistingFolder([null, '', 'rel', 7, DOCS], exists), DOCS)
  assert.deepEqual(exists.asked, [DOCS])
})

test('pdfFileName: base name with .pdf', () => {
  assert.equal(pdfFileName('Scan.pdf'), 'Scan.pdf')
  assert.equal(pdfFileName('Report'), 'Report.pdf')
  assert.equal(pdfFileName('Report.PDF'), 'Report.PDF')
  assert.equal(pdfFileName(join('C:\\', 'x', 'evil.pdf')), 'evil.pdf')
  assert.equal(pdfFileName(''), 'document.pdf')
  assert.equal(pdfFileName(undefined), 'document.pdf')
  assert.equal(pdfFileName('..'), 'document.pdf')
})

test('save as: last folder plus the document name', async () => {
  const exists = fakeExists([DOC_DIR, LAST, DOCS])
  assert.equal(await saveDialogPath({ docPath: join(DOC_DIR, 'a.pdf'), fileName: 'a.pdf', lastFolder: LAST, documents: DOCS }, exists), join(LAST, 'a.pdf'))
})

test('save as / extract: document folder when there is no usable last folder', async () => {
  const doc = join(DOC_DIR, 'a.pdf')
  assert.equal(await saveDialogPath({ docPath: doc, fileName: 'a.pdf', lastFolder: '', documents: DOCS }, fakeExists([DOC_DIR, DOCS])), doc)
  assert.equal(
    await saveDialogPath({ docPath: doc, fileName: 'a (pages 1-2).pdf', lastFolder: LAST, documents: DOCS }, fakeExists([DOC_DIR, DOCS])),
    join(DOC_DIR, 'a (pages 1-2).pdf')
  )
})

test('save as an unsaved scan: last folder plus the suggested name, else Documents', async () => {
  assert.equal(await saveDialogPath({ docPath: null, fileName: 'Scan.pdf', lastFolder: LAST, documents: DOCS }, fakeExists([LAST, DOCS])), join(LAST, 'Scan.pdf'))
  assert.equal(await saveDialogPath({ docPath: null, fileName: 'Scan.pdf', lastFolder: LAST, documents: DOCS }, fakeExists([DOCS])), join(DOCS, 'Scan.pdf'))
})

test('save: with no existing folder only the file name is given', async () => {
  assert.equal(await saveDialogPath({ fileName: 'a (pages 1-2)' }, fakeExists([])), 'a (pages 1-2).pdf')
})

test('image pickers: last image folder, then Pictures, then Documents', async () => {
  const input = { lastImageFolder: LAST, pictures: PICS, documents: DOCS }
  assert.equal(await imageDialogFolder(input, fakeExists([LAST, PICS, DOCS])), LAST)
  assert.equal(await imageDialogFolder(input, fakeExists([PICS, DOCS])), PICS)
  assert.equal(await imageDialogFolder(input, fakeExists([DOCS])), DOCS)
  assert.equal(await imageDialogFolder({ lastImageFolder: '' }, fakeExists([])), undefined)
})

test('folderExists: real directories only, never rejects', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'anvecon-dialog-'))
  try {
    const file = join(dir, 'f.pdf')
    await writeFile(file, 'x')
    assert.equal(await folderExists(dir), true)
    assert.equal(await folderExists(file), false)
    assert.equal(await folderExists(join(dir, 'missing')), false)
    assert.equal(await folderExists('\u0000bad'), false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
