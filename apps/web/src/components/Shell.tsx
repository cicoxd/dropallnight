import { type ReactNode } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { LayoutDashboard, Package, MessageSquare, Undo2, MonitorSmartphone, Settings, ChevronsUpDown, Moon, Sun, LogOut } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth, useTheme } from '@/state/auth';
import { useLive } from '@/lib/live';
import { storeColor, storeColorDark } from '@/lib/format';

export function StoreAvatar({ seed, label, size = 28 }: { seed: number; label: string; size?: number }) {
  return (
    <span className="store-avatar" style={{ width: size, height: size, background: `linear-gradient(160deg, ${storeColor(seed)}, ${storeColorDark(seed)})`, fontSize: size * 0.42 }}>
      {label.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function Shell({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  const { storeId = '' } = useParams();
  const { stores, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const nav = useNavigate();
  useLive(storeId);
  const store = stores.find(s => s.id === storeId);
  const agents = useQuery({ queryKey: ['agents', storeId], queryFn: () => api.agents(storeId), enabled: !!storeId, refetchInterval: 30000 });
  const summary = useQuery({ queryKey: ['summary', storeId, 'badge'], queryFn: () => api.summary(storeId, iso(-30), iso(0)), enabled: !!storeId, refetchInterval: 60000 });
  const base = `/s/${storeId}`;
  const items = [
    { to: base, label: 'Özet', icon: LayoutDashboard, end: true },
    { to: `${base}/orders`, label: 'Siparişler', icon: Package, count: summary.data?.attentionCount || undefined },
    { to: `${base}/messages`, label: 'Mesajlar', icon: MessageSquare, count: summary.data?.openThreads || undefined },
    { to: `${base}/returns`, label: 'İadeler', icon: Undo2 },
  ];
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark" aria-hidden /><span className="brand-name">DropAllNight</span></div>
        <button className="store-switch" onClick={() => nav('/stores')} title="Mağaza değiştir">
          <StoreAvatar seed={store?.colorSeed ?? 0} label={store?.label ?? '?'} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span className="store-name" style={{ display: 'block' }}>{store?.name ?? 'Mağaza'}</span>
            <span className="store-sub">amazon.co.uk</span>
          </span>
          <ChevronsUpDown size={14} style={{ color: 'var(--text-3)' }} />
        </button>
        <nav className="nav">
          <div className="nav-label">Operasyon</div>
          {items.map(it => (
            <NavLink key={it.to} to={it.to} end={it.end} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
              <it.icon /> <span>{it.label}</span>{it.count ? <span className="count">{it.count}</span> : null}
            </NavLink>
          ))}
          <div className="nav-label">Kurulum</div>
          <NavLink to={`${base}/agents`} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><MonitorSmartphone /> <span>Makineler</span></NavLink>
          <NavLink to={`${base}/settings`} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><Settings /> <span>Ayarlar</span></NavLink>
        </nav>
        <div className="sidebar-foot">
          {(agents.data ?? []).map(a => (
            <div key={a.id} className="agent-row" title={a.online ? 'Bağlı' : 'Çevrimdışı'}>
              <span>{a.role === 'buyer' ? 'Alıcı' : 'Satıcı'}</span><span className="muted mono" style={{ fontSize: 11 }}>{a.name}</span>
              <span className={`lamp${a.online ? (a.currentJobId ? ' on' : ' good') : ''}`} />
            </div>
          ))}
          <div style={{ display: 'flex', gap: 4 }}>
            <button className="btn ghost sm icon" onClick={toggle} title={theme === 'dark' ? 'Açık tema' : 'Koyu tema'}>{theme === 'dark' ? <Sun /> : <Moon />}</button>
            <button className="btn ghost sm" onClick={() => logout().then(() => nav('/login'))}><LogOut /> Çıkış</button>
          </div>
        </div>
      </aside>
      <div className="main">
        <header className="topbar"><h1>{title}</h1><span className="spacer" />{actions}</header>
        <main className="page">{children}</main>
      </div>
    </div>
  );
}

export function iso(offsetDays: number): string {
  const d = new Date(); d.setDate(d.getDate() + offsetDays); return d.toISOString().slice(0, 10);
}
