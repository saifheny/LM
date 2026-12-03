import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { Router } from 'express';
import ffmpegPath from 'ffmpeg-static';
import { v4 as uuid } from 'uuid';
import { db, UPLOADS_DIR } from '../db.ts';
import { scheduleCloudDbSync } from '../cloudPersistence.ts';
import { isTrustedMediaUrl, storeVerifiedMedia } from '../cloudStorage.ts';

const execFileAsync = promisify(execFile);
import {
  buildMentionedPlatformAccountsContext,
  buildPostRecentCommentsContext,
  buildFullPostContextForAi,
  formatLmAudioTitle,
  isAskingAboutComments,
  isAskingAboutSong,
  isPureCourtesyClosing,
  preAnalyzePostMediaAndAudio,
  scheduleAiPersonaResponse,
} from '../aiAgentEngine.ts';
import { runLmAi } from '../aiGateway.ts';
import {
  buildUserInterestProfile,
  claimOwnFreshSlot,
  getLastTopFeedItem,
  rankFeedItems,
  recordUserInteraction,
  rememberLastTopFeedItem,
} from '../recommendEngine.ts';
import { analyzeSemantics } from '../semanticNlp.ts';
import { computePostPositiveEngagement, computeSensitiveReportThreshold, isContentSensitive } from '../moderation.ts';
import { detectExplicitMediaContent } from '../explicitMediaDetector.ts';
import { broadcast } from '../services/realtime.ts';
import { emitConversationEvent, pickAiReactionForMessage } from '../services/chatHelpers.ts';
import {
  capHashtagsInText,
  countUniqueHashtags,
  createNotification,
  getActiveStoryUserSet,
  getMutualFollowSet,
  getReportCountsMap,
  getUserOrNull,
  loadFeedPreviewCommentsMap,
  loadQuotedPostMap,
  pruneExpiredStories,
  transcribeAudioFile,
} from '../services/common.ts';

export function createSocialRouter(): Router {
  const router = Router();

  // ============================================================
  // COMMUNITY FEED (Instagram Clean Flow + Voice & @LM AI Comments)
  // ============================================================
  router.get('/api/stories', (req, res) => {
    pruneExpiredStories();
    const viewerId = String(req.query.userId || '');
    const rows = (
      viewerId
        ? db.prepare(`
            SELECT s.*, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url
            FROM stories s JOIN users u ON s.user_id = u.id
            WHERE datetime(s.created_at) >= datetime('now', '-24 hours')
              AND (
                s.user_id = ?
                OR s.user_id IN (SELECT following_id FROM user_follows WHERE follower_id = ?)
              )
            ORDER BY CASE WHEN s.user_id = ? THEN 0 ELSE 1 END, s.user_id, s.rowid ASC
          `).all(viewerId, viewerId, viewerId)
        : db.prepare(`
            SELECT s.*, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url
            FROM stories s JOIN users u ON s.user_id = u.id
            WHERE datetime(s.created_at) >= datetime('now', '-24 hours')
            ORDER BY s.user_id, s.rowid ASC
          `).all()
    ) as Array<Record<string, unknown>>;

    const myActiveStory = viewerId ? rows.some(r => String(r.user_id) === viewerId) : false;

    const allStoryRx = db.prepare('SELECT story_id, user_id, reaction, COALESCE(count, 1) as cnt FROM story_reactions').all() as Array<{
      story_id: string;
      user_id: string;
      reaction: string;
      cnt: number;
    }>;
    const rxByStory = new Map<string, Record<string, number>>();
    const myStoryRx = new Map<string, string>();
    for (const rx of allStoryRx) {
      const bucket = rxByStory.get(rx.story_id) || {};
      bucket[rx.reaction] = (bucket[rx.reaction] || 0) + Number(rx.cnt || 1);
      rxByStory.set(rx.story_id, bucket);
      if (viewerId && rx.user_id === viewerId) myStoryRx.set(rx.story_id, rx.reaction);
    }

    const storyViewCounts = new Map<string, number>();
    const svRows = db.prepare('SELECT story_id, COUNT(*) as cnt FROM story_views GROUP BY story_id').all() as Array<{
      story_id: string;
      cnt: number;
    }>;
    for (const sv of svRows) {
      storyViewCounts.set(String(sv.story_id), Number(sv.cnt || 0));
    }

    res.json({
      ok: true,
      myActiveStory,
      stories: rows.map(r => ({
        id: r.id,
        userId: r.user_id,
        displayName: r.display_name,
        username: r.username,
        avatarColor: r.avatar_color,
        avatarInitials: r.avatar_initials,
        avatarUrl: r.avatar_url,
        mediaUrl: r.media_url,
        caption: r.caption,
        reactions: rxByStory.get(String(r.id)) || {},
        myReaction: myStoryRx.get(String(r.id)) || null,
        viewsCount: storyViewCounts.get(String(r.id)) || 0,
        createdAt: r.created_at,
      })),
    });
  });

  router.post('/api/stories/:id/view', (req, res) => {
    const storyId = req.params.id;
    const { viewerId } = req.body as { viewerId?: string };
    if (!viewerId) return res.status(400).json({ ok: false });
    const story = db
      .prepare("SELECT user_id FROM stories WHERE id = ? AND datetime(created_at) >= datetime('now', '-24 hours')")
      .get(storyId) as { user_id: string } | undefined;
    if (!story) return res.status(404).json({ ok: false });
    if (story.user_id !== viewerId) {
      db.prepare('INSERT OR IGNORE INTO story_views (story_id, viewer_id) VALUES (?, ?)').run(storyId, viewerId);
    }
    const cntRow = db.prepare('SELECT COUNT(*) as c FROM story_views WHERE story_id = ?').get(storyId) as { c: number };
    res.json({ ok: true, viewsCount: Number(cntRow?.c || 0) });
  });

  router.get('/api/stories/:id/viewers', (req, res) => {
    const storyId = req.params.id;
    const rows = db.prepare(`
      SELECT u.id, u.username, u.display_name, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified, sv.viewed_at,
             sr.reaction
      FROM story_views sv
      JOIN users u ON sv.viewer_id = u.id
      LEFT JOIN story_reactions sr ON sr.story_id = sv.story_id AND sr.user_id = sv.viewer_id
      WHERE sv.story_id = ?
      ORDER BY sv.viewed_at DESC
      LIMIT 80
    `).all(storyId) as Array<Record<string, unknown>>;
    res.json({
      ok: true,
      viewers: rows.map(r => ({
        id: String(r.id),
        username: String(r.username || ''),
        displayName: String(r.display_name || 'مستخدم'),
        avatarColor: String(r.avatar_color || '#27272A'),
        avatarInitials: String(r.avatar_initials || 'LM'),
        avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
        verified: Boolean(r.verified),
        reaction: r.reaction ? String(r.reaction) : null,
        viewedAt: String(r.viewed_at || ''),
      })),
    });
  });

  router.post('/api/stories/:id/react', (req, res) => {
    const storyId = req.params.id;
    const { userId, reaction, multiTap } = req.body as { userId?: string; reaction?: string; multiTap?: boolean };
    if (!userId || !reaction) return res.status(400).json({ ok: false, error: 'بيانات التفاعل غير مكتملة.' });
    const story = db
      .prepare("SELECT id, user_id, caption FROM stories WHERE id = ? AND datetime(created_at) >= datetime('now', '-24 hours')")
      .get(storyId) as
      | { id: string; user_id: string; caption?: string }
      | undefined;
    if (!story) return res.status(404).json({ ok: false, error: 'القصة غير موجودة.' });

    const existing = db.prepare('SELECT id, reaction, COALESCE(count, 1) as cnt FROM story_reactions WHERE story_id = ? AND user_id = ?').get(storyId, userId) as
      | { id: string; reaction: string; cnt: number }
      | undefined;

    let myReaction: string | null = reaction;
    if (existing && (multiTap || reaction === 'love')) {
      const nextCnt = Math.min(999, (existing.reaction === reaction ? Number(existing.cnt || 1) : 0) + 1);
      db.prepare('UPDATE story_reactions SET reaction = ?, count = ? WHERE id = ?').run(reaction, nextCnt, existing.id);
    } else if (existing && existing.reaction === reaction) {
      db.prepare('DELETE FROM story_reactions WHERE id = ?').run(existing.id);
      myReaction = null;
    } else if (existing) {
      db.prepare('UPDATE story_reactions SET reaction = ?, count = 1 WHERE id = ?').run(reaction, existing.id);
    } else {
      db.prepare('INSERT INTO story_reactions (id, story_id, user_id, reaction, count) VALUES (?, ?, ?, ?, 1)').run(
        `srx_${uuid().slice(0, 8)}`,
        storyId,
        userId,
        reaction
      );
    }

    const rxRows = db.prepare('SELECT reaction, COALESCE(count, 1) as cnt FROM story_reactions WHERE story_id = ?').all(storyId) as Array<{ reaction: string; cnt: number }>;
    const reactions: Record<string, number> = {};
    for (const r of rxRows) reactions[r.reaction] = (reactions[r.reaction] || 0) + Number(r.cnt || 1);

    if (myReaction) {
      createNotification({
        userId: story.user_id,
        actorId: userId,
        type: 'react',
        text: 'تفاعل مع قصتك الآن',
        refTab: 'social',
        refId: storyId,
      });
      recordUserInteraction({
        userId,
        targetType: 'story',
        targetId: storyId,
        authorId: story.user_id,
        text: story.caption || '',
        action: 'react',
        weight: 3,
      });
    }

    broadcast('story:new', { id: storyId, reaction: myReaction });
    res.json({ ok: true, reactions, myReaction });
  });

  router.post('/api/stories/:id/reply', (req, res) => {
    const storyId = req.params.id;
    const { userId, text } = req.body as { userId?: string; text?: string };
    const cleanText = (text || '').trim();
    if (!userId || !cleanText) return res.status(400).json({ ok: false, error: 'اكتب رسالتك للرد على القصة.' });

    const story = db
      .prepare("SELECT id, user_id, media_url, caption FROM stories WHERE id = ? AND datetime(created_at) >= datetime('now', '-24 hours')")
      .get(storyId) as
      | { id: string; user_id: string; media_url: string; caption?: string }
      | undefined;
    if (!story) return res.status(404).json({ ok: false, error: 'القصة غير موجودة.' });
    if (story.user_id === userId) {
      return res.status(400).json({ ok: false, error: 'لا يمكنك مراسلة نفسك من قصتك.' });
    }
    const author = getUserOrNull(story.user_id);
    if (!author) return res.status(404).json({ ok: false, error: 'صاحب القصة غير موجود.' });
    if (author.isAiAccount) {
      return res.status(403).json({
        ok: false,
        error: 'تم تعطيل المراسلة المباشرة مع الشخصيات الآلية.',
      });
    }

    // Find or create real 1-on-1 DM conversation between viewer and story author
    const dmKey = [userId, story.user_id].sort().join('::');
    let conv = db.prepare("SELECT id FROM conversations WHERE type = 'dm' AND dm_key = ?").get(dmKey) as { id: string } | undefined;
    if (!conv) {
      const convId = `c_dm_${uuid().slice(0, 8)}`;
      db.prepare(`
        INSERT INTO conversations (
          id, type, folder, title, description, avatar_color, avatar_url,
          online_text, is_pinned, unread_count, is_encrypted, member_count, ai_enabled, creator_id, dm_key, peer_user_id
        ) VALUES (?, 'dm', 'personal', ?, ?, '#27272A', ?, 'متصل الآن', 0, 0, 1, 2, 0, ?, ?, ?)
      `).run(convId, author.displayName, author.bio || `@${author.username}`, author.avatarUrl, userId, dmKey, author.id);
      conv = { id: convId };
    }

    const msgId = `m_${uuid().slice(0, 8)}`;
    const storyPreviewText = story.caption ? `رد على قصتك (${story.caption.slice(0, 40)})` : 'رد على قصتك';
    const timeStr = new Date().toISOString();
    db.prepare(`
      INSERT INTO messages (
        id, conversation_id, sender_id, content, msg_type, media_url, reply_sender, reply_text, created_at
      ) VALUES (?, ?, ?, ?, 'text', NULL, ?, ?, ?)
    `).run(msgId, conv.id, userId, cleanText, author.displayName, storyPreviewText, timeStr);

    db.prepare('UPDATE conversations SET unread_count = unread_count + 1 WHERE id = ?').run(conv.id);

    createNotification({
      userId: story.user_id,
      actorId: userId,
      type: 'message',
      text: `ردّ على قصتك: ${cleanText.slice(0, 45)}`,
      refTab: 'chat',
      refId: conv.id,
    });
    recordUserInteraction({
      userId,
      targetType: 'story',
      targetId: storyId,
      authorId: story.user_id,
      text: `${story.caption || ''} ${cleanText}`,
      action: 'comment',
      weight: 6,
    });

    emitConversationEvent(conv.id, 'chat:message', { conversationId: conv.id, msgId });
    res.json({ ok: true, conversationId: conv.id, messageId: msgId });
  });

  router.post('/api/stories/trim-video', async (req, res) => {
    const { userId, videoUrl, startSec, durationSec, muteAudio } = req.body as {
      userId?: string;
      videoUrl?: string;
      startSec?: number;
      durationSec?: number;
      muteAudio?: boolean;
    };

    if (!userId || !videoUrl || !isTrustedMediaUrl(videoUrl)) {
      return res.status(400).json({ ok: false, error: 'ملف فيديو القصة غير صالح.' });
    }
    if (!ffmpegPath) {
      return res.status(500).json({ ok: false, error: 'أداة معالجة الفيديو غير متاحة حالياً.' });
    }

    const safeStart = Math.max(0, Number.isFinite(Number(startSec)) ? Number(startSec) : 0);
    const clipDur = Math.min(60, Math.max(1, Number.isFinite(Number(durationSec)) ? Number(durationSec) : 60));
    const shouldMute = Boolean(muteAudio);
    const outName = `story_vid_${uuid().slice(0, 8)}.mp4`;
    const outPath = path.join(UPLOADS_DIR, outName);

    let tempDownloadPath: string | null = null;
    let sourceLocalPath: string | null = null;

    try {
      if (videoUrl.startsWith('/uploads/')) {
        const rel = videoUrl.replace(/^\/uploads\//, '').replace(/\.\./g, '');
        const resolved = path.resolve(UPLOADS_DIR, rel);
        if (!resolved.startsWith(path.resolve(UPLOADS_DIR)) || !fs.existsSync(resolved)) {
          return res.status(404).json({ ok: false, error: 'تعذر العثور على الفيديو المرفوع.' });
        }
        sourceLocalPath = resolved;
      } else {
        const resp = await fetch(videoUrl, { signal: AbortSignal.timeout(25_000) });
        if (!resp.ok) return res.status(400).json({ ok: false, error: 'تعذر تحميل الفيديو لمعالجته.' });
        const buf = Buffer.from(await resp.arrayBuffer());
        tempDownloadPath = path.join(UPLOADS_DIR, `tmp_story_src_${uuid().slice(0, 8)}.mp4`);
        fs.writeFileSync(tempDownloadPath, buf);
        sourceLocalPath = tempDownloadPath;
      }

      const args = [
        '-y',
        '-ss',
        String(safeStart),
        '-t',
        String(clipDur),
        '-i',
        sourceLocalPath,
        '-map',
        '0:v:0',
        ...(shouldMute ? ['-an'] : ['-map', '0:a?', '-c:a', 'aac', '-b:a', '96k', '-ac', '2']),
        '-vf',
        "scale='min(1080,iw)':'-2':flags=lanczos",
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '24',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        outPath,
      ];

      await execFileAsync(ffmpegPath, args, { timeout: 90_000 });
      if (!fs.existsSync(outPath) || fs.statSync(outPath).size < 256) {
        return res.status(500).json({ ok: false, error: 'تعذر قص وتجهيز فيديو القصة.' });
      }

      const stored = await storeVerifiedMedia({
        filePath: outPath,
        safeFilename: outName,
        mimeType: 'video/mp4',
      });

      if (tempDownloadPath && fs.existsSync(tempDownloadPath)) {
        try {
          fs.unlinkSync(tempDownloadPath);
        } catch {
          // ignore
        }
      } else if (sourceLocalPath && sourceLocalPath !== outPath && videoUrl.startsWith('/uploads/') && !videoUrl.includes('/seed/')) {
        try {
          fs.unlinkSync(sourceLocalPath);
        } catch {
          // ignore
        }
      }

      res.json({
        ok: true,
        mediaUrl: stored.url,
        durationSec: Math.round(clipDur * 10) / 10,
      });
    } catch (err) {
      if (tempDownloadPath && fs.existsSync(tempDownloadPath)) {
        try {
          fs.unlinkSync(tempDownloadPath);
        } catch {
          // ignore
        }
      }
      if (fs.existsSync(outPath)) {
        try {
          fs.unlinkSync(outPath);
        } catch {
          // ignore
        }
      }
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر قص وتجهيز فيديو القصة.',
      });
    }
  });

  router.post('/api/stories', (req, res) => {
    const { userId, mediaUrl, caption } = req.body as {
      userId?: string;
      mediaUrl?: string;
      caption?: string;
    };
    const cleanCaption = (caption || '').trim();
    const resolvedMediaUrl = (mediaUrl || '').trim() || (cleanCaption ? 'text:sunset' : '');
    if (!userId || !resolvedMediaUrl) {
      return res.status(400).json({ ok: false, error: 'أضف صورة أو فيديو أو نصاً لقصتك.' });
    }
    const id = `st_${uuid().slice(0, 8)}`;
    db.prepare(`
      INSERT INTO stories (id, user_id, media_url, caption, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, userId, resolvedMediaUrl, cleanCaption, new Date().toISOString());
    broadcast('story:new', { id, userId });
    res.json({ ok: true, id });
  });

  router.delete('/api/stories/:id', (req, res) => {
    const userId = String(req.query.userId || '');
    const row = db.prepare('SELECT user_id FROM stories WHERE id = ?').get(req.params.id) as { user_id: string } | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'القصة غير موجودة.' });
    if (userId && row.user_id !== userId) return res.status(403).json({ ok: false, error: 'يمكنك إزالة قصصك فقط.' });
    db.prepare('DELETE FROM stories WHERE id = ?').run(req.params.id);
    broadcast('story:new', { id: req.params.id, deleted: true });
    res.json({ ok: true });
  });

  router.get('/api/posts', (req, res) => {
    const viewerId = String(req.query.userId || '');
    const rawTag = String(req.query.tag || '').trim().replace(/^#/, '');
    const limit = Math.min(100, Math.max(5, Number(req.query.limit || 50)));
    const beforeRowId = Number(req.query.beforeRowId || 0);
    const hasCursor = Number.isFinite(beforeRowId) && beforeRowId > 0;

    const rows = (
      rawTag
        ? db.prepare(`
            SELECT p.*, p.rowid as row_id, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified, u.is_ai_account
            FROM posts p
            JOIN users u ON p.user_id = u.id
            WHERE LOWER(p.content) LIKE ? ${hasCursor ? 'AND p.rowid < ?' : ''}
            ORDER BY p.rowid DESC LIMIT ?
          `).all(...(hasCursor ? [`%#${rawTag.toLowerCase()}%`, beforeRowId, limit + 1] : [`%#${rawTag.toLowerCase()}%`, limit + 1]))
        : db.prepare(`
            SELECT p.*, p.rowid as row_id, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified, u.is_ai_account
            FROM posts p
            JOIN users u ON p.user_id = u.id
            ${hasCursor ? 'WHERE p.rowid < ?' : ''}
            ORDER BY p.rowid DESC LIMIT ?
          `).all(...(hasCursor ? [beforeRowId, limit + 1] : [limit + 1]))
    ) as Array<Record<string, unknown>>;

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const nextBeforeRowId = pageRows.length > 0 ? Number(pageRows[pageRows.length - 1].row_id || 0) : null;

    const voteMap = new Map<string, -1 | 0 | 1>();
    const pollVoteMap = new Map<string, string>();
    const likedSet = new Set<string>();
    const savedSet = new Set<string>();
    const reactionsByPost = new Map<string, Record<string, number>>();
    const myReactionMap = new Map<string, string>();

    const postIds = pageRows.map(r => String(r.id));
    if (postIds.length > 0) {
      const placeholders = postIds.map(() => '?').join(',');
      const allRx = db
        .prepare(`SELECT post_id, user_id, reaction FROM post_reactions WHERE post_id IN (${placeholders})`)
        .all(...postIds) as Array<{
        post_id: string;
        user_id: string;
        reaction: string;
      }>;
      for (const rx of allRx) {
        const bucket = reactionsByPost.get(rx.post_id) || {};
        bucket[rx.reaction] = (bucket[rx.reaction] || 0) + 1;
        reactionsByPost.set(rx.post_id, bucket);
        if (viewerId && rx.user_id === viewerId) myReactionMap.set(rx.post_id, rx.reaction);
      }
    }

    if (viewerId && postIds.length > 0) {
      const placeholders = postIds.map(() => '?').join(',');
      const vRows = db.prepare(`SELECT post_id, vote FROM post_votes WHERE user_id = ? AND post_id IN (${placeholders})`).all(viewerId, ...postIds) as Array<{ post_id: string; vote: number }>;
      for (const vr of vRows) voteMap.set(vr.post_id, vr.vote > 0 ? 1 : -1);

      const pvRows = db.prepare(`SELECT post_id, option_id FROM post_poll_votes WHERE user_id = ? AND post_id IN (${placeholders})`).all(viewerId, ...postIds) as Array<{ post_id: string; option_id: string }>;
      for (const pvr of pvRows) pollVoteMap.set(pvr.post_id, pvr.option_id);

      const lRows = db.prepare(`SELECT post_id FROM post_likes WHERE user_id = ? AND post_id IN (${placeholders})`).all(viewerId, ...postIds) as Array<{ post_id: string }>;
      for (const lr of lRows) likedSet.add(lr.post_id);

      const sRows = db.prepare(`SELECT post_id FROM post_saves WHERE user_id = ? AND post_id IN (${placeholders})`).all(viewerId, ...postIds) as Array<{ post_id: string }>;
      for (const sr of sRows) savedSet.add(sr.post_id);
    }

    const postReports = getReportCountsMap('post');
    const storyUsers = getActiveStoryUserSet();
    const myRepostSet = new Set(
      (viewerId && postIds.length > 0
        ? (db.prepare(`SELECT post_id FROM post_reposts WHERE user_id = ? AND post_id IN (${postIds.map(() => '?').join(',')})`).all(viewerId, ...postIds) as Array<{ post_id: string }>)
        : []
      ).map(r => r.post_id)
    );
    // Latest reposter per post (preferring viewer or someone the viewer follows) for X-style attribution
    const latestRepostMap = new Map<string, { userId: string; displayName: string; username: string }>();
    if (postIds.length > 0) {
      const placeholders = postIds.map(() => '?').join(',');
      const allReposts = db.prepare(`
        SELECT pr.post_id, pr.user_id, u.display_name, u.username
        FROM post_reposts pr JOIN users u ON pr.user_id = u.id
        WHERE pr.post_id IN (${placeholders})
        ORDER BY pr.rowid DESC
      `).all(...postIds) as Array<{ post_id: string; user_id: string; display_name: string; username: string }>;
      for (const rp of allReposts) {
        if (!latestRepostMap.has(rp.post_id) || rp.user_id === viewerId) {
          latestRepostMap.set(rp.post_id, {
            userId: rp.user_id,
            displayName: rp.display_name,
            username: rp.username,
          });
        }
      }
    }

    const quotedPostMap = loadQuotedPostMap(pageRows.map(r => String(r.quoted_post_id || '')));
    const feedPreviewMap = loadFeedPreviewCommentsMap(postIds, viewerId);

    const rawPosts = pageRows.map((r, idx) => {
      let mediaUrls: string[] = [];
      try { mediaUrls = JSON.parse(String(r.media_urls_json || '[]')); } catch { mediaUrls = []; }
      if (mediaUrls.length === 0 && r.media_url) mediaUrls = [String(r.media_url)];

      let poll = null;
      if (r.poll_json) {
        try {
          const parsed = JSON.parse(String(r.poll_json));
          poll = { ...parsed, votedOptionId: pollVoteMap.get(String(r.id)) || null };
        } catch {
          poll = null;
        }
      }

      const rCnt = postReports.get(String(r.id)) || 0;
      const rxMap = reactionsByPost.get(String(r.id)) || {};
      const postEng = computePostPositiveEngagement({
        reactions: rxMap,
        likesCount: Number(r.likes_count || 0),
        score: Number(r.score ?? r.likes_count ?? 0),
        commentsCount: Number(r.comments_count || 0),
        sharesCount: Number(r.shares_count || 0),
      });
      const isSensitive = rCnt >= computeSensitiveReportThreshold(postEng) || Number(r.auto_sensitive || 0) === 1;
      const reposter = latestRepostMap.get(String(r.id)) || null;
      const quotedId = r.quoted_post_id ? String(r.quoted_post_id) : '';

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
        topic: r.topic || 'عام',
        content: String(r.content || ''),
        mediaUrl: r.media_url,
        mediaUrls,
        mediaSummary: r.media_summary ? String(r.media_summary) : null,
        musicUrl: r.music_url ? String(r.music_url) : null,
        musicTitle: r.music_title ? String(r.music_title) : null,
        musicTranscript: r.music_transcript ? String(r.music_transcript) : null,
        stickerUrl: r.sticker_url ? String(r.sticker_url) : null,
        stickerAudioUrl: r.sticker_audio_url ? String(r.sticker_audio_url) : null,
        location: r.location || 'القاهرة',
        poll,
        score: Number(r.score ?? r.likes_count ?? 0),
        myVote: voteMap.get(String(r.id)) || 0,
        reactions: rxMap,
        myReaction: myReactionMap.get(String(r.id)) || null,
        likesCount: Number(r.likes_count || 0),
        commentsCount: Number(r.comments_count || 0),
        sharesCount: Number(r.shares_count || 0),
        likedByMe: likedSet.has(String(r.id)) || myReactionMap.has(String(r.id)),
        savedByMe: savedSet.has(String(r.id)),
        repostedByMe: myRepostSet.has(String(r.id)),
        repostedBy: reposter && reposter.userId !== String(r.user_id) ? reposter : null,
        quotedPost: quotedId ? quotedPostMap.get(quotedId) || null : null,
        previewComments: feedPreviewMap.get(String(r.id)) || [],
        isEdited: Boolean(r.is_edited),
        reportsCount: rCnt,
        isSensitive,
        createdAt: r.created_at,
        // fields for ranking engine
        authorId: String(r.user_id),
        text: `${String(r.content || '')} ${String(r.topic || '')}`,
        likes: Number(r.score ?? r.likes_count ?? 0),
        comments: Number(r.comments_count || 0),
        shares: Number(r.shares_count || 0),
        recencyIndex: idx,
        isOwnFresh: claimOwnFreshSlot(viewerId, String(r.id), r.created_at, String(r.user_id)),
      };
    });

    const viewerKey = viewerId || String(req.ip || 'anon');
    const ranked = rawTag
      ? rawPosts
      : rankFeedItems(rawPosts, viewerId, {
          avoidTopId: !beforeRowId ? getLastTopFeedItem('posts', viewerKey) : null,
        });
    if (!rawTag && !beforeRowId) {
      rememberLastTopFeedItem('posts', viewerKey, ranked[0]?.id);
    }
    const posts = ranked.map(({ authorId: _a, text: _t, likes: _l, comments: _c, shares: _s, recencyIndex: _ri, isOwnFresh: _iof, ...pub }) => pub);

    res.json({ ok: true, posts, hasMore, nextBeforeRowId });
  });

  router.post('/api/posts', async (req, res, next) => {
    try {
    const { userId, content, mediaUrl, mediaUrls, musicUrl, musicTitle, musicTranscript, stickerUrl, stickerAudioUrl, poll, quotedPostId } = req.body as {
      userId: string;
      content: string;
      mediaUrl?: string;
      mediaUrls?: string[];
      musicUrl?: string | null;
      musicTitle?: string | null;
      musicTranscript?: string | null;
      stickerUrl?: string | null;
      stickerAudioUrl?: string | null;
      poll?: { question: string; options: string[] } | null;
      quotedPostId?: string | null;
    };
    const cleanMedia = Array.isArray(mediaUrls)
      ? mediaUrls.filter(Boolean).slice(0, 4)
      : mediaUrl
      ? [mediaUrl]
      : [];

    let validQuotedId: string | null = null;
    let quotedOwnerId: string | null = null;
    if (quotedPostId) {
      const qRow = db.prepare('SELECT id, user_id FROM posts WHERE id = ?').get(quotedPostId) as
        | { id: string; user_id: string }
        | undefined;
      if (qRow) {
        validQuotedId = qRow.id;
        quotedOwnerId = qRow.user_id;
      }
    }

    // Stickers are strictly scoped to Comments & Chat (not standalone Community posts)
    const cleanStickerUrl: string | null = null;
    const cleanStickerAudioUrl: string | null = null;
    const normalizedMusicUrl =
      musicUrl === '/uploads/seed/music_sunset_nile.wav' &&
      /(تملي\s*معاك|عمرو\s*دياب|tamally|amr\s*diab)/i.test(`${musicTitle || ''} ${content || ''}`) &&
      fs.existsSync(path.join(process.cwd(), 'uploads/seed/tamally_maak_preview.m4a'))
        ? '/uploads/seed/tamally_maak_preview.m4a'
        : musicUrl || null;

    if (!userId || (!content?.trim() && cleanMedia.length === 0 && !validQuotedId && !normalizedMusicUrl && !cleanStickerUrl)) {
      return res.status(400).json({ ok: false, error: 'محتوى المنشور مطلوب.' });
    }
    if (countUniqueHashtags(content || '') > 5) {
      return res.status(400).json({ ok: false, error: 'الحد الأقصى المسموح به هو 5 هاشتاجات فقط.' });
    }
    const id = `p_${uuid().slice(0, 8)}`;
    const urlsJson = JSON.stringify(cleanMedia);
    const firstMedia = cleanMedia[0] || null;
    const finalMusicTitle = normalizedMusicUrl ? formatLmAudioTitle(musicTitle, 'post', normalizedMusicUrl) : null;
    const cleanMusicTranscript = musicTranscript && String(musicTranscript).trim() ? String(musicTranscript).trim().slice(0, 1200) : null;

    let pollJson: string | null = null;
    if (poll && poll.question?.trim() && Array.isArray(poll.options)) {
      const cleanOpts = poll.options.map(o => o.trim()).filter(Boolean).slice(0, 4);
      if (cleanOpts.length >= 2) {
        pollJson = JSON.stringify({
          question: poll.question.trim(),
          options: cleanOpts.map((text, idx) => ({ id: `opt_${idx + 1}`, text, votes: 0 })),
        });
      }
    }

    const explicitVerdict = cleanMedia.length > 0 ? await detectExplicitMediaContent(cleanMedia) : { isExplicit: false };

    db.prepare(`
      INSERT INTO posts (id, user_id, topic, content, media_url, media_urls_json, music_url, music_title, music_transcript, sticker_url, sticker_audio_url, quoted_post_id, poll_json, auto_sensitive, score, likes_count, created_at)
      VALUES (?, ?, 'عام', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
    `).run(
      id,
      userId,
      capHashtagsInText(content || '', 5),
      firstMedia,
      urlsJson,
      normalizedMusicUrl,
      finalMusicTitle,
      cleanMusicTranscript,
      cleanStickerUrl,
      cleanStickerAudioUrl,
      validQuotedId,
      pollJson,
      explicitVerdict.isExplicit ? 1 : 0,
      new Date().toISOString()
    );

    if (validQuotedId) {
      db.prepare('UPDATE posts SET shares_count = shares_count + 1 WHERE id = ?').run(validQuotedId);
      if (quotedOwnerId && quotedOwnerId !== userId) {
        createNotification({
          userId: quotedOwnerId,
          actorId: userId,
          type: 'react',
          text: 'اقتبس منشورك وعلّق عليه',
          refTab: 'social',
          refId: id,
        });
      }
    }

    db.prepare('INSERT OR REPLACE INTO post_votes (post_id, user_id, vote) VALUES (?, ?, 1)').run(id, userId);
    broadcast('social:new_post', { id, userId });
    void (async () => {
      await preAnalyzePostMediaAndAudio(id);
      try {
        const author = db.prepare('SELECT is_ai_account FROM users WHERE id = ?').get(userId) as { is_ai_account?: number } | undefined;
        if (Number(author?.is_ai_account || 0) === 0 && (content?.trim() || cleanMusicTranscript)) {
          const persona = db
            .prepare('SELECT id FROM users WHERE is_ai_account = 1 AND owner_user_id IS NOT NULL ORDER BY RANDOM() LIMIT 1')
            .get() as { id: string } | undefined;
          if (persona && Math.random() < 0.55) {
            scheduleAiPersonaResponse({
              aiUserId: persona.id,
              actionType: 'post_react_or_comment',
              targetType: 'post',
              targetId: id,
              triggerUserId: userId,
              delayMsOverride: Math.round((20 + Math.random() * 140) * 1000),
            });
          }
        }
      } catch {
        // non-fatal
      }
    })();
    res.json({ ok: true, id, musicTitle: finalMusicTitle });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/api/posts/:id', (req, res) => {
    const { userId, content } = req.body as { userId?: string; content?: string };
    const row = db.prepare('SELECT user_id FROM posts WHERE id = ?').get(req.params.id) as { user_id: string } | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'المنشور غير موجود.' });
    if (userId && row.user_id !== userId) return res.status(403).json({ ok: false, error: 'لا يمكنك تعديل منشور شخص آخر.' });
    if (!content?.trim()) return res.status(400).json({ ok: false, error: 'المحتوى مطلوب.' });
    if (countUniqueHashtags(content) > 5) {
      return res.status(400).json({ ok: false, error: 'الحد الأقصى المسموح به هو 5 هاشتاجات فقط.' });
    }
    db.prepare('UPDATE posts SET content = ?, is_edited = 1 WHERE id = ?').run(content.trim(), req.params.id);
    broadcast('social:new_post', { id: req.params.id });
    res.json({ ok: true });
  });

  router.delete('/api/posts/:id', (req, res) => {
    const userId = String(req.query.userId || (req.body as { userId?: string })?.userId || '');
    const row = db.prepare('SELECT user_id FROM posts WHERE id = ?').get(req.params.id) as { user_id: string } | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'المنشور غير موجود.' });
    if (userId && row.user_id !== userId) return res.status(403).json({ ok: false, error: 'لا يمكنك حذف منشور شخص آخر.' });
    try { db.prepare('DELETE FROM post_saves WHERE post_id = ?').run(req.params.id); } catch { /* ignore */ }
    try { db.prepare('DELETE FROM post_reposts WHERE post_id = ?').run(req.params.id); } catch { /* ignore */ }
    try { db.prepare('DELETE FROM post_votes WHERE post_id = ?').run(req.params.id); } catch { /* ignore */ }
    try { db.prepare('DELETE FROM post_comments WHERE post_id = ?').run(req.params.id); } catch { /* ignore */ }
    try { db.prepare('UPDATE posts SET quoted_post_id = NULL WHERE quoted_post_id = ?').run(req.params.id); } catch { /* ignore */ }
    db.prepare('DELETE FROM posts WHERE id = ?').run(req.params.id);
    broadcast('social:new_post', { id: req.params.id, deleted: true });
    res.json({ ok: true });
  });

  router.post('/api/posts/:id/save', (req, res) => {
    const { userId } = req.body as { userId?: string };
    if (!userId) return res.status(400).json({ ok: false });
    const exists = db.prepare('SELECT 1 FROM post_saves WHERE post_id = ? AND user_id = ?').get(req.params.id, userId);
    if (exists) {
      db.prepare('DELETE FROM post_saves WHERE post_id = ? AND user_id = ?').run(req.params.id, userId);
      res.json({ ok: true, saved: false });
    } else {
      db.prepare('INSERT OR IGNORE INTO post_saves (post_id, user_id) VALUES (?, ?)').run(req.params.id, userId);
      const pRow = db.prepare('SELECT user_id, content FROM posts WHERE id = ?').get(req.params.id) as
        | { user_id: string; content: string }
        | undefined;
      if (pRow?.user_id) {
        recordUserInteraction({
          userId,
          targetType: 'post',
          targetId: req.params.id,
          authorId: pRow.user_id,
          text: pRow.content || '',
          action: 'save',
          weight: 5,
        });
      }
      res.json({ ok: true, saved: true });
    }
  });

  router.patch('/api/post-comments/:id', (req, res) => {
    const { userId, content } = req.body as { userId?: string; content?: string };
    const row = db.prepare('SELECT post_id, user_id FROM post_comments WHERE id = ?').get(req.params.id) as
      | { post_id: string; user_id: string }
      | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'التعليق غير موجود.' });
    if (userId && row.user_id !== userId) return res.status(403).json({ ok: false, error: 'يمكنك تعديل تعليقاتك فقط.' });
    if (!content?.trim()) return res.status(400).json({ ok: false, error: 'نص التعليق مطلوب.' });
    if (countUniqueHashtags(content) > 5) {
      return res.status(400).json({ ok: false, error: 'الحد الأقصى المسموح به هو 5 هاشتاجات فقط.' });
    }
    db.prepare('UPDATE post_comments SET content = ?, is_edited = 1 WHERE id = ?').run(content.trim(), req.params.id);
    broadcast('social:new_post', { id: row.post_id });
    res.json({ ok: true, content: content.trim(), isEdited: true });
  });

  router.delete('/api/post-comments/:id', (req, res) => {
    const userId = String(req.query.userId || '');
    const row = db.prepare('SELECT post_id, user_id FROM post_comments WHERE id = ?').get(req.params.id) as
      | { post_id: string; user_id: string }
      | undefined;
    if (!row) return res.status(404).json({ ok: false });
    if (userId && row.user_id !== userId) return res.status(403).json({ ok: false });
    db.prepare('DELETE FROM post_comments WHERE id = ? OR parent_id = ?').run(req.params.id, req.params.id);
    db.prepare('UPDATE posts SET comments_count = (SELECT COUNT(*) FROM post_comments WHERE post_id = posts.id) WHERE id = ?').run(row.post_id);
    res.json({ ok: true });
  });

  router.post('/api/posts/:id/vote', (req, res) => {
    const { userId, direction } = req.body as { userId: string; direction: 1 | -1 };
    const postId = req.params.id;
    if (!userId || (direction !== 1 && direction !== -1)) return res.status(400).json({ ok: false });

    const existing = db.prepare('SELECT vote FROM post_votes WHERE post_id = ? AND user_id = ?').get(postId, userId) as { vote: number } | undefined;
    let delta = 0;
    let myVote: -1 | 0 | 1 = 0;

    if (existing && existing.vote === direction) {
      db.prepare('DELETE FROM post_votes WHERE post_id = ? AND user_id = ?').run(postId, userId);
      delta = -direction;
      myVote = 0;
    } else if (existing) {
      db.prepare('UPDATE post_votes SET vote = ? WHERE post_id = ? AND user_id = ?').run(direction, postId, userId);
      delta = direction - existing.vote;
      myVote = direction;
    } else {
      db.prepare('INSERT INTO post_votes (post_id, user_id, vote) VALUES (?, ?, ?)').run(postId, userId, direction);
      delta = direction;
      myVote = direction;
    }

    db.prepare('UPDATE posts SET score = score + ? WHERE id = ?').run(delta, postId);
    const updated = db.prepare('SELECT score FROM posts WHERE id = ?').get(postId) as { score: number } | undefined;
    res.json({ ok: true, score: Number(updated?.score || 0), myVote });
  });

  router.post('/api/posts/:id/react', (req, res) => {
    const { userId, reaction, forceSet } = req.body as { userId: string; reaction: string; forceSet?: boolean };
    const postId = req.params.id;
    if (!userId || !reaction) return res.status(400).json({ ok: false });

    const existing = db.prepare('SELECT reaction FROM post_reactions WHERE post_id = ? AND user_id = ?').get(postId, userId) as
      | { reaction: string }
      | undefined;

    let myReaction: string | null = reaction;
    let scoreDelta = 0;

    if (existing && existing.reaction === reaction && !forceSet) {
      db.prepare('DELETE FROM post_reactions WHERE post_id = ? AND user_id = ?').run(postId, userId);
      myReaction = null;
      scoreDelta = -1;
    } else if (existing) {
      db.prepare('UPDATE post_reactions SET reaction = ? WHERE post_id = ? AND user_id = ?').run(reaction, postId, userId);
      myReaction = reaction;
    } else {
      db.prepare('INSERT INTO post_reactions (post_id, user_id, reaction) VALUES (?, ?, ?)').run(postId, userId, reaction);
      myReaction = reaction;
      scoreDelta = 1;
    }

    if (scoreDelta !== 0) {
      db.prepare('UPDATE posts SET score = MAX(0, score + ?), likes_count = MAX(0, likes_count + ?) WHERE id = ?').run(
        scoreDelta,
        scoreDelta,
        postId
      );
    }

    const rxRows = db.prepare('SELECT reaction FROM post_reactions WHERE post_id = ?').all(postId) as Array<{ reaction: string }>;
    const reactions: Record<string, number> = {};
    for (const r of rxRows) reactions[r.reaction] = (reactions[r.reaction] || 0) + 1;
    const postRow = db.prepare('SELECT user_id, content, score, likes_count FROM posts WHERE id = ?').get(postId) as
      | { user_id: string; content: string; score: number; likes_count: number }
      | undefined;

    if (myReaction && postRow?.user_id) {
      recordUserInteraction({
        userId,
        targetType: 'post',
        targetId: postId,
        authorId: postRow.user_id,
        action: 'react',
        text: postRow.content,
      });
      createNotification({
        userId: postRow.user_id,
        actorId: userId,
        type: 'react',
        text: 'تفاعل مع منشورك في المجتمع',
        refTab: 'social',
        refId: postId,
      });
    }

    res.json({
      ok: true,
      reactions,
      myReaction,
      score: Number(postRow?.score || 0),
      likesCount: Number(postRow?.likes_count || 0),
    });
  });

  router.post('/api/posts/:id/poll-vote', (req, res) => {
    const { userId, optionId } = req.body as { userId: string; optionId: string };
    const postId = req.params.id;
    const row = db.prepare('SELECT poll_json FROM posts WHERE id = ?').get(postId) as { poll_json: string | null } | undefined;
    if (!row || !row.poll_json) return res.status(404).json({ ok: false });

    const existing = db.prepare('SELECT option_id FROM post_poll_votes WHERE post_id = ? AND user_id = ?').get(postId, userId) as { option_id: string } | undefined;
    const poll = JSON.parse(row.poll_json) as { question: string; options: Array<{ id: string; text: string; votes: number }> };

    if (existing) {
      for (const opt of poll.options) {
        if (opt.id === existing.option_id) opt.votes = Math.max(0, opt.votes - 1);
      }
    }
    for (const opt of poll.options) {
      if (opt.id === optionId) opt.votes += 1;
    }

    db.prepare('INSERT OR REPLACE INTO post_poll_votes (post_id, user_id, option_id) VALUES (?, ?, ?)').run(postId, userId, optionId);
    db.prepare('UPDATE posts SET poll_json = ? WHERE id = ?').run(JSON.stringify(poll), postId);
    res.json({ ok: true, poll: { ...poll, votedOptionId: optionId } });
  });

  router.post('/api/posts/:id/repost', (req, res) => {
    const { userId } = req.body as { userId?: string };
    const postId = req.params.id;
    if (!userId) return res.status(400).json({ ok: false, error: 'المستخدم مطلوب.' });

    const postRow = db.prepare('SELECT id, user_id, content, shares_count FROM posts WHERE id = ?').get(postId) as
      | { id: string; user_id: string; content: string; shares_count: number }
      | undefined;
    if (!postRow) return res.status(404).json({ ok: false, error: 'المنشور غير موجود.' });

    const existing = db.prepare('SELECT id FROM post_reposts WHERE post_id = ? AND user_id = ?').get(postId, userId) as
      | { id: string }
      | undefined;

    let reposted = false;
    if (existing) {
      db.prepare('DELETE FROM post_reposts WHERE id = ?').run(existing.id);
      db.prepare('UPDATE posts SET shares_count = MAX(0, shares_count - 1) WHERE id = ?').run(postId);
      reposted = false;
    } else {
      db.prepare('INSERT INTO post_reposts (id, post_id, user_id) VALUES (?, ?, ?)').run(
        `rp_${uuid().slice(0, 8)}`,
        postId,
        userId
      );
      db.prepare('UPDATE posts SET shares_count = shares_count + 1 WHERE id = ?').run(postId);
      reposted = true;
      recordUserInteraction({
        userId,
        targetType: 'post',
        targetId: postId,
        authorId: postRow.user_id,
        text: postRow.content || '',
        action: 'share',
        weight: 5,
      });
      createNotification({
        userId: postRow.user_id,
        actorId: userId,
        type: 'react',
        text: 'أعاد نشر منشورك على حسابه',
        refTab: 'social',
        refId: postId,
      });
    }

    const updated = db.prepare('SELECT shares_count FROM posts WHERE id = ?').get(postId) as { shares_count: number } | undefined;
    const actor = getUserOrNull(userId);
    broadcast('social:new_post', { id: postId, reposted });
    res.json({
      ok: true,
      reposted,
      sharesCount: Number(updated?.shares_count || 0),
      repostedBy: reposted && actor ? { userId: actor.id, displayName: actor.displayName, username: actor.username } : null,
    });
  });

  router.get('/api/posts/:id/reactions', (req, res) => {
    const postId = req.params.id;
    const rows = db.prepare(`
      SELECT pr.reaction, u.id, u.username, u.display_name, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified
      FROM post_reactions pr
      JOIN users u ON pr.user_id = u.id
      WHERE pr.post_id = ?
      ORDER BY pr.rowid DESC
      LIMIT 100
    `).all(postId) as Array<Record<string, unknown>>;
    res.json({
      ok: true,
      reactors: rows.map(r => ({
        userId: String(r.id),
        username: String(r.username || ''),
        displayName: String(r.display_name || 'مستخدم'),
        avatarColor: String(r.avatar_color || '#27272A'),
        avatarInitials: String(r.avatar_initials || 'LM'),
        avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
        verified: Boolean(r.verified),
        reaction: String(r.reaction || 'like'),
      })),
    });
  });

  router.post('/api/post-comments/:id/like', (req, res) => {
    const commentId = req.params.id;
    const { userId } = req.body as { userId?: string };
    if (!userId) return res.status(400).json({ ok: false });
    const existing = db.prepare('SELECT 1 FROM post_comment_likes WHERE comment_id = ? AND user_id = ?').get(commentId, userId);
    let liked = false;
    if (existing) {
      db.prepare('DELETE FROM post_comment_likes WHERE comment_id = ? AND user_id = ?').run(commentId, userId);
      liked = false;
    } else {
      db.prepare('INSERT OR IGNORE INTO post_comment_likes (comment_id, user_id) VALUES (?, ?)').run(commentId, userId);
      liked = true;
    }
    const cntRow = db.prepare('SELECT COUNT(*) as c FROM post_comment_likes WHERE comment_id = ?').get(commentId) as { c: number };
    res.json({ ok: true, liked, likesCount: Number(cntRow?.c || 0) });
  });

  router.get('/api/posts/:id/comments', (req, res) => {
    const viewerId = String(req.query.userId || '');
    const postRow = db.prepare('SELECT user_id FROM posts WHERE id = ?').get(req.params.id) as { user_id?: string } | undefined;
    const postAuthorId = postRow?.user_id || '';
    const rows = db.prepare(`
      SELECT c.*, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified, u.is_ai_account
      FROM post_comments c LEFT JOIN users u ON c.user_id = u.id
      WHERE c.post_id = ? ORDER BY COALESCE(c.is_pinned, 0) DESC, c.rowid ASC
    `).all(req.params.id) as Array<Record<string, unknown>>;

    const commentIds = rows.map(r => String(r.id));
    const likeCountMap = new Map<string, number>();
    const likedByMeSet = new Set<string>();
    const likedByAuthorSet = new Set<string>();
    if (commentIds.length > 0) {
      const ph = commentIds.map(() => '?').join(',');
      const lRows = db.prepare(`SELECT comment_id, user_id FROM post_comment_likes WHERE comment_id IN (${ph})`).all(...commentIds) as Array<{
        comment_id: string;
        user_id: string;
      }>;
      for (const lr of lRows) {
        likeCountMap.set(lr.comment_id, (likeCountMap.get(lr.comment_id) || 0) + 1);
        if (viewerId && lr.user_id === viewerId) likedByMeSet.add(lr.comment_id);
        if (postAuthorId && lr.user_id === postAuthorId) likedByAuthorSet.add(lr.comment_id);
      }
    }

    const commentReports = getReportCountsMap('post_comment');
    res.json({
      ok: true,
      comments: rows.map(r => {
        const isPlatformAi = r.user_id === 'lm_ai';
        const isAi = isPlatformAi;
        const cid = String(r.id);
        const rCnt = commentReports.get(cid) || 0;
        return {
          id: r.id,
          postId: r.post_id,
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
          isAuthorLiked: likedByAuthorSet.has(cid),
          likesCount: likeCountMap.get(cid) || 0,
          likedByMe: likedByMeSet.has(cid),
          isEdited: Boolean(r.is_edited),
          reportsCount: rCnt,
          isSensitive: rCnt > 0 && isContentSensitive('post_comment', cid, rCnt),
          aiReaction: r.ai_reaction ? String(r.ai_reaction) : null,
          createdAt: r.created_at,
        };
      }),
    });
  });

  router.post('/api/posts/:postId/comments/:commentId/pin', (req, res) => {
    const { userId } = req.body as { userId?: string };
    const post = db.prepare('SELECT user_id FROM posts WHERE id = ?').get(req.params.postId) as { user_id?: string } | undefined;
    if (!post) return res.status(404).json({ ok: false, error: 'المنشور غير موجود.' });
    if (userId && post.user_id !== userId) {
      return res.status(403).json({ ok: false, error: 'فقط صاحب المنشور يمكنه تثبيت التعليقات.' });
    }
    const target = db.prepare('SELECT id, COALESCE(is_pinned, 0) as is_pinned FROM post_comments WHERE id = ? AND post_id = ?').get(req.params.commentId, req.params.postId) as { id: string; is_pinned: number } | undefined;
    if (!target) return res.status(404).json({ ok: false, error: 'التعليق غير موجود.' });
    const nextPinned = target.is_pinned ? 0 : 1;
    db.prepare('UPDATE post_comments SET is_pinned = 0 WHERE post_id = ?').run(req.params.postId);
    if (nextPinned) {
      db.prepare('UPDATE post_comments SET is_pinned = 1 WHERE id = ?').run(req.params.commentId);
    }
    res.json({ ok: true, pinned: Boolean(nextPinned) });
  });

  router.post('/api/posts/:id/comments', async (req, res, next) => {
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
    if (!content?.trim() && !audioUrl && !cleanImageUrl && !cleanStickerUrl) return res.status(400).json({ ok: false, error: 'أضف ردًا.' });
    if (content && countUniqueHashtags(content) > 5) {
      return res.status(400).json({ ok: false, error: 'الحد الأقصى المسموح به هو 5 هاشتاجات فقط.' });
    }

    const id = `pc_${uuid().slice(0, 8)}`;
    let cleanTranscript = transcript && transcript.trim() ? transcript.trim() : null;

    // Check if replying directly to LM AI comment -> automatically summon AI to continue conversation!
    let parentRow: { id: string; user_id: string; parent_id?: string | null; content?: string; transcript?: string | null; display_name?: string; is_ai_account?: number } | undefined;
    if (parentId) {
      parentRow = db.prepare(`
        SELECT c.id, c.user_id, c.parent_id, c.content, c.transcript, u.display_name, u.is_ai_account
        FROM post_comments c LEFT JOIN users u ON c.user_id = u.id
        WHERE c.id = ?
      `).get(parentId) as typeof parentRow;
    }

    const isReplyingToAiPersona = Boolean(parentRow && Number(parentRow.is_ai_account || 0) === 1 && !invokeAi);
    const shouldCallAi =
      Boolean(invokeAi) ||
      Boolean(content && /@(lm\s*ai|ai|lm)\b/i.test(content)) ||
      parentRow?.user_id === 'lm_ai';

    // Pull cached long-audio transcript right away or run pre-transcription!
    if (!cleanTranscript && audioUrl) {
      const cachedTr = db.prepare('SELECT transcript FROM audio_transcripts WHERE url = ?').get(audioUrl) as { transcript?: string } | undefined;
      if (cachedTr?.transcript) cleanTranscript = cachedTr.transcript;
    }
    if (shouldCallAi && audioUrl && !cleanTranscript) {
      const tr = await transcribeAudioFile(audioUrl);
      if (tr?.transcript) cleanTranscript = tr.transcript;
    } else if (audioUrl && !cleanTranscript) {
      void transcribeAudioFile(audioUrl).then(tr => {
        if (tr?.transcript) {
          try { db.prepare('UPDATE post_comments SET transcript = ? WHERE id = ?').run(tr.transcript, id); } catch { /* ignore */ }
        }
      });
    }

    const effectiveParentId = parentRow?.parent_id ? parentRow.parent_id : parentId || null;
    const commentNowIso = new Date().toISOString();
    const commentAiRx = shouldCallAi
      ? pickAiReactionForMessage((content || '').trim() || cleanTranscript || '', true, audioUrl ? 'audio' : 'text')
      : null;

    db.prepare(`
      INSERT INTO post_comments (id, post_id, user_id, parent_id, content, audio_url, audio_duration_sec, transcript, image_url, sticker_url, sticker_audio_url, ai_summoned, ai_reaction, created_at)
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
    db.prepare('UPDATE posts SET comments_count = comments_count + 1 WHERE id = ?').run(req.params.id);

    // If user replied directly to a fictional AI character comment, queue a realistic human-like delayed reaction & contextual reply!
    if (isReplyingToAiPersona && parentRow) {
      scheduleAiPersonaResponse({
        aiUserId: parentRow.user_id,
        actionType: 'comment_reply',
        targetType: 'post',
        targetId: req.params.id,
        replyToCommentId: id,
        triggerUserId: userId,
        userReplyText: (content || cleanTranscript || '').trim(),
        parentAiCommentText: (parentRow.content || parentRow.transcript || '').trim(),
      });
    }

    // Notify post owner (and parent comment author if replying)
    const postOwnerRow = db.prepare('SELECT user_id FROM posts WHERE id = ?').get(req.params.id) as { user_id: string } | undefined;
    if (postOwnerRow?.user_id) {
      createNotification({
        userId: postOwnerRow.user_id,
        actorId: userId,
        type: 'comment',
        text: audioUrl ? 'أضاف ردًا صوتيًا على منشورك' : `علّق على منشورك: ${(content || '').trim().slice(0, 40)}`,
        refTab: 'social',
        refId: req.params.id,
      });
    }
    if (parentRow && parentRow.user_id !== 'lm_ai' && parentRow.user_id !== postOwnerRow?.user_id) {
      createNotification({
        userId: parentRow.user_id,
        actorId: userId,
        type: 'comment',
        text: 'ردّ على تعليقك في المجتمع',
        refTab: 'social',
        refId: req.params.id,
      });
    }

    let aiReply = null;
    if (shouldCallAi) {
      const rawQuestion = (content || '').trim() || cleanTranscript || '';
      const cleanQuestion = rawQuestion.replace(/@(lm\s*ai|ai|lm)/gi, '').trim() || 'اشرح هذا المنشور باختصار';

      const ctxParts: string[] = [];
      const isClosingFollowup = parentRow?.user_id === 'lm_ai' && isPureCourtesyClosing(cleanQuestion);
      const mentionedAccountsCtx = buildMentionedPlatformAccountsContext(cleanQuestion);

      if (isClosingFollowup) {
        ctxParts.push(
          '[متابعة محادثة طبيعية]: المستخدم يشكرك أو يختتم الكلام — ردّ عليه بلطف واختصار في جملة واحدة فقط (مثل: "العفو! تحت أمرك في أي وقت.") ولا تكرر شرح المنشور أو الأغنية أو أي تفاصيل سابقة مطلقًا.'
        );
        if (parentRow?.content) {
          ctxParts.push(`ردك السابق باختصار: ${String(parentRow.content).slice(0, 140)}`);
        }
      } else if (mentionedAccountsCtx) {
        ctxParts.push(
          '[تركيز السؤال]: المستخدم يسأل عن حساب أو شخص معين على منصة LM — استخدم بيانات الحساب والمنشورات أدناه للإجابة مباشرة عنه، ولا تخلطه بالمنشور الحالي ما لم يسأل عنه.'
        );
        ctxParts.push(mentionedAccountsCtx);
      } else {
        try {
          await preAnalyzePostMediaAndAudio(req.params.id);
          const fullPostCtx = buildFullPostContextForAi(req.params.id);
          const recentCommentsCtx = buildPostRecentCommentsContext(req.params.id, id);

          if (isAskingAboutSong(cleanQuestion)) {
            ctxParts.push(
              '[طلب التعرف على الأغنية]: المستخدم يسأل عن الأغنية أو الصوت المرفق — أجب باسم الأغنية والفنان مباشرة إن ظهرا في السياق (أو وضّح أن الصوت لا يحمل بصمة موسيقية واضحة) ولا تعِد شرح باقي المنشور.'
            );
          } else if (isAskingAboutComments(cleanQuestion)) {
            ctxParts.push(
              '[تركيز السؤال]: المستخدم يسأل عن التعليقات والردود الموجودة على هذا المنشور — أجب مباشرة من قائمة التعليقات أدناه ولا تلخّص المنشور نفسه إلا للضرورة.'
            );
          }

          if (fullPostCtx) ctxParts.push(fullPostCtx);
          if (recentCommentsCtx) ctxParts.push(recentCommentsCtx);
        } catch {
          // Never abort comment AI reply if context pre-analysis throws
        }
        if (parentRow) {
          const pName = parentRow.user_id === 'lm_ai' ? 'AI' : (parentRow.display_name || 'مستخدم');
          const pBody = parentRow.content || parentRow.transcript || '';
          if (pBody) ctxParts.push(`التعليق الذي يرد عليه المستخدم الآن (${pName}): ${pBody}`);
        }
      }

      let aiOut: Awaited<ReturnType<typeof runLmAi>> = {
        ok: true,
        reply: 'أعد طرح سؤالك وسأجيبك مباشرة.',
        providerUsed: 'LM',
        modelUsed: 'fallback',
        latencyMs: 0,
        securityAuditId: '',
      };
      try {
        const resAi = await runLmAi({
          userId,
          prompt: cleanQuestion,
          source: 'social',
          explicitUserConsent: true,
          sharedContext: ctxParts.join('\n\n') || undefined,
        });
        if (resAi.reply && resAi.reply.trim()) {
          aiOut = resAi;
        }
      } catch {
        // Keep safe fallback aiOut so an AI provider outage never fails user comments
      }
      const aiId = `pc_${uuid().slice(0, 8)}`;
      const aiReplyParent = effectiveParentId || id;
      const aiNowIso = new Date().toISOString();
      db.prepare(`
        INSERT INTO post_comments (id, post_id, user_id, parent_id, content, ai_summoned, created_at)
        VALUES (?, ?, 'lm_ai', ?, ?, 0, ?)
      `).run(aiId, req.params.id, aiReplyParent, aiOut.reply.trim(), aiNowIso);
      db.prepare('UPDATE posts SET comments_count = comments_count + 1 WHERE id = ?').run(req.params.id);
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
      postId: req.params.id,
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
          postId: req.params.id,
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

  return router;
}
