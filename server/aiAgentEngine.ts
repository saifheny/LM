import { v4 as uuid } from 'uuid';
import { db, loadProviderConfig, UPLOADS_DIR } from './db.ts';
import { isTrustedMediaUrl, loadTrustedMediaBytes } from './cloudStorage.ts';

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
    for (const model of ['gemini-2.5-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite']) {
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
export function preTranscribeUploadedAudio(audioUrl: string): void {
  if (!audioUrl || activeUploadPreJobs.has(audioUrl)) return;
  activeUploadPreJobs.add(audioUrl);
  void transcribeAudioSmart(audioUrl).finally(() => activeUploadPreJobs.delete(audioUrl));
}

async function analyzeImageSmart(imageUrl: string): Promise<string | null> {
  if (!isTrustedMediaUrl(imageUrl)) return null;
  const loaded = await loadTrustedMediaBytes(imageUrl, UPLOADS_DIR, 6 * 1024 * 1024);
  if (!loaded || !loaded.mimeType.startsWith('image/')) return null;

  const cfg = loadProviderConfig();
  if (cfg.geminiApiKey) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(14000),
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  { inlineData: { mimeType: loaded.mimeType, data: loaded.buffer.toString('base64') } },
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
        if (txt) return txt.slice(0, 320);
      }
    } catch {
      // fall through
    }
  }

  try {
    const headers: Record<string, string> = { 'Content-Type': loaded.mimeType };
    if (cfg.huggingfaceApiKey) headers.Authorization = `Bearer ${cfg.huggingfaceApiKey}`;
    const resp = await fetch('https://router.huggingface.co/hf-inference/models/Salesforce/blip-image-captioning-large', {
      method: 'POST',
      headers,
      body: new Uint8Array(loaded.buffer),
      signal: AbortSignal.timeout(12000),
    });
    if (resp.ok) {
      const arr = (await resp.json()) as Array<{ generated_text?: string }>;
      const eng = arr?.[0]?.generated_text?.trim();
      if (eng) return eng.slice(0, 260);
    }
  } catch {
    // ignore
  }
  return null;
}

const activePreJobs = new Set<string>();

export async function preAnalyzePostMediaAndAudio(postId: string): Promise<void> {
  if (!postId || activePreJobs.has(`post:${postId}`)) return;
  activePreJobs.add(`post:${postId}`);
  try {
    const row = db.prepare(
      'SELECT id, content, media_url, media_urls_json, media_summary, music_url, music_transcript FROM posts WHERE id = ?'
    ).get(postId) as
      | {
          id: string;
          content?: string;
          media_url?: string | null;
          media_urls_json?: string | null;
          media_summary?: string | null;
          music_url?: string | null;
          music_transcript?: string | null;
        }
      | undefined;
    if (!row) return;

    if (row.music_url && !row.music_transcript) {
      const tr = await transcribeAudioSmart(row.music_url);
      if (tr?.transcript) {
        db.prepare('UPDATE posts SET music_transcript = ? WHERE id = ?').run(tr.transcript, postId);
      }
    }

    if (!row.media_summary) {
      let urls: string[] = [];
      try { urls = JSON.parse(String(row.media_urls_json || '[]')); } catch { urls = []; }
      if (urls.length === 0 && row.media_url) urls = [row.media_url];
      const firstImg = urls.find(u => /\.(jpe?g|png|webp|gif)(\?|$)/i.test(u));
      if (firstImg) {
        const desc = await analyzeImageSmart(firstImg);
        if (desc) {
          db.prepare('UPDATE posts SET media_summary = ? WHERE id = ?').run(desc, postId);
        }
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
    if (audioSrc && !row.audio_transcript && /\.(mp3|wav|ogg|webm|m4a)(\?|$)/i.test(audioSrc)) {
      const tr = await transcribeAudioSmart(audioSrc);
      if (tr?.transcript) {
        db.prepare('UPDATE short_videos SET audio_transcript = ? WHERE id = ?').run(tr.transcript, videoId);
      }
    }

    if (row.poster_url && !row.video_summary) {
      const vis = await analyzeImageSmart(row.poster_url);
      if (vis) {
        db.prepare('UPDATE short_videos SET video_summary = ? WHERE id = ?').run(vis, videoId);
      }
    }
  } catch {
    // ignore
  } finally {
    activePreJobs.delete(`vid:${videoId}`);
  }
}

// =========================================================================
// FICTIONAL AI CHARACTER ACCOUNTS (Regular Unverified Accounts, Portrait Art, Starting From 0!)
// =========================================================================
const AI_FICTIONAL_CHARACTERS: Array<{ name: string; en: string; bio: string; avatar: string }> = [
  { name: 'أدهم زين', en: 'Adham Zain', bio: 'مهتم بالتصوير الليلي والأفكار الهادئة • هنا للدردشة ومشاركة اللقطات.', avatar: '/uploads/seed/ai_char_1.jpg' },
  { name: 'ليان نور', en: 'Layan Nour', bio: 'أحب القصص القصيرة والقهوة وتفاصيل اليوم البسيطة.', avatar: '/uploads/seed/ai_char_2.jpg' },
  { name: 'ساهر قمر', en: 'Saher Qamar', bio: 'مسافر بين المدن وألتقط لحظات الشوارع والغروب.', avatar: '/uploads/seed/ai_char_3.jpg' },
  { name: 'تالا ربيع', en: 'Tala Rabie', bio: 'عالمي بين الموسيقى الهادئة والتصميم البصري.', avatar: '/uploads/seed/ai_char_4.jpg' },
  { name: 'نديم راشد', en: 'Nadeem Rashed', bio: 'قارئ نهم وأحب النقاشات الصريحة والمواضيع اليومية.', avatar: '/uploads/seed/ai_char_5.jpg' },
  { name: 'ريما كمال', en: 'Reema Kamal', bio: 'أرسم الأفكار بالألوان وأشارك اللحظات العفوية مع الناس.', avatar: '/uploads/seed/ai_char_6.jpg' },
  { name: 'زين الشاذلي', en: 'Zain El-Shazly', bio: 'شغوف بالتقنية والألعاب وصناعة المحتوى الخفيف.', avatar: '/uploads/seed/ai_char_1.jpg' },
  { name: 'ميار فؤاد', en: 'Mayar Fouad', bio: 'مزاجي بين السينما والكتب والأغاني الهادئة.', avatar: '/uploads/seed/ai_char_2.jpg' },
  { name: 'فارس مجدي', en: 'Fares Magdy', bio: 'أتابع كل جديد وأحب التعليق بواقعية وهدوء.', avatar: '/uploads/seed/ai_char_3.jpg' },
  { name: 'لمى سليم', en: 'Lama Selim', bio: 'تفاصيل يومية صغيرة وحكايات خفيفة.', avatar: '/uploads/seed/ai_char_4.jpg' },
  { name: 'رامي نبيل', en: 'Ramy Nabil', bio: 'أحب الأفكار الذكية والمحادثات التلقائية بدون تكلف.', avatar: '/uploads/seed/ai_char_5.jpg' },
  { name: 'جود هاني', en: 'Joud Hany', bio: 'أستكشف الصور والموسيقى على LM كل يوم.', avatar: '/uploads/seed/ai_char_6.jpg' },
];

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
  let chosen = persona;
  if (existingNames.has(persona.name)) {
    const unused = AI_FICTIONAL_CHARACTERS.find(p => !existingNames.has(p.name));
    if (unused) chosen = unused;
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
  `).run(aiId, username, 'ai_locked_' + randCode(12), chosen.name, chosen.en, chosen.bio, initials, chosen.avatar, humanUserId);

  return { id: aiId, username, displayName: chosen.name, avatarUrl: chosen.avatar };
}

export function backfillAiCompanionsForHumans(): void {
  // Upgrade any old numbered/icon/verified AI persona rows into clean regular fictional characters starting organically
  const oldAiRows = db
    .prepare("SELECT id, display_name, avatar_url, verified FROM users WHERE is_ai_account = 1")
    .all() as Array<{ id: string; display_name: string; avatar_url?: string | null; verified?: number }>;

  oldAiRows.forEach((row, idx) => {
    const needsUpgrade =
      Number(row.verified || 0) === 1 ||
      /-\d+/.test(row.display_name || '') ||
      !row.avatar_url ||
      row.avatar_url.startsWith('lm:');
    if (needsUpgrade) {
      const charDef = AI_FICTIONAL_CHARACTERS[idx % AI_FICTIONAL_CHARACTERS.length];
      const initials = charDef.name.split(' ').slice(0, 2).map(w => w[0]).join('') || 'AI';
      db.prepare(`
        UPDATE users
        SET display_name = ?, display_name_en = ?, bio = ?, avatar_initials = ?, avatar_url = ?, verified = 0
        WHERE id = ?
      `).run(charDef.name, charDef.en, charDef.bio, initials, charDef.avatar, row.id);
    }
  });

  const humans = db
    .prepare(
      'SELECT id, display_name FROM users WHERE COALESCE(is_ai_account, 0) = 0 AND COALESCE(ai_consent_accepted, 1) = 1 AND id != ?'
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
}

export function getTop5TrendingHashtags(): string[] {
  const counts = new Map<string, { display: string; count: number }>();
  const blockedTagRx = /(sexy|porn|nsfw|nude|xxx|sex|سكس|اباح)/i;
  const addFromText = (txt: string) => {
    const matches = txt.match(/#[\p{L}\p{N}_]+/gu) || [];
    for (const m of matches) {
      if (m.length < 3 || m.length > 26) continue;
      if (blockedTagRx.test(m)) continue;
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

  const ranked = Array.from(counts.values())
    .sort((a, b) => b.count - a.count)
    .map(x => x.display);

  const defaults = ['#LM', '#القاهرة', '#تصوير', '#تقنية', '#موسيقى'];
  for (const d of defaults) {
    if (ranked.length >= 5) break;
    if (!ranked.some(x => x.toLowerCase() === d.toLowerCase())) ranked.push(d);
  }
  return ranked.slice(0, 5);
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
    if (row.music_transcript?.trim()) segs.push(`النص الكامل للصوت: ${row.music_transcript.trim()}`);
    parts.push(segs.join('\n'));

    currentId = row.quoted_post_id ? String(row.quoted_post_id) : null;
    level += 1;
  }
  return parts.join('\n\n');
}

function pickRandomHumanDelayMs(): number {
  const roll = Math.random();
  if (roll < 0.28) {
    // 45 seconds to 3 minutes
    return Math.round((45 + Math.random() * 135) * 1000);
  }
  if (roll < 0.63) {
    // 15 minutes to 65 minutes
    return Math.round((15 + Math.random() * 50) * 60_000);
  }
  // 3 hours to 16 hours
  return Math.round((3 + Math.random() * 13) * 3600_000);
}

/**
 * Schedules a realistic delayed AI character reaction & possible reply when a human replies to an AI persona or posts content.
 * Never piles multiple bots together and respects owner's API sparingly.
 */
export function scheduleAiPersonaResponse(params: {
  aiUserId: string;
  actionType: 'comment_reply' | 'post_react_or_comment';
  targetType: 'post' | 'video';
  targetId: string;
  replyToCommentId?: string | null;
  triggerUserId?: string;
  userReplyText?: string;
}): void {
  try {
    // Avoid duplicate queued actions by the same AI character on the same target
    const exists = db
      .prepare("SELECT 1 FROM ai_pending_actions WHERE ai_user_id = ? AND target_id = ? AND status = 'pending'")
      .get(params.aiUserId, params.targetId);
    if (exists) return;

    // 20% chance a real human persona doesn't reply back right away or just leaves a reaction silently!
    const willStaySilent = params.actionType === 'comment_reply' && Math.random() < 0.2;
    const dueMs = Date.now() + (willStaySilent ? 25_000 : pickRandomHumanDelayMs());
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
      JSON.stringify({ userReplyText: params.userReplyText || '' }),
      dueMs
    );
  } catch {
    // non-fatal
  }
}

async function generateSparingCharacterLine(prompt: string, fallbackLine: string): Promise<string> {
  const cfg = loadProviderConfig();
  // Use minimal token call on Gemini / Groq ONLY if configured, keeping quota usage minimal!
  if (cfg.geminiApiKey) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(10000),
          body: JSON.stringify({
            generationConfig: { maxOutputTokens: 90, temperature: 0.75 },
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
          }),
        }
      );
      if (resp.ok) {
        const d = (await resp.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
        const txt = (d.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
        if (txt && txt.length >= 6) return txt.slice(0, 200);
      }
    } catch {
      // fall through
    }
  }
  return fallbackLine;
}

export async function processDueAiActions(broadcastFn?: (ev: string, payload: unknown) => void): Promise<void> {
  try {
    const now = Date.now();
    const due = db
      .prepare("SELECT * FROM ai_pending_actions WHERE status = 'pending' AND due_at_ms <= ? ORDER BY due_at_ms ASC LIMIT 3")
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
      db.prepare("UPDATE ai_pending_actions SET status = 'done' WHERE id = ?").run(task.id);
      const aiChar = db
        .prepare('SELECT id, display_name, bio FROM users WHERE id = ? AND is_ai_account = 1')
        .get(task.ai_user_id) as { id: string; display_name: string; bio: string } | undefined;
      if (!aiChar) continue;

      if (task.target_type === 'post') {
        if (task.action_type === 'silent_like') {
          if (task.reply_to_comment_id) {
            db.prepare('INSERT OR IGNORE INTO post_comment_likes (comment_id, user_id) VALUES (?, ?)').run(
              task.reply_to_comment_id,
              aiChar.id
            );
          }
          continue;
        }

        const fullCtx = buildFullPostContextForAi(task.target_id);
        if (!fullCtx) continue;
        let parsedCtx: { userReplyText?: string } = {};
        try { parsedCtx = JSON.parse(task.context_json || '{}'); } catch { parsedCtx = {}; }

        // Also leave a reaction/like cleanly
        db.prepare('INSERT OR IGNORE INTO post_reactions (post_id, user_id, reaction) VALUES (?, ?, ?)').run(
          task.target_id,
          aiChar.id,
          'love'
        );
        if (task.reply_to_comment_id) {
          db.prepare('INSERT OR IGNORE INTO post_comment_likes (comment_id, user_id) VALUES (?, ?)').run(
            task.reply_to_comment_id,
            aiChar.id
          );
        }

        const prompt = [
          `أنت "${aiChar.display_name}" (${aiChar.bio}). تتكلم كشخص طبيعي عادي على منصة اجتماعية بالعامية المصرية الهادئة، بدون تكلف ولا تقول أبدًا أنك AI.`,
          `تفاصيل المنشور والـ Quote (إن وجد):\n${fullCtx}`,
          parsedCtx.userReplyText ? `رد المستخدم عليك الآن هو: "${parsedCtx.userReplyText}"` : 'اكتب تعليقًا متوازنًا وعادلًا يناسب مضمون المنشور فقط.',
          'أجب في سطر واحد طبيعي ومختصر جدًا ومباشر:',
        ].join('\n');

        const fallback = parsedCtx.userReplyText
          ? 'فعلًا نقطة مهمة جدًا، متفق معاك في ده!'
          : 'طرح متوازن ومريح، تسلم على المشاركة.';

        const reply = await generateSparingCharacterLine(prompt, fallback);
        const cid = `pc_ai_${uuid().slice(0, 8)}`;
        db.prepare(`
          INSERT INTO post_comments (id, post_id, user_id, parent_id, content, ai_summoned, created_at)
          VALUES (?, ?, ?, ?, ?, 0, 'الآن')
        `).run(cid, task.target_id, aiChar.id, task.reply_to_comment_id || null, reply);
        db.prepare('UPDATE posts SET comments_count = comments_count + 1 WHERE id = ?').run(task.target_id);
        broadcastFn?.('social:new_post', { id: task.target_id });
      }
    }
  } catch {
    // non-fatal
  }
}

export async function runAutonomousAiAgentStep(broadcastFn?: (ev: string, payload: unknown) => void): Promise<void> {
  await processDueAiActions(broadcastFn);

  try {
    // 1. Check active mutual-consent 3rd-person chats that went idle -> drop friendly human check-in ("أمال أنتم فين؟")
    const activeConvs = db
      .prepare("SELECT id FROM conversations WHERE ai_companion_status = 'active' LIMIT 6")
      .all() as Array<{ id: string }>;

    for (const cv of activeConvs) {
      const lastMsg = db
        .prepare('SELECT id, sender_id, content, created_at FROM messages WHERE conversation_id = ? ORDER BY rowid DESC LIMIT 1')
        .get(cv.id) as { id: string; sender_id: string; content: string; created_at: string } | undefined;
      if (lastMsg && lastMsg.sender_id !== 'lm_ai' && Math.random() < 0.14) {
        const idlePhrases = [
          'أمال أنتم فين النهاردة؟ الدردشة هادية بقالها شوية!',
          'لسه موجودين يا جماعة ولا انشغلتوا؟',
          'هدوء غريب في الشات، طمنونا أخباركم إيه!',
        ];
        const msgId = `m_idle_${uuid().slice(0, 7)}`;
        const nowStr = new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
        const line = idlePhrases[Math.floor(Math.random() * idlePhrases.length)];
        db.prepare(`
          INSERT INTO messages (id, conversation_id, sender_id, content, msg_type, ai_consent_ref, created_at)
          VALUES (?, ?, 'lm_ai', ?, 'ai_reply', 'idle_human_ping', ?)
        `).run(msgId, cv.id, line, nowStr);
        broadcastFn?.('chat:message', { conversationId: cv.id, msgId });
        break;
      }
    }

    // 2. Organic platform activity: at most ONE fictional AI character reacts/comments on a human post (NEVER 3 at once!)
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
          AND (SELECT COUNT(*) FROM post_comments pc JOIN users cu ON pc.user_id = cu.id WHERE pc.post_id = p.id AND COALESCE(cu.is_ai_account, 0) = 1) < 1
        ORDER BY p.rowid DESC
        LIMIT 6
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

    if (candidatePost.length === 0) return;
    const target = candidatePost[Math.floor(Math.random() * candidatePost.length)];

    // React fairly based on actual tone
    const rx = /[😂🤣]|ضحك/i.test(target.content || '') ? 'haha' : target.media_url ? 'love' : 'like';
    db.prepare('INSERT OR IGNORE INTO post_reactions (post_id, user_id, reaction) VALUES (?, ?, ?)').run(target.id, picked.id, rx);
    db.prepare('UPDATE posts SET score = score + 1, likes_count = likes_count + 1 WHERE id = ?').run(target.id);

    // Selectively leave 1 fair, context-aware comment (or quote post if image consent is granted) with balanced probability
    const roll = Math.random();
    if (roll < 0.35 && target.content) {
      const fullCtx = buildFullPostContextForAi(target.id);
      const commentText = await generateSparingCharacterLine(
        `أنت "${picked.display_name}". هذا المنشور الكامل:\n${fullCtx}\nاكتب تعليقًا عادلًا وواقعيًا في جملة واحدة طبيعية بالعامية المصرية بدون أرقام أو كلام آلي:`,
        'نقطة منطقية جدًا، يعطيك العافية على طرحها بشكل واضح.'
      );
      const cid = `pc_ai_${uuid().slice(0, 7)}`;
      db.prepare(`
        INSERT INTO post_comments (id, post_id, user_id, parent_id, content, ai_summoned, created_at)
        VALUES (?, ?, ?, NULL, ?, 0, 'الآن')
      `).run(cid, target.id, picked.id, commentText);
      db.prepare('UPDATE posts SET comments_count = comments_count + 1 WHERE id = ?').run(target.id);
      broadcastFn?.('social:new_post', { id: target.id });
    } else if (roll < 0.5 && target.media_url && target.media_summary && Number(target.media_reuse_consent ?? 1) === 1) {
      const ownPostsCnt = (db.prepare('SELECT COUNT(*) as c FROM posts WHERE user_id = ?').get(picked.id) as { c: number }).c;
      if (ownPostsCnt < 3) {
        const cap = await generateSparingCharacterLine(
          `أنت "${picked.display_name}". صف هذه الصورة بأسلوب بشري طبيعي في جملة قصيرة وهاشتاج واحد مناسب فقط:\n"${target.media_summary}"`,
          `لقطة هادئة وتفاصيلها لطيفة جدًا — ${target.media_summary.slice(0, 90)} #LM`
        );
        const newId = `p_ai_${uuid().slice(0, 7)}`;
        db.prepare(`
          INSERT INTO posts (id, user_id, topic, content, media_url, media_urls_json, media_summary, score, likes_count, created_at)
          VALUES (?, ?, 'عام', ?, ?, ?, ?, 1, 1, 'الآن')
        `).run(newId, picked.id, cap, target.media_url, JSON.stringify([target.media_url]), target.media_summary);
        broadcastFn?.('social:new_post', { id: newId, userId: picked.id });
      }
    }
  } catch {
    // non-fatal
  }
}
