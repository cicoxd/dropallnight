import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Store, User } from '@dropallnight/shared';
import { api, tokens } from '@/lib/api';

interface AuthState {
  user: User | null;
  stores: Store[];
  loading: boolean;
  login(email: string, password: string): Promise<void>;
  register(email: string, password: string, name: string): Promise<void>;
  logout(): Promise<void>;
  reload(): Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!tokens.get()) { setUser(null); setStores([]); setLoading(false); return; }
    try { const me = await api.me(); setUser(me.user); setStores(me.stores); }
    catch { tokens.set(null); setUser(null); setStores([]); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const value = useMemo<AuthState>(() => ({
    user, stores, loading,
    async login(email, password) { const r = await api.login(email, password); tokens.set({ accessToken: r.accessToken, refreshToken: r.refreshToken }); await reload(); },
    async register(email, password, name) { const r = await api.register(email, password, name); tokens.set({ accessToken: r.accessToken, refreshToken: r.refreshToken }); await reload(); },
    async logout() { await api.logout(); tokens.set(null); setUser(null); setStores([]); },
    reload,
  }), [user, stores, loading, reload]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('AuthProvider missing');
  return v;
}

const THEME_KEY = 'dan.theme';
export function useTheme() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => { try { return (localStorage.getItem(THEME_KEY) as 'dark' | 'light') || 'dark'; } catch { return 'dark'; } });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
  }, [theme]);
  return { theme, toggle: () => setTheme(t => (t === 'dark' ? 'light' : 'dark')) };
}
