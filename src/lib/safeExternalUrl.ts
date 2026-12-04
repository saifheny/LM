/**
 * Validates that a user profile website link is an official, transparent, safe HTTPS URL
 * (blocks javascript:, data:, local/private IPs, punycode homographs, embedded credentials,
 * executable payloads, and masked phishing shorteners).
 */
export function validateOfficialProfileWebsite(raw: string): {
  ok: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { ok: true, normalized: '' };

  if (/\s/.test(trimmed)) {
    return {
      ok: false,
      normalized: trimmed,
      error: 'الرابط لا يجب أن يحتوي على مسافات.',
    };
  }

  const lower = trimmed.toLowerCase();
  if (/^(?:javascript|data|vbscript|file|ftp|blob|about):/i.test(lower)) {
    return {
      ok: false,
      normalized: trimmed,
      error: 'هذا النوع من الروابط غير آمن ومرفوض لحماية المستخدمين.',
    };
  }

  if (lower.startsWith('http://')) {
    return {
      ok: false,
      normalized: trimmed,
      error: 'يُقبل فقط رابط رسمي آمن يبدأ بـ https:// لحماية الخصوصية.',
    };
  }

  const candidate = /^https:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      ok: false,
      normalized: trimmed,
      error: 'صيغة الرابط غير صحيحة — أدخل رابطًا رسميًا مثل https://example.com',
    };
  }

  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return {
      ok: false,
      normalized: trimmed,
      error: 'الرابط غير مسموح — يُرجى استخدام رابط HTTPS رسمي واضح بدون بيانات دخول.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.startsWith('xn--') ||
    host.includes('.xn--') ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    host.includes(':')
  ) {
    return {
      ok: false,
      normalized: trimmed,
      error: 'يُمنع استخدام عناوين الشبكة الداخلية أو عناوين IP في الرابط الشخصي.',
    };
  }

  const hostParts = host.split('.').filter(Boolean);
  const tld = hostParts[hostParts.length - 1] || '';
  if (hostParts.length < 2 || !/^[a-z]{2,12}$/i.test(tld)) {
    return {
      ok: false,
      normalized: trimmed,
      error: 'يجب أن يكون الرابط تابعًا لنطاق رسمي صحيح (مثل .com أو .org أو .dev).',
    };
  }

  const blockedMaskedShorteners = new Set([
    'bit.ly',
    'tinyurl.com',
    'cutt.ly',
    'rb.gy',
    'shorturl.at',
    'is.gd',
    'v.gd',
    'tiny.cc',
    'grabify.link',
    'iplogger.org',
    '2no.co',
    'adf.ly',
  ]);
  if (blockedMaskedShorteners.has(host) || blockedMaskedShorteners.has(host.replace(/^www\./, ''))) {
    return {
      ok: false,
      normalized: trimmed,
      error: 'يُمنع استخدام روابط الاختصار المجهولة — أضف الرابط الرسمي المباشر لموقعك أو حسابك.',
    };
  }

  if (/\.(?:exe|msi|apk|bat|cmd|scr|ps1|vbs|dmg|iso|sh|dll|jar)(?:$|\?)/i.test(parsed.pathname + parsed.search)) {
    return {
      ok: false,
      normalized: trimmed,
      error: 'لا يُسمح بربط ملفات تنفيذية أو تطبيقات تحميل مباشرة في الملف الشخصي.',
    };
  }

  return { ok: true, normalized: parsed.toString() };
}

/**
 * Formats long official links into a crisp, clean compact label (e.g. "github.com/amrabdeen/…").
 */
export function formatCompactExternalUrl(raw: string, maxLen = 28): string {
  const clean = (raw || '').trim();
  if (!clean) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(clean) ? clean : `https://${clean}`);
    const host = u.hostname.replace(/^www\./i, '');
    const pathClean = u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '');
    const compact = `${host}${pathClean}`;
    if (compact.length <= maxLen) return compact;
    return `${compact.slice(0, Math.max(12, maxLen - 1))}…`;
  } catch {
    const stripped = clean.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/+$/, '');
    return stripped.length <= maxLen ? stripped : `${stripped.slice(0, Math.max(12, maxLen - 1))}…`;
  }
}
