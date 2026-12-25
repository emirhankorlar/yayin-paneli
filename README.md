# Yayın Paneli

Stream Deck almadan OBS'yi yöneten ücretsiz yayıncı paneli (macOS). Claude Code ile yapıldı.

## Neler yapar?
- Yayını başlat / bitir, beklemeye al, açılış ve kapanış ekranları
- Mikrofon, uygulama sesi, kamera aç-kapa; kamerayı büyüt, küçült, köşe değiştir
- Konu başlığı, sohbetten soru, "abone ol" bildirimi, emoji yağmuru
- Ses efektleri, bekleme müziği
- İkinci bir bilgisayarı kamera olarak kullanma (VDO.Ninja) ve düz beyaz arka planı silme
- Komut satırından kontrol: `./yayin mola`, `./yayin konu "Yeni konu"`

## Gerekenler
- macOS, [Node.js](https://nodejs.org) 22 veya üstü (ek paket yok)
- [OBS Studio](https://obsproject.com) 31 veya üstü
- Uygulamayı derlemek için Xcode Komut Satırı Araçları (`xcode-select --install`)

## Kurulum
1. `cp config.example.json config.json` ve kendi bilgilerini yaz.
2. OBS'de **Profil** ve **Sahne Koleksiyonu** menülerinden `Yayın` adında birer tane oluştur.
3. OBS > Araçlar > WebSocket Sunucu Ayarları: sunucuyu aç, şifreyi `config.json`'a yaz.
4. OBS'ye ekran kaydı, kamera ve mikrofon izni ver.
5. `./build.sh` ile uygulamayı derle ve **Yayın Paneli**'ni aç. (Tarayıcıdan da olur: `node server.mjs`, sonra http://127.0.0.1:4747)
6. İlk açılıştan sonra OBS'deki "Yayın Ekranı" ve "Mikrofon" kaynaklarından ekranını ve mikrofonunu seç.
7. YouTube hesabını OBS > Ayarlar > Yayın bölümünden bağla.

## Uzak kamera (isteğe bağlı)
Diğer bilgisayarda şu adresi aç ve kamera iznini ver (`config.json`'daki değerlerle):

`https://vdo.ninja/?push=CAMID&password=CAMPASS`

Bu adresi ve `config.json` dosyasını kimseyle paylaşma.

## Kişiselleştirme
- Profil fotoğrafların: `img/yt.jpg`, `img/ig.jpg`, `img/tt.jpg`, `img/fb.jpg`
- Ses efektleri `sfx/`, müzik `muzik/` (dosya adları klasörlerdeki OKUBENI.txt içinde)
- Ekran yazıları `overlay.html`, düğmeler `panel.html`. Claude Code'a "şunu ekle" demen yeterli.

Panel yalnız kendi bilgisayarından (127.0.0.1) erişilir.

## Lisans
MIT. Platform logoları ilgili şirketlerin markalarıdır.
