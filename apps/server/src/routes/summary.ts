import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { DashboardSummary, OrderStatus } from '@dropallnight/shared';
import { prisma } from '../db.js';
import { requireStoreMember } from '../auth/guards.js';
import { round2 } from '@dropallnight/shared';

const dayKey = (d: Date): string => d.toISOString().slice(0, 10);

export async function summaryRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/stores/:storeId/summary', { preHandler: requireStoreMember('viewer') }, async (req) => {
    const { storeId } = req.params as { storeId: string };
    const q = z.object({ from: z.string().optional(), to: z.string().optional() }).safeParse(req.query);
    const to = q.success && q.data.to ? new Date(q.data.to) : new Date();
    const from = q.success && q.data.from ? new Date(q.data.from) : new Date(+to - 30 * 86_400_000);
    const [orders, settings, openThreads] = await Promise.all([
      prisma.order.findMany({ where: { storeId, soldMailAt: { gte: from, lte: to } }, select: { status: true, saleUSD: true, profitUSD: true, soldMailAt: true } }),
      prisma.storeSettings.findUnique({ where: { storeId }, select: { productCount: true } }),
      prisma.customerThread.count({ where: { storeId, status: { in: ['open', 'drafted'] } } }),
    ]);
    const daily = new Map<string, { revenueUSD: number; profitUSD: number; orders: number }>();
    for (let t = +from; t <= +to; t += 86_400_000) daily.set(dayKey(new Date(t)), { revenueUSD: 0, profitUSD: 0, orders: 0 });
    const statusCounts: Partial<Record<OrderStatus, number>> = {};
    let revenueUSD = 0, profitUSD = 0;
    for (const o of orders) {
      const s = o.status as OrderStatus;
      statusCounts[s] = (statusCounts[s] ?? 0) + 1;
      if (s === 'cancelled') continue;
      const k = dayKey(o.soldMailAt);
      const d = daily.get(k) ?? { revenueUSD: 0, profitUSD: 0, orders: 0 };
      d.orders += 1;
      d.revenueUSD += o.saleUSD ?? 0;
      d.profitUSD += o.profitUSD ?? 0;
      daily.set(k, d);
      revenueUSD += o.saleUSD ?? 0;
      profitUSD += o.profitUSD ?? 0;
    }
    const summary: DashboardSummary = {
      revenueUSD: round2(revenueUSD),
      profitUSD: round2(profitUSD),
      orderCount: orders.filter(o => o.status !== 'cancelled').length,
      productCount: settings?.productCount ?? 0,
      openThreads,
      attentionCount: (statusCounts.needs_attention ?? 0) + (statusCounts.sr_timeout ?? 0) + (statusCounts.not_delivered ?? 0),
      period: { from: from.toISOString(), to: to.toISOString() },
      daily: [...daily.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, v]) => ({ date, revenueUSD: round2(v.revenueUSD), profitUSD: round2(v.profitUSD), orders: v.orders })),
      statusCounts,
    };
    return summary;
  });
}
