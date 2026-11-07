import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { PanelEvent } from '@dropallnight/shared';
import { MOCK, tokens } from './api';

/** Keeps the panel in sync with the server: every event invalidates the queries it touches. */
export function useLive(storeId: string | undefined) {
  const qc = useQueryClient();
  useEffect(() => {
    if (MOCK || !storeId) return;
    const t = tokens.get();
    if (!t) return;
    let ws: WebSocket | null = null;
    let closed = false;
    let attempt = 0;
    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${location.host}/ws/panel?token=${encodeURIComponent(t.accessToken)}`);
      ws.onopen = () => { attempt = 0; ws?.send(JSON.stringify({ kind: 'subscribe', storeId })); };
      ws.onmessage = (m) => {
        let ev: PanelEvent; try { ev = JSON.parse(m.data); } catch { return; }
        if (ev.storeId !== storeId) return;
        switch (ev.kind) {
          case 'order.updated': case 'order.event': qc.invalidateQueries({ queryKey: ['orders', storeId] }); qc.invalidateQueries({ queryKey: ['order', storeId, ev.orderId] }); qc.invalidateQueries({ queryKey: ['summary', storeId] }); break;
          case 'agent.presence': qc.invalidateQueries({ queryKey: ['agents', storeId] }); break;
          case 'thread.updated': qc.invalidateQueries({ queryKey: ['threads', storeId] }); break;
          case 'return.updated': qc.invalidateQueries({ queryKey: ['returns', storeId] }); break;
          case 'summary.changed': qc.invalidateQueries({ queryKey: ['summary', storeId] }); break;
        }
      };
      ws.onclose = () => { if (closed) return; attempt += 1; setTimeout(connect, Math.min(30000, 1000 * 2 ** attempt)); };
    };
    connect();
    return () => { closed = true; ws?.close(); };
  }, [storeId, qc]);
}
