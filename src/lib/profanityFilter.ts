export type AbuseSeverity = 'none' | 'mild' | 'severe';

export interface ProfanitySegment {
  text: string;
  isSpoiler: boolean;
  severity: AbuseSeverity;
}

const COMBINING_AND_TATWEEL_RX = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/gu;
const EDGE_PUNCT_RX = /^[`~!@#$%^&*()_+=\-[\]{}|\\:;"'<>,.?/،؛؟«»…\u200E\u200F\u202A-\u202E*]+|[`~!@#$%^&*()_+=\-[\]{}|\\:;"'<>,.?/،؛؟«»…\u200E\u200F\u202A-\u202E*]+$/gu;
const INNER_OBFUSCATION_RX = /[.\-_*·•~`|\\/+]+/gu;

/**
 * Normalizes Arabic & Latin characters for profanity matching without altering meaning of surrounding clean prose.
 */
export function normalizeTokenVariants(raw: string): { exact: string; collapsed: string; rawNoPunct: string } {
  const cleaned = (raw || '')
    .trim()
    .replace(EDGE_PUNCT_RX, '')
    .replace(COMBINING_AND_TATWEEL_RX, '');

  const noInnerSep = cleaned.replace(INNER_OBFUSCATION_RX, '');
  const arNorm = noInnerSep
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ڤ/g, 'ف')
    .replace(/چ/g, 'ج');

  // Collapse 3+ repeated letters in exact, and 2+ repeats in collapsed (catches ككككللب / شرمووووطة)
  const exact = arNorm.replace(/(.)\1{2,}/gu, '$1$1');
  const collapsed = arNorm.replace(/(.)\1+/gu, '$1');
  return { exact, collapsed, rawNoPunct: cleaned.toLowerCase() };
}

// Severe Egyptian Arabic, Levantine, MSA, Franco-Arab, and English profanity / slurs (high precision)
const RAW_SEVERE_SINGLE = [
  // Egyptian / Arabic severe slurs & sexual cursing
  'كسمك', 'كسم', 'كسمين', 'كسامك', 'كسمها', 'كسمه', 'كسختك', 'كساختك', 'كسابوك', 'كساهلك', 'كسك', 'كسها', 'كسه', 'كس',
  'شرموط', 'شرموطه', 'الشرموطه', 'ياشرموطه', 'ياشرموط', 'شرميط', 'شراميط', 'شرمطه', 'متشرمط',
  'متناك', 'متناكه', 'المتناك', 'المتناكه', 'يامتناك', 'يامتناكه', 'يتناك', 'تتناك', 'هتتناك', 'منيوك', 'منيوكه', 'منيكه',
  'انيك', 'انيكك', 'هنيكك', 'هنيك', 'ينيك', 'ينيكك', 'تنيك', 'ناكك', 'ناكه', 'نيك', 'النيك',
  'عرص', 'العرص', 'ياعرص', 'معرص', 'معرصه', 'المعرص', 'معرصين', 'تعريص', 'بتعرص', 'بتعرصي', 'يعرص',
  'خول', 'الخول', 'ياخول', 'خولات', 'بيتخول', 'بتخول', 'خولنه',
  'قحبه', 'القحبه', 'ياقحبه', 'قحاب', 'عاهره', 'العاهره', 'عاهر', 'مومس', 'قواد', 'ديوث',
  'طيز', 'طيزك', 'طيزي', 'طيزه', 'طيزها', 'طياز', 'بطيزك',
  'زب', 'زبي', 'زبك', 'زبه', 'زبري', 'زبر', 'زبورك', 'الزب',
  'احا', 'أحا', 'احه', 'أحه', 'احتين', 'احو',
  'خرا', 'خره', 'الخرا', 'بالخرا', 'ياخرا',
  'بضان', 'بضاني', 'مبضون', 'مبضونه', 'بتبضن', 'يبضن',
  'يلعن', 'يلعنك', 'يلعنكم', 'ينعل', 'انعل', 'ملعون',
  'ميتين', // typically part of ميتين امك/اهلك in Egyptian swearing (note: مئتين = 200 -> ميتين only if followed? wait: 200 in Egyptian speech IS ميتين! Move ميتين to phrases only so "ميتين جنيه" stays visible!)
  // Franco-Arab severe
  'kosomak', 'kossomak', 'kosomk', 'ksmk', 'kosmok', 'sharmoota', 'sharmota', 'sharmouta', 'sharmout', 'sharmoot',
  'metnak', 'metnaka', 'mtnak', 'mtnaka', 'manyok', 'manyouk', 'menyk', '5awal', 'khawal', '5wl',
  '3ars', 'm3rs', 'mo3ares', 'ma3aras', 'a7a', 'a7eh', 'teez', 'teezak', 'teezy', 'tizak',
  'zeby', 'zebak', 'zebi', '5ara', 'khara', 'yal3an', 'yel3an', 'ybn',
  // English severe
  'fuck', 'fucker', 'fuckers', 'fucking', 'fucked', 'fucks', 'fuckoff', 'motherfucker', 'motherfuckers', 'motherfucking',
  'wtf', 'stfu', 'gtfo', 'bitch', 'bitches', 'bitching', 'asshole', 'assholes', 'cunt', 'cunts',
  'dick', 'dicks', 'dickhead', 'cock', 'cocks', 'cocksucker', 'pussy', 'pussies', 'whore', 'whores', 'slut', 'sluts',
  'bastard', 'bastards', 'bullshit', 'shit', 'shitty', 'dipshit', 'jackass', 'dumbass', 'faggot', 'nigger', 'nigga', 'retard', 'retarded',
];

// Exclude bare 'ميتين' from single words so "ميتين جنيه" isn't false-flagged; keep it strictly in multi-word curses below!
const SEVERE_SINGLE_LIST = RAW_SEVERE_SINGLE.filter(w => w !== 'ميتين');

const RAW_MILD_SINGLE = [
  // Prefixed & unambiguous Egyptian / Arabic verbal insults
  'ياكلب', 'ياحمار', 'ياحيوان', 'ياخنزير', 'يابهيم', 'يابهيمه', 'ياجزمه', 'يازباله', 'يازفت',
  'ياواطي', 'ياتافه', 'يافاشل', 'ياوسخ', 'ياوسخه', 'ياغبي', 'ياغبيه', 'ياعبيط', 'يااهبل',
  'يانجس', 'ياقذر', 'ياحقير', 'ياسافل', 'يامنحط', 'يامتخلف', 'ياجربوع',
  'وسخ', 'وسخه', 'الوسخ', 'اوسخ',
  'حقير', 'حقيره', 'الحقير',
  'سافل', 'سافله', 'السافل',
  'منحط', 'منحطه',
  'جربوع', 'سرسجي', 'سرسيجي',
  'غبي', 'غبيه', 'اغبياء',
  'متخلف', 'متخلفه',
  'اهبل', 'هبله', 'عبيط', 'عبيطه',
  'معتوه', 'معتوهه', 'مغفل', 'مغفله',
  'نذل', 'خسيس', 'قذر', 'قذره',
  'انخرس', 'اخرس', 'انقلع', 'تتفو', 'تفو', 'يخربيتك', 'يخربيت',
  // English mild insults
  'idiot', 'idiots', 'stupid', 'moron', 'morons', 'dumb', 'loser', 'losers', 'pathetic', 'crap',
];

const RAW_SEVERE_PHRASES: string[][] = [
  ['كس', 'ام'], ['كس', 'امك'], ['كس', 'امكم'], ['كس', 'اختك'], ['كس', 'اهلك'], ['كس', 'ابوك'], ['كس', 'مك'],
  ['ابن', 'الوسخه'], ['يابن', 'الوسخه'], ['بنت', 'الوسخه'], ['ولاد', 'الوسخه'], ['عيل', 'وسخ'],
  ['ابن', 'المتناكه'], ['ابن', 'متناكه'], ['يابن', 'المتناكه'], ['بنت', 'المتناكه'], ['ولاد', 'المتناكه'],
  ['ابن', 'الشرموطه'], ['ابن', 'شرموطه'], ['يابن', 'الشرموطه'], ['بنت', 'الشرموطه'], ['ولاد', 'الشرموطه'],
  ['ابن', 'الكلب'], ['يابن', 'الكلب'], ['بنت', 'الكلب'], ['ولاد', 'الكلب'],
  ['ابن', 'القحبه'], ['يابن', 'القحبه'], ['بنت', 'القحبه'],
  ['ابن', 'العرص'], ['يابن', 'العرص'], ['ولاد', 'العرص'],
  ['ابن', 'الخول'], ['يابن', 'الخول'], ['ولاد', 'الخول'],
  ['ابن', 'اللبوه'], ['يابن', 'اللبوه'], ['بنت', 'اللبوه'],
  ['ابن', 'الحرام'], ['ولاد', 'الحرام'], ['بنت', 'الحرام'], ['ابن', 'النجسه'],
  ['يا', 'ابن', 'الكلب'], ['يا', 'ابن', 'الوسخه'], ['يا', 'ابن', 'الشرموطه'], ['يا', 'ابن', 'المتناكه'], ['يا', 'ابن', 'العرص'], ['يا', 'ابن', 'القحبه'],
  ['ميتين', 'امك'], ['ميتين', 'اهلك'], ['ميتين', 'ابوك'], ['دين', 'امك'], ['دين', 'اهلك'], ['دين', 'ابوك'], ['نعل', 'ابوك'], ['نعل', 'امك'],
  ['يا', 'شرموطه'], ['يا', 'شرموط'], ['يا', 'متناك'], ['يا', 'متناكه'], ['يا', 'عرص'], ['يا', 'معرص'], ['يا', 'خول'], ['يا', 'قحبه'], ['يا', 'لبوه'], ['يا', 'منيوك'],
  ['كل', 'خرا'], ['واكل', 'خرا'], ['كل', 'زق'], ['مص', 'زبي'], ['امص', 'زبي'], ['الحس', 'طيزي'], ['احا', 'عليك'],
  ['ibn', 'el', 'kalb'], ['ibn', 'el', 'ws5a'], ['ibn', 'el', 'sharmota'], ['ibn', 'el', 'sharmoota'], ['ibn', 'el', 'metnaka'],
  ['kos', 'omak'], ['kess', 'omak'], ['fuck', 'you'], ['fuck', 'off'], ['suck', 'my'], ['son', 'of', 'bitch'], ['piece', 'of', 'shit'],
];

const RAW_MILD_PHRASES: string[][] = [
  ['يا', 'كلب'], ['انت', 'كلب'], ['الكلب', 'ده'],
  ['يا', 'حمار'], ['انت', 'حمار'], ['الحمار', 'ده'],
  ['يا', 'حيوان'], ['انت', 'حيوان'],
  ['يا', 'خنزير'], ['انت', 'خنزير'],
  ['يا', 'بهيم'], ['يا', 'بهيمه'], ['انت', 'بهيم'],
  ['يا', 'جزمه'], ['انت', 'جزمه'],
  ['يا', 'زباله'], ['انت', 'زباله'], ['كلام', 'زباله'],
  ['يا', 'زفت'], ['انت', 'زفت'],
  ['يا', 'واطي'], ['انت', 'واطي'], ['انسان', 'واطي'], ['راجل', 'واطي'],
  ['يا', 'تافه'], ['انت', 'تافه'], ['كلام', 'تافه'], ['روبوت', 'تافه'], ['بوت', 'تافه'],
  ['يا', 'فاشل'], ['انت', 'فاشل'], ['بوت', 'فاشل'],
  ['يا', 'غبي'], ['انت', 'غبي'], ['يا', 'عبيط'], ['انت', 'عبيط'], ['يا', 'اهبل'], ['انت', 'اهبل'],
  ['يا', 'وسخ'], ['انت', 'وسخ'], ['يا', 'نجس'], ['انت', 'نجس'], ['يا', 'قذر'], ['انت', 'قذر'], ['يا', 'جربوع'],
  ['قليل', 'الادب'], ['قليله', 'الادب'], ['قليل', 'الربايه'], ['مش', 'محترم'], ['مش', 'متربي'],
  ['غور', 'من'], ['غور', 'في'], ['في', 'داهيه'], ['تفو', 'عليك'], ['تتفو', 'عليك'],
  ['اخرس', 'خالص'], ['انقلع', 'من'], ['اسكت', 'خالص'],
  ['مخك', 'فاضي'], ['انت', 'مجرد', 'اله'],
  ['shut', 'up'], ['ya', 'kalb'], ['ya', '7mar'], ['ya', '7ayawan'], ['ya', 'ghaby'],
];

function buildNormalizedSet(words: string[]): Set<string> {
  const s = new Set<string>();
  for (const w of words) {
    const v = normalizeTokenVariants(w);
    if (v.exact) s.add(v.exact);
    if (v.collapsed) s.add(v.collapsed);
  }
  return s;
}

const SEVERE_SET = buildNormalizedSet(SEVERE_SINGLE_LIST);
const MILD_SET = buildNormalizedSet(RAW_MILD_SINGLE);

// Normalize multi-word phrases once
const SEVERE_PHRASES = RAW_SEVERE_PHRASES.map(p => p.map(w => normalizeTokenVariants(w).collapsed));
const MILD_PHRASES = RAW_MILD_PHRASES.map(p => p.map(w => normalizeTokenVariants(w).collapsed));

// Allow stripping only common harmless Arabic conjunctions ("و" / "ف") or vocative ("يا") if prefix+stem hits a strict profanity word
function matchSingleWordSeverity(rawToken: string): AbuseSeverity {
  if (!rawToken || /^https?:\/\//i.test(rawToken) || /^[a-z0-9_.-]+\.(com|net|org|io|tv|mp4|jpg|png|webp)$/i.test(rawToken)) {
    return 'none';
  }
  const v = normalizeTokenVariants(rawToken);
  if (!v.exact || v.exact.length < 2) return 'none';

  const candidates = [v.exact, v.collapsed];
  // Check bare forms first
  for (const c of candidates) {
    if (SEVERE_SET.has(c)) return 'severe';
  }
  // Check with leading conjunction و / ف / يا stripped on >=4 char tokens so و+كسمك / يا+عبيط still matches
  for (const c of candidates) {
    if (c.length >= 4 && (c.startsWith('و') || c.startsWith('ف') || c.startsWith('ب'))) {
      const sub = c.slice(1);
      if (SEVERE_SET.has(sub)) return 'severe';
    }
    if (c.length >= 5 && c.startsWith('يا')) {
      const sub = c.slice(2);
      if (SEVERE_SET.has(sub) || MILD_SET.has(sub)) return SEVERE_SET.has(sub) ? 'severe' : 'mild';
    }
  }
  for (const c of candidates) {
    if (MILD_SET.has(c)) return 'mild';
  }
  return 'none';
}

function matchPhraseAt(normWords: string[], idx: number, phrases: string[][]): number {
  let maxMatchedLen = 0;
  for (const phrase of phrases) {
    if (idx + phrase.length > normWords.length) continue;
    let ok = true;
    for (let j = 0; j < phrase.length; j++) {
      if (normWords[idx + j] !== phrase[j]) {
        ok = false;
        break;
      }
    }
    if (ok && phrase.length > maxMatchedLen) {
      maxMatchedLen = phrase.length;
    }
  }
  return maxMatchedLen;
}

/**
 * Returns overall profanity / verbal abuse severity across a full message or prompt.
 */
export function detectProfanitySeverity(text: string): AbuseSeverity {
  if (!text || !text.trim()) return 'none';
  const lines = text.split(/\r?\n/);
  let worst: AbuseSeverity = 'none';

  for (const line of lines) {
    const rawWords = line.trim().split(/\s+/).filter(Boolean);
    if (!rawWords.length) continue;
    const normWords = rawWords.map(w => normalizeTokenVariants(w).collapsed);

    for (let i = 0; i < rawWords.length; i++) {
      const sLen = matchPhraseAt(normWords, i, SEVERE_PHRASES);
      if (sLen > 0) return 'severe';

      const single = matchSingleWordSeverity(rawWords[i]);
      if (single === 'severe') return 'severe';
      if (single === 'mild') worst = 'mild';

      if (worst !== 'mild') {
        const mLen = matchPhraseAt(normWords, i, MILD_PHRASES);
        if (mLen > 0) worst = 'mild';
      }
    }
  }
  return worst;
}

/**
 * Segments a single line of text into clean visible spans and Telegram-style blurred spoiler spans.
 * Each profane word or phrase automatically blurs [1 word before .. 1 word after], merging overlapping spans.
 */
export function segmentLineWithProfanitySpoilers(line: string, expandWords = 1): ProfanitySegment[] {
  if (!line) return [];
  // Split preserving whitespace so spacing stays identical to source text
  const parts = line.split(/(\s+)/);
  const wordPartIndices: number[] = [];
  const rawWords: string[] = [];
  const normWords: string[] = [];

  for (let pIdx = 0; pIdx < parts.length; pIdx++) {
    const p = parts[pIdx];
    if (p && !/^\s+$/.test(p)) {
      wordPartIndices.push(pIdx);
      rawWords.push(p);
      normWords.push(normalizeTokenVariants(p).collapsed);
    }
  }

  if (rawWords.length === 0) {
    return [{ text: line, isSpoiler: false, severity: 'none' }];
  }

  const hits: Array<{ start: number; end: number; severity: AbuseSeverity }> = [];

  for (let w = 0; w < rawWords.length; w++) {
    const sLen = matchPhraseAt(normWords, w, SEVERE_PHRASES);
    if (sLen > 0) {
      hits.push({
        start: Math.max(0, w - expandWords),
        end: Math.min(rawWords.length - 1, w + sLen - 1 + expandWords),
        severity: 'severe',
      });
    }

    const mLen = matchPhraseAt(normWords, w, MILD_PHRASES);
    if (mLen > 0) {
      hits.push({
        start: Math.max(0, w - expandWords),
        end: Math.min(rawWords.length - 1, w + mLen - 1 + expandWords),
        severity: 'mild',
      });
    }

    const single = matchSingleWordSeverity(rawWords[w]);
    if (single !== 'none') {
      hits.push({
        start: Math.max(0, w - expandWords),
        end: Math.min(rawWords.length - 1, w + expandWords),
        severity: single,
      });
    }
  }

  if (hits.length === 0) {
    return [{ text: line, isSpoiler: false, severity: 'none' }];
  }

  // Merge overlapping or adjacent blurred word ranges
  hits.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Array<{ start: number; end: number; severity: AbuseSeverity }> = [];
  for (const h of hits) {
    const last = merged[merged.length - 1];
    if (!last || h.start > last.end + 1) {
      merged.push({ ...h });
    } else {
      last.end = Math.max(last.end, h.end);
      if (h.severity === 'severe') last.severity = 'severe';
    }
  }

  // Map merged word ranges back to `parts` slices so inner whitespace stays inside the spoiler, outer whitespace outside
  const segments: ProfanitySegment[] = [];
  let cursorPartIdx = 0;

  for (const rng of merged) {
    const startPart = wordPartIndices[rng.start];
    const endPart = wordPartIndices[rng.end];
    if (startPart > cursorPartIdx) {
      segments.push({
        text: parts.slice(cursorPartIdx, startPart).join(''),
        isSpoiler: false,
        severity: 'none',
      });
    }
    segments.push({
      text: parts.slice(startPart, endPart + 1).join(''),
      isSpoiler: true,
      severity: rng.severity,
    });
    cursorPartIdx = endPart + 1;
  }

  if (cursorPartIdx < parts.length) {
    segments.push({
      text: parts.slice(cursorPartIdx).join(''),
      isSpoiler: false,
      severity: 'none',
    });
  }

  return segments;
}

export function containsProfanity(text: string): boolean {
  return detectProfanitySeverity(text) !== 'none';
}
