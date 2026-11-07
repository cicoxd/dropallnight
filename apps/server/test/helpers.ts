import { prisma } from '../src/db.js';
import { newId, hashPassword } from '../src/crypto.js';
import { defaultStoreSettings, type StoreSettings } from '@dropallnight/shared';

export async function makeUserAndStore(opts: { email?: string; settings?: Partial<StoreSettings> } = {}) {
  const user = await prisma.user.create({ data: { id: newId(), email: opts.email ?? `${newId()}@test.local`, name: 'Tester', passwordHash: await hashPassword('password123') } });
  const settings = { ...defaultStoreSettings(), ...opts.settings };
  const store = await prisma.store.create({ data: { id: newId(), name: 'Test Store', label: 'Test', members: { create: { userId: user.id, role: 'owner' } }, settings: { create: { json: JSON.stringify(settings) } } } });
  return { user, store, settings };
}
