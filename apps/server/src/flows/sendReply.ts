/**
 * Seller-agent flow: type an approved draft into Seller Central's
 * buyer-messages page.
 *
 * BEST EFFORT, UNVERIFIED: Seller Central's messaging UI selectors below
 * are educated guesses and must be checked on a real account before this
 * is trusted. Any failure puts the thread back to `drafted` with a note.
 */
import type { Job } from '@prisma/client';
import { prisma } from '../db.js';
import type { AgentSession } from '../ws/agentHub.js';
import { panelHub } from '../ws/panelHub.js';
import { newId } from '../crypto.js';
import { asyncScript } from './scripts/common.js';
import { logger } from '../logger.js';

const MESSAGES_URL = (orderId: string) => `https://sellercentral.amazon.co.uk/messaging/inbox?orderId=${encodeURIComponent(orderId)}`;

const composeScript = asyncScript(`
  const end = Date.now() + 30000;
  let box = null;
  while (Date.now() < end && !box) {
    box = one('textarea[name="message"], textarea#message, textarea[aria-label*="message" i], div[contenteditable="true"][role="textbox"]');
    if (!box) await delay(300);
  }
  if (!box) return { ok: false, reason: 'Mesaj kutusu bulunamadı.' };
  if (box.tagName === 'TEXTAREA') writeValue(box, args.body); else { box.focus(); box.textContent = args.body; box.dispatchEvent(new InputEvent('input', { bubbles: true })); }
  const send = all('button, input[type="submit"]').find(b => /^(send|send message|gönder)$/i.test((b.value || b.textContent || '').trim()));
  if (!send) return { ok: false, reason: 'Gönder düğmesi bulunamadı.' };
  return { ok: true, hasSend: true };
`);

const sendScript = asyncScript(`
  const send = all('button, input[type="submit"]').find(b => /^(send|send message|gönder)$/i.test((b.value || b.textContent || '').trim()));
  if (!send || send.disabled) return { ok: false, reason: 'Gönder düğmesi hazır değil.' };
  send.click();
  await delay(2500);
  const stillThere = all('textarea[name="message"], textarea#message').some(t => t.value && t.value.trim().length > 0);
  return { ok: !stillThere, reason: stillThere ? 'Mesaj gönderildikten sonra kutu boşalmadı; gönderim doğrulanamadı.' : '' };
`);

export async function runSendReply(job: Job, agent: AgentSession): Promise<void> {
  if (!job.threadId) throw new Error('İşte mesaj yok.');
  const thread = await prisma.customerThread.findUniqueOrThrow({ where: { id: job.threadId } });
  const body = thread.draft?.trim();
  const back = async (reason: string) => {
    await prisma.customerThread.update({ where: { id: thread.id }, data: { status: 'drafted', draftReasoning: `Gönderilemedi: ${reason}` } });
    await prisma.job.update({ where: { id: job.id }, data: { status: 'failed', note: reason.slice(0, 500), lockedByAgentId: null } });
    panelHub.publish({ kind: 'thread.updated', storeId: thread.storeId, threadId: thread.id });
  };
  if (!body) { await back('Taslak boş.'); return; }
  if (!thread.ukOrderId) { await back('Sipariş numarası olmayan mesajlar otomatik gönderilemez.'); return; }
  try {
    agent.status(`Mesaj gönderiliyor: ${thread.ukOrderId}`, job.id);
    await agent.openTab('seller', MESSAGES_URL(thread.ukOrderId));
    const composed = await agent.evaluate<{ ok: boolean; reason?: string }>('seller', composeScript, { body }, 40_000);
    if (!composed.ok) { await back(composed.reason || 'Mesaj yazılamadı.'); return; }
    await prisma.job.update({ where: { id: job.id }, data: { stage: 'sending', note: 'Gönder tıklanıyor; tekrar denenmeyecek.' } });
    const sent = await agent.evaluate<{ ok: boolean; reason?: string }>('seller', sendScript, {}, 20_000);
    if (!sent.ok) { await back(sent.reason || 'Gönderim doğrulanamadı.'); return; }
    await prisma.customerMessage.create({ data: { id: newId(), threadId: thread.id, direction: 'out', author: 'ai', body } });
    await prisma.customerThread.update({ where: { id: thread.id }, data: { status: 'sent', draft: null } });
    await prisma.job.update({ where: { id: job.id }, data: { status: 'done', note: 'Gönderildi', lockedByAgentId: null } });
    panelHub.publish({ kind: 'thread.updated', storeId: thread.storeId, threadId: thread.id });
  } catch (e) {
    logger.warn({ err: e, threadId: thread.id }, 'send reply failed');
    await back((e as Error).message);
  }
}
