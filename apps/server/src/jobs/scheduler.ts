import { prisma } from '../db.js';
import { agentHub } from '../ws/agentHub.js';
import { logger } from '../logger.js';
import { runPurchase } from '../flows/purchase.js';
import { runSendReply } from '../flows/sendReply.js';
import { logOrder, setOrder } from '../orders.js';
import { panelHub } from '../ws/panelHub.js';
import { mailWatcher } from '../mail/watcher.js';

/**
 * Hands queued jobs to idle agents and runs housekeeping once a minute.
 * One job per agent at a time; the flow owns the agent until it returns.
 */
class Scheduler {
  private timer: NodeJS.Timeout | null = null;
  private lastMinute = 0;
  private dispatching = false;

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick().catch(e => logger.error(e, 'scheduler tick')), 5_000);
    agentHub.onDisconnect(async (agentId, jobId) => {
      if (!jobId) return;
      const job = await prisma.job.findUnique({ where: { id: jobId } });
      if (!job || !['running', 'waiting'].includes(job.status)) return;
      await prisma.job.update({ where: { id: jobId }, data: { status: 'failed', note: 'Ajan bağlantısı koptu.', lockedByAgentId: null } });
      if (job.orderId) {
        await setOrder(job.orderId, { status: 'needs_attention', stageNote: 'Ajan bağlantısı iş sırasında koptu. Durumu kontrol edip yeniden deneyin.' });
        await logOrder(job.orderId, 'Ajan bağlantısı koptu; iş durduruldu.', 'error');
      }
      if (job.threadId) {
        await prisma.customerThread.update({ where: { id: job.threadId }, data: { status: 'drafted' } });
        panelHub.publish({ kind: 'thread.updated', storeId: job.storeId, threadId: job.threadId });
      }
      logger.warn({ agentId, jobId }, 'job failed: agent disconnected');
    });
  }

  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }

  async tick(): Promise<void> {
    agentHub.reap();
    await this.dispatch();
    const minute = Math.floor(Date.now() / 60_000);
    if (minute !== this.lastMinute) {
      this.lastMinute = minute;
      await mailWatcher.housekeeping();
    }
  }

  async dispatch(): Promise<void> {
    if (this.dispatching) return;
    this.dispatching = true;
    try {
      const queued = await prisma.job.findMany({ where: { status: 'queued' }, orderBy: { createdAt: 'asc' }, take: 50 });
      for (const job of queued) {
        const agent = agentHub.idleAgent(job.storeId, job.role as 'buyer' | 'seller');
        if (!agent) continue;
        agent.currentJobId = job.id;
        await prisma.job.update({ where: { id: job.id }, data: { status: 'running', lockedByAgentId: agent.agentId, attempts: { increment: 1 } } });
        panelHub.publish({ kind: 'agent.presence', storeId: job.storeId, agentId: agent.agentId, online: true });
        void this.execute(job.id, agent);
      }
    } finally {
      this.dispatching = false;
    }
  }

  private async execute(jobId: string, agent: ReturnType<typeof agentHub.idleAgent> & object): Promise<void> {
    const job = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });
    try {
      if (job.kind === 'purchase') await runPurchase(job, agent);
      else if (job.kind === 'send-reply') await runSendReply(job, agent);
      else await prisma.job.update({ where: { id: jobId }, data: { status: 'failed', note: 'Bilinmeyen iş türü.' } });
    } catch (e) {
      logger.error(e, 'job crashed');
      await prisma.job.update({ where: { id: jobId }, data: { status: 'failed', note: String((e as Error).message).slice(0, 500), lockedByAgentId: null } }).catch(() => undefined);
    } finally {
      if (agent.currentJobId === jobId) agent.currentJobId = null;
      agent.status('Beklemede', null);
      panelHub.publish({ kind: 'agent.presence', storeId: job.storeId, agentId: agent.agentId, online: agentHub.isOnline(agent.agentId) });
    }
  }
}

export const scheduler = new Scheduler();
