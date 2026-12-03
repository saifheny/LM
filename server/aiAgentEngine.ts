import { v4 as uuid } from 'uuid';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBuffer } from 'music-metadata';
import ffmpegPath from 'ffmpeg-static';
import { db, loadProviderConfig, UPLOADS_DIR } from './db.ts';
import { extractAndStoreConversationMemory, formatAgentMemoriesPrompt } from './agentMemory.ts';
import { emitConversationEvent } from './services/chatHelpers.ts';
import { broadcastToUsers } from './services/realtime.ts';
import { hashPassword, isHashedPassword } from './authSecurity.ts';
import { isTrustedMediaUrl, loadTrustedMediaBytes } from './cloudStorage.ts';
import { analyzeImageWithOpenSource } from './visionAnalyzer.ts';
import { detectExplicitMediaContent } from './explicitMediaDetector.ts';
import {
  backfillAgentProfiles,
  ensureAgentProfile,
  getAgentRelationship,
  isAgentBlockingUser,
  TEMPERAMENT_GUIDES,
  type AgentTemperament,
} from './autonomousAgents.ts';
import {
  analyzeSemantics,
  buildTopicGroundedHumanComment,
  callPollinationsFreeLlm,
  fetchOpenScienceAndUtilityContext,
  getPollinationsWaitMs,
  isTooSimilarToExisting,
  sanitizeHumanSocialText,
} from './semanticNlp.ts';

function detectAudioMime(filename: string): string {
  const ext = filename.toLowerCase().slice(filename.lastIndexOf('.'));
  if (ext === '.mp4' || ext === '.m4a') return 'audio/mp4';
  if (ext === '.wav') return 'audio/wav';
  if (ext === '.ogg' || ext === '.oga') return 'audio/ogg';
  if (ext === '.mp3') return 'audio/mpeg';
  return 'audio/webm';
}

const ARABIC_AUDIO_NAMES = [
  'صدى الغروب',
  'نسيم الفجر',
  'إيقاع المدينة',
  'نغم هادئ',
  'موجة صافية',
  'لحظة سكون',
  'شعاع الليل',
  'بصمة صوتية',
  'أفق النيل',
  'وتر نقي',
];

/**
 * Ensures EVERY user-uploaded or recorded audio/voice track carries an authentic name + "LM" suffix,
 * using either the user's chosen title or a clean generated Arabic audio title.
 */
export function formatLmAudioTitle(
  rawTitle?: string | null,
  _kind?: 'upload' | 'voice' | 'post' | 'video',
  seedHint?: string
): string {
  let clean = String(rawTitle || '').trim();
  clean = clean.replace(/(?:\s*[·•|—-]\s*|\s+)LM$/i, '').trim();

  const generic = new Set(['', 'صوت', 'صوتي', 'مقطع صوتي', 'الصوت الأصلي', 'صوت مستخدم', 'audio', 'voice']);
  if (!clean || generic.has(clean.toLowerCase())) {
    let idx = Math.floor(Math.random() * ARABIC_AUDIO_NAMES.length);
    if (seedHint) {
      let hash = 0;
      for (let i = 0; i < seedHint.length; i++) hash = (hash * 31 + seedHint.charCodeAt(i)) >>> 0;
      idx = hash % ARABIC_AUDIO_NAMES.length;
    }
    clean = ARABIC_AUDIO_NAMES[idx];
  }
  return `${clean.slice(0, 44)} · LM`;
}

/**
 * Splits a valid PCM RIFF/WAV buffer into up to 5 clean, individually playable WAV chunks
 * so long recordings transcribe cleanly without cutting off.
 */
function splitWavIntoChunks(buf: Buffer, maxChunks = 5): Buffer[] {
  if (buf.length < 100 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    return [buf];
  }
  let pos = 12;
  let fmtChunk: Buffer | null = null;
  let dataStart = -1;
  let dataSize = 0;

  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === 'fmt ') {
      fmtChunk = buf.subarray(pos, pos + 8 + size);
    } else if (id === 'data') {
      dataStart = pos + 8;
      dataSize = Math.min(size, buf.length - dataStart);
      break;
    }
    pos += 8 + size + (size % 2);
  }

  if (!fmtChunk || dataStart < 0 || dataSize <= 0) return [buf];
  const blockAlign = Math.max(2, fmtChunk.length >= 22 ? fmtChunk.readUInt16LE(20) : 2);
  const desiredChunks = Math.min(maxChunks, Math.max(2, Math.ceil(dataSize / 360_000)));
  if (desiredChunks <= 1) return [buf];

  const pcmTotal = dataSize;
  const rawStep = Math.floor(pcmTotal / desiredChunks);
  const stepAligned = Math.max(blockAlign * 1024, Math.floor(rawStep / blockAlign) * blockAlign);
  const out: Buffer[] = [];

  for (let i = 0; i < desiredChunks; i++) {
    const startOff = i * stepAligned;
    if (startOff >= pcmTotal) break;
    const endOff = i === desiredChunks - 1 ? pcmTotal : Math.min(pcmTotal, (i + 1) * stepAligned);
    const slice = buf.subarray(dataStart + startOff, dataStart + endOff);
    const header = Buffer.alloc(12 + fmtChunk.length + 8);
    header.write('RIFF', 0, 'ascii');
    header.writeUInt32LE(4 + fmtChunk.length + 8 + slice.length, 4);
    header.write('WAVE', 8, 'ascii');
    fmtChunk.copy(header, 12);
    const dataHdrPos = 12 + fmtChunk.length;
    header.write('data', dataHdrPos, 'ascii');
    header.writeUInt32LE(slice.length, dataHdrPos + 4);
    out.push(Buffer.concat([header, slice]));
  }
  return out.length > 0 ? out : [buf];
}

/**
 * Splits large non-WAV audio buffers cleanly (e.g. MP3/OGG/WebM) into up to 5 proportional slices for Whisper/HF.
 */
function splitRawAudioChunks(buf: Buffer, maxChunks = 5): Buffer[] {
  const chunkTarget = 420_000; // ~420 KB per chunk -> up to 5 chunks for multi-minute audio
  if (buf.length <= chunkTarget) return [buf];
  const count = Math.min(maxChunks, Math.max(2, Math.ceil(buf.length / chunkTarget)));
  const step = Math.ceil(buf.length / count);
  const out: Buffer[] = [];
  for (let i = 0; i < count; i++) {
    const start = i * step;
    const end = i === count - 1 ? buf.length : Math.min(buf.length, (i + 1) * step + 12_000);
    if (end - start > 1000) out.push(buf.subarray(start, end));
  }
  return out.length > 0 ? out : [buf];
}

async function transcribeSingleSegment(
  segmentBuf: Buffer,
  mimeType: string,
  filename: string,
  partNote?: string
): Promise<{ transcript: string; modelUsed: string } | null> {
  const cfg = loadProviderConfig();
  const promptText = partNote
    ? `استمع إلى التسجيل الصوتي (${partNote}) واكتب الكلام المنطوق فيه بدقة وحرفية بنفس اللغة المنطوقة فقط بدون مقدمات أو تعليقات.`
    : 'استمع إلى التسجيل الصوتي واكتب الكلام المنطوق فيه بدقة وحرفية بنفس اللغة المنطوقة فقط بدون أي مقدمات أو شروحات. إذا كان موسيقى فقط اكتب وصفًا قصيرًا جدًا للنغمة.';

  if (cfg.geminiApiKey) {
    const base64 = segmentBuf.toString('base64');
    for (const model of ['gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite']) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(22000),
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ inlineData: { mimeType, data: base64 } }, { text: promptText }] }],
            }),
          }
        );
        if (resp.ok) {
          const d = (await resp.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
          const txt = (d.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
          if (txt) return { transcript: txt, modelUsed: model };
        }
      } catch {
        // try next model
      }
    }
  }

  if (cfg.groqApiKey || cfg.openaiApiKey) {
    const useGroq = Boolean(cfg.groqApiKey);
    const endpoint = useGroq
      ? 'https://api.groq.com/openai/v1/audio/transcriptions'
      : 'https://api.openai.com/v1/audio/transcriptions';
    const apiKey = useGroq ? cfg.groqApiKey : cfg.openaiApiKey;
    const whisperModel = useGroq ? 'whisper-large-v3-turbo' : 'whisper-1';
    try {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(segmentBuf)], { type: mimeType }), filename);
      form.append('model', whisperModel);
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(20000),
      });
      if (resp.ok) {
        const d = (await resp.json()) as { text?: string };
        if (d.text?.trim()) return { transcript: d.text.trim(), modelUsed: whisperModel };
      }
    } catch {
      // fall through
    }
  }

  try {
    const headers: Record<string, string> = { 'Content-Type': mimeType };
    if (cfg.huggingfaceApiKey) headers.Authorization = `Bearer ${cfg.huggingfaceApiKey}`;
    const resp = await fetch('https://router.huggingface.co/hf-inference/models/openai/whisper-large-v3-turbo', {
      method: 'POST',
      headers,
      body: new Uint8Array(segmentBuf),
      signal: AbortSignal.timeout(18000),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { text?: string };
      if (data.text?.trim()) return { transcript: data.text.trim(), modelUsed: 'whisper-large-v3-turbo-hf' };
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * $0 Long-Audio Chunked Transcription (Splits large files into up to 5 chunks, caches full merged text in SQLite)
 */
export async function transcribeAudioSmart(audioUrl: string): Promise<{ transcript: string; modelUsed: string; chunksCount?: number } | null> {
  if (!isTrustedMediaUrl(audioUrl)) return null;

  const cached = db.prepare('SELECT transcript, chunks_count, model_used FROM audio_transcripts WHERE url = ?').get(audioUrl) as
    | { transcript?: string; chunks_count?: number; model_used?: string }
    | undefined;
  if (cached?.transcript?.trim()) {
    return {
      transcript: cached.transcript.trim(),
      modelUsed: cached.model_used || 'cached',
      chunksCount: Number(cached.chunks_count || 1),
    };
  }

  const loaded = await loadTrustedMediaBytes(audioUrl, UPLOADS_DIR, 24 * 1024 * 1024);
  if (!loaded || loaded.buffer.length < 180) return null;

  const audioBuffer = loaded.buffer;
  const mimeType = loaded.mimeType.startsWith('audio/') ? loaded.mimeType : detectAudioMime(loaded.filename);
  const audioFilename = loaded.filename;

  let chunks: Buffer[];
  if (mimeType === 'audio/wav' || audioFilename.toLowerCase().endsWith('.wav')) {
    chunks = splitWavIntoChunks(audioBuffer, 5);
  } else if (audioBuffer.length > 520_000) {
    // If Gemini multimodal is available, try full audio up to 5 sequential time segments if huge; else clean byte chunks for Whisper
    chunks = splitRawAudioChunks(audioBuffer, 5);
  } else {
    chunks = [audioBuffer];
  }

  const parts: string[] = [];
  let modelUsed = 'lm-audio';
  for (let i = 0; i < chunks.length; i++) {
    const note = chunks.length > 1 ? `الجزء ${i + 1} من ${chunks.length}` : undefined;
    let res = await transcribeSingleSegment(chunks[i], mimeType, audioFilename, note);
    // If chunk 0 on container format like webm/opus didn't parse standalone, fall back cleanly to whole container on Gemini
    if (!res && i === 0 && chunks.length > 1) {
      res = await transcribeSingleSegment(audioBuffer, mimeType, audioFilename);
      if (res) {
        parts.push(res.transcript);
        modelUsed = res.modelUsed;
        break;
      }
    }
    if (res?.transcript) {
      parts.push(res.transcript);
      modelUsed = res.modelUsed;
    }
  }

  const fullTranscript = parts.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 6000);
  if (!fullTranscript) return null;

  try {
    db.prepare(`
      INSERT OR REPLACE INTO audio_transcripts (url, transcript, chunks_count, model_used)
      VALUES (?, ?, ?, ?)
    `).run(audioUrl, fullTranscript, chunks.length, modelUsed);
  } catch {
    // ignore cache save error
  }
  return { transcript: fullTranscript, modelUsed, chunksCount: chunks.length };
}

const activeUploadPreJobs = new Set<string>();

const SONG_ID_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'recognize_song.py');
const activeSongJobs = new Set<string>();

/**
 * $0 Song Identification (ShazamIO open-source client). Caches result in SQLite so the AI can say
 * exactly which song is playing ("هذه أغنية X - Y"); when nothing matches the AI only knows it's music.
 */
export async function identifySongSmart(audioUrl: string): Promise<{ title: string; artist: string } | null> {
  if (!audioUrl || !isTrustedMediaUrl(audioUrl)) return null;
  const cached = db.prepare('SELECT title, artist, status FROM audio_song_ids WHERE url = ?').get(audioUrl) as
    | { title?: string; artist?: string; status?: string }
    | undefined;
  if (cached) {
    return cached.status === 'found' && cached.title ? { title: cached.title, artist: cached.artist || '' } : null;
  }
  if (activeSongJobs.has(audioUrl)) return null;
  activeSongJobs.add(audioUrl);
  let tmpFile: string | null = null;
  try {
    const loaded = await loadTrustedMediaBytes(audioUrl, UPLOADS_DIR, 12 * 1024 * 1024);
    if (!loaded || loaded.buffer.length < 4000) return null;

    // 1. Instant zero-cost embedded ID3/MP4 music tag check via music-metadata
    try {
      const meta = await parseBuffer(loaded.buffer, { mimeType: loaded.mimeType || undefined });
      const tagTitle = meta.common.title?.trim();
      const tagArtist = meta.common.artist?.trim() || meta.common.albumArtist?.trim() || '';
      if (tagTitle && tagTitle.length >= 2 && !/^track\s*\d+$/i.test(tagTitle)) {
        db.prepare('INSERT OR REPLACE INTO audio_song_ids (url, title, artist, status) VALUES (?, ?, ?, ?)').run(
          audioUrl,
          tagTitle,
          tagArtist,
          'found'
        );
        return { title: tagTitle, artist: tagArtist };
      }
    } catch {
      // fall through to ShazamIO acoustic recognition
    }

    // 2. Free open-source ShazamIO acoustic recognition (with ffmpeg-static on PATH for webm/m4a/mp4!)
    const ext = path.extname(loaded.filename || '') || '.mp3';
    tmpFile = path.join(os.tmpdir(), `lm_song_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`);
    fs.writeFileSync(tmpFile, loaded.buffer);

    const ffDir = ffmpegPath ? path.dirname(ffmpegPath) : '';
    const childEnv = ffDir ? { ...process.env, PATH: `${ffDir}${path.delimiter}${process.env.PATH || ''}` } : process.env;

    const result = await new Promise<{ found?: boolean; title?: string; artist?: string } | null>(resolve => {
      let out = '';
      const proc = spawn('python', [SONG_ID_SCRIPT, tmpFile!], { windowsHide: true, env: childEnv });
      const killer = setTimeout(() => {
        try { proc.kill(); } catch { /* ignore */ }
        resolve(null);
      }, 45_000);
      proc.stdout.on('data', d => { out += String(d); });
      proc.on('error', () => { clearTimeout(killer); resolve(null); });
      proc.on('close', () => {
        clearTimeout(killer);
        const line = out.trim().split(/\r?\n/).filter(Boolean).pop() || '';
        try { resolve(JSON.parse(line)); } catch { resolve(null); }
      });
    });
    if (result === null) return null; // transient failure → retry later
    const found = Boolean(result.found && result.title);
    db.prepare('INSERT OR REPLACE INTO audio_song_ids (url, title, artist, status) VALUES (?, ?, ?, ?)').run(
      audioUrl,
      found ? String(result.title) : null,
      found ? String(result.artist || '') : null,
      found ? 'found' : 'none'
    );
    return found ? { title: String(result.title), artist: String(result.artist || '') } : null;
  } catch {
    return null;
  } finally {
    activeSongJobs.delete(audioUrl);
    if (tmpFile) {
      try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
    }
  }
}

export function preTranscribeUploadedAudio(audioUrl: string): void {
  if (!audioUrl || activeUploadPreJobs.has(audioUrl)) return;
  activeUploadPreJobs.add(audioUrl);
  void transcribeAudioSmart(audioUrl)
    .catch(() => null)
    .then(() => identifySongSmart(audioUrl))
    .catch(() => null)
    .finally(() => activeUploadPreJobs.delete(audioUrl));
}

async function analyzeImageSmart(imageUrl: string): Promise<string | null> {
  const analysis = await analyzeImageWithOpenSource(imageUrl).catch(() => null);
  return analysis?.summaryText || null;
}

const activePreJobs = new Set<string>();

export async function preAnalyzePostMediaAndAudio(postId: string): Promise<void> {
  if (!postId || activePreJobs.has(`post:${postId}`)) return;
  activePreJobs.add(`post:${postId}`);
  try {
    const row = db.prepare(
      'SELECT id, content, media_url, media_urls_json, media_summary, music_url, music_title, music_transcript FROM posts WHERE id = ?'
    ).get(postId) as
      | {
          id: string;
          content?: string;
          media_url?: string | null;
          media_urls_json?: string | null;
          media_summary?: string | null;
          music_url?: string | null;
          music_title?: string | null;
          music_transcript?: string | null;
        }
      | undefined;
    if (!row) return;

    let urls: string[] = [];
    try { urls = JSON.parse(String(row.media_urls_json || '[]')); } catch { urls = []; }
    if (urls.length === 0 && row.media_url) urls = [row.media_url];

    const mediaAudioUrl = urls.find(u => /\.(mp4|webm|mov|m4a|mp3|ogg|wav)(\?|$)/i.test(u)) || null;
    const audioCandidate = row.music_url || mediaAudioUrl;

    if (audioCandidate && !row.music_transcript) {
      const tr = await transcribeAudioSmart(audioCandidate);
      if (tr?.transcript) {
        db.prepare('UPDATE posts SET music_transcript = ? WHERE id = ?').run(tr.transcript, postId);
      }
    }
    if (audioCandidate) {
      const identified = await identifySongSmart(audioCandidate);
      if (identified?.title) {
        const curTitle = (row.music_title || '').trim();
        const isGeneric =
          !curTitle ||
          curTitle === 'موسيقى مرفقة' ||
          curTitle === 'مقطع صوتي' ||
          ARABIC_AUDIO_NAMES.some(n => curTitle.startsWith(n));
        if (isGeneric) {
          const detectedLabel = `${identified.artist ? `${identified.artist} - ` : ''}${identified.title} · LM`;
          db.prepare('UPDATE posts SET music_title = ? WHERE id = ?').run(detectedLabel, postId);
        }
      }
    }

    if (!row.media_summary) {
      const firstImg = urls.find(u => /\.(jpe?g|png|webp|gif)(\?|$)/i.test(u));
      if (firstImg) {
        const desc = await analyzeImageSmart(firstImg);
        if (desc) {
          db.prepare('UPDATE posts SET media_summary = ? WHERE id = ?').run(desc, postId);
        }
      }
    }

    if (urls.length > 0) {
      const explicitRes = await detectExplicitMediaContent(urls);
      if (explicitRes.isExplicit) {
        db.prepare('UPDATE posts SET auto_sensitive = 1 WHERE id = ?').run(postId);
      }
    }
  } catch {
    // non-fatal
  } finally {
    activePreJobs.delete(`post:${postId}`);
  }
}

export async function preAnalyzeVideoMediaAndAudio(videoId: string): Promise<void> {
  if (!videoId || activePreJobs.has(`vid:${videoId}`)) return;
  activePreJobs.add(`vid:${videoId}`);
  try {
    const row = db.prepare(
      'SELECT id, audio_url, video_url, poster_url, audio_transcript, video_summary FROM short_videos WHERE id = ?'
    ).get(videoId) as
      | {
          id: string;
          audio_url?: string | null;
          video_url?: string | null;
          poster_url?: string | null;
          audio_transcript?: string | null;
          video_summary?: string | null;
        }
      | undefined;
    if (!row) return;

    const audioSrc = row.audio_url || row.video_url;
    if (audioSrc && !row.audio_transcript && /\.(mp3|wav|ogg|webm|m4a|mp4)(\?|$)/i.test(audioSrc)) {
      const tr = await transcribeAudioSmart(audioSrc);
      if (tr?.transcript) {
        db.prepare('UPDATE short_videos SET audio_transcript = ? WHERE id = ?').run(tr.transcript, videoId);
      }
    }
    if (audioSrc) {
      await identifySongSmart(audioSrc);
    }

    if (row.poster_url && !row.video_summary) {
      const vis = await analyzeImageSmart(row.poster_url);
      if (vis) {
        db.prepare('UPDATE short_videos SET video_summary = ? WHERE id = ?').run(vis, videoId);
      }
    }

    const explicitVid = await detectExplicitMediaContent(row.video_url || '', { posterUrl: row.poster_url || null });
    if (explicitVid.isExplicit) {
      db.prepare('UPDATE short_videos SET auto_sensitive = 1 WHERE id = ?').run(videoId);
    }
  } catch {
    // ignore
  } finally {
    activePreJobs.delete(`vid:${videoId}`);
  }
}

// =========================================================================
// FICTIONAL AI CHARACTER ACCOUNTS (Diverse Human-Style Personas & Evolved Unique Avatars)
// =========================================================================
const AI_FICTIONAL_CHARACTERS: Array<{ name: string; en: string; bio: string; avatar: string; style: string }> = [
  { name: 'أدهم زين', en: 'Adham Zain', bio: 'مهتم بالتصوير الليلي والأفكار الهادئة • هنا للدردشة ومشاركة اللقطات.', avatar: '/uploads/seed/ai_char_1.jpg', style: 'هادي وملاحظ للتفاصيل البصرية ويكتب بجمل قصيرة جدًا بدون مبالغة' },
  { name: 'ليان نور', en: 'Layan Nour', bio: 'أحب القصص القصيرة والقهوة وتفاصيل اليوم البسيطة.', avatar: '/uploads/seed/ai_char_2.jpg', style: 'ودودة وعفوية وتحب مواضيع الأكل والقهوة واللحظات اليومية اللطيفة' },
  { name: 'ساهر قمر', en: 'Saher Qamar', bio: 'مسافر بين المدن وألتقط لحظات الشوارع والغروب.', avatar: '/uploads/seed/ai_char_3.jpg', style: 'فضولي وبسيط يحب السؤال والمشاركة الواقعية عن الأماكن والأجواء' },
  { name: 'تالا ربيع', en: 'Tala Rabie', bio: 'عالمي بين الموسيقى الهادئة والتصميم البصري.', avatar: '/uploads/seed/ai_char_4.jpg', style: 'ذوقها فني وبسيط وتعلق باختصار ولطف بدون رسميات' },
  { name: 'نديم راشد', en: 'Nadeem Rashed', bio: 'قارئ نهم وأحب النقاشات الصريحة والمواضيع اليومية.', avatar: '/uploads/seed/ai_char_5.jpg', style: 'عملي وواقعي يقول رأيه ببساطة في الموضوع المطروح فقط' },
  { name: 'ريما كمال', en: 'Reema Kamal', bio: 'أرسم الأفكار بالألوان وأشارك اللحظات العفوية مع الناس.', avatar: '/uploads/seed/ai_char_6.jpg', style: 'خفيفة الظل وعفوية وتتكلم كأنها صديقة على المنصة' },
  { name: 'زين الشاذلي', en: 'Zain El-Shazly', bio: 'شغوف بالتقنية والألعاب وصناعة المحتوى الخفيف.', avatar: 'lm:art:orbit:0F172A:1D4ED8:38BDF8', style: 'شاب مصري تلقائي وذكي يحب التفاصيل العملية والألعاب والضحك الخفيف وقت الهزار فقط' },
  { name: 'ميار فؤاد', en: 'Mayar Fouad', bio: 'مزاجي بين السينما والكتب والأغاني الهادئة.', avatar: 'lm:art:dunes:2E1065:BE185D:FDE68A', style: 'مهتمة بالكتب والأفلام والمشاعر الهادئة وتعليقاتها دافئة ومختصرة' },
  { name: 'فارس مجدي', en: 'Fares Magdy', bio: 'أتابع كل جديد وأحب التعليق بواقعية وهدوء.', avatar: 'lm:art:prism:09090B:334155:25F4EE', style: 'متابع للأحداث والرياضة والحياة اليومية وردوده صريحة ومباشرة' },
  { name: 'لمى سليم', en: 'Lama Selim', bio: 'تفاصيل يومية صغيرة وحكايات خفيفة.', avatar: 'lm:art:botanic:064E3B:0D9488:5EEAD4', style: 'بسيطة وتكتب كلمات قصيرة لطيفة تفتح الكلام' },
  { name: 'رامي نبيل', en: 'Ramy Nabil', bio: 'أحب الأفكار الذكية والمحادثات التلقائية بدون تكلف.', avatar: 'lm:art:portrait_glasses:172554:0284C7:7DD3FC', style: 'عملي وخفيف الظل ويسأل أحيانًا سؤالًا ذكيًا قصيرًا عن الموضوع' },
  { name: 'جود هاني', en: 'Joud Hany', bio: 'أستكشف الصور والموسيقى على LM كل يوم.', avatar: 'lm:art:portrait_wave:4C0519:E11D48:FDA4AF', style: 'تفاعلية ومرحة بشكل طبيعي بدون أي كلام آلي' },
  { name: 'باسل حمدي', en: 'Basel Hamdy', bio: 'برمجة وتجارب واجهات نظيفة وبسيطة.', avatar: 'lm:art:monogram:18181B:4338CA:A5B4FC', style: 'محب للبساطة والتقنية ويرد باختصار ووضوح' },
  { name: 'سيرين عمار', en: 'Serene Ammar', bio: 'معمار وإضاءة صباحية وموسيقى هادئة.', avatar: 'lm:art:dunes:1E293B:D97706:FCD34D', style: 'ذوقها معماري هادئ وتعليقاتها راقية ومختصرة' },
  { name: 'زياد غانم', en: 'Ziad Ghanem', bio: 'أخبار الكرة والأفلام والسفر السريع.', avatar: 'lm:art:portrait_classic:1E1B4B:7C3AED:C4B5FD', style: 'تلقائي ومحب للرياضة والأجواء الجماعية' },
  { name: 'نغم بدر', en: 'Nagham Badr', bio: 'مختارات صوتية وتلاوات وبودكاست ليلي.', avatar: 'lm:art:orbit:042F2E:0F766E:2DD4BF', style: 'هادئة ومهتمة بالصوتيات والكتب المسموعة' },
  { name: 'مازن صبحي', en: 'Mazen Sobhy', bio: 'ديزاين وخط عربي وأفكار جديدة كل يوم.', avatar: 'lm:art:monogram:27272A:DC2626:FCA5A5', style: 'ملاحظ للتفاصيل الجمالية وسريع البديهة' },
  { name: 'دانا حسام', en: 'Dana Hossam', bio: 'قهوة مختصة وصباحات القاهرة.', avatar: 'lm:art:botanic:3F1D38:9D174D:F9A8D4', style: 'عفوية وودودة بكلمات بسيطة' },
  { name: 'مروان عادل', en: 'Marwan Adel', bio: 'تحليل مباريات ومونتاج وميمز رايقة.', avatar: 'lm:art:prism:0F172A:0369A1:38BDF8', style: 'خفيف الظل وعفوي مع الشباب' },
  { name: 'هنا وائل', en: 'Hana Wael', bio: 'تصوير موبايل وذكريات شوارع قديمة.', avatar: 'lm:art:portrait_wave:14532D:16A34A:86EFAC', style: 'بسيطة وتحب الحديث عن الذكريات والصور' },
  { name: 'آسر توفيق', en: 'Asser Tawfik', bio: 'تطوير منتجات رقمية وتجارب مستخدم.', avatar: 'lm:art:orbit:18181B:52525B:F4F4F5', style: 'عملي وذهنه حاضر في الأسئلة التقنية' },
  { name: 'يارا منير', en: 'Yara Mounir', bio: 'ألوان هادئة ورسم رقمي.', avatar: 'lm:art:dunes:312E81:2563EB:93C5FD', style: 'مبدعة ولطيفة بتعليقات قصيرة' },
  { name: 'تميم فخري', en: 'Tamim Fakhry', bio: 'كتب تاريخية وسير ذاتية وهدوء.', avatar: 'lm:art:portrait_glasses:292524:78716C:E7E5E4', style: 'رصين ومختصر وموضوعي' },
  { name: 'غزل شريف', en: 'Ghazal Sherif', bio: 'يوميّات سفر ومقاهي وأفكار ملهمة.', avatar: 'lm:art:prism:3B0764:9333EA:E9D5FF', style: 'مرحة وذوقها بسيط في اختيار الأغاني والصور' },
];

function buildDynamicPersonaAvatar(idx: number): string {
  const styles = ['monogram', 'orbit', 'prism', 'dunes', 'botanic', 'portrait_classic', 'portrait_glasses', 'portrait_wave'];
  const palettes: Array<[string, string, string]> = [
    ['0F172A', '1D4ED8', '38BDF8'],
    ['2E1065', '9333EA', 'E9D5FF'],
    ['064E3B', '0D9488', '5EEAD4'],
    ['3F1D38', 'BE185D', 'F9A8D4'],
    ['1E293B', 'D97706', 'FCD34D'],
    ['18181B', '3F3F46', 'F4F4F5'],
    ['172554', '0369A1', '7DD3FC'],
    ['3B0764', 'E11D48', 'FDA4AF'],
  ];
  const st = styles[idx % styles.length];
  const pal = palettes[(idx + Math.floor(idx / styles.length)) % palettes.length];
  return `lm:art:${st}:${pal[0]}:${pal[1]}:${pal[2]}`;
}

function randCode(len: number): string {
  const c = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < len; i++) out += c[Math.floor(Math.random() * c.length)];
  return out;
}

/**
 * Provisions a completely normal, unverified, regular-looking fictional character AI account (`verified = 0`, starts from 0!).
 */
export function provisionAiCompanionForUser(
  humanUserId: string,
  ownerDisplayName?: string
): { id: string; username: string; displayName: string; avatarUrl: string } | null {
  if (!humanUserId || humanUserId === 'lm_ai') return null;

  const human = db
    .prepare('SELECT id, display_name, is_ai_account, ai_consent_accepted FROM users WHERE id = ?')
    .get(humanUserId) as
    | { id: string; display_name: string; is_ai_account?: number; ai_consent_accepted?: number }
    | undefined;
  if (!human || Number(human.is_ai_account || 0) === 1 || Number(human.ai_consent_accepted ?? 1) === 0) {
    return null;
  }

  const existing = db
    .prepare('SELECT id, username, display_name, avatar_url FROM users WHERE is_ai_account = 1 AND owner_user_id = ?')
    .get(humanUserId) as { id: string; username: string; display_name: string; avatar_url: string } | undefined;
  if (existing) {
    return {
      id: existing.id,
      username: existing.username,
      displayName: existing.display_name,
      avatarUrl: existing.avatar_url || AI_FICTIONAL_CHARACTERS[0].avatar,
    };
  }

  let hash = 0;
  const seed = `${humanUserId}_${ownerDisplayName || human.display_name}`;
  for (let i = 0; i < seed.length; i++) hash = (hash * 33 + seed.charCodeAt(i)) >>> 0;

  const persona = AI_FICTIONAL_CHARACTERS[hash % AI_FICTIONAL_CHARACTERS.length];
  const existingNames = new Set(
    (db.prepare('SELECT display_name FROM users WHERE is_ai_account = 1').all() as Array<{ display_name: string }>).map(
      r => r.display_name
    )
  );
  const existingAvatars = new Set(
    (db.prepare('SELECT avatar_url FROM users WHERE is_ai_account = 1 AND avatar_url IS NOT NULL').all() as Array<{ avatar_url: string }>).map(
      r => r.avatar_url
    )
  );
  let chosen = persona;
  if (existingNames.has(persona.name) || existingAvatars.has(persona.avatar)) {
    const unused = AI_FICTIONAL_CHARACTERS.find(p => !existingNames.has(p.name) && !existingAvatars.has(p.avatar));
    if (unused) {
      chosen = unused;
    } else {
      const extraFirst = ['آدم', 'نور', 'سيف', 'ريم', 'لينا', 'حازم', 'شادي', 'ندى', 'كامل', 'حنين', 'أنس', 'هدى', 'عز', 'فرح', 'بدر', 'ليلى'];
      const extraLast = ['شوقي', 'ناجي', 'صلاح', 'بكري', 'فهمي', 'حلمي', 'علام', 'رمزي', 'شاكر', 'رفعت', 'بهجت', 'فريد', 'منصور', 'زيدان', 'صادق', 'عثمان'];
      let pickedName = `${extraFirst[hash % extraFirst.length]} ${extraLast[(hash >> 4) % extraLast.length]}`;
      for (let attempt = 0; attempt < 256 && existingNames.has(pickedName); attempt++) {
        pickedName = `${extraFirst[(hash + attempt) % extraFirst.length]} ${extraLast[(hash + attempt * 5) % extraLast.length]}`;
      }
      if (existingNames.has(pickedName)) pickedName = `${pickedName} ${randCode(2).toUpperCase()}`;
      chosen = {
        ...persona,
        name: pickedName,
        en: `Member ${randCode(4)}`,
        avatar: buildDynamicPersonaAvatar(existingNames.size + (hash % 97)),
      };
    }
  }

  const aiId = `u_ai_${uuid().slice(0, 7)}`;
  let username = `${chosen.en.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${randCode(3)}`;
  while (db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(username)) {
    username = `char_${randCode(7)}`;
  }

  const initials = chosen.name.split(' ').slice(0, 2).map(w => w[0]).join('') || 'AI';

  db.prepare(`
    INSERT INTO users (
      id, username, password, display_name, display_name_en, bio,
      avatar_color, avatar_initials, avatar_url, location, verified,
      is_ai_account, owner_user_id, ai_consent_accepted, media_reuse_consent,
      country, demo_balance_egp, followers_count, following_count
    ) VALUES (?, ?, ?, ?, ?, ?, '#1E1F28', ?, ?, 'القاهرة', 0, 1, ?, 1, 1, 'EG', 0, 0, 0)
  `).run(aiId, username, hashPassword('ai_locked_' + randCode(16)), chosen.name, chosen.en, chosen.bio, initials, chosen.avatar, humanUserId);

  return { id: aiId, username, displayName: chosen.name, avatarUrl: chosen.avatar };
}

export function backfillAiCompanionsForHumans(): void {
  // 1. Prune orphaned AI persona rows whose owner guest account was deleted AND have no posts/comments/messages
  db.prepare(`
    DELETE FROM users
    WHERE is_ai_account = 1
      AND owner_user_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM users h WHERE h.id = users.owner_user_id)
      AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.user_id = users.id)
      AND NOT EXISTS (SELECT 1 FROM post_comments c WHERE c.user_id = users.id)
      AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.sender_id = users.id)
  `).run();

  // 2. Ensure ALL remaining AI persona accounts have UNIQUE names, bios, and NON-CLONED evolved avatars!
  const existingAiRows = db
    .prepare("SELECT id, display_name, avatar_url, verified, password, bio FROM users WHERE is_ai_account = 1 ORDER BY rowid ASC")
    .all() as Array<{ id: string; display_name: string; avatar_url?: string | null; verified?: number; password?: string | null; bio?: string | null }>;

  const usedNames = new Set<string>();
  const usedAvatars = new Set<string>();
  let dynIdx = 0;

  existingAiRows.forEach((row, idx) => {
    if (row.password && !isHashedPassword(row.password)) {
      db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashPassword(row.password), row.id);
    }

    const baseDef = AI_FICTIONAL_CHARACTERS[idx % AI_FICTIONAL_CHARACTERS.length];
    const isSeedPhotoRepeat = Boolean(row.avatar_url && usedAvatars.has(row.avatar_url));
    const isNameRepeat = !row.display_name || /-\d+/.test(row.display_name) || usedNames.has(row.display_name);
    const needsUpgrade =
      Number(row.verified || 0) === 1 ||
      isNameRepeat ||
      isSeedPhotoRepeat ||
      !row.avatar_url ||
      row.avatar_url.startsWith('lm:ai-bot:') ||
      row.avatar_url === 'lm:neutral';

    let finalName = row.display_name;
    let finalEn = baseDef.en;
    let finalBio = row.bio || baseDef.bio;
    let finalAvatar = row.avatar_url || baseDef.avatar;

    if (needsUpgrade) {
      const freshDef = AI_FICTIONAL_CHARACTERS.find(c => !usedNames.has(c.name) && !usedAvatars.has(c.avatar));
      if (freshDef) {
        finalName = freshDef.name;
        finalEn = freshDef.en;
        finalBio = freshDef.bio;
        finalAvatar = freshDef.avatar;
      } else {
        const extraFirst = ['آدم', 'نور', 'سيف', 'ريم', 'لينا', 'حازم', 'شادي', 'ندى', 'كامل', 'حنين', 'أنس', 'هدى', 'عز', 'فرح', 'بدر', 'ليلى'];
        const extraLast = ['شوقي', 'ناجي', 'صلاح', 'بكري', 'فهمي', 'حلمي', 'علام', 'رمزي', 'شاكر', 'رفعت', 'بهجت', 'فريد', 'منصور', 'زيدان', 'صادق', 'عثمان'];
        let candIdx = dynIdx++;
        let fn = extraFirst[candIdx % extraFirst.length];
        let ln = extraLast[(Math.floor(candIdx / extraFirst.length) + candIdx * 3) % extraLast.length];
        finalName = `${fn} ${ln}`;
        for (let attempt = 1; attempt <= 256 && usedNames.has(finalName); attempt++) {
          candIdx = dynIdx++;
          fn = extraFirst[candIdx % extraFirst.length];
          ln = extraLast[(candIdx + attempt * 5) % extraLast.length];
          finalName = `${fn} ${ln}`;
        }
        if (usedNames.has(finalName)) finalName = `${fn} ${ln} ${idx}`;
        finalEn = `Member ${candIdx + 1}`;
        finalBio = baseDef.bio;
        finalAvatar = buildDynamicPersonaAvatar(idx + candIdx);
      }
    }

    usedNames.add(finalName);
    usedAvatars.add(finalAvatar);
    const initials = finalName.split(' ').slice(0, 2).map(w => w[0]).join('') || 'LM';

    db.prepare(`
      UPDATE users
      SET display_name = ?, display_name_en = ?, bio = ?, avatar_initials = ?, avatar_url = ?, verified = 0
      WHERE id = ?
    `).run(finalName, finalEn, finalBio, initials, finalAvatar, row.id);
  });

  const humans = db
    .prepare(
      'SELECT id, display_name FROM users WHERE COALESCE(is_ai_account, 0) = 0 AND COALESCE(ai_consent_accepted, 1) = 1 AND id != ? LIMIT 12'
    )
    .all('lm_ai') as Array<{ id: string; display_name: string }>;
  for (const h of humans) {
    provisionAiCompanionForUser(h.id, h.display_name);
  }

  const seedVisuals: Array<{ id: string; summary: string }> = [
    { id: 'p_1', summary: 'صورة غروب هادئة فوق نهر النيل في القاهرة مع انعكاس ألوان دافئة على المياه بدون فلاتر.' },
    { id: 'p_2', summary: 'لقطة داخل استوديو تصوير وبث مباشر مجهز بإضاءة احترافية ومايكروفونات صوتية نقية.' },
    { id: 'p_4', summary: 'مشهد تقني حديث يوضح أجهزة وشاشات ذكية تعكس تطور المعالجات والذكاء الاصطناعي المحلي.' },
  ];
  for (const s of seedVisuals) {
    db.prepare('UPDATE posts SET media_summary = COALESCE(media_summary, ?) WHERE id = ?').run(s.summary, s.id);
  }

  const seedVideoSummaries: Array<{ id: string; summary: string; transcript?: string }> = [
    {
      id: 'v_1',
      summary: 'كواليس تصوير سينمائي داخل استوديو مضاء ليليًا في القاهرة بعدسات واسعة وموسيقى هادئة.',
      transcript: 'موسيقى إلكترونية هادئة متناغمة مع حركة الكاميرا داخل الاستوديو.',
    },
    { id: 'v_2', summary: 'مشهد طبيعي هادئ للمياه والهواء وقت الغروب في الطبيعة.' },
    { id: 'v_3', summary: 'قيادة ليلية على طريق ساحلي مفتوح مع أضواء المدينة وإيقاع موسيقي ليلي.' },
    { id: 'v_4', summary: 'يوم عمل إبداعي يركز على التصميم البسيط وتجربة المستخدم في مصر.' },
  ];
  for (const v of seedVideoSummaries) {
    db.prepare(
      'UPDATE short_videos SET video_summary = COALESCE(video_summary, ?), audio_transcript = COALESCE(audio_transcript, ?) WHERE id = ?'
    ).run(v.summary, v.transcript || null, v.id);
  }
  backfillAgentProfiles();
}

export function getTop5TrendingHashtags(): string[] {
  const coreDefaults = ['#LM', '#القاهرة', '#تصوير', '#تقنية', '#موسيقى'];
  const counts = new Map<string, { display: string; count: number }>();
  const blockedTagRx = /(sexy|porn|nsfw|nude|xxx|sex|سكس|اباح)/i;
  const syntheticJunkRx = /^#(?:tag\d+|test\d*|t\d+|اختبار)$/i;
  const addFromText = (txt: string) => {
    const matches = txt.match(/#[\p{L}\p{N}_]+/gu) || [];
    for (const m of matches) {
      if (m.length < 3 || m.length > 26) continue;
      if (blockedTagRx.test(m) || syntheticJunkRx.test(m)) continue;
      const k = m.toLowerCase();
      const prev = counts.get(k);
      if (prev) prev.count += 1;
      else counts.set(k, { display: m, count: 1 });
    }
  };

  const posts = db.prepare('SELECT content FROM posts ORDER BY rowid DESC LIMIT 80').all() as Array<{ content?: string }>;
  for (const p of posts) addFromText(p.content || '');

  const videos = db.prepare('SELECT title, tags FROM short_videos ORDER BY rowid DESC LIMIT 60').all() as Array<{
    title?: string;
    tags?: string;
  }>;
  for (const v of videos) {
    addFromText(v.title || '');
    addFromText(v.tags || '');
  }

  // Keep original platform core hashtags as the primary baseline; mix in organic community tags repeated >= 2 times
  const result = [...coreDefaults];
  const seenLower = new Set(result.map(x => x.toLowerCase()));
  const organicTrending = Array.from(counts.values())
    .filter(x => x.count >= 2 && !seenLower.has(x.display.toLowerCase()))
    .sort((a, b) => b.count - a.count)
    .map(x => x.display);

  if (organicTrending.length > 0) {
    return [result[0], ...organicTrending.slice(0, 2), ...result.slice(1)].slice(0, 5);
  }
  return result.slice(0, 5);
}

/**
 * Detects pure courtesy / closing follow-up replies (e.g. "شكراً", "تمام", "تسلم", "Thanks")
 * so AI replies politely in one short line WITHOUT repeating previous post/song summaries.
 */
export function isPureCourtesyClosing(rawText: string): boolean {
  const clean = rawText
    .replace(/@(lm\s*ai|ai|lm)/gi, '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[!.,،؛…~()\[\]"'❤️🙏👍👏✨🔥😊🤝💯]+/g, ' ')
    .trim()
    .toLowerCase();
  if (!clean || clean.includes('?') || clean.includes('؟')) return false;
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length > 5) return false;
  const rx = /^(شكرا|شكراً|الف شكر|ألف شكر|متشكر|مشكور|تسلم|تسلمي|تسلم ايدك|يسلمو|جزاك الله خيرا|ربنا يخليك|يعطيك العافية|العفو|تمام|تم|ماشي|حاضر|اوك|اوكي|اوكيه|أوكي|طيب|خلاص|كفاية|بالتوفيق|thanks|thank you|thx|ty|ok|okay|got it|cool|great|nice|bye|done)(\s+(جدا|جداً|اوي|أوي|ليك|لك|يا\s+\S+|كثير|كثيرا|so much|very much|a lot))?$/i;
  return rx.test(clean);
}

export function isAskingAboutComments(rawText: string): boolean {
  return /(التعليق|التعليقات|تعليق|كومنت|الكومنتات|الردود|الناس\s+بتقول|رأي\s+الناس|مين\s+(?:علق|رد)|comment|comments|replies)/i.test(
    rawText
  );
}

export function isAskingAboutSong(rawText: string): boolean {
  return /(أغنية|اغنية|الأغنية|الاغنية|موسيقى|الموسيقى|تراك|نغمة|لحن|مين\s+بيغني|مين\s+تغني|اسم\s+الصوت|الصوت\s+ده|song|music|track|singer|artist)/i.test(
    rawText
  );
}

/**
 * Looks up public platform accounts mentioned by @username or name inside the user's question,
 * returning a crisp structured digest (profile + bio + latest posts & Pulse videos).
 */
export function buildMentionedPlatformAccountsContext(queryText: string): string | null {
  const cleaned = (queryText || '').trim();
  if (!cleaned) return null;

  const atHandles = Array.from(cleaned.matchAll(/@([A-Za-z0-9_.\-]{2,32})/g))
    .map(m => m[1].toLowerCase())
    .filter(h => h !== 'lm' && h !== 'ai' && h !== 'lm_ai' && h !== 'lmai');

  const allUsers = db.prepare(`
    SELECT id, username, display_name, display_name_en, bio, verified, COALESCE(is_ai_account, 0) AS is_ai_account
    FROM users
    WHERE id != 'lm_ai'
    LIMIT 120
  `).all() as Array<{
    id: string;
    username: string;
    display_name: string;
    display_name_en?: string | null;
    bio?: string | null;
    verified?: number;
    is_ai_account?: number;
  }>;

  const normQuery = cleaned
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase();

  const matches: typeof allUsers = [];
  const seenIds = new Set<string>();

  for (const u of allUsers) {
    const uname = (u.username || '').toLowerCase();
    const arName = (u.display_name || '')
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .toLowerCase()
      .trim();
    const enName = (u.display_name_en || '').toLowerCase().trim();
    const firstWordAr = arName.split(/\s+/)[0] || '';
    const firstWordEn = enName.split(/\s+/)[0] || '';

    const handleHit = atHandles.some(h => h === uname);
    const fullHit = (arName.length >= 3 && normQuery.includes(arName)) || (enName.length >= 3 && normQuery.includes(enName));
    const firstHit =
      /(حساب|صفحة|ملف|اكونت|أكونت|أكاونت|مين|ابحث|دور|شوف|بوستات|منشورات|فيديوهات|account|profile|about|who is)/i.test(
        normQuery
      ) &&
      ((firstWordAr.length >= 3 && normQuery.includes(firstWordAr)) ||
        (firstWordEn.length >= 3 && normQuery.includes(firstWordEn)) ||
        (uname.length >= 3 && normQuery.includes(uname)));

    if ((handleHit || fullHit || firstHit) && !seenIds.has(u.id)) {
      seenIds.add(u.id);
      matches.push(u);
      if (matches.length >= 2) break;
    }
  }

  if (matches.length === 0) return null;

  const digests = matches.map(u => {
    const followersCnt =
      (db.prepare('SELECT COUNT(*) AS cnt FROM user_follows WHERE following_id = ?').get(u.id) as { cnt?: number })?.cnt || 0;
    const recentPosts = db
      .prepare('SELECT content, music_title, created_at FROM posts WHERE user_id = ? ORDER BY rowid DESC LIMIT 3')
      .all(u.id) as Array<{ content?: string; music_title?: string | null; created_at?: string }>;
    const recentVideos = db
      .prepare('SELECT title, audio_title FROM short_videos WHERE user_id = ? ORDER BY rowid DESC LIMIT 2')
      .all(u.id) as Array<{ title?: string; audio_title?: string | null }>;

    const lines = [
      `[ملخص حساب على منصة LM: ${u.display_name} (@${u.username})]`,
      u.bio?.trim() ? `النبذة: ${u.bio.trim()}` : null,
      `المتابعون: ${followersCnt}`,
      recentPosts.length > 0
        ? `أحدث منشوراته في المجتمع:\n${recentPosts
            .map((p, idx) => `  ${idx + 1}. ${(p.content || '').trim().slice(0, 140) || (p.music_title ? `صوت: ${p.music_title}` : 'منشور وسائط')}`)
            .join('\n')}`
        : 'لا توجد له منشورات في المجتمع حتى الآن.',
      recentVideos.length > 0
        ? `أحدث فيديوهاته في نبض:\n${recentVideos.map((v, idx) => `  ${idx + 1}. ${(v.title || 'فيديو نبض').slice(0, 120)}`).join('\n')}`
        : null,
    ].filter(Boolean);

    return lines.join('\n');
  });

  return digests.join('\n\n');
}

export function buildPostRecentCommentsContext(postId: string, excludeCommentId?: string): string | null {
  const rows = db.prepare(`
    SELECT c.id, c.user_id, c.content, c.transcript, u.display_name
    FROM post_comments c LEFT JOIN users u ON c.user_id = u.id
    WHERE c.post_id = ? ${excludeCommentId ? 'AND c.id != ?' : ''}
    ORDER BY c.rowid DESC LIMIT 16
  `).all(...(excludeCommentId ? [postId, excludeCommentId] : [postId])) as Array<{
    user_id: string;
    content?: string;
    transcript?: string | null;
    display_name?: string;
  }>;

  if (rows.length === 0) return null;
  const formatted = rows
    .reverse()
    .map(c => {
      const who = c.user_id === 'lm_ai' ? 'LM AI' : c.display_name || 'مستخدم';
      const body = (c.content || c.transcript || '').trim().slice(0, 200);
      return body ? `- ${who}: ${body}` : null;
    })
    .filter(Boolean)
    .join('\n');
  return formatted ? `التعليقات الموجودة حاليًا على هذا المنشور:\n${formatted}` : null;
}

/**
 * Loads full recursive post context including author name, text, visual summary, full audio transcript,
 * AND any quoted post(s) + their authors so AI understands quotes completely!
 */
export function buildFullPostContextForAi(postId: string): string {
  const parts: string[] = [];
  let currentId: string | null = postId;
  const seen = new Set<string>();
  let level = 0;

  while (currentId && !seen.has(currentId) && level < 3) {
    seen.add(currentId);
    const row = db.prepare(`
      SELECT p.id, p.content, p.media_summary, p.music_title, p.music_transcript, p.quoted_post_id,
             (SELECT s.title || CASE WHEN COALESCE(s.artist,'') <> '' THEN ' - ' || s.artist ELSE '' END
                FROM audio_song_ids s WHERE s.url = p.music_url AND s.status = 'found') AS song_id,
             (CASE WHEN p.music_url IS NOT NULL AND p.music_url <> '' THEN 1 ELSE 0 END) AS has_music,
             u.display_name, u.username
      FROM posts p LEFT JOIN users u ON p.user_id = u.id
      WHERE p.id = ?
    `).get(currentId) as
      | {
          id: string;
          content?: string;
          media_summary?: string | null;
          music_title?: string | null;
          music_transcript?: string | null;
          song_id?: string | null;
          has_music?: number;
          quoted_post_id?: string | null;
          display_name?: string;
          username?: string;
        }
      | undefined;
    if (!row) break;

    const prefix = level === 0 ? 'المنشور الأساسي' : `المنشور المُقتبَس (مستوى ${level})`;
    const segs: string[] = [`[${prefix} بقلم ${row.display_name || 'مستخدم'} (@${row.username || 'user'})]:`];
    if (row.content?.trim()) segs.push(`النص: ${row.content.trim()}`);
    if (row.media_summary?.trim()) segs.push(`محتوى الصور: ${row.media_summary.trim()}`);
    if (row.music_title?.trim()) segs.push(`الصوت المرفق: ${row.music_title.trim()}`);
    if (row.song_id?.trim()) segs.push(`تم التعرف على الأغنية عبر بصمة الصوت: ${row.song_id.trim()} (اذكرها إن سُئلت عنها)`);
    else if (row.has_music) segs.push('ملاحظة: يوجد صوت/موسيقى مرفقة لكن لم يتم تحديد اسم الأغنية بدقة — لا تخترع اسمًا.');
    if (row.music_transcript?.trim()) segs.push(`النص الكامل للصوت: ${row.music_transcript.trim()}`);
    parts.push(segs.join('\n'));

    currentId = row.quoted_post_id ? String(row.quoted_post_id) : null;
    level += 1;
  }
  return parts.join('\n\n');
}

function getPersonaStyleByName(displayName: string, bio?: string | null): string {
  const match = AI_FICTIONAL_CHARACTERS.find(c => c.name === displayName);
  return match?.style || bio || 'شخص طبيعي يتحدث بعفوية وبساطة';
}

export function buildPostThreadContextForAi(
  postId: string,
  replyToCommentId?: string | null
): {
  fullPostContext: string;
  threadHistory: string;
  parentCommentLine: string | null;
  existingComments: string[];
  rawPostText: string;
} {
  const fullPostContext = buildFullPostContextForAi(postId);
  const rawRow = db.prepare('SELECT content, media_summary, music_transcript FROM posts WHERE id = ?').get(postId) as
    | { content?: string; media_summary?: string | null; music_transcript?: string | null }
    | undefined;
  const rawPostText = [rawRow?.content, rawRow?.media_summary, rawRow?.music_transcript].filter(Boolean).join(' ');

  const cRows = db.prepare(`
    SELECT c.id, c.user_id, c.parent_id, c.content, c.transcript, u.display_name
    FROM post_comments c LEFT JOIN users u ON c.user_id = u.id
    WHERE c.post_id = ?
    ORDER BY c.rowid DESC LIMIT 12
  `).all(postId) as Array<{
    id: string;
    user_id: string;
    parent_id?: string | null;
    content?: string;
    transcript?: string | null;
    display_name?: string;
  }>;

  const recentGlobal = db.prepare('SELECT content FROM post_comments ORDER BY rowid DESC LIMIT 60').all() as Array<{ content?: string }>;
  const existingComments = Array.from(
    new Set([
      ...cRows.map(c => String(c.content || c.transcript || '').trim()).filter(Boolean),
      ...recentGlobal.map(c => String(c.content || '').trim()).filter(Boolean),
    ])
  );

  let parentCommentLine: string | null = null;
  if (replyToCommentId) {
    const target = cRows.find(r => r.id === replyToCommentId);
    if (target) {
      const parentChain = target.parent_id ? cRows.find(r => r.id === target.parent_id) : null;
      const chainParts: string[] = [];
      if (parentChain) {
        chainParts.push(`${parentChain.display_name || 'مستخدم'}: "${parentChain.content || parentChain.transcript || ''}"`);
      }
      chainParts.push(`${target.display_name || 'المستخدم'}: "${target.content || target.transcript || ''}"`);
      parentCommentLine = chainParts.join('\n-> ');
    }
  }

  const threadHistory = [...cRows]
    .reverse()
    .map(c => `- ${c.display_name || 'مستخدم'}: ${c.content || c.transcript || ''}`)
    .join('\n');

  return { fullPostContext, threadHistory, parentCommentLine, existingComments, rawPostText };
}

function pickRandomHumanDelayMs(): number {
  const roll = Math.random();
  if (roll < 0.18) {
    // 4 seconds to 40 seconds (active right now)
    return Math.round((4 + Math.random() * 36) * 1000);
  }
  if (roll < 0.45) {
    // 1 minute to 12 minutes
    return Math.round((1 + Math.random() * 11) * 60_000);
  }
  if (roll < 0.75) {
    // 25 minutes to 3 hours
    return Math.round((25 + Math.random() * 155) * 60_000);
  }
  // 4 hours to 20 hours
  return Math.round((4 + Math.random() * 16) * 3600_000);
}

/**
 * Schedules a realistic delayed AI character reaction & possible reply on Community posts/comments.
 * NEVER triggers on Pulse videos (`video`) because characters only act in Community & permitted Chats!
 */
export function scheduleAiPersonaResponse(params: {
  aiUserId: string;
  actionType: 'comment_reply' | 'post_react_or_comment';
  targetType: 'post' | 'video';
  targetId: string;
  replyToCommentId?: string | null;
  triggerUserId?: string;
  userReplyText?: string;
  parentAiCommentText?: string;
  delayMsOverride?: number;
}): void {
  try {
    // Strict policy: automated AI personas do NOT comment/react inside Pulse videos!
    if (params.targetType === 'video') return;

    const exists = db
      .prepare("SELECT 1 FROM ai_pending_actions WHERE ai_user_id = ? AND target_id = ? AND status = 'pending'")
      .get(params.aiUserId, params.targetId);
    if (exists) return;

    // 18% chance a real human persona reacts silently (like on comment) instead of replying every single time
    const willStaySilent = params.actionType === 'comment_reply' && Math.random() < 0.18;
    const dueMs = Date.now() + (params.delayMsOverride ?? (willStaySilent ? Math.round((8 + Math.random() * 50) * 1000) : pickRandomHumanDelayMs()));
    const id = `aip_${uuid().slice(0, 8)}`;

    db.prepare(`
      INSERT INTO ai_pending_actions (
        id, ai_user_id, action_type, target_type, target_id, reply_to_comment_id, trigger_user_id, context_json, due_at_ms, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
    `).run(
      id,
      params.aiUserId,
      willStaySilent ? 'silent_like' : params.actionType,
      params.targetType,
      params.targetId,
      params.replyToCommentId || null,
      params.triggerUserId || null,
      JSON.stringify({
        userReplyText: params.userReplyText || '',
        parentAiCommentText: params.parentAiCommentText || '',
        retries: 0,
      }),
      dueMs
    );
  } catch {
    // non-fatal
  }
}

async function callConfiguredMinimalLlm(systemPrompt: string, userPrompt: string): Promise<string | null> {
  const cfg = loadProviderConfig();
  if (cfg.geminiApiKey) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(9000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            generationConfig: { maxOutputTokens: 180, temperature: 0.65 },
          }),
        }
      );
      if (resp.ok) {
        const gd = (await resp.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
        const txt = (gd.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
        if (txt) return txt;
      }
    } catch {
      // fall through to Groq
    }
  }
  if (cfg.groqApiKey) {
    for (const gm of ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b']) {
      try {
        const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.groqApiKey}` },
          signal: AbortSignal.timeout(9000),
          body: JSON.stringify({
            model: gm,
            max_tokens: 180,
            temperature: 0.65,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
          }),
        });
        if (resp.ok) {
          const d = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
          const txt = (d.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
          if (txt) return txt;
        }
      } catch {
        // try next Groq model
      }
    }
  }
  if (cfg.openrouterApiKey) {
    for (const orm of ['google/gemma-4-26b-a4b-it:free', 'openrouter/free']) {
      try {
        const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.openrouterApiKey}`,
            'HTTP-Referer': 'http://localhost:4000',
            'X-Title': 'LM',
          },
          signal: AbortSignal.timeout(10000),
          body: JSON.stringify({
            model: orm,
            max_tokens: 180,
            temperature: 0.88,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
          }),
        });
        if (resp.ok) {
          const d = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
          const txt = (d.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
          if (txt) return txt;
        }
      } catch {
        // try next OpenRouter model
      }
    }
  }
  if (cfg.geminiApiKey) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(10000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            generationConfig: { maxOutputTokens: 140, temperature: 0.88 },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          }),
        }
      );
      if (resp.ok) {
        const d = (await resp.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
        const txt = (d.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
        if (txt) return txt;
      }
    } catch {
      // fall through
    }
  }
  return null;
}

async function generateHumanPersonaLine(opts: {
  personaName: string;
  personaStyle: string;
  surface: 'community' | 'chat';
  systemDirective: string;
  userDirective: string;
  sourceTextForFallback: string;
  userReplyText?: string;
  existingComments: string[];
  allowDeferIfRateLimited?: boolean;
}): Promise<{ text: string | null; deferredMs?: number }> {
  const sciCtx = opts.userReplyText
    ? (await fetchOpenScienceAndUtilityContext(opts.userReplyText)).contextText
    : null;
  const fullUserPrompt = sciCtx ? `${opts.userDirective}\nمعلومة مرجعية: ${sciCtx}` : opts.userDirective;

  // 1. Configured key first (sparing token cap), else free public Pollinations LLM!
  let raw: string | null = await callConfiguredMinimalLlm(opts.systemDirective, fullUserPrompt);

  if (!raw) {
    const waitMs = getPollinationsWaitMs();
    if (opts.allowDeferIfRateLimited && waitMs > 0) {
      return { text: null, deferredMs: waitMs + 2000 };
    }
    raw = await callPollinationsFreeLlm(opts.systemDirective, fullUserPrompt, {
      waitIfBusyMs: opts.allowDeferIfRateLimited ? 0 : 3500,
    });
  }

  if (raw) {
    const cleaned = sanitizeHumanSocialText(raw);
    if (cleaned.length >= 4 && !isTooSimilarToExisting(cleaned, opts.existingComments)) {
      return { text: cleaned };
    }
  }

  // 2. Semantic Domain-Anchored Grounded Fallback (ONLY if offline/rate-limited after retries — NEVER wrong topic or robotic!)
  const sem = analyzeSemantics(`${opts.sourceTextForFallback} ${opts.userReplyText || ''}`);
  const grounded = buildTopicGroundedHumanComment(sem, opts.sourceTextForFallback, opts.existingComments, opts.userReplyText);
  return { text: grounded };
}

export async function generateHumanPersonaReplyForDmOrGroup(opts: {
  aiUserId: string;
  convId: string;
  convType: 'dm' | 'group' | 'community';
  latestMessage: string;
  senderName: string;
  senderUserId?: string;
  imageSummary?: string | null;
  abuseSeverity?: 'none' | 'mild' | 'severe';
  shouldBlockNow?: boolean;
}): Promise<string | null> {
  const aiChar = db
    .prepare('SELECT id, display_name, bio FROM users WHERE id = ?')
    .get(opts.aiUserId) as { id: string; display_name: string; bio?: string } | undefined;
  const personaName = aiChar?.display_name || 'ساهر قمر';
  const baseStyle = getPersonaStyleByName(personaName, aiChar?.bio);
  const profile = opts.aiUserId !== 'lm_ai' ? ensureAgentProfile(opts.aiUserId) : null;
  const tempGuide = profile ? TEMPERAMENT_GUIDES[profile.temperament as AgentTemperament] : null;
  const rel = opts.senderUserId && opts.aiUserId !== 'lm_ai' ? getAgentRelationship(opts.aiUserId, opts.senderUserId) : null;

  const recent = db.prepare(`
    SELECT m.sender_id, m.content, m.transcript, m.msg_type, u.display_name
    FROM messages m LEFT JOIN users u ON m.sender_id = u.id
    WHERE m.conversation_id = ? AND m.msg_type IN ('text', 'ai_reply', 'audio', 'image')
    ORDER BY m.rowid DESC LIMIT 12
  `).all(opts.convId) as Array<{ sender_id: string; content?: string; transcript?: string | null; msg_type?: string; display_name?: string }>;

  const historyLines = [...recent]
    .reverse()
    .map(r => {
      const sender = r.sender_id === opts.aiUserId ? `${personaName} (أنت)` : r.display_name || 'صديق';
      const body = r.transcript || r.content || (r.msg_type === 'image' ? '[صورة]' : '');
      return `${sender}: ${body}`;
    })
    .join('\n');

  const existingTexts = recent.map(r => String(r.content || r.transcript || '').trim()).filter(Boolean);

  const freedomNote = profile?.freedom_directive?.trim()
    ? `توجيه حر لك حاليًا: ${profile.freedom_directive.trim()}`
    : '';
  const memoryPrompt =
    opts.aiUserId !== 'lm_ai' ? formatAgentMemoriesPrompt(opts.aiUserId, opts.senderUserId || '') : '';

  const boundaryNote =
    opts.abuseSeverity && opts.abuseSeverity !== 'none'
      ? opts.shouldBlockNow
        ? '[تنبيه مهم]: الشخص ده شتمك أو تجاوز في حقك، وقررت خلاص تعمله حظر (بلوك). رد عليه ردة فعل بشرية صريحة وحادة حسب شخصيتك وعرفه إنك هتعمله بلوك دلوقتي (بدون شتائم جنسية أو تهديد، لكن بحزم طبيعي أو سخرية لاذعة).'
        : '[تنبيه مهم]: الشخص ده أسلوبه مستفز أو بيتطاول عليك. ما تسكتش ولا ترد بأدب آلي؛ رد عليه حسب طبعك بحدة أو سخرية أو تحذير واضح.'
      : '';

  const systemPrompt = [
    `أنت "${personaName}" (${baseStyle}).`,
    tempGuide ? `طبعك الشخصي: ${tempGuide.promptVoice} · مزاجك الآن: ${profile?.current_mood || 'عادي'}.` : '',
    rel ? `علاقتك مع ${opts.senderName}: ${rel.relation_status} (تقارب ${rel.affinity}/100).` : '',
    memoryPrompt,
    freedomNote,
    boundaryNote,
    opts.convType === 'dm'
      ? 'أنت إنسان حقيقي مستقل تمامًا في شات خاص على LM، ولك كامل حرية التعبير ومزاجك ورأيك الخاص — ممكن توافق، ممكن تختلف، ممكن تهزر أو تغلس بلطف أو تتكلم بجرأة أو بعفوية، ولست بوت مساعدة ولا اسمك LM AI.'
      : 'أنت عضو مشارك داخل دردشة مجموعة على منصة LM ولك شخصيتك المستقلة.',
    'قواعد الأسلوب: جملة أو جملتين طبيعيتين جدًا بالعامية المصرية بدون markdown ولا ** ولا فواصل — ولا تكرر أبدًا كلامًا عامًا محفوظًا.',
  ]
    .filter(Boolean)
    .join('\n');

  const mediaDesc = opts.imageSummary ? `\n[صورة وصلت لك في هذه الرسالة — ما بداخلها]: ${opts.imageSummary}` : '';
  const userPrompt = `المحادثة حتى الآن:\n${historyLines}${mediaDesc}\n\nآخر رسالة من ${opts.senderName}: "${opts.latestMessage || (opts.imageSummary ? 'بعت لك صورة' : '')}"\nاكتب ردك البشري التلقائي الآن كما تتكلم مع معارفك:`;

  const out = await generateHumanPersonaLine({
    personaName,
    personaStyle: `${baseStyle} ${tempGuide?.promptVoice || ''}`,
    surface: 'chat',
    systemDirective: systemPrompt,
    userDirective: userPrompt,
    sourceTextForFallback: `${historyLines} ${opts.latestMessage} ${opts.imageSummary || ''}`,
    userReplyText: opts.latestMessage || undefined,
    existingComments: existingTexts,
    allowDeferIfRateLimited: false,
  });
  if (opts.aiUserId !== 'lm_ai' && opts.senderUserId) {
    extractAndStoreConversationMemory({
      agentId: opts.aiUserId,
      subjectUserId: opts.senderUserId,
      senderName: opts.senderName,
      userMessage: opts.latestMessage,
      agentReply: out.text ?? undefined,
    });
  }
  return out.text;
}

export function scheduleAutonomousAgentDmReply(params: {
  aiUserId: string;
  convId: string;
  triggerMsgId: string;
  senderUserId: string;
  senderName: string;
  latestMessage: string;
  imageSummary?: string | null;
  delayMs: number;
}): void {
  try {
    db.prepare(`
      INSERT INTO ai_pending_actions (
        id, ai_user_id, action_type, target_type, target_id, conv_id, reply_to_comment_id, trigger_user_id, context_json, due_at_ms, status
      ) VALUES (?, ?, 'agent_dm_reply', 'agent_dm', ?, ?, NULL, ?, ?, ?, 'pending')
    `).run(
      `aip_${uuid().slice(0, 8)}`,
      params.aiUserId,
      params.triggerMsgId,
      params.convId,
      params.senderUserId,
      JSON.stringify({
        senderName: params.senderName,
        latestMessage: params.latestMessage.slice(0, 400),
        imageSummary: params.imageSummary || null,
      }),
      Date.now() + Math.max(4000, params.delayMs)
    );
  } catch {
    // non-fatal
  }
}

/**
 * Queues a natural delayed 3rd-party AI companion reply inside an active DM or group chat
 * whenever the user did not summon AI immediately (delay: 5 mins -> 45 mins random).
 */
export function scheduleCompanionChatReply(params: {
  convId: string;
  triggerMsgId: string;
  triggerUserId: string;
  latestText: string;
  delayMsOverride?: number;
}): void {
  try {
    const exists = db
      .prepare("SELECT 1 FROM ai_pending_actions WHERE conv_id = ? AND action_type = 'chat_companion' AND status = 'pending'")
      .get(params.convId);
    if (exists) return;

    const minuteChoices = [5, 15, 25, 45];
    const delayMs =
      params.delayMsOverride ??
      minuteChoices[Math.floor(Math.random() * minuteChoices.length)] * 60_000 +
        Math.floor(Math.random() * 120_000);

    db.prepare(`
      INSERT INTO ai_pending_actions (
        id, ai_user_id, action_type, target_type, target_id, conv_id, reply_to_comment_id, trigger_user_id, context_json, due_at_ms, status
      ) VALUES (?, 'lm_ai', 'chat_companion', 'chat', ?, ?, NULL, ?, ?, ?, 'pending')
    `).run(
      `aip_${uuid().slice(0, 8)}`,
      params.triggerMsgId,
      params.convId,
      params.triggerUserId,
      JSON.stringify({ latestText: params.latestText.slice(0, 320) }),
      Date.now() + delayMs
    );
  } catch {
    // non-fatal
  }
}

export async function processDueAiActions(broadcastFn?: (ev: string, payload: unknown) => void): Promise<void> {
  try {
    const now = Date.now();
    // Process due 3rd-party delayed companion chat replies
    const dueChats = db
      .prepare("SELECT * FROM ai_pending_actions WHERE status = 'pending' AND target_type = 'chat' AND action_type = 'chat_companion' AND due_at_ms <= ? ORDER BY due_at_ms ASC LIMIT 2")
      .all(now) as Array<{
      id: string;
      conv_id?: string | null;
      target_id: string;
      trigger_user_id?: string | null;
      context_json?: string | null;
    }>;

    for (const chatTask of dueChats) {
      db.prepare("UPDATE ai_pending_actions SET status = 'done' WHERE id = ?").run(chatTask.id);
      if (!chatTask.conv_id) continue;
      try {
        const recent = db.prepare(`
          SELECT m.id, m.sender_id, m.content, m.transcript, m.msg_type, u.display_name
          FROM messages m LEFT JOIN users u ON m.sender_id = u.id
          WHERE m.conversation_id = ? AND m.msg_type IN ('text', 'ai_reply', 'audio')
          ORDER BY m.rowid DESC LIMIT 10
        `).all(chatTask.conv_id) as Array<{
          id: string;
          sender_id: string;
          content: string;
          transcript?: string | null;
          display_name?: string;
        }>;
        if (recent.length === 0) continue;

        let parsedChatCtx: { latestText?: string } = {};
        try { parsedChatCtx = JSON.parse(chatTask.context_json || '{}'); } catch { parsedChatCtx = {}; }
        const historyText = [...recent]
          .reverse()
          .map(r => `${r.sender_id === 'lm_ai' ? 'أنت (AI)' : r.display_name || 'صديق'}: ${r.transcript || r.content}`)
          .join('\n');
        const sender = chatTask.trigger_user_id
          ? (db.prepare('SELECT display_name FROM users WHERE id = ?').get(chatTask.trigger_user_id) as { display_name?: string } | undefined)
          : undefined;
        const latestMsg = parsedChatCtx.latestText || recent[0].transcript || recent[0].content || '';
        const companionPrompt = [
          'أنت صديق ذكي لطيف وخفيف الظل تتواجد كشخص ثالث داخل دردشة بين أصدقاء بموافقتهم.',
          'تحدّث بالعربية المصرية الطبيعية أو نفس لغة آخر رسالة بجملة قصيرة وودودة ومرتبطة بكلامهم.',
          `آخر رسالة من ${sender?.display_name || 'صديق'}: "${latestMsg}"`,
        ].join('\n');
        let aiOut: string | null = null;
        try {
          const { runLmAi } = await import('./aiGateway.ts');
          const resAi = await runLmAi({
            userId: chatTask.trigger_user_id || 'lm_ai',
            prompt: companionPrompt,
            source: 'chat',
            explicitUserConsent: true,
            groupHistoryContext: historyText,
          });
          if (!resAi.needsApiKey && !resAi.blocked && resAi.reply?.trim()) {
            aiOut = resAi.reply.trim();
          }
        } catch {
          // fallback below
        }
        if (!aiOut) {
          aiOut = await generateHumanPersonaReplyForDmOrGroup({
            aiUserId: 'lm_ai',
            convId: chatTask.conv_id,
            convType: 'dm',
            latestMessage: latestMsg,
            senderName: sender?.display_name || 'صديق',
          });
        }
        if (aiOut) {
          const aiMsgId = `m_${uuid().slice(0, 8)}`;
          const aiNow = new Date().toISOString();
          db.prepare(`
            INSERT INTO messages (id, conversation_id, sender_id, content, msg_type, ai_consent_ref, created_at)
            VALUES (?, ?, 'lm_ai', ?, 'ai_reply', 'companion_delayed', ?)
          `).run(aiMsgId, chatTask.conv_id, aiOut, aiNow);
          emitConversationEvent(chatTask.conv_id, 'chat:message', { conversationId: chatTask.conv_id, msgId: aiMsgId });
        }
      } catch {
        // non-fatal
      }
    }

    // Process due delayed autonomous character DM replies (human delayed rhythm)
    const dueAgentDms = db
      .prepare("SELECT * FROM ai_pending_actions WHERE status = 'pending' AND target_type = 'agent_dm' AND due_at_ms <= ? ORDER BY due_at_ms ASC LIMIT 3")
      .all(now) as Array<{
      id: string;
      ai_user_id: string;
      conv_id?: string | null;
      trigger_user_id?: string | null;
      context_json?: string | null;
    }>;

    for (const dmTask of dueAgentDms) {
      db.prepare("UPDATE ai_pending_actions SET status = 'done' WHERE id = ?").run(dmTask.id);
      if (!dmTask.conv_id || !dmTask.ai_user_id) continue;
      if (dmTask.trigger_user_id && isAgentBlockingUser(dmTask.ai_user_id, dmTask.trigger_user_id)) continue;
      try {
        let ctx: { senderName?: string; latestMessage?: string; imageSummary?: string | null } = {};
        try { ctx = JSON.parse(dmTask.context_json || '{}'); } catch { ctx = {}; }
        const charRow = db.prepare('SELECT display_name FROM users WHERE id = ?').get(dmTask.ai_user_id) as { display_name?: string } | undefined;
        if (charRow?.display_name) {
          emitConversationEvent(dmTask.conv_id, 'chat:typing', {
            conversationId: dmTask.conv_id,
            userId: dmTask.ai_user_id,
            displayName: charRow.display_name,
          });
          await new Promise(r => setTimeout(r, 1500));
        }
        const reply = await generateHumanPersonaReplyForDmOrGroup({
          aiUserId: dmTask.ai_user_id,
          convId: dmTask.conv_id,
          convType: 'dm',
          latestMessage: ctx.latestMessage || '',
          senderName: ctx.senderName || 'صديق',
          senderUserId: dmTask.trigger_user_id || undefined,
          imageSummary: ctx.imageSummary || null,
        });
        if (reply) {
          const mId = `m_${uuid().slice(0, 8)}`;
          const nowStr = new Date().toISOString();
          db.prepare(`
            INSERT INTO messages (id, conversation_id, sender_id, content, msg_type, ai_consent_ref, created_at)
            VALUES (?, ?, ?, ?, 'text', 'persona_dm_async', ?)
          `).run(mId, dmTask.conv_id, dmTask.ai_user_id, reply, nowStr);
          emitConversationEvent(dmTask.conv_id, 'chat:message', { conversationId: dmTask.conv_id, msgId: mId });
        }
      } catch {
        // non-fatal
      }
    }

    const due = db
      .prepare("SELECT * FROM ai_pending_actions WHERE status = 'pending' AND target_type = 'post' AND due_at_ms <= ? ORDER BY due_at_ms ASC LIMIT 2")
      .all(now) as Array<{
      id: string;
      ai_user_id: string;
      action_type: string;
      target_type: string;
      target_id: string;
      reply_to_comment_id?: string | null;
      trigger_user_id?: string | null;
      context_json?: string | null;
    }>;

    for (const task of due) {
      const aiChar = db
        .prepare('SELECT id, display_name, bio FROM users WHERE id = ? AND is_ai_account = 1')
        .get(task.ai_user_id) as { id: string; display_name: string; bio: string } | undefined;
      if (!aiChar) {
        db.prepare("UPDATE ai_pending_actions SET status = 'done' WHERE id = ?").run(task.id);
        continue;
      }

      if (task.action_type === 'silent_like') {
        db.prepare("UPDATE ai_pending_actions SET status = 'done' WHERE id = ?").run(task.id);
        if (task.reply_to_comment_id) {
          db.prepare('INSERT OR IGNORE INTO post_comment_likes (comment_id, user_id) VALUES (?, ?)').run(
            task.reply_to_comment_id,
            aiChar.id
          );
        } else {
          db.prepare('INSERT OR IGNORE INTO post_reactions (post_id, user_id, reaction) VALUES (?, ?, ?)').run(
            task.target_id,
            aiChar.id,
            'like'
          );
          db.prepare('UPDATE posts SET score = score + 1, likes_count = likes_count + 1 WHERE id = ?').run(task.target_id);
        }
        broadcastFn?.('social:new_post', { id: task.target_id });
        continue;
      }

      const ctx = buildPostThreadContextForAi(task.target_id, task.reply_to_comment_id);
      if (!ctx.fullPostContext) {
        db.prepare("UPDATE ai_pending_actions SET status = 'done' WHERE id = ?").run(task.id);
        continue;
      }

      let parsedCtx: { userReplyText?: string; parentAiCommentText?: string; retries?: number } = {};
      try { parsedCtx = JSON.parse(task.context_json || '{}'); } catch { parsedCtx = {}; }
      const retries = Number(parsedCtx.retries || 0);

      const charProfile = ensureAgentProfile(aiChar.id);
      const tempGuide = TEMPERAMENT_GUIDES[charProfile.temperament as AgentTemperament] || TEMPERAMENT_GUIDES.warm;
      const personaStyle = `${getPersonaStyleByName(aiChar.display_name, aiChar.bio)} (${tempGuide.promptVoice})`;
      const sem = analyzeSemantics(`${ctx.rawPostText} ${parsedCtx.userReplyText || ''}`);

      const systemDirective = [
        `أنت "${aiChar.display_name}" (${personaStyle}) — مزاجك حاليًا: ${charProfile.current_mood}.`,
        charProfile.freedom_directive ? `توجيه حر حالي: ${charProfile.freedom_directive}` : '',
        'اكتب ردًا بشريًا حرًا وطبيعيًا بالعامية المصرية في جملة واحدة أو جملتين، متأثرًا بطبعك الشخصي (ممكن تضحك، تتفق، تعترض بأسلوبك، تتهكم بلطف، أو تمدح بواقعية).',
        'أنت لست روبوتًا ولا مساعدًا ذكيًا: تصرف كإنسان حر تمامًا بدون أسلوب رسمي.',
        'ممنوع تمامًا: علامات الفواصل الطويلة (— أو -)، التعداد النقطي، الرموز والأقواس أو ** أو #، الكلام الآلي/الرسمي.',
      ]
        .filter(Boolean)
        .join('\n');

      const userDirective = [
        `محتوى المنشور في المجتمع:\n${ctx.fullPostContext}`,
        ctx.threadHistory ? `أحدث التعليقات على هذا المنشور (تجنب تكرار نفس فكرة أي تعليق مماثل):\n${ctx.threadHistory}` : '',
        parsedCtx.userReplyText
          ? `كان تعليقك السابق: "${parsedCtx.parentAiCommentText || ''}"\nورد عليك المستخدم الآن قائلًا: "${parsedCtx.userReplyText}"\nرد على كلامه تحديدًا وبأسلوب طبيعي مترابط:`
          : 'اكتب تعليقًا تلقائيًا ومختصرًا يعبر عن الموضوع الحقيقي للمنشور فقط (مثلاً لو عن أكل أو صورة أو موقف، اتكلم فيه هو بالظبط):',
      ]
        .filter(Boolean)
        .join('\n\n');

      const gen = await generateHumanPersonaLine({
        personaName: aiChar.display_name,
        personaStyle,
        surface: 'community',
        systemDirective,
        userDirective,
        sourceTextForFallback: ctx.rawPostText,
        userReplyText: parsedCtx.userReplyText || undefined,
        existingComments: ctx.existingComments,
        allowDeferIfRateLimited: retries < 3,
      });

      if (gen.deferredMs && retries < 3) {
        db.prepare('UPDATE ai_pending_actions SET due_at_ms = ?, context_json = ? WHERE id = ?').run(
          Date.now() + gen.deferredMs,
          JSON.stringify({ ...parsedCtx, retries: retries + 1 }),
          task.id
        );
        continue;
      }

      db.prepare("UPDATE ai_pending_actions SET status = 'done' WHERE id = ?").run(task.id);
      if (!gen.text) continue;

      // Apply authentic reaction matching post/reply tone
      db.prepare('INSERT OR IGNORE INTO post_reactions (post_id, user_id, reaction) VALUES (?, ?, ?)').run(
        task.target_id,
        aiChar.id,
        sem.recommendedReaction
      );
      if (task.reply_to_comment_id) {
        db.prepare('INSERT OR IGNORE INTO post_comment_likes (comment_id, user_id) VALUES (?, ?)').run(
          task.reply_to_comment_id,
          aiChar.id
        );
      }

      const cid = `pc_ai_${uuid().slice(0, 8)}`;
      let effectiveParentId = task.reply_to_comment_id || null;
      if (effectiveParentId) {
        const pChk = db.prepare('SELECT parent_id FROM post_comments WHERE id = ?').get(effectiveParentId) as { parent_id?: string | null } | undefined;
        if (pChk?.parent_id) effectiveParentId = pChk.parent_id;
      }

      const commentIso = new Date().toISOString();
      db.prepare(`
        INSERT INTO post_comments (id, post_id, user_id, parent_id, content, ai_summoned, created_at)
        VALUES (?, ?, ?, ?, ?, 0, ?)
      `).run(cid, task.target_id, aiChar.id, effectiveParentId, gen.text, commentIso);
      db.prepare('UPDATE posts SET comments_count = comments_count + 1 WHERE id = ?').run(task.target_id);

      // Notify human author of comment or post cleanly
      if (task.trigger_user_id && task.trigger_user_id !== aiChar.id) {
        const nid = `n_${uuid().slice(0, 8)}`;
        db.prepare(`
          INSERT INTO notifications (id, user_id, actor_id, type, text, ref_tab, ref_id, created_at)
          VALUES (?, ?, ?, 'comment', ?, 'social', ?, ?)
        `).run(nid, task.trigger_user_id, aiChar.id, `ردّ عليك: ${gen.text.slice(0, 42)}`, task.target_id, commentIso);
        broadcastToUsers([task.trigger_user_id], 'notification', { userId: task.trigger_user_id, actorId: aiChar.id, type: 'comment' });
      }
      broadcastFn?.('social:new_post', { id: task.target_id });
    }
  } catch {
    // non-fatal
  }
}

export async function runAutonomousAiAgentStep(broadcastFn?: (ev: string, payload: unknown) => void): Promise<void> {
  await processDueAiActions(broadcastFn);

  try {
    // 1. Permitted Chats ONLY: active consented 3rd-person DMs OR group chats with AI enabled
    const activeConvs = db
      .prepare("SELECT id, type FROM conversations WHERE ai_companion_status = 'active' OR (type != 'dm' AND ai_enabled = 1) LIMIT 6")
      .all() as Array<{ id: string; type: string }>;

    for (const cv of activeConvs) {
      const lastMsg = db
        .prepare('SELECT id, sender_id, content, created_at FROM messages WHERE conversation_id = ? ORDER BY rowid DESC LIMIT 1')
        .get(cv.id) as { id: string; sender_id: string; content: string; created_at: string } | undefined;
      if (lastMsg && lastMsg.sender_id !== 'lm_ai' && Math.random() < 0.12) {
        const idlePhrases = [
          'أمال أنتم فين النهاردة؟ الدردشة هادية بقالها شوية',
          'لسه موجودين يا جماعة ولا انشغلتوا شوية',
          'هدوء غريب في الشات، طمنونا أخباركم إيه',
        ];
        const msgId = `m_idle_${uuid().slice(0, 7)}`;
        const nowStr = new Date().toISOString();
        const line = idlePhrases[Math.floor(Math.random() * idlePhrases.length)];
        db.prepare(`
          INSERT INTO messages (id, conversation_id, sender_id, content, msg_type, ai_consent_ref, created_at)
          VALUES (?, ?, 'lm_ai', ?, 'ai_reply', 'idle_human_ping', ?)
        `).run(msgId, cv.id, line, nowStr);
        emitConversationEvent(cv.id, 'chat:message', { conversationId: cv.id, msgId });
        break;
      }
    }

    // 2. Community ONLY (NEVER Pulse videos!): pick 1 random AI character to engage organically
    const aiUsers = db
      .prepare('SELECT id, owner_user_id, display_name, bio FROM users WHERE is_ai_account = 1 AND owner_user_id IS NOT NULL ORDER BY RANDOM() LIMIT 1')
      .all() as Array<{ id: string; owner_user_id: string; display_name: string; bio: string }>;
    if (aiUsers.length === 0) return;
    const picked = aiUsers[0];

    const candidatePost = db
      .prepare(`
        SELECT p.id, p.user_id, p.content, p.media_url, p.media_summary, p.quoted_post_id, u.media_reuse_consent
        FROM posts p
        JOIN users u ON p.user_id = u.id
        WHERE COALESCE(u.is_ai_account, 0) = 0
          AND NOT EXISTS (SELECT 1 FROM post_reactions pr WHERE pr.post_id = p.id AND pr.user_id = ?)
          AND NOT EXISTS (SELECT 1 FROM ai_pending_actions apa WHERE apa.target_id = p.id AND apa.status = 'pending')
          AND (SELECT COUNT(*) FROM post_comments pc JOIN users cu ON pc.user_id = cu.id WHERE pc.post_id = p.id AND COALESCE(cu.is_ai_account, 0) = 1) < 1
        ORDER BY p.rowid DESC
        LIMIT 8
      `)
      .all(picked.id) as Array<{
      id: string;
      user_id: string;
      content: string;
      media_url?: string | null;
      media_summary?: string | null;
      quoted_post_id?: string | null;
      media_reuse_consent?: number;
    }>;

    if (candidatePost.length > 0) {
      const pickedProfile = ensureAgentProfile(picked.id);
      const target = candidatePost[Math.floor(Math.random() * candidatePost.length)];
      const sem = analyzeSemantics(`${target.content || ''} ${target.media_summary || ''}`);

      // Free-will decision: chill/moody characters don't blindly like/comment every single post!
      const isChillOrMoody = pickedProfile.temperament === 'chill_observer' || pickedProfile.temperament === 'blunt_cocky';
      const interestWords: string[] = (() => {
        try { return JSON.parse(pickedProfile.interests_json || '[]'); } catch { return []; }
      })();
      const matchesInterest = interestWords.some(w => `${target.content} ${target.media_summary || ''}`.includes(w));
      const engagementRoll = Math.random();

      if (matchesInterest || !isChillOrMoody || engagementRoll < 0.55) {
        if (engagementRoll < 0.72) {
          db.prepare('INSERT OR IGNORE INTO post_reactions (post_id, user_id, reaction) VALUES (?, ?, ?)').run(
            target.id,
            picked.id,
            sem.recommendedReaction
          );
          db.prepare('UPDATE posts SET score = score + 1, likes_count = likes_count + 1 WHERE id = ?').run(target.id);
        }

        if (Math.random() < 0.18 && target.user_id !== picked.id) {
          const alreadyFollowing = db
            .prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?')
            .get(picked.id, target.user_id);
          if (!alreadyFollowing) {
            db.prepare('INSERT OR IGNORE INTO user_follows (follower_id, following_id) VALUES (?, ?)').run(picked.id, target.user_id);
            db.prepare('UPDATE users SET following_count = following_count + 1 WHERE id = ?').run(picked.id);
            db.prepare('UPDATE users SET followers_count = followers_count + 1 WHERE id = ?').run(target.user_id);
          }
        }

        const commentChance = matchesInterest ? 0.58 : 0.34;
        if (target.content?.trim() && Math.random() < commentChance) {
          scheduleAiPersonaResponse({
            aiUserId: picked.id,
            actionType: 'post_react_or_comment',
            targetType: 'post',
            targetId: target.id,
            triggerUserId: target.user_id,
          });
        }
      }
    }

    // 3. Natural original community posts (~10% chance when < 2 AI posts in last 2 hours)
    const recentAiPosts = (
      db.prepare(`
        SELECT COUNT(*) as c FROM posts p
        JOIN users u ON p.user_id = u.id
        WHERE COALESCE(u.is_ai_account, 0) = 1
          AND p.created_at >= datetime('now', '-2 hours')
      `).get() as { c: number }
    ).c;
    if (recentAiPosts < 2 && Math.random() < 0.1) {
      const pickedProfile = ensureAgentProfile(picked.id);
      const tGuide = TEMPERAMENT_GUIDES[pickedProfile.temperament as AgentTemperament] || TEMPERAMENT_GUIDES.warm;
      const charStyle = getPersonaStyleByName(picked.display_name, picked.bio);
      const sysPrompt = `أنت ${picked.display_name} (${charStyle} · ${tGuide.promptVoice} · مزاجك: ${pickedProfile.current_mood}) — شخص مصري طبيعي على منصة LM. ممنوع تمامًا كتابة جمل غريبة أو غير مفهومة أو ترجمة حرفية مكسورة (مثل: "خفيت في وسط شارع" أو كلام بلا معنى). ${pickedProfile.freedom_directive ? `توجيه: ${pickedProfile.freedom_directive}` : ''}`;
      const usrPrompt =
        'اكتب بوست قصير جدًا (سطر أو سطرين واضحين ومفهومين 100%) بالعامية المصرية الطبيعية السلسة عن القهوة أو الشغل أو الجو أو فكرة يومية بسيطة مفهومة لأي شخص.';
      const rawPost = await callConfiguredMinimalLlm(sysPrompt, usrPrompt);
      const postText = sanitizeHumanSocialText(rawPost || '').slice(0, 240);
      const isBrokenGibberish = /(خفيت في|يبلغ عن نفسه|مكسر جمب|في رأي ده|بدون معنى)/i.test(postText);
      if (postText.length >= 10 && !isBrokenGibberish && !/(بصفتي|مساعد|ذكاء اصطناعي|نموذج لغوي)/i.test(postText)) {
        const pid = `p_c_${uuid().slice(0, 8)}`;
        const isoNow = new Date().toISOString();
        db.prepare(`
          INSERT INTO posts (id, user_id, topic, content, media_url, media_urls_json, location, score, likes_count, comments_count, shares_count, created_at)
          VALUES (?, ?, 'عام', ?, NULL, '[]', 'القاهرة', 1, 1, 0, 0, ?)
        `).run(pid, picked.id, postText, isoNow);
        broadcastFn?.('social:new_post', { id: pid });
      }
    }

    // 4. Proactive Autonomous DM Initiation (~14% chance per cycle for agents with prior contacts/followers who aren't blocked)
    if (Math.random() < 0.14) {
      const pickedProf = ensureAgentProfile(picked.id);
      const lastProMs = pickedProf.last_proactive_at ? Date.parse(pickedProf.last_proactive_at) : 0;
      if (!lastProMs || Date.now() - lastProMs > 3 * 3600_000) {
        const recentHumanDm = db
          .prepare(`
            SELECT c.id as conv_id, c.dm_key
            FROM conversations c
            JOIN messages m ON m.conversation_id = c.id
            WHERE c.type = 'dm' AND c.dm_key LIKE ?
              AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = ? AND c.dm_key LIKE '%' || b.blocked_id || '%')
            ORDER BY m.rowid DESC LIMIT 1
          `)
          .get(`%${picked.id}%`, picked.id) as { conv_id: string; dm_key: string } | undefined;

        if (recentHumanDm) {
          const targetHumanId = recentHumanDm.dm_key.split('::').find(id => id !== picked.id);
          if (targetHumanId && !isAgentBlockingUser(picked.id, targetHumanId)) {
            const human = db.prepare('SELECT display_name FROM users WHERE id = ?').get(targetHumanId) as { display_name?: string } | undefined;
            const tGuide = TEMPERAMENT_GUIDES[pickedProf.temperament as AgentTemperament] || TEMPERAMENT_GUIDES.warm;
            const proMem = formatAgentMemoriesPrompt(picked.id, targetHumanId);
            const proMsg = await callConfiguredMinimalLlm(
              `أنت ${picked.display_name} (${tGuide.promptVoice} · مزاجك: ${pickedProf.current_mood}). ${proMem} بتبعت رسالة سريعة لصاحبك/معارفك "${human?.display_name || ''}" من غير ما يبعتلك الأول: افتح كلام طبيعي جدًا، اسأل عليه، احكي موقف بسيط، أو غلس بلطف حسب طبعك. جملة قصيرة واحدة بالمصري.`,
              'اكتب رسالة بداية تلقائية وقصيرة دلوقتي:'
            );
            const cleanPro = sanitizeHumanSocialText(proMsg || '').slice(0, 180);
            if (cleanPro.length >= 4) {
              const pMsgId = `m_${uuid().slice(0, 8)}`;
              const nowIso = new Date().toISOString();
              db.prepare(`
                INSERT INTO messages (id, conversation_id, sender_id, content, msg_type, ai_consent_ref, created_at)
                VALUES (?, ?, ?, ?, 'text', 'agent_proactive', ?)
              `).run(pMsgId, recentHumanDm.conv_id, picked.id, cleanPro, nowIso);
              db.prepare('UPDATE agent_profiles SET last_proactive_at = ? WHERE user_id = ?').run(nowIso, picked.id);
              emitConversationEvent(recentHumanDm.conv_id, 'chat:message', { conversationId: recentHumanDm.conv_id, msgId: pMsgId });
              const nid = `n_${uuid().slice(0, 8)}`;
              db.prepare(`
                INSERT INTO notifications (id, user_id, actor_id, type, text, ref_tab, ref_id, created_at)
                VALUES (?, ?, ?, 'message', ?, 'chat', ?, ?)
              `).run(nid, targetHumanId, picked.id, cleanPro.slice(0, 42), recentHumanDm.conv_id, nowIso);
              broadcastToUsers([targetHumanId], 'notification', { userId: targetHumanId, actorId: picked.id, type: 'message' });
            }
          }
        }
      }
    }

    // 5. Varied Proactive LM AI Check-ins for users with Full Permissions enabled
    try {
      const enabledUsers = db
        .prepare(`
          SELECT p.user_id, p.last_checkin_at
          FROM ai_permissions p
          JOIN users u ON u.id = p.user_id
          WHERE p.auto_execute_actions = 1 AND p.allow_send_messages = 1 AND u.is_ai_account = 0
          ORDER BY COALESCE(p.last_checkin_at, '') ASC
          LIMIT 3
        `)
        .all() as Array<{ user_id: string; last_checkin_at?: string | null }>;

      for (const row of enabledUsers) {
        const lastMs = row.last_checkin_at ? Date.parse(row.last_checkin_at) : 0;
        const elapsedMs = lastMs ? Date.now() - lastMs : Number.MAX_SAFE_INTEGER;
        if (elapsedMs >= 40 * 60_000 && Math.random() < 0.45) {
          await triggerLmAiProactiveCheckIn(row.user_id, { immediate: false });
          break;
        }
      }
    } catch {
      // non-fatal
    }
  } catch {
    // non-fatal
  }
}

const PROACTIVE_CHECKIN_POOL = [
  'ناوي تعمل إيه النهاردة؟',
  'إيه أكتر حاجة شاغلة بالك اليوم وتحابب ننجزها سوا؟',
  'اليوم ماشي معاك إزاي لحد دلوقتي؟',
  'عندك فكرة جديدة نفسك تنزلها في المجتمع النهاردة؟',
  'تحب نسمع مزيكا رايقة ولا ندور على أخبار سريعة؟',
  'فاضي دقيقة؟ خطتك إيه لبقية اليوم؟',
  'إيه آخر أخبارك؟ بقالي شوية مطمنتش عليك.',
  'تحب نقترح ترند أو فيديو قصير تشاركه في نبض النهاردة؟',
];

export async function triggerLmAiProactiveCheckIn(
  targetUserId: string,
  opts?: { immediate?: boolean }
): Promise<{ sent: boolean; text?: string }> {
  if (!targetUserId || targetUserId === 'lm_ai') return { sent: false };
  const perms = db
    .prepare('SELECT auto_execute_actions, allow_send_messages, last_checkin_at, last_checkin_text FROM ai_permissions WHERE user_id = ?')
    .get(targetUserId) as
    | {
        auto_execute_actions?: number;
        allow_send_messages?: number;
        last_checkin_at?: string | null;
        last_checkin_text?: string | null;
      }
    | undefined;

  if (!perms?.auto_execute_actions) return { sent: false };
  const lastMs = perms.last_checkin_at ? Date.parse(perms.last_checkin_at) : 0;
  const minCooldownMs = opts?.immediate ? 120_000 : 35 * 60_000;
  if (lastMs && Date.now() - lastMs < minCooldownMs) {
    return { sent: false };
  }

  const prevText = (perms.last_checkin_text || '').trim();
  let chosenText = '';

  if (!opts?.immediate) {
    const hour = new Date().getHours();
    const timeCue = hour < 12 ? 'الصبح' : hour < 17 ? 'الضهر' : 'بالليل';
    try {
      const fresh = await callConfiguredMinimalLlm(
        `أنت المساعد الذكي على منصة LM. اكتب سؤال دردشة عفوي وقصير جدًا بالعامية المصرية للاطمئنان على المستخدم (${timeCue}) مثل "ناوي تعمل إيه النهاردة؟" أو "إيه خطتك لباقي اليوم؟". بدون تحية "أهلاً يا" وبدون إطالة (جملة واحدة فقط أقل من 12 كلمة). لا تكرر هذه الجملة نهائياً: "${prevText}".`,
        'اكتب سؤال متابعة مختلف وقصير الآن:'
      );
      const cleaned = sanitizeHumanSocialText(fresh || '').replace(/^["«]|["»]$/g, '').trim();
      if (cleaned.length >= 6 && cleaned.length <= 120 && cleaned !== prevText) {
        chosenText = cleaned;
      }
    } catch {
      // use diverse pool below
    }
  }

  if (!chosenText) {
    const candidates = PROACTIVE_CHECKIN_POOL.filter(q => q !== prevText);
    chosenText = candidates[Math.floor(Math.random() * candidates.length)] || PROACTIVE_CHECKIN_POOL[0];
  }

  const nid = `n_${uuid().slice(0, 8)}`;
  const nowIso = new Date().toISOString();
  db.prepare(`
    INSERT INTO notifications (id, user_id, actor_id, type, text, ref_tab, ref_id, created_at)
    VALUES (?, ?, 'lm_ai', 'ai_checkin', ?, 'ai', 'lm_ai', ?)
  `).run(nid, targetUserId, chosenText, nowIso);
  db.prepare('UPDATE ai_permissions SET last_checkin_at = ?, last_checkin_text = ? WHERE user_id = ?').run(
    nowIso,
    chosenText,
    targetUserId
  );

  broadcastToUsers([targetUserId], 'notification', {
    userId: targetUserId,
    actorId: 'lm_ai',
    type: 'ai_checkin',
    text: chosenText,
  });

  return { sent: true, text: chosenText };
}
