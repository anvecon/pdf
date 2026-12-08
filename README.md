<p align="center">
  <img src="resources/icons/app-256.png" alt="Anvecon PDF icon" width="96" height="96">
</p>

<h1 align="center">Anvecon PDF</h1>

<p align="center"><strong>View, edit, print and scan PDFs.</strong></p>

<p align="center">
  A free desktop PDF app for Windows, with scanning built in.<br>
  <a href="https://github.com/anvecon/pdf/releases/latest">Download</a> ·
  <a href="#features">Features</a> ·
  <a href="#build-from-source">Build from source</a> ·
  <a href="ROADMAP.md">Roadmap</a>
</p>

<p align="center">
  <a href="https://apps.microsoft.com/detail/9p8ptxbz2zx7?mode=direct">
    <img src="https://get.microsoft.com/images/en-us%20dark.svg" alt="Get it from Microsoft" width="200">
  </a>
</p>

<p align="center">
  <img src="docs/screenshots/main.png" alt="Anvecon PDF main window with three document tabs and page thumbnails" width="800">
</p>

> **Türkçe:** PDF görüntüle, düzenle, yazdır ve tara. Arayüz Türkçe dahil 14 dilde; dil Ayarlar'dan seçilir.<br>
> **Русский:** интерфейс на 14 языках, включая русский: язык выбирается в настройках.

## Features

**Viewer**
- Fast rendering with [PDF.js](https://mozilla.github.io/pdf.js/), page thumbnails, find in document
- Several documents open at once in **tabs**
- Single page, two pages side by side (optional cover page) or a 2×2 grid
- Zoom, fit to width, and a **hand tool** for drag-to-scroll

**Page operations**
- Select pages, rotate, delete, reorder, insert pages from another PDF, save a selection as a new PDF
- **Crop** pages
- Undo and redo for every change

**Stamps, signatures and images**
- Paste an image from the clipboard or place one from a file
- A library of your own **signatures and stamps**, with white-background removal

**Markup**
- Highlight text, rectangle, ellipse, line, arrow and freehand pen
- Select, move and edit annotations afterwards; they are saved as standard PDF annotations

**Printing**
- Own print dialog with live preview, page ranges, paper size, scaling, orientation, color or grayscale
- Driver two-sided printing, and **manual two-sided printing** for printers without a duplex unit (front sides first, then turn the stack)

**Text recognition (OCR)**
- Recognises the text of scanned pages and images, offline: Russian, Turkish and English
- Every recognised word in its place on the page: click to copy a word, double-click for the line, select several, search, copy all or save as .txt
- Reads the **machine-readable zone (MRZ)** of ID cards and passports into fields, with check digits verified

**Scanning**
- Finds network scanners (eSCL / AirScan) automatically over mDNS; no vendor driver needed
- Also lists scanners installed in Windows (WIA), such as USB scanners
- Glass and document feeder, one- or two-sided, color, resolution and page size
- Preview on the glass, skip blank pages, straighten, crop to content
- **ID card and passport layouts** on A4 at real size (both sides of an ID card on one page)
- Profiles, and saving straight to a folder as PDF, JPEG or PNG

**Everywhere**
- 14 UI languages: English, Türkçe, Русский, Українська, Azərbaycanca, Қазақша, Oʻzbekcha, Deutsch, Français, Español, Italiano, Português (Brasil), 简体中文, 日本語
- Your settings, stamps and scan profiles stay on your computer

Editing the existing text of a PDF is out of scope.

## Screenshots

| Markup | Printing |
|---|---|
| <img src="docs/screenshots/markup.png" alt="Highlight, rectangle, arrow and pen annotations on an invoice page" width="400"> | <img src="docs/screenshots/print.png" alt="Print dialog with preview and manual two-sided printing" width="400"> |
| **Scanning** | **About** |
| <img src="docs/screenshots/scan.png" alt="Scan dialog with document type, source, resolution and cleanup options" width="400"> | <img src="docs/screenshots/about.png" alt="About dialog with version, license and third-party components" width="400"> |

The documents in the screenshots are generated demo files; Example Co. does not exist.

## Download

**Microsoft Store (recommended):** [Anvecon PDF on the Microsoft Store](https://apps.microsoft.com/detail/9p8ptxbz2zx7).
Signed by Microsoft (no SmartScreen warning) and updated automatically by the Store.
The Store version keeps its own settings, separate from the installer version.

**Installer:** get the Windows installer (`Anvecon-PDF-Setup-<version>.exe`) from the
**[latest release](https://github.com/anvecon/pdf/releases/latest)**.

The installer lets you choose between installing for the current user or for all users,
creating desktop and Start menu shortcuts, and opening PDF files with Anvecon PDF.
Upgrades keep your settings, signatures, stamps and scan profiles.

> **Windows SmartScreen:** the installer builds are not code-signed yet, so Windows may show
> "Windows protected your PC" the first time. Click **More info**, then **Run anyway**.
> If you prefer, [build the installer yourself](#build-from-source) from this repository.

Requirements: Windows 10 or 11, 64-bit.

## Privacy

Anvecon PDF collects no personal data. There is no telemetry and no account. Apart from the
update check below, the only network traffic is what you start yourself: printing, and talking
to scanners on your local network. Links in the About dialog open in your browser only when you
click them. Settings, signatures, stamps and scan profiles are stored only on your computer.

**Update check:** the installer version asks once a day whether a new version is out. The
request goes to `update.anvecon.com`, run by Anvecon on Cloudflare, which stores no IP addresses
or personal data (Cloudflare processes the IP address to deliver the request;
[Cloudflare privacy policy](https://www.cloudflare.com/privacypolicy/)). If that fails, it goes
to GitHub's public API, and GitHub sees the IP address like for any web request
([GitHub privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement)).
The request contains no personal data, and the app downloads nothing by itself. Turn it off in
Settings. The Microsoft Store version doesn't check: the Store updates it. Details:
[PRIVACY.md](PRIVACY.md).

## Build from source

Requirements: [Node.js](https://nodejs.org/) 22 or newer (npm 11), Windows for the installer.

```bash
git clone https://github.com/anvecon/pdf.git
cd pdf
npm install
npm run dev          # run with hot reload
npm run typecheck    # TypeScript checks
npm test             # unit tests
npm run build        # production build into out/
npm run dist:win     # unsigned NSIS installer into release/
npm run dist:store   # Microsoft Store package (MSIX) into release/; see docs/store/
```

Built with Electron, React, TypeScript, [PDF.js](https://github.com/mozilla/pdf.js) and
[pdf-lib](https://github.com/Hopding/pdf-lib). The project layout and the rules for
contributors (and AI coding agents) are in [AGENTS.md](AGENTS.md); see also
[CONTRIBUTING.md](CONTRIBUTING.md).

## Roadmap

Planned work, such as automatic updates, form filling and searchable PDFs from OCR, is listed in
[ROADMAP.md](ROADMAP.md). Released changes are in [CHANGELOG.md](CHANGELOG.md).

## License

Copyright 2026 Anvecon. Licensed under the [Apache License 2.0](LICENSE).
Third-party components and their licenses are listed in [NOTICE](NOTICE) and in the app's
About dialog.

**Trademarks:** Anvecon, ANVECON and the Anvecon logo are trademarks of their owner. The
Apache License does not grant permission to use these names or marks (Section 6). Forks and
redistributions must use a different product name and logo.

Security issues: see [SECURITY.md](SECURITY.md).
