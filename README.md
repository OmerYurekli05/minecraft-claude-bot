# Claude - Minecraft Botu

Arkadaş sunucusunda gezen, savaşan, yemek yiyen, uyuyan, odun/maden toplayan ve tarım yapan bir Minecraft botu.
[Mineflayer](https://github.com/PrismarineJS/mineflayer) ile yazıldı.

- Sürüm: Minecraft **1.21.10** (Paper)
- Sunucu **offline mode** (`online-mode=false`) olmalı; bot hesapsız girer.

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

## Çalıştırma

```bash
npm start
```

## Komutlar (oyun içi chat)

| Komut | Ne yapar |
|---|---|
| `bot yardım` | Komut listesini gösterir |
| `bot gel` / `bot takip` / `bot gez` / `bot dur` | Hareket |
| `bot nerdesin` / `bot zıpla` | Koordinat söyler / zıplar |
| `bot koru` | Seni takip eder, sana saldıran mobları keser |
| `bot burayı koru [yarıçap]` | Bölgede devriye gezer |
| `bot odun kes [sayı]` | Gerçek ağaçlardan odun keser |
| `bot demir bul [sayı]` | Maden kazar (kömür, bakır, altın, elmas, redstone, lapis, zümrüt) |
| `bot tarla [yarıçap]` | Buğday, havuç, patates, pancar biçer ve yeniden eker |
| `bot ver` / `bot hepsini ver` | Topladıklarını sana atar |
| `bot envanter` / `bot saat` / `bot hava` / `bot espri` | Bilgi ve eğlence |

## Kendiliğinden yaptıkları

- Yakındaki düşman moblara saldırır, creeper'dan kaçar
- Acıkınca yemek yer
- Gece yakında yatak varsa uyur
- Yerdeki eşyaları toplar
- Ölen oyuncularla dalga geçer, arada espri yapar
