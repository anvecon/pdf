# Changelog

All notable changes to Anvecon PDF. Versions follow [Semantic Versioning](https://semver.org/);
planned work is in [ROADMAP.md](ROADMAP.md).

## Unreleased

- **Opening several PDFs at once** from File Explorer opens all of them as tabs in one window.
  Before, when the app was not running yet, only one of them opened.
- The Open dialog accepts **multiple files**; each opens in its own tab.

## 0.8.1

- Scan errors show an **error code** next to the message (for a Windows scanner the
  driver's own code, such as `WIA 0x80210006`), so a problem can be reported with its cause.
- Print dialog: printers found on the network (AirPrint / IPP) that are **not added to
  Windows** are listed under the printer choice, with a button that opens the Windows printer
  settings. Printing goes through Windows, so such a printer must be added there first.
- **Keyboard shortcuts with a Russian, Kazakh or Ukrainian layout:** Ctrl+P, Ctrl+S, Ctrl+O,
  Ctrl+F, Ctrl+Z and the other Ctrl shortcuts now work whatever the keyboard language
  (before, only Ctrl+E and Ctrl+W did).

## 0.8.0

- **USB and other Windows scanners:** the scan dialog now also lists scanners installed in
  Windows (WIA), for example a scanner connected by USB, next to the network scanners. A
  network scanner that Windows lists too is shown once.
- Scan to folder: the folder opens in File Explorer after saving (option "Open the folder after
  saving", on by default).
- The window opens **maximized**, and a document opens at **150 %** zoom instead of fit to
  width (Ctrl+0 still fits the page width).
- **Microsoft Store package** (MSIX, `npm run dist:store`) next to the NSIS installer: Store
  logos, .pdf file association, 14 languages; listing drafts and screenshots in `docs/store/`.
  The Store version keeps its own settings and is updated only by the Store.
- **Privacy policy** (PRIVACY.md), linked from the README and the About dialog.
- **New icon**: a soft blue tile with a rounded "A", for the app, the installer, `.pdf` files
  and the Store logos.

## 0.7.0

- **Text recognition (OCR)** for scanned pages (Ctrl+E, or the OCR button): the page is shown
  with a thin box around every recognised word. Click a word to copy it, double-click to copy the
  line, Ctrl/Shift+click to select several and copy them together. The side panel lists all
  lines with search, **Copy all** and **Save as .txt**. Languages: Russian, Turkish and English
  (automatic or chosen).
- **Passport and ID card fields:** when a page has a machine readable zone (ICAO 9303: TD1, TD2,
  TD3, visas), surname, given names, document number, nationality, dates and sex are shown as
  separate fields with check digit validation; one click copies a field. The zone is read a
  second time by a model restricted to the MRZ alphabet. Names have no check digit: compare them
  with the document.
- **After scanning**, the result notice offers "Recognise text (OCR)".
- Recognition runs on this computer only; no page, image or text is sent anywhere. The models
  (Tesseract: rus, tur, eng; PP-OCRv5 for the MRZ) come with the installer, which grows by
  about 20 MB.

## 0.6.0

- **Update notification** (installer version): once a day the app asks update.anvecon.com, or
  GitHub's public API if that fails, whether a new version is out. A slim bar below the toolbar
  then offers What's new, Download (opens the release page in the browser), Later and Skip this
  version. Nothing is downloaded or installed by the app, and the request carries no personal
  data. Turn it off in Settings, or use **Check now** there. The Microsoft Store version never
  checks; the Store updates it.
- **What's new** after an update: a small dialog with the changes since the version you used
  before; also in the About dialog.
- `infra/update-worker/`: the Cloudflare Worker behind update.anvecon.com.

## 0.5.3

- **Microsoft Store listing in all 14 languages:** Store page drafts for Ukrainian, Azerbaijani,
  Kazakh, Uzbek, German, French, Spanish, Italian, Portuguese (Brazil), Simplified Chinese and
  Japanese next to English, Turkish and Russian; the Store package declares all 14 languages
  again.

## 0.5.2

- **Microsoft Store package** (MSIX) next to the installer; Store listing in English, Turkish and
  Russian (the app itself keeps all 14 languages).
- **Privacy policy** (PRIVACY.md), linked from the README and the About dialog.
- Taskbar grouping fixed for the Store build.

## 0.5.1

- The product name is now written **Anvecon PDF** (was "ANVECON PDF") in the app, the
  installer, shortcuts and file names. Settings, stamps and scan profiles are kept; Windows
  treats both spellings as the same folder and registry key.
- Repository prepared for publishing: README with screenshots, changelog, contributing and
  security notes, issue templates, package metadata.

## 0.5.0

- **Document tabs:** open several PDFs at once, switch with the tab bar, close with Ctrl+W.
- "Show in folder" for the open document.
- File dialogs start in the document's folder, otherwise in the last chosen folder (not
  Downloads).

## 0.4.4

- NOTICE lists every bundled component, including the pdf.js runtime assets.

## 0.4.3

- **About dialog** (F1): version, license text, third-party components, website and contact.
- Installer: Apache-2.0 license page before the install mode page.

## 0.4.2

- Installer: the directory page says when a version is already installed (upgrade, reinstall
  or downgrade, with both versions).

## 0.4.1

- Scan dialog: scanned pages are shown in the preview pane; fixed page rotation option.

## 0.4.0

- **Markup tools:** highlight text, rectangle, ellipse, line, arrow and freehand pen; select,
  move and edit annotations afterwards.
- **Hand tool** and drag-to-scroll panning.
- Scan: **ID card and passport layouts** on A4 at real size, with a review step.
- Scan dialog: preview on the glass and a document type suggestion; scanner frame strips and
  stray fibres are treated as empty glass.

## 0.3.0

- Installer: page with desktop shortcut, Start menu shortcut and "open PDF files with" options;
  the choices are remembered for upgrades.

## 0.2.0

- App version shown in Settings; ROADMAP.md added.

## 0.1.0

First version.

- PDF viewer on PDF.js: thumbnails, find, zoom, single / two-page / 2×2 layouts.
- Page operations: select, rotate, delete, reorder, insert from PDF, save pages as a new PDF,
  crop; undo and redo.
- Images from the clipboard or a file; a library of signatures and stamps with white
  background removal.
- Printing: own print dialog with preview, page ranges, layout, driver two-sided and
  **manual two-sided** printing.
- **Network scanning** over eSCL with mDNS discovery: glass and feeder, profiles,
  save to folder as PDF, JPEG or PNG; skip blank pages, straighten, crop to content.
- 14 UI languages and persistent settings.
- Windows installer (NSIS) with app and .pdf file icons.
