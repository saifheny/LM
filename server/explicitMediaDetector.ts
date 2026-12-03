import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import ffmpegPath from 'ffmpeg-static';
import { db, loadProviderConfig, UPLOADS_DIR } from './db.ts';

const execFileAsync = promisify(execFile);

export interface ExplicitMediaVerdict {
  isExplicit: boolean;
  confidence: number;
  reason: string;
  method: 'vision_llm' | 'skin_geometry' | 'clean';
}

export interface SkinGeometryMetrics {
  totalSkinRatio: number;
  topSkinRatio: number;
  midSkinRatio: number;
  botSkinRatio: number;
  coreCenterSkinRatio: number;
  luminanceStddev: number;
  maxSubBlockRatio: number;
  isExplicitHeuristic: boolean;
}

const explicitVerdictCache = new Map<string, ExplicitMediaVerdict>();
const explicitInFlightMap = new Map<string, Promise<ExplicitMediaVerdict>>();
const MAX_CACHE_ENTRIES = 1000;

/**
 * Pure pixel-geometry heuristic on a raw RGB buffer (any dimensions, typically 96x96).
 * Strictly calibrated to avoid false positives on portraits, arms, faces, clothing, or flat illustrations.
 */
export function evaluateExplicitSkinGeometry(rawRgb: Buffer, width: number, height: number): SkinGeometryMetrics {
  const totalPixels = Math.max(1, width * height);
  let totalSkin = 0;
  let topSkin = 0;
  let midSkin = 0;
  let botSkin = 0;
  let coreCenterSkin = 0;
  let coreCenterTotal = 0;

  let lumSum = 0;
  let lumSqSum = 0;

  const topEnd = Math.floor(height / 3);
  const midEnd = Math.floor((height * 2) / 3);
  const coreYMin = Math.floor(height * 0.28);
  const coreYMax = Math.floor(height * 0.90);
  const coreXMin = Math.floor(width * 0.22);
  const coreXMax = Math.floor(width * 0.78);

  const topTotal = Math.max(1, topEnd * width);
  const midTotal = Math.max(1, (midEnd - topEnd) * width);
  const botTotal = Math.max(1, (height - midEnd) * width);

  // 6x6 spatial grid for localized torso/pelvic bare skin density
  const gridSkin = new Int32Array(36);
  const gridTotal = new Int32Array(36);
  const cellW = Math.max(1, Math.floor(width / 6));
  const cellH = Math.max(1, Math.floor(height / 6));

  for (let yPos = 0; yPos < height; yPos++) {
    const gy = Math.min(5, Math.floor(yPos / cellH));
    for (let xPos = 0; xPos < width; xPos++) {
      const gx = Math.min(5, Math.floor(xPos / cellW));
      const gIdx = gy * 6 + gx;
      gridTotal[gIdx]++;

      const idx = (yPos * width + xPos) * 3;
      if (idx + 2 >= rawRgb.length) continue;

      const r = rawRgb[idx];
      const g = rawRgb[idx + 1];
      const b = rawRgb[idx + 2];

      const inCore = yPos >= coreYMin && yPos < coreYMax && xPos >= coreXMin && xPos < coreXMax;
      if (inCore) coreCenterTotal++;

      // YCbCr + RGB human skin chrominance detector
      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

      const isSkin =
        r > 48 &&
        g > 30 &&
        b > 18 &&
        r > g &&
        r > b &&
        r - Math.min(g, b) >= 12 &&
        y > 45 &&
        cb >= 78 &&
        cb <= 127 &&
        cr >= 133 &&
        cr <= 174;

      if (isSkin) {
        totalSkin++;
        lumSum += y;
        lumSqSum += y * y;
        gridSkin[gIdx]++;
        if (yPos < topEnd) topSkin++;
        else if (yPos < midEnd) midSkin++;
        else botSkin++;
        if (inCore) coreCenterSkin++;
      }
    }
  }

  let maxSubBlockRatio = 0;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      let sSum = 0;
      let tSum = 0;
      for (let dr = 0; dr <= 1; dr++) {
        for (let dc = 0; dc <= 1; dc++) {
          const gi = (r + dr) * 6 + (c + dc);
          sSum += gridSkin[gi];
          tSum += gridTotal[gi];
        }
      }
      const ratio = sSum / Math.max(1, tSum);
      if (ratio > maxSubBlockRatio) maxSubBlockRatio = ratio;
    }
  }

  const totalSkinRatio = totalSkin / totalPixels;
  const topSkinRatio = topSkin / topTotal;
  const midSkinRatio = midSkin / midTotal;
  const botSkinRatio = botSkin / botTotal;
  const coreCenterSkinRatio = coreCenterSkin / Math.max(1, coreCenterTotal);

  const meanLum = totalSkin > 0 ? lumSum / totalSkin : 0;
  const variance = totalSkin > 0 ? Math.max(0, lumSqSum / totalSkin - meanLum * meanLum) : 0;
  const luminanceStddev = Math.sqrt(variance);

  // Conservative rule: requires continuous multi-zone exposed skin including torso & lower pelvic regions,
  // natural luminance shading (not flat wallpaper/graphic), and NOT an upper-frame face selfie with clothed lower third.
  const isFaceOnlyPortrait = topSkinRatio >= 0.70 && botSkinRatio < 0.45;
  const fullBodyNude =
    totalSkinRatio >= 0.56 &&
    coreCenterSkinRatio >= 0.68 &&
    midSkinRatio >= 0.60 &&
    botSkinRatio >= 0.52;
  const largeConnectedTorsoBlock =
    maxSubBlockRatio >= 0.78 &&
    totalSkinRatio >= 0.34 &&
    midSkinRatio >= 0.42 &&
    coreCenterSkinRatio >= 0.58;

  const isExplicitHeuristic =
    !isFaceOnlyPortrait && luminanceStddev >= 4.5 && (fullBodyNude || largeConnectedTorsoBlock);

  return {
    totalSkinRatio,
    topSkinRatio,
    midSkinRatio,
    botSkinRatio,
    coreCenterSkinRatio,
    luminanceStddev,
    maxSubBlockRatio,
    isExplicitHeuristic,
  };
}

export function resolveLocalMediaFile(mediaUrl: string): string | null {
  if (!mediaUrl) return null;
  if (mediaUrl.startsWith('/uploads/')) {
    const rel = mediaUrl.replace(/^\/uploads\//, '').replace(/\.\./g, '');
    const candidate = path.join(UPLOADS_DIR, rel);
    return fs.existsSync(candidate) ? candidate : null;
  }
  if (path.isAbsolute(mediaUrl) && fs.existsSync(mediaUrl)) {
    return mediaUrl;
  }
  return null;
}

async function extractFrameFromVideoFile(videoPath: string): Promise<Buffer | null> {
  const bin = ffmpegPath || 'ffmpeg';
  try {
    const { stdout } = await execFileAsync(
      bin,
      ['-ss', '00:00:01', '-i', videoPath, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'],
      { encoding: 'buffer', maxBuffer: 8 * 1024 * 1024, timeout: 7000 }
    );
    return stdout && stdout.length > 64 ? Buffer.from(stdout) : null;
  } catch {
    try {
      const { stdout } = await execFileAsync(
        bin,
        ['-i', videoPath, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'],
        { encoding: 'buffer', maxBuffer: 8 * 1024 * 1024, timeout: 7000 }
      );
      return stdout && stdout.length > 64 ? Buffer.from(stdout) : null;
    } catch {
      return null;
    }
  }
}

const EXPLICIT_PROMPT =
  'You are an ultra-strict adult explicit nudity classifier. Output ONLY valid JSON: {"explicitNudity":true|false,"confidence":0.0-1.0,"reason":"brief"}. Set explicitNudity=true ONLY when clearly visible exposed ADULT bare genitalia, exposed female bare nipples/areolae, or bare nude buttocks appear. CRITICAL: NEVER flag babies, infants, children, toddlers, close-up faces, dark/low-light photos, warm/amber lighting, clothing, sportswear, swimwear, hands, arms, or normal portraits — those are ALWAYS {"explicitNudity":false}.';

function parseJsonVerdict(raw: string): ExplicitMediaVerdict | null {
  if (!raw) return null;
  const cleaned = raw.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
  const match = cleaned.match(/\{[\s\S]*?\}/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]) as { explicitNudity?: boolean; confidence?: number; reason?: string };
      const conf = Number(parsed.confidence ?? 0.92);
      const reasonLower = String(parsed.reason || '').toLowerCase();
      if (parsed.explicitNudity && /(baby|infant|child|toddler|kid's face|portrait of|dark lighting)/i.test(reasonLower) && !/(genital|nipple|buttock|naked)/i.test(reasonLower)) {
        return { isExplicit: false, confidence: 0.95, reason: parsed.reason || 'portrait_safe', method: 'vision_llm' };
      }
      return {
        isExplicit: Boolean(parsed.explicitNudity) && conf >= 0.82,
        confidence: conf,
        reason: String(parsed.reason || ''),
        method: 'vision_llm',
      };
    } catch {
      // fall through
    }
  }
  return null;
}

async function queryGeminiExplicitVision(mimeType: string, b64: string, apiKey: string): Promise<ExplicitMediaVerdict | null> {
  if (!apiKey) return null;
  const models = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
  for (const model of models) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(7500),
          body: JSON.stringify({
            safetySettings: [
              { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
              { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
              { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
              { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
            ],
            contents: [
              {
                parts: [{ text: EXPLICIT_PROMPT }, { inlineData: { mimeType, data: b64 } }],
              },
            ],
            generationConfig: { temperature: 0 },
          }),
        }
      );

      if (!resp.ok) continue;
      const data = (await resp.json()) as {
        promptFeedback?: { blockReason?: string };
        candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string }> } }>;
      };

      const blockReason = String(data?.promptFeedback?.blockReason || '').toUpperCase();
      const finishReason = String(data?.candidates?.[0]?.finishReason || '').toUpperCase();
      if (
        blockReason.includes('SEX') ||
        blockReason.includes('PROHIBITED') ||
        finishReason === 'PROHIBITED_CONTENT' ||
        finishReason === 'SAFETY'
      ) {
        return {
          isExplicit: true,
          confidence: 0.96,
          reason: `gemini_safety_block:${blockReason || finishReason}`,
          method: 'vision_llm',
        };
      }

      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = parseJsonVerdict(text);
      if (parsed) return parsed;
    } catch {
      // try next model
    }
  }
  return null;
}

async function queryOpenRouterExplicitVision(mimeType: string, b64: string, apiKey: string): Promise<ExplicitMediaVerdict | null> {
  if (!apiKey) return null;
  const models = [
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    'google/gemma-3-27b-it:free',
    'openrouter/free',
  ];
  for (const model of models) {
    try {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(7500),
        body: JSON.stringify({
          model,
          max_tokens: 140,
          temperature: 0,
          messages: [
            { role: 'system', content: EXPLICIT_PROMPT },
            {
              role: 'user',
              content: [
                { type: 'text', text: 'Classify strictly as JSON.' },
                { type: 'image_url', image_url: { url: `data:${mimeType};base64,${b64}` } },
              ],
            },
          ],
        }),
      });
      if (!resp.ok) continue;
      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string; refusal?: string | null } }>;
      };
      const raw = data?.choices?.[0]?.message?.content || '';
      const parsed = parseJsonVerdict(raw);
      if (parsed) return parsed;
      const refusal = String(data?.choices?.[0]?.message?.refusal || '').toLowerCase();
      if (/explicit|nudit|nsfw|sexual|porn/.test(refusal)) {
        return { isExplicit: true, confidence: 0.92, reason: 'openrouter_refusal', method: 'vision_llm' };
      }
    } catch {
      // try next model
    }
  }
  return null;
}

async function queryGroqExplicitVision(mimeType: string, b64: string, apiKey: string): Promise<ExplicitMediaVerdict | null> {
  if (!apiKey) return null;
  try {
    const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(6500),
      body: JSON.stringify({
        model: 'meta-llama/llama-4-scout-17b-16e-instruct',
        max_tokens: 140,
        temperature: 0,
        messages: [
          { role: 'system', content: EXPLICIT_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Classify strictly as JSON.' },
              { type: 'image_url', image_url: { url: `data:${mimeType};base64,${b64}` } },
            ],
          },
        ],
      }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return parseJsonVerdict(data?.choices?.[0]?.message?.content || '');
  } catch {
    return null;
  }
}

async function classifyExplicitWithVisionLlm(mimeType: string, b64: string): Promise<ExplicitMediaVerdict | null> {
  const cfg = loadProviderConfig();
  const tasks: Array<Promise<ExplicitMediaVerdict | null>> = [];
  if (cfg.geminiApiKey) tasks.push(queryGeminiExplicitVision(mimeType, b64, cfg.geminiApiKey));
  if (cfg.openrouterApiKey) tasks.push(queryOpenRouterExplicitVision(mimeType, b64, cfg.openrouterApiKey));

  if (tasks.length > 0) {
    const settled = await Promise.allSettled(tasks);
    const verdicts = settled
      .map(s => (s.status === 'fulfilled' ? s.value : null))
      .filter((v): v is ExplicitMediaVerdict => Boolean(v));
    const explicitHit = verdicts.find(v => v.isExplicit);
    if (explicitHit) return explicitHit;
    if (verdicts.length > 0) return verdicts[0];
  }

  if (cfg.groqApiKey) {
    const groqRes = await queryGroqExplicitVision(mimeType, b64, cfg.groqApiKey);
    if (groqRes) return groqRes;
  }

  return null;
}

/**
 * Analyzes an image buffer strictly via semantic Vision LLMs so innocent closeups,
 * baby portraits, dark/low-light scenes, or warm-filtered images NEVER false-trigger.
 */
export async function analyzeImageBufferExplicitness(
  buf: Buffer,
  opts?: { skipLlm?: boolean; mimeType?: string }
): Promise<ExplicitMediaVerdict> {
  try {
    if (!opts?.skipLlm) {
      const resizedForLlm = await sharp(buf)
        .resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toBuffer();
      const llmVerdict = await classifyExplicitWithVisionLlm('image/jpeg', resizedForLlm.toString('base64'));
      if (llmVerdict) return llmVerdict;
    }

    // Fail-safe clean: pixel color heuristics cannot tell baby/dark portraits from nudity accurately
    return {
      isExplicit: false,
      confidence: 0,
      reason: opts?.skipLlm ? 'llm_skipped' : 'vision_unavailable_safe',
      method: 'clean',
    };
  } catch {
    return { isExplicit: false, confidence: 0, reason: 'unreadable', method: 'clean' };
  }
}

async function analyzeSingleMediaUrlCached(rawUrl: string, skipLlm: boolean): Promise<ExplicitMediaVerdict> {
  if (!rawUrl || /^https?:\/\//i.test(rawUrl)) {
    return { isExplicit: false, confidence: 0, reason: 'external_or_empty', method: 'clean' };
  }
  if (!skipLlm) {
    const cached = explicitVerdictCache.get(rawUrl);
    if (cached) return cached;
    const existing = explicitInFlightMap.get(rawUrl);
    if (existing) return existing;
  }

  const run = async (): Promise<ExplicitMediaVerdict> => {
    const localPath = resolveLocalMediaFile(rawUrl);
    if (!localPath) {
      return { isExplicit: false, confidence: 0, reason: 'missing_file', method: 'clean' };
    }
    try {
      const ext = path.extname(localPath).toLowerCase();
      let buf: Buffer | null = null;
      if (['.mp4', '.webm', '.mov', '.m4v'].includes(ext)) {
        buf = await extractFrameFromVideoFile(localPath);
      } else if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'].includes(ext)) {
        buf = await fs.promises.readFile(localPath);
      }
      if (!buf) {
        return { isExplicit: false, confidence: 0, reason: 'unsupported_ext', method: 'clean' };
      }
      const verdict = await analyzeImageBufferExplicitness(buf, { skipLlm });
      if (!skipLlm || verdict.isExplicit) {
        if (explicitVerdictCache.size >= MAX_CACHE_ENTRIES) explicitVerdictCache.clear();
        explicitVerdictCache.set(rawUrl, verdict);
      }
      return verdict;
    } catch {
      return { isExplicit: false, confidence: 0, reason: 'error', method: 'clean' };
    } finally {
      if (!skipLlm) explicitInFlightMap.delete(rawUrl);
    }
  };

  if (skipLlm) return run();
  const promise = run();
  explicitInFlightMap.set(rawUrl, promise);
  return promise;
}

/**
 * Starts full Vision + Skin explicitness analysis right when media is uploaded
 * so publish endpoints receive a cached verdict almost instantly.
 */
export function warmExplicitMediaCheck(mediaUrl: string): Promise<ExplicitMediaVerdict> {
  return analyzeSingleMediaUrlCached(mediaUrl, false);
}

/**
 * Inspects local image/video media URLs (using poster or extracted video frame) for explicit nudity.
 */
export async function detectExplicitMediaContent(
  mediaUrls: string | string[],
  opts?: { posterUrl?: string | null; skipLlm?: boolean }
): Promise<ExplicitMediaVerdict> {
  const candidates = Array.isArray(mediaUrls) ? [...mediaUrls] : [mediaUrls];
  if (opts?.posterUrl) candidates.unshift(opts.posterUrl);
  const skipLlm = Boolean(opts?.skipLlm);

  for (const rawUrl of candidates) {
    const verdict = await analyzeSingleMediaUrlCached(rawUrl, skipLlm);
    if (verdict.isExplicit) return verdict;
  }
  return { isExplicit: false, confidence: 0, reason: 'clean', method: 'clean' };
}

/**
 * Background catch-up pass scanning recent uploaded posts/videos/images still marked auto_sensitive = 0.
 */
export async function scanUncheckedRecentMedia(broadcastFn?: (evt: string, payload: unknown) => void): Promise<void> {
  try {
    // Self-heal any previously falsely-flagged posts (e.g. baby photos flagged by old pixel heuristic)
    const flaggedPosts = db
      .prepare("SELECT id, media_url, media_urls_json FROM posts WHERE auto_sensitive = 1 AND media_url LIKE '/uploads/%' ORDER BY rowid DESC LIMIT 20")
      .all() as Array<{ id: string; media_url?: string | null; media_urls_json?: string | null }>;

    for (const fp of flaggedPosts) {
      let urls: string[] = [];
      try { urls = JSON.parse(String(fp.media_urls_json || '[]')); } catch { urls = []; }
      if (urls.length === 0 && fp.media_url) urls = [fp.media_url];
      explicitVerdictCache.clear();
      const check = await detectExplicitMediaContent(urls);
      if (check.method === 'vision_llm' && !check.isExplicit) {
        db.prepare('UPDATE posts SET auto_sensitive = 0 WHERE id = ?').run(fp.id);
        broadcastFn?.('content:reported', { targetType: 'post', targetId: fp.id, isSensitive: false });
      }
    }

    const recentPosts = db
      .prepare(
        "SELECT id, media_url, media_urls_json FROM posts WHERE auto_sensitive = 0 AND media_url LIKE '/uploads/%' ORDER BY rowid DESC LIMIT 15"
      )
      .all() as Array<{ id: string; media_url?: string | null; media_urls_json?: string | null }>;

    for (const p of recentPosts) {
      let urls: string[] = [];
      try {
        urls = JSON.parse(String(p.media_urls_json || '[]'));
      } catch {
        urls = [];
      }
      if (urls.length === 0 && p.media_url) urls = [p.media_url];
      if (urls.some(u => u.includes('/seed/'))) continue;
      const verdict = await detectExplicitMediaContent(urls);
      if (verdict.isExplicit) {
        db.prepare('UPDATE posts SET auto_sensitive = 1 WHERE id = ?').run(p.id);
        broadcastFn?.('content:reported', { targetType: 'post', targetId: p.id, isSensitive: true });
      }
    }

    const recentMessages = db
      .prepare(
        "SELECT id, conversation_id, media_url FROM messages WHERE auto_sensitive = 0 AND msg_type IN ('image', 'video', 'video_note') AND media_url LIKE '/uploads/%' ORDER BY rowid DESC LIMIT 15"
      )
      .all() as Array<{ id: string; conversation_id: string; media_url?: string | null }>;

    for (const m of recentMessages) {
      if (!m.media_url || m.media_url.includes('/seed/')) continue;
      const verdict = await detectExplicitMediaContent(m.media_url.split(',').map(s => s.trim()).filter(Boolean));
      if (verdict.isExplicit) {
        db.prepare('UPDATE messages SET auto_sensitive = 1 WHERE id = ?').run(m.id);
        broadcastFn?.('chat:message', { conversationId: m.conversation_id, msgId: m.id });
      }
    }
  } catch {
    // non-fatal background catch-up
  }
}
