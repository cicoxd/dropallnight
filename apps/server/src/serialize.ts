import type { AgentMachine, CustomerThread, Order, OrderEvent, ReturnCase } from '@dropallnight/shared';
import type { Agent as DbAgent, CustomerMessage as DbMessage, CustomerThread as DbThread, Order as DbOrder, OrderEvent as DbEvent, ReturnCase as DbReturn } from '@prisma/client';

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

export function toOrder(o: DbOrder): Order {
  return {
    id: o.id,
    storeId: o.storeId,
    ukOrderId: o.ukOrderId,
    usOrderId: o.usOrderId,
    asin: o.asin,
    title: o.title,
    quantity: o.quantity,
    status: o.status as Order['status'],
    stage: o.stage as Order['stage'],
    stageNote: o.stageNote,
    flag: o.flag as Order['flag'],
    flagReason: o.flagReason,
    csNumber: o.csNumber,
    carrier: o.carrier,
    deliverByUK: iso(o.deliverByUK),
    warehouseEta: iso(o.warehouseEta),
    warehouseArrivedAt: iso(o.warehouseArrivedAt),
    shippedAt: iso(o.shippedAt),
    trackingNumber: o.trackingNumber,
    trackingUrl: o.trackingUrl,
    costs: {
      saleGBP: o.saleGBP,
      saleUSD: o.saleUSD,
      productCostUSD: o.productCostUSD,
      srShippingGBP: o.srShippingGBP,
      srShippingUSD: o.srShippingUSD,
      warehouseShippingUSD: o.warehouseShippingUSD,
      feesUSD: o.feesUSD,
      profitUSD: o.profitUSD,
      fxRateGBPUSD: o.fxRateGBPUSD,
    },
    soldMailAt: o.soldMailAt.toISOString(),
    srMailAt: iso(o.srMailAt),
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
  };
}

export function toEvent(e: DbEvent): OrderEvent {
  return { id: e.id, orderId: e.orderId, at: e.at.toISOString(), kind: e.kind as OrderEvent['kind'], text: e.text, stage: e.stage as OrderEvent['stage'] };
}

export function toAgent(a: DbAgent, online: boolean, currentJobId: string | null): AgentMachine {
  return {
    id: a.id,
    storeId: a.storeId,
    role: a.role as AgentMachine['role'],
    name: a.name,
    version: a.version,
    online,
    lastSeenAt: iso(a.lastSeenAt),
    currentJobId,
    createdAt: a.createdAt.toISOString(),
  };
}

export function toThread(t: DbThread & { messages: DbMessage[] }): CustomerThread {
  return {
    id: t.id,
    storeId: t.storeId,
    ukOrderId: t.ukOrderId,
    subject: t.subject,
    kind: t.kind as CustomerThread['kind'],
    status: t.status as CustomerThread['status'],
    lastInboundAt: t.lastInboundAt.toISOString(),
    respondBy: iso(t.respondBy),
    draft: t.draft,
    draftReasoning: t.draftReasoning,
    messages: t.messages
      .slice()
      .sort((a, b) => +a.at - +b.at)
      .map(m => ({ id: m.id, threadId: m.threadId, direction: m.direction as 'in' | 'out', author: m.author as CustomerThread['messages'][number]['author'], body: m.body, at: m.at.toISOString() })),
  };
}

export function toReturn(r: DbReturn): ReturnCase {
  return {
    id: r.id,
    storeId: r.storeId,
    ukOrderId: r.ukOrderId,
    caseNumber: r.caseNumber,
    status: r.status as ReturnCase['status'],
    authorisedAt: r.authorisedAt.toISOString(),
    arrivedAt: iso(r.arrivedAt),
    note: r.note,
  };
}
