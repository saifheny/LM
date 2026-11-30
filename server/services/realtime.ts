import type http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { v4 as uuid } from 'uuid';
import { liveEngine } from '../liveEngine.ts';

const wsClients = new Set<WebSocket>();
const wsMeta = new Map<WebSocket, { clientId: string; userId?: string; isAlive: boolean }>();

export function getWsClientCount(): number {
  return wsClients.size;
}

export function broadcast(event: string, payload: unknown): void {
  const frame = JSON.stringify({ event, payload, ts: Date.now() });
  for (const client of wsClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(frame);
    }
  }
}

export function relayWsSignal(
  sender: WebSocket,
  event: string,
  payload: Record<string, unknown>
): void {
  const senderInfo = wsMeta.get(sender);
  const enriched = {
    ...payload,
    fromClientId: senderInfo?.clientId,
    fromUserId: payload.fromUserId || senderInfo?.userId,
  };
  const frame = JSON.stringify({ event, payload: enriched, ts: Date.now() });
  const targetClientId = typeof payload.targetClientId === 'string' ? payload.targetClientId : '';
  const targetUserId = typeof payload.targetUserId === 'string' ? payload.targetUserId : '';

  for (const client of wsClients) {
    if (client === sender || client.readyState !== WebSocket.OPEN) continue;
    const meta = wsMeta.get(client);
    if (targetClientId) {
      if (meta?.clientId === targetClientId) client.send(frame);
    } else if (targetUserId) {
      if (meta?.userId === targetUserId) client.send(frame);
    } else {
      client.send(frame);
    }
  }
}

export function initRealtime(server: http.Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', ws => {
    const clientId = `ws_${uuid().slice(0, 8)}`;
    wsClients.add(ws);
    wsMeta.set(ws, { clientId, isAlive: true });
    ws.send(JSON.stringify({ event: 'system:connected', payload: { status: 'online', clientId }, ts: Date.now() }));

    ws.on('pong', () => {
      const meta = wsMeta.get(ws);
      if (meta) meta.isAlive = true;
    });

    ws.on('error', () => {
      wsClients.delete(ws);
      wsMeta.delete(ws);
    });

    ws.on('message', raw => {
      try {
        const msg = JSON.parse(String(raw)) as { type?: string; payload?: Record<string, unknown>; userId?: string };
        if (!msg?.type) return;
        if (msg.type === 'ws:ping') {
          const meta = wsMeta.get(ws);
          if (meta) meta.isAlive = true;
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ event: 'ws:pong', payload: { ts: Date.now() }, ts: Date.now() }));
          }
          return;
        }
        if (msg.type === 'ws:register') {
          const uid = msg.userId || (msg.payload?.userId as string | undefined);
          const cur = wsMeta.get(ws);
          if (cur) {
            cur.isAlive = true;
            if (uid) cur.userId = String(uid);
          }
          return;
        }
        if (msg.type.startsWith('rtc:')) {
          relayWsSignal(ws, msg.type, msg.payload || {});
        }
      } catch {
        // ignore malformed signal frame
      }
    });

    ws.on('close', () => {
      wsClients.delete(ws);
      wsMeta.delete(ws);
    });
  });

  // Keepalive ping every 25s so Cloudflare/mobile proxies NEVER drop idle WebSockets at 100s
  setInterval(() => {
    for (const client of wsClients) {
      const meta = wsMeta.get(client);
      if (meta && !meta.isAlive) {
        wsClients.delete(client);
        wsMeta.delete(client);
        try {
          client.terminate();
        } catch {
          /* ignore */
        }
        continue;
      }
      if (meta) meta.isAlive = false;
      try {
        if (client.readyState === WebSocket.OPEN) client.ping();
      } catch {
        // ignore
      }
    }
  }, 25_000).unref();

  liveEngine.setBroadcaster(broadcast);
  liveEngine.startTicker();
  return wss;
}
