import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { notFound, validation } from '../errors.js';
import { requireStoreMember } from '../auth/guards.js';
import { toReturn } from '../serialize.js';
import { panelHub } from '../ws/panelHub.js';
import { audit } from '../audit.js';

export async function returnRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/stores/:storeId/returns', { preHandler: requireStoreMember('viewer') }, async (req) => {
    const { storeId } = req.params as { storeId: string };
    const rows = await prisma.returnCase.findMany({ where: { storeId }, orderBy: { authorisedAt: 'desc' } });
    return rows.map(toReturn);
  });

  app.patch('/api/stores/:storeId/returns/:returnId', { preHandler: requireStoreMember('admin') }, async (req) => {
    const { storeId, returnId } = req.params as { storeId: string; returnId: string };
    const body = z.object({ status: z.enum(['authorised', 'arrived', 'refunded', 'closed']).optional(), note: z.string().max(1000).nullable().optional() }).safeParse(req.body);
    if (!body.success) throw validation('Geçersiz alanlar.');
    const row = await prisma.returnCase.findFirst({ where: { id: returnId, storeId } });
    if (!row) throw notFound('İade bulunamadı.');
    const updated = await prisma.returnCase.update({ where: { id: returnId }, data: { ...body.data, ...(body.data.status === 'arrived' && !row.arrivedAt ? { arrivedAt: new Date() } : {}) } });
    panelHub.publish({ kind: 'return.updated', storeId, returnId });
    await audit('return.update', { userId: req.userId, storeId, ip: req.ip, detail: { returnId, ...body.data } });
    return toReturn(updated);
  });
}
