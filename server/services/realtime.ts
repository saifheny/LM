import type http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { v4 as uuid } from 'uuid';
import { liveEngine } from '../liveEngine.ts';
import { verifySessionToken } from '../authSecurity.ts';
import { isOriginAllowed } from './corsPolicy.ts';

const WS_MAX_PAYLOAD_BYTES = 256 * 1024; // 256 KB max frame size (DoS protection)
const WS_RATE_WINDOW_MS = 10_000;
const WS_RATE_MAX_FRAMES = 60;

interface WsClientMeta {
  clientId: string;
  userId?: string;
  authenticated: boolean;
  isAlive: boolean;
  frameStamps: number[];
}

const wsClients = new Set<WebSocket>();
const wsMeta = new Map<WebSocket, WsClientMeta>();
const disconnectListeners = new Set<(userId: string) => void>();
const disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function getWsClientCount(): number {
  return wsClients.size;
}

export function hasConnectedUser(userId: string): boolean {
  if (!userId) return false;
  for (const client of wsClients) {
    if (client.readyState !== WebSocket.OPEN) continue;
    const meta = wsMeta.get(client);
    if (meta?.authenticated && meta.userId === userId) return true;
  }
  return false;
}

export function getOnlineUserIds(): string[] {
  const out = new Set<string>();
  for (const client of wsClients) {
    if (client.readyState !== WebSocket.OPEN) continue;
    const meta = wsMeta.get(client);
    if (meta?.authenticated && meta.userId) out.add(meta.userId);
  }
  return Array.from(out);
}

export function onUserDisconnected(cb: (userId: string) => void): () => void {
  disconnectListeners.add(cb);
  return () => disconnectListeners.delete(cb);
}

function scheduleDisconnectCheck(userId?: string) {
  if (!userId) return;
  const existing = disconnectTimers.get(userId);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    disconnectTimers.delete(userId);
    if (hasConnectedUser(userId)) return;
    broadcast('presence:update', { userId, isOnline: false, lastSeenAt: new Date().toISOString() });
    for (const cb of disconnectListeners) {
      try {
        cb(userId);
      } catch {
        // ignore listener errors
      }
    }
  }, 10_000);
  timer.unref?.();
  disconnectTimers.set(userId, timer);
}

/**
 * Extracts a signed LM session token from the WebSocket upgrade request:
 * 1) `?token=...` query parameter
 * 2) `Authorization: Bearer ...` header
 * 3) `lm_session=...` HttpOnly cookie
 */
export function extractWsHandshakeToken(req?: http.IncomingMessage): string | null {
  if (!req) return null;

  if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const qp = parsed.searchParams.get('token');
      if (qp && qp.trim()) return qp.trim();
    } catch {
      // ignore malformed URL
    }
  }

  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer) return bearer;
  }

  const cookieHeader = req.headers.cookie || '';
  const match = cookieHeader.match(/(?:^|;\s*)lm_session=([^;]+)/);
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }

  return null;
}

export function broadcast(event: string, payload: unknown): void {
  const frame = JSON.stringify({ event, payload, ts: Date.now() });
  for (const client of wsClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(frame);
    }
  }
}

/**
 * Sends a WebSocket event strictly to authenticated sockets belonging to target userIds.
 * Used for private DMs, typing indicators, read receipts, and consent updates.
 */
export function broadcastToUsers(userIds: Iterable<string>, event: string, payload: unknown): void {
  const targets = new Set(userIds);
  if (targets.size === 0) return;
  const frame = JSON.stringify({ event, payload, ts: Date.now() });
  for (const client of wsClients) {
    if (client.readyState !== WebSocket.OPEN) continue;
    const meta = wsMeta.get(client);
    if (meta?.authenticated && meta.userId && targets.has(meta.userId)) {
      client.send(frame);
    }
  }
}

export function relayWsSignal(
  sender: WebSocket,
  event: string,
  payload: Record<string, unknown>
): boolean {
  const senderInfo = wsMeta.get(sender);
  // Strict identity verification: reject unauthenticated signaling frames
  if (!senderInfo || !senderInfo.authenticated || !senderInfo.userId) {
    if (sender.readyState === WebSocket.OPEN) {
      sender.send(
        JSON.stringify({
          event: 'ws:auth_error',
          payload: {
            code: 'AUTH_REQUIRED',
            error: 'Authenticated WebSocket session is required for WebRTC signaling.',
          },
          ts: Date.now(),
        })
      );
    }
    return false;
  }

  // Always enforce the server-verified userId; never allow client payload to spoof fromUserId
  const enriched = {
    ...payload,
    fromClientId: senderInfo.clientId,
    fromUserId: senderInfo.userId,
  };
  const frame = JSON.stringify({ event, payload: enriched, ts: Date.now() });
  const targetClientId = typeof payload.targetClientId === 'string' ? payload.targetClientId : '';
  const targetUserId = typeof payload.targetUserId === 'string' ? payload.targetUserId : '';

  for (const client of wsClients) {
    if (client === sender || client.readyState !== WebSocket.OPEN) continue;
    const meta = wsMeta.get(client);
    if (!meta || !meta.authenticated) continue;

    if (targetClientId) {
      if (meta.clientId === targetClientId) client.send(frame);
    } else if (targetUserId) {
      if (meta.userId === targetUserId) client.send(frame);
    } else {
      client.send(frame);
    }
  }
  return true;
}

export function initRealtime(server: http.Server): WebSocketServer {
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: WS_MAX_PAYLOAD_BYTES,
    verifyClient: (info, done) => {
      const origin = typeof info.origin === 'string' && info.origin ? info.origin : undefined;
      const rawHost =
        typeof info.req.headers['x-forwarded-host'] === 'string'
          ? info.req.headers['x-forwarded-host']
          : typeof info.req.headers.host === 'string'
            ? info.req.headers.host
            : undefined;
      if (!isOriginAllowed(origin, rawHost)) {
        done(false, 403, 'Forbidden WebSocket origin');
        return;
      }
      done(true);
    },
  });

  wss.on('connection', (ws, req) => {
    const clientId = `ws_${uuid().slice(0, 8)}`;
    const handshakeToken = extractWsHandshakeToken(req);
    const verified = verifySessionToken(handshakeToken);

    wsClients.add(ws);
    wsMeta.set(ws, {
      clientId,
      userId: verified?.userId,
      authenticated: Boolean(verified),
      isAlive: true,
      frameStamps: [],
    });

    ws.send(
      JSON.stringify({
        event: 'system:connected',
        payload: {
          status: 'online',
          clientId,
          authenticated: Boolean(verified),
          userId: verified?.userId || null,
        },
        ts: Date.now(),
      })
    );
    if (verified?.userId) {
      broadcast('presence:update', { userId: verified.userId, isOnline: true });
    }

    ws.on('pong', () => {
      const meta = wsMeta.get(ws);
      if (meta) meta.isAlive = true;
    });

    ws.on('error', () => {
      wsClients.delete(ws);
      wsMeta.delete(ws);
    });

    ws.on('message', raw => {
      const rateMeta = wsMeta.get(ws);
      if (rateMeta) {
        const now = Date.now();
        rateMeta.frameStamps = rateMeta.frameStamps.filter(ts => now - ts < WS_RATE_WINDOW_MS);
        rateMeta.frameStamps.push(now);
        if (rateMeta.frameStamps.length > WS_RATE_MAX_FRAMES) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                event: 'ws:auth_error',
                payload: { code: 'RATE_LIMITED', error: 'WebSocket message rate limit exceeded.' },
                ts: now,
              })
            );
            ws.close(1008, 'Rate limit exceeded');
          }
          return;
        }
      }
      try {
        const msg = JSON.parse(String(raw)) as {
          type?: string;
          payload?: Record<string, unknown>;
          token?: string;
          userId?: string;
        };
        if (!msg?.type) return;

        if (msg.type === 'ws:ping') {
          const meta = wsMeta.get(ws);
          if (meta) meta.isAlive = true;
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ event: 'ws:pong', payload: { ts: Date.now() }, ts: Date.now() }));
          }
          return;
        }

        if (msg.type === 'ws:unregister') {
          const cur = wsMeta.get(ws);
          if (cur) {
            cur.isAlive = true;
            cur.userId = undefined;
            cur.authenticated = false;
          }
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                event: 'ws:registered',
                payload: { authenticated: false, userId: null },
                ts: Date.now(),
              })
            );
          }
          return;
        }

        if (msg.type === 'ws:register') {
          const cur = wsMeta.get(ws);
          if (!cur) return;
          cur.isAlive = true;

          const suppliedToken =
            typeof msg.token === 'string'
              ? msg.token
              : typeof msg.payload?.token === 'string'
                ? msg.payload.token
                : null;
          const claimedUserId =
            typeof msg.userId === 'string'
              ? msg.userId
              : typeof msg.payload?.userId === 'string'
                ? msg.payload.userId
                : null;

          if (suppliedToken) {
            const v = verifySessionToken(suppliedToken);
            if (!v) {
              cur.userId = undefined;
              cur.authenticated = false;
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    event: 'ws:auth_error',
                    payload: { code: 'INVALID_TOKEN', error: 'Invalid or expired WebSocket session token.' },
                    ts: Date.now(),
                  })
                );
              }
              return;
            }
            cur.userId = v.userId;
            cur.authenticated = true;
            broadcast('presence:update', { userId: v.userId, isOnline: true });
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  event: 'ws:registered',
                  payload: { authenticated: true, userId: v.userId },
                  ts: Date.now(),
                })
              );
            }
            return;
          }

          // No explicit token provided: allow ONLY if already verified via HttpOnly handshake cookie
          // AND reject any attempt to claim a different userId!
          if (cur.authenticated && cur.userId) {
            if (claimedUserId && claimedUserId !== cur.userId) {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    event: 'ws:auth_error',
                    payload: { code: 'USER_MISMATCH', error: 'Claimed userId does not match verified session.' },
                    ts: Date.now(),
                  })
                );
              }
              return;
            }
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  event: 'ws:registered',
                  payload: { authenticated: true, userId: cur.userId },
                  ts: Date.now(),
                })
              );
            }
            return;
          }

          // Unauthenticated client tried to self-assign a userId without a verified token -> reject!
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                event: 'ws:auth_error',
                payload: { code: 'TOKEN_REQUIRED', error: 'A verified session token is required for ws:register.' },
                ts: Date.now(),
              })
            );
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
      const closingUserId = wsMeta.get(ws)?.userId;
      wsClients.delete(ws);
      wsMeta.delete(ws);
      scheduleDisconnectCheck(closingUserId);
    });
  });

  // Keepalive ping every 25s so Cloudflare/mobile proxies NEVER drop idle WebSockets at 100s
  const pingInterval = setInterval(() => {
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
  }, 25_000);
  pingInterval.unref();

  wss.on('close', () => {
    clearInterval(pingInterval);
  });

  liveEngine.setBroadcaster(broadcast);
  liveEngine.startTicker();
  return wss;
}
