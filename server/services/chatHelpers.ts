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
  if (!clean || clean.length < 2) return null;
  const sem = analyzeSemantics(clean);
  if (msgType === 'video' || msgType === 'video_note' || msgType === 'image') {
    if (sem.hasJokeOrLaughter) return 'haha';
    return Math.random() < 0.3 ? 'like' : null;
  }
  if (sem.hasJokeOrLaughter) return 'haha';
  if (/([❤️😍🥰💕]|بحب|وحشتني|تسلم|شكرا|شكرًا|حبيبي|جميل|ربنا يبارك|عظيم|\b(love|thanks|awesome)\b)/i.test(clean)) return 'love';
  if (/([🔥💪🚀👏]|مبروك|نجحت|جامد|عاش|اسطور|مذهل|فخم)/i.test(clean)) return 'fire';
  if (/([🤯😱😲]|مستحيل|بجد|يا نهار|واو|\b(wow|omg|really)\b)/i.test(clean)) return 'wow';
  if (sem.recommendedReaction === 'sad') return 'sad';
  if (allowFrequent && clean.length >= 10 && Math.random() < 0.45) return 'like';
  if (clean.length >= 16 && Math.random() < 0.25) return 'like';
  return null;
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

export function applyAiReactionToMessage(msgId: string, convId: string, emoji: string): void {
  const row = db.prepare('SELECT reactions_json FROM messages WHERE id = ?').get(msgId) as
    | { reactions_json?: string }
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
  emitConversationEvent(convId, 'chat:message', { conversationId: convId, msgId });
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
      .prepare('SELECT COUNT(*) as c FROM messages WHERE conversation_id = ? AND rowid > ? AND sender_id != ?')
      .get(cid, lastRid, viewerId) as { c?: number } | undefined;
    out.set(cid, Number(cnt?.c || 0));
  }
  return out;
}

export function batchGetLastMessages(convIds: string[]): Map<string, { content: string; createdAt: string; msgType: string }> {
  const out = new Map<string, { content: string; createdAt: string; msgType: string }>();
  if (convIds.length === 0) return out;
  const rows = db
    .prepare(`
      SELECT m.conversation_id, m.content, m.created_at, m.msg_type
      FROM messages m
      INNER JOIN (
        SELECT conversation_id, MAX(rowid) AS max_rid
        FROM messages
        GROUP BY conversation_id
      ) latest ON m.conversation_id = latest.conversation_id AND m.rowid = latest.max_rid
    `)
    .all() as Array<{ conversation_id: string; content: string; created_at: string; msg_type: string }>;

  for (const r of rows) {
    out.set(r.conversation_id, {
      content: String(r.content || ''),
      createdAt: String(r.created_at || ''),
      msgType: String(r.msg_type || 'text'),
    });
  }
  return out;
}
