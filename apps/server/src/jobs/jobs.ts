import type { AgentRole } from '@dropallnight/shared';
import { prisma } from '../db.js';
import { newId } from '../crypto.js';

export type JobKind = 'purchase' | 'send-reply' | 'track';
export type JobStatus = 'queued' | 'running' | 'waiting' | 'done' | 'failed' | 'stopped';

export async function enqueueJob(input: { storeId: string; kind: JobKind; role: AgentRole; orderId?: string | null; threadId?: string | null; payload?: Record<string, unknown> }) {
  // One live job per order/thread at a time.
  const live = await prisma.job.findFirst({
    where: { storeId: input.storeId, kind: input.kind, status: { in: ['queued', 'running', 'waiting'] }, ...(input.orderId ? { orderId: input.orderId } : {}), ...(input.threadId ? { threadId: input.threadId } : {}) },
  });
  if (live) return live;
  return prisma.job.create({
    data: { id: newId(), storeId: input.storeId, kind: input.kind, role: input.role, orderId: input.orderId ?? null, threadId: input.threadId ?? null, status: 'queued', payload: JSON.stringify(input.payload ?? {}) },
  });
}

export async function patchJobPayload(jobId: string, patch: Record<string, unknown>) {
  const job = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });
  const payload = { ...safe(job.payload), ...patch };
  return prisma.job.update({ where: { id: jobId }, data: { payload: JSON.stringify(payload) } });
}

export const readPayload = (job: { payload: string }): Record<string, unknown> => safe(job.payload);

function safe(text: string): Record<string, unknown> {
  try { const v = JSON.parse(text || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
