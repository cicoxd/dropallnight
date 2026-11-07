import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/state/auth';
import { storeColor, storeColorDark } from '@/lib/format';

export function StorePicker() {
  const { stores, reload, logout } = useAuth();
  const nav = useNavigate();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const presence = useQuery({ queryKey: ['presence', stores.map(s => s.id).join(',')], queryFn: async () => Object.fromEntries(await Promise.all(stores.map(async s => [s.id, (await api.agents(s.id)).some(a => a.online)] as const))), enabled: stores.length > 0 });
  const create = async () => {
    if (!name.trim()) return; setBusy(true);
    try { const s = await api.createStore({ name: name.trim(), colorSeed: stores.length }); await reload(); nav(`/s/${s.id}`); } finally { setBusy(false); }
  };
  return (
    <div className="picker">
      <div className="brand"><span className="brand-mark" aria-hidden /><span className="brand-name">DropAllNight</span></div>
      <h1>Hangi mağaza?</h1>
      <div className="tiles">
        {stores.map(s => (
          <button key={s.id} className="tile" onClick={() => nav(`/s/${s.id}`)}>
            <span className="face" style={{ background: `linear-gradient(160deg, ${storeColor(s.colorSeed)}, ${storeColorDark(s.colorSeed)})` }}>
              {s.label.slice(0, 1).toUpperCase()}
              <span className={`lamp${presence.data?.[s.id] ? ' on' : ''}`} title={presence.data?.[s.id] ? 'Makine bağlı' : 'Makine bağlı değil'} />
            </span>
            <span className="name">{s.name}</span>
            <span className="sub">{s.productCount.toLocaleString('en-US')} ürün · amazon.co.uk</span>
          </button>
        ))}
        {!adding ? (
          <button className="tile" onClick={() => setAdding(true)}>
            <span className="face add"><Plus size={28} /></span>
            <span className="name">Mağaza ekle</span>
            <span className="sub">Yeni bir amazon.co.uk mağazası</span>
          </button>
        ) : (
          <div className="tile" style={{ cursor: 'default' }}>
            <span className="face add" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
              <input className="input" placeholder="Mağaza adı" value={name} onChange={e => setName(e.target.value)} autoFocus onKeyDown={e => e.key === 'Enter' && create()} />
              <button className="btn primary sm" onClick={create} disabled={busy}>Oluştur</button>
              <button className="btn ghost sm" onClick={() => setAdding(false)}>Vazgeç</button>
            </span>
          </div>
        )}
      </div>
      <button className="btn ghost" onClick={() => logout().then(() => nav('/login'))}>Çıkış yap</button>
    </div>
  );
}
