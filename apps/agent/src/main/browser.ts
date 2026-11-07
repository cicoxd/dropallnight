import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import type { TabKind } from '@dropallnight/shared';

export type LogFn = (level: 'info' | 'warn' | 'error', text: string) => void;

/** Finds the installed Google Chrome without touching the registry. */
export function findChrome(): string | null {
  const env = process.env.DAN_CHROME_PATH;
  if (env && fs.existsSync(env)) return env;
  const candidates: string[] = [];
  if (process.platform === 'win32') {
    const roots = [process.env['PROGRAMFILES'], process.env['PROGRAMFILES(X86)'], process.env['LOCALAPPDATA']].filter(Boolean) as string[];
    for (const r of roots) candidates.push(path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    candidates.push(path.join(os.homedir(), 'Applications', 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'));
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/opt/google/chrome/chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  }
  return candidates.find(c => fs.existsSync(c)) ?? null;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => (port ? resolve(port) : reject(new Error('Boş port bulunamadı.'))));
    });
    srv.on('error', reject);
  });
}

async function devtoolsAlive(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch { return false; }
}

const TAB_ORDER: TabKind[] = ['source', 'amazon', 'comfy', 'seller', 'scratch'];

/**
 * One Chrome, launched from a profile that belongs to DropAllNight.
 * The person signs in to Amazon / SellerRunning / Comfyship there by hand once.
 */
export class ChromeBridge {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private child: ChildProcess | null = null;
  private port: number | null = null;
  private pages = new Map<TabKind, Page>();
  private connecting: Promise<void> | null = null;

  constructor(private profileDir: string, private portFile: string, private log: LogFn) {}

  ok(): boolean {
    return !!this.browser && this.browser.isConnected();
  }

  openTabs(): TabKind[] {
    return TAB_ORDER.filter(k => { const p = this.pages.get(k); return p && !p.isClosed(); });
  }

  async ensure(): Promise<void> {
    if (this.ok()) return;
    if (!this.connecting) this.connecting = this.connect().finally(() => { this.connecting = null; });
    return this.connecting;
  }

  private async connect(): Promise<void> {
    this.pages.clear();
    let port = this.rememberedPort();
    if (!(port && await devtoolsAlive(port))) {
      port = await this.launch();
    } else {
      this.log('info', 'Açık Chrome profiline bağlanılıyor.');
    }
    this.port = port;
    this.browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 20_000 });
    this.browser.on('disconnected', () => {
      this.log('warn', 'Chrome bağlantısı koptu.');
      this.browser = null; this.context = null; this.pages.clear();
    });
    this.context = this.browser.contexts()[0] ?? await this.browser.newContext();
    this.log('info', 'Chrome hazır.');
  }

  private rememberedPort(): number | null {
    try { const p = Number(fs.readFileSync(this.portFile, 'utf8')); return Number.isInteger(p) && p > 0 ? p : null; } catch { return null; }
  }

  private async launch(): Promise<number> {
    const exe = findChrome();
    if (!exe) throw new Error('Google Chrome bulunamadı. Chrome kurun veya DAN_CHROME_PATH ayarlayın.');
    fs.mkdirSync(this.profileDir, { recursive: true });
    const port = await freePort();
    const args = [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${this.profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-features=TranslateUI',
      '--window-size=1280,900',
      'about:blank',
    ];
    this.log('info', 'Chrome başlatılıyor.');
    this.child = spawn(exe, args, { detached: process.platform !== 'win32', stdio: 'ignore' });
    this.child.unref();
    this.child.on('exit', code => { this.log('warn', `Chrome kapandı (${code ?? 'sinyal'}).`); this.browser = null; this.pages.clear(); });
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      if (await devtoolsAlive(port)) { fs.writeFileSync(this.portFile, String(port)); return port; }
      await new Promise(r => setTimeout(r, 300));
    }
    throw new Error('Chrome 30 saniyede hazır olmadı.');
  }

  async page(kind: TabKind, create = true): Promise<Page> {
    await this.ensure();
    const existing = this.pages.get(kind);
    if (existing && !existing.isClosed()) return existing;
    if (!create) throw new Error(`Sekme açık değil: ${kind}`);
    const ctx = this.context!;
    // Adopt the initial blank tab Chrome opened instead of leaving it around.
    const spare = ctx.pages().find(p => !p.isClosed() && p.url() === 'about:blank' && ![...this.pages.values()].includes(p));
    const page = spare ?? await ctx.newPage();
    page.setDefaultTimeout(30_000);
    this.pages.set(kind, page);
    return page;
  }

  async closeTab(kind: TabKind): Promise<void> {
    const p = this.pages.get(kind);
    this.pages.delete(kind);
    if (p && !p.isClosed()) await p.close().catch(() => undefined);
  }

  async shutdown(): Promise<void> {
    try { await this.browser?.close(); } catch { /* ignore */ }
    this.browser = null;
  }
}
