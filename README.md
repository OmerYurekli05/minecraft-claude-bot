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

`config.json` içinde sunucu adresini ve botun adını ayarla:

```json
{
  "host": "sunucu-ip",
  "port": 25565,
  "username": "Claude",
  "version": "1.21.10",
  "wanderRadius": 20
}
```

İstersen `"home": { "x": 0, "y": 64, "z": 0 }` ekleyerek evini baştan verebilirsin.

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
| `bot ver` / `bot hepsini ver` | Topladıklarını sana atar |
| `bot envanter` / `bot saat` / `bot hava` / `bot espri` | Bilgi ve eğlence |

## Ekip: orkestra şefi modu

Claude, kendi adının sonuna numara ekleyerek (`Claude_1` ... `Claude_10`) yardımcı botlar açar. Her yardımcı ayrı
bir süreçte çalışır, chat'e yazmaz (spam olmasın diye), sadece Claude'dan emir alır. Claude ne olduğunu chat'te duyurur.

| Komut | Ne yapar |
|---|---|
| `bot ekip kur [1-10]` | Ekip kurar (varsayılan 5). Meslekler sırayla: bekçi, oduncu, bekçi, çiftçi, madenci, bekçi, oduncu, muhafız, bekçi, madenci |
| `bot ekip ekle [sayı] [meslek]` | Belli meslekte yeni bot ekler (`bot ekip ekle 2 bekçi`) |
| `bot ekip çıkar [isim\|meslek\|hepsi]` | Bot(lar)ı ekipten çıkarır |
| `bot ekip dağıt` | Bütün ekibi kapatır |
| `bot ekip durum` | Herkesin mesleği, canı, açlığı, ne yaptığı |
| `bot ekip rapor` | Ekibin çantalarındaki odun/taş/maden/ekin toplamı, şimdiye kadar kırılanlar ve kadro |
| `bot ekip görev [kim] [meslek] [maden]` | Meslek değiştirir (`bot ekip görev claude_2 madenci demir`, `bot ekip görev oduncu bekçi`) |
| `bot ekip köy burası [yarıçap]` | Köy merkezini senin olduğun yer yapar |
| `bot ekip köy koru [yarıçap]` | Herkes (muhafız hariç) köy nöbetine geçer, köy bölgelere ayrılır |
| `bot ekip gel` / `takip` / `dur` / `ver` | Toplu emirler |
| `bot ekip işe dön` | Herkes varsayılan mesleğine döner |

**İsimle seslenme:** Şefe `bot ...` yerine `claude ...` diye de seslenebilirsin. Tek bir yardımcıya doğrudan:
`claude_3 gel`, `claude_3 takip`, `claude_3 dur`, `claude_3 ver`, `claude_3 durum`, `claude_3 git` (ekipten çıkar),
`claude_3 madenci demir` (meslek ver).

**Meslekler**

- **Bekçi:** Köyün kendi bölgesinde devriye gezer. Bekçiler köyün etrafına saat kadranı gibi eşit dağıtılır.
- **Oduncu:** Sürekli gerçek ağaçlardan odun keser. Çantası dolunca 32 blok içindeki sandığa/varile bırakır (madenci de öyle).
- **Madenci:** Kazması yoksa önce yakındaki sandığa bakar, orada da yoksa odun toplayıp kendisi yapar, sonra taş kazmaya geçip maden kazar. Karanlıkta kömür ve çubuktan meşale yapıp diker.
- **Çiftçi:** Köydeki tarlayı biçer ve yeniden eker.
- **Muhafız:** Komutu veren oyuncuyu takip edip korur.
- **Gezgin:** Etrafta dolaşır.

**Şefin kendi verdiği kararlar**

- Gece olunca oduncu, madenci, çiftçi ve gezginleri köy nöbetine çağırır, sabah işlerine geri yollar.
- Bir bot zorlu bir mobla (ravager, vindicator, cadı, creeper...) savaşıyorsa ya da canı azalırsa en yakın boştaki bekçiyi yardıma yollar.
- Ölen bot eşyalarını almaya gider ve işine döner. Çöken bot 15 sn sonra yeniden açılır (en fazla 5 kez).
- Kazması ya da yemeği olmayan botu chat'te duyurur.
- Botlar sunucuya 5 sn arayla girer (sunucu hızlı bağlantıları atabiliyor). En fazla 10 bot.

## İnsan gibi davranışlar

- **Yaşa modu:** Gündüz kendi kararıyla odun keser, kazma yapar, yakındaki tarlayı biçer, oyuncuların yanına gidip laf atar. Akşam eve döner, gece yatak varsa uyur.
- Chat'e anında değil, kısa bir tepki ve "yazma" süresiyle cevap verir. Cevapları her seferinde biraz farklı.
- Dururken etrafına bakınır, yakındaki oyunculara ve hayvanlara döner, arada zıplar ya da eğilip selam verir. Bakış dönüşleri yumuşaktır.
- Vuruş aralığı hafif rastgeledir, kazarken ara sıra soluklanır.
- Yay ve oku varsa mobla mesafeyi koruyup ok düşüşünü hesaba katarak uzaktan atar. Kalkanı varsa iskelet/yağmacı gibi okçulara yaklaşırken kalkanı kaldırır.
- Daha iyi zırh ve kalkan bulunca kendisi giyer.
- Acıkıp yemeği kalmayınca yakındaki sandıktan yemek alır.
- Canı azsa ve yiyeceği yoksa ölmek yerine geri çekilir.
- Ölünce eşyalarının kaldığı yere geri gider.
- Sunucuya giren oyuncuyu karşılar, "naber", "teşekkürler" gibi mesajlara cevap verir.
- Köyde demir golemle ve oyuncuların köpekleriyle kavga etmez.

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
