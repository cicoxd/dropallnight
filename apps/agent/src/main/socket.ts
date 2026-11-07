import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import os from 'node:os';
import WebSocket from 'ws';
import type { AgentToServer, ServerToAgent, CommandEnvelope, CommandResult, ServerWelcome } from '@dropallnight/shared';

// Mirrors PROTOCOL_VERSION in packages/shared/src/protocol.ts. Kept as a literal here so the
// main process (CommonJS, bytecode-compiled) never requires the ESM shared package at runtime.
const PROTOCOL_VERSION = 1;
import type { ChromeBridge } from './browser.js';
import { execute } from './executor.js';

export type LinkState = 'offline' | 'connecting' | 'connected' | 'reconnecting';

export interface LinkEvents {
  state: (state: LinkState) => void;
  welcome: (w: ServerWelcome) => void;
  status: (text: string, jobId: string | null) => void;
  log: (level: 'info' | 'warn' | 'error', text: string) => void;
  fatal: (code: string, text: string) => void;
}

const HEARTBEAT_MS = 15_000;

/** The one socket to the server. Commands run strictly one after another. */
export class AgentLink extends EventEmitter {
  private ws: WebSocket | null = null;
  private stopped = false;
  private attempt = 0;
  private heartbeat: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private queue: CommandEnvelope[] = [];
  private running = false;
  state: LinkState = 'offline';

  constructor(
    private serverUrl: string,
    private token: string,
    private machineId: string,
    private version: string,
    private chrome: ChromeBridge,
  ) { super(); }

  override on<K extends keyof LinkEvents>(event: K, listener: LinkEvents[K]): this { return super.on(event, listener); }
  override emit<K extends keyof LinkEvents>(event: K, ...args: Parameters<LinkEvents[K]>): boolean { return super.emit(event, ...args); }

  private setState(s: LinkState) { if (this.state !== s) { this.state = s; this.emit('state', s); } }

  private wsUrl(): string {
    const u = new URL(this.serverUrl);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.pathname = '/ws/agent';
    u.search = '?token=' + encodeURIComponent(this.token);
    return u.toString();
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.stopHeartbeat();
    this.ws?.close();
    this.ws = null;
    this.setState('offline');
  }

  private connect(): void {
    if (this.stopped) return;
    this.setState(this.attempt === 0 ? 'connecting' : 'reconnecting');
    let ws: WebSocket;
    try { ws = new WebSocket(this.wsUrl(), { handshakeTimeout: 10_000 }); }
    catch (e) { this.emit('log', 'error', 'Sunucu adresi geçersiz: ' + (e as Error).message); this.scheduleReconnect(); return; }
    this.ws = ws;
    ws.on('open', () => {
      this.send({ kind: 'hello', protocol: PROTOCOL_VERSION, version: this.version, machineId: this.machineId, os: `${os.platform()} ${os.release()}`, nonce: crypto.randomBytes(16).toString('hex') });
    });
    ws.on('message', data => this.onMessage(String(data)));
    ws.on('close', (code, reason) => {
      this.stopHeartbeat();
      if (this.ws === ws) this.ws = null;
      if (code === 4001 || code === 4003) { this.emit('fatal', 'unauthorized', reason.toString() || 'Eşleştirme geçersiz.'); this.stopped = true; this.setState('offline'); return; }
      this.emit('log', 'warn', `Bağlantı kapandı (${code}).`);
      this.scheduleReconnect();
    });
    ws.on('error', err => { this.emit('log', 'warn', 'Bağlantı hatası: ' + err.message); });
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    this.setState('reconnecting');
    const delay = Math.min(30_000, 1000 * 2 ** Math.min(this.attempt, 5)) + Math.floor(Math.random() * 500);
    this.attempt += 1;
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  private send(msg: AgentToServer): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeat = setInterval(() => {
      this.send({ kind: 'heartbeat', at: Date.now(), chromeOk: this.chrome.ok(), tabs: this.chrome.openTabs() });
    }, HEARTBEAT_MS);
  }

  private stopHeartbeat(): void { if (this.heartbeat) clearInterval(this.heartbeat); this.heartbeat = null; }

  private onMessage(raw: string): void {
    let msg: ServerToAgent;
    try { msg = JSON.parse(raw); } catch { return; }
    switch (msg.kind) {
      case 'welcome':
        this.attempt = 0;
        this.setState('connected');
        this.emit('welcome', msg);
        this.startHeartbeat();
        return;
      case 'status':
        this.emit('status', msg.text, msg.jobId);
        return;
      case 'error':
        this.emit('log', 'error', `${msg.code}: ${msg.text}`);
        return;
      case 'cmd':
        this.queue.push(msg);
        void this.drain();
        return;
    }
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) {
        const env = this.queue.shift()!;
        const started = Date.now();
        let result: CommandResult;
        try {
          const out = await execute(env.command, this.chrome);
          result = { kind: 'result', id: env.id, ok: true, value: out.value, image: out.image, tookMs: Date.now() - started };
        } catch (e) {
          const text = e instanceof Error ? e.message : String(e);
          // Never echo command payloads; only the command type and the error reach the log.
          this.emit('log', 'warn', `${env.command.type} başarısız: ${text.slice(0, 200)}`);
          result = { kind: 'result', id: env.id, ok: false, error: text.slice(0, 2000), tookMs: Date.now() - started };
        }
        this.send(result);
      }
    } finally { this.running = false; }
  }
}
