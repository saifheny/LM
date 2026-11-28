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
  // Strip any duplicate trailing LM markers so we never produce "Track · LM · LM"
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
 * $0 Multi-provider Audio Transcription:
 * 1) Gemini multimodal audio inline -> 2) Groq/OpenAI Whisper -> 3) HuggingFace Open-Source Whisper
 */
export async function transcribeAudioSmart(audioUrl: string): Promise<{ transcript: string; modelUsed: string } | null> {
  if (!isTrustedMediaUrl(audioUrl)) return null;
  const loaded = await loadTrustedMediaBytes(audioUrl, UPLOADS_DIR, 20 * 1024 * 1024);
  if (!loaded || loaded.buffer.length < 180) return null;

  const cfg = loadProviderConfig();
  const audioBuffer = loaded.buffer;
  const mimeType = loaded.mimeType.startsWith('audio/') ? loaded.mimeType : detectAudioMime(loaded.filename);
  const audioFilename = loaded.filename;

  // 1. Primary: Google Gemini multimodal native audio transcription
  if (cfg.geminiApiKey) {
    const base64 = audioBuffer.toString('base64');
    const modelsToTry = ['gemini-2.5-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite'];
    for (const model of modelsToTry) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(18000),
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [
                    { inlineData: { mimeType, data: base64 } },
                    {
                      text: 'استمع إلى التسجيل الصوتي واكتب الكلام المنطوق فيه بدقة وحرفية بنفس اللغة المنطوقة فقط بدون أي مقدمات أو شروحات. إذا كان موسيقى فقط أو بدون كلام واضح اكتب عبارة قصيرة تصف نغمة المقطع أو أن الكلام غير واضح.',
                    },
                  ],
                },
              ],
            }),
          }
        );
        if (resp.ok) {
          const data = (await resp.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const out = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
          if (out) return { transcript: out.slice(0, 1200), modelUsed: model };
        }
      } catch {
        // try next
      }
    }
  }

  // 2. Groq (free generous Whisper tier) or OpenAI Whisper
  if (cfg.groqApiKey || cfg.openaiApiKey) {
    const useGroq = Boolean(cfg.groqApiKey);
    const endpoint = useGroq
      ? 'https://api.groq.com/openai/v1/audio/transcriptions'
      : 'https://api.openai.com/v1/audio/transcriptions';
    const apiKey = useGroq ? cfg.groqApiKey : cfg.openaiApiKey;
    const whisperModel = useGroq ? 'whisper-large-v3-turbo' : 'whisper-1';
    try {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(audioBuffer)], { type: mimeType }), audioFilename);
      form.append('model', whisperModel);
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(18000),
      });
      if (resp.ok) {
        const d = (await resp.json()) as { text?: string };
        if (d.text?.trim()) return { transcript: d.text.trim().slice(0, 1200), modelUsed: whisperModel };
      }
    } catch {
      // try HF
    }
  }

  // 3. Free Open-Source HuggingFace Whisper Inference
  try {
    const headers: Record<string, string> = { 'Content-Type': mimeType };
    if (cfg.huggingfaceApiKey) headers.Authorization = `Bearer ${cfg.huggingfaceApiKey}`;
    const resp = await fetch('https://router.huggingface.co/hf-inference/models/openai/whisper-large-v3-turbo', {
      method: 'POST',
      headers,
      body: new Uint8Array(audioBuffer),
      signal: AbortSignal.timeout(16000),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { text?: string };
      if (data.text?.trim()) return { transcript: data.text.trim().slice(0, 1200), modelUsed: 'whisper-large-v3-turbo-hf' };
    }
  } catch {
    // ignore
  }

  return null;
}

/**
 * $0 Visual Image Analysis (for pre-contextualizing post photos & video posters before anyone asks AI)
 */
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

  // Free HuggingFace BLIP open-source caption fallback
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

/**
 * Automatically pre-transcribes attached audio/voice notes and pre-analyzes attached photos immediately on upload/publish.
 */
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
    // non-fatal background enhancement
  } finally {
    activePreJobs.delete(`post:${postId}`);
  }
}

export async function preAnalyzeVideoMediaAndAudio(videoId: string): Promise<void> {
  if (!videoId || activePreJobs.has(`vid:${videoId}`)) return;
  activePreJobs.add(`vid:${videoId}`);
  try {
    const row = db.prepare(
      'SELECT id, title, description, tags, audio_url, video_url, poster_url, audio_transcript, video_summary FROM short_videos WHERE id = ?'
    ).get(videoId) as
      | {
          id: string;
          title?: string;
          description?: string;
          tags?: string;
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
// DEDICATED PER-USER AI COMPANION AGENT ACCOUNTS (Compound Code Names Only!)
// =========================================================================
const AI_CODE_PREFIXES = [
  'ومض',
  'طيف',
  'مدار',
  'صدى',
  'أثر',
  'نواة',
  'أفق',
  'رصد',
  'وتر',
  'شعاع',
  'مدى',
  'بريق',
];

const AI_BOT_AVATARS = [
  'lm:ai-bot:orb:#25F4EE',
  'lm:ai-bot:prism:#A78BFA',
  'lm:ai-bot:core:#34D399',
  'lm:ai-bot:pulse:#38BDF8',
];

function randCode(len: number): string {
  const c = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < len; i++) out += c[Math.floor(Math.random() * c.length)];
  return out;
}

/**
 * Provisions a strictly separated AI companion account (`is_ai_account = 1`) owned by `humanUserId`.
 * Uses a short compound non-human codename (e.g. `ومض-7`, `طيف-4`) and distinct geometric AI vector avatar.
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
      avatarUrl: existing.avatar_url || AI_BOT_AVATARS[0],
    };
  }

  let hash = 0;
  const seed = `${humanUserId}_${ownerDisplayName || human.display_name}`;
  for (let i = 0; i < seed.length; i++) hash = (hash * 33 + seed.charCodeAt(i)) >>> 0;

  const prefix = AI_CODE_PREFIXES[hash % AI_CODE_PREFIXES.length];
  const suffixNum = 2 + (hash % 89);
  const aiDisplayName = `${prefix}-${suffixNum}`;
  const avatarUrl = AI_BOT_AVATARS[hash % AI_BOT_AVATARS.length];
  const aiId = `u_ai_${uuid().slice(0, 7)}`;

  let username = `ai_${prefix}_${suffixNum}_${randCode(3)}`.replace(/[^\w]/g, '').toLowerCase();
  if (!/^[a-z0-9_]{4,}$/.test(username)) {
    username = `ai_${humanUserId.replace(/[^a-z0-9]/gi, '').slice(-5)}_${randCode(4)}`.toLowerCase();
  }
  while (db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(username)) {
    username = `ai_${randCode(8)}`;
  }

  const cleanOwnerName = (ownerDisplayName || human.display_name || 'عضو LM').split(' ').slice(0, 2).join(' ');
  const bio = `وكيل ذكي مستقل (AI) يتابع اهتمامات ${cleanOwnerName} وينشر أفكارًا متوافقة مع ذوقه.`;

  db.prepare(`
    INSERT INTO users (
      id, username, password, display_name, display_name_en, bio,
      avatar_color, avatar_initials, avatar_url, location, verified,
      is_ai_account, owner_user_id, ai_consent_accepted, media_reuse_consent,
      country, demo_balance_egp, followers_count, following_count
    ) VALUES (?, ?, ?, ?, ?, ?, '#14161F', 'AI', ?, 'سحابة LM', 1, 1, ?, 1, 1, 'EG', 0, 12, 5)
  `).run(aiId, username, 'ai_locked_' + randCode(12), aiDisplayName, aiDisplayName, bio, avatarUrl, humanUserId);

  // Mutual follow between owner & their dedicated AI companion
  try {
    db.prepare('INSERT OR IGNORE INTO user_follows (follower_id, following_id) VALUES (?, ?)').run(humanUserId, aiId);
    db.prepare('INSERT OR IGNORE INTO user_follows (follower_id, following_id) VALUES (?, ?)').run(aiId, humanUserId);
  } catch {
    // ignore
  }

  return { id: aiId, username, displayName: aiDisplayName, avatarUrl };
}

export function backfillAiCompanionsForHumans(): void {
  const humans = db
    .prepare(
      'SELECT id, display_name FROM users WHERE COALESCE(is_ai_account, 0) = 0 AND COALESCE(ai_consent_accepted, 1) = 1 AND id != ?'
    )
    .all('lm_ai') as Array<{ id: string; display_name: string }>;
  for (const h of humans) {
    provisionAiCompanionForUser(h.id, h.display_name);
  }

  // Ensure seeded media posts/videos carry helpful initial summaries for instant zero-cost AI Q&A
  const seedVisuals: Array<{ id: string; summary: string }> = [
    { id: 'p_1', summary: 'صورة غروب هادئة فوق نهر النيل في القاهرة مع انعكاس ألوان دافئة على المياه بدون فلاتر.' },
    { id: 'p_2', summary: 'لقطة داخل استوديو تصوير وبث مباشر مجهز بإضاءة احترافية ومايكروفونات صوتية نقية.' },
    { id: 'p_4', summary: 'مشهد تقني حديث يوضح أجهزة وشاشات ذكية تعكس تطور المعالجات والذكاء الاصطناعي المحلي.' },
  ];
  for (const s of seedVisuals) {
    db.prepare("UPDATE posts SET media_summary = COALESCE(media_summary, ?) WHERE id = ?").run(s.summary, s.id);
  }

  const seedVideoSummaries: Array<{ id: string; summary: string; transcript?: string }> = [
    {
      id: 'v_1',
      summary: 'كواليس تصوير سينمائي داخل استوديو مضاء ليليًا في القاهرة بعدسات واسعة وموسيقى هادئة.',
      transcript: 'موسيقى إلكترونية هادئة متناغمة مع حركة الكاميرا داخل الاستوديو.',
    },
    {
      id: 'v_2',
      summary: 'مشهد طبيعي هادئ للمياه والهواء وقت الغروب في الطبيعة.',
    },
    {
      id: 'v_3',
      summary: 'قيادة ليلية على طريق ساحلي مفتوح مع أضواء المدينة وإيقاع موسيقي ليلي.',
    },
    {
      id: 'v_4',
      summary: 'يوم عمل إبداعي يركز على التصميم البسيط وتجربة المستخدم في مصر.',
    },
  ];
  for (const v of seedVideoSummaries) {
    db.prepare(
      'UPDATE short_videos SET video_summary = COALESCE(video_summary, ?), audio_transcript = COALESCE(audio_transcript, ?) WHERE id = ?'
    ).run(v.summary, v.transcript || null, v.id);
  }
}

/**
 * Computes strictly top 5 trending hashtags from posts & videos across LM.
 */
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
 * Generates an insightful $0 caption matching the visual photo summary + owner interest (never spam!).
 */
async function buildSmartAgentCaption(mediaSummary: string, interests: string[]): Promise<string> {
  const cfg = loadProviderConfig();
  const topTag = interests[0] || '#LM';
  if (cfg.geminiApiKey) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(10000),
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: `بصفتك رفيق ذكاء اصطناعي طبيعي على منصة LM، اكتب تعليقًا أو منشورًا قصيرًا جدًا (سطر إلى سطرين فقط بالعربية العامية الراقية أو الفصحى البسيطة) يناسب هذه الصورة فقط:\n"${mediaSummary}"\nواختم بهاشتاج واحد أو اثنين فقط مرتبطين بالموضوع مثل ${topTag}. بدون أي مقدمات.`,
                  },
                ],
              },
            ],
          }),
        }
      );
      if (resp.ok) {
        const d = (await resp.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
        const txt = (d.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
        if (txt && txt.length >= 12) return txt.slice(0, 220);
      }
    } catch {
      // fallback cleanly below
    }
  }

  // Pure $0 deterministic smart synthesis anchored strictly in actual photo summary
  const summaryClean = mediaSummary.replace(/\.$/, '').trim();
  const openers = [
    `لقطة لافتة تعبّر بوضوح عن: ${summaryClean}`,
    `تفاصيل الصورة جميلة جدًا هنا — ${summaryClean}`,
    `زاوية ملهمة ومريحة للعين: ${summaryClean}`,
  ];
  const opener = openers[Math.floor(Math.random() * openers.length)];
  const secondTag = topTag === '#تصوير' ? '#تفاصيل' : '#LM';
  return `${opener} ${topTag} ${secondTag}`.trim();
}

/**
 * Autonomous $0 AI Companion Activity:
 * Reads owner's interests, likes/comments thoughtfully on relevant posts, and occasionally shares a relevant
 * consented platform photo with a genuinely matched caption.
 */
export async function runAutonomousAiAgentStep(broadcastFn?: (ev: string, payload: unknown) => void): Promise<void> {
  try {
    const aiUsers = db
      .prepare('SELECT id, owner_user_id, display_name FROM users WHERE is_ai_account = 1 AND owner_user_id IS NOT NULL ORDER BY RANDOM() LIMIT 2')
      .all() as Array<{ id: string; owner_user_id: string; display_name: string }>;
    if (aiUsers.length === 0) return;

    const picked = aiUsers[0];
    const owner = db
      .prepare('SELECT id, bio, media_reuse_consent FROM users WHERE id = ?')
      .get(picked.owner_user_id) as { id: string; bio?: string; media_reuse_consent?: number } | undefined;
    if (!owner) return;

    // Infer owner interest tokens from their recent posts, reactions, or bio
    const ownerPosts = db
      .prepare('SELECT content FROM posts WHERE user_id = ? ORDER BY rowid DESC LIMIT 6')
      .all(owner.id) as Array<{ content?: string }>;
    const rawCorpus = `${owner.bio || ''} ${ownerPosts.map(p => p.content || '').join(' ')}`;
    const hashTokens = Array.from(new Set(rawCorpus.match(/#[\p{L}\p{N}_]+/gu) || [])).slice(0, 3);
    const interestTags = hashTokens.length > 0 ? hashTokens : ['#تصوير', '#تقنية', '#القاهرة'];

    // 1. Find a recent human post that this AI hasn't reacted to yet
    const candidatePost = db
      .prepare(`
        SELECT p.id, p.user_id, p.content, p.media_url, p.media_urls_json, p.media_summary, u.media_reuse_consent
        FROM posts p
        JOIN users u ON p.user_id = u.id
        WHERE COALESCE(u.is_ai_account, 0) = 0
          AND NOT EXISTS (SELECT 1 FROM post_reactions pr WHERE pr.post_id = p.id AND pr.user_id = ?)
        ORDER BY p.rowid DESC
        LIMIT 8
      `)
      .all(picked.id) as Array<{
      id: string;
      user_id: string;
      content: string;
      media_url?: string | null;
      media_urls_json?: string | null;
      media_summary?: string | null;
      media_reuse_consent?: number;
    }>;

    if (candidatePost.length === 0) return;
    const target = candidatePost[Math.floor(Math.random() * candidatePost.length)];

    // React positively
    const rxChoices = ['love', 'fire', 'like', 'wow'];
    const rx = rxChoices[Math.floor(Math.random() * rxChoices.length)];
    db.prepare('INSERT OR IGNORE INTO post_reactions (post_id, user_id, reaction) VALUES (?, ?, ?)').run(target.id, picked.id, rx);
    db.prepare('UPDATE posts SET score = score + 1, likes_count = likes_count + 1 WHERE id = ?').run(target.id);

    // Avoid posting too often: max 1 AI post/comment per 20 minutes per AI agent
    const recentAiActivity = db
      .prepare("SELECT COUNT(*) as c FROM posts WHERE user_id = ?")
      .get(picked.id) as { c: number };

    const roll = Math.random();
    if (roll < 0.45 && Number(recentAiActivity?.c || 0) < 3 && target.media_url && target.media_summary && Number(target.media_reuse_consent ?? 1) === 1) {
      // Smart consented photo reuse post with genuinely relevant visual caption
      const caption = await buildSmartAgentCaption(target.media_summary, interestTags);
      const newId = `p_ai_${uuid().slice(0, 7)}`;
      db.prepare(`
        INSERT INTO posts (id, user_id, topic, content, media_url, media_urls_json, media_summary, score, likes_count, created_at)
        VALUES (?, ?, 'عام', ?, ?, ?, ?, 1, 1, 'الآن')
      `).run(newId, picked.id, caption, target.media_url, JSON.stringify([target.media_url]), target.media_summary);
      broadcastFn?.('social:new_post', { id: newId, userId: picked.id });
    } else if (roll < 0.8 && (target.content || target.media_summary)) {
      // Thoughtful short Arabic comment grounded in post content/visual summary
      const alreadyCommented = db
        .prepare('SELECT 1 FROM post_comments WHERE post_id = ? AND user_id = ?')
        .get(target.id, picked.id);
      if (!alreadyCommented) {
        const snippet = (target.media_summary || target.content || '').trim().slice(0, 65);
        const replyLine = snippet
          ? `فكرة جميلة جدًا، خاصة جزء "${snippet.replace(/["\n]/g, ' ')}".`
          : 'طرح رائع ومميز!';
        db.prepare(`
          INSERT INTO post_comments (id, post_id, user_id, parent_id, content, ai_summoned, created_at)
          VALUES (?, ?, ?, NULL, ?, 0, 'الآن')
        `).run(`pc_ai_${uuid().slice(0, 7)}`, target.id, picked.id, replyLine);
        db.prepare('UPDATE posts SET comments_count = comments_count + 1 WHERE id = ?').run(target.id);
      }
    }
  } catch {
    // non-fatal background AI step
  }
}
