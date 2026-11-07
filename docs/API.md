# DropAllNight HTTP + WebSocket API (v1)

Base URL: `http://localhost:4000` in development. All JSON. Dates are ISO-8601 strings.
Money is a number in the currency named by the field (`...USD`, `...GBP`).

## Auth

Cookie-less. The panel sends `Authorization: Bearer <accessToken>`.
Access tokens live 15 minutes; refresh tokens 30 days (rotated on every use).

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/api/auth/register` | `{email, password, name}` | `{user, accessToken, refreshToken}` |
| POST | `/api/auth/login` | `{email, password}` | `{user, accessToken, refreshToken}` |
| POST | `/api/auth/refresh` | `{refreshToken}` | `{accessToken, refreshToken}` |
| POST | `/api/auth/logout` | `{refreshToken}` | `204` |
| GET | `/api/me` | | `{user, stores: Store[]}` |

Errors: `{error: {code, message}}` with 4xx/5xx. Codes: `unauthorized`, `forbidden`, `not_found`, `validation`, `conflict`, `rate_limited`, `internal`.

## Stores

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/stores` | | `Store[]` (stores the user belongs to) |
| POST | `/api/stores` | `{name, label?, colorSeed?}` | `Store` |
| GET | `/api/stores/:storeId` | | `Store` |
| PATCH | `/api/stores/:storeId` | `{name?, label?, colorSeed?}` | `Store` |
| DELETE | `/api/stores/:storeId` | | `204` (owner only) |
| GET | `/api/stores/:storeId/settings` | | `StoreSettingsView` |
| PUT | `/api/stores/:storeId/settings` | `Partial<StoreSettings>` (deep-merged, secrets write-only) | `StoreSettingsView` |
| POST | `/api/stores/:storeId/settings/test-mailbox` | `{which: 'seller' \| 'sellerRunning'}` | `{ok, message}` |
| GET | `/api/stores/:storeId/summary?from&to` | | `DashboardSummary` |

## Orders

| Method | Path | Query/Body | Response |
|---|---|---|---|
| GET | `/api/stores/:storeId/orders` | `?status=&q=&page=&pageSize=` | `{items: Order[], total, page, pageSize}` |
| GET | `/api/stores/:storeId/orders/:orderId` | | `{order: Order, events: OrderEvent[]}` |
| POST | `/api/stores/:storeId/orders` | `{ukOrderId}` (manual entry) | `Order` |
| POST | `/api/stores/:storeId/orders/:orderId/actions` | `{action}` | `Order` |
| PATCH | `/api/stores/:storeId/orders/:orderId` | editable fields (`costs`, `trackingNumber`, `trackingUrl`, `status`) | `Order` |

`action` ∈ `retry` (re-queue a blocked/skipped order), `stop`, `approve-shipping` (accept a higher Comfyship price), `mark-shipped`, `mark-delivered`, `cancel`.

## Agents (machines)

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/stores/:storeId/agents` | | `AgentMachine[]` |
| POST | `/api/stores/:storeId/agents/pair` | `{role, name}` | `{agent: AgentMachine, pairingCode}` — one-time code, 10 min |
| DELETE | `/api/stores/:storeId/agents/:agentId` | | `204` |

Agent side (used by dropallnight.exe, not the panel):

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/api/agent/login` | `{email, password}` | `{accessToken, stores: Store[]}` (short-lived) |
| POST | `/api/agent/claim` | `{storeId, role, machineId, name}` + bearer access token | `{agentToken}` — long-lived, bound to machineId |
| WS | `/ws/agent?token=<agentToken>` | protocol in `packages/shared/src/protocol.ts` | |

## Customer messages

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/stores/:storeId/threads?status=` | | `CustomerThread[]` |
| GET | `/api/stores/:storeId/threads/:threadId` | | `CustomerThread` |
| POST | `/api/stores/:storeId/threads/:threadId/draft` | | `CustomerThread` (AI regenerates the draft) |
| PUT | `/api/stores/:storeId/threads/:threadId/draft` | `{draft}` | `CustomerThread` |
| POST | `/api/stores/:storeId/threads/:threadId/send` | | `CustomerThread` (queues a job on the seller agent) |
| POST | `/api/stores/:storeId/threads/:threadId/close` | | `CustomerThread` |

## Returns

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/stores/:storeId/returns` | | `ReturnCase[]` |
| PATCH | `/api/stores/:storeId/returns/:returnId` | `{status?, note?}` | `ReturnCase` |

## Panel live events

`WS /ws/panel?token=<accessToken>` — server pushes `PanelEvent` JSON objects (see `protocol.ts`).
The client subscribes with `{kind:'subscribe', storeId}` and may change the store at any time.

## Health

`GET /api/health` → `{ok: true, version, time}`
