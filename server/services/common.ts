import path from 'node:path';
import multer from 'multer';
import { v4 as uuid } from 'uuid';
import { db, mapUserRow, UPLOADS_DIR } from '../db.ts';
import { transcribeAudioSmart } from '../aiAgentEngine.ts';
import { createRateLimiter } from '../authSecurity.ts';
import { broadcast, broadcastToUsers } from './realtime.ts';

// Phase 1 Zero-Cost Sliding-Window Rate Limiters
export const authLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 40, message: 'محاولات دخول كثيرة، حاول بعد دقائق.' });
export const uploadLimiter = createRateLimiter({ windowMs: 5 * 60_000, max: 60, message: 'تجاوزت حد رفع الملفات المؤقت، انتظر قليلًا.' });
export const reportLimiter = createRateLimiter({ windowMs: 10 * 60_000, max: 35, message: 'يرجى الانتظار قبل إرسال إبلاغات إضافية.' });
export const aiLimiter = createRateLimiter({ windowMs: 60_000, max: 30, message: 'طلبات الذكاء الاصطناعي سريعة جدًا، انتظر بضع ثوانٍ.' });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, _file, cb) => {
    // Never trust user extension prior to binary magic-byte inspection!
    cb(null, `${Date.now()}-${uuid().slice(0, 10)}.tmp`);
  },
});
export const upload = multer({ storage, limits: { fileSize: 65 * 1024 * 1024, files: 1 } });

export function getUserOrNull(id: string) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapUserRow(row) : null;
}

export interface QuotedPostNode {
  id: string;
  userId: string;
  displayName: string;
  username: string;
  avatarInitials: string;
  avatarUrl: string | null;
  verified: boolean;
  isAiAccount: boolean;
  content: string;
  mediaUrl: string | null;
  mediaUrls: string[];
  musicUrl: string | null;
  musicTitle: string | null;
  musicTranscript: string | null;
  stickerUrl: string | null;
  stickerAudioUrl: string | null;
  quotedPost: QuotedPostNode | null;
  createdAt: string;
}

export function loadQuotedPostMap(quotedIds: string[]): Map<string, QuotedPostNode> {
  const map = new Map<string, QuotedPostNode>();
  const rawById = new Map<string, {
    node: QuotedPostNode;
    nestedQuotedId: string | null;
  }>();

  let frontier = Array.from(new Set(quotedIds.filter(Boolean)));
  const visited = new Set<string>();
  const maxDepth = 3;

  for (let depth = 0; depth < maxDepth && frontier.length > 0; depth++) {
    const toFetch = frontier.filter(id => !visited.has(id));
    if (toFetch.length === 0) break;
    for (const id of toFetch) visited.add(id);

    const placeholders = toFetch.map(() => '?').join(',');
    const rows = db.prepare(`
      SELECT p.id, p.user_id, p.content, p.media_url, p.media_urls_json,
             p.music_url, p.music_title, p.music_transcript, p.sticker_url, p.sticker_audio_url, p.quoted_post_id, p.created_at,
             u.display_name, u.username, u.avatar_initials, u.avatar_url, u.verified, u.is_ai_account
      FROM posts p JOIN users u ON p.user_id = u.id
      WHERE p.id IN (${placeholders})
    `).all(...toFetch) as Array<Record<string, unknown>>;

    const nextFrontier: string[] = [];
    for (const r of rows) {
      let mediaUrls: string[] = [];
      try { mediaUrls = JSON.parse(String(r.media_urls_json || '[]')); } catch { mediaUrls = []; }
      if (mediaUrls.length === 0 && r.media_url) mediaUrls = [String(r.media_url)];
      const mediaUrl: string | null = r.media_url ? String(r.media_url) : (mediaUrls[0] || null);
      const nestedQuotedId = r.quoted_post_id ? String(r.quoted_post_id) : null;
      if (nestedQuotedId && !visited.has(nestedQuotedId)) {
        nextFrontier.push(nestedQuotedId);
      }

      rawById.set(String(r.id), {
        nestedQuotedId,
        node: {
          id: String(r.id),
          userId: String(r.user_id),
          displayName: String(r.display_name || 'مستخدم'),
          username: String(r.username || 'user'),
          avatarInitials: String(r.avatar_initials || 'LM'),
          avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
          verified: Boolean(r.verified),
          isAiAccount: Boolean(r.is_ai_account),
          content: String(r.content || ''),
          mediaUrl,
          mediaUrls,
          musicUrl: r.music_url ? String(r.music_url) : null,
          musicTitle: r.music_title ? String(r.music_title) : null,
          musicTranscript: r.music_transcript ? String(r.music_transcript) : null,
          stickerUrl: r.sticker_url ? String(r.sticker_url) : null,
          stickerAudioUrl: r.sticker_audio_url ? String(r.sticker_audio_url) : null,
          quotedPost: null,
          createdAt: String(r.created_at || ''),
        },
      });
    }
    frontier = nextFrontier;
  }

  const buildNode = (id: string, seen: Set<string>): QuotedPostNode | null => {
    if (seen.has(id)) return null;
    const entry = rawById.get(id);
    if (!entry) return null;
    const nextSeen = new Set(seen);
    nextSeen.add(id);
    return {
      ...entry.node,
      quotedPost: entry.nestedQuotedId ? buildNode(entry.nestedQuotedId, nextSeen) : null,
    };
  };

  for (const id of quotedIds) {
    if (!id || map.has(id)) continue;
    const built = buildNode(id, new Set());
    if (built) map.set(id, built);
  }
  return map;
}

export function getReportCountsMap(targetType: string): Map<string, number> {
  const map = new Map<string, number>();
  const rows = db.prepare(
    'SELECT target_id, COUNT(*) as c FROM content_reports WHERE target_type = ? GROUP BY target_id'
  ).all(targetType) as Array<{ target_id: string; c: number }>;
  for (const r of rows) map.set(r.target_id, Number(r.c || 0));
  return map;
}

export const STORY_ACTIVE_WINDOW_SQL = "datetime(created_at) >= datetime('now', '-24 hours')";

export function pruneExpiredStories(database: typeof db = db): number {
  const info = database
    .prepare("DELETE FROM stories WHERE datetime(created_at) < datetime('now', '-24 hours')")
    .run();
  return Number(info.changes || 0);
}

export function getActiveStoryUserSet(database: typeof db = db): Set<string> {
  const rows = database
    .prepare(`SELECT DISTINCT user_id FROM stories WHERE ${STORY_ACTIVE_WINDOW_SQL}`)
    .all() as Array<{ user_id: string }>;
  return new Set(rows.map(r => r.user_id));
}

export function countUniqueHashtags(raw: string): number {
  const tags = String(raw || '').match(/#[\p{L}\p{N}_]+/gu) || [];
  return new Set(tags.map(t => t.toLowerCase())).size;
}

export function getMutualFollowSet(userId: string): Set<string> {
  if (!userId) return new Set();
  const rows = db.prepare(`
    SELECT f1.following_id as uid
    FROM user_follows f1
    JOIN user_follows f2 ON f1.following_id = f2.follower_id AND f2.following_id = f1.follower_id
    WHERE f1.follower_id = ?
  `).all(userId) as Array<{ uid: string }>;
  return new Set(rows.map(r => r.uid));
}

export function loadFeedPreviewCommentsMap(postIds: string[], viewerId: string): Map<string, Array<Record<string, unknown>>> {
  const map = new Map<string, Array<Record<string, unknown>>>();
  if (postIds.length === 0) return map;
  const ph = postIds.map(() => '?').join(',');
  const rows = db.prepare(`
    SELECT c.id, c.post_id, c.user_id, c.parent_id, c.content, c.audio_url, c.audio_duration_sec, c.transcript,
           c.image_url, c.sticker_url, c.sticker_audio_url, COALESCE(c.is_pinned, 0) as is_pinned, c.ai_summoned, c.created_at,
           u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified, u.is_ai_account
    FROM post_comments c LEFT JOIN users u ON c.user_id = u.id
    WHERE c.post_id IN (${ph}) AND c.parent_id IS NULL
  `).all(...postIds) as Array<Record<string, unknown>>;

  const byPost = new Map<string, Array<Record<string, unknown>>>();
  for (const r of rows) {
    const pid = String(r.post_id);
    if (!byPost.has(pid)) byPost.set(pid, []);
    byPost.get(pid)!.push(r);
  }
  for (const [pid, list] of byPost.entries()) {
    const shuffled = [...list];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const randomCount = shuffled.length <= 1 ? shuffled.length : Math.random() < 0.45 ? 1 : 2;
    map.set(
      pid,
      shuffled.slice(0, randomCount).map(r => {
        const isPlatformAi = r.user_id === 'lm_ai';
        const isAi = isPlatformAi;
        const rawDisplay = isPlatformAi ? 'AI' : String(r.display_name || 'عضو سابق');
        const words = rawDisplay.trim().split(/\s+/).filter(Boolean).slice(0, 3);
        const clampedDisplay = words.join(' ').length > 24 ? `${words.join(' ').slice(0, 23).trimEnd()}…` : words.join(' ');
        return {
          id: String(r.id),
          postId: String(r.post_id),
          userId: String(r.user_id),
          parentId: null,
          displayName: clampedDisplay || 'عضو سابق',
          username: isPlatformAi ? 'ai' : String(r.username || 'user'),
          avatarColor: '#27272A',
          avatarInitials: isPlatformAi ? 'AI' : String(r.avatar_initials || 'LM'),
          avatarUrl: isPlatformAi ? null : (r.avatar_url ? String(r.avatar_url) : null),
          verified: isPlatformAi ? false : Boolean(r.verified),
          isAi,
          aiSummoned: Boolean(r.ai_summoned),
          content: String(r.content || ''),
          audioUrl: r.audio_url ? String(r.audio_url) : null,
          audioDurationSec: Number(r.audio_duration_sec || 6),
          transcript: r.transcript ? String(r.transcript) : null,
          imageUrl: r.image_url ? String(r.image_url) : null,
          stickerUrl: r.sticker_url ? String(r.sticker_url) : null,
          stickerAudioUrl: r.sticker_audio_url ? String(r.sticker_audio_url) : null,
          isPinned: Boolean(r.is_pinned),
          createdAt: String(r.created_at || new Date().toISOString()),
        };
      })
    );
  }
  return map;
}

export function capHashtagsInText(raw: string, maxTags = 5): string {
  const seen = new Set<string>();
  return String(raw || '').replace(/#[\p{L}\p{N}_]+/gu, match => {
    const key = match.toLowerCase();
    if (seen.has(key)) return '';
    if (seen.size >= maxTags) return '';
    seen.add(key);
    return match;
  }).replace(/[ \t]{2,}/g, ' ').trim();
}

export function capTagTokens(rawTags: string, fallbackTags = '#LM', maxTags = 5): string {
  const tokens = String(rawTags || '').match(/#[\p{L}\p{N}_]+/gu) || [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of tokens) {
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
    if (out.length >= maxTags) break;
  }
  if (out.length === 0) return fallbackTags;
  return out.join(' ');
}

export function createNotification(params: {
  userId: string;
  actorId: string;
  type: 'follow' | 'react' | 'comment' | 'message';
  text: string;
  refTab: 'social' | 'videos' | 'chat' | 'profile' | 'live';
  refId?: string | null;
}) {
  if (!params.userId || !params.actorId || params.userId === params.actorId) return;
  const id = `n_${uuid().slice(0, 8)}`;
  db.prepare(`
    INSERT INTO notifications (id, user_id, actor_id, type, text, ref_tab, ref_id, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(id, params.userId, params.actorId, params.type, params.text, params.refTab, params.refId || null, new Date().toISOString());
  const actor = db.prepare('SELECT display_name, avatar_initials, avatar_url FROM users WHERE id = ?').get(params.actorId) as
    | { display_name?: string; avatar_initials?: string; avatar_url?: string | null }
    | undefined;
  broadcastToUsers([params.userId], 'notification:new', {
    id,
    userId: params.userId,
    actorId: params.actorId,
    actorName: actor?.display_name || 'LM',
    actorInitials: actor?.avatar_initials || 'LM',
    actorAvatarUrl: actor?.avatar_url || null,
    type: params.type,
    text: params.text,
    refTab: params.refTab,
    refId: params.refId || null,
  });
}

export function detectAudioMime(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.wav') return 'audio/wav';
  if (ext === '.mp4' || ext === '.m4a') return 'audio/mp4';
  if (ext === '.ogg' || ext === '.oga') return 'audio/ogg';
  if (ext === '.mp3') return 'audio/mpeg';
  return 'audio/webm';
}

export async function transcribeAudioFile(audioUrl: string): Promise<{ transcript: string; modelUsed: string } | null> {
  return transcribeAudioSmart(audioUrl);
}

export function isUserBlockedBy(ownerId: string, viewerId: string): boolean {
  if (!ownerId || !viewerId || ownerId === viewerId) return false;
  return Boolean(
    db.prepare('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').get(ownerId, viewerId)
  );
}
