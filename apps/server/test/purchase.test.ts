import { describe, it, expect, afterAll } from 'vitest';
import { prisma } from '../src/db.js';
import { runPurchase } from '../src/flows/purchase.js';
import type { AgentSession } from '../src/ws/agentHub.js';
import { makeUserAndStore } from './helpers.js';
import { newId } from '../src/crypto.js';
import { patchJobPayload } from '../src/jobs/jobs.js';
import * as SR from '../src/flows/scripts/sellerRunning.js';
import * as CF from '../src/flows/scripts/comfy.js';
import * as AZ from '../src/flows/scripts/amazon.js';
import type { StoreSettings } from '@dropallnight/shared';

afterAll(async () => { await prisma.$disconnect(); });

const NOW = new Date(2026, 9, 5, 10); // Mon 5 Oct 2026
const ASIN = 'B00W47YQWA';
const UK = '026-7413028-3877132';

/**
 * A fake remote browser with just enough state to walk the flow. It
 * routes by script identity, so a renamed script fails loudly here.
 */
function fakeAgent(opts: { deliverBy: string; freeOption: string; dryRun?: boolean; withComfy?: boolean; carrierPrice?: number; orderId?: string }) {
  const comfy = { ready: true, previousShipment: '', orderId: '', prices: [] as { id: string; value: string; min: string }[], sellerName: '', senderTab: true, receiverTab: true, autoSave: true, saveEnabled: false, carriers: [] as unknown[], saved: false };
  const amazon = { stage: 'cart' as 'cart' | 'checkout', addressOpen: false, addressSaved: false, shipSelected: false, placed: false, flag: '' };
  const clicks: string[] = [];
  const agent: AgentSession = {
    agentId: 'fake', storeId: 'x', role: 'buyer',
    status() {},
    async openTab() {}, async closeTab() {}, async navigate(_t, url) { if (url.includes('order-history')) amazon.stage = 'checkout'; },
    async click(_t, selector) {
      clicks.push(selector);
      if (selector === '#GetOrderInfoBtn') comfy.prices = [{ id: 'TransactionPrice_1', value: '40.00', min: '0.01' }];
      if (selector === '#GetPriceListBtn') comfy.carriers = [{ key: '1:2', name: 'Asendia', service: 'ePacket', price: opts.carrierPrice ?? 12, currency: 'USD' }, { key: '1:3', name: 'DHL', service: 'Express', price: 40, currency: 'USD' }];
      if (selector === '#SaveAfterCarrierSelection') comfy.autoSave = !comfy.autoSave;
      if (selector === '#SaveBtn') comfy.saved = true;
    },
    async fill(_t, selector, value) {
      if (selector === '#SearchOrderID') comfy.orderId = value;
      if (selector === '#SellerName') comfy.sellerName = value;
      const p = comfy.prices.find(x => '#' + x.id === selector); if (p) p.value = value;
    },
    async select() {}, async wait() {}, async screenshot() { return ''; }, async url() { return 'https://www.amazon.com/checkout/p'; },
    async evaluate(_t, script, args) {
      const a = (args ?? {}) as Record<string, unknown>;
      if (script === SR.srInspect) return { valid: true, asin: ASIN, quantity: 1, deliverByText: 'Teslim edin: ' + opts.deliverBy, flag: '', shippingCostGBP: 10, salePriceGBP: 54.99, feesGBP: 8.4, title: 'Stanley Bottle' };
      if (script === SR.srFlagValue) return amazon.flag || '';
      if (script === SR.srSetFlag) { amazon.flag = String(a.flag); return { ok: true, saved: true }; }
      if (script === CF.comfyFormState) return { ...comfy, saveEnabled: comfy.carriers.length === 0 && comfy.prices.length > 0 && comfy.sellerName !== '' };
      if (script === CF.comfyCarriers) return comfy.carriers;
      if (script === CF.comfyClickCarrier) { comfy.carriers = []; return true; }
      if (script === CF.comfyReceipt) return comfy.saved ? { csNumber: '379726', receiptUrl: 'https://comfy.comfyship.com/Cargo/ShipmentReceiptPdf/1814997' } : null;
      if (script === AZ.amazonPageState) return { url: amazon.stage === 'cart' ? 'https://www.amazon.com/gp/aws/cart/add.html?ASIN.1=' + ASIN + '&Quantity.1=1' : 'https://www.amazon.com/checkout/p', ready: true, blocked: false, checkout: amazon.stage === 'checkout', interstitial: false, hasContinue: false, hasProceed: amazon.stage === 'cart', hasAdd: false, cartAsins: [ASIN], coupons: [], addressFormOpen: amazon.addressOpen, hasChangeAddress: false, hasAddAddress: !amazon.addressOpen };
      if (script === AZ.amazonClick) {
        clicks.push('amazon:' + a.which);
        if (a.which === 'proceed') amazon.stage = 'checkout';
        if (a.which === 'addAddress') amazon.addressOpen = true;
        if (a.which === 'useAddress') { amazon.addressOpen = false; amazon.addressSaved = true; }
        if (a.which === 'placeOrder') amazon.placed = true;
        return true;
      }
      if (script === AZ.amazonFillAddress) return { ok: true, steps: [] };
      if (script === AZ.amazonAddressReady) return { ok: true };
      if (script === AZ.amazonShippingOptions) return { ready: true, addressFormOpen: amazon.addressOpen, options: amazon.addressSaved ? [{ key: 'g\nfree', text: opts.freeOption + ' — FREE', priceText: 'FREE', promiseText: opts.freeOption, selected: amazon.shipSelected, group: 'g', inputChecked: amazon.shipSelected }, { key: 'g\npaid', text: 'Tomorrow — $9.99', priceText: '$9.99', promiseText: 'Tomorrow', selected: false, group: 'g', inputChecked: false }] : [] };
      if (script === AZ.amazonSelectShipping) { amazon.shipSelected = true; return { clicked: 'radio' }; }
      if (script === AZ.amazonReview) return { ready: true, asins: [ASIN], quantityCount: 1, quantity: 1, totals: [23.45], placeOrderEnabled: true };
      if (script === AZ.amazonConfirmation) return { placed: amazon.placed, orderId: amazon.placed ? (opts.orderId ?? '113-1234567-7654321') : null, successPage: amazon.placed, url: 'https://www.amazon.com/gp/buy/thankyou' };
      if (script === AZ.amazonOrderHistory) return { found: null };
      throw new Error('unexpected script');
    },
  };
  return { agent, clicks, comfy, amazon };
}

async function setup(settings: Partial<StoreSettings>, withCs: boolean) {
  const { store } = await makeUserAndStore({ settings });
  const order = await prisma.order.create({ data: { id: newId(), storeId: store.id, ukOrderId: UK, status: 'queued', soldMailAt: NOW, srMailAt: NOW, csNumber: withCs ? '379726' : null, carrier: withCs ? 'Asendia / ePacket' : null, warehouseShippingUSD: withCs ? 12 : null } });
  const job = await prisma.job.create({ data: { id: newId(), storeId: store.id, orderId: order.id, kind: 'purchase', role: 'buyer', status: 'running' } });
  return { store, order, job };
}

const deps = { pollMs: 2, approvalPollMs: 10, approvalTimeoutMs: 5_000, now: () => NOW, fx: async () => 1.3 };

describe('purchase flow', () => {
  it('skips the order with a Black flag when the warehouse arrival is too late', async () => {
    const { order, job } = await setup({ dryRun: true }, true);
    const f = fakeAgent({ deliverBy: 'Cum, Eki 09, 2026 to Sal, Eki 12, 2026', freeOption: 'Thursday, Oct 15' });
    await runPurchase(job, f.agent, deps);
    const o = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(o.status).toBe('skipped');
    expect(o.flag).toBe('Black');
    expect(o.stage).toBe('skipped');
    expect(f.clicks).not.toContain('amazon:placeOrder');
    expect((await prisma.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe('done');
    const events = await prisma.orderEvent.findMany({ where: { orderId: order.id } });
    expect(events.some(e => /siyah bayrak/i.test(e.text))).toBe(true);
  });

  it('stops right before Place your order in dry-run', async () => {
    const { order, job } = await setup({ dryRun: true }, true);
    const f = fakeAgent({ deliverBy: 'Cum, Eki 23, 2026 to Sal, Eki 27, 2026', freeOption: 'Thursday, Oct 8' });
    await runPurchase(job, f.agent, deps);
    const o = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(o.stage).toBe('dry-run');
    expect(o.status).toBe('needs_attention');
    expect(o.productCostUSD).toBe(23.45);
    expect(f.clicks).toContain('amazon:useAddress');
    expect(f.clicks).not.toContain('amazon:placeOrder');
    expect(f.amazon.placed).toBe(false);
  });

  it('waits for shipping approval when Comfyship is too expensive, then completes live', async () => {
    const { order, job } = await setup({ dryRun: false, maxShippingDiffUSD: 5 }, false);
    // SR £10 × 1.35 = $13.50 budget; carrier $30 → +$16.50 → approval needed.
    const f = fakeAgent({ deliverBy: 'Cum, Eki 23, 2026 to Sal, Eki 27, 2026', freeOption: 'Thursday, Oct 8', carrierPrice: 30 });
    const run = runPurchase(job, f.agent, deps);
    // Wait until the job is parked.
    let waiting = false;
    for (let i = 0; i < 200 && !waiting; i++) { await new Promise(r => setTimeout(r, 20)); waiting = (await prisma.job.findUniqueOrThrow({ where: { id: job.id } })).status === 'waiting'; }
    expect(waiting).toBe(true);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('needs_attention');
    expect(f.clicks).not.toContain('#SaveBtn');
    await patchJobPayload(job.id, { shippingApproved: true });
    await run;
    const o = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(o.status).toBe('purchased');
    expect(o.csNumber).toBe('379726');
    expect(o.usOrderId).toBe('113-1234567-7654321');
    expect(o.flag).toBe('Red');
    expect(f.amazon.flag).toBe('Red');
    expect(o.warehouseShippingUSD).toBe(30);
    expect(o.productCostUSD).toBe(23.45);
    expect(o.saleUSD).toBeCloseTo(54.99 * 1.3, 2);
    expect(o.profitUSD).toBeCloseTo(54.99 * 1.3 - 23.45 - 30 - 8.4 * 1.3, 2);
    // Comfyship Save and Place your order were each clicked exactly once.
    expect(f.clicks.filter(c => c === '#SaveBtn')).toHaveLength(1);
    expect(f.clicks.filter(c => c === 'amazon:placeOrder')).toHaveLength(1);
    expect(f.comfy.sellerName).toBe('MERROW UK');
    expect(f.comfy.prices[0]!.value).toBe('10.00');
  });

  it('blocks and marks needs_attention when the source order is not valid', async () => {
    const { order, job } = await setup({ dryRun: true }, true);
    const f = fakeAgent({ deliverBy: 'Cum, Eki 23, 2026 to Sal, Eki 27, 2026', freeOption: 'Thursday, Oct 8' });
    f.agent.evaluate = async (_t, script) => { if (script === SR.srInspect) return { valid: false, retryable: false, reason: 'Siparişte Red bayrağı var.' }; throw new Error('x'); };
    await runPurchase(job, f.agent, deps);
    const o = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(o.status).toBe('needs_attention');
    expect(o.stage).toBe('blocked');
    expect(o.stageNote).toContain('Red bayrağı');
  });
});
