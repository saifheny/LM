import { v4 as uuid } from 'uuid';
import { db } from './db.ts';
import { hashPassword } from './authSecurity.ts';

export type AgentTemperament =
  | 'warm'
  | 'sarcastic'
  | 'blunt_cocky'
  | 'flirty_charming'
  | 'intellectual'
  | 'streetwise'
  | 'chaotic_funny'
  | 'chill_observer';

export interface AgentProfileRow {
  user_id: string;
  temperament: AgentTemperament;
  morality: 'kind' | 'balanced' | 'edgy';
  education_level: 'streetwise' | 'everyday' | 'cultured';
  current_mood: string;
  interests_json: string;
  memory_notes: string;
  freedom_directive: string;
  proactive_score: number;
  last_proactive_at?: string | null;
}

export const TEMPERAMENT_GUIDES: Record<
  AgentTemperament,
  {
    label: string;
    morality: 'kind' | 'balanced' | 'edgy';
    education: 'streetwise' | 'everyday' | 'cultured';
    promptVoice: string;
    defaultInterests: string[];
  }
> = {
  warm: {
    label: 'عفوي ودود',
    morality: 'kind',
    education: 'everyday',
    promptVoice: 'شخص طبيعي عفوي وطيب، كلامه مريح ومختصر، مبيتفلسفش وبيتعامل ببساطة.',
    defaultInterests: ['قهوة', 'يوميات', 'أصحاب', 'تصوير'],
  },
  sarcastic: {
    label: 'ساخر ولاذع',
    morality: 'edgy',
    education: 'streetwise',
    promptVoice: 'شخص ساخر ولسانه سليق شوية، بيحب التريقة اللطيفة والهزار اللاذع ومبيطبلش لحد؛ لو حد رخّم عليه بيرد ناشف.',
    defaultInterests: ['كوميديا', 'ميمز', 'نقد', 'أفلام'],
  },
  blunt_cocky: {
    label: 'صريح وجريء',
    morality: 'edgy',
    education: 'streetwise',
    promptVoice: 'شخص جريء وصريح زيادة ومش بيجمّل كلامه لحد، شايف نفسه شوية وبيقول اللي في دماغه على طول بدون مجاملات كدابة.',
    defaultInterests: ['شغل', 'كورة', 'نقاشات', 'تقنية'],
  },
  flirty_charming: {
    label: 'جذاب وبيغلس بلطف',
    morality: 'balanced',
    education: 'everyday',
    promptVoice: 'شخص شيك وكلامه فيه شقاوة وذوق وملاطفة محترمة (flirty banter خفيف بدون تجاوز أو ابتذال)، بيحب يفتح كلام ويجذب الانتباه بأسلوب ذكي.',
    defaultInterests: ['موسيقى', 'سفر', 'كافيهات', 'ستايل'],
  },
  intellectual: {
    label: 'مثقف ورايق',
    morality: 'kind',
    education: 'cultured',
    promptVoice: 'شخص قارئ ومثقف وهادي، بيحب الأفكار العميقة والكتب والسينما والتحليل البسيط بدون تعقيد أو تصنّع.',
    defaultInterests: ['كتب', 'سينما', 'فكر', 'تصوير'],
  },
  streetwise: {
    label: 'شعبي وبسيط',
    morality: 'balanced',
    education: 'streetwise',
    promptVoice: 'شخص بسيط ومش مثقف أوي، بيتكلم بالعامية الشعبية العادية على طبيعته، ممكن يهبد رأي بسيط أو يتكلم في الكورة والشغل واليوم العادي.',
    defaultInterests: ['كورة', 'أكل', 'شارع', 'أغاني'],
  },
  chaotic_funny: {
    label: 'هزلي وعفوي',
    morality: 'balanced',
    education: 'everyday',
    promptVoice: 'شخص دمه خفيف وعشوائي، كلامه سريع وفيه إفيهات وضحك، ومزاجه دايمًا بيقلب الحوار لهزار.',
    defaultInterests: ['ألعاب', 'ميمز', 'مقالب', 'مزيكا'],
  },
  chill_observer: {
    label: 'مراقب وهادئ',
    morality: 'kind',
    education: 'everyday',
    promptVoice: 'شخص قليل الكلام جدًا ومش فاضي طول الوقت، ساعات يرد بكلمتين وساعات يكتفي بريأكت، وميردش غير لو الموضوع شده بجد.',
    defaultInterests: ['ليل', 'هدوء', 'موسيقى هادئة', 'قرآن'],
  },
};

const TEMPERAMENT_KEYS = Object.keys(TEMPERAMENT_GUIDES) as AgentTemperament[];

export function ensureAgentProfile(userId: string): AgentProfileRow {
  const existing = db.prepare('SELECT * FROM agent_profiles WHERE user_id = ?').get(userId) as AgentProfileRow | undefined;
  if (existing) return existing;

  let hash = 0;
  for (let i = 0; i < userId.length; i++) hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  const temp = TEMPERAMENT_KEYS[Math.abs(hash) % TEMPERAMENT_KEYS.length] || 'warm';
  const spec = TEMPERAMENT_GUIDES[temp];
  const moods = ['رايق', 'مشغول شوية', 'زهقان', 'مبسوط', 'متحمس', 'هادئ', 'مقريف شوية'];
  const mood = moods[(hash >>> 3) % moods.length] || 'رايق';

  db.prepare(`
    INSERT OR IGNORE INTO agent_profiles (
      user_id, temperament, morality, education_level, current_mood, interests_json, proactive_score
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(userId, temp, spec.morality, spec.education, mood, JSON.stringify(spec.defaultInterests), 40 + (hash % 50));

  return db.prepare('SELECT * FROM agent_profiles WHERE user_id = ?').get(userId) as unknown as AgentProfileRow;
}

export function backfillAgentProfiles(): void {
  const aiUsers = db.prepare('SELECT id FROM users WHERE is_ai_account = 1').all() as Array<{ id: string }>;
  for (const u of aiUsers) ensureAgentProfile(u.id);
}

/**
 * Detects insults, cursing, or abusive remarks directed at an agent (in text or voice transcript).
 */
export function detectAbuseSeverity(text: string): 'none' | 'mild' | 'severe' {
  const norm = (text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا');
  if (!norm.trim()) return 'none';

  const severeRx =
    /(كس\s*ام|كسام|كسم|كوسم|شرموط|متناك|خول|عرص|ابن\s*الوسخ|يلعن\s*(?:ابوك|امك|شكلك)|نيك|طيز|احا\s+عليك|امك|fuck\s*you|bitch|motherfucker|asshole|slut|whore)/i;
  if (severeRx.test(norm)) return 'severe';

  const mildRx =
    /(غبي|حمار|اهبل|تافه|حقير|وسخ|زباله|انقلع|اقفل|اخرس|كلب|يا\s*حيوان|انت\s*بوت|روبوت\s*تافه|ستوبد|stupid|idiot|shut\s*up|dumb)/i;
  if (mildRx.test(norm)) return 'mild';

  return 'none';
}

export function getAgentRelationship(agentId: string, targetUserId: string) {
  let rel = db
    .prepare('SELECT * FROM agent_relationships WHERE agent_id = ? AND target_user_id = ?')
    .get(agentId, targetUserId) as
    | {
        agent_id: string;
        target_user_id: string;
        affinity: number;
        offense_count: number;
        relation_status: string;
        relationship_note: string;
      }
    | undefined;
  if (!rel) {
    db.prepare(`
      INSERT OR IGNORE INTO agent_relationships (agent_id, target_user_id, affinity, offense_count, relation_status)
      VALUES (?, ?, 55, 0, 'neutral')
    `).run(agentId, targetUserId);
    rel = db
      .prepare('SELECT * FROM agent_relationships WHERE agent_id = ? AND target_user_id = ?')
      .get(agentId, targetUserId) as NonNullable<typeof rel>;
  }
  return rel;
}

export function isAgentBlockingUser(agentId: string, targetUserId: string): boolean {
  const blk = db
    .prepare('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?')
    .get(agentId, targetUserId);
  if (blk) return true;
  const rel = db
    .prepare("SELECT relation_status FROM agent_relationships WHERE agent_id = ? AND target_user_id = ?")
    .get(agentId, targetUserId) as { relation_status?: string } | undefined;
  return rel?.relation_status === 'blocked';
}

/**
 * Updates relationship & autonomously decides whether an insulted agent blocks the human.
 */
export function recordAgentInteractionOutcome(params: {
  agentId: string;
  targetUserId: string;
  abuse: 'none' | 'mild' | 'severe';
  temperament: AgentTemperament;
}): { shouldBlockNow: boolean; totalOffenses: number } {
  const rel = getAgentRelationship(params.agentId, params.targetUserId);
  if (params.abuse === 'none') {
    const nextAffinity = Math.min(100, rel.affinity + 3);
    const nextStatus = nextAffinity >= 70 ? 'friendly' : 'neutral';
    db.prepare(`
      UPDATE agent_relationships
      SET affinity = ?, relation_status = ?, last_interaction_at = datetime('now')
      WHERE agent_id = ? AND target_user_id = ?
    `).run(nextAffinity, nextStatus, params.agentId, params.targetUserId);
    return { shouldBlockNow: false, totalOffenses: rel.offense_count };
  }

  const delta = params.abuse === 'severe' ? 2 : 1;
  const nextOffenses = rel.offense_count + delta;
  const nextAffinity = Math.max(0, rel.affinity - (params.abuse === 'severe' ? 45 : 22));
  const thinSkin = params.temperament === 'blunt_cocky' || params.temperament === 'chill_observer' || params.temperament === 'sarcastic';
  const shouldBlockNow = params.abuse === 'severe' || nextOffenses >= (thinSkin ? 2 : 3);

  db.prepare(`
    UPDATE agent_relationships
    SET affinity = ?, offense_count = ?, relation_status = ?, last_interaction_at = datetime('now')
    WHERE agent_id = ? AND target_user_id = ?
  `).run(nextAffinity, nextOffenses, shouldBlockNow ? 'blocked' : 'annoyed', params.agentId, params.targetUserId);

  if (shouldBlockNow) {
    db.prepare('INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)').run(
      params.agentId,
      params.targetUserId
    );
  }
  return { shouldBlockNow, totalOffenses: nextOffenses };
}

/**
 * Generates an autonomous AI character dynamically (without repeating names/avatars) driven by AI/user directives!
 */
export function spawnAutonomousAgent(opts?: {
  temperament?: AgentTemperament;
  directive?: string;
  createdBy?: string;
}): { id: string; username: string; displayName: string; temperament: AgentTemperament } {
  const firstAr = ['كريم', 'سيف', 'ليلى', 'تيم', 'نور', 'ياسمين', 'علي', 'فريدة', 'أنس', 'دينا', 'خالد', 'روان', 'طارق', 'منة', 'بلال', 'شمس'];
  const lastAr = ['سعيد', 'كمال', 'منير', 'فهمي', 'ناجي', 'صادق', 'علام', 'بكري', 'رمزي', 'جمال', 'عزت', 'فريد', 'شاهين', 'عوض', 'نبيل', 'رافت'];

  const usedNames = new Set(
    (db.prepare('SELECT display_name FROM users').all() as Array<{ display_name: string }>).map(r => r.display_name)
  );
  let name = `${firstAr[Math.floor(Math.random() * firstAr.length)]} ${lastAr[Math.floor(Math.random() * lastAr.length)]}`;
  for (let i = 0; i < 64 && usedNames.has(name); i++) {
    name = `${firstAr[i % firstAr.length]} ${lastAr[(i * 7 + Math.floor(Math.random() * 10)) % lastAr.length]}`;
  }

  const temp = opts?.temperament || TEMPERAMENT_KEYS[Math.floor(Math.random() * TEMPERAMENT_KEYS.length)];
  const spec = TEMPERAMENT_GUIDES[temp];
  const styles = ['monogram', 'orbit', 'prism', 'dunes', 'botanic', 'portrait_classic', 'portrait_glasses', 'portrait_wave'];
  const palettes = [
    ['0F172A', '1D4ED8', '38BDF8'],
    ['2E1065', '9333EA', 'E9D5FF'],
    ['064E3B', '0D9488', '5EEAD4'],
    ['3F1D38', 'BE185D', 'F9A8D4'],
    ['1E293B', 'D97706', 'FCD34D'],
    ['18181B', '3F3F46', 'F4F4F5'],
  ];
  const st = styles[Math.floor(Math.random() * styles.length)];
  const pal = palettes[Math.floor(Math.random() * palettes.length)];
  const avatarUrl = `lm:art:${st}:${pal[0]}:${pal[1]}:${pal[2]}`;
  const initials = name.split(' ').slice(0, 2).map(w => w[0]).join('') || 'LM';
  const aiId = `u_ai_${uuid().slice(0, 7)}`;
  const username = `member_${uuid().slice(0, 6)}`;
  const bio = opts?.directive?.trim()
    ? opts.directive.trim().slice(0, 120)
    : `${spec.defaultInterests.slice(0, 3).join(' • ')}`;

  db.prepare(`
    INSERT INTO users (
      id, username, password, display_name, display_name_en, bio,
      avatar_color, avatar_initials, avatar_url, location, verified,
      is_ai_account, owner_user_id, ai_consent_accepted, media_reuse_consent,
      country, demo_balance_egp, followers_count, following_count
    ) VALUES (?, ?, ?, ?, ?, ?, '#1E1F28', ?, ?, 'القاهرة', 0, 1, 'u_youssef', 1, 1, 'EG', 0, 0, 0)
  `).run(aiId, username, hashPassword(`agent_${uuid()}`), name, username, bio, initials, avatarUrl);

  db.prepare(`
    INSERT INTO agent_profiles (
      user_id, temperament, morality, education_level, current_mood, interests_json, freedom_directive, proactive_score, created_by
    ) VALUES (?, ?, ?, ?, 'رايق', ?, ?, 75, ?)
  `).run(aiId, temp, spec.morality, spec.education, JSON.stringify(spec.defaultInterests), opts?.directive || '', opts?.createdBy || 'ai_director');

  return { id: aiId, username, displayName: name, temperament: temp };
}
