import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';

const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'lm_followup_test_'));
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
const { createChatRouter } = await import('../server/routes/chat.ts');
const { createSocialRouter } = await import('../server/routes/social.ts');
const { createVideosRouter } = await import('../server/routes/videos.ts');
const { createAiProvidersRouter } = await import('../server/routes/aiProviders.ts');
const {
  applyPromptLanguageDirective,
  cleanAiOutputFormatting,
  inspectAiReplyIssues,
  proofreadAndVerifyAiReply,
  sanitizeCorruptedAiText,
} = await import('../server/aiGateway.ts');
const { isCasualGreetingMessage, extractPublishPostSpec } = await import('../server/ai/planner.ts');
const { pickAiReactionForMessage, reactionKeyToEmoji } = await import('../server/services/chatHelpers.ts');
const { detectPlatformSearchScope, toolSearchPlatformDeepAsync } = await import('../server/ai/snapshot.ts');
const { triggerLmAiProactiveCheckIn } = await import('../server/aiAgentEngine.ts');
const { runSmartPlatformPrepassAsync } = await import('../server/aiTools.ts');
const { cleanWebSearchTopic, expandMediaSearchKeywords, isExplicitWebOrGeneralQuery, isSafePublicHttpsUrl } = await import('../server/webSearch.ts');
const { loadFeedPreviewCommentsMap } = await import('../server/services/common.ts');
const { aiReactionToEmoji, reconcileSubmittedComments } = await import('../src/lib/commentSync.ts');

function connectWs(port: number, token: string): Promise<{ ws: WebSocket; frames: Array<{ event: string; payload: Record<string, unknown> }> }> {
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
    ws.once('open', () => setTimeout(() => resolve({ ws, frames }), 120));
    ws.once('error', reject);
  });
}

describe('Follow-Up Improvements Suite', () => {
  let server: http.Server;
  let port = 0;
  let baseUrl = '';
  let tokKarim = '';
  let tokMariam = '';
  let dmId = '';

  beforeAll(async () => {
    initDatabase();
    tokKarim = signSessionToken('u_karim');
    tokMariam = signSessionToken('u_mariam');

    const app = express();
    app.use(express.json());
    app.use('/api', enforceSessionIdentity);
    app.use(createChatRouter());
    app.use(createSocialRouter());
    app.use(createVideosRouter());
    app.use(createAiProvidersRouter());

    server = http.createServer(app);
    initRealtime(server);
    await new Promise<void>(resolve => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        port = typeof addr === 'object' && addr ? addr.port : 0;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    const dmRes = await fetch(`${baseUrl}/api/conversations/dm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({ userId: 'u_karim', targetUserId: 'u_mariam' }),
    });
    const dmJson = (await dmRes.json()) as { ok: boolean; id?: string; conversationId?: string };
    dmId = dmJson.id || dmJson.conversationId || '';
    expect(dmId).toBeTruthy();
  });

  afterAll(async () => {
    try {
      server?.closeAllConnections?.();
    } catch {
      // ignore
    }
    await new Promise<void>(resolve => server?.close(() => resolve()));
    try {
      fs.rmSync(tempBase, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  });

  it('strips repetitive greetings and ASCII dividers cleanly', () => {
    const dirty = [
      'أهلاً يا ندى!',
      'نورت منصة LM!',
      '---',
      'الإجابة المباشرة لسؤالك هنا.',
      '===',
      '[...]',
      '',
      '',
      '',
      'تفاصيل إضافية.',
    ].join('\n');
    const clean = cleanAiOutputFormatting(dirty);
    expect(clean).not.toContain('أهلاً يا ندى');
    expect(clean).not.toContain('نورت منصة LM');
    expect(clean).not.toContain('---');
    expect(clean).not.toContain('===');
    expect(clean).not.toContain('[...]');
    expect(clean).toBe('الإجابة المباشرة لسؤالك هنا.\n\nتفاصيل إضافية.');
  });

  it('picks varied contextual AI reactions instead of defaulting to static like', () => {
    expect(pickAiReactionForMessage('هههههه موتني ضحك والله', true)).toBe('haha');
    expect(pickAiReactionForMessage('بحبك يا صاحبي تسلم بجد ❤️', true)).toBe('love');
    expect(pickAiReactionForMessage('عاش جداً شغل أسطوري وممتاز 🔥', true)).toBe('fire');
    expect(pickAiReactionForMessage('معقول بجد إزاي حصل كده؟!', true)).toBe('wow');
    expect(pickAiReactionForMessage('مخنوق وتعبان أوي النهاردة 😔', true)).toBe('sad');
    expect(reactionKeyToEmoji('haha')).toBe('😂');
    expect(aiReactionToEmoji('fire')).toBe('🔥');
  });

  it('isolates private AI questions and answers from DM peers in REST, WS, and sidebar preview', async () => {
    const wsKarim = await connectWs(port, tokKarim);
    const wsMariam = await connectWs(port, tokMariam);

    try {
      const secretQuestion = 'سؤال سري لـ @LM عن خطتي';
      const postRes = await fetch(`${baseUrl}/api/conversations/${dmId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
        body: JSON.stringify({
          senderId: 'u_karim',
          content: secretQuestion,
          msgType: 'text',
          invokeAi: true,
          aiVisibility: 'private',
        }),
      });
      expect(postRes.status).toBe(200);
      await new Promise(r => setTimeout(r, 250));

      const karimMsgsRes = await fetch(`${baseUrl}/api/conversations/${dmId}/messages?userId=u_karim`, {
        headers: { Authorization: `Bearer ${tokKarim}` },
      });
      expect(karimMsgsRes.status).toBe(200);
      const karimMsgs = (await karimMsgsRes.json()) as {
        messages: Array<{ content: string; senderId: string; isAiPrivate?: boolean }>;
      };
      const sawSecretAsKarim = karimMsgs.messages.some(m => m.content.includes('سؤال سري') && m.isAiPrivate);
      const sawAiReplyAsKarim = karimMsgs.messages.some(m => m.senderId === 'lm_ai' && m.isAiPrivate);
      expect(sawSecretAsKarim).toBe(true);
      expect(sawAiReplyAsKarim).toBe(true);

      const mariamMsgsRes = await fetch(`${baseUrl}/api/conversations/${dmId}/messages?userId=u_mariam`, {
        headers: { Authorization: `Bearer ${tokMariam}` },
      });
      expect(mariamMsgsRes.status).toBe(200);
      const mariamMsgs = (await mariamMsgsRes.json()) as {
        messages: Array<{ content: string; senderId: string }>;
      };
      expect(mariamMsgs.messages.some(m => m.content.includes('سؤال سري'))).toBe(false);
      expect(mariamMsgs.messages.some(m => m.senderId === 'lm_ai')).toBe(false);

      // Mariam's conversation list must not reveal the private message snippet or unread bump
      const mariamConvsRes = await fetch(`${baseUrl}/api/conversations?userId=u_mariam`, {
        headers: { Authorization: `Bearer ${tokMariam}` },
      });
      const mariamConvs = (await mariamConvsRes.json()) as {
        conversations: Array<{ id: string; lastMessage: string; unreadCount: number }>;
      };
      const mariamDm = mariamConvs.conversations.find(c => c.id === dmId);
      expect(mariamDm?.lastMessage || '').not.toContain('سؤال سري');

      // Mariam's WebSocket should NOT have received chat:message for the private Q&A
      const mariamChatFrames = wsMariam.frames.filter(f => f.event === 'chat:message' && f.payload.conversationId === dmId);
      expect(mariamChatFrames.length).toBe(0);
      expect(wsKarim.frames.some(f => f.event === 'chat:message' && f.payload.conversationId === dmId)).toBe(true);
    } finally {
      wsKarim.ws.close();
      wsMariam.ws.close();
    }
  });

  it('returns immediate reconciled userComment, aiComment, and dynamic aiReaction on comments', async () => {
    const res = await fetch(`${baseUrl}/api/posts/p_1/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        userId: 'u_karim',
        content: 'هههه تحفة بجد الصورة دي @LM',
        invokeAi: true,
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      id: string;
      aiReaction: string | null;
      userComment: { id: string; aiReaction?: string | null; content: string };
      aiComment: { id: string; parentId: string; isAi?: boolean; content: string } | null;
    };
    expect(body.ok).toBe(true);
    expect(body.aiReaction).toBe('haha');
    expect(body.userComment.id).toBe(body.id);
    expect(body.userComment.aiReaction).toBe('haha');
    expect(body.aiComment?.isAi).toBe(true);
    expect(body.aiComment?.parentId).toBe(body.id);

    const vRes = await fetch(`${baseUrl}/api/videos/v_1/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        userId: 'u_karim',
        content: 'جامد عاش أوي الفيديو ده @LM',
        invokeAi: true,
      }),
    });
    expect(vRes.status).toBe(200);
    const vBody = (await vRes.json()) as typeof body;
    expect(vBody.aiReaction).toBe('fire');
    expect(vBody.aiComment?.isAi).toBe(true);

    // Client reconciliation replaces optimistic temp comment seamlessly without losing order
    const reconciled = reconcileSubmittedComments(
      [{ id: 'old_1', content: 'أهلا' }, { id: 'tmp_1', content: 'هههه تحفة' }],
      'tmp_1',
      body.userComment,
      body.aiComment,
      body.aiReaction
    );
    expect(reconciled.map(c => c.id)).toEqual(['old_1', body.userComment.id, body.aiComment!.id]);
  });

  it('splits song search strictly by scope (posts_only vs library_only vs both) and surfaces matched song posts', async () => {
    expect(detectPlatformSearchScope('هل يوجد أغاني لعمرو دياب في المنشورات؟')).toBe('posts_only');
    expect(detectPlatformSearchScope('هل يوجد أغاني لعمرو دياب في المكتبة؟')).toBe('library_only');
    expect(detectPlatformSearchScope('أغاني عمرو دياب')).toBe('both');

    // Insert a post whose uploaded audio filename is generic, but fingerprinted in audio_song_ids as Amr Diab!
    db.prepare(`
      INSERT INTO posts (id, user_id, topic, content, music_url, music_title, score, likes_count, created_at)
      VALUES ('p_amr_test', 'u_karim', 'عام', 'اسمعوا الصوت ده مع الغروب', '/uploads/generic_clip_123.mp3', 'نغم هادئ · LM', 1, 1, datetime('now'))
    `).run();
    db.prepare(`
      INSERT OR REPLACE INTO audio_song_ids (url, title, artist, status)
      VALUES ('/uploads/generic_clip_123.mp3', 'Tamally Maak', 'Amr Diab', 'found')
    `).run();

    const postsOnlyRes = await toolSearchPlatformDeepAsync('u_karim', 'هل يوجد أغاني عمرو دياب في المنشورات؟', {
      allowChatSearch: false,
      includeMusicCatalog: false,
      searchScope: 'posts_only',
    });
    expect(postsOnlyRes.cards.some(c => c.kind === 'post' && c.targetId === 'p_amr_test')).toBe(true);
    expect(postsOnlyRes.cards.some(c => c.id.startsWith('card_cat_'))).toBe(false);

    const libraryOnlyRes = await toolSearchPlatformDeepAsync('u_karim', 'هل يوجد أغاني لهادئ في المكتبة؟', {
      allowChatSearch: false,
      includeMusicCatalog: true,
      searchScope: 'library_only',
    });
    expect(libraryOnlyRes.cards.some(c => c.kind === 'post')).toBe(false);
  });

  it('triggers varied non-repeating proactive check-ins when full permissions are enabled', async () => {
    const permRes = await fetch(`${baseUrl}/api/ai/permissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        autoExecuteActions: true,
        allowChatSearch: true,
        allowSendMessages: true,
        allowPostSocial: true,
        allowComment: true,
        allowAgentControl: true,
      }),
    });
    expect(permRes.status).toBe(200);
    await new Promise(r => setTimeout(r, 150));

    const notifs = db
      .prepare("SELECT text, type FROM notifications WHERE user_id = 'u_karim' AND type = 'ai_checkin' ORDER BY rowid DESC")
      .all() as Array<{ text: string; type: string }>;
    expect(notifs.length).toBeGreaterThanOrEqual(1);
    const firstMsg = notifs[0].text;

    // Simulate elapsed time and verify next proactive question varies without repeating
    db.prepare("UPDATE ai_permissions SET last_checkin_at = '2020-01-01T00:00:00.000Z' WHERE user_id = 'u_karim'").run();
    const second = await triggerLmAiProactiveCheckIn('u_karim', { immediate: false });
    expect(second.sent).toBe(true);
    expect(second.text).not.toBe(firstMsg);
  });

  it('never leaks internal LM posts/sources when asking about weather or web search topics', async () => {
    expect(isExplicitWebOrGeneralQuery('توقعات الطقس')).toBe(true);
    expect(isExplicitWebOrGeneralQuery('ابحث على الإنترنت عن التكنولوجيا')).toBe(true);
    expect(isExplicitWebOrGeneralQuery('هل يوجد أغاني عمرو دياب في المنشورات؟')).toBe(false);
    expect(cleanWebSearchTopic('ابحث على الإنترنت عن التكنولوجيا')).toBe('التكنولوجيا');

    const weatherPre = await runSmartPlatformPrepassAsync('u_karim', 'توقعات الطقس اليوم');
    expect(weatherPre.platformResults).toEqual([]);
    expect(weatherPre.toolContextText || '').not.toContain('أحدث منشورات المجتمع');

    const webPre = await runSmartPlatformPrepassAsync('u_karim', 'ابحث على الإنترنت عن أحدث التكنولوجيا');
    expect(webPre.platformResults).toEqual([]);
    expect(webPre.toolContextText || '').not.toContain('أحدث منشورات المجتمع');
  });

  it('randomizes feed preview comments (1 or 2 count and shuffled order)', () => {
    // Seed 5 top-level comments on p_1 to check random size/order variance across calls
    for (let i = 1; i <= 5; i++) {
      db.prepare(`
        INSERT OR IGNORE INTO post_comments (id, post_id, user_id, content, created_at)
        VALUES (?, 'p_1', 'u_mariam', ?, datetime('now'))
      `).run(`pc_rand_${i}`, `تعليق عشوائي رقم ${i}`);
    }

    const seenLengths = new Set<number>();
    const seenFirstIds = new Set<string>();
    for (let run = 0; run < 24; run++) {
      const m = loadFeedPreviewCommentsMap(['p_1'], 'u_karim');
      const items = m.get('p_1') || [];
      expect(items.length).toBeGreaterThanOrEqual(1);
      expect(items.length).toBeLessThanOrEqual(2);
      seenLengths.add(items.length);
      if (items[0]?.id) seenFirstIds.add(String(items[0].id));
    }
    expect(seenLengths.size).toBe(2);
    expect(seenFirstIds.size).toBeGreaterThanOrEqual(2);
  });

  it('publishes AI post with platform-matched photo and returns clickable publishedPost bubble summary', async () => {
    db.prepare(`
      INSERT OR REPLACE INTO posts (id, user_id, topic, content, media_url, media_urls_json, location, score, likes_count, created_at)
      VALUES ('p_sunset_seed', 'u_youssef', 'سفر', 'غروب الشمس على نيل القاهرة الساحر', '/uploads/seed/post_cairo.jpg', '["/uploads/seed/post_cairo.jpg"]', 'القاهرة', 5, 3, datetime('now'))
    `).run();

    const pre = await runSmartPlatformPrepassAsync(
      'u_karim',
      'انشر لي منشور عن نيل القاهرة واختار صورة من المنصة مطابقة للمعايير'
    );
    expect(pre.publishedPosts.length).toBeGreaterThanOrEqual(1);
    const pub = pre.publishedPosts[0];
    expect(pub.id).toMatch(/^p_/);
    expect(pub.mediaUrl).toBe('/uploads/seed/post_cairo.jpg');
    expect(pub.mediaSourceLabel).toContain('منصة LM');

    const dbRow = db.prepare('SELECT id, media_url, user_id FROM posts WHERE id = ?').get(pub.id) as {
      id: string;
      media_url: string | null;
      user_id: string;
    };
    expect(dbRow.user_id).toBe('u_karim');
    expect(dbRow.media_url).toBe('/uploads/seed/post_cairo.jpg');

    const manualExecRes = await fetch(`${baseUrl}/api/ai/execute-action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        action: {
          id: 'act_manual_1',
          tool: 'publish_post',
          title: 'نشر',
          description: 'نشر منشور',
          targetLabel: 'المجتمع',
          previewText: 'منشور تجريبي بالصورة',
          params: {
            content: 'منشور تجريبي مباشر بصورة من المنصة',
            topic: 'عام',
            mediaUrl: '/uploads/seed/post_nile.jpg',
            mediaSourceLabel: 'صورة مطابقة من وسائط منصة LM',
          },
        },
      }),
    });
    expect(manualExecRes.status).toBe(200);
    const execBody = (await manualExecRes.json()) as {
      ok: boolean;
      publishedPost?: { id: string; mediaUrl?: string | null };
    };
    expect(execBody.ok).toBe(true);
    expect(execBody.publishedPost?.mediaUrl).toBe('/uploads/seed/post_nile.jpg');
  });

  it('skips DM and notification snapshot injection on casual greetings ("hello", "ازيك") and locks prompt language', async () => {
    expect(isCasualGreetingMessage('hello')).toBe(true);
    expect(isCasualGreetingMessage('Hi there!')).toBe(true);
    expect(isCasualGreetingMessage('ازيك')).toBe(true);
    expect(isCasualGreetingMessage('السلام عليكم')).toBe(true);
    expect(isCasualGreetingMessage('ابحث في الدردشة عن ساهر')).toBe(false);
    expect(isCasualGreetingMessage('هل يوجد رسائل جديدة؟')).toBe(false);

    const enGreetingPre = await runSmartPlatformPrepassAsync('u_karim', 'hello');
    expect(enGreetingPre.toolContextText).toBeNull();
    expect(enGreetingPre.preparedActions).toEqual([]);
    expect(enGreetingPre.platformResults).toEqual([]);
    expect(enGreetingPre.permissionPrompt).toBeNull();

    const arGreetingPre = await runSmartPlatformPrepassAsync('u_karim', 'أهلا ازيك');
    expect(arGreetingPre.toolContextText).toBeNull();
    expect(arGreetingPre.preparedActions).toEqual([]);

    expect(applyPromptLanguageDirective('hello', 'hello')).toContain('Strict Language & Quality Lock');
    expect(applyPromptLanguageDirective('ما أخبار المنصة اليوم؟', 'ما أخبار المنصة اليوم؟')).toContain('تنبيه اللغة والإملاء');
  });

  it('proofreadAndVerifyAiReply catches hallucinated DM leaks, wrong language switches, CJK leaks, and garble ("معية؟")', async () => {
    const brokenQwenReply =
      'أهلاً! وجود هاني كاتبلك "hello" للدردشة الخاصة عندك، وكمان من إشعاراتك مفيش سياق جديد.\nإيه اللي تحب تطلب؟ معية؟';

    const issues = inspectAiReplyIssues('hello', brokenQwenReply);
    expect(issues.needsRewrite).toBe(true);
    expect(issues.reasons).toContain('wrong_language_ar_for_en');
    expect(issues.reasons).toContain('unsolicited_dm_hallucination');
    expect(issues.reasons).toContain('casual_greeting_hallucination');
    expect(issues.reasons).toContain('garbled_token');

    const repairedGreeting = await proofreadAndVerifyAiReply({
      prompt: 'hello',
      reply: brokenQwenReply,
      disableLlmProofread: true,
    });
    expect(repairedGreeting).toMatch(/^[A-Za-z0-9\s!?',.-]+$/);
    expect(repairedGreeting).not.toContain('إشعاراتك');
    expect(repairedGreeting).not.toContain('معية');

    const cleanedCjk = sanitizeCorruptedAiText('البرمجة أسلوب منطقي 中文测试 رائع.\nمعية؟', 'اشرح لي ما هي البرمجة');
    expect(cleanedCjk).not.toMatch(/[\u4E00-\u9FFF]/);
    expect(cleanedCjk).not.toContain('معية');
    expect(cleanedCjk).toContain('البرمجة');
  });

  it('extracts verbatim post text without command leakage and generates clean custom topic posts', async () => {
    const verbSpec = extractPublishPostSpec(
      'انشر لي منشور عن التكنولوجيا واكتب فيه الذكاء الاصطناعي مستقبل العمل وهات صورة تكنولوجيا'
    );
    expect(verbSpec.isPublishRequest).toBe(true);
    expect(verbSpec.mode).toBe('verbatim');
    expect(verbSpec.exactText).toBe('الذكاء الاصطناعي مستقبل العمل');
    expect(verbSpec.exactText).not.toContain('انشر');
    expect(verbSpec.exactText).not.toContain('هات صورة');
    expect(verbSpec.topicLabel).toBe('تكنولوجيا');

    const genSpec = extractPublishPostSpec('انشر لي منشور عن ملابس الشباب وهات صورة من الإنترنت');
    expect(genSpec.isPublishRequest).toBe(true);
    expect(genSpec.mode).toBe('generate');
    expect(genSpec.topicQuery).not.toContain('انشر لي منشور');
    expect(genSpec.wantsExternalMediaOnly).toBe(true);
    expect(genSpec.topicLabel).toBe('أزياء ولايف ستايل');

    const exactPre = await runSmartPlatformPrepassAsync(
      'u_karim',
      'انشر لي منشور واكتب فيه: التكنولوجيا تخدم الإنسان إذا أحسن استخدامها، وبدون صورة'
    );
    expect(exactPre.publishedPosts.length).toBeGreaterThanOrEqual(1);
    expect(exactPre.publishedPosts[0].content).toBe('التكنولوجيا تخدم الإنسان إذا أحسن استخدامها');

    const genPre = await runSmartPlatformPrepassAsync('u_karim', 'انشر لي منشور عن ملابس كاجوال بدون صورة');
    expect(genPre.publishedPosts.length).toBeGreaterThanOrEqual(1);
    expect(genPre.publishedPosts[0].content).not.toContain('انشر لي منشور');
    expect(genPre.publishedPosts[0].content).not.toContain('#LM #محتوى_جديد');
  });

  it('blocks false "published post" claims when publishedCount is 0 (e.g. exhausted tokens or disabled permissions)', async () => {
    const fakePublishReply = 'تم نشر المنشور بنجاح في المجتمع!';
    const truth = {
      publishRequested: true,
      publishedCount: 0,
      publishBlockedReason: 'انتهت التوكنز أو تعذر الاتصال بالنموذج حاليًا، لذلك لم يتم نشر أي منشور.',
    };

    const issues = inspectAiReplyIssues('انشر لي منشور عن التكنولوجيا', fakePublishReply, undefined, truth);
    expect(issues.needsRewrite).toBe(true);
    expect(issues.reasons).toContain('false_publish_claim');

    const verified = await proofreadAndVerifyAiReply({
      prompt: 'انشر لي منشور عن التكنولوجيا',
      reply: fakePublishReply,
      disableLlmProofread: true,
      executionTruth: truth,
    });
    expect(verified).toBe(truth.publishBlockedReason);
    expect(verified).not.toContain('تم نشر المنشور بنجاح');
  });

  it('expands Arabic niche topics into rich English stock keywords and enforces SSRF-safe HTTPS image URLs', () => {
    expect(expandMediaSearchKeywords('تكنولوجيا').englishStockQuery).toContain('technology');
    expect(expandMediaSearchKeywords('ملابس').englishStockQuery).toContain('fashion');
    expect(expandMediaSearchKeywords('حاجة للكبار ساعات فخمة').englishStockQuery).toContain('luxury');

    expect(isSafePublicHttpsUrl('https://pd.w.org/2025/02/photo.jpg')).toBe(true);
    expect(isSafePublicHttpsUrl('http://example.com/photo.jpg')).toBe(false);
    expect(isSafePublicHttpsUrl('https://127.0.0.1/secret.jpg')).toBe(false);
    expect(isSafePublicHttpsUrl('https://192.168.1.10/img.png')).toBe(false);
    expect(isSafePublicHttpsUrl('https://localhost/admin.png')).toBe(false);
  });
});
