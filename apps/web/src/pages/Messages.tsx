import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Send, Check } from 'lucide-react';
import { api } from '@/lib/api';
import { Shell } from '@/components/Shell';
import { Empty, toast } from '@/components/ui';
import { fmtDate, relTime } from '@/lib/format';

const kindLabel: Record<string, string> = { order: 'Sipariş', shipping: 'Kargo', return: 'İade', product: 'Ürün', other: 'Diğer' };
const statusLabel: Record<string, string> = { open: 'Yanıt bekliyor', drafted: 'Taslak hazır', sent: 'Yanıtlandı', closed: 'Kapalı' };

export function Messages() {
  const { storeId = '' } = useParams();
  const qc = useQueryClient();
  const threads = useQuery({ queryKey: ['threads', storeId], queryFn: () => api.threads(storeId) });
  const [sel, setSel] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const current = threads.data?.find(t => t.id === sel) ?? threads.data?.[0] ?? null;
  useEffect(() => { setDraft(current?.draft ?? ''); }, [current?.id, current?.draft]);
  const inv = () => qc.invalidateQueries({ queryKey: ['threads', storeId] });
  const regen = useMutation({ mutationFn: () => api.regenerateDraft(storeId, current!.id), onSuccess: () => { inv(); toast('Taslak yenilendi'); } });
  const save = useMutation({ mutationFn: () => api.saveDraft(storeId, current!.id, draft), onSuccess: () => { inv(); toast('Taslak kaydedildi'); } });
  const send = useMutation({ mutationFn: async () => { if (draft !== current?.draft) await api.saveDraft(storeId, current!.id, draft); return api.sendDraft(storeId, current!.id); }, onSuccess: () => { inv(); toast('Satıcı makinesine gönderim işi verildi'); } });
  const close = useMutation({ mutationFn: () => api.closeThread(storeId, current!.id), onSuccess: () => { inv(); } });
  return (
    <Shell title="Müşteri mesajları">
      <div className="split">
        <div className="card thread-list">
          <div className="card-head"><h2>Konuşmalar</h2><span className="muted" style={{ fontSize: 12 }}>{threads.data?.length ?? 0}</span></div>
          <div className="list">
            {(threads.data ?? []).map(t => (
              <button key={t.id} className={`list-row${current?.id === t.id ? ' active' : ''}`} style={{ background: 'none', border: 0, borderBottom: '1px solid var(--hairline)', textAlign: 'left', cursor: 'pointer', width: '100%', color: 'inherit' }} onClick={() => setSel(t.id)}>
                <div className="grow"><div className="title">{t.subject}</div><div className="sub"><span className="mono">{t.ukOrderId ?? '—'}</span> · {relTime(t.lastInboundAt)}</div></div>
                <span className={`pill ${t.status === 'open' ? 'bad' : t.status === 'drafted' ? 'accent' : t.status === 'sent' ? 'good' : ''}`}>{statusLabel[t.status]}</span>
              </button>
            ))}
            {threads.data?.length === 0 && <Empty text="Gelen mesaj yok" />}
          </div>
        </div>
        {current ? (
          <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
            <div className="card-head">
              <div><h2>{current.subject}</h2><p className="muted" style={{ fontSize: 12 }}>{current.kind ? kindLabel[current.kind] : 'Sınıflandırılmadı'}{current.respondBy ? ` · ${fmtDate(current.respondBy)} tarihine kadar yanıtlanmalı` : ''}</p></div>
              <div style={{ display: 'flex', gap: 4 }}>
                {current.status !== 'closed' && <button className="btn ghost sm" onClick={() => close.mutate()}><Check /> Kapat</button>}
              </div>
            </div>
            <div className="msgs">
              {current.messages.map(m => (
                <div key={m.id} style={{ display: 'flex', flexDirection: 'column' }}>
                  <p className="bubble-meta" style={{ textAlign: m.direction === 'out' ? 'right' : 'left' }}>{m.author === 'amazon' ? 'Amazon müşteri hizmetleri' : m.author === 'customer' ? 'Müşteri' : m.author === 'ai' ? 'Yapay zekâ' : 'Mağaza'} · {fmtDate(m.at, true)}</p>
                  <div className={`bubble${m.direction === 'out' ? ' out' : ''}`}>{m.body}</div>
                </div>
              ))}
            </div>
            {current.status !== 'closed' && current.status !== 'sent' && (
              <div className="draft">
                {current.draftReasoning && <div className="reason">Neden bu cevap: {current.draftReasoning}</div>}
                <textarea className="textarea" rows={10} value={draft} onChange={e => setDraft(e.target.value)} placeholder={regen.isPending ? 'Yapay zekâ sipariş kaydına bakıp taslak yazıyor' : 'Henüz taslak yok. Yapay zekâdan taslak isteyin veya kendiniz yazın.'} />
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button className="btn sm" disabled={regen.isPending} onClick={() => regen.mutate()}><RefreshCw className={regen.isPending ? 'spin' : ''} /> {current.draft ? 'Yeniden yaz' : 'Taslak oluştur'}</button>
                  <button className="btn sm" disabled={!draft || save.isPending} onClick={() => save.mutate()}>Kaydet</button>
                  <button className="btn primary sm" disabled={!draft || send.isPending} onClick={() => send.mutate()}><Send /> Gönder</button>
                </div>
              </div>
            )}
          </div>
        ) : <div className="card"><Empty text="Bir konuşma seçin" /></div>}
      </div>
    </Shell>
  );
}
