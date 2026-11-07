import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Shell } from '@/components/Shell';
import { Empty } from '@/components/ui';
import { fmtDate, relTime } from '@/lib/format';
import type { ReturnStatus } from '@dropallnight/shared';

const label: Record<ReturnStatus, string> = { authorised: 'İade onaylandı', arrived: 'İade deposunda', refunded: 'İade edildi', closed: 'Kapalı' };
const tone: Record<ReturnStatus, string> = { authorised: 'warn', arrived: 'info', refunded: 'good', closed: '' };

export function Returns() {
  const { storeId = '' } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['returns', storeId], queryFn: () => api.returns(storeId) });
  const upd = useMutation({ mutationFn: (v: { id: string; status: ReturnStatus }) => api.updateReturn(storeId, v.id, { status: v.status }), onSuccess: () => qc.invalidateQueries({ queryKey: ['returns', storeId] }) });
  return (
    <Shell title="İadeler">
      <div className="inline-note"><span>Amazon’dan “Return authorisation notification” geldiğinde iade burada açılır; müşteri vazgeçmiş olabilir. SellerRunning’den “[Önemli] RETURN - #case” maili geldiğinde ürün iade deposuna ulaşmış demektir ve kayıt otomatik olarak “İade deposunda” olur.</span></div>
      <div className="card">
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Sipariş</th><th>Case</th><th>Durum</th><th>Onay</th><th>Depoya ulaştı</th><th>Not</th><th className="right">İşlem</th></tr></thead>
          <tbody>
            {(q.data ?? []).map(r => (
              <tr key={r.id} style={{ cursor: 'default' }}>
                <td className="mono">{r.ukOrderId}</td>
                <td className="mono">{r.caseNumber ? `#${r.caseNumber}` : '—'}</td>
                <td><span className={`pill ${tone[r.status]}`}><span className="dot" />{label[r.status]}</span></td>
                <td>{fmtDate(r.authorisedAt)} <span className="muted">{relTime(r.authorisedAt)}</span></td>
                <td>{fmtDate(r.arrivedAt, true)}</td>
                <td className="sec" style={{ whiteSpace: 'normal', maxWidth: 320 }}>{r.note ?? ''}</td>
                <td className="right">
                  {r.status === 'arrived' && <button className="btn sm" onClick={() => upd.mutate({ id: r.id, status: 'refunded' })}>İade edildi</button>}
                  {r.status !== 'closed' && <button className="btn ghost sm" onClick={() => upd.mutate({ id: r.id, status: 'closed' })}>Kapat</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
        {q.data?.length === 0 && <Empty text="Açık iade yok" />}
      </div>
    </Shell>
  );
}
