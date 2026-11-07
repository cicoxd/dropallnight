import type { WebSocket } from 'ws';
import type { PanelEvent } from '@dropallnight/shared';
import { prisma } from '../db.js';

interface PanelClient { ws: WebSocket; userId: string; storeId: string | null }

/**
 * Panel sockets. A client subscribes to one store at a time; the server
 * checks membership on every subscribe so a leaked token cannot listen to
 * another user's store.
 */
class PanelHub {
  private clients = new Set<PanelClient>();

  attach(ws: WebSocket, userId: string): void {
    const client: PanelClient = { ws, userId, storeId: null };
    this.clients.add(client);
    ws.on('message', async (raw) => {
      let msg: { kind?: string; storeId?: string };
      try { msg = JSON.parse(String(raw)); } catch { return; }
      if (msg.kind === 'subscribe' && typeof msg.storeId === 'string') {
        const member = await prisma.storeMember.findUnique({ where: { storeId_userId: { storeId: msg.storeId, userId } } });
        client.storeId = member ? msg.storeId : null;
        ws.send(JSON.stringify({ kind: 'subscribed', storeId: client.storeId }));
      } else if (msg.kind === 'ping') {
        ws.send(JSON.stringify({ kind: 'pong' }));
      }
    });
    ws.on('close', () => this.clients.delete(client));
    ws.on('error', () => this.clients.delete(client));
  }

  publish(event: PanelEvent): void {
    const payload = JSON.stringify(event);
    for (const c of this.clients) {
      if (c.storeId === event.storeId && c.ws.readyState === c.ws.OPEN) {
        try { c.ws.send(payload); } catch { /* dropped */ }
      }
    }
  }

  get size(): number { return this.clients.size; }
}

export const panelHub = new PanelHub();
