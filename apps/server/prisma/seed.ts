/**
 * Idempotent demo seed. Fixed ids so re-running updates instead of duplicating.
 *   demo@dropallnight.app / demo1234
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import { createHash } from 'node:crypto';
import { defaultStoreSettings, computeProfit, round2 } from '@dropallnight/shared';

const prisma = new PrismaClient();
const USER_ID = 'u_demo';
const STORE_ID = 's_merrow';
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const day = (n: number, h = 10) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, 0, 0, 0); return d; };
const plus = (d: Date, days: number) => new Date(+d + days * 86_400_000);

const PRODUCTS: [string, string, number, number][] = [
  ['B00W47YQWA', 'Stanley Classic Vacuum Bottle 1.1 QT', 38.5, 54.99],
  ['B07PGL2ZSL', 'Logitech MX Keys Wireless Keyboard', 89.99, 119.0],
  ['B08N5WRWNW', 'Echo Dot (4th Gen) Smart Speaker', 29.99, 44.99],
  ['B07XJ8C8F5', 'Carhartt Men\'s Acrylic Watch Hat', 16.99, 24.5],
  ['B0BSHF7WHW', 'Apple AirTag 4 Pack', 79.0, 99.0],
  ['B09V3KXJPB', 'Anker 737 Power Bank 24,000mAh', 109.99, 139.99],
  ['B07Q4QKLFL', 'Hydro Flask 32 oz Wide Mouth', 44.95, 62.0],
  ['B0C1SLSVJT', 'Sony WH-CH720N Headphones', 98.0, 129.0],
  ['B01N5IB20Q', 'OXO Good Grips Salad Spinner', 29.95, 41.0],
  ['B08KHD9TKR', 'Crocs Classic Clog Unisex', 34.99, 44.99],
];

const FX = 1.27;

async function main() {
  const user = await prisma.user.upsert({
    where: { id: USER_ID },
    create: { id: USER_ID, email: 'demo@dropallnight.app', name: 'Demo Seller', passwordHash: await argon2.hash('demo1234', { type: argon2.argon2id }) },
    update: { email: 'demo@dropallnight.app', name: 'Demo Seller' },
  });

  const settings = defaultStoreSettings();
  settings.ai.storeDisplayName = 'Merrow UK';
  settings.ai.signature = 'Kind regards,\nMerrow UK Customer Support';
  settings.senderName = 'MERROW UK';
  settings.srWaitMinutes = 20;
  settings.srTimeoutMinutes = 60;
  settings.maxShippingDiffUSD = 5;
  settings.dryRun = true;

  await prisma.store.upsert({
    where: { id: STORE_ID },
    create: { id: STORE_ID, name: 'Merrow UK', label: 'Merrow', colorSeed: 36, members: { create: { userId: user.id, role: 'owner' } }, settings: { create: { json: JSON.stringify(settings), productCount: 1284 } } },
    update: { name: 'Merrow UK', label: 'Merrow', colorSeed: 36, settings: { upsert: { create: { json: JSON.stringify(settings), productCount: 1284 }, update: { productCount: 1284 } } } },
  });
  await prisma.storeMember.upsert({ where: { storeId_userId: { storeId: STORE_ID, userId: user.id } }, create: { storeId: STORE_ID, userId: user.id, role: 'owner' }, update: {} });

  await prisma.agent.upsert({ where: { id: 'a_buyer' }, create: { id: 'a_buyer', storeId: STORE_ID, role: 'buyer', name: 'Alıcı VDS (Frankfurt)', machineId: 'demo-buyer-machine', tokenHash: sha('demo-buyer-token-not-usable'), version: '0.1.0', lastSeenAt: day(0, 3) }, update: { lastSeenAt: day(0, 3) } });
  await prisma.agent.upsert({ where: { id: 'a_seller' }, create: { id: 'a_seller', storeId: STORE_ID, role: 'seller', name: 'Satıcı VDS (Londra)', machineId: 'demo-seller-machine', tokenHash: sha('demo-seller-token-not-usable'), version: '0.1.0', lastSeenAt: day(0, 9) }, update: { lastSeenAt: day(0, 9) } });

  // Orders: 40 across the last 30 days, every status represented.
  const statuses = [
    'delivered','delivered','delivered','delivered','delivered','delivered','delivered','delivered','delivered','delivered',
    'shipped','shipped','shipped','shipped','shipped','shipped',
    'at_warehouse','at_warehouse','at_warehouse',
    'purchased','purchased','purchased','purchased','purchased',
    'purchasing','queued','queued','awaiting_sr','awaiting_sr',
    'needs_attention','needs_attention','skipped','sr_timeout','not_delivered','cancelled',
    'delivered','shipped','purchased','delivered','shipped',
  ];
  const ukIds = Array.from({ length: 40 }, (_, i) => `20${(i % 6) + 2}-${String(1000000 + ((i * 7919) % 8999999)).padStart(7, '0')}-${String(1000000 + ((i * 104729) % 8999999)).padStart(7, '0')}`);
  ukIds[0] = '203-9740461-5675523';
  ukIds[1] = '205-4698204-7181127';
  ukIds[2] = '204-7980683-6726743';
  ukIds[3] = '026-7413028-3877132';

  for (let i = 0; i < 40; i++) {
    const status = statuses[i]!;
    const p = PRODUCTS[i % PRODUCTS.length]!;
    const soldAt = day(Math.floor((i / 40) * 29), 7 + (i % 11));
    const qty = i % 7 === 0 ? 2 : 1;
    const bought = !['awaiting_sr', 'sr_timeout', 'queued', 'purchasing', 'needs_attention', 'skipped', 'cancelled'].includes(status);
    const saleGBP = round2(p[3] * qty);
    const saleUSD = round2(saleGBP * FX);
    const productCostUSD = bought ? round2(p[2] * qty * (i % 5 === 0 ? 0.92 : 1)) : null;
    const warehouseShippingUSD = bought ? round2(9.5 + (i % 4) * 2.25) : null;
    const feesUSD = bought ? round2(saleUSD * 0.153) : null;
    const srShippingGBP = round2(8.5 + (i % 3) * 1.5);
    const profitUSD = bought ? computeProfit({ saleUSD, productCostUSD, warehouseShippingUSD, feesUSD }) : null;
    const eta = plus(soldAt, 3 + (i % 3));
    const id = `o_${i.toString().padStart(2, '0')}`;
    const flag = bought ? (i % 4 === 0 ? 'Gray' : 'Red') : status === 'skipped' ? 'Black' : '';
    const stageNote = status === 'needs_attention'
      ? (i % 2 ? 'Comfyship kargosu (Asendia / ePacket $21.40) SellerRunning bütçesinden ($13.50) $7.90 pahalı. Panelden onay bekleniyor.' : 'Ücretsiz teslimat tarihleri kesin olarak okunamadı.')
      : status === 'skipped' ? 'Satın alınmadı (siyah bayrak): Depoya varış, son kabul edilebilir günden 2 gün geç.'
      : status === 'sr_timeout' ? 'SellerRunning maili 80 dakika içinde gelmedi.'
      : status === 'not_delivered' ? 'Amazon teslim tarihinden 1 gün geçti, depodan çıkış yok.'
      : status === 'purchasing' ? 'Ücretsiz teslimatlar karşılaştırılıyor.'
      : null;
    const data = {
      storeId: STORE_ID, ukOrderId: ukIds[i]!, usOrderId: bought ? `113-${String(2000000 + i * 31337).slice(0, 7)}-${String(4000000 + i * 7331).slice(0, 7)}` : null,
      asin: p[0], title: p[1], quantity: qty, status,
      stage: status === 'purchasing' ? 'address-saving' : status === 'needs_attention' ? (i % 2 ? 'comfy-form' : 'blocked') : bought ? 'complete' : status === 'skipped' ? 'skipped' : null,
      stageNote, flag, flagReason: bought ? (flag === 'Gray' ? 'Depoya varışa 5 gün var.' : 'Depoya varışa 2 gün var.') : status === 'skipped' ? 'Depoya varış, son kabul edilebilir günden 2 gün geç.' : null,
      csNumber: bought || status === 'needs_attention' ? String(379700 + i) : null,
      carrier: bought ? (i % 2 ? 'Asendia / ePacket Tracked' : 'Royal Mail / International Tracked') : null,
      deliverByUK: plus(soldAt, 14), warehouseEta: bought ? eta : status === 'skipped' ? plus(soldAt, 9) : null,
      warehouseArrivedAt: ['at_warehouse', 'shipped', 'delivered'].includes(status) ? eta : null,
      shippedAt: ['shipped', 'delivered'].includes(status) ? plus(eta, 1) : null,
      trackingNumber: ['shipped', 'delivered'].includes(status) ? `GV0724943${String(45 + i).padStart(2, '0')}GB` : null,
      trackingUrl: ['shipped', 'delivered'].includes(status) ? `https://a1.asendiausa.com/tracking/?trackingnumber=GV0724943${String(45 + i).padStart(2, '0')}GB` : null,
      saleGBP, saleUSD: bought ? saleUSD : saleUSD, productCostUSD, srShippingGBP, srShippingUSD: round2(srShippingGBP * 1.35), warehouseShippingUSD, feesUSD, profitUSD, fxRateGBPUSD: FX,
      soldMailAt: soldAt, srMailAt: status === 'awaiting_sr' || status === 'sr_timeout' ? null : new Date(+soldAt + 9 * 60_000),
    };
    await prisma.order.upsert({ where: { id }, create: { id, ...data }, update: data });
    await prisma.orderEvent.deleteMany({ where: { orderId: id } });
    const events: { text: string; kind: string; stage?: string; offset: number }[] = [{ text: 'Amazon "Sold, dispatch now" maili alındı. SellerRunning maili bekleniyor.', kind: 'info', offset: 0 }];
    if (data.srMailAt) events.push({ text: 'SellerRunning maili alındı. Satın alma kuyruğuna alındı.', kind: 'success', offset: 9 });
    if (bought || status === 'purchasing' || status === 'needs_attention' || status === 'skipped') {
      events.push({ text: 'Satın alma başladı (test modu).', kind: 'info', stage: 'detail', offset: 12 });
      events.push({ text: `ASIN ${p[0]} · Adet ${qty} · Son teslim ${plus(soldAt, 14).toLocaleDateString('en-GB')} · SR kargo £${srShippingGBP}`, kind: 'success', stage: 'detail', offset: 13 });
    }
    if (bought || status === 'needs_attention') events.push({ text: `Comfyship kaydı tamamlandı: CS-${379700 + i}`, kind: 'success', stage: 'comfy-saving', offset: 16 });
    if (bought) {
      events.push({ text: `Amazon sepeti açılıyor: ${p[0]} · Adet ${qty}`, kind: 'info', stage: 'cart-opening', offset: 17 });
      events.push({ text: `${eta.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })} — FREE · Bayrak: ${flag}`, kind: 'info', stage: 'shipping-selected', offset: 21 });
      events.push({ text: `Amazon siparişi tamamlandı: ${data.usOrderId}. Comfyship: CS-${379700 + i}`, kind: 'success', stage: 'purchase-submitted', offset: 24 });
      events.push({ text: `Tamamlandı. Maliyet $${productCostUSD} · Depo kargo $${warehouseShippingUSD} · Kâr $${profitUSD}`, kind: 'success', stage: 'complete', offset: 26 });
    }
    if (stageNote) events.push({ text: stageNote, kind: status === 'skipped' || status === 'needs_attention' ? 'warning' : 'warning', offset: 30 });
    if (data.shippedAt) events.push({ text: `Depodan çıktı: ${data.carrier} · ${data.trackingNumber}`, kind: 'success', offset: (data.shippedAt.getTime() - soldAt.getTime()) / 60_000 });
    if (status === 'delivered') events.push({ text: 'Müşteriye teslim edildi.', kind: 'success', offset: (plus(data.shippedAt!, 6).getTime() - soldAt.getTime()) / 60_000 });
    await prisma.orderEvent.createMany({ data: events.map(e => ({ orderId: id, text: e.text, kind: e.kind, stage: e.stage ?? null, at: new Date(+soldAt + e.offset * 60_000) })) });
  }

  // Jobs for the live-looking orders
  await prisma.job.deleteMany({ where: { storeId: STORE_ID } });
  await prisma.job.createMany({ data: [
    { id: 'j_purchasing', storeId: STORE_ID, orderId: 'o_24', kind: 'purchase', role: 'buyer', status: 'running', stage: 'address-saving', note: 'Ücretsiz teslimatlar karşılaştırılıyor.', lockedByAgentId: 'a_buyer', attempts: 1 },
    { id: 'j_queued_1', storeId: STORE_ID, orderId: 'o_25', kind: 'purchase', role: 'buyer', status: 'queued', attempts: 0 },
    { id: 'j_queued_2', storeId: STORE_ID, orderId: 'o_26', kind: 'purchase', role: 'buyer', status: 'queued', attempts: 0 },
    { id: 'j_waiting', storeId: STORE_ID, orderId: 'o_30', kind: 'purchase', role: 'buyer', status: 'waiting', stage: 'comfy-form', note: 'Kargo onayı bekleniyor.', lockedByAgentId: 'a_buyer', attempts: 1 },
  ] });

  // Customer threads
  const t1 = 'o_00';
  await prisma.customerMessage.deleteMany({ where: { thread: { storeId: STORE_ID } } });
  await prisma.customerThread.deleteMany({ where: { storeId: STORE_ID } });
  const base = day(2, 11);
  await prisma.customerThread.create({ data: {
    id: 't_asendia', storeId: STORE_ID, ukOrderId: ukIds[0]!, subject: `Amazon Customer Service enquiry: ${ukIds[0]}`, kind: 'shipping', status: 'sent', lastInboundAt: new Date(+base + 13 * 60_000), respondBy: plus(base, 2),
    messages: { create: [
      { id: 'm1', direction: 'in', author: 'amazon', at: base, body: `Dear Amazon Seller,\nThis is Amazon's Customer Service team. A customer reached out to us with some questions about a purchase they made from you. Here's a description of the issue:\nProduct: B00W47YQWA\nOrder number: ${ukIds[0]}\nReturn requested: No\nReason for contact: Please contact the carrier and request them to delivery the item ASAP\nPlease respond to this request within 48 hours.\nThanks,\nAmazon Customer Service` },
      { id: 'm2', direction: 'out', author: 'ai', at: new Date(+base + 3 * 60_000), body: `Dear Customer,\n\nThank you for contacting us regarding your order.\n\nWe completely understand that you would like to receive your parcel as soon as possible. Your order was scheduled to be shipped by ${plus(base, 2).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}, however, to help it reach you sooner, we dispatched it early on ${plus(base, -2).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.\n\nAmazon currently shows a delivery window of ${plus(base, 5).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })} to ${plus(base, 7).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} for your order. However, based on the current tracking progress, we expect your parcel to reach you sooner than this.\n\nYour parcel is already in transit, and we are closely following its progress. You can also track the shipment directly using the details below:\n\nTracking number: GV072494345GB\nTracking link: https://a1.asendiausa.com/tracking/?trackingnumber=GV072494345GB\n\nWe will continue to do everything we can to help your parcel reach you as quickly as possible.\n\nKind regards,\nMerrow UK Customer Support` },
      { id: 'm3', direction: 'in', author: 'customer', at: new Date(+base + 9 * 60_000), body: 'Thank you for your response I was just wondering as it says delayed at customs and asendia may require more information from me? Kind regards' },
      { id: 'm4', direction: 'out', author: 'ai', at: new Date(+base + 11 * 60_000), body: 'Dear Customer,\n\nThank you for your response.\n\nAt the moment, we cannot see any indication that Asendia or customs requires any additional information from you. The shipment appears to be progressing as expected, and the current tracking updates are consistent with the normal international delivery process.\n\nThe customs-related status simply means that the necessary shipment data has been sent for customs processing. If any additional information is required from you at any stage, the carrier would normally contact you directly.\n\nFor now, there is nothing you need to do, and we will continue to monitor the shipment closely until it is delivered.\n\nKind regards,\nMerrow UK Customer Support' },
      { id: 'm5', direction: 'in', author: 'customer', at: new Date(+base + 13 * 60_000), body: 'OK thank you so much for your reply and that has answered exactly what I wanted to know which was if I needed to contact asendia. Thank you again kind regards' },
      { id: 'm6', direction: 'out', author: 'ai', at: new Date(+base + 15 * 60_000), body: 'Dear Customer,\n\nYou\'re very welcome, and we\'re glad we could clarify this for you.\n\nIf you have any other questions or need any further assistance with your order, please feel free to contact us at any time. We\'ll be happy to help.\n\nKind regards,\nMerrow UK Customer Support' },
    ] },
  } });
  void t1;
  await prisma.customerThread.create({ data: {
    id: 't_where', storeId: STORE_ID, ukOrderId: ukIds[12]!, subject: `Where is my order ${ukIds[12]}`, kind: 'order', status: 'drafted', lastInboundAt: day(0, 8), respondBy: plus(day(0, 8), 2),
    draft: 'Dear Customer,\n\nThank you for getting in touch about your order.\n\nYour parcel was dispatched on ' + plus(day(3), 1).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) + ' with Royal Mail International Tracked and is currently on its way to you. You can follow its progress with the tracking number below:\n\nTracking number: GV072494357GB\n\nIf it has not arrived by the end of the delivery window shown on your Amazon order page, please let us know and we will look into it straight away.\n\nKind regards,\nMerrow UK Customer Support',
    draftReasoning: 'Order is shipped with tracking; reply gives dispatch date and tracking only, promises nothing beyond the Amazon window.',
    messages: { create: [{ id: 'm7', direction: 'in', author: 'customer', at: day(0, 8), body: 'Hi, I ordered this over a week ago and it still hasn\'t turned up. Can you tell me where it is? Thanks' }] },
  } });
  await prisma.customerThread.create({ data: {
    id: 't_refund', storeId: STORE_ID, ukOrderId: ukIds[2]!, subject: `Refund request for ${ukIds[2]}`, kind: 'return', status: 'open', lastInboundAt: day(1, 16), respondBy: plus(day(1, 16), 2),
    draftReasoning: 'The customer asks for a refund before the return has arrived; a human must decide. No draft generated.',
    messages: { create: [{ id: 'm8', direction: 'in', author: 'customer', at: day(1, 16), body: 'I sent the item back last week. When will I get my refund? I want it back on my card this week please.' }] },
  } });

  await prisma.returnCase.deleteMany({ where: { storeId: STORE_ID } });
  await prisma.returnCase.createMany({ data: [
    { id: 'r_1', storeId: STORE_ID, ukOrderId: ukIds[2]!, caseNumber: '164898', status: 'arrived', authorisedAt: day(9, 14), arrivedAt: day(2, 10), note: null },
    { id: 'r_2', storeId: STORE_ID, ukOrderId: ukIds[17]!, caseNumber: null, status: 'authorised', authorisedAt: day(1, 19), arrivedAt: null, note: null },
  ] });

  console.log('Seeded: demo@dropallnight.app / demo1234 · store "Merrow UK"');
}

main().finally(() => prisma.$disconnect());
