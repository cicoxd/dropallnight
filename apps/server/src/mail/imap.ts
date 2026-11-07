import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import type { MailboxSettings } from '@dropallnight/shared';
import { logger } from '../logger.js';

export interface FetchedMail {
  uid: number;
  messageId: string | null;
  subject: string;
  from: string;
  date: Date;
  text: string;
}

function client(box: MailboxSettings): ImapFlow {
  return new ImapFlow({
    host: box.host,
    port: box.port,
    secure: box.secure,
    auth: { user: box.user, pass: box.password || '' },
    logger: false,
    emitLogs: false,
  });
}

export async function testMailbox(box: MailboxSettings): Promise<{ ok: boolean; message: string }> {
  const c = client(box);
  try {
    await c.connect();
    const lock = await c.getMailboxLock(box.folder || 'INBOX');
    try {
      const status = await c.status(box.folder || 'INBOX', { messages: true });
      return { ok: true, message: `Bağlantı başarılı. ${status ? status.messages ?? 0 : 0} ileti görülüyor.` };
    } finally { lock.release(); }
  } catch (e) {
    return { ok: false, message: `Bağlanılamadı: ${(e as Error).message}` };
  } finally {
    try { await c.logout(); } catch { /* */ }
  }
}

/**
 * Fetches mails with UID > lastUid. Returns the mails and the mailbox's
 * UIDVALIDITY so the caller can reset its cursor when the box was recreated.
 */
export async function fetchNewMails(box: MailboxSettings, lastUid: number, uidValidity: number, limit = 200): Promise<{ mails: FetchedMail[]; uidValidity: number; reset: boolean }> {
  const c = client(box);
  const mails: FetchedMail[] = [];
  let validity = uidValidity;
  let reset = false;
  try {
    await c.connect();
    const lock = await c.getMailboxLock(box.folder || 'INBOX');
    try {
      const mb = c.mailbox;
      validity = typeof mb === 'object' && mb ? Number(mb.uidValidity ?? 0) : 0;
      if (uidValidity && validity && validity !== uidValidity) { reset = true; lastUid = 0; }
      if (lastUid === 0) {
        // First run: do not replay the whole mailbox; start from the last 20 mails.
        const uids = await c.search({ all: true }, { uid: true });
        const list = Array.isArray(uids) ? uids : [];
        lastUid = list.length > 20 ? list[list.length - 21]! : 0;
      }
      let count = 0;
      for await (const msg of c.fetch({ uid: `${lastUid + 1}:*` }, { uid: true, envelope: true, source: true }, { uid: true })) {
        if (msg.uid <= lastUid) continue;
        if (++count > limit) break;
        let text = '';
        try { const parsed = await simpleParser(msg.source!); text = parsed.text || (typeof parsed.html === 'string' ? parsed.html.replace(/<[^>]+>/g, ' ') : ''); } catch { /* keep empty */ }
        mails.push({
          uid: msg.uid,
          messageId: msg.envelope?.messageId ?? null,
          subject: msg.envelope?.subject ?? '',
          from: msg.envelope?.from?.map(a => `${a.name ?? ''} <${a.address ?? ''}>`).join(', ') ?? '',
          date: msg.envelope?.date ? new Date(msg.envelope.date) : new Date(),
          text: text.slice(0, 20_000),
        });
      }
    } finally { lock.release(); }
  } catch (e) {
    logger.warn({ err: e, host: box.host, user: box.user }, 'imap fetch failed');
    throw e;
  } finally {
    try { await c.logout(); } catch { /* */ }
  }
  mails.sort((a, b) => a.uid - b.uid);
  return { mails, uidValidity: validity, reset };
}
