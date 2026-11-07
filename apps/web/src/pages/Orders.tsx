import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { Shell } from '@/components/Shell';
import { Empty, Flag, RouteLine, StatusPill, toast } from '@/components/ui';
import { daysUntil, fmtDate, fmtUSD, statusLabel } from '@/lib/format';
import type { OrderStatus } from '@dropallnight/shared';

const filters: { value: string; label: string }[] = [
  { value: '', label: 'Tümü' }, { value: 'active', label: 'Hareket halinde' }, { value: 'attention', label: 'Kontrol gerekiyor' },
  { value: 'purchasing', label: 'Satın alınıyor' }, { value: 'purchased', label: 'Satın alındı' }, { value: 'shipped', label: 'Yolda' }, { value: 'delivered', label: 'Teslim edildi' }, { value: 'skipped', label: 'Atlandı' },
];

export function Orders() {
  const { storeId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const status = params.get('status') ?? '';
  const q = params.get('q') ?? '';
  const page = Number(params.get('page') ?? '1');
  const [adding, setAdding] = useState(false);
  const [newId, setNewId] = useState('');
  const orders = useQuery({ queryKey: ['orders', storeId, status, q, page], queryFn: () => api.orders(storeId, { status, q, page, pageSize: 25 }) });
  const create = useMutation({ mutationFn: () => api.createOrder(storeId, newId.trim()), onSuccess: (o) => { qc.invalidateQueries({ queryKey: ['orders', storeId] }); setAdding(false); setNewId(''); toast('Sipariş eklendi'); nav(`/s/${storeId}/orders/${o.id}`); } });
  const set = (k: string, v: string) => { const n = new URLSearchParams(params); v ? n.set(k, v) : n.delete(k); if (k !== 'page') n.delete('page'); setParams(n); };
  const d = orders.data;
  return (
    <Shell title="Siparişler" actions={<button className="btn sm" onClick={() => setAdding(a => !a)}><Plus /> Elle ekle</button>}>
      {adding && (
        <div className="card pad" style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1 }}><label>amazon.co.uk sipariş numarası</label><input className="input mono" placeholder="203-1234567-1234567" value={newId} onChange={e => setNewId(e.target.value)} /></div>
          <button className="btn primary" disabled={!/^\d{3}-\d{7}-\d{7}$/.test(newId.trim()) || create.isPending} onClick={() => create.mutate()}>Sıraya al</button>
          <button className="btn ghost" onClick={() => setAdding(false)}>Vazgeç</button>
        </div>
      )}
      <div className="toolbar">
        <div className="segmented">{filters.map(f => <button key={f.value} className={f.value === status ? 'active' : ''} onClick={() => set('status', f.value)}>{f.label}</button>)}</div>
        <span className="spacer" style={{ flex: 1 }} />
        <div className="input-row" style={{ position: 'relative' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, color: 'var(--text-3)' }} />
          <input className="input" style={{ paddingLeft: 30 }} placeholder="Sipariş no, ASIN, CS" defaultValue={q} onKeyDown={e => e.key === 'Enter' && set('q', (e.target as HTMLInputElement).value)} />
        </div>
      </div>
      <div className="card">
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Sipariş</th><th>Rota</th><th>Durum</th><th>Bayrak</th><th>Son teslim (UK)</th><th>Depoya varış</th><th className="right">Satış</th><th className="right">Maliyet</th><th className="right">Kâr</th></tr></thead>
          <tbody>
            {(d?.items ?? []).map(o => {
              const left = daysUntil(o.deliverByUK);
              return (
                <tr key={o.id} onClick={() => nav(`/s/${storeId}/orders/${o.id}`)}>
                  <td><div className="cell-main"><span className="mono">{o.ukOrderId}</span><span>{o.title ?? o.asin}{o.quantity && o.quantity > 1 ? ` × ${o.quantity}` : ''}</span></div></td>
                  <td><RouteLine status={o.status} /></td>
                  <td><StatusPill status={o.status} note={o.stageNote} /></td>
                  <td><Flag flag={o.flag} /></td>
                  <td><div className="cell-main"><span>{fmtDate(o.deliverByUK)}</span><span className={left !== null && left < 3 && !['delivered', 'cancelled'].includes(o.status) ? '' : ''} style={left !== null && left < 3 && !['delivered', 'cancelled', 'shipped'].includes(o.status) ? { color: 'var(--bad)' } : undefined}>{left === null ? '' : left < 0 ? `${-left} gün geçti` : `${left} gün`}</span></div></td>
                  <td>{fmtDate(o.warehouseEta)}</td>
                  <td className="right mono">{fmtUSD(o.costs.saleUSD)}</td>
                  <td className="right mono">{fmtUSD(o.costs.productCostUSD !== null && o.costs.warehouseShippingUSD !== null ? o.costs.productCostUSD + o.costs.warehouseShippingUSD : null)}</td>
                  <td className="right mono" style={{ color: o.costs.profitUSD !== null && o.costs.profitUSD < 0 ? 'var(--bad)' : undefined }}>{fmtUSD(o.costs.profitUSD)}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
        {d && d.total === 0 && <Empty text="Bu filtrede sipariş yok" />}
        {d && d.total > 0 && (
          <div className="table-foot">
            <span>{(page - 1) * d.pageSize + 1}–{Math.min(page * d.pageSize, d.total)} / {d.total} sipariş</span>
            <span style={{ display: 'flex', gap: 4 }}>
              <button className="btn ghost sm" disabled={page <= 1} onClick={() => set('page', String(page - 1))}>Önceki</button>
              <button className="btn ghost sm" disabled={page * d.pageSize >= d.total} onClick={() => set('page', String(page + 1))}>Sonraki</button>
            </span>
          </div>
        )}
      </div>
    </Shell>
  );
}

export const statusOptions = Object.keys(statusLabel) as OrderStatus[];
