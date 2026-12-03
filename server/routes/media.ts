import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { parseFile } from 'music-metadata';
import { db, loadProviderConfig } from '../db.ts';
import { getMigrationStatus } from '../migrations.ts';
import { getCloudStorageStatus, isTrustedMediaUrl, storeVerifiedMedia } from '../cloudStorage.ts';
import { getCloudDbSyncMeta } from '../cloudPersistence.ts';
import { preTranscribeUploadedAudio } from '../aiAgentEngine.ts';
import { enforceCanonicalExtension, verifyUploadedFile } from '../uploadSecurity.ts';
import { warmExplicitMediaCheck } from '../explicitMediaDetector.ts';
import { getWsClientCount } from '../services/realtime.ts';
import { transcribeAudioFile, upload, uploadLimiter } from '../services/common.ts';
import { translatePostBundle, type TranslatePostInput } from '../services/postTranslate.ts';

export function createMediaRouter(): Router {
  const router = Router();

  router.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'LM Core v6',
      mode: 'phase1-free',
      uptimeSec: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      wsClients: getWsClientCount(),
      db: getMigrationStatus(db),
      cloud: {
        ...getCloudStorageStatus(),
        dbSync: getCloudDbSyncMeta(),
      },
    });
  });

  router.post('/api/upload', uploadLimiter, (req, res) => {
    upload.single('file')(req, res, async err => {
      if (err) {
        const code = (err as { code?: string }).code;
        if (code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({ ok: false, error: 'حجم الملف يتجاوز الحد الأقصى المسموح على المنصة (65MB).' });
        }
        return res.status(400).json({ ok: false, error: 'تعذر استلام الملف المرفوع.' });
      }
      if (!req.file) return res.status(400).json({ ok: false, error: 'لم يتم إرسال أي ملف.' });

      const uploadContext = String(req.query.context || req.body?.context || 'general');
      const verdict = verifyUploadedFile(req.file.path, req.file.mimetype, uploadContext);
      if (!verdict.ok) {
        try {
          if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        } catch {
          // ignore cleanup error
        }
        return res.status(400).json({ ok: false, error: verdict.error, code: verdict.code });
      }

      let finalPath = req.file.path;
      try {
        try {
          finalPath = enforceCanonicalExtension(req.file.path, verdict.extension);
        } catch {
          if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
          return res.status(500).json({ ok: false, error: 'تعذر حفظ الملف بعد فحصه أمنيًا.' });
        }

        const safeFilename = path.basename(finalPath);

        // Enforce strict 60-second (1 minute) cap for audio/video uploads (sticker & raw story source videos get trimmed via ffmpeg!)
        if (
          uploadContext !== 'sticker' &&
          uploadContext !== 'story_raw' &&
          (verdict.category === 'audio' ||
            verdict.category === 'video' ||
            uploadContext === 'voice' ||
            uploadContext === 'music' ||
            uploadContext === 'pulse_video')
        ) {
          const meta = await parseFile(finalPath, { duration: true }).catch(() => null);
          const durSec = meta?.format?.duration;
          if (typeof durSec === 'number' && Number.isFinite(durSec) && durSec > 61.5) {
            if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
            return res.status(400).json({
              ok: false,
              error: 'الحد الأقصى للملف الصوتي أو الفيديو هو 60 ثانية (دقيقة واحدة) فقط.',
              code: 'DURATION_EXCEEDED',
            });
          }
        }

        const stored = await storeVerifiedMedia({
          filePath: finalPath,
          safeFilename,
          mimeType: verdict.mimeType,
        });
        if (verdict.category === 'audio' || uploadContext === 'voice' || uploadContext === 'music') {
          preTranscribeUploadedAudio(stored.url);
        }
        let autoSensitive = false;
        if (verdict.category === 'image' || verdict.category === 'video') {
          const checkPromise = warmExplicitMediaCheck(stored.url);
          const race = await Promise.race([
            checkPromise,
            new Promise<null>(resolve => setTimeout(() => resolve(null), 2200)),
          ]);
          autoSensitive = Boolean(race?.isExplicit);
        }
        return res.json({
          ok: true,
          url: stored.url,
          storage: stored.storage,
          autoSensitive,
          originalName: path.basename(req.file.originalname || safeFilename).slice(0, 120),
          mimeType: verdict.mimeType,
          category: verdict.category,
          size: verdict.size,
          width: verdict.width,
          height: verdict.height,
        });
      } catch (uploadErr) {
        for (const p of [finalPath, req.file.path]) {
          try {
            if (p && fs.existsSync(p)) fs.unlinkSync(p);
          } catch {
            // ignore cleanup error
          }
        }
        console.error('[LM Upload Error]', uploadErr instanceof Error ? uploadErr.message : uploadErr);
        if (!res.headersSent) {
          return res.status(500).json({ ok: false, error: 'تعذر معالجة الملف المرفوع حاليًا.' });
        }
      }
    });
  });

  // ============================================================
  // INSTANT MESSAGE TRANSLATION (Cloud AI / Free Open Endpoint / Offline Fallback)
  // ============================================================
  const LANG_NAMES: Record<string, string> = {
    ar: 'Arabic',
    en: 'English',
    es: 'Spanish',
    fr: 'French',
    de: 'German',
    'zh-CN': 'Chinese (Simplified)',
    hi: 'Hindi',
    ru: 'Russian',
    pt: 'Portuguese',
    ja: 'Japanese',
    ko: 'Korean',
    tr: 'Turkish',
    it: 'Italian',
    ur: 'Urdu',
    fa: 'Persian',
    id: 'Indonesian',
  };

  const SEED_TRANSLATIONS: Record<string, Record<string, string>> = {
    'Just finished color grading the sunset frame — sending it to you now.': {
      ar: 'انتهيت للتو من تلوين لقطة الغروب — أرسلها لك الآن.',
      fr: "Je viens de terminer l'étalonnage du coucher de soleil — je te l'envoie maintenant.",
      es: 'Acabo de terminar la corrección de color del atardecer — te lo envío ahora.',
      de: 'Ich bin gerade mit dem Color Grading des Sonnenuntergangs fertig — ich schicke es dir jetzt.',
      tr: 'Gün batımı karesinin renk düzenlemesini yeni bitirdim — şimdi sana gönderiyorum.',
      'zh-CN': '刚完成日落画面的调色——现在发给你。',
      ru: 'Только что закончил цветокоррекцию кадра заката — отправляю тебе сейчас.',
      ja: '夕日のフレームのカラーグレーディングが終わりました。今送りますね。',
    },
    'Hey! Just finished testing the new release in New York — performance feels super fast and clean. Are we ready for tonight?': {
      ar: 'أهلًا! انتهيت للتو من اختبار الإصدار الجديد في نيويورك — الأداء سريع جدًا ونظيف. هل نحن جاهزون لليلة؟',
      fr: "Salut ! Je viens de tester la nouvelle version à New York — les performances sont ultra fluides. On est prêts pour ce soir ?",
      es: '¡Hola! Acabo de probar la nueva versión en Nueva York — el rendimiento es súper rápido y limpio. ¿Listos para esta noche?',
      de: 'Hey! Habe gerade das neue Release in New York getestet — extrem schnell und sauber. Bereit für heute Abend?',
      tr: 'Selam! New York’ta yeni sürümü test etmeyi bitirdim — performans çok hızlı ve akıcı. Bu geceye hazır mıyız?',
      'zh-CN': '嗨！刚在纽约测试完新版本——速度极快且流畅。今晚准备好了吗？',
      ru: 'Привет! Только что протестировал новый релиз в Нью-Йорке — всё работает молниеносно. Готовы к сегодняшнему вечеру?',
      ja: 'やあ！ニューヨークで新リリースのテストを終えたよ。すごく高速でクリーンだ。今夜の準備はできてる？',
    },
  };

  router.post('/api/translate', async (req, res) => {
    const { text, targetLang } = req.body as { text: string; targetLang: string };
    const clean = (text || '').trim();
    const lang = LANG_NAMES[targetLang] ? targetLang : 'ar';
    if (!clean) return res.status(400).json({ ok: false, error: 'النص فارغ.' });

    // 1. Check exact instant seed cache first for 0ms latency
    if (SEED_TRANSLATIONS[clean]?.[lang]) {
      return res.json({ ok: true, translated: SEED_TRANSLATIONS[clean][lang], targetLang: lang });
    }

    // 2. If Gemini API key is configured, translate natively with sub-second Gemini 2.5 Flash
    const cfg = loadProviderConfig();
    if (cfg.geminiApiKey) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(7000),
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: `Translate the following message naturally into ${LANG_NAMES[lang]}. Return ONLY the translated text without quotes or notes:\n\n${clean}`,
                    },
                  ],
                },
              ],
            }),
          }
        );
        if (resp.ok) {
          const data = (await resp.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
          const text = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
          if (text) return res.json({ ok: true, translated: text, targetLang: lang });
        }
      } catch {
        // fall through to public open translation API
      }
    }

    // 3. Free open-source Google Translate GTX endpoint (no key required)
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(clean)}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (r.ok) {
        const data = (await r.json()) as unknown[];
        const chunks = Array.isArray(data[0]) ? (data[0] as Array<[string]>) : [];
        const joined = chunks.map(c => c[0]).join('').trim();
        if (joined) {
          return res.json({ ok: true, translated: joined, targetLang: lang });
        }
      }
    } catch {
      // offline fallback below
    }

    // 4. Clean offline fallback if computer has no internet
    const fallbackLabels: Record<string, string> = {
      ar: `[ترجمة للعربية]: ${clean}`,
      en: `[English Translation]: ${clean}`,
      fr: `[Traduction FR]: ${clean}`,
      es: `[Traducción ES]: ${clean}`,
      de: `[Übersetzung DE]: ${clean}`,
      tr: `[TR Çeviri]: ${clean}`,
    };
    return res.json({ ok: true, translated: fallbackLabels[lang] || clean, targetLang: lang });
  });

  router.post('/api/translate/post', async (req, res) => {
    const body = (req.body || {}) as Partial<TranslatePostInput>;
    const targetLang: 'ar' | 'en' = body.targetLang === 'en' ? 'en' : 'ar';
    const hasAnyText = Boolean(
      body.displayName?.trim() ||
        body.content?.trim() ||
        body.musicTitle?.trim() ||
        body.pollQuestion?.trim() ||
        body.quotedContent?.trim()
    );
    if (!hasAnyText) {
      return res.status(400).json({ ok: false, error: 'لا يوجد نص لترجمته في هذا المنشور.' });
    }
    const translated = await translatePostBundle({
      targetLang,
      displayName: body.displayName,
      repostedByDisplayName: body.repostedByDisplayName,
      content: body.content,
      musicTitle: body.musicTitle,
      pollQuestion: body.pollQuestion,
      pollOptions: body.pollOptions,
      quotedDisplayName: body.quotedDisplayName,
      quotedContent: body.quotedContent,
      quotedMusicTitle: body.quotedMusicTitle,
      previewComments: body.previewComments,
    });
    return res.json({ ok: true, targetLang, translated });
  });


  router.post('/api/transcribe', async (req, res, next) => {
    try {
      const { audioUrl, table, recordId } = req.body as {
        audioUrl?: string;
        table?: 'messages' | 'post_comments' | 'video_comments' | 'ai_messages';
        recordId?: string;
      };

      if (!isTrustedMediaUrl(audioUrl)) {
        return res.status(400).json({ ok: false, error: 'رابط الملف الصوتي غير صالح.' });
      }

      const out = await transcribeAudioFile(audioUrl);
      if (!out) {
        return res.status(503).json({
          ok: false,
          error: 'تعذر تحويل الصوت إلى نص الآن. تأكد من إضافة مفتاح Gemini أو OpenAI أو Groq في الإعدادات.',
        });
      }

      if (
        recordId &&
        (table === 'messages' || table === 'post_comments' || table === 'video_comments' || table === 'ai_messages')
      ) {
        try {
          db.prepare(`UPDATE ${table} SET transcript = ? WHERE id = ?`).run(out.transcript, recordId);
        } catch {
          // ignore if record not found
        }
      }

      return res.json({ ok: true, transcript: out.transcript, modelUsed: out.modelUsed });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
