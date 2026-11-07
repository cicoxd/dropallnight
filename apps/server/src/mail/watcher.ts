import { prisma } from '../db.js';
import { loadSettings } from '../settings.js';
import { fetchNewMails } from './imap.js';
import { handleMail, housekeeping } from './handlers.js';
import { logger } from '../logger.js';
import { config } from '../config.js';

/**
 * Polls every configured mailbox of every store once a minute. IMAP IDLE
 * would be nicer but one short poll per minute is robust across providers
 * and far below any rate limit.
 */
class MailWatcher {
  private timer: NodeJS.Timeout | null = null;
  private busy = new Set<string>();

  start(): void {
    if (this.timer || config.isTest) return;
    this.timer = setInterval(() => this.pollAll().catch(e => logger.error(e, 'mail poll')), 60_000);
    setTimeout(() => this.pollAll().catch(e => logger.error(e, 'mail poll')), 5_000);
  }

  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }

  async housekeeping(): Promise<void> { await housekeeping(); }

  /** Called after settings change; just polls that store soon. */
  async refresh(storeId: string): Promise<void> { setTimeout(() => this.pollStore(storeId).catch(() => undefined), 1_000); }

  async pollAll(): Promise<void> {
    const stores = await prisma.store.findMany({ select: { id: true } });
    for (const s of stores) await this.pollStore(s.id).catch(e => logger.warn({ err: e, storeId: s.id }, 'store poll failed'));
  }

  async pollStore(storeId: string): Promise<void> {
    if (this.busy.has(storeId)) return;
    this.busy.add(storeId);
    try {
      const settings = await loadSettings(storeId);
      for (const which of ['seller', 'sellerRunning'] as const) {
        const box = which === 'seller' ? settings.sellerMailbox : settings.sellerRunningMailbox;
        if (!box || !box.password) continue;
        const cursor = await prisma.mailCursor.findUnique({ where: { storeId_mailbox: { storeId, mailbox: which } } });
        const { mails, uidValidity, reset } = await fetchNewMails(box, cursor?.lastUid ?? 0, cursor?.uidValidity ?? 0);
        let lastUid = reset ? 0 : cursor?.lastUid ?? 0;
        for (const m of mails) {
          try { await handleMail(storeId, which, { subject: m.subject, text: m.text, from: m.from, date: m.date, messageId: m.messageId }); }
          catch (e) { logger.error({ err: e, uid: m.uid }, 'mail handler failed'); }
          lastUid = Math.max(lastUid, m.uid);
        }
        await prisma.mailCursor.upsert({ where: { storeId_mailbox: { storeId, mailbox: which } }, create: { storeId, mailbox: which, lastUid, uidValidity }, update: { lastUid, uidValidity } });
        if (mails.length) logger.info({ storeId, which, count: mails.length }, 'mails processed');
      }
    } finally {
      this.busy.delete(storeId);
    }
  }
}

export const mailWatcher = new MailWatcher();
