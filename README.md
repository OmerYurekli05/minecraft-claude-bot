# Claude - Minecraft Botu

Arkadaş sunucusunda gerçek bir oyuncu gibi yaşayan bir Minecraft botu. Gezer, savaşır, yemek yer, uyur,
odun/maden toplar, tarım yapar ve **1-10 yardımcı botluk bir ekibi orkestra şefi gibi yönetir**.
[Mineflayer](https://github.com/PrismarineJS/mineflayer) ile yazıldı.

- Sürüm: Minecraft **1.21.10** (Paper)
- Sunucu **offline mode** (`online-mode=false`) olmalı; botlar hesapsız girer.

## Kurulum

```bash
npm install
```

İlk `npm start` dediğinde ana klasörde `config.json` kendiliğinden oluşur (`config.example.json`'ın kopyası) ve bot durur. `config.json`'u aç, `host` alanına `SUNUCU_IP` yerine sunucunun IP adresini elle yaz, sonra tekrar `npm start` de. Ne yazılacağı dosyanın en üstündeki `_nasıl` satırlarında da anlatılıyor:

```json
  "host": "192.168.1.20",
  "port": 25565,
```

`config.json` git'e girmez (`.gitignore`'da), yani sunucu adresin repoda görünmez.

İstersen `"home": { "x": 0, "y": 64, "z": 0 }` ve `"depot": { ... }` ekleyerek evini ve deposunu baştan verebilirsin.

### Performans

Her bot dünyayı kendi belleğine ayrı yüklediği için botlar bilgisayarı yorabilir. Bu yüzden:

- **Görüş mesafesi kısa:** Yardımcılar sunucudan 3 chunk (madenci 4), Claude 6 chunk ister. Varsayılan 12 chunk'tır. `config.json`'a `"gorusMesafesi": 8` gibi bir değer yazarak hepsini değiştirebilirsin.
- **Düşünme sıklığı:** Yardımcılar saniyede 2 kez düşünür, Claude 4 kez.
- **Yol hesabı:** Tek seferde kısa sürer, uzun yolda işlemci tepe yapmaz.

Bot sayısını azaltmak da işe yarar (`bot ekip çıkar claude_5`).

### Yapıları koruma ayarları

Varsayılan olarak botlar **hiç ağaç kesmez ve hiçbir sandığa dokunmaz**:

| Ayar | Varsayılan | Ne yapar |
|---|---|---|
| `"odunKes"` | `false` | `true` olursa oduncu mesleği, `bot odun kes` ve madencinin kazma için odun toplaması açılır |
| `"sandikKullan"` | `false` | `true` olursa `bot depo burası` ile belirlenen sandıklara eşya bırakıp oradan yemek/kazma alırlar |

Bu ayarlar açık olsa bile:

- Köy (yarıçap + 20 blok), ev (32 blok) ve depo (16 blok) çevresinde hiçbir blok kırılmaz.
- Botlar yol açarken kütük, kırık taş, tahta, cam gibi ev malzemelerini kırmaz.
- Bir kütük ancak gerçek ağaçsa kesilir. Gerçek ağaç şu demek: kütük dik duruyor, altında toprak var, tepesinde oyuncunun koymadığı doğal yaprak var, dibinin yanında oyuncu yapımı blok yok.

## Çalıştırma

```bash
npm start
```

`config.json`'u değiştirmeden başka bir sunucuya bağlanmak için `MC_HOST` ve `MC_PORT` ortam değişkenlerini kullan
(PowerShell: `$env:MC_HOST="localhost"; npm start`).

## Komutlar (oyun içi chat)

| Komut | Ne yapar |
|---|---|
| `bot yardım` | Komut listesini gösterir |
| `bot gel` / `bot takip` / `bot gez` / `bot dur` | Hareket |
| `bot yaşa` | Kendi kendine yaşar (varsayılan mod, aşağıya bak) |
| `bot nerdesin` / `bot zıpla` | Koordinat söyler / zıplar |
| `bot koru` | Seni takip eder, sana saldıran mobları keser |
| `bot burayı koru [yarıçap]` | Bölgede devriye gezer |
| `bot odun kes [sayı]` | Gerçek ağaçlardan odun keser |
| `bot demir bul [sayı]` | Maden kazar (kömür, bakır, altın, elmas, redstone, lapis, zümrüt) |
| `bot kazma yap` | Odundan tahta, çubuk, çalışma masası ve kazma yapar (taş varsa taş kazma) |
| `bot tarla [yarıçap]` | Buğday, havuç, patates, pancar biçer ve yeniden eker |
| `bot ev burası` / `bot eve git` | Evini belirler / eve döner |
| `bot depo burası` | Ortak depo: 6 blok içindeki sandık/variller. Botlar fazlalıkları buraya bırakır, yemek ve kazmayı buradan alır. Başka sandığa dokunmazlar |
| `bot ver` / `bot hepsini ver` | Topladıklarını sana atar |
| `bot envanter` / `bot saat` / `bot hava` / `bot espri` | Bilgi ve eğlence |

## Ekip: orkestra şefi modu

Claude, kendi adının sonuna numara ekleyerek (`Claude_1` ... `Claude_10`) yardımcı botlar açar. Her yardımcı ayrı
bir süreçte çalışır, chat'e yazmaz (spam olmasın diye), sadece Claude'dan emir alır. Claude ne olduğunu chat'te duyurur.

| Komut | Ne yapar |
|---|---|
| `bot ekip kur [1-10]` | Ekip kurar (varsayılan 5), herkes bekçi olur. `config.json`'da `"karisikKadro": true` ise sırayla bekçi, oduncu, bekçi, çiftçi, madenci, bekçi, oduncu, muhafız, bekçi, madenci gelir |
| `bot ekip ekle [sayı] [meslek]` | Belli meslekte yeni bot ekler (`bot ekip ekle 2 bekçi`) |
| `bot ekip çıkar [isim\|meslek\|hepsi]` | Bot(lar)ı ekipten çıkarır |
| `bot ekip dağıt` | Bütün ekibi kapatır |
| `bot ekip durum` | Herkesin mesleği, canı, açlığı, ne yaptığı; köyden uzaktaysa köye kaç blok kaldığı |
| `bot ekip rapor` | Ekibin çantalarındaki odun/taş/maden/ekin toplamı, şimdiye kadar kırılanlar ve kadro |
| `bot ekip görev [kim] [meslek] [maden]` | Meslek değiştirir (`bot ekip görev claude_2 madenci demir`, `bot ekip görev oduncu bekçi`) |
| `bot ekip köy burası [yarıçap]` | Köy merkezini senin olduğun yer yapar |
| `bot ekip köy koru [yarıçap]` | Herkes (muhafız hariç) köy nöbetine geçer, köy bölgelere ayrılır |
| `bot ekip gel` / `takip` / `dur` / `ver` | Toplu emirler |
| `bot ekip işe dön` | Herkes varsayılan mesleğine döner, kilitler açılır |
| `bot ekip şef` | Şefin son 5 kararını ve nedenlerini anlatır |
| `bot ekip otomatik aç` / `kapat` | Şefin kendi kararlarını açar/kapatır (kapalıyken sadece emirlerinizi uygular) |
| `bot ekip kaydet` / `geri yükle` | Kadroyu `ekip-durum.json`a yazar / aynı kadroyu geri getirir (dağıtınca da kayıt kalır) |

**İsimle seslenme:** Şefe `bot ...` yerine `claude ...` diye de seslenebilirsin. Tek bir yardımcıya doğrudan:
`claude_3 gel`, `claude_3 takip`, `claude_3 dur`, `claude_3 ver`, `claude_3 durum`, `claude_3 git` (ekipten çıkar),
`claude_3 madenci demir` (meslek ver).

**Meslekler**

- **Bekçi:** Köyün kendi bölgesinde 8 noktalı bir tur atar, noktalarda durup etrafa bakar, arada bölgedeki oyuncuların yanına gidip onları kollar. Kılıcını (yoksa baltasını) hep elinde tutar. Kılıcı olmayanları Claude sohbette duyurur, kılıç atılınca alıp kuşanırlar. Bekçiler köyün etrafına saat kadranı gibi eşit dağıtılır.
- **Oduncu:** Sürekli gerçek ağaçlardan odun keser. Her oduncu ve madenciye köyün dışında ayrı bir yönde çalışma bölgesi verilir, aynı ağaca saldırmazlar. Çantası dolunca depoya bırakır.
- **Madenci:** Kazması yoksa (sandık ve odun açıksa depodan alır ya da kendisi yapar; kapalıysa) "kazma atarsanız madene inerim" der ve kazma gelene kadar köyde nöbet tutar. Kazmayı alınca madene iner, sonra taş kazmaya geçip maden kazar. Karanlıkta kömür ve çubuktan meşale yapıp diker.
- **Çiftçi:** Köydeki tarlayı biçer ve yeniden eker.
- **Muhafız:** Komutu veren oyuncuyu takip edip korur.
- **Gezgin:** Etrafta dolaşır.

**Şefin kendi verdiği kararlar**

Şef her 5 saniyede ekibin durumuna (can, açlık, konum, çantası, etrafındaki mob sayısı, ne yaptığı) bakar ve şunlara kendisi karar verir.
Her kararı `bot ekip şef` ile sorabilirsin. Senin `ekip görev` ya da isimle verdiğin meslekler kilitlidir; şef onları kendi kafasına göre değiştirmez.

- **Gece vardiyası:** Gece olunca oduncu, madenci, çiftçi ve gezginleri köy nöbetine çağırır, sabah işlerine geri yollar.
- **Alarm:** Köy çevresinde üç bot aynı anda savaşıyorsa, tek bir noktada 6 ya da daha fazla düşman varsa (mağaradaki madenciler sayılmaz), yağmacılar geldiyse ya da baskın barı çıktıysa herkesi (muhafız hariç) sıcak noktaya toplar. Şef kendisi de yaşa/gez modundaysa savunmaya katılır. 45 sn sakin geçince herkes yerine döner.
- **Yardım:** Tek başına zorlu bir mobla (ravager, cadı, creeper...) savaşan ya da canı azalan bota en yakın boştaki bekçiyi yollar.
- **Dinlenme ve nöbet devri:** Canı 8'in altına düşen botu depoya/eve/köy merkezine çeker. Yaralı bekçiyse onun bölgesine bir işçiyi geçici nöbetçi yapar. Yemeği yoksa ona yemek götürtür. Can 16'ya gelince ya da 4 dakika dolunca ikisi de eski işine döner.
- **Paylaşım:** Aç olan bota yemeği olan en yakın arkadaşını yemek götürmeye yollar. Kazmasız madenciye yedek kazması olanı, yoksa oduncuyu kazma yapacak odunla yollar. Alan bot o sırada işini bırakıp yere atılanı toplar.
- **İhtiyaca göre meslek** (dakikada bir, bot başına 5 dakikada bir en fazla):
  - Köyde bekçi kalmadıysa birini bekçi yapar.
  - Ekipte yemek azaldıysa birini çiftçi yapar.
  - Odun bittiyse ve madenciler kazma yapamıyorsa birini oduncu yapar.
  - 192'den fazla odun biriktiyse bir oduncuyu madene yollar.
- **Takılma:** 3 dakika kıpırdamayan ve işi ilerlemeyen botu köye çağırır (ekin bekleyen çiftçi hariç). Üçüncü seferde süreci yeniden başlatır.
- **Uyku:** Bir oyuncu yatağa girince ekibi de yatırmaya çalışır ki gece atlanabilsin. Her bot farklı bir boş yatağa yönelir. Yatağı olmayan bot kalırsa sunucuda `/gamerule playersSleepingPercentage 50` gerekebilir.
- **Sabah brifingi:** Her sabah dün toplananları ve günün kadrosunu söyler.
- **Uzakta doğma:** Ekip botları dünyanın doğuş noktasında girer. Köy 150 bloktan uzaktaysa şef bunu duyurur ve `/tp Claude_1 Claude` gibi ışınlama komutunu önerir (op yetkisi gerekir). Işınlanmazlarsa köye yürürler ama uzun yolda silahsız oldukları için ölebilirler.
- **Bakım:** Ölen bot eşyalarını almaya gider ve işine döner. Çöken bot 15 sn sonra yeniden açılır (en fazla 5 kez). Botlar sunucuya 5 sn arayla girer (sunucu hızlı bağlantıları atabiliyor). En fazla 10 bot.
- **Kötü bağlantı:** Bağlantı sürekli kısa sürede koparsa yeniden bağlanma beklemesi 10 sn'den 2 dakikaya kadar uzar. Claude her yeniden girişte selam vermez.

Geçici görevler öncelik sırasıyla üst üste biner (gece < alarm/nöbet devri < uyku < dinlenme). Hangisi biterse bot bir alttakine, en sonunda asıl mesleğine döner. Örneğin gece alarmı bitince işçi oduncu olarak değil, gece nöbetçisi olarak devam eder.

## İnsan gibi davranışlar

- **Yaşa modu:** Gündüz kendi kararıyla odun keser, kazma yapar, yakındaki tarlayı biçer, oyuncuların yanına gidip laf atar. Akşam eve döner, gece yatak varsa uyur.
- Chat'e anında değil, kısa bir tepki ve "yazma" süresiyle cevap verir. Cevapları her seferinde biraz farklı.
- Dururken etrafına bakınır, yakındaki oyunculara ve hayvanlara döner, arada zıplar ya da eğilip selam verir. Bakış dönüşleri yumuşaktır.
- Vuruş aralığı hafif rastgeledir, kazarken ara sıra soluklanır.
- Yay ve oku varsa mobla mesafeyi koruyup ok düşüşünü hesaba katarak uzaktan atar. Kalkanı varsa iskelet/yağmacı gibi okçulara yaklaşırken kalkanı kaldırır.
- Daha iyi zırh ve kalkan bulunca kendisi giyer.
- Acıkıp yemeği kalmayınca depodan yemek alır.
- Canı azsa ve yiyeceği yoksa ölmek yerine geri çekilir.
- Ölünce eşyalarının kaldığı yere geri gider.
- Sunucuya giren oyuncuyu karşılar, "naber", "teşekkürler" gibi mesajlara cevap verir.
- Köyde demir golemle ve oyuncuların köpekleriyle kavga etmez. Atış hattında oyuncu, köylü, golem ya da evcil hayvan varsa ok atmaz.

## Fikir aldığımız kaynaklar

Yeni bağımlılık eklemedik; aşağıdaki eklentilerin fikirleri kodun içinde sade hâliyle var:

- [mineflayer-armor-manager](https://github.com/PrismarineJS/MineflayerArmorManager): otomatik zırh giyme
- [mineflayer-auto-eat](https://github.com/linkle69/mineflayer-auto-eat), [mineflayer-tool](https://github.com/TheDudeFromCI/mineflayer-tool), [mineflayer-collectblock](https://www.npmjs.com/package/mineflayer-collectblock)
- [mineflayer-pvp](https://www.npmjs.com/package/mineflayer-pvp)
- [mineflayer-smooth-look](https://github.com/nxg-org/mineflayer-smooth-look): yumuşak bakış dönüşleri
- [mineflayer-swarm](https://www.npmjs.com/package/mineflayer-swarm), [MC-Fren](https://github.com/Slord6/MC-Fren): çoklu bot yönetimi (swarm artık bakımsız olduğu için kendi yöneticimizi yazdık)

## Daha sonra eklenebilecekler

- Yay yapma (çubuk + ip) ve ok üretimi
- Köylülerle ticaret
- Köyde gece meşale dikme
- Basit ev ya da duvar inşası
