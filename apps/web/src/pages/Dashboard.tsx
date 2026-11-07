import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Shell, iso } from '@/components/Shell';
import { RevenueChart } from '@/components/Chart';
import { RouteLine, Segmented, StatusPill } from '@/components/ui';
import { fmtInt, fmtUSD, fmtUSD0, relTime, statusLabel } from '@/lib/format';
import type { OrderStatus } from '@dropallnight/shared';

const funnel: OrderStatus[] = ['awaiting_sr', 'queued', 'purchasing', 'purchased', 'at_warehouse', 'shipped', 'delivered'];

export function Dashboard() {
  const { storeId = '' } = useParams();
  const [range, setRange] = useState<'7' | '30' | '90'>('30');
  const days = Number(range);
  const summary = useQuery({ queryKey: ['summary', storeId, range], queryFn: () => api.summary(storeId, iso(-days + 1), iso(0)) });
  const prev = useQuery({ queryKey: ['summary', storeId, range, 'prev'], queryFn: () => api.summary(storeId, iso(-2 * days + 1), iso(-days)) });
  const active = useQuery({ queryKey: ['orders', storeId, 'active'], queryFn: () => api.orders(storeId, { status: 'active', pageSize: 8 }) });
  const attention = useQuery({ queryKey: ['orders', storeId, 'attention'], queryFn: () => api.orders(storeId, { status: 'attention', pageSize: 6 }) });
  const s = summary.data, p = prev.data;
  const delta = (cur?: number, old?: number) => {
    if (cur === undefined || old === undefined || !old) return null;
    const pct = Math.round(((cur - old) / old) * 100);
    return <span className={`delta ${pct >= 0 ? 'up' : 'down'}`}>{pct >= 0 ? '+' : ''}{pct}% önceki {days} güne göre</span>;
  };
  const total = Object.values(s?.statusCounts ?? {}).reduce((a, b) => a + (b ?? 0), 0) || 1;
  const title = new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <Shell title="Özet" actions={<Segmented value={range} onChange={setRange} options={[{ value: '7', label: '7 gün' }, { value: '30', label: '30 gün' }, { value: '90', label: '90 gün' }]} />}>
      <div className="page-head"><div><h1>{title}</h1><p>Son {days} günde gelen siparişler, ciro ve kâr</p></div></div>
      <div className="grid stats">
        <div className="card stat"><span className="label">Ciro</span><span className="value">{fmtUSD0(s?.revenueUSD)}</span>{delta(s?.revenueUSD, p?.revenueUSD)}</div>
        <div className="card stat key"><span className="label">Kâr</span><span className="value">{fmtUSD0(s?.profitUSD)}</span>{delta(s?.profitUSD, p?.profitUSD)}</div>
        <div className="card stat"><span className="label">Sipariş</span><span className="value">{fmtInt(s?.orderCount)}</span>{delta(s?.orderCount, p?.orderCount)}</div>
        <div className="card stat"><span className="label">Mağazadaki ürün</span><span className="value">{fmtInt(s?.productCount)}</span><span className="delta">SellerRunning listesi</span></div>
      </div>
      <div className="grid two">
        <div className="card">
          <div className="card-head"><h2>Günlük ciro ve kâr</h2><div className="legend"><span><i style={{ background: 'var(--series-1)' }} />Ciro</span><span><i style={{ background: 'var(--series-profit)' }} />Kâr</span></div></div>
          <div className="card-body">{s ? <RevenueChart data={s.daily} /> : <div className="chart" />}</div>
        </div>
        <div className="card">
          <div className="card-head"><h2>Siparişler nerede</h2><span className="muted" style={{ fontSize: 12 }}>tüm zamanlar</span></div>
          <div className="list">
            {funnel.map(st => {
              const n = s?.statusCounts[st] ?? 0;
              return (
                <div key={st} className="list-row" style={{ minHeight: 44, padding: '8px 20px' }}>
                  <div className="grow"><div className="title">{statusLabel[st]}</div><div className="bar" style={{ marginTop: 6 }}><i style={{ width: `${Math.max(2, (n / total) * 100)}%`, background: st === 'purchasing' ? 'var(--series-profit)' : 'var(--series-1)' }} /></div></div>
                  <span className="mono sec" style={{ width: 32, textAlign: 'right' }}>{n}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="grid two">
        <div className="card">
          <div className="card-head"><h2>Hareket halinde</h2><Link to={`/s/${storeId}/orders`} className="btn ghost sm">Tümü</Link></div>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Sipariş</th><th>Rota</th><th>Durum</th><th className="right">Kâr</th><th className="right">Güncellendi</th></tr></thead>
            <tbody>
              {(active.data?.items ?? []).map(o => (
                <tr key={o.id} onClick={() => (location.href = `/s/${storeId}/orders/${o.id}`)}>
                  <td><div className="cell-main"><span className="mono">{o.ukOrderId}</span><span>{o.title}</span></div></td>
                  <td><RouteLine status={o.status} /></td>
                  <td><StatusPill status={o.status} note={o.stageNote} /></td>
                  <td className="right mono">{fmtUSD(o.costs.profitUSD)}</td>
                  <td className="right muted">{relTime(o.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
        <div className="card">
          <div className="card-head"><h2>Kontrol gerekiyor</h2><span className="pill bad">{attention.data?.total ?? 0}</span></div>
          <div className="list">
            {(attention.data?.items ?? []).map(o => (
              <Link key={o.id} to={`/s/${storeId}/orders/${o.id}`} className="list-row">
                <div className="grow"><div className="title">{o.stageNote ?? statusLabel[o.status]}</div><div className="sub mono">{o.ukOrderId}</div></div>
                <StatusPill status={o.status} />
              </Link>
            ))}
            {attention.data && attention.data.total === 0 && <div className="empty">Her şey yolunda</div>}
          </div>
        </div>
      </div>
    </Shell>
  );
}
