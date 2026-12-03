import { db } from '../db.ts';
import { analyzeSemantics } from '../semanticNlp.ts';
import { getUserOrNull } from './common.ts';
import { broadcast, broadcastToUsers } from './realtime.ts';

export function getConvAiCompanionState(convId: string, viewerId?: string) {
  const conv = db
    .prepare(`
      SELECT id, type, creator_id, dm_key, peer_user_id, ai_enabled, ai_companion_requested_by, ai_companion_status
      FROM conversations WHERE id = ?
    `)
    .get(convId) as Record<string, unknown> | undefined;

  if (!conv) {
    return {
      status: 'off' as const,
      active: false,
      requestedBy: null,
      requestedByName: null,
      acceptedUserIds: [] as string[],
      declinedUserIds: [] as string[],
      myDecision: null as 'accepted' | 'declined' | null,
      needsMyApproval: false,
    };
  }

  const rows = db
    .prepare('SELECT user_id, status FROM conversation_ai_consents WHERE conversation_id = ?')
    .all(convId) as Array<{ user_id: string; status: string }>;

  const acceptedUserIds = rows.filter(r => r.status === 'accepted').map(r => r.user_id);
  const declinedUserIds = rows.filter(r => r.status === 'declined').map(r => r.user_id);

  let participants: string[] = [];
  if (conv.type === 'dm') {
    if (conv.dm_key) {
      participants = String(conv.dm_key).split('::').filter(Boolean);
    } else {
      participants = [conv.creator_id, conv.peer_user_id].filter(
        (v): v is string => Boolean(v && String(v) !== 'lm_ai')
      );
    }
  }

  let active = false;
  if (declinedUserIds.length === 0) {
    if (conv.type === 'dm') {
      active = participants.length >= 2 && participants.every(uid => acceptedUserIds.includes(uid));
    } else {
      active = acceptedUserIds.length >= 2 || (Boolean(conv.ai_enabled) && acceptedUserIds.length >= 1);
    }
  }

  const requestedBy = conv.ai_companion_requested_by ? String(conv.ai_companion_requested_by) : null;
  const reqUser = requestedBy ? getUserOrNull(requestedBy) : null;

  let status: 'off' | 'pending' | 'active' | 'declined' = 'off';
  if (active) status = 'active';
  else if (declinedUserIds.length > 0 || conv.ai_companion_status === 'declined') status = 'declined';
  else if (acceptedUserIds.length > 0) status = 'pending';

  const myDecision: 'accepted' | 'declined' | null = viewerId
    ? acceptedUserIds.includes(viewerId)
      ? 'accepted'
      : declinedUserIds.includes(viewerId)
        ? 'declined'
        : null
    : null;

  const isDmParticipant = conv.type !== 'dm' || !viewerId || participants.includes(viewerId);
  const needsMyApproval = Boolean(
    viewerId &&
      isDmParticipant &&
      status === 'pending' &&
      requestedBy &&
      requestedBy !== viewerId &&
      !acceptedUserIds.includes(viewerId) &&
      !declinedUserIds.includes(viewerId)
  );

  return {
    status,
    active,
    requestedBy,
    requestedByName: reqUser?.displayName || null,
    acceptedUserIds,
    declinedUserIds,
    myDecision,
    needsMyApproval,
  };
}

export function pickAiReactionForMessage(text: string, allowFrequent = false, msgType = 'text'): string | null {
  const clean = (text || '').trim();
  if (!clean && msgType === 'text') return null;
  if (msgType === 'video' || msgType === 'video_note' || msgType === 'image') {
    const semMedia = clean ? analyzeSemantics(clean) : null;
    if (semMedia?.hasJokeOrLaughter) return 'haha';
    if (allowFrequent) return clean && /([❤️😍✨]|جميل|حلو|تحفة|روعة)/i.test(clean) ? 'love' : 'fire';
    return Math.random() < 0.35 ? 'like' : null;
  }
  if (clean.length < 2) return null;

  const sem = analyzeSemantics(clean);
  // 1. Laughter / sarcasm / funny jokes -> haha 😂
  if (
    sem.hasJokeOrLaughter ||
    /(ههه+|خخه+|ككك+|هموت|فطست|مسخرة|نكتة|يخربيت|تحفة بجد ه|مش قادر|بموت|😂|🤣|😆|😹|\b(lmao|haha|lol|funny)\b)/i.test(clean)
  ) {
    return 'haha';
  }
  // 2. Celebrations / milestones -> fire
  if (/(\bcongrats\b|ألف مبروك|مبروك عليك|كل سنة|عيد ميلاد|نجاح|تخرج|🎉|🥳|🎊)/i.test(clean)) {
    return 'fire';
  }
  // 3. Sad / frustrated / rough mood -> sad 😢
  if (
    sem.recommendedReaction === 'sad' ||
    /(تعبان|زهقان|مخنوق|زعلان|متضايق|بايظ|مقرف|حزين|للأسف|😔|😢|😭|💔|😩)/i.test(clean)
  ) {
    return 'sad';
  }
  // 4. Warmth / affection / praise / music aesthetics -> love ❤️
  if (
    /(❤️|😍|🥰|💕|💖|✨|🫶|بحب|وحشتني|تسلم|شكرا|شكرًا|حبيب|قلبي|عيوني|أحلى|رايق|تحفة|جميل|قمر|عسل|كيوت|ربنا يبارك|أحبك|\b(love|thanks|thank you|sweet|cute)\b)/i.test(
      clean
    )
  ) {
    return 'love';
  }
  // 5. Hype / excitement / awesome work -> fire 🔥
  if (
    /(🔥|💪|🚀|👏|💯|⚡|جامد|عاش|فاجر|أسطور|اسطور|عظمة|فخم|مبدع|خطير|ممتاز|شاطر|رائع|هايل|أحسنت|برافو|\b(fire|lit|dope|awesome|amazing|epic)\b)/i.test(
      clean
    )
  ) {
    return 'fire';
  }
  // 6. Surprise / curiosity / big question -> wow 😮
  if (
    /(🤯|😱|😲|😮|⁉️|مستحيل|بجد|يا نهار|معقول|واو|إزاي|ازاي|مذهل|غريب|صدفة|اكتشاف|\b(wow|omg|really|seriously|what\?!)\b)/i.test(
      clean
    )
  ) {
    return 'wow';
  }
  // 7. Engaged questions / longer conversational turns when AI is directly summoned:
  // vary naturally instead of returning only static 'like'
  if (allowFrequent) {
    if (/[؟?]/.test(clean) && clean.length >= 14) return clean.length > 40 ? 'wow' : 'like';
    if (msgType === 'audio') return 'love';
    return clean.length >= 24 ? 'fire' : 'like';
  }
  if (clean.length >= 16 && Math.random() < 0.25) return 'like';
  return null;
}

export function reactionKeyToEmoji(key?: string | null): string | null {
  switch ((key || '').toLowerCase()) {
    case 'haha':
      return '😂';
    case 'love':
      return '❤️';
    case 'fire':
      return '🔥';
    case 'wow':
      return '😮';
    case 'sad':
      return '😢';
    case 'celebrate':
      return '🎉';
    case 'like':
      return '👍';
    default:
      return null;
  }
}

/**
 * Resolves exact participant user IDs for scoped WebSocket event delivery.
 * Private DMs always restrict emission strictly to the two DM participants.
 */
export function getConversationScope(convId: string): { type: string; participantIds: string[] } {
  const conv = db
    .prepare('SELECT id, type, dm_key, creator_id, peer_user_id FROM conversations WHERE id = ?')
    .get(convId) as { id: string; type: string; dm_key?: string | null; creator_id?: string | null; peer_user_id?: string | null } | undefined;
  if (!conv) return { type: 'unknown', participantIds: [] };

  if (conv.type === 'dm') {
    const pair = conv.dm_key
      ? conv.dm_key.split('::').filter(Boolean)
      : [conv.creator_id, conv.peer_user_id].filter((v): v is string => Boolean(v));
    return { type: 'dm', participantIds: Array.from(new Set(pair)) };
  }

  const members = db
    .prepare("SELECT user_id FROM conversation_members WHERE conversation_id = ? AND status != 'left'")
    .all(convId) as Array<{ user_id: string }>;
  const ids = members.map(m => m.user_id);
  if (conv.creator_id && !ids.includes(conv.creator_id)) ids.push(conv.creator_id);
  return { type: conv.type, participantIds: ids };
}

/**
 * Emits conversation events only to scoped DM/group members (or publicly for open community rooms without private member lists).
 */
export function emitConversationEvent(convId: string, event: string, payload: unknown): void {
  const scope = getConversationScope(convId);
  if (scope.type === 'dm') {
    if (scope.participantIds.length > 0) {
      broadcastToUsers(scope.participantIds, event, payload);
    }
    return;
  }
  if (scope.type === 'group' && scope.participantIds.length > 0) {
    broadcastToUsers(scope.participantIds, event, payload);
    return;
  }
  broadcast(event, payload);
}

export function emitConversationEventForUser(userId: string, event: string, payload: unknown): void {
  if (!userId) return;
  broadcastToUsers([userId], event, payload);
}

export function applyAiReactionToMessage(msgId: string, convId: string, emoji: string): void {
  const row = db.prepare('SELECT reactions_json, ai_private_for_user_id FROM messages WHERE id = ?').get(msgId) as
    | { reactions_json?: string; ai_private_for_user_id?: string | null }
    | undefined;
  if (!row) return;
  let reactions: Record<string, string[]> = {};
  try {
    reactions = JSON.parse(row.reactions_json || '{}');
  } catch {
    reactions = {};
  }
  for (const key of Object.keys(reactions)) {
    const filtered = (reactions[key] || []).filter(u => u !== 'lm_ai');
    if (filtered.length === 0) delete reactions[key];
    else reactions[key] = filtered;
  }
  reactions[emoji] = [...(reactions[emoji] || []), 'lm_ai'];
  db.prepare('UPDATE messages SET reactions_json = ? WHERE id = ?').run(JSON.stringify(reactions), msgId);
  if (row.ai_private_for_user_id) {
    emitConversationEventForUser(String(row.ai_private_for_user_id), 'chat:message', { conversationId: convId, msgId });
  } else {
    emitConversationEvent(convId, 'chat:message', { conversationId: convId, msgId });
  }
}

export function markConversationRead(convId: string, userId: string, upToRowId?: number): number {
  if (!userId || userId === 'lm_ai') return 0;
  let targetRowId = upToRowId || 0;
  if (!targetRowId) {
    const maxRow = db
      .prepare('SELECT COALESCE(MAX(rowid), 0) as max_rid FROM messages WHERE conversation_id = ?')
      .get(convId) as { max_rid?: number } | undefined;
    targetRowId = Number(maxRow?.max_rid || 0);
  }
  if (targetRowId <= 0) return 0;

  db.prepare(`
    INSERT INTO conversation_read_state (conversation_id, user_id, last_read_rowid, updated_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(conversation_id, user_id) DO UPDATE SET
      last_read_rowid = MAX(conversation_read_state.last_read_rowid, excluded.last_read_rowid),
      updated_at = datetime('now')
  `).run(convId, userId, targetRowId);

  return targetRowId;
}

export function getPeerLastReadRowId(convId: string, viewerId?: string): number {
  if (!viewerId) return 0;
  const row = db
    .prepare('SELECT COALESCE(MAX(last_read_rowid), 0) as max_rid FROM conversation_read_state WHERE conversation_id = ? AND user_id != ?')
    .get(convId, viewerId) as { max_rid?: number } | undefined;
  return Number(row?.max_rid || 0);
}

export function batchGetUnreadCounts(viewerId: string, convIds: string[]): Map<string, number> {
  const out = new Map<string, number>();
  if (!viewerId || convIds.length === 0) return out;
  const readRows = db
    .prepare('SELECT conversation_id, last_read_rowid FROM conversation_read_state WHERE user_id = ?')
    .all(viewerId) as Array<{ conversation_id: string; last_read_rowid: number }>;
  const readMap = new Map(readRows.map(r => [r.conversation_id, Number(r.last_read_rowid || 0)]));

  for (const cid of convIds) {
    const lastRid = readMap.get(cid) || 0;
    const cnt = db
      .prepare(
        'SELECT COUNT(*) as c FROM messages WHERE conversation_id = ? AND rowid > ? AND sender_id != ? AND (ai_private_for_user_id IS NULL OR ai_private_for_user_id = ?)'
      )
      .get(cid, lastRid, viewerId, viewerId) as { c?: number } | undefined;
    out.set(cid, Number(cnt?.c || 0));
  }
  return out;
}

export function batchGetLastMessages(
  convIds: string[],
  viewerId?: string
): Map<string, { content: string; createdAt: string; msgType: string }> {
  const out = new Map<string, { content: string; createdAt: string; msgType: string }>();
  if (convIds.length === 0) return out;
  const rows = viewerId
    ? (db
        .prepare(`
          SELECT m.conversation_id, m.content, m.created_at, m.msg_type
          FROM messages m
          INNER JOIN (
            SELECT conversation_id, MAX(rowid) AS max_rid
            FROM messages
            WHERE ai_private_for_user_id IS NULL OR ai_private_for_user_id = ?
            GROUP BY conversation_id
          ) latest ON m.conversation_id = latest.conversation_id AND m.rowid = latest.max_rid
        `)
        .all(viewerId) as Array<{ conversation_id: string; content: string; created_at: string; msg_type: string }>)
    : (db
        .prepare(`
          SELECT m.conversation_id, m.content, m.created_at, m.msg_type
          FROM messages m
          INNER JOIN (
            SELECT conversation_id, MAX(rowid) AS max_rid
            FROM messages
            WHERE ai_private_for_user_id IS NULL
            GROUP BY conversation_id
          ) latest ON m.conversation_id = latest.conversation_id AND m.rowid = latest.max_rid
        `)
        .all() as Array<{ conversation_id: string; content: string; created_at: string; msg_type: string }>);

  for (const r of rows) {
    out.set(r.conversation_id, {
      content: String(r.content || ''),
      createdAt: String(r.created_at || ''),
      msgType: String(r.msg_type || 'text'),
    });
  }
  return out;
}

export function isConversationSummaryPrompt(prompt: string): boolean {
  const clean = (prompt || '').trim();
  if (!clean) return false;
  return /(?:لخ[ّ]?ص|تلخيص|ملخص|خلاصة|موجز|اللي\s+(?:دار|حصل|اتقال)|(?:ا|إ)يه\s+الكلام|summari[sz]e|summary|recap|overview|digest|tl;?dr|what\s+did\s+we\s+(?:talk|discuss))/i.test(
    clean
  );
}

export interface FullConversationSummaryContext {
  contextText: string;
  totalMessages: number;
  totalWords: number;
  scaleTier: 'compact' | 'moderate' | 'comprehensive';
  scaleInstruction: string;
}

export function buildFullConversationSummaryContext(opts: {
  database?: typeof db;
  convId: string;
  viewerId: string;
  excludeMsgId?: string;
  maxChars?: number;
}): FullConversationSummaryContext | null {
  const targetDb = opts.database || db;
  const maxChars = Math.max(4000, opts.maxChars ?? 42000);
  const rows = targetDb
    .prepare(`
      SELECT m.id, m.sender_id, m.content, m.transcript, m.msg_type, u.display_name
      FROM messages m
      LEFT JOIN users u ON m.sender_id = u.id
      WHERE m.conversation_id = ?
        AND (? = '' OR m.id != ?)
        AND (m.ai_private_for_user_id IS NULL OR m.ai_private_for_user_id = ?)
      ORDER BY m.rowid ASC
    `)
    .all(opts.convId, opts.excludeMsgId || '', opts.excludeMsgId || '', opts.viewerId) as Array<{
    id: string;
    sender_id: string;
    content: string;
    transcript?: string | null;
    msg_type?: string | null;
    display_name?: string | null;
  }>;

  const lines: string[] = [];
  let totalWords = 0;

  for (const r of rows) {
    const rawBody = (r.transcript || r.content || '').trim();
    const isMediaPlaceholder =
      r.msg_type === 'image' && !rawBody
        ? '[صورة]'
        : r.msg_type === 'video' && !rawBody
          ? '[فيديو]'
          : r.msg_type === 'video_note' && !rawBody
            ? '[فيديو دائري]'
            : r.msg_type === 'audio' && (!rawBody || /^(رسالة صوتية|ملف صوتي)$/i.test(rawBody))
              ? '[رسالة صوتية]'
              : rawBody;
    if (!isMediaPlaceholder) continue;
    const sender = r.sender_id === 'lm_ai' ? 'LM AI' : r.display_name || 'مستخدم';
    const compactBody = isMediaPlaceholder.replace(/\s+/g, ' ').slice(0, 750);
    totalWords += compactBody.split(/\s+/).filter(Boolean).length;
    lines.push(`${lines.length + 1}. ${sender}: ${compactBody}`);
  }

  if (lines.length === 0) return null;

  const totalMessages = lines.length;
  const scaleTier: 'compact' | 'moderate' | 'comprehensive' =
    totalMessages <= 12 && totalWords <= 140
      ? 'compact'
      : totalMessages <= 40 && totalWords <= 600
        ? 'moderate'
        : 'comprehensive';

  const scaleInstruction =
    scaleTier === 'compact'
      ? `المحادثة قصيرة (${totalMessages} رسالة، ~${totalWords} كلمة): قدّم ملخصاً واضحاً ومباشراً في 3 إلى 5 نقاط تغطي كل ما قيل من البداية للنهاية دون حشو.`
      : scaleTier === 'moderate'
        ? `المحادثة متوسطة الطول (${totalMessages} رسالة، ~${totalWords} كلمة): قدّم ملخصاً منظماً متناسباً مع حجمها (حوالي 180–340 كلمة) يرتّب المحاور والقرارات ومواقف كل طرف زمنياً من البداية للنهاية.`
        : `المحادثة طويلة وغنية بالتفاصيل (${totalMessages} رسالة، ~${totalWords} كلمة): قدّم ملخصاً شاملاً ومفصلاً يتناسب مع حجمها الكبير (حوالي 400–850 كلمة) مقسماً حسب المراحل أو الموضوعات زمنياً من أول رسالة حتى آخر رسالة، مع ذكر أهم النقاط والاتفاقات ومواقف الأطراف بوضوح ودقة دون اختصار مخل.`;

  let bodyText = lines.join('\n');
  if (bodyText.length > maxChars) {
    const headCount = Math.min(25, Math.floor(lines.length * 0.2));
    const tailCount = Math.min(35, Math.floor(lines.length * 0.3));
    const middleLines = lines.slice(headCount, lines.length - tailCount);
    const step = Math.max(1, Math.ceil(middleLines.length / 60));
    const sampledMiddle = middleLines.filter((_, idx) => idx % step === 0);
    bodyText = [
      ...lines.slice(0, headCount),
      `... [تسلسل زمني متوازن عبر ${lines.length} رسالة] ...`,
      ...sampledMiddle,
      ...lines.slice(lines.length - tailCount),
    ]
      .join('\n')
      .slice(0, maxChars);
  }

  const contextText = [
    `[سجل المحادثة الكامل من البداية للنهاية — ${totalMessages} رسالة]`,
    scaleInstruction,
    '',
    bodyText,
  ].join('\n');

  return {
    contextText,
    totalMessages,
    totalWords,
    scaleTier,
    scaleInstruction,
  };
}
