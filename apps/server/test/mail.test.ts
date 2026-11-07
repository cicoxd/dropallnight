import { describe, it, expect, afterAll } from 'vitest';
import { prisma } from '../src/db.js';
import { handleMail, housekeeping } from '../src/mail/handlers.js';
import { makeUserAndStore } from './helpers.js';

afterAll(async () => { await prisma.$disconnect(); });

const mail = (subject: string, text = '', date = new Date(), from = 'auto-confirm@amazon.co.uk') => ({ subject, text, from, date, messageId: `<${Math.random()}@test>` });

describe('mail state machine', () => {
  it('sold → awaiting_sr → sr mail → queued with a purchase job', async () => {
    const { store } = await makeUserAndStore();
    const id = '205-4698204-7181127';
    await handleMail(store.id, 'seller', mail(`Sold, dispatch now: Stanley Bottle ${id}`));
    let order = await prisma.order.findUniqueOrThrow({ where: { storeId_ukOrderId: { storeId: store.id, ukOrderId: id } } });
    expect(order.status).toBe('awaiting_sr');
    expect(order.title).toContain('Stanley');
    await handleMail(store.id, 'sellerRunning', mail(`(.UK) Yeni bir siparişiniz var: ${id}`, '', new Date(), 'no-reply@sellerrunning.com'));
    order = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(order.status).toBe('queued');
    expect(order.srMailAt).toBeTruthy();
    const jobs = await prisma.job.findMany({ where: { orderId: order.id } });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.status).toBe('queued');
    expect(jobs[0]!.role).toBe('buyer');
    // Duplicate sold mail does not create a second order.
    await handleMail(store.id, 'seller', mail(`Sold, dispatch now: Stanley Bottle ${id}`));
    expect(await prisma.order.count({ where: { storeId: store.id } })).toBe(1);
  });

  it('times out an order whose SellerRunning mail never arrives', async () => {
    const { store } = await makeUserAndStore({ settings: { srWaitMinutes: 10, srTimeoutMinutes: 20 } });
    const old = new Date(Date.now() - 31 * 60_000);
    await handleMail(store.id, 'seller', mail('Sold, dispatch now: 204-1111111-2222222', '', old));
    await handleMail(store.id, 'seller', mail('Sold, dispatch now: 204-3333333-4444444', '', new Date(Date.now() - 5 * 60_000)));
    await housekeeping();
    const a = await prisma.order.findUniqueOrThrow({ where: { storeId_ukOrderId: { storeId: store.id, ukOrderId: '204-1111111-2222222' } } });
    const b = await prisma.order.findUniqueOrThrow({ where: { storeId_ukOrderId: { storeId: store.id, ukOrderId: '204-3333333-4444444' } } });
    expect(a.status).toBe('sr_timeout');
    expect(b.status).toBe('awaiting_sr');
  });

  it('marks a purchased order not delivered one day after the warehouse ETA', async () => {
    const { store } = await makeUserAndStore();
    const o = await prisma.order.create({ data: { id: 'late', storeId: store.id, ukOrderId: '204-5555555-6666666', status: 'purchased', soldMailAt: new Date(Date.now() - 5 * 86_400_000), warehouseEta: new Date(Date.now() - 2 * 86_400_000) } });
    await prisma.order.create({ data: { id: 'ontime', storeId: store.id, ukOrderId: '204-7777777-8888888', status: 'purchased', soldMailAt: new Date(), warehouseEta: new Date(Date.now() + 86_400_000) } });
    await housekeeping();
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('not_delivered');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: 'ontime' } })).status).toBe('purchased');
  });

  it('tracks returns: authorisation then warehouse case', async () => {
    const { store } = await makeUserAndStore();
    await handleMail(store.id, 'seller', mail('Return authorisation notification for Order 204-7980683-6726743'));
    let r = await prisma.returnCase.findFirstOrThrow({ where: { storeId: store.id } });
    expect(r.status).toBe('authorised');
    await handleMail(store.id, 'sellerRunning', mail('[Önemli] RETURN - #164898 case numaralı yeni bir takip oluşturuldu.', '', new Date(), 'no-reply@sellerrunning.com'));
    r = await prisma.returnCase.findUniqueOrThrow({ where: { id: r.id } });
    expect(r.status).toBe('arrived');
    expect(r.caseNumber).toBe('164898');
    expect(r.ukOrderId).toBe('204-7980683-6726743');
  });

  it('opens a customer thread and asks for a draft', async () => {
    const { store } = await makeUserAndStore();
    let drafted = '';
    const text = `Dear Amazon Seller,\nThis is Amazon's Customer Service team. A customer reached out to us with some questions about a purchase they made from you.\nOrder number: 203-9740461-5675523\nPlease respond to this request within 48 hours.`;
    await handleMail(store.id, 'seller', mail('New message from Amazon Customer Service', text, new Date(), 'Amazon <no-reply@amazon.co.uk>'), { draft: async (id) => { drafted = id; } });
    const t = await prisma.customerThread.findFirstOrThrow({ where: { storeId: store.id }, include: { messages: true } });
    expect(t.ukOrderId).toBe('203-9740461-5675523');
    expect(t.respondBy).toBeTruthy();
    expect(t.messages[0]!.author).toBe('amazon');
    expect(drafted).toBe(t.id);
  });

  it('ignores unrelated mail', async () => {
    const { store } = await makeUserAndStore();
    const signal = await handleMail(store.id, 'seller', mail('Your weekly seller newsletter'));
    expect(signal.type).toBe('ignore');
    expect(await prisma.order.count({ where: { storeId: store.id } })).toBe(0);
  });
});
