import type {
  AgentMachine, CustomerThread, DashboardSummary, Order, OrderEvent, ReturnCase, Store, StoreSettings, StoreSettingsView, User,
} from '@dropallnight/shared';
import { mock } from './mock';

export const MOCK = import.meta.env.VITE_MOCK === '1';

export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number) { super(message); }
}

const TOKENS_KEY = 'dan.tokens';
export interface Tokens { accessToken: string; refreshToken: string }
export const tokens = {
  get(): Tokens | null { try { const v = localStorage.getItem(TOKENS_KEY); return v ? JSON.parse(v) : null; } catch { return null; } },
  set(t: Tokens | null) { try { t ? localStorage.setItem(TOKENS_KEY, JSON.stringify(t)) : localStorage.removeItem(TOKENS_KEY); } catch { /* ignore */ } },
};

let refreshing: Promise<Tokens | null> | null = null;
async function refresh(): Promise<Tokens | null> {
  if (!refreshing) {
    refreshing = (async () => {
      const t = tokens.get();
      if (!t) return null;
      const r = await fetch('/api/auth/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: t.refreshToken }) });
      if (!r.ok) { tokens.set(null); return null; }
      const next = (await r.json()) as Tokens;
      tokens.set(next);
      return next;
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

async function request<T>(method: string, path: string, body?: unknown, retry = true): Promise<T> {
  const t = tokens.get();
  const r = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t.accessToken}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (r.status === 401 && retry && t) {
    const next = await refresh();
    if (next) return request<T>(method, path, body, false);
  }
  if (r.status === 204) return undefined as T;
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(data?.error?.code ?? 'internal', data?.error?.message ?? r.statusText, r.status);
  return data as T;
}

export interface OrderPage { items: Order[]; total: number; page: number; pageSize: number }
export type OrderAction = 'retry' | 'stop' | 'approve-shipping' | 'mark-shipped' | 'mark-delivered' | 'cancel';

export interface Api {
  login(email: string, password: string): Promise<{ user: User; accessToken: string; refreshToken: string }>;
  register(email: string, password: string, name: string): Promise<{ user: User; accessToken: string; refreshToken: string }>;
  logout(): Promise<void>;
  me(): Promise<{ user: User; stores: Store[] }>;
  stores(): Promise<Store[]>;
  createStore(input: { name: string; label?: string; colorSeed?: number }): Promise<Store>;
  store(storeId: string): Promise<Store>;
  summary(storeId: string, from: string, to: string): Promise<DashboardSummary>;
  orders(storeId: string, q: { status?: string; q?: string; page?: number; pageSize?: number }): Promise<OrderPage>;
  order(storeId: string, orderId: string): Promise<{ order: Order; events: OrderEvent[] }>;
  orderAction(storeId: string, orderId: string, action: OrderAction): Promise<Order>;
  createOrder(storeId: string, ukOrderId: string): Promise<Order>;
  agents(storeId: string): Promise<AgentMachine[]>;
  pairAgent(storeId: string, role: 'buyer' | 'seller', name: string): Promise<{ agent: AgentMachine; pairingCode: string }>;
  removeAgent(storeId: string, agentId: string): Promise<void>;
  threads(storeId: string): Promise<CustomerThread[]>;
  thread(storeId: string, threadId: string): Promise<CustomerThread>;
  regenerateDraft(storeId: string, threadId: string): Promise<CustomerThread>;
  saveDraft(storeId: string, threadId: string, draft: string): Promise<CustomerThread>;
  sendDraft(storeId: string, threadId: string): Promise<CustomerThread>;
  closeThread(storeId: string, threadId: string): Promise<CustomerThread>;
  returns(storeId: string): Promise<ReturnCase[]>;
  updateReturn(storeId: string, returnId: string, patch: { status?: string; note?: string }): Promise<ReturnCase>;
  settings(storeId: string): Promise<StoreSettingsView>;
  saveSettings(storeId: string, patch: Partial<StoreSettings>): Promise<StoreSettingsView>;
  testMailbox(storeId: string, which: 'seller' | 'sellerRunning'): Promise<{ ok: boolean; message: string }>;
}

const http: Api = {
  login: (email, password) => request('POST', '/api/auth/login', { email, password }),
  register: (email, password, name) => request('POST', '/api/auth/register', { email, password, name }),
  logout: async () => { const t = tokens.get(); if (t) await request('POST', '/api/auth/logout', { refreshToken: t.refreshToken }).catch(() => undefined); tokens.set(null); },
  me: () => request('GET', '/api/me'),
  stores: () => request('GET', '/api/stores'),
  createStore: (input) => request('POST', '/api/stores', input),
  store: (storeId) => request('GET', `/api/stores/${storeId}`),
  summary: (storeId, from, to) => request('GET', `/api/stores/${storeId}/summary?from=${from}&to=${to}`),
  orders: (storeId, q) => request('GET', `/api/stores/${storeId}/orders?` + new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])))),
  order: (storeId, orderId) => request('GET', `/api/stores/${storeId}/orders/${orderId}`),
  orderAction: (storeId, orderId, action) => request('POST', `/api/stores/${storeId}/orders/${orderId}/actions`, { action }),
  createOrder: (storeId, ukOrderId) => request('POST', `/api/stores/${storeId}/orders`, { ukOrderId }),
  agents: (storeId) => request('GET', `/api/stores/${storeId}/agents`),
  pairAgent: (storeId, role, name) => request('POST', `/api/stores/${storeId}/agents/pair`, { role, name }),
  removeAgent: (storeId, agentId) => request('DELETE', `/api/stores/${storeId}/agents/${agentId}`),
  threads: (storeId) => request('GET', `/api/stores/${storeId}/threads`),
  thread: (storeId, threadId) => request('GET', `/api/stores/${storeId}/threads/${threadId}`),
  regenerateDraft: (storeId, threadId) => request('POST', `/api/stores/${storeId}/threads/${threadId}/draft`),
  saveDraft: (storeId, threadId, draft) => request('PUT', `/api/stores/${storeId}/threads/${threadId}/draft`, { draft }),
  sendDraft: (storeId, threadId) => request('POST', `/api/stores/${storeId}/threads/${threadId}/send`),
  closeThread: (storeId, threadId) => request('POST', `/api/stores/${storeId}/threads/${threadId}/close`),
  returns: (storeId) => request('GET', `/api/stores/${storeId}/returns`),
  updateReturn: (storeId, returnId, patch) => request('PATCH', `/api/stores/${storeId}/returns/${returnId}`, patch),
  settings: (storeId) => request('GET', `/api/stores/${storeId}/settings`),
  saveSettings: (storeId, patch) => request('PUT', `/api/stores/${storeId}/settings`, patch),
  testMailbox: (storeId, which) => request('POST', `/api/stores/${storeId}/settings/test-mailbox`, { which }),
};

export const api: Api = MOCK ? mock : http;
