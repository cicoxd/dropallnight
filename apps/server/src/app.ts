import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { ZodError } from 'zod';
import { config } from './config.js';
import { HttpError } from './errors.js';
import { authRoutes } from './auth/routes.js';
import { storeRoutes } from './routes/stores.js';
import { settingsRoutes } from './routes/settings.js';
import { orderRoutes } from './routes/orders.js';
import { agentRoutes } from './routes/agents.js';
import { threadRoutes } from './routes/threads.js';
import { returnRoutes } from './routes/returns.js';
import { summaryRoutes } from './routes/summary.js';
import { healthRoutes } from './routes/health.js';
import { verifyToken } from './auth/jwt.js';
import { prisma } from './db.js';
import { sha256 } from './crypto.js';
import { panelHub } from './ws/panelHub.js';
import { agentHub } from './ws/agentHub.js';
import { logger } from './logger.js';

export async function buildApp() {
  const app = Fastify({ loggerInstance: logger, bodyLimit: 1_000_000, trustProxy: true });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, { origin: config.corsOrigin.split(',').map(s => s.trim()), credentials: false });
  await app.register(rateLimit, { global: true, max: 300, timeWindow: '1 minute' });
  await app.register(websocket, { options: { maxPayload: 2_000_000 } });

  app.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    if (err instanceof ZodError) return reply.code(400).send({ error: { code: 'validation', message: 'Geçersiz veri.', details: err.flatten() } });
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 429) return reply.code(429).send({ error: { code: 'rate_limited', message: 'Çok fazla istek; biraz bekleyin.' } });
    if (status && status < 500) return reply.code(status).send({ error: { code: 'validation', message: (err as Error).message } });
    app.log.error(err);
    return reply.code(500).send({ error: { code: 'internal', message: 'Sunucu hatası.' } });
  });

  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: { code: 'not_found', message: 'Yol bulunamadı.' } }));

  await app.register(healthRoutes);
  await app.register(authRoutes);
  await app.register(storeRoutes);
  await app.register(settingsRoutes);
  await app.register(orderRoutes);
  await app.register(agentRoutes);
  await app.register(threadRoutes);
  await app.register(returnRoutes);
  await app.register(summaryRoutes);

  // Frames can arrive before the async token lookup finishes; keep them until a hub takes over.
  const withBuffer = async (socket: import('ws').WebSocket, lookup: () => Promise<boolean>) => {
    const early: unknown[][] = [];
    const keep = (...a: unknown[]) => { early.push(a); };
    socket.on('message', keep);
    const ok = await lookup();
    socket.off('message', keep);
    if (!ok) { socket.close(4001, 'unauthorized'); return; }
    for (const a of early) socket.emit('message', ...a);
  };

  app.get('/ws/panel', { websocket: true }, async (socket, req) => {
    const token = String((req.query as { token?: string }).token || '');
    await withBuffer(socket, async () => {
      const claims = token ? await verifyToken(token, 'access') : null;
      if (!claims) return false;
      panelHub.attach(socket, claims.sub);
      return true;
    });
  });

  app.get('/ws/agent', { websocket: true }, async (socket, req) => {
    const token = String((req.query as { token?: string }).token || '');
    await withBuffer(socket, async () => {
      const agent = token ? await prisma.agent.findUnique({ where: { tokenHash: sha256(token) } }) : null;
      if (!agent) return false;
      agentHub.attach(socket, { id: agent.id, storeId: agent.storeId, role: agent.role as 'buyer' | 'seller', machineId: agent.machineId });
      return true;
    });
  });

  return app;
}
