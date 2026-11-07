import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Store } from '@dropallnight/shared';
import { defaultStoreSettings } from '@dropallnight/shared';
import type { Store as DbStore } from '@prisma/client';
import { prisma } from '../db.js';
import { newId } from '../crypto.js';
import { forbidden, validation } from '../errors.js';
import { requireStoreMember, requireUser } from '../auth/guards.js';
import { audit } from '../audit.js';

export function toStore(s: DbStore, productCount: number): Store {
  return { id: s.id, name: s.name, label: s.label, colorSeed: s.colorSeed, marketplace: 'UK', createdAt: s.createdAt.toISOString(), productCount };
}

const storeBody = z.object({ name: z.string().min(1).max(80), label: z.string().min(1).max(24).optional(), colorSeed: z.number().int().min(0).max(360).optional() });

export async function storeRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/stores', { preHandler: requireUser }, async (req) => {
    const memberships = await prisma.storeMember.findMany({ where: { userId: req.userId! }, include: { store: { include: { settings: true } } }, orderBy: { createdAt: 'asc' } });
    return memberships.map(m => toStore(m.store, m.store.settings?.productCount ?? 0));
  });

  app.post('/api/stores', { preHandler: requireUser }, async (req, reply) => {
    const body = storeBody.safeParse(req.body);
    if (!body.success) throw validation('Geçersiz mağaza bilgisi.', body.error.flatten());
    const store = await prisma.store.create({
      data: {
        id: newId(),
        name: body.data.name,
        label: body.data.label ?? body.data.name.slice(0, 24),
        colorSeed: body.data.colorSeed ?? Math.floor(Math.random() * 360),
        members: { create: { userId: req.userId!, role: 'owner' } },
        settings: { create: { json: JSON.stringify(defaultStoreSettings()) } },
      },
    });
    await audit('store.create', { userId: req.userId, storeId: store.id, ip: req.ip });
    return reply.code(201).send(toStore(store, 0));
  });

  app.get('/api/stores/:storeId', { preHandler: requireStoreMember('viewer') }, async (req) => {
    const { storeId } = req.params as { storeId: string };
    const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, include: { settings: true } });
    return toStore(store, store.settings?.productCount ?? 0);
  });

  app.patch('/api/stores/:storeId', { preHandler: requireStoreMember('admin') }, async (req) => {
    const { storeId } = req.params as { storeId: string };
    const body = storeBody.partial().safeParse(req.body);
    if (!body.success) throw validation('Geçersiz mağaza bilgisi.', body.error.flatten());
    const store = await prisma.store.update({ where: { id: storeId }, data: body.data, include: { settings: true } });
    await audit('store.update', { userId: req.userId, storeId, ip: req.ip, detail: body.data });
    return toStore(store, store.settings?.productCount ?? 0);
  });

  app.delete('/api/stores/:storeId', { preHandler: requireStoreMember('owner') }, async (req, reply) => {
    const { storeId } = req.params as { storeId: string };
    if (req.storeRole !== 'owner') throw forbidden();
    await prisma.store.delete({ where: { id: storeId } });
    await audit('store.delete', { userId: req.userId, storeId, ip: req.ip });
    return reply.code(204).send();
  });
}
