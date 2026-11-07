import 'dotenv/config';
import { randomBytes } from 'node:crypto';

function env(name: string, fallback?: string): string {
  const v = process.env[name];
  if (v !== undefined && v !== '') return v;
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing env ${name}`);
}

const isTest = process.env.NODE_ENV === 'test' || !!process.env.VITEST;

/** Dev/test fall back to ephemeral secrets so the server boots without a .env; production must set them. */
function secret(name: string, bytes: number): string {
  const v = process.env[name];
  if (v) return v;
  if (process.env.NODE_ENV === 'production') throw new Error(`Missing env ${name}`);
  return randomBytes(bytes).toString('base64');
}

export const config = {
  isTest,
  port: Number(env('PORT', '4000')),
  host: env('HOST', '0.0.0.0'),
  logLevel: env('LOG_LEVEL', isTest ? 'silent' : 'info'),
  corsOrigin: env('CORS_ORIGIN', 'http://localhost:5173'),
  jwtSecret: secret('JWT_SECRET', 48),
  masterKey: secret('MASTER_KEY', 32),
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
  version: '0.1.0',
  accessTokenTtlSec: 15 * 60,
  refreshTokenTtlSec: 30 * 24 * 3600,
  agentLoginTtlSec: 10 * 60,
  heartbeatMs: 15_000,
  commandTimeoutMs: 60_000,
};
