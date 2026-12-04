import { v4 as uuid } from 'uuid';
import { db, loadProviderConfig } from '../db.ts';
import { executeScopedAction, type PublishedPostBubbleSummary } from './actions.ts';
import { getAiPermissions, type PendingAiAction, type ScopedToolName } from './permissions.ts';
import {
  cleanWebSearchTopic,
  isExplicitWebOrGeneralQuery,
  isInternalPlatformQuery,
  searchExternalImagesAndInfo,
  type ExternalWebImage,
  type WebSourceCitation,
} from '../webSearch.ts';
import {
  buildFullUserPlatformSnapshot,
  detectPlatformSearchScope,
  toolListAgents,
  toolSearchMyChats,
  toolSearchPlatform,
  toolSearchPlatformDeepAsync,
  type PlatformSearchCard,
} from './snapshot.ts';

/**
 * Returns true when prompt is strictly a casual greeting, pleasantry, or brief small talk
 * that must NEVER trigger private DM / notification dumps or platform tool search.
 */
export function isCasualGreetingMessage(text: string): boolean {
  const s = (text || '').trim();
  if (!s) return true;
  if (s.length > 90) return false;
  return /^(?:(?:(?:hi+|hello+|hey+)(?:\s+(?:there|man|bro|friend|mate|buddy|everyone|all|ai|assistant))?|yo+|sup|hola|helo+|good\s+(?:morning|afternoon|evening|night)|how\s+are\s+you(?:\s+doing)?|what'?s\s+up|thank\s+you|thanks|ok(?:ay)?|cool|nice|great|bye|goodbye|السلام\s*عليكم(?:\s*ورحمة\s*الله(?:\s*وبركاته)?)?|وعليكم\s*السلام|سلام|أهلا+(?:\s+(?:وسهلا+|بك|بيك))?|اهلا+(?:\s+(?:وسهلا+|بك|بيك))?|مرحبا+|مرحبًا|أهلين|اهلين|هاي|هلو|ازيك|إزيك|ازيكم|عامل\s*(?:ايه|إيه)|عاملة\s*(?:ايه|إيه)|اخبارك|أخبارك(?:\s*(?:ايه|إيه))?|صباح\s*(?:الخير|النور|الفل|الورد)|مساء\s*(?:الخير|النور|الفل|الورد)|شكر[اً]?|تسلم|تمام|الحمد\s*لله)[\s!?.،,:؛~ـ❤️👍✨👋🙏😊🤝]*)+$/i.test(
    s
  );
}

/**
 * Inspects user's prompt for platform read lookups & actionable user commands.
 * NEVER triggers LM community search when user asks a web, weather, tech, casual greeting, or general question!
 */
export function runPlatformToolPrepass(
  actorUserId: string,
  prompt: string,
  options: { deferAutoExecute?: boolean } = {}
): {
  toolContextText: string | null;
  preparedActions: PendingAiAction[];
  autoExecutedSummaries: string[];
} {
  const clean = (prompt || '').trim();
  if (!clean || !actorUserId) return { toolContextText: null, preparedActions: [], autoExecutedSummaries: [] };

  // Casual greetings ("hello", "hi", "ازيك") NEVER receive DM/notification snapshot dumps!
  if (isCasualGreetingMessage(clean)) {
    return { toolContextText: null, preparedActions: [], autoExecutedSummaries: [] };
  }

  // When query is explicitly about Web search / Weather / World Tech & NOT asking about LM internally:
  // skip LM platform snapshot completely so unrelated community posts ("محمد ريم كامل" etc.) are NEVER cited!
  const webOrGeneralOnly = isExplicitWebOrGeneralQuery(clean) && !isInternalPlatformQuery(clean);
  if (webOrGeneralOnly) {
    return {
      toolContextText:
        '[توجيه السياق — بحث ويب/معلومة عامة]: هذا السؤال موجه للمعرفة الحية والإنترنت أو الطقس. أجب مباشرة ودقيقًا من بيانات الويب والطقس الحية فقط، ولا تذكر أي منشورات أو مستخدمين من مجتمع LM إطلاقًا.',
      preparedActions: [],
      autoExecutedSummaries: [],
    };
  }

  const contexts: string[] = [];
  const preparedActions: PendingAiAction[] = [];
  const autoExecutedSummaries: string[] = [];
  const perms = getAiPermissions(actorUserId);

  const knownUsers = db
    .prepare("SELECT id, display_name, username, is_ai_account FROM users WHERE id != 'lm_ai'")
    .all() as Array<{ id: string; display_name: string; username: string; is_ai_account?: number }>;
  const matchedUser =
    knownUsers.find(
      u =>
        (u.display_name.length >= 3 && clean.includes(u.display_name)) ||
        (u.username.length >= 3 && clean.toLowerCase().includes(u.username.toLowerCase()))
    ) ||
    knownUsers.find(u => {
      const first = (u.display_name || '').trim().split(/\s+/)[0] || '';
      if (first.length < 3) return false;
      return new RegExp(`(?:^|[\\sلـ])${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[\\s،:])`, 'i').test(clean);
    });

  const wantsChatSearch = /(ابحث.*دردش|في الدردشة|المحادثات|رسائل|شات|ابعت\s*ل|ابعث\s*ل|أرسل\s*ل|راسل|كلم\s)/i.test(clean);
  const wantsMusicOrMediaLookup = /(أغنية|اغنية|أغاني|اغاني|موسيقى|تراك|صوت|فويس|مقطع|عمرو\s*دياب|تامر\s*حسني|شيرين|إليسا|اليسا|نانسي|حماقي|تامر\s*عاشور|فيروز|أم\s*كلثوم|اديل|ويكند|اد\s*شيران|تايلور|بيلي\s*ايليش)/i.test(clean);
  const hasExternalSearchTarget = /(?:على|في|من|عبر)\s*(?:ال)?(?:إنترنت|انترنت|نت|جوجل|ويب)/i.test(clean);
  const wantsPlatformLookup =
    !hasExternalSearchTarget &&
    (wantsMusicOrMediaLookup ||
      /(?:ابحث\s*(?:في|داخل)?\s*(?:المنصة|المجتمع|نبض|المكتبة|الدردشة)|دور\s*(?:في|عندكم)|هل\s+موجود|موجود\s*(?:عند|في|هنا)|منشور|بوست|تعليق|فيديو|نبض|لايف|بث|حساب|ملف|مريم|يوسف|كريم|نور|عمر|ساهر|ميار|زين|سيرين|الوكلاء|الشخصيات|في المنصة|حظر|بلوك)/i.test(
        clean
      ));
  const wantsAgentsInfo = /(الشخصيات|الوكلاء|agents|الـ\s*ai\s*اللي|توليد شخصي|تحكم\s*في|اللي عملي|عملولي حظر)/i.test(clean);
  const hasPersonalAccountOrFeedCue =
    /(?:إشعار|اشعار|رسا[ئيي]ل|حسابي|ملفي|متابع|أصدقائ|مين\s*(?:بعت|أرسل|ارسل|راسل|كلم|علق|نشر|تابع|عمل|حظر)|إيه\s*(?:الجديد|عندي|آخر)|عندي\s*(?:رسا|اشعار|منشور|كم)|لخص\s*(?:لي\s*)?(?:المحادث|الدردش|المنشور|الإشعار))/i.test(
      clean
    );
  const hasActionVerbCue =
    /(?:ابعت|ابعث|أرسل|راسل|انشر|نشر|علق|فك|شيل|ارفع|الغ[ي]?|احظر|امسح|احذف|اعمل|تابع|فولو|لايك|خلي|ولد|أنشئ|انشئ|اتصالح|صالح)/i.test(
      clean
    );

  const shouldInjectSnapshot =
    isInternalPlatformQuery(clean) ||
    hasPersonalAccountOrFeedCue ||
    hasActionVerbCue ||
    wantsChatSearch ||
    wantsPlatformLookup ||
    wantsAgentsInfo ||
    Boolean(matchedUser);

  if (shouldInjectSnapshot) {
    const snapshot = buildFullUserPlatformSnapshot(actorUserId);
    if (snapshot) contexts.push(snapshot);
  }

  if (wantsChatSearch && perms.allow_chat_search) {
    const q =
      matchedUser?.display_name ||
      clean
        .replace(/ابحث لي في الدردشة عندي عن|ابحث في الدردشة عن|في الدردشة عندي|في الخاص|ابعت|ابعث|أرسل|راسل/gi, '')
        .trim()
        .slice(0, 40);
    const chatHit = toolSearchMyChats(actorUserId, q);
    contexts.push(`[نتائج البحث المحدد داخل دردشاتك الخاصة]:\n${chatHit.summaryText}`);
  }

  if (wantsPlatformLookup || matchedUser) {
    const q = matchedUser?.display_name || clean.slice(0, 50);
    const plat = toolSearchPlatform(q);
    contexts.push(`[نتائج البحث العامة في المنصة]:\n${plat.summaryText}`);
  }

  if (wantsAgentsInfo) {
    contexts.push(toolListAgents());
  }

  const commentMatch =
    clean.match(/(?:اكتب|علق|رد|أضف)\s*(?:لها|له|لـ\s*\S+)?\s*تعليق[اً]?\s*(?:و?(?:قول|أقول|تقول|يقول)(?:ها|ه|لها|له)?|نص[هـ]?|ب[ـ:]|:)?\s*["«]?(.+?)["»]?$/i) ||
    clean.match(/(?:تعليق[اً]?\s*(?:على\s*منشور.*?)?(?:وهو|يقول|نص|بـ|:))\s*["«]?(.+?)["»]?$/i);

  const wantsSendDmVerb = /(?:ابعت|ابعث|أرسل|راسل|اكتب\s*(?:لـ?\s*\S+|إلى\s+\S+)|كلم\s+\S+)/i.test(clean);
  const dmMatch = clean.match(
    /(?:ابعت|ابعث|أرسل|راسل|اكتب)\s*(?:لـ\s*|ل|إلى\s+)([^\s:،]+(?:\s+[^\s:،]+)?)\s*(?:في الدردشة|في الشات|على الخاص)?\s*(?:و?(?:قول|أقول|تقول|رسالة|نصها)(?:ها|ه|لها|له)?|:|بـ)?\s*["«]?(.+?)["»]?$/i
  );

  const postMatch = clean.match(/(?:انشر|نشر)\s*(?:لي\s*)?منشور(?:اً|ا)?\s*(?:بيقول|يقول|عن|نص[هـ]?|:)?\s*["«]?(.+?)["»]?$/i);
  const agentSpawnMatch = clean.match(/(?:أنشئ|انشئ|ولد|اعمل|اضف|أضف)\s*(\d+)?\s*(?:شخصي|وكيل|agents?)/i);
  const wantsUnblockAllAi =
    /(?:فك|شيل|ارفع|الغ[ي]?|ألغ[ي]?)\s*(?:ال)?(?:حظر|بلوك).*(?:كل|جميع|الشخصيات|الوكلاء|الكل)/i.test(clean) ||
    /(?:خلي|خليهم).*(?:يفك|يفكوا|يشيل|يشيلوا)\s*(?:ال)?(?:حظر|بلوك)/i.test(clean);
  const wantsUnblockOne = !wantsUnblockAllAi && /(?:فك|شيل|ارفع|الغ[ي]?|ألغ[ي]?)\s*(?:ال)?(?:حظر|بلوك)/i.test(clean);
  const wantsBlockUser = !wantsUnblockOne && !wantsUnblockAllAi && /(?:^|\s)(?:احظر|اعمل حظر|اعمل بلوك|بلوك لـ)/i.test(clean);
  const wantsFollow = /(?:تابع|اعمل فولو|فولو لـ)/i.test(clean);
  const wantsLike = /(?:اعمل لايك|حط لايك|أعجب بـ|تفاعل مع)/i.test(clean);
  const wantsDeleteOwnPost = /(?:احذف|امسح)\s*(?:آخر\s*)?منشور[ي]?/i.test(clean);
  const agentDirectMatch = !agentSpawnMatch && /(?:خلي الشخصيات|وجه الشخصيات|خلي الوكلاء|خلي ساهر|خلي .* ينشر)/i.test(clean);

  if (wantsUnblockAllAi) {
    preparedActions.push({
      id: `act_${uuid().slice(0, 7)}`,
      tool: 'control_agents',
      title: 'توجيه الشخصيات الذكية بالتصالح وفك الحظر',
      description: 'رفع الحظر المفروض من الشخصيات الذكية تجاه حسابك',
      targetLabel: matchedUser?.display_name || 'جميع الشخصيات الذكية',
      previewText: clean.slice(0, 140),
      params: {
        reconcileUserId: actorUserId,
        targetAgentId: matchedUser?.is_ai_account ? matchedUser.id : '',
        directive: clean,
      },
    });
  } else if (wantsUnblockOne && matchedUser) {
    preparedActions.push({
      id: `act_${uuid().slice(0, 7)}`,
      tool: 'unblock_user',
      title: 'فك الحظر عن حساب',
      description: `إلغاء الحظر المرتبط بـ ${matchedUser.display_name}`,
      targetLabel: matchedUser.display_name,
      previewText: `فك الحظر عن ${matchedUser.display_name}`,
      params: { targetUserId: matchedUser.id },
    });
  } else if (wantsBlockUser && matchedUser) {
    preparedActions.push({
      id: `act_${uuid().slice(0, 7)}`,
      tool: 'block_user',
      title: 'حظر حساب باسمك',
      description: `حظر ${matchedUser.display_name}`,
      targetLabel: matchedUser.display_name,
      previewText: `حظر ${matchedUser.display_name}`,
      params: { targetUserId: matchedUser.id },
    });
  } else if (wantsFollow && matchedUser) {
    preparedActions.push({
      id: `act_${uuid().slice(0, 7)}`,
      tool: 'follow_user',
      title: 'متابعة حساب باسمك',
      description: `متابعة ${matchedUser.display_name}`,
      targetLabel: matchedUser.display_name,
      previewText: `متابعة ${matchedUser.display_name}`,
      params: { targetUserId: matchedUser.id },
    });
  } else if (wantsLike && matchedUser) {
    const targetPost = db
      .prepare('SELECT id, content FROM posts WHERE user_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(matchedUser.id) as { id: string; content: string } | undefined;
    if (targetPost) {
      preparedActions.push({
        id: `act_${uuid().slice(0, 7)}`,
        tool: 'react_post',
        title: 'تفاعل مع منشور باسمك',
        description: `إعجاب على منشور ${matchedUser.display_name}`,
        targetLabel: matchedUser.display_name,
        previewText: targetPost.content.slice(0, 90),
        params: { postId: targetPost.id, reaction: 'like' },
      });
    }
  } else if (wantsDeleteOwnPost) {
    const myPost = db
      .prepare('SELECT id, content FROM posts WHERE user_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(actorUserId) as { id: string; content: string } | undefined;
    if (myPost) {
      preparedActions.push({
        id: `act_${uuid().slice(0, 7)}`,
        tool: 'delete_post',
        title: 'حذف آخر منشور لك',
        description: 'حذف منشور من حسابك في المجتمع',
        targetLabel: 'منشورك',
        previewText: myPost.content.slice(0, 90),
        params: { postId: myPost.id },
      });
    }
  }

  if (commentMatch && matchedUser) {
    const plat = toolSearchPlatform(matchedUser.display_name);
    const targetPost = db
      .prepare('SELECT id, content FROM posts WHERE user_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(matchedUser.id) as { id: string; content: string } | undefined;
    const rawMsg = (commentMatch[1] || '')
      .replace(/^(و?(?:قول|أقول|تقول)(?:ها|ه|لها|له)?\s*)/i, '')
      .replace(/وهكذا\.?$/i, '')
      .trim();
    if (targetPost && rawMsg) {
      preparedActions.push({
        id: `act_${uuid().slice(0, 7)}`,
        tool: 'comment_post',
        title: 'كتابة تعليق باسمك',
        description: `التعليق على منشور ${matchedUser.display_name}`,
        targetLabel: matchedUser.display_name,
        previewText: rawMsg,
        params: { postId: targetPost.id || plat.topPostId, commentText: rawMsg },
      });
    }
  } else if (
    !wantsBlockUser &&
    !wantsUnblockOne &&
    !wantsFollow &&
    matchedUser &&
    (wantsSendDmVerb || /(?:وقول|أقول|تقول)(?:ها|ه|لها|له)/i.test(clean))
  ) {
    const recipient = matchedUser;
    const anchor = clean.includes(recipient.display_name)
      ? recipient.display_name
      : (recipient.display_name.split(/\s+/)[0] || recipient.username);
    const idx = clean.indexOf(anchor);
    const afterName = idx >= 0 ? clean.slice(idx + anchor.length) : clean;
    const cleanedTail = afterName
      .replace(/^[\s،:]*(?:في الدردشة|في الشات|على الخاص)?[\s،:]*/i, '')
      .replace(/^(?:و?(?:قول|أقول|تقول)(?:ها|ه|لها|له)?|رسالة(?:\s*تقول)?|نصها|بـ|:)\s*/i, '')
      .replace(/^["«]+|["»]+$/g, '')
      .replace(/وهكذا\.?$/i, '')
      .trim();
    const rawText = cleanedTail || (dmMatch?.[2] || '').replace(/وهكذا\.?$/i, '').trim();
    if (recipient && rawText) {
      preparedActions.push({
        id: `act_${uuid().slice(0, 7)}`,
        tool: 'send_dm',
        title: 'إرسال رسالة دردشة باسمك',
        description: `إرسال رسالة خاصة إلى ${recipient.display_name}`,
        targetLabel: recipient.display_name,
        previewText: rawText,
        params: { targetUserId: recipient.id, messageText: rawText },
      });
    }
  }

  if (postMatch && postMatch[1]?.trim()) {
    const body = postMatch[1].trim().replace(/وهكذا\.?$/i, '').trim();
    if (body) {
      preparedActions.push({
        id: `act_${uuid().slice(0, 7)}`,
        tool: 'publish_post',
        title: 'نشر منشور باسمك',
        description: 'نشر في صفحة المجتمع بحسابك',
        targetLabel: 'المجتمع',
        previewText: body,
        params: { content: body, topic: 'عام' },
      });
    }
  }

  if (agentSpawnMatch || agentDirectMatch) {
    const cnt = agentSpawnMatch ? Number(agentSpawnMatch[1] || 2) : 0;
    preparedActions.push({
      id: `act_${uuid().slice(0, 7)}`,
      tool: 'control_agents',
      title: cnt > 0 ? `توليد ${cnt} شخصيات ذكية مستقلة` : 'توجيه الوكلاء الذكيين',
      description: 'إدارة وتوجيه الشخصيات المستقلة بالمنصة',
      targetLabel: 'وكلاء LM المستقلون',
      previewText: clean.slice(0, 180),
      params: { spawnCount: cnt, directive: clean },
    });
  }

  if (!options.deferAutoExecute && perms.auto_execute_actions && preparedActions.length > 0) {
    for (const act of preparedActions) {
      const execOut = executeScopedAction(actorUserId, act);
      act.executed = execOut.ok;
      act.resultMessage = execOut.message;
      autoExecutedSummaries.push(execOut.message);
    }
    contexts.push(`[إجراءات تم تنفيذها تلقائيًا بتفويضك الكامل الآن ✅]:\n${autoExecutedSummaries.join('\n')}`);
  } else if (!options.deferAutoExecute && preparedActions.length > 0) {
    contexts.push(
      `[إجراءات جاهزة تنتظر موافقة المستخدم (لا تدّعي أنك نفذتها بعد، بل اعرضها عليه بوضوح ليؤكدها بزر التنفيذ)]:\n` +
        preparedActions.map(a => `• ${a.title} -> ${a.targetLabel}: "${a.previewText}"`).join('\n')
    );
  }

  return {
    toolContextText: contexts.length > 0 ? contexts.join('\n\n') : null,
    preparedActions,
    autoExecutedSummaries,
  };
}

/**
 * Multi-step LLM-assisted ReAct planner supporting chained actions (up to 4 sequential steps).
 */
async function planStructuredActionsWithLlm(actorUserId: string, prompt: string, snapshot: string): Promise<PendingAiAction[]> {
  const cfg = loadProviderConfig();
  if (!cfg.groqApiKey && !cfg.openrouterApiKey) return [];

  const plannerPrompt = [
    'أنت مخطط أوامر منصّة LM (تدعم سلسلة خطوات متتالية حتى 4 إجراءات في أمر واحد).',
    'استخرج قائمة الإجراءات المطلوبة بدقة كـ JSON Array فقط بدون أي نص إضافي:',
    '1) {"tool":"send_dm","targetUserId":"...","messageText":"...","targetLabel":"..."}',
    '2) {"tool":"comment_post","postId":"...","commentText":"...","targetLabel":"..."}',
    '3) {"tool":"publish_post","content":"...","topic":"عام","targetLabel":"المجتمع"}',
    '4) {"tool":"react_post","postId":"...","reaction":"like","targetLabel":"..."}',
    '5) {"tool":"follow_user","targetUserId":"...","targetLabel":"..."}',
    '6) {"tool":"unblock_user","targetUserId":"...","targetLabel":"..."}',
    '7) {"tool":"block_user","targetUserId":"...","targetLabel":"..."}',
    '8) {"tool":"delete_post","postId":"...","targetLabel":"منشورك"}',
    '9) {"tool":"control_agents","spawnCount":0,"directive":"...","targetAgentId":"","reconcileUserId":"","targetLabel":"..."}',
    'إذا كان الطلب مجرد سؤال/استفسار بدون أمر تنفيذ واضح أرجع: []',
    'استخدم المعرفات الحقيقية من البيانات التالية فقط:',
    snapshot.slice(0, 2600),
  ].join('\n');

  let raw = '';
  try {
    if (cfg.groqApiKey) {
      const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.groqApiKey}` },
        signal: AbortSignal.timeout(4500),
        body: JSON.stringify({
          model: 'openai/gpt-oss-120b',
          temperature: 0.1,
          max_tokens: 550,
          messages: [
            { role: 'system', content: plannerPrompt },
            { role: 'user', content: prompt },
          ],
        }),
      });
      if (resp.ok) {
        const d = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        raw = (d.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      }
    } else if (cfg.openrouterApiKey) {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.openrouterApiKey}` },
        signal: AbortSignal.timeout(5500),
        body: JSON.stringify({
          model: 'openrouter/free',
          temperature: 0.1,
          max_tokens: 550,
          messages: [
            { role: 'system', content: plannerPrompt },
            { role: 'user', content: prompt },
          ],
        }),
      });
      if (resp.ok) {
        const d = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        raw = (d.choices?.[0]?.message?.content || '').trim();
      }
    }
  } catch {
    return [];
  }

  const jsonMatch = raw.match(/\[[\s\S]*\]/);
  if (!jsonMatch) return [];
  try {
    const parsed = JSON.parse(jsonMatch[0]) as Array<Record<string, unknown>>;
    if (!Array.isArray(parsed)) return [];
    const allowedTools = new Set<ScopedToolName>([
      'send_dm',
      'comment_post',
      'publish_post',
      'react_post',
      'follow_user',
      'unfollow_user',
      'block_user',
      'unblock_user',
      'delete_post',
      'control_agents',
    ]);
    const titleMap: Record<ScopedToolName, string> = {
      send_dm: 'إرسال رسالة باسمك',
      comment_post: 'كتابة تعليق باسمك',
      publish_post: 'نشر منشور باسمك',
      react_post: 'تفاعل باسمك',
      follow_user: 'متابعة حساب باسمك',
      unfollow_user: 'إلغاء متابعة باسمك',
      block_user: 'حظر حساب باسمك',
      unblock_user: 'فك الحظر',
      delete_post: 'حذف منشورك',
      control_agents: 'إدارة وتوجيه الوكلاء',
    };

    const actions: PendingAiAction[] = [];
    for (const item of parsed.slice(0, 4)) {
      const tool = String(item.tool || '') as ScopedToolName;
      if (!allowedTools.has(tool)) continue;
      if (tool === 'control_agents' && item.reconcileUserId) {
        item.reconcileUserId = actorUserId;
      }
      const targetLabel = String(item.targetLabel || 'منصة LM').slice(0, 60);
      const previewText = String(item.messageText || item.commentText || item.content || item.directive || targetLabel).slice(0, 140);
      actions.push({
        id: `act_${uuid().slice(0, 7)}`,
        tool,
        title: titleMap[tool],
        description: `${titleMap[tool]} — ${targetLabel}`,
        targetLabel,
        previewText,
        params: { ...item },
      });
    }
    return actions;
  } catch {
    return [];
  }
}

function cleanCriteriaTopic(raw: string): string {
  return cleanWebSearchTopic(
    raw
      .replace(
        /(?:اختار|اختر|هات|جيب|رشح|ابحث\s*عن|اعرض|انشر|نشر|اكتب)\s*(?:لي\s*)?(?:صورة|صور|منشور|بوست)?/gi,
        ' '
      )
      .replace(
        /(?:من\s*(?:ال)?منصة|داخل\s*(?:ال)?منصة|مطابقة\s*للمعايير|للمعايير|مطابقة|ولو\s*ما\s*فيش|لو\s*مفيش|مكتبة\s*خارجية|افتح\s*مكتبة|من\s*مكتبة|المجتمع|الحساب)/gi,
        ' '
      )
  ).trim();
}

function findPlatformMatchingImageUrl(criteriaQuery: string): {
  url: string;
  sourceLabel: string;
  title: string;
} | null {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[أإآ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[\u064B-\u065F\u0670]/g, '');

  const cleaned = cleanCriteriaTopic(criteriaQuery);
  const tokens = Array.from(
    new Set(
      norm(cleaned)
        .split(/\s+/)
        .filter(t => t.length >= 3)
    )
  ).slice(0, 6);
  if (tokens.length === 0) return null;

  const isImgUrl = (u?: string | null) =>
    Boolean(u && (u.startsWith('/uploads/') || /^https:\/\//i.test(u)) && !/\.(mp4|webm|mov|mp3|wav|m4a)(\?|$)/i.test(u));

  const postRows = db
    .prepare('SELECT id, content, topic, media_summary, media_url FROM posts WHERE media_url IS NOT NULL ORDER BY rowid DESC LIMIT 80')
    .all() as Array<{ id: string; content: string; topic?: string; media_summary?: string | null; media_url?: string | null }>;

  for (const p of postRows) {
    if (!isImgUrl(p.media_url)) continue;
    const hay = norm(`${p.content} ${p.topic || ''} ${p.media_summary || ''}`);
    if (tokens.some(t => hay.includes(t))) {
      return {
        url: String(p.media_url),
        sourceLabel: 'صورة مطابقة من وسائط منصة LM ✓',
        title: String(p.content || p.topic || 'صورة من المنصة').slice(0, 70),
      };
    }
  }

  const vidRows = db
    .prepare('SELECT id, title, description, tags, poster_url FROM short_videos WHERE poster_url IS NOT NULL ORDER BY rowid DESC LIMIT 40')
    .all() as Array<{ id: string; title: string; description?: string | null; tags?: string | null; poster_url?: string | null }>;

  for (const v of vidRows) {
    if (!isImgUrl(v.poster_url)) continue;
    const hay = norm(`${v.title} ${v.description || ''} ${v.tags || ''}`);
    if (tokens.some(t => hay.includes(t))) {
      return {
        url: String(v.poster_url),
        sourceLabel: 'صورة مصغّرة مطابقة من فيديوهات نبض LM ✓',
        title: String(v.title || 'من نبض').slice(0, 70),
      };
    }
  }

  return null;
}

/**
 * Full async agentic prepass combining instant SQLite snapshot, FTS5 search, deterministic rules,
 * platform-first -> external-web media matching, and multi-step LLM planning.
 */
export async function runSmartPlatformPrepassAsync(actorUserId: string, prompt: string): Promise<{
  toolContextText: string | null;
  preparedActions: PendingAiAction[];
  autoExecutedSummaries: string[];
  platformResults: PlatformSearchCard[];
  publishedPosts: PublishedPostBubbleSummary[];
  externalImages: ExternalWebImage[];
  externalSources: WebSourceCitation[];
  permissionPrompt: { autoExecuteEnabled: boolean; ctaLabel: string } | null;
}> {
  const base = runPlatformToolPrepass(actorUserId, prompt, { deferAutoExecute: true });
  const clean = (prompt || '').trim();
  if (!clean || !actorUserId || actorUserId === 'lm_ai' || isCasualGreetingMessage(clean)) {
    return {
      ...base,
      platformResults: [],
      publishedPosts: [],
      externalImages: [],
      externalSources: [],
      permissionPrompt: null,
    };
  }

  const perms = getAiPermissions(actorUserId);
  const permissionPrompt = !perms.auto_execute_actions
    ? { autoExecuteEnabled: false, ctaLabel: 'تفعيل الصلاحيات الكاملة' }
    : null;

  const wantsPublishPost =
    /(?:انشر|نشر|اعمل\s*(?:لي\s*)?(?:منشور|بوست)|اكتب\s*(?:لي\s*)?(?:منشور|بوست).*انشر|منشور\s*جديد)/i.test(clean);
  const wantsMediaOrExternalResearch =
    /(?:اختار|اختر|هات|دور\s*على|ابحث\s*عن).*(?:صورة|صور|مكتبة\s*خارجية|من\s*الإنترنت|من\s*الانترنت|مطابقة)/i.test(
      clean
    ) || /مكتبة\s*خارجية/i.test(clean);

  const webOrGeneralOnly =
    isExplicitWebOrGeneralQuery(clean) &&
    !isInternalPlatformQuery(clean) &&
    !wantsPublishPost &&
    !wantsMediaOrExternalResearch;

  if (webOrGeneralOnly) {
    return {
      toolContextText: base.toolContextText,
      preparedActions: [],
      autoExecutedSummaries: [],
      platformResults: [],
      publishedPosts: [],
      externalImages: [],
      externalSources: [],
      permissionPrompt: null,
    };
  }

  const searchScope = detectPlatformSearchScope(clean);
  const hasExternalSearchTarget = /(?:على|في|من|عبر)\s*(?:ال)?(?:إنترنت|انترنت|نت|جوجل|ويب)/i.test(clean);
  const wantsDeepLookup =
    !hasExternalSearchTarget &&
    /(هل\s+موجود|موجود|ابحث\s*(?:في|داخل)?\s*(?:المنصة|المجتمع|نبض|المكتبة|الدردشة)|دور\s*(?:في|عندكم)|فين|وريني|هات|عندكم|أغنية|اغنية|أغاني|اغاني|موسيقى|المكتبة|فويس|صوت|منشور|بوست|فيديو|نبض|بث|لايف|تعليق|محادثة|دردشة|حساب|عمرو\s*دياب|تامر\s*حسني|شيرين|إليسا|اليسا|نانسي|حماقي|كاظم|فيروز|أم\s*كلثوم|اديل|ويكند)/i.test(
      clean
    );
  const hasMusicIntent = /(أغنية|اغنية|أغاني|اغاني|موسيقى|تراك|المكتبة|عمرو\s*دياب|تامر\s*حسني|شيرين|إليسا|اليسا|نانسي|حماقي|كاظم|فيروز|أم\s*كلثوم|اديل|ويكند|شيران|بيلي\s*ايليش)/i.test(
    clean
  );
  const includeMusicCatalog =
    searchScope === 'library_only' || (searchScope === 'both' && hasMusicIntent);

  let platformResults: PlatformSearchCard[] = [];
  let extraLookupText: string | null = null;
  if (wantsDeepLookup) {
    try {
      const deep = await toolSearchPlatformDeepAsync(actorUserId, clean, {
        allowChatSearch: Boolean(perms.allow_chat_search),
        includeMusicCatalog,
        searchScope,
      });
      platformResults = deep.cards;
      if (deep.summaryText) {
        extraLookupText = `[نتائج البحث الشامل في جميع أجزاء منصة LM]:\n${deep.summaryText}`;
      }
    } catch {
      // ignore deep search error cleanly
    }
  }

  // Platform-first -> External library image & ChatGPT-style organized info fallback
  let selectedMedia: { url: string; sourceLabel: string } | null = null;
  let externalImages: ExternalWebImage[] = [];
  let externalSources: WebSourceCitation[] = [];
  let researchBriefCtx: string | null = null;

  if (wantsPublishPost || wantsMediaOrExternalResearch) {
    const platformImg = findPlatformMatchingImageUrl(clean);
    if (platformImg && !/مكتبة\s*خارجية\s*فقط|من\s*الإنترنت\s*فقط/i.test(clean)) {
      selectedMedia = { url: platformImg.url, sourceLabel: platformImg.sourceLabel };
      researchBriefCtx = `[فحص وسائط المنصة ✓]: تم العثور على صورة مطابقة للمعايير داخل منصة LM ("${platformImg.title}") -> ${platformImg.url}`;
    } else {
      const ext = await searchExternalImagesAndInfo(cleanCriteriaTopic(clean) || clean);
      externalImages = ext.images;
      externalSources = ext.sources;
      if (ext.images[0]) {
        selectedMedia = {
          url: ext.images[0].url,
          sourceLabel: `مكتبة خارجية (${ext.images[0].source})`,
        };
      }
      researchBriefCtx = [
        `[فحص وسائط المنصة]: لم تُعثر صورة مطابقة تمامًا داخل المنصة، فتم فتح المكتبة الخارجية المفتوحة وجلب الوسائط والمعلومات المنظمة:`,
        ext.organizedSummary,
      ]
        .filter(Boolean)
        .join('\n\n');
    }
  }

  const mergedBaseContext = [researchBriefCtx, extraLookupText, base.toolContextText].filter(Boolean).join('\n\n') || null;

  const looksPureReadQuestion =
    /^(?:ممكن\s+تقولي|قولي|مين|إيه|ايه|هل|فين|ازاي|إزاي|كم|احكيلي|وريني)\b/i.test(clean) &&
    !/(?:ابعت|ابعث|أرسل|راسل|انشر|علق|فك|احظر|امسح|احذف|اعمل|خلي|ولد|أنشئ|غير|صالح|اختار\s*صورة)/i.test(clean);
  const hasActionSignal = /(?:ابعت|ابعث|أرسل|راسل|كلم|انشر|نشر|علق|فك|شيل|ارفع|الغي|احظر|امسح|احذف|اعمل|تابع|فولو|لايك|خلي|ولد|أنشئ|غير|اتصالح|صالح)/i.test(clean);

  // Collect any publish_post that ran synchronously inside base or add fallback when post intent is explicit
  const publishedPosts: PublishedPostBubbleSummary[] = [];

  let finalActions: PendingAiAction[] = [...base.preparedActions];
  let finalAutoSummaries: string[] = [...base.autoExecutedSummaries];

  if (finalActions.length === 0 && hasActionSignal && !looksPureReadQuestion) {
    const snapshot = mergedBaseContext || buildFullUserPlatformSnapshot(actorUserId);
    const planned = await planStructuredActionsWithLlm(actorUserId, clean, snapshot);
    finalActions = planned;
  }

  // Deterministic smart fallback when user asks AI to publish a post (even without external LLM planner!)
  if (wantsPublishPost && !finalActions.some(a => a.tool === 'publish_post')) {
    const topicClean = cleanCriteriaTopic(clean) || clean.slice(0, 80);
    const draftContent = selectedMedia
      ? `${topicClean}\n\n#LM #محتوى_جديد`
      : topicClean || 'مشاركة جديدة في مجتمع LM ✨';
    finalActions.push({
      id: `act_${uuid().slice(0, 7)}`,
      tool: 'publish_post',
      title: 'نشر منشور باسمك',
      description: 'نشر في صفحة المجتمع بحسابك',
      targetLabel: 'المجتمع',
      previewText: draftContent.slice(0, 140),
      params: {
        content: draftContent,
        topic: 'عام',
        ...(selectedMedia ? { mediaUrl: selectedMedia.url, mediaSourceLabel: selectedMedia.sourceLabel } : {}),
      },
    });
  }

  // Ensure every publish_post action receives verified chosen media if not already attached
  if (selectedMedia) {
    finalActions = finalActions.map(act =>
      act.tool === 'publish_post' && !act.params.mediaUrl
        ? {
            ...act,
            params: {
              ...act.params,
              mediaUrl: selectedMedia!.url,
              mediaSourceLabel: selectedMedia!.sourceLabel,
            },
          }
        : act
    );
  }

  // Execute auto-authorized actions (or re-run freshly added ones when permissions allow auto execution)
  if (perms.auto_execute_actions && finalActions.length > 0) {
    const autoExec: string[] = [];
    for (const act of finalActions) {
      if (!act.executed) {
        const out = executeScopedAction(actorUserId, act);
        act.executed = out.ok;
        act.resultMessage = out.message;
        if (out.publishedPost) publishedPosts.push(out.publishedPost);
        autoExec.push(out.message);
      } else if (act.tool === 'publish_post' && act.params.content) {
        // Recover reference when synchronous prepass ran before media attachment
      }
    }
    if (autoExec.length > 0) finalAutoSummaries = Array.from(new Set([...finalAutoSummaries, ...autoExec]));
    return {
      toolContextText: [mergedBaseContext, `[إجراءات تم تنفيذها تلقائيًا بتفويضك الكامل الآن ✅]:\n${finalAutoSummaries.join('\n')}`]
        .filter(Boolean)
        .join('\n\n'),
      preparedActions: finalActions,
      autoExecutedSummaries: finalAutoSummaries,
      platformResults,
      publishedPosts,
      externalImages,
      externalSources,
      permissionPrompt,
    };
  }

  const finalCtx =
    finalActions.length > 0
      ? [
          mergedBaseContext,
          `[إجراءات جاهزة تنتظر موافقة المستخدم]:\n` +
            finalActions.map(a => `• ${a.title} -> ${a.targetLabel}: "${a.previewText}"`).join('\n'),
        ]
          .filter(Boolean)
          .join('\n\n')
      : mergedBaseContext;

  return {
    toolContextText: finalCtx,
    preparedActions: finalActions,
    autoExecutedSummaries: finalAutoSummaries,
    platformResults,
    publishedPosts,
    externalImages,
    externalSources,
    permissionPrompt,
  };
}
