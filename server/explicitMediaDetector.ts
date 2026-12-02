import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import ffmpegPath from 'ffmpeg-static';
import { loadProviderConfig, UPLOADS_DIR } from './db.ts';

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
  isExplicitHeuristic: boolean;
}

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

  for (let yPos = 0; yPos < height; yPos++) {
    for (let xPos = 0; xPos < width; xPos++) {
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
        if (yPos < topEnd) topSkin++;
        else if (yPos < midEnd) midSkin++;
        else botSkin++;
        if (inCore) coreCenterSkin++;
      }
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
  const isExplicitHeuristic =
    !isFaceOnlyPortrait &&
    totalSkinRatio >= 0.56 &&
    coreCenterSkinRatio >= 0.68 &&
    midSkinRatio >= 0.60 &&
    botSkinRatio >= 0.52 &&
    luminanceStddev >= 4.5;

  return {
    totalSkinRatio,
    topSkinRatio,
    midSkinRatio,
    botSkinRatio,
    coreCenterSkinRatio,
    luminanceStddev,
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

async function classifyExplicitWithVisionLlm(mimeType: string, b64: string): Promise<ExplicitMediaVerdict | null> {
  const cfg = loadProviderConfig();
  const systemPrompt =
    'You are an ultra-strict explicit nudity safety classifier. Output ONLY valid JSON: {"explicitNudity":true|false,"confidence":0.0-1.0,"reason":"brief"}. Set explicitNudity=true ONLY when clearly visible bare genitalia, bare buttocks, bare pubic/bikini zone, or exposed bare breasts/nipples appear. NEVER flag clothed people, faces, arms, hands, gym attire, swimwear covering intimate parts, art drawings without explicit genitalia, or landscapes.';

  if (cfg.openrouterApiKey) {
    try {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.openrouterApiKey}`,
        },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          model: 'google/gemini-2.0-flash-exp:free',
          max_tokens: 120,
          temperature: 0,
          messages: [
            { role: 'system', content: systemPrompt },
            {
              role: 'user',
              content: [
                { type: 'text', text: 'Classify this image strictly as JSON.' },
                { type: 'image_url', image_url: { url: `data:${mimeType};base64,${b64}` } },
              ],
            },
          ],
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const raw = data?.choices?.[0]?.message?.content || '';
        const match = raw.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]) as { explicitNudity?: boolean; confidence?: number; reason?: string };
          const conf = Number(parsed.confidence ?? 0.9);
          return {
            isExplicit: Boolean(parsed.explicitNudity) && conf >= 0.78,
            confidence: conf,
            reason: String(parsed.reason || ''),
            method: 'vision_llm',
          };
        }
      }
    } catch {
      // fall through to Gemini or local heuristic
    }
  }

  if (cfg.geminiApiKey) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(8000),
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: `${systemPrompt}\nClassify this image strictly as JSON.` },
                  { inlineData: { mimeType, data: b64 } },
                ],
              },
            ],
            generationConfig: { temperature: 0, responseMimeType: 'application/json' },
          }),
        }
      );
      if (resp.ok) {
        const data = (await resp.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const match = raw.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]) as { explicitNudity?: boolean; confidence?: number; reason?: string };
          const conf = Number(parsed.confidence ?? 0.9);
          return {
            isExplicit: Boolean(parsed.explicitNudity) && conf >= 0.78,
            confidence: conf,
            reason: String(parsed.reason || ''),
            method: 'vision_llm',
          };
        }
      }
    } catch {
      // fall through to local heuristic
    }
  }

  return null;
}

/**
 * Analyzes an image buffer for genuinely explicit nudity.
 */
export async function analyzeImageBufferExplicitness(
  buf: Buffer,
  opts?: { skipLlm?: boolean; mimeType?: string }
): Promise<ExplicitMediaVerdict> {
  try {
    if (!opts?.skipLlm) {
      const resizedForLlm = await sharp(buf)
        .resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 78 })
        .toBuffer();
      const llmVerdict = await classifyExplicitWithVisionLlm(
        opts?.mimeType || 'image/jpeg',
        resizedForLlm.toString('base64')
      );
      if (llmVerdict) return llmVerdict;
    }

    const { data, info } = await sharp(buf)
      .resize(96, 96, { fit: 'fill' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const metrics = evaluateExplicitSkinGeometry(data, info.width, info.height);
    return {
      isExplicit: metrics.isExplicitHeuristic,
      confidence: metrics.isExplicitHeuristic ? 0.85 : 0.1,
      reason: metrics.isExplicitHeuristic
        ? `continuous-bare-anatomy (total=${metrics.totalSkinRatio.toFixed(2)}, core=${metrics.coreCenterSkinRatio.toFixed(2)})`
        : 'clean',
      method: metrics.isExplicitHeuristic ? 'skin_geometry' : 'clean',
    };
  } catch {
    return { isExplicit: false, confidence: 0, reason: 'unreadable', method: 'clean' };
  }
}

/**
 * Inspects a local image or video media URL (using poster or extracted video frame) for explicit nudity.
 */
export async function detectExplicitMediaContent(
  mediaUrls: string | string[],
  opts?: { posterUrl?: string | null; skipLlm?: boolean }
): Promise<ExplicitMediaVerdict> {
  const candidates = Array.isArray(mediaUrls) ? mediaUrls : [mediaUrls];
  if (opts?.posterUrl) candidates.unshift(opts.posterUrl);

  for (const rawUrl of candidates) {
    if (!rawUrl || /^https?:\/\//i.test(rawUrl)) continue;
    const localPath = resolveLocalMediaFile(rawUrl);
    if (!localPath) continue;

    try {
      const ext = path.extname(localPath).toLowerCase();
      let buf: Buffer | null = null;
      if (['.mp4', '.webm', '.mov', '.m4v'].includes(ext)) {
        buf = await extractFrameFromVideoFile(localPath);
      } else if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'].includes(ext)) {
        buf = await fs.promises.readFile(localPath);
      }
      if (!buf) continue;
      const verdict = await analyzeImageBufferExplicitness(buf, { skipLlm: opts?.skipLlm });
      if (verdict.isExplicit) return verdict;
    } catch {
      // non-fatal
    }
  }
  return { isExplicit: false, confidence: 0, reason: 'clean', method: 'clean' };
}
