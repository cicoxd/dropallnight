import { classifyMail, type MailSignal } from '@dropallnight/shared';
import { prisma } from '../db.js';
import { newId } from '../crypto.js';
import { logOrder, setOrder } from '../orders.js';
import { enqueueJob } from '../jobs/jobs.js';
import { panelHub } from '../ws/panelHub.js';
import { logger } from '../logger.js';
import { draftReply } from '../ai/replies.js';
import { notifyStore } from '../notify.js';

export interface IncomingMail { subject: string; text: string; from: string; date: Date; messageId: string | null }

/**
 * Pure-ish handler: classifies a mail and drives the order / return /
 * thread state machines. Exported so tests can feed it fake mails.
 */
export async function handleMail(storeId: string, mailbox: 'seller' | 'sellerRunning', mail: IncomingMail, opts: { draft?: (threadId: string) => Promise<void> } = {}): Promise<MailSignal> {
  const signal = classifyMail(mail.subject, mail.text, mail.from);
  switch (signal.type) {
    case 'sold': {
      if (!signal.ukOrderId) { logger.warn({ storeId, subject: mail.subject }, 'sold mail without order id'); break; }
      const existing = await prisma.order.findUnique({ where: { storeId_ukOrderId: { storeId, ukOrderId: signal.ukOrderId } } });
      if (existing) break;
      const title = mail.subject.replace(/^sold,?\s*dispatch now:?\s*/i, '').replace(signal.ukOrderId, '').trim() || null;
      const order = await prisma.order.create({ data: { id: newId(), storeId, ukOrderId: signal.ukOrderId, title, status: 'awaiting_sr', soldMailAt: mail.date } });
      await logOrder(order.id, 'Amazon "Sold, dispatch now" maili alındı. SellerRunning maili bekleniyor.', 'info');
      panelHub.publish({ kind: 'order.updated', storeId, orderId: order.id });
      panelHub.publish({ kind: 'summary.changed', storeId });
      break;
    }
    case 'sr-new-order': {
      let order = await prisma.order.findUnique({ where: { storeId_ukOrderId: { storeId, ukOrderId: signal.ukOrderId } } });
      if (!order) {
        // SellerRunning can be faster than the seller mailbox; accept it and queue anyway.
        order = await prisma.order.create({ data: { id: newId(), storeId, ukOrderId: signal.ukOrderId, status: 'queued', soldMailAt: mail.date, srMailAt: mail.date } });
        await logOrder(order.id, 'SellerRunning "Yeni bir siparişiniz var" maili alındı (Amazon maili henüz görülmedi). Kuyruğa alındı.', 'info');
      } else if (['awaiting_sr', 'sr_timeout'].includes(order.status)) {
        await setOrder(order.id, { status: 'queued', srMailAt: mail.date });
        await logOrder(order.id, 'SellerRunning maili alındı. Satın alma kuyruğuna alındı.', 'success');
      } else {
        break;
      }
      await enqueueJob({ storeId, kind: 'purchase', role: 'buyer', orderId: order.id });
      panelHub.publish({ kind: 'order.updated', storeId, orderId: order.id });
      break;
    }
    case 'return-authorised': {
      const dup = await prisma.returnCase.findFirst({ where: { storeId, ukOrderId: signal.ukOrderId, status: { not: 'closed' } } });
      if (dup) break;
      const r = await prisma.returnCase.create({ data: { id: newId(), storeId, ukOrderId: signal.ukOrderId, status: 'authorised', authorisedAt: mail.date } });
      panelHub.publish({ kind: 'return.updated', storeId, returnId: r.id });
      await notifyStore(storeId, `İade talebi: ${signal.ukOrderId}`);
      break;
    }
    case 'sr-return-case': {
      const already = await prisma.returnCase.findFirst({ where: { storeId, caseNumber: signal.caseNumber } });
      if (already) break;
      const open = await prisma.returnCase.findMany({ where: { storeId, status: 'authorised', caseNumber: null } });
      const now = mail.date;
      let r;
      if (open.length === 1) {
        r = await prisma.returnCase.update({ where: { id: open[0]!.id }, data: { caseNumber: signal.caseNumber, status: 'arrived', arrivedAt: now } });
      } else {
        r = await prisma.returnCase.create({ data: { id: newId(), storeId, ukOrderId: '', caseNumber: signal.caseNumber, status: 'arrived', authorisedAt: now, arrivedAt: now, note: open.length ? `Birden fazla açık iade var; hangi siparişe ait olduğunu seçin.` : 'Eşleşen iade talebi bulunamadı; sipariş numarasını elle girin.' } });
      }
      panelHub.publish({ kind: 'return.updated', storeId, returnId: r.id });
      await notifyStore(storeId, `İade depoya ulaştı: case #${signal.caseNumber}${r.ukOrderId ? ` (${r.ukOrderId})` : ''}`);
      break;
    }
    case 'customer-message': {
      if (mail.messageId) {
        const seen = await prisma.customerThread.findFirst({ where: { storeId, mailMessageId: mail.messageId } });
        if (seen) break;
      }
      const body = mail.text.trim();
      const respondBy = /within 48 hours/i.test(body) ? new Date(+mail.date + 48 * 3600_000) : null;
      let thread = signal.ukOrderId ? await prisma.customerThread.findFirst({ where: { storeId, ukOrderId: signal.ukOrderId, status: { not: 'closed' } } }) : null;
      if (!thread) {
        thread = await prisma.customerThread.create({ data: { id: newId(), storeId, ukOrderId: signal.ukOrderId, subject: mail.subject.slice(0, 200), status: 'open', lastInboundAt: mail.date, respondBy, mailMessageId: mail.messageId } });
      } else {
        thread = await prisma.customerThread.update({ where: { id: thread.id }, data: { status: 'open', lastInboundAt: mail.date, respondBy: respondBy ?? thread.respondBy, mailMessageId: mail.messageId ?? thread.mailMessageId } });
      }
      const author = /amazon customer service|customer service team/i.test(body) ? 'amazon' : 'customer';
      await prisma.customerMessage.create({ data: { id: newId(), threadId: thread.id, direction: 'in', author, body: body.slice(0, 10_000), at: mail.date } });
      panelHub.publish({ kind: 'thread.updated', storeId, threadId: thread.id });
      panelHub.publish({ kind: 'summary.changed', storeId });
      try { await (opts.draft ?? draftReply)(thread.id); } catch (e) { logger.warn({ err: e, threadId: thread.id }, 'ai draft failed'); }
      break;
    }
    case 'ignore':
      break;
  }
  return signal;
}

/** Minute tick: timeouts and overdue warehouse arrivals. */
export async function housekeeping(now = new Date()): Promise<void> {
  const stores = await prisma.store.findMany({ include: { settings: true } });
  for (const store of stores) {
    let wait = 20, timeout = 60;
    try { const s = JSON.parse(store.settings?.json || '{}'); wait = Number(s.srWaitMinutes ?? wait); timeout = Number(s.srTimeoutMinutes ?? timeout); } catch { /* defaults */ }
    const limit = new Date(+now - (wait + timeout) * 60_000);
    const stale = await prisma.order.findMany({ where: { storeId: store.id, status: 'awaiting_sr', soldMailAt: { lt: limit } } });
    for (const o of stale) {
      await setOrder(o.id, { status: 'sr_timeout', stageNote: `SellerRunning maili ${wait + timeout} dakika içinde gelmedi.` });
      await logOrder(o.id, `SellerRunning maili ${wait + timeout} dakika içinde gelmedi; zaman aşımı.`, 'warning');
      await notifyStore(store.id, `Zaman aşımı: ${o.ukOrderId} için SellerRunning maili gelmedi.`);
    }
    const overdue = await prisma.order.findMany({ where: { storeId: store.id, status: 'purchased', warehouseEta: { lt: new Date(+now - 86_400_000) }, shippedAt: null } });
    for (const o of overdue) {
      await setOrder(o.id, { status: 'not_delivered', stageNote: 'Amazon teslim tarihinden 1 gün geçti, depodan çıkış yok.' });
      await logOrder(o.id, 'Amazon teslim tarihinden 1 gün geçti ve depodan çıkış görülmedi; depoya teslim edilmedi olarak işaretlendi.', 'warning');
      await notifyStore(store.id, `Depoya teslim edilmedi: ${o.ukOrderId}`);
    }
  }
}
