import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { db } from '../db.ts';
import { STICKER_SFX_SPECS } from '../seedMusic.ts';
import { isTrustedMediaUrl } from '../cloudStorage.ts';

interface StarterStickerDef {
  id: string;
  titleAr: string;
  titleEn: string;
  bg: string;
  accent: string;
  emoji: string;
  captionAr: string;
  audioUrl: string | null;
}

const STARTER_STICKERS: StarterStickerDef[] = [
  { id: 'yalla', titleAr: 'يلا بينا', titleEn: 'Let’s Go', bg: '#FE2C55', accent: '#FFE4E8', emoji: '🚀', captionAr: 'يلا بينا!', audioUrl: '/uploads/music/sfx_cheer.wav' },
  { id: 'habibi', titleAr: 'عظمة', titleEn: 'Respect', bg: '#7C3AED', accent: '#EDE9FE', emoji: '🔥', captionAr: 'عظمة على عظمة', audioUrl: '/uploads/music/sfx_pop.wav' },
  { id: 'love', titleAr: 'قلب كبير', titleEn: 'Big Love', bg: '#EC4899', accent: '#FCE7F3', emoji: '❤️', captionAr: 'تسلم ايدك', audioUrl: '/uploads/music/sfx_heart.wav' },
  { id: 'haha', titleAr: 'هاهاها', titleEn: 'Haha', bg: '#F59E0B', accent: '#FEF3C7', emoji: '😂', captionAr: 'هموت ضحك', audioUrl: '/uploads/music/sfx_laugh.wav' },
  { id: 'wow', titleAr: 'مبهر', titleEn: 'Mind Blown', bg: '#0EA5E9', accent: '#E0F2FE', emoji: '🤩', captionAr: 'تحفة بجد!', audioUrl: '/uploads/music/sfx_sparkle.wav' },
  { id: 'clap', titleAr: 'برافو', titleEn: 'Bravo', bg: '#10B981', accent: '#D1FAE5', emoji: '👏', captionAr: 'برافو عليك', audioUrl: '/uploads/music/sfx_cheer.wav' },
  { id: 'salam', titleAr: 'أحلى تحية', titleEn: 'Hello!', bg: '#6366F1', accent: '#E0E7FF', emoji: '👋', captionAr: 'أهلاً يا نجم', audioUrl: null },
  { id: 'coffee', titleAr: 'وقت القهوة', titleEn: 'Coffee Time', bg: '#78350F', accent: '#FEF3C7', emoji: '☕', captionAr: 'رايق', audioUrl: null },
];

function buildStarterStickerSvg(s: StarterStickerDef): string {
  const esc = (v: string) => v.replace(/[<>&"]/g, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bg_${esc(s.id)}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${esc(s.bg)}"/>
      <stop offset="100%" stop-color="#14141D"/>
    </linearGradient>
    <filter id="ds_${esc(s.id)}" x="-15%" y="-15%" width="130%" height="130%">
      <feDropShadow dx="0" dy="6" stdDeviation="6" flood-color="#000000" flood-opacity="0.45"/>
    </filter>
  </defs>
  <g filter="url(#ds_${esc(s.id)})">
    <rect x="22" y="26" width="212" height="204" rx="54" fill="#FFFFFF"/>
    <rect x="30" y="34" width="196" height="188" rx="46" fill="url(#bg_${esc(s.id)})"/>
    <text x="128" y="122" font-size="72" text-anchor="middle" dominant-baseline="central">${esc(s.emoji)}</text>
    <rect x="46" y="160" width="164" height="44" rx="22" fill="#FFFFFF"/>
    <text x="128" y="183" font-family="system-ui, -apple-system, sans-serif" font-size="21" font-weight="900" fill="#111118" text-anchor="middle" dominant-baseline="central">${esc(s.captionAr)}</text>
  </g>
</svg>`;
}

export function createStickersRouter(): Router {
  const router = Router();

  router.get('/api/stickers/pack/:id.svg', (req, res) => {
    const id = String(req.params.id || '').trim().toLowerCase();
    const spec = STARTER_STICKERS.find(s => s.id === id);
    if (!spec) return res.status(404).end();
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buildStarterStickerSvg(spec));
  });

  router.get('/api/stickers', (req, res) => {
    const userId = String(req.query.userId || '').trim();
    const rows = (
      userId
        ? db
            .prepare('SELECT * FROM user_stickers WHERE user_id = ? ORDER BY rowid DESC LIMIT 60')
            .all(userId)
        : []
    ) as Array<Record<string, unknown>>;

    const myStickers = rows.map(r => ({
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title || 'ملصق مخصص'),
      imageUrl: String(r.image_url),
      audioUrl: r.audio_url ? String(r.audio_url) : null,
      audioDurationSec: Number(r.audio_duration_sec || 0),
      shape: String(r.shape || 'freeform'),
      createdAt: String(r.created_at || new Date().toISOString()),
    }));

    const starterStickers = STARTER_STICKERS.map(s => ({
      id: `pack_${s.id}`,
      userId: 'system',
      title: s.titleAr,
      titleEn: s.titleEn,
      imageUrl: `/api/stickers/pack/${s.id}.svg`,
      audioUrl: s.audioUrl,
      audioDurationSec: s.audioUrl ? 1 : 0,
      shape: 'squircle',
      isStarter: true,
    }));

    const soundPresets = STICKER_SFX_SPECS.map(sfx => ({
      id: sfx.id,
      labelAr: sfx.labelAr,
      labelEn: sfx.labelEn,
      url: `/uploads/music/${sfx.filename}`,
      durationSec: Math.max(1, Math.round(sfx.durationSec)),
    }));

    res.json({ ok: true, myStickers, starterStickers, soundPresets });
  });

  router.post('/api/stickers', (req, res) => {
    const { userId, title, imageUrl, audioUrl, audioDurationSec, shape } = req.body as {
      userId?: string;
      title?: string;
      imageUrl?: string;
      audioUrl?: string | null;
      audioDurationSec?: number;
      shape?: string;
    };

    if (!userId || !imageUrl || !isTrustedMediaUrl(imageUrl)) {
      return res.status(400).json({ ok: false, error: 'صورة الملصق غير صالحة.' });
    }
    if (audioUrl && !isTrustedMediaUrl(audioUrl)) {
      return res.status(400).json({ ok: false, error: 'رابط الصوت المرفق غير صالح.' });
    }

    const id = `stk_${uuid().slice(0, 8)}`;
    const cleanTitle = (title || 'ملصقي').trim().slice(0, 50) || 'ملصقي';
    const cleanShape = (shape || 'freeform').trim().slice(0, 24) || 'freeform';
    const cleanDur = audioUrl ? Math.max(1, Math.min(30, Math.round(Number(audioDurationSec || 2)))) : 0;
    const nowIso = new Date().toISOString();

    db.prepare(`
      INSERT INTO user_stickers (id, user_id, title, image_url, audio_url, audio_duration_sec, shape, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, cleanTitle, imageUrl, audioUrl || null, cleanDur, cleanShape, nowIso);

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
        createdAt: nowIso,
      },
    });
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
