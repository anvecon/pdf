# Roadmap

Planned and open work for Anvecon PDF. Items move to the changelog / release notes when shipped.

## Next

- [ ] **Automatic updates, stage 2** — electron-updater: download in the background (differential via .blockmap), verify SHA-512, "Restart to update". Feed from update.anvecon.com (generic provider) with GitHub as fallback. Stage 1 (0.6.0): update notice banner, check via update.anvecon.com → GitHub fallback.
- [ ] **Automatic updates** (original note) — check for a new version on start, download in the background, offer "Restart to update". Use electron-updater (MIT) with a release feed (GitHub Releases of `github.com/anvecon` or anvecon.com). Needs a decision on where installers are published; unsigned builds work but show SmartScreen.
- [ ] **Version shown in "Installed apps"** — verify after the first upgrade install (0.1.0 → 0.2.0) that settings, stamps and scan profiles in `%APPDATA%\Anvecon PDF` survive.

- [ ] **Usage statistics (opt-in, anonymous)** — asked once at first run / install, default off, changeable in Settings. Sends a random install id, app version, Windows version and UI language; country is derived server-side (Cloudflare `CF-IPCountry`), the IP is never stored. Shares the endpoint with the update check (Cloudflare Worker + D1/KV on anvecon.com, free tier). Requires a privacy policy page on anvecon.com linked from About.
- [ ] **Success dashboard** — GitHub release downloads and stars, site visits (Cloudflare Web Analytics), active installs by version and country from the opt-in stats.

## To verify on real hardware

- [ ] Upgrade 0.5.0 → 0.5.1 (rename to "Anvecon PDF"): shortcuts, Installed apps entry and Default apps show the new name; settings, stamps and scan profiles kept.
- [ ] Manual two-sided printing on a real printer (3-page job, long edge; then short edge).
- [ ] Copies, grayscale and driver two-sided after the printer is re-added as an IPP device / with the HP driver.
- [ ] "System dialog…" print path.
- [ ] Native file dialogs: insert pages from PDF, save pages as new PDF, stamp/image from file.
- [ ] Explorer `.pdf` icon, shortcuts and uninstaller after installing.

## Later

- [x] Annotations: highlight, rectangle, ellipse, arrow, line, pen (0.4.0). Comment text UI still open.
- [ ] Form filling UI.
- [x] OCR for scanned documents: OCR window, tesseract.js (Apache-2.0) with tessdata_fast rus/tur/eng, MRZ second pass with PP-OCRv5 on onnxruntime-web; all offline.
- [ ] Searchable PDF: write the OCR result into the page as an invisible text layer (render mode 3, Noto Sans), so recognised pages can be searched and selected in any viewer.
- [ ] Code signing certificate (removes the SmartScreen warning).
- [ ] Installer texts (license intro, upgrade notice, shortcut/PDF options page) in all 14 app languages; today tr/en/ru, others fall back to English. Check NSIS support for az/kk/uz.
- [ ] Native-speaker review of machine-translated locales (uk, az, kk, uz, de, fr, es, it, pt-BR, zh-CN, ja).

## Out of scope

- In-place editing of existing PDF text.
