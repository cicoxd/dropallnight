/* Demo data so the panel runs without a server (VITE_MOCK=1). */
import type {
  AgentMachine, CustomerThread, DashboardSummary, Order, OrderEvent, OrderStatus, ReturnCase, Store, StoreSettingsView, User,
} from '@dropallnight/shared';
import { defaultStoreSettings, computeProfit } from '@dropallnight/shared';
import type { Api, OrderAction } from './api';

const delay = (ms = 160) => new Promise(r => setTimeout(r, ms));
const iso = (d: Date) => d.toISOString();
const daysAgo = (n: number, h = 10) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, 12, 0, 0); return d; };
const daysAhead = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(0, 0, 0, 0); return d; };

const user: User = { id: 'u1', email: 'demo@dropallnight.app', name: 'Demo', createdAt: iso(daysAgo(90)) };
const stores: Store[] = [
  { id: 's1', name: 'Merrow UK', label: 'Merrow', colorSeed: 0, marketplace: 'UK', createdAt: iso(daysAgo(80)), productCount: 1284 },
  { id: 's2', name: 'Northway Trading', label: 'Northway', colorSeed: 3, marketplace: 'UK', createdAt: iso(daysAgo(30)), productCount: 412 },
];

const titles = [
  'OXO Good Grips Salad Spinner', 'Anker 737 Power Bank 24,000mAh', 'Lodge 10.25 Inch Cast Iron Skillet', 'Hydro Flask 32 oz Wide Mouth',
  'Bose QuietComfort Earbuds', 'Stanley Quencher H2.0 40 oz', 'Instant Pot Duo 7-in-1, 6 Qt', 'Fjallraven Kanken Classic Backpack',
  'Ninja Air Fryer AF101', 'Logitech MX Master 3S', 'Carhartt Watch Hat', 'Vitamix E310 Explorian Blender', 'YETI Rambler 20 oz Tumbler',
  'Kindle Paperwhite 16 GB', 'Crocs Classic Clog', 'Sony WH-1000XM5', 'Theragun Mini', 'Le Creuset Signature Dutch Oven 5.5 Qt',
];
const asins = ['B00W47YQWA','B0B2XS2VXX','B00006JSUA','B083GBM7R5','B08C4KWM9T','B0BGYLG7GS','B06Y39MLHS','B002AZT0CW','B07VHFMZHJ','B09HM94VDS','B000G5RCG0','B0758JHZM3','B07DXJ7QV9','B09TMN58KL','B0014C3SWC','B09XS7JWHH','B08VSFTJ6M','B0076NOGPY'];
const statuses: OrderStatus[] = ['delivered','delivered','delivered','shipped','shipped','at_warehouse','purchased','purchased','purchasing','queued','awaiting_sr','needs_attention','not_delivered','skipped','sr_timeout','delivered','shipped','delivered','purchased','delivered','delivered','shipped','at_warehouse','delivered','delivered','cancelled','delivered','shipped','delivered','purchased'];

function rnd(seed: number) { let x = Math.sin(seed * 9301 + 49297) * 233280; return x - Math.floor(x); }

const orders: Order[] = statuses.map((status, i) => {
  const r = rnd(i + 1);
  const sale = 24 + Math.round(r * 160);
  const fx = 1.27;
  const saleUSD = Math.round(sale * fx * 100) / 100;
  const product = Math.round(saleUSD * (0.42 + rnd(i + 7) * 0.2) * 100) / 100;
  const ship = Math.round((8 + rnd(i + 3) * 9) * 100) / 100;
  const fees = Math.round(saleUSD * 0.153 * 100) / 100;
  const bought = ['awaiting_sr','sr_timeout','queued','purchasing','needs_attention','skipped','cancelled'].includes(status) ? false : true;
  const atWarehouseStep = bought || status === 'purchasing';
  const sold = daysAgo(Math.floor(i * 1.9) + (i % 3), 8 + (i % 9));
  const costs = {
    saleGBP: sale, saleUSD, productCostUSD: bought ? product : null, srShippingGBP: Math.round(ship / fx * 100) / 100, srShippingUSD: Math.round(ship * 1.35 * 100) / 100,
    warehouseShippingUSD: atWarehouseStep ? ship : null, feesUSD: fees, profitUSD: null as number | null, fxRateGBPUSD: fx,
  };
  costs.profitUSD = computeProfit(costs);
  const stageByStatus: Record<string, Order['stage']> = { purchasing: 'address-saving', needs_attention: 'blocked', skipped: 'skipped', purchased: 'complete', shipped: 'complete', at_warehouse: 'complete', delivered: 'complete', not_delivered: 'complete' };
  const flag: Order['flag'] = status === 'skipped' ? 'Black' : bought ? (i % 4 === 0 ? 'Gray' : 'Red') : '';
  return {
    id: `o${i + 1}`, storeId: 's1',
    ukOrderId: `20${3 + (i % 3)}-${String(1000000 + Math.floor(rnd(i + 11) * 8999999)).padStart(7, '0')}-${String(1000000 + Math.floor(rnd(i + 13) * 8999999)).padStart(7, '0')}`,
    usOrderId: bought ? `113-${String(1000000 + Math.floor(rnd(i + 17) * 8999999))}-${String(1000000 + Math.floor(rnd(i + 19) * 8999999))}` : null,
    asin: asins[i % asins.length]!, title: titles[i % titles.length]!, quantity: i % 7 === 0 ? 2 : 1,
    status, stage: stageByStatus[status] ?? null,
    stageNote: status === 'purchasing' ? '3 teslimat seçeneği karşılaştırılıyor.' : status === 'needs_attention' ? 'Comfyship kargosu SellerRunning bütçesinden $7.40 pahalı. Onay bekleniyor.' : status === 'skipped' ? 'Depoya varış, son kabul edilebilir günden 2 gün geç.' : null,
    flag, flagReason: flag === 'Black' ? 'Teslimat UK son teslim tarihine yetişmiyor' : flag ? 'Depoya varışa 3 gün var' : null,
    csNumber: atWarehouseStep ? String(379000 + i * 7) : null,
    carrier: atWarehouseStep ? (i % 2 ? 'Asendia / Priority Tracked' : 'Royal Mail / International Tracked') : null,
    deliverByUK: iso(daysAhead(6 + (i % 9) - Math.min(i, 20))), warehouseEta: bought ? iso(daysAhead(3 - Math.min(i, 18))) : null,
    warehouseArrivedAt: ['at_warehouse','shipped','delivered'].includes(status) ? iso(daysAgo(Math.max(0, i - 2))) : null,
    shippedAt: ['shipped','delivered'].includes(status) ? iso(daysAgo(Math.max(0, i - 3))) : null,
    trackingNumber: ['shipped','delivered'].includes(status) ? `GV0724${String(94000 + i * 13)}GB` : null,
    trackingUrl: ['shipped','delivered'].includes(status) ? `https://a1.asendiausa.com/tracking/?trackingnumber=GV0724${String(94000 + i * 13)}GB` : null,
    costs, soldMailAt: iso(sold), srMailAt: status === 'awaiting_sr' || status === 'sr_timeout' ? null : iso(new Date(+sold + 11 * 60000)),
    createdAt: iso(sold), updatedAt: iso(new Date(+sold + 3600000)),
  };
});

const events = (o: Order): OrderEvent[] => {
  const base = +new Date(o.soldMailAt);
  const at = (m: number) => iso(new Date(base + m * 60000));
  const list: OrderEvent[] = [
    { id: 1, orderId: o.id, at: at(0), kind: 'info', text: `Satıcı posta kutusunda "Sold, dispatch now" görüldü: ${o.ukOrderId}`, stage: null },
  ];
  if (o.srMailAt) list.push({ id: 2, orderId: o.id, at: at(11), kind: 'info', text: 'SellerRunning "Yeni bir siparişiniz var" bildirimi geldi. Sipariş sıraya alındı.', stage: null });
  if (o.status === 'sr_timeout') list.push({ id: 2, orderId: o.id, at: at(80), kind: 'warning', text: 'SellerRunning bildirimi 20 + 60 dakika içinde gelmedi. Zaman aşımı.', stage: null });
  if (o.status === 'awaiting_sr') return list;
  if (['sr_timeout', 'cancelled', 'queued'].includes(o.status)) return list;
  list.push({ id: 3, orderId: o.id, at: at(12), kind: 'info', text: `Alıcı makinesi işi aldı. SR siparişinden ASIN ${o.asin} · Adet ${o.quantity} okundu.`, stage: 'detail' });
  list.push({ id: 4, orderId: o.id, at: at(13), kind: 'info', text: 'Comfyship formu hazırlanıyor. Gönderici: MERROW UK.', stage: 'comfy-form' });
  if (o.status === 'needs_attention') { list.push({ id: 5, orderId: o.id, at: at(14), kind: 'error', text: o.stageNote!, stage: 'comfy-form' }); return list; }
  list.push({ id: 5, orderId: o.id, at: at(15), kind: 'success', text: `Comfyship kaydı tamamlandı: CS-${o.csNumber}. En ucuz taşıyıcı ${o.carrier} · USD ${o.costs.warehouseShippingUSD?.toFixed(2)}`, stage: 'comfy-saving' });
  list.push({ id: 6, orderId: o.id, at: at(16), kind: 'info', text: 'Amazon sepeti açıldı, Comfyship adresi dolduruldu.', stage: 'address-saving' });
  if (o.status === 'purchasing') { list.push({ id: 7, orderId: o.id, at: at(17), kind: 'info', text: '3 teslimat seçeneği karşılaştırılıyor.', stage: 'address-saving' }); return list; }
  if (o.status === 'skipped') { list.push({ id: 7, orderId: o.id, at: at(17), kind: 'warning', text: `Satın alınmadı (siyah bayrak): ${o.stageNote}`, stage: 'skipped' }); return list; }
  list.push({ id: 7, orderId: o.id, at: at(18), kind: 'info', text: `Ücretsiz teslimat seçildi. Depoya varış ${new Date(o.warehouseEta!).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}. Bayrak: ${o.flag}.`, stage: 'shipping-selected' });
  list.push({ id: 8, orderId: o.id, at: at(19), kind: 'success', text: `Amazon siparişi tamamlandı: ${o.usOrderId}. Toplam USD ${o.costs.productCostUSD?.toFixed(2)}.`, stage: 'complete' });
  list.push({ id: 9, orderId: o.id, at: at(20), kind: 'success', text: `SellerRunning siparişine ${o.flag} bayrağı işaretlendi. Maliyetler güncellendi.`, stage: 'flagging' });
  if (o.warehouseArrivedAt) list.push({ id: 10, orderId: o.id, at: o.warehouseArrivedAt, kind: 'info', text: 'Paket depoya ulaştı.', stage: null });
  if (o.status === 'not_delivered') list.push({ id: 10, orderId: o.id, at: at(60 * 24 * 4), kind: 'error', text: 'Depoya varış tarihinden 1 gün geçti, paket depodan çıkmadı. "Depoya ulaşmadı" olarak işaretlendi.', stage: null });
  if (o.shippedAt) list.push({ id: 11, orderId: o.id, at: o.shippedAt, kind: 'success', text: `Depodan çıktı. Takip: ${o.trackingNumber}`, stage: null });
  return list;
};

const agents: AgentMachine[] = [
  { id: 'a1', storeId: 's1', role: 'buyer', name: 'VDS-BUYER-01', version: '0.1.0', online: true, lastSeenAt: iso(new Date()), currentJobId: 'o9', createdAt: iso(daysAgo(40)) },
  { id: 'a2', storeId: 's1', role: 'seller', name: 'VDS-SELLER-01', version: '0.1.0', online: true, lastSeenAt: iso(new Date(Date.now() - 20000)), currentJobId: null, createdAt: iso(daysAgo(40)) },
];

const threads: CustomerThread[] = [
  {
    id: 't1', storeId: 's1', ukOrderId: '203-9740461-5675523', subject: 'Order 203-9740461-5675523: delivery question', kind: 'shipping', status: 'drafted',
    lastInboundAt: iso(daysAgo(0, 11)), respondBy: iso(daysAhead(2)),
    messages: [
      { id: 'm1', threadId: 't1', direction: 'in', author: 'amazon', at: iso(daysAgo(0, 11)), body: 'Dear Amazon Seller,\nThis is Amazon’s Customer Service team. A customer reached out to us with some questions about a purchase they made from you.\nProduct: B00W47YQWA\nOrder number: 203-9740461-5675523\nReturn requested: No\nReason for contact: Please contact the carrier and request them to deliver the item ASAP\nPlease respond to this request within 48 hours.' },
    ],
    draft: 'Dear Customer,\n\nThank you for contacting us regarding your order.\n\nWe completely understand that you would like to receive your parcel as soon as possible. Your order was scheduled to be shipped by 5 October, however, to help it reach you sooner, we dispatched it early on 1 October.\n\nAmazon currently shows a delivery window of 8 October to 10 October for your order. Your parcel is already in transit and we are following its progress closely. You can track the shipment here:\n\nTracking number: GV072494345GB\nTracking link: https://a1.asendiausa.com/tracking/?trackingnumber=GV072494345GB\n\nThank you very much for your patience and understanding.\n\nKind regards,\nMerrow UK Customer Support',
    draftReasoning: 'Kargo sorusu. Sipariş kaydında: 1 Ekim’de depodan çıkış, Asendia takip numarası mevcut, teslim aralığı 8–10 Ekim. Olmamış bir şey vaat edilmedi; sadece kayıttaki tarihler ve takip bağlantısı verildi.',
  },
  {
    id: 't2', storeId: 's1', ukOrderId: '205-4698204-7181127', subject: 'Where is my order?', kind: 'order', status: 'open',
    lastInboundAt: iso(daysAgo(0, 9)), respondBy: iso(daysAhead(1)),
    messages: [{ id: 'm2', threadId: 't2', direction: 'in', author: 'customer', at: iso(daysAgo(0, 9)), body: 'Hi, the estimated delivery date was yesterday and I still have nothing. Can you tell me what is going on? Thanks.' }],
    draft: null, draftReasoning: null,
  },
  {
    id: 't3', storeId: 's1', ukOrderId: '204-7980683-6726743', subject: 'Return request', kind: 'return', status: 'sent',
    lastInboundAt: iso(daysAgo(3, 15)), respondBy: null,
    messages: [
      { id: 'm3', threadId: 't3', direction: 'in', author: 'customer', at: iso(daysAgo(3, 15)), body: 'The item arrived damaged, I would like to return it.' },
      { id: 'm4', threadId: 't3', direction: 'out', author: 'store', at: iso(daysAgo(3, 16)), body: 'Dear Customer,\n\nWe are sorry to hear the item arrived damaged. A return has been authorised on your order; you can print the label from Your Orders. Once the item reaches our returns centre we will process the refund.\n\nKind regards,\nMerrow UK Customer Support' },
    ],
    draft: null, draftReasoning: null,
  },
];

const returns: ReturnCase[] = [
  { id: 'r1', storeId: 's1', ukOrderId: '204-7980683-6726743', caseNumber: '164898', status: 'arrived', authorisedAt: iso(daysAgo(3)), arrivedAt: iso(daysAgo(0, 8)), note: 'SellerRunning iade deposuna ulaştı.' },
  { id: 'r2', storeId: 's1', ukOrderId: '206-1120394-5567201', caseNumber: null, status: 'authorised', authorisedAt: iso(daysAgo(1)), arrivedAt: null, note: null },
];

let settings: StoreSettingsView = (() => {
  const s = defaultStoreSettings();
  s.dryRun = false;
  s.ai.storeDisplayName = 'Merrow UK';
  s.ai.signature = 'Kind regards,\nMerrow UK Customer Support';
  const { ai, sellerMailbox: _a, sellerRunningMailbox: _b, ...rest } = s;
  const { apiKey: _k, ...aiRest } = ai;
  return { ...rest, ai: { ...aiRest, hasApiKey: true }, sellerMailbox: { host: 'imap.gmail.com', port: 993, secure: true, user: 'merrow.uk.seller@gmail.com', folder: 'INBOX', hasPassword: true }, sellerRunningMailbox: { host: 'imap.gmail.com', port: 993, secure: true, user: 'merrow.sr@gmail.com', folder: 'INBOX', hasPassword: true } };
})();

function summary(from: string, to: string): DashboardSummary {
  const f = +new Date(from), t = +new Date(to) + 86400000;
  const inRange = orders.filter(o => +new Date(o.soldMailAt) >= f && +new Date(o.soldMailAt) < t && o.status !== 'cancelled');
  const daily = new Map<string, { revenueUSD: number; profitUSD: number; orders: number }>();
  for (let d = f; d < t; d += 86400000) daily.set(new Date(d).toISOString().slice(0, 10), { revenueUSD: 0, profitUSD: 0, orders: 0 });
  for (const o of inRange) {
    const k = o.soldMailAt.slice(0, 10); const row = daily.get(k); if (!row) continue;
    row.revenueUSD += o.costs.saleUSD ?? 0; row.profitUSD += o.costs.profitUSD ?? 0; row.orders += 1;
  }
  const statusCounts: Partial<Record<OrderStatus, number>> = {};
  for (const o of orders) statusCounts[o.status] = (statusCounts[o.status] ?? 0) + 1;
  return {
    revenueUSD: Math.round(inRange.reduce((a, o) => a + (o.costs.saleUSD ?? 0), 0) * 100) / 100,
    profitUSD: Math.round(inRange.reduce((a, o) => a + (o.costs.profitUSD ?? 0), 0) * 100) / 100,
    orderCount: inRange.length, productCount: 1284,
    openThreads: threads.filter(x => x.status !== 'closed' && x.status !== 'sent').length,
    attentionCount: orders.filter(o => ['needs_attention', 'not_delivered', 'sr_timeout'].includes(o.status)).length,
    period: { from, to },
    daily: [...daily.entries()].map(([date, v]) => ({ date, revenueUSD: Math.round(v.revenueUSD * 100) / 100, profitUSD: Math.round(v.profitUSD * 100) / 100, orders: v.orders })),
    statusCounts,
  };
}

const T = { accessToken: 'mock-access', refreshToken: 'mock-refresh' };

export const mock: Api = {
  async login(email) { await delay(300); if (!email) throw new Error('E-posta gerekli'); return { user, ...T }; },
  async register(_e, _p, name) { await delay(300); return { user: { ...user, name }, ...T }; },
  async logout() { await delay(); },
  async me() { await delay(); return { user, stores }; },
  async stores() { await delay(); return stores; },
  async createStore(input) { await delay(); const s: Store = { id: `s${stores.length + 1}`, name: input.name, label: input.label ?? input.name.split(' ')[0]!, colorSeed: input.colorSeed ?? stores.length, marketplace: 'UK', createdAt: iso(new Date()), productCount: 0 }; stores.push(s); return s; },
  async store(storeId) { await delay(); const s = stores.find(x => x.id === storeId); if (!s) throw new Error('not_found'); return s; },
  async summary(_s, from, to) { await delay(); return summary(from, to); },
  async orders(_s, q) {
    await delay();
    let items = orders.slice();
    if (q.status) items = items.filter(o => q.status === 'attention' ? ['needs_attention', 'not_delivered', 'sr_timeout'].includes(o.status) : q.status === 'active' ? ['awaiting_sr', 'queued', 'purchasing', 'purchased', 'at_warehouse', 'shipped'].includes(o.status) : o.status === q.status);
    if (q.q) { const s = q.q.toLowerCase(); items = items.filter(o => [o.ukOrderId, o.usOrderId, o.asin, o.title, o.csNumber].some(v => v?.toLowerCase().includes(s))); }
    const pageSize = q.pageSize ?? 25, page = q.page ?? 1;
    return { items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pageSize };
  },
  async order(_s, orderId) { await delay(); const o = orders.find(x => x.id === orderId); if (!o) throw new Error('not_found'); return { order: o, events: events(o) }; },
  async orderAction(_s, orderId, action: OrderAction) {
    await delay(); const o = orders.find(x => x.id === orderId)!;
    const map: Partial<Record<OrderAction, OrderStatus>> = { retry: 'queued', stop: 'needs_attention', 'approve-shipping': 'purchasing', 'mark-shipped': 'shipped', 'mark-delivered': 'delivered', cancel: 'cancelled' };
    o.status = map[action] ?? o.status; o.updatedAt = iso(new Date()); return o;
  },
  async createOrder(storeId, ukOrderId) { await delay(); const o: Order = { ...orders[0]!, id: `o${orders.length + 1}`, storeId, ukOrderId, status: 'awaiting_sr', stage: null, usOrderId: null, createdAt: iso(new Date()), soldMailAt: iso(new Date()), srMailAt: null }; orders.unshift(o); return o; },
  async agents() { await delay(); return agents; },
  async pairAgent(storeId, role, name) { await delay(); const a: AgentMachine = { id: `a${agents.length + 1}`, storeId, role, name, version: null, online: false, lastSeenAt: null, currentJobId: null, createdAt: iso(new Date()) }; agents.push(a); return { agent: a, pairingCode: 'DAN-' + Math.random().toString(36).slice(2, 8).toUpperCase() }; },
  async removeAgent(_s, id) { await delay(); const i = agents.findIndex(a => a.id === id); if (i >= 0) agents.splice(i, 1); },
  async threads() { await delay(); return threads; },
  async thread(_s, id) { await delay(); return threads.find(t => t.id === id)!; },
  async regenerateDraft(_s, id) { await delay(900); const t = threads.find(x => x.id === id)!; t.draft = 'Dear Customer,\n\nThank you for your message. We have checked your order and it left our warehouse on ' + new Date().toLocaleDateString('en-GB') + '. The carrier’s latest scan shows it in transit; we will keep monitoring it until delivery.\n\nKind regards,\nMerrow UK Customer Support'; t.draftReasoning = 'Sipariş kaydında çıkış tarihi ve takip bilgisi var; teslim tarihi vaat edilmedi.'; t.status = 'drafted'; return t; },
  async saveDraft(_s, id, draft) { await delay(); const t = threads.find(x => x.id === id)!; t.draft = draft; t.status = 'drafted'; return t; },
  async sendDraft(_s, id) { await delay(600); const t = threads.find(x => x.id === id)!; t.messages.push({ id: 'm' + Date.now(), threadId: id, direction: 'out', author: 'store', body: t.draft ?? '', at: iso(new Date()) }); t.draft = null; t.status = 'sent'; return t; },
  async closeThread(_s, id) { await delay(); const t = threads.find(x => x.id === id)!; t.status = 'closed'; return t; },
  async returns() { await delay(); return returns; },
  async updateReturn(_s, id, patch) { await delay(); const r = returns.find(x => x.id === id)!; if (patch.status) r.status = patch.status as ReturnCase['status']; if (patch.note !== undefined) r.note = patch.note; return r; },
  async settings() { await delay(); return settings; },
  async saveSettings(_s, patch) { await delay(400); settings = { ...settings, ...(patch as object) } as StoreSettingsView; return settings; },
  async testMailbox() { await delay(800); return { ok: true, message: 'IMAP bağlantısı kuruldu, INBOX okunabiliyor.' }; },
};
