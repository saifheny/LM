import { loadProviderConfig } from '../db.ts';

const ARABIC_CHAR_RX = /[\u0600-\u06FF]/;
const LATIN_CHAR_RX = /[A-Za-z]/;

const translationCache = new Map<string, string>();

const KNOWN_NAME_MAP_AR_TO_EN: Record<string, string> = {
  'ندى': 'Nada',
  'تست': 'Test',
  'يوسف': 'Youssef',
  'المنصوري': 'El-Mansoury',
  'مريم': 'Mariam',
  'الشريف': 'El-Sherif',
  'كريم': 'Karim',
  'فؤاد': 'Fouad',
  'نور': 'Nour',
  'حسن': 'Hassan',
  'عمر': 'Omar',
  'طارق': 'Tarek',
  'أدهم': 'Adham',
  'ادهم': 'Adham',
  'زين': 'Zein',
  'هنا': 'Hana',
  'وائل': 'Wael',
  'سيف': 'Seif',
  'علام': 'Allam',
  'ريما': 'Rima',
  'كمال': 'Kamal',
  'أحمد': 'Ahmed',
  'احمد': 'Ahmed',
  'محمد': 'Mohamed',
  'محمود': 'Mahmoud',
  'علي': 'Ali',
  'خالد': 'Khaled',
  'سارة': 'Sara',
  'ساره': 'Sara',
  'ليلى': 'Laila',
  'سلمى': 'Salma',
  'فاطمة': 'Fatima',
  'زينب': 'Zeinab',
  'مصطفى': 'Mostafa',
  'إبراهيم': 'Ibrahim',
  'ابراهيم': 'Ibrahim',
  'ياسر': 'Yasser',
  'عمرو': 'Amr',
  'دياب': 'Diab',
  'تامر': 'Tamer',
  'حسني': 'Hosny',
  'شيرين': 'Sherine',
  'إليسا': 'Elissa',
  'نانسي': 'Nancy',
  'فيروز': 'Fairuz',
  'نغم': 'Nagham',
  'بدر': 'Badr',
  'عائشة': 'Aisha',
  'حسام': 'Hossam',
  'شريف': 'Sherif',
  'مروان': 'Marwan',
  'آدم': 'Adam',
  'ادم': 'Adam',
  'لينا': 'Lina',
  'دينا': 'Dina',
  'هبة': 'Heba',
  'رامي': 'Ramy',
  'هاني': 'Hany',
  'باسم': 'Bassem',
  'أمير': 'Amir',
  'وليد': 'Walid',
};

const KNOWN_NAME_MAP_EN_TO_AR: Record<string, string> = Object.fromEntries(
  Object.entries(KNOWN_NAME_MAP_AR_TO_EN).map(([ar, en]) => [en.toLowerCase(), ar])
);

const AR_LETTER_TO_LATIN: Record<string, string> = {
  ا: 'a',
  أ: 'a',
  إ: 'e',
  آ: 'a',
  ب: 'b',
  ت: 't',
  ث: 'th',
  ج: 'g',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ذ: 'z',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'sh',
  ص: 's',
  ض: 'd',
  ط: 't',
  ظ: 'z',
  ع: 'a',
  غ: 'gh',
  ف: 'f',
  ق: 'q',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  ة: 'a',
  و: 'o',
  ي: 'y',
  ى: 'a',
  ئ: 'e',
  ؤ: 'o',
  ء: '',
};

const EN_DIGRAPH_TO_AR: Array<[string, string]> = [
  ['sh', 'ش'],
  ['ch', 'تش'],
  ['th', 'ث'],
  ['kh', 'خ'],
  ['gh', 'غ'],
  ['ph', 'ف'],
  ['oo', 'و'],
  ['ee', 'ي'],
  ['ou', 'و'],
  ['ei', 'ي'],
  ['ai', 'اي'],
];

const EN_LETTER_TO_AR: Record<string, string> = {
  a: 'ا',
  b: 'ب',
  c: 'ك',
  d: 'د',
  e: 'ي',
  f: 'ف',
  g: 'ج',
  h: 'ه',
  i: 'ي',
  j: 'ج',
  k: 'ك',
  l: 'ل',
  m: 'م',
  n: 'ن',
  o: 'و',
  p: 'ب',
  q: 'ق',
  r: 'ر',
  s: 'س',
  t: 'ت',
  u: 'و',
  v: 'ف',
  w: 'و',
  x: 'كس',
  y: 'ي',
  z: 'ز',
};

function cacheSet(key: string, val: string): void {
  if (translationCache.size >= 600) {
    const firstKey = translationCache.keys().next().value;
    if (firstKey) translationCache.delete(firstKey);
  }
  translationCache.set(key, val);
}

/**
 * Transliterates person/account names cleanly (e.g. "ندى تست" -> "Nada Test")
 * instead of literal dictionary mistranslations ("Dew test").
 */
export function transliteratePersonName(name: string, targetLang: 'ar' | 'en'): string {
  const clean = (name || '').trim();
  if (!clean) return clean;

  if (targetLang === 'en') {
    if (!ARABIC_CHAR_RX.test(clean)) return clean;
    const words = clean.split(/\s+/);
    const out = words.map(word => {
      const stripped = word.replace(/[\u064B-\u065F]/g, '');
      const dictHit = KNOWN_NAME_MAP_AR_TO_EN[stripped];
      if (dictHit) return dictHit;

      let prefix = '';
      let core = stripped;
      if (core.startsWith('ال') && core.length > 3) {
        prefix = 'El-';
        core = core.slice(2);
        const subHit = KNOWN_NAME_MAP_AR_TO_EN[core];
        if (subHit) return `${prefix}${subHit}`;
      }

      let res = '';
      for (let i = 0; i < core.length; i++) {
        const ch = core[i];
        const mapped = AR_LETTER_TO_LATIN[ch];
        if (mapped !== undefined) {
          res += mapped;
        } else {
          res += ch;
        }
      }
      if (!res) return word;
      const cap = res.charAt(0).toUpperCase() + res.slice(1);
      return `${prefix}${cap}`;
    });
    return out.join(' ');
  }

  // targetLang === 'ar'
  if (ARABIC_CHAR_RX.test(clean) && !LATIN_CHAR_RX.test(clean)) return clean;
  const words = clean.split(/[\s-]+/);
  const out = words.map(word => {
    const lower = word.toLowerCase();
    if (!LATIN_CHAR_RX.test(lower)) return word;
    if (lower === 'el' || lower === 'al') return 'ال';
    if (KNOWN_NAME_MAP_EN_TO_AR[lower]) return KNOWN_NAME_MAP_EN_TO_AR[lower];

    let res = '';
    let i = 0;
    while (i < lower.length) {
      const two = lower.slice(i, i + 2);
      const dg = EN_DIGRAPH_TO_AR.find(([k]) => k === two);
      if (dg) {
        res += dg[1];
        i += 2;
        continue;
      }
      const ch = lower[i];
      res += EN_LETTER_TO_AR[ch] ?? ch;
      i += 1;
    }
    return res || word;
  });
  return out.join(' ').replace(/^ال\s+/, 'ال').replace(/\s+ال\s+/g, ' ال');
}

/**
 * Translates any free-form text quickly using (1) memory cache, (2) Google GTX public endpoint,
 * or (3) configured Gemini API key when GTX is unavailable.
 */
export async function translateTextFast(text: string, targetLang: string): Promise<string> {
  const clean = (text || '').trim();
  if (!clean) return '';

  const lang = targetLang === 'en' ? 'en' : targetLang || 'ar';
  const cacheKey = `${lang}::${clean}`;
  const cached = translationCache.get(cacheKey);
  if (cached) return cached;

  // Preserve leading/trailing LM badge cleanly for music titles
  const lmSuffix = /\s*·\s*LM(\s*Studio)?$/i.exec(clean)?.[0] || '';
  const bodyToTranslate = lmSuffix ? clean.slice(0, clean.length - lmSuffix.length).trim() : clean;

  if (bodyToTranslate) {
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(bodyToTranslate)}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (r.ok) {
        const data = (await r.json()) as unknown[];
        const chunks = Array.isArray(data[0]) ? (data[0] as Array<[string]>) : [];
        const joined = chunks.map(c => c[0]).join('').trim();
        if (joined) {
          const finalOut = lmSuffix ? `${joined} ${lmSuffix.trim()}` : joined;
          cacheSet(cacheKey, finalOut);
          return finalOut;
        }
      }
    } catch {
      // fall through to optional Gemini API key
    }
  }

  const cfg = loadProviderConfig();
  if (cfg.geminiApiKey && bodyToTranslate) {
    try {
      const targetName = lang === 'en' ? 'English' : lang === 'ar' ? 'Arabic' : lang;
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(5500),
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: `Translate naturally into ${targetName}. Return ONLY the translated text:\n\n${bodyToTranslate}`,
                  },
                ],
              },
            ],
          }),
        }
      );
      if (resp.ok) {
        const data = (await resp.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
        const txt = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
        if (txt) {
          const finalOut = lmSuffix ? `${txt} ${lmSuffix.trim()}` : txt;
          cacheSet(cacheKey, finalOut);
          return finalOut;
        }
      }
    } catch {
      // ignore error and return source safely
    }
  }

  return clean;
}

export interface TranslatePostInput {
  targetLang: 'ar' | 'en';
  displayName?: string;
  repostedByDisplayName?: string;
  content?: string;
  musicTitle?: string;
  pollQuestion?: string;
  pollOptions?: string[];
  quotedDisplayName?: string;
  quotedContent?: string;
  quotedMusicTitle?: string;
  previewComments?: string[];
}

export interface TranslatePostOutput {
  displayName: string;
  repostedByDisplayName: string;
  content: string;
  musicTitle: string;
  pollQuestion: string;
  pollOptions: string[];
  quotedDisplayName: string;
  quotedContent: string;
  quotedMusicTitle: string;
  previewComments: string[];
}

/**
 * Translates an entire post bundle (author displayName, content, sound title, poll,
 * quoted post, and preview comments) in parallel for crisp sub-second card translation.
 */
export async function translatePostBundle(input: TranslatePostInput): Promise<TranslatePostOutput> {
  const targetLang: 'ar' | 'en' = input.targetLang === 'en' ? 'en' : 'ar';

  const displayName = input.displayName ? transliteratePersonName(input.displayName, targetLang) : '';
  const repostedByDisplayName = input.repostedByDisplayName
    ? transliteratePersonName(input.repostedByDisplayName, targetLang)
    : '';
  const quotedDisplayName = input.quotedDisplayName
    ? transliteratePersonName(input.quotedDisplayName, targetLang)
    : '';

  const [
    content,
    musicTitle,
    pollQuestion,
    pollOptions,
    quotedContent,
    quotedMusicTitle,
    previewComments,
  ] = await Promise.all([
    input.content?.trim() ? translateTextFast(input.content, targetLang) : Promise.resolve(''),
    input.musicTitle?.trim() ? translateTextFast(input.musicTitle, targetLang) : Promise.resolve(''),
    input.pollQuestion?.trim() ? translateTextFast(input.pollQuestion, targetLang) : Promise.resolve(''),
    Array.isArray(input.pollOptions) && input.pollOptions.length > 0
      ? Promise.all(input.pollOptions.map(opt => (opt?.trim() ? translateTextFast(opt, targetLang) : Promise.resolve(''))))
      : Promise.resolve([]),
    input.quotedContent?.trim() ? translateTextFast(input.quotedContent, targetLang) : Promise.resolve(''),
    input.quotedMusicTitle?.trim() ? translateTextFast(input.quotedMusicTitle, targetLang) : Promise.resolve(''),
    Array.isArray(input.previewComments) && input.previewComments.length > 0
      ? Promise.all(
          input.previewComments.slice(0, 3).map(c => (c?.trim() ? translateTextFast(c, targetLang) : Promise.resolve('')))
        )
      : Promise.resolve([]),
  ]);

  return {
    displayName,
    repostedByDisplayName,
    content,
    musicTitle,
    pollQuestion,
    pollOptions,
    quotedDisplayName,
    quotedContent,
    quotedMusicTitle,
    previewComments,
  };
}
