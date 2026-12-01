import { v4 as uuid } from 'uuid';
import { db } from './db.ts';
import { broadcast } from './services/realtime.ts';
import { backfillAgentProfiles, spawnAutonomousAgent, TEMPERAMENT_GUIDES, type AgentTemperament } from './autonomousAgents.ts';
import { createNotification } from './services/common.ts';

export interface AiPermissionRow {
  user_id: string;
  auto_execute_actions: number;
  allow_chat_search: number;
  allow_send_messages: number;
  allow_post_social: number;
  allow_comment: number;
  allow_agent_control: number;
}

export interface PendingAiAction {
  id: string;
  tool: 'send_dm' | 'comment_post' | 'publish_post' | 'control_agents';
  title: string;
  description: string;
  targetLabel: string;
  previewText: string;
  params: Record<string, unknown>;
  executed?: boolean;
  resultMessage?: string;
}

export function getAiPermissions(userId: string): AiPermissionRow {
  const row = db.prepare('SELECT * FROM ai_permissions WHERE user_id = ?').get(userId) as unknown as AiPermissionRow | undefined;
  if (row) return row;
  db.prepare('INSERT OR IGNORE INTO ai_permissions (user_id) VALUES (?)').run(userId);
  return db.prepare('SELECT * FROM ai_permissions WHERE user_id = ?').get(userId) as unknown as AiPermissionRow;
}

export function updateAiPermissions(
  userId: string,
  patch: Partial<{
    autoExecuteActions: boolean;
    allowChatSearch: boolean;
    allowSendMessages: boolean;
    allowPostSocial: boolean;
    allowComment: boolean;
    allowAgentControl: boolean;
  }>
): AiPermissionRow {
  getAiPermissions(userId);
  const fields: Array<[string, number]> = [];
  if (patch.autoExecuteActions !== undefined) fields.push(['auto_execute_actions', patch.autoExecuteActions ? 1 : 0]);
  if (patch.allowChatSearch !== undefined) fields.push(['allow_chat_search', patch.allowChatSearch ? 1 : 0]);
  if (patch.allowSendMessages !== undefined) fields.push(['allow_send_messages', patch.allowSendMessages ? 1 : 0]);
  if (patch.allowPostSocial !== undefined) fields.push(['allow_post_social', patch.allowPostSocial ? 1 : 0]);
  if (patch.allowComment !== undefined) fields.push(['allow_comment', patch.allowComment ? 1 : 0]);
  if (patch.allowAgentControl !== undefined) fields.push(['allow_agent_control', patch.allowAgentControl ? 1 : 0]);

  if (fields.length > 0) {
    const sets = fields.map(([col]) => `${col} = ?`).join(', ');
    db.prepare(`UPDATE ai_permissions SET ${sets}, updated_at = datetime('now') WHERE user_id = ?`).run(
      ...fields.map(([, val]) => val),
      userId
    );
  }
  return getAiPermissions(userId);
}

/**
 * Scoped Read Tool #1: Searches ONLY conversations and messages accessible by actorUserId!
 */
export function toolSearchMyChats(actorUserId: string, query: string): {
  summaryText: string;
  matches: Array<{ convId: string; title: string; type: string; peerUserId: string | null; recentMessages: Array<{ sender: string; text: string; createdAt: string }> }>;
} {
  const cleanQ = (query || '').trim().toLowerCase();
  const convs = db.prepare('SELECT * FROM conversations ORDER BY created_at DESC LIMIT 60').all() as Array<Record<string, unknown>>;
  const leftConvs = new Set(
    (
      db.prepare("SELECT conversation_id FROM conversation_members WHERE user_id = ? AND status = 'left'").all(actorUserId) as Array<{
        conversation_id: string;
      }>
    ).map(r => r.conversation_id)
  );

  const matches: Array<{
    convId: string;
    title: string;
    type: string;
    peerUserId: string | null;
    recentMessages: Array<{ sender: string; text: string; createdAt: string }>;
  }> = [];

  for (const c of convs) {
    const cid = String(c.id);
    if (leftConvs.has(cid)) continue;
    let convTitle = String(c.title || '');
    let peerId: string | null = c.peer_user_id ? String(c.peer_user_id) : null;

    if (c.type === 'dm') {
      if (c.dm_key) {
        const parts = String(c.dm_key).split('::');
        if (!parts.includes(actorUserId)) continue;
        peerId = parts.find(uid => uid !== actorUserId) || null;
        if (peerId) {
          const peer = db.prepare('SELECT display_name, username FROM users WHERE id = ?').get(peerId) as
            | { display_name?: string; username?: string }
            | undefined;
          if (peer?.display_name) convTitle = peer.display_name;
        }
      } else {
        continue;
      }
    }

    const msgs = db
      .prepare(`
        SELECT m.sender_id, m.content, m.transcript, m.created_at, u.display_name
        FROM messages m LEFT JOIN users u ON m.sender_id = u.id
        WHERE m.conversation_id = ?
        ORDER BY m.rowid DESC LIMIT 8
      `)
      .all(cid) as Array<{ sender_id: string; content: string; transcript?: string | null; created_at: string; display_name?: string }>;

    const msgBlob = msgs.map(m => `${m.display_name || ''} ${m.content || ''} ${m.transcript || ''}`).join(' ').toLowerCase();
    const isHit = !cleanQ || convTitle.toLowerCase().includes(cleanQ) || msgBlob.includes(cleanQ);
    if (!isHit) continue;

    matches.push({
      convId: cid,
      title: convTitle,
      type: String(c.type),
      peerUserId: peerId,
      recentMessages: [...msgs].reverse().map(m => ({
        sender: m.sender_id === 'lm_ai' ? 'LM AI' : m.display_name || 'عضو',
        text: m.transcript || m.content || '',
        createdAt: m.created_at,
      })),
    });
    if (matches.length >= 5) break;
  }

  if (matches.length === 0) {
    return { summaryText: `لم يتم العثور على محادثات مطابقة لـ "${query}" في دردشاتك.`, matches: [] };
  }

  const lines = matches.map(m => {
    const msgsStr = m.recentMessages.length
      ? m.recentMessages.map(x => `  - ${x.sender}: ${x.text}`).join('\n')
      : '  (لا توجد رسائل سابقة بعد)';
    return `• محادثة [${m.title}] (convId=${m.convId}, type=${m.type}${m.peerUserId ? `, peerUserId=${m.peerUserId}` : ''}):\n${msgsStr}`;
  });
  return { summaryText: lines.join('\n'), matches };
}

/**
 * Scoped Read Tool #2: Full Platform Public Search (users, posts, comments, videos, autonomous agents)
 */
export function toolSearchPlatform(query: string): { summaryText: string; topUserId?: string; topPostId?: string; topUserName?: string } {
  const clean = (query || '').replace(/^@/, '').trim();
  const like = `%${clean.toLowerCase()}%`;

  const users = db
    .prepare(`
      SELECT id, username, display_name, bio, followers_count, is_ai_account
      FROM users
      WHERE id != 'lm_ai' AND (LOWER(display_name) LIKE ? OR LOWER(username) LIKE ? OR LOWER(bio) LIKE ?)
      ORDER BY followers_count DESC LIMIT 5
    `)
    .all(like, like, like) as Array<{ id: string; username: string; display_name: string; bio?: string; followers_count: number; is_ai_account?: number }>;

  const posts = db
    .prepare(`
      SELECT p.id, p.content, p.likes_count, p.comments_count, p.created_at, u.display_name, u.id as author_id
      FROM posts p JOIN users u ON p.user_id = u.id
      WHERE LOWER(p.content) LIKE ? OR LOWER(u.display_name) LIKE ? OR LOWER(u.username) LIKE ?
      ORDER BY p.rowid DESC LIMIT 6
    `)
    .all(like, like, like) as Array<{
    id: string;
    content: string;
    likes_count: number;
    comments_count: number;
    created_at: string;
    display_name: string;
    author_id: string;
  }>;

  const parts: string[] = [];
  if (users.length > 0) {
    parts.push(
      '[حسابات مطابقة على المنصة]:\n' +
        users.map(u => `• ${u.display_name} (@${u.username}, userId=${u.id}) — "${u.bio || ''}" · متابعون: ${u.followers_count}`).join('\n')
    );
    // Also attach latest post of the top matched user if not already listed
    const topUserPosts = db
      .prepare('SELECT id, content, created_at FROM posts WHERE user_id = ? ORDER BY rowid DESC LIMIT 3')
      .all(users[0].id) as Array<{ id: string; content: string; created_at: string }>;
    if (topUserPosts.length > 0) {
      parts.push(
        `[أحدث منشورات ${users[0].display_name}]:\n` +
          topUserPosts.map(p => `• postId=${p.id}: "${p.content.slice(0, 120)}"`).join('\n')
      );
    }
  }
  if (posts.length > 0) {
    parts.push(
      '[منشورات مطابقة]:\n' +
        posts.map(p => `• postId=${p.id} — ${p.display_name}: "${p.content.slice(0, 130)}" (إعجاب: ${p.likes_count}, تعليقات: ${p.comments_count})`).join('\n')
    );
  }
  if (parts.length === 0) {
    return { summaryText: `لا توجد نتائج عامة مطابقة لـ "${clean}" في الحسابات أو المنشورات.` };
  }
  return {
    summaryText: parts.join('\n\n'),
    topUserId: users[0]?.id,
    topUserName: users[0]?.display_name,
    topPostId: posts[0]?.id,
  };
}

export function toolListAgents(): string {
  backfillAgentProfiles();
  const rows = db
    .prepare(`
      SELECT u.id, u.display_name, u.bio, p.temperament, p.current_mood, p.freedom_directive
      FROM users u LEFT JOIN agent_profiles p ON u.id = p.user_id
      WHERE u.is_ai_account = 1
      ORDER BY u.rowid DESC LIMIT 12
    `)
    .all() as Array<{
    id: string;
    display_name: string;
    bio?: string;
    temperament?: string;
    current_mood?: string;
    freedom_directive?: string;
  }>;
  if (rows.length === 0) return 'لا توجد شخصيات وكيلة نشطة حاليًا.';
  return (
    `[الشخصيات والوكلاء المستقلون على المنصة (${rows.length})]:\n` +
    rows
      .map(r => {
        const lbl = TEMPERAMENT_GUIDES[(r.temperament as AgentTemperament) || 'warm']?.label || r.temperament || 'طبيعي';
        return `• ${r.display_name} (${lbl} · المزاج: ${r.current_mood || 'رايق'}) — ${r.bio || ''}`;
      })
      .join('\n')
  );
}

/**
 * Executes a validated platform action on behalf of the authenticated actorUserId.
 */
export function executeScopedAction(actorUserId: string, action: PendingAiAction): { ok: boolean; message: string; refId?: string } {
  if (!actorUserId || actorUserId === 'lm_ai') {
    return { ok: false, message: 'مطلوب حساب مستخدم صالح لتنفيذ الأمر.' };
  }
  const perms = getAiPermissions(actorUserId);
  const actor = db.prepare('SELECT id, display_name FROM users WHERE id = ?').get(actorUserId) as { id: string; display_name: string } | undefined;
  if (!actor) return { ok: false, message: 'الحساب غير موجود.' };

  if (action.tool === 'send_dm') {
    if (!perms.allow_send_messages) return { ok: false, message: 'تم تعطيل صلاحية إرسال الرسائل في إعداداتك.' };
    const targetUserId = String(action.params.targetUserId || '').trim();
    const convIdInput = String(action.params.convId || '').trim();
    const msgText = String(action.params.messageText || action.previewText || '').trim();
    if (!msgText) return { ok: false, message: 'نص الرسالة فارغ.' };

    let targetConvId = convIdInput;
    if (!targetConvId && targetUserId) {
      const dmKey = [actorUserId, targetUserId].sort().join('::');
      const existing = db.prepare("SELECT id FROM conversations WHERE type = 'dm' AND dm_key = ?").get(dmKey) as { id?: string } | undefined;
      if (existing?.id) {
        targetConvId = existing.id;
      } else {
        const targetUser = db.prepare('SELECT id, display_name, avatar_url FROM users WHERE id = ?').get(targetUserId) as
          | { id: string; display_name: string; avatar_url?: string | null }
          | undefined;
        if (!targetUser) return { ok: false, message: 'المستلم غير موجود.' };
        targetConvId = `c_dm_${uuid().slice(0, 8)}`;
        db.prepare(`
          INSERT INTO conversations (id, type, folder, title, description, avatar_color, avatar_url, creator_id, dm_key, peer_user_id, member_count)
          VALUES (?, 'dm', 'personal', ?, '', '#27272A', ?, ?, ?, ?, 2)
        `).run(targetConvId, targetUser.display_name, targetUser.avatar_url || null, actorUserId, dmKey, targetUserId);
      }
    }
    if (!targetConvId) return { ok: false, message: 'لم يتم تحديد المحادثة المستهدفة.' };

    const msgId = `m_${uuid().slice(0, 8)}`;
    const nowStr = new Date().toISOString();
    db.prepare(`
      INSERT INTO messages (id, conversation_id, sender_id, content, msg_type, ai_consent_ref, created_at)
      VALUES (?, ?, ?, ?, 'text', 'user_delegated_ai', ?)
    `).run(msgId, targetConvId, actorUserId, msgText, nowStr);
    broadcast('chat:message', { conversationId: targetConvId, msgId });

    if (targetUserId) {
      createNotification({
        userId: targetUserId,
        actorId: actorUserId,
        type: 'message',
        text: `أرسل لك رسالة: ${msgText.slice(0, 42)}`,
        refTab: 'chat',
        refId: targetConvId,
      });
    }
    return { ok: true, message: `تم إرسال الرسالة باسمك (${actor.display_name}) إلى ${action.targetLabel} ✓`, refId: targetConvId };
  }

  if (action.tool === 'comment_post') {
    if (!perms.allow_comment) return { ok: false, message: 'تم تعطيل صلاحية التعليق في إعداداتك.' };
    const postId = String(action.params.postId || '').trim();
    const commentText = String(action.params.commentText || action.previewText || '').trim();
    if (!postId || !commentText) return { ok: false, message: 'بيانات المنشور أو التعليق غير مكتملة.' };

    const post = db.prepare('SELECT id, user_id FROM posts WHERE id = ?').get(postId) as { id: string; user_id: string } | undefined;
    if (!post) return { ok: false, message: 'المنشور غير موجود.' };

    const cid = `pc_${uuid().slice(0, 8)}`;
    const nowStr = new Date().toISOString();
    db.prepare(`
      INSERT INTO post_comments (id, post_id, user_id, parent_id, content, ai_summoned, created_at)
      VALUES (?, ?, ?, NULL, ?, 0, ?)
    `).run(cid, postId, actorUserId, commentText, nowStr);
    db.prepare('UPDATE posts SET comments_count = comments_count + 1 WHERE id = ?').run(postId);
    broadcast('social:new_post', { id: postId });

    if (post.user_id !== actorUserId) {
      createNotification({
        userId: post.user_id,
        actorId: actorUserId,
        type: 'comment',
        text: `علّق على منشورك: ${commentText.slice(0, 42)}`,
        refTab: 'social',
        refId: postId,
      });
    }
    return { ok: true, message: `تم نشر تعليقك باسمك على منشور ${action.targetLabel} ✓`, refId: postId };
  }

  if (action.tool === 'publish_post') {
    if (!perms.allow_post_social) return { ok: false, message: 'تم تعطيل صلاحية النشر في إعداداتك.' };
    const content = String(action.params.content || action.previewText || '').trim();
    if (!content) return { ok: false, message: 'محتوى المنشور فارغ.' };
    const pid = `p_${uuid().slice(0, 8)}`;
    const nowStr = new Date().toISOString();
    db.prepare(`
      INSERT INTO posts (id, user_id, topic, content, media_url, media_urls_json, location, score, likes_count, comments_count, shares_count, created_at)
      VALUES (?, ?, ?, ?, NULL, '[]', 'القاهرة', 1, 1, 0, 0, ?)
    `).run(pid, actorUserId, String(action.params.topic || 'عام'), content, nowStr);
    broadcast('social:new_post', { id: pid });
    return { ok: true, message: `تم نشر المنشور باسمك (${actor.display_name}) في المجتمع ✓`, refId: pid };
  }

  if (action.tool === 'control_agents') {
    if (!perms.allow_agent_control) return { ok: false, message: 'تم تعطيل صلاحية إدارة الوكلاء في إعداداتك.' };
    const count = Math.min(5, Math.max(0, Number(action.params.spawnCount || 0)));
    const directive = String(action.params.directive || action.previewText || '').trim();
    const spawned: string[] = [];
    for (let i = 0; i < count; i++) {
      const s = spawnAutonomousAgent({ directive, createdBy: actorUserId });
      spawned.push(s.displayName);
    }
    if (directive) {
      db.prepare("UPDATE agent_profiles SET freedom_directive = ?, updated_at = datetime('now')").run(directive.slice(0, 260));
    }
    const extra = spawned.length > 0 ? `تم توليد ${spawned.join('، ')} بنجاح` : 'تم توجيه الوكلاء وتحديث حرية التعبير والسلوك';
    return { ok: true, message: `${extra} ✓` };
  }

  return { ok: false, message: 'إجراء غير مدعوم.' };
}

/**
 * Inspects user's prompt for platform read lookups & actionable user commands (chats, posts, DM sending, commenting, posting, directing AI agents).
 */
export function runPlatformToolPrepass(actorUserId: string, prompt: string): {
  toolContextText: string | null;
  preparedActions: PendingAiAction[];
  autoExecutedSummaries: string[];
} {
  const clean = (prompt || '').trim();
  if (!clean || !actorUserId) return { toolContextText: null, preparedActions: [], autoExecutedSummaries: [] };

  const contexts: string[] = [];
  const preparedActions: PendingAiAction[] = [];
  const autoExecutedSummaries: string[] = [];
  const perms = getAiPermissions(actorUserId);

  // Extract Arabic/Latin person or topic keywords cleanly (full display_name / username first, then unique first-name match)
  const knownUsers = db
    .prepare("SELECT id, display_name, username FROM users WHERE id != 'lm_ai'")
    .all() as Array<{ id: string; display_name: string; username: string }>;
  const matchedUser =
    knownUsers.find(
      u =>
        (u.display_name.length >= 3 && clean.includes(u.display_name)) ||
        (u.username.length >= 3 && clean.toLowerCase().includes(u.username.toLowerCase()))
    ) ||
    knownUsers.find(u => {
      const first = (u.display_name || '').trim().split(/\s+/)[0] || '';
      if (first.length < 3) return false;
      return new RegExp(`(?:^|[\\sلـ])${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[\\s،:])`, 'i').test(clean);
    });

  const wantsChatSearch = /(ابحث.*دردش|في الدردشة|المحادثات|رسائل|شات|ابعت\s*ل|ابعث\s*ل|أرسل\s*ل|راسل|كلم\s)/i.test(clean);
  const wantsPlatformLookup = /(ابحث|منشور|بوست|تعليق|حساب|ملف|مريم|يوسف|كريم|نور|عمر|ساهر|الوكلاء|الشخصيات|في المنصة)/i.test(clean);
  const wantsAgentsInfo = /(الشخصيات|الوكلاء|agents|الـ\s*ai\s*اللي|توليد شخصي|تحكم\s*في)/i.test(clean);

  if (wantsChatSearch) {
    const q =
      matchedUser?.display_name ||
      clean
        .replace(/ابحث لي في الدردشة عندي عن|ابحث في الدردشة عن|ابعت|ابعث|أرسل|راسل/gi, '')
        .trim()
        .slice(0, 40);
    const chatHit = toolSearchMyChats(actorUserId, q);
    contexts.push(`[نتائج البحث داخل دردشاتك الخاصة]:\n${chatHit.summaryText}`);
  }

  if (wantsPlatformLookup || matchedUser) {
    const q = matchedUser?.display_name || clean.slice(0, 50);
    const plat = toolSearchPlatform(q);
    contexts.push(`[بيانات المنصة الحية]:\n${plat.summaryText}`);
  }

  if (wantsAgentsInfo) {
    contexts.push(toolListAgents());
  }

  // Detect explicit write/delegated command intent
  // 1) Comment on a user's post / feed
  const commentMatch =
    clean.match(/(?:اكتب|علق|رد|أضف)\s*(?:لها|له|لـ\s*\S+)?\s*تعليق[اً]?\s*(?:و?(?:قول|أقول|تقول|يقول)(?:ها|ه|لها|له)?|نص[هـ]?|ب[ـ:]|:)?\s*["«]?(.+?)["»]?$/i) ||
    clean.match(/(?:تعليق[اً]?\s*(?:على\s*منشور.*?)?(?:وهو|يقول|نص|بـ|:))\s*["«]?(.+?)["»]?$/i);

  // 2) Send a DM to someone
  const wantsSendDmVerb = /(?:ابعت|ابعث|أرسل|راسل|اكتب\s*(?:لـ?\s*\S+|إلى\s+\S+)|كلم\s+\S+)/i.test(clean);
  const dmMatch = clean.match(
    /(?:ابعت|ابعث|أرسل|راسل|اكتب)\s*(?:لـ\s*|ل|إلى\s+)([^\s:،]+(?:\s+[^\s:،]+)?)\s*(?:في الدردشة|في الشات|على الخاص)?\s*(?:و?(?:قول|أقول|تقول|رسالة|نصها)(?:ها|ه|لها|له)?|:|بـ)?\s*["«]?(.+?)["»]?$/i
  );

  // 3) Publish a social post
  const postMatch = clean.match(/(?:انشر|نشر)\s*(?:لي\s*)?منشور(?:اً|ا)?\s*(?:بيقول|يقول|عن|نص[هـ]?|:)?\s*["«]?(.+?)["»]?$/i);

  // 4) Spawn / direct autonomous agents
  const agentSpawnMatch = clean.match(/(?:أنشئ|انشئ|ولد|اعمل|اضف|أضف)\s*(\d+)?\s*(?:شخصي|وكيل|agents?)/i);
  const agentDirectMatch = !agentSpawnMatch && /(?:خلي الشخصيات|وجه الشخصيات|خلي الوكلاء|خلي ساهر|خلي .* ينشر)/i.test(clean);

  if (commentMatch && matchedUser) {
    const plat = toolSearchPlatform(matchedUser.display_name);
    const targetPost = db
      .prepare('SELECT id, content FROM posts WHERE user_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(matchedUser.id) as { id: string; content: string } | undefined;
    const rawMsg = (commentMatch[1] || '')
      .replace(/^(و?(?:قول|أقول|تقول)(?:ها|ه|لها|له)?\s*)/i, '')
      .replace(/وهكذا\.?$/i, '')
      .trim();
    if (targetPost && rawMsg) {
      preparedActions.push({
        id: `act_${uuid().slice(0, 7)}`,
        tool: 'comment_post',
        title: 'كتابة تعليق باسمك',
        description: `التعليق على منشور ${matchedUser.display_name}`,
        targetLabel: matchedUser.display_name,
        previewText: rawMsg,
        params: { postId: targetPost.id || plat.topPostId, commentText: rawMsg },
      });
    }
  } else if (matchedUser && (wantsSendDmVerb || /(?:وقول|أقول|تقول)(?:ها|ه|لها|له)/i.test(clean))) {
    const recipient = matchedUser;
    const anchor = clean.includes(recipient.display_name)
      ? recipient.display_name
      : (recipient.display_name.split(/\s+/)[0] || recipient.username);
    const idx = clean.indexOf(anchor);
    const afterName = idx >= 0 ? clean.slice(idx + anchor.length) : clean;
    const cleanedTail = afterName
      .replace(/^[\s،:]*(?:في الدردشة|في الشات|على الخاص)?[\s،:]*/i, '')
      .replace(/^(?:و?(?:قول|أقول|تقول)(?:ها|ه|لها|له)?|رسالة(?:\s*تقول)?|نصها|بـ|:)\s*/i, '')
      .replace(/^["«]+|["»]+$/g, '')
      .replace(/وهكذا\.?$/i, '')
      .trim();
    const rawText = cleanedTail || (dmMatch?.[2] || '').replace(/وهكذا\.?$/i, '').trim();
    if (recipient && rawText) {
      preparedActions.push({
        id: `act_${uuid().slice(0, 7)}`,
        tool: 'send_dm',
        title: 'إرسال رسالة دردشة باسمك',
        description: `إرسال رسالة خاصة إلى ${recipient.display_name}`,
        targetLabel: recipient.display_name,
        previewText: rawText,
        params: { targetUserId: recipient.id, messageText: rawText },
      });
    }
  }

  if (postMatch && postMatch[1]?.trim()) {
    const body = postMatch[1].trim().replace(/وهكذا\.?$/i, '').trim();
    if (body) {
      preparedActions.push({
        id: `act_${uuid().slice(0, 7)}`,
        tool: 'publish_post',
        title: 'نشر منشور باسمك',
        description: 'نشر في صفحة المجتمع بحسابك',
        targetLabel: 'المجتمع',
        previewText: body,
        params: { content: body, topic: 'عام' },
      });
    }
  }

  if (agentSpawnMatch || agentDirectMatch) {
    const cnt = agentSpawnMatch ? Number(agentSpawnMatch[1] || 2) : 0;
    preparedActions.push({
      id: `act_${uuid().slice(0, 7)}`,
      tool: 'control_agents',
      title: cnt > 0 ? `توليد ${cnt} شخصيات ذكية مستقلة` : 'توجيه الوكلاء الذكيين',
      description: 'إدارة وتوجيه الشخصيات المستقلة بالمنصة',
      targetLabel: 'وكلاء LM المستقلون',
      previewText: clean.slice(0, 180),
      params: { spawnCount: cnt, directive: clean },
    });
  }

  // Execute automatically ONLY if user granted autoExecuteActions permission!
  if (perms.auto_execute_actions && preparedActions.length > 0) {
    for (const act of preparedActions) {
      const execOut = executeScopedAction(actorUserId, act);
      act.executed = execOut.ok;
      act.resultMessage = execOut.message;
      autoExecutedSummaries.push(execOut.message);
    }
    contexts.push(`[إجراءات تم تنفيذها تلقائيًا بتفويضك]:\n${autoExecutedSummaries.join('\n')}`);
  } else if (preparedActions.length > 0) {
    contexts.push(
      `[إجراءات جاهزة تنتظر موافقة المستخدم (لا تدّعي أنك نفذتها بعد، بل اعرضها عليه بوضوح ليؤكدها بزر التنفيذ)]:\n` +
        preparedActions.map(a => `• ${a.title} -> ${a.targetLabel}: "${a.previewText}"`).join('\n')
    );
  }

  return {
    toolContextText: contexts.length > 0 ? contexts.join('\n\n') : null,
    preparedActions,
    autoExecutedSummaries,
  };
}
