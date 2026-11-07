# @dropallnight/server

Fastify + Prisma backend for DropAllNight. It owns every decision: the panel and the
`dropallnight.exe` agents are thin clients that talk to it over HTTP and WebSocket.

## Run

```bash
# from the repo root, once
npm install
npm run build --workspace=packages/shared

cd apps/server
cp .env.example .env            # then fill JWT_SECRET and MASTER_KEY (see comments in the file)
npm run db:migrate              # creates apps/server/data/dropallnight.db and runs the seed
npm run dev                     # http://localhost:4000
```

Seed credentials: **demo@dropallnight.app / demo1234**, store "Merrow UK" (id `s_merrow`).
`npm run db:seed` re-runs the seed; it is idempotent.

Checks: `npm run typecheck`, `npm test` (vitest, uses `data/test.db`), `npm run build`.

## Environment

| Var | Meaning |
|---|---|
| `PORT`, `HOST` | listen address (default 4000 / 0.0.0.0) |
| `DATABASE_URL` | Prisma URL. SQLite in dev (`file:../data/dropallnight.db`, relative to `prisma/`); any Prisma provider in production — the schema uses only portable types |
| `JWT_SECRET` | HS256 key for access tokens (15 min) and agent login tokens (10 min) |
| `MASTER_KEY` | 32 random bytes, base64. AES-256-GCM key for secrets at rest (IMAP passwords, AI key) |
| `CORS_ORIGIN` | comma-separated panel origins |
| `ANTHROPIC_API_KEY` | optional fallback when a store has no AI key of its own |

Dev/test boot with throwaway secrets when `JWT_SECRET`/`MASTER_KEY` are unset; production refuses to start without them.

## Layout

```
src/
  app.ts, main.ts          Fastify assembly, WS routes, shutdown
  auth/                    argon2id passwords, JWT, refresh rotation with reuse detection, store-role guards
  routes/                  REST per docs/API.md
  ws/panelHub.ts           panel sockets; membership is re-checked on every subscribe
  ws/agentHub.ts           agent sockets + AgentSession (typed remote-browser handle)
  jobs/                    queue + scheduler (one job per agent, housekeeping every minute)
  mail/                    IMAP polling, mail classifier → order/return/thread state machines
  flows/purchase.ts        server-side port of caparbot's purchase flow
  flows/sendReply.ts       seller-side reply flow (best effort, unverified selectors)
  flows/scripts/*.ts       the DOM scripts sent to the agent, as strings
  ai/replies.ts            Anthropic structured-output drafts for customer messages
prisma/schema.prisma       data model; prisma/seed.ts demo data
test/                      vitest: auth, membership, mail state machine, purchase decisions
```

## How the agent protocol works

`dropallnight.exe` connects to `GET /ws/agent?token=<agentToken>` and sends a `hello`
(`protocol`, `version`, `machineId`). The server checks the token hash, checks that the
machine id matches the one bound at pairing, and answers `welcome`. From then on the server
sends `cmd` envelopes and the agent answers `result`s (types in
`packages/shared/src/protocol.ts`). Commands are deliberately primitive:

| command | meaning |
|---|---|
| `open-tab` / `close-tab` / `navigate` / `url` | tab management by logical name (`source`, `comfy`, `amazon`, `seller`) |
| `evaluate` | run a function-expression string `(args) => {...}` (may be `async`) in the page, return its JSON result |
| `click` / `fill` / `select` | native Playwright actions on a selector |
| `wait` / `screenshot` / `ping` | housekeeping |

Every DOM read and every decision (which delivery option, whether to buy, which flag) is made
in `src/flows/purchase.ts` using the pure functions in `@dropallnight/shared`. The agent only
sees script strings for the duration of one command and never writes them to disk, so a copied
exe is a remote-controlled browser with nobody at the other end.

Pairing: the panel creates a slot with `POST /api/stores/:id/agents/pair` (one-time code, 10
minutes); the exe logs in (`/api/agent/login`), picks the store and role, and redeems the code
with `/api/agent/claim`, receiving a 32-byte random token that is stored hashed and bound to
the machine id. A store's first agent of a role can be claimed without a code.

## Purchase flow stages

`detail → comfy-form → comfy-saving → cart-opening → cart-adding → cart-checkout → buy-clicked →
address-opening/address-form-opening → address-saving → shipping-selected → purchase-submitted →
(verifying) → flagging → complete`, plus the terminal `skipped`, `dry-run`, `blocked`, `stopped`.

Safety rules kept from caparbot: three identical reads before acting on a DOM fact; the two
irreversible clicks (Comfyship Save, Place your order) are recorded as a stage *before* the
click and never retried; a failure after them is reported as "result unknown" instead of
retrying; dry-run stops before Place your order; a Black flag (`flagDecision`) skips the order.
A Comfyship carrier price above `maxShippingDiffUSD` over the SellerRunning budget parks the
job as `waiting` until the panel sends the `approve-shipping` action.

Costs written on completion: `productCostUSD` from the Amazon order total, `warehouseShippingUSD`
from the chosen Comfyship carrier, `saleGBP`/`feesGBP` as read from SellerRunning (converted to
USD with a daily GBP→USD rate from open.er-api.com, cached, with a fallback), `profitUSD` via
`computeProfit`.

## Mail

Each store can configure two IMAP mailboxes (seller account mail and SellerRunning mail). The
watcher polls each once a minute from the last seen UID (`MailCursor`), classifies subjects with
`classifyMail` and drives the state machines in `src/mail/handlers.ts`:

- `Sold, dispatch now` → order `awaiting_sr`
- `Yeni bir siparişiniz var: <id>` → order `queued`, purchase job for the buyer agent
- no SellerRunning mail within `srWaitMinutes + srTimeoutMinutes` → `sr_timeout`
- `Return authorisation notification for Order <id>` → return `authorised`
- `[Önemli] RETURN - #<case> …` → return `arrived` (attached to the single open return, otherwise an unlinked case with a note)
- Amazon buyer messages / Customer Service relays → thread + AI draft (`ai.autoSend` queues the send job)
- `purchased` orders past `warehouseEta + 1 day` with no shipment → `not_delivered`

## Unverified parts

- **Amazon / Comfyship / SellerRunning selectors** in `src/flows/scripts/` are ported from caparbot
  4.7.1 and have not been exercised against the live sites from this server. The SellerRunning
  flag *save* button and the whole Seller Central messaging flow (`flows/sendReply.ts`) are guesses
  and marked as such; a failure there never looks like a failed purchase.
- SellerRunning sale price / fee parsing is heuristic; the panel can edit costs by hand.
- IMAP was tested only for connection logic (no live mailbox).
