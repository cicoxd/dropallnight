# Güvenlik notları

Hedef iki şey: (1) projeyi kopyalamak isteyenlere kopyalanacak bir şey bırakmamak,
(2) kayıt olan insanların verilerini korumak.

## Kopyalanmaya karşı

| Önlem | Nerede |
|---|---|
| İş mantığının tamamı sunucuda; exe yalnızca komut uygular | `apps/server/src/flows/*`, `apps/agent/src/main/executor.ts` |
| DOM betikleri her komutta gönderilir, ajan diske yazmaz, loglamaz | `protocol.ts` → `evaluate` |
| Ajan jetonu 32 bayt rastgele, sunucuda hash'li, makine kimliğine bağlı | `POST /api/agent/claim`, `agentHub.ts` |
| Jeton cihazda `safeStorage` (DPAPI / Keychain) ile şifreli | `apps/agent/src/main/config.ts` |
| Üretim derlemesi: javascript-obfuscator (control-flow flattening, RC4 string array, dead code) + bytenode V8 bytecode + asar | `apps/agent/scripts/protect.mjs` |
| Paketlenmemiş çalıştırma üretimde reddedilir, devtools kapalı, `contextIsolation`, `nodeIntegration: false` | `apps/agent/src/main/index.ts` |

Dürüst not: obfuscation ve bytecode, kararlı bir tersine mühendisi durdurmaz; yalnızca maliyeti
yükseltir. Asıl koruma, exe'de çalınacak mantığın olmamasıdır. Sunucu kodunu asla dağıtmayın.

## Kullanıcı verisi

- Şifreler argon2id ile hash'lenir.
- Erişim jetonu 15 dk, yenileme jetonu 30 gün; her kullanımda döndürülür, tekrar kullanım tespit
  edilirse oturum ailesi iptal edilir.
- IMAP şifreleri, AI anahtarı ve Discord webhook'u `MASTER_KEY` ile AES-256-GCM şifreli saklanır,
  panele hiçbir zaman geri gönderilmez (yalnızca `hasPassword` / `hasApiKey`).
- Her gövde zod ile doğrulanır; giriş uç noktaları hız sınırlıdır; CORS yalnızca panel adresine.
- Denetim günlüğü: giriş, ayar değişikliği, makine eşleme, sipariş işlemleri.
- Üretimde: TLS zorunlu (ters vekil), `MASTER_KEY` ve `JWT_SECRET` ortam değişkeninde, SQLite
  yerine Postgres (şema taşınabilir), düzenli yedek.

## Operasyonel güvenlik

- Makinelerdeki Chrome profili ayrı bir klasördedir; Amazon / SellerRunning / Comfyship oturumunu
  siz elle açarsınız. Yazılım parola görmez, girmez.
- Test modu varsayılan açıktır: "Place your order" tıklanmaz. Canlıya geçiş panelden bilinçli
  yapılır.
- Geri alınamaz adımlar (Comfyship Kaydet, Place your order) tek seferliktir; sonuç belirsizse
  sipariş `needs_attention` olur ve insan bakar. Otomatik tekrar yoktur.
