import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { db } from '../db.ts';
import { buildUserInterestProfile, LICENSED_MUSIC_LIBRARY, recordUserInteraction } from '../recommendEngine.ts';
import { formatLmAudioTitle, getTop5TrendingHashtags } from '../aiAgentEngine.ts';
import { computePostPositiveEngagement, computeSensitiveReportThreshold, isContentSensitive } from '../moderation.ts';
import { broadcast } from '../services/realtime.ts';
import {
  capHashtagsInText,
  getActiveStoryUserSet,
  getMutualFollowSet,
  getReportCountsMap,
  getUserOrNull,
  loadFeedPreviewCommentsMap,
  loadQuotedPostMap,
  reportLimiter,
} from '../services/common.ts';

export function createMusicRouter(): Router {
  const router = Router();

  // ============================================================
  // LICENSED ROYALTY-FREE MUSIC, FREE ITUNES AR/EN SONGS, AI RECOMMENDATIONS & REPORTS
  // ============================================================
  type MusicCatalogTrack = {
    id: string;
    title: string;
    artist: string;
    mood: string;
    category: 'studio' | 'arabic' | 'foreign' | 'quran' | 'user';
    durationSec: number;
    license: string;
    accent: string;
    artworkUrl?: string | null;
    isUserTrack: boolean;
    kind: 'voice' | 'upload' | 'studio' | 'catalog';
    url: string;
  };

  const itunesMusicCache = new Map<string, { expiresAt: number; tracks: MusicCatalogTrack[] }>();
  const quranSurahCache = new Map<string, { expiresAt: number; tracks: MusicCatalogTrack[] }>();
  const ARABIC_CHAR_RX = /[\u0600-\u06FF]/;

  const ARABIC_ARTIST_SEEDS = [
    'Amr Diab', 'Sherine Abdel Wahab', 'Tamer Hosny', 'Cairokee', 'Wegz', 'Marwan Pablo',
    'Elissa', 'Fairuz', 'Nancy Ajram', 'Wael Kfoury', 'Assala Nasri', 'Mohamed Hamaki',
    'Tamer Ashour', 'Angham', 'Ramy Sabry', 'Bahaa Sultan', 'Hussain Al Jassmi',
    'Majid Al Mohandis', 'Kadim Al Sahir', 'Ragheb Alama', 'George Wassouf',
    'Umm Kulthum', 'Abdel Halim Hafez', 'Massar Egbari', 'Afroto', 'Ahmed Saad',
    'Marwan Moussa', 'Nawal El Zoghbi', 'Carole Samaha', 'Myriam Fares', 'Fadl Shaker',
  ];

  const FOREIGN_ARTIST_SEEDS = [
    'The Weeknd', 'Billie Eilish', 'Coldplay', 'Imagine Dragons', 'Kendrick Lamar',
    'Travis Scott', 'Taylor Swift', 'Dua Lipa', 'Ed Sheeran', 'Arctic Monkeys',
    'Lana Del Rey', 'Drake', 'Adele', 'Post Malone', 'Bad Bunny', 'Sia',
    'Daft Punk', 'Bruno Mars', 'Linkin Park', 'Eminem', 'SZA', 'Tame Impala',
    'Hans Zimmer', 'Sam Smith', 'Hozier', 'Stromae', 'Indila', 'David Guetta',
  ];

  const QURAN_RECITERS = [
    { id: 'ar.alafasy', name: 'مشاري راشد العفاسي' },
    { id: 'ar.husary', name: 'محمود خليل الحصري' },
    { id: 'ar.minshawi', name: 'محمد صديق المنشاوي' },
    { id: 'ar.abdulbasitmurattal', name: 'عبد الباسط عبد الصمد' },
    { id: 'ar.mahermuaiqly', name: 'ماهر المعيقلي' },
    { id: 'ar.shaatree', name: 'أبو بكر الشاطري' },
  ];

  const QURAN_SURAH_INDEX: Array<{ num: number; name: string; keywords: string[] }> = [
    { num: 1, name: 'الفاتحة', keywords: ['الفاتحة', 'الحمد'] },
    { num: 2, name: 'البقرة', keywords: ['البقرة', 'الكرسي', 'آية الكرسي'] },
    { num: 3, name: 'آل عمران', keywords: ['آل عمران', 'عمران'] },
    { num: 12, name: 'يوسف', keywords: ['يوسف'] },
    { num: 18, name: 'الكهف', keywords: ['الكهف'] },
    { num: 19, name: 'مريم', keywords: ['مريم'] },
    { num: 20, name: 'طه', keywords: ['طه'] },
    { num: 24, name: 'النور', keywords: ['النور'] },
    { num: 36, name: 'يس', keywords: ['يس', 'ياسين'] },
    { num: 55, name: 'الرحمن', keywords: ['الرحمن'] },
    { num: 56, name: 'الواقعة', keywords: ['الواقعة'] },
    { num: 67, name: 'الملك', keywords: ['الملك', 'تبارك'] },
    { num: 78, name: 'النبأ', keywords: ['النبأ', 'عم'] },
    { num: 87, name: 'الأعلى', keywords: ['الأعلى'] },
    { num: 93, name: 'الضحى', keywords: ['الضحى'] },
    { num: 94, name: 'الشرح', keywords: ['الشرح', 'ألم نشرح'] },
    { num: 97, name: 'القدر', keywords: ['القدر'] },
    { num: 103, name: 'العصر', keywords: ['العصر'] },
    { num: 112, name: 'الإخلاص', keywords: ['الإخلاص', 'قل هو الله أحد'] },
    { num: 113, name: 'الفلق', keywords: ['الفلق'] },
    { num: 114, name: 'الناس', keywords: ['الناس'] },
  ];

  const QURAN_CURATED_GEMS: Array<{ globalAyah: number; title: string; dur: number }> = [
    { globalAyah: 262, title: 'آية الكرسي — البقرة ٢٥٥', dur: 45 },
    { globalAyah: 292, title: 'لله ما في السماوات — خواتيم البقرة ٢٨٤', dur: 26 },
    { globalAyah: 293, title: 'آمن الرسول — خواتيم البقرة ٢٨٥', dur: 38 },
    { globalAyah: 1, title: 'الفاتحة — بسم الله الرحمن الرحيم', dur: 12 },
    { globalAyah: 7, title: 'الفاتحة — اهدنا الصراط المستقيم', dur: 16 },
    { globalAyah: 2826, title: 'سورة النور — الله نور السماوات والأرض', dur: 42 },
    { globalAyah: 4902, title: 'سورة الرحمن — فبأي آلاء ربكما تكذبان', dur: 18 },
    { globalAyah: 5242, title: 'سورة الملك — تبارك الذي بيده الملك', dur: 22 },
    { globalAyah: 6080, title: 'سورة الضحى — والضحى والليل إذا سجى', dur: 15 },
    { globalAyah: 6091, title: 'سورة الشرح — ألم نشرح لك صدرك', dur: 14 },
    { globalAyah: 6126, title: 'سورة القدر — إنا أنزلناه في ليلة القدر', dur: 18 },
    { globalAyah: 6222, title: 'سورة الإخلاص — قل هو الله أحد', dur: 10 },
    { globalAyah: 6226, title: 'سورة الفلق — قل أعوذ برب الفلق', dur: 12 },
    { globalAyah: 6231, title: 'سورة الناس — قل أعوذ برب الناس', dur: 12 },
    { globalAyah: 3763, title: 'سورة يس — سلام قولا من رب رحيم', dur: 16 },
    { globalAyah: 2150, title: 'سورة الكهف — إنهم فتية آمنوا بربهم', dur: 24 },
    { globalAyah: 2251, title: 'سورة مريم — كهيعص', dur: 18 },
    { globalAyah: 2349, title: 'سورة طه — ما أنزلنا عليك القرآن لتشقى', dur: 18 },
  ];

  function shuffleArray<T>(arr: T[]): T[] {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function interleaveByArtist(lists: MusicCatalogTrack[][]): MusicCatalogTrack[] {
    const out: MusicCatalogTrack[] = [];
    const seenUrl = new Set<string>();
    const seenTitleArtist = new Set<string>();
    const maxLen = lists.reduce((m, l) => Math.max(m, l.length), 0);
    for (let i = 0; i < maxLen; i++) {
      for (const list of lists) {
        const t = list[i];
        if (!t) continue;
        const taKey = `${t.title.toLowerCase()}::${t.artist.toLowerCase()}`;
        if (seenUrl.has(t.url) || seenTitleArtist.has(taKey)) continue;
        seenUrl.add(t.url);
        seenTitleArtist.add(taKey);
        out.push(t);
      }
    }
    return out;
  }

  async function fetchQuranSurahTracks(surahNum: number, reciterId: string, reciterName: string, limit = 10): Promise<MusicCatalogTrack[]> {
    const key = `${surahNum}::${reciterId}`;
    const cached = quranSurahCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return shuffleArray(cached.tracks).slice(0, limit);
    }
    try {
      const resp = await fetch(`https://api.alquran.cloud/v1/surah/${surahNum}/${encodeURIComponent(reciterId)}`, {
        signal: AbortSignal.timeout(4500),
      });
      if (!resp.ok) return [];
      const json = (await resp.json()) as {
        data?: {
          name?: string;
          ayahs?: Array<{ number?: number; numberInSurah?: number; audio?: string; text?: string }>;
        };
      };
      const sName = String(json.data?.name || `سورة ${surahNum}`).trim();
      const list: MusicCatalogTrack[] = (json.data?.ayahs || [])
        .filter(a => a.audio && /^https:\/\//i.test(a.audio))
        .slice(0, 30)
        .map(a => {
          const snippet = String(a.text || '').replace(/\s+/g, ' ').trim().slice(0, 48);
          return {
            id: `qr_${reciterId}_${a.number}`,
            title: `${sName} (${a.numberInSurah}) — ${snippet}`,
            artist: reciterName,
            mood: 'القرآن الكريم',
            category: 'quran',
            durationSec: 25,
            license: 'Al-Quran Cloud',
            accent: '#10B981',
            artworkUrl: null,
            isUserTrack: false,
            kind: 'catalog',
            url: String(a.audio),
          };
        });
      quranSurahCache.set(key, { expiresAt: Date.now() + 60 * 60_000, tracks: list });
      return list.slice(0, limit);
    } catch {
      return [];
    }
  }

  function getCuratedQuranTracks(query = '', limit = 18): MusicCatalogTrack[] {
    const q = query.trim().toLowerCase();
    const matchedReciter = QURAN_RECITERS.find(r => q && r.name.includes(q));
    const out: MusicCatalogTrack[] = [];
    const gems = q
      ? QURAN_CURATED_GEMS.filter(g => g.title.includes(q))
      : shuffleArray(QURAN_CURATED_GEMS);
    const pool = gems.length > 0 ? gems : shuffleArray(QURAN_CURATED_GEMS);

    for (let i = 0; i < pool.length && out.length < limit; i++) {
      const gem = pool[i];
      const rec = matchedReciter || QURAN_RECITERS[(i + Math.floor(Math.random() * QURAN_RECITERS.length)) % QURAN_RECITERS.length];
      out.push({
        id: `qr_${rec.id}_${gem.globalAyah}`,
        title: gem.title,
        artist: rec.name,
        mood: 'القرآن الكريم',
        category: 'quran',
        durationSec: gem.dur,
        license: 'Islamic Network',
        accent: '#10B981',
        artworkUrl: null,
        isUserTrack: false,
        kind: 'catalog',
        url: `https://cdn.islamic.network/quran/audio/128/${rec.id}/${gem.globalAyah}.mp3`,
      });
    }
    return out;
  }

  async function fetchItunesMusicFree(term: string, category: 'arabic' | 'foreign', limit = 12): Promise<MusicCatalogTrack[]> {
    const cleanTerm = term.trim();
    if (!cleanTerm) return [];
    const cacheKey = `${category}::${cleanTerm.toLowerCase()}::${limit}`;
    const hit = itunesMusicCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) return hit.tracks;

    try {
      const country = category === 'arabic' ? 'EG' : 'US';
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(cleanTerm)}&media=music&entity=song&country=${country}&limit=${limit}`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (!resp.ok) return [];
      const json = (await resp.json()) as {
        results?: Array<{
          trackId?: number;
          trackName?: string;
          artistName?: string;
          primaryGenreName?: string;
          previewUrl?: string;
          artworkUrl100?: string;
        }>;
      };
      const tracks: MusicCatalogTrack[] = (json.results || [])
        .filter(r => r.previewUrl && /^https:\/\//i.test(r.previewUrl) && r.trackName)
        .map(r => {
          const isAr = category === 'arabic' || ARABIC_CHAR_RX.test(`${r.trackName} ${r.artistName || ''}`);
          return {
            id: `it_${r.trackId || uuid().slice(0, 8)}`,
            title: String(r.trackName || 'أغنية').trim().slice(0, 80),
            artist: String(r.artistName || (isAr ? 'موسيقى عربية' : 'Music')).trim().slice(0, 60),
            mood: isAr ? 'أغاني عربية' : 'أغاني أجنبية',
            category: isAr ? 'arabic' : 'foreign',
            durationSec: 30,
            license: 'Free Preview',
            accent: isAr ? '#F59E0B' : '#38BDF8',
            artworkUrl: r.artworkUrl100 || null,
            isUserTrack: false,
            kind: 'catalog',
            url: String(r.previewUrl),
          };
        });
      itunesMusicCache.set(cacheKey, { expiresAt: Date.now() + 25 * 60_000, tracks });
      return tracks;
    } catch {
      return [];
    }
  }

  async function getDiverseCatalogTracks(opts: {
    category?: 'all' | 'arabic' | 'foreign' | 'quran';
    arBatchCount?: number;
    enBatchCount?: number;
  } = {}): Promise<MusicCatalogTrack[]> {
    const cat = opts.category || 'all';
    const arCount = opts.arBatchCount ?? 7;
    const enCount = opts.enBatchCount ?? 7;

    const pickedAr = cat === 'foreign' || cat === 'quran' ? [] : shuffleArray(ARABIC_ARTIST_SEEDS).slice(0, arCount);
    const pickedEn = cat === 'arabic' || cat === 'quran' ? [] : shuffleArray(FOREIGN_ARTIST_SEEDS).slice(0, enCount);

    const [arLists, enLists] = await Promise.all([
      Promise.all(pickedAr.map(term => fetchItunesMusicFree(term, 'arabic', 6))),
      Promise.all(pickedEn.map(term => fetchItunesMusicFree(term, 'foreign', 6))),
    ]);

    const arMixed = interleaveByArtist(arLists.map(l => shuffleArray(l)));
    const enMixed = interleaveByArtist(enLists.map(l => shuffleArray(l)));
    const quranList = cat === 'arabic' || cat === 'foreign' ? [] : getCuratedQuranTracks('', 16);

    if (cat === 'arabic') return arMixed;
    if (cat === 'foreign') return enMixed;
    if (cat === 'quran') return quranList;
    return interleaveByArtist([quranList, arMixed, enMixed]);
  }

  router.get('/api/music/discover', async (req, res) => {
    const catRaw = String(req.query.category || 'all').toLowerCase();
    const cat =
      catRaw === 'arabic' || catRaw === 'foreign' || catRaw === 'quran' ? catRaw : 'all';
    const tracks = await getDiverseCatalogTracks({
      category: cat,
      arBatchCount: cat === 'arabic' ? 10 : 7,
      enBatchCount: cat === 'foreign' ? 10 : 7,
    });
    res.json({ ok: true, tracks });
  });

  router.get('/api/music/search', async (req, res) => {
    const q = String(req.query.q || '').trim();
    const catRaw = String(req.query.category || 'all').toLowerCase();
    const cat =
      catRaw === 'arabic' || catRaw === 'foreign' || catRaw === 'quran' ? catRaw : 'all';

    if (!q) {
      const tracks = await getDiverseCatalogTracks({
        category: cat,
        arBatchCount: cat === 'arabic' ? 10 : 7,
        enBatchCount: cat === 'foreign' ? 10 : 7,
      });
      return res.json({ ok: true, tracks });
    }

    if (cat === 'quran' || /قرآن|قران|سورة|آية|اية|تلاوة|العفاسي|الحصري|المنشاوي|عبد\s*الباسط|المعيقلي|الفاتحة|البقرة|الكهف|يس|الرحمن|الملك|مريم|طه|يوسف|القدر|الإخلاص|الناس|الفلق/i.test(q)) {
      const cleanQ = q.replace(/سورة|تلاوة|القارئ|الشيخ/g, '').trim();
      const reciter = QURAN_RECITERS.find(r => r.name.includes(cleanQ)) || QURAN_RECITERS[Math.floor(Math.random() * QURAN_RECITERS.length)];
      const surahHit = QURAN_SURAH_INDEX.find(s => s.keywords.some(k => cleanQ.includes(k) || k.includes(cleanQ)));
      const surahTracks = surahHit
        ? await fetchQuranSurahTracks(surahHit.num, reciter.id, reciter.name, 18)
        : await fetchQuranSurahTracks(18, reciter.id, reciter.name, 8);
      const gemHits = getCuratedQuranTracks(cleanQ, 12);
      const mergedQ = interleaveByArtist([surahTracks, gemHits]);
      if (cat === 'quran') {
        return res.json({ ok: true, tracks: mergedQ });
      }
      const extraAr = await fetchItunesMusicFree(q, 'arabic', 6);
      return res.json({ ok: true, tracks: interleaveByArtist([mergedQ, extraAr]) });
    }

    const preferAr = cat === 'arabic' || (cat !== 'foreign' && ARABIC_CHAR_RX.test(q));
    const [arHits, enHits] = await Promise.all([
      cat === 'foreign' ? Promise.resolve([] as MusicCatalogTrack[]) : fetchItunesMusicFree(q, 'arabic', 18),
      cat === 'arabic' ? Promise.resolve([] as MusicCatalogTrack[]) : fetchItunesMusicFree(q, 'foreign', 18),
    ]);
    const ordered = preferAr ? interleaveByArtist([arHits, enHits]) : interleaveByArtist([enHits, arHits]);
    res.json({ ok: true, tracks: ordered });
  });

  router.get('/api/music/library', async (req, res) => {
    const userId = String(req.query.userId || '');
    const userRows = (
      userId
        ? db.prepare(`
            SELECT t.*, u.display_name
            FROM user_audio_tracks t LEFT JOIN users u ON t.user_id = u.id
            WHERE t.user_id = ?
            ORDER BY t.rowid DESC LIMIT 40
          `).all(userId)
        : []
    ) as Array<Record<string, unknown>>;

    const userTracks: MusicCatalogTrack[] = userRows.map(r => ({
      id: String(r.id),
      title: String(r.title),
      artist: `${String(r.display_name || 'مستخدم')} · LM`,
      mood: String(r.kind) === 'voice' ? 'صوتي' : 'مرفوعاتي',
      category: 'user',
      durationSec: Math.min(60, Number(r.duration_sec || 15)),
      license: 'LM Audio',
      accent: String(r.kind) === 'voice' ? '#FB7185' : '#34D399',
      isUserTrack: true,
      kind: (String(r.kind) === 'voice' ? 'voice' : 'upload') as 'voice' | 'upload',
      url: String(r.url),
    }));

    const studioTracks: MusicCatalogTrack[] = LICENSED_MUSIC_LIBRARY.map(t => ({
      ...t,
      category: 'studio',
      isUserTrack: false,
      kind: 'studio' as const,
    }));

    const catalogTracks = await getDiverseCatalogTracks({
      category: 'all',
      arBatchCount: 7,
      enBatchCount: 7,
    });
    res.json({ ok: true, userTracks, tracks: [...userTracks, ...catalogTracks, ...studioTracks] });
  });

  router.post('/api/music/user-tracks', (req, res) => {
    const { userId, url, title, durationSec, kind } = req.body as {
      userId?: string;
      url?: string;
      title?: string;
      durationSec?: number;
      kind?: 'upload' | 'voice';
    };
    if (!userId || !url) return res.status(400).json({ ok: false, error: 'بيانات المقطع الصوتي غير مكتملة.' });
    const u = getUserOrNull(userId);
    if (!u) return res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });

    const trackKind = kind === 'voice' ? 'voice' : 'upload';
    if (Number(durationSec || 0) > 61) {
      return res.status(400).json({ ok: false, error: 'الحد الأقصى للملف الصوتي أو التسجيل هو 60 ثانية (دقيقة واحدة) فقط.' });
    }
    const dur = Math.max(1, Math.min(60, Math.round(Number(durationSec || 15))));

    // Always brand every uploaded/recorded audio cleanly with user title (or randomized Arabic name) + "LM" suffix!
    const brandedTitle = formatLmAudioTitle(title, trackKind, url);

    const id = `utrk_${uuid().slice(0, 8)}`;
    db.prepare(`
      INSERT INTO user_audio_tracks (id, user_id, title, url, duration_sec, kind)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, userId, brandedTitle, url, dur, trackKind);

    res.json({
      ok: true,
      track: {
        id,
        title: brandedTitle,
        artist: `${u.displayName} · LM`,
        mood: trackKind === 'voice' ? 'صوتي' : 'مرفوعاتي',
        durationSec: dur,
        license: 'LM Audio',
        accent: trackKind === 'voice' ? '#FB7185' : '#34D399',
        isUserTrack: true,
        kind: trackKind,
        url,
      },
    });
  });

  router.delete('/api/music/user-tracks/:id', (req, res) => {
    const userId = String(req.query.userId || '');
    const row = db.prepare('SELECT user_id FROM user_audio_tracks WHERE id = ?').get(req.params.id) as { user_id: string } | undefined;
    if (!row) return res.status(404).json({ ok: false });
    if (userId && row.user_id !== userId) return res.status(403).json({ ok: false });
    db.prepare('DELETE FROM user_audio_tracks WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  router.get('/api/recommendations/profile', (req, res) => {
    const userId = String(req.query.userId || '');
    const profile = buildUserInterestProfile(userId);
    res.json({
      ok: true,
      followingCount: profile.followingSet.size,
      topTopics: profile.topTopics,
    });
  });

  router.post('/api/reports', reportLimiter, (req, res) => {
    const { targetType, targetId, reporterId, reason } = req.body as {
      targetType?: 'post' | 'post_comment' | 'video' | 'video_comment' | 'live';
      targetId?: string;
      reporterId?: string;
      reason?: string;
    };
    if (!targetType || !targetId || !reporterId) {
      return res.status(400).json({ ok: false, error: 'بيانات الإبلاغ غير مكتملة.' });
    }
    // Never allow reporting your own content!
    const ownerRow =
      targetType === 'post'
        ? (db.prepare('SELECT user_id as owner_id FROM posts WHERE id = ?').get(targetId) as { owner_id?: string } | undefined)
        : targetType === 'post_comment'
          ? (db.prepare('SELECT user_id as owner_id FROM post_comments WHERE id = ?').get(targetId) as { owner_id?: string } | undefined)
          : targetType === 'video'
            ? (db.prepare('SELECT user_id as owner_id FROM short_videos WHERE id = ?').get(targetId) as { owner_id?: string } | undefined)
            : targetType === 'video_comment'
              ? (db.prepare('SELECT user_id as owner_id FROM video_comments WHERE id = ?').get(targetId) as { owner_id?: string } | undefined)
              : (db.prepare('SELECT host_id as owner_id FROM live_rooms WHERE id = ?').get(targetId) as { owner_id?: string } | undefined);
    if (ownerRow?.owner_id && ownerRow.owner_id === reporterId) {
      return res.status(400).json({ ok: false, error: 'لا يمكنك الإبلاغ عن المحتوى الخاص بك.' });
    }
    const cleanReason = (reason || 'sensitive').trim();
    db.prepare(`
      INSERT OR IGNORE INTO content_reports (id, target_type, target_id, reporter_id, reason)
      VALUES (?, ?, ?, ?, ?)
    `).run(`rep_${uuid().slice(0, 8)}`, targetType, targetId, reporterId, cleanReason);

    const cntRow = db.prepare(
      'SELECT COUNT(*) as c FROM content_reports WHERE target_type = ? AND target_id = ?'
    ).get(targetType, targetId) as { c: number };
    const reportsCount = Number(cntRow?.c || 0);
    // Proportional anti-brigading check: scales automatically with positive engagement!
    const isSensitive = isContentSensitive(targetType, targetId, reportsCount);

    // Teach recommendation engine to show less of this reported item/author to reporter
    if (targetType === 'post') {
      const r = db.prepare('SELECT user_id, content FROM posts WHERE id = ?').get(targetId) as { user_id?: string; content?: string } | undefined;
      recordUserInteraction({ userId: reporterId, targetType: 'post', targetId, authorId: r?.user_id, action: 'report', text: r?.content || '' });
    } else if (targetType === 'video') {
      const r = db.prepare('SELECT user_id, title, description, tags FROM short_videos WHERE id = ?').get(targetId) as { user_id?: string; title?: string; description?: string; tags?: string } | undefined;
      recordUserInteraction({ userId: reporterId, targetType: 'video', targetId, authorId: r?.user_id, action: 'report', text: `${r?.title || ''} ${r?.description || ''} ${r?.tags || ''}` });
    } else if (targetType === 'live') {
      const r = db.prepare('SELECT host_id, title, category FROM live_rooms WHERE id = ?').get(targetId) as { host_id?: string; title?: string; category?: string } | undefined;
      recordUserInteraction({ userId: reporterId, targetType: 'live', targetId, authorId: r?.host_id, action: 'report', text: `${r?.title || ''} ${r?.category || ''}` });
    }

    broadcast('content:reported', { targetType, targetId, reportsCount, isSensitive });
    // Discreet response: never leak internal threshold!
    res.json({ ok: true, reportsCount, isSensitive });
  });

  router.get('/api/hashtags/trending', (_req, res) => {
    res.json({ ok: true, hashtags: getTop5TrendingHashtags() });
  });

  router.get('/api/hashtags/:tag', (req, res) => {
    const viewerId = String(req.query.userId || '');
    const cleanTag = decodeURIComponent(req.params.tag || '').replace(/^#/, '').trim();
    const likeTag = `%#${cleanTag.toLowerCase()}%`;
    const likePlain = `%${cleanTag.toLowerCase()}%`;

    const postReports = getReportCountsMap('post');
    const videoReports = getReportCountsMap('video');
    const storyUsers = getActiveStoryUserSet();

    const savedSet = new Set(
      (viewerId ? (db.prepare('SELECT post_id FROM post_saves WHERE user_id = ?').all(viewerId) as Array<{ post_id: string }>) : []).map(r => r.post_id)
    );
    const allRx = db.prepare('SELECT post_id, user_id, reaction FROM post_reactions').all() as Array<{ post_id: string; user_id: string; reaction: string }>;
    const rxByPost = new Map<string, Record<string, number>>();
    const myRxMap = new Map<string, string>();
    for (const rx of allRx) {
      const b = rxByPost.get(rx.post_id) || {};
      b[rx.reaction] = (b[rx.reaction] || 0) + 1;
      rxByPost.set(rx.post_id, b);
      if (viewerId && rx.user_id === viewerId) myRxMap.set(rx.post_id, rx.reaction);
    }

    const postRows = db.prepare(`
      SELECT p.*, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified, u.is_ai_account
      FROM posts p JOIN users u ON p.user_id = u.id
      WHERE LOWER(p.content) LIKE ?
      ORDER BY p.rowid DESC
    `).all(likeTag) as Array<Record<string, unknown>>;

    const tagQuotedMap = loadQuotedPostMap(postRows.map(r => String(r.quoted_post_id || '')));
    const tagPreviewMap = loadFeedPreviewCommentsMap(postRows.map(r => String(r.id)), viewerId);

    const posts = postRows.map(r => {
      let mediaUrls: string[] = [];
      try { mediaUrls = JSON.parse(String(r.media_urls_json || '[]')); } catch { mediaUrls = []; }
      if (mediaUrls.length === 0 && r.media_url) mediaUrls = [String(r.media_url)];
      const rCnt = postReports.get(String(r.id)) || 0;
      const rxMap = rxByPost.get(String(r.id)) || {};
      const eng = computePostPositiveEngagement({
        reactions: rxMap,
        likesCount: Number(r.likes_count || 0),
        score: Number(r.score ?? r.likes_count ?? 0),
        commentsCount: Number(r.comments_count || 0),
        sharesCount: Number(r.shares_count || 0),
      });
      const quotedId = r.quoted_post_id ? String(r.quoted_post_id) : '';
      return {
        id: r.id,
        userId: r.user_id,
        displayName: r.display_name,
        username: r.username,
        avatarColor: r.avatar_color,
        avatarInitials: r.avatar_initials,
        avatarUrl: r.avatar_url,
        verified: Boolean(r.verified),
        isAiAccount: Boolean(r.is_ai_account),
        hasActiveStory: storyUsers.has(String(r.user_id)),
        topic: r.topic || 'عام',
        content: r.content,
        mediaUrl: r.media_url,
        mediaUrls,
        mediaSummary: r.media_summary ? String(r.media_summary) : null,
        musicUrl: r.music_url ? String(r.music_url) : null,
        musicTitle: r.music_title ? String(r.music_title) : null,
        musicTranscript: r.music_transcript ? String(r.music_transcript) : null,
        location: r.location || 'القاهرة',
        poll: null,
        score: Number(r.score ?? r.likes_count ?? 0),
        myVote: 0,
        reactions: rxMap,
        myReaction: myRxMap.get(String(r.id)) || null,
        likesCount: Number(r.likes_count || 0),
        commentsCount: Number(r.comments_count || 0),
        sharesCount: Number(r.shares_count || 0),
        likedByMe: myRxMap.has(String(r.id)),
        savedByMe: savedSet.has(String(r.id)),
        quotedPost: quotedId ? tagQuotedMap.get(quotedId) || null : null,
        previewComments: tagPreviewMap.get(String(r.id)) || [],
        isEdited: Boolean(r.is_edited),
        reportsCount: rCnt,
        isSensitive: rCnt >= computeSensitiveReportThreshold(eng),
        createdAt: r.created_at,
      };
    });

    const videoRows = db.prepare(`
      SELECT v.*, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified
      FROM short_videos v JOIN users u ON v.user_id = u.id
      WHERE LOWER(v.tags) LIKE ? OR LOWER(v.title) LIKE ? OR LOWER(v.description) LIKE ?
      ORDER BY v.likes_count DESC, v.rowid DESC
    `).all(likePlain, likeTag, likeTag) as Array<Record<string, unknown>>;

    const videos = videoRows.map(r => {
      const rCnt = videoReports.get(String(r.id)) || 0;
      const vidEng = Math.floor(
        Number(r.likes_count || 0) +
          Number(r.comments_count || 0) * 0.5 +
          Number(r.saves_count || 0) * 0.5 +
          Number(r.shares_count || 0) * 0.5
      );
      return {
        id: r.id,
        userId: r.user_id,
        displayName: r.display_name,
        username: r.username,
        avatarColor: r.avatar_color,
        avatarInitials: r.avatar_initials,
        avatarUrl: r.avatar_url,
        verified: Boolean(r.verified),
        hasActiveStory: storyUsers.has(String(r.user_id)),
        title: r.title,
        description: r.description,
        tags: r.tags,
        audioTitle: r.audio_title || 'الصوت الأصلي',
        audioUrl: r.audio_url || null,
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
        likedByMe: false,
        savedByMe: false,
        reportsCount: rCnt,
        isSensitive: rCnt >= computeSensitiveReportThreshold(vidEng),
        createdAt: r.created_at,
      };
    });

    res.json({ ok: true, tag: cleanTag, posts, videos, totalCount: posts.length + videos.length });
  });

  return router;
}
