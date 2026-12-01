import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import WebSocket from 'ws';
import { hashPassword, signSessionToken, verifyPassword, verifySessionToken } from '../server/authSecurity.ts';
import { isOriginAllowed } from '../server/services/corsPolicy.ts';
import { initRealtime } from '../server/services/realtime.ts';

function nextFrame(ws: WebSocket, predicate?: (f: { event: string; payload: Record<string, unknown> }) => boolean, timeoutMs = 3000) {
  return new Promise<{ event: string; payload: Record<string, unknown> }>((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for WebSocket frame'));
    }, timeoutMs);
    function onMsg(raw: WebSocket.RawData) {
      const parsed = JSON.parse(String(raw)) as { event: string; payload: Record<string, unknown> };
      if (!predicate || predicate(parsed)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(parsed);
      }
    }
    ws.on('message', onMsg);
  });
}

describe('Auth, CORS Policy, and WebSocket Identity Security', () => {
  it('hashes passwords with scrypt and signs/verifies session tokens safely', () => {
    const hashed = hashPassword('SuperSecret#2026');
    expect(hashed.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('SuperSecret#2026', hashed)).toBe(true);
    expect(verifyPassword('WrongPass', hashed)).toBe(false);

    const token = signSessionToken('u_karim');
    expect(verifySessionToken(token)).toEqual({ userId: 'u_karim' });
    expect(verifySessionToken(`${token}tampered`)).toBeNull();
    expect(verifySessionToken('not.a.token')).toBeNull();
    expect(verifySessionToken(null)).toBeNull();
  });

  it('enforces strict CORS policy without wildcard default in production', () => {
    // Production: blocks unknown third-party origins even if CORS_ORIGIN is unset or '*'
    expect(isOriginAllowed('https://evil.example.com', 'lm.app', { nodeEnv: 'production' })).toBe(false);
    expect(isOriginAllowed('https://evil.example.com', 'lm.app', { nodeEnv: 'production', corsOriginEnv: '*' })).toBe(false);
    expect(isOriginAllowed('http://localhost:5173', 'lm.app', { nodeEnv: 'production' })).toBe(false);

    // Production: permits same-origin requests (proxies, Cloudflare tunnels) & explicit CORS_ORIGIN
    expect(isOriginAllowed('https://lm.app', 'lm.app', { nodeEnv: 'production' })).toBe(true);
    expect(isOriginAllowed('https://demo.trycloudflare.com', 'demo.trycloudflare.com', { nodeEnv: 'production' })).toBe(true);
    expect(
      isOriginAllowed('https://partner.lm.app', 'api.lm.app', {
        nodeEnv: 'production',
        corsOriginEnv: 'https://partner.lm.app, https://admin.lm.app',
      })
    ).toBe(true);
    expect(isOriginAllowed(undefined, 'lm.app', { nodeEnv: 'production' })).toBe(true);

    // Development: allows local loopback dev servers, still blocks unknown remote origins
    expect(isOriginAllowed('http://localhost:5173', '127.0.0.1:4000', { nodeEnv: 'development' })).toBe(true);
    expect(isOriginAllowed('https://evil.example.com', '127.0.0.1:4000', { nodeEnv: 'development' })).toBe(false);
  });

  describe('WebSocket authentication and WebRTC signaling isolation', () => {
    let server: http.Server;
    let wss: ReturnType<typeof initRealtime>;
    let port = 0;

    beforeAll(async () => {
      server = http.createServer((_req, res) => {
        res.statusCode = 200;
        res.end('ok');
      });
      wss = initRealtime(server);
      await new Promise<void>(resolve => {
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          if (addr && typeof addr === 'object') port = addr.port;
          resolve();
        });
      });
    });

    afterAll(async () => {
      wss.close();
      await new Promise<void>(resolve => server.close(() => resolve()));
    });

    it('rejects unauthenticated ws:register userId spoofing and blocks unauthenticated rtc signaling', async () => {
      const attacker = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      const connected = await nextFrame(attacker, f => f.event === 'system:connected');
      expect(connected.payload.authenticated).toBe(false);

      // 1. Try to spoof victim's userId without a token
      attacker.send(JSON.stringify({ type: 'ws:register', userId: 'u_victim' }));
      const regErr = await nextFrame(attacker, f => f.event === 'ws:auth_error');
      expect(regErr.payload.code).toBe('TOKEN_REQUIRED');

      // 2. Try to register with an invalid forged token
      attacker.send(JSON.stringify({ type: 'ws:register', token: 'fake.jwt.sig' }));
      const tokErr = await nextFrame(attacker, f => f.event === 'ws:auth_error');
      expect(tokErr.payload.code).toBe('INVALID_TOKEN');

      // 3. Try to send an rtc:offer without authentication -> must be rejected
      attacker.send(JSON.stringify({ type: 'rtc:offer', payload: { targetUserId: 'u_victim', sdp: 'evil' } }));
      const rtcErr = await nextFrame(attacker, f => f.event === 'ws:auth_error');
      expect(rtcErr.payload.code).toBe('AUTH_REQUIRED');

      attacker.close();
    });

    it('authenticates via signed session token and enforces server-verified fromUserId on WebRTC relay', async () => {
      const aliceToken = signSessionToken('u_alice');
      const bobToken = signSessionToken('u_bob');

      const alice = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(aliceToken)}`);
      const bob = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
        headers: { cookie: `lm_session=${encodeURIComponent(bobToken)}` },
      });

      const [aliceConn, bobConn] = await Promise.all([
        nextFrame(alice, f => f.event === 'system:connected'),
        nextFrame(bob, f => f.event === 'system:connected'),
      ]);

      expect(aliceConn.payload.authenticated).toBe(true);
      expect(aliceConn.payload.userId).toBe('u_alice');
      expect(bobConn.payload.authenticated).toBe(true);
      expect(bobConn.payload.userId).toBe('u_bob');

      // Alice tries to spoof fromUserId as 'u_admin' when signaling Bob -> server MUST override with 'u_alice'
      const bobReceivePromise = nextFrame(bob, f => f.event === 'rtc:offer');
      alice.send(
        JSON.stringify({
          type: 'rtc:offer',
          payload: { targetUserId: 'u_bob', fromUserId: 'u_admin', sdp: 'v=0' },
        })
      );

      const received = await bobReceivePromise;
      expect(received.payload.fromUserId).toBe('u_alice');
      expect(received.payload.sdp).toBe('v=0');

      // Alice unregisters on logout -> subsequent rtc signal must be denied
      alice.send(JSON.stringify({ type: 'ws:unregister' }));
      const unreg = await nextFrame(alice, f => f.event === 'ws:registered');
      expect(unreg.payload.authenticated).toBe(false);

      alice.send(JSON.stringify({ type: 'rtc:ice', payload: { targetUserId: 'u_bob', candidate: 'c1' } }));
      const deniedAfterLogout = await nextFrame(alice, f => f.event === 'ws:auth_error');
      expect(deniedAfterLogout.payload.code).toBe('AUTH_REQUIRED');

      alice.close();
      bob.close();
    });
  });
});
