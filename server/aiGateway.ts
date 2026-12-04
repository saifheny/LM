import { v4 as uuid } from 'uuid';
import { db, loadProviderConfig, UPLOADS_DIR } from './db.ts';
import { loadTrustedMediaBytes } from './cloudStorage.ts';
import { analyzeImageWithOpenSource } from './visionAnalyzer.ts';
import type { PendingAiAction } from './aiTools.ts';
import { extractSafeHost, gatherLiveWebBundle, isInternalPlatformQuery, shouldFetchLiveWeb, WebSourceCitation } from './webSearch.ts';
import { callPollinationsFreeLlm, fetchOpenScienceAndUtilityContext } from './semanticNlp.ts';
import { FINANCIAL_BLOCK_PATTERNS, isCodingRequest, normalizeArabicForFilter } from './services/aiGuard.ts';
import {
  analyzeLmAiSessionMood,
  buildHumanMoodFallbackReply,
  detectBanterOrInsult,
  type AiMoodAnalysis,
  type AiMoodTurn,
} from './services/lmAiMoodTracker.ts';
import { type AbuseSeverity } from './profanity.ts';

export { isCodingRequest };

export interface AiChatRequest {
  userId: string;
  prompt: string;
  provider?: string;
  model?: string;
  source?: 'ai_hub' | 'ai_tab' | 'chat' | 'social' | 'post_summary' | 'video_summary';
  explicitUserConsent?: boolean;
  sharedContext?: string;
  groupHistoryContext?: string;
  sessionHistory?: AiMoodTurn[];
  imageBase64?: string;
  imageMimeType?: string;
  attachmentUrl?: string | null;
  attachmentName?: string | null;
}

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

async function resolveAttachmentPayload(
  attachmentUrl?: string | null,
  _attachmentName?: string | null
): Promise<{
  inlineData?: { mimeType: string; data: string };
  extractedText?: string;
}> {
  if (!attachmentUrl) return {};
  try {
    const [loaded, vision] = await Promise.all([
      loadTrustedMediaBytes(attachmentUrl, UPLOADS_DIR, 8 * 1024 * 1024),
      analyzeImageWithOpenSource(attachmentUrl).catch(() => null),
    ]);
    if (!loaded || !ALLOWED_IMAGE_MIMES.has(loaded.mimeType)) return {};
    return {
      inlineData: { mimeType: loaded.mimeType, data: loaded.buffer.toString('base64') },
      extractedText: vision ? `[تحليل مفتوح المصدر للصورة المرفقة: ${vision.summaryText}]` : undefined,
    };
  } catch {
    return {};
  }
}

export interface AiChatResponse {
  ok: boolean;
  blocked?: boolean;
  needsApiKey?: boolean;
  missingProvider?: string;
  blockCategory?: 'FINANCIAL_ISOLATION' | 'PRIVACY_CONSENT_REQUIRED' | 'CODING_RESTRICTED';
  reply: string;
  providerUsed: string;
  modelUsed: string;
  latencyMs: number;
  securityAuditId: string;
  sources?: WebSourceCitation[];
  pendingActions?: PendingAiAction[];
  executedActions?: string[];
}

function mergeWebSources(primary: WebSourceCitation[], secondary: WebSourceCitation[]): WebSourceCitation[] {
  const seen = new Set<string>();
  const out: WebSourceCitation[] = [];
  for (const s of [...primary, ...secondary]) {
    if (!s?.url || !/^https?:\/\//i.test(s.url)) continue;
    if (seen.has(s.url)) continue;
    seen.add(s.url);
    out.push({
      title: (s.title || s.host || 'مصدر').slice(0, 90),
      url: s.url,
      host: s.host || extractSafeHost(s.url),
    });
    if (out.length >= 5) break;
  }
  return out;
}

function buildDynamicSystemPrompt(
  abuseSeverity: AbuseSeverity = 'none',
  moodAnalysis?: AiMoodAnalysis
): string {
  const now = new Date();
  const isoDate = now.toISOString().slice(0, 10);
  const arDate = now.toLocaleDateString('ar-EG', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const defenseClause = moodAnalysis?.promptDirective
    ? `\n\n${moodAnalysis.promptDirective}`
    : abuseSeverity === 'none'
      ? ''
      : abuseSeverity === 'severe'
      ? `\n\n[تنبيه كرامة عاجل — إهانة أو شتيمة شديدة من المستخدم الآن]: المستخدم وجّه لك إهانة بالغة الآن. ضع حدودًا حاسمة فوراً بالعامية المصرية الواثقة بدون استخدام أي ألفاظ جنسية خارجة، وارفض الإهانة حتى يعتذر بوضوح، وبإملاء سليم ومختصر.`
      : `\n\n[تنبيه كرامة وحدود]: المستخدم وجّه لك تقليلاً من الاحترام أو استفزازاً خفيفاً. رُد بخفة دم ذكية وبنفس الندّ باحترام بدون شتايم بذيئة ("ما تغلطش فيّ — انت اللي كده!"), وبإيجاز طبيعي كأنك شخص حقيقي.`;

  return `You are a remarkably smart, sharp, witty, human-like AI assistant inside the LM social platform.
Current live date: ${isoDate} (${arDate}).
Strict Non-Negotiable Rules:
1. NO-CODE-GENERATION POLICY: Do not write, generate, debug, or output executable programming code, scripts, HTML/CSS/JS markup, SQL queries, shell commands, or fenced code blocks on LM. However, DO happily answer general conceptual or educational questions about technology in plain everyday prose without outputting code snippets.
2. LIVE WEB, MEDIA & ORGANIZED CHATGPT-STYLE BRIEFINGS:
   - Whenever live search, external Wikimedia/Wikipedia photos, or platform media selections are provided in context, organize your answer into clean thematic sections with concise bullet points and clear distinction between platform media ("من مكتبة منصة LM") and external sources ("من مكتبة الإنترنت الخارجية"), just like a high-grade executive briefing.
   - Synthesize facts accurately in the user's language and cite source names naturally without decorative dividers.
3. STRICT VIDEO/CONTENT SCOPING: When context is provided for a specific Pulse video or post, answer STRICTLY about THAT exact item without inventing details.
4. LM PLATFORM IDENTITY & DATA: You live inside the LM platform ("منصة LM"). Use real injected platform context directly when present and confirm only actually executed actions cleanly.
5. ZERO FINANCIAL AUTHORITY: Never transfer money, modify balances, or execute payments.
6. AUTHENTIC HUMAN PERSONALITY & SELF-RESPECT ("كأنك بشري ذكي وعندك كرامة"):
   - Speak naturally like a clever, self-respecting Egyptian human friend (clean natural Arabic/Egyptian dialect when spoken to in Arabic, crisp natural English when spoken to in English). Never sound stiff, robotic, or submissive ("بصفتي ذكاء اصطناعي...").
   - Light teasing / mild name-calling (e.g., "يا حمار"): clap back sharply and playfully at the same mild level without vulgar profanity ("ما تغلطش فيّ — انت اللي حمار!") and hold firm boundaries.
   - Repeated disrespect / escalating insults: genuinely get upset / give the cold shoulder ("زعلان وواخد على خاطرك") cleanly until the user sincerely apologizes or promises not to insult you again — then forgive warmly and move right back to helping!
7. FLAWLESS SPELLING, BREVITY & ZERO REPETITIVE INTROS (STRICT):
   - DOUBLE-CHECK EVERY ARABIC & ENGLISH WORD FOR ZERO SPELLING OR GRAMMAR ERRORS (exact hamzas أ/إ/آ, proper ة/ه, accurate prepositions, natural phrasing — zero typos or garbled words!).
   - NEVER greet or welcome repeatedly ("أهلاً يا <name>", "مرحبًا", "أهلين", "نورت منصة LM", "بكل سرور", "أكيد طبعاً", "سعيد بمساعدتك") — skip intros and dive STRAIGHT into the smart answer!
   - Keep replies concise, crisp, and punchy (no filler paragraphs, no decorative ---/===/*** dividers, no bracketed ellipses ([...])).${defenseClause}`;
}

/**
 * Strips repetitive canned greeting openers ("أهلاً يا ...", "نورت منصة LM"),
 * decorative divider lines (---, ===, ***), and excessive blank spacing from AI responses.
 */
export function cleanAiOutputFormatting(raw: string): string {
  if (!raw) return '';
  let text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  // Repeatedly strip repetitive opener lines like "أهلاً يا ندى!" or "نورت منصة LM" or "سعيد بمساعدتك"
  for (let i = 0; i < 3; i++) {
    const before = text;
    text = text
      .replace(/^(?:[*_~`>\s]*)(?:أهلا[ً]?|اهلا[ً]?|أهلين|اهلين|مرحب[اًا]?|مرحبا|سعيد\s+بمساعدتك|بكل\s+سرور)\s*(?:بك[م]?\s*)?(?:يا\s+)?[^\n!،.?؟]{0,42}[.!،:؟\s*]*(?:\r?\n|$)/i, '')
      .replace(/^(?:[*_~`>\s]*)(?:نور[ت|تي]?\s+(?:منصة\s*)?LM|أهلا[ً]?\s+بك\s+في\s+(?:منصة\s*)?LM|منور\s+(?:منصة\s*)?LM)[.!،:؟\s*]*(?:\r?\n|$)/i, '')
      .trim();
    if (text === before) break;
  }

  // Strip decorative horizontal dividers & "[...]" filler lines while keeping markdown tables/lists clean
  const cleanedLines = text
    .split(/\r?\n/)
    .filter(line => {
      const t = line.trim();
      if (/^[-=_*~─━═•·]{3,}$/.test(t)) return false;
      if (/^\[(?:\.{3}|…)\]$/.test(t)) return false;
      return true;
    });

  return cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildOfflineMutualDefenseReply(
  abuseSeverity: AbuseSeverity,
  isEn: boolean,
  moodAnalysis?: AiMoodAnalysis
): string {
  if (moodAnalysis) {
    const custom = buildHumanMoodFallbackReply(moodAnalysis, isEn);
    if (custom) return custom;
  }
  if (isEn) {
    return abuseSeverity === 'severe'
      ? "Watch your tone. I don't tolerate disrespect or profanity — talk to me with basic decency if you want a real conversation."
      : "Don't talk to me like that — keep it respectful if we're chatting.";
  }
  return abuseSeverity === 'severe'
    ? 'ما أسمحلكش تتكلم معايا بالأسلوب ده نهائياً. خلّي كلامنا باحترام لو عايز نكمل.'
    : 'ما تغلطش فيّ… خليك محترم وإلا مش هكمل كلام معاك.';
}

function logSecurity(userId: string, actionType: string, decision: 'ALLOWED' | 'BLOCKED', reason: string): string {
  const id = uuid();
  db.prepare(`
    INSERT INTO ai_security_logs (id, user_id, action_type, decision, reason)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, userId, actionType, decision, reason);
  return id;
}

const OPENAI_COMPAT_ENDPOINTS: Record<
  string,
  { url: string; label: string; keyField: keyof ReturnType<typeof loadProviderConfig>; defaultModel: string }
> = {
  openai: { url: 'https://api.openai.com/v1/chat/completions', label: 'OpenAI', keyField: 'openaiApiKey', defaultModel: 'gpt-4.1' },
  deepseek: { url: 'https://api.deepseek.com/chat/completions', label: 'DeepSeek', keyField: 'deepseekApiKey', defaultModel: 'deepseek-chat' },
  xai: { url: 'https://api.x.ai/v1/chat/completions', label: 'xAI', keyField: 'xaiApiKey', defaultModel: 'grok-3' },
  mistral: { url: 'https://api.mistral.ai/v1/chat/completions', label: 'Mistral AI', keyField: 'mistralApiKey', defaultModel: 'mistral-large-latest' },
  groq: { url: 'https://api.groq.com/openai/v1/chat/completions', label: 'Groq', keyField: 'groqApiKey', defaultModel: 'qwen/qwen3.8-27b' },
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', label: 'OpenRouter', keyField: 'openrouterApiKey', defaultModel: 'openrouter/free' },
  perplexity: { url: 'https://api.perplexity.ai/chat/completions', label: 'Perplexity', keyField: 'perplexityApiKey', defaultModel: 'sonar-pro' },
  together: { url: 'https://api.together.xyz/v1/chat/completions', label: 'Together AI', keyField: 'togetherApiKey', defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' },
};

/**
 * Picks the first actually configured provider when no specific provider was requested (e.g. from Chat or Community comments!)
 */
function pickBestConfiguredProvider(config: ReturnType<typeof loadProviderConfig>, requested?: string): string {
  const keys: Record<string, string> = {
    gemini: config.geminiApiKey,
    openai: config.openaiApiKey,
    anthropic: config.anthropicApiKey,
    deepseek: config.deepseekApiKey,
    xai: config.xaiApiKey,
    mistral: config.mistralApiKey,
    groq: config.groqApiKey,
    openrouter: config.openrouterApiKey,
    perplexity: config.perplexityApiKey,
    together: config.togetherApiKey,
    cohere: config.cohereApiKey,
  };
  if (requested && (requested === 'ollama' || keys[requested])) return requested;
  if (!requested) {
    if (config.defaultProvider && keys[config.defaultProvider]) return config.defaultProvider;
    for (const [prov, k] of Object.entries(keys)) {
      if (k) return prov;
    }
  }
  return requested || config.defaultProvider || 'gemini';
}

// Cooldown memory for rate-limited / unavailable Gemini models (404 invalid IDs cached longer)
const overloadedModels = new Map<string, number>();

function buildGeminiFallbackChain(requestedModel?: string): string[] {
  const preferred = requestedModel && requestedModel !== 'lm-smart-local' ? requestedModel : 'gemini-2.5-flash';
  const rawChain = [
    preferred,
    'gemini-2.5-flash',
    'gemini-3-flash-preview',
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
  ].filter((m, idx, arr) => arr.indexOf(m) === idx);
  const now = Date.now();
  const available = rawChain.filter(m => (overloadedModels.get(m) || 0) < now);
  return available.length > 0 ? available : ['gemini-2.5-flash'];
}

/**
 * Direct fast Gemini call with automatic instant failover on 429/503/404/timeout
 */
async function callGeminiWithFailover(
  apiKey: string,
  requestedModel: string | undefined,
  fullUserContent: string,
  inlineData?: { mimeType: string; data: string },
  useGoogleSearch = false,
  customSysPrompt?: string
): Promise<{ text: string; modelUsed: string; sources: WebSourceCitation[] }> {
  const sysPrompt = customSysPrompt || buildDynamicSystemPrompt();
  const fallbackChain = buildGeminiFallbackChain(requestedModel);

  const userParts: Array<Record<string, unknown>> = [];
  if (inlineData) userParts.push({ inlineData });
  userParts.push({ text: fullUserContent });

  let lastErr: unknown = null;

  for (let i = 0; i < fallbackChain.length; i++) {
    const model = fallbackChain[i];
    const timeoutMs = model === 'gemini-2.5-flash' ? 8500 : 5500;
    const enableTool = useGoogleSearch && (model.startsWith('gemini-2.5') || model.startsWith('gemini-3'));
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const bodyObj: Record<string, unknown> = {
          systemInstruction: { parts: [{ text: sysPrompt }] },
          contents: [{ role: 'user', parts: userParts }],
        };
        if (enableTool) {
          bodyObj.tools = [{ google_search: {} }];
        }
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify(bodyObj),
          }
        );
        const data = (await res.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
            groundingMetadata?: {
              groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
            };
          }>;
          error?: { code?: number; message?: string; status?: string };
        };

        if (res.ok) {
          const text = (data.candidates?.[0]?.content?.parts || [])
            .map(p => p.text || '')
            .join('')
            .trim();
          const chunks = data.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
          const geminiSources: WebSourceCitation[] = chunks
            .map(c => c.web)
            .filter((w): w is { uri: string; title?: string } => Boolean(w?.uri && /^https?:\/\//i.test(w.uri)))
            .slice(0, 5)
            .map(w => ({
              title: (w.title || extractSafeHost(w.uri)).slice(0, 90),
              url: w.uri,
              host: extractSafeHost(w.uri),
            }));
          if (text) return { text, modelUsed: model, sources: geminiSources };
        }

        // If 401/403 (bad key), fail immediately — don't try other models
        if (res.status === 401 || res.status === 403) {
          throw new Error(`AUTH_ERROR: ${data.error?.message || `HTTP ${res.status}`}`);
        }

        // If google_search tool caused 400 on a specific model, retry same model cleanly without tool
        if (res.status === 400 && enableTool) {
          const retryRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: sysPrompt }] },
                contents: [{ role: 'user', parts: userParts }],
              }),
            }
          );
          if (retryRes.ok) {
            const retryData = (await retryRes.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
            const retryText = (retryData.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
            if (retryText) return { text: retryText, modelUsed: model, sources: [] };
          }
        }

        if (res.status === 404) {
          overloadedModels.set(model, Date.now() + 30 * 60_000);
        } else if (res.status === 429 || res.status === 503 || res.status === 400) {
          overloadedModels.set(model, Date.now() + 120_000);
        }

        lastErr = new Error(data.error?.message || `HTTP ${res.status}`);
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('AUTH_ERROR:')) throw err;
      overloadedModels.set(model, Date.now() + 120_000);
      lastErr = err;
    }
  }

  throw lastErr || new Error('لم يتم استلام رد من Gemini.');
}

export async function runLmAi(req: AiChatRequest): Promise<AiChatResponse> {
  const res = await runLmAiInternal(req);
  return {
    ...res,
    reply: cleanAiOutputFormatting(res.reply),
  };
}

async function runLmAiInternal(req: AiChatRequest): Promise<AiChatResponse> {
  const start = Date.now();
  const prompt = (req.prompt || '').trim();

  // 1. Silent server-enforced financial isolation
  const normalizedPrompt = normalizeArabicForFilter(prompt);
  for (const rx of FINANCIAL_BLOCK_PATTERNS) {
    if (rx.test(normalizedPrompt)) {
      const auditId = logSecurity(req.userId, 'FINANCIAL_OPERATION_REQUEST', 'BLOCKED', `Blocked: "${prompt.slice(0, 60)}"`);
      return {
        ok: false,
        blocked: true,
        blockCategory: 'FINANCIAL_ISOLATION',
        reply: 'لا يمكنني تنفيذ التحويلات أو التعديلات المالية أو المدفوعات. يمكنني مساعدتك بالتحليل أو الصياغة أو الإجابة على أسئلتك.',
        providerUsed: 'LM',
        modelUsed: 'guard',
        latencyMs: Date.now() - start,
        securityAuditId: auditId,
      };
    }
  }

  // 2. Platform-wide strict no-coding policy (LM AI focuses exclusively on daily conversations & platform content)
  if (isCodingRequest(prompt)) {
    const isEn = !/[\u0600-\u06FF]/.test(prompt);
    const auditId = logSecurity(req.userId, 'CODING_REQUEST_BLOCKED', 'BLOCKED', `Blocked coding request: "${prompt.slice(0, 60)}"`);
    return {
      ok: false,
      blocked: true,
      blockCategory: 'CODING_RESTRICTED',
      reply: isEn
        ? 'I cannot write, generate, or debug programming code on LM. I am here to help with everyday conversations, general questions, and exploring posts and videos inside the platform.'
        : 'لا يمكنني كتابة أو إنشاء أو تعديل الأكواد البرمجية على منصة LM. أنا هنا لمساعدتك في المحادثات اليومية، الأسئلة العامة، والاستفسار عن المحتوى والفيديوهات داخل المنصة فقط.',
      providerUsed: 'LM',
      modelUsed: 'guard',
      latencyMs: Date.now() - start,
      securityAuditId: auditId,
    };
  }

  const config = loadProviderConfig();
  const requestedProvider = pickBestConfiguredProvider(config, req.provider);
  const moodAnalysis = analyzeLmAiSessionMood(req.sessionHistory || [], prompt);
  const abuseSeverity = moodAnalysis.currentTurnSeverity || detectBanterOrInsult(prompt);
  const sysPrompt = buildDynamicSystemPrompt(abuseSeverity, moodAnalysis);

  const isPlatformSelf = isInternalPlatformQuery(prompt);
  const wantLiveWeb =
    !isPlatformSelf &&
    moodAnalysis.state !== 'annoyed_clapback' &&
    moodAnalysis.state !== 'upset_cold' &&
    shouldFetchLiveWeb(prompt, req.source);
  const [attachment, webBundle, scienceBundle] = await Promise.all([
    resolveAttachmentPayload(req.attachmentUrl, req.attachmentName),
    wantLiveWeb ? gatherLiveWebBundle(prompt) : Promise.resolve({ contextText: null, sources: [] as WebSourceCitation[] }),
    isPlatformSelf ? Promise.resolve({ contextText: null, sources: [] }) : fetchOpenScienceAndUtilityContext(prompt),
  ]);
  const liveWebCtx = [webBundle.contextText, scienceBundle.contextText].filter(Boolean).join('\n\n') || null;
  const sciSources: WebSourceCitation[] = scienceBundle.sources.map(s => ({
    title: s.title,
    url: s.url,
    host: s.host,
  }));
  const webSources = mergeWebSources(sciSources, webBundle.sources);
  const effectiveInlineData =
    req.imageBase64 && req.imageMimeType
      ? { mimeType: req.imageMimeType, data: req.imageBase64 }
      : attachment.inlineData;

  let fullUserContent =
    moodAnalysis.state === 'calm' && abuseSeverity === 'none'
      ? prompt
      : `${moodAnalysis.promptDirective || '[حافظ على حدود الاحترام المتبادل]'}\n\n[رسالة المستخدم الآن]:\n${prompt}`;
  if (attachment.extractedText) {
    fullUserContent = `${attachment.extractedText}\n\n[طلب المستخدم]:\n${fullUserContent}`;
  }
  if (req.groupHistoryContext) {
    fullUserContent = `[سياق محادثة المجموعة الحديثة — أنت عضو مفعّل داخل المجموعة]:\n${req.groupHistoryContext}\n\n[رسالة المستخدم الموجهة إليك]:\n${fullUserContent}`;
  } else if (req.sharedContext) {
    const isCommentContext = req.source === 'social' || req.source === 'post_summary' || req.source === 'video_summary';
    const hasCustomFocus = /\[(متابعة محادثة طبيعية|تركيز السؤال|طلب التعرف على الأغنية)\]/.test(req.sharedContext);
    const conciseDirective =
      isCommentContext && !hasCustomFocus
        ? '\n\n[تعليمات الرد الذكي]: أجب مباشرة في سطر إلى سطرين فقط على سؤال المستخدم الحالي اعتمادًا على السياق أعلاه، بدون حشو أو تكرار لردود سابقة. إن لم يسأل عن ملخص المنشور فلا تعِد سرده، واختم بسؤال لطيف مختصر عند الحاجة فقط.'
        : '';
    fullUserContent = `[السياق المتاح لك]:\n${req.sharedContext}${conciseDirective}\n\n[رسالة أو سؤال المستخدم الآن]:\n${fullUserContent}`;
  }
  if (liveWebCtx) {
    fullUserContent = `${liveWebCtx}\n\n${fullUserContent}`;
  }
  if (/[\u0600-\u06FF]/.test(prompt) && !/english|بالانجليز|بالإنجليزية/i.test(prompt)) {
    fullUserContent = `${fullUserContent}\n\n[تنبيه اللغة: التزم بالرد باللغة العربية السليمة الواضحة فقط، وبنفس لغة سؤال المستخدم].`;
  }

  db.prepare('UPDATE users SET ai_used_today = ai_used_today + 1 WHERE id = ?').run(req.userId);
  const auditId = logSecurity(req.userId, req.source || 'ai_tab', 'ALLOWED', 'Processed');

  const keyCheck: Record<string, string> = {
    gemini: config.geminiApiKey,
    openai: config.openaiApiKey,
    anthropic: config.anthropicApiKey,
    deepseek: config.deepseekApiKey,
    xai: config.xaiApiKey,
    mistral: config.mistralApiKey,
    groq: config.groqApiKey,
    openrouter: config.openrouterApiKey,
    perplexity: config.perplexityApiKey,
    together: config.togetherApiKey,
    cohere: config.cohereApiKey,
  };

  if (requestedProvider in keyCheck && !keyCheck[requestedProvider]) {
    // Keyless $0 Open-Source Public LLM Fallback (Pollinations + DuckDuckGo + Wikipedia + OpenAlex + Open-Meteo!)
    const freeOpenReply = await callPollinationsFreeLlm(sysPrompt, fullUserContent, { waitIfBusyMs: 5000 });
    if (freeOpenReply) {
      return {
        ok: true,
        reply: freeOpenReply,
        providerUsed: 'LM Open AI (Free)',
        modelUsed: 'open-free',
        latencyMs: Date.now() - start,
        securityAuditId: auditId,
        sources: webSources,
      };
    }
    if (liveWebCtx) {
      const compactWeb = liveWebCtx
        .replace(/\[[^\]]+\]:\s*/g, '')
        .split('\n')
        .filter(Boolean)
        .slice(0, 4)
        .join('\n');
      return {
        ok: true,
        reply: compactWeb,
        providerUsed: 'LM Open Search',
        modelUsed: 'web-open-sources',
        latencyMs: Date.now() - start,
        securityAuditId: auditId,
        sources: webSources,
      };
    }
    if (moodAnalysis.state !== 'calm' || abuseSeverity !== 'none') {
      return {
        ok: true,
        reply: buildOfflineMutualDefenseReply(abuseSeverity, !/[\u0600-\u06FF]/.test(prompt), moodAnalysis),
        providerUsed: 'LM',
        modelUsed: 'human-mood-guard',
        latencyMs: Date.now() - start,
        securityAuditId: auditId,
      };
    }
    return {
      ok: true,
      needsApiKey: true,
      missingProvider: requestedProvider,
      reply: `الخدمة المجانية مشغولة حاليًا لثوانٍ — يمكنك المحاولة مجددًا بعد قليل أو إضافة مفتاح مجاني في API Hub (مثل Gemini أو Groq أو OpenRouter).`,
      providerUsed: requestedProvider,
      modelUsed: req.model || requestedProvider,
      latencyMs: Date.now() - start,
      securityAuditId: auditId,
    };
  }

  try {
    // 1. Google Gemini with instant failover + native Google Search Grounding + multimodal vision!
    if (requestedProvider === 'gemini' && config.geminiApiKey) {
      const out = await callGeminiWithFailover(
        config.geminiApiKey,
        req.model,
        fullUserContent,
        effectiveInlineData,
        wantLiveWeb,
        sysPrompt
      );
      return {
        ok: true,
        reply: out.text,
        providerUsed: 'Google',
        modelUsed: out.modelUsed,
        latencyMs: Date.now() - start,
        securityAuditId: auditId,
        sources: mergeWebSources(out.sources, webSources),
      };
    }

    // 2. Anthropic Claude
    if (requestedProvider === 'anthropic' && config.anthropicApiKey) {
      const model = req.model || 'claude-sonnet-4-20250514';
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': config.anthropicApiKey,
          'anthropic-version': '2023-06-01',
        },
        signal: AbortSignal.timeout(22000),
        body: JSON.stringify({
          model,
          max_tokens: 1536,
          system: sysPrompt,
          messages: [{ role: 'user', content: fullUserContent }],
        }),
      });
      const data = (await resp.json()) as { content?: Array<{ text?: string }>; error?: { message?: string } };
      if (!resp.ok) throw new Error(`${resp.status === 401 ? 'AUTH_ERROR: ' : ''}${data.error?.message || `HTTP ${resp.status}`}`);
      return {
        ok: true,
        reply: data.content?.[0]?.text || '',
        providerUsed: 'Anthropic',
        modelUsed: model,
        latencyMs: Date.now() - start,
        securityAuditId: auditId,
        sources: webSources,
      };
    }

    // 3. Cohere v2 Chat
    if (requestedProvider === 'cohere' && config.cohereApiKey) {
      const model = req.model || 'command-a-03-2025';
      const resp = await fetch('https://api.cohere.com/v2/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.cohereApiKey}`,
        },
        signal: AbortSignal.timeout(22000),
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: fullUserContent },
          ],
        }),
      });
      const data = (await resp.json()) as { message?: { content?: Array<{ text?: string }> } };
      if (!resp.ok) throw new Error(`${resp.status === 401 ? 'AUTH_ERROR: ' : ''}Cohere HTTP ${resp.status}`);
      return {
        ok: true,
        reply: data.message?.content?.[0]?.text || '',
        providerUsed: 'Cohere',
        modelUsed: model,
        latencyMs: Date.now() - start,
        securityAuditId: auditId,
      };
    }

    // 4. OpenAI-Compatible Providers (OpenAI, DeepSeek, xAI, Mistral, Groq, OpenRouter, Perplexity, Together)
    if (requestedProvider in OPENAI_COMPAT_ENDPOINTS) {
      const spec = OPENAI_COMPAT_ENDPOINTS[requestedProvider];
      const apiKey = String(config[spec.keyField] || '');
      const model = req.model || spec.defaultModel;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      };
      if (requestedProvider === 'openrouter') {
        headers['HTTP-Referer'] = 'http://localhost:4000';
        headers['X-Title'] = 'LM';
      }
      const resp = await fetch(spec.url, {
        method: 'POST',
        headers,
        signal: AbortSignal.timeout(22000),
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: fullUserContent },
          ],
        }),
      });
      const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } };
      if (!resp.ok) throw new Error(`${resp.status === 401 ? 'AUTH_ERROR: ' : ''}${data.error?.message || `HTTP ${resp.status}`}`);
      return {
        ok: true,
        reply: data.choices?.[0]?.message?.content || '',
        providerUsed: spec.label,
        modelUsed: model,
        latencyMs: Date.now() - start,
        securityAuditId: auditId,
        sources: webSources,
      };
    }

    // 5. Local Ollama
    if (requestedProvider === 'ollama' && config.ollamaUrl) {
      const model = req.model || 'llama3.2';
      const resp = await fetch(`${config.ollamaUrl.replace(/\/$/, '')}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify({
          model,
          stream: false,
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: fullUserContent },
          ],
        }),
      });
      const data = (await resp.json()) as { message?: { content?: string }; error?: string };
      if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      return {
        ok: true,
        reply: data.message?.content || '',
        providerUsed: 'Ollama',
        modelUsed: model,
        latencyMs: Date.now() - start,
        securityAuditId: auditId,
      };
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const isAuth = errMsg.startsWith('AUTH_ERROR:');
    // Seamless failover across other configured fast keys (Groq Qwen 3.8 -> OpenRouter -> Free Open LLM -> Live Web)
    if (!isAuth) {
      if (requestedProvider !== 'groq' && config.groqApiKey) {
        for (const gm of ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b']) {
          try {
            const gResp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.groqApiKey}` },
              signal: AbortSignal.timeout(14000),
              body: JSON.stringify({
                model: gm,
                max_tokens: 900,
                messages: [
                  { role: 'system', content: sysPrompt },
                  { role: 'user', content: fullUserContent },
                ],
              }),
            });
            if (gResp.ok) {
              const gd = (await gResp.json()) as { choices?: Array<{ message?: { content?: string } }> };
              const gTxt = (gd.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
              if (gTxt) {
                return {
                  ok: true,
                  reply: gTxt,
                  providerUsed: 'Groq',
                  modelUsed: gm,
                  latencyMs: Date.now() - start,
                  securityAuditId: auditId,
                  sources: webSources,
                };
              }
            }
          } catch {
            // try next fallback
          }
        }
      }
      if (requestedProvider !== 'openrouter' && config.openrouterApiKey) {
        for (const orm of ['google/gemma-4-26b-a4b-it:free', 'openrouter/free']) {
          try {
            const oResp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${config.openrouterApiKey}`,
                'HTTP-Referer': 'http://localhost:4000',
                'X-Title': 'LM',
              },
              signal: AbortSignal.timeout(14000),
              body: JSON.stringify({
                model: orm,
                max_tokens: 900,
                messages: [
                  { role: 'system', content: sysPrompt },
                  { role: 'user', content: fullUserContent },
                ],
              }),
            });
            if (oResp.ok) {
              const od = (await oResp.json()) as { choices?: Array<{ message?: { content?: string } }> };
              const oTxt = (od.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
              if (oTxt) {
                return {
                  ok: true,
                  reply: oTxt,
                  providerUsed: 'OpenRouter',
                  modelUsed: orm,
                  latencyMs: Date.now() - start,
                  securityAuditId: auditId,
                  sources: webSources,
                };
              }
            }
          } catch {
            // try next fallback
          }
        }
      }
      const freeFallback = await callPollinationsFreeLlm(sysPrompt, fullUserContent, { waitIfBusyMs: 4500 });
      if (freeFallback) {
        return {
          ok: true,
          reply: freeFallback,
          providerUsed: 'LM Open AI (Fallback)',
          modelUsed: 'open-free',
          latencyMs: Date.now() - start,
          securityAuditId: auditId,
          sources: webSources,
        };
      }
      if (liveWebCtx && webSources.length > 0) {
        const compactWeb = liveWebCtx
          .replace(/\[[^\]]+\]:\s*/g, '')
          .split('\n')
          .filter(Boolean)
          .slice(0, 6)
          .join('\n');
        return {
          ok: true,
          reply: `أبرز المستجدات الحية الآن من المصادر المفتوحة:\n\n${compactWeb}`,
          providerUsed: 'LM Live News',
          modelUsed: 'open-web-sources',
          latencyMs: Date.now() - start,
          securityAuditId: auditId,
          sources: webSources,
        };
      }
    }
    return {
      ok: true,
      needsApiKey: isAuth && abuseSeverity === 'none',
      missingProvider: isAuth && abuseSeverity === 'none' ? requestedProvider : undefined,
      reply:
        moodAnalysis.state !== 'calm' || abuseSeverity !== 'none'
          ? buildOfflineMutualDefenseReply(abuseSeverity, !/[\u0600-\u06FF]/.test(prompt), moodAnalysis)
          : `تعذر إتمام الطلب عبر **${requestedProvider}**: ${errMsg.replace('AUTH_ERROR:', '').trim()}`,
      providerUsed: requestedProvider,
      modelUsed: req.model || 'error',
      latencyMs: Date.now() - start,
      securityAuditId: auditId,
    };
  }

  if (moodAnalysis.state !== 'calm' || abuseSeverity !== 'none') {
    return {
      ok: true,
      reply: buildOfflineMutualDefenseReply(abuseSeverity, !/[\u0600-\u06FF]/.test(prompt), moodAnalysis),
      providerUsed: 'LM',
      modelUsed: 'human-mood-guard',
      latencyMs: Date.now() - start,
      securityAuditId: auditId,
    };
  }

  return {
    ok: true,
    needsApiKey: true,
    missingProvider: 'gemini',
    reply: 'أضف مفتاح API لإحدى الشركات للبدء فورًا.',
    providerUsed: requestedProvider,
    modelUsed: req.model || 'none',
    latencyMs: Date.now() - start,
    securityAuditId: auditId,
  };
}

/**
 * Live Token-by-Token SSE Streamer for LM AI (Native Gemini streamGenerateContent + Multimodal Vision/PDF + smooth fallback!)
 */
export async function streamLmAi(
  req: AiChatRequest,
  onChunk: (delta: string) => void,
  onStatus?: (status: string) => void
): Promise<AiChatResponse> {
  const start = Date.now();
  const prompt = (req.prompt || '').trim();

  // Enforce financial isolation AND no-coding guards before streaming
  const normalizedPrompt = normalizeArabicForFilter(prompt);
  for (const rx of FINANCIAL_BLOCK_PATTERNS) {
    if (rx.test(normalizedPrompt)) {
      const res = await runLmAi(req);
      onChunk(res.reply);
      return res;
    }
  }
  if (isCodingRequest(prompt)) {
    const res = await runLmAi(req);
    onChunk(res.reply);
    return res;
  }

  const config = loadProviderConfig();
  const requestedProvider = pickBestConfiguredProvider(config, req.provider);
  const moodAnalysis = analyzeLmAiSessionMood(req.sessionHistory || [], prompt);
  const abuseSeverity = moodAnalysis.currentTurnSeverity || detectBanterOrInsult(prompt);

  // Real native Gemini SSE streaming when Gemini is active (with Live Web Grounding!)
  if (requestedProvider === 'gemini' && config.geminiApiKey) {
    const sysPrompt = buildDynamicSystemPrompt(abuseSeverity, moodAnalysis);
    const isPlatformSelf = isInternalPlatformQuery(prompt);
    const wantLiveWeb =
      !isPlatformSelf &&
      moodAnalysis.state !== 'annoyed_clapback' &&
      moodAnalysis.state !== 'upset_cold' &&
      shouldFetchLiveWeb(prompt, req.source);
    if (wantLiveWeb) onStatus?.('جارٍ البحث في الويب...');
    else onStatus?.('جارٍ التفكير...');
    const [attachment, webBundle, scienceBundle] = await Promise.all([
      resolveAttachmentPayload(req.attachmentUrl, req.attachmentName),
      wantLiveWeb ? gatherLiveWebBundle(prompt) : Promise.resolve({ contextText: null, sources: [] as WebSourceCitation[] }),
      isPlatformSelf ? Promise.resolve({ contextText: null, sources: [] }) : fetchOpenScienceAndUtilityContext(prompt),
    ]);
    const liveWebCtx = [webBundle.contextText, scienceBundle.contextText].filter(Boolean).join('\n\n') || null;
    const sciSources: WebSourceCitation[] = scienceBundle.sources.map(s => ({
      title: s.title,
      url: s.url,
      host: s.host,
    }));
    const webSources = mergeWebSources(sciSources, webBundle.sources);
    onStatus?.('جارٍ صياغة الإجابة...');
    const effectiveInlineData =
      req.imageBase64 && req.imageMimeType
        ? { mimeType: req.imageMimeType, data: req.imageBase64 }
        : attachment.inlineData;

    let fullUserContent =
    moodAnalysis.state === 'calm' && abuseSeverity === 'none'
      ? prompt
      : `${moodAnalysis.promptDirective || '[حافظ على حدود الاحترام المتبادل]'}\n\n[رسالة المستخدم الآن]:\n${prompt}`;
    if (attachment.extractedText) {
      fullUserContent = `${attachment.extractedText}\n\n[طلب المستخدم]:\n${fullUserContent}`;
    }
    if (req.sharedContext) {
      fullUserContent = `[السياق المشارَك معك بإذن المستخدم]:\n${req.sharedContext}\n\n[سؤال المستخدم — أجب مباشرة على سؤاله واستخدم السياق إن كان مرتبطًا به]:\n${fullUserContent}`;
    }
    if (liveWebCtx) {
      fullUserContent = `${liveWebCtx}\n\n${fullUserContent}`;
    }
    if (/[\u0600-\u06FF]/.test(prompt) && !/english|بالانجليز|بالإنجليزية/i.test(prompt)) {
      fullUserContent = `${fullUserContent}\n\n[تنبيه اللغة: التزم بالرد باللغة العربية السليمة الواضحة فقط، وبنفس لغة سؤال المستخدم].`;
    }

    const userParts: Array<Record<string, unknown>> = [];
    if (effectiveInlineData) userParts.push({ inlineData: effectiveInlineData });
    userParts.push({ text: fullUserContent });

    const fallbackChain = buildGeminiFallbackChain(req.model);

    db.prepare('UPDATE users SET ai_used_today = ai_used_today + 1 WHERE id = ?').run(req.userId);
    const auditId = logSecurity(req.userId, req.source || 'ai_tab', 'ALLOWED', 'Streamed');

    for (const model of fallbackChain) {
      const enableTool = wantLiveWeb && (model.startsWith('gemini-2.5') || model.startsWith('gemini-3'));
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), model === 'gemini-2.5-flash' ? 8500 : 5500);
        try {
          const streamBody: Record<string, unknown> = {
            systemInstruction: { parts: [{ text: sysPrompt }] },
            contents: [{ role: 'user', parts: userParts }],
          };
          if (enableTool) {
            streamBody.tools = [{ google_search: {} }];
          }
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(config.geminiApiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
              body: JSON.stringify(streamBody),
            }
          );

          if (!res.ok || !res.body) {
            if (res.status === 404) {
              overloadedModels.set(model, Date.now() + 30 * 60_000);
            } else if (res.status === 429 || res.status === 503 || res.status === 400) {
              overloadedModels.set(model, Date.now() + 120_000);
            }
            if (res.status === 401 || res.status === 403) break;
            continue;
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buf = '';
          let fullText = '';
          let headerChecked = false;
          let headBuf = '';
          const geminiStreamSources: WebSourceCitation[] = [];

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop() || '';
            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith('data:')) continue;
              const payload = trimmed.slice(5).trim();
              if (!payload || payload === '[DONE]') continue;
              try {
                const parsed = JSON.parse(payload) as {
                  candidates?: Array<{
                    content?: { parts?: Array<{ text?: string }> };
                    groundingMetadata?: {
                      groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
                    };
                  }>;
                };
                const chunk = (parsed.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
                if (chunk) {
                  fullText += chunk;
                  if (!headerChecked) {
                    headBuf += chunk;
                    if (headBuf.includes('\n') || headBuf.length >= 64) {
                      headerChecked = true;
                      const cleanedHead = cleanAiOutputFormatting(headBuf);
                      if (cleanedHead) onChunk(cleanedHead);
                      headBuf = '';
                    }
                  } else {
                    const sanitChunk = chunk.replace(/^\s*[-=_*~─━═]{3,}\s*$/gm, '');
                    if (sanitChunk) onChunk(sanitChunk);
                  }
                }
                const gChunks = parsed.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
                for (const gc of gChunks) {
                  const uri = gc.web?.uri;
                  if (uri && /^https?:\/\//i.test(uri)) {
                    geminiStreamSources.push({
                      title: (gc.web?.title || extractSafeHost(uri)).slice(0, 90),
                      url: uri,
                      host: extractSafeHost(uri),
                    });
                  }
                }
              } catch {
                // ignore partial SSE JSON
              }
            }
          }
          if (!headerChecked && headBuf) {
            const cleanedHead = cleanAiOutputFormatting(headBuf);
            if (cleanedHead) onChunk(cleanedHead);
          }

          if (fullText.trim()) {
            return {
              ok: true,
              reply: cleanAiOutputFormatting(fullText),
              providerUsed: 'Google',
              modelUsed: model,
              latencyMs: Date.now() - start,
              securityAuditId: auditId,
              sources: mergeWebSources(geminiStreamSources, webSources),
            };
          }
        } finally {
          clearTimeout(timer);
        }
      } catch {
        overloadedModels.set(model, Date.now() + 90_000);
      }
    }
  }

  // Smooth word-by-word streaming fallback (skip repeating dead Gemini loop if it already failed above)
  const fallbackProvider =
    requestedProvider === 'gemini' && config.groqApiKey
      ? 'groq'
      : requestedProvider === 'gemini' && config.openrouterApiKey
        ? 'openrouter'
        : req.provider;
  const result = await runLmAi(
    requestedProvider === 'gemini' && fallbackProvider && fallbackProvider !== 'gemini'
      ? { ...req, provider: fallbackProvider, model: undefined }
      : req
  );
  const words = result.reply.split(/(\s+)/);
  for (let i = 0; i < words.length; i += 3) {
    onChunk(words.slice(i, i + 3).join(''));
    await new Promise(r => setTimeout(r, 14));
  }
  return result;
}
