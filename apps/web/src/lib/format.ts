import type { OrderStatus, PurchaseStage } from '@dropallnight/shared';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2, minimumFractionDigits: 2 });
const gbp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 2, minimumFractionDigits: 2 });
const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export const fmtUSD = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : usd.format(n));
export const fmtUSD0 = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : usd0.format(n));
export const fmtGBP = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : gbp.format(n));
export const fmtInt = (n: number | null | undefined) => (n === null || n === undefined ? '—' : new Intl.NumberFormat('en-US').format(n));

export function fmtDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '—';
  const date = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
  if (!withTime) return date;
  return `${date} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}
export function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}
export function relTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const diff = Date.now() - +new Date(iso);
  const m = Math.round(diff / 60000);
  if (m < 1) return 'şimdi';
  if (m < 60) return `${m} dk önce`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} sa önce`;
  const d = Math.round(h / 24);
  return `${d} gün önce`;
}
export function daysUntil(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const d = new Date(iso); d.setHours(0, 0, 0, 0);
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.round((+d - +t) / 86400000);
}

export const statusLabel: Record<OrderStatus, string> = {
  awaiting_sr: 'SellerRunning bekleniyor',
  sr_timeout: 'Zaman aşımı',
  queued: 'Sırada',
  purchasing: 'Satın alınıyor',
  needs_attention: 'Kontrol gerekiyor',
  skipped: 'Atlandı',
  purchased: 'Satın alındı',
  at_warehouse: 'Depoda',
  not_delivered: 'Depoya ulaşmadı',
  shipped: 'Yolda',
  delivered: 'Teslim edildi',
  cancelled: 'İptal',
};

export const statusTone: Record<OrderStatus, 'good' | 'warn' | 'bad' | 'info' | 'accent' | ''> = {
  awaiting_sr: '', sr_timeout: 'warn', queued: 'info', purchasing: 'accent', needs_attention: 'bad', skipped: 'warn',
  purchased: 'good', at_warehouse: 'info', not_delivered: 'bad', shipped: 'info', delivered: 'good', cancelled: '',
};

export const stageLabel: Record<PurchaseStage, string> = {
  detail: 'Sipariş okunuyor', 'comfy-form': 'Depo kaydı hazırlanıyor', 'comfy-saving': 'CS kodu bekleniyor',
  'cart-opening': 'Sepet açılıyor', 'cart-adding': 'Sepete ekleniyor', 'cart-checkout': 'Ödeme sayfası',
  'buy-clicked': 'Adres hazırlanıyor', 'address-opening': 'Adres açılıyor', 'address-form-opening': 'Adres dolduruluyor',
  'address-saving': 'Teslimat seçiliyor', 'shipping-selected': 'Son kontrol', 'purchase-submitted': 'Sipariş onayı bekleniyor',
  verifying: 'Sipariş doğrulanıyor', flagging: 'Bayrak işaretleniyor', complete: 'Tamamlandı', 'dry-run': 'Test tamamlandı',
  skipped: 'Atlandı', blocked: 'Kontrol gerekiyor', stopped: 'Durduruldu',
};

/** Where the parcel is on the route amazon.com → warehouse → UK customer. */
export function routeStep(status: OrderStatus): { step: 0 | 1 | 2 | 3; moving: boolean; bad: boolean } {
  switch (status) {
    case 'awaiting_sr': case 'sr_timeout': case 'queued': return { step: 0, moving: false, bad: status === 'sr_timeout' };
    case 'purchasing': return { step: 0, moving: true, bad: false };
    case 'needs_attention': case 'skipped': case 'cancelled': return { step: 0, moving: false, bad: status === 'needs_attention' };
    case 'purchased': return { step: 1, moving: true, bad: false };
    case 'not_delivered': return { step: 1, moving: false, bad: true };
    case 'at_warehouse': return { step: 2, moving: false, bad: false };
    case 'shipped': return { step: 2, moving: true, bad: false };
    case 'delivered': return { step: 3, moving: false, bad: false };
  }
}

export function storeColor(seed: number): string {
  const hues = [36, 22, 160, 205, 265, 330, 90, 10];
  const h = hues[Math.abs(seed) % hues.length]!;
  return `hsl(${h} 48% 52%)`;
}
export function storeColorDark(seed: number): string {
  const hues = [36, 22, 160, 205, 265, 330, 90, 10];
  const h = hues[Math.abs(seed) % hues.length]!;
  return `hsl(${h} 46% 38%)`;
}
