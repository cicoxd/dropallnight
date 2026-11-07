import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { hashPassword, newId, randomToken, sha256, verifyPassword } from '../crypto.js';
import { config } from '../config.js';
import { conflict, unauthorized, validation } from '../errors.js';
import { issueToken } from './jwt.js';
import { requireUser } from './guards.js';
import { audit } from '../audit.js';
import { toStore } from '../routes/stores.js';

const credentials = z.object({ email: z.string().email().max(200), password: z.string().min(8).max(200) });
const register = credentials.extend({ name: z.string().min(1).max(100) });

export function toUser(u: { id: string; email: string; name: string; createdAt: Date }) {
  return { id: u.id, email: u.email, name: u.name, createdAt: u.createdAt.toISOString() };
}

export async function issueSession(userId: string, familyId = newId()) {
  const accessToken = await issueToken(userId, 'access', config.accessTokenTtlSec);
  const refreshToken = randomToken(32);
  await prisma.refreshToken.create({
    data: { id: newId(), userId, familyId, tokenHash: sha256(refreshToken), expiresAt: new Date(Date.now() + config.refreshTokenTtlSec * 1000) },
  });
  return { accessToken, refreshToken };
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const limited = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };

  app.post('/api/auth/register', limited, async (req) => {
    const body = register.safeParse(req.body);
    if (!body.success) throw validation('Geçersiz kayıt bilgileri.', body.error.flatten());
    const email = body.data.email.toLowerCase();
    if (await prisma.user.findUnique({ where: { email } })) throw conflict('Bu e-posta zaten kayıtlı.');
    const user = await prisma.user.create({ data: { id: newId(), email, name: body.data.name, passwordHash: await hashPassword(body.data.password) } });
    await audit('auth.register', { userId: user.id, ip: req.ip });
    return { user: toUser(user), ...(await issueSession(user.id)) };
  });

  app.post('/api/auth/login', limited, async (req) => {
    const body = credentials.safeParse(req.body);
    if (!body.success) throw validation('Geçersiz giriş bilgileri.');
    const user = await prisma.user.findUnique({ where: { email: body.data.email.toLowerCase() } });
    if (!user || !(await verifyPassword(user.passwordHash, body.data.password))) {
      await audit('auth.login.failed', { ip: req.ip, detail: { email: body.data.email } });
      throw unauthorized('E-posta veya şifre hatalı.');
    }
    await audit('auth.login', { userId: user.id, ip: req.ip });
    return { user: toUser(user), ...(await issueSession(user.id)) };
  });

  app.post('/api/auth/refresh', limited, async (req) => {
    const body = z.object({ refreshToken: z.string().min(10) }).safeParse(req.body);
    if (!body.success) throw validation('refreshToken gerekli.');
    const hash = sha256(body.data.refreshToken);
    const row = await prisma.refreshToken.findUnique({ where: { tokenHash: hash } });
    if (!row) throw unauthorized('Oturum geçersiz.');
    if (row.revokedAt) {
      // Reuse of a rotated token: someone replayed it. Kill the whole family.
      await prisma.refreshToken.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      await audit('auth.refresh.reuse', { userId: row.userId, ip: req.ip });
      throw unauthorized('Oturum geçersiz kılındı.');
    }
    if (row.expiresAt < new Date()) throw unauthorized('Oturum süresi dolmuş.');
    const next = await issueSession(row.userId, row.familyId);
    await prisma.refreshToken.update({ where: { id: row.id }, data: { revokedAt: new Date(), replacedBy: sha256(next.refreshToken) } });
    return next;
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const body = z.object({ refreshToken: z.string().min(10) }).safeParse(req.body);
    if (body.success) {
      const row = await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(body.data.refreshToken) } });
      if (row) await prisma.refreshToken.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    return reply.code(204).send();
  });

  app.get('/api/me', { preHandler: requireUser }, async (req) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.userId! } });
    const memberships = await prisma.storeMember.findMany({ where: { userId: user.id }, include: { store: { include: { settings: true } } }, orderBy: { createdAt: 'asc' } });
    return { user: toUser(user), stores: memberships.map((m) => toStore(m.store, m.store.settings?.productCount ?? 0)) };
  });
}
