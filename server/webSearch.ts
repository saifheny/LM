/**
 * 100% Free Multi-Source Live Internet, World News & Tech Search Helper for LM AI ($0 cost, ZERO API keys!)
 * Combines reliable, CAPTCHA-free open feeds in parallel:
 * 1. Google News RSS (World headlines, Technology headlines, & keyword live news search — Arabic & English)
 * 2. BBC Arabic RSS (live Arabic world & Middle East breaking headlines)
 * 3. Hacker News Algolia Live JSON API (real-time global technology & AI stories)
 * 4. Wikipedia OpenSearch + REST Summary API (Arabic & English encyclopedia context)
 * 5. DuckDuckGo HTML Lite (used opportunistically only when HTTP 200 without bot challenge)
 */

import dns from 'node:dns';

try {
  dns.setDefaultResultOrder?.('ipv4first');
} catch {
  // ignore DNS order hint on unsupported runtimes
}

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
 * Checks that an external URL uses strict HTTPS and does not target localhost or private LAN ranges (SSRF guard).
 */
export function isSafePublicHttpsUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '::1' ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^0\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function hasValidImageMagicBytes(buf: Buffer): boolean {
  if (!buf || buf.length < 12) return false;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG: 89 50 4E 47
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  // GIF: GIF8
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return true;
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return true;
  }
  // AVIF / HEIC: ....ftyp
  if (buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) return true;
  return false;
}

function inferImageExtFromContentTypeOrBytes(contentType: string, buf?: Buffer): string {
  if (buf && buf.length >= 12) {
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'gif';
    if (buf[0] === 0x52 && buf[1] === 0x49 && buf[8] === 0x57 && buf[9] === 0x45) return 'webp';
    if (buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) return 'avif';
  }
  const ct = contentType.toLowerCase();
  if (ct.includes('png')) return 'png';
  if (ct.includes('webp')) return 'webp';
  if (ct.includes('gif')) return 'gif';
  if (ct.includes('avif')) return 'avif';
  return 'jpg';
}

/**
 * Verifies live via HTTP request that a candidate URL actually returns a real raster image
 * (uses fast HTTP HEAD first, then clean GET + magic-byte validation without mid-stream abort races).
 */
export async function verifyImageUrlIsReal(rawUrl: string): Promise<{ ok: boolean; contentType?: string; ext?: string }> {
  if (!isSafePublicHttpsUrl(rawUrl)) return { ok: false };
  const headers = {
    'User-Agent': 'LM-SuperApp/6.0 (https://lm.app)',
    Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.9',
  };
  try {
    const headRes = await fetch(rawUrl, {
      method: 'HEAD',
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(5500),
    });
    const headCt = String(headRes.headers.get('content-type') || '').toLowerCase();
    const headLen = Number(headRes.headers.get('content-length') || 0);
    if (headRes.ok && /^image\/(?:jpeg|jpg|png|webp|gif|avif)\b/.test(headCt) && (headLen === 0 || headLen >= 1200)) {
      return {
        ok: true,
        contentType: headCt.split(';')[0].trim(),
        ext: inferImageExtFromContentTypeOrBytes(headCt),
      };
    }
    if (headRes.status !== 405 && headRes.status !== 403 && headRes.status !== 400 && headRes.status !== 200) {
      return { ok: false };
    }
  } catch {
    // Some image CDNs reject HEAD -> cleanly verify via GET below
  }

  try {
    const res = await fetch(rawUrl, {
      method: 'GET',
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return { ok: false };
    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    if (!/^image\/(?:jpeg|jpg|png|webp|gif|avif)\b/.test(ct)) return { ok: false };
    const lenHeader = Number(res.headers.get('content-length') || 0);
    if (lenHeader > 8 * 1024 * 1024 || (lenHeader > 0 && lenHeader < 1200)) return { ok: false };
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1200 || buf.length > 8 * 1024 * 1024 || !hasValidImageMagicBytes(buf)) {
      return { ok: false };
    }
    return {
      ok: true,
      contentType: ct.split(';')[0].trim(),
      ext: inferImageExtFromContentTypeOrBytes(ct, buf),
    };
  } catch {
    return { ok: false };
  }
}

/**
 * Downloads a verified external HTTPS image safely (<= 6MB, validated magic bytes) into a caller-supplied directory.
 */
export async function downloadVerifiedExternalImage(
  rawUrl: string,
  destDir: string,
  filePrefix = 'ext'
): Promise<{ localFilename: string; ext: string } | null> {
  if (!isSafePublicHttpsUrl(rawUrl)) return null;
  try {
    const fsNode = await import('node:fs');
    const pathNode = await import('node:path');
    const cryptoNode = await import('node:crypto');
    const res = await fetch(rawUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; LM-MediaFetcher/6.0; +https://lm.app)',
        Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return null;
    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    if (!/^image\/(?:jpeg|jpg|png|webp|gif|avif)\b/.test(ct)) return null;
    const ab = await res.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.length < 1500 || buf.length > 6 * 1024 * 1024 || !hasValidImageMagicBytes(buf)) {
      return null;
    }
    const ext = inferImageExtFromContentTypeOrBytes(ct, buf);
    fsNode.mkdirSync(destDir, { recursive: true });
    const hash = cryptoNode.createHash('sha1').update(rawUrl).digest('hex').slice(0, 14);
    const filename = `${filePrefix}_${hash}.${ext}`;
    fsNode.writeFileSync(pathNode.join(destDir, filename), buf);
    return { localFilename: filename, ext };
  } catch {
    return null;
  }
}

const ARABIC_TO_ENGLISH_MEDIA_MAP: Array<[RegExp, string]> = [
  [/(?:تكنولوجيا|التكنولوجيا|تقنية|التقنية|ذكاء\s*اصطناعي|روبوت|برمجة|كمبيوتر|لابتوب|حاسوب|موبايل|هاتف|شبكات)/i, 'technology computer'],
  [/(?:ملابس|لبس|أزياء|ازياء|موضة|فاشون|تيشيرت|قميص|بنطلون|جاكيت|معطف|فستان|حذاء|أحذية|شتوي|صيفي|كاجوال)/i, 'fashion clothing'],
  [/(?:للكبار|كبار|رجالي|حريمي|كلاسيك|بدلة|ساعة|ساعات|عطر|عطور|فخامة|أنيق|اناقه|أناقة|لايف\s*ستايل)/i, 'luxury fashion watch'],
  [/(?:سيارة|سيارات|عربية|عربيات|موتور|رياضية|قيادة|سباق)/i, 'sports car'],
  [/(?:قهوة|كافيه|إسبريسو|اسبريسو|شاي|مشروب|كابتشينو)/i, 'coffee cafe'],
  [/(?:طعام|أكل|اكل|مطعم|وجبة|شيف|حلويات|كيك|بيتزا)/i, 'food dish'],
  [/(?:سفر|سياحة|بحر|شاطئ|جبل|جبال|صحراء|نيل|القاهرة|مصر|طبيعة|غابة|سماء|غروب)/i, 'nature landscape'],
  [/(?:رياضة|كرة\s*قدم|جيم|لياقة|تمارين|جري)/i, 'fitness workout'],
  [/(?:موسيقى|أغنية|غناء|عزف|جيتار|بيانو|سماعات|استوديو)/i, 'music studio'],
  [/(?:كتاب|كتب|قراءة|مكتبة|دراسة|تعليم|جامعة)/i, 'books library'],
  [/(?:ألعاب|قيمنج|بلايستيشن|جيمينج|كمبيوتر\s*ألعاب)/i, 'gaming desk'],
  [/(?:بيزنس|عمل|شركة|شركات|مكتب|ريادة\s*أعمال|تسويق|نجاح)/i, 'business office'],
  [/(?:صحة|طب|مستشفى|دكتور|عناية|تغذية)/i, 'health wellness'],
  [/(?:حيوانات|قط|قطة|قطط|كلب|كلاب|خيل|طيور)/i, 'wildlife animal'],
  [/(?:فن|تصميم|رسم|جرافيك|تصوير|كاميرا|فوتوغراف)/i, 'camera photography'],
];

/**
 * Converts any Arabic or bilingual topic into crisp English stock-search keywords
 * so Openverse, Wikimedia Commons, and global stock libraries return rich accurate photography.
 */
export function expandMediaSearchKeywords(rawTopic: string): { primary: string; englishStockQuery: string } {
  const cleaned = (cleanWebSearchTopic(rawTopic) || rawTopic || '').trim().slice(0, 120);
  if (!cleaned) return { primary: '', englishStockQuery: '' };

  if (!/[\u0600-\u06FF]/.test(cleaned)) {
    return { primary: cleaned, englishStockQuery: cleaned };
  }

  const matchedTerms: string[] = [];
  for (const [rx, en] of ARABIC_TO_ENGLISH_MEDIA_MAP) {
    if (rx.test(cleaned)) {
      matchedTerms.push(en);
    }
  }
  const englishStockQuery =
    matchedTerms.length > 0
      ? Array.from(new Set(matchedTerms.join(' ').split(/\s+/))).slice(0, 3).join(' ')
      : cleaned;

  return { primary: cleaned, englishStockQuery };
}

/**
 * Uses any configured fast AI key to translate uncommon Arabic image requests into 3-5 precise English stock keywords.
 */
async function translateTopicToEnglishStockViaLlm(
  topic: string,
  keys?: { groqApiKey?: string; geminiApiKey?: string }
): Promise<string | null> {
  if (!topic || !/[\u0600-\u06FF]/.test(topic)) return null;
  try {
    if (keys?.groqApiKey) {
      const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${keys.groqApiKey}` },
        signal: AbortSignal.timeout(2200),
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          temperature: 0,
          max_tokens: 24,
          messages: [
            {
              role: 'system',
              content:
                'Convert the user topic into 2-4 clean English stock-photo search keywords ONLY. Output only words separated by spaces, zero punctuation or explanation.',
            },
            { role: 'user', content: topic },
          ],
        }),
      });
      if (resp.ok) {
        const d = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const txt = (d.choices?.[0]?.message?.content || '')
          .replace(/[^a-zA-Z0-9\s-]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (txt.length >= 3) return txt.split(/\s+/).slice(0, 5).join(' ');
      }
    }
  } catch {
    // fallback silently to dictionary expansion
  }
  return null;
}

/**
 * Multi-Library SSRF-Safe Stock & Web Photo Search with Real HTTP Image Verification:
 * Queries massive documented libraries (Openverse WordPress/StockSnap + Openverse All + Wikimedia Commons
 * + Arabic/English Wikipedia + optional Pexels/Unsplash/Pixabay official APIs) and verifies each selected
 * URL via HTTP byte/header probing so only genuine, loadable photos are returned.
 */
export async function searchExternalImagesAndInfo(
  rawQuery: string,
  options: { groqApiKey?: string; geminiApiKey?: string; verifyImages?: boolean; maxVerified?: number } = {}
): Promise<{
  images: ExternalWebImage[];
  snippets: LiveWebSnippet[];
  sources: WebSourceCitation[];
  organizedSummary: string | null;
}> {
  const expanded = expandMediaSearchKeywords(rawQuery);
  const topic = expanded.primary;
  if (topic.length < 2) {
    return { images: [], snippets: [], sources: [], organizedSummary: null };
  }

  const needsLlmTranslation = /[\u0600-\u06FF]/.test(expanded.englishStockQuery);
  const llmEnglish = needsLlmTranslation
    ? await translateTopicToEnglishStockViaLlm(topic, { groqApiKey: options.groqApiKey, geminiApiKey: options.geminiApiKey })
    : null;
  const stockQueryEn = (llmEnglish || expanded.englishStockQuery || topic).slice(0, 90);
  const isArabic = /[\u0600-\u06FF]/.test(topic);
  const wikiHost = isArabic ? 'ar.wikipedia.org' : 'en.wikipedia.org';

  async function fetchOpenverseImages(q: string, curatedOnly: boolean): Promise<ExternalWebImage[]> {
    try {
      const sourceParam = curatedOnly ? '&source=wordpress' : '&extension=jpg,png,webp';
      const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=8&mature=false&filter_dead=true${sourceParam}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'LM-SuperApp/6.0 (+https://lm.app)', Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        results?: Array<{
          url?: string;
          thumbnail?: string;
          title?: string;
          source?: string;
          foreign_landing_url?: string;
          width?: number;
          height?: number;
          mature?: boolean;
        }>;
      };
      const spamRx = /(?:porn|xxx|nude|nsfw|fuck|shit|second\s*life|slurl|screenshot)/i;
      const out: ExternalWebImage[] = [];
      for (const item of data.results || []) {
        if (item.mature) continue;
        const imgUrl = String(item.url || '').trim();
        if (!isSafePublicHttpsUrl(imgUrl)) continue;
        if ((item.width && item.width < 260) || (item.height && item.height < 200)) continue;
        const title = String(item.title || topic).replace(/\s+/g, ' ').trim();
        if (spamRx.test(title)) continue;
        const sourceLabel =
          item.source === 'wordpress'
            ? 'Openverse Stock (WordPress)'
            : item.source === 'stocksnap'
              ? 'StockSnap / Openverse'
              : `Openverse (${item.source || 'CC'})`;
        out.push({
          url: imgUrl,
          thumbUrl: item.thumbnail && isSafePublicHttpsUrl(item.thumbnail) ? item.thumbnail : imgUrl,
          title: title.slice(0, 85) || topic,
          source: sourceLabel,
          pageUrl:
            item.foreign_landing_url && isSafePublicHttpsUrl(item.foreign_landing_url)
              ? item.foreign_landing_url
              : imgUrl,
        });
      }
      return out;
    } catch {
      return [];
    }
  }

  async function fetchOptionalOfficialStockApis(q: string): Promise<ExternalWebImage[]> {
    const out: ExternalWebImage[] = [];
    const pexelsKey = process.env.PEXELS_API_KEY || '';
    const unsplashKey = process.env.UNSPLASH_ACCESS_KEY || '';
    const pixabayKey = process.env.PIXABAY_API_KEY || '';
    const tasks: Promise<void>[] = [];

    if (pexelsKey) {
      tasks.push(
        fetch(`https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=4`, {
          headers: { Authorization: pexelsKey },
          signal: AbortSignal.timeout(3500),
        })
          .then(r => (r.ok ? r.json() : null))
          .then((d: { photos?: Array<{ url?: string; alt?: string; src?: { large?: string; medium?: string } }> } | null) => {
            for (const p of d?.photos || []) {
              const best = p.src?.large || p.src?.medium || '';
              if (isSafePublicHttpsUrl(best)) {
                out.push({
                  url: best,
                  thumbUrl: p.src?.medium || best,
                  title: String(p.alt || q).slice(0, 80),
                  source: 'Pexels Stock',
                  pageUrl: p.url && isSafePublicHttpsUrl(p.url) ? p.url : best,
                });
              }
            }
          })
          .catch(() => {})
      );
    }

    if (unsplashKey) {
      tasks.push(
        fetch(`https://api.unsplash.com/search/photos?query=${encodeURIComponent(q)}&per_page=4`, {
          headers: { Authorization: `Client-ID ${unsplashKey}` },
          signal: AbortSignal.timeout(3500),
        })
          .then(r => (r.ok ? r.json() : null))
          .then(
            (
              d: {
                results?: Array<{
                  alt_description?: string;
                  links?: { html?: string };
                  urls?: { regular?: string; small?: string };
                }>;
              } | null
            ) => {
              for (const p of d?.results || []) {
                const best = p.urls?.regular || p.urls?.small || '';
                if (isSafePublicHttpsUrl(best)) {
                  out.push({
                    url: best,
                    thumbUrl: p.urls?.small || best,
                    title: String(p.alt_description || q).slice(0, 80),
                    source: 'Unsplash Stock',
                    pageUrl: p.links?.html && isSafePublicHttpsUrl(p.links.html) ? p.links.html : best,
                  });
                }
              }
            }
          )
          .catch(() => {})
      );
    }

    if (pixabayKey) {
      tasks.push(
        fetch(
          `https://pixabay.com/api/?key=${encodeURIComponent(pixabayKey)}&q=${encodeURIComponent(q)}&image_type=photo&safesearch=true&per_page=4`,
          { signal: AbortSignal.timeout(3500) }
        )
          .then(r => (r.ok ? r.json() : null))
          .then((d: { hits?: Array<{ webformatURL?: string; largeImageURL?: string; tags?: string; pageURL?: string }> } | null) => {
            for (const h of d?.hits || []) {
              const best = h.largeImageURL || h.webformatURL || '';
              if (isSafePublicHttpsUrl(best)) {
                out.push({
                  url: best,
                  thumbUrl: h.webformatURL || best,
                  title: String(h.tags || q).slice(0, 80),
                  source: 'Pixabay Stock',
                  pageUrl: h.pageURL && isSafePublicHttpsUrl(h.pageURL) ? h.pageURL : best,
                });
              }
            }
          })
          .catch(() => {})
      );
    }

    if (tasks.length > 0) await Promise.all(tasks);
    return out;
  }

  async function fetchWikiPageImages(host: string, q: string): Promise<{ imgs: ExternalWebImage[]; notes: LiveWebSnippet[] }> {
    try {
      const url = `https://${host}/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
        q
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
        if (orig && isSafePublicHttpsUrl(orig) && !/\.svg(\?|$)/i.test(orig)) {
          const best = thumb && isSafePublicHttpsUrl(thumb) && !/\.svg(\?|$)/i.test(thumb) ? thumb : orig;
          imgs.push({
            url: best,
            thumbUrl: thumb && isSafePublicHttpsUrl(thumb) ? thumb : best,
            title: title || q,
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

  async function fetchCommonsImages(q: string): Promise<ExternalWebImage[]> {
    try {
      const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
        `${q} filetype:bitmap`
      )}&gsrlimit=6&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=1080&format=json`;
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
        if ((info.width || 0) < 260 || (info.height || 0) < 200) continue;
        const bestUrl = info.thumburl || info.url || '';
        if (!isSafePublicHttpsUrl(bestUrl)) continue;
        const cleanTitle = String(page.title || q)
          .replace(/^File:/i, '')
          .replace(/\.[a-z0-9]+$/i, '')
          .replace(/[_-]+/g, ' ')
          .trim()
          .slice(0, 80);
        out.push({
          url: bestUrl,
          thumbUrl: bestUrl,
          title: cleanTitle || q,
          source: 'Wikimedia Commons',
          pageUrl: info.descriptionurl && isSafePublicHttpsUrl(info.descriptionurl) ? info.descriptionurl : bestUrl,
        });
      }
      return out;
    } catch {
      return [];
    }
  }

  const [officialStock, openverseCurated, openverseAll, primaryWiki, englishWiki, commonsImgs, webBundle] =
    await Promise.all([
      fetchOptionalOfficialStockApis(stockQueryEn),
      fetchOpenverseImages(stockQueryEn, true),
      fetchOpenverseImages(stockQueryEn, false),
      fetchWikiPageImages(wikiHost, topic),
      isArabic && stockQueryEn !== topic
        ? fetchWikiPageImages('en.wikipedia.org', stockQueryEn)
        : Promise.resolve({ imgs: [], notes: [] }),
      fetchCommonsImages(stockQueryEn),
      gatherLiveWebBundle(topic),
    ]);

  const hasTranslatedStockQuery = isArabic && stockQueryEn !== topic;
  const buckets = hasTranslatedStockQuery
    ? [officialStock, openverseCurated, englishWiki.imgs, commonsImgs, openverseAll, primaryWiki.imgs]
    : [officialStock, openverseCurated, primaryWiki.imgs, commonsImgs, englishWiki.imgs, openverseAll];
  const seenImg = new Set<string>();
  const rawCandidates: ExternalWebImage[] = [];
  const maxBucketLen = Math.max(0, ...buckets.map(b => b.length));
  for (let i = 0; i < maxBucketLen && rawCandidates.length < 16; i++) {
    for (const bucket of buckets) {
      const img = bucket[i];
      if (!img?.url || seenImg.has(img.url)) continue;
      seenImg.add(img.url);
      rawCandidates.push(img);
      if (rawCandidates.length >= 16) break;
    }
  }

  const shouldVerify = options.verifyImages !== false && process.env.VITEST !== 'true';
  const maxVerified = options.maxVerified ?? 6;
  let images: ExternalWebImage[] = [];

  if (shouldVerify && rawCandidates.length > 0) {
    const verifications = await Promise.all(
      rawCandidates.slice(0, 12).map(async cand => {
        const directCheck = await verifyImageUrlIsReal(cand.url);
        if (directCheck.ok) return cand;
        if (cand.thumbUrl && cand.thumbUrl !== cand.url) {
          const thumbCheck = await verifyImageUrlIsReal(cand.thumbUrl);
          if (thumbCheck.ok) return { ...cand, url: cand.thumbUrl };
        }
        return null;
      })
    );
    images = verifications
      .filter((x): x is ExternalWebImage => Boolean(x))
      .slice(0, maxVerified);
  } else {
    images = rawCandidates.slice(0, maxVerified);
  }

  const snippets = [...primaryWiki.notes, ...englishWiki.notes];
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
      `صور مطابقة ومُتحقق منها كملفات صور فعلية من المكتبات العالمية:\n` +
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
