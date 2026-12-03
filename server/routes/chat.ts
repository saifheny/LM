import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { db } from '../db.ts';
import { scheduleCloudDbSync } from '../cloudPersistence.ts';
import {
  buildMentionedPlatformAccountsContext,
  generateHumanPersonaReplyForDmOrGroup,
  isPureCourtesyClosing,
  scheduleAutonomousAgentDmReply,
  scheduleCompanionChatReply,
} from '../aiAgentEngine.ts';
import { runLmAi } from '../aiGateway.ts';
import { analyzeImageWithOpenSource } from '../visionAnalyzer.ts';
import { detectExplicitMediaContent } from '../explicitMediaDetector.ts';
import {
  detectAbuseSeverity,
  ensureAgentProfile,
  isAgentBlockingUser,
  recordAgentInteractionOutcome,
} from '../autonomousAgents.ts';
import { runSmartPlatformPrepassAsync } from '../aiTools.ts';
import { analyzeSemantics } from '../semanticNlp.ts';
import { generateContextualSmartReplies, generateConversationDigest } from '../services/chatDigest.ts';
import { broadcast, broadcastToUsers, hasConnectedUser } from '../services/realtime.ts';
import {
  applyAiReactionToMessage,
  batchGetLastMessages,
  batchGetUnreadCounts,
  emitConversationEvent,
  emitConversationEventForUser,
  getConvAiCompanionState,
  getPeerLastReadRowId,
  markConversationRead,
  pickAiReactionForMessage,
} from '../services/chatHelpers.ts';
import { extractRequestToken, verifySessionToken } from '../authSecurity.ts';
import { createNotification, getUserOrNull, transcribeAudioFile } from '../services/common.ts';
import type { AuthenticatedRequest } from '../services/requestSecurity.ts';

export function createChatRouter(): Router {
  const router = Router();

  // ============================================================
  // MONOCHROME MESSAGING (SCOPED WS, PER-USER READ RECEIPTS, CURSOR PAGINATION)
  // ============================================================
  router.get('/api/conversations', (req, res) => {
    const verified = verifySessionToken(extractRequestToken(req));
    const reqViewerId = String(req.query.userId || '');
    if (verified && reqViewerId && reqViewerId !== verified.userId) {
      return res.status(403).json({ ok: false, error: 'لا يمكنك عرض محادثات مستخدم آخر.' });
    }
    const viewerId = verified?.userId || reqViewerId;
    const allConvs = db.prepare('SELECT * FROM conversations ORDER BY is_pinned DESC, created_at DESC LIMIT 200').all() as Array<Record<string, unknown>>;

    // Strict DM scoping: never leak DMs belonging to other pairs!
    const convs = allConvs.filter(c => {
      if (c.type !== 'dm') return true;
      if (!viewerId) return false;
      const pair = String(c.dm_key || '').split('::').filter(Boolean);
      return pair.includes(viewerId);
    });

    const followingSet = new Set(
      (viewerId
        ? (db.prepare('SELECT following_id FROM user_follows WHERE follower_id = ?').all(viewerId) as Array<{ following_id: string }>)
        : []
      ).map(r => r.following_id)
    );
    const followersOfMeSet = new Set(
      (viewerId
        ? (db.prepare('SELECT follower_id FROM user_follows WHERE following_id = ?').all(viewerId) as Array<{ follower_id: string }>)
        : []
      ).map(r => r.follower_id)
    );
    const membershipMap = new Map<string, string>();
    if (viewerId) {
      const mRows = db
        .prepare('SELECT conversation_id, status FROM conversation_members WHERE user_id = ?')
        .all(viewerId) as Array<{ conversation_id: string; status: string }>;
      for (const mr of mRows) membershipMap.set(mr.conversation_id, mr.status);
    }

    const convIds = convs.map(c => String(c.id));
    const lastMsgsMap = batchGetLastMessages(convIds, viewerId);
    const unreadMap = batchGetUnreadCounts(viewerId, convIds);

    const enriched = convs.map(c => {
      const cid = String(c.id);
      const last = lastMsgsMap.get(cid);

      // For 1-on-1 DMs, dynamically resolve the OTHER participant's live name, avatar & online status
      let title = String(c.title);
      let avatarUrl = c.avatar_url ? String(c.avatar_url) : null;
      let peerUserId = c.peer_user_id ? String(c.peer_user_id) : null;
      let peerOnlineText = String(c.online_text || 'متصل الآن');
      let isOnline = false;

      if (c.type === 'dm' && c.dm_key && viewerId) {
        const pair = String(c.dm_key).split('::');
        const otherId = pair.find(uid => uid !== viewerId);
        if (otherId) {
          const peer = getUserOrNull(otherId);
          if (peer) {
            title = peer.displayName;
            avatarUrl = peer.avatarUrl;
            peerUserId = peer.id;
            isOnline = peer.isAiAccount ? true : hasConnectedUser(peer.id);
            if (!peer.isAiAccount) {
              peerOnlineText = isOnline ? 'متصل الآن' : 'غير متصل حاليًا';
            }
          }
        }
      }

      const mStatus = membershipMap.get(cid);
      const isJoined = c.type === 'dm' ? true : mStatus !== 'left';

      return {
        id: cid,
        type: c.type,
        folder: c.folder || 'personal',
        title,
        description: c.description,
        avatarColor: c.avatar_color,
        avatarUrl,
        onlineText: peerOnlineText,
        isOnline,
        pinnedMessage: c.pinned_message,
        pinnedMessageId: c.pinned_message_id ? String(c.pinned_message_id) : null,
        isPinned: Boolean(c.is_pinned),
        unreadCount: unreadMap.get(cid) ?? 0,
        isEncrypted: Boolean(c.is_encrypted),
        memberCount: Number(c.member_count),
        maxMembers: Number(c.max_members || (c.type === 'community' ? 100000 : c.type === 'group' ? 1000 : 2)),
        aiEnabled: Boolean(c.ai_enabled),
        aiCompanion: getConvAiCompanionState(cid, viewerId),
        creatorId: c.creator_id ? String(c.creator_id) : null,
        peerUserId,
        peerIsFollowing: peerUserId ? followingSet.has(peerUserId) : false,
        peerFollowsMe: peerUserId ? followersOfMeSet.has(peerUserId) : false,
        isFriend: Boolean(peerUserId && followingSet.has(peerUserId) && followersOfMeSet.has(peerUserId)),
        isJoined,
        isSubscribed: isJoined,
        lastMessage: last ? last.content : '',
        lastMessageAt: last ? last.createdAt : String(c.created_at || new Date().toISOString()),
      };
    });
    res.json({ ok: true, conversations: enriched });
  });

  router.post('/api/conversations/:id/leave', (req, res) => {
    const { userId } = req.body as { userId?: string };
    if (!userId) return res.status(400).json({ ok: false, error: 'بيانات المستخدم مطلوبة.' });
    const conv = db.prepare('SELECT id, type, member_count FROM conversations WHERE id = ?').get(req.params.id) as
      | { id: string; type: string; member_count: number }
      | undefined;
    if (!conv) return res.status(404).json({ ok: false, error: 'المحادثة غير موجودة.' });
    if (conv.type === 'dm') return res.status(400).json({ ok: false, error: 'لا يمكن مغادرة محادثة خاصة.' });

    const actor = getUserOrNull(userId);
    const existing = db
      .prepare('SELECT status FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
      .get(req.params.id, userId) as { status?: string } | undefined;

    db.prepare(`
      INSERT INTO conversation_members (conversation_id, user_id, role, status)
      VALUES (?, ?, 'member', 'left')
      ON CONFLICT(conversation_id, user_id) DO UPDATE SET status = 'left'
    `).run(req.params.id, userId);

    if (!existing || existing.status !== 'left') {
      const nextCount = Math.max(1, Number(conv.member_count || 1) - 1);
      db.prepare('UPDATE conversations SET member_count = ? WHERE id = ?').run(nextCount, req.params.id);
      if (conv.type === 'group' && actor) {
        const sysId = `m_${uuid().slice(0, 8)}`;
        const nowStr = new Date().toISOString();
        db.prepare(`
          INSERT INTO messages (id, conversation_id, sender_id, content, msg_type, created_at)
          VALUES (?, ?, ?, ?, 'system', ?)
        `).run(sysId, req.params.id, userId, `غادر ${actor.displayName} المجموعة`, nowStr);
      }
    }
    emitConversationEvent(req.params.id, 'chat:message', { conversationId: req.params.id, memberLeft: userId });
    res.json({ ok: true, isJoined: false });
  });

  router.post('/api/conversations/:id/join', (req, res) => {
    const { userId } = req.body as { userId?: string };
    if (!userId) return res.status(400).json({ ok: false, error: 'بيانات المستخدم مطلوبة.' });
    const conv = db.prepare('SELECT id, type, member_count FROM conversations WHERE id = ?').get(req.params.id) as
      | { id: string; type: string; member_count: number }
      | undefined;
    if (!conv) return res.status(404).json({ ok: false, error: 'المحادثة غير موجودة.' });

    const existing = db
      .prepare('SELECT status FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
      .get(req.params.id, userId) as { status?: string } | undefined;

    db.prepare(`
      INSERT INTO conversation_members (conversation_id, user_id, role, status)
      VALUES (?, ?, 'member', 'joined')
      ON CONFLICT(conversation_id, user_id) DO UPDATE SET status = 'joined'
    `).run(req.params.id, userId);

    if (existing?.status === 'left') {
      db.prepare('UPDATE conversations SET member_count = member_count + 1 WHERE id = ?').run(req.params.id);
    }
    emitConversationEvent(req.params.id, 'chat:message', { conversationId: req.params.id, memberJoined: userId });
    res.json({ ok: true, isJoined: true });
  });

  router.post('/api/conversations/dm', (req, res) => {
    const { userId, targetUserId } = req.body as { userId?: string; targetUserId?: string };
    if (!userId || !targetUserId || userId === targetUserId) {
      return res.status(400).json({ ok: false, error: 'اختر مستخدمًا آخر لبدء المحادثة.' });
    }
    const target = getUserOrNull(targetUserId);
    if (!target) return res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });

    const dmKey = [userId, targetUserId].sort().join('::');
    const existing = db.prepare("SELECT id FROM conversations WHERE type = 'dm' AND dm_key = ?").get(dmKey) as { id: string } | undefined;
    if (existing) {
      return res.json({ ok: true, id: existing.id, created: false });
    }

    const id = `c_dm_${uuid().slice(0, 8)}`;
    db.prepare(`
      INSERT INTO conversations (
        id, type, folder, title, description, avatar_color, avatar_url,
        online_text, is_pinned, unread_count, is_encrypted, member_count, ai_enabled, creator_id, dm_key, peer_user_id
      ) VALUES (?, 'dm', 'personal', ?, ?, '#27272A', ?, 'متصل الآن', 0, 0, 1, 2, 0, ?, ?, ?)
    `).run(id, target.displayName, target.bio || `@${target.username}`, target.avatarUrl, userId, dmKey, target.id);

    emitConversationEvent(id, 'chat:message', { conversationId: id, created: true });
    res.json({ ok: true, id, created: true });
  });

  router.post('/api/conversations', (req, res) => {
    const { title, type, description, creatorId, aiEnabled, avatarUrl, memberCount } = req.body as {
      title: string;
      type?: 'dm' | 'group' | 'community';
      description?: string;
      creatorId?: string;
      aiEnabled?: boolean;
      avatarUrl?: string | null;
      memberCount?: number;
    };
    if (!title?.trim()) return res.status(400).json({ ok: false, error: 'اسم المحادثة مطلوب.' });

    const token = extractRequestToken(req);
    const verifiedSession = token ? verifySessionToken(token) : null;
    const resolvedCreatorId = String(creatorId || verifiedSession?.userId || '').trim();
    if (!resolvedCreatorId || !getUserOrNull(resolvedCreatorId)) {
      return res.status(400).json({ ok: false, error: 'معرف منشئ المحادثة مطلوب أو غير صالح.' });
    }

    const id = `c_${uuid().slice(0, 8)}`;
    const convType = type || 'group';
    const folder = convType === 'community' ? 'channels' : convType === 'group' ? 'groups' : 'personal';
    const maxMembers = convType === 'community' ? 100000 : convType === 'group' ? 1000 : 2;
    const initCount = Math.min(maxMembers, Math.max(1, Number(memberCount || (convType === 'community' ? 1 : 2))));
    db.prepare(`
      INSERT INTO conversations (id, type, folder, title, description, avatar_color, avatar_url, is_encrypted, member_count, max_members, ai_enabled, creator_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      convType,
      folder,
      title.trim(),
      (description || '').trim() || (convType === 'community' ? 'مجتمع مفتوح حتى 100,000 عضو' : 'مجموعة حتى 1,000 عضو'),
      '#27272A',
      avatarUrl || null,
      1,
      initCount,
      maxMembers,
      convType !== 'dm' && aiEnabled ? 1 : 0,
      resolvedCreatorId
    );
    emitConversationEvent(id, 'chat:message', { conversationId: id, created: true });
    res.json({ ok: true, id, maxMembers });
  });

  router.post('/api/conversations/:id/pin', (req, res) => {
    const row = db.prepare('SELECT id, is_pinned FROM conversations WHERE id = ?').get(req.params.id) as
      | { id: string; is_pinned: number }
      | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'المحادثة غير موجودة.' });
    const nextPinned = row.is_pinned ? 0 : 1;
    db.prepare('UPDATE conversations SET is_pinned = ? WHERE id = ?').run(nextPinned, req.params.id);
    emitConversationEvent(req.params.id, 'chat:message', { conversationId: req.params.id, isPinned: Boolean(nextPinned) });
    res.json({ ok: true, isPinned: Boolean(nextPinned) });
  });

  router.post('/api/conversations/:id/pin-message', (req, res) => {
    const { messageId } = req.body as { messageId?: string | null };
    const conv = db.prepare('SELECT id, pinned_message, pinned_message_id FROM conversations WHERE id = ?').get(req.params.id) as
      | { id: string; pinned_message?: string | null; pinned_message_id?: string | null }
      | undefined;
    if (!conv) return res.status(404).json({ ok: false, error: 'المحادثة غير موجودة.' });

    let nextPinned: string | null = null;
    let nextPinnedId: string | null = null;
    if (messageId) {
      const msg = db
        .prepare('SELECT content, transcript, msg_type FROM messages WHERE id = ? AND conversation_id = ?')
        .get(messageId, req.params.id) as { content?: string; transcript?: string | null; msg_type?: string } | undefined;
      if (!msg) return res.status(404).json({ ok: false, error: 'الرسالة غير موجودة.' });
      const label =
        (msg.transcript || msg.content || '').trim() ||
        (msg.msg_type === 'audio' ? 'رسالة صوتية' : msg.msg_type === 'video' || msg.msg_type === 'video_note' ? 'فيديو' : msg.msg_type === 'image' ? 'صورة' : 'رسالة مثبتة');
      const snippet = label.slice(0, 120);
      const isAlreadySame = conv.pinned_message_id ? conv.pinned_message_id === messageId : conv.pinned_message === snippet;
      if (!isAlreadySame) {
        nextPinned = snippet;
        nextPinnedId = messageId;
      }
    }

    db.prepare('UPDATE conversations SET pinned_message = ?, pinned_message_id = ? WHERE id = ?').run(
      nextPinned,
      nextPinnedId,
      req.params.id
    );
    emitConversationEvent(req.params.id, 'chat:message', { conversationId: req.params.id, pinnedMessage: nextPinned, pinnedMessageId: nextPinnedId });
    res.json({ ok: true, pinnedMessage: nextPinned, pinnedMessageId: nextPinnedId });
  });

  router.patch('/api/conversations/:id', (req, res) => {
    const { userId, title, description, avatarUrl } = req.body as {
      userId?: string;
      title?: string;
      description?: string;
      avatarUrl?: string | null;
    };
    const conv = db.prepare('SELECT id, type, creator_id, title, description, avatar_url FROM conversations WHERE id = ?').get(req.params.id) as
      | { id: string; type: string; creator_id?: string; title: string; description?: string; avatar_url?: string | null }
      | undefined;
    if (!conv) return res.status(404).json({ ok: false, error: 'المحادثة غير موجودة.' });
    if (conv.type !== 'dm' && userId && conv.creator_id && conv.creator_id !== userId) {
      return res.status(403).json({ ok: false, error: 'منشئ المجموعة فقط يمكنه تعديل بياناتها.' });
    }
    const nextTitle = (title ?? conv.title).trim() || conv.title;
    const nextDesc = (description ?? conv.description ?? '').trim();
    const nextAvatar = avatarUrl !== undefined ? avatarUrl : (conv.avatar_url ?? null);
    db.prepare('UPDATE conversations SET title = ?, description = ?, avatar_url = ? WHERE id = ?').run(
      nextTitle,
      nextDesc,
      nextAvatar,
      req.params.id
    );
    emitConversationEvent(req.params.id, 'chat:message', { conversationId: req.params.id, updated: true });
    res.json({ ok: true });
  });

  router.delete('/api/conversations/:id/messages', (req, res) => {
    const conv = db.prepare('SELECT id FROM conversations WHERE id = ?').get(req.params.id);
    if (!conv) return res.status(404).json({ ok: false, error: 'المحادثة غير موجودة.' });
    db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(req.params.id);
    emitConversationEvent(req.params.id, 'chat:message', { conversationId: req.params.id, cleared: true });
    res.json({ ok: true });
  });

  router.delete('/api/conversations/:id', (req, res) => {
    const userId = String(req.query.userId || '');
    const conv = db.prepare('SELECT id, type, creator_id FROM conversations WHERE id = ?').get(req.params.id) as
      | { id: string; type: string; creator_id?: string }
      | undefined;
    if (!conv) return res.status(404).json({ ok: false, error: 'المحادثة غير موجودة.' });
    if (conv.type !== 'dm' && userId && conv.creator_id && conv.creator_id !== userId) {
      return res.status(403).json({ ok: false, error: 'منشئ المجموعة فقط يمكنه حذفها بالكامل.' });
    }
    emitConversationEvent(req.params.id, 'chat:message', { conversationId: req.params.id, deletedConv: true });
    db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(req.params.id);
    db.prepare('DELETE FROM conversations WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  router.post('/api/conversations/:id/ai-mode', (req, res) => {
    const { userId, aiEnabled } = req.body as { userId?: string; aiEnabled?: boolean };
    const conv = db.prepare('SELECT id, type, creator_id, ai_enabled FROM conversations WHERE id = ?').get(req.params.id) as
      | { id: string; type: string; creator_id?: string; ai_enabled?: number }
      | undefined;
    if (!conv) return res.status(404).json({ ok: false, error: 'المحادثة غير موجودة.' });
    if (conv.type === 'dm') {
      return res.status(403).json({ ok: false, error: 'وضع العضو التلقائي متاح فقط للمجموعات والمجتمعات.' });
    }
    if (userId && conv.creator_id && conv.creator_id !== userId) {
      return res.status(403).json({ ok: false, error: 'منشئ المجموعة فقط يمكنه تفعيل AI كعضو أساسي.' });
    }
    // One-time permanent activation rule: once enabled, it stays enabled permanently!
    if (conv.ai_enabled && !aiEnabled) {
      return res.status(400).json({ ok: false, error: 'تم تفعيل LM AI كعضو دائم في هذه المجموعة ولا يمكن تعطيله.' });
    }
    const nextVal = aiEnabled ? 1 : 0;
    db.prepare('UPDATE conversations SET ai_enabled = ? WHERE id = ?').run(nextVal, req.params.id);
    emitConversationEvent(req.params.id, 'chat:message', { conversationId: req.params.id, aiEnabled: Boolean(nextVal) });
    res.json({ ok: true, aiEnabled: Boolean(nextVal) });
  });

  router.post('/api/conversations/:id/ai-companion/consent', (req, res) => {
    const { userId, decision } = req.body as {
      userId?: string;
      decision?: 'accept' | 'decline' | 'disable';
    };
    if (!userId || !decision) {
      return res.status(400).json({ ok: false, error: 'بيانات الموافقة غير مكتملة.' });
    }
    const conv = db.prepare(
      'SELECT id, type, dm_key, peer_user_id, creator_id, ai_companion_status FROM conversations WHERE id = ?'
    ).get(req.params.id) as Record<string, unknown> | undefined;
    if (!conv) return res.status(404).json({ ok: false, error: 'المحادثة غير موجودة.' });

    const actor = getUserOrNull(userId);
    if (!actor) return res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });

    if (decision === 'disable') {
      db.prepare('DELETE FROM conversation_ai_consents WHERE conversation_id = ?').run(req.params.id);
      db.prepare("UPDATE conversations SET ai_companion_requested_by = NULL, ai_companion_status = 'off' WHERE id = ?").run(req.params.id);
    } else if (decision === 'decline') {
      db.prepare(`
        INSERT INTO conversation_ai_consents (conversation_id, user_id, status, updated_at)
        VALUES (?, ?, 'declined', datetime('now'))
        ON CONFLICT(conversation_id, user_id) DO UPDATE SET status = 'declined', updated_at = datetime('now')
      `).run(req.params.id, userId);
      db.prepare("UPDATE conversations SET ai_companion_status = 'declined' WHERE id = ?").run(req.params.id);
    } else {
      const curStatus = String(conv.ai_companion_status || 'off');
      if (curStatus === 'off' || curStatus === 'declined') {
        db.prepare('DELETE FROM conversation_ai_consents WHERE conversation_id = ?').run(req.params.id);
        db.prepare("UPDATE conversations SET ai_companion_requested_by = ?, ai_companion_status = 'pending' WHERE id = ?").run(
          userId,
          req.params.id
        );
      }
      db.prepare(`
        INSERT INTO conversation_ai_consents (conversation_id, user_id, status, updated_at)
        VALUES (?, ?, 'accepted', datetime('now'))
        ON CONFLICT(conversation_id, user_id) DO UPDATE SET status = 'accepted', updated_at = datetime('now')
      `).run(req.params.id, userId);
    }

    const aiCompanion = getConvAiCompanionState(req.params.id, userId);
    db.prepare('UPDATE conversations SET ai_companion_status = ? WHERE id = ?').run(aiCompanion.status, req.params.id);

    // If DM friend needs to approve, notify friend in real time!
    if (decision === 'accept' && conv.type === 'dm' && conv.dm_key && !aiCompanion.active) {
      const partnerId = String(conv.dm_key).split('::').find(uid => uid !== userId);
      if (partnerId) {
        createNotification({
          userId: partnerId,
          actorId: userId,
          type: 'message',
          text: `${actor.displayName} وافق على تفعيل رفيق LM الذكي المتفاعل في الدردشة — بانتظار موافقتك`,
          refTab: 'chat',
          refId: req.params.id,
        });
      }
    }

    emitConversationEvent(req.params.id, 'chat:ai_consent', {
      conversationId: req.params.id,
      decision,
      actorId: userId,
      actorName: actor.displayName,
      aiCompanion,
    });
    emitConversationEvent(req.params.id, 'chat:message', { conversationId: req.params.id, consentUpdated: true });
    res.json({ ok: true, aiCompanion });
  });

  // ============================================================
  // VOICE CALLS LOGS & SHAREABLE VOICE CALL ROOMS (Voice ONLY!)
  // ============================================================
  function mapCallRow(r: Record<string, unknown>) {
    let invitedUserIds: string[] = [];
    try { invitedUserIds = JSON.parse(String(r.invited_json || '[]')); } catch { invitedUserIds = []; }
    return {
      id: String(r.id),
      roomCode: String(r.room_code),
      convId: r.conv_id ? String(r.conv_id) : null,
      hostId: String(r.host_id),
      hostName: String(r.host_name || 'مستخدم'),
      hostAvatarUrl: r.host_avatar ? String(r.host_avatar) : null,
      hostInitials: String(r.host_initials || 'LM'),
      peerId: r.peer_id ? String(r.peer_id) : null,
      peerName: r.peer_name ? String(r.peer_name) : null,
      peerAvatarUrl: r.peer_avatar ? String(r.peer_avatar) : null,
      title: String(r.title || 'مكالمة صوتية'),
      callScope: (String(r.call_scope || 'dm') as 'dm' | 'group' | 'community'),
      joinMode: (String(r.join_mode || 'open') as 'open' | 'approval' | 'invited'),
      invitedUserIds,
      status: (String(r.status || 'ended') as 'active' | 'ended' | 'missed'),
      createdAt: String(r.created_at || new Date().toISOString()),
    };
  }

  router.get('/api/calls', (req: AuthenticatedRequest, res) => {
    const verified = verifySessionToken(extractRequestToken(req));
    const reqUserId = String(req.query.userId || '');
    if (verified && reqUserId && reqUserId !== verified.userId) {
      return res.status(403).json({ ok: false, error: 'لا يمكنك عرض مكالمات مستخدم آخر.' });
    }
    const viewerId = verified?.userId || reqUserId;
    const rows = db.prepare(`
      SELECT c.*,
        hu.display_name as host_name, hu.avatar_url as host_avatar, hu.avatar_initials as host_initials,
        pu.display_name as peer_name, pu.avatar_url as peer_avatar
      FROM call_logs c
      LEFT JOIN users hu ON c.host_id = hu.id
      LEFT JOIN users pu ON c.peer_id = pu.id
      ORDER BY CASE WHEN c.status = 'active' THEN 0 ELSE 1 END, c.rowid DESC
      LIMIT 60
    `).all() as Array<Record<string, unknown>>;

    const calls = rows
      .map(mapCallRow)
      .filter(c => {
        if (!viewerId) return c.callScope !== 'dm' && c.joinMode !== 'invited';
        if (c.hostId === viewerId || c.peerId === viewerId) return true;
        if (c.callScope !== 'dm' && (c.joinMode !== 'invited' || c.invitedUserIds.includes(viewerId))) return true;
        return false;
      });
    res.json({ ok: true, calls });
  });

  router.get('/api/calls/:code', (req, res) => {
    const row = db.prepare(`
      SELECT c.*,
        hu.display_name as host_name, hu.avatar_url as host_avatar, hu.avatar_initials as host_initials,
        pu.display_name as peer_name, pu.avatar_url as peer_avatar
      FROM call_logs c
      LEFT JOIN users hu ON c.host_id = hu.id
      LEFT JOIN users pu ON c.peer_id = pu.id
      WHERE c.room_code = ? OR c.id = ?
    `).get(req.params.code, req.params.code) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'المكالمة غير موجودة أو انتهت.' });
    res.json({ ok: true, call: mapCallRow(row) });
  });

  router.post('/api/calls', (req, res) => {
    const { convId, hostId, peerId, title, callScope, joinMode, invitedUserIds } = req.body as {
      convId?: string | null;
      hostId?: string;
      peerId?: string | null;
      title?: string;
      callScope?: 'dm' | 'group' | 'community';
      joinMode?: 'open' | 'approval' | 'invited';
      invitedUserIds?: string[];
    };
    if (!hostId) return res.status(400).json({ ok: false, error: 'معرف المتصل مطلوب.' });
    const host = getUserOrNull(hostId);
    if (!host) return res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });

    const id = `call_${uuid().slice(0, 8)}`;
    const roomCode = `lm-${uuid().slice(0, 8)}`;
    const scope = callScope === 'community' || callScope === 'group' ? callScope : 'dm';
    const mode = joinMode === 'approval' || joinMode === 'invited' ? joinMode : 'open';
    const cleanInvited = Array.isArray(invitedUserIds) ? invitedUserIds.slice(0, 100) : [];
    const timeStr = new Date().toISOString();

    db.prepare(`
      INSERT INTO call_logs (id, room_code, conv_id, host_id, peer_id, title, call_scope, join_mode, invited_json, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
    `).run(
      id,
      roomCode,
      convId || null,
      hostId,
      peerId || null,
      (title || `مكالمة ${host.displayName}`).trim(),
      scope,
      mode,
      JSON.stringify(cleanInvited),
      timeStr
    );

    const row = db.prepare(`
      SELECT c.*,
        hu.display_name as host_name, hu.avatar_url as host_avatar, hu.avatar_initials as host_initials,
        pu.display_name as peer_name, pu.avatar_url as peer_avatar
      FROM call_logs c
      LEFT JOIN users hu ON c.host_id = hu.id
      LEFT JOIN users pu ON c.peer_id = pu.id
      WHERE c.id = ?
    `).get(id) as Record<string, unknown>;

    const call = mapCallRow(row);
    if (scope === 'dm') {
      broadcastToUsers([hostId, peerId || '', ...cleanInvited].filter(Boolean), 'call:updated', { call });
    } else if (convId) {
      emitConversationEvent(convId, 'call:updated', { call });
    } else {
      broadcast('call:updated', { call });
    }
    res.json({ ok: true, call });
  });

  router.patch('/api/calls/:id', (req, res) => {
    const { status } = req.body as { status?: 'active' | 'ended' | 'missed' };
    const nextStatus = status === 'missed' ? 'missed' : status === 'active' ? 'active' : 'ended';
    const callRow = db
      .prepare('SELECT id, call_scope, conv_id, host_id, peer_id, invited_json FROM call_logs WHERE id = ? OR room_code = ?')
      .get(req.params.id, req.params.id) as
      | {
          id: string;
          call_scope?: string;
          conv_id?: string | null;
          host_id?: string | null;
          peer_id?: string | null;
          invited_json?: string | null;
        }
      | undefined;
    db.prepare('UPDATE call_logs SET status = ? WHERE id = ? OR room_code = ?').run(nextStatus, req.params.id, req.params.id);
    if (callRow?.call_scope === 'dm') {
      let inv: string[] = [];
      try {
        inv = JSON.parse(callRow.invited_json || '[]');
      } catch {
        inv = [];
      }
      broadcastToUsers(
        [callRow.host_id || '', callRow.peer_id || '', ...inv].filter(Boolean),
        'call:updated',
        { id: req.params.id, status: nextStatus }
      );
    } else if (callRow?.conv_id) {
      emitConversationEvent(callRow.conv_id, 'call:updated', { id: req.params.id, status: nextStatus });
    } else {
      broadcast('call:updated', { id: req.params.id, status: nextStatus });
    }
    res.json({ ok: true, status: nextStatus });
  });

  router.get('/api/conversations/:id/messages', (req: AuthenticatedRequest, res) => {
    const convId = String(req.params.id || '');
    const conv = db
      .prepare('SELECT id, type, dm_key, creator_id, peer_user_id FROM conversations WHERE id = ?')
      .get(convId) as { id: string; type: string; dm_key?: string | null; creator_id?: string | null; peer_user_id?: string | null } | undefined;
    if (!conv) return res.status(404).json({ ok: false, error: 'المحادثة غير موجودة.' });

    const verified = verifySessionToken(extractRequestToken(req));
    const reqUserId = String(req.query.userId || '');
    if (verified && reqUserId && reqUserId !== verified.userId) {
      return res.status(403).json({ ok: false, error: 'لا يمكنك عرض رسائل مستخدم آخر.' });
    }
    const viewerId = verified?.userId || reqUserId;

    if (conv.type === 'dm') {
      if (!verified) {
        return res.status(401).json({ ok: false, code: 'AUTH_REQUIRED', error: 'يجب تسجيل الدخول لعرض المحادثات الخاصة.' });
      }
      const pair = conv.dm_key
        ? conv.dm_key.split('::').filter(Boolean)
        : [conv.creator_id, conv.peer_user_id].filter((v): v is string => Boolean(v));
      if (!pair.includes(verified.userId)) {
        return res.status(403).json({ ok: false, error: 'ليست لديك صلاحية الوصول لهذه المحادثة الخاصة.' });
      }
    }

    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 80)));
    const beforeRowId = Number(req.query.beforeRowId || 0);
    const hasCursor = Number.isFinite(beforeRowId) && beforeRowId > 0;

    const descRows = viewerId
      ? (db.prepare(`
          SELECT m.*, m.rowid as msg_rowid, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url
          FROM messages m
          LEFT JOIN users u ON m.sender_id = u.id
          WHERE m.conversation_id = ?
            AND (m.ai_private_for_user_id IS NULL OR m.ai_private_for_user_id = ?)
            ${hasCursor ? 'AND m.rowid < ?' : ''}
          ORDER BY m.rowid DESC LIMIT ?
        `).all(...(hasCursor ? [convId, viewerId, beforeRowId, limit + 1] : [convId, viewerId, limit + 1])) as Array<Record<string, unknown>>)
      : (db.prepare(`
          SELECT m.*, m.rowid as msg_rowid, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url
          FROM messages m
          LEFT JOIN users u ON m.sender_id = u.id
          WHERE m.conversation_id = ?
            AND m.ai_private_for_user_id IS NULL
            ${hasCursor ? 'AND m.rowid < ?' : ''}
          ORDER BY m.rowid DESC LIMIT ?
        `).all(...(hasCursor ? [convId, beforeRowId, limit + 1] : [convId, limit + 1])) as Array<Record<string, unknown>>);

    const hasMore = descRows.length > limit;
    const rows = (hasMore ? descRows.slice(0, limit) : descRows).reverse();
    const oldestRowId = rows.length > 0 ? Number(rows[0].msg_rowid || 0) : null;

    if (viewerId && !hasCursor) {
      const marked = markConversationRead(convId, viewerId);
      if (marked > 0) {
        emitConversationEvent(convId, 'chat:read', {
          conversationId: convId,
          userId: viewerId,
          lastReadRowId: marked,
        });
      }
    }

    const peerLastReadRowId = getPeerLastReadRowId(convId, viewerId);

    res.json({
      ok: true,
      hasMore,
      oldestRowId,
      peerLastReadRowId,
      messages: rows.map(r => {
        let reactions: Record<string, string[]> = {};
        try { reactions = JSON.parse(String(r.reactions_json || '{}')); } catch { reactions = {}; }
        return {
          id: r.id,
          rowId: Number(r.msg_rowid || 0),
          conversationId: r.conversation_id,
          senderId: r.sender_id,
          displayName: r.sender_id === 'lm_ai' ? 'AI' : (r.display_name || 'مستخدم'),
          username: r.sender_id === 'lm_ai' ? 'ai' : (r.username || 'user'),
          avatarColor: '#27272A',
          avatarInitials: r.sender_id === 'lm_ai' ? 'AI' : (r.avatar_initials || 'LM'),
          avatarUrl: r.sender_id === 'lm_ai' ? null : (r.avatar_url ? String(r.avatar_url) : null),
          content: r.content,
          msgType: r.msg_type,
          mediaUrl: r.media_url,
          audioDurationSec: Number(r.audio_duration_sec || 0),
          transcript: r.transcript ? String(r.transcript) : null,
          isSpoiler: Boolean(r.is_spoiler),
          isSensitive: Boolean(Number(r.auto_sensitive || 0) === 1 || Number(r.is_spoiler || 0) === 1),
          isEdited: Boolean(r.is_edited),
          aiSummoned: Boolean(r.ai_summoned),
          replyToId: r.reply_to_id ? String(r.reply_to_id) : null,
          replySender: r.reply_sender ? String(r.reply_sender) : null,
          replyText: r.reply_text ? String(r.reply_text) : null,
          reactions,
          aiConsentRef: r.ai_consent_ref,
          isAiPrivate: Boolean(r.ai_private_for_user_id),
          createdAt: r.created_at,
        };
      }),
    });
  });

  router.post('/api/conversations/:id/read', (req: AuthenticatedRequest, res) => {
    const convId = String(req.params.id || '');
    const verified = verifySessionToken(extractRequestToken(req));
    const userId = verified?.userId || String(req.body?.userId || '');
    if (!userId) return res.status(400).json({ ok: false });
    const upToRowId = Number(req.body?.upToRowId || 0) || undefined;
    const marked = markConversationRead(convId, userId, upToRowId);
    if (marked > 0) {
      emitConversationEvent(convId, 'chat:read', {
        conversationId: convId,
        userId,
        lastReadRowId: marked,
      });
    }
    res.json({ ok: true, lastReadRowId: marked });
  });

  router.post('/api/conversations/:id/typing', (req, res) => {
    const { userId, displayName } = req.body as { userId?: string; displayName?: string };
    if (!userId) return res.status(400).json({ ok: false });
    emitConversationEvent(req.params.id, 'chat:typing', {
      conversationId: req.params.id,
      userId,
      displayName: displayName || 'مستخدم',
    });
    res.json({ ok: true });
  });

  router.post('/api/conversations/:id/messages', async (req, res, next) => {
    try {
    const {
      senderId, content, msgType, mediaUrl, audioDurationSec, transcript,
      isSpoiler, replyToId, replySender, replyText, invokeAi, sharedSnippet, aiVisibility,
    } = req.body as {
      senderId: string;
      content: string;
      msgType?: string;
      mediaUrl?: string;
      audioDurationSec?: number;
      transcript?: string;
      isSpoiler?: boolean;
      replyToId?: string;
      replySender?: string;
      replyText?: string;
      invokeAi?: boolean;
      sharedSnippet?: string;
      aiVisibility?: 'public' | 'private';
    };
    if (!senderId || (!content?.trim() && !mediaUrl)) {
      return res.status(400).json({ ok: false, error: 'الرسالة فارغة.' });
    }

    const extractFirstImageUrl = (rawMedia?: string | null): string | null => {
      if (!rawMedia) return null;
      const t = rawMedia.trim();
      if (t.startsWith('[')) {
        try {
          const arr = JSON.parse(t);
          if (Array.isArray(arr) && typeof arr[0] === 'string' && /^\/uploads\//i.test(arr[0])) return arr[0];
        } catch {
          // ignore invalid json array
        }
      }
      return /^\/uploads\/[^/]+\.(jpg|jpeg|png|webp|gif)$/i.test(t) ? t : null;
    };

    const dmPrecheck = db.prepare('SELECT type, dm_key, ai_enabled FROM conversations WHERE id = ?').get(req.params.id) as
      | { type?: string; dm_key?: string | null; ai_enabled?: number }
      | undefined;
    let dmAiPersonaIdEarly: string | null = null;
    if (dmPrecheck?.type === 'dm' && dmPrecheck.dm_key) {
      const peerId = dmPrecheck.dm_key.split('::').find(uid => uid !== senderId);
      if (peerId) {
        const blkRow = db
          .prepare('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?')
          .get(peerId, senderId);
        if (blkRow || isAgentBlockingUser(peerId, senderId)) {
          return res.status(403).json({
            ok: false,
            blocked: true,
            error: 'لا يمكنك إرسال رسالة لأن هذا الحساب قام بحظرك.',
          });
        }
        const peerRow = db
          .prepare('SELECT id, is_ai_account FROM users WHERE id = ?')
          .get(peerId) as { id: string; is_ai_account?: number } | undefined;
        if (peerRow && Number(peerRow.is_ai_account || 0) === 1) {
          dmAiPersonaIdEarly = peerRow.id;
        }
      }
    }

    const nowStr = new Date().toISOString();
    const msgId = `m_${uuid().slice(0, 8)}`;

    // Check if user is replying to an existing message (including replying directly to LM AI!)
    let repliedMsg: { sender_id: string; content: string; transcript?: string | null; ai_private_for_user_id?: string | null; display_name?: string } | undefined;
    if (replyToId) {
      repliedMsg = db.prepare(`
        SELECT m.sender_id, m.content, m.transcript, m.ai_private_for_user_id, u.display_name
        FROM messages m LEFT JOIN users u ON m.sender_id = u.id
        WHERE m.id = ?
      `).get(replyToId) as typeof repliedMsg;
    }

    const shouldInvokeAi =
      Boolean(invokeAi) ||
      /^(\/ai|-ai|@lm(?:\s*ai)?|\/)/i.test((content || '').trim()) ||
      /@(?:lm(?:\s*ai)?|ai)\b/i.test(content || '') ||
      repliedMsg?.sender_id === 'lm_ai';

    const privateForUserId =
      shouldInvokeAi &&
      (aiVisibility === 'private' || (aiVisibility !== 'public' && repliedMsg?.ai_private_for_user_id === senderId))
        ? senderId
        : null;

    let cleanTranscript = transcript && transcript.trim() ? transcript.trim() : null;
    if (msgType === 'audio' && mediaUrl && !cleanTranscript) {
      const cachedTr = db.prepare('SELECT transcript FROM audio_transcripts WHERE url = ?').get(mediaUrl) as { transcript?: string } | undefined;
      if (cachedTr?.transcript) cleanTranscript = cachedTr.transcript;
    }
    if (shouldInvokeAi && msgType === 'audio' && mediaUrl && !cleanTranscript) {
      const tr = await transcribeAudioFile(mediaUrl);
      if (tr?.transcript) cleanTranscript = tr.transcript;
    } else if (!dmAiPersonaIdEarly && msgType === 'audio' && mediaUrl && !cleanTranscript) {
      void transcribeAudioFile(mediaUrl).then(tr => {
        if (tr?.transcript) {
          try { db.prepare('UPDATE messages SET transcript = ? WHERE id = ?').run(tr.transcript, msgId); } catch { /* ignore */ }
        }
      });
    }

    const cleanAudioDur = Math.max(0, Math.round(Number(audioDurationSec || 0)));
    const mediaList =
      (msgType === 'image' || msgType === 'video' || msgType === 'video_note') && mediaUrl
        ? String(mediaUrl).split(',').map(s => s.trim()).filter(Boolean)
        : [];
    const explicitCheck = mediaList.length > 0 ? await detectExplicitMediaContent(mediaList) : { isExplicit: false };

    db.prepare(`
      INSERT INTO messages (
        id, conversation_id, sender_id, content, msg_type, media_url, audio_duration_sec, transcript,
        is_spoiler, auto_sensitive, ai_summoned, ai_private_for_user_id, reply_to_id, reply_sender, reply_text, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      msgId,
      req.params.id,
      senderId,
      (content || '').trim(),
      msgType || 'text',
      mediaUrl || null,
      cleanAudioDur,
      cleanTranscript,
      isSpoiler ? 1 : 0,
      explicitCheck.isExplicit ? 1 : 0,
      shouldInvokeAi ? 1 : 0,
      privateForUserId,
      replyToId || null,
      replySender || null,
      replyText || null,
      nowStr
    );

    markConversationRead(req.params.id, senderId);
    if (privateForUserId) {
      emitConversationEventForUser(privateForUserId, 'chat:message', { conversationId: req.params.id, msgId });
    } else {
      emitConversationEvent(req.params.id, 'chat:message', { conversationId: req.params.id, msgId });
    }

    // Notify DM recipient immediately when a visible direct message arrives
    const dmConvRow = db.prepare('SELECT type, dm_key FROM conversations WHERE id = ?').get(req.params.id) as
      | { type?: string; dm_key?: string | null }
      | undefined;
    if (!privateForUserId && dmConvRow?.type === 'dm' && dmConvRow.dm_key) {
      const recipientId = dmConvRow.dm_key.split('::').find(uid => uid !== senderId);
      if (recipientId) {
        createNotification({
          userId: recipientId,
          actorId: senderId,
          type: 'message',
          text:
            msgType === 'audio'
              ? 'أرسل لك رسالة صوتية في الدردشة'
              : msgType === 'video_note'
              ? 'أرسل لك رسالة فيديو دائرية'
              : `أرسل لك رسالة: ${(content || '').trim().slice(0, 42)}`,
          refTab: 'chat',
          refId: req.params.id,
        });
      }
    }

    let aiReply = null;
    if (shouldInvokeAi) {
      const conv = db.prepare('SELECT type, ai_enabled FROM conversations WHERE id = ?').get(req.params.id) as
        | { type?: string; ai_enabled?: number }
        | undefined;

      let groupHistoryContext: string | undefined;
      if (conv && conv.type !== 'dm' && Number(conv.ai_enabled) === 1) {
        const recent = db.prepare(`
          SELECT m.sender_id, m.content, m.transcript, u.display_name
          FROM messages m LEFT JOIN users u ON m.sender_id = u.id
          WHERE m.conversation_id = ? AND m.id != ? AND m.msg_type IN ('text', 'ai_reply', 'audio')
          ORDER BY m.rowid DESC LIMIT 14
        `).all(req.params.id, msgId) as Array<{ sender_id: string; content: string; transcript?: string | null; display_name?: string }>;
        if (recent.length > 0) {
          groupHistoryContext = recent
            .reverse()
            .map(r => `${r.sender_id === 'lm_ai' ? 'LM AI' : r.display_name || 'عضو'}: ${r.transcript || r.content}`)
            .join('\n');
        }
      }

      // Build shared context from either explicitly shared snippet OR the replied message (person OR previous LM AI message!)
      let effectiveShared = sharedSnippet || undefined;
      if (!effectiveShared && repliedMsg) {
        const rSender = repliedMsg.sender_id === 'lm_ai' ? 'LM AI (ردك السابق)' : (repliedMsg.display_name || replySender || 'شخص في المحادثة');
        const rBody = repliedMsg.transcript || repliedMsg.content || replyText || '';
        if (rBody) effectiveShared = `${rSender}: ${rBody}`;
      }

      const rawPrompt =
        msgType === 'audio'
          ? (cleanTranscript || 'أجب على الرسالة الصوتية.')
          : (content || '');

      const cleanPrompt = rawPrompt
        .replace(/^(\/ai|-ai|@lm(?:\s*ai)?|\/|-)\s*/i, '')
        .replace(/@(?:lm(?:\s*ai)?|ai)\b/gi, '')
        .trim() || (msgType === 'image' ? 'حلّل هذه الصورة' : 'مرحبًا، كيف يمكنك مساعدتي؟');

      const aiImageUrl = msgType === 'image' ? extractFirstImageUrl(mediaUrl) : null;
      const mentionedAccountsChat = buildMentionedPlatformAccountsContext(cleanPrompt);
      const isClosingChat = repliedMsg?.sender_id === 'lm_ai' && isPureCourtesyClosing(cleanPrompt);
      const authedActor = (req as { authUserId?: string }).authUserId;
      const prepass =
        !isClosingChat && authedActor
          ? await runSmartPlatformPrepassAsync(authedActor, cleanPrompt)
          : null;
      const chatSharedCtx = isClosingChat
        ? '[متابعة محادثة طبيعية]: المستخدم يشكرك أو يختتم الكلام — ردّ عليه بلطف في جملة واحدة فقط ولا تكرر ردودًا سابقة.'
        : [prepass?.toolContextText || undefined, mentionedAccountsChat, effectiveShared].filter(Boolean).join('\n\n') || undefined;

      const aiResult = await runLmAi({
        userId: senderId,
        prompt: cleanPrompt,
        source: 'chat',
        attachmentUrl: aiImageUrl,
        explicitUserConsent: Boolean(chatSharedCtx) || Boolean(groupHistoryContext),
        sharedContext: chatSharedCtx,
        groupHistoryContext,
      });
      const aiMsgId = `m_${uuid().slice(0, 8)}`;
      const senderRow = getUserOrNull(senderId);
      db.prepare(`
        INSERT INTO messages (id, conversation_id, sender_id, content, msg_type, ai_private_for_user_id, reply_to_id, reply_sender, reply_text, ai_consent_ref, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        aiMsgId,
        req.params.id,
        'lm_ai',
        aiResult.reply,
        'ai_reply',
        privateForUserId,
        msgId,
        senderRow?.displayName || 'المستخدم',
        cleanPrompt.slice(0, 60),
        aiResult.securityAuditId,
        nowStr
      );
      if (privateForUserId) {
        emitConversationEventForUser(privateForUserId, 'chat:message', { conversationId: req.params.id, msgId: aiMsgId });
      } else {
        emitConversationEvent(req.params.id, 'chat:message', { conversationId: req.params.id, msgId: aiMsgId });
      }
      const directRx = pickAiReactionForMessage(rawPrompt, true);
      if (directRx) applyAiReactionToMessage(msgId, req.params.id, directRx);
      aiReply = aiResult;
    } else if (senderId !== 'lm_ai') {
      const convMeta = db.prepare('SELECT type, dm_key, ai_enabled FROM conversations WHERE id = ?').get(req.params.id) as
        | { type?: string; dm_key?: string | null; ai_enabled?: number }
        | undefined;

      // Case A: User messaged an autonomous AI character directly in a 1-on-1 DM -> THAT character reacts autonomously!
      let dmAiPersonaId: string | null = dmAiPersonaIdEarly;
      if (!dmAiPersonaId && convMeta?.type === 'dm' && convMeta.dm_key) {
        const peerId = convMeta.dm_key.split('::').find(uid => uid !== senderId);
        if (peerId) {
          const peerRow = db.prepare('SELECT id, is_ai_account FROM users WHERE id = ?').get(peerId) as
            | { id: string; is_ai_account?: number }
            | undefined;
          if (peerRow && Number(peerRow.is_ai_account || 0) === 1) {
            dmAiPersonaId = peerRow.id;
          }
        }
      }

      const companionState = getConvAiCompanionState(req.params.id, senderId);
      const bodyText = cleanTranscript || (content || '').trim();
      const dmImgUrl = msgType === 'image' ? extractFirstImageUrl(mediaUrl) : null;

      if (dmAiPersonaId && (bodyText || dmImgUrl || msgType === 'audio')) {
        const senderRow = getUserOrNull(senderId);
        const charUser = getUserOrNull(dmAiPersonaId);
        const activeCharId = dmAiPersonaId;
        void (async () => {
          try {
            let effectiveBody = bodyText;
            if (msgType === 'audio' && mediaUrl && !effectiveBody) {
              const tr = await transcribeAudioFile(mediaUrl).catch(() => null);
              if (tr?.transcript) {
                effectiveBody = tr.transcript;
                try {
                  db.prepare('UPDATE messages SET transcript = ? WHERE id = ?').run(tr.transcript, msgId);
                  emitConversationEvent(req.params.id, 'chat:message', { conversationId: req.params.id, msgId });
                } catch {
                  // ignore non-fatal transcript save error
                }
              }
            }

            let imageSummary: string | null = null;
            if (msgType === 'image' && dmImgUrl) {
              const vision = await analyzeImageWithOpenSource(dmImgUrl).catch(() => null);
              if (vision?.summaryText) {
                imageSummary = vision.summaryText;
              }
            }

            if (!effectiveBody && !imageSummary) return;

            const profile = ensureAgentProfile(activeCharId);
            const abuseSeverity = detectAbuseSeverity(effectiveBody);
            const outcome = recordAgentInteractionOutcome({
              agentId: activeCharId,
              targetUserId: senderId,
              abuse: abuseSeverity,
              temperament: profile.temperament,
            });

            if (abuseSeverity === 'none') {
              const rx = pickAiReactionForMessage(effectiveBody || 'صورة جميلة', false, msgType);
              if (rx) {
                await new Promise(r => setTimeout(r, 850));
                applyAiReactionToMessage(msgId, req.params.id, rx);
              }
              // Occasionally react-only on tiny trivial pings (~12% chance) or answer later naturally (~20% chance)
              if (!imageSummary && msgType === 'text' && effectiveBody.length <= 4 && Math.random() < 0.12) {
                return;
              }
              if (!imageSummary && effectiveBody.length > 6 && Math.random() < 0.2) {
                const laterMs = 45_000 + Math.floor(Math.random() * 135_000);
                scheduleAutonomousAgentDmReply({
                  aiUserId: activeCharId,
                  convId: req.params.id,
                  triggerMsgId: msgId,
                  senderUserId: senderId,
                  senderName: senderRow?.displayName || 'صديق',
                  latestMessage: effectiveBody,
                  imageSummary,
                  delayMs: laterMs,
                });
                return;
              }
            }

            const delayMs =
              abuseSeverity !== 'none' || imageSummary
                ? 900
                : 2000 + Math.floor(Math.random() * 4200);
            await new Promise(r => setTimeout(r, delayMs));
            emitConversationEvent(req.params.id, 'chat:typing', {
              conversationId: req.params.id,
              userId: activeCharId,
              displayName: charUser?.displayName || 'متصل',
            });
            const replyText = await generateHumanPersonaReplyForDmOrGroup({
              aiUserId: activeCharId,
              convId: req.params.id,
              convType: 'dm',
              latestMessage: effectiveBody,
              senderName: senderRow?.displayName || 'صديق',
              senderUserId: senderId,
              imageSummary,
              abuseSeverity,
              shouldBlockNow: outcome.shouldBlockNow,
            });
            if (replyText) {
              const pMsgId = `m_${uuid().slice(0, 8)}`;
              const pNow = new Date().toISOString();
              db.prepare(`
                INSERT INTO messages (id, conversation_id, sender_id, content, msg_type, ai_consent_ref, created_at)
                VALUES (?, ?, ?, ?, 'text', 'persona_dm', ?)
              `).run(pMsgId, req.params.id, activeCharId, replyText, pNow);
              emitConversationEvent(req.params.id, 'chat:message', { conversationId: req.params.id, msgId: pMsgId });
            }
          } catch {
            // non-fatal
          }
        })();
      } else if ((companionState.active || (convMeta && convMeta.type !== 'dm' && Number(convMeta.ai_enabled) === 1)) && bodyText) {
        // Case B: Interactive 3rd-Person AI Companion (Consented DMs OR AI-enabled groups!)
        // Responds naturally after 5-45 mins delay unless explicitly asked/addressed!
        void (async () => {
          try {
            const rx = pickAiReactionForMessage(bodyText, false, msgType);
            if (rx) {
              await new Promise(r => setTimeout(r, 650));
              applyAiReactionToMessage(msgId, req.params.id, rx);
            }
            scheduleCompanionChatReply({
              convId: req.params.id,
              triggerMsgId: msgId,
              triggerUserId: senderId,
              latestText: bodyText,
            });
          } catch {
            // non-fatal
          }
        })();
      }
    }

    res.json({ ok: true, id: msgId, aiReply });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/messages/:id/react', (req, res) => {
    const { userId, emoji } = req.body as { userId: string; emoji: string };
    if (!userId || !emoji) return res.status(400).json({ ok: false });
    const row = db.prepare('SELECT conversation_id, reactions_json FROM messages WHERE id = ?').get(req.params.id) as
      | { conversation_id: string; reactions_json: string }
      | undefined;
    if (!row) return res.status(404).json({ ok: false });

    let reactions: Record<string, string[]> = {};
    try { reactions = JSON.parse(row.reactions_json || '{}'); } catch { reactions = {}; }

    const alreadyHadThis = Array.isArray(reactions[emoji]) && reactions[emoji].includes(userId);

    // Strictly 1 reaction per user per message: remove userId from ALL existing reaction buckets first!
    for (const key of Object.keys(reactions)) {
      const filtered = (reactions[key] || []).filter(u => u !== userId);
      if (filtered.length === 0) delete reactions[key];
      else reactions[key] = filtered;
    }

    // If user chose a different reaction (or had none), set that single new reaction
    if (!alreadyHadThis) {
      reactions[emoji] = [...(reactions[emoji] || []), userId];
    }

    db.prepare('UPDATE messages SET reactions_json = ? WHERE id = ?').run(JSON.stringify(reactions), req.params.id);
    emitConversationEvent(row.conversation_id, 'chat:message', { conversationId: row.conversation_id, msgId: req.params.id });
    res.json({ ok: true, reactions });
  });

  router.patch('/api/messages/:id', (req, res) => {
    const { userId, content } = req.body as { userId?: string; content?: string };
    const row = db.prepare('SELECT conversation_id, sender_id FROM messages WHERE id = ?').get(req.params.id) as
      | { conversation_id: string; sender_id: string }
      | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'الرسالة غير موجودة.' });
    if (userId && row.sender_id !== userId) return res.status(403).json({ ok: false, error: 'لا يمكنك تعديل رسالة شخص آخر.' });
    if (!content?.trim()) return res.status(400).json({ ok: false, error: 'النص فارغ.' });
    db.prepare('UPDATE messages SET content = ?, is_edited = 1 WHERE id = ?').run(content.trim(), req.params.id);
    emitConversationEvent(row.conversation_id, 'chat:message', { conversationId: row.conversation_id, msgId: req.params.id });
    res.json({ ok: true });
  });

  router.delete('/api/messages/:id', (req, res) => {
    const userId = String(req.query.userId || '');
    const row = db.prepare('SELECT conversation_id, sender_id FROM messages WHERE id = ?').get(req.params.id) as
      | { conversation_id: string; sender_id: string }
      | undefined;
    if (!row) return res.status(404).json({ ok: false });
    if (userId && row.sender_id !== userId) return res.status(403).json({ ok: false });
    db.prepare('DELETE FROM messages WHERE id = ?').run(req.params.id);
    emitConversationEvent(row.conversation_id, 'chat:message', { conversationId: row.conversation_id, msgId: req.params.id, deleted: true });
    res.json({ ok: true });
  });

  router.post('/api/conversations/:id/ai-digest', async (req: AuthenticatedRequest, res) => {
    const convId = String(req.params.id || '');
    const conv = db
      .prepare('SELECT id, type, dm_key, creator_id, peer_user_id FROM conversations WHERE id = ?')
      .get(convId) as { id: string; type: string; dm_key?: string | null; creator_id?: string | null; peer_user_id?: string | null } | undefined;
    if (!conv) return res.status(404).json({ ok: false, error: 'المحادثة غير موجودة.' });

    const verified = verifySessionToken(extractRequestToken(req));
    const reqUserId = String(req.body?.userId || req.query.userId || '');
    if (verified && reqUserId && reqUserId !== verified.userId) {
      return res.status(403).json({ ok: false, error: 'لا يمكنك تلخيص محادثة مستخدم آخر.' });
    }
    const viewerId = verified?.userId || reqUserId;
    if (conv.type === 'dm') {
      if (!verified) return res.status(401).json({ ok: false, error: 'تسجيل الدخول مطلوب.' });
      const pair = conv.dm_key ? conv.dm_key.split('::').filter(Boolean) : [conv.creator_id, conv.peer_user_id].filter(Boolean);
      if (!pair.includes(verified.userId)) {
        return res.status(403).json({ ok: false, error: 'ليست لديك صلاحية الوصول لهذه المحادثة الخاصة.' });
      }
    }

    const digest = await generateConversationDigest(convId, viewerId);
    res.json({ ok: true, ...digest });
  });

  router.post('/api/conversations/:id/smart-replies', (req: AuthenticatedRequest, res) => {
    const convId = String(req.params.id || '');
    const conv = db
      .prepare('SELECT id, type, dm_key, creator_id, peer_user_id FROM conversations WHERE id = ?')
      .get(convId) as { id: string; type: string; dm_key?: string | null; creator_id?: string | null; peer_user_id?: string | null } | undefined;
    if (!conv) return res.status(404).json({ ok: false, error: 'المحادثة غير موجودة.' });

    const verified = verifySessionToken(extractRequestToken(req));
    const viewerId = verified?.userId || String(req.body?.userId || req.query.userId || '');
    if (conv.type === 'dm') {
      if (!verified) return res.status(401).json({ ok: false, error: 'تسجيل الدخول مطلوب.' });
      const pair = conv.dm_key ? conv.dm_key.split('::').filter(Boolean) : [conv.creator_id, conv.peer_user_id].filter(Boolean);
      if (!pair.includes(verified.userId)) {
        return res.status(403).json({ ok: false, error: 'ليست لديك صلاحية الوصول لهذه المحادثة.' });
      }
    }

    const out = generateContextualSmartReplies(convId, viewerId);
    res.json({ ok: true, ...out });
  });

  return router;
}
