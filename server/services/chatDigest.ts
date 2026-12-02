import { db, loadProviderConfig } from '../db.ts';
import { analyzeSemantics, sanitizeHumanSocialText } from '../semanticNlp.ts';

export interface ConversationDigestResult {
  summaryBullets: string[];
  vibe: {
    mood: 'warm' | 'energetic' | 'focused' | 'debate' | 'calm';
    emoji: string;
    labelAr: string;
    labelEn: string;
  };
  suggestedReplies: string[];
  messageCountAnalyzed: number;
}

export function computeConversationVibe(
  messages: Array<{ content?: string; transcript?: string | null; sender_id?: string }>
): ConversationDigestResult['vibe'] {
  if (messages.length === 0) {
    return { mood: 'calm', emoji: '🌊', labelAr: 'هادئ', labelEn: 'Calm' };
  }
  const blob = messages
    .slice(-10)
    .map(m => `${m.transcript || m.content || ''}`)
    .join(' ');
  const sem = analyzeSemantics(blob);

  if (sem.hasQuestion || sem.tone === 'curious') {
    return { mood: 'focused', emoji: '💡', labelAr: 'نقاش وتساؤلات', labelEn: 'Focused Q&A' };
  }
  if (sem.tone === 'sad') {
    return { mood: 'debate', emoji: '⚡', labelAr: 'جاد ومباشر', labelEn: 'Serious' };
  }
  if (sem.tone === 'excited' || sem.tone === 'funny' || sem.hasJokeOrLaughter || sem.recommendedReaction === 'haha') {
    return { mood: 'energetic', emoji: '🔥', labelAr: 'حماسي ومرح', labelEn: 'Energetic' };
  }
  if (sem.tone === 'happy' || sem.recommendedReaction === 'love') {
    return { mood: 'warm', emoji: '✨', labelAr: 'ودود وإيجابي', labelEn: 'Warm' };
  }
  return { mood: 'calm', emoji: '🌊', labelAr: 'هادئ', labelEn: 'Calm' };
}

export function generateContextualSmartReplies(convId: string, viewerId: string): {
  replies: string[];
  vibe: ConversationDigestResult['vibe'];
} {
  const recent = db
    .prepare(`
      SELECT m.sender_id, m.content, m.transcript, m.msg_type, u.display_name
      FROM messages m LEFT JOIN users u ON m.sender_id = u.id
      WHERE m.conversation_id = ?
      ORDER BY m.rowid DESC LIMIT 10
    `)
    .all(convId) as Array<{
    sender_id: string;
    content?: string;
    transcript?: string | null;
    msg_type?: string;
    display_name?: string;
  }>;

  const vibe = computeConversationVibe(recent);
  const lastPeer = recent.find(r => r.sender_id !== viewerId) || recent[0];
  if (!lastPeer) {
    return {
      vibe,
      replies: ['أهلاً! أخبارك إيه النهاردة؟', 'مساء النور، عندك وقت نتكلم؟', 'طمنّي عامل إيه 👋'],
    };
  }

  const text = (lastPeer.transcript || lastPeer.content || '').trim();
  if (lastPeer.msg_type === 'image') {
    return {
      vibe,
      replies: ['الصورة تحفة بجد! 👌', 'ممتازة جداً، صورتها فين دي؟', 'حلوة أوي ✨'],
    };
  }
  if (lastPeer.msg_type === 'audio') {
    return {
      vibe,
      replies: ['سمعت الفويس، تمام جداً 👍', 'كلام مظبوط، خلينا نكمل على كده', 'فهمت قصدك، هرد عليك بالتفاصيل حالاً'],
    };
  }
  if (/[؟?]|\b(إيه|ايه|فين|امتى|متى|ازاي|إزاي|ليه|هل|ممكن)\b/i.test(text)) {
    return {
      vibe,
      replies: ['أيوه تمام، يناسبك نتكلم دلوقتي؟', 'خليني أراجع وأرد عليك حالاً 👍', 'فكرة كويسة، أقدر أظبطها النهاردة'],
    };
  }
  if (/(شكر|تسلم|حبيبي|ممتاز|جامد|حلو|رائع|برافو)/i.test(text)) {
    return {
      vibe,
      replies: ['حبيبي تسلم ❤️', 'العفو في أي وقت!', 'ربنا يبارك فيك ✨'],
    };
  }
  if (/(موعد|الساعة|بكرة|النهاردة|نتقابل|مشروع|شغل|بث)/i.test(text)) {
    return {
      vibe,
      replies: ['تمام جداً، المعاد ده مناسبني ✓', 'أكيد، هكون جاهز على الوقت ده', 'يلا بينا، ابعتلي التفاصيل'],
    };
  }
  return {
    vibe,
    replies: ['تمام معاك جداً 👍', 'حصل فعلاً، عندك حق', 'جميل جداً، كمل! ✨'],
  };
}

export async function generateConversationDigest(convId: string, viewerId: string): Promise<ConversationDigestResult> {
  const rows = db
    .prepare(`
      SELECT m.sender_id, m.content, m.transcript, m.msg_type, u.display_name
      FROM messages m LEFT JOIN users u ON m.sender_id = u.id
      WHERE m.conversation_id = ? AND m.msg_type IN ('text', 'ai_reply', 'audio', 'image')
      ORDER BY m.rowid DESC LIMIT 32
    `)
    .all(convId) as Array<{
    sender_id: string;
    content?: string;
    transcript?: string | null;
    msg_type?: string;
    display_name?: string;
  }>;

  const chrono = [...rows].reverse();
  const vibe = computeConversationVibe(chrono);
  const { replies } = generateContextualSmartReplies(convId, viewerId);

  if (chrono.length === 0) {
    return {
      summaryBullets: ['المحادثة هادئة ولم تُرسل رسائل نصية بعد.'],
      vibe,
      suggestedReplies: replies,
      messageCountAnalyzed: 0,
    };
  }

  const lines = chrono
    .map(r => {
      const who = r.sender_id === 'lm_ai' ? 'LM AI' : r.display_name || 'عضو';
      const body = (r.transcript || r.content || (r.msg_type === 'image' ? '[صورة]' : '')).trim();
      return `${who}: ${body.slice(0, 140)}`;
    })
    .filter(Boolean);

  const cfg = loadProviderConfig();
  if (cfg.groqApiKey || cfg.openrouterApiKey) {
    try {
      const url = cfg.groqApiKey
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://openrouter.ai/api/v1/chat/completions';
      const key = cfg.groqApiKey || cfg.openrouterApiKey;
      const model = cfg.groqApiKey ? 'qwen/qwen3.8-27b' : 'openrouter/free';

      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(4500),
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_tokens: 260,
          messages: [
            {
              role: 'system',
              content:
                'لخّص المحادثة التالية في 3 نقاط عربية مركّزة ومباشرة جدًا فقط (بدون مقدمات أو markdown معقد). ركّز على: 1) خلاصة الكلام 2) أي مواعيد أو اتفاقات 3) أي أسئلة موجهة للمستخدم.',
            },
            { role: 'user', content: lines.slice(-24).join('\n') },
          ],
        }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const raw = sanitizeHumanSocialText(json.choices?.[0]?.message?.content || '');
        const bullets = raw
          .split(/\n+/)
          .map(l => l.replace(/^[-•*\d.)\s]+/, '').trim())
          .filter(l => l.length >= 6)
          .slice(0, 4);
        if (bullets.length > 0) {
          return {
            summaryBullets: bullets,
            vibe,
            suggestedReplies: replies,
            messageCountAnalyzed: chrono.length,
          };
        }
      }
    } catch {
      // Fall back cleanly to instant semantic extractive digest
    }
  }

  // Deterministic extractive Arabic digest fallback (zero latency, always succeeds!)
  const participants = Array.from(new Set(chrono.map(r => r.display_name).filter(Boolean))).slice(0, 4);
  const questions = chrono.filter(r => /[؟?]/.test(`${r.transcript || r.content || ''}`));
  const latest = chrono[chrono.length - 1];
  const fallbackBullets = [
    `شارك في آخر ${chrono.length} رسالة: ${participants.join('، ') || 'أعضاء المحادثة'}.`,
    questions.length > 0
      ? `أحدث استفسار مطروح: "${(questions[questions.length - 1].transcript || questions[questions.length - 1].content || '').slice(0, 85)}"`
      : 'لا توجد أسئلة معلقة دون إجابة حاليًا.',
    `آخر تحديث من ${latest.display_name || 'عضو'}: "${(latest.transcript || latest.content || '').slice(0, 85)}"`,
  ];

  return {
    summaryBullets: fallbackBullets,
    vibe,
    suggestedReplies: replies,
    messageCountAnalyzed: chrono.length,
  };
}
