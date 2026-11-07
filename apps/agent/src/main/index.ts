import { app, BrowserWindow, ipcMain, Menu, shell } from 'electron';
import path from 'node:path';
import type { AgentRole, Store } from '@dropallnight/shared';
import * as config from './config.js';
import * as api from './api.js';
import { ChromeBridge } from './browser.js';
import { AgentLink, type LinkState } from './socket.js';

// A protected build must not be started from a loose folder.
if (process.defaultApp && process.env.NODE_ENV === 'production') {
  console.error('DropAllNight yalnızca paketlenmiş olarak çalışır.');
  process.exit(1);
}

const VERSION: string = app.getVersion();
const DEV = !app.isPackaged;

export interface UiState {
  screen: 'login' | 'pair' | 'active';
  serverUrl: string;
  version: string;
  busy: boolean;
  error: string | null;
  stores: Store[];
  storeName: string | null;
  role: AgentRole | null;
  link: LinkState;
  chromeOk: boolean;
  status: string;
  log: { at: string; level: 'info' | 'warn' | 'error'; text: string }[];
}

let win: BrowserWindow | null = null;
let cfg = config.load();
let chrome: ChromeBridge | null = null;
let link: AgentLink | null = null;
let pendingAccess: string | null = null;
let chromeTimer: NodeJS.Timeout | null = null;

const state: UiState = {
  screen: cfg.pairing ? 'active' : 'login',
  serverUrl: cfg.serverUrl,
  version: VERSION,
  busy: false,
  error: null,
  stores: [],
  storeName: cfg.pairing?.storeName ?? null,
  role: cfg.pairing?.role ?? null,
  link: 'offline',
  chromeOk: false,
  status: 'Bekliyor',
  log: [],
};

function push(partial: Partial<UiState>): void {
  Object.assign(state, partial);
  win?.webContents.send('state', state);
}

function log(level: 'info' | 'warn' | 'error', text: string): void {
  const line = { at: new Date().toISOString(), level, text };
  const next = [...state.log, line].slice(-20);
  push({ log: next });
  if (DEV) console.log(`[${level}] ${text}`);
}

function createWindow(): void {
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    // Content size, so the Windows title bar does not eat into the layout.
    useContentSize: true,
    width: 720,
    height: 560,
    minWidth: 600,
    minHeight: 480,
    resizable: true,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    title: 'DropAllNight',
    backgroundColor: '#0b0d14',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: DEV,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win?.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
  // Hidden unpair shortcut.
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.control && input.shift && input.key.toLowerCase() === 'l') void unpair('Eşleştirme kaldırıldı.');
  });
  void win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.on('closed', () => { win = null; });
}

async function startAgent(): Promise<void> {
  const pairing = cfg.pairing;
  if (!pairing) return;
  let token: string;
  try { token = config.openToken(pairing.tokenEnc); }
  catch { await unpair('Kayıtlı anahtar çözülemedi; yeniden eşleştirin.'); return; }
  chrome = new ChromeBridge(config.chromeProfileDir(), path.join(app.getPath('userData'), 'chrome.port'), log);
  link = new AgentLink(cfg.serverUrl, token, config.machineId(cfg), VERSION, chrome);
  link.on('state', s => push({ link: s, status: s === 'connected' ? state.status : s === 'reconnecting' ? 'Sunucuya yeniden bağlanılıyor' : 'Bekliyor' }));
  link.on('welcome', w => { push({ role: w.role, status: 'Hazır' }); log('info', `Sunucu bağlı · ${w.role === 'buyer' ? 'alıcı' : 'satıcı'} makinesi`); });
  link.on('status', text => push({ status: text }));
  link.on('log', log);
  link.on('fatal', (_code, text) => { void unpair(text); });
  link.start();
  // Bring Chrome up early so sign-ins can be done before the first job.
  chrome.ensure().catch(e => log('warn', (e as Error).message));
  chromeTimer = setInterval(() => {
    const ok = !!chrome?.ok();
    if (ok !== state.chromeOk) push({ chromeOk: ok });
    if (!ok && state.link === 'connected') chrome?.ensure().catch(() => undefined);
  }, 5000);
}

async function unpair(reason: string): Promise<void> {
  link?.stop(); link = null;
  if (chromeTimer) clearInterval(chromeTimer); chromeTimer = null;
  await chrome?.shutdown(); chrome = null;
  cfg = { ...cfg, pairing: null };
  config.save(cfg);
  push({ screen: 'login', storeName: null, role: null, link: 'offline', chromeOk: false, status: 'Bekliyor', error: reason, stores: [], busy: false });
}

ipcMain.handle('get-state', () => state);

ipcMain.handle('login', async (_e, args: { serverUrl: string; email: string; password: string }) => {
  if (state.busy) return state;
  const serverUrl = String(args?.serverUrl || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s]+$/.test(serverUrl)) { push({ error: 'Sunucu adresi http:// veya https:// ile başlamalı.' }); return state; }
  push({ busy: true, error: null, serverUrl });
  try {
    const res = await api.login(serverUrl, String(args.email || '').trim(), String(args.password || ''));
    pendingAccess = res.accessToken;
    cfg = { ...cfg, serverUrl };
    config.save(cfg);
    if (!res.stores?.length) { push({ busy: false, error: 'Bu hesapta mağaza yok. Önce panelden bir mağaza ekleyin.' }); return state; }
    push({ busy: false, screen: 'pair', stores: res.stores });
  } catch (e) {
    push({ busy: false, error: (e as Error).message });
  }
  return state;
});

ipcMain.handle('claim', async (_e, args: { storeId: string; role: AgentRole; name: string }) => {
  if (state.busy || !pendingAccess) return state;
  const store = state.stores.find(s => s.id === args?.storeId);
  if (!store || !['buyer', 'seller'].includes(args.role)) { push({ error: 'Mağaza ve makine türü seçin.' }); return state; }
  push({ busy: true, error: null });
  try {
    const name = String(args.name || '').trim() || `${store.label || store.name} · ${args.role}`;
    const res = await api.claim(cfg.serverUrl, pendingAccess, { storeId: store.id, role: args.role, machineId: config.machineId(cfg), name });
    cfg = { ...cfg, pairing: { storeId: store.id, storeName: store.name, role: args.role, agentName: name, tokenEnc: config.sealToken(res.agentToken), pairedAt: new Date().toISOString() } };
    config.save(cfg);
    pendingAccess = null;
    push({ busy: false, screen: 'active', storeName: store.name, role: args.role, stores: [] });
    await startAgent();
  } catch (e) {
    push({ busy: false, error: (e as Error).message });
  }
  return state;
});

const single = app.requestSingleInstanceLock();
if (!single) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    createWindow();
    if (cfg.pairing) await startAgent();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { link?.stop(); });
}
