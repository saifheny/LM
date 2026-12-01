import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Search,
  Plus,
  Phone,
  PhoneCall,
  Mic,
  CornerUpLeft,
  Sparkles,
  X,
  Pin,
  ArrowRight,
  ArrowLeft,
  Languages,
  Check,
  CheckCheck,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  Users,
  ShieldCheck,
  Link2,
  Eraser,
  AlertTriangle,
  Image as ImageIcon,
  Copy,
  Pencil,
  Trash2,
  Palette,
  Play,
  Pause,
  ExternalLink,
  FileText,
  LayoutGrid,
  UserPlus,
  UserCheck,
  LogOut,
} from 'lucide-react';

import { ChatMessageItem, ConversationItem, Lang, UserProfile, VoiceCallLogItem } from '../../types';
import { AiSummonBadge, LmBrandMark, MARKDOWN_LINK_COMPONENTS, UserAvatar, RichMessageText } from '../shared/LmBrandMark';
import { ObsidianComposerPill, ChromeArrowButton } from '../shared/HardwareUI';
import { TelegramReactionStrip, TelegramReactionPill } from '../shared/TelegramReactions';
import { SmartVoicePill, LiveVoiceRecorder } from '../shared/VoiceStudio2026';
import { NavAiIcon, TelegramVideoNoteIcon } from '../shared/Icons2026Pro';
import { CloseOrbButton, PublishActionButton, StudioModalOverlay } from '../shared/ModalChrome2026';
import { TranslateSheetModal, TRANSLATE_SHEET_LANGUAGES } from '../shared/TranslateSheetModal';
import type { CallLaunchRequest } from '../shared/WebRtcCallModal';
import { SplitComposerOrb } from '../layout/AppShell';
import { useBackLayer, useLayout } from '../../context/LayoutContext';
import { MessageListSkeleton } from '../shared/EmptyState2026';
import { MediaCollageGrid, parseMediaUrls } from '../shared/MediaCollageGrid';
import { api, apiGet, apiPost, apiUploadFile } from '../../lib/api';
import { t } from '../../lib/i18n';
import { formatChatDateDivider, formatChatListTime, formatClockTime, formatRelativeTime, useRelativeTimeTick } from '../../lib/time';

function Pin2026Icon({ active = false, size = 15 }: { active?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path
        d="M9 4.5C9 3.67 9.67 3 10.5 3H13.5C14.33 3 15 3.67 15 4.5V9.2L17.6 12.1C18.1 12.66 17.7 13.55 16.95 13.55H12.9V20.2C12.9 20.64 12.5 21 12 21C11.5 21 11.1 20.64 11.1 20.2V13.55H7.05C6.3 13.55 5.9 12.66 6.4 12.1L9 9.2V4.5Z"
        fill={active ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Unpin2026Icon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path
        d="M9 4.5C9 3.67 9.67 3 10.5 3H13.5C14.33 3 15 3.67 15 4.5V9.2L17.6 12.1C18.1 12.66 17.7 13.55 16.95 13.55H12.9V20.2H11.1V13.55H7.05"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M4 4L20 20" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" />
    </svg>
  );
}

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
}

const WORLD_LANGUAGES = [
  { code: 'ar', label: 'العربية' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'zh-CN', label: '中文' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'ru', label: 'Русский' },
  { code: 'pt', label: 'Português' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'it', label: 'Italiano' },
  { code: 'ur', label: 'اردو' },
  { code: 'fa', label: 'فارسی' },
  { code: 'id', label: 'Indonesia' },
];

const CHAT_WALLPAPERS = [
  { id: 'lm-wp-space', label: 'فضاء LM', labelEn: 'LM Cosmic Space', swatch: '#121212', accent: '#F1F1F2' },
  { id: 'lm-wp-orbit', label: 'مدار عميق', labelEn: 'Deep Orbit', swatch: '#101014', accent: '#A6A7B2' },
  { id: 'lm-wp-lunar', label: 'سكون القمر', labelEn: 'Lunar Calm', swatch: '#14141A', accent: '#8E8E93' },
] as const;

type ChatRichEmbed =
  | { kind: 'pulse'; id: string; title: string; url: string; thumbUrl: string | null }
  | { kind: 'post'; id: string; title: string; url: string; thumbUrl: string | null }
  | { kind: 'link'; url: string; host: string; path: string };

function extractChatRichEmbed(msg: ChatMessageItem): ChatRichEmbed | null {
  const text = (msg.content || '').trim();
  const pulseMatch = text.match(/(?:https?:\/\/[^\s]+)?\/pulse\/([a-zA-Z0-9_-]+)/);
  if (pulseMatch) {
    const cleanTitle = text
      .replace(/https?:\/\/[^\s]+/g, '')
      .replace(/^شارك نبض:\s*/i, '')
      .replace(/^فيديو نبض:\s*/i, '')
      .trim();
    return {
      kind: 'pulse',
      id: pulseMatch[1],
      title: cleanTitle || 'فيديو نبض على LM',
      url: pulseMatch[0],
      thumbUrl: msg.mediaUrl || null,
    };
  }

  const postMatch = text.match(/(?:https?:\/\/[^\s]+)?\/post\/([a-zA-Z0-9_-]+)/);
  if (postMatch) {
    const cleanTitle = text
      .replace(/https?:\/\/[^\s]+/g, '')
      .replace(/^منشور:\s*/i, '')
      .trim();
    return {
      kind: 'post',
      id: postMatch[1],
      title: cleanTitle || 'منشور على مجتمع LM',
      url: postMatch[0],
      thumbUrl: msg.mediaUrl || null,
    };
  }

  const urlMatch = text.match(/\bhttps?:\/\/[^\s<>"{}|\\^`[\]]+/i);
  if (urlMatch) {
    const rawUrl = urlMatch[0].replace(/[.,!?;:)\]]+$/, '');
    try {
      const parsed = new URL(rawUrl);
      const pathStr = `${parsed.pathname}${parsed.search}`.replace(/\/$/, '');
      return {
        kind: 'link',
        url: rawUrl,
        host: parsed.hostname.replace(/^www\./, ''),
        path: pathStr && pathStr !== '/' ? pathStr : parsed.hostname,
      };
    } catch {
      return null;
    }
  }
  return null;
}

function isMostlyLatin(text: string): boolean {
  const letters = text.replace(/[^a-zA-Z\u0600-\u06FF]/g, '');
  if (letters.length < 6) return false;
  const latin = (letters.match(/[a-zA-Z]/g) || []).length;
  return latin / letters.length > 0.65;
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
}: ChatViewProps) {
  const { setComposerFocused, mobileNavExpanded, setMobileNavExpanded, setChatInThread, setBottomDockHidden } = useLayout();
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvIdState] = useState<string>(() => {
    try {
      return localStorage.getItem('lm_chat_conv_id') || 'c_mariam';
    } catch {
      return 'c_mariam';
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
  const [search, setSearch] = useState('');
  const [callLogs, setCallLogs] = useState<VoiceCallLogItem[]>([]);
  const [copiedCallId, setCopiedCallId] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [draft, setDraftState] = useState<string>(() => {
    try {
      const cid = localStorage.getItem('lm_chat_conv_id') || 'c_mariam';
      return localStorage.getItem(`lm_draft_chat_${cid}`) || '';
    } catch {
      return '';
    }
  });
  const [replyTarget, setReplyTarget] = useState<ChatMessageItem | null>(null);
  const [sharedForAi, setSharedForAi] = useState<ChatMessageItem | null>(null);
  const [invokeAiMode, setInvokeAiMode] = useState(false);

  const setActiveConvId = useCallback((cid: string) => {
    setActiveConvIdState(cid);
    try {
      localStorage.setItem('lm_chat_conv_id', cid);
      setDraftState(localStorage.getItem(`lm_draft_chat_${cid}`) || '');
    } catch {
      setDraftState('');
    }
  }, []);

  const setMobileShowList = useCallback((showList: boolean) => {
    setMobileShowListState(showList);
    try {
      localStorage.setItem('lm_chat_in_thread', showList ? '0' : '1');
    } catch {
      // ignore
    }
  }, []);

  const setDraft = useCallback(
    (v: string) => {
      setDraftState(v);
      try {
        localStorage.setItem(`lm_draft_chat_${activeConvId}`, v);
      } catch {
        // ignore
      }
    },
    [activeConvId]
  );

  // Authentic Telegram Wallpaper Preset (Persisted across refresh)
  const [chatWallpaper, setChatWallpaperState] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('lm_chat_wallpaper');
      if (saved && CHAT_WALLPAPERS.some(w => w.id === saved)) return saved;
    } catch {
      // ignore
    }
    return 'lm-wp-space';
  });

  // Telegram Top Floating Audio Player Bar (Stays visible while scrolling the chat!)
  const [floatingVoice, setFloatingVoice] = useState<{
    msgId: string;
    senderLabel: string;
    timeLabel: string;
    playing: boolean;
    speed: number;
    progressPct: number;
  } | null>(null);
  const floatingAudioElRef = useRef<HTMLAudioElement | null>(null);

  // Shared Media Hub Tab inside Info Sheet (Photos | Videos | Links | Voice)
  const [sharedMediaTab, setSharedMediaTab] = useState<'photos' | 'videos' | 'links' | 'audio'>('photos');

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
  const [hubOpen, setHubOpen] = useState(false);
  const [consentLoading, setConsentLoading] = useState(false);
  const [dismissedConsentIds, setDismissedConsentIds] = useState<Record<string, boolean>>({});
  const [sidebarSearchFocused, setSidebarSearchFocused] = useState(false);

  const setChatWallpaper = useCallback((wp: string) => {
    setChatWallpaperState(wp);
    try {
      localStorage.setItem('lm_chat_wallpaper', wp);
    } catch {
      // ignore
    }
  }, []);

  // Authentic Telegram Message Spotlight Context Overlay + Bottom Edit + Delete Confirmation + Swipe-to-Reply
  const [contextMsg, setContextMsg] = useState<ChatMessageItem | null>(null);
  const [contextSubmenu, setContextSubmenu] = useState<'main' | 'translate'>('main');
  const [deleteConfirmMsg, setDeleteConfirmMsg] = useState<ChatMessageItem | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessageItem | null>(null);
  const draftBeforeEditRef = useRef<string>('');
  const [chatToast, setChatToast] = useState<string>('');

  // Swipe-to-Reply & Double-Tap Quick React Gesture Refs
  useRelativeTimeTick(30_000);
  const [swipeReplyState, setSwipeReplyState] = useState<{ msgId: string; offset: number } | null>(null);
  const swipeTouchRef = useRef<{ msgId: string; startX: number; startY: number; active: boolean; offset: number } | null>(null);
  const bubbleHoldTimerRef = useRef<number | null>(null);
  const bubbleLongPressedRef = useRef<boolean>(false);
  const bubbleTapTimerRef = useRef<number | null>(null);
  const bubbleLastTapRef = useRef<{ msgId: string; ts: number }>({ msgId: '', ts: 0 });

  const [loadingMessages, setLoadingMessages] = useState(false);
  const messagesCacheRef = useRef<Record<string, ChatMessageItem[]>>({});
  const [revealedSpoilers, setRevealedSpoilers] = useState<Record<string, boolean>>({});
  const [expandedVideoNote, setExpandedVideoNote] = useState<string | null>(null);
  const [chatLightbox, setChatLightbox] = useState<{ urls: string[]; idx: number } | null>(null);

  // In-Place Message Translation (Stays visible until user taps "إظهار الأصل"!)
  const [translations, setTranslations] = useState<Record<string, { text: string; langLabel: string; loading?: boolean }>>({});
  const [quickTranslateMsg, setQuickTranslateMsg] = useState<ChatMessageItem | null>(null);
  const [longPressConv, setLongPressConv] = useState<ConversationItem | null>(null);
  const convHoldTimerRef = useRef<number | null>(null);
  const convDidHoldRef = useRef(false);

  // Telegram Single Action Button Mode Toggle: Voice <-> Circular Video Note
  const [mediaBtnMode, setMediaBtnMode] = useState<'voice' | 'video'>('voice');
  const [showQuickRecordHint, setShowQuickRecordHint] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [recordingVideoNote, setRecordingVideoNote] = useState(false);

  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newChatTitle, setNewChatTitle] = useState('');
  const [newChatDesc, setNewChatDesc] = useState('');
  const [newChatType, setNewChatType] = useState<'dm' | 'group' | 'community'>('dm');
  const [newChatAiEnabled, setNewChatAiEnabled] = useState(false);
  const [newChatMemberIds, setNewChatMemberIds] = useState<string[]>([]);
  const [newChatMemberSearch, setNewChatMemberSearch] = useState('');
  const [dmSearch, setDmSearch] = useState('');
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [followedIds, setFollowedIds] = useState<Set<string>>(() => new Set());
  const [membershipLoading, setMembershipLoading] = useState(false);
  const [aiTypingConvId, setAiTypingConvId] = useState<string | null>(null);
  const [togglingAiMode, setTogglingAiMode] = useState(false);

  // Full-Screen Group / Community Info Page State
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoMemberSearch, setInfoMemberSearch] = useState('');
  const [editingInfo, setEditingInfo] = useState(false);
  const [editConvTitle, setEditConvTitle] = useState('');
  const [editConvDesc, setEditConvDesc] = useState('');
  const [savingConvInfo, setSavingConvInfo] = useState(false);
  const [uploadingConvAvatar, setUploadingConvAvatar] = useState(false);
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [confirmDeleteConv, setConfirmDeleteConv] = useState(false);
  const [infoFeedback, setInfoFeedback] = useState<string | null>(null);
  const convAvatarInputRef = useRef<HTMLInputElement | null>(null);

  // Real Circular Video Note MediaRecorder state
  const [videoNoteError, setVideoNoteError] = useState<string | null>(null);
  const [videoNoteSec, setVideoNoteSec] = useState(0);
  const [uploadingVideoNote, setUploadingVideoNote] = useState(false);
  const noteRecorderRef = useRef<MediaRecorder | null>(null);
  const noteChunksRef = useRef<Blob[]>([]);
  const noteTimerRef = useRef<number | null>(null);
  const noteSendFlagRef = useRef<boolean>(false);

  // WhatsApp-Style In-Chat Search (Replaces Top Header, Jump-to-Message + Flash Highlight!)
  const [msgSearchOpen, setMsgSearchOpen] = useState(false);
  const [msgSearchQ, setMsgSearchQ] = useState('');
  const [searchMatchIdx, setSearchMatchIdx] = useState(0);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const msgNodeMapRef = useRef<Record<string, HTMLDivElement | null>>({});
  const highlightTimerRef = useRef<number | null>(null);
  const [remoteTypingName, setRemoteTypingName] = useState<string | null>(null);
  const lastTypingSentRef = useRef(0);
  const typingClearTimerRef = useRef<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const noteVideoRef = useRef<HTMLVideoElement | null>(null);
  const noteStreamRef = useRef<MediaStream | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const didHoldRef = useRef(false);
  const listScrollRef = useRef(0);

  // Sync whether mobile is viewing Chat List (show Bottom Dock!) vs active Thread (show Floating Composer + Split Orb!)
  useEffect(() => {
    setChatInThread(!mobileShowList);
    return () => setChatInThread(false);
  }, [mobileShowList, setChatInThread]);

  const loadConversations = useCallback(async () => {
    const res = await apiGet<{ ok: boolean; conversations: ConversationItem[] }>(`/api/conversations?userId=${user.id}`);
    setConversations(res.conversations);
  }, [user.id]);

  const loadCalls = useCallback(async () => {
    try {
      const res = await apiGet<{ ok: boolean; calls: VoiceCallLogItem[] }>(`/api/calls?userId=${user.id}`);
      setCallLogs(res.calls || []);
    } catch {
      // ignore
    }
  }, [user.id]);

  const loadMessages = useCallback(async (convId: string, showLoader = false) => {
    const cached = messagesCacheRef.current[convId];
    if (showLoader && !cached) {
      setMessages([]);
      setLoadingMessages(true);
    } else if (showLoader && cached) {
      setMessages(cached);
    }
    try {
      const res = await apiGet<{ ok: boolean; messages: ChatMessageItem[] }>(`/api/conversations/${convId}/messages`);
      messagesCacheRef.current[convId] = res.messages;
      setMessages(res.messages);
    } finally {
      setLoadingMessages(false);
    }
  }, []);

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
          res.following
            ? lang === 'en'
              ? 'Followed'
              : 'تمت المتابعة'
            : lang === 'en'
              ? 'Unfollowed'
              : 'تم إلغاء المتابعة'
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
    [followedIds, lang, user.id]
  );

  async function leaveOrUnsubscribeConv(convId: string, isChannel: boolean) {
    setMembershipLoading(true);
    try {
      await apiPost(`/api/conversations/${convId}/leave`, { userId: user.id });
      await loadConversations();
      showChatToast(isChannel ? 'تم إلغاء الاشتراك من القناة' : 'غادرت المجموعة');
      setHubOpen(false);
    } finally {
      setMembershipLoading(false);
    }
  }

  async function joinOrSubscribeConv(convId: string, isChannel: boolean) {
    setMembershipLoading(true);
    try {
      await apiPost(`/api/conversations/${convId}/join`, { userId: user.id });
      await loadConversations();
      showChatToast(isChannel ? 'تم الاشتراك بنجاح' : 'تم الانضمام للمجموعة');
    } finally {
      setMembershipLoading(false);
    }
  }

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
    if (newChatOpen || infoOpen) {
      apiGet<{ ok: boolean; users: UserProfile[] }>('/api/auth/users')
        .then(r => setAllUsers(r.users))
        .catch(() => {});
    }
  }, [newChatOpen, infoOpen]);

  useEffect(() => {
    if (activeConvId) {
      loadMessages(activeConvId, true);
      setMsgSearchOpen(false);
      setMsgSearchQ('');
      setSearchMatchIdx(0);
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
      else if (editingMsg) {
        setEditingMsg(null);
        setDraft(draftBeforeEditRef.current || '');
        draftBeforeEditRef.current = '';
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteConfirmMsg, contextMsg, hubOpen, editingMsg, setDraft]);

  // System Back button: closes sheets first, then leaves the open thread back to the conversation list
  useBackLayer(Boolean(contextMsg), 'chat_ctx', () => setContextMsg(null));
  useBackLayer(hubOpen, 'chat_hub', () => setHubOpen(false));
  useBackLayer(infoOpen, 'chat_info', () => setInfoOpen(false));
  useBackLayer(newChatOpen, 'chat_new', () => setNewChatOpen(false));
  useBackLayer(msgSearchOpen, 'chat_search', () => {
    setMsgSearchOpen(false);
    setMsgSearchQ('');
  });
  useBackLayer(
    !mobileShowList && activeConvId !== '' && typeof window !== 'undefined' && window.innerWidth < 1024,
    'chat_thread',
    () => {
      setMobileShowList(true);
      setMobileNavExpanded(false);
    }
  );

  const scrolledConvRef = useRef<string | null>(null);
  useEffect(() => {
    if (msgSearchOpen) return;
    if (messages.length === 0) {
      scrolledConvRef.current = null;
      return;
    }
    // First paint of a conversation jumps instantly to the newest message (no visible top→bottom scroll)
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
    } else if (lastWsEvent?.event === 'chat:ai_consent') {
      const payload = lastWsEvent.payload as {
        conversationId?: string;
        decision?: 'accept' | 'decline' | 'disable';
        actorId?: string;
        actorName?: string;
        aiCompanion?: ConversationItem['aiCompanion'];
      };
      loadConversations();
      if (payload.conversationId && payload.decision === 'accept' && payload.actorId !== user.id) {
        setDismissedConsentIds(prev => ({ ...prev, [payload.conversationId!]: false }));
      }
      if (payload.aiCompanion?.active) {
        showChatToast('تم تفعيل رفيق LM الذكي بموافقة الطرفين ✓');
      } else if (payload.decision === 'decline' && payload.actorId !== user.id) {
        showChatToast(`لم يوافق ${payload.actorName || 'الطرف الثاني'} على تفعيل AI التلقائي`);
      }
    }
  }, [lastWsEvent, activeConvId, user.id, loadMessages, loadConversations, loadCalls]);

  useEffect(() => {
    return () => {
      noteStreamRef.current?.getTracks().forEach(t => t.stop());
    };
  }, []);

  function handleConvListScroll(e: React.UIEvent<HTMLDivElement>) {
    const top = e.currentTarget.scrollTop;
    const delta = top - listScrollRef.current;
    if (top < 20) setBottomDockHidden(false);
    else if (delta > 10) setBottomDockHidden(true);
    else if (delta < -6) setBottomDockHidden(false);
    listScrollRef.current = top;
  }

  function showChatToast(msg: string) {
    setChatToast(msg);
    window.setTimeout(() => setChatToast(cur => (cur === msg ? '' : cur)), 2400);
  }

  async function submitAiCompanionConsent(convId: string, decision: 'accept' | 'decline' | 'disable') {
    if (consentLoading) return;
    setConsentLoading(true);
    try {
      const res = await apiPost<{ ok: boolean; aiCompanion?: ConversationItem['aiCompanion'] }>(
        `/api/conversations/${convId}/ai-companion/consent`,
        { userId: user.id, decision }
      );
      if (res.aiCompanion) {
        setConversations(prev =>
          prev.map(c => (c.id === convId ? { ...c, aiCompanion: res.aiCompanion } : c))
        );
      } else {
        await loadConversations();
      }
      if (decision === 'accept') {
        showChatToast(
          res.aiCompanion?.active
            ? 'تم تفعيل رفيق LM الذكي بموافقة الطرفين ✓'
            : 'تم تسجيل موافقتك — بانتظار موافقة الطرف الثاني'
        );
      } else if (decision === 'decline') {
        setDismissedConsentIds(prev => ({ ...prev, [convId]: true }));
        showChatToast('تم الرفض — لن يتم تفعيل الميزة التلقائية');
      } else {
        showChatToast('تم إيقاف رفيق AI التلقائي');
      }
    } catch (err) {
      showChatToast(err instanceof Error ? err.message : 'تعذر حفظ القرار');
    } finally {
      setConsentLoading(false);
    }
  }

  function openMessageContext(msg: ChatMessageItem, submenu: 'main' | 'translate' = 'main') {
    setContextSubmenu(submenu);
    setContextMsg(msg);
    try {
      navigator.vibrate?.(14);
    } catch {
      // ignore
    }
  }

  function startTelegramEdit(msg: ChatMessageItem) {
    if (msg.msgType !== 'text') return;
    if (!editingMsg) {
      draftBeforeEditRef.current = draft;
    }
    setReplyTarget(null);
    setSharedForAi(null);
    setInvokeAiMode(false);
    setEditingMsg(msg);
    setDraft(msg.content);
    setContextMsg(null);
  }

  function cancelTelegramEdit() {
    setEditingMsg(null);
    setDraft(draftBeforeEditRef.current || '');
    draftBeforeEditRef.current = '';
  }

  function handleBubbleTouchStart(e: React.TouchEvent, msg: ChatMessageItem) {
    if (e.touches.length !== 1) return;
    if ((e.target as HTMLElement | null)?.closest('a, button, audio, video, input, textarea, [data-no-msg-menu="true"]')) {
      return;
    }
    const touch = e.touches[0];
    bubbleLongPressedRef.current = false;
    swipeTouchRef.current = {
      msgId: msg.id,
      startX: touch.clientX,
      startY: touch.clientY,
      active: false,
      offset: 0,
    };
    if (bubbleHoldTimerRef.current) window.clearTimeout(bubbleHoldTimerRef.current);
    bubbleHoldTimerRef.current = window.setTimeout(() => {
      if (swipeTouchRef.current && Math.abs(swipeTouchRef.current.offset) < 8) {
        bubbleLongPressedRef.current = true;
        openMessageContext(msg, 'main');
      }
    }, 340);
  }

  function handleBubbleTouchMove(e: React.TouchEvent) {
    const st = swipeTouchRef.current;
    if (!st || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - st.startX;
    const dy = touch.clientY - st.startY;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      if (bubbleHoldTimerRef.current) {
        window.clearTimeout(bubbleHoldTimerRef.current);
        bubbleHoldTimerRef.current = null;
      }
    }
    if (!st.active && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      st.active = true;
    }
    if (st.active) {
      // Smooth elastic Telegram horizontal swipe-to-reply (works smoothly in both RTL and LTR!)
      const clamped = Math.max(-62, Math.min(62, dx * 0.65));
      st.offset = clamped;
      setSwipeReplyState({ msgId: st.msgId, offset: clamped });
    }
  }

  function handleBubbleTouchEnd(msg: ChatMessageItem) {
    if (bubbleHoldTimerRef.current) {
      window.clearTimeout(bubbleHoldTimerRef.current);
      bubbleHoldTimerRef.current = null;
    }
    const st = swipeTouchRef.current;
    swipeTouchRef.current = null;
    if (st && st.active && Math.abs(st.offset) >= 38) {
      try {
        navigator.vibrate?.(16);
      } catch {
        // ignore
      }
      handleSelectReply(msg);
      bubbleLongPressedRef.current = true;
    }
    setSwipeReplyState(null);
  }

  function handleBubbleClick(e: React.MouseEvent, msg: ChatMessageItem) {
    e.stopPropagation();
    if (bubbleLongPressedRef.current) {
      bubbleLongPressedRef.current = false;
      return;
    }
    // Don't hijack clicks on links, buttons, voice scrubbers, or media controls
    if ((e.target as HTMLElement | null)?.closest('a, button, audio, video, input, textarea, [data-no-msg-menu="true"]')) return;

    const now = Date.now();
    const last = bubbleLastTapRef.current;
    if (last.msgId === msg.id && now - last.ts < 260) {
      // Exact Telegram Double-Tap -> Instant Quick ❤️ Reaction!
      if (bubbleTapTimerRef.current) {
        window.clearTimeout(bubbleTapTimerRef.current);
        bubbleTapTimerRef.current = null;
      }
      bubbleLastTapRef.current = { msgId: '', ts: 0 };
      toggleReaction(msg.id, 'love');
      return;
    }

    bubbleLastTapRef.current = { msgId: msg.id, ts: now };
    if (bubbleTapTimerRef.current) window.clearTimeout(bubbleTapTimerRef.current);
    bubbleTapTimerRef.current = window.setTimeout(() => {
      bubbleTapTimerRef.current = null;
      openMessageContext(msg, 'main');
    }, 220);
  }

  async function translateMessage(msg: ChatMessageItem, targetCode: string, targetLabel: string) {
    setContextMsg(null);
    setTranslations(prev => ({ ...prev, [msg.id]: { text: '...', langLabel: targetLabel, loading: true } }));
    try {
      const res = await apiPost<{ ok: boolean; translated: string }>('/api/translate', {
        text: msg.content,
        targetLang: targetCode,
      });
      setTranslations(prev => ({ ...prev, [msg.id]: { text: res.translated, langLabel: targetLabel, loading: false } }));
    } catch {
      setTranslations(prev => {
        const next = { ...prev };
        delete next[msg.id];
        return next;
      });
    }
  }

  function startVoiceCall() {
    if (!activeConv || !onStartCall) return;
    onStartCall({
      targetUserId: activeConv.peerUserId || null,
      targetName: activeConv.title,
      targetInitials: activeConv.title.slice(0, 2),
      targetAvatarUrl: activeConv.avatarUrl,
      callScope: activeConv.type,
      convId: activeConv.id,
    });
  }

  async function togglePinConversation(convId: string) {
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
  }

  async function deleteConversationById(convId: string) {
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
  }

  function jumpToMessage(msgId: string) {
    const node = msgNodeMapRef.current[msgId];
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setHighlightedMsgId(msgId);
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMsgId(cur => (cur === msgId ? null : cur));
    }, 2200);
  }

  async function startVideoNoteCapture() {
    setShowQuickRecordHint(false);
    setVideoNoteError(null);
    setVideoNoteSec(0);
    setUploadingVideoNote(false);
    setRecordingVideoNote(true);
    noteChunksRef.current = [];
    noteSendFlagRef.current = false;

    if (!navigator.mediaDevices?.getUserMedia) {
      setVideoNoteError('المتصفح لا يدعم تسجيل الفيديو من الكاميرا.');
      return;
    }

    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 480 } },
        audio: true,
      });
      noteStreamRef.current = s;
      setTimeout(() => {
        if (noteVideoRef.current) noteVideoRef.current.srcObject = s;
      }, 60);

      const mimeCandidates = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
      const mimeType = mimeCandidates.find(m => {
        try {
          return typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m);
        } catch {
          return false;
        }
      }) || '';
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      const rec = mimeType ? new MediaRecorder(s, { mimeType }) : new MediaRecorder(s);

      rec.ondataavailable = ev => {
        if (ev.data && ev.data.size > 0) noteChunksRef.current.push(ev.data);
      };

      rec.onstop = async () => {
        if (noteTimerRef.current) {
          window.clearInterval(noteTimerRef.current);
          noteTimerRef.current = null;
        }
        s.getTracks().forEach(t => t.stop());
        noteStreamRef.current = null;

        if (noteSendFlagRef.current && noteChunksRef.current.length > 0 && activeConvId) {
          setUploadingVideoNote(true);
          try {
            const actualType = mimeType || rec.mimeType || 'video/webm';
            const blob = new Blob(noteChunksRef.current, { type: actualType });
            const file = new File([blob], `videonote-${Date.now()}.${ext}`, { type: actualType });
            const up = await apiUploadFile(file, 'chat_media');
            await apiPost(`/api/conversations/${activeConvId}/messages`, {
              senderId: user.id,
              content: 'رسالة فيديو دائرية',
              msgType: 'video_note',
              mediaUrl: up.url,
            });
            await loadMessages(activeConvId);
            loadConversations();
          } finally {
            setUploadingVideoNote(false);
            setRecordingVideoNote(false);
          }
        } else {
          setRecordingVideoNote(false);
        }
      };

      noteRecorderRef.current = rec;
      rec.start(200);
      noteTimerRef.current = window.setInterval(() => setVideoNoteSec(sec => sec + 1), 1000);
    } catch {
      setVideoNoteError('يرجى السماح بالوصول للكاميرا والميكروفون لتسجيل فيديو دائري.');
    }
  }

  function finishVideoNoteCapture(send: boolean) {
    noteSendFlagRef.current = send;
    if (noteTimerRef.current) {
      window.clearInterval(noteTimerRef.current);
      noteTimerRef.current = null;
    }
    const rec = noteRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.requestData();
      } catch {
        // ignore
      }
      window.setTimeout(() => {
        if (rec.state !== 'inactive') rec.stop();
      }, 90);
    } else {
      noteStreamRef.current?.getTracks().forEach(t => t.stop());
      noteStreamRef.current = null;
      setRecordingVideoNote(false);
    }
  }

  async function saveEditedMessage(msgId: string, nextContent: string) {
    const clean = nextContent.trim();
    if (!clean) return;
    setEditingMsg(null);
    setDraft(draftBeforeEditRef.current || '');
    draftBeforeEditRef.current = '';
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
  }

  async function deleteMessage(msgId: string) {
    setDeleteConfirmMsg(null);
    setContextMsg(null);
    if (editingMsg?.id === msgId) cancelTelegramEdit();
    setMessages(prev => prev.filter(m => m.id !== msgId));
    try {
      await api(`/api/messages/${msgId}?userId=${user.id}`, { method: 'DELETE' });
      showChatToast(lang === 'en' ? 'Message deleted' : 'تم حذف الرسالة');
      loadConversations();
    } catch {
      if (activeConvId) loadMessages(activeConvId);
    }
  }

  async function startDirectDmWith(targetUser: UserProfile) {
    const res = await apiPost<{ ok: boolean; id: string }>('/api/conversations/dm', {
      userId: user.id,
      targetUserId: targetUser.id,
    });
    setNewChatOpen(false);
    setDmSearch('');
    await loadConversations();
    setActiveConvId(res.id);
    setMobileShowList(false);
  }

  function handleMediaBtnDown() {
    didHoldRef.current = false;
    holdTimerRef.current = window.setTimeout(() => {
      didHoldRef.current = true;
      if (mediaBtnMode === 'voice') {
        setShowQuickRecordHint(false);
        setRecordingVoice(true);
      } else {
        startVideoNoteCapture();
      }
    }, 320);
  }

  function handleMediaBtnUp() {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (!didHoldRef.current) {
      setMediaBtnMode(prev => (prev === 'voice' ? 'video' : 'voice'));
      setShowQuickRecordHint(true);
    }
  }

  function handleDraftChange(v: string) {
    setDraft(v);
    if (v.trim()) {
      setShowQuickRecordHint(false);
      const now = Date.now();
      if (activeConvId && now - lastTypingSentRef.current > 2200) {
        lastTypingSentRef.current = now;
        apiPost(`/api/conversations/${activeConvId}/typing`, {
          userId: user.id,
          displayName: user.displayName,
        }).catch(() => {});
      }
    }
  }

  function handleSelectReply(msg: ChatMessageItem) {
    if (editingMsg) cancelTelegramEdit();
    setReplyTarget(msg);
    setSharedForAi(null);
    // Replying directly to LM AI automatically keeps AI mode ON so you converse seamlessly!
    if (msg.senderId === 'lm_ai' || msg.msgType === 'ai_reply') {
      setInvokeAiMode(true);
    }
  }

  async function activatePermanentGroupAi() {
    if (!activeConv || activeConv.type === 'dm' || activeConv.aiEnabled || togglingAiMode) return;
    setTogglingAiMode(true);
    try {
      await apiPost(`/api/conversations/${activeConv.id}/ai-mode`, {
        userId: user.id,
        aiEnabled: true,
      });
      setConversations(prev =>
        prev.map(c => (c.id === activeConv.id ? { ...c, aiEnabled: true } : c))
      );
      setInfoFeedback(lang === 'en' ? 'LM AI is now permanently active!' : 'تم تفعيل LM AI كعضو دائم بنجاح');
      setTimeout(() => setInfoFeedback(null), 3000);
    } catch (err) {
      setInfoFeedback(err instanceof Error ? err.message : 'تعذر التفعيل');
      setTimeout(() => setInfoFeedback(null), 3000);
    } finally {
      setTogglingAiMode(false);
    }
  }

  async function saveConvDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConv || !editConvTitle.trim() || savingConvInfo) return;
    setSavingConvInfo(true);
    try {
      await api(`/api/conversations/${activeConv.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          userId: user.id,
          title: editConvTitle.trim(),
          description: editConvDesc.trim(),
        }),
      });
      await loadConversations();
      setEditingInfo(false);
      setInfoFeedback(lang === 'en' ? 'Updated successfully' : 'تم حفظ التعديلات');
      setTimeout(() => setInfoFeedback(null), 2500);
    } finally {
      setSavingConvInfo(false);
    }
  }

  async function handleConvAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f || !activeConv) return;
    setUploadingConvAvatar(true);
    try {
      const up = await apiUploadFile(f, 'avatar');
      await api(`/api/conversations/${activeConv.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ userId: user.id, avatarUrl: up.url }),
      });
      await loadConversations();
    } catch (err) {
      setInfoFeedback(err instanceof Error ? err.message : 'تعذر تحديث الصورة');
      setTimeout(() => setInfoFeedback(null), 3000);
    } finally {
      setUploadingConvAvatar(false);
    }
  }

  async function clearActiveChatMessages() {
    if (!activeConv) return;
    await api(`/api/conversations/${activeConv.id}/messages`, { method: 'DELETE' });
    setMessages([]);
    setConfirmClearChat(false);
    await loadConversations();
    setInfoFeedback(lang === 'en' ? 'Chat history cleared' : 'تم مسح جميع رسائل المحادثة');
    setTimeout(() => setInfoFeedback(null), 2600);
  }

  async function deleteActiveConversation() {
    if (!activeConv) return;
    const deletedId = activeConv.id;
    await api(`/api/conversations/${deletedId}?userId=${encodeURIComponent(user.id)}`, { method: 'DELETE' });
    setConfirmDeleteConv(false);
    setInfoOpen(false);
    const nextList = conversations.filter(c => c.id !== deletedId);
    setConversations(nextList);
    if (nextList[0]) {
      setActiveConvId(nextList[0].id);
    } else {
      setActiveConvId('');
      setMessages([]);
    }
    setMobileShowList(true);
  }

  async function handleSendText(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim() || !activeConvId) return;
    // Authentic Telegram Bottom-Composer Edit Mode: Save edited message instead of sending a duplicate!
    if (editingMsg) {
      await saveEditedMessage(editingMsg.id, draft);
      return;
    }
    const raw = draft.trim();
    const cleaned = raw.replace(/^(\/ai|-ai|\/|-)\s*/i, '').trim() || raw;
    const convTargetId = activeConvId;
    const explicitShared = sharedForAi;
    const activeReply = replyTarget;
    const replyingToAi = Boolean(activeReply && (activeReply.senderId === 'lm_ai' || activeReply.msgType === 'ai_reply'));
    const shouldInvokeAi =
      invokeAiMode ||
      replyingToAi ||
      /^(\/ai|-ai|@lm\s*ai|\/)/i.test(raw) ||
      /@(lm\s*ai|ai)\b/i.test(raw) ||
      Boolean(explicitShared);

    setDraft('');
    setComposerFocused(false);
    setReplyTarget(null);
    setSharedForAi(null);
    setInvokeAiMode(false);

    // 1. Optimistically render the user's message IMMEDIATELY (0ms feedback!)
    const nowStr = new Date().toISOString();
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
      createdAt: nowStr,
    };
    setMessages(prev => [...prev, optimisticMsg]);

    // 2. If calling AI, show live "LM AI يكتب الآن..." indicator right inside the conversation!
    if (shouldInvokeAi) {
      setAiTypingConvId(convTargetId);
    }

    try {
      // When replying to a person AND summoning AI, pass that person's message as context automatically!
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
        sharedSnippet: contextSnippet,
      });
      await loadMessages(convTargetId);
      loadConversations();
    } catch {
      await loadMessages(convTargetId);
    } finally {
      setAiTypingConvId(cur => (cur === convTargetId ? null : cur));
    }
  }

  async function handleAttachFile(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    if (picked.length === 0 || !activeConvId) return;
    try {
      // Telegram-Style Multi-Photo Collage Album Support (select up to 6 photos at once!)
      const caption = draft.trim();
      const imageFiles = picked.filter(f => f.type.startsWith('image/')).slice(0, 6);
      if (imageFiles.length > 1) {
        const uploaded = await Promise.all(imageFiles.map(f => apiUploadFile(f, 'chat_media')));
        const urls = uploaded.map(u => u.url);
        if (caption) setDraft('');
        await apiPost(`/api/conversations/${activeConvId}/messages`, {
          senderId: user.id,
          content: caption,
          msgType: 'image',
          mediaUrl: JSON.stringify(urls),
        });
        loadMessages(activeConvId);
        return;
      }

      const f = picked[0];
      const up = await apiUploadFile(f, 'chat_media');
      const isVideo = up.category === 'video' || f.type.startsWith('video/');
      const isImage = up.category === 'image' || f.type.startsWith('image/');
      const isAudio = up.category === 'audio' || f.type.startsWith('audio/');
      if ((isImage || isVideo) && caption) setDraft('');
      await apiPost(`/api/conversations/${activeConvId}/messages`, {
        senderId: user.id,
        content: isImage || isVideo ? caption : isAudio ? 'ملف صوتي' : f.name,
        msgType: isImage ? 'image' : isVideo ? 'video' : isAudio ? 'audio' : 'file',
        mediaUrl: up.url,
      });
      loadMessages(activeConvId);
    } catch (err) {
      setVideoNoteError(err instanceof Error ? err.message : 'تعذر رفع هذا الملف لأسباب أمنية أو تجاوز الحجم.');
      setTimeout(() => setVideoNoteError(null), 4000);
    }
  }

  async function handleSendVoice(file: File, _durationSec: number, liveTranscript?: string | null) {
    setRecordingVoice(false);
    if (!activeConvId) return;
    const convTargetId = activeConvId;
    const activeReply = replyTarget;
    const explicitShared = sharedForAi;
    const replyingToAi = Boolean(activeReply && (activeReply.senderId === 'lm_ai' || activeReply.msgType === 'ai_reply'));
    const shouldInvokeAi = invokeAiMode || replyingToAi || Boolean(explicitShared);

    setReplyTarget(null);
    setSharedForAi(null);
    setInvokeAiMode(false);

    // 1. Instant 0ms optimistic voice message in chat while upload & AI process!
    const nowStr = new Date().toISOString();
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
      transcript: liveTranscript || null,
      isSpoiler: false,
      aiSummoned: shouldInvokeAi,
      replyToId: activeReply?.id || null,
      replySender: activeReply?.displayName || null,
      replyText: activeReply?.content?.slice(0, 80) || null,
      reactions: {},
      aiConsentRef: null,
      createdAt: nowStr,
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
        transcript: liveTranscript || null,
        replyToId: activeReply?.id || null,
        replySender: activeReply?.displayName || null,
        replyText: activeReply?.content?.slice(0, 80) || null,
        invokeAi: shouldInvokeAi,
        sharedSnippet: contextSnippet,
      });
      await loadMessages(convTargetId);
      loadConversations();
    } catch {
      await loadMessages(convTargetId);
    } finally {
      try { URL.revokeObjectURL(localAudioUrl); } catch { /* ignore */ }
      setAiTypingConvId(cur => (cur === convTargetId ? null : cur));
    }
  }

  async function toggleReaction(msgId: string, reactionKey: string) {
    setContextMsg(null);
    // 0ms Instant Optimistic Strictly-Single-Reaction-Per-User Update!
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
  }

  async function createConversation(e: React.FormEvent) {
    e.preventDefault();
    if (!newChatTitle.trim()) return;
    const res = await apiPost<{ ok: boolean; id: string }>('/api/conversations', {
      title: newChatTitle.trim(),
      description: newChatDesc.trim() || undefined,
      type: newChatType,
      creatorId: user.id,
      aiEnabled: newChatAiEnabled,
      memberCount: Math.max(2, newChatMemberIds.length + 1),
    });
    setNewChatOpen(false);
    setNewChatTitle('');
    setNewChatDesc('');
    setNewChatMemberIds([]);
    setNewChatMemberSearch('');
    setNewChatAiEnabled(false);
    await loadConversations();
    setActiveConvId(res.id);
    setMobileShowList(false);
  }

  const activeConv = conversations.find(c => c.id === activeConvId) || conversations[0];
  const filteredConvs = conversations
    .filter(c => {
      if (folder !== 'all' && folder !== 'calls' && c.folder !== folder) return false;
      if (search.trim() && !c.title.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    })
    .sort((a, b) => Number(b.isPinned) - Number(a.isPinned));

  const searchMatches = React.useMemo(() => {
    const q = msgSearchQ.trim().toLowerCase();
    if (!q) return [];
    return messages.filter(m =>
      `${m.content || ''} ${m.transcript || ''} ${m.displayName || ''}`.toLowerCase().includes(q)
    );
  }, [messages, msgSearchQ]);

  const BackIcon = lang === 'en' ? ArrowLeft : ArrowRight;

  const hasText = draft.trim().length > 0;

  return (
    <div className="h-full w-full bg-[#121212] text-[#EEF2F7] flex overflow-hidden">
      {/* Left Conversations List — Auto-hidden when active chat on mobile AND tablet (< lg) */}
      <aside
        className={`${
          mobileShowList ? 'flex' : 'hidden lg:flex'
        } w-full lg:w-[320px] xl:w-[340px] shrink-0 flex-col bg-[#16171D] lg:border-e lg:border-[#F1F1F2]/[0.1]`}
      >
        <div className="px-3.5 pt-3.5 pb-1 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="flex-1 h-10 rounded-full bg-[#1E1F26] border border-[#F1F1F2]/[0.12] focus-within:border-[#FE2C55]/60 px-3.5 flex items-center gap-2 transition-colors duration-200">
              <Search className="w-3.5 h-3.5 text-[#8E8E93] shrink-0" />
              <input
                value={search}
                onFocus={() => setSidebarSearchFocused(true)}
                onBlur={() => setTimeout(() => setSidebarSearchFocused(false), 180)}
                onChange={e => setSearch(e.target.value)}
                placeholder={lang === 'ar' ? 'بحث في المحادثات...' : 'Search chats...'}
                className="flex-1 bg-transparent text-[13px] text-white placeholder:text-[#8E8E93] outline-none"
              />
              {search.trim() && (
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => setSearch('')}
                  className="w-5 h-5 rounded-full bg-white/[0.1] text-white/75 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setNewChatOpen(true)}
              title="محادثة جديدة"
              className="w-10 h-10 rounded-full bg-[#1E1F26] hover:bg-[#FE2C55]/25 border border-[#F1F1F2]/[0.15] hover:border-[#FE2C55]/55 text-[#F1F1F2] hover:text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-3.5 text-[12.5px] border-b border-[#F1F1F2]/[0.1] overflow-x-auto no-scrollbar">
            {[
              { id: 'all' as const, label: t(lang, 'all') },
              { id: 'personal' as const, label: t(lang, 'chat_personal') },
              { id: 'groups' as const, label: t(lang, 'chat_groups') },
              { id: 'channels' as const, label: t(lang, 'chat_communities') },
              { id: 'calls' as const, label: t(lang, 'chat_calls') },
            ].map(f => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFolder(f.id)}
                className={`pb-2.5 relative transition-colors cursor-pointer shrink-0 ${
                  folder === f.id ? 'text-white font-semibold' : 'text-[#8E8E93] hover:text-white'
                }`}
              >
                <span>{f.label}</span>
                {folder === f.id && (
                  <span className="absolute bottom-0 inset-x-0 h-[2.5px] rounded-full bg-gradient-to-r from-[#FE2C55] to-[#25F4EE]" />
                )}
              </button>
            ))}
          </div>
        </div>

        <div onScroll={handleConvListScroll} className="flex-1 overflow-y-auto divide-y divide-white/[0.05] pb-20 md:pb-0">
          {folder === 'calls' ? (
            callLogs.length === 0 ? (
              <div className="py-16 px-6 text-center space-y-2.5">
                <div className="w-12 h-12 mx-auto rounded-full bg-white/[0.05] border border-white/[0.1] flex items-center justify-center text-[#8E8E93]">
                  <PhoneCall className="w-5 h-5" />
                </div>
                <div className="text-xs font-semibold text-white">
                  {lang === 'en' ? 'No voice calls yet' : 'لا توجد مكالمات صوتية بعد'}
                </div>
                <div className="text-[11px] text-[#7A7A85] leading-relaxed">
                  {lang === 'en'
                    ? 'Start a voice call from any chat, group, or community to see it here.'
                    : 'ابدأ مكالمة صوتية من أي محادثة أو مجموعة لتظهر هنا مع رابط الانضمام.'}
                </div>
              </div>
            ) : (
              callLogs.map(call => {
                const isActive = call.status === 'active';
                return (
                  <div
                    key={call.id}
                    className="px-3.5 py-3 flex items-center gap-3 hover:bg-white/[0.03] transition-colors"
                  >
                    <div className="relative shrink-0">
                      <UserAvatar initials={call.hostInitials} avatarUrl={call.hostAvatarUrl} size={42} />
                      {isActive && (
                        <span className="absolute -bottom-0.5 -end-0.5 w-3.5 h-3.5 rounded-full bg-[#34D399] border-2 border-[#121212] animate-pulse" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0 text-start">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13px] font-semibold text-white truncate">{call.title}</span>
                        {isActive && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#10B981]/20 text-[#6EE7B7] text-[9.5px] font-bold shrink-0">
                            {t(lang, 'active_call')}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#8E8E93] flex items-center gap-1.5 truncate mt-0.5">
                        <span>{call.hostName}</span>
                        <span>·</span>
                        <span className="font-mono-num">{formatRelativeTime(call.createdAt, lang)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isActive ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(`${window.location.origin}/call/${call.roomCode}`);
                              setCopiedCallId(call.id);
                              setTimeout(() => setCopiedCallId(cur => (cur === call.id ? null : cur)), 1800);
                            }}
                            title={t(lang, 'copy_call_link')}
                            className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-white flex items-center justify-center cursor-pointer"
                          >
                            {copiedCallId === call.id ? (
                              <Check className="w-3.5 h-3.5 text-[#34D399]" />
                            ) : (
                              <Link2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onStartCall?.({
                                targetName: call.title,
                                targetInitials: call.hostInitials,
                                targetAvatarUrl: call.hostAvatarUrl,
                                joinRoomCode: call.roomCode,
                              })
                            }
                            className="px-3 py-1.5 rounded-full bg-[#34D399] text-black text-[11px] font-bold cursor-pointer hover:opacity-90"
                          >
                            {lang === 'en' ? 'Join' : 'انضمام'}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            onStartCall?.({
                              targetUserId: call.peerId || (call.hostId !== user.id ? call.hostId : null),
                              targetName: call.title,
                              targetInitials: call.hostInitials,
                              targetAvatarUrl: call.hostAvatarUrl,
                              callScope: call.callScope,
                              convId: call.convId || undefined,
                            })
                          }
                          title={t(lang, 'voice_call')}
                          className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-[#10B981]/20 text-[#D4D4D8] hover:text-[#6EE7B7] flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Phone className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )
          ) : (
            filteredConvs.map(conv => {
              const active = conv.id === activeConvId;
              return (
                <div
                  key={conv.id}
                  onTouchStart={() => {
                    convDidHoldRef.current = false;
                    if (convHoldTimerRef.current) window.clearTimeout(convHoldTimerRef.current);
                    convHoldTimerRef.current = window.setTimeout(() => {
                      convDidHoldRef.current = true;
                      try { navigator.vibrate?.(16); } catch { /* ignore */ }
                      setLongPressConv(conv);
                    }, 430);
                  }}
                  onTouchMove={() => {
                    if (convHoldTimerRef.current) {
                      window.clearTimeout(convHoldTimerRef.current);
                      convHoldTimerRef.current = null;
                    }
                  }}
                  onTouchEnd={() => {
                    if (convHoldTimerRef.current) {
                      window.clearTimeout(convHoldTimerRef.current);
                      convHoldTimerRef.current = null;
                    }
                  }}
                  onContextMenu={e => {
                    e.preventDefault();
                    setLongPressConv(conv);
                  }}
                  onClick={() => {
                    if (convDidHoldRef.current) {
                      convDidHoldRef.current = false;
                      return;
                    }
                    setActiveConvId(conv.id);
                    setMobileShowList(false);
                  }}
                  className={`group w-full px-3.5 py-3 flex items-center gap-3 text-start transition-colors cursor-pointer select-none ${
                    active ? 'bg-white/[0.05]' : 'hover:bg-white/[0.025]'
                  }`}
                >
                  <UserAvatar
                    initials={(conv.title || 'LM').slice(0, 2)}
                    avatarUrl={conv.avatarUrl}
                    size={44}
                    online={(conv.onlineText || '').includes('متصل')}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[13.5px] font-semibold text-[#F2F2F5] truncate">{conv.title}</span>
                        {conv.isPinned && (
                          <span className="text-[#25F4EE] shrink-0 inline-flex items-center">
                            <Pin2026Icon active size={13} />
                          </span>
                        )}
                      </div>
                      <span className="text-[10.5px] text-[#7A7A85] font-mono-num shrink-0">{formatChatListTime(conv.lastMessageAt, lang)}</span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <span className="text-xs text-[#8E8E93] truncate">{conv.lastMessage || conv.description}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            togglePinConversation(conv.id);
                          }}
                          title={conv.isPinned ? t(lang, 'unpin_chat') : t(lang, 'pin_chat')}
                          className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-all ${
                            conv.isPinned
                              ? 'text-[#25F4EE] bg-[#25F4EE]/12 opacity-100 hover:bg-[#25F4EE]/22'
                              : 'text-[#7A7A85] hover:text-white hover:bg-white/[0.08] opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          {conv.isPinned ? <Unpin2026Icon size={13} /> : <Pin2026Icon size={13} />}
                        </button>
                        {conv.unreadCount > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-gradient-to-tr from-[#10B981] to-[#34D399] text-black text-[10px] font-mono-num font-bold flex items-center justify-center">
                            {conv.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Active Conversation Stage */}
      <section className={`${mobileShowList ? 'hidden lg:flex' : 'flex'} flex-1 flex-col bg-[#121212] min-w-0 relative`}>
        {/* FLOATING HEADER — Replaced cleanly by WhatsApp-Style Search Bar (Back Arrow, NO X, Jump-to-Message!) */}
        {activeConv && (
          msgSearchOpen ? (
            <motion.header
              initial={{ opacity: 0, y: -120 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -60 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              onClick={e => e.stopPropagation()}
              style={{
                ['--lm-search-y' as string]: 'calc(-1 * var(--lm-kb-offset, 0px))',
              }}
              className="pointer-events-none fixed md:absolute inset-x-3.5 md:inset-x-5 bottom-[calc(max(12px,env(safe-area-inset-bottom)+8px)+var(--lm-kb-offset,0px))] md:bottom-auto md:top-3 z-40 flex flex-col-reverse md:flex-col items-center gap-2 transition-[bottom] duration-150"
            >
              <div className="pointer-events-auto w-full max-w-[680px] h-11 rounded-full bg-[#181920]/96 backdrop-blur-2xl border border-[#25F4EE]/35 px-2 flex items-center gap-2 shadow-2xl">
                <button
                  type="button"
                  onClick={() => {
                    setMsgSearchOpen(false);
                    setMsgSearchQ('');
                    setSearchMatchIdx(0);
                  }}
                  title={t(lang, 'back')}
                  className="w-8 h-8 rounded-full hover:bg-white/[0.1] text-white flex items-center justify-center cursor-pointer shrink-0"
                >
                  <BackIcon className="w-4 h-4" />
                </button>
                <input
                  autoFocus
                  value={msgSearchQ}
                  onChange={e => {
                    setMsgSearchQ(e.target.value);
                    setSearchMatchIdx(0);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && searchMatches.length > 0) {
                      e.preventDefault();
                      const nextIdx = (searchMatchIdx + 1) % searchMatches.length;
                      setSearchMatchIdx(nextIdx);
                      jumpToMessage(searchMatches[nextIdx].id);
                    }
                  }}
                  placeholder={lang === 'en' ? 'Search messages in this chat...' : 'ابحث داخل رسائل هذه المحادثة...'}
                  className="flex-1 bg-transparent text-xs text-white placeholder:text-[#8E8E93] outline-none"
                />
                {msgSearchQ.trim() && (
                  <div className="flex items-center gap-1 shrink-0 pe-1">
                    <span className="text-[11px] font-mono-num text-[#25F4EE] px-1">
                      {searchMatches.length > 0 ? `${searchMatchIdx + 1}/${searchMatches.length}` : '0'}
                    </span>
                    <button
                      type="button"
                      disabled={searchMatches.length === 0}
                      onClick={() => {
                        if (searchMatches.length === 0) return;
                        const prev = (searchMatchIdx - 1 + searchMatches.length) % searchMatches.length;
                        setSearchMatchIdx(prev);
                        jumpToMessage(searchMatches[prev].id);
                      }}
                      className="w-7 h-7 rounded-full hover:bg-white/[0.1] text-white disabled:opacity-35 flex items-center justify-center cursor-pointer"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={searchMatches.length === 0}
                      onClick={() => {
                        if (searchMatches.length === 0) return;
                        const next = (searchMatchIdx + 1) % searchMatches.length;
                        setSearchMatchIdx(next);
                        jumpToMessage(searchMatches[next].id);
                      }}
                      className="w-7 h-7 rounded-full hover:bg-white/[0.1] text-white disabled:opacity-35 flex items-center justify-center cursor-pointer"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Clickable WhatsApp-Style Search Matches Dropdown (Stays cleanly ABOVE bar on mobile!) */}
              {msgSearchQ.trim() && (
                <div className="pointer-events-auto w-full max-w-[680px] max-h-[38vh] md:max-h-[240px] overflow-y-auto rounded-2xl bg-[#181920]/97 backdrop-blur-2xl border border-white/[0.12] shadow-2xl divide-y divide-white/[0.06]">
                  {searchMatches.length === 0 ? (
                    <div className="py-5 text-center text-xs text-[#8E8E93]">
                      {lang === 'en' ? 'No matching messages' : 'لا توجد رسائل مطابقة للبحث'}
                    </div>
                  ) : (
                    searchMatches.map((m, idx) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSearchMatchIdx(idx);
                          jumpToMessage(m.id);
                        }}
                        className={`w-full px-3.5 py-2.5 text-start flex items-center justify-between gap-3 hover:bg-white/[0.06] cursor-pointer transition-colors ${
                          idx === searchMatchIdx ? 'bg-[#FE2C55]/12' : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-semibold text-[#25F4EE] truncate">{m.displayName}</div>
                          <div className="text-xs text-white/90 truncate">{m.transcript || m.content}</div>
                        </div>
                        <span className="text-[10px] font-mono-num text-[#7A7A85] shrink-0">{formatClockTime(m.createdAt, lang)}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </motion.header>
          ) : (
            <header className="pointer-events-none absolute top-3 inset-x-3 md:inset-x-5 z-20 flex items-center justify-between gap-2">
              <div className="pointer-events-auto flex items-center gap-2.5 ps-1.5 pe-3.5 py-1.5 rounded-full bg-[#181920]/78 backdrop-blur-xl min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setMobileShowList(true);
                    setMobileNavExpanded(false);
                  }}
                  className="lg:hidden w-7 h-7 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-white cursor-pointer shrink-0"
                >
                  <BackIcon className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (activeConv.type !== 'dm') {
                      setEditConvTitle(activeConv.title);
                      setEditConvDesc(activeConv.description || '');
                      setEditingInfo(false);
                      setConfirmClearChat(false);
                      setConfirmDeleteConv(false);
                      setInfoOpen(true);
                    } else if (activeConv.peerUserId && onOpenProfile) {
                      setContextMsg(null);
                      setHubOpen(false);
                      setComposerFocused(false);
                      setMobileNavExpanded(false);
                      onOpenProfile(activeConv.peerUserId);
                    }
                  }}
                  className="flex items-center gap-2.5 min-w-0 text-start cursor-pointer group"
                >
                  <UserAvatar
                    initials={(activeConv.title || 'LM').slice(0, 2)}
                    avatarUrl={activeConv.avatarUrl}
                    size={34}
                    online={(activeConv.onlineText || '').includes('متصل')}
                  />
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-white group-hover:underline truncate max-w-[165px] sm:max-w-[260px] flex items-center gap-1.5">
                      <span className="truncate">{activeConv.title}</span>
                      {(activeConv.aiCompanion?.active || (activeConv.type !== 'dm' && activeConv.aiEnabled)) && (
                        <Sparkles className="w-3 h-3 text-[#25F4EE] shrink-0" />
                      )}
                    </div>
                    <div className={`text-[10.5px] truncate ${remoteTypingName ? 'text-[#34D399] font-medium' : 'text-[#9E9EA8]'}`}>
                      {remoteTypingName
                        ? `${remoteTypingName} ${lang === 'en' ? 'is typing...' : 'يكتب الآن...'}`
                        : activeConv.type !== 'dm'
                          ? lang === 'en'
                            ? `${activeConv.memberCount ?? 1} members · Tap for info`
                            : `${activeConv.memberCount ?? 1} عضو · اضغط للتفاصيل`
                          : activeConv.onlineText || ''}
                    </div>
                  </div>
                </button>
              </div>

              {/* Unified Header Hub Icon + Voice Call (Follow only if not yet following; Unfollow lives in Profile! Shows أصدقاء badge on mutual follows!) */}
              <div className="pointer-events-auto relative flex items-center gap-1 p-1 rounded-full bg-[#181920]/78 backdrop-blur-xl">
                {activeConv.type === 'dm' && activeConv.peerUserId && activeConv.peerUserId !== user.id && (
                  !followedIds.has(activeConv.peerUserId) ? (
                    <button
                      type="button"
                      onClick={() => toggleFollowUser(activeConv.peerUserId!)}
                      className="h-8 px-2.5 text-[11px] font-bold text-[#FE2C55] hover:text-[#FB7185] inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>متابعة</span>
                    </button>
                  ) : (activeConv.isFriend || activeConv.peerFollowsMe) ? (
                    <span className="px-2 text-[10.5px] font-semibold text-[#34D399]">أصدقاء</span>
                  ) : null
                )}
                <button
                  type="button"
                  onClick={() => setHubOpen(true)}
                  title={lang === 'en' ? 'Chat Hub' : 'المجمع (البحث والألوان وAI)'}
                  className={`relative w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                    hubOpen ? 'bg-white/[0.14] text-[#25F4EE]' : 'hover:bg-white/[0.09] text-[#D4D4D8] hover:text-white'
                  }`}
                >
                  <LayoutGrid className="w-[18px] h-[18px]" strokeWidth={1.85} />
                  {activeConv.aiCompanion?.needsMyApproval ? (
                    <span className="absolute top-1.5 end-1.5 w-2 h-2 rounded-full bg-[#FE2C55] animate-ping" />
                  ) : activeConv.aiCompanion?.active ? (
                    <span className="absolute top-1.5 end-1.5 w-2 h-2 rounded-full bg-[#25F4EE]" />
                  ) : activeConv.aiCompanion?.status === 'pending' ? (
                    <span className="absolute top-1.5 end-1.5 w-2 h-2 rounded-full bg-[#FBBF24]" />
                  ) : null}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHubOpen(false);
                    startVoiceCall();
                  }}
                  title={t(lang, 'voice_call')}
                  className="w-9 h-9 rounded-full hover:bg-[#10B981]/20 text-[#D4D4D8] hover:text-[#6EE7B7] flex items-center justify-center cursor-pointer transition-colors"
                >
                  <Phone className="w-[18px] h-[18px]" strokeWidth={1.85} />
                </button>
              </div>
            </header>
          )
        )}

        {/* Persistent Top Floating Audio Bar (Like Telegram — keep scrolling while voice plays!) */}
        {floatingVoice && !msgSearchOpen && (
          <div className="pointer-events-none absolute top-[62px] inset-x-3 md:inset-x-5 z-20 flex justify-center">
            <div className="pointer-events-auto relative w-full max-w-[540px] rounded-full bg-[#1A1B22]/92 backdrop-blur-xl px-3 py-1.5 flex items-center gap-2.5 overflow-hidden shadow-lg">
              <button
                type="button"
                onClick={() => {
                  const el = floatingAudioElRef.current;
                  if (!el) return;
                  if (el.paused) el.play().catch(() => {});
                  else el.pause();
                }}
                className="w-7 h-7 rounded-full bg-[#38BDF8]/20 text-[#38BDF8] flex items-center justify-center shrink-0 cursor-pointer"
              >
                {floatingVoice.playing ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ms-0.5" />}
              </button>
              <button
                type="button"
                onClick={() => jumpToMessage(floatingVoice.msgId)}
                className="flex-1 min-w-0 text-start cursor-pointer"
              >
                <div className="text-xs font-semibold text-white truncate">
                  {floatingVoice.senderLabel}{' '}
                  <span className="font-normal text-[#9CA3AF] font-mono-num">{floatingVoice.timeLabel}</span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  const el = floatingAudioElRef.current;
                  if (!el) return;
                  const next = floatingVoice.speed === 1 ? 1.5 : floatingVoice.speed === 1.5 ? 2 : 1;
                  el.playbackRate = next;
                  setFloatingVoice(prev => (prev ? { ...prev, speed: next } : null));
                }}
                className="px-2 py-0.5 rounded-full bg-white/[0.1] text-[10.5px] font-mono-num font-bold text-white cursor-pointer shrink-0"
              >
                {floatingVoice.speed}X
              </button>
              <button
                type="button"
                onClick={() => {
                  floatingAudioElRef.current?.pause();
                  floatingAudioElRef.current = null;
                  setFloatingVoice(null);
                }}
                className="w-6 h-6 rounded-full hover:bg-white/[0.1] text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
              <span
                style={{ width: `${floatingVoice.progressPct}%` }}
                className="pointer-events-none absolute bottom-0 start-0 h-[2px] bg-[#38BDF8] transition-[width] duration-150"
              />
            </div>
          </div>
        )}

        {/* Stationary Multi-Layer Telegram/WhatsApp Gradient-Masked Doodle Wallpaper Behind Scrolling Thread! */}
        <div className={`lm-chat-backdrop ${chatWallpaper}`} />

        {/* Open Message Stream Floating Cleanly Above Stationary Wallpaper */}
        <div
          onClick={() => {
            setHubOpen(false);
            setShowQuickRecordHint(false);
            setComposerFocused(false);
            setMobileNavExpanded(false);
            if (msgSearchOpen) {
              setMsgSearchOpen(false);
              setMsgSearchQ('');
            }
          }}
          className="relative z-10 flex-1 overflow-y-auto px-3 sm:px-4 pt-20 pb-28 space-y-2"
        >
          {activeConv?.pinnedMessage && (
            <div className="mx-auto w-fit max-w-full px-3.5 py-1.5 rounded-full bg-[#1C1D24]/88 backdrop-blur-md border border-[#F1F1F2]/[0.15] flex items-center gap-2 text-[11.5px] text-[#B8CAE0] mb-2 shadow-md">
              <Pin className="w-3 h-3 text-[#FE2C55] shrink-0" />
              <span className="truncate">{activeConv.pinnedMessage}</span>
            </div>
          )}

          {/* Loading Skeleton While Fetching Messages (NEVER flashes Empty Welcome while loading!) */}
          {loadingMessages && <MessageListSkeleton />}

          {/* Sculpted Empty-Chat Welcome State */}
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
                    handleDraftChange(lang === 'en' ? 'Hello! 👋' : 'مرحبًا، كيف حالك؟');
                  }}
                  className="px-4 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] text-xs font-medium text-white cursor-pointer transition-colors"
                >
                  {lang === 'en' ? 'Say Hello' : 'ابدأ بالتحية'}
                </button>
              )}
            </div>
          )}

          {messages.map((msg, idx) => {
            const isMine = msg.senderId === user.id;
            const isAi = msg.senderId === 'lm_ai' || msg.msgType === 'ai_reply';
            const reactionEntries = Object.entries(msg.reactions || {}).filter(([, arr]) => arr.length > 0);
            const translated = translations[msg.id];
            const showAutoTranslateChip =
              msg.msgType !== 'audio' && msg.msgType !== 'video_note' && isMostlyLatin(msg.content) && !translated;
            const isHighlighted = highlightedMsgId === msg.id;
            const isBeingEdited = editingMsg?.id === msg.id;
            const swipeDx = swipeReplyState?.msgId === msg.id ? swipeReplyState.offset : 0;
            const swipePct = Math.min(1, Math.abs(swipeDx) / 42);

            // Telegram Date Divider Label + Consecutive Same-Sender Grouping
            const getDateBucket = (raw?: string) => formatChatDateDivider(raw, lang);
            const curDateBucket = getDateBucket(msg.createdAt);
            const prevMsg = idx > 0 ? messages[idx - 1] : null;
            const nextMsg = idx < messages.length - 1 ? messages[idx + 1] : null;
            const showDateDivider = !prevMsg || getDateBucket(prevMsg.createdAt) !== curDateBucket;
            const isGroupedWithPrev =
              Boolean(prevMsg) &&
              !showDateDivider &&
              prevMsg!.senderId === msg.senderId &&
              Object.values(prevMsg!.reactions || {}).every(arr => arr.length === 0);
            const isLastInBurst =
              !nextMsg ||
              getDateBucket(nextMsg.createdAt) !== curDateBucket ||
              nextMsg.senderId !== msg.senderId ||
              reactionEntries.length > 0;

            return (
              <React.Fragment key={msg.id}>
                {showDateDivider && (
                  <div className="flex justify-center py-2">
                    <span className="px-3 py-1 rounded-full bg-[#181920]/75 backdrop-blur-md text-[11px] font-semibold text-white/85">
                      {curDateBucket}
                    </span>
                  </div>
                )}
              <div
                ref={el => {
                  msgNodeMapRef.current[msg.id] = el;
                }}
                data-msg-id={msg.id}
                onTouchStart={e => handleBubbleTouchStart(e, msg)}
                onTouchMove={handleBubbleTouchMove}
                onTouchEnd={() => handleBubbleTouchEnd(msg)}
                onTouchCancel={() => {
                  swipeTouchRef.current = null;
                  setSwipeReplyState(null);
                }}
                onContextMenu={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  openMessageContext(msg, 'main');
                }}
                className={`relative flex flex-col rounded-2xl transition-colors duration-200 select-none ${
                  isGroupedWithPrev ? 'mt-0.5' : 'mt-2'
                } ${
                  isMine ? 'items-end' : 'items-start'
                } ${
                  isHighlighted
                    ? 'bg-[#25F4EE]/15 ring-1 ring-[#25F4EE]/55 p-1.5 -mx-1.5'
                    : isBeingEdited
                    ? 'bg-[#FE2C55]/14 ring-1 ring-[#FE2C55]/45 p-1.5 -mx-1.5'
                    : ''
                }`}
              >
                {/* Authentic Telegram Swipe-to-Reply Circular Arrow Indicator */}
                {swipePct > 0.08 && (
                  <div
                    style={{
                      opacity: swipePct,
                      transform: `translateY(-50%) scale(${0.65 + swipePct * 0.35})`,
                    }}
                    className={`pointer-events-none absolute top-1/2 ${
                      swipeDx > 0 ? 'left-2' : 'right-2'
                    } z-10 w-8 h-8 rounded-full bg-[#1F2C3B] border border-white/15 text-[#25F4EE] flex items-center justify-center`}
                  >
                    <CornerUpLeft className="w-4 h-4" strokeWidth={2.2} />
                  </div>
                )}

                <div
                  style={
                    swipeDx !== 0
                      ? { transform: `translateX(${swipeDx}px)`, transition: 'none' }
                      : { transform: 'translateX(0px)', transition: 'transform 180ms cubic-bezier(0.22,1,0.36,1)' }
                  }
                  className={`relative w-full flex items-end gap-2 ${
                    isMine ? 'flex-row-reverse justify-start' : 'flex-row justify-start'
                  }`}
                >
                  {!isMine && (
                    !isLastInBurst ? (
                      <div className="w-7 shrink-0" />
                    ) : isAi ? (
                      <UserAvatar initials={msg.avatarInitials} avatarUrl={msg.avatarUrl} size={28} />
                    ) : (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onOpenProfile?.(msg.senderId);
                        }}
                        className="shrink-0 cursor-pointer hover:opacity-85 transition-opacity"
                      >
                        <UserAvatar initials={msg.avatarInitials} avatarUrl={msg.avatarUrl} size={28} />
                      </button>
                    )
                  )}

                  {/* Stacked Reply Quote Directly ABOVE Bubble Container (NEVER Beside!) */}
                  <div className={`max-w-[78%] sm:max-w-[66%] min-w-0 flex flex-col gap-1 ${isMine ? 'items-end' : 'items-start'}`}>
                    {msg.replyText && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          if (msg.replyToId) jumpToMessage(msg.replyToId);
                        }}
                        className={`max-w-full px-2.5 py-1 rounded-xl bg-[#1A1B23]/88 backdrop-blur-md border border-white/[0.08] text-start text-[11px] flex items-center gap-1.5 cursor-pointer hover:bg-[#252731] transition-colors ${
                          isMine ? 'border-e-2 border-e-[#FE2C55]' : 'border-s-2 border-s-[#38BDF8]'
                        }`}
                      >
                        <CornerUpLeft className="w-3 h-3 text-[#8E8E93] shrink-0" />
                        <div className="min-w-0 truncate">
                          <span className="font-semibold text-white/90 me-1">{msg.replySender}:</span>
                          <span className="text-[#A6A7B2]">{msg.replyText}</span>
                        </div>
                      </button>
                    )}

                    {/* Compact Message Container */}
                    <div className="relative max-w-full min-w-0">
                    {(() => {
                      const richEmbed = extractChatRichEmbed(msg);
                      const isSharedPulseCard = richEmbed?.kind === 'pulse';
                      const isCircularVideoNote = msg.msgType === 'video_note' && msg.mediaUrl && !isSharedPulseCard;
                      const isStandardVideo = msg.msgType === 'video' && Boolean(msg.mediaUrl);
                      const imgUrls = msg.msgType === 'image' ? parseMediaUrls(msg.mediaUrl) : [];
                      const trimmedText = (msg.content || '').trim();
                      const mediaCaption =
                        trimmedText && trimmedText !== 'صورة' && trimmedText !== 'Photo' && trimmedText !== 'فيديو'
                          ? trimmedText
                          : '';
                      const thumbIsVideo = Boolean(
                        richEmbed && 'thumbUrl' in richEmbed && richEmbed.thumbUrl && /\.(mp4|webm|mov)(\?|$)/i.test(richEmbed.thumbUrl)
                      );

                      // 1. Circular Recorded Video Note (Stays Circular with Soft Rim)
                      if (isCircularVideoNote) {
                        return (
                          <div
                            onClick={e => {
                              e.stopPropagation();
                              setExpandedVideoNote(expandedVideoNote === msg.id ? null : msg.id);
                            }}
                            className={`rounded-full overflow-hidden lm-media-rim cursor-pointer transition-all duration-200 ${
                              expandedVideoNote === msg.id ? 'w-60 h-60' : 'w-44 h-44'
                            }`}
                          >
                            <video
                              src={msg.mediaUrl!}
                              autoPlay
                              loop
                              playsInline
                              muted={expandedVideoNote !== msg.id}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        );
                      }

                      // 2. Frameless Shared Pulse Video (ZERO outer bubble container — subtle glowing edge directly on wallpaper!)
                      if (isSharedPulseCard && richEmbed) {
                        return (
                          <div className="space-y-1.5">
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                onOpenVideo?.(richEmbed.id);
                              }}
                              className="relative w-[245px] sm:w-[280px] aspect-[10/13] max-h-[340px] rounded-[20px] overflow-hidden lm-media-rim bg-[#181920] cursor-pointer group block text-start"
                            >
                              {richEmbed.thumbUrl ? (
                                thumbIsVideo ? (
                                  <video
                                    src={richEmbed.thumbUrl}
                                    muted
                                    playsInline
                                    preload="metadata"
                                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                                  />
                                ) : (
                                  <img
                                    src={richEmbed.thumbUrl}
                                    alt=""
                                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                                  />
                                )
                              ) : (
                                <div className="w-full h-full bg-gradient-to-br from-[#1E1F26] to-[#121212] flex items-center justify-center">
                                  <LmBrandMark size={44} />
                                </div>
                              )}
                              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/82 via-black/10 to-black/25" />
                              <span className="absolute top-3 start-3 px-2.5 py-0.5 rounded-full bg-black/55 backdrop-blur-md text-[10.5px] font-bold text-white flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#FE2C55]" />
                                <span>نبض</span>
                              </span>
                              <div className="absolute inset-0 flex items-center justify-center">
                                <span className="w-13 h-13 rounded-full bg-black/55 backdrop-blur-md border border-white/30 text-white flex items-center justify-center group-hover:scale-110 transition-transform">
                                  <Play className="w-6 h-6 fill-current ms-0.5" />
                                </span>
                              </div>
                              <div className="absolute inset-x-3 bottom-2.5 flex items-end justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="text-[12.5px] font-semibold text-white line-clamp-2 leading-snug drop-shadow">
                                    {richEmbed.title}
                                  </div>
                                </div>
                                <div className="px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-md flex items-center gap-1 text-[10px] font-mono-num text-white/95 shrink-0">
                                  <span>{formatClockTime(msg.createdAt, lang)}</span>
                                  {isMine && <CheckCheck className="w-3.5 h-3.5 text-[#BAE6FD]" strokeWidth={2.2} />}
                                </div>
                              </div>
                            </button>
                          </div>
                        );
                      }

                      // 3. Frameless Normal Uploaded Video (ZERO outer bubble — plays directly on wallpaper, caption floats separately!)
                      if (isStandardVideo && msg.mediaUrl) {
                        return (
                          <div className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} gap-1.5`}>
                            <div
                              onClick={e => e.stopPropagation()}
                              className="relative w-[255px] sm:w-[305px] rounded-[20px] overflow-hidden lm-media-rim bg-black"
                            >
                              <video
                                src={msg.mediaUrl}
                                controls
                                playsInline
                                preload="metadata"
                                className="w-full max-h-[360px] object-contain bg-black block"
                              />
                              <div className="pointer-events-none absolute top-2.5 end-2.5 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-md flex items-center gap-1 text-[10px] font-mono-num text-white/95">
                                <span>{formatClockTime(msg.createdAt, lang)}</span>
                                {isMine && <CheckCheck className="w-3.5 h-3.5 text-[#BAE6FD]" strokeWidth={2.2} />}
                              </div>
                            </div>
                            {mediaCaption && (
                              <div
                                onClick={e => handleBubbleClick(e, msg)}
                                className="lm-floating-caption rounded-2xl px-3.5 py-2 text-[14px] text-[#F1F1F2] leading-relaxed max-w-[295px] cursor-pointer"
                              >
                                <RichMessageText
                                  text={translated ? translated.text : mediaCaption}
                                  maxChars={320}
                                  lang={lang}
                                  onMentionClick={onOpenProfileByUsername}
                                  onHashtagClick={onOpenHashtag}
                                />
                              </div>
                            )}
                          </div>
                        );
                      }

                      // 4. Frameless Photos & Photo Collages (ZERO outer bubble container — subtle gleaming thin edge, caption floats separately below!)
                      if (imgUrls.length > 0 && !msg.isSpoiler) {
                        return (
                          <div className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} gap-1.5`}>
                            {!isMine && !isAi && activeConv?.type !== 'dm' && (
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  onOpenProfile?.(msg.senderId);
                                }}
                                className="px-1 text-[11.5px] font-semibold text-[#60A5FA] hover:underline cursor-pointer"
                              >
                                {msg.displayName}
                              </button>
                            )}
                            <div
                              onClick={e => e.stopPropagation()}
                              className="w-[260px] sm:w-[310px] rounded-[20px] overflow-hidden lm-media-rim"
                            >
                              <MediaCollageGrid
                                urls={imgUrls}
                                compact
                                onSelect={idx => setChatLightbox({ urls: imgUrls, idx })}
                                overlayBadge={
                                  <div className="pointer-events-none absolute bottom-2 end-2 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-md flex items-center gap-1 text-[10px] font-mono-num text-white/95">
                                    <span>{formatClockTime(msg.createdAt, lang)}</span>
                                    {isMine && <CheckCheck className="w-3.5 h-3.5 text-[#BAE6FD]" strokeWidth={2.2} />}
                                  </div>
                                }
                              />
                            </div>
                            {mediaCaption && (
                              <div
                                onClick={e => handleBubbleClick(e, msg)}
                                className="lm-floating-caption rounded-2xl px-3.5 py-2 text-[14px] text-[#F1F1F2] leading-relaxed max-w-[305px] cursor-pointer"
                              >
                                <RichMessageText
                                  text={translated ? translated.text : mediaCaption}
                                  maxChars={320}
                                  lang={lang}
                                  onMentionClick={onOpenProfileByUsername}
                                  onHashtagClick={onOpenHashtag}
                                />
                              </div>
                            )}
                          </div>
                        );
                      }

                      // 4b. Frameless Voice Messages — Zero bubble container
                      if (msg.msgType === 'audio' && msg.mediaUrl) {
                        return (
                          <div
                            onClick={e => handleBubbleClick(e, msg)}
                            style={{ WebkitTouchCallout: 'none' }}
                            className="cursor-pointer py-1 px-0.5 max-w-[300px] sm:max-w-[330px] drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                          >
                            {(isAi || msg.aiSummoned) && (
                              <div className={`mb-1 flex items-center ${isMine ? 'justify-end' : 'justify-start'}`}>
                                <AiSummonBadge label="AI" compact />
                              </div>
                            )}
                            {!isMine && !isAi && activeConv?.type !== 'dm' && (
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  onOpenProfile?.(msg.senderId);
                                }}
                                className="mb-1 block text-[11px] font-semibold text-[#60A5FA] hover:underline cursor-pointer"
                              >
                                {msg.displayName}
                              </button>
                            )}
                            <SmartVoicePill
                              compact
                              url={msg.mediaUrl}
                              transcript={msg.transcript}
                              recordId={msg.id}
                              table="messages"
                              accent={msg.aiSummoned ? 'ai' : 'default'}
                              isMine={isMine}
                              onPlayActive={el => {
                                floatingAudioElRef.current = el;
                                setFloatingVoice({
                                  msgId: msg.id,
                                  senderLabel: isMine ? (lang === 'en' ? 'You' : 'أنت') : msg.displayName,
                                  timeLabel: formatClockTime(msg.createdAt, lang),
                                  playing: true,
                                  speed: el.playbackRate || 1,
                                  progressPct: 0,
                                });
                              }}
                            />
                            <div
                              className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] font-mono-num ${
                                isMine ? 'text-white/80' : 'text-[#8E8E93]'
                              }`}
                            >
                              {msg.isEdited && <span>معدّلة ·</span>}
                              <span>{formatClockTime(msg.createdAt, lang)}</span>
                              {isMine && <CheckCheck className="w-3.5 h-3.5 text-[#BAE6FD]" strokeWidth={2.2} />}
                            </div>
                          </div>
                        );
                      }

                      // 5. Compact Text / AI / Link Messages — Strictly 2 Colors (Outgoing vs Incoming)!
                      return (
                      <div
                        onClick={e => handleBubbleClick(e, msg)}
                        style={{ WebkitTouchCallout: 'none' }}
                        className={`cursor-pointer px-2.5 py-1.5 text-[13.5px] leading-[1.48] break-words ${
                          isMine
                            ? 'rounded-[16px] rounded-ee-[5px] lm-msg-out'
                            : 'rounded-[16px] rounded-es-[5px] lm-msg-in'
                        }`}
                      >
                        {(isAi || msg.aiSummoned) && (
                          <div className={`mb-1 flex items-center ${isMine ? 'justify-end' : 'justify-start'}`}>
                            <AiSummonBadge label="AI" compact />
                          </div>
                        )}

                        {!isMine && !isAi && activeConv?.type !== 'dm' && (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              onOpenProfile?.(msg.senderId);
                            }}
                            className="mb-0.5 block text-[11px] font-semibold text-[#60A5FA] hover:underline cursor-pointer"
                          >
                            {msg.displayName}
                          </button>
                        )}

                        {msg.isSpoiler && !revealedSpoilers[msg.id] ? (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              setRevealedSpoilers(prev => ({ ...prev, [msg.id]: true }));
                            }}
                            className="px-2.5 py-1 rounded bg-white/[0.12] text-xs text-white/90 cursor-pointer"
                          >
                            محتوى مخفي
                          </button>
                        ) : (
                          <div>
                            {isAi && !translated ? (
                              <div className="prose-sm space-y-1.5 text-[#EEF2F7] leading-relaxed">
                                <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_LINK_COMPONENTS}>
                                  {msg.content}
                                </ReactMarkdown>
                              </div>
                            ) : (
                              <RichMessageText
                                text={translated ? translated.text : msg.content}
                                maxChars={380}
                                lang={lang}
                                onMentionClick={onOpenProfileByUsername}
                                onHashtagClick={onOpenHashtag}
                              />
                            )}

                            {/* Interactive Shared LM Post Card */}
                            {richEmbed?.kind === 'post' && (
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  onOpenPost?.(richEmbed.id);
                                }}
                                className={`mt-2 w-full min-w-[210px] text-start rounded-xl overflow-hidden border-s-[3px] border-[#25F4EE] p-2.5 transition-colors cursor-pointer block ${
                                  isMine ? 'bg-black/22 hover:bg-black/32' : 'bg-white/[0.06] hover:bg-white/[0.11]'
                                }`}
                              >
                                <div className="flex items-center gap-2.5">
                                  {richEmbed.thumbUrl && !thumbIsVideo && (
                                    <img
                                      src={richEmbed.thumbUrl}
                                      alt=""
                                      className="w-12 h-12 rounded-lg object-cover shrink-0"
                                    />
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="text-[11px] font-bold text-[#25F4EE] flex items-center gap-1">
                                      <FileText className="w-3 h-3 shrink-0" />
                                      <span>منشور على LM</span>
                                    </div>
                                    <div className="text-[12.5px] font-semibold text-white line-clamp-2 mt-0.5">
                                      {richEmbed.title}
                                    </div>
                                  </div>
                                </div>
                              </button>
                            )}

                            {/* Sleek Embedded External Link Preview Card */}
                            {richEmbed?.kind === 'link' && (
                              <a
                                href={richEmbed.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={e => e.stopPropagation()}
                                dir="ltr"
                                className={`mt-2 w-full min-w-[205px] text-left rounded-xl border-s-[3px] border-[#38BDF8] px-3 py-2 flex items-center justify-between gap-2.5 transition-colors ${
                                  isMine ? 'bg-black/20 hover:bg-black/30' : 'bg-white/[0.06] hover:bg-white/[0.11]'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="text-[11.5px] font-bold text-[#7DD3FC] truncate">{richEmbed.host}</div>
                                  <div className="text-[11px] text-white/80 truncate">{richEmbed.path}</div>
                                </div>
                                <span className="w-7 h-7 rounded-lg bg-[#38BDF8]/18 text-[#7DD3FC] flex items-center justify-center shrink-0">
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </span>
                              </a>
                            )}

                          </div>
                        )}

                        <div
                          className={`mt-1 flex items-center justify-end gap-1 text-[10px] font-mono-num ${
                            isMine ? 'text-white/80' : 'text-[#8E8E93]'
                          }`}
                        >
                          {msg.isEdited && <span>معدّلة ·</span>}
                          <span>{formatClockTime(msg.createdAt, lang)}</span>
                          {isMine && <CheckCheck className="w-3.5 h-3.5 text-[#E0F2FE]" strokeWidth={2.2} />}
                        </div>
                      </div>
                      );
                    })()}
                    </div>
                  </div>
                </div>

                {/* Floating Below-Bubble Horizontally Scrollable Reactions + Quick Translate Pill */}
                {(reactionEntries.length > 0 || showAutoTranslateChip || Boolean(translated)) && (
                  <div
                    onClick={e => e.stopPropagation()}
                    className={`mt-1 max-w-[82vw] sm:max-w-[360px] flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 ${
                      isMine ? 'pe-0.5' : 'ps-9'
                    }`}
                  >
                    {reactionEntries.map(([rKey, usersList]) => (
                      <TelegramReactionPill
                        key={rKey}
                        reactionKey={rKey}
                        count={usersList.length}
                        active={usersList.includes(user.id)}
                        hasAi={usersList.includes('lm_ai')}
                        onToggle={() => toggleReaction(msg.id, rKey)}
                      />
                    ))}

                    {(showAutoTranslateChip || Boolean(translated)) && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          if (translated) {
                            setTranslations(prev => {
                              const copy = { ...prev };
                              delete copy[msg.id];
                              return copy;
                            });
                          } else {
                            setQuickTranslateMsg(msg);
                          }
                        }}
                        title={translated ? 'إظهار النص الأصلي' : 'ترجمة سريعة'}
                        className={`shrink-0 px-1 py-0.5 flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                          translated
                            ? 'text-[#25F4EE]'
                            : 'text-[#38BDF8] hover:text-white'
                        }`}
                      >
                        <Languages className="w-3.5 h-3.5 shrink-0" />
                        {translated ? (
                          <span className="text-[10.5px] font-semibold">
                            {translated.loading ? '...' : 'الأصل'}
                          </span>
                        ) : reactionEntries.length === 0 ? (
                          <span className="text-[11px] font-medium">ترجمة سريعة</span>
                        ) : null}
                      </button>
                    )}
                  </div>
                )}
              </div>
              </React.Fragment>
            );
          })}
          {/* Live LM AI Typing Indicator inside Chat Stream */}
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

        {/* Circular Video Note REAL MediaRecorder Live Capture Overlay */}
        {recordingVideoNote && (
          <div className="absolute inset-0 z-30 bg-black/88 backdrop-blur-md flex flex-col items-center justify-center gap-5 p-4">
            <div className="relative w-60 h-60 rounded-full overflow-hidden border-2 border-white/30 bg-[#131317] flex items-center justify-center shadow-2xl">
              {videoNoteError ? (
                <div className="px-6 text-center text-xs text-[#F87171] leading-relaxed">{videoNoteError}</div>
              ) : (
                <video ref={noteVideoRef} autoPlay playsInline muted className="w-full h-full object-cover scale-x-[-1]" />
              )}
              {!videoNoteError && (
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/75 border border-white/15 flex items-center gap-1.5 text-xs font-mono-num text-white">
                  <span className="w-2 h-2 rounded-full bg-[#EF4444] animate-pulse" />
                  <span>{`${Math.floor(videoNoteSec / 60)}:${String(videoNoteSec % 60).padStart(2, '0')}`}</span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={uploadingVideoNote}
                onClick={() => finishVideoNoteCapture(false)}
                className="px-5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs text-white cursor-pointer"
              >
                إلغاء
              </button>
              {!videoNoteError && (
                <button
                  type="button"
                  disabled={uploadingVideoNote}
                  onClick={() => finishVideoNoteCapture(true)}
                  className="px-6 py-2 rounded-full bg-white text-black text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {uploadingVideoNote ? 'جارٍ الإرسال...' : 'إرسال الفيديو'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* FLOATING AUTO-EXPANDING COMPOSER + SPLIT ORB (GPU-lifted above mobile keyboard — zero layout jitter!) */}
        {activeConv && !mobileNavExpanded && !msgSearchOpen && (
          <div
            style={{
              bottom: 'max(14px, env(safe-area-inset-bottom) + 10px)',
              transform: 'translate3d(0, calc(-1 * var(--lm-kb-offset, 0px)), 0)',
            }}
            className="pointer-events-none absolute inset-x-3.5 md:inset-x-6 z-20 flex flex-col items-center transition-transform duration-200 ease-out"
          >
            <div className="pointer-events-auto w-full max-w-[780px] flex flex-col gap-2">
              {/* Authentic Telegram Context Bar Above Bottom Composer: Edit Message / Reply / Ask LM AI */}
              {(editingMsg || replyTarget || sharedForAi) && (
                <div className="w-full max-w-[380px] self-start rounded-2xl bg-[#1E1F28]/96 border border-white/[0.08] px-3.5 py-2 flex items-center gap-2.5">
                  <span
                    className={`w-[3px] self-stretch rounded-full shrink-0 ${
                      editingMsg ? 'bg-[#FE2C55]' : sharedForAi ? 'bg-[#A78BFA]' : 'bg-[#38BDF8]'
                    }`}
                  />
                  {editingMsg ? (
                    <Pencil className="w-4 h-4 text-[#FE2C55] shrink-0" />
                  ) : sharedForAi ? (
                    <Sparkles className="w-4 h-4 text-[#A78BFA] shrink-0" />
                  ) : (
                    <CornerUpLeft className="w-4 h-4 text-[#38BDF8] shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <div
                      className={`text-[11.5px] font-bold truncate ${
                        editingMsg ? 'text-[#FE2C55]' : sharedForAi ? 'text-[#C4B5FD]' : 'text-[#38BDF8]'
                      }`}
                    >
                      {editingMsg
                        ? lang === 'en'
                          ? 'Edit Message'
                          : 'تعديل الرسالة'
                        : sharedForAi
                          ? `اسأل LM AI · ${sharedForAi.displayName}`
                          : `الرد على ${replyTarget?.displayName}`}
                    </div>
                    <div className="text-xs text-[#B8CAE0] truncate">
                      {(editingMsg
                        ? editingMsg.content
                        : sharedForAi
                          ? sharedForAi.transcript || sharedForAi.content
                          : replyTarget?.transcript || replyTarget?.content || ''
                      ).slice(0, 72)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (editingMsg) {
                        cancelTelegramEdit();
                      } else {
                        setReplyTarget(null);
                        setSharedForAi(null);
                        setInvokeAiMode(false);
                      }
                    }}
                    aria-label="إلغاء"
                    className="w-7 h-7 rounded-full hover:bg-white/[0.1] text-[#8E8E93] hover:text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Quick Record Trigger Above Single Voice/Video Toggle */}
              {showQuickRecordHint && !hasText && !recordingVoice && (
                <div className="flex justify-end px-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowQuickRecordHint(false);
                      if (mediaBtnMode === 'voice') setRecordingVoice(true);
                      else startVideoNoteCapture();
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-[#16161C] border border-white/[0.15] text-xs text-white flex items-center gap-1.5 cursor-pointer hover:bg-white hover:text-black transition-colors"
                  >
                    {mediaBtnMode === 'voice' ? <Mic className="w-3.5 h-3.5" /> : <TelegramVideoNoteIcon className="w-4 h-4" />}
                    <span>{mediaBtnMode === 'voice' ? (invokeAiMode ? 'تسجيل صوتي لـ AI' : 'تسجيل صوتي') : 'تسجيل فيديو دائري'}</span>
                  </button>
                </div>
              )}

              {videoNoteError && !recordingVideoNote && (
                <div className="px-3.5 py-2 rounded-2xl bg-[#EF4444]/15 border border-[#FB7185]/35 text-xs text-[#FDA4AF] flex items-center justify-between gap-2">
                  <span>{videoNoteError}</span>
                  <CloseOrbButton size="xs" onClick={() => setVideoNoteError(null)} />
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,audio/mpeg,audio/wav,audio/ogg,audio/mp4,application/pdf"
                onChange={handleAttachFile}
                className="hidden"
              />

              <div className="flex items-end gap-2">
                {activeConv.type !== 'dm' && activeConv.isJoined === false ? (
                  <button
                    type="button"
                    disabled={membershipLoading}
                    onClick={() => joinOrSubscribeConv(activeConv.id, activeConv.type === 'community')}
                    className="w-full h-12 rounded-full bg-[#181920]/96 border border-[#34D399]/35 text-xs font-bold text-[#6EE7B7] hover:bg-[#10B981]/20 flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-xl disabled:opacity-50"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>{activeConv.type === 'community' ? 'أنت غير مشترك — اضغط للاشتراك في القناة' : 'غادرت المجموعة — اضغط للانضمام مجددًا'}</span>
                  </button>
                ) : (
                <>
                {/* Split Orb: Expands upward into "إرفاق ملف" + "الشريط السفلي"! */}
                <SplitComposerOrb onAttach={() => fileInputRef.current?.click()} showNavOption />

                <div className="flex-1 min-w-0">
                  {recordingVoice ? (
                    <LiveVoiceRecorder
                      onCancel={() => setRecordingVoice(false)}
                      onSend={handleSendVoice}
                    />
                  ) : (
                    <ObsidianComposerPill
                      value={draft}
                      onChange={handleDraftChange}
                      onSubmit={handleSendText}
                      onFocus={() => setComposerFocused(true)}
                      onBlur={() => setTimeout(() => setComposerFocused(false), 140)}
                      placeholder={
                        editingMsg
                          ? lang === 'en'
                            ? 'Edit message...'
                            : 'عدّل نص الرسالة...'
                          : invokeAiMode
                          ? replyTarget
                            ? `اسأل AI عن رسالة ${replyTarget.displayName}...`
                            : 'اسأل الذكاء الاصطناعي...'
                          : lang === 'ar'
                          ? 'اكتب رسالة...'
                          : 'Message...'
                      }
                      extraEnd={
                        !editingMsg ? (
                          <button
                            type="button"
                            onClick={() => setInvokeAiMode(v => !v)}
                            title={invokeAiMode ? 'إيقاف استدعاء AI' : 'تفعيل استدعاء الذكاء الاصطناعي'}
                            className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                              invokeAiMode
                                ? 'bg-white/[0.15] text-white border border-white/25'
                                : 'text-[#7A7A85] hover:text-white'
                            }`}
                          >
                            <NavAiIcon active={invokeAiMode} className="w-[18px] h-[18px]" />
                          </button>
                        ) : undefined
                      }
                      customAction={
                        editingMsg ? (
                          <button
                            type="submit"
                            disabled={!hasText}
                            title={lang === 'en' ? 'Save edit' : 'حفظ التعديل'}
                            className="w-[38px] h-[38px] rounded-full bg-[#FE2C55] hover:bg-[#E5254B] disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                          >
                            <Check className="w-5 h-5" strokeWidth={2.5} />
                          </button>
                        ) : hasText ? (
                          <ChromeArrowButton type="submit" size={38} />
                        ) : invokeAiMode ? (
                          <button
                            type="button"
                            onClick={() => setRecordingVoice(true)}
                            title="تسجيل رسالة صوتية"
                            className="chrome-rim-btn w-[38px] h-[38px] shrink-0 cursor-pointer"
                          >
                            <span className="chrome-rim-btn-inner text-[#D4D4D8] hover:text-white transition-colors">
                              <Mic className="w-[17px] h-[17px]" strokeWidth={1.9} />
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onPointerDown={handleMediaBtnDown}
                            onPointerUp={handleMediaBtnUp}
                            onPointerLeave={() => {
                              if (holdTimerRef.current) {
                                window.clearTimeout(holdTimerRef.current);
                                holdTimerRef.current = null;
                              }
                            }}
                            className="chrome-rim-btn w-[38px] h-[38px] shrink-0 cursor-pointer"
                          >
                            <span className="chrome-rim-btn-inner text-[#D4D4D8] hover:text-white transition-colors">
                              {mediaBtnMode === 'voice' ? (
                                <Mic className="w-[17px] h-[17px]" strokeWidth={1.9} />
                              ) : (
                                <TelegramVideoNoteIcon className="w-[18px] h-[18px]" />
                              )}
                            </span>
                          </button>
                        )
                      }
                    />
                  )}
                </div>
                </>
                )}
              </div>
            </div>
          </div>
        )}
        {/* Subtle Telegram Toast Feedback Pill */}
        {chatToast && (
          <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 z-40 px-4 py-1.5 rounded-full bg-[#1E1F28]/95 border border-white/[0.12] text-xs font-semibold text-white">
            {chatToast}
          </div>
        )}
      </section>

      {/* AUTHENTIC TELEGRAM SPOTLIGHT CONTEXT OVERLAY (Reactions Strip ABOVE + Spotlighted Bubble + Vertical Action Menu BELOW!) */}
      {contextMsg && (() => {
        const isMineCtx = contextMsg.senderId === user.id;
        const canTranslateCtx = contextMsg.msgType !== 'audio' && contextMsg.msgType !== 'video_note' && Boolean(contextMsg.content?.trim());
        const canCopyCtx = Boolean((contextMsg.transcript || contextMsg.content || '').trim());
        const canEditCtx = isMineCtx && contextMsg.msgType === 'text';
        const hasTranslationCtx = Boolean(translations[contextMsg.id]);

        return (
          <div
            onClick={() => setContextMsg(null)}
            className="fixed inset-0 z-[72] bg-black/74 flex flex-col items-center justify-center p-4 gap-3"
          >
            {/* 1. Floating Telegram Reaction Pill Strip ABOVE Message */}
            <div onClick={e => e.stopPropagation()} className="max-w-full">
              <TelegramReactionStrip
                onSelect={rId => toggleReaction(contextMsg.id, rId)}
                lang={lang}
              />
            </div>

            {/* 2. Spotlighted Selected Message Bubble */}
            <div
              onClick={e => e.stopPropagation()}
              className={`max-w-[85vw] sm:max-w-[380px] max-h-[28vh] overflow-y-auto px-4 py-2.5 text-[14.5px] leading-relaxed break-words shadow-2xl ${
                isMineCtx
                  ? 'rounded-[18px] rounded-ee-[5px] lm-msg-out'
                  : 'rounded-[18px] rounded-es-[5px] lm-msg-in'
              }`}
            >
              {!isMineCtx && (
                <div className="text-[11.5px] font-semibold text-[#60A5FA] mb-0.5">{contextMsg.displayName}</div>
              )}
              <div className="whitespace-pre-wrap">
                {contextMsg.msgType === 'audio'
                  ? `🎤 ${contextMsg.transcript || 'رسالة صوتية'}`
                  : contextMsg.msgType === 'video'
                    ? '🎬 فيديو'
                    : contextMsg.msgType === 'video_note'
                      ? '🎥 رسالة فيديو دائرية'
                      : contextMsg.msgType === 'image' && !contextMsg.content.trim()
                        ? '🖼️ صورة'
                        : translations[contextMsg.id]?.text || contextMsg.content}
              </div>
              <div className={`mt-1 text-[10.5px] font-mono-num text-end ${isMineCtx ? 'text-white/80' : 'text-[#8E8E93]'}`}>
                {contextMsg.isEdited && 'معدّلة · '}
                {formatClockTime(contextMsg.createdAt, lang)}
              </div>
            </div>

            {/* 3. Authentic Telegram Vertical Action Menu BELOW Message */}
            <div
              onClick={e => e.stopPropagation()}
              className="w-full max-w-[268px] rounded-2xl bg-[#1E1F28]/98 border border-white/[0.08] overflow-hidden shadow-2xl"
            >
              {contextSubmenu === 'main' ? (
                <div className="divide-y divide-white/[0.06] text-[14px] font-medium text-[#F1F1F2]">
                  {/* Reply */}
                  <button
                    type="button"
                    onClick={() => {
                      const target = contextMsg;
                      setContextMsg(null);
                      handleSelectReply(target);
                    }}
                    className="w-full h-12 px-4 flex items-center justify-between hover:bg-white/[0.07] active:bg-white/[0.11] cursor-pointer transition-colors"
                  >
                    <span>{lang === 'en' ? 'Reply' : 'رد'}</span>
                    <CornerUpLeft className="w-[18px] h-[18px] text-[#9EB5CF]" strokeWidth={1.9} />
                  </button>

                  {/* Copy */}
                  {canCopyCtx && (
                    <button
                      type="button"
                      onClick={() => {
                        const textToCopy = translations[contextMsg.id]?.text || contextMsg.transcript || contextMsg.content;
                        navigator.clipboard?.writeText(textToCopy);
                        setContextMsg(null);
                        showChatToast(lang === 'en' ? 'Message copied' : 'تم نسخ الرسالة');
                      }}
                      className="w-full h-12 px-4 flex items-center justify-between hover:bg-white/[0.07] active:bg-white/[0.11] cursor-pointer transition-colors"
                    >
                      <span>{lang === 'en' ? 'Copy' : 'نسخ'}</span>
                      <Copy className="w-[18px] h-[18px] text-[#9EB5CF]" strokeWidth={1.9} />
                    </button>
                  )}

                  {/* Translate */}
                  {canTranslateCtx && (
                    <button
                      type="button"
                      onClick={() => setContextSubmenu('translate')}
                      className="w-full h-12 px-4 flex items-center justify-between hover:bg-white/[0.07] active:bg-white/[0.11] cursor-pointer transition-colors"
                    >
                      <span>{hasTranslationCtx ? (lang === 'en' ? 'Translation...' : 'الترجمة...') : lang === 'en' ? 'Translate' : 'ترجمة'}</span>
                      <Languages className="w-[18px] h-[18px] text-[#38BDF8]" strokeWidth={1.9} />
                    </button>
                  )}

                  {/* Ask LM AI */}
                  <button
                    type="button"
                    onClick={() => {
                      const target = contextMsg;
                      setContextMsg(null);
                      if (editingMsg) cancelTelegramEdit();
                      setReplyTarget(target);
                      setSharedForAi(target);
                      setInvokeAiMode(true);
                    }}
                    className="w-full h-12 px-4 flex items-center justify-between hover:bg-white/[0.07] active:bg-white/[0.11] cursor-pointer transition-colors"
                  >
                    <span className="text-[#C4B5FD]">{lang === 'en' ? 'Ask LM AI' : 'اسأل LM AI'}</span>
                    <Sparkles className="w-[18px] h-[18px] text-[#A78BFA]" strokeWidth={1.9} />
                  </button>

                  {/* Pin / Unpin Message in Conversation */}
                  {activeConv && (
                    <button
                      type="button"
                      onClick={async () => {
                        const target = contextMsg;
                        const convId = activeConv.id;
                        setContextMsg(null);
                        try {
                          const res = await apiPost<{ ok: boolean; pinnedMessage: string | null }>(
                            `/api/conversations/${convId}/pin-message`,
                            { userId: user.id, messageId: target.id }
                          );
                          setConversations(prev =>
                            prev.map(c => (c.id === convId ? { ...c, pinnedMessage: res.pinnedMessage } : c))
                          );
                          showChatToast(res.pinnedMessage ? 'تم تثبيت الرسالة في المحادثة' : 'تم إلغاء تثبيت الرسالة');
                        } catch {
                          // ignore
                        }
                      }}
                      className="w-full h-12 px-4 flex items-center justify-between hover:bg-white/[0.07] active:bg-white/[0.11] cursor-pointer transition-colors"
                    >
                      <span>{lang === 'en' ? 'Pin message' : 'تثبيت الرسالة'}</span>
                      <Pin2026Icon active={Boolean(activeConv.pinnedMessage)} size={18} />
                    </button>
                  )}

                  {/* Edit (Telegram Bottom Composer Edit Mode — own text messages!) */}
                  {canEditCtx && (
                    <button
                      type="button"
                      onClick={() => startTelegramEdit(contextMsg)}
                      className="w-full h-12 px-4 flex items-center justify-between hover:bg-white/[0.07] active:bg-white/[0.11] cursor-pointer transition-colors"
                    >
                      <span>{lang === 'en' ? 'Edit' : 'تعديل'}</span>
                      <Pencil className="w-[18px] h-[18px] text-[#FE2C55]" strokeWidth={1.9} />
                    </button>
                  )}

                  {/* Delete (Opens Telegram Confirmation Dialog!) */}
                  {isMineCtx && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = contextMsg;
                        setContextMsg(null);
                        setDeleteConfirmMsg(target);
                      }}
                      className="w-full h-12 px-4 flex items-center justify-between text-[#FF595A] hover:bg-[#FF595A]/12 active:bg-[#FF595A]/18 cursor-pointer transition-colors"
                    >
                      <span>{lang === 'en' ? 'Delete' : 'حذف'}</span>
                      <Trash2 className="w-[18px] h-[18px] text-[#FF595A]" strokeWidth={1.9} />
                    </button>
                  )}
                </div>
              ) : (
                /* Telegram Nested Translate Language Picker inside the SAME Menu Card */
                <div className="flex flex-col max-h-[300px]">
                  <div className="h-11 px-3 border-b border-white/[0.08] flex items-center justify-between shrink-0">
                    <button
                      type="button"
                      onClick={() => setContextSubmenu('main')}
                      className="flex items-center gap-1 text-xs font-semibold text-[#38BDF8] hover:text-white cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                      <span>{lang === 'en' ? 'Back' : 'رجوع'}</span>
                    </button>
                    <span className="text-xs font-bold text-white">{lang === 'en' ? 'Translate to' : 'ترجمة إلى'}</span>
                    <span className="w-10" />
                  </div>

                  {hasTranslationCtx && (
                    <button
                      type="button"
                      onClick={() => {
                        const mid = contextMsg.id;
                        setTranslations(prev => {
                          const copy = { ...prev };
                          delete copy[mid];
                          return copy;
                        });
                        setContextMsg(null);
                      }}
                      className="w-full h-10 px-4 border-b border-white/[0.08] text-xs font-semibold text-[#FF595A] hover:bg-white/[0.06] text-start cursor-pointer"
                    >
                      {lang === 'en' ? 'Show original text' : 'إظهار النص الأصلي'}
                    </button>
                  )}

                  <div className="overflow-y-auto divide-y divide-white/[0.05]">
                    {WORLD_LANGUAGES.map(l => (
                      <button
                        key={l.code}
                        type="button"
                        onClick={() => translateMessage(contextMsg, l.code, l.label)}
                        className="w-full h-10 px-4 text-start text-[13.5px] text-[#E4E4E7] hover:bg-white/[0.08] hover:text-white flex items-center justify-between cursor-pointer transition-colors"
                      >
                        <span>{l.label}</span>
                        {translations[contextMsg.id]?.langLabel === l.label && (
                          <Check className="w-4 h-4 text-[#25F4EE]" strokeWidth={2.4} />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* AUTHENTIC TELEGRAM DELETE CONFIRMATION DIALOG */}
      {deleteConfirmMsg && (
        <div
          onClick={() => setDeleteConfirmMsg(null)}
          className="fixed inset-0 z-[75] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-[320px] rounded-2xl bg-[#1E1F28] border border-white/[0.09] p-5 space-y-4 shadow-2xl"
          >
            <div className="space-y-1.5">
              <h3 className="text-[16px] font-bold text-white">
                {lang === 'en' ? 'Delete message?' : 'حذف الرسالة؟'}
              </h3>
              <p className="text-[13px] text-[#9EB5CF] leading-relaxed">
                {lang === 'en'
                  ? 'Are you sure you want to permanently delete this message?'
                  : 'هل أنت متأكد أنك تريد حذف هذه الرسالة نهائيًا من المحادثة؟'}
              </p>
              {deleteConfirmMsg.content?.trim() && (
                <div className="mt-2 px-3 py-2 rounded-xl bg-black/25 text-xs text-[#D4D4D8] line-clamp-2">
                  {deleteConfirmMsg.content}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteConfirmMsg(null)}
                className="h-9 px-4 rounded-xl hover:bg-white/[0.08] text-[13px] font-semibold text-[#9EB5CF] hover:text-white cursor-pointer transition-colors"
              >
                {lang === 'en' ? 'Cancel' : 'إلغاء'}
              </button>
              <button
                type="button"
                onClick={() => deleteMessage(deleteConfirmMsg.id)}
                className="h-9 px-4 rounded-xl bg-[#FF595A]/15 hover:bg-[#FF595A]/25 text-[13px] font-bold text-[#FF595A] cursor-pointer transition-colors"
              >
                {lang === 'en' ? 'Delete' : 'حذف'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2026 Upgraded New Chat Modal: 1-on-1 DM Search + Group (up to 1,000) + Community (up to 100,000) */}
      {newChatOpen && (
        <StudioModalOverlay onClose={() => setNewChatOpen(false)}>
          <div className="p-5 space-y-3.5 max-h-[86vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
              <span className="text-sm font-bold text-white">{t(lang, 'new_chat')}</span>
              <CloseOrbButton onClick={() => setNewChatOpen(false)} />
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              {[
                { id: 'dm' as const, label: lang === 'en' ? 'Direct Chat' : 'محادثة فردية' },
                { id: 'group' as const, label: lang === 'en' ? 'Group' : 'مجموعة' },
                { id: 'community' as const, label: lang === 'en' ? 'Community' : 'مجتمع' },
              ].map(tabItem => (
                <button
                  key={tabItem.id}
                  type="button"
                  onClick={() => setNewChatType(tabItem.id)}
                  className={`flex-1 py-2 rounded-full border cursor-pointer transition-colors ${
                    newChatType === tabItem.id
                      ? 'bg-white text-black border-white font-semibold'
                      : 'border-white/[0.1] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {tabItem.label}
                </button>
              ))}
            </div>

            {newChatType === 'dm' ? (
              <div className="space-y-2.5">
                <div className="h-10 rounded-full bg-[#121212] border border-white/[0.1] px-3.5 flex items-center gap-2">
                  <Search className="w-3.5 h-3.5 text-[#7A7A85]" />
                  <input
                    autoFocus
                    value={dmSearch}
                    onChange={e => setDmSearch(e.target.value)}
                    placeholder={lang === 'en' ? 'Search by name or @username...' : 'ابحث بالاسم أو @اسم_المستخدم...'}
                    className="flex-1 bg-transparent text-xs text-white placeholder:text-[#585860] outline-none"
                  />
                </div>

                <div className="max-h-[260px] overflow-y-auto divide-y divide-white/[0.06] rounded-2xl border border-white/[0.07] bg-[#0B0B0F]">
                  {allUsers
                    .filter(u => u.id !== user.id)
                    .filter(
                      u =>
                        !dmSearch.trim() ||
                        u.displayName.toLowerCase().includes(dmSearch.toLowerCase()) ||
                        u.username.toLowerCase().includes(dmSearch.toLowerCase())
                    )
                    .map(u => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => startDirectDmWith(u)}
                        className="w-full px-3.5 py-2.5 flex items-center gap-3 hover:bg-white/[0.05] text-start cursor-pointer transition-colors"
                      >
                        <UserAvatar initials={u.avatarInitials} avatarUrl={u.avatarUrl} size={36} />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">{u.displayName}</div>
                        </div>
                        <span className="text-[11px] text-[#34D399] font-medium">{t(lang, 'message')}</span>
                      </button>
                    ))}
                </div>
              </div>
            ) : (
              <form onSubmit={createConversation} className="space-y-3">
                {/* Capacity Indicator */}
                <div className="px-3.5 py-2 rounded-2xl bg-[#10B981]/10 border border-[#34D399]/25 flex items-center justify-between text-[11px]">
                  <span className="text-[#6EE7B7] font-semibold flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    <span>
                      {newChatType === 'community'
                        ? lang === 'en'
                          ? 'Community Capacity'
                          : 'سعة المجتمع'
                        : lang === 'en'
                          ? 'Group Capacity'
                          : 'سعة المجموعة'}
                    </span>
                  </span>
                  <span className="font-mono-num font-bold text-white">
                    {newChatType === 'community'
                      ? lang === 'en'
                        ? 'Up to 100,000 members'
                        : 'حتى 100,000 عضو'
                      : lang === 'en'
                        ? 'Up to 1,000 members'
                        : 'حتى 1,000 عضو'}
                  </span>
                </div>

                <input
                  value={newChatTitle}
                  onChange={e => setNewChatTitle(e.target.value)}
                  placeholder={
                    newChatType === 'group'
                      ? lang === 'en'
                        ? 'Group name...'
                        : 'اسم المجموعة...'
                      : lang === 'en'
                        ? 'Community name...'
                        : 'اسم المجتمع...'
                  }
                  className="w-full h-11 rounded-2xl bg-[#121212] border border-white/[0.1] px-3.5 text-xs text-white outline-none focus:border-[#34D399]/50"
                />

                <input
                  value={newChatDesc}
                  onChange={e => setNewChatDesc(e.target.value)}
                  placeholder={lang === 'en' ? 'Short description (optional)...' : 'وصف مختصر (اختياري)...'}
                  className="w-full h-10 rounded-2xl bg-[#121212] border border-white/[0.1] px-3.5 text-xs text-white outline-none focus:border-[#34D399]/50"
                />

                {/* Searchable Initial Members Picker */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-[#A1A1AA] px-1">
                    <span>{lang === 'en' ? 'Add initial members' : 'إضافة أعضاء (اختياري)'}</span>
                    <span className="font-mono-num text-[#34D399]">{newChatMemberIds.length}</span>
                  </div>
                  <div className="h-9 rounded-full bg-[#121212] border border-white/[0.09] px-3 flex items-center gap-2">
                    <Search className="w-3 h-3 text-[#7A7A85]" />
                    <input
                      value={newChatMemberSearch}
                      onChange={e => setNewChatMemberSearch(e.target.value)}
                      placeholder={lang === 'en' ? 'Filter people...' : 'ابحث عن أعضاء...'}
                      className="flex-1 bg-transparent text-[11.5px] text-white placeholder:text-[#585860] outline-none"
                    />
                  </div>
                  <div className="max-h-[130px] overflow-y-auto divide-y divide-white/[0.05] rounded-2xl border border-white/[0.07] bg-[#0B0B0F]">
                    {allUsers
                      .filter(u => u.id !== user.id)
                      .filter(
                        u =>
                          !newChatMemberSearch.trim() ||
                          u.displayName.toLowerCase().includes(newChatMemberSearch.toLowerCase()) ||
                          u.username.toLowerCase().includes(newChatMemberSearch.toLowerCase())
                      )
                      .map(u => {
                        const selected = newChatMemberIds.includes(u.id);
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() =>
                              setNewChatMemberIds(prev =>
                                prev.includes(u.id) ? prev.filter(id => id !== u.id) : [...prev, u.id]
                              )
                            }
                            className="w-full px-3 py-2 flex items-center gap-2.5 hover:bg-white/[0.05] text-start cursor-pointer"
                          >
                            <UserAvatar initials={u.avatarInitials} avatarUrl={u.avatarUrl} size={28} />
                            <div className="min-w-0 flex-1">
                              <div className="text-[11.5px] font-semibold text-white truncate">{u.displayName}</div>
                            </div>
                            <span
                              className={`w-4.5 h-4.5 rounded-full border flex items-center justify-center ${
                                selected ? 'bg-[#34D399] border-[#34D399] text-black' : 'border-white/25'
                              }`}
                            >
                              {selected && <Check className="w-3 h-3" strokeWidth={3} />}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setNewChatAiEnabled(v => !v)}
                  className={`w-full px-3.5 py-2.5 rounded-2xl border text-xs flex items-center justify-between cursor-pointer transition-colors text-start gap-2 ${
                    newChatAiEnabled
                      ? 'bg-white/[0.08] border-white/25 text-white'
                      : 'bg-[#121212] border-white/[0.08] text-[#8E8E93]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>{t(lang, 'ai_permanent_member')}</span>
                  </span>
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${newChatAiEnabled ? 'bg-[#34D399]' : 'bg-[#585860]'}`} />
                </button>

                <div className="flex justify-end pt-1">
                  <PublishActionButton
                    type="submit"
                    variant="luminous"
                    disabled={!newChatTitle.trim()}
                    label={
                      newChatType === 'group'
                        ? lang === 'en'
                          ? 'Create Group'
                          : 'إنشاء المجموعة'
                        : lang === 'en'
                          ? 'Create Community'
                          : 'إنشاء المجتمع'
                    }
                  />
                </div>
              </form>
            )}
          </div>
        </StudioModalOverlay>
      )}

      {/* FULL-SCREEN 2026 GROUP / COMMUNITY INFO PAGE */}
      {infoOpen && activeConv && (
        <div className="fixed inset-0 z-[72] bg-[#08080B] text-white flex flex-col overflow-hidden">
          <input
            ref={convAvatarInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            onChange={handleConvAvatarUpload}
            className="hidden"
          />

          {/* Floating Corner Navigation Controls (ZERO Rigid Top Bar!) */}
          <div className="pointer-events-none sticky top-3 inset-x-4 px-4 flex items-center justify-between max-w-[660px] w-full mx-auto z-20">
            <button
              type="button"
              onClick={() => setInfoOpen(false)}
              className="pointer-events-auto h-10 ps-2.5 pe-4 rounded-full bg-[#181920]/84 backdrop-blur-xl border border-white/[0.1] text-white inline-flex items-center gap-2 cursor-pointer shadow-lg transition-colors"
            >
              <BackIcon className="w-4 h-4" />
              <span className="text-xs font-bold">
                {activeConv.type === 'community' ? t(lang, 'community_info') : t(lang, 'group_info')}
              </span>
            </button>
            <button
              type="button"
              onClick={() => togglePinConversation(activeConv.id)}
              title={activeConv.isPinned ? t(lang, 'unpin_chat') : t(lang, 'pin_chat')}
              className={`pointer-events-auto w-10 h-10 rounded-full backdrop-blur-xl border flex items-center justify-center cursor-pointer shadow-lg transition-colors ${
                activeConv.isPinned
                  ? 'bg-[#10B981]/25 border-[#34D399]/40 text-[#34D399]'
                  : 'bg-[#181920]/84 border-white/[0.1] text-white'
              }`}
            >
              <Pin2026Icon active={activeConv.isPinned} size={15} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-6 max-w-[660px] w-full mx-auto space-y-6 pb-20">
            {infoFeedback && (
              <div className="px-4 py-2.5 rounded-2xl bg-[#10B981]/15 border border-[#34D399]/35 text-xs text-[#6EE7B7] text-center">
                {infoFeedback}
              </div>
            )}

            {/* Group Identity Hero */}
            <div className="flex flex-col items-center text-center gap-3">
              <div className="relative">
                <UserAvatar initials={activeConv.title.slice(0, 2)} avatarUrl={activeConv.avatarUrl} size={92} />
                {activeConv.creatorId === user.id && (
                  <button
                    type="button"
                    disabled={uploadingConvAvatar}
                    onClick={() => convAvatarInputRef.current?.click()}
                    title={lang === 'en' ? 'Change photo' : 'تغيير الصورة'}
                    className="absolute -bottom-1 -end-1 w-9 h-9 rounded-full bg-[#15151C] border border-white/20 text-white hover:bg-white hover:text-black flex items-center justify-center cursor-pointer transition-colors shadow-xl"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>
                )}
              </div>

              {editingInfo ? (
                <form onSubmit={saveConvDetails} className="w-full max-w-[420px] space-y-2.5 text-start">
                  <input
                    value={editConvTitle}
                    onChange={e => setEditConvTitle(e.target.value)}
                    className="w-full h-11 rounded-2xl bg-[#121218] border border-white/[0.15] px-4 text-sm text-white outline-none"
                  />
                  <textarea
                    rows={2}
                    value={editConvDesc}
                    onChange={e => setEditConvDesc(e.target.value)}
                    placeholder={lang === 'en' ? 'Description...' : 'الوصف...'}
                    className="w-full rounded-2xl bg-[#121218] border border-white/[0.15] p-3 text-xs text-white outline-none resize-none"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingInfo(false)}
                      className="px-3.5 py-1.5 rounded-full bg-white/[0.08] text-xs text-[#C4C4CC] cursor-pointer"
                    >
                      {t(lang, 'cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={savingConvInfo || !editConvTitle.trim()}
                      className="px-4 py-1.5 rounded-full bg-white text-black text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {t(lang, 'save')}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-1.5">
                  <h2 className="text-xl font-bold text-white">{activeConv.title}</h2>
                  {activeConv.description && (
                    <p className="text-xs text-[#A1A1AA] max-w-[420px] leading-relaxed">{activeConv.description}</p>
                  )}
                  <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                    <span className="px-3 py-1 rounded-full bg-white/[0.06] border border-white/[0.1] text-[11px] font-mono-num text-[#D4D4D8] flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-[#34D399]" />
                      <span>
                        {activeConv.memberCount.toLocaleString()} /{' '}
                        {(activeConv.maxMembers || (activeConv.type === 'community' ? 100000 : 1000)).toLocaleString()}{' '}
                        {lang === 'en' ? 'max' : 'عضو'}
                      </span>
                    </span>
                    {activeConv.creatorId === user.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditConvTitle(activeConv.title);
                          setEditConvDesc(activeConv.description || '');
                          setEditingInfo(true);
                        }}
                        className="px-3 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-[11px] font-medium text-white cursor-pointer transition-colors"
                      >
                        {t(lang, 'edit')}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Quick Group Voice Call Trigger */}
              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setInfoOpen(false);
                    startVoiceCall();
                  }}
                  className="h-10 px-5 rounded-full bg-gradient-to-r from-[#10B981] to-[#34D399] text-black text-xs font-bold flex items-center gap-2 cursor-pointer hover:opacity-95"
                >
                  <Phone className="w-4 h-4" />
                  <span>{lang === 'en' ? 'Start Group Voice Call' : 'بدء مكالمة صوتية جماعية'}</span>
                </button>
              </div>
            </div>

            {/* SHARED MEDIA, VIDEOS, LINKS & AUDIO HUB */}
            {(() => {
              const sharedPhotos = messages
                .filter(m => m.msgType === 'image' && m.mediaUrl)
                .flatMap(m => parseMediaUrls(m.mediaUrl).map((url, i) => ({ id: `${m.id}_${i}`, url })));
              const sharedVideos = messages.filter(m => (m.msgType === 'video' || m.msgType === 'video_note') && m.mediaUrl);
              const sharedAudio = messages.filter(m => m.msgType === 'audio' && m.mediaUrl);
              const sharedLinks = messages
                .map(m => ({ msg: m, embed: extractChatRichEmbed(m) }))
                .filter(x => x.embed !== null);

              return (
                <div className="rounded-2xl bg-[#16171D] border border-white/[0.08] overflow-hidden">
                  <div className="flex items-center border-b border-white/[0.07] px-2 pt-2 gap-1 overflow-x-auto no-scrollbar">
                    {[
                      { id: 'photos' as const, label: `الصور (${sharedPhotos.length})` },
                      { id: 'videos' as const, label: `الفيديوهات (${sharedVideos.length})` },
                      { id: 'links' as const, label: `الروابط (${sharedLinks.length})` },
                      { id: 'audio' as const, label: `الصوتيات (${sharedAudio.length})` },
                    ].map(tItem => (
                      <button
                        key={tItem.id}
                        type="button"
                        onClick={() => setSharedMediaTab(tItem.id)}
                        className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer shrink-0 ${
                          sharedMediaTab === tItem.id
                            ? 'border-[#25F4EE] text-white'
                            : 'border-transparent text-[#8E8E93] hover:text-white'
                        }`}
                      >
                        {tItem.label}
                      </button>
                    ))}
                  </div>

                  <div className="p-3 max-h-[260px] overflow-y-auto">
                    {sharedMediaTab === 'photos' ? (
                      sharedPhotos.length === 0 ? (
                        <div className="py-6 text-center text-xs text-[#7A7A85]">لا توجد صور مشتركة</div>
                      ) : (
                        <div className="grid grid-cols-3 gap-1.5">
                          {sharedPhotos.map((ph, idx) => (
                            <button
                              key={ph.id}
                              type="button"
                              onClick={() => setChatLightbox({ urls: sharedPhotos.map(x => x.url), idx })}
                              className="aspect-square rounded-xl overflow-hidden bg-black cursor-pointer"
                            >
                              <img src={ph.url} alt="" className="w-full h-full object-cover" />
                            </button>
                          ))}
                        </div>
                      )
                    ) : sharedMediaTab === 'videos' ? (
                      sharedVideos.length === 0 ? (
                        <div className="py-6 text-center text-xs text-[#7A7A85]">لا توجد فيديوهات مشتركة</div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          {sharedVideos.map(v => (
                            <div key={v.id} className="rounded-xl overflow-hidden bg-black border border-white/[0.08]">
                              <video src={v.mediaUrl!} controls playsInline preload="metadata" className="w-full h-28 object-cover" />
                            </div>
                          ))}
                        </div>
                      )
                    ) : sharedMediaTab === 'links' ? (
                      sharedLinks.length === 0 ? (
                        <div className="py-6 text-center text-xs text-[#7A7A85]">لا توجد روابط مشتركة</div>
                      ) : (
                        <div className="space-y-2">
                          {sharedLinks.map(({ msg, embed }) => (
                            <a
                              key={msg.id}
                              href={embed!.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] transition-colors"
                            >
                              <div className="text-xs font-semibold text-[#38BDF8] truncate" dir="ltr">
                                {embed!.url}
                              </div>
                              <div className="text-[10.5px] text-[#8E8E93] mt-0.5">
                                {msg.displayName} · {formatChatListTime(msg.createdAt, lang)}
                              </div>
                            </a>
                          ))}
                        </div>
                      )
                    ) : sharedAudio.length === 0 ? (
                      <div className="py-6 text-center text-xs text-[#7A7A85]">لا توجد رسائل صوتية مشتركة</div>
                    ) : (
                      <div className="space-y-1.5">
                        {sharedAudio.map(a => (
                          <div key={a.id} className="py-1.5">
                            <SmartVoicePill url={a.mediaUrl!} transcript={a.transcript} compact />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* ONE-TIME PERMANENT LM AI MEMBER ACTIVATION (Owner-Only Inside Group Info!) */}
            {activeConv.type !== 'dm' && (
              <div className="p-4 rounded-2xl bg-[#111117] border border-white/[0.1] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#34D399]" />
                    <span className="text-xs font-bold text-white">LM AI</span>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold ${
                      activeConv.aiEnabled
                        ? 'bg-[#10B981]/20 text-[#6EE7B7]'
                        : 'bg-white/[0.07] text-[#8E8E93]'
                    }`}
                  >
                    {activeConv.aiEnabled
                      ? lang === 'en'
                        ? 'Active Permanently'
                        : 'مفعّل بشكل دائم'
                      : lang === 'en'
                        ? 'Not Activated'
                        : 'غير مفعّل'}
                  </span>
                </div>

                {activeConv.aiEnabled ? (
                  <p className="text-xs text-[#A1A1AA] leading-relaxed flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#34D399] shrink-0" />
                    <span>{t(lang, 'ai_already_active')}</span>
                  </p>
                ) : activeConv.creatorId === user.id ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-[#9E9EA8] leading-relaxed">
                      {lang === 'en'
                        ? 'Activate LM AI once as a permanent member who understands group context when mentioned. Once activated, it stays active permanently.'
                        : 'فعّل LM AI مرة واحدة كعضو دائم يقرأ سياق المجموعة عند استدعائه. بمجرد التفعيل يبقى نشطًا بشكل دائم.'}
                    </p>
                    <button
                      type="button"
                      disabled={togglingAiMode}
                      onClick={activatePermanentGroupAi}
                      className="w-full h-10 rounded-full bg-white text-black text-xs font-bold flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>
                        {togglingAiMode
                          ? lang === 'en'
                            ? 'Activating...'
                            : 'جارٍ التفعيل...'
                          : t(lang, 'ai_permanent_member')}
                      </span>
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-[#8E8E93]">
                    {lang === 'en'
                      ? 'Only the group creator can activate LM AI as a permanent member.'
                      : 'منشئ المجموعة فقط يمكنه تفعيل LM AI كعضو دائم.'}
                  </p>
                )}
              </div>
            )}

            {/* Searchable Members List */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#E4E4E7]">
                  {lang === 'en' ? 'Members' : 'الأعضاء'} ({activeConv.memberCount.toLocaleString()})
                </span>
              </div>
              <div className="h-10 rounded-full bg-[#111117] border border-white/[0.1] px-3.5 flex items-center gap-2">
                <Search className="w-3.5 h-3.5 text-[#7A7A85]" />
                <input
                  value={infoMemberSearch}
                  onChange={e => setInfoMemberSearch(e.target.value)}
                  placeholder={lang === 'en' ? 'Search members...' : 'ابحث في الأعضاء...'}
                  className="flex-1 bg-transparent text-xs text-white placeholder:text-[#63636C] outline-none"
                />
              </div>
              <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] bg-[#0D0D12] overflow-hidden">
                {allUsers
                  .filter(
                    u =>
                      !infoMemberSearch.trim() ||
                      u.displayName.toLowerCase().includes(infoMemberSearch.toLowerCase()) ||
                      u.username.toLowerCase().includes(infoMemberSearch.toLowerCase())
                  )
                  .map(member => (
                    <div
                      key={member.id}
                      className="w-full px-4 py-3 flex items-center justify-between gap-2 hover:bg-white/[0.03] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setInfoOpen(false);
                          onOpenProfile?.(member.id);
                        }}
                        className="flex items-center gap-3 min-w-0 flex-1 text-start cursor-pointer"
                      >
                        <UserAvatar initials={member.avatarInitials} avatarUrl={member.avatarUrl} size={38} />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                            <span>{member.displayName}</span>
                            {member.id === activeConv.creatorId && (
                              <span className="px-2 py-0.5 rounded-full bg-[#FBBF24]/18 text-[#FBBF24] text-[9.5px] font-semibold">
                                {lang === 'en' ? 'Owner' : 'المؤسس'}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      {member.id !== user.id && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleFollowUser(member.id)}
                            className={`h-7 px-2.5 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                              followedIds.has(member.id)
                                ? 'bg-white/[0.08] text-[#D4D4D8] hover:bg-[#FE2C55]/18 hover:text-[#FDA4AF]'
                                : 'bg-[#FE2C55] text-white hover:bg-[#E5254B]'
                            }`}
                          >
                            {followedIds.has(member.id) ? 'إلغاء المتابعة' : 'متابعة'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setInfoOpen(false);
                              startDirectDmWith(member);
                            }}
                            title="مراسلة خاصة"
                            className="w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.15] text-white flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <CornerUpLeft className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            </div>

            {/* Clear Chat & Delete Group Controls (2-Step Safe Confirmations — ZERO Trash2!) */}
            <div className="space-y-2.5 pt-2 border-t border-white/[0.08]">
              {confirmClearChat ? (
                <div className="p-3.5 rounded-2xl bg-[#15151C] border border-white/[0.15] flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs text-white">
                    {lang === 'en' ? 'Clear all messages in this chat?' : 'هل تريد مسح جميع الرسائل في هذه المحادثة؟'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmClearChat(false)}
                      className="px-3 py-1.5 rounded-full bg-white/[0.08] text-xs text-[#C4C4CC] cursor-pointer"
                    >
                      {t(lang, 'cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={clearActiveChatMessages}
                      className="px-3.5 py-1.5 rounded-full bg-white text-black text-xs font-bold cursor-pointer"
                    >
                      {lang === 'en' ? 'Confirm Clear' : 'تأكيد المسح'}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearChat(true)}
                  className="w-full px-4 py-3 rounded-2xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-[#E4E4E7] flex items-center gap-2.5 cursor-pointer transition-colors"
                >
                  <Eraser className="w-4 h-4 text-[#FBBF24]" />
                  <span>{t(lang, 'clear_chat')}</span>
                </button>
              )}

              {activeConv.type !== 'dm' && (
                activeConv.isJoined === false ? (
                  <button
                    type="button"
                    disabled={membershipLoading}
                    onClick={() => joinOrSubscribeConv(activeConv.id, activeConv.type === 'community')}
                    className="w-full px-4 py-3 rounded-2xl bg-[#10B981]/18 hover:bg-[#10B981]/28 border border-[#34D399]/35 text-xs font-bold text-[#6EE7B7] flex items-center gap-2.5 cursor-pointer transition-colors disabled:opacity-50"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>{activeConv.type === 'community' ? 'اشتراك مجددًا في القناة' : 'الانضمام مجددًا للمجموعة'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={membershipLoading}
                    onClick={() => leaveOrUnsubscribeConv(activeConv.id, activeConv.type === 'community')}
                    className="w-full px-4 py-3 rounded-2xl bg-[#F59E0B]/12 hover:bg-[#F59E0B]/20 border border-[#FBBF24]/25 text-xs font-semibold text-[#FDE68A] flex items-center gap-2.5 cursor-pointer transition-colors disabled:opacity-50"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{activeConv.type === 'community' ? 'إلغاء الاشتراك من القناة' : 'مغادرة المجموعة'}</span>
                  </button>
                )
              )}

              {activeConv.type !== 'dm' && activeConv.creatorId === user.id && (
                confirmDeleteConv ? (
                  <div className="p-3.5 rounded-2xl bg-[#EF4444]/12 border border-[#FB7185]/35 flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs text-[#FDA4AF] font-medium">
                      {lang === 'en'
                        ? 'Permanently delete this entire group and its messages?'
                        : 'سيتم حذف المجموعة وجميع رسائلها نهائيًا. هل أنت متأكد؟'}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteConv(false)}
                        className="px-3 py-1.5 rounded-full bg-white/[0.08] text-xs text-white cursor-pointer"
                      >
                        {t(lang, 'cancel')}
                      </button>
                      <button
                        type="button"
                        onClick={deleteActiveConversation}
                        className="px-3.5 py-1.5 rounded-full bg-[#EF4444] text-white text-xs font-bold cursor-pointer"
                      >
                        {lang === 'en' ? 'Delete Permanently' : 'حذف نهائي'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteConv(true)}
                    className="w-full px-4 py-3 rounded-2xl bg-[#EF4444]/10 hover:bg-[#EF4444]/20 border border-[#FB7185]/25 text-xs font-semibold text-[#FDA4AF] flex items-center gap-2.5 cursor-pointer transition-colors"
                  >
                    <AlertTriangle className="w-4 h-4" />
                    <span>{t(lang, 'delete_group')}</span>
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      )}

      {/* Unified Chat Hub Bottom Sheet ("المجمع": Search + Wallpapers + Info + Mutual-Consent AI Companion) */}
      <AnimatePresence>
        {hubOpen && activeConv && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setHubOpen(false)}
            className="fixed inset-0 z-[72] bg-black/62 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 36 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 28 }}
              transition={{ type: 'spring', stiffness: 400, damping: 32 }}
              onClick={e => e.stopPropagation()}
              style={{ paddingBottom: 'max(18px, calc(env(safe-area-inset-bottom) + 12px))' }}
              className="w-full sm:max-w-[440px] max-h-[82dvh] rounded-t-[26px] sm:rounded-[26px] bg-[#16171D] border-t sm:border border-white/[0.1] overflow-y-auto text-start shadow-2xl"
            >
              <div className="px-4 pt-3.5 pb-2 flex items-center justify-between gap-2 sticky top-0 bg-[#16171D]/92 backdrop-blur-xl z-10">
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-full bg-white/[0.08] flex items-center justify-center text-[#25F4EE]">
                    <LayoutGrid className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="text-sm font-bold text-white">المجمع</div>
                    <div className="text-[11px] text-[#8E8E93] truncate max-w-[220px]">{activeConv.title}</div>
                  </div>
                </div>
                <CloseOrbButton size="sm" onClick={() => setHubOpen(false)} />
              </div>

              <div className="p-4 space-y-4">
                {/* 1. Quick Hub Actions: Search + Details + Follow / Leave */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setHubOpen(false);
                      setMsgSearchOpen(true);
                      setMsgSearchQ('');
                      setSearchMatchIdx(0);
                    }}
                    className="h-12 px-3.5 rounded-2xl bg-[#1E1F28] hover:bg-[#252731] border border-white/[0.08] flex items-center gap-2.5 text-xs font-semibold text-white cursor-pointer transition-colors"
                  >
                    <Search className="w-4 h-4 text-[#25F4EE] shrink-0" />
                    <span>البحث في المحادثة</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setHubOpen(false);
                      if (activeConv.type !== 'dm') {
                        setEditConvTitle(activeConv.title);
                        setEditConvDesc(activeConv.description || '');
                        setEditingInfo(false);
                        setConfirmClearChat(false);
                        setConfirmDeleteConv(false);
                        setInfoOpen(true);
                      } else if (activeConv.peerUserId && onOpenProfile) {
                        onOpenProfile(activeConv.peerUserId);
                      }
                    }}
                    className="h-12 px-3.5 rounded-2xl bg-[#1E1F28] hover:bg-[#252731] border border-white/[0.08] flex items-center gap-2.5 text-xs font-semibold text-white cursor-pointer transition-colors"
                  >
                    <Users className="w-4 h-4 text-[#FE2C55] shrink-0" />
                    <span>{activeConv.type !== 'dm' ? 'تفاصيل المجموعة' : 'الملف الشخصي'}</span>
                  </button>

                  {activeConv.type === 'dm' && activeConv.peerUserId && activeConv.peerUserId !== user.id && (
                    !followedIds.has(activeConv.peerUserId) ? (
                      <button
                        type="button"
                        onClick={() => toggleFollowUser(activeConv.peerUserId!)}
                        className="col-span-2 h-11 px-4 rounded-2xl border bg-[#FE2C55] border-[#FE2C55] text-white hover:bg-[#E5254B] flex items-center justify-center gap-2 text-xs font-bold cursor-pointer transition-colors"
                      >
                        <UserPlus className="w-4 h-4" />
                        <span>متابعة {activeConv.title}</span>
                      </button>
                    ) : (activeConv.isFriend || activeConv.peerFollowsMe) ? (
                      <div className="col-span-2 h-10 px-4 rounded-2xl bg-[#10B981]/12 border border-[#34D399]/30 flex items-center justify-center gap-2 text-xs font-bold text-[#6EE7B7]">
                        <UserCheck className="w-4 h-4" />
                        <span>أنت و{activeConv.title} أصدقاء</span>
                      </div>
                    ) : null
                  )}

                  {activeConv.type !== 'dm' && (
                    <button
                      type="button"
                      disabled={membershipLoading}
                      onClick={() =>
                        activeConv.isJoined === false
                          ? joinOrSubscribeConv(activeConv.id, activeConv.type === 'community')
                          : leaveOrUnsubscribeConv(activeConv.id, activeConv.type === 'community')
                      }
                      className={`col-span-2 h-11 px-4 rounded-2xl border flex items-center justify-center gap-2 text-xs font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                        activeConv.isJoined === false
                          ? 'bg-[#10B981]/18 border-[#34D399]/35 text-[#6EE7B7]'
                          : 'bg-[#F59E0B]/12 border-[#FBBF24]/25 text-[#FDE68A] hover:bg-[#F59E0B]/20'
                      }`}
                    >
                      {activeConv.isJoined === false ? (
                        <>
                          <UserPlus className="w-4 h-4" />
                          <span>{activeConv.type === 'community' ? 'اشتراك في القناة' : 'انضمام للمجموعة'}</span>
                        </>
                      ) : (
                        <>
                          <LogOut className="w-4 h-4" />
                          <span>{activeConv.type === 'community' ? 'إلغاء الاشتراك' : 'مغادرة المجموعة'}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* 2. Wallpapers & Colors */}
                <div className="rounded-2xl bg-[#1E1F28] border border-white/[0.08] p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <Palette className="w-4 h-4 text-[#25F4EE]" />
                    <span>ألوان وخلفية المحادثة</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {CHAT_WALLPAPERS.map(wp => {
                      const active = chatWallpaper === wp.id;
                      return (
                        <button
                          key={wp.id}
                          type="button"
                          onClick={() => setChatWallpaper(wp.id)}
                          className={`p-2 rounded-xl border flex flex-col items-center gap-1.5 text-[11px] cursor-pointer transition-colors ${
                            active
                              ? 'bg-white/[0.1] border-[#25F4EE]/55 text-white font-semibold'
                              : 'bg-[#16171D] border-white/[0.08] text-[#A6A7B2] hover:text-white'
                          }`}
                        >
                          <span
                            style={{ backgroundColor: wp.swatch, borderColor: wp.accent }}
                            className="w-6 h-6 rounded-full border-2 block"
                          />
                          <span className="truncate max-w-full">{lang === 'en' ? wp.labelEn : wp.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Mutual-Consent 3rd-Person AI Companion Experience */}
                <div className="rounded-2xl bg-[#1E1F28] border border-white/[0.08] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#25F4EE]" />
                      <span className="text-xs font-bold text-white">تجربة الـ AI المتفاعل كشخص ثالث</span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                        activeConv.aiCompanion?.active
                          ? 'bg-[#25F4EE]/15 text-[#25F4EE]'
                          : activeConv.aiCompanion?.status === 'pending'
                            ? 'bg-[#FBBF24]/15 text-[#FBBF24]'
                            : activeConv.aiCompanion?.status === 'declined'
                              ? 'bg-[#FE2C55]/15 text-[#FE2C55]'
                              : 'bg-white/[0.08] text-[#8E8E93]'
                      }`}
                    >
                      {activeConv.aiCompanion?.active
                        ? 'مفعّل بموافقة الطرفين ✓'
                        : activeConv.aiCompanion?.status === 'pending'
                          ? 'بانتظار موافقة الطرف الثاني'
                          : activeConv.aiCompanion?.status === 'declined'
                            ? 'غير مفعّل (تم الرفض)'
                            : 'متوقف'}
                    </span>
                  </div>

                  <p className="text-[11.5px] text-[#A6A7B2] leading-relaxed">
                    عند الموافقة، يشارك معكما LM AI كشخص ثالث طبيعي: يتفاعل بالإيموجي على الرسائل ويجيب عند الحاجة على فترات متقطعة. يتطلب موافقة الطرف الثاني دائمًا (بينما سؤاله عبر @LM متاح لك فورًا في أي وقت بدون إذن).
                  </p>

                  {activeConv.aiCompanion?.active ? (
                    <button
                      type="button"
                      disabled={consentLoading}
                      onClick={() => submitAiCompanionConsent(activeConv.id, 'disable')}
                      className="w-full h-10 rounded-xl bg-white/[0.08] hover:bg-[#FE2C55]/20 text-xs font-semibold text-white hover:text-[#FE2C55] cursor-pointer transition-colors disabled:opacity-50"
                    >
                      إيقاف التفاعل التلقائي في هذه المحادثة
                    </button>
                  ) : activeConv.aiCompanion?.needsMyApproval ? (
                    <div className="p-3 rounded-xl bg-[#16171D] border border-[#25F4EE]/30 space-y-2.5">
                      <div className="text-xs font-semibold text-white">
                        {activeConv.aiCompanion.requestedByName || activeConv.title} وافق على التجربة — هل توافق أنت أيضًا؟
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={consentLoading}
                          onClick={() => submitAiCompanionConsent(activeConv.id, 'accept')}
                          className="h-9 rounded-xl bg-[#FE2C55] hover:bg-[#E5254B] text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                        >
                          موافق
                        </button>
                        <button
                          type="button"
                          disabled={consentLoading}
                          onClick={() => submitAiCompanionConsent(activeConv.id, 'decline')}
                          className="h-9 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-[#D4D4D8] cursor-pointer disabled:opacity-50"
                        >
                          رفض
                        </button>
                      </div>
                    </div>
                  ) : activeConv.aiCompanion?.myDecision === 'accepted' ? (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-[#FBBF24] font-medium">
                        وافقت ✓ — في انتظار موافقة الطرف الثاني
                      </span>
                      <button
                        type="button"
                        disabled={consentLoading}
                        onClick={() => submitAiCompanionConsent(activeConv.id, 'disable')}
                        className="px-3 py-1.5 rounded-lg bg-white/[0.08] text-[11px] text-white cursor-pointer"
                      >
                        إلغاء الطلب
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={consentLoading}
                      onClick={() => submitAiCompanionConsent(activeConv.id, 'accept')}
                      className="w-full h-10 rounded-xl bg-[#FE2C55] hover:bg-[#E5254B] text-xs font-bold text-white flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>موافق — إرسال دعوة التفعيل للطرف الثاني</span>
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Real-Time Bottom-Up Consent Notification Popup when Friend Requests Mutual Interactive AI */}
      <AnimatePresence>
        {(() => {
          const pendingConv =
            activeConv?.aiCompanion?.needsMyApproval && !dismissedConsentIds[activeConv.id]
              ? activeConv
              : conversations.find(c => c.aiCompanion?.needsMyApproval && !dismissedConsentIds[c.id]) || null;
          if (!pendingConv || hubOpen) return null;
          return (
            <motion.div
              key={`consent_${pendingConv.id}`}
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 36 }}
              transition={{ type: 'spring', stiffness: 400, damping: 30 }}
              style={{
                bottom: 'max(14px, env(safe-area-inset-bottom) + 10px)',
                transform: 'translate3d(0, calc(-1 * var(--lm-kb-offset, 0px)), 0)',
              }}
              className="fixed inset-x-3 sm:inset-x-auto sm:end-5 z-[68] sm:w-[390px] rounded-2xl bg-[#181920]/98 backdrop-blur-2xl border border-[#25F4EE]/35 p-4 shadow-2xl space-y-3 text-start"
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-9 h-9 rounded-full bg-[#25F4EE]/15 text-[#25F4EE] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">
                      دعوة لتفعيل الـ AI المتفاعل
                    </div>
                    <div className="text-[11px] text-[#A6A7B2] leading-snug mt-0.5">
                      <span className="font-semibold text-white">
                        {pendingConv.aiCompanion?.requestedByName || pendingConv.title}
                      </span>{' '}
                      وافق على مشاركة AI معكما كشخص ثالث في الدردشة. لو موافق على التجربة اضغط موافق.
                    </div>
                  </div>
                </div>
                <CloseOrbButton
                  size="xs"
                  onClick={() => setDismissedConsentIds(prev => ({ ...prev, [pendingConv.id]: true }))}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={consentLoading}
                  onClick={() => submitAiCompanionConsent(pendingConv.id, 'accept')}
                  className="h-9 rounded-xl bg-[#FE2C55] hover:bg-[#E5254B] text-xs font-bold text-white cursor-pointer transition-colors disabled:opacity-50"
                >
                  موافق، فعّل الآن
                </button>
                <button
                  type="button"
                  disabled={consentLoading}
                  onClick={() => submitAiCompanionConsent(pendingConv.id, 'decline')}
                  className="h-9 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-[#D4D4D8] cursor-pointer transition-colors disabled:opacity-50"
                >
                  رفض
                </button>
              </div>
            </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* Full-Screen Telegram-Style Photo Collage Lightbox */}
      {chatLightbox && (
        <div
          onClick={() => setChatLightbox(null)}
          className="fixed inset-0 z-[80] bg-[#000000]/92 backdrop-blur-lg flex flex-col items-center justify-center p-4"
        >
          <div className="absolute top-4 end-4 z-10 flex items-center gap-2">
            {chatLightbox.urls.length > 1 && (
              <span className="px-3 py-1 rounded-full bg-white/10 text-xs font-mono-num text-white">
                {chatLightbox.idx + 1} / {chatLightbox.urls.length}
              </span>
            )}
            <CloseOrbButton onClick={() => setChatLightbox(null)} />
          </div>
          <img
            src={chatLightbox.urls[chatLightbox.idx]}
            alt=""
            onClick={e => e.stopPropagation()}
            className="max-h-[82dvh] max-w-[94vw] rounded-2xl object-contain shadow-2xl"
          />
          {chatLightbox.urls.length > 1 && (
            <div
              onClick={e => e.stopPropagation()}
              className="mt-4 flex items-center gap-2 overflow-x-auto max-w-full px-2"
            >
              {chatLightbox.urls.map((u, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setChatLightbox({ ...chatLightbox, idx: i })}
                  className={`w-12 h-12 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer transition-all ${
                    i === chatLightbox.idx ? 'border-[#FE2C55] scale-105' : 'border-transparent opacity-60 hover:opacity-100'
                  }`}
                >
                  <img src={u} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Language Selector Sheet for Quick Translate Button */}
      <TranslateSheetModal
        open={Boolean(quickTranslateMsg)}
        lang={lang}
        onClose={() => setQuickTranslateMsg(null)}
        onSelectLanguage={code => {
          if (quickTranslateMsg) {
            const matched = TRANSLATE_SHEET_LANGUAGES.find(l => l.code === code);
            translateMessage(quickTranslateMsg, code, matched?.native || code);
          }
        }}
      />

      {/* Mobile Long-Press Animated Dual Action Pills for Conversation List (Pin / Unpin | Delete) */}
      <AnimatePresence>
        {longPressConv && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLongPressConv(null)}
            className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-md flex flex-col items-center justify-center p-5 gap-5"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: 10 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              onClick={e => e.stopPropagation()}
              className="w-full max-w-[320px] rounded-2xl bg-[#181A22] border border-white/[0.1] p-3.5 flex items-center gap-3 shadow-2xl"
            >
              <UserAvatar
                initials={(longPressConv.title || 'LM').slice(0, 2)}
                avatarUrl={longPressConv.avatarUrl}
                size={44}
                online={(longPressConv.onlineText || '').includes('متصل')}
              />
              <div className="min-w-0 flex-1 text-start">
                <div className="text-sm font-bold text-white truncate">{longPressConv.title}</div>
                <div className="text-xs text-[#8E8E93] truncate">{longPressConv.lastMessage || longPressConv.description}</div>
              </div>
            </motion.div>

            <div onClick={e => e.stopPropagation()} className="flex items-center justify-center gap-3.5 flex-wrap">
              <motion.button
                type="button"
                initial={{ opacity: 0, y: 18, scale: 0.85 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.85 }}
                transition={{ type: 'spring', stiffness: 440, damping: 24, delay: 0.03 }}
                onClick={() => {
                  const cid = longPressConv.id;
                  setLongPressConv(null);
                  togglePinConversation(cid);
                }}
                className="h-12 px-5 rounded-full bg-[#1C232B] hover:bg-[#25F4EE] text-white hover:text-black border border-[#25F4EE]/35 text-xs font-bold flex items-center gap-2 shadow-xl cursor-pointer transition-colors"
              >
                {longPressConv.isPinned ? <Unpin2026Icon size={16} /> : <Pin2026Icon active size={16} />}
                <span>
                  {longPressConv.isPinned
                    ? lang === 'en' ? 'Unpin' : 'إلغاء التثبيت'
                    : lang === 'en' ? 'Pin Chat' : 'تثبيت للأعلى'}
                </span>
              </motion.button>

              <motion.button
                type="button"
                initial={{ opacity: 0, y: 18, scale: 0.85 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.85 }}
                transition={{ type: 'spring', stiffness: 440, damping: 24, delay: 0.08 }}
                onClick={() => {
                  const cid = longPressConv.id;
                  setLongPressConv(null);
                  deleteConversationById(cid);
                }}
                className="h-12 px-5 rounded-full bg-[#2B171D] hover:bg-[#FE2C55] text-[#FDA4AF] hover:text-white border border-[#FE2C55]/40 text-xs font-bold flex items-center gap-2 shadow-xl cursor-pointer transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>{lang === 'en' ? 'Delete' : 'حذف المحادثة'}</span>
              </motion.button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
