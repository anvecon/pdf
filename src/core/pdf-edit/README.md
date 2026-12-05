# pdf-edit — ANVECON PDF düzenleme çekirdeği

Saf TypeScript (strict, ES modül), yalnız `pdf-lib` ve `@pdf-lib/fontkit` kullanır; Node veya DOM API'si yoktur, renderer'da çalışır.

**Temel sözleşme:** her işlem `Uint8Array` alır, `Promise<Uint8Array>` döner; girdi asla değiştirilmez → UI, byte anlık görüntüleriyle geri al (undo) yığını tutabilir. Sayfa indeksleri **0 tabanlıdır**.

## API

```ts
// Sayfa işlemleri (pages.ts)
deletePages(bytes, indices: number[]): Promise<Uint8Array>            // tüm sayfalar silinemez
insertBlankPage(bytes, atIndex: number, size?: [w, h]): Promise<Uint8Array> // varsayılan: komşu sayfanın görünen boyutu, yoksa A4
insertPagesFrom(bytes, sourceBytes, sourceIndices: number[] | 'all', atIndex): Promise<Uint8Array>
movePages(bytes, fromIndices: number[], toIndex: number): Promise<Uint8Array>
computeMoveOrder(pageCount, fromIndices, toIndex): number[]           // saf; UI önizlemesi için
reorderPages(bytes, newOrder: number[]): Promise<Uint8Array>          // newOrder[k] = k. konuma gelecek eski indeks (permütasyon)
rotatePages(bytes, indices, deltaDegrees): Promise<Uint8Array>        // 90'ın katı, mevcut /Rotate'e eklenir
extractPages(bytes, indices): Promise<Uint8Array>                     // yeni belge, verilen sırayla

// Kırpma (crop.ts)
cropPages(bytes, indices, rect: Rect, opts?: { hard?: boolean })
cropPagesByMargins(bytes, indices, { top, right, bottom, left }, opts?: { hard?: boolean })

// Görsel / kaşe (image.ts)
addImage(bytes, pageIndex, imageBytes, rect: Rect, opts?: { opacity?: number }) // PNG (alfa korunur) / JPEG, sihirli baytlarla
addStamp(bytes, pageIndex, imageBytes, { center, width, opacity? })   // en-boy oranı korunur
stampRect(imageBytes, center, width): Rect                            // addStamp'in kullandığı dikdörtgen
detectImageType(bytes): 'png' | 'jpeg' | null
getImageSize(bytes): { width, height }

// Metin (text.ts)
addText(bytes, pageIndex, text, { x, y, size?, color?, opacity?, lineHeight?, font?, subset? })

// Bilgi (info.ts)
getPageInfo(bytes): Promise<{ index, width, height, rotation, mediaBox, cropBox }[]>
getPageCount(bytes): Promise<number>

// Koordinat yardımcıları (coords.ts, saf matematik)
visualRectToUserRect, userRectToVisualRect, visualToUser, userToVisual,
visualSize, visualRectToImageMatrix, visualUprightMatrix, centeredRect, normalizeRotation, ...
```

## Koordinat kuralı

Kullanıcıdan gelen tüm konumlar (crop `rect`, görsel `rect`, metin `x/y`, kaşe `center`) **görsel uzaydadır**:

- Orijin, ekranda görünen sayfanın **sol üst** köşesi; x sağa, y **aşağı**; birim PDF puanı (1/72 inç).
- Sayfanın mevcut `/Rotate` değeri ve mevcut CropBox'ı uygulanmış hâli esas alınır. `getPageInfo().width/height` bu görünen boyuttur (90/270'te CropBox genişlik/yüksekliği yer değiştirir).
- MediaBox'ı 0,0'dan başlamayan sayfalar desteklenir.
- Tek dönüşüm fonksiyonu `visualRectToUserRect` (coords.ts); kırpma ve görsel yerleştirme bunu kullanır. Görsel ve metin döndürülmüş sayfada da izleyiciye **dik** görünür.
- `cropPages` dikdörtgeni o anki görünür alana göredir ve ona kırpılır. `hard: true` MediaBox'ı da daraltır (gizli içerik dosyada yine durur).
- `addText`'te `y` metin kutusunun **üst** kenarıdır; ilk taban çizgisi bir "ascent" aşağıdadır. `\n` ile çok satır.

## Font notu

PDF standart fontu Helvetica yalnız WinAnsi kapsar: **Kiril ve Türkçe ğ/ş/ı/İ/Ğ/Ş çizemez.** Uygulama Unicode bir TTF/OTF **paketlemelidir** (öneri: Noto Sans, SIL OFL lisansı — lisans dosyasıyla birlikte) ve baytlarını `font` seçeneğiyle vermelidir; font `@pdf-lib/fontkit` ile gömülür (varsayılan alt küme/subset). `font` verilmezse Helvetica kullanılır ve desteklenmeyen karakterlerde hangi karakterlerin sorun olduğunu söyleyen açık bir hata fırlatılır. Verilen fontta glif yoksa da hata fırlatılır.

## Bilinen sınırlar

- Yapısal işlemler (silme/ekleme/taşıma) sayfa ağacını düzleştirir; miras alınan MediaBox/CropBox/Rotate/Resources önce sayfaya kopyalanır. Erişilemeyen nesneler budanır (dosya küçülür). Silinen sayfalara bağlı form alanları / yer imleri temizlenmez.
- JPEG EXIF yönlendirmesi dikkate alınmaz (PDF de almaz).
- Şifreli PDF'ler pdf-lib tarafından reddedilir.
- Kaydetme `updateMetadata: false` ile yapılır (Producer/Creator korunur), yalnız ModDate güncellenir.
