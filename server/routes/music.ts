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
  const audiusMusicCache = new Map<string, { expiresAt: number; tracks: MusicCatalogTrack[] }>();
  const archiveMusicCache = new Map<string, { expiresAt: number; tracks: MusicCatalogTrack[] }>();
  const quranSurahCache = new Map<string, { expiresAt: number; tracks: MusicCatalogTrack[] }>();
  let mp3QuranDirectoryCache: {
    expiresAt: number;
    reciters: Array<{ id: number; name: string; server: string; surahs: Set<number> }>;
    suwarMap: Map<number, string>;
  } | null = null;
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

  const LONG_AUDIO_AUDIUS_SEEDS = [
    'arabic mix', 'lofi chill mix', 'ambient mix', 'deep house set', 'oud instrumental', 'piano study mix',
  ];

  const QURAN_RECITERS = [
    { id: 'ar.alafasy', name: 'مشاري راشد العفاسي' },
    { id: 'ar.husary', name: 'محمود خليل الحصري' },
    { id: 'ar.minshawi', name: 'محمد صديق المنشاوي' },
    { id: 'ar.abdulbasitmurattal', name: 'عبد الباسط عبد الصمد' },
    { id: 'ar.mahermuaiqly', name: 'ماهر المعيقلي' },
    { id: 'ar.shaatree', name: 'أبو بكر الشاطري' },
  ];

  // Fallback full-Surah CDN catalog (works offline from mp3quran list + spans 1 min to 2+ hours)
  const QURAN_FULL_SURAH_CATALOG: Array<{ num: number; name: string; approxSec: number }> = [
    { num: 2, name: 'سورة البقرة كاملة', approxSec: 7440 },
    { num: 3, name: 'سورة آل عمران كاملة', approxSec: 4120 },
    { num: 4, name: 'سورة النساء كاملة', approxSec: 4380 },
    { num: 5, name: 'سورة المائدة كاملة', approxSec: 3250 },
    { num: 6, name: 'سورة الأنعام كاملة', approxSec: 3420 },
    { num: 7, name: 'سورة الأعراف كاملة', approxSec: 3860 },
    { num: 9, name: 'سورة التوبة كاملة', approxSec: 2940 },
    { num: 12, name: 'سورة يوسف كاملة', approxSec: 2140 },
    { num: 16, name: 'سورة النحل كاملة', approxSec: 2180 },
    { num: 17, name: 'سورة الإسراء كاملة', approxSec: 1840 },
    { num: 18, name: 'سورة الكهف كاملة', approxSec: 1740 },
    { num: 19, name: 'سورة مريم كاملة', approxSec: 1120 },
    { num: 20, name: 'سورة طه كاملة', approxSec: 1460 },
    { num: 24, name: 'سورة النور كاملة', approxSec: 1380 },
    { num: 36, name: 'سورة يس كاملة', approxSec: 940 },
    { num: 55, name: 'سورة الرحمن كاملة', approxSec: 690 },
    { num: 56, name: 'سورة الواقعة كاملة', approxSec: 620 },
    { num: 67, name: 'سورة الملك كاملة', approxSec: 440 },
    { num: 78, name: 'سورة النبأ كاملة', approxSec: 265 },
    { num: 87, name: 'سورة الأعلى كاملة', approxSec: 115 },
    { num: 93, name: 'سورة الضحى كاملة', approxSec: 88 },
    { num: 97, name: 'سورة القدر كاملة', approxSec: 65 },
    { num: 1, name: 'سورة الفاتحة كاملة', approxSec: 52 },
  ];

  const QURAN_MP3_SERVER_FALLBACKS = [
    { name: 'مشاري راشد العفاسي', server: 'https://server8.mp3quran.net/afs/' },
    { name: 'محمود خليل الحصري', server: 'https://server13.mp3quran.net/husr/' },
    { name: 'محمد صديق المنشاوي', server: 'https://server10.mp3quran.net/minsh/' },
    { name: 'عبد الباسط عبد الصمد', server: 'https://server7.mp3quran.net/basit/' },
    { name: 'ماهر المعيقلي', server: 'https://server12.mp3quran.net/maher/' },
    { name: 'ياسر الدوسري', server: 'https://server11.mp3quran.net/yasser/' },
    { name: 'ناصر القطامي', server: 'https://server6.mp3quran.net/qtm/' },
    { name: 'سعد الغامدي', server: 'https://server7.mp3quran.net/s_gmd/' },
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

  function estimateSurahSec(surahNum: number): number {
    const exact = QURAN_FULL_SURAH_CATALOG.find(s => s.num === surahNum)?.approxSec;
    if (exact) return exact;
    if (surahNum <= 10) return 3200;
    if (surahNum <= 30) return 1450;
    if (surahNum <= 58) return 680;
    if (surahNum <= 80) return 310;
    return 110;
  }

  async function loadMp3QuranDirectory() {
    if (mp3QuranDirectoryCache && mp3QuranDirectoryCache.expiresAt > Date.now()) {
      return mp3QuranDirectoryCache;
    }
    try {
      const [rRes, sRes] = await Promise.all([
        fetch('https://www.mp3quran.net/api/v3/reciters?language=ar', { signal: AbortSignal.timeout(4500) }),
        fetch('https://www.mp3quran.net/api/v3/suwar?language=ar', { signal: AbortSignal.timeout(4500) }),
      ]);
      if (!rRes.ok || !sRes.ok) return null;
      const rJson = (await rRes.json()) as {
        reciters?: Array<{
          id?: number;
          name?: string;
          moshaf?: Array<{ server?: string; surah_list?: string }>;
        }>;
      };
      const sJson = (await sRes.json()) as { suwar?: Array<{ id?: number; name?: string }> };
      const suwarMap = new Map<number, string>();
      for (const s of sJson.suwar || []) {
        if (s.id && s.name) suwarMap.set(Number(s.id), String(s.name).trim());
      }
      const reciters = (rJson.reciters || [])
        .map(r => {
          const m = (r.moshaf || []).find(ms => ms.server && ms.surah_list);
          if (!m?.server || !m.surah_list || !r.name) return null;
          const server = m.server.endsWith('/') ? m.server : `${m.server}/`;
          const surahs = new Set(
            m.surah_list
              .split(',')
              .map(n => Number(n.trim()))
              .filter(n => Number.isFinite(n) && n >= 1 && n <= 114)
          );
          if (surahs.size === 0) return null;
          return { id: Number(r.id || 0), name: String(r.name).trim(), server, surahs };
        })
        .filter((x): x is { id: number; name: string; server: string; surahs: Set<number> } => Boolean(x));

      mp3QuranDirectoryCache = { expiresAt: Date.now() + 6 * 60 * 60_000, reciters, suwarMap };
      return mp3QuranDirectoryCache;
    } catch {
      return null;
    }
  }

  async function fetchMp3QuranFullSurahs(query = '', limit = 18): Promise<MusicCatalogTrack[]> {
    const clean = query.replace(/سورة|تلاوة|القارئ|الشيخ|كاملة/g, '').trim().toLowerCase();
    const dir = await loadMp3QuranDirectory();
    const out: MusicCatalogTrack[] = [];

    if (dir && dir.reciters.length > 0) {
      const matchedReciters = clean
        ? dir.reciters.filter(r => r.name.toLowerCase().includes(clean))
        : [];
      const recPool = matchedReciters.length > 0 ? shuffleArray(matchedReciters) : shuffleArray(dir.reciters);

      let matchedSurahNums: number[] = [];
      if (clean) {
        for (const [num, sName] of dir.suwarMap.entries()) {
          if (sName.toLowerCase().includes(clean) || clean.includes(sName.toLowerCase())) {
            matchedSurahNums.push(num);
          }
        }
      }
      const surahPool =
        matchedSurahNums.length > 0
          ? matchedSurahNums
          : shuffleArray(QURAN_FULL_SURAH_CATALOG.map(s => s.num));

      if (matchedSurahNums.length > 0 && matchedSurahNums.length <= 3) {
        for (const sNum of surahPool) {
          for (const rec of recPool) {
            if (out.length >= limit) break;
            if (!rec.surahs.has(sNum)) continue;
            const sTitle = dir.suwarMap.get(sNum) || `سورة رقم ${sNum}`;
            const padded = String(sNum).padStart(3, '0');
            out.push({
              id: `mp3q_${rec.id}_${sNum}`,
              title: `سورة ${sTitle} كاملة`,
              artist: rec.name,
              mood: 'القرآن الكريم',
              category: 'quran',
              durationSec: estimateSurahSec(sNum),
              license: 'MP3Quran',
              accent: '#10B981',
              artworkUrl: null,
              isUserTrack: false,
              kind: 'catalog',
              url: `${rec.server}${padded}.mp3`,
            });
          }
        }
        if (out.length > 0) return out;
      }

      for (let i = 0; i < surahPool.length && out.length < limit; i++) {
        const sNum = surahPool[i];
        const rec = recPool.find(r => r.surahs.has(sNum) && i >= 0) || recPool[i % recPool.length];
        if (!rec || !rec.surahs.has(sNum)) continue;
        // Cycle reciters so results stay maximally varied across 244 reciters!
        const variedRec = matchedReciters.length > 0
          ? rec
          : recPool[(i * 7 + Math.floor(Math.random() * 19)) % recPool.length];
        const finalRec = variedRec.surahs.has(sNum) ? variedRec : rec;
        const sTitle = dir.suwarMap.get(sNum) || `سورة رقم ${sNum}`;
        const padded = String(sNum).padStart(3, '0');
        out.push({
          id: `mp3q_${finalRec.id}_${sNum}`,
          title: `سورة ${sTitle} كاملة`,
          artist: finalRec.name,
          mood: 'القرآن الكريم',
          category: 'quran',
          durationSec: estimateSurahSec(sNum),
          license: 'MP3Quran',
          accent: '#10B981',
          artworkUrl: null,
          isUserTrack: false,
          kind: 'catalog',
          url: `${finalRec.server}${padded}.mp3`,
        });
      }
      if (out.length > 0) return out;
    }

    // Reliable fallback full Surahs list (52s to 2h+ full Surahs!)
    const pool = clean
      ? QURAN_FULL_SURAH_CATALOG.filter(s => s.name.toLowerCase().includes(clean))
      : shuffleArray(QURAN_FULL_SURAH_CATALOG);
    const list = pool.length > 0 ? pool : shuffleArray(QURAN_FULL_SURAH_CATALOG);
    if (pool.length > 0 && pool.length <= 3) {
      for (const s of pool) {
        for (let rIdx = 0; rIdx < QURAN_MP3_SERVER_FALLBACKS.length && out.length < limit; rIdx++) {
          const rec = QURAN_MP3_SERVER_FALLBACKS[rIdx];
          out.push({
            id: `mp3qf_${rIdx}_${s.num}`,
            title: s.name,
            artist: rec.name,
            mood: 'القرآن الكريم',
            category: 'quran',
            durationSec: s.approxSec,
            license: 'MP3Quran',
            accent: '#10B981',
            artworkUrl: null,
            isUserTrack: false,
            kind: 'catalog',
            url: `${rec.server}${String(s.num).padStart(3, '0')}.mp3`,
          });
        }
      }
      return out;
    }
    for (let i = 0; i < list.length && out.length < limit; i++) {
      const s = list[i];
      const rec = QURAN_MP3_SERVER_FALLBACKS[i % QURAN_MP3_SERVER_FALLBACKS.length];
      out.push({
        id: `mp3qf_${i}_${s.num}`,
        title: s.name,
        artist: rec.name,
        mood: 'القرآن الكريم',
        category: 'quran',
        durationSec: s.approxSec,
        license: 'MP3Quran',
        accent: '#10B981',
        artworkUrl: null,
        isUserTrack: false,
        kind: 'catalog',
        url: `${rec.server}${String(s.num).padStart(3, '0')}.mp3`,
      });
    }
    return out;
  }

  async function fetchAudiusMusicFree(term: string, category: 'arabic' | 'foreign' | 'all', limit = 10): Promise<MusicCatalogTrack[]> {
    const clean = term.trim();
    const cacheKey = `${category}::${clean.toLowerCase()}::${limit}`;
    const hit = audiusMusicCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) return hit.tracks;

    try {
      const endpoint = clean
        ? `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(clean)}&app_name=LM`
        : `https://api.audius.co/v1/tracks/trending?app_name=LM`;
      const resp = await fetch(endpoint, { signal: AbortSignal.timeout(4500) });
      if (!resp.ok) return [];
      const json = (await resp.json()) as {
        data?: Array<{
          id?: string;
          title?: string;
          duration?: number;
          genre?: string;
          user?: { name?: string };
          artwork?: { '150x150'?: string };
        }>;
      };
      const nonMusicRx = /\b(podcast|introcast|episode|lecture|sermon|webinar|audiobook|newsroom|interview)\b/i;
      const arabSignalRx = /([\u0600-\u06FF]|arabic|umm kulthum|oum kalthoum|fairuz|fayrouz|abdel halim|amr diab|tamer|sherine|wegZ|cairokee|oud|tarab|oriental|egypt)/i;
      const tracks: MusicCatalogTrack[] = (json.data || [])
        .filter(t => {
          if (!t.id || !t.title || Number(t.duration || 0) < 30) return false;
          const g = String(t.genre || '').toLowerCase();
          if (g.includes('podcast') || g.includes('audiobook') || g.includes('spoken')) return false;
          if (nonMusicRx.test(`${t.title} ${t.user?.name || ''}`)) return false;
          return true;
        })
        .slice(0, limit)
        .map(t => {
          const textBlob = `${t.title} ${t.user?.name || ''} ${t.genre || ''}`;
          const isAr = arabSignalRx.test(textBlob) || (category === 'arabic' && arabSignalRx.test(clean));
          return {
            id: `aud_${t.id}`,
            title: String(t.title).trim().slice(0, 88),
            artist: String(t.user?.name || (isAr ? 'موسيقى عربية' : 'Audius Artist')).trim().slice(0, 60),
            mood: isAr ? 'أغاني عربية' : 'أغاني أجنبية',
            category: isAr ? 'arabic' : 'foreign',
            durationSec: Math.max(30, Math.round(Number(t.duration || 180))),
            license: 'Audius Stream',
            accent: isAr ? '#F59E0B' : '#38BDF8',
            artworkUrl: t.artwork?.['150x150'] || null,
            isUserTrack: false,
            kind: 'catalog',
            url: `https://api.audius.co/v1/tracks/${encodeURIComponent(String(t.id))}/stream?app_name=LM`,
          };
        });
      audiusMusicCache.set(cacheKey, { expiresAt: Date.now() + 25 * 60_000, tracks });
      return tracks;
    } catch {
      return [];
    }
  }

  async function fetchArchiveLongAudio(query: string, category: 'arabic' | 'foreign' | 'all', limit = 6): Promise<MusicCatalogTrack[]> {
    const clean = query.trim();
    const cacheKey = `${category}::${clean.toLowerCase()}::${limit}`;
    const hit = archiveMusicCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) return hit.tracks;

    try {
      const searchQ = clean
        ? `mediatype:audio AND format:"VBR MP3" AND (${clean})`
        : category === 'arabic'
          ? 'mediatype:audio AND format:"VBR MP3" AND title:("Umm Kulthum" OR "Oum Kalthoum" OR "Fairuz" OR "Abdel Halim" OR "Farid" OR "Oud")'
          : 'mediatype:audio AND format:"VBR MP3" AND title:("Ambient Mix" OR "Lofi" OR "Symphony" OR "Chillout Mix")';
      const sRes = await fetch(
        `https://archive.org/advancedsearch.php?q=${encodeURIComponent(searchQ)}&fl[]=identifier,title,creator&rows=5&output=json`,
        { signal: AbortSignal.timeout(4500) }
      );
      if (!sRes.ok) return [];
      const sJson = (await sRes.json()) as {
        response?: { docs?: Array<{ identifier?: string; title?: string; creator?: string | string[] }> };
      };
      const hebrewOrNoiseRx = /[\u0590-\u05FF]|\b(podcast|introcast|news|lecture|webinar|sermon|ccny|fm|am|radio|kbs|pbs|bfbs)\b/i;
      const arabArtistRx = /([\u0600-\u06FF]|umm\s*kulth|oum\s*kalth|fairuz|fayrouz|abdel\s*halim|farid|wahab|warda|oud|arab|oriental|tarab)/i;
      const docs = (sJson.response?.docs || [])
        .filter(d => d.identifier && !hebrewOrNoiseRx.test(`${d.title || ''} ${Array.isArray(d.creator) ? d.creator[0] : d.creator || ''}`))
        .slice(0, 3);
      const out: MusicCatalogTrack[] = [];
      await Promise.all(
        docs.map(async d => {
          if (!d.identifier) return;
          try {
            const mRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(d.identifier)}/files`, {
              signal: AbortSignal.timeout(3500),
            });
            if (!mRes.ok) return;
            const mJson = (await mRes.json()) as {
              result?: Array<{ name?: string; length?: string | number; title?: string }>;
            };
            const mp3s = (mJson.result || []).filter(
              f => f.name && /\.mp3$/i.test(f.name) && Number(f.length || 0) >= 90
            );
            for (const f of mp3s.slice(0, 2)) {
              const titleText = String(f.title || d.title || f.name).replace(/\.mp3$/i, '').slice(0, 86);
              const artistRaw = Array.isArray(d.creator) ? d.creator[0] : d.creator;
              if (hebrewOrNoiseRx.test(`${titleText} ${artistRaw || ''}`)) continue;
              const isAr = arabArtistRx.test(`${titleText} ${artistRaw || ''} ${d.title || ''}`);
              if (category === 'arabic' && !isAr) continue;
              out.push({
                id: `arc_${d.identifier}_${out.length}`,
                title: titleText,
                artist: String(artistRaw || (isAr ? 'تراث عربي' : 'Archive Music')).slice(0, 60),
                mood: isAr ? 'أغاني عربية' : 'أغاني أجنبية',
                category: isAr ? 'arabic' : 'foreign',
                durationSec: Math.round(Number(f.length || 300)),
                license: 'Archive.org',
                accent: isAr ? '#F59E0B' : '#38BDF8',
                artworkUrl: null,
                isUserTrack: false,
                kind: 'catalog',
                url: `https://archive.org/download/${encodeURIComponent(d.identifier)}/${encodeURIComponent(String(f.name))}`,
              });
            }
          } catch {
            // ignore item metadata timeout
          }
        })
      );
      const sliced = out.slice(0, limit);
      archiveMusicCache.set(cacheKey, { expiresAt: Date.now() + 45 * 60_000, tracks: sliced });
      return sliced;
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
    const pickedEnLongSeed = ['lofi chill mix', 'ambient mix', 'deep house set', 'piano study mix'][Math.floor(Math.random() * 4)];
    const pickedArLongSeed = ['arabic mix', 'oud', 'arabian', 'tarab'][Math.floor(Math.random() * 4)];

    const [arLists, enLists, audiusArHits, audiusEnTrending, audiusEnLong, archiveAr, archiveEn, quranFullSurahs] = await Promise.all([
      Promise.all(pickedAr.map(term => fetchItunesMusicFree(term, 'arabic', 5))),
      Promise.all(pickedEn.map(term => fetchItunesMusicFree(term, 'foreign', 5))),
      cat === 'foreign' || cat === 'quran' ? Promise.resolve([] as MusicCatalogTrack[]) : fetchAudiusMusicFree(pickedArLongSeed, 'arabic', 10),
      cat === 'arabic' || cat === 'quran' ? Promise.resolve([] as MusicCatalogTrack[]) : fetchAudiusMusicFree('', 'foreign', 8),
      cat === 'arabic' || cat === 'quran' ? Promise.resolve([] as MusicCatalogTrack[]) : fetchAudiusMusicFree(pickedEnLongSeed, 'foreign', 8),
      cat === 'foreign' || cat === 'quran' ? Promise.resolve([] as MusicCatalogTrack[]) : fetchArchiveLongAudio('', 'arabic', 6),
      cat === 'arabic' || cat === 'quran' ? Promise.resolve([] as MusicCatalogTrack[]) : fetchArchiveLongAudio('', 'foreign', 6),
      cat === 'arabic' || cat === 'foreign' ? Promise.resolve([] as MusicCatalogTrack[]) : fetchMp3QuranFullSurahs('', 14),
    ]);

    const audiusAr = audiusArHits.filter(t => t.category === 'arabic');
    const audiusEn = [...audiusEnTrending, ...audiusEnLong].filter(t => t.category !== 'arabic');
    const arMixed = interleaveByArtist([archiveAr, audiusAr, ...arLists.map(l => shuffleArray(l))]);
    const enMixed = interleaveByArtist([audiusEn, archiveEn, ...enLists.map(l => shuffleArray(l))]);
    const quranList =
      cat === 'arabic' || cat === 'foreign'
        ? []
        : interleaveByArtist([quranFullSurahs, getCuratedQuranTracks('', 10)]);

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

    if (cat === 'quran' || /قرآن|قران|سورة|آية|اية|تلاوة|العفاسي|الحصري|المنشاوي|عبد\s*الباسط|المعيقلي|الدوسري|القطامي|الغامدي|الفاتحة|البقرة|آل\s*عمران|النساء|المائدة|الكهف|يس|الرحمن|الملك|مريم|طه|يوسف|الواقعة|النبأ|القدر|الإخلاص|الناس|الفلق/i.test(q)) {
      const cleanQ = q.replace(/سورة|تلاوة|القارئ|الشيخ|كاملة/g, '').trim();
      const reciter = QURAN_RECITERS.find(r => r.name.includes(cleanQ)) || QURAN_RECITERS[Math.floor(Math.random() * QURAN_RECITERS.length)];
      const surahHit = QURAN_SURAH_INDEX.find(s => s.keywords.some(k => cleanQ.includes(k) || k.includes(cleanQ)));
      const [fullSurahs, surahAyahs] = await Promise.all([
        fetchMp3QuranFullSurahs(cleanQ, 18),
        surahHit
          ? fetchQuranSurahTracks(surahHit.num, reciter.id, reciter.name, 10)
          : fetchQuranSurahTracks(18, reciter.id, reciter.name, 6),
      ]);
      const gemHits = getCuratedQuranTracks(cleanQ, 8);
      const mergedQ = interleaveByArtist([fullSurahs, surahAyahs, gemHits]);
      if (cat === 'quran') {
        return res.json({ ok: true, tracks: mergedQ });
      }
      const extraAr = await fetchItunesMusicFree(q, 'arabic', 6);
      return res.json({ ok: true, tracks: interleaveByArtist([mergedQ, extraAr]) });
    }

    const preferAr = cat === 'arabic' || (cat !== 'foreign' && ARABIC_CHAR_RX.test(q));
    const [arHits, enHits, audiusHits, archiveHits] = await Promise.all([
      cat === 'foreign' ? Promise.resolve([] as MusicCatalogTrack[]) : fetchItunesMusicFree(q, 'arabic', 14),
      cat === 'arabic' ? Promise.resolve([] as MusicCatalogTrack[]) : fetchItunesMusicFree(q, 'foreign', 14),
      fetchAudiusMusicFree(q, cat === 'arabic' ? 'arabic' : cat === 'foreign' ? 'foreign' : 'all', 12),
      fetchArchiveLongAudio(q, cat === 'arabic' ? 'arabic' : cat === 'foreign' ? 'foreign' : 'all', 6),
    ]);
    const audiusAr = audiusHits.filter(t => t.category === 'arabic');
    const audiusEn = audiusHits.filter(t => t.category !== 'arabic');
    const ordered = preferAr
      ? interleaveByArtist([archiveHits, audiusAr, arHits, audiusEn, enHits])
      : interleaveByArtist([audiusEn, archiveHits, enHits, audiusAr, arHits]);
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
        isSensitive: rCnt >= computeSensitiveReportThreshold(eng) || Number(r.auto_sensitive || 0) === 1,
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
        isSensitive: rCnt >= computeSensitiveReportThreshold(vidEng) || Number(r.auto_sensitive || 0) === 1,
        createdAt: r.created_at,
      };
    });

    res.json({ ok: true, tag: cleanTag, posts, videos, totalCount: posts.length + videos.length });
  });

  return router;
}
