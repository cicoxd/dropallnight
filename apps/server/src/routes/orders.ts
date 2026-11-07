import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { UK_ORDER_ID } from '@dropallnight/shared';
import { prisma } from '../db.js';
import { newId } from '../crypto.js';
import { conflict, notFound, validation } from '../errors.js';
import { requireStoreMember } from '../auth/guards.js';
import { toEvent, toOrder } from '../serialize.js';
import { enqueueJob, patchJobPayload } from '../jobs/jobs.js';
import { logOrder, setOrder } from '../orders.js';
import { audit } from '../audit.js';
import { computeProfit } from '@dropallnight/shared';

const STATUSES = ['awaiting_sr','sr_timeout','queued','purchasing','needs_attention','skipped','purchased','at_warehouse','not_delivered','shipped','delivered','cancelled'] as const;

const listQuery = z.object({
  status: z.string().optional(),
  q: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

const patchBody = z.object({
  trackingNumber: z.string().max(100).nullable().optional(),
  trackingUrl: z.string().url().max(500).nullable().optional(),
  status: z.enum(STATUSES).optional(),
  title: z.string().max(300).nullable().optional(),
  costs: z.object({
    saleGBP: z.number().nullable().optional(),
    saleUSD: z.number().nullable().optional(),
    productCostUSD: z.number().nullable().optional(),
    srShippingGBP: z.number().nullable().optional(),
    srShippingUSD: z.number().nullable().optional(),
    warehouseShippingUSD: z.number().nullable().optional(),
    feesUSD: z.number().nullable().optional(),
    fxRateGBPUSD: z.number().nullable().optional(),
  }).optional(),
}).strict();

const actionBody = z.object({ action: z.enum(['retry', 'stop', 'approve-shipping', 'mark-shipped', 'mark-delivered', 'cancel']) });

export async function orderRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/stores/:storeId/orders', { preHandler: requireStoreMember('viewer') }, async (req) => {
    const { storeId } = req.params as { storeId: string };
    const q = listQuery.safeParse(req.query);
    if (!q.success) throw validation('Geçersiz sorgu.', q.error.flatten());
    const statuses = q.data.status ? q.data.status.split(',').filter(s => (STATUSES as readonly string[]).includes(s)) : [];
    const where = {
      storeId,
      ...(statuses.length ? { status: { in: statuses } } : {}),
      ...(q.data.q ? { OR: [{ ukOrderId: { contains: q.data.q } }, { usOrderId: { contains: q.data.q } }, { asin: { contains: q.data.q } }, { title: { contains: q.data.q } }, { csNumber: { contains: q.data.q } }] } : {}),
    };
    const [total, items] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({ where, orderBy: { soldMailAt: 'desc' }, skip: (q.data.page - 1) * q.data.pageSize, take: q.data.pageSize }),
    ]);
    return { items: items.map(toOrder), total, page: q.data.page, pageSize: q.data.pageSize };
  });

  app.get('/api/stores/:storeId/orders/:orderId', { preHandler: requireStoreMember('viewer') }, async (req) => {
    const { storeId, orderId } = req.params as { storeId: string; orderId: string };
    const order = await prisma.order.findFirst({ where: { id: orderId, storeId }, include: { events: { orderBy: { id: 'asc' } } } });
    if (!order) throw notFound('Sipariş bulunamadı.');
    return { order: toOrder(order), events: order.events.map(toEvent) };
  });

  app.post('/api/stores/:storeId/orders', { preHandler: requireStoreMember('admin') }, async (req, reply) => {
    const { storeId } = req.params as { storeId: string };
    const body = z.object({ ukOrderId: z.string().regex(UK_ORDER_ID) }).safeParse(req.body);
    if (!body.success) throw validation('Geçerli bir amazon.co.uk sipariş numarası girin (000-0000000-0000000).');
    const ukOrderId = body.data.ukOrderId.match(UK_ORDER_ID)![0];
    if (await prisma.order.findUnique({ where: { storeId_ukOrderId: { storeId, ukOrderId } } })) throw conflict('Bu sipariş zaten listede.');
    const order = await prisma.order.create({ data: { id: newId(), storeId, ukOrderId, status: 'queued', soldMailAt: new Date(), srMailAt: new Date() } });
    await logOrder(order.id, 'Sipariş panelden elle eklendi; satın alma kuyruğuna alındı.', 'info');
    await enqueueJob({ storeId, kind: 'purchase', role: 'buyer', orderId: order.id });
    await audit('order.create', { userId: req.userId, storeId, ip: req.ip, detail: { ukOrderId } });
    return reply.code(201).send(toOrder(order));
  });

  app.post('/api/stores/:storeId/orders/:orderId/actions', { preHandler: requireStoreMember('admin') }, async (req) => {
    const { storeId, orderId } = req.params as { storeId: string; orderId: string };
    const body = actionBody.safeParse(req.body);
    if (!body.success) throw validation('Geçersiz işlem.');
    const order = await prisma.order.findFirst({ where: { id: orderId, storeId } });
    if (!order) throw notFound('Sipariş bulunamadı.');
    const liveJob = await prisma.job.findFirst({ where: { orderId, kind: 'purchase', status: { in: ['queued', 'running', 'waiting'] } } });
    const a = body.data.action;

    if (a === 'retry') {
      if (!['needs_attention', 'skipped', 'sr_timeout', 'queued', 'awaiting_sr'].includes(order.status)) throw conflict('Bu durumdaki sipariş yeniden denenemez.');
      if (liveJob && liveJob.status !== 'queued') throw conflict('Siparişin devam eden bir işi var.');
      await setOrder(orderId, { status: 'queued', stage: null, stageNote: null });
      await enqueueJob({ storeId, kind: 'purchase', role: 'buyer', orderId });
      await logOrder(orderId, 'Panelden yeniden denendi; kuyruğa alındı.', 'info');
    } else if (a === 'stop') {
      if (liveJob) await prisma.job.update({ where: { id: liveJob.id }, data: { status: 'stopped', note: 'Panelden durduruldu.' } });
      if (['queued', 'purchasing'].includes(order.status)) await setOrder(orderId, { status: 'needs_attention', stageNote: 'Panelden durduruldu.' });
      await logOrder(orderId, 'Panelden durduruldu.', 'warning');
    } else if (a === 'approve-shipping') {
      if (!liveJob || liveJob.status !== 'waiting') throw conflict('Kargo onayı beklenmiyor.');
      await patchJobPayload(liveJob.id, { shippingApproved: true });
      await logOrder(orderId, 'Daha yüksek Comfyship kargo ücreti panelden onaylandı.', 'success');
    } else if (a === 'mark-shipped') {
      await setOrder(orderId, { status: 'shipped', shippedAt: new Date() });
      await logOrder(orderId, 'Depodan çıkış panelden işaretlendi.', 'success');
    } else if (a === 'mark-delivered') {
      await setOrder(orderId, { status: 'delivered' });
      await logOrder(orderId, 'Teslim edildi olarak işaretlendi.', 'success');
    } else if (a === 'cancel') {
      if (liveJob) await prisma.job.update({ where: { id: liveJob.id }, data: { status: 'stopped', note: 'İptal edildi.' } });
      await setOrder(orderId, { status: 'cancelled' });
      await logOrder(orderId, 'Sipariş iptal olarak işaretlendi.', 'warning');
    }
    await audit('order.action', { userId: req.userId, storeId, ip: req.ip, detail: { orderId, action: a } });
    return toOrder(await prisma.order.findUniqueOrThrow({ where: { id: orderId } }));
  });

  app.patch('/api/stores/:storeId/orders/:orderId', { preHandler: requireStoreMember('admin') }, async (req) => {
    const { storeId, orderId } = req.params as { storeId: string; orderId: string };
    const body = patchBody.safeParse(req.body);
    if (!body.success) throw validation('Geçersiz alanlar.', body.error.flatten());
    const order = await prisma.order.findFirst({ where: { id: orderId, storeId } });
    if (!order) throw notFound('Sipariş bulunamadı.');
    const { costs, ...rest } = body.data;
    const merged = { ...order, ...rest, ...(costs ?? {}) };
    const profitUSD = computeProfit({ saleUSD: merged.saleUSD, productCostUSD: merged.productCostUSD, warehouseShippingUSD: merged.warehouseShippingUSD, feesUSD: merged.feesUSD });
    const updated = await prisma.order.update({ where: { id: orderId }, data: { ...rest, ...(costs ?? {}), profitUSD } });
    await logOrder(orderId, 'Sipariş bilgileri panelden düzenlendi.', 'info');
    await audit('order.update', { userId: req.userId, storeId, ip: req.ip, detail: { orderId, fields: Object.keys(body.data) } });
    return toOrder(updated);
  });
}
