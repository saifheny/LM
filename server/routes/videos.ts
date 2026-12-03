import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { db } from '../db.ts';
import { scheduleCloudDbSync } from '../cloudPersistence.ts';
import { isTrustedMediaUrl } from '../cloudStorage.ts';
import {
  buildMentionedPlatformAccountsContext,
  formatLmAudioTitle,
  identifySongSmart,
  isAskingAboutComments,
  isAskingAboutSong,
  isPureCourtesyClosing,
  preAnalyzeVideoMediaAndAudio,
} from '../aiAgentEngine.ts';
import { runLmAi } from '../aiGateway.ts';
import {
  claimOwnFreshSlot,
  getLastTopFeedItem,
  rankFeedItems,
  recordUserInteraction,
  rememberLastTopFeedItem,
} from '../recommendEngine.ts';
import { computeSensitiveReportThreshold, isContentSensitive } from '../moderation.ts';
import { detectExplicitMediaContent } from '../explicitMediaDetector.ts';
import { broadcast } from '../services/realtime.ts';
import { pickAiReactionForMessage } from '../services/chatHelpers.ts';
import {
  capHashtagsInText,
  capTagTokens,
  countUniqueHashtags,
  createNotification,
  getActiveStoryUserSet,
  getMutualFollowSet,
  getReportCountsMap,
  getUserOrNull,
  transcribeAudioFile,
} from '../services/common.ts';

export function createVideosRouter(): Router {
  const router = Router();

  // ============================================================
  // SHORT VIDEOS (TikTok Full-Screen Feed + Voice/Nested Replies)
  // ============================================================
  router.get('/api/videos', (req, res) => {
    const viewerId = String(req.query.userId || '');
    const rows = db.prepare(`
      SELECT v.*, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified, u.is_ai_account
      FROM short_videos v JOIN users u ON v.user_id = u.id
      ORDER BY v.rowid DESC
    `).all() as Array<Record<string, unknown>>;

    const likes = new Set((viewerId ? db.prepare('SELECT video_id FROM video_likes WHERE user_id = ?').all(viewerId) as Array<{ video_id: string }> : []).map(r => r.video_id));
    const saves = new Set((viewerId ? db.prepare('SELECT video_id FROM video_saves WHERE user_id = ?').all(viewerId) as Array<{ video_id: string }> : []).map(r => r.video_id));
    const following = new Set((viewerId ? db.prepare('SELECT following_id FROM user_follows WHERE follower_id = ?').all(viewerId) as Array<{ following_id: string }> : []).map(r => r.following_id));
    const mutualFriends = getMutualFollowSet(viewerId);
    const storyUsers = getActiveStoryUserSet();
    const videoReports = getReportCountsMap('video');

    const rawVideos = rows.map((r, idx) => {
      const rCnt = videoReports.get(String(r.id)) || 0;
      const vidEng = Math.floor(
        Number(r.likes_count || 0) +
          Number(r.comments_count || 0) * 0.5 +
          Number(r.saves_count || 0) * 0.5 +
          Number(r.shares_count || 0) * 0.5
      );
      const isSensitive = rCnt >= computeSensitiveReportThreshold(vidEng) || Number(r.auto_sensitive || 0) === 1;
      return {
        id: String(r.id),
        userId: String(r.user_id),
        displayName: r.display_name,
        username: r.username,
        avatarColor: r.avatar_color,
        avatarInitials: r.avatar_initials,
        avatarUrl: r.avatar_url,
        verified: Boolean(r.verified),
        isAiAccount: Boolean(r.is_ai_account),
        hasActiveStory: storyUsers.has(String(r.user_id)),
        isFollowingAuthor: following.has(String(r.user_id)),
        isFriendAuthor: mutualFriends.has(String(r.user_id)),
        title: String(r.title || ''),
        description: String(r.description || ''),
        tags: String(r.tags || ''),
        audioTitle: r.audio_title || 'الصوت الأصلي',
        audioUrl: r.audio_url ? String(r.audio_url) : null,
        audioTranscript: r.audio_transcript ? String(r.audio_transcript) : null,
        videoSummary: r.video_summary ? String(r.video_summary) : null,
        videoUrl: r.video_url,
        posterUrl: r.poster_url,
        scenePreset: r.scene_preset,
        orientation: String(r.orientation || 'portrait') === 'landscape' ? 'landscape' : 'portrait',
        durationSec: Number(r.duration_sec),
        likesCount: Number(r.likes_count),
        commentsCount: Number(r.comments_count),
        savesCount: Number(r.saves_count),
        sharesCount: Number(r.shares_count || 0),
        viewsCount: Number(r.views_count),
        likedByMe: likes.has(String(r.id)),
        savedByMe: saves.has(String(r.id)),
        reportsCount: rCnt,
        isSensitive,
        createdAt: r.created_at,
        // ranking metadata
        authorId: String(r.user_id),
        text: `${String(r.title || '')} ${String(r.description || '')} ${String(r.tags || '')}`,
        likes: Number(r.likes_count || 0),
        comments: Number(r.comments_count || 0),
        saves: Number(r.saves_count || 0),
        shares: Number(r.shares_count || 0),
        views: Number(r.views_count || 0),
        recencyIndex: idx,
        isOwnFresh: claimOwnFreshSlot(viewerId, String(r.id), r.created_at, String(r.user_id)),
      };
    });

    const viewerKey = viewerId || String(req.ip || 'anon');
    const ranked = rankFeedItems(rawVideos, viewerId, {
      avoidTopId: getLastTopFeedItem('videos', viewerKey),
    });
    rememberLastTopFeedItem('videos', viewerKey, ranked[0]?.id);
    const videos = ranked.map(
      ({ authorId: _a, text: _t, likes: _l, comments: _c, saves: _sv, shares: _sh, views: _v, recencyIndex: _ri, isOwnFresh: _iof, ...pub }) =>
        pub
    );
    res.json({ ok: true, videos });
  });

  router.post('/api/videos', async (req, res, next) => {
    try {
    const { userId, title, description, tags, videoUrl, posterUrl, orientation, audioUrl, audioTitle } = req.body as {
      userId: string;
      title?: string;
      description?: string;
      tags?: string;
      videoUrl?: string;
      posterUrl?: string | null;
      orientation?: 'portrait' | 'landscape';
      audioUrl?: string | null;
      audioTitle?: string | null;
    };
    if (countUniqueHashtags(`${title || ''} ${description || ''} ${tags || ''}`) > 5) {
      return res.status(400).json({ ok: false, error: 'الحد الأقصى المسموح به هو 5 هاشتاجات فقط.' });
    }
    const cleanTitle = capHashtagsInText(title || '', 5).slice(0, 120);
    const cleanDesc = capHashtagsInText(description || '', 5).slice(0, 220);
    const orient = orientation === 'landscape' ? 'landscape' : 'portrait';
    if (!userId || (!cleanTitle && !videoUrl)) {
      return res.status(400).json({ ok: false, error: 'أضف فيديو أو عنوانًا للنشر.' });
    }
    const id = `v_${uuid().slice(0, 8)}`;
    const finalTags = capTagTokens(`${cleanTitle} ${tags || ''}`, '#LM', 5);
    const finalAudioUrl = audioUrl && String(audioUrl).trim() ? String(audioUrl).trim() : null;
    const finalAudioTitle = formatLmAudioTitle(audioTitle, 'video', finalAudioUrl || id);
    const resolvedVideoUrl = videoUrl || '/uploads/seed/reel1.mp4';
    const explicitVerdict = await detectExplicitMediaContent(resolvedVideoUrl, {
      posterUrl: posterUrl || null,
    });
    db.prepare(`
      INSERT INTO short_videos (id, user_id, title, description, tags, audio_title, audio_url, video_url, poster_url, orientation, auto_sensitive, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, cleanTitle, cleanDesc, finalTags, finalAudioTitle, finalAudioUrl, resolvedVideoUrl, posterUrl || null, orient, explicitVerdict.isExplicit ? 1 : 0, new Date().toISOString());
    void preAnalyzeVideoMediaAndAudio(id);
    res.json({ ok: true, id, posterUrl: posterUrl || null, orientation: orient, audioUrl: finalAudioUrl, audioTitle: finalAudioTitle });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/videos/:id/view', (req, res) => {
    const { userId } = req.body as { userId?: string };
    const row = db.prepare('SELECT id, user_id, title, description, tags, views_count FROM short_videos WHERE id = ?').get(req.params.id) as
      | { id: string; user_id: string; title: string; description: string; tags: string; views_count: number }
      | undefined;
    if (!row) return res.status(404).json({ ok: false });
    db.prepare('UPDATE short_videos SET views_count = views_count + 1 WHERE id = ?').run(req.params.id);
    if (userId) {
      recordUserInteraction({
        userId,
        targetType: 'video',
        targetId: req.params.id,
        authorId: row.user_id,
        action: 'watch',
        text: `${row.title} ${row.description} ${row.tags}`,
        weight: 1.5,
      });
    }
    res.json({ ok: true, viewsCount: Number(row.views_count || 0) + 1 });
  });

  router.patch('/api/videos/:id', (req, res) => {
    const { userId, title, description, tags, orientation } = req.body as {
      userId?: string;
      title?: string;
      description?: string;
      tags?: string;
      orientation?: 'portrait' | 'landscape';
    };
    const row = db.prepare('SELECT user_id, title, description, tags, orientation FROM short_videos WHERE id = ?').get(req.params.id) as
      | { user_id: string; title: string; description: string; tags: string; orientation?: string }
      | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'الفيديو غير موجود.' });
    if (userId && row.user_id !== userId) {
      return res.status(403).json({ ok: false, error: 'يمكنك تعديل فيديوهاتك فقط.' });
    }
    if (countUniqueHashtags(`${title ?? row.title} ${description ?? row.description} ${tags ?? row.tags}`) > 5) {
      return res.status(400).json({ ok: false, error: 'الحد الأقصى المسموح به هو 5 هاشتاجات فقط.' });
    }
    const nextTitle = capHashtagsInText((title ?? row.title).trim() || row.title, 5).slice(0, 120);
    const nextDesc = capHashtagsInText((description ?? row.description).trim(), 5).slice(0, 220);
    const nextTags = capTagTokens(`${nextTitle} ${(tags ?? row.tags).trim()}`, '#LM', 5);
    const nextOrient = orientation === 'landscape' ? 'landscape' : orientation === 'portrait' ? 'portrait' : (row.orientation === 'landscape' ? 'landscape' : 'portrait');
    db.prepare('UPDATE short_videos SET title = ?, description = ?, tags = ?, orientation = ? WHERE id = ?').run(
      nextTitle,
      nextDesc,
      nextTags,
      nextOrient,
      req.params.id
    );
    res.json({
      ok: true,
      title: nextTitle,
      description: nextDesc,
      tags: nextTags,
      orientation: nextOrient,
      video: { id: req.params.id, title: nextTitle, description: nextDesc, tags: nextTags, orientation: nextOrient },
    });
  });

  router.delete('/api/videos/:id', (req, res) => {
    const userId = String(req.query.userId || '');
    const row = db.prepare('SELECT user_id FROM short_videos WHERE id = ?').get(req.params.id) as { user_id: string } | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'الفيديو غير موجود.' });
    if (userId && row.user_id !== userId) {
      return res.status(403).json({ ok: false, error: 'يمكنك حذف فيديوهاتك فقط.' });
    }
    db.prepare('DELETE FROM video_comments WHERE video_id = ?').run(req.params.id);
    db.prepare('DELETE FROM video_likes WHERE video_id = ?').run(req.params.id);
    db.prepare('DELETE FROM video_saves WHERE video_id = ?').run(req.params.id);
    db.prepare('DELETE FROM short_videos WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  router.post('/api/videos/:id/like', (req, res) => {
    const { userId, forceLike } = req.body as { userId: string; forceLike?: boolean };
    if (!userId) return res.status(400).json({ ok: false, error: 'userId مطلوب.' });
    const exists = db.prepare('SELECT 1 FROM video_likes WHERE video_id = ? AND user_id = ?').get(req.params.id, userId);
    const vMeta = db.prepare('SELECT user_id, title, description, tags, likes_count FROM short_videos WHERE id = ?').get(req.params.id) as
      | { user_id: string; title: string; description: string; tags: string; likes_count: number }
      | undefined;
    if (!vMeta) return res.status(404).json({ ok: false, error: 'الفيديو غير موجود.' });

    if (exists && !forceLike) {
      const del = db.prepare('DELETE FROM video_likes WHERE video_id = ? AND user_id = ?').run(req.params.id, userId);
      if (del.changes > 0) {
        db.prepare('UPDATE short_videos SET likes_count = MAX(0, likes_count - 1) WHERE id = ?').run(req.params.id);
      }
      const fresh = db.prepare('SELECT likes_count FROM short_videos WHERE id = ?').get(req.params.id) as { likes_count: number };
      return res.json({ ok: true, liked: false, likesCount: Number(fresh?.likes_count || 0) });
    }

    if (!exists) {
      const ins = db.prepare('INSERT OR IGNORE INTO video_likes (video_id, user_id) VALUES (?, ?)').run(req.params.id, userId);
      if (ins.changes > 0) {
        db.prepare('UPDATE short_videos SET likes_count = likes_count + 1 WHERE id = ?').run(req.params.id);
        recordUserInteraction({
          userId,
          targetType: 'video',
          targetId: req.params.id,
          authorId: vMeta.user_id,
          action: 'like',
          text: `${vMeta.title} ${vMeta.description} ${vMeta.tags}`,
        });
      }
      const fresh = db.prepare('SELECT likes_count FROM short_videos WHERE id = ?').get(req.params.id) as { likes_count: number };
      return res.json({ ok: true, liked: true, likesCount: Number(fresh?.likes_count || 0) });
    }

    // Already liked & forceLike=true (e.g. repeated double-tap): strictly 1 like per user account!
    return res.json({ ok: true, liked: true, likesCount: Number(vMeta.likes_count || 0) });
  });

  router.post('/api/shares/track', (req, res) => {
    const { targetType, targetId, userId, channel } = req.body as {
      targetType: 'post' | 'video' | 'live' | 'profile';
      targetId: string;
      userId: string;
      channel?: string;
    };
    if (!targetType || !targetId || !userId) {
      return res.status(400).json({ ok: false, error: 'بيانات المشاركة غير مكتملة.' });
    }
    const cleanType = ['post', 'video', 'live', 'profile'].includes(targetType) ? targetType : 'post';
    const cleanChannel = String(channel || 'link').slice(0, 32);

    // Strictly 1 counted share per user account per target item (copying/sharing repeatedly does NOT inflate count!)
    const ins = db
      .prepare('INSERT OR IGNORE INTO content_shares (target_type, target_id, user_id, channel) VALUES (?, ?, ?, ?)')
      .run(cleanType, targetId, userId, cleanChannel);
    const counted = ins.changes > 0;

    let sharesCount = 0;
    if (cleanType === 'video') {
      if (counted) {
        db.prepare('UPDATE short_videos SET shares_count = shares_count + 1 WHERE id = ?').run(targetId);
        const vMeta = db.prepare('SELECT user_id, title, description, tags FROM short_videos WHERE id = ?').get(targetId) as
          | { user_id: string; title: string; description: string; tags: string }
          | undefined;
        if (vMeta) {
          recordUserInteraction({
            userId,
            targetType: 'video',
            targetId,
            authorId: vMeta.user_id,
            action: 'share',
            text: `${vMeta.title} ${vMeta.description} ${vMeta.tags}`,
          });
        }
      }
      const row = db.prepare('SELECT shares_count FROM short_videos WHERE id = ?').get(targetId) as { shares_count: number } | undefined;
      sharesCount = Number(row?.shares_count || 0);
    } else if (cleanType === 'post') {
      if (counted) {
        db.prepare('UPDATE posts SET shares_count = shares_count + 1 WHERE id = ?').run(targetId);
        const pMeta = db.prepare('SELECT user_id, content FROM posts WHERE id = ?').get(targetId) as
          | { user_id: string; content: string }
          | undefined;
        if (pMeta) {
          recordUserInteraction({
            userId,
            targetType: 'post',
            targetId,
            authorId: pMeta.user_id,
            action: 'share',
            text: pMeta.content,
          });
        }
      }
      const row = db.prepare('SELECT shares_count FROM posts WHERE id = ?').get(targetId) as { shares_count: number } | undefined;
      sharesCount = Number(row?.shares_count || 0);
    }

    return res.json({ ok: true, counted, sharesCount });
  });

  router.post('/api/videos/:id/save', (req, res) => {
    const { userId } = req.body as { userId: string };
    const exists = db.prepare('SELECT 1 FROM video_saves WHERE video_id = ? AND user_id = ?').get(req.params.id, userId);
    const vMeta = db.prepare('SELECT user_id, title, description, tags FROM short_videos WHERE id = ?').get(req.params.id) as
      | { user_id: string; title: string; description: string; tags: string }
      | undefined;
    if (exists) {
      db.prepare('DELETE FROM video_saves WHERE video_id = ? AND user_id = ?').run(req.params.id, userId);
      db.prepare('UPDATE short_videos SET saves_count = MAX(0, saves_count - 1) WHERE id = ?').run(req.params.id);
      res.json({ ok: true, saved: false });
    } else {
      db.prepare('INSERT INTO video_saves (video_id, user_id) VALUES (?, ?)').run(req.params.id, userId);
      db.prepare('UPDATE short_videos SET saves_count = saves_count + 1 WHERE id = ?').run(req.params.id);
      if (vMeta) {
        recordUserInteraction({
          userId,
          targetType: 'video',
          targetId: req.params.id,
          authorId: vMeta.user_id,
          action: 'save',
          text: `${vMeta.title} ${vMeta.description} ${vMeta.tags}`,
        });
      }
      res.json({ ok: true, saved: true });
    }
  });

  router.get('/api/videos/:id/comments', (req, res) => {
    const viewerId = String(req.query.userId || '');
    const vidRow = db.prepare('SELECT user_id FROM short_videos WHERE id = ?').get(req.params.id) as { user_id?: string } | undefined;
    const vidAuthorId = vidRow?.user_id || '';
    const rows = db.prepare(`
      SELECT c.*, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified, u.is_ai_account
      FROM video_comments c LEFT JOIN users u ON c.user_id = u.id
      WHERE c.video_id = ? ORDER BY COALESCE(c.is_pinned, 0) DESC, c.rowid ASC
    `).all(req.params.id) as Array<Record<string, unknown>>;

    const vcReports = getReportCountsMap('video_comment');
    const comments = rows.map(r => {
      const isPlatformAi = r.user_id === 'lm_ai';
      const isAi = isPlatformAi;
      let likedBy: string[] = [];
      try { likedBy = JSON.parse(String(r.liked_by_json || '[]')); } catch { likedBy = []; }
      const rCnt = vcReports.get(String(r.id)) || 0;
      return {
        id: r.id,
        videoId: r.video_id,
        userId: r.user_id,
        parentId: r.parent_id ? String(r.parent_id) : null,
        displayName: isPlatformAi ? 'AI' : (r.display_name || 'عضو سابق'),
        username: isPlatformAi ? 'ai' : (r.username || 'user'),
        avatarColor: '#27272A',
        avatarInitials: isPlatformAi ? 'AI' : (r.avatar_initials || 'LM'),
        avatarUrl: isPlatformAi ? null : (r.avatar_url ? String(r.avatar_url) : null),
        verified: isPlatformAi ? false : Boolean(r.verified),
        isAi,
        aiSummoned: Boolean(r.ai_summoned),
        content: r.content || '',
        audioUrl: r.audio_url ? String(r.audio_url) : null,
        audioDurationSec: Number(r.audio_duration_sec || 6),
        transcript: r.transcript ? String(r.transcript) : null,
        imageUrl: r.image_url ? String(r.image_url) : null,
        stickerUrl: r.sticker_url ? String(r.sticker_url) : null,
        stickerAudioUrl: r.sticker_audio_url ? String(r.sticker_audio_url) : null,
        isPinned: Boolean(r.is_pinned),
        isAuthorLiked: Boolean(vidAuthorId && likedBy.includes(vidAuthorId)),
        likesCount: Number(r.likes_count || 0),
        likedByMe: viewerId ? likedBy.includes(viewerId) : false,
        isEdited: Boolean(r.is_edited),
        reportsCount: rCnt,
        isSensitive: rCnt >= computeSensitiveReportThreshold(Number(r.likes_count || 0)),
        aiReaction: r.ai_reaction ? String(r.ai_reaction) : null,
        createdAt: r.created_at || new Date().toISOString(),
      };
    });
    res.json({ ok: true, comments });
  });

  router.post('/api/videos/:videoId/comments/:commentId/pin', (req, res) => {
    const { userId } = req.body as { userId?: string };
    const vid = db.prepare('SELECT user_id FROM short_videos WHERE id = ?').get(req.params.videoId) as { user_id?: string } | undefined;
    if (!vid) return res.status(404).json({ ok: false, error: 'الفيديو غير موجود.' });
    if (userId && vid.user_id !== userId) {
      return res.status(403).json({ ok: false, error: 'فقط صاحب الفيديو يمكنه تثبيت التعليقات.' });
    }
    const target = db.prepare('SELECT id, COALESCE(is_pinned, 0) as is_pinned FROM video_comments WHERE id = ? AND video_id = ?').get(req.params.commentId, req.params.videoId) as { id: string; is_pinned: number } | undefined;
    if (!target) return res.status(404).json({ ok: false, error: 'التعليق غير موجود.' });
    const nextPinned = target.is_pinned ? 0 : 1;
    db.prepare('UPDATE video_comments SET is_pinned = 0 WHERE video_id = ?').run(req.params.videoId);
    if (nextPinned) {
      db.prepare('UPDATE video_comments SET is_pinned = 1 WHERE id = ?').run(req.params.commentId);
    }
    res.json({ ok: true, pinned: Boolean(nextPinned) });
  });

  router.post('/api/videos/:id/comments', async (req, res, next) => {
    try {
    const { userId, content, parentId, audioUrl, audioDurationSec, transcript, imageUrl, stickerUrl, stickerAudioUrl, invokeAi } = req.body as {
      userId: string;
      content?: string;
      parentId?: string | null;
      audioUrl?: string | null;
      audioDurationSec?: number;
      transcript?: string | null;
      imageUrl?: string | null;
      stickerUrl?: string | null;
      stickerAudioUrl?: string | null;
      invokeAi?: boolean;
    };
    const cleanImageUrl = imageUrl && isTrustedMediaUrl(imageUrl) ? imageUrl : null;
    const cleanStickerUrl = stickerUrl && isTrustedMediaUrl(stickerUrl) ? stickerUrl : null;
    const cleanStickerAudioUrl = stickerAudioUrl && isTrustedMediaUrl(stickerAudioUrl) ? stickerAudioUrl : null;
    if (!content?.trim() && !audioUrl && !cleanImageUrl && !cleanStickerUrl) return res.status(400).json({ ok: false, error: 'أضف تعليقًا.' });
    if (content && countUniqueHashtags(content) > 5) {
      return res.status(400).json({ ok: false, error: 'الحد الأقصى المسموح به هو 5 هاشتاجات فقط.' });
    }

    const id = `vc_${uuid().slice(0, 8)}`;
    let cleanTranscript = transcript && transcript.trim() ? transcript.trim() : null;

    let parentRow: { id: string; user_id: string; parent_id?: string | null; content?: string; transcript?: string | null; display_name?: string } | undefined;
    if (parentId) {
      parentRow = db.prepare(`
        SELECT c.id, c.user_id, c.parent_id, c.content, c.transcript, u.display_name
        FROM video_comments c LEFT JOIN users u ON c.user_id = u.id
        WHERE c.id = ?
      `).get(parentId) as typeof parentRow;
    }

    const shouldCallAi =
      Boolean(invokeAi) ||
      Boolean(content && /@(lm\s*ai|ai|lm)\b/i.test(content)) ||
      parentRow?.user_id === 'lm_ai';

    if (shouldCallAi && audioUrl && !cleanTranscript) {
      const tr = await transcribeAudioFile(audioUrl);
      if (tr?.transcript) cleanTranscript = tr.transcript;
    } else if (audioUrl && !cleanTranscript) {
      void transcribeAudioFile(audioUrl).then(tr => {
        if (tr?.transcript) {
          try { db.prepare('UPDATE video_comments SET transcript = ? WHERE id = ?').run(tr.transcript, id); } catch { /* ignore */ }
        }
      });
    }

    const effectiveParentId = parentRow?.parent_id ? parentRow.parent_id : parentId || null;
    const commentNowIso = new Date().toISOString();
    const commentAiRx = shouldCallAi
      ? pickAiReactionForMessage((content || '').trim() || cleanTranscript || '', true, audioUrl ? 'audio' : 'text')
      : null;

    db.prepare(`
      INSERT INTO video_comments (id, video_id, user_id, parent_id, content, audio_url, audio_duration_sec, transcript, image_url, sticker_url, sticker_audio_url, ai_summoned, ai_reaction, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.params.id,
      userId,
      effectiveParentId,
      (content || '').trim(),
      audioUrl || null,
      Number(audioDurationSec || 5),
      cleanTranscript,
      cleanImageUrl,
      cleanStickerUrl,
      cleanStickerAudioUrl,
      shouldCallAi ? 1 : 0,
      commentAiRx,
      commentNowIso
    );
    db.prepare('UPDATE short_videos SET comments_count = comments_count + 1 WHERE id = ?').run(req.params.id);

    let aiReply = null;
    if (shouldCallAi) {
      const rawQ = (content || '').trim() || cleanTranscript || '';
      const cleanQ = rawQ.replace(/@(lm\s*ai|ai|lm)/gi, '').trim() || 'اشرح محتوى هذا الفيديو باختصار';

      const isClosingFollowup = parentRow?.user_id === 'lm_ai' && isPureCourtesyClosing(cleanQ);
      const mentionedAccountsCtx = buildMentionedPlatformAccountsContext(cleanQ);

      const ctxParts: string[] = [];
      if (isClosingFollowup) {
        ctxParts.push(
          '[متابعة محادثة طبيعية]: المستخدم يشكرك أو يختتم الكلام — ردّ عليه بلطف واختصار في جملة واحدة فقط (مثل: "العفو! تحت أمرك في أي وقت.") ولا تكرر شرح الفيديو أو الأغنية أو أي تفاصيل سابقة مطلقًا.'
        );
        if (parentRow?.content) {
          ctxParts.push(`ردك السابق باختصار: ${String(parentRow.content).slice(0, 140)}`);
        }
      } else if (mentionedAccountsCtx) {
        ctxParts.push(
          '[تركيز السؤال]: المستخدم يسأل عن حساب أو شخص معين على منصة LM — استخدم بيانات الحساب والمنشورات أدناه للإجابة مباشرة عنه، ولا تخلطه بالفيديو الحالي ما لم يسأل عنه.'
        );
        ctxParts.push(mentionedAccountsCtx);
      } else {
        try {
          await preAnalyzeVideoMediaAndAudio(req.params.id);
        } catch {
          // ignore pre-analysis transient error
        }
        const vidRow = db.prepare(`
          SELECT v.id, v.title, v.description, v.tags, v.audio_url, v.video_url, v.audio_title, v.audio_transcript, v.video_summary, v.duration_sec,
                 v.likes_count, v.comments_count, v.views_count,
                 u.display_name AS creator_name, u.username AS creator_username
          FROM short_videos v
          LEFT JOIN users u ON v.user_id = u.id
          WHERE v.id = ?
        `).get(req.params.id) as
          | {
              id?: string;
              title?: string;
              description?: string;
              tags?: string;
              audio_url?: string | null;
              video_url?: string | null;
              audio_title?: string;
              audio_transcript?: string | null;
              video_summary?: string | null;
              duration_sec?: number;
              likes_count?: number;
              comments_count?: number;
              views_count?: number;
              creator_name?: string;
              creator_username?: string;
            }
          | undefined;

        const songUrlCandidate = vidRow?.audio_url || vidRow?.video_url;
        let detectedSong: { title: string; artist: string } | null = null;
        if (songUrlCandidate) {
          try {
            detectedSong = await identifySongSmart(songUrlCandidate);
          } catch {
            // ignore song id transient failure
          }
        }

        const recentVideoComments = db.prepare(`
          SELECT c.user_id, c.content, c.transcript, c.likes_count, u.display_name
          FROM video_comments c
          LEFT JOIN users u ON c.user_id = u.id
          WHERE c.video_id = ? AND c.id != ?
          ORDER BY c.rowid DESC
          LIMIT 20
        `).all(req.params.id, id) as Array<{
          user_id: string;
          content?: string;
          transcript?: string | null;
          likes_count?: number;
          display_name?: string;
        }>;

        if (isAskingAboutSong(cleanQ)) {
          ctxParts.push(
            '[طلب التعرف على الأغنية]: المستخدم يسأل عن الأغنية أو الصوت في هذا الفيديو — اذكر اسم الأغنية والفنان مباشرة إن وُجدا أدناه بدون شرح باقي الفيديو.'
          );
        } else if (isAskingAboutComments(cleanQ)) {
          ctxParts.push(
            '[تركيز السؤال]: المستخدم يسأل عن التعليقات والردود الموجودة على هذا الفيديو — أجب مباشرة من قائمة التعليقات أدناه.'
          );
        } else {
          ctxParts.push(
            'تنبيه نطاق حصري: أنت تجيب داخل قسم تعليقات هذا الفيديو المحدد فقط. اعتمد حصريًا على تفاصيل هذا الفيديو وتعليقاته أدناه ولا تخلطه بأي فيديو آخر.'
          );
        }

        if (vidRow) {
          const caption = (vidRow.title || '').trim();
          const extraDesc = (vidRow.description || '').trim();
          const fullCaption = extraDesc && extraDesc !== caption ? `${caption}\n${extraDesc}` : caption;
          if (vidRow.creator_name || vidRow.creator_username) {
            ctxParts.push(`صانع الفيديو: ${vidRow.creator_name || 'مستخدم'} (@${vidRow.creator_username || 'user'})`);
          }
          if (fullCaption) {
            ctxParts.push(`عنوان ووصف الفيديو: ${fullCaption}`);
          }
          if (vidRow.video_summary?.trim()) {
            ctxParts.push(`ملخص المشهد المرئي للفيديو: ${vidRow.video_summary.trim()}`);
          }
          if (vidRow.tags?.trim()) {
            ctxParts.push(`الوسوم: ${vidRow.tags.trim()}`);
          }
          if (detectedSong?.title) {
            ctxParts.push(`تم التعرف على الأغنية عبر بصمة الصوت: ${detectedSong.title}${detectedSong.artist ? ` - ${detectedSong.artist}` : ''}`);
          } else if (vidRow.audio_title?.trim()) {
            ctxParts.push(`الصوت المستخدم: ${vidRow.audio_title.trim()}`);
          }
          if (vidRow.audio_transcript?.trim()) {
            ctxParts.push(`النص المفرغ للصوت في الفيديو: ${vidRow.audio_transcript.trim()}`);
          }
          ctxParts.push(
            `إحصائيات هذا الفيديو: ${Number(vidRow.likes_count || 0)} إعجاب، ${Number(vidRow.comments_count || 0)} تعليق، ${Number(vidRow.views_count || 0)} مشاهدة.`
          );
        }

        if (recentVideoComments.length > 0) {
          const formattedComments = recentVideoComments
            .reverse()
            .map(c => {
              const who = c.user_id === 'lm_ai' ? 'LM AI' : (c.display_name || 'مستخدم');
              const body = (c.content || c.transcript || '').trim().slice(0, 220);
              return body ? `- ${who}: ${body}` : null;
            })
            .filter(Boolean)
            .join('\n');
          if (formattedComments) {
            ctxParts.push(`التعليقات الموجودة حاليًا على هذا الفيديو:\n${formattedComments}`);
          }
        } else {
          ctxParts.push('لا توجد تعليقات سابقة على هذا الفيديو حتى الآن.');
        }

        if (parentRow) {
          const pName = parentRow.user_id === 'lm_ai' ? 'LM AI (ردك السابق)' : (parentRow.display_name || 'مستخدم');
          const pBody = parentRow.content || parentRow.transcript || '';
          if (pBody) ctxParts.push(`التعليق المحدد الذي يرد عليه المستخدم الآن (${pName}): ${pBody}`);
        }
      }

      let aiOut: Awaited<ReturnType<typeof runLmAi>> = {
        ok: true,
        reply: 'اكتب سؤالك عن الفيديو وسأجيبك مباشرة.',
        providerUsed: 'LM',
        modelUsed: 'fallback',
        latencyMs: 0,
        securityAuditId: '',
      };
      try {
        const resAi = await runLmAi({
          userId,
          prompt: cleanQ,
          source: 'video_summary',
          explicitUserConsent: true,
          sharedContext: ctxParts.join('\n') || undefined,
        });
        if (resAi.reply && resAi.reply.trim()) {
          aiOut = resAi;
        }
      } catch {
        // Keep safe fallback aiOut so an AI provider outage never fails user comments
      }
      const aiId = `vc_${uuid().slice(0, 8)}`;
      const aiReplyParent = effectiveParentId || id;
      const aiNowIso = new Date().toISOString();
      db.prepare(`
        INSERT INTO video_comments (id, video_id, user_id, parent_id, content, ai_summoned, created_at)
        VALUES (?, ?, 'lm_ai', ?, ?, 0, ?)
      `).run(aiId, req.params.id, aiReplyParent, aiOut.reply.trim(), aiNowIso);
      db.prepare('UPDATE short_videos SET comments_count = comments_count + 1 WHERE id = ?').run(req.params.id);
      aiReply = {
        id: aiId,
        parentId: aiReplyParent,
        createdAt: aiNowIso,
        ...aiOut,
      };
    }

    const commenter = getUserOrNull(userId);
    const userComment = {
      id,
      videoId: req.params.id,
      userId,
      parentId: effectiveParentId,
      displayName: commenter?.displayName || 'مستخدم',
      username: commenter?.username || 'user',
      avatarColor: '#27272A',
      avatarInitials: commenter?.avatarInitials || 'LM',
      avatarUrl: commenter?.avatarUrl || null,
      verified: Boolean(commenter?.verified),
      isAi: false,
      aiSummoned: shouldCallAi,
      aiReaction: commentAiRx,
      content: (content || '').trim(),
      audioUrl: audioUrl || null,
      audioDurationSec: Number(audioDurationSec || 5),
      transcript: cleanTranscript,
      imageUrl: cleanImageUrl,
      stickerUrl: cleanStickerUrl,
      stickerAudioUrl: cleanStickerAudioUrl,
      isPinned: false,
      isAuthorLiked: false,
      likesCount: 0,
      likedByMe: false,
      isEdited: false,
      reportsCount: 0,
      isSensitive: false,
      createdAt: commentNowIso,
    };

    const aiComment = aiReply
      ? {
          id: aiReply.id,
          videoId: req.params.id,
          userId: 'lm_ai',
          parentId: aiReply.parentId,
          displayName: 'AI',
          username: 'ai',
          avatarColor: '#27272A',
          avatarInitials: 'AI',
          avatarUrl: null,
          verified: false,
          isAi: true,
          aiSummoned: false,
          aiReaction: null,
          content: aiReply.reply.trim(),
          audioUrl: null,
          audioDurationSec: 0,
          transcript: null,
          likesCount: 0,
          likedByMe: false,
          isEdited: false,
          reportsCount: 0,
          isSensitive: false,
          createdAt: aiReply.createdAt,
        }
      : null;

    res.json({ ok: true, id, parentId: effectiveParentId, aiReaction: commentAiRx, aiReply, userComment, aiComment });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/video-comments/:commentId/like', (req, res) => {
    const { userId } = req.body as { userId: string };
    const row = db.prepare('SELECT likes_count, liked_by_json FROM video_comments WHERE id = ?').get(req.params.commentId) as { likes_count: number; liked_by_json: string } | undefined;
    if (!row) return res.status(404).json({ ok: false });
    let likedBy: string[] = [];
    try { likedBy = JSON.parse(row.liked_by_json || '[]'); } catch { likedBy = []; }
    let count = Number(row.likes_count || 0);
    if (likedBy.includes(userId)) {
      likedBy = likedBy.filter(x => x !== userId);
      count = Math.max(0, count - 1);
    } else {
      likedBy.push(userId);
      count += 1;
    }
    db.prepare('UPDATE video_comments SET likes_count = ?, liked_by_json = ? WHERE id = ?').run(count, JSON.stringify(likedBy), req.params.commentId);
    res.json({ ok: true, likesCount: count, liked: likedBy.includes(userId) });
  });

  router.patch('/api/video-comments/:id', (req, res) => {
    const { userId, content } = req.body as { userId?: string; content?: string };
    const row = db.prepare('SELECT user_id FROM video_comments WHERE id = ?').get(req.params.id) as { user_id: string } | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'التعليق غير موجود.' });
    if (userId && row.user_id !== userId) return res.status(403).json({ ok: false, error: 'يمكنك تعديل تعليقاتك فقط.' });
    if (!content?.trim()) return res.status(400).json({ ok: false, error: 'نص التعليق مطلوب.' });
    if (countUniqueHashtags(content) > 5) {
      return res.status(400).json({ ok: false, error: 'الحد الأقصى المسموح به هو 5 هاشتاجات فقط.' });
    }
    db.prepare('UPDATE video_comments SET content = ?, is_edited = 1 WHERE id = ?').run(content.trim(), req.params.id);
    res.json({ ok: true, content: content.trim(), isEdited: true });
  });

  router.delete('/api/video-comments/:id', (req, res) => {
    const userId = String(req.query.userId || '');
    const row = db.prepare('SELECT video_id, user_id FROM video_comments WHERE id = ?').get(req.params.id) as
      | { video_id: string; user_id: string }
      | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'التعليق غير موجود.' });
    if (userId && row.user_id !== userId) return res.status(403).json({ ok: false, error: 'يمكنك حذف تعليقاتك فقط.' });
    db.prepare('DELETE FROM video_comments WHERE id = ? OR parent_id = ?').run(req.params.id, req.params.id);
    db.prepare('UPDATE short_videos SET comments_count = (SELECT COUNT(*) FROM video_comments WHERE video_id = short_videos.id) WHERE id = ?').run(row.video_id);
    res.json({ ok: true });
  });

  return router;
}
