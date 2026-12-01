import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { db } from '../db.ts';
import { liveEngine } from '../liveEngine.ts';
import { isTrustedMediaUrl } from '../cloudStorage.ts';
import { runLmAi } from '../aiGateway.ts';
import { rankFeedItems, recordUserInteraction } from '../recommendEngine.ts';
import { computeSensitiveReportThreshold } from '../moderation.ts';
import { broadcast, hasConnectedUser } from '../services/realtime.ts';
import {
  capHashtagsInText,
  createNotification,
  getActiveStoryUserSet,
  getReportCountsMap,
  getUserOrNull,
  isUserBlockedBy,
} from '../services/common.ts';

export function createLiveRouter(): Router {
  const router = Router();

  // ============================================================
  // TIKTOK LIVE STREAMING ENGINE
  // ============================================================
  interface LivePollOptionInternal {
    id: string;
    text: string;
  }

  interface LivePollInternal {
    id: string;
    roomId: string;
    question: string;
    options: LivePollOptionInternal[];
    voters: Record<string, string>; // userId -> optionId
    isActive: boolean;
    createdAt: number;
  }

  const liveRoomPolls = new Map<string, LivePollInternal>();
  const activeWebRtcRooms = new Set<string>();

  function serializeLivePoll(poll: LivePollInternal | undefined, viewerId?: string) {
    if (!poll || !poll.isActive) return null;
    const counts: Record<string, number> = {};
    for (const opt of poll.options) counts[opt.id] = 0;
    for (const optId of Object.values(poll.voters)) {
      if (optId in counts) counts[optId] += 1;
    }
    const totalVotes = Object.values(counts).reduce((a, b) => a + b, 0);
    return {
      id: poll.id,
      roomId: poll.roomId,
      question: poll.question,
      totalVotes,
      myVote: viewerId ? poll.voters[viewerId] || null : null,
      options: poll.options.map(o => ({
        id: o.id,
        text: o.text,
        votes: counts[o.id] || 0,
        percent: totalVotes > 0 ? Math.round(((counts[o.id] || 0) / totalVotes) * 100) : 0,
      })),
      createdAt: poll.createdAt,
    };
  }

  router.get('/api/live/rooms', (req, res) => {
    const viewerId = String(req.query.userId || '');
    const rows = db.prepare(`
      SELECT r.*, u.display_name as host_name, u.username as host_username, u.avatar_color as host_color, u.avatar_initials as host_initials, u.avatar_url as host_avatar
      FROM live_rooms r JOIN users u ON r.host_id = u.id
      WHERE r.is_active = 1
      ORDER BY CASE WHEN r.video_url IS NULL THEN 0 ELSE 1 END, r.rowid DESC
    `).all() as Array<Record<string, unknown>>;

    const storyUsers = getActiveStoryUserSet();
    const liveReports = getReportCountsMap('live');

    // Automatically prune stale/orphaned WebRTC live rooms whose host is no longer actively connected!
    const liveRows = rows.filter(r => {
      if (String(r.scene_preset || '') !== 'webrtc_live') return true;
      const rid = String(r.id);
      const hid = String(r.host_id);
      const alive = activeWebRtcRooms.has(rid) && hasConnectedUser(hid);
      if (!alive) {
        activeWebRtcRooms.delete(rid);
        try {
          db.prepare('UPDATE live_rooms SET is_active = 0 WHERE id = ?').run(rid);
        } catch {
          // ignore
        }
        return false;
      }
      return true;
    });

    // Strictly hide live broadcasts hosted by users who have blocked this viewer!
    const visibleRows = viewerId ? liveRows.filter(r => !isUserBlockedBy(String(r.host_id), viewerId)) : liveRows;

    const mapped = visibleRows.map((r, idx) => {
      const runtime = liveEngine.getPublicState(String(r.id));
      const rCnt = liveReports.get(String(r.id)) || 0;
      return {
        id: String(r.id),
        hostId: String(r.host_id),
        hostName: r.host_name,
        hostUsername: r.host_username,
        hostColor: r.host_color,
        hostInitials: r.host_initials,
        hostAvatarUrl: r.host_avatar,
        title: String(r.title || ''),
        category: String(r.category || 'عام'),
        videoUrl: r.video_url,
        scenePreset: r.scene_preset,
        orientation: (String(r.orientation || 'portrait') === 'landscape' ? 'landscape' : 'portrait') as 'portrait' | 'landscape',
        viewersCount: runtime.viewersCount,
        likesCount: runtime.likesCount,
        totalGiftsEgp: runtime.totalGiftsEgp,
        highlightsEnabled: runtime.highlightsEnabled,
        cooldownSec: runtime.cooldownSec,
        hasActiveStory: storyUsers.has(String(r.host_id)),
        reportsCount: rCnt,
        isSensitive: rCnt >= computeSensitiveReportThreshold(Math.floor(Number(runtime.likesCount || 0) + Number(runtime.viewersCount || 0) * 0.1)),
        // ranking fields: live popularity grows directly with taps/likes + active comments + viewers!
        authorId: String(r.host_id),
        text: `${String(r.title || '')} ${String(r.category || '')}`,
        likes: runtime.likesCount + runtime.viewersCount / 30,
        comments: runtime.recentMessages.length * 4,
        views: runtime.viewersCount,
        recencyIndex: idx,
        isOwnFresh: r.scene_preset === 'webrtc_live',
      };
    });

    const ranked = rankFeedItems(mapped, viewerId);
    res.json({
      ok: true,
      rooms: ranked.map(({ authorId: _a, text: _t, likes: _l, comments: _c, views: _v, recencyIndex: _ri, isOwnFresh: _iof, ...pub }) => pub),
    });
  });

  router.post('/api/live/rooms', (req, res) => {
    const { hostId, title, category, orientation } = req.body as {
      hostId?: string;
      title?: string;
      category?: string;
      orientation?: 'portrait' | 'landscape';
    };
    const cleanTitle = capHashtagsInText(title || '', 5).slice(0, 50).trim();
    if (!hostId || !cleanTitle) {
      return res.status(400).json({ ok: false, error: 'عنوان البث المباشر مطلوب.' });
    }
    const host = getUserOrNull(hostId);
    if (!host) return res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });

    // End any previous user-created WebRTC room hosted by this user cleanly
    db.prepare("UPDATE live_rooms SET is_active = 0 WHERE host_id = ? AND scene_preset = 'webrtc_live'").run(hostId);

    const id = `live_u_${uuid().slice(0, 8)}`;
    const orient = orientation === 'landscape' ? 'landscape' : 'portrait';
    db.prepare(`
      INSERT INTO live_rooms (id, host_id, title, category, video_url, scene_preset, orientation, viewers_count, is_active)
      VALUES (?, ?, ?, ?, NULL, 'webrtc_live', ?, 1, 1)
    `).run(id, hostId, cleanTitle, (category || 'عام').trim(), orient);
    activeWebRtcRooms.add(id);

    const runtime = liveEngine.getPublicState(id);
    const room = {
      id,
      hostId: host.id,
      hostName: host.displayName,
      hostUsername: host.username,
      hostColor: host.avatarColor,
      hostInitials: host.avatarInitials,
      hostAvatarUrl: host.avatarUrl,
      title: cleanTitle,
      category: (category || 'عام').trim(),
      videoUrl: null,
      scenePreset: 'webrtc_live',
      orientation: orient,
      viewersCount: runtime.viewersCount,
      likesCount: 0,
      totalGiftsEgp: 0,
      highlightsEnabled: true,
      cooldownSec: 10,
    };
    broadcast('live:rooms_updated', { roomId: id, action: 'created' });
    res.json({ ok: true, room });
  });

  router.delete('/api/live/rooms/:id', (req, res) => {
    const hostId = String(req.query.hostId || '');
    const row = db.prepare('SELECT host_id FROM live_rooms WHERE id = ?').get(req.params.id) as { host_id: string } | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'غرفة البث غير موجودة.' });
    if (hostId && row.host_id !== hostId) {
      return res.status(403).json({ ok: false, error: 'يمكن للمذيع فقط إنهاء البث.' });
    }
    db.prepare('UPDATE live_rooms SET is_active = 0 WHERE id = ?').run(req.params.id);
    activeWebRtcRooms.delete(req.params.id);
    liveRoomPolls.delete(req.params.id);
    broadcast('live:room_ended', { roomId: req.params.id });
    broadcast('live:rooms_updated', { roomId: req.params.id, action: 'ended' });
    res.json({ ok: true });
  });

  router.get('/api/live/rooms/:id/state', (req, res) => {
    const viewerId = String(req.query.userId || '');
    if (viewerId) {
      const room = db.prepare('SELECT host_id FROM live_rooms WHERE id = ?').get(req.params.id) as { host_id: string } | undefined;
      if (room && isUserBlockedBy(room.host_id, viewerId)) {
        return res.status(403).json({ ok: false, blocked: true, error: 'لا يمكنك مشاهدة هذا البث.' });
      }
    }
    res.json({ ok: true, state: liveEngine.getPublicState(req.params.id) });
  });

  router.post('/api/live/rooms/:id/comment', (req, res) => {
    const { userId, text, replyToId, replyToName, replyToText, replyToUserId } = req.body as {
      userId: string;
      text: string;
      replyToId?: string;
      replyToName?: string;
      replyToText?: string;
      replyToUserId?: string;
    };
    const user = getUserOrNull(userId);
    if (!user) return res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
    const room = db.prepare('SELECT host_id, title, category FROM live_rooms WHERE id = ?').get(req.params.id) as
      | { host_id: string; title: string; category: string }
      | undefined;
    if (room && isUserBlockedBy(room.host_id, userId)) {
      return res.status(403).json({ ok: false, blocked: true, error: 'تم حظرك من هذا البث المباشر.' });
    }
    const isHost = Boolean(room && room.host_id === userId);
    const result = liveEngine.addNormalComment(
      req.params.id,
      user,
      text,
      replyToName ? { id: replyToId, name: replyToName, text: replyToText } : undefined,
      isHost
    );
    if (!result.ok) return res.status(400).json(result);

    let targetUid = replyToUserId && replyToUserId !== userId ? replyToUserId : '';
    if (!targetUid && replyToId) {
      const pub = liveEngine.getPublicState(req.params.id);
      const parentMsg = pub?.recentMessages?.find((m) => m.id === replyToId);
      if (parentMsg?.userId && parentMsg.userId !== userId) {
        targetUid = parentMsg.userId;
      }
    }
    if (targetUid && getUserOrNull(targetUid)) {
      const cleanSnippet = String(text || '').trim().slice(0, 64);
      createNotification({
        userId: targetUid,
        actorId: userId,
        type: 'comment',
        text: cleanSnippet
          ? `${user.displayName} رد عليك في البث المباشر: ${cleanSnippet}`
          : `${user.displayName} رد على تعليقك في البث المباشر`,
        refId: req.params.id,
        refTab: 'live',
      });
    }
    if (room) {
      recordUserInteraction({
        userId,
        targetType: 'live',
        targetId: req.params.id,
        authorId: room.host_id,
        text: `${room.title} ${room.category}`,
        action: 'comment',
        weight: 4,
      });
    }
    res.json(result);
  });

  router.post('/api/live/rooms/:id/like', (req, res) => {
    const { userId, count } = req.body as { userId?: string; count?: number };
    const room = db.prepare('SELECT id, host_id, title, category FROM live_rooms WHERE id = ?').get(req.params.id) as
      | { id: string; host_id: string; title: string; category: string }
      | undefined;
    if (!room) return res.status(404).json({ ok: false, error: 'غرفة البث غير موجودة.' });
    const result = liveEngine.addLikes(req.params.id, Number(count || 1));
    if (userId) {
      recordUserInteraction({
        userId,
        targetType: 'live',
        targetId: req.params.id,
        authorId: room.host_id,
        text: `${room.title} ${room.category}`,
        action: 'like',
        weight: Math.min(6, Math.max(1, Number(count || 1) * 0.5)),
      });
    }
    res.json(result);
  });

  router.post('/api/live/rooms/:id/highlight', (req, res) => {
    const { userId, text } = req.body as { userId: string; text: string };
    const user = getUserOrNull(userId);
    if (!user) return res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
    const room = db.prepare('SELECT host_id FROM live_rooms WHERE id = ?').get(req.params.id) as
      | { host_id: string }
      | undefined;
    if (!room) return res.status(404).json({ ok: false, error: 'غرفة البث غير موجودة.' });
    if (room.host_id !== userId) {
      return res.status(403).json({ ok: false, error: 'صاحب البث فقط يمكنه تثبيت التعليقات.' });
    }
    const result = liveEngine.submitHighlight(req.params.id, user, text, true);
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  });

  router.post('/api/live/rooms/:id/gift', (req, res) => {
    const { userId, giftName, giftValueEgp } = req.body as { userId: string; giftName: string; giftValueEgp: number };
    const user = getUserOrNull(userId);
    if (!user) return res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
    const result = liveEngine.sendGift(req.params.id, user, giftName, Number(giftValueEgp || 50));
    res.json(result);
  });

  router.post('/api/live/rooms/:id/moderate', (req, res) => {
    const { action, hostId, userId, messageId, cooldownSec, slowModeSec, commentsEnabled, micMuted, camOff, blockGlobally } = req.body as {
      action:
        | 'delete_active'
        | 'delete_message'
        | 'toggle_highlights'
        | 'toggle_comments'
        | 'set_slow_mode'
        | 'set_host_media'
        | 'ban_user'
        | 'unban_user'
        | 'set_cooldown';
      hostId?: string;
      userId?: string;
      messageId?: string;
      cooldownSec?: number;
      slowModeSec?: number;
      commentsEnabled?: boolean;
      micMuted?: boolean;
      camOff?: boolean;
      blockGlobally?: boolean;
    };
    const room = db.prepare('SELECT host_id FROM live_rooms WHERE id = ?').get(req.params.id) as { host_id: string } | undefined;
    if (!room) return res.status(404).json({ ok: false, error: 'غرفة البث غير موجودة.' });
    if (hostId && room.host_id !== hostId) {
      return res.status(403).json({ ok: false, error: 'صاحب البث فقط يمكنه استخدام أدوات التحكم.' });
    }
    if (action === 'ban_user' && userId && blockGlobally !== false) {
      db.prepare('INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)').run(room.host_id, userId);
      db.prepare('DELETE FROM user_follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)').run(
        room.host_id,
        userId,
        userId,
        room.host_id
      );
      broadcast('live:user_blocked', { hostId: room.host_id, blockedUserId: userId, roomId: req.params.id });
    } else if (action === 'unban_user' && userId) {
      db.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(room.host_id, userId);
    }
    const state = liveEngine.moderate(req.params.id, action, {
      userId,
      messageId,
      cooldownSec,
      slowModeSec,
      commentsEnabled,
      micMuted,
      camOff,
    });
    res.json({ ok: true, state });
  });

  router.get('/api/live/rooms/:id/poll', (req, res) => {
    const viewerId = String(req.query.userId || '');
    const poll = liveRoomPolls.get(req.params.id);
    res.json({ ok: true, poll: serializeLivePoll(poll, viewerId) });
  });

  router.post('/api/live/rooms/:id/poll', (req, res) => {
    const { hostId, question, options, close } = req.body as {
      hostId?: string;
      question?: string;
      options?: string[];
      close?: boolean;
    };
    const room = db.prepare('SELECT host_id FROM live_rooms WHERE id = ?').get(req.params.id) as { host_id: string } | undefined;
    if (!room) return res.status(404).json({ ok: false, error: 'غرفة البث غير موجودة.' });
    if (hostId && room.host_id !== hostId) {
      return res.status(403).json({ ok: false, error: 'صاحب البث فقط يمكنه إدارة الاستطلاعات.' });
    }

    if (close) {
      liveRoomPolls.delete(req.params.id);
      broadcast('live:poll', { roomId: req.params.id, poll: null });
      return res.json({ ok: true, poll: null });
    }

    const cleanQuestion = String(question || '').trim().slice(0, 120);
    const cleanOptions = (Array.isArray(options) ? options : [])
      .map(o => String(o || '').trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 4);

    if (!cleanQuestion || cleanOptions.length < 2) {
      return res.status(400).json({ ok: false, error: 'أدخل سؤال الاستطلاع وخيارين على الأقل.' });
    }

    const poll: LivePollInternal = {
      id: `lpoll_${uuid().slice(0, 8)}`,
      roomId: req.params.id,
      question: cleanQuestion,
      options: cleanOptions.map((text, idx) => ({ id: `opt_${idx + 1}`, text })),
      voters: {},
      isActive: true,
      createdAt: Date.now(),
    };
    liveRoomPolls.set(req.params.id, poll);
    const serialized = serializeLivePoll(poll, hostId);
    broadcast('live:poll', { roomId: req.params.id, poll: serializeLivePoll(poll) });
    res.json({ ok: true, poll: serialized });
  });

  router.post('/api/live/rooms/:id/poll-vote', (req, res) => {
    const { userId, optionId } = req.body as { userId?: string; optionId?: string };
    if (!userId || !optionId) return res.status(400).json({ ok: false, error: 'بيانات التصويت ناقصة.' });
    const poll = liveRoomPolls.get(req.params.id);
    if (!poll || !poll.isActive) return res.status(404).json({ ok: false, error: 'لا يوجد استطلاع نشط حاليًا.' });
    if (!poll.options.some(o => o.id === optionId)) {
      return res.status(400).json({ ok: false, error: 'خيار غير صالح.' });
    }
    poll.voters[userId] = optionId;
    const serializedForUser = serializeLivePoll(poll, userId);
    broadcast('live:poll', { roomId: req.params.id, poll: serializeLivePoll(poll) });
    res.json({ ok: true, poll: serializedForUser });
  });

  return router;
}
