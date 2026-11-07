import type { WebSocket } from 'ws';
import type { AgentCommand, AgentRole, AgentToServer, CommandEnvelope, CommandResult, ServerToAgent, TabKind } from '@dropallnight/shared';
import { PROTOCOL_VERSION } from '@dropallnight/shared';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { newId } from '../crypto.js';
import { panelHub } from './panelHub.js';
import { logger } from '../logger.js';

export class AgentGoneError extends Error {
  constructor(m = 'Ajan bağlantısı koptu.') { super(m); this.name = 'AgentGoneError'; }
}

/**
 * Typed remote-browser handle. Each method sends one command and resolves
 * with the agent's result. The agent only ever sees `script` strings here;
 * all logic that builds them stays on the server.
 */
export interface AgentSession {
  readonly agentId: string;
  readonly storeId: string;
  readonly role: AgentRole;
  openTab(tab: TabKind, url?: string): Promise<void>;
  closeTab(tab: TabKind): Promise<void>;
  navigate(tab: TabKind, url: string, waitUntil?: 'load' | 'domcontentloaded' | 'networkidle'): Promise<void>;
  evaluate<T = unknown>(tab: TabKind, script: string, args?: unknown, timeoutMs?: number): Promise<T>;
  click(tab: TabKind, selector: string, timeoutMs?: number): Promise<void>;
  fill(tab: TabKind, selector: string, value: string, timeoutMs?: number): Promise<void>;
  select(tab: TabKind, selector: string, value: string, timeoutMs?: number): Promise<void>;
  wait(ms: number): Promise<void>;
  screenshot(tab: TabKind, fullPage?: boolean): Promise<string>;
  url(tab: TabKind): Promise<string>;
  status(text: string, jobId: string | null): void;
}

interface Pending { resolve: (r: CommandResult) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }

class Connection implements AgentSession {
  currentJobId: string | null = null;
  lastHeartbeat = Date.now();
  private pending = new Map<string, Pending>();

  constructor(readonly ws: WebSocket, readonly agentId: string, readonly storeId: string, readonly role: AgentRole, readonly version: string) {}

  send(msg: ServerToAgent): void {
    if (this.ws.readyState !== this.ws.OPEN) throw new AgentGoneError();
    this.ws.send(JSON.stringify(msg));
  }

  status(text: string, jobId: string | null): void {
    try { this.send({ kind: 'status', text, jobId }); } catch { /* ignore */ }
  }

  private run(command: AgentCommand, timeoutMs = config.commandTimeoutMs): Promise<CommandResult> {
    const env: CommandEnvelope = { kind: 'cmd', id: newId(), jobId: this.currentJobId, command };
    return new Promise<CommandResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(env.id);
        reject(new Error(`Ajan ${command.type} komutuna ${Math.round(timeoutMs / 1000)} sn içinde yanıt vermedi.`));
      }, timeoutMs);
      this.pending.set(env.id, { resolve, reject, timer });
      try { this.send(env); } catch (e) { clearTimeout(timer); this.pending.delete(env.id); reject(e as Error); }
    });
  }

  private async expectOk(command: AgentCommand, timeoutMs?: number): Promise<CommandResult> {
    const r = await this.run(command, timeoutMs);
    if (!r.ok) throw new Error(r.error || `Ajan komutu başarısız: ${command.type}`);
    return r;
  }

  handleResult(r: CommandResult): void {
    const p = this.pending.get(r.id);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(r.id);
    p.resolve(r);
  }

  failAll(reason: string): void {
    for (const [id, p] of this.pending) { clearTimeout(p.timer); p.reject(new AgentGoneError(reason)); this.pending.delete(id); }
  }

  async openTab(tab: TabKind, url?: string): Promise<void> { await this.expectOk({ type: 'open-tab', tab, url }); }
  async closeTab(tab: TabKind): Promise<void> { await this.expectOk({ type: 'close-tab', tab }); }
  async navigate(tab: TabKind, url: string, waitUntil?: 'load' | 'domcontentloaded' | 'networkidle'): Promise<void> { await this.expectOk({ type: 'navigate', tab, url, waitUntil }, 90_000); }
  async evaluate<T = unknown>(tab: TabKind, script: string, args?: unknown, timeoutMs = 30_000): Promise<T> {
    const r = await this.expectOk({ type: 'evaluate', tab, script, args, timeoutMs }, timeoutMs + 5_000);
    return r.value as T;
  }
  async click(tab: TabKind, selector: string, timeoutMs = 15_000): Promise<void> { await this.expectOk({ type: 'click', tab, selector, timeoutMs }, timeoutMs + 5_000); }
  async fill(tab: TabKind, selector: string, value: string, timeoutMs = 15_000): Promise<void> { await this.expectOk({ type: 'fill', tab, selector, value, timeoutMs }, timeoutMs + 5_000); }
  async select(tab: TabKind, selector: string, value: string, timeoutMs = 15_000): Promise<void> { await this.expectOk({ type: 'select', tab, selector, value, timeoutMs }, timeoutMs + 5_000); }
  async wait(ms: number): Promise<void> { await this.expectOk({ type: 'wait', ms }, ms + 5_000); }
  async screenshot(tab: TabKind, fullPage = false): Promise<string> { const r = await this.expectOk({ type: 'screenshot', tab, fullPage }); return r.image || ''; }
  async url(tab: TabKind): Promise<string> { const r = await this.expectOk({ type: 'url', tab }); return String(r.value || ''); }
}

type DisconnectHandler = (agentId: string, jobId: string | null) => Promise<void> | void;

class AgentHub {
  private connections = new Map<string, Connection>();
  private disconnectHandlers: DisconnectHandler[] = [];

  onDisconnect(h: DisconnectHandler): void { this.disconnectHandlers.push(h); }

  /**
   * Called after the token has been validated. `hello` must still arrive as
   * the first frame; it binds the connection to a machine id.
   */
  attach(ws: WebSocket, agent: { id: string; storeId: string; role: AgentRole; machineId: string | null }): void {
    let conn: Connection | null = null;
    const helloTimer = setTimeout(() => { if (!conn) ws.close(4001, 'hello bekleniyordu'); }, 10_000);

    ws.on('message', async (raw) => {
      let msg: AgentToServer;
      try { msg = JSON.parse(String(raw)); } catch { return; }
      if (!conn) {
        if (msg.kind !== 'hello') return;
        clearTimeout(helloTimer);
        if (msg.protocol !== PROTOCOL_VERSION) { ws.send(JSON.stringify({ kind: 'error', code: 'protocol', text: 'Ajan sürümü eski; güncelleyin.' })); ws.close(4002); return; }
        if (agent.machineId && msg.machineId !== agent.machineId) {
          ws.send(JSON.stringify({ kind: 'error', code: 'machine', text: 'Bu anahtar başka bir makineye bağlı.' }));
          ws.close(4003);
          return;
        }
        // Replace an older connection from the same agent (e.g. after a crash).
        const old = this.connections.get(agent.id);
        if (old) { old.failAll('Ajan yeniden bağlandı.'); try { old.ws.close(4004, 'replaced'); } catch { /* */ } }
        conn = new Connection(ws, agent.id, agent.storeId, agent.role, msg.version);
        this.connections.set(agent.id, conn);
        await prisma.agent.update({ where: { id: agent.id }, data: { version: msg.version, lastSeenAt: new Date(), machineId: agent.machineId ?? msg.machineId } });
        conn.send({ kind: 'welcome', agentId: agent.id, storeId: agent.storeId, role: agent.role, serverTime: new Date().toISOString(), heartbeatMs: config.heartbeatMs });
        panelHub.publish({ kind: 'agent.presence', storeId: agent.storeId, agentId: agent.id, online: true });
        logger.info({ agentId: agent.id, role: agent.role }, 'agent online');
        return;
      }
      if (msg.kind === 'result') conn.handleResult(msg);
      else if (msg.kind === 'heartbeat') { conn.lastHeartbeat = Date.now(); prisma.agent.update({ where: { id: agent.id }, data: { lastSeenAt: new Date() } }).catch(() => undefined); }
      else if (msg.kind === 'log') logger[msg.level === 'error' ? 'error' : msg.level === 'warn' ? 'warn' : 'info']({ agentId: agent.id }, `agent: ${msg.text}`);
    });

    const bye = async () => {
      clearTimeout(helloTimer);
      if (!conn) return;
      if (this.connections.get(agent.id) !== conn) return;
      this.connections.delete(agent.id);
      conn.failAll('Ajan bağlantısı koptu.');
      panelHub.publish({ kind: 'agent.presence', storeId: agent.storeId, agentId: agent.id, online: false });
      logger.info({ agentId: agent.id }, 'agent offline');
      for (const h of this.disconnectHandlers) { try { await h(agent.id, conn.currentJobId); } catch (e) { logger.error(e, 'disconnect handler'); } }
    };
    ws.on('close', bye);
    ws.on('error', bye);
  }

  isOnline(agentId: string): boolean { return this.connections.has(agentId); }
  currentJob(agentId: string): string | null { return this.connections.get(agentId)?.currentJobId ?? null; }
  get(agentId: string): Connection | undefined { return this.connections.get(agentId); }

  idleAgent(storeId: string, role: AgentRole): Connection | null {
    for (const c of this.connections.values()) if (c.storeId === storeId && c.role === role && !c.currentJobId) return c;
    return null;
  }

  /** Drop connections whose heartbeat stopped. Called by the scheduler tick. */
  reap(): void {
    const limit = config.heartbeatMs * 4;
    for (const c of this.connections.values()) {
      if (Date.now() - c.lastHeartbeat > limit) { try { c.ws.close(4005, 'heartbeat timeout'); } catch { /* */ } }
    }
  }
}

export const agentHub = new AgentHub();
