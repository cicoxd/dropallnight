import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import * as z from 'zod/v4';
import { prisma } from '../db.js';
import { loadSettings } from '../settings.js';
import { config } from '../config.js';
import { panelHub } from '../ws/panelHub.js';
import { logger } from '../logger.js';
import { toOrder } from '../serialize.js';
import { enqueueJob } from '../jobs/jobs.js';

export const ReplySchema = z.object({
  kind: z.enum(['order', 'shipping', 'return', 'product', 'other']),
  needsHuman: z.boolean().describe('true when the facts given are not enough to answer truthfully'),
  reply: z.string().describe('The full customer-facing reply, or an empty string when needsHuman is true'),
  reasoning: z.string().describe('One or two sentences for the store owner explaining the reply'),
});
export type ReplyDraft = z.infer<typeof ReplySchema>;

const SYSTEM_RULES = `You write customer-support replies for a small Amazon UK seller. The messages you answer arrive through Amazon's buyer-seller messaging, sometimes relayed by Amazon Customer Service.

Rules you never break:
- Only state facts that appear in the ORDER RECORD block of the user message. If the record does not contain something (a tracking number, a date, a carrier), do not invent it and do not imply it.
- Never say something has happened when the record shows it has not. "Dispatched" means the record has a shippedAt date. "Delivered" means status is delivered. If the parcel has not left yet, say it is being prepared and give the promised dispatch window only if present.
- Never promise refunds, replacements, compensation or delivery dates that are not in the record. If a customer asks for one of those and the record does not settle it, set needsHuman to true and explain why in reasoning.
- Returns: you may explain that a return can be requested through the Amazon order page; never confirm receipt of a return unless the record says the return arrived.
- British English, calm and warm, no exclamation marks, short paragraphs. Open with "Dear Customer," and finish with the SIGNATURE block exactly as given.
- Do not mention internal tools, warehouses in the US, SellerRunning, Comfyship, suppliers, or that the item is drop-shipped. Say "our logistics partner" if a carrier handoff must be explained.
- Reply in English unless the customer wrote in another language.
- Classify the thread: order (where is it / status), shipping (tracking, carrier, customs), return (return or refund), product (item questions), other.`;

function client(apiKey: string): Anthropic {
  return new Anthropic({ apiKey, timeout: 120_000 });
}

/** Builds the context block from the thread and its order. */
async function buildContext(threadId: string) {
  const thread = await prisma.customerThread.findUniqueOrThrow({ where: { id: threadId }, include: { messages: { orderBy: { at: 'asc' } } } });
  const order = thread.ukOrderId ? await prisma.order.findUnique({ where: { storeId_ukOrderId: { storeId: thread.storeId, ukOrderId: thread.ukOrderId } } }) : null;
  const ret = thread.ukOrderId ? await prisma.returnCase.findFirst({ where: { storeId: thread.storeId, ukOrderId: thread.ukOrderId } }) : null;
  const record = order ? (() => {
    const o = toOrder(order);
    return {
      ukOrderId: o.ukOrderId, status: o.status, title: o.title, quantity: o.quantity,
      purchasedAt: o.usOrderId ? o.createdAt : null,
      promisedDeliveryToCustomer: o.deliverByUK, shippedAt: o.shippedAt,
      carrier: o.carrier, trackingNumber: o.trackingNumber, trackingUrl: o.trackingUrl,
      warehouseArrivedAt: o.warehouseArrivedAt,
      returnCase: ret ? { status: ret.status, authorisedAt: ret.authorisedAt.toISOString(), arrivedAt: ret.arrivedAt?.toISOString() ?? null } : null,
    };
  })() : { ukOrderId: thread.ukOrderId, note: 'No order record found for this thread.' };
  const transcript = thread.messages.map((m: { at: Date; direction: string; author: string; body: string }) => `[${m.at.toISOString()}] ${m.direction === 'in' ? (m.author === 'amazon' ? 'AMAZON CUSTOMER SERVICE' : 'CUSTOMER') : 'STORE'}:\n${m.body}`).join('\n\n');
  return { thread, record, transcript };
}

/**
 * Generates (or regenerates) the AI draft for a thread and stores it.
 * With `ai.autoSend` on and no human needed, queues the send job.
 */
export async function draftReply(threadId: string): Promise<ReplyDraft | null> {
  const { thread, record, transcript } = await buildContext(threadId);
  const settings = await loadSettings(thread.storeId);
  const apiKey = settings.ai.apiKey || config.anthropicApiKey;
  if (!apiKey) {
    await prisma.customerThread.update({ where: { id: threadId }, data: { draftReasoning: 'AI anahtarı ayarlanmamış; taslak üretilemedi.' } });
    panelHub.publish({ kind: 'thread.updated', storeId: thread.storeId, threadId });
    return null;
  }
  const persona = `STORE NAME: ${settings.ai.storeDisplayName || 'the store'}\nSIGNATURE:\n${settings.ai.signature}`;
  const user = `ORDER RECORD:\n${JSON.stringify(record, null, 2)}\n\nTHREAD SUBJECT: ${thread.subject}\n\nCONVERSATION SO FAR:\n${transcript}\n\nWrite the next reply from the store.`;

  const anthropic = client(apiKey);
  let draft: ReplyDraft | null = null;
  try {
    const response = await anthropic.beta.messages.parse({
      model: settings.ai.model || 'claude-opus-5-5',
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [
        { type: 'text', text: SYSTEM_RULES, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: persona },
      ],
      messages: [{ role: 'user', content: user }],
      output_format: betaZodOutputFormat(ReplySchema),
    });
    if (response.stop_reason === 'refusal') {
      draft = { kind: 'other', needsHuman: true, reply: '', reasoning: 'Model bu mesaja yanıt üretmeyi reddetti; elle yanıtlayın.' };
    } else {
      draft = response.parsed_output ?? null;
    }
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) draft = { kind: 'other', needsHuman: true, reply: '', reasoning: 'AI anahtarı geçersiz.' };
    else if (e instanceof Anthropic.RateLimitError) draft = { kind: 'other', needsHuman: true, reply: '', reasoning: 'AI hız sınırı; biraz sonra yeniden deneyin.' };
    else if (e instanceof Anthropic.APIError) draft = { kind: 'other', needsHuman: true, reply: '', reasoning: `AI hatası: ${e.message}` };
    else throw e;
    logger.warn({ err: e }, 'ai draft error');
  }
  if (!draft) return null;
  await prisma.customerThread.update({
    where: { id: threadId },
    data: { kind: draft.kind, draft: draft.needsHuman ? null : draft.reply, draftReasoning: draft.reasoning, status: draft.needsHuman ? 'open' : 'drafted' },
  });
  panelHub.publish({ kind: 'thread.updated', storeId: thread.storeId, threadId });
  if (!draft.needsHuman && settings.ai.autoSend) await enqueueJob({ storeId: thread.storeId, kind: 'send-reply', role: 'seller', threadId });
  return draft;
}
