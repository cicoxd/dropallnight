# DropAllNight

amazon.com → ara depo (Comfyship) → amazon.co.uk müşterisi dropshipping sürecini yöneten
otomasyon. Üç parça: web paneli, sunucu, makinelerde çalışan `dropallnight.exe`.

- [Mimari](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Güvenlik](docs/SECURITY.md) · [Yol haritası](docs/ROADMAP.md)
- Ekran görüntüleri: `docs/screenshots/`

## Hızlı başlangıç

```bash
npm install
npm run build --workspace=packages/shared
cp apps/server/.env.example apps/server/.env     # JWT_SECRET ve MASTER_KEY üretin
npm run db:migrate --workspace=apps/server
npm run db:seed --workspace=apps/server          # demo@dropallnight.app / demo1234
npm run dev:server                               # http://localhost:4000
npm run dev:web                                  # http://localhost:5173
```

Sunucusuz yalnızca paneli görmek için: `VITE_MOCK=1 npm run dev:web`.

Makine tarafı: `npm run dev:agent` (geliştirme), `npm run build:protected && npm run dist --workspace=apps/agent` (korumalı exe).

## Dizin yapısı

```
packages/shared   ortak tipler, ayar şeması, ajan protokolü, saf karar mantığı (+ testler)
apps/server       Fastify API, Prisma/SQLite, IMAP izleyici, akış motoru, AI taslaklar
apps/web          React paneli
apps/agent        Electron ajanı (dropallnight.exe)
docs              belgeler ve ekran görüntüleri
```

caparbot 4.7.1'in mantığı `packages/shared/src/core.ts` (karar fonksiyonları) ve
`apps/server/src/flows/` (sayfa adımları) içine taşındı; eklenti artık gerekmiyor.
