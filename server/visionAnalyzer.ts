import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { createWorker } from 'tesseract.js';
import { DATA_DIR, loadProviderConfig, UPLOADS_DIR } from './db.ts';
import { isTrustedMediaUrl, loadTrustedMediaBytes } from './cloudStorage.ts';

export interface OpenSourceImageAnalysis {
  caption: string;
  ocrText: string | null;
  visualStats: string;
  engine: string;
  summaryText: string;
}

const imageAnalysisCache = new Map<string, { expiresAt: number; result: OpenSourceImageAnalysis }>();

function describeRgbColorAr(r: number, g: number, b: number): string {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const diff = max - min;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;

  if (diff < 22) {
    if (lum < 48) return 'أسود داكن';
    if (lum < 110) return 'رمادي غامق';
    if (lum < 190) return 'رمادي فاتح';
    return 'أبيض ناصع';
  }
  if (b > r + 35 && b > g + 15) return lum > 150 ? 'أزرق سماوي' : 'أزرق غامق';
  if (r > g + 35 && r > b + 35) return lum > 165 ? 'وردي / أحمر فاتح' : 'أحمر';
  if (g > r + 25 && g > b + 20) return 'أخضر';
  if (r > 180 && g > 140 && b < 110) return 'ذهبي / أصفر';
  if (r > 140 && b > 140 && g < 120) return 'بنفسجي';
  if (r > 170 && g > 95 && b < 90) return 'برتقالي';
  return 'درجات متداخلة';
}

async function analyzeLocalOpenSourcePixels(buf: Buffer): Promise<{ statsText: string; ocrCandidate: boolean }> {
  try {
    const img = sharp(buf);
    const [meta, stats] = await Promise.all([img.metadata(), img.stats()]);
    const w = meta.width || 0;
    const h = meta.height || 0;
    const orientation = w > h * 1.15 ? 'أفقية' : h > w * 1.15 ? 'طولية' : 'مربعة';
    const dom = stats.dominant || { r: 120, g: 120, b: 120 };
    const colorName = describeRgbColorAr(dom.r, dom.g, dom.b);
    const meanLum =
      ((stats.channels[0]?.mean || 120) + (stats.channels[1]?.mean || 120) + (stats.channels[2]?.mean || 120)) / 3;
    const lighting = meanLum < 72 ? 'إضاءة ليلية/داكنة' : meanLum > 180 ? 'إضاءة ساطعة' : 'إضاءة متوازنة';
    const avgStd =
      ((stats.channels[0]?.stdev || 30) + (stats.channels[1]?.stdev || 30) + (stats.channels[2]?.stdev || 30)) / 3;
    const ocrCandidate = w >= 220 && h >= 120 && avgStd > 24;
    return {
      statsText: `صورة ${orientation} (${w}x${h})، اللون الغالب: ${colorName}، ${lighting}`,
      ocrCandidate,
    };
  } catch {
    return { statsText: 'ملف صورة', ocrCandidate: false };
  }
}

async function runFastLocalOcr(buf: Buffer): Promise<string | null> {
  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
  try {
    const tessDir = path.join(DATA_DIR, 'tessdata');
    if (!fs.existsSync(tessDir)) fs.mkdirSync(tessDir, { recursive: true });
    const resized = await sharp(buf).resize({ width: 960, withoutEnlargement: true }).png().toBuffer();
    worker = await Promise.race([
      createWorker('eng+ara', 1, { cachePath: tessDir, logger: () => {} }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('ocr_init_timeout')), 5500)),
    ]);
    const out = await Promise.race([
      worker.recognize(resized),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('ocr_run_timeout')), 5500)),
    ]);
    const clean = String(out?.data?.text || '')
      .replace(/\s+/g, ' ')
      .trim();
    const meaningful = clean.replace(/[^\p{L}\p{N}]/gu, '');
    if (meaningful.length >= 5) return clean.slice(0, 200);
    return null;
  } catch {
    return null;
  } finally {
    try {
      await worker?.terminate();
    } catch {
      // ignore
    }
  }
}

const unhealthyVisionModels = new Map<string, number>();

async function runOpenRouterOpenVision(mimeType: string, b64: string, apiKey: string): Promise<{ text: string; model: string } | null> {
  const baseModels = [
    'nvidia/nemotron-3.5-super-vl:free',
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    'google/gemma-4-26b-a4b-it:free',
    'google/gemma-4-31b-it:free',
    'particle-ai/particle-1:free',
  ];
  const now = Date.now();
  const visionModels = [
    ...baseModels.filter(m => (unhealthyVisionModels.get(m) || 0) < now),
    ...baseModels.filter(m => (unhealthyVisionModels.get(m) || 0) >= now),
  ];

  for (const model of visionModels) {
    try {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': 'http://localhost:4000',
          'X-Title': 'LM',
        },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          model,
          max_tokens: 950,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'صف هذه الصورة بدقة وبأسلوب طبيعي واضح باللغة العربية في جملة أو جملتين فقط: ماذا يظهر فيها بالضبط؟ هل يوجد شعار أو شخص أو منظر أو شاشة أو نص؟ أجب بالوصف مباشرة فقط بدون مقدمات.',
                },
                {
                  type: 'image_url',
                  image_url: { url: `data:${mimeType};base64,${b64}` },
                },
              ],
            },
          ],
        }),
      });
      if (!resp.ok) {
        if (resp.status === 404 || resp.status === 429 || resp.status >= 500) {
          unhealthyVisionModels.set(model, Date.now() + 10 * 60_000);
        }
        continue;
      }
      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string | null; reasoning?: string | null } }>;
      };
      const msg = data.choices?.[0]?.message;
      let raw = (msg?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      if (!raw && msg?.reasoning) {
        const arMatches = msg.reasoning.match(/[\u0600-\u06FF][\u0600-\u06FF0-9\s،.؟!:-]{12,260}/g);
        if (arMatches && arMatches.length > 0) {
          raw = arMatches[arMatches.length - 1].trim();
        }
      }
      if (raw && raw.length >= 6) {
        return { text: raw.slice(0, 320), model };
      }
    } catch {
      // try next free open-source VLM
    }
  }
  return null;
}

/**
 * Multi-Layer Open-Source Vision Analyzer:
 * 1. Local Sharp pixel, palette, dimensions & lighting analysis (always succeeds locally!)
 * 2. Open-Source Free Vision LLMs (Gemma 4 / Nemotron VL via OpenRouter + HuggingFace BLIP)
 * 3. Local Open-Source Tesseract OCR (when text is likely present) + Gemini multimodal fallback
 */
export async function analyzeImageWithOpenSource(imageUrl: string): Promise<OpenSourceImageAnalysis | null> {
  if (!imageUrl || !isTrustedMediaUrl(imageUrl)) return null;
  const cached = imageAnalysisCache.get(imageUrl);
  if (cached && cached.expiresAt > Date.now()) return cached.result;

  const loaded = await loadTrustedMediaBytes(imageUrl, UPLOADS_DIR, 6 * 1024 * 1024);
  if (!loaded || !loaded.mimeType.startsWith('image/')) return null;

  const cfg = loadProviderConfig();
  const b64 = loaded.buffer.toString('base64');

  const localStats = await analyzeLocalOpenSourcePixels(loaded.buffer);

  let caption: string | null = null;
  let engine = 'sharp-local';

  // Prefer open-source Vision Models (OpenRouter Gemma-4 / Nemotron VL -> HuggingFace BLIP -> Gemini Vision)
  if (cfg.openrouterApiKey) {
    const orOut = await runOpenRouterOpenVision(loaded.mimeType, b64, cfg.openrouterApiKey);
    if (orOut) {
      caption = orOut.text;
      engine = `openrouter:${orOut.model}`;
    }
  }

  if (!caption) {
    try {
      const headers: Record<string, string> = { 'Content-Type': loaded.mimeType };
      if (cfg.huggingfaceApiKey) headers.Authorization = `Bearer ${cfg.huggingfaceApiKey}`;
      const resp = await fetch('https://router.huggingface.co/hf-inference/models/Salesforce/blip-image-captioning-large', {
        method: 'POST',
        headers,
        body: new Uint8Array(loaded.buffer),
        signal: AbortSignal.timeout(9500),
      });
      if (resp.ok) {
        const arr = (await resp.json()) as Array<{ generated_text?: string }>;
        const eng = arr?.[0]?.generated_text?.trim();
        if (eng) {
          caption = eng.slice(0, 260);
          engine = 'hf-blip-open-source';
        }
      }
    } catch {
      // fall through
    }
  }

  if (!caption && cfg.geminiApiKey) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(10000),
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  { inlineData: { mimeType: loaded.mimeType, data: b64 } },
                  { text: 'صف هذه الصورة وصفًا دقيقًا وواقعيًا باللغة العربية في جملة واحدة أو جملتين بحد أقصى (بدون مقدمات).' },
                ],
              },
            ],
          }),
        }
      );
      if (resp.ok) {
        const d = (await resp.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
        const txt = (d.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
        if (txt) {
          caption = txt.slice(0, 320);
          engine = 'gemini-vision';
        }
      }
    } catch {
      // fall through
    }
  }

  const needsOcr =
    localStats.ocrCandidate &&
    (!caption || /(نص|شاشة|رسالة|لقطة|تطبيق|سؤال|كتابة|text|screen|chat|screenshot|meme)/i.test(caption));
  const ocrText = needsOcr ? await runFastLocalOcr(loaded.buffer) : null;
  const finalCaption = caption || localStats.statsText;
  const parts = [`وصف الصورة: ${finalCaption}`, localStats.statsText];
  if (ocrText) parts.push(`نص ظاهر داخل الصورة: "${ocrText}"`);

  const result: OpenSourceImageAnalysis = {
    caption: finalCaption,
    ocrText,
    visualStats: localStats.statsText,
    engine,
    summaryText: parts.join(' · '),
  };
  imageAnalysisCache.set(imageUrl, { expiresAt: Date.now() + 2 * 60 * 60_000, result });
  return result;
}
