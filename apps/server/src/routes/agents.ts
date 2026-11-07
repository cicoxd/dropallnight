import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { newId, pairingCode, randomToken, sha256, verifyPassword } from '../crypto.js';
import { conflict, notFound, unauthorized, validation } from '../errors.js';
import { requireStoreMember } from '../auth/guards.js';
import { toAgent } from '../serialize.js';
import { agentHub } from '../ws/agentHub.js';
import { audit } from '../audit.js';
import { issueToken, verifyToken } from '../auth/jwt.js';
import { config } from '../config.js';
import { toStore } from './stores.js';
import { bearer } from '../auth/guards.js';


export async function agentRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/stores/:storeId/agents', { preHandler: requireStoreMember('viewer') }, async (req) => {
    const { storeId } = req.params as { storeId: string };
    const agents = await prisma.agent.findMany({ where: { storeId }, orderBy: { createdAt: 'asc' } });
    return agents.map(a => toAgent(a, agentHub.isOnline(a.id), agentHub.currentJob(a.id)));
  });

  /** Panel-side pairing: creates a slot and a one-time code the exe can redeem. */
  app.post('/api/stores/:storeId/agents/pair', { preHandler: requireStoreMember('admin') }, async (req, reply) => {
    const { storeId } = req.params as { storeId: string };
    const body = z.object({ role: z.enum(['buyer', 'seller']), name: z.string().min(1).max(60) }).safeParse(req.body);
    if (!body.success) throw validation('role ve name gerekli.');
    const code = pairingCode();
    const agent = await prisma.agent.create({
      data: { id: newId(), storeId, role: body.data.role, name: body.data.name, pairingCodeHash: sha256(code), pairingExpiresAt: new Date(Date.now() + 10 * 60_000) },
    });
    await audit('agent.pair.create', { userId: req.userId, storeId, ip: req.ip, detail: { agentId: agent.id, role: agent.role } });
    return reply.code(201).send({ agent: toAgent(agent, false, null), pairingCode: code });
  });

  app.delete('/api/stores/:storeId/agents/:agentId', { preHandler: requireStoreMember('admin') }, async (req, reply) => {
    const { storeId, agentId } = req.params as { storeId: string; agentId: string };
    const agent = await prisma.agent.findFirst({ where: { id: agentId, storeId } });
    if (!agent) throw notFound('Ajan bulunamadı.');
    const conn = agentHub.get(agentId);
    if (conn) { try { conn.ws.close(4006, 'removed'); } catch { /* */ } }
    await prisma.agent.delete({ where: { id: agentId } });
    await audit('agent.delete', { userId: req.userId, storeId, ip: req.ip, detail: { agentId } });
    return reply.code(204).send();
  });

  /* ------------------------ exe side ------------------------ */

  const limited = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  app.post('/api/agent/login', limited, async (req) => {
    const body = z.object({ email: z.string().email(), password: z.string().min(8) }).safeParse(req.body);
    if (!body.success) throw validation('Geçersiz giriş.');
    const user = await prisma.user.findUnique({ where: { email: body.data.email.toLowerCase() } });
    if (!user || !(await verifyPassword(user.passwordHash, body.data.password))) throw unauthorized('E-posta veya şifre hatalı.');
    const memberships = await prisma.storeMember.findMany({ where: { userId: user.id, role: { in: ['owner', 'admin'] } }, include: { store: { include: { settings: true } } } });
    await audit('agent.login', { userId: user.id, ip: req.ip });
    return { accessToken: await issueToken(user.id, 'agent-login', config.agentLoginTtlSec), stores: memberships.map(m => toStore(m.store, m.store.settings?.productCount ?? 0)) };
  });

  /**
   * Claim a machine for a store. Either redeems a pairing code created in the
   * panel, or (when the store has no agent of that role yet) creates one.
   */
  app.post('/api/agent/claim', limited, async (req) => {
    const token = bearer(req);
    const claims = token ? await verifyToken(token, 'agent-login') : null;
    if (!claims) throw unauthorized();
    const body = z.object({ storeId: z.string().min(1), role: z.enum(['buyer', 'seller']), machineId: z.string().min(8).max(200), name: z.string().min(1).max(60), pairingCode: z.string().max(12).optional() }).safeParse(req.body);
    if (!body.success) throw validation('storeId, role, machineId ve name gerekli.');
    const member = await prisma.storeMember.findUnique({ where: { storeId_userId: { storeId: body.data.storeId, userId: claims.sub } } });
    if (!member || member.role === 'viewer') throw unauthorized('Bu mağazada ajan eşleme yetkiniz yok.');

    let agent = null;
    if (body.data.pairingCode) {
      agent = await prisma.agent.findFirst({ where: { storeId: body.data.storeId, role: body.data.role, pairingCodeHash: sha256(body.data.pairingCode.toUpperCase()), pairingExpiresAt: { gt: new Date() } } });
      if (!agent) throw unauthorized('Eşleme kodu geçersiz veya süresi dolmuş.');
    } else {
      // Re-claim by the same machine, or first agent of this role.
      agent = await prisma.agent.findFirst({ where: { storeId: body.data.storeId, role: body.data.role, machineId: body.data.machineId } })
        ?? await prisma.agent.findFirst({ where: { storeId: body.data.storeId, role: body.data.role, machineId: null, pairingCodeHash: null } });
      if (!agent) {
        const existing = await prisma.agent.count({ where: { storeId: body.data.storeId, role: body.data.role } });
        if (existing > 0) throw conflict('Bu rol için zaten bir makine eşlenmiş. Panelden eşleme kodu oluşturun.');
        agent = await prisma.agent.create({ data: { id: newId(), storeId: body.data.storeId, role: body.data.role, name: body.data.name } });
      }
    }
    const agentToken = randomToken(32);
    await prisma.agent.update({ where: { id: agent.id }, data: { name: body.data.name, machineId: body.data.machineId, tokenHash: sha256(agentToken), pairingCodeHash: null, pairingExpiresAt: null } });
    await audit('agent.claim', { userId: claims.sub, storeId: body.data.storeId, ip: req.ip, detail: { agentId: agent.id, role: agent.role } });
    return { agentToken, agentId: agent.id, storeId: agent.storeId, role: agent.role };
  });
}
