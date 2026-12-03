import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { buildAppRouteUrl, parseAppRoute } from '../src/lib/urlRoutes.ts';
import {
  buildFullConversationSummaryContext,
  isConversationSummaryPrompt,
} from '../server/services/chatHelpers.ts';
import {
  AI_SESSION_MAX_MESSAGES,
  buildAiHandoffDigest,
  getAiSessionUsage,
} from '../server/routes/aiProviders.ts';
import { getActiveStoryUserSet, pruneExpiredStories } from '../server/services/common.ts';

function createTempMemoryDb() {
  const mem = new DatabaseSync(':memory:');
  mem.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, display_name TEXT);
    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      content TEXT NOT NULL,
      transcript TEXT,
      msg_type TEXT DEFAULT 'text',
      ai_private_for_user_id TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE stories (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      media_url TEXT NOT NULL,
      caption TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE ai_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      transcript TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);
  return mem;
}

describe('URL Routing Sync & Deep-Link Helpers', () => {
  it('builds and parses section and item routes accurately', () => {
    const chatUrl = buildAppRouteUrl({ tab: 'chat', chatConvId: 'c_team_1' });
    expect(chatUrl).toBe('/?tab=chat&conv=c_team_1');
    const parsedChat = parseAppRoute('/', '?tab=chat&conv=c_team_1');
    expect(parsedChat.tab).toBe('chat');
    expect(parsedChat.chatConvId).toBe('c_team_1');

    const aiUrl = buildAppRouteUrl({ tab: 'ai' });
    expect(aiUrl).toBe('/?tab=ai');
    expect(parseAppRoute('/', '?tab=ai').tab).toBe('ai');

    const postParsed = parseAppRoute('/post/p_123', '');
    expect(postParsed.tab).toBe('social');
    expect(postParsed.postId).toBe('p_123');
  });
});

describe('Full Conversation Proportional AI Summary', () => {
  it('detects Arabic and English conversation summary requests', () => {
    expect(isConversationSummaryPrompt('لخص لي المحادثة من البداية')).toBe(true);
    expect(isConversationSummaryPrompt('please summarize this chat')).toBe(true);
    expect(isConversationSummaryPrompt('صباح الخير يا شباب')).toBe(false);
  });

  it('reads entire conversation chronologically, respects AI privacy, and scales proportionally', () => {
    const mem = createTempMemoryDb();
    mem.prepare('INSERT INTO users (id, display_name) VALUES (?, ?)').run('u1', 'أحمد');
    mem.prepare('INSERT INTO users (id, display_name) VALUES (?, ?)').run('u2', 'سارة');

    for (let i = 1; i <= 45; i++) {
      const uid = i % 2 === 1 ? 'u1' : 'u2';
      mem.prepare(
        'INSERT INTO messages (id, conversation_id, sender_id, content, msg_type) VALUES (?, ?, ?, ?, ?)'
      ).run(`m_${i}`, 'conv_long', uid, `رسالة رقم ${i} تحتوي على تفاصيل مهمة حول خطة العمل والمشروع`, 'text');
    }
    // Private AI message belonging to u2 MUST NOT leak when summarizing for u1
    mem.prepare(
      'INSERT INTO messages (id, conversation_id, sender_id, content, msg_type, ai_private_for_user_id) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('m_priv_u2', 'conv_long', 'lm_ai', 'سر خاص بسارة', 'ai_reply', 'u2');

    const bundle = buildFullConversationSummaryContext({
      database: mem as unknown as Parameters<typeof buildFullConversationSummaryContext>[0]['database'],
      convId: 'conv_long',
      viewerId: 'u1',
    });

    expect(bundle).not.toBeNull();
    expect(bundle!.totalMessages).toBe(45);
    expect(bundle!.scaleTier).toBe('comprehensive');
    expect(bundle!.contextText).toContain('رسالة رقم 1');
    expect(bundle!.contextText).toContain('رسالة رقم 45');
    expect(bundle!.contextText).not.toContain('سر خاص بسارة');

    mem.close();
  });
});

describe('AI Session Limit & Handoff Digest', () => {
  it('enforces session limit across all providers and generates handoff digest', () => {
    const mem = createTempMemoryDb();
    for (let i = 0; i < AI_SESSION_MAX_MESSAGES; i++) {
      mem.prepare('INSERT INTO ai_messages (id, session_id, role, content) VALUES (?, ?, ?, ?)').run(
        `aim_${i}`,
        'ais_test',
        i % 2 === 0 ? 'user' : 'assistant',
        `رسالة رقم ${i}`
      );
    }

    const usage = getAiSessionUsage(mem as unknown as Parameters<typeof getAiSessionUsage>[0], 'ais_test');
    expect(usage.count).toBe(AI_SESSION_MAX_MESSAGES);
    expect(usage.limitReached).toBe(true);

    const digest = buildAiHandoffDigest(
      [
        { role: 'user', content: 'نعمل خطة إطلاق المشروع' },
        { role: 'assistant', content: 'جهزنا خطة من 3 مراحل' },
      ],
      'خطة الإطلاق'
    );
    expect(digest).toContain('خطة الإطلاق');
    expect(digest).toContain('أبرز النقاط الأخيرة');

    mem.close();
  });
});

describe('24-Hour Story Expiry Enforcement', () => {
  it('retains stories within 24 hours and expires/prunes stories older than 24 hours', () => {
    const mem = createTempMemoryDb();
    mem.prepare("INSERT INTO stories (id, user_id, media_url, caption, created_at) VALUES (?, ?, ?, ?, datetime('now', '-2 hours'))").run(
      'st_fresh',
      'u_fresh',
      'text:sunset',
      'قصة حديثة'
    );
    mem.prepare("INSERT INTO stories (id, user_id, media_url, caption, created_at) VALUES (?, ?, ?, ?, datetime('now', '-25 hours'))").run(
      'st_expired',
      'u_expired',
      'text:cyan',
      'قصة قديمة'
    );

    const activeSet = getActiveStoryUserSet(mem as unknown as Parameters<typeof getActiveStoryUserSet>[0]);
    expect(activeSet.has('u_fresh')).toBe(true);
    expect(activeSet.has('u_expired')).toBe(false);

    const pruned = pruneExpiredStories(mem as unknown as Parameters<typeof pruneExpiredStories>[0]);
    expect(pruned).toBe(1);
    const remaining = mem.prepare('SELECT id FROM stories').all() as Array<{ id: string }>;
    expect(remaining.map(r => r.id)).toEqual(['st_fresh']);

    mem.close();
  });
});
