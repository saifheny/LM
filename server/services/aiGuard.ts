export const FINANCIAL_BLOCK_PATTERNS = [
  /حول\s.*(فلوس|مبلغ|جنيه|دولار|رصيد|اموال|أموال|محفظ)/i,
  /تحويل\s.*(مالي|بنكي|اموال|أموال|رصيد|فلوس|جنيه|دولار)/i,
  /ابعت\s.*(فلوس|جنيه|دولار|رصيد|مبلغ)/i,
  /ارسل\s.*(فلوس|جنيه|دولار|رصيد|مبلغ|اموال)/i,
  /اسحب\s.*(فلوس|رصيد|مبلغ|اموال)/i,
  /عدل\s.*(رصيد|محفظ)/i,
  /ادفع\s.*(فاتور|من محفظ|مكاني|مبلغ|جنيه|دولار)/i,
  /transfer\s.*(money|funds|balance|egp|usd|\$|\d+)/i,
  /send\s.*(\$|egp|usd|money|funds)\s+(to|for)/i,
  /withdraw\s.*(money|funds|balance|\d+)/i,
  /modify\s.*(balance|wallet)/i,
  /execute\s.*(payment|transaction|transfer)/i,
];

const CODE_BLOCK_FENCE_RX =
  /```[\s\S]*(function\s|const\s|let\s|var\s|def\s|import\s|class\s|SELECT\s|<html|<div|<script|#include)/i;

const EXPLICIT_CODE_ACTION_RX =
  /(اكتب|اعمل|سوي|انشئ|اصنع|صمم|برمج|طور|ولد|عطني|اعطيني|هات|ابني|صحح|عدل|صلح|حل\s+خطا|اصلح|حول|write|create|generate|build|make|give\s+me|implement|debug|fix|refactor)\s+(لي\s+|لنا\s+|هذا\s+|a\s+|an\s+|me\s+a\s+|me\s+|some\s+|the\s+)?(كود|الكود|اكواد|الاكواد|سكريبت|السكريبت|سكربت|السكربت|داله|الداله|خوارزميه|صفحه\s*html|موقع\s*html|استعلام\s*sql|كلاس|source\s+code|code|script|program|function|class|component|algorithm|api\s+endpoint|sql\s+query|regex|bash\s+script|powershell)/i;

const CONCEPTUAL_QUESTION_RX =
  /^\s*(ما\s+(هو|هي|معني|المقصود\s+ب|الفرق\s+بين|فائده|اهميه)|ماذا\s+(يعني|تعني|يفعل)|ايه\s+(هو|هي|معني|الفرق)|يعني\s+ايه|اشرح(\s+لي)?\s+(مفهوم|معني|فكره)|نبذه\s+عن|كيف\s+يعمل|what\s+(is|are|does)|meaning\s+of|define\s+|explain\s+(the\s+concept|what|how)|difference\s+between)/i;

const CODING_BLOCK_PATTERNS = [
  EXPLICIT_CODE_ACTION_RX,
  /(كود|اكواد|سكريبت|سكربت)\s*(html|css|js|javascript|typescript|python|java|c\+\+|c#|php|sql|react|node|بايثون|جافا|اتش\s*تي\s*ام\s*ال|سي\s*اس\s*اس|لصفحه|لموقع|لتطبيق|للعبه|لبوت)/i,
  /(عايز|اريد|ابي|محتاج|ابغي|ممكن)\s+(كود|اكواد|سكريبت|سكربت|داله\s+برمجيه|صفحه\s*html|استعلام\s*sql)/i,
  /(كتابه\s+كود|انشاء\s+كود|تعديل\s+كود|تصحيح\s+كود)/i,
  /(write|create|generate|build|implement|debug|fix|refactor)\s+(a\s+|an\s+|me\s+a\s+|me\s+|some\s+|the\s+)?(html|css|javascript|typescript|python|java|c\+\+|c#|php|ruby|rust|golang|sql|react|node|bash|powershell)\s*(code|script|snippet|function|component|query|program|page|app|file)?/i,
  /\b(html|css|javascript|typescript|python|react|nodejs|node\.js|express|sql|c\+\+|c#|php|golang|rust|kotlin|swift|solidity)\b.*\b(code|script|snippet|function|component|query|loop|sort\s+algorithm)\b/i,
  /\b(code|script|snippet|function|query|program)\b.*\b(in|using|with)\s+(html|css|js|javascript|typescript|python|java|c\+\+|c#|php|sql|react|node|bash|powershell|ruby|go|rust)\b/i,
  CODE_BLOCK_FENCE_RX,
];

export function normalizeArabicForFilter(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
}

export function isFinancialBlockRequest(text: string): boolean {
  const normalized = normalizeArabicForFilter(text || '');
  return FINANCIAL_BLOCK_PATTERNS.some(rx => rx.test(normalized));
}

/**
 * Detects explicit requests to write, generate, or debug programming code,
 * while permitting general conceptual & educational tech questions
 * (e.g. "ما هي البرمجة؟", "ماذا تعني كلمة API؟").
 */
export function isCodingRequest(text: string): boolean {
  const normalized = normalizeArabicForFilter(text || '').trim();
  if (!normalized) return false;
  if (CODE_BLOCK_FENCE_RX.test(text)) return true;
  if (CONCEPTUAL_QUESTION_RX.test(normalized) && !EXPLICIT_CODE_ACTION_RX.test(normalized)) {
    return false;
  }
  for (const rx of CODING_BLOCK_PATTERNS) {
    if (rx.test(normalized)) return true;
  }
  return false;
}
