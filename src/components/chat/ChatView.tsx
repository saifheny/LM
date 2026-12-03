import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { ChatMessageItem, ConversationItem, Lang, UserProfile, VoiceCallLogItem } from '../../types';
import { LmBrandMark, UserAvatar } from '../shared/LmBrandMark';
import type { CallLaunchRequest } from '../shared/WebRtcCallModal';
import type { SharePayload } from '../shared/ShareSheetModal';
import { useBackLayer, useLayout } from '../../context/LayoutContext';
import { MessageListSkeleton } from '../shared/EmptyState2026';
import { api, apiGet, apiPost, apiUploadFile } from '../../lib/api';
import { t } from '../../lib/i18n';
import { formatChatDateDivider, useRelativeTimeTick } from '../../lib/time';
import { ChatConversationSidebar } from './ChatConversationSidebar';
import { ChatThreadHeader, type FloatingVoiceState } from './ChatThreadHeader';
import { ChatMessageBubble } from './ChatMessageBubble';
import { ChatComposerBar } from './ChatComposerBar';
import { ChatSpotlightMenu } from './ChatSpotlightMenu';
import { ChatHubSheet } from './ChatHubSheet';
import { ChatGroupInfoView } from './ChatGroupInfoView';
import { ChatModalsAndOverlays, ChatNewChatModal } from './ChatModals';

interface ChatViewProps {
  user: UserProfile;
  lang: Lang;
  lastWsEvent: { event: string; payload: unknown; ts: number } | null;
  openConvId?: string | null;
  onConsumedOpenConv?: () => void;
  onOpenProfile?: (userId: string) => void;
  onOpenProfileByUsername?: (username: string) => void;
  onOpenHashtag?: (tag: string) => void;
  onOpenVideo?: (videoId: string) => void;
  onOpenPost?: (postId: string) => void;
  onStartCall?: (req: CallLaunchRequest) => void;
  onShare?: (payload: SharePayload) => void;
  onActiveConvChange?: (convId: string) => void;
}

export function ChatView({
  user,
  lang,
  lastWsEvent,
  openConvId,
  onConsumedOpenConv,
  onOpenProfile,
  onOpenProfileByUsername,
  onOpenHashtag,
  onOpenVideo,
  onOpenPost,
  onStartCall,
  onShare,
  onActiveConvChange,
}: ChatViewProps) {
  const { setComposerFocused, mobileNavExpanded, setMobileNavExpanded, setChatInThread, setBottomDockHidden } =
    useLayout();
  useRelativeTimeTick(30_000);

  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvIdState] = useState<string>(() => {
    try {
      return localStorage.getItem('lm_chat_conv_id') || '';
    } catch {
      return '';
    }
  });
  const [mobileShowList, setMobileShowListState] = useState<boolean>(() => {
    try {
      return localStorage.getItem('lm_chat_in_thread') !== '1';
    } catch {
      return true;
    }
  });
  const [folder, setFolder] = useState<'all' | 'personal' | 'groups' | 'channels' | 'calls'>('all');
  const [callLogs, setCallLogs] = useState<VoiceCallLogItem[]>([]);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [oldestRowId, setOldestRowId] = useState<number | null>(null);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [peerLastReadRowId, setPeerLastReadRowId] = useState<number>(0);
  const skipAutoScrollRef = useRef(false);
  const messagesCacheRef = useRef<Record<string, ChatMessageItem[]>>({});

  const [replyTarget, setReplyTarget] = useState<ChatMessageItem | null>(null);
  const [sharedForAi, setSharedForAi] = useState<ChatMessageItem | null>(null);
  const [invokeAiMode, setInvokeAiMode] = useState(false);
  const [aiVisibility, setAiVisibility] = useState<'public' | 'private'>('public');
  const [editingMsg, setEditingMsg] = useState<ChatMessageItem | null>(null);
  const [prefillDraft, setPrefillDraft] = useState<{ key: number; text: string } | null>(null);

  const [floatingVoice, setFloatingVoice] = useState<FloatingVoiceState | null>(null);
  const floatingAudioElRef = useRef<HTMLAudioElement | null>(null);

  const [hubOpen, setHubOpen] = useState(false);
  const [contextMsg, setContextMsg] = useState<ChatMessageItem | null>(null);
  const [deleteConfirmMsg, setDeleteConfirmMsg] = useState<ChatMessageItem | null>(null);
  const [chatToast, setChatToast] = useState('');

  const [revealedSpoilers, setRevealedSpoilers] = useState<Record<string, boolean>>({});
  const [expandedVideoNote, setExpandedVideoNote] = useState<string | null>(null);
  const [chatLightbox, setChatLightbox] = useState<{ urls: string[]; idx: number } | null>(null);
  const [translations, setTranslations] = useState<Record<string, { text: string; langLabel: string; loading?: boolean }>>(
    {}
  );
  const [quickTranslateMsg, setQuickTranslateMsg] = useState<ChatMessageItem | null>(null);
  const [longPressConv, setLongPressConv] = useState<ConversationItem | null>(null);

  const [newChatOpen, setNewChatOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [followedIds, setFollowedIds] = useState<Set<string>>(() => new Set());
  const [membershipLoading, setMembershipLoading] = useState(false);
  const [aiTypingConvId, setAiTypingConvId] = useState<string | null>(null);

  const [msgSearchOpen, setMsgSearchOpen] = useState(false);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const msgNodeMapRef = useRef<Record<string, HTMLDivElement | null>>({});
  const highlightTimerRef = useRef<number | null>(null);
  const [remoteTypingName, setRemoteTypingName] = useState<string | null>(null);
  const typingClearTimerRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const listScrollRef = useRef(0);
  const scrolledConvRef = useRef<string | null>(null);

  const setActiveConvId = useCallback(
    (cid: string) => {
      setActiveConvIdState(cid);
      onActiveConvChange?.(cid);
      try {
        localStorage.setItem('lm_chat_conv_id', cid);
      } catch {
        // ignore
      }
    },
    [onActiveConvChange]
  );

  const setMobileShowList = useCallback((showList: boolean) => {
    setMobileShowListState(showList);
    try {
      localStorage.setItem('lm_chat_in_thread', showList ? '0' : '1');
    } catch {
      // ignore
    }
  }, []);

  const showChatToast = useCallback((msg: string) => {
    setChatToast(msg);
    window.setTimeout(() => setChatToast(cur => (cur === msg ? '' : cur)), 2400);
  }, []);

  useEffect(() => {
    const onQuickCreate = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tab?: string }>).detail;
      if (detail?.tab === 'chat') {
        setNewChatOpen(true);
      }
    };
    window.addEventListener('lm:quick-create', onQuickCreate);
    return () => window.removeEventListener('lm:quick-create', onQuickCreate);
  }, []);

  useEffect(() => {
    setChatInThread(!mobileShowList);
    return () => setChatInThread(false);
  }, [mobileShowList, setChatInThread]);

  useEffect(() => {
    const el = floatingAudioElRef.current;
    if (!el || !floatingVoice) return;
    const onTime = () => {
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      const pct = dur > 0 ? Math.min(100, (el.currentTime / dur) * 100) : 0;
      setFloatingVoice(prev => (prev ? { ...prev, progressPct: pct, playing: !el.paused } : null));
    };
    const onPause = () => setFloatingVoice(prev => (prev ? { ...prev, playing: false } : null));
    const onPlay = () => setFloatingVoice(prev => (prev ? { ...prev, playing: true } : null));
    const onEnd = () => setFloatingVoice(null);
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('pause', onPause);
    el.addEventListener('play', onPlay);
    el.addEventListener('ended', onEnd);
    return () => {
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('ended', onEnd);
    };
  }, [floatingVoice?.msgId]);

  const loadConversations = useCallback(async () => {
    const res = await apiGet<{ ok: boolean; conversations: ConversationItem[] }>(`/api/conversations?userId=${user.id}`);
    setConversations(res.conversations);
    setActiveConvIdState(prev =>
      res.conversations.some(c => c.id === prev) ? prev : res.conversations[0]?.id || ''
    );
  }, [user.id]);

  const loadCalls = useCallback(async () => {
    try {
      const res = await apiGet<{ ok: boolean; calls: VoiceCallLogItem[] }>(`/api/calls?userId=${user.id}`);
      setCallLogs(res.calls || []);
    } catch {
      // ignore
    }
  }, [user.id]);

  const loadMessages = useCallback(
    async (convId: string, showLoader = false) => {
      const cached = messagesCacheRef.current[convId];
      if (showLoader && !cached) {
        setMessages([]);
        setLoadingMessages(true);
      } else if (showLoader && cached) {
        setMessages(cached);
      }
      try {
        const res = await apiGet<{
          ok: boolean;
          messages: ChatMessageItem[];
          hasMore?: boolean;
          oldestRowId?: number | null;
          peerLastReadRowId?: number;
        }>(`/api/conversations/${convId}/messages?userId=${encodeURIComponent(user.id)}&limit=50`);
        messagesCacheRef.current[convId] = res.messages;
        setMessages(res.messages);
        setHasMoreMessages(Boolean(res.hasMore));
        setOldestRowId(typeof res.oldestRowId === 'number' ? res.oldestRowId : null);
        setPeerLastReadRowId(Number(res.peerLastReadRowId || 0));
      } catch {
        setMessages(cached || []);
      } finally {
        setLoadingMessages(false);
      }
    },
    [user.id]
  );

  const loadOlderMessages = useCallback(async () => {
    if (!activeConvId || !oldestRowId || loadingOlderMessages) return;
    setLoadingOlderMessages(true);
    try {
      const res = await apiGet<{
        ok: boolean;
        messages: ChatMessageItem[];
        hasMore?: boolean;
        oldestRowId?: number | null;
      }>(
        `/api/conversations/${activeConvId}/messages?userId=${encodeURIComponent(user.id)}&beforeRowId=${oldestRowId}&limit=50`
      );
      if (res.messages?.length) {
        skipAutoScrollRef.current = true;
        setMessages(prev => {
          const seen = new Set(prev.map(m => m.id));
          const older = res.messages.filter(m => !seen.has(m.id));
          return [...older, ...prev];
        });
      }
      setHasMoreMessages(Boolean(res.hasMore));
      setOldestRowId(typeof res.oldestRowId === 'number' ? res.oldestRowId : null);
    } catch {
      // ignore
    } finally {
      setLoadingOlderMessages(false);
    }
  }, [activeConvId, oldestRowId, loadingOlderMessages, user.id]);

  useEffect(() => {
    loadConversations();
    loadCalls();
    apiGet<{ ok: boolean; followingList?: UserProfile[] }>(`/api/users/${user.id}/profile?viewerId=${user.id}`)
      .then(r => setFollowedIds(new Set((r.followingList || []).map(u => u.id))))
      .catch(() => {});
  }, [loadConversations, loadCalls, user.id]);

  const toggleFollowUser = useCallback(
    async (targetId: string) => {
      if (!targetId || targetId === user.id) return;
      const was = followedIds.has(targetId);
      setFollowedIds(prev => {
        const next = new Set(prev);
        if (was) next.delete(targetId);
        else next.add(targetId);
        return next;
      });
      try {
        const res = await apiPost<{ ok: boolean; following: boolean }>(`/api/users/${targetId}/follow`, {
          followerId: user.id,
        });
        setFollowedIds(prev => {
          const next = new Set(prev);
          if (res.following) next.add(targetId);
          else next.delete(targetId);
          return next;
        });
        showChatToast(
          res.following ? (lang === 'en' ? 'Followed' : 'تمت المتابعة') : lang === 'en' ? 'Unfollowed' : 'تم إلغاء المتابعة'
        );
      } catch {
        setFollowedIds(prev => {
          const next = new Set(prev);
          if (was) next.add(targetId);
          else next.delete(targetId);
          return next;
        });
      }
    },
    [followedIds, lang, user.id, showChatToast]
  );

  const leaveOrUnsubscribeConv = useCallback(
    async (convId: string, isChannel: boolean) => {
      setMembershipLoading(true);
      try {
        await apiPost(`/api/conversations/${convId}/leave`, { userId: user.id });
        await loadConversations();
        showChatToast(isChannel ? 'تم إلغاء الاشتراك من القناة' : 'غادرت المجموعة');
        setHubOpen(false);
      } finally {
        setMembershipLoading(false);
      }
    },
    [user.id, loadConversations, showChatToast]
  );

  const joinOrSubscribeConv = useCallback(
    async (convId: string, isChannel: boolean) => {
      setMembershipLoading(true);
      try {
        await apiPost(`/api/conversations/${convId}/join`, { userId: user.id });
        await loadConversations();
        showChatToast(isChannel ? 'تم الاشتراك بنجاح' : 'تم الانضمام للمجموعة');
      } finally {
        setMembershipLoading(false);
      }
    },
    [user.id, loadConversations, showChatToast]
  );

  useEffect(() => {
    if (folder === 'calls') loadCalls();
  }, [folder, loadCalls]);

  useEffect(() => {
    if (openConvId) {
      loadConversations().then(() => {
        setActiveConvId(openConvId);
        setMobileShowList(false);
        onConsumedOpenConv?.();
      });
    }
  }, [openConvId, loadConversations, setActiveConvId, setMobileShowList, onConsumedOpenConv]);

  useEffect(() => {
    if (activeConvId && conversations.some(c => c.id === activeConvId)) {
      loadMessages(activeConvId, true);
      setMsgSearchOpen(false);
      setEditingMsg(null);
      setContextMsg(null);
      setDeleteConfirmMsg(null);
      setReplyTarget(null);
      setSharedForAi(null);
      setHubOpen(false);
    }
  }, [activeConvId, loadMessages]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      if (deleteConfirmMsg) setDeleteConfirmMsg(null);
      else if (contextMsg) setContextMsg(null);
      else if (hubOpen) setHubOpen(false);
      else if (editingMsg) setEditingMsg(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteConfirmMsg, contextMsg, hubOpen, editingMsg]);

  useBackLayer(Boolean(contextMsg), 'chat_ctx', () => setContextMsg(null));
  useBackLayer(hubOpen, 'chat_hub', () => setHubOpen(false));
  useBackLayer(infoOpen, 'chat_info', () => setInfoOpen(false));
  useBackLayer(newChatOpen, 'chat_new', () => setNewChatOpen(false));
  useBackLayer(msgSearchOpen, 'chat_search', () => setMsgSearchOpen(false));
  useBackLayer(
    !mobileShowList && activeConvId !== '' && typeof window !== 'undefined' && window.innerWidth < 1024,
    'chat_thread',
    () => {
      setMobileShowList(true);
      setMobileNavExpanded(false);
    }
  );

  useEffect(() => {
    if (msgSearchOpen) return;
    if (skipAutoScrollRef.current) {
      skipAutoScrollRef.current = false;
      return;
    }
    if (messages.length === 0) {
      scrolledConvRef.current = null;
      return;
    }
    const firstPaint = scrolledConvRef.current !== activeConvId;
    scrolledConvRef.current = activeConvId;
    messagesEndRef.current?.scrollIntoView({ behavior: firstPaint ? 'auto' : 'smooth', block: 'end' });
  }, [messages.length, activeConvId, aiTypingConvId, msgSearchOpen]);

  useEffect(() => {
    if (lastWsEvent?.event === 'chat:message') {
      const payload = lastWsEvent.payload as { conversationId: string };
      if (payload.conversationId === activeConvId) {
        loadMessages(activeConvId);
        setRemoteTypingName(null);
      }
      loadConversations();
    } else if (lastWsEvent?.event === 'chat:read') {
      const payload = lastWsEvent.payload as { conversationId?: string; userId?: string; lastReadRowId?: number };
      if (payload.conversationId === activeConvId && payload.userId && payload.userId !== user.id) {
        setPeerLastReadRowId(prev => Math.max(prev, Number(payload.lastReadRowId || 0)));
      }
    } else if (lastWsEvent?.event === 'presence:update') {
      const payload = lastWsEvent.payload as { userId?: string; isOnline?: boolean };
      if (payload.userId) {
        setConversations(prev =>
          prev.map(c =>
            c.peerUserId === payload.userId
              ? {
                  ...c,
                  isOnline: Boolean(payload.isOnline),
                  onlineText: payload.isOnline
                    ? lang === 'en'
                      ? 'Online now'
                      : 'متصل الآن'
                    : lang === 'en'
                      ? 'Last seen recently'
                      : 'آخر ظهور قريباً',
                }
              : c
          )
        );
      }
    } else if (lastWsEvent?.event === 'call:updated') {
      loadCalls();
    } else if (lastWsEvent?.event === 'chat:typing') {
      const payload = lastWsEvent.payload as { conversationId?: string; userId?: string; displayName?: string };
      if (payload.conversationId === activeConvId && payload.userId && payload.userId !== user.id) {
        setRemoteTypingName(payload.displayName || 'يكتب الآن');
        if (typingClearTimerRef.current) window.clearTimeout(typingClearTimerRef.current);
        typingClearTimerRef.current = window.setTimeout(() => setRemoteTypingName(null), 3200);
      }
    } else if (lastWsEvent?.event === 'chat:ai_typing') {
      const payload = lastWsEvent.payload as { conversationId?: string; typing?: boolean };
      if (payload.conversationId) {
        setAiTypingConvId(payload.typing ? payload.conversationId : null);
      }
    }
  }, [lastWsEvent, activeConvId, user.id, loadMessages, loadConversations, loadCalls, showChatToast]);

  const handleConvListScroll = useCallback(
    (top: number) => {
      const delta = top - listScrollRef.current;
      if (top < 20) setBottomDockHidden(false);
      else if (delta > 10) setBottomDockHidden(true);
      else if (delta < -6) setBottomDockHidden(false);
      listScrollRef.current = top;
    },
    [setBottomDockHidden]
  );

  const translateMessage = useCallback(async (msg: ChatMessageItem, targetCode: string, targetLabel: string) => {
    setContextMsg(null);
    setTranslations(prev => ({ ...prev, [msg.id]: { text: '...', langLabel: targetLabel, loading: true } }));
    try {
      const res = await apiPost<{ ok: boolean; translated: string }>('/api/translate', {
        text: msg.content,
        targetLang: targetCode,
      });
      setTranslations(prev => ({
        ...prev,
        [msg.id]: { text: res.translated, langLabel: targetLabel, loading: false },
      }));
    } catch {
      setTranslations(prev => {
        const next = { ...prev };
        delete next[msg.id];
        return next;
      });
    }
  }, []);

  const activeConv = conversations.find(c => c.id === activeConvId) || conversations[0];

  const startVoiceCall = useCallback(() => {
    if (!activeConv || !onStartCall) return;
    onStartCall({
      targetUserId: activeConv.peerUserId || null,
      targetName: activeConv.title,
      targetInitials: activeConv.title.slice(0, 2),
      targetAvatarUrl: activeConv.avatarUrl,
      callScope: activeConv.type,
      convId: activeConv.id,
    });
  }, [activeConv, onStartCall]);

  const togglePinConversation = useCallback(async (convId: string) => {
    try {
      const res = await apiPost<{ ok: boolean; isPinned: boolean }>(`/api/conversations/${convId}/pin`, {});
      setConversations(prev =>
        prev
          .map(c => (c.id === convId ? { ...c, isPinned: res.isPinned } : c))
          .sort((a, b) => Number(b.isPinned) - Number(a.isPinned))
      );
    } catch {
      // ignore
    }
  }, []);

  const deleteConversationById = useCallback(
    async (convId: string) => {
      try {
        await api(`/api/conversations/${convId}?userId=${encodeURIComponent(user.id)}`, { method: 'DELETE' });
        const nextList = conversations.filter(c => c.id !== convId);
        setConversations(nextList);
        if (activeConvId === convId) {
          if (nextList[0]) setActiveConvId(nextList[0].id);
          else {
            setActiveConvId('');
            setMessages([]);
          }
          setMobileShowList(true);
        }
        showChatToast(lang === 'en' ? 'Conversation deleted' : 'تم حذف المحادثة');
      } catch {
        // ignore
      }
    },
    [conversations, activeConvId, user.id, setActiveConvId, setMobileShowList, showChatToast, lang]
  );

  const jumpToMessage = useCallback((msgId: string) => {
    const node = msgNodeMapRef.current[msgId];
    if (node) node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(msgId);
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMsgId(cur => (cur === msgId ? null : cur));
    }, 2200);
  }, []);

  const registerMsgNode = useCallback((msgId: string, el: HTMLDivElement | null) => {
    msgNodeMapRef.current[msgId] = el;
  }, []);

  const handleSelectReply = useCallback((msg: ChatMessageItem) => {
    setEditingMsg(null);
    setReplyTarget(msg);
    setSharedForAi(null);
    if (msg.senderId === 'lm_ai' || msg.msgType === 'ai_reply') {
      setInvokeAiMode(true);
    }
    if (msg.isAiPrivate) {
      setAiVisibility('private');
    }
  }, []);

  const saveEditedMessage = useCallback(
    async (msgId: string, nextContent: string) => {
      const clean = nextContent.trim();
      if (!clean) return;
      setEditingMsg(null);
      setMessages(prev => prev.map(m => (m.id === msgId ? { ...m, content: clean, isEdited: true } : m)));
      try {
        await api(`/api/messages/${msgId}`, {
          method: 'PATCH',
          body: JSON.stringify({ userId: user.id, content: clean }),
        });
        showChatToast(lang === 'en' ? 'Message edited' : 'تم تعديل الرسالة');
        await loadMessages(activeConvId);
        loadConversations();
      } catch {
        if (activeConvId) loadMessages(activeConvId);
      }
    },
    [user.id, activeConvId, lang, showChatToast, loadMessages, loadConversations]
  );

  const deleteMessage = useCallback(
    async (msgId: string) => {
      setDeleteConfirmMsg(null);
      setContextMsg(null);
      if (editingMsg?.id === msgId) setEditingMsg(null);
      setMessages(prev => prev.filter(m => m.id !== msgId));
      try {
        await api(`/api/messages/${msgId}?userId=${user.id}`, { method: 'DELETE' });
        showChatToast(lang === 'en' ? 'Message deleted' : 'تم حذف الرسالة');
        loadConversations();
      } catch {
        if (activeConvId) loadMessages(activeConvId);
      }
    },
    [editingMsg?.id, user.id, activeConvId, lang, showChatToast, loadMessages, loadConversations]
  );

  const startDirectDmWith = useCallback(
    async (targetUser: UserProfile) => {
      const res = await apiPost<{ ok: boolean; id: string }>('/api/conversations/dm', {
        userId: user.id,
        targetUserId: targetUser.id,
      });
      setNewChatOpen(false);
      await loadConversations();
      setActiveConvId(res.id);
      setMobileShowList(false);
    },
    [user.id, loadConversations, setActiveConvId, setMobileShowList]
  );

  const handleSendText = useCallback(
    async (raw: string) => {
      if (!raw || !activeConvId) return;
      if (editingMsg) {
        await saveEditedMessage(editingMsg.id, raw);
        return;
      }
      const cleaned = raw.replace(/^(\/ai|-ai|\/|-)\s*/i, '').trim() || raw;
      const convTargetId = activeConvId;
      const explicitShared = sharedForAi;
      const activeReply = replyTarget;
      const replyingToAi = Boolean(activeReply && (activeReply.senderId === 'lm_ai' || activeReply.msgType === 'ai_reply'));
      const shouldInvokeAi =
        invokeAiMode ||
        replyingToAi ||
        /^(\/ai|-ai|@lm(?:\s*ai)?|\/)/i.test(raw) ||
        /@(?:lm(?:\s*ai)?|ai)\b/i.test(raw) ||
        Boolean(explicitShared);

      setReplyTarget(null);
      setSharedForAi(null);
      setInvokeAiMode(false);

      const tempId = `tmp_${Date.now()}`;
      const optimisticMsg: ChatMessageItem = {
        id: tempId,
        conversationId: convTargetId,
        senderId: user.id,
        displayName: user.displayName,
        username: user.username,
        avatarColor: user.avatarColor,
        avatarInitials: user.avatarInitials,
        avatarUrl: user.avatarUrl,
        content: cleaned,
        msgType: 'text',
        mediaUrl: null,
        transcript: null,
        isSpoiler: false,
        aiSummoned: shouldInvokeAi,
        replyToId: activeReply?.id || null,
        replySender: activeReply?.displayName || null,
        replyText: activeReply?.content?.slice(0, 80) || null,
        reactions: {},
        aiConsentRef: null,
        createdAt: new Date().toISOString(),
      };
      setMessages(prev => [...prev, optimisticMsg]);
      if (shouldInvokeAi) setAiTypingConvId(convTargetId);

      try {
        const contextSnippet = explicitShared
          ? `${explicitShared.displayName}: ${explicitShared.transcript || explicitShared.content}`
          : activeReply && shouldInvokeAi
            ? `${activeReply.senderId === 'lm_ai' ? 'LM AI (ردك السابق)' : activeReply.displayName}: ${activeReply.transcript || activeReply.content}`
            : undefined;

        await apiPost(`/api/conversations/${convTargetId}/messages`, {
          senderId: user.id,
          content: cleaned,
          msgType: 'text',
          replyToId: activeReply?.id || null,
          replySender: activeReply?.displayName || null,
          replyText: activeReply?.content?.slice(0, 80) || null,
          invokeAi: shouldInvokeAi,
          aiVisibility: shouldInvokeAi ? aiVisibility : 'public',
          sharedSnippet: contextSnippet,
        });
        await loadMessages(convTargetId);
        loadConversations();
      } catch (err) {
        showChatToast(err instanceof Error ? err.message : 'تعذر إرسال الرسالة');
        await loadMessages(convTargetId);
      } finally {
        setAiTypingConvId(cur => (cur === convTargetId ? null : cur));
      }
    },
    [
      activeConvId,
      editingMsg,
      saveEditedMessage,
      sharedForAi,
      replyTarget,
      invokeAiMode,
      aiVisibility,
      user,
      loadMessages,
      loadConversations,
      showChatToast,
    ]
  );

  const handleSendSticker = useCallback(
    async (sticker: { imageUrl: string; audioUrl?: string | null; title?: string }) => {
      if (!activeConvId) return;
      const activeReply = replyTarget;
      setReplyTarget(null);
      setSharedForAi(null);
      try {
        await apiPost(`/api/conversations/${activeConvId}/messages`, {
          senderId: user.id,
          content: sticker.title || 'ملصق',
          msgType: 'sticker',
          mediaUrl: sticker.imageUrl,
          stickerAudioUrl: sticker.audioUrl || null,
          replyToId: activeReply?.id || null,
          replySender: activeReply?.displayName || null,
          replyText: activeReply?.content?.slice(0, 80) || null,
        });
        await loadMessages(activeConvId);
        loadConversations();
      } catch (err) {
        showChatToast(err instanceof Error ? err.message : 'تعذر إرسال الملصق');
      }
    },
    [activeConvId, user.id, replyTarget, loadMessages, loadConversations, showChatToast]
  );

  const handleAttachFiles = useCallback(
    async (picked: File[], caption: string, clearDraft: () => void) => {
      if (!activeConvId) return;
      try {
        const invokeFromCaption = invokeAiMode || /@(?:lm(?:\s*ai)?|ai)\b/i.test(caption || '');
        const imageFiles = picked.filter(f => f.type.startsWith('image/')).slice(0, 6);
        if (imageFiles.length > 1) {
          const uploaded = await Promise.all(imageFiles.map(f => apiUploadFile(f, 'chat_media')));
          const urls = uploaded.map(u => u.url);
          if (caption) clearDraft();
          await apiPost(`/api/conversations/${activeConvId}/messages`, {
            senderId: user.id,
            content: caption,
            msgType: 'image',
            mediaUrl: JSON.stringify(urls),
            invokeAi: invokeFromCaption,
            aiVisibility: invokeFromCaption ? aiVisibility : 'public',
          });
          loadMessages(activeConvId);
          return;
        }

        const f = picked[0];
        const up = await apiUploadFile(f, 'chat_media');
        const isVideo = up.category === 'video' || f.type.startsWith('video/');
        const isImage = up.category === 'image' || f.type.startsWith('image/');
        const isAudio = up.category === 'audio' || f.type.startsWith('audio/');
        if ((isImage || isVideo) && caption) clearDraft();
        await apiPost(`/api/conversations/${activeConvId}/messages`, {
          senderId: user.id,
          content: isImage || isVideo ? caption : isAudio ? 'ملف صوتي' : f.name,
          msgType: isImage ? 'image' : isVideo ? 'video' : isAudio ? 'audio' : 'file',
          mediaUrl: up.url,
          invokeAi: invokeFromCaption,
          aiVisibility: invokeFromCaption ? aiVisibility : 'public',
        });
        loadMessages(activeConvId);
      } catch (err) {
        showChatToast(err instanceof Error ? err.message : 'تعذر إرسال المرفق');
      }
    },
    [activeConvId, user.id, invokeAiMode, aiVisibility, loadMessages, showChatToast]
  );

  const handleSendVoice = useCallback(
    async (file: File, durationSec: number, liveTranscript?: string | null) => {
      if (!activeConvId) return;
      const convTargetId = activeConvId;
      const activeReply = replyTarget;
      const explicitShared = sharedForAi;
      const replyingToAi = Boolean(activeReply && (activeReply.senderId === 'lm_ai' || activeReply.msgType === 'ai_reply'));
      const shouldInvokeAi = invokeAiMode || replyingToAi || Boolean(explicitShared);

      setReplyTarget(null);
      setSharedForAi(null);
      setInvokeAiMode(false);

      const tempId = `tmp_v_${Date.now()}`;
      const localAudioUrl = URL.createObjectURL(file);
      const optimisticVoiceMsg: ChatMessageItem = {
        id: tempId,
        conversationId: convTargetId,
        senderId: user.id,
        displayName: user.displayName,
        username: user.username,
        avatarColor: user.avatarColor,
        avatarInitials: user.avatarInitials,
        avatarUrl: user.avatarUrl,
        content: 'رسالة صوتية',
        msgType: 'audio',
        mediaUrl: localAudioUrl,
        audioDurationSec: Math.max(1, Math.round(durationSec || 1)),
        transcript: liveTranscript || null,
        isSpoiler: false,
        aiSummoned: shouldInvokeAi,
        replyToId: activeReply?.id || null,
        replySender: activeReply?.displayName || null,
        replyText: activeReply?.content?.slice(0, 80) || null,
        reactions: {},
        aiConsentRef: null,
        createdAt: new Date().toISOString(),
      };
      setMessages(prev => [...prev, optimisticVoiceMsg]);
      if (shouldInvokeAi) setAiTypingConvId(convTargetId);

      try {
        const up = await apiUploadFile(file, 'voice');
        const contextSnippet = explicitShared
          ? `${explicitShared.displayName}: ${explicitShared.transcript || explicitShared.content}`
          : activeReply && shouldInvokeAi
            ? `${activeReply.senderId === 'lm_ai' ? 'LM AI (ردك السابق)' : activeReply.displayName}: ${activeReply.transcript || activeReply.content}`
            : undefined;

        await apiPost(`/api/conversations/${convTargetId}/messages`, {
          senderId: user.id,
          content: 'رسالة صوتية',
          msgType: 'audio',
          mediaUrl: up.url,
          audioDurationSec: Math.max(1, Math.round(durationSec || 1)),
          transcript: liveTranscript || null,
          replyToId: activeReply?.id || null,
          replySender: activeReply?.displayName || null,
          replyText: activeReply?.content?.slice(0, 80) || null,
          invokeAi: shouldInvokeAi,
          aiVisibility: shouldInvokeAi ? aiVisibility : 'public',
          sharedSnippet: contextSnippet,
        });
        await loadMessages(convTargetId);
        loadConversations();
      } catch (err) {
        showChatToast(err instanceof Error ? err.message : 'تعذر إرسال الرسالة الصوتية');
        await loadMessages(convTargetId);
      } finally {
        try {
          URL.revokeObjectURL(localAudioUrl);
        } catch {
          /* ignore */
        }
        setAiTypingConvId(cur => (cur === convTargetId ? null : cur));
      }
    },
    [activeConvId, replyTarget, sharedForAi, invokeAiMode, aiVisibility, user, loadMessages, loadConversations, showChatToast]
  );

  const toggleReaction = useCallback(
    async (msgId: string, reactionKey: string) => {
      setContextMsg(null);
      setMessages(prev =>
        prev.map(m => {
          if (m.id !== msgId) return m;
          const nextRx: Record<string, string[]> = {};
          let alreadyHad = false;
          for (const [k, usersArr] of Object.entries(m.reactions || {})) {
            if (k === reactionKey && usersArr.includes(user.id)) alreadyHad = true;
            const cleaned = usersArr.filter(uid => uid !== user.id);
            if (cleaned.length > 0) nextRx[k] = cleaned;
          }
          if (!alreadyHad) {
            nextRx[reactionKey] = [...(nextRx[reactionKey] || []), user.id];
          }
          return { ...m, reactions: nextRx };
        })
      );
      try {
        const res = await apiPost<{ ok: boolean; reactions?: Record<string, string[]> }>(
          `/api/messages/${msgId}/react`,
          { userId: user.id, emoji: reactionKey }
        );
        if (res.reactions) {
          setMessages(prev => prev.map(m => (m.id === msgId ? { ...m, reactions: res.reactions! } : m)));
          if (activeConvId && messagesCacheRef.current[activeConvId]) {
            messagesCacheRef.current[activeConvId] = messagesCacheRef.current[activeConvId].map(m =>
              m.id === msgId ? { ...m, reactions: res.reactions! } : m
            );
          }
        }
      } catch {
        if (activeConvId) loadMessages(activeConvId);
      }
    },
    [user.id, activeConvId, loadMessages]
  );

  const handlePinMessage = useCallback(
    async (convId: string, msgId: string | null) => {
      try {
        const res = await apiPost<{ ok: boolean; pinnedMessage: string | null; pinnedMessageId: string | null }>(
          `/api/conversations/${convId}/pin-message`,
          { userId: user.id, messageId: msgId }
        );
        setConversations(prev =>
          prev.map(c =>
            c.id === convId
              ? { ...c, pinnedMessage: res.pinnedMessage, pinnedMessageId: res.pinnedMessageId }
              : c
          )
        );
        showChatToast(res.pinnedMessage ? 'تم تثبيت الرسالة في المحادثة' : 'تم إلغاء تثبيت الرسالة');
      } catch {
        // ignore
      }
    },
    [user.id, showChatToast]
  );

  const handleOpenContext = useCallback((msg: ChatMessageItem) => {
    setContextMsg(msg);
    try {
      navigator.vibrate?.(14);
    } catch {
      // ignore
    }
  }, []);

  const handleRevealSpoiler = useCallback((msgId: string) => {
    setRevealedSpoilers(prev => ({ ...prev, [msgId]: true }));
  }, []);

  const handleToggleExpandVideoNote = useCallback((msgId: string) => {
    setExpandedVideoNote(prev => (prev === msgId ? null : msgId));
  }, []);

  const handleClearTranslation = useCallback((msgId: string) => {
    setTranslations(prev => {
      const copy = { ...prev };
      delete copy[msgId];
      return copy;
    });
  }, []);

  const handleOpenLightbox = useCallback((urls: string[], idx: number) => {
    setChatLightbox({ urls, idx });
  }, []);

  const handlePlayVoice = useCallback((state: FloatingVoiceState, el: HTMLAudioElement) => {
    floatingAudioElRef.current = el;
    setFloatingVoice(state);
  }, []);

  const handleCopyMessage = useCallback(
    async (msg: ChatMessageItem, resolvedText: string) => {
      setContextMsg(null);
      if (msg.msgType === 'audio') {
        const existing = (msg.transcript || '').trim();
        const isPlaceholder = /^(رسالة صوتية|ملف صوتي)$/i.test(existing);
        let spokenText = !isPlaceholder ? existing : '';
        if (!spokenText && msg.mediaUrl) {
          showChatToast(lang === 'en' ? 'Transcribing audio...' : 'جارٍ استخراج الكلام...');
          try {
            const tr = await apiPost<{ ok: boolean; transcript?: string }>('/api/transcribe', {
              audioUrl: msg.mediaUrl,
              table: 'messages',
              recordId: msg.id,
            });
            spokenText = (tr?.transcript || '').trim();
            if (spokenText) {
              setMessages(prev => prev.map(m => (m.id === msg.id ? { ...m, transcript: spokenText } : m)));
            }
          } catch {
            // handled cleanly below
          }
        }
        if (!spokenText) {
          showChatToast(lang === 'en' ? 'Could not extract speech text' : 'تعذر استخراج الكلام من الصوت');
          return;
        }
        await navigator.clipboard?.writeText(spokenText);
        showChatToast(lang === 'en' ? 'Voice transcript copied' : 'تم نسخ كلام الرسالة الصوتية');
        return;
      }
      if (!resolvedText.trim()) return;
      await navigator.clipboard?.writeText(resolvedText);
      showChatToast(lang === 'en' ? 'Message copied' : 'تم نسخ الرسالة');
    },
    [lang, showChatToast]
  );

  return (
    <div className="h-full w-full bg-[#121212] text-[#EEF2F7] flex overflow-hidden">
      <ChatConversationSidebar
        visible={mobileShowList}
        lang={lang}
        currentUserId={user.id}
        conversations={conversations}
        activeConvId={activeConvId}
        folder={folder}
        callLogs={callLogs}
        onChangeFolder={setFolder}
        onSelectConversation={cid => {
          setActiveConvId(cid);
          setMobileShowList(false);
        }}
        onTogglePinConversation={togglePinConversation}
        onLongPressConversation={setLongPressConv}
        onOpenNewChat={() => setNewChatOpen(true)}
        onStartCall={onStartCall}
        onScrollList={handleConvListScroll}
        onRefreshList={loadConversations}
      />

      <section className={`${mobileShowList ? 'hidden lg:flex' : 'flex'} flex-1 flex-col bg-[#121212] min-w-0 relative`}>
        {activeConv && (
          <ChatThreadHeader
            activeConv={activeConv}
            currentUserId={user.id}
            lang={lang}
            remoteTypingName={remoteTypingName}
            followedIds={followedIds}
            hubOpen={hubOpen}
            msgSearchOpen={msgSearchOpen}
            messages={messages}
            floatingVoice={floatingVoice}
            floatingAudioElRef={floatingAudioElRef}
            onCloseThreadMobile={() => {
              setMobileShowList(true);
              setMobileNavExpanded(false);
            }}
            onOpenHeaderDetails={() => {
              if (activeConv.type !== 'dm') {
                setInfoOpen(true);
              } else if (activeConv.peerUserId && onOpenProfile) {
                setContextMsg(null);
                setHubOpen(false);
                setComposerFocused(false);
                setMobileNavExpanded(false);
                onOpenProfile(activeConv.peerUserId);
              }
            }}
            onToggleFollow={toggleFollowUser}
            onOpenHub={() => setHubOpen(true)}
            onStartVoiceCall={() => {
              setHubOpen(false);
              startVoiceCall();
            }}
            onCloseSearch={() => setMsgSearchOpen(false)}
            onJumpToMessage={jumpToMessage}
            onUnpinMessage={() => void handlePinMessage(activeConv.id, null)}
            onUpdateFloatingVoice={setFloatingVoice}
          />
        )}

        <div className="lm-chat-backdrop lm-wp-space" />

        <div
          onClick={() => {
            setHubOpen(false);
            setComposerFocused(false);
            setMobileNavExpanded(false);
            if (msgSearchOpen) setMsgSearchOpen(false);
          }}
          className={`relative z-10 flex-1 overflow-y-auto px-3 sm:px-4 pb-28 space-y-2 ${
            activeConv?.pinnedMessage && floatingVoice
              ? 'pt-[176px]'
              : activeConv?.pinnedMessage || floatingVoice
                ? 'pt-[122px]'
                : 'pt-20'
          }`}
        >

          {loadingMessages && <MessageListSkeleton />}

          {!loadingMessages && hasMoreMessages && messages.length > 0 && (
            <div className="flex justify-center py-1.5">
              <button
                type="button"
                disabled={loadingOlderMessages}
                onClick={e => {
                  e.stopPropagation();
                  void loadOlderMessages();
                }}
                className="px-4 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.1] text-[11.5px] font-medium text-[#D4D4D8] cursor-pointer disabled:opacity-50 transition-colors"
              >
                {loadingOlderMessages
                  ? lang === 'en'
                    ? 'Loading older...'
                    : 'جاري تحميل الرسائل الأقدم...'
                  : lang === 'en'
                    ? 'Load older messages'
                    : 'تحميل رسائل أقدم'}
              </button>
            </div>
          )}

          {!loadingMessages && messages.length === 0 && (
            <div className="h-full min-h-[340px] flex flex-col items-center justify-center text-center px-6 py-10 space-y-4">
              <div className="relative flex items-center justify-center">
                {activeConv ? (
                  <div className="relative">
                    <UserAvatar initials={activeConv.title.slice(0, 2)} avatarUrl={activeConv.avatarUrl} size={76} />
                    <span className="absolute -bottom-1 -end-1 w-7 h-7 rounded-full bg-[#121212] border border-white/15 flex items-center justify-center">
                      <LmBrandMark size={16} />
                    </span>
                  </div>
                ) : (
                  <LmBrandMark size={52} />
                )}
              </div>
              <div className="space-y-1 max-w-[300px]">
                <h3 className="text-base font-bold text-white">
                  {activeConv
                    ? lang === 'en'
                      ? `Start chatting now with ${activeConv.title}`
                      : `ابدأ المحادثة الآن مع ${activeConv.title}`
                    : t(lang, 'start_chat_now')}
                </h3>
                <p className="text-xs text-[#8E8E93] leading-relaxed">
                  {activeConv
                    ? lang === 'en'
                      ? 'Send a text, voice note, circular video, or start a voice call directly on LM.'
                      : 'أرسل رسالة نصية أو صوتية أو فيديو دائري أو ابدأ مكالمة صوتية مباشرة على LM.'
                    : t(lang, 'select_chat_hint')}
                </p>
              </div>
              {activeConv && (
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    setPrefillDraft({ key: Date.now(), text: lang === 'en' ? 'Hello! 👋' : 'مرحبًا، كيف حالك؟' });
                  }}
                  className="px-4 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] text-xs font-medium text-white cursor-pointer transition-colors"
                >
                  {lang === 'en' ? 'Say Hello' : 'ابدأ بالتحية'}
                </button>
              )}
            </div>
          )}

          {messages.map((msg, idx) => {
            const curDateBucket = formatChatDateDivider(msg.createdAt, lang);
            const prevMsg = idx > 0 ? messages[idx - 1] : null;
            const nextMsg = idx < messages.length - 1 ? messages[idx + 1] : null;
            const showDateDivider = !prevMsg || formatChatDateDivider(prevMsg.createdAt, lang) !== curDateBucket;
            const isGroupedWithPrev =
              Boolean(prevMsg) &&
              !showDateDivider &&
              prevMsg!.senderId === msg.senderId &&
              Object.values(prevMsg!.reactions || {}).every(arr => arr.length === 0);
            const reactionEntries = Object.entries(msg.reactions || {}).filter(([, arr]) => arr.length > 0);
            const isLastInBurst =
              !nextMsg ||
              formatChatDateDivider(nextMsg.createdAt, lang) !== curDateBucket ||
              nextMsg.senderId !== msg.senderId ||
              reactionEntries.length > 0;

            return (
              <ChatMessageBubble
                key={msg.id}
                msg={msg}
                currentUserId={user.id}
                convType={activeConv?.type || 'dm'}
                lang={lang}
                showDateDivider={showDateDivider}
                dateBucketLabel={curDateBucket}
                isGroupedWithPrev={isGroupedWithPrev}
                isLastInBurst={isLastInBurst}
                isHighlighted={highlightedMsgId === msg.id}
                isBeingEdited={editingMsg?.id === msg.id}
                translated={translations[msg.id]}
                isSpoilerRevealed={Boolean(revealedSpoilers[msg.id])}
                isExpandedVideoNote={expandedVideoNote === msg.id}
                peerLastReadRowId={peerLastReadRowId}
                registerNode={registerMsgNode}
                onRevealSpoiler={handleRevealSpoiler}
                onToggleExpandVideoNote={handleToggleExpandVideoNote}
                onSelectReply={handleSelectReply}
                onOpenContext={handleOpenContext}
                onToggleReaction={toggleReaction}
                onClearTranslation={handleClearTranslation}
                onQuickTranslate={setQuickTranslateMsg}
                onJumpToMessage={jumpToMessage}
                onOpenLightbox={handleOpenLightbox}
                onPlayVoice={handlePlayVoice}
                onOpenProfile={onOpenProfile}
                onOpenProfileByUsername={onOpenProfileByUsername}
                onOpenHashtag={onOpenHashtag}
                onOpenVideo={onOpenVideo}
                onOpenPost={onOpenPost}
              />
            );
          })}

          {aiTypingConvId === activeConvId && (
            <div className="flex flex-col items-start">
              <div className="flex items-end gap-2 max-w-[78%]">
                <UserAvatar initials="AI" avatarUrl={null} size={28} />
                <div className="px-3.5 py-2.5 rounded-2xl bg-[#15151B] border border-white/[0.14] text-xs text-[#D4D4D8] flex items-center gap-2.5">
                  <Sparkles className="w-3.5 h-3.5 text-white animate-pulse" />
                  <span>LM AI يكتب الآن</span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-white/75 animate-bounce [animation-delay:0ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-white/75 animate-bounce [animation-delay:140ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-white/75 animate-bounce [animation-delay:280ms]" />
                  </span>
                </div>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {activeConv && (
          <ChatComposerBar
            activeConv={activeConv}
            currentUserId={user.id}
            currentDisplayName={user.displayName}
            lang={lang}
            mobileNavExpanded={mobileNavExpanded}
            msgSearchOpen={msgSearchOpen}
            editingMsg={editingMsg}
            replyTarget={replyTarget}
            sharedForAi={sharedForAi}
            invokeAiMode={invokeAiMode}
            aiVisibility={aiVisibility}
            membershipLoading={membershipLoading}
            prefillDraft={prefillDraft}
            onComposerFocusChange={setComposerFocused}
            onToggleInvokeAiMode={() => setInvokeAiMode(v => !v)}
            onChangeAiVisibility={setAiVisibility}
            onClearContextBar={() => {
              if (editingMsg) {
                setEditingMsg(null);
              } else {
                setReplyTarget(null);
                setSharedForAi(null);
                setInvokeAiMode(false);
              }
            }}
            onSendText={handleSendText}
            onSendVoice={handleSendVoice}
            onSendSticker={handleSendSticker}
            onAttachFiles={handleAttachFiles}
            onJoinOrSubscribe={joinOrSubscribeConv}
            onReloadMessages={loadMessages}
            onReloadConversations={loadConversations}
          />
        )}

        {chatToast && (
          <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 z-40 px-4 py-1.5 rounded-full bg-[#1E1F28]/95 border border-white/[0.12] text-xs font-semibold text-white">
            {chatToast}
          </div>
        )}
      </section>

      <ChatSpotlightMenu
        contextMsg={contextMsg}
        deleteConfirmMsg={deleteConfirmMsg}
        activeConv={activeConv}
        currentUserId={user.id}
        lang={lang}
        translations={translations}
        onCloseContext={() => setContextMsg(null)}
        onCloseDeleteConfirm={() => setDeleteConfirmMsg(null)}
        onSelectReaction={toggleReaction}
        onReply={handleSelectReply}
        onCopy={(msg, resolvedText) => {
          void handleCopyMessage(msg, resolvedText);
        }}
        onTranslate={translateMessage}
        onClearTranslation={handleClearTranslation}
        onAskAi={target => {
          setEditingMsg(null);
          setReplyTarget(target);
          setSharedForAi(target);
          setInvokeAiMode(true);
        }}
        onPinMessage={handlePinMessage}
        onEditMessage={target => {
          if (target.msgType !== 'text') return;
          setReplyTarget(null);
          setSharedForAi(null);
          setInvokeAiMode(false);
          setEditingMsg(target);
          setContextMsg(null);
        }}
        onRequestDelete={setDeleteConfirmMsg}
        onConfirmDelete={deleteMessage}
      />

      <ChatNewChatModal
        open={newChatOpen}
        currentUserId={user.id}
        lang={lang}
        onClose={() => setNewChatOpen(false)}
        onStartDirectDm={startDirectDmWith}
        onCreatedGroup={async convId => {
          await loadConversations();
          setActiveConvId(convId);
          setMobileShowList(false);
        }}
      />

      <ChatGroupInfoView
        open={infoOpen}
        activeConv={activeConv}
        messages={messages}
        currentUserId={user.id}
        lang={lang}
        followedIds={followedIds}
        membershipLoading={membershipLoading}
        onClose={() => setInfoOpen(false)}
        onTogglePinConversation={togglePinConversation}
        onStartVoiceCall={startVoiceCall}
        onOpenLightbox={handleOpenLightbox}
        onOpenProfile={onOpenProfile}
        onToggleFollow={toggleFollowUser}
        onStartDirectDm={startDirectDmWith}
        onLeaveOrUnsubscribe={leaveOrUnsubscribeConv}
        onJoinOrSubscribe={joinOrSubscribeConv}
        onReloadConversations={loadConversations}
        onConversationsUpdate={setConversations}
        onMessagesCleared={() => setMessages([])}
        onDeleteActiveConversation={deleteConversationById}
      />

      <ChatHubSheet
        open={hubOpen}
        activeConv={activeConv}
        currentUserId={user.id}
        lang={lang}
        followedIds={followedIds}
        membershipLoading={membershipLoading}
        onClose={() => setHubOpen(false)}
        onOpenSearch={() => setMsgSearchOpen(true)}
        onOpenInfo={() => setInfoOpen(true)}
        onOpenProfile={onOpenProfile}
        onToggleFollow={toggleFollowUser}
        onJoinOrSubscribe={joinOrSubscribeConv}
        onLeaveOrUnsubscribe={leaveOrUnsubscribeConv}
        onShareConversation={
          activeConv && onShare
            ? () =>
                onShare({
                  kind: 'app',
                  title: activeConv.title,
                  subtitle: activeConv.type !== 'dm' ? `${activeConv.memberCount ?? 1} عضو` : undefined,
                  snippet: lang === 'en' ? 'Open this conversation on LM' : 'افتح هذه المحادثة مباشرة على LM',
                  avatarUrl: activeConv.avatarUrl,
                  avatarInitials: (activeConv.title || 'LM').slice(0, 2),
                  badge: lang === 'en' ? 'LM Chat' : 'محادثة LM',
                  path: `/?tab=chat&conv=${encodeURIComponent(activeConv.id)}`,
                })
            : undefined
        }
      />

      <ChatModalsAndOverlays
        chatLightbox={chatLightbox}
        quickTranslateMsg={quickTranslateMsg}
        longPressConv={longPressConv}
        lang={lang}
        onUpdateLightbox={setChatLightbox}
        onCloseQuickTranslate={() => setQuickTranslateMsg(null)}
        onTranslateMessage={translateMessage}
        onCloseLongPressConv={() => setLongPressConv(null)}
        onTogglePinConversation={togglePinConversation}
        onDeleteConversationById={deleteConversationById}
      />
    </div>
  );
}
