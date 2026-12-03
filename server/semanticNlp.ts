import natural from 'natural';
import { franc } from 'franc-min';

export type SemanticDomain =
  | 'food_dessert'
  | 'coffee_drinks'
  | 'weather_season'
  | 'nature_places'
  | 'music_audio'
  | 'tech_apps'
  | 'sports'
  | 'comedy'
  | 'work_study'
  | 'feelings_night'
  | 'science_research'
  | 'cinema_books'
  | 'shopping_prices'
  | 'greeting_chat'
  | 'general';

export type SemanticTone = 'funny' | 'happy' | 'chill' | 'curious' | 'sad' | 'excited' | 'neutral';

export interface SemanticAnalysis {
  lang: 'ar' | 'en';
  domain: SemanticDomain;
  tone: SemanticTone;
  keywords: string[];
  hasQuestion: boolean;
  hasJokeOrLaughter: boolean;
  recommendedReaction: 'like' | 'love' | 'haha' | 'wow' | 'sad';
}

const AR_STOPWORDS = new Set([
  'في', 'من', 'على', 'الى', 'إلى', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك', 'هو', 'هي', 'هم', 'هن',
  'انا', 'أنا', 'انت', 'أنت', 'احنا', 'نحن', 'كان', 'كانت', 'يكون', 'تكون', 'ان', 'أن', 'إن', 'لا', 'لم',
  'لن', 'ما', 'مش', 'ده', 'دي', 'دول', 'كده', 'كذا', 'اوي', 'أوي', 'جدا', 'جدًا', 'بس', 'يعني', 'عشان',
  'علشان', 'لو', 'او', 'أو', 'و', 'ف', 'ب', 'كل', 'بعض', 'غير', 'اللي', 'اللى', 'التي', 'الذي', 'ايه',
  'إيه', 'ليه', 'فين', 'امتى', 'ازاي', 'إزاي', 'يا', 'والله', 'فعلا', 'فعلًا', 'النهارده', 'النهاردة', 'اليوم',
  'حاجة', 'حاجه', 'واحد', 'واحدة', 'المنشور', 'بوست', 'حد', 'كمان', 'برضه', 'عندي', 'معايا', 'عايزين', 'الجو', 'الناس',
]);

const EN_STOPWORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'with', 'this', 'that', 'it', 'you', 'me', 'my', 'we', 'they', 'just', 'very', 'so', 'not', 'have', 'has',
]);

export function normalizeArabicText(raw: string): string {
  return (raw || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
}

const DOMAIN_RULES: Array<{ domain: SemanticDomain; rx: RegExp }> = [
  {
    domain: 'food_dessert',
    rx: /(ايس\s*كريم|جيلاتي|بوظه|شوكولات|فانيليا|كيك|تورته|حلويات|دونات|كنافه|بسبوسه|بيتزا|برجر|شاورما|كشري|ملوخيه|اكل|أكل|مطعم|فطار|غدا|عشا|ساندوتش|كريب|ice\s*cream|gelato|dessert|pizza|burger|food|cake|chocolate|sweet)/i,
  },
  {
    domain: 'coffee_drinks',
    rx: /(قهوه|نسكافيه|لاتيه|اسبريسو|كابتشينو|شاي|عصير|موهيتو|مشروب|كافيه|coffee|espresso|latte|tea|juice|drink)/i,
  },
  {
    domain: 'weather_season',
    rx: /(حر|صيف|شمس|شتا|برد|مطر|جو|طقس|درجه الحراره|نسيم|هوا|غيم|weather|summer|heat|rain|cold|winter|hot)/i,
  },
  {
    domain: 'music_audio',
    rx: /(اغنيه|أغنية|موسيقي|موسيقى|مزيكا|صوت|عود|بيانو|جيتار|لحن|غناء|راب|تراك|مهرجان|music|song|track|beat|melody|guitar|piano)/i,
  },
  {
    domain: 'nature_places',
    rx: /(نيل|بحر|غروب|شروق|سما|نجوم|قمر|سفر|رحله|القاهره|اسكندريه|دهب|شرم|الساحل|جبل|طبيعه|كورنيش|تصوير|صوره|كادر|عدسه|sunset|nile|sea|beach|travel|cairo|alexandria|photo|view)/i,
  },
  {
    domain: 'science_research',
    rx: /(بحث\s*علمي|دراسه|ورقه\s*علميه|علماء|فيزياء|كيمياء|احياء|أحياء|طب|فضاء|فلك|مجره|كم|كوانتم|arxiv|openalex|science|research|paper|physics|biology|chemistry|space|nasa|medical)/i,
  },
  {
    domain: 'tech_apps',
    rx: /(تكنولوجيا|ذكاء\s*اصطناعي|موبايل|هاتف|ايفون|اندرويد|تطبيق|برنامج|ابلكيشن|كمبيوتر|لابتوب|انترنت|سيرفر|شبكه|ai|app|phone|iphone|android|tech|software|device)/i,
  },
  {
    domain: 'sports',
    rx: /(كوره|كورة|ماتش|مباراه|هدف|جول|اهلي|أهلي|زمالك|ليفربول|ريال|برشلونه|صلاح|دوري|بطوله|جيم|تمرين|رياضه|football|soccer|match|goal|gym|workout)/i,
  },
  {
    domain: 'comedy',
    rx: /(نكته|مضحك|هزار|مسخره|فطست|هموت|ضحك|ههه+|كوميدي|ميمز|joke|funny|lmao|haha|lol|comedy|meme|😂|🤣|😆|😹)/i,
  },
  {
    domain: 'cinema_books',
    rx: /(فيلم|مسلسل|سينما|حلقه|ممثل|مخرج|روايه|كتاب|قراءه|شعر|قصه|دراما|انمي|movie|film|series|book|novel|anime|cinema)/i,
  },
  {
    domain: 'work_study',
    rx: /(شغل|وظيفه|مكتب|مشروع|امتحان|مذاكره|جامعه|كليه|تخرج|كورس|نجاح|work|job|study|exam|university|project|office)/i,
  },
  {
    domain: 'shopping_prices',
    rx: /(سعر|اسعار|جنيه|دولار|خصم|عروض|سوق|اونلاين|توصيل|شراء|منتج|براند|price|buy|discount|shop|cost)/i,
  },
  {
    domain: 'feelings_night',
    rx: /(سهر|ليل|هدوء|روقان|تعب|ملل|زهق|فرح|سعاده|حلم|امنيه|ذكريات|تعبان|مبسوط|رايق|mood|night|chill|tired|happy|sad|memories)/i,
  },
  {
    domain: 'greeting_chat',
    rx: /^(اهلا|مرحبا|سلام|السلام عليكم|صباح|مساء|ازيك|عامل ايه|اخبارك|فينكم|هلو|hi|hello|hey|good morning|good evening)/i,
  },
];

export function analyzeSemantics(text: string): SemanticAnalysis {
  const clean = (text || '').trim();
  const norm = normalizeArabicText(clean);
  const arChars = (clean.match(/[\u0600-\u06FF]/g) || []).length;
  const enChars = (clean.match(/[a-zA-Z]/g) || []).length;
  let lang: 'ar' | 'en' = arChars >= enChars ? 'ar' : 'en';
  if (clean.length > 24) {
    try {
      const detected = franc(clean, { minLength: 10 });
      if (detected === 'eng') lang = 'en';
      else if (detected === 'arb' || detected === 'arz') lang = 'ar';
    } catch {
      // keep script heuristic
    }
  }

  let domain: SemanticDomain = 'general';
  for (const rule of DOMAIN_RULES) {
    if (rule.rx.test(norm) || rule.rx.test(clean)) {
      domain = rule.domain;
      break;
    }
  }

  const hasLaughter = /(ههه+|خخخ+|ككك+|😂|🤣|😹|😆|\blol\b|\blmao\b|\bhaha\b|نكته|مضحك|هزار)/i.test(norm);
  const hasSad = /(حزين|تعبان|مخنوق|زعلان|للاسف|وفاه|مات|مرض|وجع|صعب جدا|😢|😔|💔|\bsad\b)/i.test(norm);
  const hasWow = /(سبحان|واو|مش معقول|اخيرا|أخيرًا|مذهل|عظيم|اكتشاف|فضاء|🤯|😮|\bwow\b|\bamazing\b)/i.test(norm);
  const hasLove = /(بحب|احلى|أحلى|جميل|روعه|روقان|مريح|غروب|ايس\s*كريم|شوكولات|قهوه|شاي|موسيقي|❤️|😍|🥰|✨|\blove\b)/i.test(norm);
  const hasQuestion = /[؟?]/.test(clean) || /^(ازاي|ليه|فين|ايه|امتى|هل|مين|كم|ما هو|ما هي|how|what|why|when|where|who)\b/i.test(norm);

  let tone: SemanticTone = 'neutral';
  let recommendedReaction: SemanticAnalysis['recommendedReaction'] = 'like';
  if (hasLaughter) {
    tone = 'funny';
    recommendedReaction = 'haha';
  } else if (hasSad) {
    tone = 'sad';
    recommendedReaction = 'sad';
  } else if (hasWow) {
    tone = 'excited';
    recommendedReaction = 'wow';
  } else if (hasLove) {
    tone = 'happy';
    recommendedReaction = 'love';
  } else if (hasQuestion) {
    tone = 'curious';
    recommendedReaction = 'like';
  }

  // Extract domain-anchored key phrases & TfIdf tokens using `natural`
  const tokenizer = new natural.WordTokenizer();
  const tfidf = new natural.TfIdf();
  tfidf.addDocument(norm.replace(/[^\p{L}\p{N}\s]/gu, ' '));
  const rawTokens = clean
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/@[\w.]+/g, ' ')
    .replace(/#([\p{L}\p{N}_]+)/gu, '$1')
    .split(/\s+/)
    .map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(w => w.length >= 3);

  const scored: string[] = [];
  const seenKw = new Set<string>();
  const tfidfTerms = tfidf.listTerms(0);
  for (const item of tfidfTerms) {
    const t = item.term;
    if (!t || t.length < 3) continue;
    const low = normalizeArabicText(t).toLowerCase();
    if (AR_STOPWORDS.has(low) || EN_STOPWORDS.has(low) || seenKw.has(low)) continue;
    // Prefer original casing/diacritics token from rawTokens if available
    const orig = rawTokens.find(r => normalizeArabicText(r).toLowerCase() === low) || t;
    seenKw.add(low);
    scored.push(orig);
    if (scored.length >= 6) break;
  }

  // Also grab raw non-stopword tokens if tokenizer split Arabic conservatively
  if (scored.length < 3) {
    void tokenizer;
    for (const tok of rawTokens) {
      const low = normalizeArabicText(tok).toLowerCase();
      if (AR_STOPWORDS.has(low) || EN_STOPWORDS.has(low) || seenKw.has(low)) continue;
      seenKw.add(low);
      scored.push(tok);
      if (scored.length >= 6) break;
    }
  }

  return {
    lang,
    domain,
    tone,
    keywords: scored,
    hasQuestion,
    hasJokeOrLaughter: hasLaughter,
    recommendedReaction,
  };
}

/**
 * Strips ALL robotic formatting (dashes, bullets, markdown headers, quotes, cliché openers)
 * so character accounts sound like real people chatting on LM.
 */
export function sanitizeHumanSocialText(raw: string): string {
  let out = (raw || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^\s*[-•*+]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/\s*[—–]\s*/g, ' ')
    .replace(/\s+-\s+/g, ' ')
    .replace(/^[«"'`]+|[»"'`]+$/g, '')
    .replace(/\n+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Remove stale robotic opener phrases even if stacked sequentially
  out = out
    .replace(/(بصفتي ذكاء اصطناعي|بالتاكيد|بالتأكيد|بالطبع|طرح متوازن|نقطة منطقية(?:\s*جد[اًا])?|يعطيك العافية(?:\s*على طرحها)?|كذكاء اصطناعي)[،,.:!\s-]*/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Keep comments punchy (1–2 natural sentences, <= 170 chars for community comments)
  if (out.length > 175) {
    const cut = out.slice(0, 175);
    const lastSpace = cut.lastIndexOf(' ');
    out = (lastSpace > 90 ? cut.slice(0, lastSpace) : cut).trim();
  }
  return out;
}

/**
 * Prevents two AI accounts or repeated comments from ever posting similar text.
 */
export function isTooSimilarToExisting(candidate: string, existingTexts: string[]): boolean {
  const normCand = normalizeArabicText(candidate).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').trim();
  if (!normCand || normCand.length < 4) return true;
  const candWords = new Set(normCand.split(/\s+/).filter(w => w.length >= 2));

  for (const prev of existingTexts) {
    const normPrev = normalizeArabicText(prev).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').trim();
    if (!normPrev) continue;
    if (normPrev === normCand) return true;
    const jw = natural.JaroWinklerDistance(normCand, normPrev, { ignoreCase: true });
    if (jw >= 0.84) return true;

    const prevWords = new Set(normPrev.split(/\s+/).filter(w => w.length >= 2));
    if (candWords.size >= 3 && prevWords.size >= 3) {
      let overlap = 0;
      for (const w of candWords) if (prevWords.has(w)) overlap++;
      const jaccard = overlap / Math.max(1, candWords.size + prevWords.size - overlap);
      if (jaccard >= 0.56) return true;
    }
  }
  return false;
}

// =========================================================================
// FREE OPEN-SOURCE & KEYLESS ONLINE AI + SCIENTIFIC KNOWLEDGE ENGINE ($0)
// =========================================================================
let nextPollinationsSlotAt = 0;

export function canUsePollinationsNow(): boolean {
  return Date.now() >= nextPollinationsSlotAt;
}

export function getPollinationsWaitMs(): number {
  return Math.max(0, nextPollinationsSlotAt - Date.now());
}

/**
 * Calls free keyless Pollinations LLM (`https://text.pollinations.ai/`) cleanly respecting rate limits.
 * Returns null cleanly if cooling down or unavailable so caller can defer or failover without stalling.
 */
export async function callPollinationsFreeLlm(
  systemPrompt: string,
  userPrompt: string,
  options?: { waitIfBusyMs?: number; temperature?: number }
): Promise<string | null> {
  const waitNeeded = getPollinationsWaitMs();
  if (waitNeeded > 0) {
    if (!options?.waitIfBusyMs || waitNeeded > options.waitIfBusyMs) return null;
    await new Promise(r => setTimeout(r, waitNeeded));
  }

  // Reserve slot conservatively (46s window between anonymous IP requests)
  nextPollinationsSlotAt = Date.now() + 46_000;
  try {
    const resp = await fetch('https://text.pollinations.ai/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(14_000),
      body: JSON.stringify({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        model: 'openai',
        seed: Math.floor(Math.random() * 99999),
        private: true,
      }),
    });
    if (!resp.ok) {
      if (resp.status === 402 || resp.status === 429) {
        nextPollinationsSlotAt = Date.now() + 50_000;
      }
      return null;
    }
    const text = (await resp.text()).trim();
    if (!text || /free limit reached|rate limit|error/i.test(text.slice(0, 80))) {
      return null;
    }
    return text;
  } catch {
    return null;
  }
}

export interface OpenScienceSource {
  title: string;
  url: string;
  host: string;
  snippet: string;
}

/**
 * Free Keyless Open-Source Knowledge & Research Retrieval ($0):
 * 1. OpenAlex (open scholarly papers helping researchers/scientists + DOI links)
 * 2. arXiv (physics, CS, math, quantitative science preprints)
 * 3. Open-Meteo (real-time live weather forecasts with zero API keys)
 */
function describeWmoWeatherCode(code?: number): string {
  if (code === undefined || code === null) return 'متغير';
  if (code === 0) return 'سماء صافية';
  if (code <= 3) return 'غائم جزئيًا';
  if (code <= 48) return 'ضباب أو شبورة';
  if (code <= 57) return 'رذاذ خفيف';
  if (code <= 67) return 'أمطار';
  if (code <= 77) return 'ثلوج';
  if (code <= 82) return 'زخات مطر';
  return 'عواصف رعدية';
}

const KNOWN_CITIES_GEO: Array<{ pattern: RegExp; nameAr: string; lat: number; lon: number; tz: string }> = [
  { pattern: /(الاسكندري|اسكندري|alexandria)/i, nameAr: 'الإسكندرية', lat: 31.2001, lon: 29.9187, tz: 'Africa/Cairo' },
  { pattern: /(الجيزه|جيزه|giza)/i, nameAr: 'الجيزة', lat: 30.0131, lon: 31.2089, tz: 'Africa/Cairo' },
  { pattern: /(اسوان|aswan)/i, nameAr: 'أسوان', lat: 24.0889, lon: 32.8998, tz: 'Africa/Cairo' },
  { pattern: /(الاقصر|luxor)/i, nameAr: 'الأقصر', lat: 25.6872, lon: 32.6396, tz: 'Africa/Cairo' },
  { pattern: /(شرم الشيخ|sharm)/i, nameAr: 'شرم الشيخ', lat: 27.9158, lon: 34.33, tz: 'Africa/Cairo' },
  { pattern: /(الغردقه|hurghada)/i, nameAr: 'الغردقة', lat: 27.2579, lon: 33.8116, tz: 'Africa/Cairo' },
  { pattern: /(المنصوره|mansoura)/i, nameAr: 'المنصورة', lat: 31.0409, lon: 31.3785, tz: 'Africa/Cairo' },
  { pattern: /(الرياض|riyadh)/i, nameAr: 'الرياض', lat: 24.7136, lon: 46.6753, tz: 'Asia/Riyadh' },
  { pattern: /(جده|jeddah)/i, nameAr: 'جدة', lat: 21.4858, lon: 39.1925, tz: 'Asia/Riyadh' },
  { pattern: /(مكه|mecca)/i, nameAr: 'مكة المكرمة', lat: 21.3891, lon: 39.8579, tz: 'Asia/Riyadh' },
  { pattern: /(دبي|dubai)/i, nameAr: 'دبي', lat: 25.2048, lon: 55.2708, tz: 'Asia/Dubai' },
  { pattern: /(ابوظبي|ابو ظبي|abu dhabi)/i, nameAr: 'أبوظبي', lat: 24.4539, lon: 54.3773, tz: 'Asia/Dubai' },
  { pattern: /(الدوحه|قطر|doha)/i, nameAr: 'الدوحة', lat: 25.2854, lon: 51.531, tz: 'Asia/Qatar' },
  { pattern: /(الكويت|kuwait)/i, nameAr: 'الكويت', lat: 29.3759, lon: 47.9774, tz: 'Asia/Kuwait' },
  { pattern: /(عمان\s*الاردن|عمان|amman)/i, nameAr: 'عمّان', lat: 31.9454, lon: 35.9284, tz: 'Asia/Amman' },
  { pattern: /(بيروت|لبنان|beirut)/i, nameAr: 'بيروت', lat: 33.8938, lon: 35.5018, tz: 'Asia/Beirut' },
  { pattern: /(بغداد|baghdad)/i, nameAr: 'بغداد', lat: 33.3152, lon: 44.3661, tz: 'Asia/Baghdad' },
  { pattern: /(الرباط|الدار البيضاء|المغرب|casablanca|rabat)/i, nameAr: 'الدار البيضاء', lat: 33.5731, lon: -7.5898, tz: 'Africa/Casablanca' },
  { pattern: /(تونس|tunis)/i, nameAr: 'تونس', lat: 36.8065, lon: 10.1815, tz: 'Africa/Tunis' },
  { pattern: /(لندن|london)/i, nameAr: 'لندن', lat: 51.5074, lon: -0.1278, tz: 'Europe/London' },
  { pattern: /(باريس|paris)/i, nameAr: 'باريس', lat: 48.8566, lon: 2.3522, tz: 'Europe/Paris' },
  { pattern: /(نيويورك|new york)/i, nameAr: 'نيويورك', lat: 40.7128, lon: -74.006, tz: 'America/New_York' },
  { pattern: /(القاهره|قاهره|مصر|cairo|egypt)/i, nameAr: 'القاهرة', lat: 30.0444, lon: 31.2357, tz: 'Africa/Cairo' },
];

async function resolveCityCoordinates(normPrompt: string, rawPrompt: string): Promise<{ name: string; lat: number; lon: number; tz: string }> {
  const matched = KNOWN_CITIES_GEO.find(c => c.pattern.test(normPrompt));
  if (matched) return { name: matched.nameAr, lat: matched.lat, lon: matched.lon, tz: matched.tz };

  const inCityMatch = rawPrompt.match(/(?:في|بـ|in)\s+([أ-يA-Za-z]{3,22})/i);
  if (inCityMatch?.[1]) {
    try {
      const geoRes = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(inCityMatch[1])}&count=1&language=ar&format=json`,
        { signal: AbortSignal.timeout(3000) }
      );
      if (geoRes.ok) {
        const g = (await geoRes.json()) as { results?: Array<{ name?: string; latitude?: number; longitude?: number; timezone?: string }> };
        const top = g.results?.[0];
        if (top && typeof top.latitude === 'number' && typeof top.longitude === 'number') {
          return {
            name: top.name || inCityMatch[1],
            lat: top.latitude,
            lon: top.longitude,
            tz: top.timezone || 'auto',
          };
        }
      }
    } catch {
      // fall back cleanly to Cairo
    }
  }
  return { name: 'القاهرة', lat: 30.0444, lon: 31.2357, tz: 'Africa/Cairo' };
}

export async function fetchOpenScienceAndUtilityContext(prompt: string): Promise<{
  contextText: string | null;
  sources: OpenScienceSource[];
}> {
  const clean = (prompt || '').trim();
  const norm = normalizeArabicText(clean);
  const sources: OpenScienceSource[] = [];
  const snippets: string[] = [];

  const wantsWeather = /(طقس|حاله الطقس|توقعات الطقس|درجه الحراره|درجات الحراره|الاحوال الجويه|الجو|مطر|امطار|هوا|weather|temperature|forecast)/i.test(norm);
  const wantsScience = /(بحث\s*علمي|ورقه\s*علميه|دراسه|علماء|مرجع|مصدر\s*علمي|فيزياء|احياء|كيمياء|طب|فلك|كوانتم|ذكاء\s*اصطناعي|arxiv|openalex|study|research|paper|physics|medical|biology|quantum|neural)/i.test(
    norm
  );

  const jobs: Promise<void>[] = [];

  if (wantsWeather) {
    jobs.push(
      (async () => {
        try {
          const city = await resolveCityCoordinates(norm, clean);
          const r = await fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=${encodeURIComponent(city.tz)}&forecast_days=4`,
            { signal: AbortSignal.timeout(4500) }
          );
          if (!r.ok) return;
          const w = (await r.json()) as {
            current?: {
              temperature_2m?: number;
              relative_humidity_2m?: number;
              apparent_temperature?: number;
              wind_speed_10m?: number;
              weather_code?: number;
            };
            daily?: {
              time?: string[];
              weather_code?: number[];
              temperature_2m_max?: number[];
              temperature_2m_min?: number[];
              precipitation_probability_max?: number[];
            };
          };
          if (w.current?.temperature_2m !== undefined) {
            const cond = describeWmoWeatherCode(w.current.weather_code);
            const days = (w.daily?.time || [])
              .slice(0, 3)
              .map((dt, idx) => {
                const maxT = w.daily?.temperature_2m_max?.[idx] ?? '--';
                const minT = w.daily?.temperature_2m_min?.[idx] ?? '--';
                const dCond = describeWmoWeatherCode(w.daily?.weather_code?.[idx]);
                const rainP = w.daily?.precipitation_probability_max?.[idx];
                const rainStr = typeof rainP === 'number' && rainP > 10 ? ` · احتمال مطر ${rainP}%` : '';
                return `${idx === 0 ? 'اليوم' : idx === 1 ? 'غدًا' : dt}: ${dCond} (${minT}°–${maxT}°م${rainStr})`;
              })
              .join(' | ');
            snippets.push(
              `[توقعات الطقس الحية من Open-Meteo — ${city.name}]: الآن ${w.current.temperature_2m}°م (${cond}، محسوسة ${w.current.apparent_temperature ?? w.current.temperature_2m}°م)، الرطوبة ${w.current.relative_humidity_2m ?? '--'}%، الرياح ${w.current.wind_speed_10m ?? '--'} كم/س. التوقعات للأيام القادمة: ${days}.`
            );
            sources.push({
              title: `Open-Meteo Weather (${city.name})`,
              url: 'https://open-meteo.com/',
              host: 'open-meteo.com',
              snippet: `${w.current.temperature_2m}°C · ${cond}`,
            });
          }
        } catch {
          // ignore
        }
      })()
    );
  }

  if (wantsScience) {
    const queryWords = analyzeSemantics(clean).keywords.slice(0, 4).join(' ') || clean.slice(0, 60);
    jobs.push(
      (async () => {
        try {
          const r = await fetch(
            `https://api.openalex.org/works?search=${encodeURIComponent(queryWords)}&per-page=3&select=title,publication_year,doi,primary_location`,
            { signal: AbortSignal.timeout(4500) }
          );
          if (!r.ok) return;
          const data = (await r.json()) as {
            results?: Array<{
              title?: string;
              publication_year?: number;
              doi?: string;
              primary_location?: { landing_page_url?: string };
            }>;
          };
          for (const w of data.results || []) {
            if (!w.title) continue;
            const link = w.doi || w.primary_location?.landing_page_url || 'https://openalex.org/';
            snippets.push(`[بحث علمي OpenAlex (${w.publication_year || ''})]: ${w.title} — ${link}`);
            sources.push({
              title: `${w.title.slice(0, 80)}`,
              url: link,
              host: 'openalex.org',
              snippet: `${w.publication_year || ''}`,
            });
          }
        } catch {
          // ignore
        }
      })()
    );
  }

  await Promise.all(jobs);
  return {
    contextText: snippets.length > 0 ? snippets.join('\n') : null,
    sources,
  };
}

/**
 * Topic-grounded Egyptian Arabic fallback ONLY if every online LLM is unreachable/cooling down:
 * Always directly answers the actual topic & keywords (NEVER wrong domain, NEVER generic tech text!).
 */
export function buildTopicGroundedHumanComment(
  analysis: SemanticAnalysis,
  sourceText: string,
  recentComments: string[],
  userReplyText?: string
): string {
  const rawKw = analysis.keywords[0] || '';
  const kw = rawKw === 'آيس' || rawKw === 'ايس' ? 'الآيس كريم' : rawKw;
  const kw2 = analysis.keywords[1] || '';

  if (userReplyText) {
    const rSem = analyzeSemantics(userReplyText);
    const rKw = rSem.keywords[0] || kw;
    const replyCandidates: string[] = rSem.hasQuestion
      ? [
          rKw ? `بصراحة على حسب ${rKw} وسياق اليوم` : 'حسب المزاج بصراحة، ليه بتسأل؟',
          'على حسب، إنت شايفها إزاي؟',
          kw ? `مش عارف أحدد أوي في ${kw}، قول لي رأيك` : 'قول لي إنت الأول، إيه اللي في بالك؟',
        ]
      : rSem.hasJokeOrLaughter
        ? [
            'ههههه أيوه كده فكيت الجو',
            'دمك خفيف النهاردة ماشي',
            'هههه طب حلوة دي والله',
          ]
        : [
            rKw ? `طب وإيه الدنيا في حوار ${rKw} ده؟` : 'ماشي، فهمتك.. وبعدين؟',
            kw ? `لسه في بالي موضوع ${kw}` : 'تمام، كمّل سامعك',
            'أيوة تمام ماشي، كنت هتقول إيه تاني؟',
          ];

    for (const c of replyCandidates.sort(() => Math.random() - 0.5)) {
      if (!isTooSimilarToExisting(c, recentComments)) return c;
    }
    return replyCandidates[0];
  }

  const byDomain: Record<SemanticDomain, string[]> = {
    food_dessert: [
      kw ? `يا سلام على ${kw} ده في اليوم ده ملوش حل فعلًا` : 'الأكلة دي تفتح النفس أوي بجد بالهنا',
      'شكله جامد أوي تحب أكتر الفانيليا ولا الشوكولاتة',
      'بصراحة مفيش أحلى من حاجة حلوة زي كده تفرفش اليوم',
      'جوعتني والله دلوقتي حالا نفسي أجربه',
    ],
    coffee_drinks: [
      'أحلى وقت للقهوة فعلًا بيظبط المود كله',
      kw ? `كوباية ${kw} رايقة كده بتغير اليوم كله` : 'المشروب ده لوحده كفيل يعدل المزاج',
      'بالعافية يا سيدي محتاج أعمل لي كوباية أنا كمان دلوقتي',
    ],
    weather_season: [
      'الجو اليومين دول متقلب فعلًا بس لطيف في آخر اليوم',
      kw ? `فعلًا موضوع ${kw} ده محتاج قعدة في حتة طراوة` : 'أهم حاجة حاجة ساقعة تكسر الحر ده',
      'والله الجو ده عايز الواحد يطلع يشم شوية هوا بالليل',
    ],
    music_audio: [
      'الإحساس في الصوت هادي ومريح أوي',
      'المقطع ده رايق جدًا ويليق أوي على وقت الغروب',
      kw ? `اختيار ${kw} ده ذوقه عالي بجد` : 'المزيكا الهادية دي بتفصل الواحد عن الدوشة',
    ],
    nature_places: [
      'اللقطة طالعة رايقة أوي وتفاصيل النور فيها حلوة',
      kw ? `جمال ${kw} في الصور مبيقدمش أبدًا` : 'المنظر ده لوحده يريح العين والأعصاب',
      'تصوير هادي ومظبوط جدًا كأنك هناك فعلًا',
    ],
    science_research: [
      kw ? `مجال ${kw} بيتطور بسرعة رهيبة الفترة دي` : 'المعلومة العلمية دي مفيدة وتستاهل بحث أعمق',
      'حلو أوي لما العلم يترجم لحاجات عملية تفيد الناس يوميًا',
    ],
    tech_apps: [
      kw ? `فكرة ${kw} دي هتسهل حاجات كتير جدًا` : 'التطور في الحتة دي بقى سريع ومبهر بصراحة',
      'المهم بس التجربة تفضل سلسة وبسيطة للمستخدم العادي',
    ],
    sports: [
      'الأداء المرة دي فرق جدًا والروح كانت حلوة في الملعب',
      kw ? `حماس ${kw} ده حاجة تانية خالص` : 'ماتش مشوق لآخر لحظة فعلًا',
    ],
    comedy: [
      'ضحكت بجد الموقف ده بيحصل مع كل الناس تقريبًا',
      'خفة دم ملهاش حل والله فصلتني ضحك',
      'هو ده بالظبط اللي بيحصل كل مرة من غير مبالغة',
    ],
    cinema_books: [
      kw ? `حبيت ترشيح ${kw} ده جدًا يستاهل المشاهدة` : 'العمل ده قصته مختلفة وتشد من أول لحظة',
      'ذوقك رايق في الاختيارات تحب تتابعه بالليل ولا الصبح',
    ],
    work_study: [
      'ربنا يوفقك الخطوة الجاية هتكون أسهل بكتير بعد التركيز ده',
      kw ? `الاستمرار في ${kw} بيفرق على المدى الطويل جدًا` : 'بالتوفيق دائمًا المجهود اللي بتعمله باين',
    ],
    shopping_prices: [
      'الأسعار فعلًا بقت محتاجة الواحد يقارن كويس قبل ما يشتري',
      kw ? `لو لقيت عرض كويس على ${kw} قولنا التجربة` : 'مهم جدًا الجودة مقابل السعر مش الرقم وبس',
    ],
    feelings_night: [
      'هدوء الليل فعلًا بيكون أحسن وقت الواحد يصفى فيه ذهنه',
      'فعلاً ساعات اللحظات البسيطة الهادية هي اللي بتريح البال',
      'يارب دايمًا أيامك رايقة ومليانة طمأنينة',
    ],
    greeting_chat: [
      'منورين الدنيا كلها أخباركم إيه النهاردة',
      'أهلاً وسهلاً يا غالي يومك سعيد وجميل',
    ],
    general: [
      kw && kw2 ? `كلامك عن ${kw} و${kw2} قريب أوي من الواقع` : kw ? `حبيت كلامك عن ${kw} بصراحة` : 'مشاركة لطيفة وواقعية جدًا',
      kw ? `عجبني أوي المنظور ده بخصوص ${kw}` : 'فعلًا ده بيحصل كتير وبيفرق في يومنا',
      sourceText.length < 40 ? 'مختصر بس واصل أوي بجد' : 'كلام خفيف ويدخل القلب على طول',
    ],
  };

  const pool = byDomain[analysis.domain] || byDomain.general;
  for (const cand of [...pool].sort(() => Math.random() - 0.5)) {
    const clean = sanitizeHumanSocialText(cand);
    if (!isTooSimilarToExisting(clean, recentComments)) return clean;
  }
  return sanitizeHumanSocialText(pool[Math.floor(Math.random() * pool.length)]);
}
