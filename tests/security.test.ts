import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import http from 'node:http';
import WebSocket from 'ws';
import { hashPassword, signSessionToken, verifyPassword, verifySessionToken } from '../server/authSecurity.ts';
import { isOriginAllowed } from '../server/services/corsPolicy.ts';
import { initRealtime } from '../server/services/realtime.ts';
import {
  enforceSessionIdentity,
  requireAuthenticatedSession,
  validateSafeEndpointUrl,
} from '../server/services/requestSecurity.ts';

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

describe('Auth, CORS Policy, SSRF Guard, IDOR Shield, and WebSocket Security', () => {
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
    expect(isOriginAllowed('https://evil.example.com', 'lm.app', { nodeEnv: 'production' })).toBe(false);
    expect(isOriginAllowed('https://evil.example.com', 'lm.app', { nodeEnv: 'production', corsOriginEnv: '*' })).toBe(false);
    expect(isOriginAllowed('http://localhost:5173', 'lm.app', { nodeEnv: 'production' })).toBe(false);

    expect(isOriginAllowed('https://lm.app', 'lm.app', { nodeEnv: 'production' })).toBe(true);
    expect(isOriginAllowed('https://demo.trycloudflare.com', 'demo.trycloudflare.com', { nodeEnv: 'production' })).toBe(true);
    expect(
      isOriginAllowed('https://partner.lm.app', 'api.lm.app', {
        nodeEnv: 'production',
        corsOriginEnv: 'https://partner.lm.app, https://admin.lm.app',
      })
    ).toBe(true);
    expect(isOriginAllowed(undefined, 'lm.app', { nodeEnv: 'production' })).toBe(true);

    expect(isOriginAllowed('http://localhost:5173', '127.0.0.1:4000', { nodeEnv: 'development' })).toBe(true);
    expect(isOriginAllowed('https://evil.example.com', '127.0.0.1:4000', { nodeEnv: 'development' })).toBe(false);
  });

  it('blocks SSRF cloud metadata URLs and non-HTTP schemes in API Hub endpoint validation', () => {
    expect(validateSafeEndpointUrl('http://169.254.169.254/latest/meta-data/').ok).toBe(false);
    expect(validateSafeEndpointUrl('http://metadata.google.internal/computeMetadata/v1/').ok).toBe(false);
    expect(validateSafeEndpointUrl('file:///etc/passwd').ok).toBe(false);
    expect(validateSafeEndpointUrl('http://0.0.0.0:8080').ok).toBe(false);
    expect(validateSafeEndpointUrl('http://127.0.0.1:11434').ok).toBe(true);
    expect(validateSafeEndpointUrl('https://api.example.com/v1').ok).toBe(true);
  });

  describe('HTTP IDOR Shield & Authenticated Route Protection', () => {
    let appServer: http.Server;
    let baseUrl = '';

    beforeAll(async () => {
      const app = express();
      app.use(express.json());
      app.use(enforceSessionIdentity);
      app.post('/api/posts', (req, res) => res.json({ ok: true, userId: req.body.userId }));
      app.delete('/api/posts/:id', (_req, res) => res.json({ ok: true }));
      app.post('/api/live/rooms/:id/moderate', (req, res) =>
        res.json({ ok: true, hostId: req.body.hostId, targetUserId: req.body.userId })
      );
      app.post('/api/providers', requireAuthenticatedSession, (_req, res) => res.json({ ok: true }));

      appServer = http.createServer(app);
      await new Promise<void>(resolve => {
        appServer.listen(0, '127.0.0.1', () => {
          const addr = appServer.address();
          if (addr && typeof addr === 'object') baseUrl = `http://127.0.0.1:${addr.port}`;
          resolve();
        });
      });
    });

    afterAll(async () => {
      await new Promise<void>(resolve => appServer.close(() => resolve()));
    });

    it('blocks IDOR impersonation across body/query actor fields and protects admin endpoints', async () => {
      const aliceToken = signSessionToken('u_alice');

      // Alice attempting to post as Bob -> 403 IDENTITY_MISMATCH
      const spoofPost = await fetch(`${baseUrl}/api/posts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ userId: 'u_bob', content: 'spoof' }),
      });
      expect(spoofPost.status).toBe(403);

      // Alice attempting to delete Bob's post -> 403 IDENTITY_MISMATCH
      const spoofDel = await fetch(`${baseUrl}/api/posts/p_1?userId=u_bob`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${aliceToken}` },
      });
      expect(spoofDel.status).toBe(403);

      // Alice acting as herself -> 200 OK
      const legitPost = await fetch(`${baseUrl}/api/posts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ userId: 'u_alice', content: 'legit' }),
      });
      expect(legitPost.status).toBe(200);

      // Live moderation allows hostId === alice moderating target userId === bob
      const legitMod = await fetch(`${baseUrl}/api/live/rooms/r1/moderate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ hostId: 'u_alice', userId: 'u_bob', action: 'ban' }),
      });
      expect(legitMod.status).toBe(200);

      // Unauthenticated caller cannot mutate /api/providers -> 401
      const unauthProviders = await fetch(`${baseUrl}/api/providers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ geminiApiKey: '' }),
      });
      expect(unauthProviders.status).toBe(401);
    });
  });

  describe('WebSocket authentication, CSWSH origin guard, maxPayload, and signaling isolation', () => {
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

    it('blocks Cross-Site WebSocket Hijacking (CSWSH) from untrusted origins with HTTP 403', async () => {
      const status = await new Promise<number>(resolve => {
        const evilWs = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
          origin: 'https://evil.example.com',
        });
        evilWs.on('unexpected-response', (_req, res) => {
          resolve(res.statusCode || 0);
        });
        evilWs.on('open', () => {
          evilWs.close();
          resolve(200);
        });
      });
      expect(status).toBe(403);
    });

    it('rejects unauthenticated ws:register userId spoofing, rtc signaling, and oversized frames', async () => {
      const attacker = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      const connected = await nextFrame(attacker, f => f.event === 'system:connected');
      expect(connected.payload.authenticated).toBe(false);

      attacker.send(JSON.stringify({ type: 'ws:register', userId: 'u_victim' }));
      const regErr = await nextFrame(attacker, f => f.event === 'ws:auth_error');
      expect(regErr.payload.code).toBe('TOKEN_REQUIRED');

      attacker.send(JSON.stringify({ type: 'ws:register', token: 'fake.jwt.sig' }));
      const tokErr = await nextFrame(attacker, f => f.event === 'ws:auth_error');
      expect(tokErr.payload.code).toBe('INVALID_TOKEN');

      attacker.send(JSON.stringify({ type: 'rtc:offer', payload: { targetUserId: 'u_victim', sdp: 'evil' } }));
      const rtcErr = await nextFrame(attacker, f => f.event === 'ws:auth_error');
      expect(rtcErr.payload.code).toBe('AUTH_REQUIRED');

      // Oversized payload (> 256 KB) must close the socket cleanly (1009)
      const closeCode = await new Promise<number>(resolve => {
        attacker.once('close', code => resolve(code));
        attacker.send('x'.repeat(300 * 1024));
      });
      expect(closeCode).toBe(1009);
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
