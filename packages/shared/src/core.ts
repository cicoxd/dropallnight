/**
 * Pure decision logic, ported from caparbot 4.7.1 `bot/core.js`.
 * No DOM, no network. The server runs this; the agent never sees it.
 */
import type { StoreSettings } from './settings.js';

export const normalize = (value: unknown): string =>
  String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');

export const SR_HOSTS = ['sellerrunning.threecolts.com', 'app.sellerrunning.com'];

export function isSellerRunningUrl(url: string): boolean {
  try { const u = new URL(url); return u.protocol === 'https:' && SR_HOSTS.includes(u.hostname); } catch { return false; }
}

export function asinFromAmazonUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.hostname !== 'www.amazon.com') return null;
    return u.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/)?.[1] ?? null;
  } catch { return null; }
}

export const UK_ORDER_ID = /\b\d{3}-\d{7}-\d{7}\b/;

export function cartUrl(asin: string, quantity: number): string {
  if (!/^[A-Z0-9]{10}$/.test(asin || '') || !Number.isSafeInteger(quantity) || quantity < 1) throw new Error('ASIN veya adet geçersiz.');
  const url = new URL('https://www.amazon.com/gp/aws/cart/add.html');
  url.searchParams.set('AssociateTag', 'associate');
  url.searchParams.set('ASIN.1', asin);
  url.searchParams.set('Quantity.1', String(quantity));
  return url.href;
}

export interface WarehouseAddress {
  country: 'US'; name: string; phone: string; line1: string; line2: string; city: string; state: string; zip: string;
}

/** The amazon.com delivery address for one shipment. The CS number is unique per shipment. */
export function warehouseAddress(settings: StoreSettings, csNumber: string): WarehouseAddress {
  if (!/^\d{5,12}$/.test(csNumber)) throw new Error('CS numarası 5–12 rakam olmalı.');
  const w = settings.warehouse;
  return {
    country: 'US',
    name: `${w.name} CS-${csNumber}`,
    phone: w.phone,
    line1: w.line1,
    line2: `${w.line2} #CS-${csNumber}`,
    city: w.city,
    state: w.state,
    zip: w.zip,
  };
}

const MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];

export interface DeliveryInfo { date: number; startHour: number | null; endHour: number | null }

/** Reads a promise like "Tomorrow, Oct 9, 10 AM - 3 PM" into a day and an hour window. */
export function deliveryInfo(text: string, now: Date = new Date()): DeliveryInfo {
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  text = String(text || '').replace(/\border within\b[^.—]*/gi, ' ');
  const h24 = (h: string, ap: string | undefined) => (+h % 12) + (/pm/i.test(ap || '') ? 12 : 0);
  const range = text.match(/\b(\d{1,2})(?::\d{2})?\s*(AM|PM)?\s*[-–]\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)\b/i);
  const hourMatch = text.match(/\b(\d{1,2})(?::\d{2})?\s*(AM|PM)\b/i);
  let startHour: number | null = null, endHour: number | null = null;
  if (range) {
    startHour = h24(range[1]!, range[2] || range[5]);
    endHour = h24(range[3]!, range[5]) + (+(range[4] || 0) > 0 ? 1 : 0);
    if (endHour <= startHour) endHour += 12;
    if (endHour <= startHour) endHour = 24;
  } else if (hourMatch) {
    startHour = h24(hourMatch[1]!, hourMatch[2]);
  }
  const pattern = /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?(?:,?\s+(20\d{2}))?\b/gi;
  const dates = [...text.matchAll(pattern)].map(m => {
    const month = MONTHS.findIndex(x => x.startsWith(m[1]!.toLowerCase()));
    let year = m[4] ? +m[4] : now.getFullYear();
    let d = new Date(year, month, +(m[3] || m[2]!));
    if (!m[4] && +d < +base) d = new Date(++year, month, +(m[3] || m[2]!));
    return d.getMonth() === month ? +d : NaN;
  });
  let date = NaN;
  if (dates.length) date = dates.every(Number.isFinite) ? Math.max(...dates) : NaN;
  else if (/\border\b/i.test(text)) date = NaN;
  else if (/\b(tomorrow|overnight)\b/i.test(text)) date = +new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1);
  else if (/\btoday\b/i.test(text)) date = +base;
  return { date, startHour, endHour };
}

/** Amazon delivery-window tiles carry a base64 JSON with the real start time. */
export function slotInfo(value: string): { id: string; date: number; startHour: number; endHour: number | null } | null {
  try {
    let s = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const j = JSON.parse(typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('utf8'));
    const start = +j.startTime, end = +j.endTime;
    if (!Number.isFinite(start) || !j.timezone) return null;
    const p = new Intl.DateTimeFormat('en-US', { timeZone: j.timezone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
    const parts = (t: number) => Object.fromEntries(p.formatToParts(new Date(t)).map(x => [x.type, x.value])) as Record<string, string>;
    const a = parts(start), b = Number.isFinite(end) ? parts(end) : null;
    let endHour: number | null = b ? (+b.hour! % 24) + (+b.minute! > 0 ? 1 : 0) : null;
    if (b && (b.day !== a.day || endHour! <= +a.hour! % 24)) endHour = 24;
    return { id: `${start}-${end}`, date: +new Date(+a.year!, +a.month! - 1, +a.day!), startHour: +a.hour! % 24, endHour };
  } catch { return null; }
}

export interface DeliveryOption {
  key: string;
  text: string;
  priceText?: string;
  promiseText?: string;
  date?: number;
  startHour?: number | null;
  endHour?: number | null;
  selected?: boolean;
  [extra: string]: unknown;
}

/**
 * Earliest FREE option on a day the warehouse receives parcels, inside its
 * opening hours. Sunday is never chosen (Saturday too when weekend === 'closed').
 */
export function chooseDelivery<T extends DeliveryOption>(
  options: T[],
  now: Date = new Date(),
  weekend: StoreSettings['weekend'] = 'sat-open',
  hours: { open: number; close: number } = { open: 9, close: 18 },
): T & DeliveryInfo {
  const free = options.filter(o => {
    const price = o.priceText === undefined ? o.text : o.priceText;
    return /\bFREE\b|\$0\.00\b/i.test(price) && !/\$\s*(?!0\.00\b)\d|trial|membership|subscribe/i.test(price);
  });
  if (!free.length) throw new Error('Ücretsiz gönderim seçeneği bulunamadı.');
  const dated = free.map(o => Number.isFinite(o.date)
    ? { ...o, date: o.date as number, startHour: o.startHour ?? null, endHour: o.endHour ?? null }
    : { ...o, ...deliveryInfo(o.promiseText === undefined ? o.text : o.promiseText, now) });
  if (dated.some(o => !Number.isFinite(o.date))) throw new Error('Ücretsiz teslimat tarihleri kesin olarak okunamadı.');
  const closed = weekend === 'both-open' ? [] : weekend === 'closed' ? [0, 6] : [0];
  const openDay = dated.filter(o => !closed.includes(new Date(o.date).getDay()));
  if (!openDay.length) throw new Error('Deponun açık olduğu günlerde ücretsiz teslimat seçeneği yok.');
  const inHours = (o: DeliveryInfo) => o.startHour === null || (o.startHour >= hours.open && (o.endHour === null ? o.startHour < hours.close - 1 : o.endHour <= hours.close));
  const usable = openDay.filter(inHours);
  if (!usable.length) throw new Error(`Depo saatleri (${hours.open}:00-${hours.close}:00) içinde ücretsiz teslimat seçeneği yok.`);
  return usable.sort((a, b) => a.date - b.date || (a.startHour === null ? 1 : 0) - (b.startHour === null ? 1 : 0) || (a.startHour || 0) - (b.startHour || 0))[0] as T & DeliveryInfo;
}

const DAY = 86_400_000;
export const dayNumber = (ms: number): number => { const d = new Date(ms); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY; };

export interface FlagDecision { buy: boolean; flag: 'Black' | 'Gray' | 'Red'; reason: string; daysToWarehouse: number }

/**
 * Black: arrival at the warehouse is too late for the UK deadline, do not buy.
 * Gray: buy, arrival is 4+ days away. Red: buy, arriving soon.
 *
 * `limit` honours the store's delivery-limit setting: either an absolute
 * maximum number of days from today, or N days before the UK deadline.
 */
export function flagDecision(deliverByUK: number, warehouseArrival: number, settings: StoreSettings, now: Date = new Date()): FlagDecision {
  if (!Number.isFinite(deliverByUK) || !Number.isFinite(warehouseArrival)) throw new Error('Teslim tarihleri okunamadı; bayrak kararı verilemedi.');
  const today = dayNumber(+now);
  const arrive = dayNumber(warehouseArrival);
  const wait = arrive - today;
  const lim = settings.deliveryLimit;
  const limit = lim.mode === 'max-days'
    ? today + lim.maxDays
    : dayNumber(deliverByUK) - Math.max(lim.daysBeforeDeadline, settings.warehouse.daysToCustomer);
  if (arrive > limit) return { buy: false, flag: 'Black', reason: `Depoya varış, son kabul edilebilir günden ${arrive - limit} gün geç.`, daysToWarehouse: wait };
  return { buy: true, flag: wait >= settings.warehouse.grayAfterDays ? 'Gray' : 'Red', reason: `Depoya varışa ${wait} gün var.`, daysToWarehouse: wait };
}

const TR_MONTHS = ['oca','şub','mar','nis','may','haz','tem','ağu','eyl','eki','kas','ara'];

/** SellerRunning summary line, e.g. "Teslim edin: Cum, Eki 09, 2026 to Sal, Eki 13, 2026" → latest day (ms). */
export function parseSrDeliverBy(text: string): number {
  const line = String(text || '').match(/(?:Teslim edin|Deliver by)\s*:?\s*([^\n]+)/i)?.[1];
  if (!line) return NaN;
  const found = [...line.matchAll(/([A-Za-zÇĞİÖŞÜçğıöşü]{3,9})\s+(\d{1,2}),\s*(20\d{2})/g)].map(m => {
    const name = m[1]!.toLocaleLowerCase('tr');
    let month = TR_MONTHS.indexOf(name.slice(0, 3));
    if (month < 0) month = MONTHS.findIndex(x => x.startsWith(m[1]!.toLowerCase()));
    return month < 0 ? NaN : +new Date(+m[3]!, month, +m[2]!);
  });
  return found.length && found.every(Number.isFinite) ? Math.max(...found) : NaN;
}

export interface CarrierOption { key: string; name: string; service: string; price: number; currency: string }

export function cheapestCarrier<T extends CarrierOption>(options: T[]): T {
  if (!options.length) throw new Error('Comfyship taşıyıcı fiyatı bulunamadı.');
  if (options.some(o => o.currency !== 'USD' || !Number.isFinite(o.price) || o.price < 0)) throw new Error('Taşıyıcı fiyatları aynı para biriminde kesin okunamadı.');
  return [...options].sort((a, b) => a.price - b.price)[0]!;
}

/** Declared value for the Comfyship form: original / divisor, never below 5.01. */
export function declaredValue(value: number, divisor = 4): string {
  const original = Number(value);
  if (!Number.isFinite(original) || original <= 0) throw new Error('Comfyship ürün bedeli geçersiz.');
  const cents = Math.round(original * 100);
  return Math.max(5.01, Math.round(cents / divisor) / 100).toFixed(2);
}

/** Comfyship vs SellerRunning shipping comparison. */
export function shippingComparison(srShippingGBP: number, comfyUSD: number, settings: StoreSettings) {
  const budgetUSD = Math.round(srShippingGBP * settings.gbpToUsdShippingFactor * 100) / 100;
  const diff = Math.round((comfyUSD - budgetUSD) * 100) / 100;
  return { budgetUSD, diff, needsApproval: diff > settings.maxShippingDiffUSD };
}

/** Stage transitions the server allows. Anything else is a bug or an attack. */
export const transitions: Record<string, string[]> = {
  detail: ['comfy-form', 'cart-opening', 'blocked'],
  'comfy-form': ['comfy-saving', 'blocked'],
  'comfy-saving': ['cart-opening', 'blocked'],
  'cart-opening': ['cart-adding', 'cart-checkout', 'buy-clicked', 'blocked'],
  'cart-adding': ['cart-checkout', 'buy-clicked', 'blocked'],
  'cart-checkout': ['buy-clicked', 'blocked'],
  'buy-clicked': ['address-opening', 'address-form-opening', 'address-saving', 'dry-run', 'blocked'],
  'address-opening': ['address-form-opening', 'address-saving', 'dry-run', 'blocked'],
  'address-form-opening': ['address-saving', 'dry-run', 'blocked'],
  'address-saving': ['shipping-selected', 'skipped', 'blocked'],
  'shipping-selected': ['purchase-submitted', 'dry-run', 'skipped', 'blocked'],
  'purchase-submitted': ['verifying', 'flagging', 'blocked'],
  verifying: ['flagging', 'blocked'],
  flagging: ['complete', 'blocked'],
};

export function canTransition(from: string, to: string): boolean {
  return (transitions[from] ?? []).includes(to);
}

/* ------------------------------------------------------------------ */
/* Mail subject parsers                                                */
/* ------------------------------------------------------------------ */

export type MailSignal =
  | { type: 'sold'; ukOrderId: string | null }
  | { type: 'sr-new-order'; ukOrderId: string }
  | { type: 'return-authorised'; ukOrderId: string }
  | { type: 'sr-return-case'; caseNumber: string }
  | { type: 'customer-message'; ukOrderId: string | null }
  | { type: 'ignore' };

/**
 * Classifies a mail by subject (and a bit of body when the subject is not
 * enough). The seller mailbox sees Amazon UK mail; the SellerRunning mailbox
 * sees SellerRunning's own notifications.
 */
export function classifyMail(subject: string, body = '', from = ''): MailSignal {
  const s = String(subject || '').trim();
  const text = `${s}\n${body}`;
  const id = text.match(UK_ORDER_ID)?.[0] ?? null;
  if (/^sold,?\s*dispatch now/i.test(s)) return { type: 'sold', ukOrderId: id };
  if (/yeni bir sipari[şs]iniz var/i.test(s) && id) return { type: 'sr-new-order', ukOrderId: id };
  if (/return authori[sz]ation notification for order/i.test(s) && id) return { type: 'return-authorised', ukOrderId: id };
  const rc = s.match(/RETURN\s*-\s*#?(\d{4,})/i);
  if (rc && /takip|case/i.test(s)) return { type: 'sr-return-case', caseNumber: rc[1]! };
  if (/amazon/i.test(from) && (/message from|buyer message|customer (?:service|message)|inquiry from|new message/i.test(s) || /customer service team/i.test(body))) return { type: 'customer-message', ukOrderId: id };
  return { type: 'ignore' };
}

/** Money helpers used on both sides of the API. */
export const round2 = (n: number): number => Math.round(n * 100) / 100;

export function computeProfit(c: { saleUSD: number | null; productCostUSD: number | null; warehouseShippingUSD: number | null; feesUSD: number | null }): number | null {
  if ([c.saleUSD, c.productCostUSD, c.warehouseShippingUSD].some(v => v === null || !Number.isFinite(v as number))) return null;
  return round2((c.saleUSD as number) - (c.productCostUSD as number) - (c.warehouseShippingUSD as number) - (c.feesUSD ?? 0));
}
