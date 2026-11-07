import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/state/auth';
import { MOCK } from '@/lib/api';

/** A night map: the Atlantic route as one quiet line, drawn in code. */
function NightMap() {
  return (
    <svg className="night-map" viewBox="0 0 600 800" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <radialGradient id="lamp" cx="50%" cy="50%" r="50%"><stop offset="0%" stopColor="var(--accent)" stopOpacity="0.35" /><stop offset="100%" stopColor="var(--accent)" stopOpacity="0" /></radialGradient>
      </defs>
      {Array.from({ length: 14 }).map((_, i) => <line key={'h' + i} x1="0" x2="600" y1={60 * i} y2={60 * i} stroke="var(--hairline)" strokeWidth="1" />)}
      {Array.from({ length: 11 }).map((_, i) => <line key={'v' + i} y1="0" y2="800" x1={60 * i} x2={60 * i} stroke="var(--hairline)" strokeWidth="1" />)}
      <path d="M120 520 C 200 420, 320 300, 470 250" fill="none" stroke="var(--text-3)" strokeWidth="1.5" strokeDasharray="3 6" opacity="0.7" />
      <circle cx="120" cy="520" r="4" fill="var(--text-2)" />
      <circle cx="300" cy="372" r="4" fill="var(--text-2)" />
      <circle cx="470" cy="250" r="36" fill="url(#lamp)" />
      <circle cx="470" cy="250" r="5" fill="var(--accent)" />
      <text x="104" y="548" fill="var(--text-3)" fontFamily="var(--font-mono)" fontSize="11">amazon.com</text>
      <text x="282" y="400" fill="var(--text-3)" fontFamily="var(--font-mono)" fontSize="11">NJ 08094</text>
      <text x="452" y="226" fill="var(--text-3)" fontFamily="var(--font-mono)" fontSize="11">amazon.co.uk</text>
    </svg>
  );
}

export function Login() {
  const { login, register } = useAuth();
  const nav = useNavigate();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState(MOCK ? 'demo@dropallnight.app' : '');
  const [password, setPassword] = useState(MOCK ? 'demo1234' : '');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { mode === 'login' ? await login(email, password) : await register(email, password, name); nav('/stores'); }
    catch (err) { setError(err instanceof Error ? err.message : 'Giriş başarısız'); }
    finally { setBusy(false); }
  };
  return (
    <div className="auth">
      <aside className="auth-side">
        <NightMap />
        <div className="brand" style={{ position: 'relative' }}><span className="brand-mark" aria-hidden /><span className="brand-name">DropAllNight</span></div>
        <p className="tag" style={{ position: 'relative' }}>Siparişler gece gelir. Alıcı makinesi amazon.com’dan alır, depo Birleşik Krallık’a gönderir, siz sabah sadece sonucu görürsünüz.</p>
      </aside>
      <section className="auth-form">
        <form onSubmit={submit}>
          <div><h1>{mode === 'login' ? 'Giriş yap' : 'Hesap oluştur'}</h1><p className="sec">{mode === 'login' ? 'Mağazalarınıza devam edin' : 'Birkaç saniye sürer'}</p></div>
          {mode === 'register' && <div className="field"><label>Ad</label><input className="input" value={name} onChange={e => setName(e.target.value)} required /></div>}
          <div className="field"><label>E-posta</label><input className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="username" /></div>
          <div className="field"><label>Şifre</label><input className="input" type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></div>
          {error && <p className="error">{error}</p>}
          <button className="btn primary" disabled={busy}>{busy ? 'Bekleyin' : mode === 'login' ? 'Giriş yap' : 'Kaydol'}</button>
          <button type="button" className="btn ghost" onClick={() => setMode(m => (m === 'login' ? 'register' : 'login'))}>{mode === 'login' ? 'Hesabınız yok mu? Kaydolun' : 'Zaten hesabınız var mı? Giriş yapın'}</button>
          {MOCK && <p className="muted" style={{ fontSize: 12 }}>Demo modu: sunucu olmadan örnek verilerle çalışıyor.</p>}
        </form>
      </section>
    </div>
  );
}
