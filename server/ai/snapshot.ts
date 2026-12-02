import { db } from '../db.ts';
import { backfillAgentProfiles, TEMPERAMENT_GUIDES, type AgentTemperament } from '../autonomousAgents.ts';
import { searchPostIdsFts, searchUserIdsFts } from '../ftsSearch.ts';
import { getAiPermissions } from './permissions.ts';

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
 * Scoped Read Tool #2: Full Platform Public Search (users & posts via FTS5 first, LIKE fallback)
 */
export function toolSearchPlatform(query: string): { summaryText: string; topUserId?: string; topPostId?: string; topUserName?: string } {
  const clean = (query || '').replace(/^@/, '').trim();
  const like = `%${clean.toLowerCase()}%`;

  const ftsUserIds = searchUserIdsFts(clean, 5).filter(id => id !== 'lm_ai');
  const users =
    ftsUserIds.length > 0
      ? (db
          .prepare(
            `SELECT id, username, display_name, bio, followers_count, is_ai_account
             FROM users WHERE id IN (${ftsUserIds.map(() => '?').join(',')})
             ORDER BY followers_count DESC LIMIT 5`
          )
          .all(...ftsUserIds) as Array<{ id: string; username: string; display_name: string; bio?: string; followers_count: number; is_ai_account?: number }>)
      : (db
          .prepare(`
            SELECT id, username, display_name, bio, followers_count, is_ai_account
            FROM users
            WHERE id != 'lm_ai' AND (LOWER(display_name) LIKE ? OR LOWER(username) LIKE ? OR LOWER(bio) LIKE ?)
            ORDER BY followers_count DESC LIMIT 5
          `)
          .all(like, like, like) as Array<{ id: string; username: string; display_name: string; bio?: string; followers_count: number; is_ai_account?: number }>);

  const ftsPostIds = searchPostIdsFts(clean, 6);
  const posts =
    ftsPostIds.length > 0
      ? (db
          .prepare(
            `SELECT p.id, p.content, p.likes_count, p.comments_count, p.created_at, u.display_name, u.id as author_id
             FROM posts p JOIN users u ON p.user_id = u.id
             WHERE p.id IN (${ftsPostIds.map(() => '?').join(',')})
             ORDER BY p.rowid DESC LIMIT 6`
          )
          .all(...ftsPostIds) as Array<{
          id: string;
          content: string;
          likes_count: number;
          comments_count: number;
          created_at: string;
          display_name: string;
          author_id: string;
        }>)
      : (db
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
        }>);

  const parts: string[] = [];
  if (users.length > 0) {
    parts.push(
      '[حسابات مطابقة على المنصة]:\n' +
        users.map(u => `• ${u.display_name} (@${u.username}, userId=${u.id}) — "${u.bio || ''}" · متابعون: ${u.followers_count}`).join('\n')
    );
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
 * Builds a complete permission-scoped snapshot of actorUserId's real LM account, blocks, chats, notifications, posts, and agent memories.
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

  const memRows = db
    .prepare(`
      SELECT m.memory_text, m.kind, COALESCE(u.display_name, m.agent_id) as agent_name
      FROM agent_memories m LEFT JOIN users u ON u.id = m.agent_id
      WHERE m.subject_user_id = ?
      ORDER BY m.importance DESC, m.rowid DESC LIMIT 5
    `)
    .all(actorUserId) as Array<{ memory_text: string; kind: string; agent_name: string }>;
  if (memRows.length > 0) {
    sections.push(
      `[مذكرات الوكلاء المرتبطة بحسابك]:\n` +
        memRows.map(m => `• [${m.agent_name} · ${m.kind}] ${m.memory_text}`).join('\n')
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
