import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { conflict, notFound, validation } from '../errors.js';
import { requireStoreMember } from '../auth/guards.js';
import { toThread } from '../serialize.js';
import { panelHub } from '../ws/panelHub.js';
import { draftReply } from '../ai/replies.js';
import { enqueueJob } from '../jobs/jobs.js';
import { audit } from '../audit.js';

const include = { messages: true } as const;

export async function threadRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/stores/:storeId/threads', { preHandler: requireStoreMember('viewer') }, async (req) => {
    const { storeId } = req.params as { storeId: string };
    const q = z.object({ status: z.string().optional() }).safeParse(req.query);
    const statuses = q.success && q.data.status ? q.data.status.split(',') : [];
    const rows = await prisma.customerThread.findMany({ where: { storeId, ...(statuses.length ? { status: { in: statuses } } : {}) }, include, orderBy: { lastInboundAt: 'desc' } });
    return rows.map(toThread);
  });

  const load = async (storeId: string, threadId: string) => {
    const t = await prisma.customerThread.findFirst({ where: { id: threadId, storeId }, include });
    if (!t) throw notFound('Mesaj bulunamadı.');
    return t;
  };

  app.get('/api/stores/:storeId/threads/:threadId', { preHandler: requireStoreMember('viewer') }, async (req) => {
    const { storeId, threadId } = req.params as { storeId: string; threadId: string };
    return toThread(await load(storeId, threadId));
  });

  app.post('/api/stores/:storeId/threads/:threadId/draft', { preHandler: requireStoreMember('admin') }, async (req) => {
    const { storeId, threadId } = req.params as { storeId: string; threadId: string };
    await load(storeId, threadId);
    await draftReply(threadId);
    return toThread(await load(storeId, threadId));
  });

  app.put('/api/stores/:storeId/threads/:threadId/draft', { preHandler: requireStoreMember('admin') }, async (req) => {
    const { storeId, threadId } = req.params as { storeId: string; threadId: string };
    const body = z.object({ draft: z.string().max(8000) }).safeParse(req.body);
    if (!body.success) throw validation('draft gerekli.');
    await load(storeId, threadId);
    await prisma.customerThread.update({ where: { id: threadId }, data: { draft: body.data.draft, status: 'drafted' } });
    panelHub.publish({ kind: 'thread.updated', storeId, threadId });
    return toThread(await load(storeId, threadId));
  });

  app.post('/api/stores/:storeId/threads/:threadId/send', { preHandler: requireStoreMember('admin') }, async (req) => {
    const { storeId, threadId } = req.params as { storeId: string; threadId: string };
    const t = await load(storeId, threadId);
    if (!t.draft?.trim()) throw conflict('Gönderilecek taslak yok.');
    await enqueueJob({ storeId, kind: 'send-reply', role: 'seller', threadId });
    await audit('thread.send', { userId: req.userId, storeId, ip: req.ip, detail: { threadId } });
    panelHub.publish({ kind: 'thread.updated', storeId, threadId });
    return toThread(await load(storeId, threadId));
  });

  app.post('/api/stores/:storeId/threads/:threadId/close', { preHandler: requireStoreMember('admin') }, async (req) => {
    const { storeId, threadId } = req.params as { storeId: string; threadId: string };
    await load(storeId, threadId);
    await prisma.customerThread.update({ where: { id: threadId }, data: { status: 'closed' } });
    panelHub.publish({ kind: 'thread.updated', storeId, threadId });
    return toThread(await load(storeId, threadId));
  });
}
