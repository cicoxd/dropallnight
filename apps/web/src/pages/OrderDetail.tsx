import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, AlertTriangle } from 'lucide-react';
import { api, type OrderAction } from '@/lib/api';
import { Shell } from '@/components/Shell';
import { Flag, RouteLine, StatusPill, toast } from '@/components/ui';
import { fmtDate, fmtGBP, fmtTime, fmtUSD, stageLabel } from '@/lib/format';

export function OrderDetail() {
  const { storeId = '', orderId = '' } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['order', storeId, orderId], queryFn: () => api.order(storeId, orderId), refetchInterval: (query) => (query.state.data?.order.status === 'purchasing' ? 4000 : false) });
  const act = useMutation({ mutationFn: (a: OrderAction) => api.orderAction(storeId, orderId, a), onSuccess: () => { qc.invalidateQueries({ queryKey: ['order', storeId, orderId] }); qc.invalidateQueries({ queryKey: ['orders', storeId] }); toast('Güncellendi'); } });
  const o = q.data?.order; const events = q.data?.events ?? [];
  if (!o) return <Shell title="Sipariş"><div className="muted">Yükleniyor</div></Shell>;
  const c = o.costs;
  const actions: { a: OrderAction; label: string; show: boolean; primary?: boolean; danger?: boolean }[] = [
    { a: 'approve-shipping', label: 'Kargo farkını onayla', show: o.status === 'needs_attention' && /kargo|shipping/i.test(o.stageNote ?? ''), primary: true },
    { a: 'retry', label: 'Yeniden dene', show: ['needs_attention', 'skipped', 'sr_timeout'].includes(o.status), primary: o.status !== 'needs_attention' },
    { a: 'stop', label: 'Durdur', show: o.status === 'purchasing', danger: true },
    { a: 'mark-shipped', label: 'Depodan çıktı', show: ['purchased', 'at_warehouse', 'not_delivered'].includes(o.status) },
    { a: 'mark-delivered', label: 'Teslim edildi', show: o.status === 'shipped' },
    { a: 'cancel', label: 'İptal et', show: !['delivered', 'cancelled', 'purchasing'].includes(o.status), danger: true },
  ];
  return (
    <Shell title={o.ukOrderId} actions={<>{actions.filter(x => x.show).map(x => <button key={x.a} className={`btn sm${x.primary ? ' primary' : ''}${x.danger ? ' danger' : ''}`} disabled={act.isPending} onClick={() => act.mutate(x.a)}>{x.label}</button>)}</>}>
      <Link to={`/s/${storeId}/orders`} className="btn ghost sm" style={{ alignSelf: 'flex-start', marginLeft: -10 }}><ArrowLeft /> Siparişler</Link>
      <div className="page-head">
        <div><h1>{o.title ?? o.asin}</h1><p>{o.asin} · Adet {o.quantity ?? '—'} · <StatusPill status={o.status} /></p></div>
        <Flag flag={o.flag} />
      </div>
      {o.status === 'needs_attention' && o.stageNote && <div className="inline-note warn"><AlertTriangle /><span>{o.stageNote}</span></div>}
      <div className="card pad">
        <RouteLine status={o.status} large />
        <div className="route-labels"><span>amazon.com {o.usOrderId ? `· ${o.usOrderId}` : ''}</span><span>Depo {o.csNumber ? `· CS-${o.csNumber}` : ''}{o.warehouseEta ? ` · varış ${fmtDate(o.warehouseEta)}` : ''}</span><span>amazon.co.uk müşterisi{o.deliverByUK ? ` · son ${fmtDate(o.deliverByUK)}` : ''}</span></div>
        {o.stage && !['complete'].includes(o.stage) && <p className="sec" style={{ marginTop: 12, fontSize: 13 }}>{o.status === 'purchasing' && <span className="spin" style={{ display: 'inline-block', marginRight: 8, verticalAlign: -1, color: 'var(--accent-ink)' }} />}{stageLabel[o.stage]}{o.stageNote ? ` — ${o.stageNote}` : ''}</p>}
      </div>
      <div className="grid two">
        <div className="card">
          <div className="card-head"><h2>Zaman çizelgesi</h2><span className="muted" style={{ fontSize: 12 }}>{events.length} kayıt</span></div>
          <div className="card-body timeline">
            {events.map(e => (
              <div key={e.id} className={`tl-row ${e.kind}`}>
                <time title={fmtDate(e.at, true)}>{fmtTime(e.at)}</time>
                <span className="tl-dot"><i /></span>
                <p>{e.text}</p>
              </div>
            ))}
            {events.length === 0 && <p className="muted">Henüz kayıt yok</p>}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <div className="card-head"><h2>Maliyet</h2></div>
            <div className="card-body">
              <dl className="kv">
                <dt>Satış (UK)</dt><dd className="mono">{fmtGBP(c.saleGBP)} <span className="muted">→ {fmtUSD(c.saleUSD)}{c.fxRateGBPUSD ? ` @ ${c.fxRateGBPUSD}` : ''}</span></dd>
                <dt>amazon.com ürün</dt><dd className="mono">{fmtUSD(c.productCostUSD)}</dd>
                <dt>Depo kargosu (SH)</dt><dd className="mono">{fmtUSD(c.warehouseShippingUSD)} <span className="muted">{c.srShippingUSD !== null ? `SR bütçesi ${fmtUSD(c.srShippingUSD)}` : ''}</span></dd>
                <dt>Amazon komisyonu</dt><dd className="mono">{fmtUSD(c.feesUSD)}</dd>
                <dt>Kâr</dt><dd className="mono" style={{ color: c.profitUSD !== null && c.profitUSD < 0 ? 'var(--bad)' : 'var(--accent-ink)', fontWeight: 500 }}>{fmtUSD(c.profitUSD)}</dd>
              </dl>
            </div>
          </div>
          <div className="card">
            <div className="card-head"><h2>Kargo</h2></div>
            <div className="card-body">
              <dl className="kv">
                <dt>Taşıyıcı</dt><dd>{o.carrier ?? '—'}</dd>
                <dt>Depoya ulaştı</dt><dd>{fmtDate(o.warehouseArrivedAt, true)}</dd>
                <dt>Depodan çıktı</dt><dd>{fmtDate(o.shippedAt, true)}</dd>
                <dt>Takip</dt><dd>{o.trackingNumber ? <a className="mono" href={o.trackingUrl ?? '#'} target="_blank" rel="noreferrer">{o.trackingNumber} <ExternalLink size={12} style={{ verticalAlign: -1 }} /></a> : '—'}</dd>
                <dt>Satıcı maili</dt><dd>{fmtDate(o.soldMailAt, true)}</dd>
                <dt>SellerRunning maili</dt><dd>{fmtDate(o.srMailAt, true)}</dd>
              </dl>
            </div>
          </div>
        </div>
      </div>
    </Shell>
  );
}
