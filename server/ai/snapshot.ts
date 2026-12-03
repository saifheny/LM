import { db } from '../db.ts';
import { backfillAgentProfiles, TEMPERAMENT_GUIDES, type AgentTemperament } from '../autonomousAgents.ts';
import { searchPostIdsFts, searchUserIdsFts } from '../ftsSearch.ts';
import { LICENSED_MUSIC_LIBRARY } from '../recommendEngine.ts';
import { expandMusicSearchTerms, fetchItunesMusicFree } from '../services/musicCatalog.ts';
import { identifySongSmart } from '../aiAgentEngine.ts';
import { getAiPermissions } from './permissions.ts';

export interface PlatformSearchCard {
  id: string;
  kind: 'post' | 'video' | 'track' | 'user' | 'chat' | 'live';
  title: string;
  subtitle?: string;
  snippet?: string;
  mediaUrl?: string | null;
  audioUrl?: string | null;
  audioTitle?: string | null;
  avatarUrl?: string | null;
  targetTab: 'social' | 'videos' | 'chat' | 'profile' | 'live';
  targetId: string;
  createdAt?: string;
}

const SEARCH_STOP_WORDS_RX =
  /^(?:هل|ممكن|قولي|تقولي|ابحث|دور|فحص|فتش|هات|وريني|شوف|في|فيه|فى|على|عن|من|الى|إلى|لـ|الـ|هذا|هذه|ده|دي|هنا|المنصة|منصة|المجتمع|النبض|نبض|الدردشة|دردشة|شخص|موجود|موجودة|موجوده|موفر|متوفر|متاح|تقدر|تعرف|ايه|إيه|هو|هي|عندكم|عندنا|عندي|عندك|ليا|لي|أغنية|اغنية|أغاني|اغاني|تراك|مقطع|فويس|صوت|منشور|منشورات|المنشورات|بوست|بوستات|البوستات|مكتبة|مكتبه|المكتبة|موسيقى|الموسيقى|فيديو|مباشر|بث|لايف|حساب|ملف)$/i;

export type PlatformSearchScope = 'posts_only' | 'library_only' | 'both';

export function detectPlatformSearchScope(rawQuery: string): PlatformSearchScope {
  const q = (rawQuery || '').trim();
  const wantsPosts = /(?:في\s*(?:ال)?(?:منشورات|بوستات|المجتمع|نبض|فيديوهات|بث|لايف)|(?:^|\s)(?:منشورات|بوستات|في المجتمع|في نبض)(?:\s|$))/i.test(q);
  const wantsLibrary = /(?:في\s*(?:ال)?مكتبة|مكتبة\s*(?:الموسيقى|الأغاني|LM)|(?:^|\s)المكتبة(?:\s|$))/i.test(q);
  if (wantsPosts && !wantsLibrary) return 'posts_only';
  if (wantsLibrary && !wantsPosts) return 'library_only';
  return 'both';
}

export function extractPlatformSearchKeywords(rawPrompt: string): { terms: string[]; expandedMusicTerms: string[] } {
  const clean = (rawPrompt || '')
    .replace(/[؟?!.,،؛:"«»()\[\]@]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return { terms: [], expandedMusicTerms: [] };

  const tokens = clean
    .split(/\s+/)
    .map(tok => tok.replace(/^و(?=[أ-ي]{3,})/, '').replace(/^ل(?=[أ-ي]{3,})/, '').trim())
    .filter(tok => tok.length >= 2 && !SEARCH_STOP_WORDS_RX.test(tok));

  const phrase = tokens.join(' ').trim();
  const terms = Array.from(new Set([phrase, ...tokens].filter(t => t.length >= 2))).slice(0, 6);
  const expandedMusicTerms = Array.from(
    new Set([...expandMusicSearchTerms(phrase), ...tokens.flatMap(t => expandMusicSearchTerms(t))])
  ).slice(0, 5);
  return { terms, expandedMusicTerms };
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
        WHERE m.conversation_id = ? AND (m.ai_private_for_user_id IS NULL OR m.ai_private_for_user_id = ?)
        ORDER BY m.rowid DESC LIMIT 8
      `)
      .all(cid, actorUserId) as Array<{ sender_id: string; content: string; transcript?: string | null; created_at: string; display_name?: string }>;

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
 * Full async multi-surface LM platform search covering:
 * posts (+ audio/music/transcript/media summaries), short_videos (+ tags/transcripts/summaries),
 * comments, user_audio_tracks, live_rooms, scoped DMs/groups, users, AND live music catalog!
 */
export async function toolSearchPlatformDeepAsync(
  actorUserId: string,
  rawQuery: string,
  options: { allowChatSearch?: boolean; includeMusicCatalog?: boolean; searchScope?: PlatformSearchScope } = {}
): Promise<{
  summaryText: string;
  cards: PlatformSearchCard[];
  topUserId?: string;
  topPostId?: string;
  topUserName?: string;
}> {
  const { terms, expandedMusicTerms } = extractPlatformSearchKeywords(rawQuery);
  const searchTerms = Array.from(new Set([...terms, ...expandedMusicTerms])).slice(0, 6);
  if (searchTerms.length === 0) {
    return { summaryText: '', cards: [] };
  }

  const scope: PlatformSearchScope = options.searchScope || detectPlatformSearchScope(rawQuery);
  const primaryClean = searchTerms[0];
  const cards: PlatformSearchCard[] = [];
  const seenCardKeys = new Set<string>();
  const pushCard = (c: PlatformSearchCard) => {
    const k = `${c.kind}:${c.targetId}`;
    if (seenCardKeys.has(k) || cards.length >= 8) return;
    seenCardKeys.add(k);
    cards.push(c);
  };

  const parts: string[] = [];
  if (scope === 'posts_only') {
    parts.push('[نطاق البحث المطلوب: في منشورات المجتمع ونبض فقط — اعرض نتائج المنشورات المرفوعة نفسها ولا تخلط نتائج مكتبة الموسيقى]');
  } else if (scope === 'library_only') {
    parts.push('[نطاق البحث المطلوب: في مكتبة موسيقى LM فقط]');
  }

  const queryPostSql = () => {
    const postWhereClauses = searchTerms
      .map(
        () =>
          `(LOWER(COALESCE(p.content,'')) LIKE ? OR LOWER(COALESCE(p.topic,'')) LIKE ? OR LOWER(COALESCE(p.music_title,'')) LIKE ? OR LOWER(COALESCE(p.music_transcript,'')) LIKE ? OR LOWER(COALESCE(p.media_summary,'')) LIKE ? OR LOWER(COALESCE(u.display_name,'')) LIKE ? OR LOWER(COALESCE(u.username,'')) LIKE ? OR LOWER(COALESCE(s.title,'')) LIKE ? OR LOWER(COALESCE(s.artist,'')) LIKE ?)`
      )
      .join(' OR ');
    const postParams = searchTerms.flatMap(t => {
      const l = `%${t.toLowerCase()}%`;
      return [l, l, l, l, l, l, l, l, l];
    });
    return db
      .prepare(
        `
        SELECT p.id, p.user_id, p.content, p.media_url, p.media_urls_json, p.music_url, p.music_title,
               p.music_transcript, p.likes_count, p.comments_count, p.created_at,
               u.display_name, u.username, u.avatar_url,
               s.title AS song_title, s.artist AS song_artist
        FROM posts p
        JOIN users u ON p.user_id = u.id
        LEFT JOIN audio_song_ids s ON (s.url = p.music_url OR s.url = p.media_url) AND s.status = 'found'
        WHERE ${postWhereClauses}
        ORDER BY p.rowid DESC
        LIMIT 6
      `
      )
      .all(...postParams) as Array<Record<string, unknown>>;
  };

  let matchedPosts: Array<Record<string, unknown>> = [];
  if (scope !== 'library_only') {
    // 1. Search Community Posts (and lazily fingerprint up to 3 recent unindexed audio/video posts when needed)
    matchedPosts = queryPostSql();
    if (matchedPosts.length === 0) {
      const unindexedAudioPosts = db
        .prepare(
          `
          SELECT COALESCE(p.music_url, p.media_url) AS src_url, p.id
          FROM posts p
          LEFT JOIN audio_song_ids s ON (s.url = p.music_url OR s.url = p.media_url)
          WHERE (p.music_url IS NOT NULL OR LOWER(COALESCE(p.media_url,'')) LIKE '%.mp4%' OR LOWER(COALESCE(p.media_url,'')) LIKE '%.mp3%')
            AND s.url IS NULL
          ORDER BY p.rowid DESC
          LIMIT 3
        `
        )
        .all() as Array<{ id: string; src_url?: string | null }>;
      if (unindexedAudioPosts.length > 0) {
        await Promise.all(
          unindexedAudioPosts
            .filter(r => Boolean(r.src_url))
            .map(r => identifySongSmart(String(r.src_url)).catch(() => null))
        );
        matchedPosts = queryPostSql();
      }
    }

    if (matchedPosts.length > 0) {
      parts.push(
        '[منشورات وملفات صوتية مطابقة في المجتمع]:\n' +
          matchedPosts
            .map(p => {
              const bodyTxt = String(p.content || p.music_transcript || '').trim();
              const thumb = (() => {
                try {
                  const arr = JSON.parse(String(p.media_urls_json || '[]')) as string[];
                  return arr[0] || (p.media_url ? String(p.media_url) : null);
                } catch {
                  return p.media_url ? String(p.media_url) : null;
                }
              })();
              const detectedSongTitle = p.song_title
                ? `${p.song_artist ? `${p.song_artist} - ` : ''}${p.song_title}`
                : p.music_title
                  ? String(p.music_title)
                  : null;
              pushCard({
                id: `card_post_${p.id}`,
                kind: 'post',
                title: detectedSongTitle ? `${p.display_name || 'منشور'} · ${detectedSongTitle}` : String(p.display_name || 'منشور بالمجتمع'),
                subtitle: p.song_title
                  ? `🎵 ${p.song_title}${p.song_artist ? ` - ${p.song_artist}` : ''} · منشور في المجتمع`
                  : p.music_title
                    ? `🎵 ${p.music_title} · منشور في المجتمع`
                    : `@${String(p.username || '')} · منشور في المجتمع`,
                snippet: bodyTxt.slice(0, 120) || String(p.music_transcript || 'منشور في المجتمع').slice(0, 120),
                mediaUrl: thumb,
                audioUrl: p.music_url ? String(p.music_url) : null,
                audioTitle: detectedSongTitle,
                avatarUrl: p.avatar_url ? String(p.avatar_url) : null,
                targetTab: 'social',
                targetId: String(p.id),
                createdAt: String(p.created_at || ''),
              });
              return `• postId=${p.id} — ${p.display_name}: "${bodyTxt.slice(0, 110)}"${detectedSongTitle ? ` [الأغنية/الصوت: ${detectedSongTitle}]` : ''}${p.music_transcript ? ` [تفريغ: "${String(p.music_transcript).slice(0, 80)}"]` : ''}`;
            })
            .join('\n')
      );
    }

    // 2. Search Pulse Short Videos (+ identified songs via audio_song_ids)
    const vidWhere = searchTerms
      .map(
        () =>
          `(LOWER(COALESCE(v.title,'')) LIKE ? OR LOWER(COALESCE(v.description,'')) LIKE ? OR LOWER(COALESCE(v.tags,'')) LIKE ? OR LOWER(COALESCE(v.audio_title,'')) LIKE ? OR LOWER(COALESCE(v.audio_transcript,'')) LIKE ? OR LOWER(COALESCE(v.video_summary,'')) LIKE ? OR LOWER(COALESCE(u.display_name,'')) LIKE ? OR LOWER(COALESCE(sv.title,'')) LIKE ? OR LOWER(COALESCE(sv.artist,'')) LIKE ?)`
      )
      .join(' OR ');
    const vidParams = searchTerms.flatMap(t => {
      const l = `%${t.toLowerCase()}%`;
      return [l, l, l, l, l, l, l, l, l];
    });
    const matchedVideos = db
      .prepare(
        `
        SELECT v.id, v.title, v.description, v.tags, v.audio_title, v.audio_url, v.poster_url, v.video_url,
               v.audio_transcript, v.created_at, u.display_name, u.username, u.avatar_url,
               sv.title AS song_title, sv.artist AS song_artist
        FROM short_videos v
        JOIN users u ON v.user_id = u.id
        LEFT JOIN audio_song_ids sv ON (sv.url = v.audio_url OR sv.url = v.video_url) AND sv.status = 'found'
        WHERE ${vidWhere}
        ORDER BY v.rowid DESC
        LIMIT 4
      `
      )
      .all(...vidParams) as Array<Record<string, unknown>>;

    if (matchedVideos.length > 0) {
      parts.push(
        '[فيديوهات نبض المطابقة]:\n' +
          matchedVideos
            .map(v => {
              const detectedSong = v.song_title
                ? `${v.song_artist ? `${v.song_artist} - ` : ''}${v.song_title}`
                : v.audio_title
                  ? String(v.audio_title)
                  : null;
              pushCard({
                id: `card_vid_${v.id}`,
                kind: 'video',
                title: String(v.title || 'فيديو نبض').slice(0, 72),
                subtitle: `${v.display_name} · نبض${detectedSong ? ` · ${detectedSong}` : ''}`,
                snippet: String(v.description || v.audio_transcript || '').slice(0, 100),
                mediaUrl: v.poster_url ? String(v.poster_url) : null,
                audioUrl: v.audio_url ? String(v.audio_url) : null,
                audioTitle: detectedSong,
                avatarUrl: v.avatar_url ? String(v.avatar_url) : null,
                targetTab: 'videos',
                targetId: String(v.id),
                createdAt: String(v.created_at || ''),
              });
              return `• videoId=${v.id} — ${v.display_name}: "${String(v.title || '').slice(0, 90)}"${detectedSong ? ` [الصوت: ${detectedSong}]` : ''}`;
            })
            .join('\n')
      );
    }
  }

  // 3. Search Uploaded User Audio & Voice Tracks (incl. Shazam-detected title/artist)
  const trackWhere = searchTerms
    .map(() => `(LOWER(COALESCE(t.title,'')) LIKE ? OR LOWER(COALESCE(u.display_name,'')) LIKE ? OR LOWER(COALESCE(st.title,'')) LIKE ? OR LOWER(COALESCE(st.artist,'')) LIKE ?)`)
    .join(' OR ');
  const trackParams = searchTerms.flatMap(t => {
    const l = `%${t.toLowerCase()}%`;
    return [l, l, l, l];
  });
  const matchedUserTracks = db
    .prepare(
      `
      SELECT t.id, t.title, t.url, t.kind, t.created_at, u.display_name, u.avatar_url,
             st.title AS song_title, st.artist AS song_artist,
             (SELECT p.id FROM posts p WHERE p.music_url = t.url ORDER BY p.rowid DESC LIMIT 1) AS linked_post_id
      FROM user_audio_tracks t
      LEFT JOIN users u ON t.user_id = u.id
      LEFT JOIN audio_song_ids st ON st.url = t.url AND st.status = 'found'
      WHERE ${trackWhere}
      ORDER BY t.rowid DESC
      LIMIT 4
    `
    )
    .all(...trackParams) as Array<Record<string, unknown>>;

  const visibleUserTracks =
    scope === 'posts_only'
      ? matchedUserTracks.filter(tr => Boolean(tr.linked_post_id))
      : scope === 'library_only'
        ? matchedUserTracks.filter(tr => !tr.linked_post_id)
        : matchedUserTracks;

  if (visibleUserTracks.length > 0) {
    parts.push(
      '[مقاطع صوتية مرفوعة على المنصة]:\n' +
        visibleUserTracks
          .map(tr => {
            const linkedPostId = tr.linked_post_id ? String(tr.linked_post_id) : null;
            const songLabel = tr.song_title
              ? `${tr.song_artist ? `${tr.song_artist} - ` : ''}${tr.song_title}`
              : String(tr.title || 'مقطع صوتي');
            pushCard({
              id: `card_utrk_${tr.id}`,
              kind: linkedPostId ? 'post' : 'track',
              title: songLabel,
              subtitle: `${tr.display_name || 'عضو'} · ${String(tr.kind) === 'voice' ? 'تسجيل صوتي' : 'مرفوع على LM'}`,
              audioUrl: String(tr.url || ''),
              audioTitle: songLabel,
              avatarUrl: tr.avatar_url ? String(tr.avatar_url) : null,
              targetTab: linkedPostId ? 'social' : 'videos',
              targetId: linkedPostId || String(tr.id),
              createdAt: String(tr.created_at || ''),
            });
            return `• trackId=${tr.id}: "${songLabel}" (${tr.display_name || 'مستخدم'})${linkedPostId ? ` — مرتبط بالمنشور ${linkedPostId}` : ''}`;
          })
          .join('\n')
    );
  }

  // 4. Search Scoped DMs / Groups (strictly accessible to actorUserId, skipping live/users when posts_only/library_only needs tight focus)
  if (scope !== 'library_only' && options.allowChatSearch) {
    for (const term of searchTerms.slice(0, 2)) {
      const chatHits = toolSearchMyChats(actorUserId, term);
      if (chatHits.matches.length > 0) {
        parts.push(`[نتائج من دردشاتك الخاصة والمجموعات]:\n${chatHits.summaryText}`);
        for (const m of chatHits.matches.slice(0, 2)) {
          const last = m.recentMessages[m.recentMessages.length - 1];
          pushCard({
            id: `card_chat_${m.convId}`,
            kind: 'chat',
            title: m.title,
            subtitle: m.type === 'dm' ? 'محادثة خاصة' : 'مجموعة',
            snippet: last ? `${last.sender}: ${last.text.slice(0, 95)}` : '',
            targetTab: 'chat',
            targetId: m.convId,
            createdAt: last?.createdAt,
          });
        }
        break;
      }
    }
  }

  let userHits: Array<{
    id: string;
    username: string;
    display_name: string;
    bio?: string;
    avatar_url?: string | null;
    followers_count: number;
  }> = [];

  if (scope !== 'library_only') {
    // 5. Search Live Rooms & Users/Creators
    const liveWhere = searchTerms.map(() => `(LOWER(r.title) LIKE ? OR LOWER(r.category) LIKE ? OR LOWER(u.display_name) LIKE ?)`).join(' OR ');
    const liveParams = searchTerms.flatMap(t => {
      const l = `%${t.toLowerCase()}%`;
      return [l, l, l];
    });
    const liveHits = db
      .prepare(
        `
        SELECT r.id, r.title, r.category, r.viewers_count, u.display_name, u.avatar_url
        FROM live_rooms r JOIN users u ON r.host_id = u.id
        WHERE r.is_active = 1 AND (${liveWhere})
        ORDER BY r.viewers_count DESC LIMIT 3
      `
      )
      .all(...liveParams) as Array<Record<string, unknown>>;
    if (liveHits.length > 0) {
      parts.push(
        '[غرف بث مباشر مطابقة]:\n' +
          liveHits
            .map(r => {
              pushCard({
                id: `card_live_${r.id}`,
                kind: 'live',
                title: String(r.title),
                subtitle: `بث مباشر · ${r.display_name} (${r.viewers_count} مشاهد)`,
                avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
                targetTab: 'live',
                targetId: String(r.id),
              });
              return `• liveId=${r.id}: "${r.title}" — ${r.display_name}`;
            })
            .join('\n')
      );
    }

    const userLike = `%${primaryClean.toLowerCase()}%`;
    userHits = db
      .prepare(
        `
        SELECT id, username, display_name, bio, avatar_url, followers_count
        FROM users
        WHERE id != 'lm_ai' AND (LOWER(display_name) LIKE ? OR LOWER(username) LIKE ? OR LOWER(COALESCE(bio,'')) LIKE ?)
        ORDER BY followers_count DESC LIMIT 3
      `
      )
      .all(userLike, userLike, userLike) as typeof userHits;
    if (userHits.length > 0) {
      parts.push(
        '[حسابات مطابقة على المنصة]:\n' +
          userHits
            .map(u => {
              pushCard({
                id: `card_user_${u.id}`,
                kind: 'user',
                title: u.display_name,
                subtitle: `@${u.username} · ${u.followers_count} متابع`,
                snippet: (u.bio || '').slice(0, 100),
                avatarUrl: u.avatar_url || null,
                targetTab: 'profile',
                targetId: u.id,
              });
              return `• ${u.display_name} (@${u.username}, userId=${u.id})`;
            })
            .join('\n')
      );
    }
  }

  // 6. Search Live Music Catalog (Studio CC0 + Apple iTunes AR/EN hits) ONLY when not restricted to posts_only!
  if (scope !== 'posts_only' && (scope === 'library_only' || options.includeMusicCatalog)) {
    const studioMatches = LICENSED_MUSIC_LIBRARY.filter(t =>
      searchTerms.some(q => `${t.title} ${t.artist} ${t.mood}`.toLowerCase().includes(q.toLowerCase()))
    ).slice(0, 3);
    const itunesQuery = expandedMusicTerms.find(t => /[a-z]/i.test(t)) || expandedMusicTerms[0] || primaryClean;
    const isArMusic = /[\u0600-\u06FF]|amr diab|sherine|tamer|elissa|nancy|kfoury|hamaki|fairuz|kalth|halim|saher/i.test(
      `${rawQuery} ${itunesQuery}`
    );
    const itunesHits = await fetchItunesMusicFree(itunesQuery, isArMusic ? 'arabic' : 'foreign', 4);
    const catalogTracks = [...studioMatches.map(s => ({ ...s, category: 'studio' as const, isUserTrack: false, kind: 'studio' as const })), ...itunesHits].slice(0, 4);
    if (catalogTracks.length > 0) {
      parts.push(
        '[أغانٍ متاحة في مكتبة موسيقى LM (يمكن تشغيلها فورًا داخل المحادثة)]:\n' +
          catalogTracks
            .map(tr => {
              pushCard({
                id: `card_cat_${tr.id}`,
                kind: 'track',
                title: tr.title,
                subtitle: `${tr.artist} · مكتبة موسيقى LM`,
                mediaUrl: 'artworkUrl' in tr ? tr.artworkUrl || null : null,
                audioUrl: tr.url,
                audioTitle: `${tr.title} — ${tr.artist}`,
                targetTab: 'social',
                targetId: String(tr.id),
              });
              return `• ${tr.title} — ${tr.artist} (مكتبة موسيقى LM، متاحة للتشغيل مباشرة)`;
            })
            .join('\n')
      );
    }
  }

  const summaryText =
    parts.length > 0
      ? parts.join('\n\n')
      : `تم البحث في منشورات المجتمع ونبض والملفات الصوتية والحسابات عن "${primaryClean}" ولم توجد عناصر منشورة مطابقة حاليًا.`;

  return {
    summaryText,
    cards,
    topUserId: userHits[0]?.id,
    topUserName: userHits[0]?.display_name,
    topPostId: matchedPosts[0]?.id ? String(matchedPosts[0].id) : undefined,
  };
}

/**
 * Synchronous Scoped Read Tool #2 wrapper for instant rule lookups.
 */
export function toolSearchPlatform(query: string): { summaryText: string; topUserId?: string; topPostId?: string; topUserName?: string } {
  const { terms } = extractPlatformSearchKeywords(query);
  const clean = (terms[0] || query || '').replace(/^@/, '').trim();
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
            `SELECT p.id, p.content, p.music_title, p.music_transcript, p.likes_count, p.comments_count, p.created_at, u.display_name, u.id as author_id
             FROM posts p JOIN users u ON p.user_id = u.id
             WHERE p.id IN (${ftsPostIds.map(() => '?').join(',')})
             ORDER BY p.rowid DESC LIMIT 6`
          )
          .all(...ftsPostIds) as Array<{
          id: string;
          content: string;
          music_title?: string | null;
          music_transcript?: string | null;
          likes_count: number;
          comments_count: number;
          created_at: string;
          display_name: string;
          author_id: string;
        }>)
      : (db
          .prepare(`
            SELECT p.id, p.content, p.music_title, p.music_transcript, p.likes_count, p.comments_count, p.created_at, u.display_name, u.id as author_id
            FROM posts p JOIN users u ON p.user_id = u.id
            WHERE LOWER(p.content) LIKE ? OR LOWER(COALESCE(p.music_title,'')) LIKE ? OR LOWER(COALESCE(p.music_transcript,'')) LIKE ? OR LOWER(u.display_name) LIKE ? OR LOWER(u.username) LIKE ?
            ORDER BY p.rowid DESC LIMIT 6
          `)
          .all(like, like, like, like, like) as Array<{
          id: string;
          content: string;
          music_title?: string | null;
          music_transcript?: string | null;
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
        posts.map(p => `• postId=${p.id} — ${p.display_name}: "${p.content.slice(0, 130)}"${p.music_title ? ` [صوت: ${p.music_title}]` : ''} (إعجاب: ${p.likes_count}, تعليقات: ${p.comments_count})`).join('\n')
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
      '[هوية المستخدم الحالي على منصة LM (لا تفتتح الرد بـ "أهلاً يا..." أو "نورت منصة LM" — جاوب مباشرة!)]:',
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
          WHERE m.conversation_id = ? AND (m.ai_private_for_user_id IS NULL OR m.ai_private_for_user_id = ?)
          ORDER BY m.rowid DESC LIMIT 2
        `)
        .all(cid, actorUserId) as Array<{ sender_id: string; content?: string; transcript?: string | null; display_name?: string }>;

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
