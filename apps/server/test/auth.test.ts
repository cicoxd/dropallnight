import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { makeUserAndStore } from './helpers.js';

let app: Awaited<ReturnType<typeof buildApp>>;
beforeAll(async () => { app = await buildApp(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe('auth', () => {
  it('registers, logs in, refreshes with rotation and detects reuse', async () => {
    const reg = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email: 'new@test.local', password: 'password123', name: 'New' } });
    expect(reg.statusCode).toBe(200);
    const { accessToken, refreshToken } = reg.json();
    expect(accessToken).toBeTruthy();

    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${accessToken}` } });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe('new@test.local');

    const bad = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'new@test.local', password: 'wrongpass1' } });
    expect(bad.statusCode).toBe(401);
    expect(bad.json().error.code).toBe('unauthorized');

    const r1 = await app.inject({ method: 'POST', url: '/api/auth/refresh', payload: { refreshToken } });
    expect(r1.statusCode).toBe(200);
    const second = r1.json().refreshToken;
    expect(second).not.toBe(refreshToken);

    // Replaying the first (rotated) token revokes the whole family.
    const reuse = await app.inject({ method: 'POST', url: '/api/auth/refresh', payload: { refreshToken } });
    expect(reuse.statusCode).toBe(401);
    const afterReuse = await app.inject({ method: 'POST', url: '/api/auth/refresh', payload: { refreshToken: second } });
    expect(afterReuse.statusCode).toBe(401);
  });

  it('rejects requests without a token', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/stores' });
    expect(r.statusCode).toBe(401);
  });
});

describe('store membership guard', () => {
  it('hides other users\' stores and enforces roles', async () => {
    const a = await makeUserAndStore({ email: 'a@test.local' });
    const b = await makeUserAndStore({ email: 'b@test.local' });
    const login = async (email: string) => (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'password123' } })).json().accessToken as string;
    const ta = await login(a.user.email), tb = await login(b.user.email);

    const own = await app.inject({ method: 'GET', url: `/api/stores/${a.store.id}/settings`, headers: { authorization: `Bearer ${ta}` } });
    expect(own.statusCode).toBe(200);
    expect(own.json().ai.hasApiKey).toBe(false);

    const other = await app.inject({ method: 'GET', url: `/api/stores/${a.store.id}/settings`, headers: { authorization: `Bearer ${tb}` } });
    expect(other.statusCode).toBe(404);

    await prisma.storeMember.create({ data: { storeId: a.store.id, userId: b.user.id, role: 'viewer' } });
    const asViewer = await app.inject({ method: 'GET', url: `/api/stores/${a.store.id}/orders`, headers: { authorization: `Bearer ${tb}` } });
    expect(asViewer.statusCode).toBe(200);
    const viewerWrite = await app.inject({ method: 'PUT', url: `/api/stores/${a.store.id}/settings`, headers: { authorization: `Bearer ${tb}` }, payload: { dryRun: false } });
    expect(viewerWrite.statusCode).toBe(403);
    const viewerDelete = await app.inject({ method: 'DELETE', url: `/api/stores/${a.store.id}`, headers: { authorization: `Bearer ${tb}` } });
    expect(viewerDelete.statusCode).toBe(403);
  });

  it('stores secrets write-only and encrypted', async () => {
    const a = await makeUserAndStore({ email: 'c@test.local' });
    const t = (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: a.user.email, password: 'password123' } })).json().accessToken;
    const put = await app.inject({ method: 'PUT', url: `/api/stores/${a.store.id}/settings`, headers: { authorization: `Bearer ${t}` }, payload: { ai: { apiKey: 'sk-ant-secret' }, sellerMailbox: { host: 'imap.gmail.com', user: 'x@gmail.com', password: 'app-pass' } } });
    expect(put.statusCode).toBe(200);
    expect(put.json().ai.hasApiKey).toBe(true);
    expect(JSON.stringify(put.json())).not.toContain('sk-ant-secret');
    expect(put.json().sellerMailbox.hasPassword).toBe(true);
    const row = await prisma.storeSettings.findUniqueOrThrow({ where: { storeId: a.store.id } });
    expect(row.json).not.toContain('sk-ant-secret');
    expect(row.json).not.toContain('app-pass');
    expect(row.aiApiKeyEnc).toBeTruthy();
  });
});
