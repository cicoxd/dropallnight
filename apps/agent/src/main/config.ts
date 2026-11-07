import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import type { AgentRole } from '@dropallnight/shared';

export interface Pairing {
  storeId: string;
  storeName: string;
  role: AgentRole;
  agentName: string;
  /** base64 of safeStorage.encryptString(agentToken) */
  tokenEnc: string;
  pairedAt: string;
}

export interface DeviceConfig {
  serverUrl: string;
  machineSeed: string;
  pairing: Pairing | null;
}

const DEFAULT_SERVER = process.env.DAN_SERVER_URL || 'http://localhost:4000';

function file(): string {
  return path.join(app.getPath('userData'), 'device.json');
}

export function chromeProfileDir(): string {
  return path.join(app.getPath('userData'), 'chrome-profile');
}

export function load(): DeviceConfig {
  let raw: Partial<DeviceConfig> = {};
  try { raw = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { /* first run */ }
  const cfg: DeviceConfig = {
    serverUrl: typeof raw.serverUrl === 'string' && raw.serverUrl ? raw.serverUrl : DEFAULT_SERVER,
    machineSeed: typeof raw.machineSeed === 'string' && raw.machineSeed ? raw.machineSeed : crypto.randomBytes(16).toString('hex'),
    pairing: raw.pairing && typeof raw.pairing.tokenEnc === 'string' ? raw.pairing : null,
  };
  if (!raw.machineSeed) save(cfg);
  return cfg;
}

export function save(cfg: DeviceConfig): void {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(cfg, null, 2), { mode: 0o600 });
}

/** Stable per-machine id. Changes if the OS user or hostname changes, which is intended. */
export function machineId(cfg: DeviceConfig): string {
  const user = (() => { try { return os.userInfo().username; } catch { return 'unknown'; } })();
  return crypto.createHash('sha256').update(`${os.hostname()}|${user}|${cfg.machineSeed}`).digest('hex');
}

export function sealToken(token: string): string {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Bu makinede güvenli depolama kullanılamıyor.');
  return safeStorage.encryptString(token).toString('base64');
}

export function openToken(enc: string): string {
  return safeStorage.decryptString(Buffer.from(enc, 'base64'));
}
