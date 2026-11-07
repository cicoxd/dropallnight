# DropAllNight — Mimari

## Parçalar

```
┌──────────────────────┐        ┌──────────────────────────────┐        ┌──────────────────────┐
│  Web paneli          │ HTTPS  │  Sunucu                      │  WSS   │  dropallnight.exe    │
│  apps/web            │◄──────►│  apps/server                 │◄──────►│  apps/agent          │
│  React + Vite        │  + WS  │  Fastify + Prisma + SQLite   │        │  Electron + Chrome   │
└──────────────────────┘        │  posta izleyici (IMAP)       │        │  (alıcı / satıcı)    │
                                │  akış motoru (purchase.ts)   │        └──────────────────────┘
                                │  AI cevap taslakları         │
                                └──────────────────────────────┘
                                         ▲
                                         │ IMAP
                        ┌────────────────┴────────────────┐
                        │ Satıcı posta kutusu             │
                        │ SellerRunning posta kutusu      │
                        └─────────────────────────────────┘
```

`packages/shared` her üç tarafın ortak dili: alan modeli (`domain.ts`), ayar şeması (`settings.ts`),
ajan protokolü (`protocol.ts`) ve caparbot'tan taşınan saf karar mantığı (`core.ts`).

## Temel tasarım kararı: ajan sadece bir uzak tarayıcıdır

dropallnight.exe hiçbir iş kuralı bilmez. Bildiği tek şey şudur: sekme aç, adrese git, sunucunun
gönderdiği betiği sayfada çalıştır, tıkla, yaz, ekran görüntüsü al. Hangi sayfaya gidileceği,
hangi seçicinin okunacağı, teslimat seçeneğinin nasıl seçileceği, bayrağın ne olacağı, satın
alınıp alınmayacağı — hepsi sunucuda karar verilir ve o anda komut olarak gönderilir.

Bunun iki sonucu var:

1. **Kopyalanabilir bir şey yok.** Exe'yi tersine çevirmek, içinde "WebSocket üzerinden komut al,
   Playwright ile uygula" dışında bir şey göstermez. Betikler diske yazılmaz, günlüğe basılmaz.
2. **Amazon/SellerRunning/Comfyship arayüzü değişince** yalnızca sunucu güncellenir; makinelerdeki
   exe'ye dokunulmaz.

## Sipariş akışı (adım adım)

1. Satıcı posta kutusuna `Sold, dispatch now: …` gelir → sunucu `awaiting_sr` durumunda sipariş açar.
2. SellerRunning posta kutusuna `(.UK) Yeni bir siparişiniz var: 205-…` gelir → sipariş `queued`.
   `srWaitMinutes + srTimeoutMinutes` içinde gelmezse `sr_timeout`.
3. Zamanlayıcı, mağazanın çevrimiçi **alıcı** makinesine `purchase` işini verir.
4. Akış motoru (`apps/server/src/flows/purchase.ts`) caparbot'un aşamalarını sırayla yürütür:
   `detail → comfy-form → comfy-saving → cart → address → shipping → purchase → verifying → flagging`.
   Her aşamada sunucu DOM'u okumak için betik gönderir, üç kararlı okuma görmeden tıklamaz,
   geri alınamaz sınırlarda (Comfyship Kaydet, Place your order) asla otomatik tekrar denemez.
5. Teslimat seçimi `chooseDelivery` ile (ücretsiz, deponun açık olduğu gün, 09–18 arası en erken),
   bayrak `flagDecision` ile (Siyah = alma, Gri = 4+ gün var, Kırmızı = yakında).
   Teslimat sınırı ayarı iki modlu: mutlak gün veya UK son teslimden N gün önce.
6. Satın alma sonrası SellerRunning siparişine ayarlardaki bayrak işaretlenir, maliyetler
   doldurulur: amazon.com gerçek toplamı (kupon dahil), Comfyship kargo ücreti (SH maliyet),
   GBP→USD çevrimi günün kuruyla, kâr = satış − ürün − depo kargosu − komisyon.
7. `warehouseEta + 1 gün` geçtiğinde çıkış yoksa `not_delivered`.
8. Depo sonrası kargo takibi ayrı bir API ile yapılacak (yol haritasında).

## Müşteri mesajları

Satıcı posta kutusundaki Amazon mesajları `CustomerThread` olur. AI (Anthropic SDK,
`claude-opus-5-5`, yapılandırılmış çıktı) mesajı sınıflandırır ve **yalnızca sipariş kaydındaki
gerçeklerle** taslak yazar: durum, tarihler, taşıyıcı, takip numarası. Olmamış bir şey vaat
etmemesi sistem isteminde açıkça yasaktır; `needsHuman` dönerse taslak yazılmaz, panelde
"yanıt bekliyor" kalır. `ai.autoSend` kapalıyken her taslak panelde onay bekler; açıkken satıcı
makinesine `send-reply` işi verilir.

## İadeler

`Return authorisation notification for Order …` → `authorised`. `[Önemli] RETURN - #case …` →
`arrived`. İade oluşturma adımı henüz tanımlanmadı (kullanıcı daha sonra anlatacak).

## Veri modeli

Bkz. `apps/server/prisma/schema.prisma`. Tipler `packages/shared/src/domain.ts` ile birebir.

## Çoklu mağaza

Her kullanıcı birden çok mağazaya üye olabilir (`owner/admin/viewer`). Ayarlar, posta kutuları,
makineler, siparişler ve AI anahtarı mağaza başınadır. Panelde girişten sonra mağaza seçilir.
