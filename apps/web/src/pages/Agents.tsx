import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { Shell } from '@/components/Shell';
import { Empty, toast } from '@/components/ui';
import { relTime } from '@/lib/format';

export function Agents() {
  const { storeId = '' } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['agents', storeId], queryFn: () => api.agents(storeId), refetchInterval: 15000 });
  const [role, setRole] = useState<'buyer' | 'seller'>('buyer');
  const [name, setName] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const pair = useMutation({ mutationFn: () => api.pairAgent(storeId, role, name.trim() || (role === 'buyer' ? 'Alıcı VDS' : 'Satıcı VDS')), onSuccess: (r) => { setCode(r.pairingCode); setName(''); qc.invalidateQueries({ queryKey: ['agents', storeId] }); } });
  const remove = useMutation({ mutationFn: (id: string) => api.removeAgent(storeId, id), onSuccess: () => { qc.invalidateQueries({ queryKey: ['agents', storeId] }); toast('Makine kaldırıldı'); } });
  return (
    <Shell title="Makineler">
      <div className="inline-note"><span>Her mağazanın iki sanal makinesi olur. <b>Alıcı</b> makinede amazon.com, SellerRunning ve Comfyship oturumları açıktır; satın almayı o yapar. <b>Satıcı</b> makinede amazon.co.uk satıcı paneli açıktır; müşteri mesajlarını o gönderir. dropallnight.exe’yi makinede açıp bu hesapla giriş yapın, mağazayı ve rolü seçin. Oturumları siz elle açarsınız, yazılım sadece kullanır.</span></div>
      <div className="grid two">
        <div className="card">
          <div className="card-head"><h2>Eşleşmiş makineler</h2></div>
          <div className="list">
            {(q.data ?? []).map(a => (
              <div key={a.id} className="list-row">
                <span className={`lamp${a.online ? (a.currentJobId ? ' on' : ' good') : ''}`} />
                <div className="grow"><div className="title">{a.name} <span className="muted">· {a.role === 'buyer' ? 'Alıcı' : 'Satıcı'}</span></div><div className="sub">{a.online ? (a.currentJobId ? 'Çalışıyor' : 'Bağlı, boşta') : `Çevrimdışı · son görülme ${relTime(a.lastSeenAt)}`}{a.version ? ` · v${a.version}` : ''}</div></div>
                <button className="btn ghost sm icon" title="Kaldır" onClick={() => confirm(`${a.name} kaldırılsın mı? Makinedeki uygulama bağlantısını kaybeder.`) && remove.mutate(a.id)}><Trash2 /></button>
              </div>
            ))}
            {q.data?.length === 0 && <Empty text="Henüz makine eşleşmedi" />}
          </div>
        </div>
        <div className="card">
          <div className="card-head"><h2>Yeni makine eşle</h2></div>
          <div className="card-body section">
            <div className="field"><label>Rol</label><div className="segmented"><button className={role === 'buyer' ? 'active' : ''} onClick={() => setRole('buyer')}>Alıcı</button><button className={role === 'seller' ? 'active' : ''} onClick={() => setRole('seller')}>Satıcı</button></div></div>
            <div className="field"><label>Makine adı</label><input className="input" value={name} onChange={e => setName(e.target.value)} placeholder={role === 'buyer' ? 'VDS-BUYER-01' : 'VDS-SELLER-01'} /></div>
            <button className="btn primary" disabled={pair.isPending} onClick={() => pair.mutate()}><Plus /> Eşleştirme kodu üret</button>
            {code && <div className="inline-note"><span>Kod <span className="kbd" style={{ fontSize: 13 }}>{code}</span> — 10 dakika geçerli. dropallnight.exe’de giriş yaptıktan sonra bu mağazayı ve rolü seçin; kod doğrulanınca makine burada görünür.</span></div>}
          </div>
        </div>
      </div>
    </Shell>
  );
}
