import { storeSettingsSchema, type StoreSettings, type StoreSettingsView } from '@dropallnight/shared';
import { prisma } from './db.js';
import { openSecret, sealSecret } from './crypto.js';

/** Settings as the server uses them, secrets decrypted. */
export async function loadSettings(storeId: string): Promise<StoreSettings> {
  const row = await prisma.storeSettings.findUnique({ where: { storeId } });
  const parsed = storeSettingsSchema.parse(safeJson(row?.json));
  if (row?.aiApiKeyEnc) parsed.ai.apiKey = openSecret(row.aiApiKeyEnc);
  if (parsed.sellerMailbox && row?.sellerMailPasswordEnc) parsed.sellerMailbox.password = openSecret(row.sellerMailPasswordEnc);
  if (parsed.sellerRunningMailbox && row?.srMailPasswordEnc) parsed.sellerRunningMailbox.password = openSecret(row.srMailPasswordEnc);
  return parsed;
}

export function toView(s: StoreSettings, flags: { ai: boolean; seller: boolean; sr: boolean }): StoreSettingsView {
  const { ai, sellerMailbox, sellerRunningMailbox, ...rest } = s;
  const { apiKey: _k, ...aiRest } = ai;
  const strip = (m: typeof sellerMailbox, has: boolean) => {
    if (!m) return null;
    const { password: _p, ...r } = m;
    return { ...r, hasPassword: has };
  };
  return { ...rest, ai: { ...aiRest, hasApiKey: flags.ai }, sellerMailbox: strip(sellerMailbox, flags.seller), sellerRunningMailbox: strip(sellerRunningMailbox, flags.sr) };
}

export async function loadSettingsView(storeId: string): Promise<StoreSettingsView> {
  const row = await prisma.storeSettings.findUnique({ where: { storeId } });
  const parsed = storeSettingsSchema.parse(safeJson(row?.json));
  return toView(parsed, { ai: !!row?.aiApiKeyEnc, seller: !!row?.sellerMailPasswordEnc, sr: !!row?.srMailPasswordEnc });
}

/** Deep-merge a partial update; secrets are peeled off and sealed separately. */
export async function saveSettings(storeId: string, patch: unknown): Promise<StoreSettingsView> {
  const row = await prisma.storeSettings.findUnique({ where: { storeId } });
  const current = safeJson(row?.json);
  const merged = deepMerge(current, patch);
  const parsed = storeSettingsSchema.parse(merged);
  const data: { json: string; aiApiKeyEnc?: string | null; sellerMailPasswordEnc?: string | null; srMailPasswordEnc?: string | null } = { json: '' };
  if (parsed.ai.apiKey !== undefined) { data.aiApiKeyEnc = parsed.ai.apiKey ? sealSecret(parsed.ai.apiKey) : null; delete parsed.ai.apiKey; }
  if (parsed.sellerMailbox?.password !== undefined) { data.sellerMailPasswordEnc = sealSecret(parsed.sellerMailbox.password); delete parsed.sellerMailbox.password; }
  if (parsed.sellerRunningMailbox?.password !== undefined) { data.srMailPasswordEnc = sealSecret(parsed.sellerRunningMailbox.password); delete parsed.sellerRunningMailbox.password; }
  // Removing a mailbox block drops its password.
  if (!parsed.sellerMailbox) data.sellerMailPasswordEnc = null;
  if (!parsed.sellerRunningMailbox) data.srMailPasswordEnc = null;
  data.json = JSON.stringify(parsed);
  const saved = await prisma.storeSettings.upsert({ where: { storeId }, create: { storeId, ...data }, update: data });
  return toView(parsed, { ai: !!saved.aiApiKeyEnc, seller: !!saved.sellerMailPasswordEnc, sr: !!saved.srMailPasswordEnc });
}

function safeJson(text: string | null | undefined): Record<string, unknown> {
  try { const v = JSON.parse(text || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function deepMerge(base: unknown, patch: unknown): unknown {
  if (!isObj(base) || !isObj(patch)) return patch === undefined ? base : patch;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) { delete out[k]; continue; }
    out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k], v) : v;
  }
  return out;
}
