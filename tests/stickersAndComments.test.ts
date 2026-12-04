import { execFile } from 'node:child_process';
import express from 'express';
import ffmpegPath from 'ffmpeg-static';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);

const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'lm_stickers_comments_test_'));
const tempDataDir = path.join(tempBase, 'data');
const tempUploadsDir = path.join(tempBase, 'uploads');
fs.mkdirSync(tempDataDir, { recursive: true });
fs.mkdirSync(tempUploadsDir, { recursive: true });
process.env.LM_DATA_DIR = tempDataDir;
process.env.LM_UPLOADS_DIR = tempUploadsDir;

const { db, initDatabase } = await import('../server/db.ts');
const { signSessionToken } = await import('../server/authSecurity.ts');
const { enforceSessionIdentity } = await import('../server/services/requestSecurity.ts');
const { initRealtime } = await import('../server/services/realtime.ts');
const { STICKER_SFX_SPECS, ensureStickerSfxClips } = await import('../server/seedMusic.ts');
const { createAuthUsersRouter } = await import('../server/routes/authUsers.ts');
const { createChatRouter } = await import('../server/routes/chat.ts');
const { createSocialRouter } = await import('../server/routes/social.ts');
const { createVideosRouter } = await import('../server/routes/videos.ts');
const { createStickersRouter } = await import('../server/routes/stickers.ts');

describe('TikTok Stickers (Photo/Video/Favorites), Comment Media/Pinning & AI DM Block', () => {
  let server: http.Server;
  let baseUrl = '';
  let tokKarim = '';
  let tokMariam = '';
  let tokYoussef = '';

  beforeAll(async () => {
    initDatabase();
    tokKarim = signSessionToken('u_karim');
    tokMariam = signSessionToken('u_mariam');
    tokYoussef = signSessionToken('u_youssef');

    db.prepare(`
      INSERT OR REPLACE INTO users (id, username, display_name, display_name_en, password, avatar_color, avatar_initials, verified, bio, is_ai_account)
      VALUES ('u_ai_test_persona', 'ai_test_persona', 'شخصية اختبار', 'Test AI Persona', 'locked', '#7C5CFF', 'شخ', 1, 'شخصية مجتمع', 1)
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO short_videos (id, user_id, title, description, tags, video_url, poster_url, duration_sec, views_count, likes_count, comments_count, shares_count, created_at)
      VALUES ('v_stk_test', 'u_karim', 'فيديو اختبار الملصقات والتعليقات', 'وصف قصير', '#LM', '/uploads/videos/sample.mp4', '', 12, 10, 0, 0, 0, ?)
    `).run(new Date().toISOString());

    const app = express();
    app.use(express.json({ limit: '4mb' }));
    app.use(enforceSessionIdentity);
    app.use(createAuthUsersRouter());
    app.use(createChatRouter());
    app.use(createSocialRouter());
    app.use(createVideosRouter());
    app.use(createStickersRouter());

    server = http.createServer(app);
    initRealtime(server);
    await new Promise<void>(resolve => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>(resolve => {
      server?.close(() => resolve());
    });
    try {
      db.close();
    } catch {
      // ignore
    }
    try {
      fs.rmSync(tempBase, { recursive: true, force: true });
    } catch {
      // ignore on Windows locked handle
    }
  });

  it('synthesizes real PCM WAV sound-effect clips for sound stickers', () => {
    const created = ensureStickerSfxClips(tempUploadsDir);
    expect(created.length).toBe(STICKER_SFX_SPECS.length);
    for (const sfx of STICKER_SFX_SPECS) {
      const filePath = path.join(tempUploadsDir, 'music', sfx.filename);
      expect(fs.existsSync(filePath)).toBe(true);
      const buf = fs.readFileSync(filePath);
      expect(buf.subarray(0, 4).toString('ascii')).toBe('RIFF');
      expect(buf.subarray(8, 12).toString('ascii')).toBe('WAVE');
      expect(buf.length).toBeGreaterThan(2048);
    }
  });

  it('returns only user-created and favorited stickers with zero pre-made packs', async () => {
    // Reject untrusted remote media URL
    const badRes = await fetch(`${baseUrl}/api/stickers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        userId: 'u_karim',
        title: 'Bad Remote Sticker',
        imageUrl: 'https://evil.example.invalid/bad.png',
      }),
    });
    expect(badRes.status).toBe(400);

    // Save valid custom photo sticker
    const createRes = await fetch(`${baseUrl}/api/stickers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        userId: 'u_karim',
        title: 'ملصق ترحيب',
        imageUrl: '/uploads/stickers/custom_karim.webp',
        audioUrl: '/uploads/music/sfx_cheer.wav',
        audioDurationSec: 2,
        shape: 'heart',
        mediaType: 'image',
      }),
    });
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as {
      ok: boolean;
      sticker: { id: string; imageUrl: string; audioUrl: string; shape: string; mediaType: string };
    };
    expect(created.ok).toBe(true);
    expect(created.sticker.shape).toBe('heart');
    expect(created.sticker.mediaType).toBe('image');
    expect(created.sticker.audioUrl).toBe('/uploads/music/sfx_cheer.wav');

    // List stickers -> NO starterStickers property populated
    const listRes = await fetch(`${baseUrl}/api/stickers?userId=u_karim`, {
      headers: { Authorization: `Bearer ${tokKarim}` },
    });
    const listData = (await listRes.json()) as Record<string, unknown> & {
      ok: boolean;
      myStickers: Array<{ id: string }>;
      favoriteStickers: Array<{ id: string }>;
      soundPresets: Array<{ id: string; url: string }>;
    };
    expect(listData.ok).toBe(true);
    expect(listData.starterStickers).toBeUndefined();
    expect(Array.isArray(listData.favoriteStickers)).toBe(true);
    expect(listData.soundPresets.length).toBe(STICKER_SFX_SPECS.length);
    expect(listData.myStickers.some(s => s.id === created.sticker.id)).toBe(true);

    // Favorite & unfavorite stickers for another user
    const favAddRes = await fetch(`${baseUrl}/api/stickers/favorite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokMariam}` },
      body: JSON.stringify({
        userId: 'u_mariam',
        stickerUrl: created.sticker.imageUrl,
        stickerAudioUrl: created.sticker.audioUrl,
        title: 'ملصق مفضل',
        mediaType: 'image',
        sourceStickerId: created.sticker.id,
        forceState: 'add',
      }),
    });
    expect(favAddRes.status).toBe(200);
    const favAdd = (await favAddRes.json()) as { ok: boolean; favorited: boolean };
    expect(favAdd.favorited).toBe(true);

    const mariamListRes = await fetch(`${baseUrl}/api/stickers?userId=u_mariam`, {
      headers: { Authorization: `Bearer ${tokMariam}` },
    });
    const mariamList = (await mariamListRes.json()) as {
      favoriteStickers: Array<{ imageUrl: string; favorited?: boolean }>;
    };
    expect(mariamList.favoriteStickers.some(f => f.imageUrl === created.sticker.imageUrl && f.favorited)).toBe(true);

    const favDelRes = await fetch(
      `${baseUrl}/api/stickers/favorite?userId=u_mariam&stickerUrl=${encodeURIComponent(created.sticker.imageUrl)}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${tokMariam}` } },
    );
    expect(favDelRes.status).toBe(200);
    const favDel = (await favDelRes.json()) as { favorited: boolean };
    expect(favDel.favorited).toBe(false);

    // Forbid non-owner delete, allow owner delete
    const forbidDel = await fetch(`${baseUrl}/api/stickers/${created.sticker.id}?userId=u_mariam`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokMariam}` },
    });
    expect(forbidDel.status).toBe(403);

    const okDel = await fetch(`${baseUrl}/api/stickers/${created.sticker.id}?userId=u_karim`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokKarim}` },
    });
    expect(okDel.status).toBe(200);
  });

  it('trims & converts uploaded video into an animated MP4 sticker with mute toggle via ffmpeg-static', async () => {
    expect(ffmpegPath).toBeTruthy();
    const rawVidWithAudio = path.join(tempUploadsDir, 'src_anim_audio.mp4');
    const rawVidSilent = path.join(tempUploadsDir, 'src_anim_silent.mp4');

    // Generate 2s test clip with tone + color bars
    await execFileAsync(ffmpegPath!, [
      '-y',
      '-f', 'lavfi', '-i', 'color=c=#FE2C55:s=320x240:d=2',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest',
      rawVidWithAudio,
    ]);

    // Generate 2s silent test clip (no audio track)
    await execFileAsync(ffmpegPath!, [
      '-y',
      '-f', 'lavfi', '-i', 'color=c=#25F4EE:s=320x240:d=2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      rawVidSilent,
    ]);

    // 1) Trim with audio ON + square crop
    const trimSoundRes = await fetch(`${baseUrl}/api/stickers/trim-video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        userId: 'u_karim',
        videoUrl: '/uploads/src_anim_audio.mp4',
        startSec: 0.2,
        durationSec: 1.5,
        muteAudio: false,
        cropSquare: true,
        title: 'ملصق متحرك بالصوت',
      }),
    });
    expect(trimSoundRes.status).toBe(200);
    const trimSound = (await trimSoundRes.json()) as {
      ok: boolean;
      sticker: { id: string; imageUrl: string; audioUrl: string | null; mediaType: string };
    };
    expect(trimSound.ok).toBe(true);
    expect(trimSound.sticker.mediaType).toBe('video');
    expect(trimSound.sticker.imageUrl).toMatch(/^\/uploads\/stk_vid_.*\.mp4$/);
    expect(trimSound.sticker.audioUrl).toBe(trimSound.sticker.imageUrl);
    const outFileSound = path.join(tempUploadsDir, path.basename(trimSound.sticker.imageUrl));
    expect(fs.existsSync(outFileSound)).toBe(true);
    const hdr = fs.readFileSync(outFileSound).subarray(4, 8).toString('ascii');
    expect(hdr).toBe('ftyp');

    // 2) Trim silent video with muteAudio=true -> must succeed cleanly without failing on missing audio stream
    const trimMutedRes = await fetch(`${baseUrl}/api/stickers/trim-video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        userId: 'u_karim',
        videoUrl: '/uploads/src_anim_silent.mp4',
        startSec: 0,
        durationSec: 8, // clamped to <= 6s
        muteAudio: true,
        cropSquare: false,
        title: 'ملصق صامت',
      }),
    });
    expect(trimMutedRes.status).toBe(200);
    const trimMuted = (await trimMutedRes.json()) as {
      ok: boolean;
      sticker: { audioUrl: string | null; audioDurationSec: number; mediaType: string };
    };
    expect(trimMuted.ok).toBe(true);
    expect(trimMuted.sticker.mediaType).toBe('video');
    expect(trimMuted.sticker.audioUrl).toBeNull();
    expect(trimMuted.sticker.audioDurationSec).toBeLessThanOrEqual(6);
  }, 20_000);

  it('disallows stickers on Community posts while supporting stickers/images/pinning in comments', async () => {
    // Attempt to publish a Community post with stickerUrl -> server MUST strip/ignore it
    const postRes = await fetch(`${baseUrl}/api/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        userId: 'u_karim',
        content: 'بوست مجتمع بدون ملصق',
        stickerUrl: '/uploads/stickers/custom_karim.webp',
        stickerAudioUrl: '/uploads/music/sfx_cheer.wav',
      }),
    });
    expect(postRes.status).toBe(200);
    const createdPost = (await postRes.json()) as { ok: boolean; id: string };
    expect(createdPost.ok).toBe(true);

    // 1) Image reply comment
    const imgCommentRes = await fetch(`${baseUrl}/api/posts/${createdPost.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokMariam}` },
      body: JSON.stringify({
        userId: 'u_mariam',
        content: 'شوف الصورة دي',
        imageUrl: '/uploads/posts/reply_thumb.jpg',
      }),
    });
    expect(imgCommentRes.status).toBe(200);
    const imgComment = (await imgCommentRes.json()) as {
      ok: boolean;
      id: string;
      userComment: { imageUrl: string | null };
    };
    expect(imgComment.userComment.imageUrl).toBe('/uploads/posts/reply_thumb.jpg');

    // 2) Voice comment
    const voiceCommentRes = await fetch(`${baseUrl}/api/posts/${createdPost.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokYoussef}` },
      body: JSON.stringify({
        userId: 'u_youssef',
        content: '',
        audioUrl: '/uploads/voice/v_preview.webm',
        audioDurationSec: 5,
      }),
    });
    expect(voiceCommentRes.status).toBe(200);

    // 3) Sticker comment (custom sticker in comment)
    const stkCommentRes = await fetch(`${baseUrl}/api/posts/${createdPost.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokMariam}` },
      body: JSON.stringify({
        userId: 'u_mariam',
        content: '',
        stickerUrl: '/uploads/stickers/user_haha.mp4',
        stickerAudioUrl: '/uploads/stickers/user_haha.mp4',
      }),
    });
    expect(stkCommentRes.status).toBe(200);
    const stkComment = (await stkCommentRes.json()) as { id: string };

    // Post author (Karim) likes Mariam's image comment -> sets isAuthorLiked
    const authorLikeRes = await fetch(`${baseUrl}/api/post-comments/${imgComment.id}/like`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({ userId: 'u_karim' }),
    });
    expect(authorLikeRes.status).toBe(200);

    // Non-author (Mariam) cannot pin comment
    const forbidPin = await fetch(`${baseUrl}/api/posts/${createdPost.id}/comments/${stkComment.id}/pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokMariam}` },
      body: JSON.stringify({ userId: 'u_mariam' }),
    });
    expect(forbidPin.status).toBe(403);

    // Author (Karim) pins sticker comment -> succeeds and sorts first
    const pinRes = await fetch(`${baseUrl}/api/posts/${createdPost.id}/comments/${stkComment.id}/pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({ userId: 'u_karim' }),
    });
    expect(pinRes.status).toBe(200);
    const pinBody = (await pinRes.json()) as { ok: boolean; pinned: boolean };
    expect(pinBody.pinned).toBe(true);

    // Verify comment list order + flags
    const commentsRes = await fetch(`${baseUrl}/api/posts/${createdPost.id}/comments?userId=u_mariam`, {
      headers: { Authorization: `Bearer ${tokMariam}` },
    });
    const commentsData = (await commentsRes.json()) as {
      ok: boolean;
      comments: Array<{
        id: string;
        imageUrl: string | null;
        stickerUrl: string | null;
        stickerAudioUrl: string | null;
        isPinned: boolean;
        isAuthorLiked: boolean;
      }>;
    };
    expect(commentsData.ok).toBe(true);
    expect(commentsData.comments[0].id).toBe(stkComment.id);
    expect(commentsData.comments[0].isPinned).toBe(true);
    expect(commentsData.comments[0].stickerUrl).toBe('/uploads/stickers/user_haha.mp4');
    expect(commentsData.comments[0].stickerAudioUrl).toBe('/uploads/stickers/user_haha.mp4');

    const imgRow = commentsData.comments.find(c => c.id === imgComment.id)!;
    expect(imgRow.imageUrl).toBe('/uploads/posts/reply_thumb.jpg');
    expect(imgRow.isAuthorLiked).toBe(true);

    // Verify feed & profile post stripped stickerUrl while keeping previewComments
    const feedRes = await fetch(`${baseUrl}/api/posts?viewerId=u_mariam`, {
      headers: { Authorization: `Bearer ${tokMariam}` },
    });
    const feedData = (await feedRes.json()) as {
      ok: boolean;
      posts: Array<{
        id: string;
        stickerUrl?: string | null;
        stickerAudioUrl?: string | null;
        previewComments?: Array<{
          audioUrl?: string | null;
          imageUrl?: string | null;
          stickerUrl?: string | null;
        }>;
      }>;
    };
    const feedPost = feedData.posts.find(p => p.id === createdPost.id)!;
    expect(feedPost.stickerUrl).toBeFalsy();
    expect(feedPost.stickerAudioUrl).toBeFalsy();
    expect(Array.isArray(feedPost.previewComments)).toBe(true);
    expect(feedPost.previewComments!.some(pc => pc.audioUrl === '/uploads/voice/v_preview.webm' || pc.stickerUrl)).toBe(true);
  });

  it('supports image/sticker comments and creator pinning on Pulse short videos', async () => {
    const vImgRes = await fetch(`${baseUrl}/api/videos/v_stk_test/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokMariam}` },
      body: JSON.stringify({
        userId: 'u_mariam',
        content: 'لقطة جامدة',
        imageUrl: '/uploads/posts/pulse_snap.png',
      }),
    });
    expect(vImgRes.status).toBe(200);
    const vImg = (await vImgRes.json()) as { id: string; userComment: { imageUrl: string | null } };
    expect(vImg.userComment.imageUrl).toBe('/uploads/posts/pulse_snap.png');

    // Non-owner forbidden from pinning video comment
    const forbidPin = await fetch(`${baseUrl}/api/videos/v_stk_test/comments/${vImg.id}/pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokMariam}` },
      body: JSON.stringify({ userId: 'u_mariam' }),
    });
    expect(forbidPin.status).toBe(403);

    // Owner pins video comment
    const okPin = await fetch(`${baseUrl}/api/videos/v_stk_test/comments/${vImg.id}/pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({ userId: 'u_karim' }),
    });
    expect(okPin.status).toBe(200);

    const listRes = await fetch(`${baseUrl}/api/videos/v_stk_test/comments?userId=u_karim`, {
      headers: { Authorization: `Bearer ${tokKarim}` },
    });
    const listData = (await listRes.json()) as {
      ok: boolean;
      comments: Array<{ id: string; isPinned: boolean; imageUrl: string | null }>;
    };
    expect(listData.comments[0].id).toBe(vImg.id);
    expect(listData.comments[0].isPinned).toBe(true);
    expect(listData.comments[0].imageUrl).toBe('/uploads/posts/pulse_snap.png');
  });

  it('blocks all DM chats with AI persona accounts while allowing sound stickers in human DMs', async () => {
    // 1) Creating DM with Community AI persona must be rejected (403)
    const aiDmRes = await fetch(`${baseUrl}/api/conversations/dm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({ userId: 'u_karim', targetUserId: 'u_ai_test_persona' }),
    });
    expect(aiDmRes.status).toBe(403);

    // 2) Legacy AI DM in database must never appear in conversation list nor accept messages
    const legacyAiConvId = 'c_legacy_ai_dm';
    db.prepare(`
      INSERT INTO conversations (id, type, folder, title, dm_key, peer_user_id, member_count, created_at)
      VALUES (?, 'dm', 'personal', 'شخصية اختبار', 'u_ai_test_persona::u_karim', 'u_ai_test_persona', 2, ?)
    `).run(legacyAiConvId, new Date().toISOString());
    db.prepare("INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, status) VALUES (?, 'u_karim', 'active')").run(legacyAiConvId);
    db.prepare("INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, status) VALUES (?, 'u_ai_test_persona', 'active')").run(legacyAiConvId);

    const convsRes = await fetch(`${baseUrl}/api/conversations?userId=u_karim`, {
      headers: { Authorization: `Bearer ${tokKarim}` },
    });
    const convsData = (await convsRes.json()) as { conversations: Array<{ id: string }> };
    expect(convsData.conversations.some(c => c.id === legacyAiConvId)).toBe(false);

    const blockedMsgRes = await fetch(`${baseUrl}/api/conversations/${legacyAiConvId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({ senderId: 'u_karim', content: 'مرحبا' }),
    });
    expect(blockedMsgRes.status).toBe(403);

    // 3) Human-to-human DM supports msgType: 'sticker' with custom media + audio
    const humanDmRes = await fetch(`${baseUrl}/api/conversations/dm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({ userId: 'u_karim', targetUserId: 'u_mariam' }),
    });
    expect(humanDmRes.status).toBe(200);
    const humanDm = (await humanDmRes.json()) as { id: string };

    const stickerMsgRes = await fetch(`${baseUrl}/api/conversations/${humanDm.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        senderId: 'u_karim',
        msgType: 'sticker',
        content: '',
        mediaUrl: '/uploads/stickers/chat_stk.webp',
        stickerAudioUrl: '/uploads/music/sfx_heart.wav',
      }),
    });
    expect(stickerMsgRes.status).toBe(200);

    const msgsRes = await fetch(`${baseUrl}/api/conversations/${humanDm.id}/messages?userId=u_mariam`, {
      headers: { Authorization: `Bearer ${tokMariam}` },
    });
    const msgsData = (await msgsRes.json()) as {
      messages: Array<{ msgType: string; mediaUrl: string | null; stickerAudioUrl: string | null }>;
    };
    const stkMsg = msgsData.messages.find(m => m.msgType === 'sticker');
    expect(stkMsg).toBeTruthy();
    expect(stkMsg!.mediaUrl).toBe('/uploads/stickers/chat_stk.webp');
    expect(stkMsg!.stickerAudioUrl).toBe('/uploads/music/sfx_heart.wav');
  });

  it('enforces max 3 name words and updates second @username cleanly in profile updates', async () => {
    const tooLongRes = await fetch(`${baseUrl}/api/users/u_karim`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        displayName: 'كريم محمد أحمد محمود',
      }),
    });
    expect(tooLongRes.status).toBe(400);

    const validRes = await fetch(`${baseUrl}/api/users/u_karim`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        displayName: 'كريم أحمد فؤاد',
        username: 'karim_pro_26',
      }),
    });
    expect(validRes.status).toBe(200);
    const body = (await validRes.json()) as { ok: boolean; user: { displayName: string; username: string } };
    expect(body.ok).toBe(true);
    expect(body.user.displayName).toBe('كريم أحمد فؤاد');
    expect(body.user.username).toBe('karim_pro_26');

    // Immediate second handle change is blocked by 14-day cooldown
    const cooldownRes = await fetch(`${baseUrl}/api/users/u_karim`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({ username: 'karim_second_try' }),
    });
    expect(cooldownRes.status).toBe(429);

    // Live check blocks duplicate/reserved handles and returns unique suggestions
    const checkDupRes = await fetch(`${baseUrl}/api/users/check-username?username=KARIM_PRO_26&excludeUserId=u_mariam`);
    expect(checkDupRes.status).toBe(200);
    const checkDup = (await checkDupRes.json()) as { available: boolean; suggestions: string[] };
    expect(checkDup.available).toBe(false);
    expect(checkDup.suggestions.length).toBeGreaterThan(0);

    // Another user trying to claim KARIM_PRO_26 gets 409 Conflict
    const collisionRes = await fetch(`${baseUrl}/api/users/u_mariam`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokMariam}` },
      body: JSON.stringify({ username: 'KARIM_PRO_26' }),
    });
    expect(collisionRes.status).toBe(409);

    // Reserved handles blocked cleanly
    const reservedRes = await fetch(`${baseUrl}/api/users/u_mariam`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokMariam}` },
      body: JSON.stringify({ username: 'admin' }),
    });
    expect(reservedRes.status).toBe(400);
  });

  it('trims story video with strict 60-second max cap & mute support via /api/stories/trim-video', async () => {
    expect(ffmpegPath).toBeTruthy();
    const srcStoryVid = path.join(tempUploadsDir, 'src_story_video.mp4');
    await execFileAsync(ffmpegPath!, [
      '-y',
      '-f', 'lavfi', '-i', 'color=c=#10B981:s=240x360:d=3',
      '-f', 'lavfi', '-i', 'sine=frequency=520:duration=3',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest',
      srcStoryVid,
    ]);

    const badStoryRes = await fetch(`${baseUrl}/api/stories/trim-video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        userId: 'u_karim',
        videoUrl: 'https://evil.example.invalid/story.mp4',
      }),
    });
    expect(badStoryRes.status).toBe(400);

    const trimRes = await fetch(`${baseUrl}/api/stories/trim-video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        userId: 'u_karim',
        videoUrl: '/uploads/src_story_video.mp4',
        startSec: 0,
        durationSec: 95,
        muteAudio: false,
      }),
    });
    expect(trimRes.status).toBe(200);
    const trimmed = (await trimRes.json()) as { ok: boolean; mediaUrl: string; durationSec: number };
    expect(trimmed.ok).toBe(true);
    expect(trimmed.durationSec).toBe(60);
    expect(trimmed.mediaUrl).toMatch(/^\/uploads\/story_vid_.*\.mp4$/);
    const outStoryPath = path.join(tempUploadsDir, path.basename(trimmed.mediaUrl));
    expect(fs.existsSync(outStoryPath)).toBe(true);
    expect(fs.readFileSync(outStoryPath).subarray(4, 8).toString('ascii')).toBe('ftyp');

    const postStoryRes = await fetch(`${baseUrl}/api/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokKarim}` },
      body: JSON.stringify({
        userId: 'u_karim',
        mediaUrl: trimmed.mediaUrl,
        caption: 'قصة فيديو واتساب',
      }),
    });
    expect(postStoryRes.status).toBe(200);
    const postStory = (await postStoryRes.json()) as { ok: boolean; id: string };
    expect(postStory.ok).toBe(true);
    expect(postStory.id).toMatch(/^st_/);
  });
});
