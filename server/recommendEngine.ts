import { v4 as uuid } from 'uuid';
import { db } from './db.ts';

/**
 * 2026 LM Personalized Ranking & Interest Recommendation Engine
 * Inspired by TikTok For You & Instagram Ranking:
 * 1) Engagement Velocity (likes/reactions, comments, saves, shares, views)
 * 2) Social Graph & Creator Affinity (followed creators + creators you engage with frequently)
 * 3) Topic & Keyword Semantic Affinity (learns Arabic & English topics like technology, religion, cinema, design, sports, music)
 * 4) Exploration Interleaving (80% personalized / 20% discovery injection every 4th slot so feeds never stagnate!)
 */

const TOPIC_CLUSTERS: Record<string, string[]> = {
  technology: [
    'تقنية', 'تكنولوجيا', 'برمجة', 'ذكاء', 'اصطناعي', 'كمبيوتر', 'موبايل', 'تطبيق', 'كود', 'سيرفر', 'هندسة', 'مفتوحة', 'المصدر',
    'tech', 'ai', 'coding', 'software', 'app', 'llm', 'gemini', 'openai', 'dev', 'code', 'programming',
  ],
  religion: [
    'دين', 'ديني', 'إسلام', 'قرآن', 'صلاة', 'دعاء', 'أذكار', 'رمضان', 'مسجد', 'تأمل', 'إيمان', 'حكمة', 'تفسير', 'سنة', 'الله',
    'islam', 'quran', 'dua', 'faith', 'religion', 'prayer',
  ],
  cinema: [
    'سينما', 'تصوير', 'إضاءة', 'كاميرا', 'إخراج', 'عدسة', 'مونتاج', 'فيديو', 'فيلم', 'لقطة', 'استوديو', 'ألوان',
    'cinema', 'film', 'photo', 'camera', 'studio', 'video', 'lighting',
  ],
  design: [
    'تصميم', 'واجهة', 'إبداع', 'فن', 'فني', 'جرافيك', 'ألوان', 'خط', 'جمال', 'معماري', 'عمارة',
    'design', 'ui', 'ux', 'art', 'creative', 'minimal',
  ],
  music: [
    'موسيقى', 'أغنية', 'عود', 'بيانو', 'صوتيات', 'عزف', 'لحن', 'هدوء',
    'music', 'piano', 'oud', 'lofi', 'audio', 'sound', 'chill',
  ],
  lifestyle: [
    'القاهرة', 'النيل', 'قهوة', 'سفر', 'مدينة', 'صباح', 'ليل', 'سهرة', 'كواليس', 'يوميات', 'إسكندرية', 'مصر',
    'cairo', 'nile', 'travel', 'coffee', 'city', 'night', 'vlog',
  ],
  sports: [
    'رياضة', 'كرة', 'قدم', 'مباراة', 'تمرين', 'لياقة', 'جيم', 'بطولة',
    'sport', 'football', 'fitness', 'gym', 'match',
  ],
};

const STOP_WORDS = new Set([
  'في', 'من', 'على', 'إلى', 'عن', 'مع', 'هذا', 'هذه', 'التي', 'الذي', 'اللي', 'ده', 'دي', 'ما', 'لا', 'أن', 'إن', 'كان', 'كل', 'بعد', 'قبل', 'أو', 'ثم',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'you', 'your', 'just', 'now', 'into',
]);

export function extractKeywordsAndTopics(text: string): string[] {
  const clean = String(text || '').toLowerCase();
  if (!clean.trim()) return [];
  const tokens = new Set<string>();

  // 1. Extract explicit #hashtags
  const hashMatches = clean.match(/#[\p{L}\p{N}_]{2,32}/gu) || [];
  for (const h of hashMatches) {
    tokens.add(h);
    tokens.add(h.slice(1));
  }

  // 2. Match semantic topic clusters (Arabic & English)
  for (const [topic, vocab] of Object.entries(TOPIC_CLUSTERS)) {
    for (const term of vocab) {
      if (clean.includes(term)) {
        tokens.add(`topic:${topic}`);
        break;
      }
    }
  }

  // 3. Extract salient standalone words (>= 3 chars)
  const words = clean.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  for (const w of words) {
    if (w.length >= 3 && !STOP_WORDS.has(w)) {
      tokens.add(w);
      if (tokens.size >= 18) break;
    }
  }

  return Array.from(tokens).slice(0, 18);
}

export function recordUserInteraction(params: {
  userId?: string | null;
  targetType: 'post' | 'video' | 'live' | 'user' | 'story';
  targetId: string;
  authorId?: string | null;
  action: 'like' | 'react' | 'comment' | 'save' | 'share' | 'follow' | 'watch' | 'report' | 'not_interested';
  text?: string;
  weight?: number;
}) {
  if (!params.userId) return;
  const defaultWeights: Record<typeof params.action, number> = {
    like: 3,
    react: 3,
    comment: 4,
    save: 5,
    share: 4,
    follow: 6,
    watch: 1.5,
    report: -8,
    not_interested: -7,
  };
  const weight = params.weight ?? defaultWeights[params.action] ?? 2;
  const keywords = extractKeywordsAndTopics(params.text || '');
  try {
    db.prepare(`
      INSERT INTO user_interactions (id, user_id, target_type, target_id, author_id, action, keywords_json, weight)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      `ix_${uuid().slice(0, 10)}`,
      params.userId,
      params.targetType,
      params.targetId,
      params.authorId || null,
      params.action,
      JSON.stringify(keywords),
      weight
    );
  } catch {
    // never fail primary action due to analytics write
  }
}

export interface UserInterestProfile {
  followingSet: Set<string>;
  authorAffinity: Map<string, number>;
  keywordAffinity: Map<string, number>;
  watchedIds: Set<string>;
  topTopics: Array<{ keyword: string; score: number }>;
}

export function buildUserInterestProfile(userId?: string | null): UserInterestProfile {
  const followingSet = new Set<string>();
  const authorAffinity = new Map<string, number>();
  const keywordAffinity = new Map<string, number>();
  const watchedIds = new Set<string>();

  if (!userId) {
    return { followingSet, authorAffinity, keywordAffinity, watchedIds, topTopics: [] };
  }

  const followRows = db.prepare('SELECT following_id FROM user_follows WHERE follower_id = ?').all(userId) as Array<{
    following_id: string;
  }>;
  for (const r of followRows) followingSet.add(r.following_id);

  const ixRows = db.prepare(`
    SELECT target_id, action, author_id, keywords_json, weight
    FROM user_interactions
    WHERE user_id = ?
    ORDER BY rowid DESC
    LIMIT 240
  `).all(userId) as Array<{ target_id: string; action: string; author_id: string | null; keywords_json: string; weight: number }>;

  ixRows.forEach((row, idx) => {
    if (row.target_id && (row.action === 'watch' || row.action === 'like' || row.action === 'react' || row.action === 'save')) {
      watchedIds.add(row.target_id);
    }
    // Exponential recency decay so latest interests dominate smoothly
    const decay = Math.pow(0.985, idx);
    const w = Number(row.weight || 1) * decay;
    if (row.author_id) {
      authorAffinity.set(row.author_id, (authorAffinity.get(row.author_id) || 0) + w);
    }
    let kws: string[] = [];
    try {
      kws = JSON.parse(row.keywords_json || '[]');
    } catch {
      kws = [];
    }
    for (const kw of kws) {
      keywordAffinity.set(kw, (keywordAffinity.get(kw) || 0) + w);
    }
  });

  const topTopics = Array.from(keywordAffinity.entries())
    .filter(([, s]) => s > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([keyword, score]) => ({ keyword, score: Math.round(score * 10) / 10 }));

  return { followingSet, authorAffinity, keywordAffinity, watchedIds, topTopics };
}

export interface RankableItem {
  id: string;
  authorId: string;
  text: string;
  likes: number;
  comments: number;
  saves?: number;
  shares?: number;
  views?: number;
  recencyIndex: number; // 0 = newest
  isSensitive?: boolean;
  isOwnFresh?: boolean;
}

export interface RankFeedOptions {
  avoidTopId?: string | null;
}

const MAX_TRACK_ENTRIES = 3000;
const servedOwnFreshMap = new Map<string, number>();
const lastTopFeedMap = new Map<string, string>();

/**
 * Allows a user's brand-new post/video to appear #1 on initial feed load (with a 2.5s StrictMode grace window),
 * then automatically lets subsequent refreshes rotate naturally like major platforms.
 */
export function claimOwnFreshSlot(
  viewerId: string | null | undefined,
  itemId: string,
  createdAt: unknown,
  authorId?: string | null
): boolean {
  if (!viewerId) return false;
  if (authorId && authorId !== viewerId) return false;
  const createdStr = String(createdAt || '').trim();
  const isoStr = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(createdStr)
    ? `${createdStr.replace(' ', 'T')}Z`
    : createdStr;
  const createdMs = createdStr === 'الآن' ? Date.now() : Date.parse(isoStr);
  if (!Number.isFinite(createdMs) || Date.now() - createdMs > 20 * 60 * 1000) {
    return false;
  }
  const key = `${viewerId}::${itemId}`;
  const firstSeen = servedOwnFreshMap.get(key);
  const now = Date.now();
  if (!firstSeen) {
    if (servedOwnFreshMap.size >= MAX_TRACK_ENTRIES) servedOwnFreshMap.clear();
    servedOwnFreshMap.set(key, now);
    return true;
  }
  // Keep pinned within a brief 2.5s double-render grace window; after that, let feed rotate freely on refresh
  return now - firstSeen < 2500;
}

export function getLastTopFeedItem(channel: 'posts' | 'videos', viewerKey: string): string | null {
  return lastTopFeedMap.get(`${channel}:${viewerKey}`) || null;
}

export function rememberLastTopFeedItem(channel: 'posts' | 'videos', viewerKey: string, topId: string | undefined): void {
  if (!topId) return;
  if (lastTopFeedMap.size >= MAX_TRACK_ENTRIES) lastTopFeedMap.clear();
  lastTopFeedMap.set(`${channel}:${viewerKey}`, topId);
}

/**
 * Ranks items by Personalized Relevance + Engagement Velocity,
 * interleaves diverse exploration items every 4th slot (TikTok For You pattern),
 * keeps brand-new own items #1 once, and guarantees refreshes rotate different items to the top.
 */
export function rankFeedItems<T extends RankableItem>(
  items: T[],
  userId?: string | null,
  options?: RankFeedOptions
): T[] {
  if (items.length <= 1) return items;
  const profile = buildUserInterestProfile(userId);

  const scored = items.map(item => {
    const kws = extractKeywordsAndTopics(item.text);

    // 1. Compressed engagement velocity score so high-stat seeded items don't lock slot #1 forever
    const engagementRaw =
      Math.max(0, item.likes) * 2.0 +
      Math.max(0, item.comments) * 3.0 +
      Math.max(0, item.saves || 0) * 4.0 +
      Math.max(0, item.shares || 0) * 3.0 +
      Math.max(0, item.views || 0) * 0.012;
    const engagementScore = Math.log1p(engagementRaw) * 4.5;

    // 2. Social graph follow boost
    const followScore = profile.followingSet.has(item.authorId) ? 12 : 0;

    // 3. Creator affinity boost (capped so feed remains diverse)
    const rawAuthorAff = profile.authorAffinity.get(item.authorId) || 0;
    const authorScore = Math.max(-18, Math.min(20, rawAuthorAff * 2.0));

    // 4. Topic / Keyword interest match boost
    let topicScore = 0;
    for (const kw of kws) {
      const aff = profile.keywordAffinity.get(kw);
      if (aff) topicScore += kw.startsWith('topic:') ? aff * 2.2 : aff * 1.3;
    }
    topicScore = Math.max(-20, Math.min(24, topicScore));

    // 5. Freshness + Unseen Discovery priority
    const isUnseenOwnFresh = Boolean(item.isOwnFresh) && !profile.watchedIds.has(item.id);
    const freshnessScore = isUnseenOwnFresh ? 95 : Math.max(0, 12 - item.recencyIndex * 1.1);
    const unseenBoost = isUnseenOwnFresh ? 65 : profile.watchedIds.has(item.id) ? -32 : 28;

    // 6. Wide stochastic rotation factor so every refresh surfaces different creators & videos
    const jitter = Math.random() * 38;

    // 7. Mild penalty for sensitive items in default ranking (still accessible behind blur!)
    const sensitiveAdj = item.isSensitive ? -8 : 0;

    const total =
      engagementScore + followScore + authorScore + topicScore + freshnessScore + unseenBoost + jitter + sensitiveAdj;
    const isDiscoveryCandidate =
      !isUnseenOwnFresh && !profile.followingSet.has(item.authorId) && rawAuthorAff <= 0 && topicScore <= 2;

    return { item, total, isDiscoveryCandidate, engagementScore, isUnseenOwnFresh };
  });

  scored.sort((a, b) => b.total - a.total);

  // Separate personalized primary stream & discovery pool for balanced TikTok exploration mixing
  const primary = scored.filter(s => !s.isDiscoveryCandidate);
  const discovery = scored
    .filter(s => s.isDiscoveryCandidate)
    .sort((a, b) => (b.engagementScore * 0.4 + Math.random() * 34) - (a.engagementScore * 0.4 + Math.random() * 34));

  let result: T[];
  if (primary.length === 0 || discovery.length === 0) {
    result = scored.map(s => s.item);
  } else {
    const mixed: T[] = [];
    let pIdx = 0;
    let dIdx = 0;
    let lastAuthor: string | null = null;

    while (pIdx < primary.length || dIdx < discovery.length) {
      // Inject a diverse discovery item every 4th slot
      const shouldInjectDiscovery = mixed.length > 0 && mixed.length % 4 === 3 && dIdx < discovery.length;
      if (shouldInjectDiscovery) {
        const pick = discovery[dIdx++];
        mixed.push(pick.item);
        lastAuthor = pick.item.authorId;
        continue;
      }

      if (pIdx < primary.length) {
        // Soft diversity check: avoid placing same creator back-to-back if another strong item is right next
        if (lastAuthor && primary[pIdx].item.authorId === lastAuthor && pIdx + 1 < primary.length) {
          const swap = primary[pIdx + 1];
          primary[pIdx + 1] = primary[pIdx];
          primary[pIdx] = swap;
        }
        const pick = primary[pIdx++];
        mixed.push(pick.item);
        lastAuthor = pick.item.authorId;
      } else if (dIdx < discovery.length) {
        const pick = discovery[dIdx++];
        mixed.push(pick.item);
        lastAuthor = pick.item.authorId;
      }
    }
    result = mixed;
  }

  // Deterministic anti-repeat guard: unless top item is a brand-new own publish, never show the exact same #1 on consecutive refreshes
  const avoidId = options?.avoidTopId;
  const topEntry = result.length > 1 ? scored.find(s => s.item.id === result[0].id) : undefined;
  if (avoidId && result.length > 1 && result[0].id === avoidId && !topEntry?.isUnseenOwnFresh) {
    const swapIdx = 1 + Math.floor(Math.random() * Math.min(3, result.length - 1));
    const tmp = result[0];
    result[0] = result[swapIdx];
    result[swapIdx] = tmp;
  }

  return result;
}

export const LICENSED_MUSIC_LIBRARY = [
  {
    id: 'm_night_piano',
    title: 'هدوء الليل — بيانو سينمائي',
    artist: 'LM Studio',
    mood: 'هادئ',
    durationSec: 12,
    license: 'CC0',
    accent: '#FBBF24',
    url: '/uploads/music/night_piano.wav',
  },
  {
    id: 'm_nile_oud',
    title: 'نسيم النيل — عود وإيقاع شرقي',
    artist: 'LM Studio',
    mood: 'شرقي',
    durationSec: 12,
    license: 'CC0',
    accent: '#F59E0B',
    url: '/uploads/music/nile_oud.wav',
  },
  {
    id: 'm_morning_lofi',
    title: 'قهوة الصباح — Lo-Fi دافئ',
    artist: 'LM Studio',
    mood: 'لو-فاي',
    durationSec: 12,
    license: 'CC0',
    accent: '#34D399',
    url: '/uploads/music/morning_lofi.wav',
  },
  {
    id: 'm_cinema_horizon',
    title: 'أفق سينمائي — أوركسترا عميقة',
    artist: 'LM Studio',
    mood: 'سينمائي',
    durationSec: 12,
    license: 'CC0',
    accent: '#FB7185',
    url: '/uploads/music/cinema_horizon.wav',
  },
  {
    id: 'm_acoustic_guitar',
    title: 'غروب هادئ — جيتار أكوستيك',
    artist: 'LM Studio',
    mood: 'أكوستيك',
    durationSec: 12,
    license: 'CC0',
    accent: '#F97316',
    url: '/uploads/music/acoustic_guitar.wav',
  },
  {
    id: 'm_city_pulse',
    title: 'نبض المدينة — Synthwave 120',
    artist: 'LM Studio',
    mood: 'إيقاعي',
    durationSec: 12,
    license: 'CC0',
    accent: '#FF2D55',
    url: '/uploads/music/city_pulse.wav',
  },
  {
    id: 'm_desert_ney',
    title: 'ناي الصحراء — عزف روحي',
    artist: 'LM Studio',
    mood: 'شرقي',
    durationSec: 12,
    license: 'CC0',
    accent: '#EAB308',
    url: '/uploads/music/desert_ney.wav',
  },
  {
    id: 'm_jazz_cafe',
    title: 'مقهى المساء — جاز كلاسيكي',
    artist: 'LM Studio',
    mood: 'جاز',
    durationSec: 12,
    license: 'CC0',
    accent: '#10B981',
    url: '/uploads/music/jazz_cafe.wav',
  },
  {
    id: 'm_trap_beat',
    title: 'استوديو 808 — إيقاع عصري',
    artist: 'LM Studio',
    mood: 'إيقاعي',
    durationSec: 12,
    license: 'CC0',
    accent: '#EF4444',
    url: '/uploads/music/trap_beat.wav',
  },
  {
    id: 'm_calm_serenity',
    title: 'مطر وسكينة — أجواء طبيعية',
    artist: 'LM Studio',
    mood: 'هادئ',
    durationSec: 12,
    license: 'CC0',
    accent: '#A1A1AA',
    url: '/uploads/music/calm_serenity.wav',
  },
];
