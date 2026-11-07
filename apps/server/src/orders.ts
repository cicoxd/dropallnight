import type { OrderEvent, OrderStatus, PurchaseStage } from '@dropallnight/shared';
import { prisma } from './db.js';
import { panelHub } from './ws/panelHub.js';

/** Append an event to an order and tell the panel. */
export async function logOrder(orderId: string, text: string, kind: OrderEvent['kind'] = 'info', stage: PurchaseStage | null = null): Promise<void> {
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { storeId: true } });
  if (!order) return;
  const e = await prisma.orderEvent.create({ data: { orderId, text: text.slice(0, 1000), kind, stage } });
  panelHub.publish({ kind: 'order.event', storeId: order.storeId, orderId, eventId: e.id });
}

export async function setOrder(orderId: string, data: Partial<{ status: OrderStatus; stage: PurchaseStage | null; stageNote: string | null } & Record<string, unknown>>): Promise<void> {
  const o = await prisma.order.update({ where: { id: orderId }, data: data as never, select: { storeId: true } });
  panelHub.publish({ kind: 'order.updated', storeId: o.storeId, orderId });
  if (data.status) panelHub.publish({ kind: 'summary.changed', storeId: o.storeId });
}
