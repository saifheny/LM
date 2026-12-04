/**
 * 100% Free Multi-Source Live Internet, World News & Tech Search Helper for LM AI ($0 cost, ZERO API keys!)
 * Combines reliable, CAPTCHA-free open feeds in parallel:
 * 1. Google News RSS (World headlines, Technology headlines, & keyword live news search — Arabic & English)
 * 2. BBC Arabic RSS (live Arabic world & Middle East breaking headlines)
 * 3. Hacker News Algolia Live JSON API (real-time global technology & AI stories)
 * 4. Wikipedia OpenSearch + REST Summary API (Arabic & English encyclopedia context)
 * 5. DuckDuckGo HTML Lite (used opportunistically only when HTTP 200 without bot challenge)
 */

export interface LiveWebSnippet {
  title: string;
  snippet: string;
  url: string;
  source: string;
  publishedAt?: string;
}

export interface WebSourceCitation {
  title: string;
  url: string;
  host: string;
}

export interface ExternalWebImage {
  url: string;
  thumbUrl: string;
  title: string;
  source: string;
  pageUrl: string;
}

export function extractSafeHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '');
  } catch {
    return 'web';
  }
}

const SKIP_SEARCH_RX =
  /^(اهلا|أهلا|مرحبا|مرحبًا|سلام|السلام عليكم|ازيك|إزيك|عامل ايه|شكرا|شكرًا|تمام|حاضر|ماشي|hi|hello|hey|thanks|ok|okay|good morning|good night)[\s!؟?.]*$/i;

const LIVE_INFO_TRIGGERS = [
  /اليوم|الان|الآن|النهارده|النهاردة|حديث|جديد|اخبار|أخبار|عاجل|سعر|اسعار|أسعار|دولار|ذهب|طقس|درجة الحرارة|مباراة|مباريات|نتيجة|بطولة|كاس|كأس|الدوري|من هو|من هي|ما هو|ما هي|كم سعر|متى|موعد|احدث|أحدث|في العالم|العالم|تكنولوجيا|تقنية|التكنولوجيا|التقنية|بحث|ابحث|انترنت|إنترنت|2025|2026|2027/i,
  /\b(today|now|latest|news|breaking|headlines|world|tech|technology|price|rate|weather|score|match|who is|what is|when is|current|search|internet|update|release|2025|2026|2027)\b/i,
];

const NEWS_TOPIC_RX =
  /(اخبار|أخبار|عاجل|العالم|النهارده|النهاردة|اليوم|احدث|أحدث|مستجدات|تطورات|\bnews\b|\bheadlines\b|\bbreaking\b|\bworld\b|\blatest\b|\btoday\b)/i;

const TECH_TOPIC_RX =
  /(تكنولوجيا|التكنولوجيا|تقنية|التقنية|تقني|ذكاء اصطناعي|الذكاء الاصطناعي|برمج|تطبيقات|هواتف|آيفون|ايفون|جوجل|مايكروسوفت|ابل|أبل|\btech\b|\btechnology\b|\bai\b|\bsoftware\b|\bstartup|\bapple\b|\bgoogle\b|\bopenai\b)/i;

const BROAD_WORLD_NEWS_RX =
  /(اخبار\s*(العالم|اليوم|النهارده|النهاردة)|ايه\s*(اخبار|أخبار|الجديد)|ما\s*(اخبار|أخبار|جديد)|world\s*news|top\s*news|latest\s*news|news\s*today)/i;

const EXPLICIT_EXTERNAL_PLATFORM_RX =
  /(واتساب|واتس\s*اب|تليجرام|انستغرام|إنستغرام|انستقرام|سناب|تيك\s*توك|فيسبوك|\bwhatsapp\b|\btelegram\b|\binstagram\b|\btiktok\b|\bfacebook\b)/i;

const INTERNAL_LM_PLATFORM_RX =
  /(في الدردش|في الخاص|دردشتي|دردشات[ي]?|محادثاتي|رسايلي|رسائلي|حسابي|منشوراتي|تعليقاتي|اشعاراتي|إشعاراتي|في\s*(?:ال)?(?:منشورات|بوستات|المجتمع|نبض|مكتبة|مكتبه)|مكتبة\s*(?:الموسيقى|الأغاني|الاغاني|LM)|عملي حظر|عمل لي حظر|عملولي حظر|عملي بلوك|عمل لي بلوك|حظرني|مين حظر|مين عملي|فك البلوك|فك الحظر|الغي الحظر|ألغي الحظر|شيل الحظر|ارفع الحظر|احظر |اعمل حظر|الوكلاء|الشخصيات|في المنصة|على المنصة|في التطبيق|\bLM\b|باسمي|نيابة عني|اعمل فولو|اعمل لايك|ابعت ل|ابعث ل|أرسل ل|راسل |كلم |انشر |علق على|علق ل|امسح منشور|احذف منشور|متابعين|متابعون|ساهر|ميار|زين الشاذلي|سيرين|مريم الشريف|يوسف المنصوري|كريم فؤاد|نور حسن|عمر طارق|تالا|أدهم|ليان|نديم)/i;

const EXPLICIT_WEB_SEARCH_RX =
  /(?:(?:على|في|من|عبر)\s*(?:ال)?(?:إنترنت|انترنت|نت|جوجل|ويب)|\b(?:on\s+the\s+internet|google|web\s*search|online\s+search)\b|(?:توقعات\s*الطقس|حالة\s*الطقس|درجة\s*الحرارة|درجات\s*الحرارة|الأحوال\s*الجوية|\bweather\b|\bforecast\b)|(?:أخبار\s*العالم|اخبار\s*العالم|أخبار\s*اليوم|اخبار\s*اليوم|سعر\s*الدولار|أسعار\s*الذهب|التكنولوجيا|تقنية|\bworld\s*news\b|\btech(?:nology)?\b))/i;

const WEATHER_QUERY_RX =
  /(الطقس|حالة\s*الطقس|توقعات\s*الطقس|درجة\s*الحرارة|درجات\s*الحرارة|الأحوال\s*الجوية|الامطار|الأمطار|\bweather\b|\bforecast\b|\btemperature\b)/i;

export function isWeatherQuery(prompt: string): boolean {
  return WEATHER_QUERY_RX.test((prompt || '').trim());
}

export function isInternalPlatformQuery(prompt: string): boolean {
  const clean = (prompt || '').trim();
  if (!clean) return false;
  if (EXPLICIT_EXTERNAL_PLATFORM_RX.test(clean) && !/(في الدردشة عندي|على\s*LM|في المنصة|حسابي)/i.test(clean)) {
    return false;
  }
  return INTERNAL_LM_PLATFORM_RX.test(clean);
}

export function isExplicitWebOrGeneralQuery(prompt: string): boolean {
  const clean = (prompt || '').trim();
  if (!clean) return false;
  if (isInternalPlatformQuery(clean)) return false;
  return EXPLICIT_WEB_SEARCH_RX.test(clean);
}

export function cleanWebSearchTopic(raw: string): string {
  return (raw || '')
    .replace(/(?:ممكن\s+تقولي|لو\s+سمحت|من\s+فضلك|عايز\s+اعرف|عايز\s+أعرف|قل\s+لي|قولي|قلي)/gi, ' ')
    .replace(/(?:ابحث|دور|فتش|هات|ابحثلي|ابحث\s+لي)\s*(?:على|في|من|عبر)?\s*(?:ال)?(?:إنترنت|انترنت|نت|جوجل|ويب)?\s*(?:عن|حول|بخصوص)?/gi, ' ')
    .replace(/(?:على|في|من|عبر)\s*(?:ال)?(?:إنترنت|انترنت|نت|جوجل|ويب)/gi, ' ')
    .replace(/\b(?:search|google|internet|the\s+web|online|for|about|please|tell\s+me)\b/gi, ' ')
    .replace(/^(?:عن|حول|بخصوص|ما\s+هي|ما\s+هو|إيه|ايه|توقعات|حالة)\s+/gi, ' ')
    .replace(/[؟?!.,،؛:"«»]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function shouldFetchLiveWeb(prompt: string, source?: string): boolean {
  const clean = (prompt || '').trim();
  if (clean.length < 4) return false;
  if (source === 'video_summary' || source === 'post_summary') return false;
  if (SKIP_SEARCH_RX.test(clean)) return false;
  if (isInternalPlatformQuery(clean)) return false;
  if (LIVE_INFO_TRIGGERS.some(rx => rx.test(clean))) return true;
  if (clean.length >= 14 && /[?؟]$/.test(clean)) return true;
  return false;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

function stripHtmlTags(raw: string): string {
  return decodeXmlEntities(raw)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractXmlTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? m[1] : '';
}

export function parseRssItems(xml: string, defaultSource: string, limit = 5): LiveWebSnippet[] {
  const items: LiveWebSnippet[] = [];
  const itemRx = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRx.exec(xml)) !== null && items.length < limit) {
    const block = m[1];
    const title = stripHtmlTags(extractXmlTag(block, 'title')).slice(0, 170);
    const link = decodeXmlEntities(extractXmlTag(block, 'link')).trim();
    const pubDateRaw = stripHtmlTags(extractXmlTag(block, 'pubDate'));
    const sourceTag = stripHtmlTags(extractXmlTag(block, 'source'));
    const desc = stripHtmlTags(extractXmlTag(block, 'description')).slice(0, 220);
    if (!title || !/^https?:\/\//i.test(link)) continue;

    // Avoid duplicating title verbatim inside snippet
    const cleanSnippet = desc && desc !== title && !desc.startsWith(title.slice(0, 35)) ? desc : '';
    items.push({
      title,
      snippet: cleanSnippet,
      url: link,
      source: sourceTag || defaultSource,
      publishedAt: pubDateRaw ? pubDateRaw.slice(0, 25) : undefined,
    });
  }
  return items;
}

async function fetchRssFeed(url: string, defaultSource: string, limit = 5): Promise<LiveWebSnippet[]> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; LM-NewsBot/6.0; +https://lm.app)',
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseRssItems(xml, defaultSource, limit);
  } catch {
    return [];
  }
}

async function fetchHackerNewsTech(limit = 4): Promise<LiveWebSnippet[]> {
  try {
    const res = await fetch(
      `https://hn.algolia.com/api/v1/search_by_date?tags=front_page&hitsPerPage=${limit + 2}`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      hits?: Array<{ title?: string; url?: string; objectID?: string; points?: number; created_at?: string }>;
    };
    const out: LiveWebSnippet[] = [];
    for (const hit of data.hits || []) {
      if (!hit.title) continue;
      const url = hit.url && /^https?:\/\//i.test(hit.url)
        ? hit.url
        : `https://news.ycombinator.com/item?id=${hit.objectID || ''}`;
      out.push({
        title: hit.title.slice(0, 160),
        snippet: hit.points ? `متصدر أخبار التقنية عالميًا (${hit.points} نقطة على Hacker News)` : 'قصة تقنية رائجة اليوم',
        url,
        source: 'Hacker News',
        publishedAt: hit.created_at ? hit.created_at.slice(0, 10) : undefined,
      });
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function searchGoogleNews(query: string): Promise<LiveWebSnippet[]> {
  const topicClean = cleanWebSearchTopic(query) || query.trim();
  const isArabic = /[\u0600-\u06FF]/.test(topicClean || query);
  const hl = isArabic ? 'ar' : 'en';
  const gl = isArabic ? 'EG' : 'US';
  const ceid = isArabic ? 'EG:ar' : 'US:en';

  const wantsNews = NEWS_TOPIC_RX.test(query);
  const wantsTech = TECH_TOPIC_RX.test(topicClean || query);
  const wantsBroadWorld = BROAD_WORLD_NEWS_RX.test(query);

  const tasks: Promise<LiveWebSnippet[]>[] = [];

  if (wantsBroadWorld || (wantsNews && wantsTech)) {
    tasks.push(fetchRssFeed(`https://news.google.com/rss?hl=${hl}&gl=${gl}&ceid=${ceid}`, 'Google News', 4));
    if (isArabic) {
      tasks.push(fetchRssFeed('https://feeds.bbci.co.uk/arabic/rss.xml', 'BBC Arabic', 3));
    }
  }

  if (wantsTech) {
    tasks.push(
      fetchRssFeed(
        `https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=${hl}&gl=${gl}&ceid=${ceid}`,
        'Google Tech News',
        4
      )
    );
    tasks.push(fetchHackerNewsTech(3));
  }

  // Run keyword RSS ONLY on meaningful cleaned topic keywords (never filler "الإنترنت / ابحث")
  if (!wantsBroadWorld && topicClean.length >= 3) {
    const cleanedSearch = topicClean.slice(0, 90);
    tasks.push(
      fetchRssFeed(
        `https://news.google.com/rss/search?q=${encodeURIComponent(cleanedSearch)}&hl=${hl}&gl=${gl}&ceid=${ceid}`,
        'Google News',
        4
      )
    );
  }

  if (tasks.length === 0) {
    tasks.push(fetchRssFeed(`https://news.google.com/rss?hl=${hl}&gl=${gl}&ceid=${ceid}`, 'Google News', 4));
  }

  const buckets = await Promise.all(tasks);
  // Interleave buckets round-robin so both World News and Tech News appear in final top items
  const merged: LiveWebSnippet[] = [];
  const maxLen = Math.max(0, ...buckets.map(b => b.length));
  for (let i = 0; i < maxLen; i++) {
    for (const b of buckets) {
      if (b[i]) merged.push(b[i]);
    }
  }
  return merged;
}

async function searchDuckDuckGoLite(query: string): Promise<LiveWebSnippet[]> {
  try {
    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(3000),
    });
    // HTTP 202 on DDG Lite is an anti-bot challenge page -> ignore immediately
    if (res.status !== 200) return [];
    const html = await res.text();
    const results: LiveWebSnippet[] = [];

    const titleRegex = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    const snippetRegex =
      /<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;

    const titles: Array<{ url: string; title: string }> = [];
    let m: RegExpExecArray | null;
    while ((m = titleRegex.exec(html)) !== null && titles.length < 4) {
      let href = m[1] || '';
      const uddg = href.match(/uddg=([^&]+)/);
      if (uddg) {
        try {
          href = decodeURIComponent(uddg[1]);
        } catch {
          // keep raw
        }
      }
      if (/^https?:\/\//i.test(href)) {
        titles.push({ url: href, title: stripHtmlTags(m[2] || '') });
      }
    }

    const snippets: string[] = [];
    while ((m = snippetRegex.exec(html)) !== null && snippets.length < 4) {
      snippets.push(stripHtmlTags(m[1] || m[2] || ''));
    }

    for (let i = 0; i < titles.length; i++) {
      if (!titles[i].title) continue;
      results.push({
        title: titles[i].title.slice(0, 140),
        snippet: (snippets[i] || '').slice(0, 260),
        url: titles[i].url,
        source: 'DuckDuckGo',
      });
    }
    return results;
  } catch {
    return [];
  }
}

async function searchWikipedia(query: string): Promise<LiveWebSnippet[]> {
  const isArabic = /[\u0600-\u06FF]/.test(query);
  const wikiLang = isArabic ? 'ar' : 'en';
  try {
    const searchUrl = `https://${wikiLang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query.slice(0, 100))}&limit=2&namespace=0&format=json`;
    const res = await fetch(searchUrl, {
      headers: { 'User-Agent': 'LM-SuperApp/6.0 (https://lm.app)' },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return [];
    const arr = (await res.json()) as [string, string[], string[], string[]];
    const titles = arr[1] || [];
    const urls = arr[3] || [];
    const out: LiveWebSnippet[] = [];

    for (let i = 0; i < Math.min(2, titles.length); i++) {
      const title = titles[i];
      if (!title) continue;
      try {
        const sumRes = await fetch(
          `https://${wikiLang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
          {
            headers: { 'User-Agent': 'LM-SuperApp/6.0 (https://lm.app)' },
            signal: AbortSignal.timeout(2200),
          }
        );
        if (sumRes.ok) {
          const sum = (await sumRes.json()) as {
            title?: string;
            extract?: string;
            content_urls?: { desktop?: { page?: string } };
          };
          if (sum.extract) {
            out.push({
              title: sum.title || title,
              snippet: sum.extract.slice(0, 320),
              url: sum.content_urls?.desktop?.page || urls[i] || `https://${wikiLang}.wikipedia.org/wiki/${encodeURIComponent(title)}`,
              source: `Wikipedia (${wikiLang.toUpperCase()})`,
            });
          }
        }
      } catch {
        // skip individual wiki summary timeout
      }
    }
    return out;
  } catch {
    return [];
  }
}

function normalizeTopicToken(s: string): string {
  return s
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .replace(/^ال(?=[أ-ي]{3,}|[a-z])/i, '')
    .trim();
}

const GENERIC_QUERY_WORDS = new Set([
  'اليوم', 'النهارده', 'النهاردة', 'حديث', 'جديد', 'اخبار', 'عالم', 'العالم', 'توقعات',
  'معلومات', 'تفاصيل', 'بحث', 'ابحث', 'انترنت', 'جوجل', 'ويب', 'today', 'latest', 'news', 'search',
]);

function isSnippetTopicallyRelevant(item: LiveWebSnippet, topicTokens: string[], isBroadFeed: boolean): boolean {
  if (isBroadFeed || topicTokens.length === 0) return true;
  const hay = normalizeTopicToken(`${item.title} ${item.snippet || ''}`);
  return topicTokens.some(tok => {
    if (hay.includes(tok)) return true;
    const bare = tok.replace(/^ال/, '');
    return bare.length >= 3 && hay.includes(bare);
  });
}

export async function gatherLiveWebBundle(query: string): Promise<{
  contextText: string | null;
  sources: WebSourceCitation[];
}> {
  const clean = query.trim().slice(0, 180);
  if (!clean) return { contextText: null, sources: [] };

  // Pure Weather forecasts are handled cleanly by Open-Meteo Meteorological API (avoid news clickbait!)
  if (isWeatherQuery(clean) && !NEWS_TOPIC_RX.test(clean)) {
    return { contextText: null, sources: [] };
  }

  const topicClean = cleanWebSearchTopic(clean) || clean;
  const topicTokens = Array.from(
    new Set(
      topicClean
        .split(/\s+/)
        .map(normalizeTopicToken)
        .filter(t => t.length >= 3 && !GENERIC_QUERY_WORDS.has(t))
    )
  );
  const isBroadFeed = BROAD_WORLD_NEWS_RX.test(clean) || TECH_TOPIC_RX.test(topicClean);

  const [newsItems, ddg, wiki] = await Promise.all([
    searchGoogleNews(clean),
    searchDuckDuckGoLite(topicClean),
    searchWikipedia(topicClean),
  ]);

  const seenKeys = new Set<string>();
  const combined: LiveWebSnippet[] = [];
  for (const item of [...ddg, ...wiki, ...newsItems]) {
    if (!item.title || (!item.snippet && !item.url)) continue;
    if (!isSnippetTopicallyRelevant(item, topicTokens, isBroadFeed)) continue;
    const dedupKey = item.title.toLowerCase().slice(0, 55);
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);
    combined.push(item);
    if (combined.length >= 8) break;
  }
  if (combined.length === 0) return { contextText: null, sources: [] };

  const lines = combined.map((item, idx) => {
    const datePart = item.publishedAt ? ` | ${item.publishedAt}` : '';
    const detailPart = item.snippet ? `: ${item.snippet}` : '';
    return `${idx + 1}. ${item.title} (${item.source}${datePart})${detailPart} — ${item.url}`;
  });

  const sources: WebSourceCitation[] = combined
    .filter(item => /^https?:\/\//i.test(item.url))
    .slice(0, 6)
    .map(item => ({
      title: item.title.slice(0, 90),
      url: item.url,
      host: item.source || extractSafeHost(item.url),
    }));

  return {
    contextText: `[نتائج بحث وأخبار حية من الإنترنت تم جلبها الآن بواسطة خادم LM — يجب عليك الاعتماد عليها وتلخيص أبرزها للمستخدم مباشرة بأسلوب واضح ومنظّم، ولا تقل أبدًا إنه ليس لديك وصول للأخبار الحية]:\n${lines.join('\n')}`,
    sources,
  };
}

export async function gatherLiveWebContext(query: string): Promise<string | null> {
  const bundle = await gatherLiveWebBundle(query);
  return bundle.contextText;
}

/**
 * 100% Free SSRF-Safe External Web Image & Organized Encyclopedia Lookup:
 * Queries Wikimedia Commons + Arabic/English Wikipedia PageImages (zero API keys, zero CAPTCHAs)
 * when matching media does not exist inside LM's local library.
 */
export async function searchExternalImagesAndInfo(rawQuery: string): Promise<{
  images: ExternalWebImage[];
  snippets: LiveWebSnippet[];
  sources: WebSourceCitation[];
  organizedSummary: string | null;
}> {
  const topic = (cleanWebSearchTopic(rawQuery) || rawQuery || '').trim().slice(0, 100);
  if (topic.length < 2) {
    return { images: [], snippets: [], sources: [], organizedSummary: null };
  }

  const isArabic = /[\u0600-\u06FF]/.test(topic);
  const wikiHost = isArabic ? 'ar.wikipedia.org' : 'en.wikipedia.org';

  async function fetchWikiPageImages(host: string): Promise<{ imgs: ExternalWebImage[]; notes: LiveWebSnippet[] }> {
    try {
      const url = `https://${host}/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
        topic
      )}&gsrlimit=4&prop=pageimages|extracts&piprop=thumbnail|original&pithumbsize=1080&exintro=1&explaintext=1&exchars=260&format=json`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'LM-SuperApp/6.0 (https://lm.app)' },
        signal: AbortSignal.timeout(3500),
      });
      if (!res.ok) return { imgs: [], notes: [] };
      const data = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              pageid?: number;
              title?: string;
              extract?: string;
              thumbnail?: { source?: string; width?: number; height?: number };
              original?: { source?: string };
            }
          >;
        };
      };
      const imgs: ExternalWebImage[] = [];
      const notes: LiveWebSnippet[] = [];
      for (const page of Object.values(data.query?.pages || {})) {
        const title = String(page.title || '').trim();
        const pageUrl = `https://${host}/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
        const thumb = page.thumbnail?.source || '';
        const orig = page.original?.source || thumb;
        if (orig && /^https:\/\//i.test(orig) && !/\.svg(\?|$)/i.test(orig)) {
          imgs.push({
            url: thumb && /^https:\/\//i.test(thumb) ? thumb : orig,
            thumbUrl: thumb || orig,
            title: title || topic,
            source: host.startsWith('ar.') ? 'موسوعة ويكيبيديا العربية' : 'Wikipedia Media',
            pageUrl,
          });
        }
        if (title && page.extract) {
          notes.push({
            title,
            snippet: String(page.extract).trim().slice(0, 240),
            url: pageUrl,
            source: host.startsWith('ar.') ? 'ويكيبيديا' : 'Wikipedia',
          });
        }
      }
      return { imgs, notes };
    } catch {
      return { imgs: [], notes: [] };
    }
  }

  async function fetchCommonsImages(): Promise<ExternalWebImage[]> {
    try {
      const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
        `${topic} filetype:bitmap`
      )}&gsrlimit=5&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=1080&format=json`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'LM-SuperApp/6.0 (https://lm.app)' },
        signal: AbortSignal.timeout(3500),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              imageinfo?: Array<{
                url?: string;
                thumburl?: string;
                descriptionurl?: string;
                mime?: string;
                width?: number;
                height?: number;
              }>;
            }
          >;
        };
      };
      const out: ExternalWebImage[] = [];
      for (const page of Object.values(data.query?.pages || {})) {
        const info = page.imageinfo?.[0];
        if (!info) continue;
        const mime = String(info.mime || '');
        if (!/^image\/(jpeg|png|webp)$/i.test(mime)) continue;
        if ((info.width || 0) < 220 || (info.height || 0) < 180) continue;
        const bestUrl = info.thumburl || info.url || '';
        if (!/^https:\/\//i.test(bestUrl)) continue;
        const cleanTitle = String(page.title || topic)
          .replace(/^File:/i, '')
          .replace(/\.[a-z0-9]+$/i, '')
          .replace(/[_-]+/g, ' ')
          .trim()
          .slice(0, 80);
        out.push({
          url: bestUrl,
          thumbUrl: bestUrl,
          title: cleanTitle || topic,
          source: 'Wikimedia Commons',
          pageUrl: info.descriptionurl && /^https:\/\//i.test(info.descriptionurl) ? info.descriptionurl : bestUrl,
        });
      }
      return out;
    } catch {
      return [];
    }
  }

  const [primaryWiki, fallbackWiki, commonsImgs, webBundle] = await Promise.all([
    fetchWikiPageImages(wikiHost),
    isArabic ? Promise.resolve({ imgs: [], notes: [] }) : fetchWikiPageImages('ar.wikipedia.org'),
    fetchCommonsImages(),
    gatherLiveWebBundle(topic),
  ]);

  const seenImg = new Set<string>();
  const images: ExternalWebImage[] = [];
  for (const img of [...primaryWiki.imgs, ...commonsImgs, ...fallbackWiki.imgs]) {
    if (!img.url || seenImg.has(img.url)) continue;
    seenImg.add(img.url);
    images.push(img);
    if (images.length >= 6) break;
  }

  const snippets = [...primaryWiki.notes, ...fallbackWiki.notes];
  const sourcesMap = new Map<string, WebSourceCitation>();
  for (const s of [...snippets.map(n => ({ title: n.title, url: n.url, host: n.source })), ...webBundle.sources]) {
    if (s.url && /^https:\/\//i.test(s.url) && !sourcesMap.has(s.url)) {
      sourcesMap.set(s.url, s);
    }
  }
  const sources = Array.from(sourcesMap.values()).slice(0, 6);

  const summaryParts: string[] = [];
  if (images.length > 0) {
    summaryParts.push(
      `صور مطابقة من المكتبة الخارجية:\n` +
        images.slice(0, 4).map((im, i) => `• صورة ${i + 1}: ${im.title} (${im.source}) -> ${im.url}`).join('\n')
    );
  }
  if (snippets.length > 0) {
    summaryParts.push(
      `ملخص معرفي منظّم:\n` + snippets.slice(0, 3).map(n => `• ${n.title}: ${n.snippet}`).join('\n')
    );
  }
  if (webBundle.contextText) {
    summaryParts.push(webBundle.contextText);
  }

  return {
    images,
    snippets,
    sources,
    organizedSummary: summaryParts.length > 0 ? summaryParts.join('\n\n') : null,
  };
}
