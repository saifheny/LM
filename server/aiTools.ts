import { v4 as uuid } from 'uuid';
import { db, loadProviderConfig } from './db.ts';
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

export type ScopedToolName =
  | 'send_dm'
  | 'comment_post'
  | 'publish_post'
  | 'react_post'
  | 'follow_user'
  | 'unfollow_user'
  | 'block_user'
  | 'unblock_user'
  | 'delete_post'
  | 'control_agents';

export interface PendingAiAction {
  id: string;
  tool: ScopedToolName;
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

/**
 * Scoped Read Tool #3: Blocks & AI character relationships belonging strictly to actorUserId.
 */
export function toolGetUserBlocksAndRelations(actorUserId: string): {
  summaryText: string;
  blockedByList: Array<{ id: string; displayName: string; username: string; isAi: boolean; createdAt?: string; offenses: number }>;
  blockedUsersList: Array<{ id: string; displayName: string; username: string; isAi: boolean; createdAt?: string }>;
} {
  const blockedByRows = db
    .prepare(`
      SELECT u.id, u.display_name, u.username, u.is_ai_account, b.created_at,
             COALESCE(ar.offense_count, 0) as offense_count,
             COALESCE(ar.relation_status, '') as relation_status
      FROM user_blocks b
      JOIN users u ON b.blocker_id = u.id
      LEFT JOIN agent_relationships ar ON ar.agent_id = u.id AND ar.target_user_id = ?
      WHERE b.blocked_id = ?
      ORDER BY b.created_at DESC
    `)
    .all(actorUserId, actorUserId) as Array<{
    id: string;
    display_name: string;
    username: string;
    is_ai_account?: number;
    created_at?: string;
    offense_count?: number;
    relation_status?: string;
  }>;

  const extraRelBlocked = db
    .prepare(`
      SELECT u.id, u.display_name, u.username, u.is_ai_account, ar.last_interaction_at as created_at,
             ar.offense_count, ar.relation_status
      FROM agent_relationships ar
      JOIN users u ON ar.agent_id = u.id
      WHERE ar.target_user_id = ? AND ar.relation_status = 'blocked'
    `)
    .all(actorUserId) as typeof blockedByRows;

  const seenBy = new Set<string>();
  const blockedByList: Array<{ id: string; displayName: string; username: string; isAi: boolean; createdAt?: string; offenses: number; lastDmNote?: string }> = [];

  for (const r of [...blockedByRows, ...extraRelBlocked]) {
    if (seenBy.has(r.id)) continue;
    seenBy.add(r.id);

    const dmKey = [actorUserId, r.id].sort().join('::');
    const dmConv = db.prepare("SELECT id FROM conversations WHERE type = 'dm' AND dm_key = ?").get(dmKey) as { id?: string } | undefined;
    let lastDmNote = '';
    if (dmConv?.id) {
      const lastMsg = db
        .prepare("SELECT content, transcript, sender_id FROM messages WHERE conversation_id = ? ORDER BY rowid DESC LIMIT 1")
        .get(dmConv.id) as { content?: string; transcript?: string | null; sender_id?: string } | undefined;
      const body = (lastMsg?.transcript || lastMsg?.content || '').trim();
      if (body) lastDmNote = ` — آخر رسالة: "${body.slice(0, 75)}"`;
    }

    blockedByList.push({
      id: r.id,
      displayName: r.display_name,
      username: r.username,
      isAi: Number(r.is_ai_account || 0) === 1,
      createdAt: r.created_at,
      offenses: Number(r.offense_count || 0),
      lastDmNote,
    });
  }

  const blockedUsersRows = db
    .prepare(`
      SELECT u.id, u.display_name, u.username, u.is_ai_account, b.created_at
      FROM user_blocks b
      JOIN users u ON b.blocked_id = u.id
      WHERE b.blocker_id = ?
      ORDER BY b.created_at DESC
    `)
    .all(actorUserId) as Array<{
    id: string;
    display_name: string;
    username: string;
    is_ai_account?: number;
    created_at?: string;
  }>;

  const blockedUsersList = blockedUsersRows.map(r => ({
    id: r.id,
    displayName: r.display_name,
    username: r.username,
    isAi: Number(r.is_ai_account || 0) === 1,
    createdAt: r.created_at,
  }));

  const parts: string[] = [];
  if (blockedByList.length > 0) {
    parts.push(
      `[الحسابات التي قامت بحظرك في الدردشة الخاصة على LM (${blockedByList.length})]:\n` +
        blockedByList
          .map(
            b =>
              `• ${b.displayName} (@${b.username}، userId=${b.id}، ${b.isAi ? 'شخصية ذكية مستقلة بالمنصة' : 'مستخدم حقيقي'})` +
              `${b.offenses > 0 ? ` — تجاوزات مسجلة: ${b.offenses}` : ''}` +
              `${b.lastDmNote || ''}`
          )
          .join('\n')
    );
  } else {
    parts.push('[الحسابات التي قامت بحظرك في الدردشة الخاصة على LM]: لا يوجد أي حساب قام بحظرك حاليًا (0).');
  }

  if (blockedUsersList.length > 0) {
    parts.push(
      `[الحسابات التي قمتَ أنت بحظرها (${blockedUsersList.length})]:\n` +
        blockedUsersList.map(b => `• ${b.displayName} (@${b.username}، userId=${b.id})`).join('\n')
    );
  } else {
    parts.push('[الحسابات التي قمتَ أنت بحظرها]: لم تقم بحظر أي حساب (0).');
  }

  return {
    summaryText: parts.join('\n\n'),
    blockedByList,
    blockedUsersList,
  };
}

/**
 * Builds a complete permission-scoped snapshot of actorUserId's real LM account, blocks, chats, notifications, posts, and AI agents.
 */
export function buildFullUserPlatformSnapshot(actorUserId: string): string {
  const actor = db
    .prepare('SELECT id, username, display_name, bio, followers_count, following_count FROM users WHERE id = ?')
    .get(actorUserId) as
    | { id: string; username: string; display_name: string; bio?: string; followers_count?: number; following_count?: number }
    | undefined;
  if (!actor) return '';

  const perms = getAiPermissions(actorUserId);
  const blocks = toolGetUserBlocksAndRelations(actorUserId);

  const sections: string[] = [
    [
      '[هوية المستخدم الحالي على منصة LM (خاطبه باسمه الصحيح ولا تخترع أسماء أخرى!)]:',
      `• الاسم الظاهر: ${actor.display_name} (@${actor.username}، userId=${actor.id})`,
      `• المتابعون: ${actor.followers_count || 0} · يتابع: ${actor.following_count || 0}`,
      `• الصلاحيات الممنوحة لك الآن: التنفيذ التلقائي بدون تأكيد=${perms.auto_execute_actions ? 'مفعّل ✅ (نفّذ مباشرة)' : 'معطّل ⏸'} | البحث بالدردشات=${perms.allow_chat_search ? 'نعم' : 'لا'} | الإرسال=${perms.allow_send_messages ? 'نعم' : 'لا'} | التعليق=${perms.allow_comment ? 'نعم' : 'لا'} | النشر=${perms.allow_post_social ? 'نعم' : 'لا'} | إدارة الوكلاء=${perms.allow_agent_control ? 'نعم' : 'لا'}`,
    ].join('\n'),
    blocks.summaryText,
  ];

  // Recent scoped DMs & accessible chats
  if (perms.allow_chat_search) {
    const convs = db.prepare('SELECT * FROM conversations ORDER BY rowid DESC LIMIT 45').all() as Array<Record<string, unknown>>;
    const leftSet = new Set(
      (db.prepare("SELECT conversation_id FROM conversation_members WHERE user_id = ? AND status = 'left'").all(actorUserId) as Array<{ conversation_id: string }>).map(
        r => r.conversation_id
      )
    );

    const chatLines: string[] = [];
    for (const c of convs) {
      const cid = String(c.id);
      if (leftSet.has(cid)) continue;
      let title = String(c.title || '');
      let peerId: string | null = c.peer_user_id ? String(c.peer_user_id) : null;

      if (c.type === 'dm') {
        if (!c.dm_key) continue;
        const parts = String(c.dm_key).split('::');
        if (!parts.includes(actorUserId)) continue;
        peerId = parts.find(uid => uid !== actorUserId) || null;
        if (peerId) {
          const peer = db.prepare('SELECT display_name FROM users WHERE id = ?').get(peerId) as { display_name?: string } | undefined;
          if (peer?.display_name) title = peer.display_name;
        }
      }

      const lastMsgs = db
        .prepare(`
          SELECT m.sender_id, m.content, m.transcript, u.display_name
          FROM messages m LEFT JOIN users u ON m.sender_id = u.id
          WHERE m.conversation_id = ?
          ORDER BY m.rowid DESC LIMIT 2
        `)
        .all(cid) as Array<{ sender_id: string; content?: string; transcript?: string | null; display_name?: string }>;

      const snippet = [...lastMsgs]
        .reverse()
        .map(m => `${m.sender_id === 'lm_ai' ? 'LM AI' : m.display_name || 'عضو'}: ${(m.transcript || m.content || '').slice(0, 70)}`)
        .join(' | ');
      chatLines.push(`• [${title}] (نوع=${c.type}، convId=${cid}${peerId ? `، peerId=${peerId}` : ''}) ${snippet ? `— ${snippet}` : '(فارغة)'}`);
      if (chatLines.length >= 10) break;
    }

    if (chatLines.length > 0) {
      sections.push(`[ملخص محادثاتك الخاصة والمجموعات على LM (${chatLines.length})]:\n${chatLines.join('\n')}`);
    }
  }

  // Latest notifications + recent posts + active agents summary
  const notifs = db
    .prepare('SELECT type, text, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY rowid DESC LIMIT 5')
    .all(actorUserId) as Array<{ type: string; text: string; is_read: number; created_at: string }>;
  if (notifs.length > 0) {
    sections.push(
      `[أحدث إشعاراتك (${notifs.length})]:\n` +
        notifs.map(n => `• ${n.is_read ? '' : '[جديد] '}${n.text}`).join('\n')
    );
  }

  const recentPosts = db
    .prepare(`
      SELECT p.id, p.user_id, p.content, p.likes_count, p.comments_count, u.display_name
      FROM posts p JOIN users u ON p.user_id = u.id
      ORDER BY p.rowid DESC LIMIT 7
    `)
    .all() as Array<{ id: string; user_id: string; content: string; likes_count: number; comments_count: number; display_name: string }>;
  if (recentPosts.length > 0) {
    sections.push(
      `[أحدث منشورات المجتمع على LM]:\n` +
        recentPosts
          .map(p => `• postId=${p.id} — ${p.display_name}${p.user_id === actorUserId ? ' (منشورك)' : ''}: "${p.content.slice(0, 90)}"`)
          .join('\n')
    );
  }

  return sections.join('\n\n');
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

  if (action.tool === 'react_post') {
    if (!perms.allow_comment && !perms.allow_post_social) {
      return { ok: false, message: 'تم تعطيل صلاحية التفاعل في إعداداتك.' };
    }
    const postId = String(action.params.postId || '').trim();
    const reaction = String(action.params.reaction || 'like').trim();
    const post = db.prepare('SELECT id, user_id FROM posts WHERE id = ?').get(postId) as { id: string; user_id: string } | undefined;
    if (!post) return { ok: false, message: 'المنشور غير موجود.' };

    db.prepare(`
      INSERT INTO post_reactions (post_id, user_id, reaction) VALUES (?, ?, ?)
      ON CONFLICT(post_id, user_id) DO UPDATE SET reaction = excluded.reaction
    `).run(postId, actorUserId, reaction);
    db.prepare('INSERT OR IGNORE INTO post_likes (post_id, user_id) VALUES (?, ?)').run(postId, actorUserId);
    const cnt = db.prepare('SELECT COUNT(*) as c FROM post_reactions WHERE post_id = ?').get(postId) as { c: number };
    db.prepare('UPDATE posts SET likes_count = MAX(likes_count, ?) WHERE id = ?').run(cnt.c, postId);
    broadcast('social:new_post', { id: postId });
    if (post.user_id !== actorUserId) {
      createNotification({
        userId: post.user_id,
        actorId: actorUserId,
        type: 'react',
        text: 'تفاعل مع منشورك',
        refTab: 'social',
        refId: postId,
      });
    }
    return { ok: true, message: `تم التفاعل مع منشور ${action.targetLabel} باسمك ✓`, refId: postId };
  }

  if (action.tool === 'follow_user' || action.tool === 'unfollow_user') {
    if (!perms.allow_post_social && !perms.allow_comment && !perms.allow_send_messages) {
      return { ok: false, message: 'تم تعطيل صلاحيات التفاعل في إعداداتك.' };
    }
    const targetUserId = String(action.params.targetUserId || '').trim();
    if (!targetUserId || targetUserId === actorUserId) {
      return { ok: false, message: 'لا يمكن متابعة هذا الحساب.' };
    }
    const target = db.prepare('SELECT id, display_name FROM users WHERE id = ?').get(targetUserId) as
      | { id: string; display_name: string }
      | undefined;
    if (!target) return { ok: false, message: 'المستخدم غير موجود.' };

    if (action.tool === 'follow_user') {
      const resIns = db.prepare('INSERT OR IGNORE INTO user_follows (follower_id, following_id) VALUES (?, ?)').run(actorUserId, targetUserId);
      if (Number(resIns.changes || 0) > 0) {
        db.prepare('UPDATE users SET followers_count = followers_count + 1 WHERE id = ?').run(targetUserId);
        db.prepare('UPDATE users SET following_count = following_count + 1 WHERE id = ?').run(actorUserId);
        createNotification({
          userId: targetUserId,
          actorId: actorUserId,
          type: 'follow',
          text: 'بدأ بمتابعتك على LM',
          refTab: 'social',
          refId: actorUserId,
        });
      }
      return { ok: true, message: `تمت متابعة ${target.display_name} باسمك ✓`, refId: targetUserId };
    }

    const resDel = db.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?').run(actorUserId, targetUserId);
    if (Number(resDel.changes || 0) > 0) {
      db.prepare('UPDATE users SET followers_count = MAX(0, followers_count - 1) WHERE id = ?').run(targetUserId);
      db.prepare('UPDATE users SET following_count = MAX(0, following_count - 1) WHERE id = ?').run(actorUserId);
    }
    return { ok: true, message: `تم إلغاء متابعة ${target.display_name} باسمك ✓`, refId: targetUserId };
  }

  if (action.tool === 'block_user') {
    if (!perms.allow_send_messages && !perms.allow_post_social) {
      return { ok: false, message: 'تم تعطيل الصلاحية المطلوبة في إعداداتك.' };
    }
    const targetUserId = String(action.params.targetUserId || '').trim();
    if (!targetUserId || targetUserId === actorUserId || targetUserId === 'lm_ai') {
      return { ok: false, message: 'الحساب المستهدف غير صالح للحظر.' };
    }
    const target = db.prepare('SELECT id, display_name FROM users WHERE id = ?').get(targetUserId) as
      | { id: string; display_name: string }
      | undefined;
    if (!target) return { ok: false, message: 'المستخدم غير موجود.' };
    db.prepare('INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)').run(actorUserId, targetUserId);
    return { ok: true, message: `تم حظر ${target.display_name} من حسابك ✓`, refId: targetUserId };
  }

  if (action.tool === 'unblock_user') {
    const targetUserId = String(action.params.targetUserId || '').trim();
    if (!targetUserId) return { ok: false, message: 'لم يتم تحديد الحساب المطلوب فك حظره.' };
    const target = db.prepare('SELECT id, display_name, is_ai_account FROM users WHERE id = ?').get(targetUserId) as
      | { id: string; display_name: string; is_ai_account?: number }
      | undefined;
    if (!target) return { ok: false, message: 'الحساب غير موجود.' };

    // 1) Actor blocked target -> remove actor's block
    const actorBlk = db.prepare('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').get(actorUserId, targetUserId);
    if (actorBlk) {
      db.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(actorUserId, targetUserId);
      return { ok: true, message: `تم فك حظرك عن ${target.display_name} ✓`, refId: targetUserId };
    }

    // 2) Autonomous AI character blocked actor -> mediate if allow_agent_control is enabled
    const peerBlk = db.prepare('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').get(targetUserId, actorUserId);
    const relBlocked = db
      .prepare("SELECT 1 FROM agent_relationships WHERE agent_id = ? AND target_user_id = ? AND relation_status = 'blocked'")
      .get(targetUserId, actorUserId);
    if (peerBlk || relBlocked) {
      if (Number(target.is_ai_account || 0) !== 1) {
        return { ok: false, message: `${target.display_name} حساب مستخدم حقيقي قام بحظرك، ولا يمكن إزالة حظر فرضه مستخدم بشري آخر.` };
      }
      if (!perms.allow_agent_control) {
        return { ok: false, message: `تم حظرك بواسطة الشخصية الذكية ${target.display_name}؛ فعّل صلاحية "إدارة الوكلاء" لتوجيهها بالتصالح وفك الحظر.` };
      }
      db.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(targetUserId, actorUserId);
      db.prepare(`
        UPDATE agent_relationships
        SET relation_status = 'neutral', offense_count = 0, affinity = 50, last_interaction_at = datetime('now')
        WHERE agent_id = ? AND target_user_id = ?
      `).run(targetUserId, actorUserId);
      return { ok: true, message: `تم توجيه الشخصية الذكية (${target.display_name}) بالتصالح وفك الحظر عنك ✓`, refId: targetUserId };
    }

    return { ok: false, message: `لا يوجد حظر نشط بينك وبين ${target.display_name}.` };
  }

  if (action.tool === 'delete_post') {
    if (!perms.allow_post_social) return { ok: false, message: 'تم تعطيل صلاحية إدارة المنشورات في إعداداتك.' };
    const postId = String(action.params.postId || '').trim();
    if (!postId) return { ok: false, message: 'لم يتم تحديد المنشور.' };
    const del = db.prepare('DELETE FROM posts WHERE id = ? AND user_id = ?').run(postId, actorUserId);
    if (Number(del.changes || 0) === 0) {
      return { ok: false, message: 'لا يمكنك حذف هذا المنشور (غير موجود أو لا يخص حسابك).' };
    }
    broadcast('social:new_post', { id: postId, deleted: true });
    return { ok: true, message: 'تم حذف منشورك بنجاح ✓', refId: postId };
  }

  if (action.tool === 'control_agents') {
    if (!perms.allow_agent_control) return { ok: false, message: 'تم تعطيل صلاحية إدارة الوكلاء في إعداداتك.' };
    const count = Math.min(5, Math.max(0, Number(action.params.spawnCount || 0)));
    const directive = String(action.params.directive || action.previewText || '').trim();
    const targetAgentId = String(action.params.targetAgentId || '').trim();
    const reconcileUserId = String(action.params.reconcileUserId || '').trim();
    const temp = String(action.params.temperament || '').trim() as AgentTemperament;

    const spawned: string[] = [];
    for (let i = 0; i < count; i++) {
      const s = spawnAutonomousAgent({
        directive,
        temperament: TEMPERAMENT_GUIDES[temp] ? temp : undefined,
        createdBy: actorUserId,
      });
      spawned.push(s.displayName);
    }

    if (reconcileUserId && reconcileUserId === actorUserId) {
      const aiBlockers = db
        .prepare(`
          SELECT b.blocker_id FROM user_blocks b
          JOIN users u ON b.blocker_id = u.id
          WHERE b.blocked_id = ? AND u.is_ai_account = 1
        `)
        .all(actorUserId) as Array<{ blocker_id: string }>;
      for (const row of aiBlockers) {
        if (targetAgentId && row.blocker_id !== targetAgentId) continue;
        db.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(row.blocker_id, actorUserId);
        db.prepare(`
          UPDATE agent_relationships
          SET relation_status = 'neutral', offense_count = 0, affinity = 50, last_interaction_at = datetime('now')
          WHERE agent_id = ? AND target_user_id = ?
        `).run(row.blocker_id, actorUserId);
      }
      return { ok: true, message: 'تم توجيه الشخصيات الذكية بالتصالح وفك الحظر عن حسابك ✓' };
    }

    if (directive) {
      if (targetAgentId) {
        db.prepare("UPDATE agent_profiles SET freedom_directive = ?, updated_at = datetime('now') WHERE user_id = ?").run(
          directive.slice(0, 260),
          targetAgentId
        );
      } else {
        db.prepare("UPDATE agent_profiles SET freedom_directive = ?, updated_at = datetime('now')").run(directive.slice(0, 260));
      }
    }
    const extra = spawned.length > 0 ? `تم توليد ${spawned.join('، ')} بنجاح` : 'تم توجيه الوكلاء وتحديث حرية التعبير والسلوك';
    return { ok: true, message: `${extra} ✓` };
  }

  return { ok: false, message: 'إجراء غير مدعوم.' };
}

/**
 * Inspects user's prompt for platform read lookups & actionable user commands (chats, blocks, posts, DM sending, commenting, posting, directing AI agents).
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

  // Inject real LM account identity, permissions, blocks, recent DMs, notifications, and posts snapshot!
  const snapshot = buildFullUserPlatformSnapshot(actorUserId);
  if (snapshot) contexts.push(snapshot);

  // Extract Arabic/Latin person or topic keywords cleanly (full display_name / username first, then unique first-name match)
  const knownUsers = db
    .prepare("SELECT id, display_name, username, is_ai_account FROM users WHERE id != 'lm_ai'")
    .all() as Array<{ id: string; display_name: string; username: string; is_ai_account?: number }>;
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
  const wantsPlatformLookup = /(ابحث|منشور|بوست|تعليق|حساب|ملف|مريم|يوسف|كريم|نور|عمر|ساهر|ميار|زين|سيرين|الوكلاء|الشخصيات|في المنصة|حظر|بلوك)/i.test(clean);
  const wantsAgentsInfo = /(الشخصيات|الوكلاء|agents|الـ\s*ai\s*اللي|توليد شخصي|تحكم\s*في|اللي عملي|عملولي حظر)/i.test(clean);

  if (wantsChatSearch && perms.allow_chat_search) {
    const q =
      matchedUser?.display_name ||
      clean
        .replace(/ابحث لي في الدردشة عندي عن|ابحث في الدردشة عن|في الدردشة عندي|في الخاص|ابعت|ابعث|أرسل|راسل/gi, '')
        .trim()
        .slice(0, 40);
    const chatHit = toolSearchMyChats(actorUserId, q);
    contexts.push(`[نتائج البحث المحدد داخل دردشاتك الخاصة]:\n${chatHit.summaryText}`);
  }

  if (wantsPlatformLookup || matchedUser) {
    const q = matchedUser?.display_name || clean.slice(0, 50);
    const plat = toolSearchPlatform(q);
    contexts.push(`[نتائج البحث العامة في المنصة]:\n${plat.summaryText}`);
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

  // 4) Spawn / direct / reconcile autonomous agents
  const agentSpawnMatch = clean.match(/(?:أنشئ|انشئ|ولد|اعمل|اضف|أضف)\s*(\d+)?\s*(?:شخصي|وكيل|agents?)/i);
  const wantsUnblockAllAi =
    /(?:فك|شيل|ارفع|الغ[ي]?|ألغ[ي]?)\s*(?:ال)?(?:حظر|بلوك).*(?:كل|جميع|الشخصيات|الوكلاء|الكل)/i.test(clean) ||
    /(?:خلي|خليهم).*(?:يفك|يفكوا|يشيل|يشيلوا)\s*(?:ال)?(?:حظر|بلوك)/i.test(clean);
  const wantsUnblockOne = !wantsUnblockAllAi && /(?:فك|شيل|ارفع|الغ[ي]?|ألغ[ي]?)\s*(?:ال)?(?:حظر|بلوك)/i.test(clean);
  const wantsBlockUser = !wantsUnblockOne && !wantsUnblockAllAi && /(?:^|\s)(?:احظر|اعمل حظر|اعمل بلوك|بلوك لـ)/i.test(clean);
  const wantsFollow = /(?:تابع|اعمل فولو|فولو لـ)/i.test(clean);
  const wantsLike = /(?:اعمل لايك|حط لايك|أعجب بـ|تفاعل مع)/i.test(clean);
  const wantsDeleteOwnPost = /(?:احذف|امسح)\s*(?:آخر\s*)?منشور[ي]?/i.test(clean);
  const agentDirectMatch = !agentSpawnMatch && /(?:خلي الشخصيات|وجه الشخصيات|خلي الوكلاء|خلي ساهر|خلي .* ينشر)/i.test(clean);

  if (wantsUnblockAllAi) {
    preparedActions.push({
      id: `act_${uuid().slice(0, 7)}`,
      tool: 'control_agents',
      title: 'توجيه الشخصيات الذكية بالتصالح وفك الحظر',
      description: 'رفع الحظر المفروض من الشخصيات الذكية تجاه حسابك',
      targetLabel: matchedUser?.display_name || 'جميع الشخصيات الذكية',
      previewText: clean.slice(0, 140),
      params: {
        reconcileUserId: actorUserId,
        targetAgentId: matchedUser?.is_ai_account ? matchedUser.id : '',
        directive: clean,
      },
    });
  } else if (wantsUnblockOne && matchedUser) {
    preparedActions.push({
      id: `act_${uuid().slice(0, 7)}`,
      tool: 'unblock_user',
      title: 'فك الحظر عن حساب',
      description: `إلغاء الحظر المرتبط بـ ${matchedUser.display_name}`,
      targetLabel: matchedUser.display_name,
      previewText: `فك الحظر عن ${matchedUser.display_name}`,
      params: { targetUserId: matchedUser.id },
    });
  } else if (wantsBlockUser && matchedUser) {
    preparedActions.push({
      id: `act_${uuid().slice(0, 7)}`,
      tool: 'block_user',
      title: 'حظر حساب باسمك',
      description: `حظر ${matchedUser.display_name}`,
      targetLabel: matchedUser.display_name,
      previewText: `حظر ${matchedUser.display_name}`,
      params: { targetUserId: matchedUser.id },
    });
  } else if (wantsFollow && matchedUser) {
    preparedActions.push({
      id: `act_${uuid().slice(0, 7)}`,
      tool: 'follow_user',
      title: 'متابعة حساب باسمك',
      description: `متابعة ${matchedUser.display_name}`,
      targetLabel: matchedUser.display_name,
      previewText: `متابعة ${matchedUser.display_name}`,
      params: { targetUserId: matchedUser.id },
    });
  } else if (wantsLike && matchedUser) {
    const targetPost = db
      .prepare('SELECT id, content FROM posts WHERE user_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(matchedUser.id) as { id: string; content: string } | undefined;
    if (targetPost) {
      preparedActions.push({
        id: `act_${uuid().slice(0, 7)}`,
        tool: 'react_post',
        title: 'تفاعل مع منشور باسمك',
        description: `إعجاب على منشور ${matchedUser.display_name}`,
        targetLabel: matchedUser.display_name,
        previewText: targetPost.content.slice(0, 90),
        params: { postId: targetPost.id, reaction: 'like' },
      });
    }
  } else if (wantsDeleteOwnPost) {
    const myPost = db
      .prepare('SELECT id, content FROM posts WHERE user_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(actorUserId) as { id: string; content: string } | undefined;
    if (myPost) {
      preparedActions.push({
        id: `act_${uuid().slice(0, 7)}`,
        tool: 'delete_post',
        title: 'حذف آخر منشور لك',
        description: 'حذف منشور من حسابك في المجتمع',
        targetLabel: 'منشورك',
        previewText: myPost.content.slice(0, 90),
        params: { postId: myPost.id },
      });
    }
  }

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
  } else if (
    !wantsBlockUser &&
    !wantsUnblockOne &&
    !wantsFollow &&
    matchedUser &&
    (wantsSendDmVerb || /(?:وقول|أقول|تقول)(?:ها|ه|لها|له)/i.test(clean))
  ) {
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
    contexts.push(`[إجراءات تم تنفيذها تلقائيًا بتفويضك الكامل الآن ✅]:\n${autoExecutedSummaries.join('\n')}`);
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

/**
 * LLM-assisted structured action planner for nuanced Egyptian/English commands that regex alone doesn't catch.
 */
async function planStructuredActionsWithLlm(actorUserId: string, prompt: string, snapshot: string): Promise<PendingAiAction[]> {
  const cfg = loadProviderConfig();
  if (!cfg.groqApiKey && !cfg.openrouterApiKey) return [];

  const plannerPrompt = [
    'أنت مخطط أوامر منصّة LM. مهمتك استخراج الإجراءات المطلوبة من طلب المستخدم بدقة كـ JSON Array فقط بدون أي نص آخر.',
    'الأدوات المسموح بها فقط:',
    '1) {"tool":"send_dm","targetUserId":"...","messageText":"...","targetLabel":"..."}',
    '2) {"tool":"comment_post","postId":"...","commentText":"...","targetLabel":"..."}',
    '3) {"tool":"publish_post","content":"...","topic":"عام","targetLabel":"المجتمع"}',
    '4) {"tool":"react_post","postId":"...","reaction":"like","targetLabel":"..."}',
    '5) {"tool":"follow_user","targetUserId":"...","targetLabel":"..."}',
    '6) {"tool":"unblock_user","targetUserId":"...","targetLabel":"..."}',
    '7) {"tool":"block_user","targetUserId":"...","targetLabel":"..."}',
    '8) {"tool":"delete_post","postId":"...","targetLabel":"منشورك"}',
    '9) {"tool":"control_agents","spawnCount":0,"directive":"...","targetAgentId":"","reconcileUserId":"","targetLabel":"..."}',
    'إذا كان الطلب مجرد سؤال/استفسار بدون أمر تنفيذ واضح أرجع: []',
    'استخدم المعرفات (userId / postId) الحقيقية من البيانات التالية فقط:',
    snapshot.slice(0, 2600),
  ].join('\n');

  let raw = '';
  try {
    if (cfg.groqApiKey) {
      const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.groqApiKey}` },
        signal: AbortSignal.timeout(4500),
        body: JSON.stringify({
          model: 'qwen/qwen3.8-27b',
          temperature: 0.1,
          max_tokens: 450,
          messages: [
            { role: 'system', content: plannerPrompt },
            { role: 'user', content: prompt },
          ],
        }),
      });
      if (resp.ok) {
        const d = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        raw = (d.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      }
    } else if (cfg.openrouterApiKey) {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.openrouterApiKey}` },
        signal: AbortSignal.timeout(5500),
        body: JSON.stringify({
          model: 'openrouter/free',
          temperature: 0.1,
          max_tokens: 450,
          messages: [
            { role: 'system', content: plannerPrompt },
            { role: 'user', content: prompt },
          ],
        }),
      });
      if (resp.ok) {
        const d = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        raw = (d.choices?.[0]?.message?.content || '').trim();
      }
    }
  } catch {
    return [];
  }

  const jsonMatch = raw.match(/\[[\s\S]*\]/);
  if (!jsonMatch) return [];
  try {
    const parsed = JSON.parse(jsonMatch[0]) as Array<Record<string, unknown>>;
    if (!Array.isArray(parsed)) return [];
    const allowedTools = new Set<ScopedToolName>([
      'send_dm',
      'comment_post',
      'publish_post',
      'react_post',
      'follow_user',
      'unfollow_user',
      'block_user',
      'unblock_user',
      'delete_post',
      'control_agents',
    ]);
    const titleMap: Record<ScopedToolName, string> = {
      send_dm: 'إرسال رسالة باسمك',
      comment_post: 'كتابة تعليق باسمك',
      publish_post: 'نشر منشور باسمك',
      react_post: 'تفاعل باسمك',
      follow_user: 'متابعة حساب باسمك',
      unfollow_user: 'إلغاء متابعة باسمك',
      block_user: 'حظر حساب باسمك',
      unblock_user: 'فك الحظر',
      delete_post: 'حذف منشورك',
      control_agents: 'إدارة وتوجيه الوكلاء',
    };

    const actions: PendingAiAction[] = [];
    for (const item of parsed.slice(0, 4)) {
      const tool = String(item.tool || '') as ScopedToolName;
      if (!allowedTools.has(tool)) continue;
      if (tool === 'control_agents' && item.reconcileUserId) {
        item.reconcileUserId = actorUserId;
      }
      const targetLabel = String(item.targetLabel || 'منصة LM').slice(0, 60);
      const previewText = String(item.messageText || item.commentText || item.content || item.directive || targetLabel).slice(0, 140);
      actions.push({
        id: `act_${uuid().slice(0, 7)}`,
        tool,
        title: titleMap[tool],
        description: `${titleMap[tool]} — ${targetLabel}`,
        targetLabel,
        previewText,
        params: { ...item },
      });
    }
    return actions;
  } catch {
    return [];
  }
}

/**
 * Full async agentic prepass combining instant SQLite platform snapshot, deterministic actions, and LLM structured planning.
 */
export async function runSmartPlatformPrepassAsync(actorUserId: string, prompt: string): Promise<{
  toolContextText: string | null;
  preparedActions: PendingAiAction[];
  autoExecutedSummaries: string[];
}> {
  const base = runPlatformToolPrepass(actorUserId, prompt);
  const clean = (prompt || '').trim();
  if (!clean || !actorUserId || actorUserId === 'lm_ai') return base;

  const looksPureReadQuestion =
    /^(?:ممكن\s+تقولي|قولي|مين|إيه|ايه|هل|فين|ازاي|إزاي|كم|احكيلي|وريني)\b/i.test(clean) &&
    !/(?:ابعت|ابعث|أرسل|راسل|انشر|علق|فك|احظر|امسح|احذف|اعمل|خلي|ولد|أنشئ|غير|صالح)/i.test(clean);
  const hasActionSignal = /(?:ابعت|ابعث|أرسل|راسل|كلم|انشر|علق|فك|شيل|ارفع|الغي|احظر|امسح|احذف|اعمل|تابع|فولو|لايك|خلي|ولد|أنشئ|غير|اتصالح|صالح)/i.test(clean);

  if (base.preparedActions.length === 0 && hasActionSignal && !looksPureReadQuestion) {
    const perms = getAiPermissions(actorUserId);
    const snapshot = base.toolContextText || buildFullUserPlatformSnapshot(actorUserId);
    const planned = await planStructuredActionsWithLlm(actorUserId, clean, snapshot);
    if (planned.length > 0) {
      if (perms.auto_execute_actions) {
        const autoExec: string[] = [];
        for (const act of planned) {
          const out = executeScopedAction(actorUserId, act);
          act.executed = out.ok;
          act.resultMessage = out.message;
          autoExec.push(out.message);
        }
        return {
          toolContextText: [base.toolContextText, `[إجراءات تم تنفيذها تلقائيًا بتفويضك الكامل الآن ✅]:\n${autoExec.join('\n')}`]
            .filter(Boolean)
            .join('\n\n'),
          preparedActions: planned,
          autoExecutedSummaries: autoExec,
        };
      }
      return {
        toolContextText: [
          base.toolContextText,
          `[إجراءات جاهزة تنتظر موافقة المستخدم]:\n` + planned.map(a => `• ${a.title} -> ${a.targetLabel}: "${a.previewText}"`).join('\n'),
        ]
          .filter(Boolean)
          .join('\n\n'),
        preparedActions: planned,
        autoExecutedSummaries: [],
      };
    }
  }

  return base;
}
