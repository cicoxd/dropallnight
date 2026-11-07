import type { AgentRole, Store } from '@dropallnight/shared';

export interface LoginResult { accessToken: string; stores: Store[] }

async function post<T>(serverUrl: string, pathName: string, body: unknown, bearer?: string): Promise<T> {
  const url = serverUrl.replace(/\/+$/, '') + pathName;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    throw new Error('Sunucuya ulaşılamadı: ' + (e instanceof Error ? e.message : String(e)));
  }
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  if (!res.ok) {
    const msg = json?.error?.message || json?.message || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return json as T;
}

export function login(serverUrl: string, email: string, password: string): Promise<LoginResult> {
  return post<LoginResult>(serverUrl, '/api/agent/login', { email, password });
}

export function claim(serverUrl: string, accessToken: string, body: { storeId: string; role: AgentRole; machineId: string; name: string }): Promise<{ agentToken: string }> {
  return post<{ agentToken: string }>(serverUrl, '/api/agent/claim', body, accessToken);
}
