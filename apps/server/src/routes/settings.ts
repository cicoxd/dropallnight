import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ZodError } from 'zod';
import { requireStoreMember } from '../auth/guards.js';
import { loadSettings, loadSettingsView, saveSettings } from '../settings.js';
import { validation } from '../errors.js';
import { audit } from '../audit.js';
import { testMailbox } from '../mail/imap.js';
import { mailWatcher } from '../mail/watcher.js';

export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/stores/:storeId/settings', { preHandler: requireStoreMember('viewer') }, async (req) => {
    const { storeId } = req.params as { storeId: string };
    return loadSettingsView(storeId);
  });

  app.put('/api/stores/:storeId/settings', { preHandler: requireStoreMember('admin') }, async (req) => {
    const { storeId } = req.params as { storeId: string };
    if (!req.body || typeof req.body !== 'object') throw validation('Gövde bir nesne olmalı.');
    try {
      const view = await saveSettings(storeId, req.body);
      await audit('settings.update', { userId: req.userId, storeId, ip: req.ip, detail: Object.keys(req.body as object) });
      mailWatcher.refresh(storeId).catch(() => undefined);
      return view;
    } catch (e) {
      if (e instanceof ZodError) throw validation('Ayarlar geçersiz.', e.flatten());
      throw e;
    }
  });

  app.post('/api/stores/:storeId/settings/test-mailbox', { preHandler: requireStoreMember('admin') }, async (req) => {
    const { storeId } = req.params as { storeId: string };
    const body = z.object({ which: z.enum(['seller', 'sellerRunning']) }).safeParse(req.body);
    if (!body.success) throw validation('which gerekli.');
    const settings = await loadSettings(storeId);
    const box = body.data.which === 'seller' ? settings.sellerMailbox : settings.sellerRunningMailbox;
    if (!box || !box.password) return { ok: false, message: 'Posta kutusu ayarlanmamış.' };
    return testMailbox(box);
  });
}
