import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { Router } from 'express';
import ffmpegPath from 'ffmpeg-static';
import { v4 as uuid } from 'uuid';
import { db, UPLOADS_DIR } from '../db.ts';
import { STICKER_SFX_SPECS } from '../seedMusic.ts';
import { isTrustedMediaUrl, storeVerifiedMedia } from '../cloudStorage.ts';

const execFileAsync = promisify(execFile);

function inferStickerMediaType(url: string, explicitType?: string | null): 'image' | 'video' {
  if (explicitType === 'video') return 'video';
  if (explicitType === 'image') return 'image';
  return /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url) ? 'video' : 'image';
}

export function createStickersRouter(): Router {
  const router = Router();

  // Lists ONLY user-created stickers (`myStickers`) and user-favorited stickers (`favoriteStickers`)
  // — zero pre-populated pack icons from us, matching TikTok's user-driven sticker ecosystem.
  router.get('/api/stickers', (req, res) => {
    const userId = String(req.query.userId || '').trim();
    const rows = (
      userId
        ? db
            .prepare('SELECT * FROM user_stickers WHERE user_id = ? ORDER BY rowid DESC LIMIT 80')
            .all(userId)
        : []
    ) as Array<Record<string, unknown>>;

    const favRows = (
      userId
        ? db
            .prepare('SELECT * FROM user_favorite_stickers WHERE user_id = ? ORDER BY rowid DESC LIMIT 80')
            .all(userId)
        : []
    ) as Array<Record<string, unknown>>;

    const myStickers = rows.map(r => {
      const imageUrl = String(r.image_url);
      return {
        id: String(r.id),
        userId: String(r.user_id),
        title: String(r.title || 'ملصق'),
        imageUrl,
        audioUrl: r.audio_url ? String(r.audio_url) : null,
        audioDurationSec: Number(r.audio_duration_sec || 0),
        shape: String(r.shape || 'freeform'),
        mediaType: inferStickerMediaType(imageUrl, r.media_type ? String(r.media_type) : null),
        createdAt: String(r.created_at || new Date().toISOString()),
      };
    });

    const favoriteStickers = favRows.map(r => {
      const imageUrl = String(r.sticker_url);
      return {
        id: `fav_${String(r.source_sticker_id || Buffer.from(imageUrl).toString('base64url').slice(0, 12))}`,
        userId: String(r.user_id),
        title: String(r.title || 'ملصق مفضل'),
        imageUrl,
        audioUrl: r.sticker_audio_url ? String(r.sticker_audio_url) : null,
        audioDurationSec: 0,
        shape: 'freeform',
        mediaType: inferStickerMediaType(imageUrl, r.media_type ? String(r.media_type) : null),
        favorited: true,
        createdAt: String(r.created_at || new Date().toISOString()),
      };
    });

    const soundPresets = STICKER_SFX_SPECS.map(sfx => ({
      id: sfx.id,
      labelAr: sfx.labelAr,
      labelEn: sfx.labelEn,
      url: `/uploads/music/${sfx.filename}`,
      durationSec: Math.max(1, Math.round(sfx.durationSec)),
    }));

    res.json({ ok: true, myStickers, favoriteStickers, soundPresets });
  });

  // Save a custom static photo sticker (WebP/PNG)
  router.post('/api/stickers', (req, res) => {
    const { userId, title, imageUrl, audioUrl, audioDurationSec, shape, mediaType } = req.body as {
      userId?: string;
      title?: string;
      imageUrl?: string;
      audioUrl?: string | null;
      audioDurationSec?: number;
      shape?: string;
      mediaType?: string;
    };

    if (!userId || !imageUrl || !isTrustedMediaUrl(imageUrl)) {
      return res.status(400).json({ ok: false, error: 'صورة الملصق غير صالحة.' });
    }
    if (audioUrl && !isTrustedMediaUrl(audioUrl)) {
      return res.status(400).json({ ok: false, error: 'رابط الصوت المرفق غير صالح.' });
    }

    const id = `stk_${uuid().slice(0, 8)}`;
    const cleanTitle = (title || 'ملصق').trim().slice(0, 50) || 'ملصق';
    const cleanShape = (shape || 'freeform').trim().slice(0, 24) || 'freeform';
    const cleanMediaType = inferStickerMediaType(imageUrl, mediaType || null);
    const cleanDur = audioUrl ? Math.max(1, Math.min(30, Math.round(Number(audioDurationSec || 2)))) : 0;
    const nowIso = new Date().toISOString();

    db.prepare(`
      INSERT INTO user_stickers (id, user_id, title, image_url, audio_url, audio_duration_sec, shape, media_type, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, cleanTitle, imageUrl, audioUrl || null, cleanDur, cleanShape, cleanMediaType, nowIso);

    res.json({
      ok: true,
      sticker: {
        id,
        userId,
        title: cleanTitle,
        imageUrl,
        audioUrl: audioUrl || null,
        audioDurationSec: cleanDur,
        shape: cleanShape,
        mediaType: cleanMediaType,
        createdAt: nowIso,
      },
    });
  });

  // Trim & transcode a user-picked video (<= 6 seconds slice, mute or keep audio) into a TikTok animated video sticker
  router.post('/api/stickers/trim-video', async (req, res) => {
    const { userId, videoUrl, startSec, durationSec, muteAudio, cropSquare, title } = req.body as {
      userId?: string;
      videoUrl?: string;
      startSec?: number;
      durationSec?: number;
      muteAudio?: boolean;
      cropSquare?: boolean;
      title?: string;
    };

    if (!userId || !videoUrl || !isTrustedMediaUrl(videoUrl)) {
      return res.status(400).json({ ok: false, error: 'ملف الفيديو غير صالح.' });
    }
    if (!ffmpegPath) {
      return res.status(500).json({ ok: false, error: 'أداة معالجة الفيديو غير متاحة حالياً.' });
    }

    const safeStart = Math.max(0, Number.isFinite(Number(startSec)) ? Number(startSec) : 0);
    const clipDur = Math.min(6, Math.max(0.8, Number.isFinite(Number(durationSec)) ? Number(durationSec) : 5));
    const shouldMute = Boolean(muteAudio);
    const outName = `stk_vid_${uuid().slice(0, 8)}.mp4`;
    const outPath = path.join(UPLOADS_DIR, outName);

    let tempDownloadPath: string | null = null;
    let sourceLocalPath: string | null = null;

    try {
      if (videoUrl.startsWith('/uploads/')) {
        const rel = videoUrl.replace(/^\/uploads\//, '').replace(/\.\./g, '');
        const resolved = path.resolve(UPLOADS_DIR, rel);
        if (!resolved.startsWith(path.resolve(UPLOADS_DIR)) || !fs.existsSync(resolved)) {
          return res.status(404).json({ ok: false, error: 'تعذر العثور على الفيديو المرفوع.' });
        }
        sourceLocalPath = resolved;
      } else {
        const resp = await fetch(videoUrl, { signal: AbortSignal.timeout(20_000) });
        if (!resp.ok) return res.status(400).json({ ok: false, error: 'تعذر تحميل الفيديو لمعالجته.' });
        const buf = Buffer.from(await resp.arrayBuffer());
        tempDownloadPath = path.join(UPLOADS_DIR, `tmp_stk_src_${uuid().slice(0, 8)}.mp4`);
        fs.writeFileSync(tempDownloadPath, buf);
        sourceLocalPath = tempDownloadPath;
      }

      const vf = cropSquare
        ? "crop='min(iw,ih)':'min(iw,ih)',scale=360:360:flags=lanczos"
        : "scale='min(380,iw)':'-2':flags=lanczos";

      const args = [
        '-y',
        '-ss',
        String(safeStart),
        '-t',
        String(clipDur),
        '-i',
        sourceLocalPath,
        '-map',
        '0:v:0',
        ...(shouldMute ? ['-an'] : ['-map', '0:a?', '-c:a', 'aac', '-b:a', '64k', '-ac', '1']),
        '-vf',
        vf,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '25',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        outPath,
      ];

      await execFileAsync(ffmpegPath, args, { timeout: 45_000 });
      if (!fs.existsSync(outPath) || fs.statSync(outPath).size < 256) {
        return res.status(500).json({ ok: false, error: 'تعذر تحويل الفيديو إلى ملصق متحرك.' });
      }

      const stored = await storeVerifiedMedia({
        filePath: outPath,
        safeFilename: outName,
        mimeType: 'video/mp4',
      });

      // Clean up temporary raw source video if different from output
      if (tempDownloadPath && fs.existsSync(tempDownloadPath)) {
        try {
          fs.unlinkSync(tempDownloadPath);
        } catch {
          // ignore
        }
      } else if (sourceLocalPath && sourceLocalPath !== outPath && videoUrl.startsWith('/uploads/') && !videoUrl.includes('/seed/')) {
        try {
          fs.unlinkSync(sourceLocalPath);
        } catch {
          // ignore
        }
      }

      const id = `stk_${uuid().slice(0, 8)}`;
      const cleanTitle = (title || 'ملصق فيديو').trim().slice(0, 50) || 'ملصق فيديو';
      const audioUrlValue = shouldMute ? null : stored.url;
      const nowIso = new Date().toISOString();

      db.prepare(`
        INSERT INTO user_stickers (id, user_id, title, image_url, audio_url, audio_duration_sec, shape, media_type, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'square', 'video', ?)
      `).run(id, userId, cleanTitle, stored.url, audioUrlValue, Math.round(clipDur), nowIso);

      res.json({
        ok: true,
        sticker: {
          id,
          userId,
          title: cleanTitle,
          imageUrl: stored.url,
          audioUrl: audioUrlValue,
          audioDurationSec: Math.round(clipDur),
          shape: 'square',
          mediaType: 'video' as const,
          createdAt: nowIso,
        },
      });
    } catch (err) {
      if (tempDownloadPath && fs.existsSync(tempDownloadPath)) {
        try {
          fs.unlinkSync(tempDownloadPath);
        } catch {
          // ignore
        }
      }
      if (fs.existsSync(outPath)) {
        try {
          fs.unlinkSync(outPath);
        } catch {
          // ignore
        }
      }
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر قص وتجهيز ملصق الفيديو.',
      });
    }
  });

  // Add or toggle any sticker (from comments or chat) in the user's Favorites
  router.post('/api/stickers/favorite', (req, res) => {
    const { userId, stickerUrl, stickerAudioUrl, title, mediaType, sourceStickerId, forceState } = req.body as {
      userId?: string;
      stickerUrl?: string;
      stickerAudioUrl?: string | null;
      title?: string;
      mediaType?: string;
      sourceStickerId?: string | null;
      forceState?: 'add' | 'remove';
    };

    if (!userId || !stickerUrl || !isTrustedMediaUrl(stickerUrl)) {
      return res.status(400).json({ ok: false, error: 'رابط الملصق غير صالح.' });
    }
    if (stickerAudioUrl && !isTrustedMediaUrl(stickerAudioUrl)) {
      return res.status(400).json({ ok: false, error: 'رابط الصوت غير صالح.' });
    }

    const existing = db
      .prepare('SELECT user_id FROM user_favorite_stickers WHERE user_id = ? AND sticker_url = ?')
      .get(userId, stickerUrl);

    if (forceState === 'remove' || (!forceState && existing)) {
      db.prepare('DELETE FROM user_favorite_stickers WHERE user_id = ? AND sticker_url = ?').run(userId, stickerUrl);
      return res.json({ ok: true, favorited: false });
    }

    const cleanTitle = (title || 'ملصق مفضل').trim().slice(0, 50) || 'ملصق مفضل';
    const cleanMediaType = inferStickerMediaType(stickerUrl, mediaType || null);
    const nowIso = new Date().toISOString();

    db.prepare(`
      INSERT INTO user_favorite_stickers (user_id, sticker_url, sticker_audio_url, title, media_type, source_sticker_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, sticker_url) DO UPDATE SET
        sticker_audio_url = excluded.sticker_audio_url,
        title = excluded.title,
        media_type = excluded.media_type
    `).run(userId, stickerUrl, stickerAudioUrl || null, cleanTitle, cleanMediaType, sourceStickerId || null, nowIso);

    res.json({
      ok: true,
      favorited: true,
      sticker: {
        id: `fav_${uuid().slice(0, 8)}`,
        userId,
        title: cleanTitle,
        imageUrl: stickerUrl,
        audioUrl: stickerAudioUrl || null,
        audioDurationSec: 0,
        shape: 'freeform',
        mediaType: cleanMediaType,
        favorited: true,
        createdAt: nowIso,
      },
    });
  });

  router.delete('/api/stickers/favorite', (req, res) => {
    const userId = String(req.query.userId || '').trim();
    const stickerUrl = String(req.query.stickerUrl || '').trim();
    if (!userId || !stickerUrl) return res.status(400).json({ ok: false });
    db.prepare('DELETE FROM user_favorite_stickers WHERE user_id = ? AND sticker_url = ?').run(userId, stickerUrl);
    res.json({ ok: true, favorited: false });
  });

  router.delete('/api/stickers/:id', (req, res) => {
    const userId = String(req.query.userId || '').trim();
    const row = db
      .prepare('SELECT id, user_id FROM user_stickers WHERE id = ?')
      .get(req.params.id) as { id: string; user_id: string } | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'الملصق غير موجود.' });
    if (userId && row.user_id !== userId) {
      return res.status(403).json({ ok: false, error: 'لا يمكنك حذف ملصق شخص آخر.' });
    }
    db.prepare('DELETE FROM user_stickers WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  return router;
}
