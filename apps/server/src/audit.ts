import { prisma } from './db.js';

export async function audit(action: string, opts: { userId?: string | null; storeId?: string | null; ip?: string | null; detail?: unknown } = {}): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        action,
        userId: opts.userId ?? null,
        storeId: opts.storeId ?? null,
        ip: opts.ip ?? null,
        detail: JSON.stringify(opts.detail ?? {}),
      },
    });
  } catch {
    /* auditing must never break the request */
  }
}
