# Privacy policy — Anvecon PDF

Effective date: 5 December 2026. Applies to Anvecon PDF 0.5.1 and later, both the installer from
GitHub and the Microsoft Store version.

## Summary

Anvecon PDF does not collect, store on any server, sell or share any personal data. There is no
telemetry, no analytics, no crash reporting, no advertising, no account and no sign-in. Your
documents never leave your computer unless you print them or save them somewhere yourself.

## Network use

The app itself connects to the network only for actions you start:

- **Printing.** When you open the print dialog, the app asks Windows for the list of printers and
  their settings (paper size, two-sided and color support). When you print, the job goes to the
  printer you chose through the Windows print system. A network printer receives the pages you
  print, as with any other app.
- **Scanning (eSCL / AirScan).** When you open the scan dialog, the app looks for scanners on your
  local network with mDNS (multicast DNS on the local network segment). When you scan, it talks
  to the scanner you chose, or the address you typed, over HTTP or HTTPS to receive the scanned
  pages. No scanned image is sent anywhere else.

There is no update check and no other background connection. The links in the About dialog
(website, GitHub, this policy, e-mail) open in your browser or mail app only when you click them.

## Data stored on your computer

Everything the app keeps is stored locally in your Windows user profile, in the app's data
folder:

| What | Where (in the app's data folder) |
|---|---|
| Settings: language, page layout, default tool, last print settings (including the printer name), last scanner address and name, scan options and **scan profiles**, last folders used in the file dialogs | `settings.json` |
| Your **signatures and stamps** library (the images you added and their names) | `stamps/` |
| The list of folders you chose as scan destinations | `scan-folders.json` |
| Usual cache folders of the app's runtime (Electron/Chromium) | other folders next to these |

The app's data folder is:

- installer version: `%APPDATA%\Anvecon PDF`;
- Microsoft Store version: inside the app's package folder,
  `%LOCALAPPDATA%\Packages\<package name>\LocalCache\Roaming\Anvecon PDF`. Windows keeps it apart
  from the installer version's settings and removes it when you uninstall the app.

While printing, the app writes the document to a temporary file in your Windows temp folder and
deletes it afterwards. PDFs, scans and images are saved only where you choose.

You can delete this data at any time by deleting the folder above (with the app closed) or, for
the Store version, by uninstalling the app or using **Settings > Apps > Installed apps > Anvecon
PDF > Advanced options > Reset**.

## Children

The app collects no data from anyone, including children.

## Changes

If this policy changes, the new version is published in this file with a new effective date; the
history is in the repository.

## Contact

Questions about privacy: [contact@anvecon.com](mailto:contact@anvecon.com).

---

## Türkçe özet

Anvecon PDF hiçbir kişisel veri toplamaz, hiçbir sunucuya göndermez, satmaz veya paylaşmaz.
Telemetri, analiz, reklam, hesap ve oturum açma yoktur. Uygulama ağı yalnızca sizin
başlattığınız işler için kullanır: **yazdırma** (Windows yazdırma sistemi üzerinden seçtiğiniz
yazıcıya) ve **tarama** (yerel ağdaki tarayıcıları mDNS ile bulma ve seçtiğiniz tarayıcıdan
HTTP/HTTPS ile sayfaları alma). Güncelleme denetimi yoktur. Hakkında penceresindeki bağlantılar
yalnızca tıkladığınızda tarayıcıda açılır.

Ayarlar (`settings.json`: dil, sayfa düzeni, yazdırma ve tarama seçenekleri, tarama profilleri,
son klasörler), imza ve kaşe kitaplığı (`stamps/`) ve tarama klasörleri listesi
(`scan-folders.json`) yalnızca bilgisayarınızda, uygulamanın veri klasöründe tutulur. Microsoft
Store sürümünün veri klasörü kurulum sürümünden ayrıdır ve uygulama kaldırılınca silinir.

İletişim: [contact@anvecon.com](mailto:contact@anvecon.com)

## Краткое изложение на русском

Anvecon PDF не собирает персональные данные, не отправляет их на серверы, не продаёт и не
передаёт третьим лицам. Нет телеметрии, аналитики, рекламы, учётной записи и входа в систему.
Приложение использует сеть только для действий, которые запускаете вы: **печать** (через систему
печати Windows на выбранный принтер) и **сканирование** (поиск сканеров в локальной сети через
mDNS и получение страниц с выбранного сканера по HTTP/HTTPS). Проверки обновлений нет. Ссылки в
окне «О программе» открываются в браузере только по щелчку.

Настройки (`settings.json`: язык, макет страниц, параметры печати и сканирования, профили
сканирования, последние папки), библиотека подписей и печатей (`stamps/`) и список папок для
сканирования (`scan-folders.json`) хранятся только на вашем компьютере, в папке данных
приложения. У версии из Microsoft Store своя папка данных, отдельная от версии с установщиком;
она удаляется вместе с приложением.

Контакты: [contact@anvecon.com](mailto:contact@anvecon.com)
