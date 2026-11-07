import { logger } from './logger.js';

let cached: { rate: number; at: number } | null = { rate: 1.27, at: 0 };

/** GBP→USD, refreshed at most once a day; falls back to the last known rate. */
export async function gbpToUsd(): Promise<number> {
  if (cached && Date.now() - cached.at < 24 * 3600_000) return cached.rate;
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/GBP', { signal: AbortSignal.timeout(8_000) });
    const j = (await r.json()) as { rates?: { USD?: number } };
    const rate = Number(j.rates?.USD);
    if (Number.isFinite(rate) && rate > 0.5 && rate < 3) { cached = { rate, at: Date.now() }; return rate; }
  } catch (e) {
    logger.warn({ err: e }, 'fx fetch failed; using cached rate');
  }
  return cached?.rate ?? 1.27;
}

export function __setFxForTests(rate: number): void { cached = { rate, at: Date.now() }; }
