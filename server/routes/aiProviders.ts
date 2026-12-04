import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { db, loadProviderConfig, saveProviderConfig } from '../db.ts';
import { buildMentionedPlatformAccountsContext, triggerLmAiProactiveCheckIn } from '../aiAgentEngine.ts';
import { runLmAi, streamLmAi } from '../aiGateway.ts';
import {
  executeScopedAction,
  getAiPermissions,
  runSmartPlatformPrepassAsync,
  updateAiPermissions,
  type PendingAiAction,
} from '../aiTools.ts';
import { aiLimiter, transcribeAudioFile } from '../services/common.ts';
import { broadcastToUsers } from '../services/realtime.ts';
import { isExplicitWebOrGeneralQuery } from '../webSearch.ts';
import {
  AuthenticatedRequest,
  extractRequestToken,
  requireAuthenticatedSession,
  validateSafeEndpointUrl,
  verifySessionToken,
} from '../services/requestSecurity.ts';

export const AI_SESSION_MAX_MESSAGES = 30;

const activeAiGenerations = new Map<
  string,
  { assistantMsgId: string; statusText: string; partialText: string; updatedAt: number }
>();

export function getAiSessionUsage(database: typeof db, sessionId?: string | null) {
  if (!sessionId) {
    return { count: 0, max: AI_SESSION_MAX_MESSAGES, limitReached: false };
  }
  const row = database
    .prepare('SELECT COUNT(*) as c FROM ai_messages WHERE session_id = ?')
    .get(sessionId) as { c?: number } | undefined;
  const count = Number(row?.c || 0);
  return {
    count,
    max: AI_SESSION_MAX_MESSAGES,
    limitReached: count >= AI_SESSION_MAX_MESSAGES,
  };
}

export function buildAiHandoffDigest(
  messages: Array<{ role: string; content: string; transcript?: string | null }>,
  title?: string
): string {
  const usable = messages
    .map(m => ({
      role: m.role === 'assistant' ? 'LM AI' : 'أنت',
      text: (m.transcript || m.content || '').replace(/\s+/g, ' ').trim(),
    }))
    .filter(m => m.text && m.text !== 'رسالة صوتية');

  const recentSlice = usable.slice(-6);
  const bullets = recentSlice.map(
    m => `- **${m.role}:** ${m.text.slice(0, 140)}${m.text.length > 140 ? '...' : ''}`
  );
  return [
    `تم استكمال العمل في محادثة جديدة بناءً على الجلسة السابقة${title ? ` (${title})` : ''}.`,
    ...(bullets.length > 0 ? ['', 'أبرز النقاط الأخيرة:', ...bullets] : []),
    '',
    'يمكنك متابعة سؤالك أو مهمتك الآن مباشرة.',
  ].join('\n');
}

export function createAiProvidersRouter(): Router {
  const router = Router();

  // ============================================================
  // LM AI MULTI-PROVIDER GATEWAY & PERSISTENT CONVERSATIONS
  // ============================================================
  router.get('/api/ai/sessions', (req: AuthenticatedRequest, res) => {
    const verified = verifySessionToken(extractRequestToken(req));
    const requestedUserId = String(req.query.userId || '').trim();
    if (!verified) {
      return res.status(401).json({ ok: false, error: 'تسجيل الدخول مطلوب لعرض سجل الذكاء الاصطناعي.' });
    }
    if (requestedUserId && requestedUserId !== verified.userId) {
      return res.status(403).json({ ok: false, error: 'لا يمكنك الوصول إلى محادثات مستخدم آخر.' });
    }
    const rows = db.prepare(
      'SELECT * FROM ai_sessions WHERE user_id = ? ORDER BY updated_at DESC LIMIT 40'
    ).all(verified.userId);
    res.json({ ok: true, sessions: rows });
  });

  router.get('/api/ai/sessions/:id/messages', (req: AuthenticatedRequest, res) => {
    const verified = verifySessionToken(extractRequestToken(req));
    if (!verified) {
      return res.status(401).json({ ok: false, error: 'تسجيل الدخول مطلوب.' });
    }
    const sid = String(req.params.id || '');
    const sess = db.prepare('SELECT user_id FROM ai_sessions WHERE id = ?').get(sid) as { user_id?: string } | undefined;
    if (sess && sess.user_id !== verified.userId) {
      return res.status(403).json({ ok: false, error: 'هذه الجلسة خاصة بمستخدم آخر.' });
    }
    const rows = (
      db.prepare('SELECT * FROM ai_messages WHERE session_id = ? ORDER BY rowid ASC').all(sid) as Array<
        Record<string, unknown>
      >
    ).map(r => {
      let meta: Record<string, unknown> | null = null;
      if (r.meta_json && typeof r.meta_json === 'string') {
        try {
          meta = JSON.parse(r.meta_json) as Record<string, unknown>;
        } catch {
          meta = null;
        }
      }
      return { ...r, meta };
    });
    const usage = getAiSessionUsage(db, sid);
    const pendingGen = activeAiGenerations.get(sid) || null;
    res.json({
      ok: true,
      messages: rows,
      inProgress: Boolean(pendingGen),
      pendingGeneration: pendingGen,
      sessionMessageCount: usage.count,
      sessionMaxMessages: usage.max,
      sessionLimitReached: usage.limitReached,
    });
  });

  router.post('/api/ai/sessions/:id/continue', requireAuthenticatedSession, async (req: AuthenticatedRequest, res) => {
    const oldSid = String(req.params.id || '');
    const sess = db
      .prepare('SELECT id, user_id, title, company_id, model_id FROM ai_sessions WHERE id = ?')
      .get(oldSid) as
      | { id: string; user_id: string; title?: string; company_id?: string; model_id?: string }
      | undefined;

    if (!sess) {
      return res.status(404).json({ ok: false, error: 'الجلسة غير موجودة.' });
    }
    if (sess.user_id !== req.authUserId!) {
      return res.status(403).json({ ok: false, error: 'هذه الجلسة خاصة بمستخدم آخر.' });
    }

    const oldMsgs = db
      .prepare('SELECT role, content, transcript FROM ai_messages WHERE session_id = ? ORDER BY rowid ASC')
      .all(oldSid) as Array<{ role: string; content: string; transcript?: string | null }>;

    const digestText = buildAiHandoffDigest(oldMsgs, sess.title);
    const newSessionId = `ais_${uuid().slice(0, 8)}`;
    const baseTitle = (sess.title || 'محادثة LM AI').replace(/^متابعة:\s*/, '').slice(0, 36);
    const newTitle = `متابعة: ${baseTitle}`;
    const nowIso = new Date().toISOString();

    db.prepare(
      'INSERT INTO ai_sessions (id, user_id, title, company_id, model_id, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(newSessionId, req.authUserId!, newTitle, sess.company_id || 'gemini', sess.model_id || '', nowIso);

    const handoffMsgId = `aim_${uuid().slice(0, 8)}`;
    db.prepare(
      'INSERT INTO ai_messages (id, session_id, role, content, company_id, model_label) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(handoffMsgId, newSessionId, 'assistant', digestText, sess.company_id || 'gemini', sess.model_id || '');

    res.json({
      ok: true,
      newSessionId,
      title: newTitle,
      messages: [
        {
          id: handoffMsgId,
          role: 'assistant' as const,
          content: digestText,
          company_id: sess.company_id || 'gemini',
          model_label: sess.model_id || '',
        },
      ],
      sessionMessageCount: 1,
      sessionMaxMessages: AI_SESSION_MAX_MESSAGES,
      sessionLimitReached: false,
    });
  });

  router.delete('/api/ai/sessions/:id', requireAuthenticatedSession, (req: AuthenticatedRequest, res) => {
    const sid = String(req.params.id || '');
    db.prepare('DELETE FROM ai_sessions WHERE id = ? AND user_id = ?').run(sid, req.authUserId!);
    res.json({ ok: true });
  });

  router.post('/api/ai/chat', aiLimiter, async (req: AuthenticatedRequest, res, next) => {
    try {
    const { userId, prompt, provider, model, sessionId, audioUrl, transcript } = req.body as {
      userId: string;
      prompt?: string;
      provider?: string;
      model?: string;
      sessionId?: string | null;
      audioUrl?: string | null;
      transcript?: string | null;
    };

    if (req.body.source === 'ai_tab' && sessionId) {
      const preUsage = getAiSessionUsage(db, sessionId);
      if (preUsage.limitReached) {
        return res.status(400).json({
          ok: false,
          sessionLimitReached: true,
          sessionMessageCount: preUsage.count,
          sessionMaxMessages: preUsage.max,
          error: 'وصلت هذه المحادثة إلى الحد الأقصى للرسائل. يمكنك المتابعة في محادثة جديدة.',
        });
      }
    }

    let resolvedTranscript = transcript && transcript.trim() ? transcript.trim() : null;
    if (audioUrl && !resolvedTranscript) {
      const tr = await transcribeAudioFile(audioUrl);
      if (tr?.transcript) resolvedTranscript = tr.transcript;
    }

    const effectivePrompt = (prompt || '').trim() || resolvedTranscript || 'مرحبًا';

    // Include recent turns from the active AI session so LM AI remembers conversation history & human mood!
    let sessionHistoryContext: string | undefined;
    let sessionHistoryTurns: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    if (sessionId) {
      const prevRows = db.prepare(
        'SELECT role, content, transcript FROM ai_messages WHERE session_id = ? ORDER BY rowid DESC LIMIT 16'
      ).all(sessionId) as Array<{ role: string; content: string; transcript?: string | null }>;
      if (prevRows.length > 0) {
        const ordered = [...prevRows].reverse();
        sessionHistoryTurns = ordered.map(r => ({
          role: r.role === 'assistant' ? 'assistant' : 'user',
          content: String(r.transcript || r.content || ''),
        }));
        sessionHistoryContext = ordered
          .slice(-10)
          .map(r => `${r.role === 'user' ? 'المستخدم' : 'LM AI'}: ${r.transcript || r.content}`)
          .join('\n');
      }
    }

    const actorUserId = req.authUserId || '';
    const prepass =
      actorUserId && actorUserId !== 'lm_ai'
        ? await runSmartPlatformPrepassAsync(actorUserId, effectivePrompt)
        : null;

    const mentionedAccounts = isExplicitWebOrGeneralQuery(effectivePrompt)
      ? ''
      : buildMentionedPlatformAccountsContext(effectivePrompt);
    const combinedAiCtx =
      [prepass?.toolContextText, mentionedAccounts, sessionHistoryContext || req.body.sharedContext]
        .filter(Boolean)
        .join('\n\n') || undefined;

    const publishExecutionTruth = {
      publishRequested: Boolean(
        prepass?.publishedPosts.length ||
          prepass?.publishBlockedReason ||
          prepass?.preparedActions?.some(a => a.tool === 'publish_post')
      ),
      publishedCount: prepass?.publishedPosts.length || 0,
      publishBlockedReason: prepass?.publishBlockedReason || null,
    };

    const result = await runLmAi({
      ...req.body,
      prompt: effectivePrompt,
      sessionHistory: sessionHistoryTurns,
      sharedContext: combinedAiCtx,
      executionTruth: publishExecutionTruth,
    });

    // Persist AI conversation history automatically for ai_tab sessions (including voice turns!)
    let activeSessionId = sessionId || null;
    let userMsgId: string | null = null;
    if (req.body.source === 'ai_tab' && userId && (effectivePrompt || audioUrl)) {
      const nowIso = new Date().toISOString();
      if (!activeSessionId) {
        activeSessionId = `ais_${uuid().slice(0, 8)}`;
        const title = (resolvedTranscript || effectivePrompt || 'رسالة صوتية').trim().slice(0, 48);
        db.prepare(
          'INSERT INTO ai_sessions (id, user_id, title, company_id, model_id, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(activeSessionId, userId, title, provider || 'gemini', model || '', nowIso);
      } else {
        db.prepare(
          'UPDATE ai_sessions SET company_id = ?, model_id = ?, updated_at = ? WHERE id = ?'
        ).run(provider || 'gemini', model || '', nowIso, activeSessionId);
      }

      userMsgId = `aim_${uuid().slice(0, 8)}`;
      db.prepare(
        'INSERT INTO ai_messages (id, session_id, role, content, audio_url, transcript, company_id, model_label) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        userMsgId,
        activeSessionId,
        'user',
        (prompt || '').trim() || (audioUrl ? 'رسالة صوتية' : effectivePrompt),
        audioUrl || null,
        resolvedTranscript,
        provider || 'gemini',
        model || ''
      );

      const mergedChatSources = [
        ...(result.sources || []),
        ...(prepass?.externalSources || []),
      ].filter((s, i, arr) => arr.findIndex(x => x.url === s.url) === i).slice(0, 6);

      const chatMetaObj = {
        sources: mergedChatSources,
        pendingActions: prepass?.preparedActions || [],
        publishedPosts: prepass?.publishedPosts || [],
        platformResults: prepass?.platformResults || [],
        externalImages: prepass?.externalImages || [],
      };

      db.prepare(
        'INSERT INTO ai_messages (id, session_id, role, content, company_id, model_label, meta_json) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(
        `aim_${uuid().slice(0, 8)}`,
        activeSessionId,
        'assistant',
        result.reply,
        provider || 'gemini',
        result.modelUsed || model || '',
        JSON.stringify(chatMetaObj)
      );
    }

    const mergedChatSourcesOut = [
      ...(result.sources || []),
      ...(prepass?.externalSources || []),
    ].filter((s, i, arr) => arr.findIndex(x => x.url === s.url) === i).slice(0, 6);

    const usage = getAiSessionUsage(db, activeSessionId);
    res.json({
      ...result,
      sources: mergedChatSourcesOut,
      sessionId: activeSessionId,
      userMsgId,
      transcribedPrompt: resolvedTranscript,
      sessionMessageCount: usage.count,
      sessionMaxMessages: usage.max,
      sessionLimitReached: usage.limitReached,
      pendingActions: prepass?.preparedActions || [],
      executedActions: prepass?.autoExecutedSummaries || [],
      publishedPosts: prepass?.publishedPosts || [],
      platformResults: prepass?.platformResults || [],
      externalImages: prepass?.externalImages || [],
      permissionPrompt: prepass?.permissionPrompt || null,
    });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/ai/chat/stream', aiLimiter, async (req: AuthenticatedRequest, res) => {
    const { userId, prompt, provider, model, sessionId, audioUrl, transcript, attachmentUrl, attachmentName } = req.body as {
      userId: string;
      prompt?: string;
      provider?: string;
      model?: string;
      sessionId?: string | null;
      audioUrl?: string | null;
      transcript?: string | null;
      attachmentUrl?: string | null;
      attachmentName?: string | null;
    };

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (obj: Record<string, unknown>) => {
      try {
        if (!res.writableEnded && !res.destroyed) {
          res.write(`data: ${JSON.stringify(obj)}\n\n`);
        }
      } catch {
        // client closed/navigated away -> keep background AI generation running cleanly!
      }
    };

    let activeSessionId: string | null = sessionId || null;
    let userMsgId: string | null = null;
    const isPersistentTabSession = req.body.source === 'ai_tab' && Boolean(userId);
    const pendingGenId = `aim_${uuid().slice(0, 8)}`;

    try {
      if (isPersistentTabSession && activeSessionId) {
        const preUsage = getAiSessionUsage(db, activeSessionId);
        if (preUsage.limitReached) {
          sendEvent({
            type: 'error',
            sessionLimitReached: true,
            sessionMessageCount: preUsage.count,
            sessionMaxMessages: preUsage.max,
            message: 'وصلت هذه المحادثة إلى الحد الأقصى للرسائل. يمكنك المتابعة في محادثة جديدة.',
          });
          if (!res.writableEnded) res.end();
          return;
        }
      }

      let resolvedTranscript = transcript && transcript.trim() ? transcript.trim() : null;
      if (audioUrl && !resolvedTranscript) {
        const tr = await transcribeAudioFile(audioUrl);
        if (tr?.transcript) resolvedTranscript = tr.transcript;
      }

      const safeAiImageUrl =
        attachmentUrl && /^\/uploads\/[^/]+\.(jpg|jpeg|png|webp|gif)$/i.test(attachmentUrl) ? attachmentUrl : null;
      const effectivePrompt = (prompt || '').trim() || resolvedTranscript || (safeAiImageUrl ? 'حلّل هذه الصورة بالتفصيل' : 'مرحبًا');

      let sessionHistoryContext: string | undefined;
      let sessionHistoryTurns: Array<{ role: 'user' | 'assistant'; content: string }> = [];
      if (activeSessionId) {
        const prevRows = db.prepare(
          'SELECT role, content, transcript FROM ai_messages WHERE session_id = ? ORDER BY rowid DESC LIMIT 16'
        ).all(activeSessionId) as Array<{ role: string; content: string; transcript?: string | null }>;
        if (prevRows.length > 0) {
          const ordered = [...prevRows].reverse();
          sessionHistoryTurns = ordered.map(r => ({
            role: r.role === 'assistant' ? 'assistant' : 'user',
            content: String(r.transcript || r.content || ''),
          }));
          sessionHistoryContext = ordered
            .slice(-10)
            .map(r => `${r.role === 'user' ? 'المستخدم' : 'LM AI'}: ${r.transcript || r.content}`)
            .join('\n');
        }
      }

      // Persist session + user prompt BEFORE streaming begins so leaving chat completes answer cleanly
      if (isPersistentTabSession && (effectivePrompt || audioUrl || safeAiImageUrl)) {
        const nowIso = new Date().toISOString();
        if (!activeSessionId) {
          activeSessionId = `ais_${uuid().slice(0, 8)}`;
          const title = (resolvedTranscript || effectivePrompt || 'صورة').trim().slice(0, 48);
          db.prepare(
            'INSERT INTO ai_sessions (id, user_id, title, company_id, model_id, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
          ).run(activeSessionId, userId, title, provider || 'gemini', model || '', nowIso);
        } else {
          db.prepare(
            'UPDATE ai_sessions SET company_id = ?, model_id = ?, updated_at = ? WHERE id = ?'
          ).run(provider || 'gemini', model || '', nowIso, activeSessionId);
        }

        userMsgId = `aim_${uuid().slice(0, 8)}`;
        db.prepare(
          'INSERT INTO ai_messages (id, session_id, role, content, audio_url, transcript, attachment_url, company_id, model_label) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(
          userMsgId,
          activeSessionId,
          'user',
          (prompt || '').trim() || (audioUrl ? 'رسالة صوتية' : effectivePrompt),
          audioUrl || null,
          resolvedTranscript,
          safeAiImageUrl,
          provider || 'gemini',
          model || ''
        );

        activeAiGenerations.set(activeSessionId, {
          assistantMsgId: pendingGenId,
          statusText: 'جارٍ تجهيز الإجابة...',
          partialText: '',
          updatedAt: Date.now(),
        });
        sendEvent({ type: 'session', sessionId: activeSessionId, userMsgId });
      }

      const actorUserId = req.authUserId || '';
      const prepass =
        actorUserId && actorUserId !== 'lm_ai'
          ? await runSmartPlatformPrepassAsync(actorUserId, effectivePrompt)
          : null;

      const mentionedAccounts = isExplicitWebOrGeneralQuery(effectivePrompt)
        ? ''
        : buildMentionedPlatformAccountsContext(effectivePrompt);
      const combinedStreamCtx =
        [prepass?.toolContextText, mentionedAccounts, sessionHistoryContext || req.body.sharedContext]
          .filter(Boolean)
          .join('\n\n') || undefined;

      const streamExecutionTruth = {
        publishRequested: Boolean(
          prepass?.publishedPosts.length ||
            prepass?.publishBlockedReason ||
            prepass?.preparedActions?.some(a => a.tool === 'publish_post')
        ),
        publishedCount: prepass?.publishedPosts.length || 0,
        publishBlockedReason: prepass?.publishBlockedReason || null,
      };

      const result = await streamLmAi(
        {
          ...req.body,
          prompt: effectivePrompt,
          sessionHistory: sessionHistoryTurns,
          attachmentUrl: safeAiImageUrl,
          attachmentName: safeAiImageUrl ? attachmentName : null,
          sharedContext: combinedStreamCtx,
          executionTruth: streamExecutionTruth,
        },
        delta => {
          if (activeSessionId) {
            const cur = activeAiGenerations.get(activeSessionId);
            if (cur) {
              cur.partialText += delta;
              cur.updatedAt = Date.now();
            }
          }
          sendEvent({ type: 'delta', text: delta });
        },
        statusText => {
          if (activeSessionId) {
            const cur = activeAiGenerations.get(activeSessionId);
            if (cur) {
              cur.statusText = statusText;
              cur.updatedAt = Date.now();
            }
          }
          sendEvent({ type: 'status', text: statusText });
        }
      );

      const mergedStreamSources = [
        ...(result.sources || []),
        ...(prepass?.externalSources || []),
      ].filter((s, i, arr) => arr.findIndex(x => x.url === s.url) === i).slice(0, 6);

      const streamMetaObj = {
        sources: mergedStreamSources,
        pendingActions: prepass?.preparedActions || [],
        publishedPosts: prepass?.publishedPosts || [],
        platformResults: prepass?.platformResults || [],
        externalImages: prepass?.externalImages || [],
      };

      if (isPersistentTabSession && activeSessionId) {
        db.prepare(
          'INSERT INTO ai_messages (id, session_id, role, content, company_id, model_label, meta_json) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).run(
          pendingGenId,
          activeSessionId,
          'assistant',
          result.reply,
          provider || 'gemini',
          result.modelUsed || model || '',
          JSON.stringify(streamMetaObj)
        );
        db.prepare('UPDATE ai_sessions SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), activeSessionId);
        activeAiGenerations.delete(activeSessionId);
        if (userId) {
          broadcastToUsers([userId], 'ai:session_updated', {
            sessionId: activeSessionId,
            messageId: pendingGenId,
            status: 'done',
          });
        }
      }

      const streamUsage = getAiSessionUsage(db, activeSessionId);
      sendEvent({
        type: 'done',
        ok: result.ok,
        reply: result.reply,
        providerUsed: result.providerUsed,
        modelUsed: result.modelUsed,
        needsApiKey: result.needsApiKey,
        missingProvider: result.missingProvider,
        sources: mergedStreamSources,
        sessionId: activeSessionId,
        userMsgId,
        transcribedPrompt: resolvedTranscript,
        sessionMessageCount: streamUsage.count,
        sessionMaxMessages: streamUsage.max,
        sessionLimitReached: streamUsage.limitReached,
        pendingActions: prepass?.preparedActions || [],
        executedActions: prepass?.autoExecutedSummaries || [],
        publishedPosts: prepass?.publishedPosts || [],
        platformResults: prepass?.platformResults || [],
        externalImages: prepass?.externalImages || [],
        permissionPrompt: prepass?.permissionPrompt || null,
      });
    } catch (err) {
      if (activeSessionId) activeAiGenerations.delete(activeSessionId);
      sendEvent({
        type: 'error',
        message: err instanceof Error ? err.message : 'تعذر البث المباشر للرد.',
      });
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  // ============================================================
  // LIVE AUTO-UPDATING MODELS DISCOVERY PER COMPANY
  // ============================================================
  const modelCache = new Map<string, { ts: number; models: Array<{ id: string; label: string; tag?: string }> }>();

  function prettifyModelId(raw: string): string {
    const clean = raw.replace(/^models\//, '').split('/').pop() || raw;
    return clean
      .replace(/-latest$/, '')
      .replace(/-\d{8}$/, '')
      .split('-')
      .map(part => {
        if (/^(gpt|o\d|r\d|v\d|xl|pro|mini|lite|nano|flash|ultra|turbo|sonar|grok|qwen)$/i.test(part)) {
          return part.toUpperCase().replace(/^PRO$/, 'Pro').replace(/^MINI$/, 'Mini').replace(/^LITE$/, 'Lite').replace(/^FLASH$/, 'Flash').replace(/^TURBO$/, 'Turbo').replace(/^SONAR$/, 'Sonar').replace(/^GROK$/, 'Grok').replace(/^QWEN$/, 'Qwen');
        }
        return part.charAt(0).toUpperCase() + part.slice(1);
      })
      .join(' ');
  }

  const NON_CHAT_MODEL_RX =
    /image|imagen|banana|tts|lyria|robotics|computer-use|omni|transcribe|embed|whisper|dall-e|moderation|audio|realtime|sora|veo|aqa|bison|gecko|learnlm|vision-only|deep-research/i;

  function scoreTextModelPriority(providerId: string, id: string): number {
    const low = id.toLowerCase();
    if (providerId === 'gemini') {
      const exactRank: Record<string, number> = {
        'gemini-3.8-flash': 1015,
        'gemini-3-flash-preview': 1005,
        'gemini-3.5-flash-lite': 990,
        'gemini-2.5-flash': 985,
        'gemini-4-neon': 980,
        'gemini-4-hydrogen': 970,
        'gemini-4-carbon': 960,
        'gemini-4-argon': 950,
        'gemini-3.7-flash': 940,
        'gemini-3.6-flash': 930,
        'gemini-3.5-flash': 920,
        'gemini-3.1-pro-preview': 900,
        'gemini-3-pro-preview': 890,
        'gemini-2.5-pro': 860,
        'gemini-2.5-flash-lite': 840,
        'gemma-4-31b-it': 810,
        'gemma-4-26b-a4b-it': 800,
        'gemma-3-27b-it': 780,
      };
      if (exactRank[low] !== undefined) return exactRank[low];
      if (low.startsWith('gemini-4')) return 945;
      if (low.startsWith('gemini-3.')) return 870;
      if (low.startsWith('gemini-2.5')) return 830;
      if (low.startsWith('gemma-4')) return 790;
      if (low.startsWith('gemini-2.0')) return 600;
      if (low.startsWith('gemini-1.5')) return 400;
      return 500;
    }
    if (providerId === 'openai') {
      if (/^gpt-5\b/.test(low)) return 1000;
      if (/^gpt-4\.1\b/.test(low)) return 960;
      if (/^o4\b/.test(low)) return 940;
      if (/^o3\b/.test(low)) return 920;
      if (/^gpt-4o\b/.test(low)) return 900;
      if (/^o1\b/.test(low)) return 820;
      return 500;
    }
    if (providerId === 'anthropic') {
      if (low.includes('opus-4')) return 1000;
      if (low.includes('sonnet-4')) return 980;
      if (low.includes('3-7-sonnet')) return 940;
      if (low.includes('3-5-sonnet')) return 900;
      if (low.includes('3-5-haiku')) return 880;
      return 500;
    }
    if (providerId === 'deepseek') {
      if (low.includes('reasoner') || low.includes('r1')) return 1000;
      if (low.includes('chat') || low.includes('v3')) return 960;
      return 500;
    }
    if (providerId === 'xai') {
      if (low.includes('grok-3')) return 1000;
      if (low.includes('grok-2')) return 900;
      return 500;
    }
    return 500;
  }

  function tagForModel(id: string): string | undefined {
    const low = id.toLowerCase();
    if (/3\.8-flash|gpt-5\b|opus-4|grok-3\b|reasoner|sonar-pro/i.test(low)) return 'Latest';
    if (/pro|large|max|4-neon|4-hydrogen/i.test(low)) return 'Flagship';
    if (/flash|mini|lite|haiku|fast|turbo|instant/i.test(low)) return 'Fast';
    if (/o3|o4|r1|thinking/i.test(low)) return 'Reasoning';
    return undefined;
  }

  router.get('/api/providers/:providerId/models', async (req, res) => {
    const providerId = String(req.params.providerId || '').toLowerCase();
    const force = req.query.refresh === '1';
    const cached = modelCache.get(providerId);
    if (!force && cached && Date.now() - cached.ts < 5 * 60 * 1000) {
      return res.json({ ok: true, live: true, models: cached.models });
    }

    const cfg = loadProviderConfig();
    try {
      let models: Array<{ id: string; label: string; tag?: string }> = [];

      if (providerId === 'gemini' && cfg.geminiApiKey) {
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cfg.geminiApiKey)}`,
          { signal: AbortSignal.timeout(5000) }
        );
        if (r.ok) {
          const d = (await r.json()) as { models?: Array<{ name: string; displayName?: string; supportedGenerationMethods?: string[] }> };
          models = (d.models || [])
            .filter(m => {
              const id = m.name.replace(/^models\//, '');
              if (NON_CHAT_MODEL_RX.test(id)) return false;
              if (!/^(gemini|gemma)/i.test(id)) return false;
              if (/-(001|002|exp|latest|preview-\d{2}-\d{2})$/i.test(id) && !/3\.1-pro-preview|3-pro-preview|3-flash-preview/i.test(id)) return false;
              return !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent');
            })
            .map(m => {
              const id = m.name.replace(/^models\//, '');
              return { id, label: m.displayName || prettifyModelId(id), tag: tagForModel(id) };
            })
            .sort((a, b) => scoreTextModelPriority('gemini', b.id) - scoreTextModelPriority('gemini', a.id))
            .slice(0, 18);
        }
      } else if (providerId === 'openrouter') {
        const r = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(5500) });
        if (r.ok) {
          const d = (await r.json()) as { data?: Array<{ id: string; name?: string; created?: number; pricing?: { prompt?: string } }> };
          models = (d.data || [])
            .filter(m => m.id && !NON_CHAT_MODEL_RX.test(m.id))
            .sort((a, b) => Number(b.created || 0) - Number(a.created || 0))
            .slice(0, 60)
            .map(m => ({
              id: m.id,
              label: (m.name || prettifyModelId(m.id)).replace(/^[^:]+:\s*/, ''),
              tag: m.pricing?.prompt === '0' ? 'Free' : tagForModel(m.id),
            }));
        }
      } else if (providerId === 'anthropic' && cfg.anthropicApiKey) {
        const r = await fetch('https://api.anthropic.com/v1/models', {
          headers: { 'x-api-key': cfg.anthropicApiKey, 'anthropic-version': '2023-06-01' },
          signal: AbortSignal.timeout(5000),
        });
        if (r.ok) {
          const d = (await r.json()) as { data?: Array<{ id: string; display_name?: string }> };
          models = (d.data || [])
            .filter(m => !NON_CHAT_MODEL_RX.test(m.id))
            .map(m => ({ id: m.id, label: m.display_name || prettifyModelId(m.id), tag: tagForModel(m.id) }))
            .sort((a, b) => scoreTextModelPriority('anthropic', b.id) - scoreTextModelPriority('anthropic', a.id))
            .slice(0, 20);
        }
      } else if (providerId === 'ollama' && cfg.ollamaUrl) {
        const r = await fetch(`${cfg.ollamaUrl.replace(/\/$/, '')}/api/tags`, { signal: AbortSignal.timeout(3000) });
        if (r.ok) {
          const d = (await r.json()) as { models?: Array<{ name: string }> };
          models = (d.models || []).map(m => ({ id: m.name, label: prettifyModelId(m.name), tag: 'Local' }));
        }
      } else if (providerId === 'cohere' && cfg.cohereApiKey) {
        const r = await fetch('https://api.cohere.com/v1/models?endpoint=chat', {
          headers: { Authorization: `Bearer ${cfg.cohereApiKey}` },
          signal: AbortSignal.timeout(5000),
        });
        if (r.ok) {
          const d = (await r.json()) as { models?: Array<{ name: string }> };
          models = (d.models || [])
            .filter(m => !NON_CHAT_MODEL_RX.test(m.name))
            .map(m => ({ id: m.name, label: prettifyModelId(m.name), tag: tagForModel(m.name) }))
            .slice(0, 15);
        }
      } else {
        const compatList: Record<string, { url: string; key: string }> = {
          openai: { url: 'https://api.openai.com/v1/models', key: cfg.openaiApiKey },
          deepseek: { url: 'https://api.deepseek.com/models', key: cfg.deepseekApiKey },
          xai: { url: 'https://api.x.ai/v1/models', key: cfg.xaiApiKey },
          mistral: { url: 'https://api.mistral.ai/v1/models', key: cfg.mistralApiKey },
          groq: { url: 'https://api.groq.com/openai/v1/models', key: cfg.groqApiKey },
          together: { url: 'https://api.together.xyz/v1/models', key: cfg.togetherApiKey },
        };
        const entry = compatList[providerId];
        if (entry && entry.key) {
          const r = await fetch(entry.url, {
            headers: { Authorization: `Bearer ${entry.key}` },
            signal: AbortSignal.timeout(5000),
          });
          if (r.ok) {
            const d = (await r.json()) as { data?: Array<{ id: string; created?: number }> } | Array<{ id: string; created?: number }>;
            const arr = Array.isArray(d) ? d : (d.data || []);
            models = arr
              .filter(m => m.id && !NON_CHAT_MODEL_RX.test(m.id) && !/ft:|davinci|babbage|curie|ada/i.test(m.id))
              .sort((a, b) => {
                const diff = scoreTextModelPriority(providerId, b.id) - scoreTextModelPriority(providerId, a.id);
                if (diff !== 0) return diff;
                return Number(b.created || 0) - Number(a.created || 0);
              })
              .slice(0, 24)
              .map(m => ({ id: m.id, label: prettifyModelId(m.id), tag: tagForModel(m.id) }));
          }
        }
      }

      if (models.length > 0) {
        modelCache.set(providerId, { ts: Date.now(), models });
        return res.json({ ok: true, live: true, models });
      }
    } catch {
      // gracefully return empty -> frontend falls back to complete curated catalog
    }
    return res.json({ ok: true, live: false, models: [] });
  });

  // ============================================================
  // API HUB
  // ============================================================
  function maskKey(k: string): string {
    if (!k) return '';
    if (k.length <= 8) return '••••••••';
    return `${k.slice(0, 4)}••••••${k.slice(-4)}`;
  }

  router.get('/api/providers', (_req, res) => {
    const cfg = loadProviderConfig();
    res.json({
      ok: true,
      providers: {
        geminiConfigured: Boolean(cfg.geminiApiKey),
        geminiMasked: maskKey(cfg.geminiApiKey),
        openaiConfigured: Boolean(cfg.openaiApiKey),
        openaiMasked: maskKey(cfg.openaiApiKey),
        anthropicConfigured: Boolean(cfg.anthropicApiKey),
        anthropicMasked: maskKey(cfg.anthropicApiKey),
        deepseekConfigured: Boolean(cfg.deepseekApiKey),
        deepseekMasked: maskKey(cfg.deepseekApiKey),
        xaiConfigured: Boolean(cfg.xaiApiKey),
        xaiMasked: maskKey(cfg.xaiApiKey),
        mistralConfigured: Boolean(cfg.mistralApiKey),
        mistralMasked: maskKey(cfg.mistralApiKey),
        groqConfigured: Boolean(cfg.groqApiKey),
        groqMasked: maskKey(cfg.groqApiKey),
        openrouterConfigured: Boolean(cfg.openrouterApiKey),
        openrouterMasked: maskKey(cfg.openrouterApiKey),
        perplexityConfigured: Boolean(cfg.perplexityApiKey),
        perplexityMasked: maskKey(cfg.perplexityApiKey),
        togetherConfigured: Boolean(cfg.togetherApiKey),
        togetherMasked: maskKey(cfg.togetherApiKey),
        cohereConfigured: Boolean(cfg.cohereApiKey),
        cohereMasked: maskKey(cfg.cohereApiKey),
        huggingfaceConfigured: Boolean(cfg.huggingfaceApiKey),
        huggingfaceMasked: maskKey(cfg.huggingfaceApiKey),
        encryptedAtRest: true,
        ollamaUrl: cfg.ollamaUrl,
        livekitUrl: cfg.livekitUrl,
        livekitConfigured: Boolean(cfg.livekitUrl && cfg.livekitApiKey),
        meilisearchUrl: cfg.meilisearchUrl,
        blnkUrl: cfg.blnkUrl,
        matrixUrl: cfg.matrixUrl,
        defaultProvider: cfg.defaultProvider,
        defaultModel: cfg.defaultModel,
      },
    });
  });

  const URL_PROVIDER_KEYS = new Set(['ollamaUrl', 'livekitUrl', 'meilisearchUrl', 'blnkUrl', 'matrixUrl']);

  router.post('/api/providers', requireAuthenticatedSession, (req, res) => {
    const body = (req.body || {}) as Record<string, string>;
    const patch: Record<string, string> = {};
    const allowed = [
      'geminiApiKey', 'openaiApiKey', 'anthropicApiKey', 'deepseekApiKey', 'xaiApiKey',
      'mistralApiKey', 'groqApiKey', 'openrouterApiKey', 'perplexityApiKey', 'togetherApiKey', 'cohereApiKey', 'huggingfaceApiKey',
      'ollamaUrl', 'livekitUrl', 'livekitApiKey', 'livekitApiSecret',
      'meilisearchUrl', 'blnkUrl', 'matrixUrl', 'defaultProvider', 'defaultModel',
    ];
    for (const key of allowed) {
      if (body[key] !== undefined && !String(body[key]).includes('••••')) {
        const val = String(body[key]).trim();
        if (URL_PROVIDER_KEYS.has(key) && val) {
          const checked = validateSafeEndpointUrl(val);
          if (!checked.ok) {
            return res.status(400).json({ ok: false, error: `${key}: ${checked.error}` });
          }
          patch[key] = checked.url;
        } else {
          patch[key] = val;
        }
      }
    }
    saveProviderConfig(patch);
    modelCache.clear();
    res.json({ ok: true, encryptedAtRest: true });
  });

  router.post('/api/providers/test', requireAuthenticatedSession, async (req, res) => {
    const { target } = req.body as { target: string };
    const cfg = loadProviderConfig();
    const start = Date.now();
    try {
      if (target === 'ollama') {
        const checked = validateSafeEndpointUrl(cfg.ollamaUrl);
        if (!checked.ok || !checked.url) return res.status(400).json({ ok: false, detail: checked.ok ? 'أدخل عنوان Ollama أولًا.' : checked.error });
        const r = await fetch(`${checked.url}/api/tags`, { signal: AbortSignal.timeout(3000) });
        const data = (await r.json()) as { models?: Array<{ name: string }> };
        return res.json({ ok: r.ok, latencyMs: Date.now() - start, detail: `Ollama متصل (${data.models?.length || 0} نماذج)` });
      }
      if (target === 'gemini') {
        if (!cfg.geminiApiKey) return res.json({ ok: false, detail: 'أدخل مفتاح Gemini API أولًا.' });
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(8000),
            body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply OK' }] }] }),
          }
        );
        const d = (await r.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>; error?: { message?: string } };
        if (!r.ok) return res.json({ ok: false, latencyMs: Date.now() - start, detail: d.error?.message || `HTTP ${r.status}` });
        const txt = (d.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim() || 'OK';
        return res.json({ ok: true, latencyMs: Date.now() - start, detail: `Gemini متصل (${txt.slice(0, 20)})` });
      }
      if (target === 'openai') {
        if (!cfg.openaiApiKey) return res.json({ ok: false, detail: 'أدخل مفتاح OpenAI API أولًا.' });
        const r = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${cfg.openaiApiKey}` }, signal: AbortSignal.timeout(3500) });
        return res.json({ ok: r.ok, latencyMs: Date.now() - start, detail: r.ok ? 'OpenAI متصل بنجاح' : `HTTP ${r.status}` });
      }
      if (target === 'anthropic') {
        if (!cfg.anthropicApiKey) return res.json({ ok: false, detail: 'أدخل مفتاح Anthropic API أولًا.' });
        const r = await fetch('https://api.anthropic.com/v1/models', {
          headers: { 'x-api-key': cfg.anthropicApiKey, 'anthropic-version': '2023-06-01' },
          signal: AbortSignal.timeout(4000),
        });
        return res.json({ ok: r.ok, latencyMs: Date.now() - start, detail: r.ok ? 'Anthropic Claude متصل بنجاح' : `HTTP ${r.status}` });
      }
      if (target === 'deepseek') {
        if (!cfg.deepseekApiKey) return res.json({ ok: false, detail: 'أدخل مفتاح DeepSeek API أولًا.' });
        const r = await fetch('https://api.deepseek.com/models', { headers: { Authorization: `Bearer ${cfg.deepseekApiKey}` }, signal: AbortSignal.timeout(3500) });
        return res.json({ ok: r.ok, latencyMs: Date.now() - start, detail: r.ok ? 'DeepSeek متصل بنجاح' : `HTTP ${r.status}` });
      }
      if (target === 'xai') {
        if (!cfg.xaiApiKey) return res.json({ ok: false, detail: 'أدخل مفتاح xAI API أولًا.' });
        const r = await fetch('https://api.x.ai/v1/models', { headers: { Authorization: `Bearer ${cfg.xaiApiKey}` }, signal: AbortSignal.timeout(3500) });
        return res.json({ ok: r.ok, latencyMs: Date.now() - start, detail: r.ok ? 'xAI Grok متصل بنجاح' : `HTTP ${r.status}` });
      }
      if (target === 'mistral') {
        if (!cfg.mistralApiKey) return res.json({ ok: false, detail: 'أدخل مفتاح Mistral API أولًا.' });
        const r = await fetch('https://api.mistral.ai/v1/models', { headers: { Authorization: `Bearer ${cfg.mistralApiKey}` }, signal: AbortSignal.timeout(3500) });
        return res.json({ ok: r.ok, latencyMs: Date.now() - start, detail: r.ok ? 'Mistral متصل بنجاح' : `HTTP ${r.status}` });
      }
      if (target === 'openrouter') {
        if (!cfg.openrouterApiKey) return res.json({ ok: false, detail: 'أدخل مفتاح OpenRouter API أولًا.' });
        const r = await fetch('https://openrouter.ai/api/v1/models', { headers: { Authorization: `Bearer ${cfg.openrouterApiKey}` }, signal: AbortSignal.timeout(3500) });
        return res.json({ ok: r.ok, latencyMs: Date.now() - start, detail: r.ok ? 'OpenRouter متصل بنجاح' : `HTTP ${r.status}` });
      }
      if (target === 'groq') {
        if (!cfg.groqApiKey) return res.json({ ok: false, detail: 'أدخل مفتاح Groq API أولًا.' });
        const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${cfg.groqApiKey}` }, signal: AbortSignal.timeout(3500) });
        return res.json({ ok: r.ok, latencyMs: Date.now() - start, detail: r.ok ? 'Groq متصل بنجاح' : `HTTP ${r.status}` });
      }
      if (target === 'perplexity') {
        if (!cfg.perplexityApiKey) return res.json({ ok: false, detail: 'أدخل مفتاح Perplexity API أولًا.' });
        return res.json({ ok: cfg.perplexityApiKey.startsWith('pplx-') || cfg.perplexityApiKey.length > 10, latencyMs: Date.now() - start, detail: 'مفتاح Perplexity مفعّل ومحفوظ مشفرًا' });
      }
      if (target === 'together') {
        if (!cfg.togetherApiKey) return res.json({ ok: false, detail: 'أدخل مفتاح Together AI API أولًا.' });
        const r = await fetch('https://api.together.xyz/v1/models', { headers: { Authorization: `Bearer ${cfg.togetherApiKey}` }, signal: AbortSignal.timeout(3500) });
        return res.json({ ok: r.ok, latencyMs: Date.now() - start, detail: r.ok ? 'Together AI متصل بنجاح' : `HTTP ${r.status}` });
      }
      if (target === 'cohere') {
        if (!cfg.cohereApiKey) return res.json({ ok: false, detail: 'أدخل مفتاح Cohere API أولًا.' });
        const r = await fetch('https://api.cohere.com/v1/models', { headers: { Authorization: `Bearer ${cfg.cohereApiKey}` }, signal: AbortSignal.timeout(3500) });
        return res.json({ ok: r.ok, latencyMs: Date.now() - start, detail: r.ok ? 'Cohere متصل بنجاح' : `HTTP ${r.status}` });
      }
      if (target === 'huggingface') {
        if (!cfg.huggingfaceApiKey) return res.json({ ok: true, latencyMs: Date.now() - start, detail: 'يعمل عبر الوضع الحر المجاني أو أضف Token اختياريًا' });
        const r = await fetch('https://huggingface.co/api/whoami-v2', { headers: { Authorization: `Bearer ${cfg.huggingfaceApiKey}` }, signal: AbortSignal.timeout(3500) });
        return res.json({ ok: r.ok, latencyMs: Date.now() - start, detail: r.ok ? 'Hugging Face متصل بنجاح' : `HTTP ${r.status}` });
      }
      if (target === 'meilisearch' && cfg.meilisearchUrl) {
        const checked = validateSafeEndpointUrl(cfg.meilisearchUrl);
        if (!checked.ok) return res.status(400).json({ ok: false, detail: checked.error });
        const r = await fetch(`${checked.url}/health`, { signal: AbortSignal.timeout(3000) });
        return res.json({ ok: r.ok, latencyMs: Date.now() - start, detail: r.ok ? 'Meilisearch متصل' : `HTTP ${r.status}` });
      }
      if (target === 'matrix' && cfg.matrixUrl) {
        const checked = validateSafeEndpointUrl(cfg.matrixUrl);
        if (!checked.ok) return res.status(400).json({ ok: false, detail: checked.error });
        const r = await fetch(`${checked.url}/_matrix/client/versions`, { signal: AbortSignal.timeout(3000) });
        return res.json({ ok: r.ok, latencyMs: Date.now() - start, detail: r.ok ? 'Matrix متصل' : `HTTP ${r.status}` });
      }
      return res.json({ ok: false, detail: 'أدخل العنوان أو المفتاح أولًا.' });
    } catch (e) {
      return res.json({ ok: false, latencyMs: Date.now() - start, detail: `غير متصل: ${e instanceof Error ? e.message : String(e)}` });
    }
  });

  router.get('/api/ai/permissions', requireAuthenticatedSession, (req: AuthenticatedRequest, res) => {
    const uid = req.authUserId!;
    const row = getAiPermissions(uid);
    res.json({
      ok: true,
      permissions: {
        autoExecuteActions: Boolean(row.auto_execute_actions),
        allowChatSearch: Boolean(row.allow_chat_search),
        allowSendMessages: Boolean(row.allow_send_messages),
        allowPostSocial: Boolean(row.allow_post_social),
        allowComment: Boolean(row.allow_comment),
        allowAgentControl: Boolean(row.allow_agent_control),
      },
    });
  });

  router.post('/api/ai/permissions', requireAuthenticatedSession, async (req: AuthenticatedRequest, res) => {
    const uid = req.authUserId!;
    const b = (req.body || {}) as Record<string, unknown>;
    const row = updateAiPermissions(uid, {
      autoExecuteActions: typeof b.autoExecuteActions === 'boolean' ? b.autoExecuteActions : undefined,
      allowChatSearch: typeof b.allowChatSearch === 'boolean' ? b.allowChatSearch : undefined,
      allowSendMessages: typeof b.allowSendMessages === 'boolean' ? b.allowSendMessages : undefined,
      allowPostSocial: typeof b.allowPostSocial === 'boolean' ? b.allowPostSocial : undefined,
      allowComment: typeof b.allowComment === 'boolean' ? b.allowComment : undefined,
      allowAgentControl: typeof b.allowAgentControl === 'boolean' ? b.allowAgentControl : undefined,
    });
    if (b.autoExecuteActions === true) {
      await triggerLmAiProactiveCheckIn(uid, { immediate: true });
    }
    res.json({
      ok: true,
      permissions: {
        autoExecuteActions: Boolean(row.auto_execute_actions),
        allowChatSearch: Boolean(row.allow_chat_search),
        allowSendMessages: Boolean(row.allow_send_messages),
        allowPostSocial: Boolean(row.allow_post_social),
        allowComment: Boolean(row.allow_comment),
        allowAgentControl: Boolean(row.allow_agent_control),
      },
    });
  });

  router.post('/api/ai/execute-action', requireAuthenticatedSession, (req: AuthenticatedRequest, res) => {
    const uid = req.authUserId!;
    const action = (req.body?.action || req.body) as PendingAiAction | undefined;
    if (!action || !action.tool) {
      return res.status(400).json({ ok: false, error: 'تفاصيل الإجراء مطلوبة.' });
    }
    const out = executeScopedAction(uid, action);
    if (!out.ok) return res.status(403).json({ ok: false, error: out.message });
    res.json({ ok: true, message: out.message, refId: out.refId, publishedPost: out.publishedPost || null });
  });

  router.get('/api/ai/memories', requireAuthenticatedSession, (req: AuthenticatedRequest, res) => {
    const uid = req.authUserId!;
    const rows = db
      .prepare(`
        SELECT m.id, m.agent_id, m.kind, m.memory_text, m.importance, m.created_at,
               COALESCE(u.display_name, m.agent_id) as agent_name
        FROM agent_memories m
        LEFT JOIN users u ON u.id = m.agent_id
        WHERE m.subject_user_id = ?
        ORDER BY m.importance DESC, m.rowid DESC
        LIMIT 30
      `)
      .all(uid) as Array<Record<string, unknown>>;

    res.json({
      ok: true,
      memories: rows.map(r => ({
        id: String(r.id),
        agentId: String(r.agent_id),
        agentName: String(r.agent_name || 'Agent'),
        kind: String(r.kind || 'fact'),
        memoryText: String(r.memory_text || ''),
        importance: Number(r.importance || 5),
        createdAt: String(r.created_at || ''),
      })),
    });
  });

  router.delete('/api/ai/memories/:id', requireAuthenticatedSession, (req: AuthenticatedRequest, res) => {
    const uid = req.authUserId!;
    const memId = String(req.params.id || '');
    db.prepare('DELETE FROM agent_memories WHERE id = ? AND subject_user_id = ?').run(memId, uid);
    res.json({ ok: true });
  });

  return router;
}
