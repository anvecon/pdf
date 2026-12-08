# Privacy policy — Anvecon PDF

Effective date: 5 December 2026. Applies to Anvecon PDF 0.5.1 and later, both the installer from
GitHub and the Microsoft Store version.

## Summary

Anvecon PDF does not collect, store on any server, sell or share any personal data. There is no
telemetry, no analytics, no crash reporting, no advertising, no account and no sign-in. Your
documents never leave your computer unless you print them or save them somewhere yourself. The
installer version checks once a day whether a new version is out (see "Update check"); you can
turn that off.

## Network use

Apart from the daily update check of the installer version (below), the app connects to the
network only for actions you start:

- **Printing.** When you open the print dialog, the app asks Windows for the list of printers and
  their settings (paper size, two-sided and color support). When you print, the job goes to the
  printer you chose through the Windows print system. A network printer receives the pages you
  print, as with any other app.
- **Scanning (eSCL / AirScan).** When you open the scan dialog, the app looks for scanners on your
  local network with mDNS (multicast DNS on the local network segment). When you scan, it talks
  to the scanner you chose, or the address you typed, over HTTP or HTTPS to receive the scanned
  pages. A scanner installed in Windows (for example over USB) is listed and used through the
  Windows scanner driver (WIA) instead, without any network connection made by the app. No
  scanned image is sent anywhere else.

There is no other background connection. The links in the About dialog (website, GitHub, this
policy, e-mail) and the Download button of the update notice open in your browser or mail app
only when you click them.

## Text recognition (OCR)

Text recognition runs entirely on your computer. The recognition engines (Tesseract and, for the
machine-readable zone of ID cards and passports, PaddleOCR models on ONNX Runtime) and their
language models are part of the app; nothing is downloaded when you use OCR, and no page image or
recognised text is sent anywhere. Results are kept in memory only while the document is open;
they are not stored unless you copy them or save them as a text file yourself.

## Update check

- **Installer version (from GitHub), 0.6.0 and later:** once a day the app asks
  `https://update.anvecon.com/pdf/latest` whether a new version is out. That address is operated
  by Anvecon on Cloudflare; it returns the latest release and stores no IP addresses or personal
  data. Cloudflare processes your IP address to deliver the request, like for any website
  ([Cloudflare privacy policy](https://www.cloudflare.com/privacypolicy/)). Only if that address
  does not answer, the app asks GitHub's public API instead
  (`https://api.github.com/repos/anvecon/pdf/releases/latest`); GitHub sees your IP address like
  for any web request ([GitHub privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement)).
  The request contains no personal data: no identifier, no cookie, no document or setting, only
  the app's name and version in the `User-Agent` header. Nothing is downloaded or installed by
  the app; if a new version exists, a notice offers to open the release page in your browser.
  Turn it off in **Settings > Updates > Check for updates**; **Check now** checks once when you
  click it.
- **Microsoft Store version:** never checks. The Microsoft Store updates it.

## Data stored on your computer

Everything the app keeps is stored locally in your Windows user profile, in the app's data
folder:

| What | Where (in the app's data folder) |
|---|---|
| Settings: language, page layout, default tool, last print settings (including the printer name), last scanner address and name, scan options and **scan profiles**, last folders used in the file dialogs; update check on or off, time and result of the last check, a version you chose to skip, and the last version you used (for "What's new") | `settings.json` |
| Your **signatures and stamps** library (the images you added and their names) | `stamps/` |
| The list of folders you chose as scan destinations | `scan-folders.json` |
| Usual cache folders of the app's runtime (Electron/Chromium) | other folders next to these |

The app's data folder is:

- installer version: `%APPDATA%\Anvecon PDF`;
- Microsoft Store version: inside the app's package folder,
  `%LOCALAPPDATA%\Packages\<package name>\LocalCache\Roaming\Anvecon PDF`. Windows keeps it apart
  from the installer version's settings and removes it when you uninstall the app.

While printing, the app writes the document to a temporary file in your Windows temp folder and
deletes it afterwards. Pages received from a scanner installed in Windows (WIA) pass through a
temporary folder there in the same way and are deleted as soon as they are read. PDFs, scans and images are saved only where you choose.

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
HTTP/HTTPS ile sayfaları alma; Windows'ta kurulu, örneğin USB ile bağlı tarayıcılar ağ
kullanılmadan Windows tarayıcı sürücüsü (WIA) üzerinden kullanılır). Hakkında penceresindeki bağlantılar yalnızca tıkladığınızda
tarayıcıda açılır. **Metin tanıma (OCR)** tamamen bilgisayarınızda çalışır: tanıma motorları ve
dil modelleri uygulamanın içindedir, hiçbir şey indirilmez, sayfa görüntüsü veya tanınan metin
hiçbir yere gönderilmez.

**Güncelleme denetimi:** Kurulum sürümü (GitHub'dan, 0.6.0 ve sonrası) günde bir kez
`https://update.anvecon.com/pdf/latest` adresine yeni sürüm olup olmadığını sorar. Bu adresi
Anvecon, Cloudflare üzerinde işletir; IP adresi veya kişisel veri saklamaz. Cloudflare isteği
iletmek için IP adresinizi işler ([Cloudflare gizlilik politikası](https://www.cloudflare.com/privacypolicy/)).
Bu adres yanıt vermezse uygulama GitHub'ın herkese açık API'sine sorar; GitHub, her web isteğinde
olduğu gibi IP adresinizi görür ([GitHub gizlilik bildirimi](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement)).
İstekte kişisel veri yoktur (yalnızca uygulama adı ve sürümü). Uygulama hiçbir şey indirmez veya
kurmaz. **Ayarlar > Güncellemeler > Güncellemeleri denetle** ile kapatılabilir. Microsoft Store
sürümü denetlemez; onu Store günceller.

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
mDNS и получение страниц с выбранного сканера по HTTP/HTTPS; сканеры, установленные в Windows,
например подключённые по USB, работают без сети, через драйвер сканера Windows (WIA)). Ссылки в окне «О программе»
открываются в браузере только по щелчку. **Распознавание текста (OCR)** выполняется полностью на
вашем компьютере: модули распознавания и языковые модели входят в приложение, ничего не
скачивается, изображения страниц и распознанный текст никуда не отправляются.

**Проверка обновлений:** версия с установщиком (с GitHub, 0.6.0 и новее) раз в день спрашивает
`https://update.anvecon.com/pdf/latest`, вышла ли новая версия. Этот адрес обслуживает Anvecon на
Cloudflare; он не хранит IP-адреса и персональные данные. Cloudflare обрабатывает ваш IP-адрес,
чтобы доставить запрос ([политика конфиденциальности Cloudflare](https://www.cloudflare.com/privacypolicy/)).
Если адрес не отвечает, приложение обращается к открытому API GitHub; GitHub, как при любом
веб-запросе, видит ваш IP-адрес ([заявление о конфиденциальности GitHub](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement)).
Запрос не содержит персональных данных (только название и версия приложения). Приложение ничего
не скачивает и не устанавливает. Отключается в **Настройки > Обновления > Проверять обновления**.
Версия из Microsoft Store обновления не проверяет: её обновляет Store.

Настройки (`settings.json`: язык, макет страниц, параметры печати и сканирования, профили
сканирования, последние папки), библиотека подписей и печатей (`stamps/`) и список папок для
сканирования (`scan-folders.json`) хранятся только на вашем компьютере, в папке данных
приложения. У версии из Microsoft Store своя папка данных, отдельная от версии с установщиком;
она удаляется вместе с приложением.

Контакты: [contact@anvecon.com](mailto:contact@anvecon.com)
