import { loadSettings } from './settings.js';
import { logger } from './logger.js';

/** Optional Discord webhook per store. Never throws. */
export async function notifyStore(storeId: string, text: string): Promise<void> {
  try {
    const s = await loadSettings(storeId);
    const url = s.notifications.discordWebhook;
    if (!url) return;
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text.slice(0, 1900), allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(8_000),
      redirect: 'error',
    });
  } catch (e) {
    logger.warn({ err: e }, 'discord notify failed');
  }
}
