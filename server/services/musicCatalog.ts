export type MusicCatalogCategory = 'studio' | 'arabic' | 'foreign' | 'quran' | 'user';

export interface MusicCatalogTrack {
  id: string;
  title: string;
  artist: string;
  mood: string;
  category: MusicCatalogCategory;
  durationSec: number;
  license: string;
  accent: string;
  artworkUrl?: string | null;
  isUserTrack: boolean;
  kind: 'voice' | 'upload' | 'studio' | 'catalog';
  url: string;
}

const ARABIC_CHAR_RX = /[\u0600-\u06FF]/;
const itunesCatalogCache = new Map<string, { expiresAt: number; tracks: MusicCatalogTrack[] }>();

/**
 * Curated Arabic romantic & classic queries (led by Amr Diab romantic hits + top Arab stars)
 * plus major global hits so the audio library and AI music lookup always offer rich, playable songs.
 */
export const ROMANTIC_ARABIC_ARTIST_QUERIES = [
  'Amr Diab Tamally Maak',
  'Amr Diab Nour El Ain',
  'Amr Diab We Maloh',
  'Amr Diab Baed El Layali',
  'Amr Diab Osad Einy',
  'Amr Diab',
  'Sherine Abdel Wahab',
  'Tamer Hosny',
  'Elissa',
  'Nancy Ajram',
  'Wael Kfoury',
  'Assala Nasri',
  'Mohamed Hamaki',
  'Tamer Ashour',
  'Angham',
  'Kadim Al Sahir',
  'Fairuz',
  'Umm Kulthum',
  'Abdel Halim Hafez',
  'Fadl Shaker',
  'Cairokee',
  'Wegz',
  'Ramy Sabry',
  'Hussain Al Jassmi',
  'Majid Al Mohandis',
  'Ahmed Saad',
  'Bahaa Sultan',
  'Ragheb Alama',
  'George Wassouf',
];

export const FOREIGN_POPULAR_ARTIST_QUERIES = [
  'The Weeknd',
  'Adele',
  'Ed Sheeran',
  'Taylor Swift',
  'Billie Eilish',
  'Lana Del Rey',
  'Coldplay',
  'Bruno Mars',
  'Dua Lipa',
  'Imagine Dragons',
  'Sia',
  'Sam Smith',
  'Hozier',
  'Post Malone',
  'Drake',
  'Arctic Monkeys',
  'Tame Impala',
  'Daft Punk',
  'Stromae',
  'Indila',
  'Kendrick Lamar',
  'SZA',
];

const ARABIC_TO_ENGLISH_ARTISTS: Array<[RegExp, string[]]> = [
  [/عمرو\s*دياب|الهضب[هة]|amr\s*diab/i, ['Amr Diab', 'Amr Diab Tamally Maak']],
  [/تملي\s*معاك/i, ['Amr Diab Tamally Maak']],
  [/نور\s*العين/i, ['Amr Diab Nour El Ain']],
  [/قصاد\s*عيني/i, ['Amr Diab Osad Einy']],
  [/تامر\s*حسني/i, ['Tamer Hosny']],
  [/شيرين|شيرين\s*عبد\s*الوهاب/i, ['Sherine Abdel Wahab']],
  [/اليسا|إليسا/i, ['Elissa']],
  [/نانسي\s*عجرم/i, ['Nancy Ajram']],
  [/حماقي|محمد\s*حماقي/i, ['Mohamed Hamaki']],
  [/تامر\s*عاشور/i, ['Tamer Ashour']],
  [/وائل\s*كفوري/i, ['Wael Kfoury']],
  [/كاظم\s*الساهر/i, ['Kadim Al Sahir']],
  [/انغام|أنغام/i, ['Angham']],
  [/اصالة|أصالة/i, ['Assala Nasri']],
  [/فضل\s*شاكر/i, ['Fadl Shaker']],
  [/فيروز/i, ['Fairuz']],
  [/ام\s*كلثوم|أم\s*كلثوم/i, ['Umm Kulthum']],
  [/عبد\s*الحليم/i, ['Abdel Halim Hafez']],
  [/كايروكي/i, ['Cairokee']],
  [/ويجز/i, ['Wegz']],
  [/اديل|أديل|adele/i, ['Adele']],
  [/ذا\s*ويكند|ويكند|weeknd/i, ['The Weeknd']],
  [/اد\s*شيران|إد\s*شيران/i, ['Ed Sheeran']],
  [/تايلور\s*سويفت/i, ['Taylor Swift']],
  [/بيلي\s*ايليش|بيلي\s*إيليش/i, ['Billie Eilish']],
  [/لانا\s*ديل\s*راي/i, ['Lana Del Rey']],
  [/كولدبلاي/i, ['Coldplay']],
  [/برونو\s*مارس/i, ['Bruno Mars']],
  [/دوا\s*ليبا/i, ['Dua Lipa']],
  [/رومانسي|رومانسيه|حب|عشق/i, ['Amr Diab Tamally Maak', 'Elissa', 'Sherine Abdel Wahab']],
];

/**
 * Expands Arabic/English music queries into clean bilingual lookup terms for live Apple/iTunes & catalog matching.
 */
export function expandMusicSearchTerms(rawQuery: string): string[] {
  const clean = (rawQuery || '').trim();
  if (!clean) return [];
  const terms = new Set<string>([clean]);
  for (const [rx, mapped] of ARABIC_TO_ENGLISH_ARTISTS) {
    if (rx.test(clean)) {
      for (const m of mapped) terms.add(m);
    }
  }
  return Array.from(terms).slice(0, 4);
}

export async function fetchItunesMusicFree(
  term: string,
  category: 'arabic' | 'foreign',
  limit = 12
): Promise<MusicCatalogTrack[]> {
  const cleanTerm = term.trim();
  if (!cleanTerm) return [];
  const cacheKey = `${category}::${cleanTerm.toLowerCase()}::${limit}`;
  const hit = itunesCatalogCache.get(cacheKey);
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
        previewUrl?: string;
        artworkUrl100?: string;
      }>;
    };
    const tracks: MusicCatalogTrack[] = (json.results || [])
      .filter(r => r.previewUrl && /^https:\/\//i.test(r.previewUrl) && r.trackName)
      .map(r => {
        const isAr =
          category === 'arabic' ||
          ARABIC_CHAR_RX.test(`${r.trackName || ''} ${r.artistName || ''}`) ||
          /amr diab|sherine|tamer|elissa|nancy|kfoury|hamaki|fairuz|kalth|halim|saher/i.test(r.artistName || '');
        return {
          id: `it_${r.trackId || Math.random().toString(36).slice(2, 9)}`,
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
    itunesCatalogCache.set(cacheKey, { expiresAt: Date.now() + 25 * 60_000, tracks });
    return tracks;
  } catch {
    return [];
  }
}
