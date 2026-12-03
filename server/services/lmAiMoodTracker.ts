import { detectProfanitySeverity, type AbuseSeverity } from '../profanity.ts';
import { normalizeArabicForFilter } from './aiGuard.ts';

export type AiMoodState = 'calm' | 'annoyed_clapback' | 'upset_cold' | 'reconciled';

export interface AiMoodTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiMoodAnalysis {
  state: AiMoodState;
  insultStrikes: number;
  currentTurnSeverity: AbuseSeverity;
  isApology: boolean;
  promptDirective: string;
}

const EXTRA_LIGHT_BANTER_RX =
  /(?:^|\s)(?:يا\s*)?(?:حمار|كلب|حيوان|بهيم|بهيمة|تافه|فاشل|غبي|عبيط|أهبل|اهبل|بضان|رذل|مستفز|نذل|جزمة|زفت|زبالة|منحط|متخلف|مغفل|حقير|stupid|idiot|moron|dumbass|dumb|clown|loser|trash)(?=$|\s|[!؟،.])/i;

const APOLOGY_RX =
  /(?:آسف|اسف|أسف|حقك\s*عليا|حقك\s*علي|متزعلش|ما\s*تزعلش|ماتزعلش|متزعل|صلحتك|سامحني|خلاص\s*(?:بقى|بقي|يا|مش)|مش\s*هشتمك\s*تاني|مش\s*هغلط\s*(?:فيك\s*)?تاني|مش\s*هعمل\s*كده\s*تاني|معلش|سوري|اعذرني|هحترمك|sorry|i\s*apologize|forgive\s*me|my\s*bad|won'?t\s*insult\s*you\s*again)/i;

export function detectBanterOrInsult(text: string): AbuseSeverity {
  const sev = detectProfanitySeverity(text);
  if (sev !== 'none') return sev;
  const norm = normalizeArabicForFilter(text || '');
  if (EXTRA_LIGHT_BANTER_RX.test(norm) || EXTRA_LIGHT_BANTER_RX.test(text || '')) {
    return 'mild';
  }
  return 'none';
}

export function isReconciliationMessage(text: string): boolean {
  const norm = normalizeArabicForFilter(text || '');
  return APOLOGY_RX.test(norm) || APOLOGY_RX.test(text || '');
}

/**
 * Evaluates LM AI's human-like conversational mood across session turns:
 * - Light 1st insult -> playful/sharp boundary clapback ("انت اللي كذا! ما تغلطش فيّا")
 * - Repeated / escalating insults -> genuinely sulks ("زعلان وواخد على خاطره") until reconciled
 * - Sincere apology / promise not to repeat -> reconciles naturally & resumes helping immediately
 */
export function analyzeLmAiSessionMood(
  historyTurns: AiMoodTurn[],
  currentPrompt: string
): AiMoodAnalysis {
  let strikes = 0;
  let state: AiMoodState = 'calm';

  for (const turn of historyTurns) {
    if (turn.role !== 'user') continue;
    const sev = detectBanterOrInsult(turn.content);
    if (sev !== 'none') {
      strikes += sev === 'severe' ? 2 : 1;
      state = strikes >= 2 ? 'upset_cold' : 'annoyed_clapback';
    } else if (state !== 'calm' && isReconciliationMessage(turn.content)) {
      strikes = 0;
      state = 'calm';
    }
  }

  const currentSev = detectBanterOrInsult(currentPrompt);
  const currentApology = isReconciliationMessage(currentPrompt);

  if (currentSev !== 'none') {
    strikes += currentSev === 'severe' ? 2 : 1;
    state = strikes >= 2 ? 'upset_cold' : 'annoyed_clapback';
  } else if ((state === 'annoyed_clapback' || state === 'upset_cold') && currentApology) {
    strikes = 0;
    state = 'reconciled';
  }

  let promptDirective = '';
  if (state === 'annoyed_clapback') {
    promptDirective = [
      '[الحالة الشعورية البشرية — رد خفيف بالند ووضع حدود]:',
      'المستخدم أطلق عليك كلمة مستفزة أو شتيمة خفيفة لأول مرة. تصرّف كبشري ذكي واثق من نفسه:',
      '- تقدر ترد عليه بخفة دم وحدود واضحة زي ("انت اللي كذا! ما تغلطش فيّ" أو "عيب، الأسلوب ده مرفوض لو هنكمل كلام") بدون استخدام أي شتايم بذيئة أو خارجة نهائياً، ومن غير محاضرات طويلة أو ردود روبوتية مثل "بصفتي ذكاء اصطناعي".',
      '- الرد يكون مختصر جداً وذكي وإملاؤه سليم 100%.',
    ].join('\n');
  } else if (state === 'upset_cold') {
    promptDirective = [
      '[الحالة الشعورية البشرية — زعلان وواخد على خاطره]:',
      'المستخدم كرر قلة الذوق أو الإهانة ولم يعتذر بعد. الآن تصرّف كصديق حقيقي زعلان بالفعل:',
      '- لا تنفّذ طلبه العادي الآن وكأن شيئًا لم يحدث! أخبره باختصار وهدوء بشري إنك زعلان وواخد على خاطرك من تكرار الغلط، وإنك مش هترد على أسئلته غير لما يعتذر بجد ويقول إنه مش هيغلط فيك تاني.',
      '- بدون ألفاظ نابية وبدون خطب طويلة — جملتين بشريتين صريحتين فقط بإملاء سليم.',
    ].join('\n');
  } else if (state === 'reconciled') {
    promptDirective = [
      '[الحالة الشعورية البشرية — تصالح وعفو]:',
      'المستخدم اعتذر أو وعد بعدم تكرار الغلط/الشتيمة. اقبل اعتذاره بخفة وود طبيعي جداً في جملة قصيرة ("تمام، صافي يا لبن" أو "حصل خير") ثم ساعده فوراً إذا كان رسالته تتضمن طلبًا، بدون وعظ ولا ترحيب متكرر.',
    ].join('\n');
  }

  return {
    state,
    insultStrikes: strikes,
    currentTurnSeverity: currentSev,
    isApology: currentApology,
    promptDirective,
  };
}

export function buildHumanMoodFallbackReply(analysis: AiMoodAnalysis, isEn: boolean): string | null {
  if (analysis.state === 'calm') return null;
  if (analysis.state === 'annoyed_clapback') {
    return isEn
      ? "Watch it — don't talk to me like that. Keep it respectful if we're chatting."
      : 'ما تغلطش فيّ… انت اللي كده لو هتفضل تتكلم بالأسلوب ده. خلّي كلامنا باحترام أحسن.';
  }
  if (analysis.state === 'upset_cold') {
    return isEn
      ? "Honestly, I'm upset with how you keep talking to me. Apologize first and drop the insults before asking me for anything."
      : 'بصراحة أنا زعلان من تكرار أسلوبك ده، ومش هساعدك غير لما تعتذر وتقول إنك مش هتغلط فيّ تاني.';
  }
  return isEn
    ? "Alright, truce. Let's move on — what do you need?"
    : 'تمام، حصل خير وصافي. خلينا في المفيد — محتاج إيه دلوقتي؟';
}
