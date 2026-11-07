export {};
type Role = 'buyer' | 'seller';
interface Store { id: string; name: string; label: string }
interface UiState {
  screen: 'login' | 'pair' | 'active';
  serverUrl: string; version: string; busy: boolean; error: string | null;
  stores: Store[]; storeName: string | null; role: Role | null;
  link: 'offline' | 'connecting' | 'connected' | 'reconnecting';
  chromeOk: boolean; status: string;
  log: { at: string; level: 'info' | 'warn' | 'error'; text: string }[];
}
declare global {
  interface Window {
    dan: {
      login(a: { serverUrl: string; email: string; password: string }): Promise<UiState>;
      claim(a: { storeId: string; role: Role; name: string }): Promise<UiState>;
      getState(): Promise<UiState>;
      onState(cb: (s: UiState) => void): () => void;
    };
  }
}

const app = document.getElementById('app')!;
let chosenRole: Role | null = null;
let last: UiState | null = null;

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const linkLabel = (s: UiState['link']) => ({ offline: 'Bağlı değil', connecting: 'Bağlanıyor', connected: 'Bağlı', reconnecting: 'Yeniden bağlanıyor' }[s]);
const roleLabel = (r: Role | null) => r === 'buyer' ? 'Alıcı makinesi' : r === 'seller' ? 'Satıcı makinesi' : '—';

function shell(inner: string, s: UiState): string {
  return `<header class="top"><span class="name">DropAllNight</span><span class="version">v${esc(s.version)}</span></header><section class="body">${inner}</section>`;
}

function render(s: UiState): void {
  const sameScreen = last?.screen === s.screen;
  last = s;
  if (s.screen === 'login') {
    if (!sameScreen) {
      app.innerHTML = shell(`
        <h1>Giriş</h1>
        <p class="lead">Panel hesabınızla oturum açın. Bu makine bir mağazaya bağlanacak.</p>
        <form id="login">
          <div class="row"><label for="server">Sunucu</label><input id="server" value="${esc(s.serverUrl)}" autocomplete="off" spellcheck="false" /></div>
          <div class="row"><label for="email">E-posta</label><input id="email" type="email" autocomplete="username" /></div>
          <div class="row"><label for="password">Parola</label><input id="password" type="password" autocomplete="current-password" /></div>
          <div class="error" id="error"></div>
          <div class="actions"><button id="submit" type="submit">Devam</button></div>
        </form>`, s);
      (document.getElementById('login') as HTMLFormElement).onsubmit = async e => {
        e.preventDefault();
        await window.dan.login({
          serverUrl: (document.getElementById('server') as HTMLInputElement).value,
          email: (document.getElementById('email') as HTMLInputElement).value,
          password: (document.getElementById('password') as HTMLInputElement).value,
        });
      };
      document.getElementById('email')?.focus();
    }
    (document.getElementById('error')!).textContent = s.error ?? '';
    (document.getElementById('submit') as HTMLButtonElement).disabled = s.busy;
    return;
  }
  if (s.screen === 'pair') {
    if (!sameScreen) {
      chosenRole = null;
      app.innerHTML = shell(`
        <h1>Bu makine hangi işi yapacak?</h1>
        <p class="lead">Bir kez seçilir. Sonraki açılışlarda doğrudan çalışır.</p>
        <form id="pair">
          <div class="row"><label for="store">Mağaza</label><select id="store">${s.stores.map(st => `<option value="${esc(st.id)}">${esc(st.name)}</option>`).join('')}</select></div>
          <div class="roles">
            <div class="role" data-role="buyer"><strong>Alıcı makinesi</strong><span>amazon.com, SellerRunning, Comfyship</span></div>
            <div class="role" data-role="seller"><strong>Satıcı makinesi</strong><span>amazon.co.uk Seller Central, SellerRunning, Comfyship</span></div>
          </div>
          <div class="row"><label for="name">Makine adı (isteğe bağlı)</label><input id="name" placeholder="Örn. VDS-1" /></div>
          <div class="error" id="error"></div>
          <div class="actions"><button id="submit" type="submit" disabled>Eşleştir</button></div>
        </form>`, s);
      document.querySelectorAll<HTMLElement>('.role').forEach(el => {
        el.onclick = () => {
          chosenRole = el.dataset.role as Role;
          document.querySelectorAll('.role').forEach(r => r.classList.toggle('on', r === el));
          (document.getElementById('submit') as HTMLButtonElement).disabled = false;
        };
      });
      (document.getElementById('pair') as HTMLFormElement).onsubmit = async e => {
        e.preventDefault();
        if (!chosenRole) return;
        await window.dan.claim({ storeId: (document.getElementById('store') as HTMLSelectElement).value, role: chosenRole, name: (document.getElementById('name') as HTMLInputElement).value });
      };
    }
    (document.getElementById('error')!).textContent = s.error ?? '';
    (document.getElementById('submit') as HTMLButtonElement).disabled = s.busy || !chosenRole;
    return;
  }
  const working = s.link === 'connected' && s.chromeOk;
  app.innerHTML = shell(`
    <div class="active">
      <div class="card">
        <div class="state"><span class="dot ${working ? 'on' : s.link === 'connected' || s.link === 'reconnecting' ? 'half' : ''}"></span><span>${working ? 'Aktif' : 'Hazırlanıyor'}</span></div>
        <dl class="kv">
          <dt>Mağaza</dt><dd>${esc(s.storeName ?? '—')}</dd>
          <dt>Makine</dt><dd>${esc(roleLabel(s.role))}</dd>
          <dt>Sunucu</dt><dd>${esc(linkLabel(s.link))}</dd>
          <dt>Chrome</dt><dd>${s.chromeOk ? 'Bağlı' : 'Bekleniyor'}</dd>
        </dl>
        <div class="status">${esc(s.status)}</div>
        <div class="hint">Oturumlar açık kalsın. Bu pencere kapatılırsa yazılım durur.</div>
      </div>
      <div class="card"><div class="log">${s.log.map(l => `<div class="${l.level}"><time>${esc(l.at.slice(11, 19))}</time>${esc(l.text)}</div>`).join('') || '<div>Kayıt bekleniyor</div>'}</div></div>
    </div>`, s);
}

window.dan.onState(render);
window.dan.getState().then(render);
