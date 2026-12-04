import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';

const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'lm_api_routes_test_'));
const tempDataDir = path.join(tempBase, 'data');
const tempUploadsDir = path.join(tempBase, 'uploads');
fs.mkdirSync(tempDataDir, { recursive: true });
fs.mkdirSync(tempUploadsDir, { recursive: true });
process.env.LM_DATA_DIR = tempDataDir;
process.env.LM_UPLOADS_DIR = tempUploadsDir;

const { db, initDatabase } = await import('../server/db.ts');
const { signSessionToken } = await import('../server/authSecurity.ts');
const { enforceSessionIdentity } = await import('../server/services/requestSecurity.ts');
const { initRealtime } = await import('../server/services/realtime.ts');
const { createAuthUsersRouter } = await import('../server/routes/authUsers.ts');
const { createChatRouter } = await import('../server/routes/chat.ts');
const { createSocialRouter } = await import('../server/routes/social.ts');
const { createAiProvidersRouter } = await import('../server/routes/aiProviders.ts');
const {
  extractAndStoreConversationMemory,
  formatAgentMemoriesPrompt,
  recallAgentMemories,
  rememberAgentFact,
} = await import('../server/agentMemory.ts');

function connectWsClient(port: number, token: string): Promise<{ ws: WebSocket; frames: Array<{ event: string; payload: Record<string, unknown> }> }> {
  return new Promise((resolve, reject) => {
    const frames: Array<{ event: string; payload: Record<string, unknown> }> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
    ws.on('message', raw => {
      try {
        frames.push(JSON.parse(String(raw)) as { event: string; payload: Record<string, unknown> });
      } catch {
        // ignore
      }
    });
    ws.once('open', () => {
      setTimeout(() => resolve({ ws, frames }), 120);
    });
    ws.once('error', reject);
  });
}

describe('HTTP API + Scoped WebSocket Integration Suite', () => {
  let server: http.Server;
  let port = 0;
  let baseUrl = '';
  let tokKarim = '';
  let tokMariam = '';
  let tokYoussef = '';
  let privateDmId = '';

  beforeAll(async () => {
    initDatabase();
    tokKarim = signSessionToken('u_karim');
    tokMariam = signSessionToken('u_mariam');
    tokYoussef = signSessionToken('u_youssef');

    const app = express();
    app.use(express.json({ limit: '4mb' }));
    app.use(enforceSessionIdentity);
    app.use(createAuthUsersRouter());
    app.use(createChatRouter());
    app.use(createSocialRouter());
    app.use(createAiProvidersRouter());

    server = http.createServer(app);
    initRealtime(server);
    await new Promise<void>(resolve => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as { port: number };
    port = addr.port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>(resolve => {
      server?.close(() => resolve());
    });
    try {
      db.close();
    } catch {
      // ignore
    }
    try {
      fs.rmSync(tempBase, { recursive: true, force: true });
    } catch {
      // ignore on Windows locked handle
    }
  });

  it('isolates private DMs from unauthorized readers and third-party conversation lists', async () => {
    const createRes = await fetch(`${baseUrl}/api/conversations/dm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({ userId: 'u_karim', targetUserId: 'u_mariam' }),
    });
    const created = (await createRes.json()) as { ok: boolean; id: string };
    expect(created.ok).toBe(true);
    privateDmId = created.id;

    // Unauthenticated DM message read must fail with 401
    const unauthRes = await fetch(`${baseUrl}/api/conversations/${privateDmId}/messages`);
    expect(unauthRes.status).toBe(401);

    // Authenticated unrelated third user (Youssef) must get 403
    const intruderRes = await fetch(`${baseUrl}/api/conversations/${privateDmId}/messages?userId=u_youssef`, {
      headers: { Authorization: `Bearer ${tokYoussef}` },
    });
    expect(intruderRes.status).toBe(403);

    // Youssef's conversation list must NEVER include Karim<->Mariam DM
    const listRes = await fetch(`${baseUrl}/api/conversations?userId=u_youssef`, {
      headers: { Authorization: `Bearer ${tokYoussef}` },
    });
    const listBody = (await listRes.json()) as { ok: boolean; conversations: Array<{ id: string }> };
    expect(listBody.ok).toBe(true);
    expect(listBody.conversations.some(c => c.id === privateDmId)).toBe(false);
  });

  it('tracks per-user unread counts and read receipts cleanly', async () => {
    // Karim sends two messages to Mariam
    for (const text of ['أهلاً يا مريم ١', 'أخبار المشروع إيه؟']) {
      const mRes = await fetch(`${baseUrl}/api/conversations/${privateDmId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
        body: JSON.stringify({ senderId: 'u_karim', content: text }),
      });
      expect(mRes.status).toBe(200);
    }

    // Before Mariam opens the DM, Karim sees peerLastReadRowId === 0, unreadCount === 0
    const karimMsgsRes = await fetch(`${baseUrl}/api/conversations/${privateDmId}/messages?userId=u_karim`, {
      headers: { Authorization: `Bearer ${tokKarim}` },
    });
    const karimMsgs = (await karimMsgsRes.json()) as { ok: boolean; peerLastReadRowId: number; messages: Array<{ rowId: number }> };
    expect(karimMsgs.ok).toBe(true);
    expect(karimMsgs.peerLastReadRowId).toBe(0);

    // Mariam's conversation list shows unreadCount >= 2; Karim's shows 0
    const [mConvRes, kConvRes] = await Promise.all([
      fetch(`${baseUrl}/api/conversations?userId=u_mariam`, { headers: { Authorization: `Bearer ${tokMariam}` } }),
      fetch(`${baseUrl}/api/conversations?userId=u_karim`, { headers: { Authorization: `Bearer ${tokKarim}` } }),
    ]);
    const mList = (await mConvRes.json()) as { conversations: Array<{ id: string; unreadCount: number }> };
    const kList = (await kConvRes.json()) as { conversations: Array<{ id: string; unreadCount: number }> };
    expect(mList.conversations.find(c => c.id === privateDmId)!.unreadCount).toBeGreaterThanOrEqual(2);
    expect(kList.conversations.find(c => c.id === privateDmId)!.unreadCount).toBe(0);

    // Mariam opens the thread -> automatically marks read -> unread drops to 0 & Karim sees peerLastReadRowId > 0
    const mariamReadRes = await fetch(`${baseUrl}/api/conversations/${privateDmId}/messages?userId=u_mariam`, {
      headers: { Authorization: `Bearer ${tokMariam}` },
    });
    expect(mariamReadRes.status).toBe(200);

    const mConvAfterRes = await fetch(`${baseUrl}/api/conversations?userId=u_mariam`, {
      headers: { Authorization: `Bearer ${tokMariam}` },
    });
    const mListAfter = (await mConvAfterRes.json()) as { conversations: Array<{ id: string; unreadCount: number }> };
    expect(mListAfter.conversations.find(c => c.id === privateDmId)!.unreadCount).toBe(0);

    const karimAfterRes = await fetch(`${baseUrl}/api/conversations/${privateDmId}/messages?userId=u_karim`, {
      headers: { Authorization: `Bearer ${tokKarim}` },
    });
    const karimAfter = (await karimAfterRes.json()) as { peerLastReadRowId: number };
    expect(karimAfter.peerLastReadRowId).toBeGreaterThan(0);
  });

  it('delivers private chat WebSocket frames ONLY to conversation members, never bystanders', async () => {
    const [kClient, mClient, yClient] = await Promise.all([
      connectWsClient(port, tokKarim),
      connectWsClient(port, tokMariam),
      connectWsClient(port, tokYoussef),
    ]);

    try {
      const uniqueToken = `SecretSignal_${Date.now()}`;
      await fetch(`${baseUrl}/api/conversations/${privateDmId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
        body: JSON.stringify({ senderId: 'u_karim', content: uniqueToken }),
      });

      await new Promise(r => setTimeout(r, 250));

      const mariamSawChatMsg = mClient.frames.some(
        f => f.event === 'chat:message' && f.payload?.conversationId === privateDmId
      );
      const karimSawChatMsg = kClient.frames.some(
        f => f.event === 'chat:message' && f.payload?.conversationId === privateDmId
      );
      const youssefLeakedChatMsg = yClient.frames.some(
        f => f.event === 'chat:message' && f.payload?.conversationId === privateDmId
      );

      expect(mariamSawChatMsg).toBe(true);
      expect(karimSawChatMsg).toBe(true);
      expect(youssefLeakedChatMsg).toBe(false);
    } finally {
      kClient.ws.close();
      mClient.ws.close();
      yClient.ws.close();
    }
  });

  it('paginates social posts with beforeRowId cursor and queries via FTS5 search', async () => {
    const marker = `QuantumLM_${Date.now()}`;
    for (let i = 0; i < 6; i++) {
      const res = await fetch(`${baseUrl}/api/posts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
        body: JSON.stringify({ userId: 'u_karim', content: `${marker} منشور اختبار رقم ${i + 1}` }),
      });
      expect(res.status).toBe(200);
    }

    const page1Res = await fetch(`${baseUrl}/api/posts?userId=u_karim&limit=5`);
    const page1 = (await page1Res.json()) as {
      ok: boolean;
      posts: Array<{ id: string }>;
      hasMore: boolean;
      nextBeforeRowId: number | null;
    };
    expect(page1.ok).toBe(true);
    expect(page1.posts.length).toBe(5);
    expect(page1.hasMore).toBe(true);
    expect(typeof page1.nextBeforeRowId).toBe('number');

    const page2Res = await fetch(`${baseUrl}/api/posts?userId=u_karim&limit=5&beforeRowId=${page1.nextBeforeRowId}`);
    const page2 = (await page2Res.json()) as { ok: boolean; posts: Array<{ id: string }> };
    expect(page2.ok).toBe(true);
    expect(page2.posts.length).toBeGreaterThan(0);

    const p1Ids = new Set(page1.posts.map(p => p.id));
    expect(page2.posts.every(p => !p1Ids.has(p.id))).toBe(true);

    const ftsRes = await fetch(`${baseUrl}/api/search?q=${encodeURIComponent(marker)}`);
    const ftsBody = (await ftsRes.json()) as {
      ok: boolean;
      posts: Array<{ id: string; content: string }>;
      tracks: Array<{ id: string }>;
      hashtags: string[];
    };
    expect(ftsBody.ok).toBe(true);
    expect(ftsBody.posts.some(p => p.content.includes(marker))).toBe(true);
    expect(Array.isArray(ftsBody.tracks)).toBe(true);
    expect(Array.isArray(ftsBody.hashtags)).toBe(true);

    const trendingRes = await fetch(`${baseUrl}/api/search/trending`);
    expect(trendingRes.status).toBe(200);
    const trendingBody = (await trendingRes.json()) as {
      ok: boolean;
      trending: Array<{ query: string; kind: string }>;
    };
    expect(trendingBody.ok).toBe(true);
    expect(Array.isArray(trendingBody.trending)).toBe(true);
    expect(trendingBody.trending.length).toBeGreaterThan(0);
  });

  it('enforces AI session auth, E2EE public key registry, push subscriptions, and long-term agent memories', async () => {
    const unauthAi = await fetch(`${baseUrl}/api/ai/sessions?userId=u_karim`);
    expect(unauthAi.status).toBe(401);

    const wrongAi = await fetch(`${baseUrl}/api/ai/sessions?userId=u_karim`, {
      headers: { Authorization: `Bearer ${tokYoussef}` },
    });
    expect(wrongAi.status).toBe(403);

    const e2eeSave = await fetch(`${baseUrl}/api/e2ee/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        publicJwk: { kty: 'EC', crv: 'P-256', x: 'abc', y: 'xyz' },
        fingerprint: 'fp_test_karim_01',
      }),
    });
    expect(e2eeSave.status).toBe(200);

    const e2eeGet = await fetch(`${baseUrl}/api/e2ee/keys/u_karim`);
    const e2eeData = (await e2eeGet.json()) as { ok: boolean; fingerprint: string; publicJwk: { crv: string } };
    expect(e2eeData.ok).toBe(true);
    expect(e2eeData.fingerprint).toBe('fp_test_karim_01');
    expect(e2eeData.publicJwk.crv).toBe('P-256');

    const pushSave = await fetch(`${baseUrl}/api/push/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        endpoint: 'https://push.example.com/sub/karim-1',
        keys: { p256dh: 'p256key', auth: 'authkey' },
      }),
    });
    expect(pushSave.status).toBe(200);

    const pushDel = await fetch(
      `${baseUrl}/api/push/subscribe?endpoint=${encodeURIComponent('https://push.example.com/sub/karim-1')}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${tokKarim}` } }
    );
    expect(pushDel.status).toBe(200);

    const memId = rememberAgentFact('u_agent_1', 'u_karim', 'بيحب القهوة السادة وشغال على منصة LM', 'preference', 9);
    expect(memId).toBeTruthy();
    extractAndStoreConversationMemory({
      agentId: 'u_agent_1',
      subjectUserId: 'u_karim',
      senderName: 'كريم',
      userMessage: 'بحب التصميم البسيط وعندي شغل مهم بكرة',
      agentReply: 'اتفقنا يا كريم هكلمك بكرة الصبح نراجع كل حاجة',
    });
    const recalled = recallAgentMemories('u_agent_1', 'u_karim', 6);
    expect(recalled.length).toBeGreaterThanOrEqual(2);
    expect(formatAgentMemoriesPrompt('u_agent_1', 'u_karim')).toContain('ذاكرتك طويلة المدى');

    // Transparent AI Memory inspection & deletion API
    const unauthMem = await fetch(`${baseUrl}/api/ai/memories`);
    expect(unauthMem.status).toBe(401);
    const memListRes = await fetch(`${baseUrl}/api/ai/memories`, {
      headers: { Authorization: `Bearer ${tokKarim}` },
    });
    const memList = (await memListRes.json()) as { ok: boolean; memories: Array<{ id: string }> };
    expect(memList.ok).toBe(true);
    expect(memList.memories.some(m => m.id === memId)).toBe(true);
    const delMemRes = await fetch(`${baseUrl}/api/ai/memories/${memId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokKarim}` },
    });
    expect(delMemRes.status).toBe(200);

    // Scoped AI Conversation Catch-Up Digest & Smart Co-Pilot Replies
    const intruderDigest = await fetch(`${baseUrl}/api/conversations/${privateDmId}/ai-digest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokYoussef}` },
      body: JSON.stringify({ userId: 'u_youssef' }),
    });
    expect(intruderDigest.status).toBe(403);

    const digestRes = await fetch(`${baseUrl}/api/conversations/${privateDmId}/ai-digest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({ userId: 'u_karim' }),
    });
    const digest = (await digestRes.json()) as {
      ok: boolean;
      summaryBullets: string[];
      vibe: { mood: string; emoji: string };
      suggestedReplies: string[];
    };
    expect(digest.ok).toBe(true);
    expect(digest.summaryBullets.length).toBeGreaterThan(0);
    expect(digest.suggestedReplies.length).toBeGreaterThan(0);
    expect(digest.vibe.emoji).toBeTruthy();

    const repliesRes = await fetch(`${baseUrl}/api/conversations/${privateDmId}/smart-replies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({ userId: 'u_karim' }),
    });
    const repliesBody = (await repliesRes.json()) as { ok: boolean; replies: string[]; vibe: { mood: string } };
    expect(repliesBody.ok).toBe(true);
    expect(repliesBody.replies.length).toBe(3);

    // Official website validation + private location visibility enforcement
    const badWebsiteRes = await fetch(`${baseUrl}/api/users/u_karim`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({ website: 'https://bit.ly/masked-link' }),
    });
    expect(badWebsiteRes.status).toBe(400);

    const httpWebsiteRes = await fetch(`${baseUrl}/api/users/u_karim`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({ website: 'http://unencrypted.example.com' }),
    });
    expect(httpWebsiteRes.status).toBe(400);

    const privateLocPatch = await fetch(`${baseUrl}/api/users/u_karim`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        location: 'الإسكندرية، مصر',
        locationVisibility: 'private',
        website: 'https://openai.com/research/connected-world-2026',
      }),
    });
    expect(privateLocPatch.status).toBe(200);
    const patchedOwner = (await privateLocPatch.json()) as {
      ok: boolean;
      user: { location: string; locationVisibility?: string; website: string };
    };
    expect(patchedOwner.ok).toBe(true);
    expect(patchedOwner.user.location).toBe('الإسكندرية، مصر');
    expect(patchedOwner.user.locationVisibility).toBe('private');
    expect(patchedOwner.user.website).toBe('https://openai.com/research/connected-world-2026');

    const visitorViewRes = await fetch(`${baseUrl}/api/users/u_karim/profile?viewerId=u_mariam`, {
      headers: { Authorization: `Bearer ${tokMariam}` },
    });
    const visitorProfile = (await visitorViewRes.json()) as { ok: boolean; user: { location: string; locationVisibility?: string } };
    expect(visitorProfile.ok).toBe(true);
    expect(visitorProfile.user.location).toBe('');

    const ownerViewRes = await fetch(`${baseUrl}/api/users/u_karim/profile?viewerId=u_karim`, {
      headers: { Authorization: `Bearer ${tokKarim}` },
    });
    const ownerProfile = (await ownerViewRes.json()) as { ok: boolean; user: { location: string; locationVisibility?: string } };
    expect(ownerProfile.ok).toBe(true);
    expect(ownerProfile.user.location).toBe('الإسكندرية، مصر');
    expect(ownerProfile.user.locationVisibility).toBe('private');
  });
});
