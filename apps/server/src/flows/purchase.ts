/**
 * Server-side purchase flow — the port of caparbot's content.js, driven
 * through an AgentSession. The agent only receives navigation commands and
 * script strings; every decision below happens here.
 *
 * Safety rules carried over from caparbot:
 *  - a DOM fact is accepted only after three consecutive identical reads;
 *  - the irreversible clicks (Comfyship Save, Place your order) are
 *    recorded as a stage BEFORE the click and are never retried;
 *  - dry-run stops right before Place your order;
 *  - a Black flag decision skips the order instead of buying late.
 */
import type { Job } from '@prisma/client';
import type { PurchaseStage, StoreSettings, TabKind } from '@dropallnight/shared';
import { canTransition, cartUrl, cheapestCarrier, chooseDelivery, computeProfit, declaredValue, flagDecision, parseSrDeliverBy, round2, shippingComparison, warehouseAddress } from '@dropallnight/shared';
import { prisma } from '../db.js';
import type { AgentSession } from '../ws/agentHub.js';
import { loadSettings } from '../settings.js';
import { logOrder, setOrder } from '../orders.js';
import { readPayload } from '../jobs/jobs.js';
import { notifyStore } from '../notify.js';
import { gbpToUsd } from '../fx.js';
import { logger } from '../logger.js';
import * as SR from './scripts/sellerRunning.js';
import * as CF from './scripts/comfy.js';
import * as AZ from './scripts/amazon.js';

export class StoppedError extends Error { constructor() { super('Panelden durduruldu.'); this.name = 'StoppedError'; } }

export interface FlowDeps {
  pollMs?: number;              // interval between stable reads
  approvalPollMs?: number;      // interval while waiting for shipping approval
  approvalTimeoutMs?: number;
  now?: () => Date;
  fx?: () => Promise<number>;
}

const SR_HOST = 'https://sellerrunning.threecolts.com';
const COMFY_FORM = 'https://comfy.comfyship.com/Cargo/Form';
const ORDER_HISTORY = 'https://www.amazon.com/gp/css/order-history';
const UNKNOWN_AFTER = new Set<PurchaseStage>(['purchase-submitted', 'verifying', 'comfy-saving']);

class Ctx {
  stage: PurchaseStage;
  constructor(readonly job: Job, readonly orderId: string, readonly storeId: string, readonly agent: AgentSession, readonly settings: StoreSettings, readonly deps: Required<FlowDeps>) {
    this.stage = (job.stage as PurchaseStage) || 'detail';
  }

  async alive(): Promise<void> {
    const j = await prisma.job.findUnique({ where: { id: this.job.id }, select: { status: true } });
    if (!j || j.status === 'stopped') throw new StoppedError();
  }

  async log(text: string, kind: 'info' | 'success' | 'error' | 'warning' = 'info'): Promise<void> {
    await logOrder(this.orderId, text, kind, this.stage);
    this.agent.status(text, this.job.id);
  }

  async go(to: PurchaseStage, note: string): Promise<void> {
    if (!canTransition(this.stage, to)) throw new Error(`Geçersiz adım: ${this.stage} → ${to}`);
    this.stage = to;
    await prisma.job.update({ where: { id: this.job.id }, data: { stage: to, note } });
    await setOrder(this.orderId, { stage: to, stageNote: note });
    await this.log(note, 'info');
  }

  /** Three consecutive identical truthy reads of `script`, within `timeoutMs`. */
  async stable<T>(tab: TabKind, script: string, args: unknown, pick: (v: unknown) => T | null | false | undefined, label: string, timeoutMs = 45_000): Promise<T> {
    const end = Date.now() + timeoutMs;
    let last = '', streak = 0, lastError = '';
    do {
      await this.alive();
      // An evaluate failure is retried; an error thrown by `pick` is a decision and propagates.
      let raw: unknown, evalOk = true;
      try { raw = await this.agent.evaluate(tab, script, args); } catch (e) { evalOk = false; lastError = (e as Error).message; }
      const value: T | null | false | undefined = evalOk ? pick(raw) : null;
      const key = value ? JSON.stringify(value) : '';
      streak = value && key === last ? streak + 1 : value ? 1 : 0;
      last = key;
      if (value && streak >= 3) return value;
      await sleep(this.deps.pollMs);
    } while (Date.now() < end);
    throw new Error(`${label} ${Math.round(timeoutMs / 1000)} saniye içinde doğrulanamadı.${lastError ? ' ' + lastError : ''}`);
  }

  /** Single truthy read, within `timeoutMs`. */
  async until<T>(tab: TabKind, script: string, args: unknown, pick: (v: unknown) => T | null | false | undefined, label: string, timeoutMs = 45_000): Promise<T> {
    const end = Date.now() + timeoutMs;
    do {
      await this.alive();
      let raw: unknown, evalOk = true;
      try { raw = await this.agent.evaluate(tab, script, args); } catch { evalOk = false; }
      if (evalOk) { const v = pick(raw); if (v) return v; }
      await sleep(this.deps.pollMs);
    } while (Date.now() < end);
    throw new Error(`${label} ${Math.round(timeoutMs / 1000)} saniye içinde bulunamadı.`);
  }

  async pace(): Promise<void> { await this.alive(); await sleep(this.deps.pollMs * 2 + Math.floor(Math.random() * this.deps.pollMs)); }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

interface Work {
  asin: string; quantity: number; deliverBy: number; srShippingGBP: number;
  saleGBP: number | null; feesGBP: number | null; title: string | null;
  csNumber: string | null; carrier: string | null; warehouseShippingUSD: number | null;
  eta: number | null; flag: 'Red' | 'Gray' | 'Black' | null; flagReason: string | null;
  totalUSD: number | null; usOrderId: string | null;
}

export async function runPurchase(job: Job, agent: AgentSession, depsIn: FlowDeps = {}): Promise<void> {
  const deps: Required<FlowDeps> = { pollMs: 700, approvalPollMs: 5_000, approvalTimeoutMs: 4 * 3600_000, now: () => new Date(), fx: gbpToUsd, ...depsIn };
  if (!job.orderId) throw new Error('İşte sipariş yok.');
  const order = await prisma.order.findUniqueOrThrow({ where: { id: job.orderId } });
  const settings = await loadSettings(job.storeId);
  const ctx = new Ctx(job, order.id, job.storeId, agent, settings, deps);
  const work: Work = {
    asin: order.asin ?? '', quantity: order.quantity ?? 0, deliverBy: order.deliverByUK ? +order.deliverByUK : NaN, srShippingGBP: order.srShippingGBP ?? NaN,
    saleGBP: order.saleGBP, feesGBP: null, title: order.title, csNumber: order.csNumber, carrier: order.carrier, warehouseShippingUSD: order.warehouseShippingUSD,
    eta: null, flag: null, flagReason: null, totalUSD: null, usOrderId: null,
  };
  const srUrl = `${SR_HOST}/orders/${order.ukOrderId}`;

  await prisma.job.update({ where: { id: job.id }, data: { stage: ctx.stage, note: 'Başladı' } });
  await setOrder(order.id, { status: 'purchasing', stage: ctx.stage, stageNote: 'Satın alma başladı.' });
  await ctx.log(`Satın alma başladı (${settings.dryRun ? 'test modu' : 'canlı'}).`, 'info');

  try {
    /* 1. SellerRunning order detail */
    await agent.openTab('source', srUrl);
    const info = await ctx.stable('source', SR.srInspect, { ukOrderId: order.ukOrderId }, (v) => {
      const r = v as { valid: boolean; retryable?: boolean; reason?: string; asin?: string; quantity?: number; deliverByText?: string; shippingCostGBP?: number | null; salePriceGBP?: number | null; feesGBP?: number | null; title?: string };
      if (!r.valid) { if (r.retryable === false) throw new Error(r.reason || 'Kaynak sipariş uygun değil.'); return null; }
      return r;
    }, 'Sipariş satırı, ASIN ve adet');
    const deliverBy = parseSrDeliverBy(info.deliverByText || '');
    if (!Number.isFinite(deliverBy)) throw new Error('Siparişin son teslim tarihi (Teslim edin) okunamadı.');
    if (info.shippingCostGBP === null || info.shippingCostGBP === undefined || info.shippingCostGBP < 0) throw new Error('SellerRunning kargo fiyatı okunamadı.');
    cartUrl(info.asin!, info.quantity!);
    Object.assign(work, { asin: info.asin, quantity: info.quantity, deliverBy, srShippingGBP: info.shippingCostGBP, saleGBP: info.salePriceGBP ?? work.saleGBP, feesGBP: info.feesGBP ?? null, title: info.title || work.title });
    const budget = shippingComparison(work.srShippingGBP, 0, settings).budgetUSD;
    await setOrder(order.id, { asin: work.asin, quantity: work.quantity, title: work.title, deliverByUK: new Date(deliverBy), srShippingGBP: work.srShippingGBP, srShippingUSD: budget, saleGBP: work.saleGBP });
    await ctx.log(`ASIN ${work.asin} · Adet ${work.quantity} · Son teslim ${new Date(deliverBy).toLocaleDateString('en-GB')} · SR kargo £${work.srShippingGBP}`, 'success');

    /* 2. Comfyship shipment */
    if (!work.csNumber) {
      await ctx.go('comfy-form', 'ASIN ve adet doğrulandı. Comfyship kaydı hazırlanıyor.');
      await comfyFlow(ctx, work, order.ukOrderId);
    } else {
      await ctx.log(`Mevcut Comfyship kaydı kullanılıyor: CS-${work.csNumber}`, 'info');
    }

    /* 3. amazon.com cart → checkout */
    await ctx.go('cart-opening', `Amazon sepeti açılıyor: ${work.asin} · Adet ${work.quantity}`);
    await cartFlow(ctx, work);

    /* 4. address */
    await addressFlow(ctx, work);

    /* 5. delivery option */
    const skipped = await shippingFlow(ctx, work);
    if (skipped) return;

    /* 6. review + purchase */
    const done = await purchaseFlow(ctx, work);
    if (!done) return;

    /* 7. flag on SellerRunning + costs */
    await flagFlow(ctx, work, srUrl);
    await finish(ctx, work);
  } catch (e) {
    await fail(ctx, e as Error);
  }
}

/* ------------------------------------------------------------------ */

async function comfyFlow(ctx: Ctx, work: Work, ukOrderId: string): Promise<void> {
  const { agent, settings } = ctx;
  await agent.openTab('comfy', COMFY_FORM);
  type State = { ready: boolean; previousShipment: string; orderId: string; prices: { id: string; value: string; min: string }[]; sellerName: string; senderTab: boolean; receiverTab: boolean; autoSave: boolean; saveEnabled: boolean };
  const state = () => agent.evaluate<State>('comfy', CF.comfyFormState);
  await ctx.stable('comfy', CF.comfyFormState, {}, (v) => (v as State).ready ? true : null, 'Comfyship sipariş arama formu');
  const first = await state();
  if (first.previousShipment) throw new Error('Formda önceki gönderi kaydı var; yeni kayıt oluşturulmadı.');
  const before = JSON.stringify(first.prices);
  await ctx.pace();
  await agent.fill('comfy', '#SearchOrderID', ukOrderId);
  await ctx.pace();
  await agent.click('comfy', '#GetOrderInfoBtn');
  await ctx.log('Comfyship: sipariş bilgileri getiriliyor.');
  const loaded = await ctx.stable('comfy', CF.comfyFormState, {}, (v) => { const s = v as State; return s.orderId === ukOrderId && s.prices.length > 0 && s.prices.every(p => Number(p.value) > 0) && JSON.stringify(s.prices) !== before ? s : null; }, 'Getir sonucu ve ürün bedelleri');
  // Sender name
  if (loaded.senderTab) { await ctx.pace(); await agent.click('comfy', '#nav-Sender-tab'); }
  await ctx.pace();
  await agent.fill('comfy', '#SellerName', settings.senderName);
  await ctx.stable('comfy', CF.comfyFormState, {}, (v) => (v as State).sellerName === settings.senderName ? true : null, 'Gönderici adı');
  if (loaded.receiverTab) { await ctx.pace(); await agent.click('comfy', '#nav-Receiver-tab'); }
  // Declared values
  const declared = loaded.prices.map(p => ({ id: p.id, value: declaredValue(Number(p.value), settings.declaredValueDivisor) }));
  for (const d of declared) { await ctx.pace(); await agent.fill('comfy', `#${d.id}`, d.value); }
  await ctx.stable('comfy', CF.comfyFormState, {}, (v) => { const s = v as State; return declared.every(d => s.prices.find(p => p.id === d.id)?.value === d.value) ? true : null; }, 'Girilen ürün bedelleri');
  await ctx.log(`Comfyship beyan bedelleri: ${declared.map(d => d.value).join(', ')}`, 'success');
  const imported = JSON.stringify((await state()).prices);
  // Carrier prices
  await ctx.pace();
  await agent.click('comfy', '#GetPriceListBtn');
  type Carrier = { key: string; name: string; service: string; price: number; currency: string };
  const carriers = await ctx.stable('comfy', CF.comfyCarriers, {}, (v) => (v as Carrier[]).length ? v as Carrier[] : null, 'Comfyship taşıyıcı fiyatları');
  if ((await state()).autoSave) { await ctx.pace(); await agent.click('comfy', '#SaveAfterCarrierSelection'); }
  await ctx.stable('comfy', CF.comfyFormState, {}, (v) => !(v as State).autoSave ? true : null, 'Otomatik taşıyıcı kaydının kapatılması');
  const best = cheapestCarrier(carriers);
  const cmp = shippingComparison(work.srShippingGBP, best.price, settings);
  await ctx.log(`Kargo karşılaştırması: SR × ${settings.gbpToUsdShippingFactor} = $${cmp.budgetUSD.toFixed(2)}; Comfyship ${best.name} / ${best.service} = $${best.price.toFixed(2)} (fark ${cmp.diff >= 0 ? '+' : ''}$${cmp.diff.toFixed(2)})`);
  if (cmp.needsApproval) await waitForApproval(ctx, best, cmp);
  await ctx.pace();
  await agent.evaluate('comfy', CF.comfyClickCarrier, { key: best.key, price: best.price });
  await ctx.stable('comfy', CF.comfyFormState, {}, (v) => { const s = v as State; return s.saveEnabled ? true : null; }, 'Taşıyıcı seçimi sonrası Kaydet düğmesi');
  await ctx.until('comfy', CF.comfyCarriers, {}, (v) => (v as Carrier[]).length === 0 ? true : null, 'Fiyat penceresinin kapanması', 20_000);
  await ctx.pace();
  const check = await state();
  if (check.orderId !== ukOrderId || JSON.stringify(check.prices) !== imported) throw new Error('Sipariş numarası veya ürün bedelleri değişti; kayıt durduruldu.');
  if (check.sellerName !== settings.senderName) throw new Error(`Gönderici adı ${settings.senderName} değil; kayıt durduruldu.`);
  // Source order must still be valid right before the irreversible save.
  const src = await agent.evaluate<{ valid: boolean; asin?: string; quantity?: number; reason?: string }>('source', SR.srInspect, { ukOrderId });
  if (!src.valid || src.asin !== work.asin || src.quantity !== work.quantity) throw new Error(src.reason || 'Kaynak siparişin ASIN veya adedi değişmiş.');
  await ctx.go('comfy-saving', `Comfyship kaydı gönderiliyor (${best.name} / ${best.service} / $${best.price}).`);
  await agent.click('comfy', '#SaveBtn');
  const receipt = await ctx.stable('comfy', CF.comfyReceipt, {}, (v) => (v as { csNumber: string; receiptUrl: string } | null) || null, 'Comfyship CS numarası ve kayıt makbuzu; Kaydet tekrar tıklanmayacak');
  if (!/^\d{5,12}$/.test(receipt.csNumber) || /^0+$/.test(receipt.csNumber)) throw new Error('Geçersiz CS numarası.');
  work.csNumber = receipt.csNumber;
  work.carrier = `${best.name} / ${best.service}`;
  work.warehouseShippingUSD = best.price;
  await setOrder(ctx.orderId, { csNumber: work.csNumber, carrier: work.carrier, warehouseShippingUSD: best.price });
  await ctx.log(`Comfyship kaydı tamamlandı: CS-${work.csNumber}`, 'success');
}

async function waitForApproval(ctx: Ctx, best: { name: string; service: string; price: number }, cmp: { budgetUSD: number; diff: number }): Promise<void> {
  const note = `Comfyship kargosu (${best.name} / ${best.service} $${best.price.toFixed(2)}) SellerRunning bütçesinden ($${cmp.budgetUSD.toFixed(2)}) $${cmp.diff.toFixed(2)} pahalı. Panelden onay bekleniyor.`;
  await prisma.job.update({ where: { id: ctx.job.id }, data: { status: 'waiting', note } });
  await setOrder(ctx.orderId, { status: 'needs_attention', stageNote: note });
  await ctx.log(note, 'warning');
  await notifyStore(ctx.storeId, `Kargo onayı bekleniyor: ${note}`);
  const end = Date.now() + ctx.deps.approvalTimeoutMs;
  while (Date.now() < end) {
    const j = await prisma.job.findUniqueOrThrow({ where: { id: ctx.job.id } });
    if (j.status === 'stopped') throw new StoppedError();
    if (readPayload(j).shippingApproved === true) {
      await prisma.job.update({ where: { id: ctx.job.id }, data: { status: 'running', note: 'Kargo ücreti onaylandı.' } });
      await setOrder(ctx.orderId, { status: 'purchasing', stageNote: 'Kargo ücreti onaylandı; devam ediliyor.' });
      return;
    }
    await sleep(ctx.deps.approvalPollMs);
  }
  throw new Error('Kargo ücreti onayı zaman aşımına uğradı.');
}

type PageState = { url: string; ready: boolean; blocked: boolean; checkout: boolean; interstitial: boolean; hasContinue: boolean; hasProceed: boolean; hasAdd: boolean; cartAsins: string[]; coupons: { id: string; checked: boolean; claimed: boolean; disabled: boolean }[]; addressFormOpen: boolean; hasChangeAddress: boolean; hasAddAddress: boolean };

async function cartFlow(ctx: Ctx, work: Work): Promise<void> {
  const { agent } = ctx;
  await agent.openTab('amazon', cartUrl(work.asin, work.quantity));
  const read = (label: string, ok: (s: PageState) => boolean) => ctx.until('amazon', AZ.amazonPageState, {}, (v) => { const s = v as PageState; if (s.blocked) throw new Error('Amazon oturum veya doğrulama işlemi gerekiyor.'); return s.ready && ok(s) ? s : null; }, label);
  let s = await read('Amazon sepet / ödeme düğmesi', st => st.checkout || st.hasProceed || st.hasAdd);
  if (s.checkout) { await ctx.go('buy-clicked', 'Ödeme sayfası açıldı; adres hazırlanıyor.'); return; }
  if (!s.hasProceed && s.hasAdd) {
    const u = new URL(s.url);
    if (u.pathname !== '/gp/aws/cart/add.html' || u.searchParams.get('ASIN.1') !== work.asin || Number(u.searchParams.get('Quantity.1')) !== work.quantity) throw new Error('Sepete ekleme bağlantısında ASIN veya adet uyuşmuyor.');
    await claimCoupons(ctx, s);
    await ctx.pace();
    await ctx.go('cart-adding', 'Sepete ekleme gönderiliyor; tekrar tıklanmayacak.');
    await agent.evaluate('amazon', AZ.amazonClick, { which: 'add' });
    s = await read('Sepete ekleme sonrası ödeme düğmesi', st => st.checkout || st.hasProceed);
    if (s.checkout) { await ctx.go('buy-clicked', 'Ödeme sayfası açıldı.'); return; }
  }
  if (s.cartAsins.length && (s.cartAsins.length !== 1 || s.cartAsins[0] !== work.asin)) throw new Error('Sepette başka ürün var; ödeme adımı durduruldu.');
  await claimCoupons(ctx, s);
  await ctx.pace();
  await ctx.go('cart-checkout', s.hasContinue ? 'Continue to checkout tıklanıyor.' : 'Proceed to checkout tıklanıyor.');
  await agent.evaluate('amazon', AZ.amazonClick, { which: 'proceed' });
  // The interstitial "before you go" page may need one more Continue.
  let continued = false;
  await ctx.until('amazon', AZ.amazonPageState, {}, (v) => { const st = v as PageState; if (st.blocked) throw new Error('Amazon oturum veya doğrulama işlemi gerekiyor.'); if (st.checkout) return true; if (!continued && st.hasContinue) { continued = true; agent.evaluate('amazon', AZ.amazonClick, { which: 'continue' }).catch(() => undefined); } return null; }, 'Sepetten ödeme sayfasına geçiş');
  await ctx.go('buy-clicked', 'Ödeme sayfası açıldı; adres hazırlanıyor.');
}

async function claimCoupons(ctx: Ctx, s: PageState): Promise<void> {
  for (const c of s.coupons) {
    if (!c.id || c.checked || c.claimed || c.disabled) continue;
    await ctx.pace();
    await ctx.agent.evaluate('amazon', AZ.amazonClick, { which: 'coupon', id: c.id });
    await ctx.until('amazon', AZ.amazonPageState, {}, (v) => (v as PageState).coupons.find(x => x.id === c.id)?.checked ? true : null, 'Sepet kuponunun seçilmesi', 15_000);
    await ctx.log('Sepet kuponu seçildi.', 'success');
  }
}

async function addressFlow(ctx: Ctx, work: Work): Promise<void> {
  const { agent, settings } = ctx;
  if (!work.csNumber) throw new Error('CS numarası yok; adres oluşturulamaz.');
  const address = warehouseAddress(settings, work.csNumber);
  await ctx.until('amazon', AZ.amazonPageState, {}, (v) => /^\/checkout\//.test(new URL((v as PageState).url).pathname) ? true : null, 'Checkout sayfası');
  let s = await agent.evaluate<PageState>('amazon', AZ.amazonPageState);
  if (!s.addressFormOpen) {
    if (s.hasChangeAddress) {
      await ctx.go('address-opening', 'Change delivery address açılıyor.');
      await ctx.pace();
      await agent.evaluate('amazon', AZ.amazonClick, { which: 'changeAddress' });
      s = await ctx.until('amazon', AZ.amazonPageState, {}, (v) => { const st = v as PageState; return st.addressFormOpen || st.hasAddAddress ? st : null; }, 'Change sonrası adres seçimi');
    }
    if (!s.addressFormOpen) {
      if (!s.hasAddAddress) throw new Error('Yeni adres formu bulunamadı. Ödeme/adres sayfasını açın.');
      await ctx.go('address-form-opening', 'Add a new delivery address açılıyor.');
      await ctx.pace();
      await agent.evaluate('amazon', AZ.amazonClick, { which: 'addAddress' });
      await ctx.until('amazon', AZ.amazonPageState, {}, (v) => (v as PageState).addressFormOpen ? true : null, 'Yeni adres formu');
    }
  }
  await ctx.log(`Adres formu dolduruluyor: ${address.name}`);
  await agent.evaluate('amazon', AZ.amazonFillAddress, { address, weekend: settings.weekend }, 240_000);
  await ctx.stable('amazon', AZ.amazonAddressReady, { address }, (v) => { const r = v as { ok: boolean; reason?: string }; if (r.reason) throw new Error(r.reason); return r.ok ? true : null; }, 'Use this address düğmesi');
  await ctx.pace();
  await ctx.go('address-saving', 'Adres formu ve tercihler doğrulandı; kaydediliyor.');
  await agent.evaluate('amazon', AZ.amazonClick, { which: 'useAddress' });
}

type ShipOpt = { key: string; text: string; priceText?: string; promiseText?: string; selected: boolean; group: string; slotValue?: string; slotChosen?: boolean; inputChecked: boolean; date?: number; startHour?: number | null; endHour?: number | null };
type ShipState = { ready: boolean; addressFormOpen: boolean; options: ShipOpt[] };

function withSlotInfo(options: ShipOpt[]): ShipOpt[] {
  return options.map(o => {
    if (!o.slotValue) return o;
    // Decode the tile's base64 JSON on the server (same as caparbot's slotInfo).
    try {
      let s = o.slotValue.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
      const j = JSON.parse(Buffer.from(s, 'base64').toString('utf8'));
      const start = +j.startTime, end = +j.endTime;
      if (!Number.isFinite(start) || !j.timezone) return o;
      const p = new Intl.DateTimeFormat('en-US', { timeZone: j.timezone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
      const parts = (t: number) => Object.fromEntries(p.formatToParts(new Date(t)).map(x => [x.type, x.value])) as Record<string, string>;
      const a = parts(start), b = Number.isFinite(end) ? parts(end) : null;
      let endHour: number | null = b ? (+b.hour! % 24) + (+b.minute! > 0 ? 1 : 0) : null;
      if (b && (b.day !== a.day || endHour! <= +a.hour! % 24)) endHour = 24;
      return { ...o, date: +new Date(+a.year!, +a.month! - 1, +a.day!), startHour: +a.hour! % 24, endHour };
    } catch { return o; }
  });
}

async function shippingFlow(ctx: Ctx, work: Work): Promise<boolean> {
  const { agent, settings } = ctx;
  const read = (label: string) => ctx.stable('amazon', AZ.amazonShippingOptions, {}, (v) => { const st = v as ShipState; return st.ready && !st.addressFormOpen && st.options.length ? st.options.map(o => ({ ...o })) : null; }, label);
  let options = withSlotInfo(await read('Adres formunun kapanması ve teslimat seçenekleri'));
  if (new Set(options.map(o => o.group)).size !== 1) throw new Error('Birden fazla gönderi grubu var; otomatik seçim durdu.');
  const best = chooseDelivery(options, ctx.deps.now(), settings.weekend, settings.warehouseHours);
  const decision = flagDecision(work.deliverBy, best.date, settings, ctx.deps.now());
  work.eta = best.date; work.flag = decision.flag; work.flagReason = decision.reason;
  if (!decision.buy) {
    const note = `Satın alınmadı (siyah bayrak): ${decision.reason} Teslimat: ${best.promiseText || best.text}`;
    ctx.stage = 'skipped';
    await prisma.job.update({ where: { id: ctx.job.id }, data: { status: 'done', stage: 'skipped', note } });
    await setOrder(ctx.orderId, { status: 'skipped', stage: 'skipped', stageNote: note, flag: 'Black', flagReason: decision.reason, warehouseEta: new Date(best.date) });
    await ctx.log(note, 'warning');
    await notifyStore(ctx.storeId, `${await ukId(ctx.orderId)} atlandı: ${note}`);
    return true;
  }
  const choose = (opts: ShipOpt[]) => chooseDelivery(withSlotInfo(opts), ctx.deps.now(), settings.weekend, settings.warehouseHours);
  // Click radio and, when the row has window tiles, the tile; re-evaluate the choice each time.
  for (let i = 0; i < 4; i++) {
    const current = await agent.evaluate<ShipState>('amazon', AZ.amazonShippingOptions);
    const candidate = choose(current.options);
    if (candidate.key !== best.key) throw new Error('Teslimat seçenekleri değişti; yeniden değerlendirme gerekiyor.');
    if (candidate.selected) break;
    await ctx.pace();
    const r = await agent.evaluate<{ clicked: string }>('amazon', AZ.amazonSelectShipping, { key: best.key, slotValue: best.slotValue ?? null });
    if (r.clicked === 'none') break;
    await sleep(ctx.deps.pollMs * 2);
  }
  options = await read('Ücretsiz teslimat seçimi');
  const selected = options.filter(o => o.selected);
  if (selected.length !== 1 || selected[0]!.key !== best.key || choose(options).key !== best.key) throw new Error('Seçili gönderim, deponun açık olduğu en erken ücretsiz seçenek değil.');
  await ctx.go('shipping-selected', `${best.text} · Bayrak: ${decision.flag} (${decision.reason})`);
  await setOrder(ctx.orderId, { warehouseEta: new Date(best.date), flagReason: decision.reason });
  await sleep(1500);
  return false;
}

type Review = { ready: boolean; asins: string[]; quantityCount: number; quantity: number; totals: number[]; placeOrderEnabled: boolean };

async function purchaseFlow(ctx: Ctx, work: Work): Promise<boolean> {
  const { agent, settings } = ctx;
  const verify = (r: Review): number => {
    if (r.asins.length !== 1 || r.asins[0] !== work.asin) throw new Error('Son kontrolde sipariş ürünü doğrulanamadı.');
    if (r.quantityCount !== 1 || r.quantity !== work.quantity) throw new Error('Son kontrolde ürün adedi doğrulanamadı.');
    if (r.totals.length !== 1) throw new Error(r.totals.length ? 'Görünen sipariş toplamları birbiriyle uyuşmuyor.' : 'Sipariş toplamı kesin okunamadı.');
    const total = r.totals[0]!;
    if (!Number.isFinite(total) || total <= 0) throw new Error('Sipariş toplamı okunamadı.');
    return total;
  };
  const total = await ctx.stable('amazon', AZ.amazonReview, {}, (v) => { const r = v as Review; if (!r.ready) return null; const t = verify(r); return r.placeOrderEnabled ? t : null; }, 'Son sipariş kontrolü ve toplam');
  // Delivery must still be acceptable.
  const ship = await agent.evaluate<ShipState>('amazon', AZ.amazonShippingOptions);
  const best = chooseDelivery(withSlotInfo(ship.options), ctx.deps.now(), settings.weekend, settings.warehouseHours);
  if (!flagDecision(work.deliverBy, best.date, settings, ctx.deps.now()).buy) throw new Error(`Teslimat artık son teslim tarihine yetişmiyor: ${best.promiseText || best.text}`);
  work.totalUSD = total;
  if (settings.dryRun) {
    const note = `Test tamamlandı: adres ve ücretsiz teslimat seçildi. Toplam USD ${total}. Place your order tıklanmadı.`;
    ctx.stage = 'dry-run';
    await prisma.job.update({ where: { id: ctx.job.id }, data: { status: 'done', stage: 'dry-run', note } });
    await setOrder(ctx.orderId, { status: 'needs_attention', stage: 'dry-run', stageNote: note, productCostUSD: total });
    await ctx.log(note, 'success');
    return false;
  }
  await ctx.pace();
  const again = verify(await agent.evaluate<Review>('amazon', AZ.amazonReview));
  if (again !== total) throw new Error('Sipariş toplamı son kontrolden sonra değişti.');
  // Commit the irreversible boundary before clicking. Never retry automatically.
  await ctx.go('purchase-submitted', `Satın alma gönderiliyor. Toplam USD ${total}`);
  await agent.evaluate('amazon', AZ.amazonClick, { which: 'placeOrder' });
  type Conf = { placed: boolean; orderId: string | null; successPage: boolean; url: string };
  let conf: Conf | null = null;
  try {
    conf = await ctx.stable('amazon', AZ.amazonConfirmation, {}, (v) => { const c = v as Conf; return c.placed || c.orderId || c.successPage ? c : null; }, 'Amazon sipariş onayı');
  } catch {
    await ctx.go('verifying', 'Onay sayfası tanınmadı; sipariş Your Orders üzerinden doğrulanıyor.');
    await agent.navigate('amazon', ORDER_HISTORY);
    let found: string | null = null;
    for (let attempt = 0; attempt < 3 && !found; attempt++) {
      if (attempt) { await sleep(8_000); await agent.navigate('amazon', ORDER_HISTORY); }
      try { found = await ctx.until('amazon', AZ.amazonOrderHistory, { csNumber: work.csNumber, warehouseName: settings.warehouse.name }, (v) => (v as { found: string | null }).found, 'Your Orders kaydı', 20_000); } catch { /* retry */ }
    }
    if (!found) throw new Error('Satın alma sonucu belirsiz: sipariş Your Orders sayfasında bulunamadı. Tekrar satın alma yapılmadı; elle kontrol edin.');
    work.usOrderId = found;
    await ctx.log(`Amazon siparişi Your Orders üzerinden doğrulandı: ${found}`, 'success');
    return true;
  }
  work.usOrderId = conf.orderId;
  await ctx.log(`Amazon siparişi tamamlandı${conf.orderId ? `: ${conf.orderId}` : ''}. Comfyship: CS-${work.csNumber}`, 'success');
  return true;
}

async function flagFlow(ctx: Ctx, work: Work, srUrl: string): Promise<void> {
  const { agent, settings } = ctx;
  await ctx.go('flagging', `SellerRunning'de ${settings.flagAfterPurchase} bayrağı işaretleniyor.`);
  try {
    await agent.navigate('source', srUrl);
    await ctx.until('source', SR.srFlagValue, {}, (v) => v !== null ? true : null, 'Bayrak seçimi', 30_000);
    await ctx.pace();
    const r = await agent.evaluate<{ ok: boolean; saved?: boolean; reason?: string }>('source', SR.srSetFlag, { flag: settings.flagAfterPurchase });
    if (!r.ok) throw new Error(r.reason || 'Bayrak ayarlanamadı.');
    await ctx.stable('source', SR.srFlagValue, {}, (v) => v === settings.flagAfterPurchase ? true : null, 'Bayrak değeri', 20_000);
    await ctx.log(r.saved ? `Bayrak ${settings.flagAfterPurchase} olarak kaydedildi.` : `Bayrak seçildi ama Kaydet düğmesi bulunamadı; SellerRunning'de elle kaydedin.`, r.saved ? 'success' : 'warning');
    work.flag = work.flag ?? null;
  } catch (e) {
    // The purchase is done; a flagging problem must not look like a failed purchase.
    await ctx.log(`Bayrak işaretlenemedi: ${(e as Error).message} Elle işaretleyin.`, 'warning');
  }
}

async function finish(ctx: Ctx, work: Work): Promise<void> {
  const fx = await ctx.deps.fx();
  const saleUSD = work.saleGBP !== null ? round2(work.saleGBP * fx) : null;
  const feesUSD = work.feesGBP !== null ? round2(work.feesGBP * fx) : null;
  const costs = { saleUSD, productCostUSD: work.totalUSD, warehouseShippingUSD: work.warehouseShippingUSD, feesUSD };
  const profitUSD = computeProfit(costs);
  ctx.stage = 'complete';
  await prisma.job.update({ where: { id: ctx.job.id }, data: { status: 'done', stage: 'complete', note: 'Tamamlandı', lockedByAgentId: null } });
  await setOrder(ctx.orderId, {
    status: 'purchased', stage: 'complete', stageNote: 'Satın alındı.', usOrderId: work.usOrderId,
    flag: ctx.settings.flagAfterPurchase, saleGBP: work.saleGBP, saleUSD, productCostUSD: work.totalUSD, warehouseShippingUSD: work.warehouseShippingUSD, feesUSD, profitUSD, fxRateGBPUSD: fx,
    srShippingUSD: Number.isFinite(work.srShippingGBP) ? round2(work.srShippingGBP * ctx.settings.gbpToUsdShippingFactor) : null,
  });
  await ctx.log(`Tamamlandı. Maliyet $${work.totalUSD ?? '?'} · Depo kargo $${work.warehouseShippingUSD ?? '?'} · Kâr ${profitUSD === null ? 'hesaplanamadı' : '$' + profitUSD}`, 'success');
  await notifyStore(ctx.storeId, `Satın alındı: ${await ukId(ctx.orderId)} → Amazon ${work.usOrderId ?? '?'} · CS-${work.csNumber}`);
}

async function fail(ctx: Ctx, e: Error): Promise<void> {
  const from = ctx.stage;
  if (e instanceof StoppedError) {
    await prisma.job.update({ where: { id: ctx.job.id }, data: { status: 'stopped', note: e.message, lockedByAgentId: null } });
    await setOrder(ctx.orderId, { status: 'needs_attention', stageNote: `Durduruldu (${from}).` });
    await ctx.log(`Durduruldu. Adım: ${from}`, 'warning');
    return;
  }
  const unknown = UNKNOWN_AFTER.has(from);
  const note = unknown ? `Sonuç belirsiz (${from}): ${e.message} Otomatik tekrar yok; Amazon/Comfyship kayıtlarını elle kontrol edin.` : e.message;
  logger.warn({ orderId: ctx.orderId, stage: from, err: e.message }, 'purchase blocked');
  await prisma.job.update({ where: { id: ctx.job.id }, data: { status: 'failed', stage: 'blocked', note: note.slice(0, 500), lockedByAgentId: null } });
  await setOrder(ctx.orderId, { status: 'needs_attention', stage: 'blocked', stageNote: note.slice(0, 500) });
  await ctx.log(note, 'error');
  await notifyStore(ctx.storeId, `${await ukId(ctx.orderId)} — ${note}\nAdım: ${from}\nMod: ${ctx.settings.dryRun ? 'Test' : 'Canlı'}`);
}

async function ukId(orderId: string): Promise<string> {
  return (await prisma.order.findUnique({ where: { id: orderId }, select: { ukOrderId: true } }))?.ukOrderId ?? orderId;
}
