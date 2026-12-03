import { v4 as uuid } from 'uuid';
import { db, loadProviderConfig } from '../db.ts';
import { executeScopedAction } from './actions.ts';
import { getAiPermissions, type PendingAiAction, type ScopedToolName } from './permissions.ts';
import { isExplicitWebOrGeneralQuery, isInternalPlatformQuery } from '../webSearch.ts';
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
 * Inspects user's prompt for platform read lookups & actionable user commands.
 * NEVER triggers LM community search when user asks a web, weather, tech, or general question!
 */
export function runPlatformToolPrepass(actorUserId: string, prompt: string): {
  toolContextText: string | null;
  preparedActions: PendingAiAction[];
  autoExecutedSummaries: string[];
} {
  const clean = (prompt || '').trim();
  if (!clean || !actorUserId) return { toolContextText: null, preparedActions: [], autoExecutedSummaries: [] };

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

  const snapshot = buildFullUserPlatformSnapshot(actorUserId);
  if (snapshot) contexts.push(snapshot);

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

  if (perms.auto_execute_actions && preparedActions.length > 0) {
    for (const act of preparedActions) {
      const execOut = executeScopedAction(actorUserId, act);
      act.executed = execOut.ok;
      act.resultMessage = execOut.message;
      autoExecutedSummaries.push(execOut.message);
    }
    contexts.push(`[إجراءات تم تنفيذها تلقائيًا بتفويضك الكامل الآن ✅]:\n${autoExecutedSummaries.join('\n')}`);
  } else if (preparedActions.length > 0) {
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
          model: 'qwen/qwen3.8-27b',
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

/**
 * Full async agentic prepass combining instant SQLite snapshot, FTS5 search, deterministic rules, and multi-step LLM planning.
 */
export async function runSmartPlatformPrepassAsync(actorUserId: string, prompt: string): Promise<{
  toolContextText: string | null;
  preparedActions: PendingAiAction[];
  autoExecutedSummaries: string[];
  platformResults: PlatformSearchCard[];
  permissionPrompt: { autoExecuteEnabled: boolean; ctaLabel: string } | null;
}> {
  const base = runPlatformToolPrepass(actorUserId, prompt);
  const clean = (prompt || '').trim();
  if (!clean || !actorUserId || actorUserId === 'lm_ai') {
    return { ...base, platformResults: [], permissionPrompt: null };
  }

  const perms = getAiPermissions(actorUserId);
  const permissionPrompt = !perms.auto_execute_actions
    ? { autoExecuteEnabled: false, ctaLabel: 'تفعيل الصلاحيات الكاملة' }
    : null;
  const webOrGeneralOnly = isExplicitWebOrGeneralQuery(clean) && !isInternalPlatformQuery(clean);
  if (webOrGeneralOnly) {
    return {
      toolContextText: base.toolContextText,
      preparedActions: [],
      autoExecutedSummaries: [],
      platformResults: [],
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

  const mergedBaseContext = [extraLookupText, base.toolContextText].filter(Boolean).join('\n\n') || null;

  const looksPureReadQuestion =
    /^(?:ممكن\s+تقولي|قولي|مين|إيه|ايه|هل|فين|ازاي|إزاي|كم|احكيلي|وريني)\b/i.test(clean) &&
    !/(?:ابعت|ابعث|أرسل|راسل|انشر|علق|فك|احظر|امسح|احذف|اعمل|خلي|ولد|أنشئ|غير|صالح)/i.test(clean);
  const hasActionSignal = /(?:ابعت|ابعث|أرسل|راسل|كلم|انشر|علق|فك|شيل|ارفع|الغي|احظر|امسح|احذف|اعمل|تابع|فولو|لايك|خلي|ولد|أنشئ|غير|اتصالح|صالح)/i.test(clean);

  if (base.preparedActions.length === 0 && hasActionSignal && !looksPureReadQuestion) {
    const snapshot = mergedBaseContext || buildFullUserPlatformSnapshot(actorUserId);
    const planned = await planStructuredActionsWithLlm(actorUserId, clean, snapshot);
    if (planned.length > 0) {
      if (perms.auto_execute_actions) {
        const autoExec: string[] = [];
        for (const act of planned) {
          const out = executeScopedAction(actorUserId, act);
          act.executed = out.ok;
          act.resultMessage = out.message;
          autoExec.push(out.message);
        }
        return {
          toolContextText: [mergedBaseContext, `[إجراءات تم تنفيذها تلقائيًا بتفويضك الكامل الآن ✅]:\n${autoExec.join('\n')}`]
            .filter(Boolean)
            .join('\n\n'),
          preparedActions: planned,
          autoExecutedSummaries: autoExec,
          platformResults,
          permissionPrompt,
        };
      }
      return {
        toolContextText: [
          mergedBaseContext,
          `[إجراءات جاهزة تنتظر موافقة المستخدم]:\n` + planned.map(a => `• ${a.title} -> ${a.targetLabel}: "${a.previewText}"`).join('\n'),
        ]
          .filter(Boolean)
          .join('\n\n'),
        preparedActions: planned,
        autoExecutedSummaries: [],
        platformResults,
        permissionPrompt,
      };
    }
  }

  return {
    toolContextText: mergedBaseContext,
    preparedActions: base.preparedActions,
    autoExecutedSummaries: base.autoExecutedSummaries,
    platformResults,
    permissionPrompt,
  };
}
