/**
 * Agent ⇄ server protocol over one WebSocket.
 *
 * The agent is a remote browser and nothing more. It knows how to open a
 * tab, navigate, run a script the server hands it, click, type and take
 * a screenshot. Every decision — which page, which selector, which value,
 * whether to buy — is made on the server and sent as a command. The agent
 * never stores scripts on disk.
 */

export const PROTOCOL_VERSION = 1;

export type TabKind = 'source' | 'amazon' | 'comfy' | 'seller' | 'scratch';

export type AgentCommand =
  | { type: 'open-tab'; tab: TabKind; url?: string }
  | { type: 'close-tab'; tab: TabKind }
  | { type: 'navigate'; tab: TabKind; url: string; waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' }
  | { type: 'evaluate'; tab: TabKind; script: string; args?: unknown; timeoutMs?: number }
  | { type: 'click'; tab: TabKind; selector: string; timeoutMs?: number }
  | { type: 'fill'; tab: TabKind; selector: string; value: string; timeoutMs?: number }
  | { type: 'select'; tab: TabKind; selector: string; value: string; timeoutMs?: number }
  | { type: 'wait'; ms: number }
  | { type: 'screenshot'; tab: TabKind; fullPage?: boolean }
  | { type: 'url'; tab: TabKind }
  | { type: 'ping' };

export interface CommandEnvelope {
  kind: 'cmd';
  id: string;
  jobId: string | null;
  command: AgentCommand;
}

export interface CommandResult {
  kind: 'result';
  id: string;
  ok: boolean;
  value?: unknown;
  error?: string;
  /** base64 png, only for screenshot */
  image?: string;
  tookMs: number;
}

export interface AgentHello {
  kind: 'hello';
  protocol: number;
  version: string;
  machineId: string;
  os: string;
  /** Random per-connection nonce; the server signs it so a replayed hello fails. */
  nonce: string;
}

export interface ServerWelcome {
  kind: 'welcome';
  agentId: string;
  storeId: string;
  role: 'buyer' | 'seller';
  serverTime: string;
  heartbeatMs: number;
}

export interface AgentHeartbeat { kind: 'heartbeat'; at: number; chromeOk: boolean; tabs: TabKind[] }
export interface AgentLog { kind: 'log'; level: 'info' | 'warn' | 'error'; text: string }
export interface ServerStatus { kind: 'status'; text: string; jobId: string | null }
export interface ServerError { kind: 'error'; code: string; text: string }

export type AgentToServer = AgentHello | CommandResult | AgentHeartbeat | AgentLog;
export type ServerToAgent = ServerWelcome | CommandEnvelope | ServerStatus | ServerError;

/** Events pushed to the web panel over its own socket. */
export type PanelEvent =
  | { kind: 'order.updated'; storeId: string; orderId: string }
  | { kind: 'order.event'; storeId: string; orderId: string; eventId: number }
  | { kind: 'agent.presence'; storeId: string; agentId: string; online: boolean }
  | { kind: 'thread.updated'; storeId: string; threadId: string }
  | { kind: 'return.updated'; storeId: string; returnId: string }
  | { kind: 'summary.changed'; storeId: string };
