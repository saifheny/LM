import React, { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Copy,
  Check,
  RotateCcw,
  Plus,
  KeyRound,
  ExternalLink,
  Globe,
  History,
  MoreVertical,
  Pencil,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  Mic,
  Play,
  Pause,
  Film,
  FileText,
  Radio,
  User as UserIcon,
  MessageCircle,
} from 'lucide-react';

import { Lang, PlatformSearchCard, UserProfile } from '../../types';
import { ObsidianComposerPill, ChromeArrowButton } from '../shared/HardwareUI';
import { SmartVoicePill, LiveVoiceRecorder } from '../shared/VoiceStudio2026';
import { MusicDisc2026Icon, PhotoLens2026Icon } from '../shared/Icons2026Pro';
import { MARKDOWN_LINK_COMPONENTS, RichMessageText } from '../shared/LmBrandMark';
import { FacebookReactionButton } from '../shared/TelegramReactions';
import { CloseOrbButton } from '../shared/ModalChrome2026';
import { SplitComposerOrb } from '../layout/AppShell';
import { useBackLayer, useLayout } from '../../context/LayoutContext';
import { AI_COMPANIES, AiCompanyDef, AiCompanyModel, shortenModelLabel } from './AiProvidersCatalog';
import { AiProviderPicker } from './AiProviderPicker';
import { AiPermissionsPopover, type AgentMemoryItem, type AiPermissionState } from './AiPermissionsPopover';
import { AiHistoryDrawer, type AiSessionRow } from './AiHistoryDrawer';
import { AiSetupModal } from './AiSetupModal';
import { api, apiGet, apiPost, apiUploadFile, getAuthToken } from '../../lib/api';
import { t } from '../../lib/i18n';

interface AiViewProps {
  user: UserProfile;
  lang: Lang;
  lastWsEvent?: { event: string; payload: unknown; seq?: number } | null;
  onUseAudioInSocial?: (music: { url: string; title: string }) => void;
  onUseAudioInPulse?: (music: { url: string; title: string }) => void;
  onOpenPost?: (postId: string) => void;
  onOpenVideo?: (videoId: string) => void;
  onOpenProfile?: (userId: string) => void;
  onOpenChat?: (convId: string) => void;
  onOpenLive?: (roomId?: string) => void;
}

interface AiSourceCitation {
  title: string;
  url: string;
  host: string;
}

interface PendingAiAction {
  id: string;
  tool:
    | 'send_dm'
    | 'comment_post'
    | 'publish_post'
    | 'react_post'
    | 'follow_user'
    | 'unfollow_user'
    | 'block_user'
    | 'unblock_user'
    | 'delete_post'
    | 'control_agents';
  title: string;
  description: string;
  targetLabel: string;
  previewText: string;
  params: Record<string, unknown>;
  executed?: boolean;
  resultMessage?: string;
}

interface PublishedPostBubble {
  id: string;
  content: string;
  mediaUrl?: string | null;
  mediaSourceLabel?: string | null;
  topic?: string;
  authorName?: string;
  createdAt?: string;
}

interface ExternalWebImageItem {
  url: string;
  thumbUrl: string;
  title: string;
  source: string;
  pageUrl: string;
}

interface AiTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  audioUrl?: string | null;
  transcript?: string | null;
  attachmentUrl?: string | null;
  attachmentName?: string | null;
  streaming?: boolean;
  statusText?: string;
  sources?: AiSourceCitation[];
  companyId?: string;
  modelLabel?: string;
  feedback?: 'up' | 'down' | null;
  needsApiKey?: boolean;
  missingProvider?: string;
  pendingActions?: PendingAiAction[];
  executedActions?: string[];
  publishedPosts?: PublishedPostBubble[];
  externalImages?: ExternalWebImageItem[];
  platformResults?: PlatformSearchCard[];
  permissionPrompt?: { autoExecuteEnabled: boolean; ctaLabel: string } | null;
}

type WelcomePromptCard = { tag: string; title: string; prompt: string };

const DAILY_WELCOME_POOLS_AR: WelcomePromptCard[][] = [
  [
    { tag: 'بحث حي', title: 'أخبار اليوم', prompt: 'ما هي أبرز أخبار العالم والتكنولوجيا اليوم؟' },
    { tag: 'تنظيم', title: 'لخّص فكرة بذكاء', prompt: 'رتّب لي خطة عملية وبسيطة لتنظيم يومي وزيادة تركيزي.' },
    { tag: 'موسيقى', title: 'ابحث في LM', prompt: 'هل موجود أغاني رومانسية لعمرو دياب على المنصة أو في مكتبة الموسيقى؟' },
    { tag: 'إبداع', title: 'أفكار محتوى', prompt: 'اقترح لي 5 أفكار منشورات وفيديوهات قصيرة مبتكرة ومفيدة لمجتمع LM.' },
  ],
  [
    { tag: 'المجتمع', title: 'أجمل المنشورات', prompt: 'ابحث لي عن أحدث منشورات المجتمع على منصة LM اليوم ولخّصها.' },
    { tag: 'تطوير الذات', title: 'عادة صباحية ذكية', prompt: 'اقترح لي روتين صباحي عملي من 3 خطوات يبدأ به يومي بنشاط.' },
    { tag: 'لغات', title: 'ترجمة احترافية', prompt: 'ترجم هذه الجملة للإنجليزية بأسلوب طبيعي واحترافي: يسعدني التواصل معك اليوم لمناقشة أفكارنا الجديدة.' },
    { tag: 'سينما وفن', title: 'سهرة رايقة', prompt: 'رشّح لي قائمة موسيقية أو أفكار محتوى هادئة للمساء.' },
  ],
  [
    { tag: 'تكنولوجيا', title: 'جديد الذكاء الاصطناعي', prompt: 'ما أحدث التطورات والأخبار العالمية في الذكاء الاصطناعي هذا الأسبوع؟' },
    { tag: 'صياغة', title: 'رسالة مرتبة', prompt: 'اكتب لي رسالة قصيرة ولطيفة لمتابعة اتفاق عمل بدون تعقيد.' },
    { tag: 'صحة وطاقة', title: 'توازن يومي', prompt: 'أعطني 4 نصائح سريعة للتغلب على الإرهاق أثناء الشغل.' },
    { tag: 'استكشاف', title: 'فيديوهات نبض', prompt: 'ما أبرز المواضيع الرائجة حاليًا في المجتمع ونبض على منصة LM؟' },
  ],
  [
    { tag: 'ثقافة عامة', title: 'معلومة سريعة', prompt: 'احكي لي حقيقة علمية مدهشة ومبسطة أقدر أشاركها مع أصحابي في المجتمع.' },
    { tag: 'تلخيص', title: 'فكرة كتاب أو مقال', prompt: 'لخّص لي أهم 3 دروس عملية في فن إدارة الوقت بأسلوب بسيط.' },
    { tag: 'سفر', title: 'وجهة قريبة', prompt: 'اقترح لي فكرة خروج أو رحلة قصيرة ممتعة في مصر.' },
    { tag: 'موسيقى', title: 'ترشيحات أغاني', prompt: 'اعرض لي أغاني عربية مشهورة متاحة في مكتبة موسيقى LM.' },
  ],
  [
    { tag: 'تفاعل', title: 'بوست يجذب القارئ', prompt: 'ساعدني أصيغ سؤال تفاعلي بسيط وذكي أنشره الآن في المجتمع.' },
    { tag: 'بحث حي', title: 'نبض العالم الآن', prompt: 'لخّص لي أهم عناوين الأخبار العالمية والمحلية الآن باختصار.' },
    { tag: 'عمل', title: 'ترتيب الأولويات', prompt: 'كيف أطبّق قاعدة 20/80 لترتيب مهامي المهمة اليوم؟' },
    { tag: 'ذكاء اجتماعي', title: 'رد دبلوماسي', prompt: 'ساعدني أرد بأسلوب ذكي ومحترم على تعليق مستفز بدون مشاحنات.' },
  ],
];

const DAILY_WELCOME_POOLS_EN: WelcomePromptCard[][] = [
  [
    { tag: 'Live Web', title: "Today's Headlines", prompt: 'What are the biggest world and tech headlines today?' },
    { tag: 'Focus', title: 'Daily Plan', prompt: 'Help me build a clean, practical daily plan to stay focused.' },
    { tag: 'LM Music', title: 'Find Songs on LM', prompt: 'Search LM platform posts and music library for romantic Amr Diab songs.' },
    { tag: 'Ideas', title: 'Creative Ideas', prompt: 'Give me 5 creative short-video ideas for the LM community.' },
  ],
  [
    { tag: 'Community', title: 'Explore LM Posts', prompt: 'Search recent community posts on LM and summarize the highlights.' },
    { tag: 'Rewrite', title: 'Polish a Message', prompt: 'Rewrite this message to sound warm and clear: Hey, wanted to follow up on our meeting tomorrow.' },
    { tag: 'Tech', title: 'AI Updates', prompt: 'What are the top AI and tech breakthroughs making headlines this week?' },
    { tag: 'Balance', title: 'Quick Reset', prompt: 'Give me 4 fast habits to stay energized during busy workdays.' },
  ],
  [
    { tag: 'Discovery', title: 'Trending Topics', prompt: 'What topics are trending on the LM platform right now?' },
    { tag: 'Summary', title: 'Smart Takeaways', prompt: 'Give me 3 concise lessons on deep focus and creative productivity.' },
    { tag: 'Culture', title: 'Surprising Fact', prompt: 'Tell me one fascinating science or history fact I can share today.' },
    { tag: 'Music', title: 'Mood Playlist', prompt: 'Suggest popular Arabic or international songs available on LM Music.' },
  ],
];

function getDailyWelcomePrompts(lang: Lang): WelcomePromptCard[] {
  const now = new Date();
  const dayKey = now.getFullYear() * 372 + (now.getMonth() + 1) * 31 + now.getDate();
  const pool = lang === 'en' ? DAILY_WELCOME_POOLS_EN : DAILY_WELCOME_POOLS_AR;
  return pool[dayKey % pool.length];
}

export function AiView({
  user,
  lang,
  lastWsEvent,
  onUseAudioInSocial,
  onUseAudioInPulse,
  onOpenPost,
  onOpenVideo,
  onOpenProfile,
  onOpenChat,
  onOpenLive,
}: AiViewProps) {
  const { setComposerFocused, mobileNavExpanded, setMobileNavExpanded } = useLayout();
  const activeSessionStorageKey = `lm_ai_active_session_${user.id}`;
  const [turns, setTurns] = useState<AiTurn[]>([]);
  const [sessionId, setSessionIdState] = useState<string | null>(() => {
    try {
      return localStorage.getItem(`lm_ai_active_session_${user.id}`) || sessionStorage.getItem('lm_ai_refresh_session') || null;
    } catch {
      return null;
    }
  });
  const [sessions, setSessions] = useState<AiSessionRow[]>([]);
  const [sessionUsage, setSessionUsage] = useState<{ count: number; max: number; limitReached: boolean } | null>(null);
  const [continuingSession, setContinuingSession] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [pinnedSessionIds, setPinnedSessionIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('lm_ai_pinned_sessions');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [speakingTurnId, setSpeakingTurnId] = useState<string | null>(null);
  const [playingCardId, setPlayingCardId] = useState<string | null>(null);
  const cardAudioRef = useRef<HTMLAudioElement | null>(null);

  const toggleCardAudio = useCallback((cardId: string, audioUrl: string) => {
    if (cardAudioRef.current) {
      try {
        cardAudioRef.current.pause();
        cardAudioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
      cardAudioRef.current = null;
    }
    if (playingCardId === cardId) {
      setPlayingCardId(null);
      return;
    }
    const audio = new Audio(audioUrl);
    audio.onended = () => setPlayingCardId(cur => (cur === cardId ? null : cur));
    audio.onerror = () => setPlayingCardId(cur => (cur === cardId ? null : cur));
    cardAudioRef.current = audio;
    setPlayingCardId(cardId);
    void audio.play().catch(() => setPlayingCardId(null));
  }, [playingCardId]);

  const navigateToPlatformCard = useCallback(
    (card: PlatformSearchCard) => {
      if (card.targetTab === 'social') {
        onOpenPost?.(card.targetId);
      } else if (card.targetTab === 'videos') {
        onOpenVideo?.(card.targetId);
      } else if (card.targetTab === 'profile') {
        onOpenProfile?.(card.targetId);
      } else if (card.targetTab === 'chat') {
        onOpenChat?.(card.targetId);
      } else if (card.targetTab === 'live') {
        onOpenLive?.(card.targetId);
      }
    },
    [onOpenPost, onOpenVideo, onOpenProfile, onOpenChat, onOpenLive]
  );

  useEffect(() => {
    const onQuickCreate = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tab?: string }>).detail;
      if (detail?.tab === 'ai') {
        setTurns([]);
        setSessionIdState(null);
        setSessionUsage(null);
      }
    };
    window.addEventListener('lm:quick-create', onQuickCreate);
    return () => window.removeEventListener('lm:quick-create', onQuickCreate);
  }, []);

  const togglePinSession = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setPinnedSessionIds(prev => {
      const next = prev.includes(id) ? prev.filter(x => x !== id) : [id, ...prev];
      try {
        localStorage.setItem('lm_ai_pinned_sessions', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const toggleSpeakTurn = useCallback((turnId: string, rawText: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingTurnId === turnId) {
      window.speechSynthesis.cancel();
      setSpeakingTurnId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const clean = rawText
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_#`>~]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 2200);
    if (!clean) return;
    const utter = new SpeechSynthesisUtterance(clean);
    const isArabic = /[\u0600-\u06FF]/.test(clean);
    utter.lang = isArabic ? 'ar-EG' : 'en-US';
    const voices = window.speechSynthesis.getVoices();
    const preferredVoice = voices.find(v => v.lang.toLowerCase().startsWith(isArabic ? 'ar' : 'en'));
    if (preferredVoice) utter.voice = preferredVoice;
    utter.rate = 1.02;
    utter.onend = () => setSpeakingTurnId(cur => (cur === turnId ? null : cur));
    utter.onerror = () => setSpeakingTurnId(cur => (cur === turnId ? null : cur));
    setSpeakingTurnId(turnId);
    window.speechSynthesis.speak(utter);
  }, [speakingTurnId]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (cardAudioRef.current) {
        try {
          cardAudioRef.current.pause();
        } catch {
          // ignore
        }
        cardAudioRef.current = null;
      }
    };
  }, []);

  // Persistent draft across refresh AND preserved when clicking "محادثة جديدة"!
  const [prompt, setPromptState] = useState<string>(() => {
    try {
      return localStorage.getItem('lm_draft_ai') || '';
    } catch {
      return '';
    }
  });
  const [attachedFile, setAttachedFile] = useState<{ name: string; url: string } | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [loading, setLoading] = useState(false);

  // 2-Step Company -> Auto-Updated Models Selector (Persisted across refresh)
  const [selectedCompanyId, setSelectedCompanyIdState] = useState<string>(() => {
    try {
      return localStorage.getItem('lm_ai_company_id') || 'gemini';
    } catch {
      return 'gemini';
    }
  });
  const [selectedModelId, setSelectedModelIdState] = useState<string>(() => {
    try {
      return localStorage.getItem('lm_ai_model_id') || 'gemini-3.8-flash';
    } catch {
      return 'gemini-3.8-flash';
    }
  });

  const setPrompt = useCallback((v: string) => {
    setPromptState(v);
    try {
      localStorage.setItem('lm_draft_ai', v);
    } catch {
      // ignore
    }
  }, []);

  const setSessionId = useCallback(
    (id: string | null) => {
      setSessionIdState(id);
      try {
        if (id) {
          localStorage.setItem(activeSessionStorageKey, id);
          sessionStorage.setItem('lm_ai_refresh_session', id);
        } else {
          localStorage.removeItem(activeSessionStorageKey);
          sessionStorage.removeItem('lm_ai_refresh_session');
        }
      } catch {
        // ignore
      }
    },
    [activeSessionStorageKey]
  );

  const setSelectedCompanyId = useCallback((cid: string) => {
    setSelectedCompanyIdState(cid);
    try {
      localStorage.setItem('lm_ai_company_id', cid);
    } catch {
      // ignore
    }
  }, []);

  const setSelectedModelId = useCallback((mid: string) => {
    setSelectedModelIdState(mid);
    try {
      localStorage.setItem('lm_ai_model_id', mid);
    } catch {
      // ignore
    }
  }, []);

  const desktopTaRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const el = desktopTaRef.current;
    if (!el) return;
    el.style.height = '44px';
    el.style.height = `${Math.min(168, Math.max(44, el.scrollHeight))}px`;
  }, [prompt, turns.length]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [browsingCompany, setBrowsingCompany] = useState<AiCompanyDef | null>(null);
  const [modelSearch, setModelSearch] = useState('');

  // Live fetched models per company (auto-updated directly from each company's API!)
  const [liveModelsByCompany, setLiveModelsByCompany] = useState<Record<string, AiCompanyModel[]>>({});
  const [liveLoadingCompany, setLiveLoadingCompany] = useState<string | null>(null);

  const [providerStatus, setProviderStatus] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // In-Place API Key Setup Guide Sheet
  const [setupCompany, setSetupCompany] = useState<AiCompanyDef | null>(null);
  useBackLayer(Boolean(setupCompany), 'ai_setup', () => setSetupCompany(null));
  useBackLayer(historyOpen, 'ai_history', () => setHistoryOpen(false));
  const [permsOpen, setPermsOpen] = useState(false);
  useBackLayer(permsOpen, 'ai_perms', () => setPermsOpen(false));
  const [aiPerms, setAiPerms] = useState<AiPermissionState>({
    autoExecuteActions: false,
    allowChatSearch: true,
    allowSendMessages: true,
    allowPostSocial: true,
    allowComment: true,
    allowAgentControl: true,
  });
  const [executingActionId, setExecutingActionId] = useState<string | null>(null);
  const [grantingFullPerms, setGrantingFullPerms] = useState(false);
  const [permsToast, setPermsToast] = useState('');
  const [menuCard, setMenuCard] = useState<PlatformSearchCard | null>(null);
  useBackLayer(Boolean(menuCard), 'ai_card_menu', () => setMenuCard(null));
  const cardHoldTimerRef = useRef<number | null>(null);
  const cardLongPressRef = useRef<{ active: boolean; startX: number; startY: number }>({
    active: false,
    startX: 0,
    startY: 0,
  });
  const [agentMemories, setAgentMemories] = useState<AgentMemoryItem[]>([]);
  const [memoriesLoading, setMemoriesLoading] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [setupFeedback, setSetupFeedback] = useState('');

  const loadAiPermissions = useCallback(async () => {
    try {
      const res = await apiGet<{ ok: boolean; permissions?: AiPermissionState }>('/api/ai/permissions');
      if (res.ok && res.permissions) setAiPerms(res.permissions);
    } catch {
      // ignore unauthenticated read
    }
  }, []);

  const loadAgentMemories = useCallback(async () => {
    setMemoriesLoading(true);
    try {
      const res = await apiGet<{ ok: boolean; memories?: AgentMemoryItem[] }>('/api/ai/memories');
      if (res.ok && res.memories) setAgentMemories(res.memories);
    } catch {
      // ignore
    } finally {
      setMemoriesLoading(false);
    }
  }, []);

  async function deleteAgentMemory(memoryId: string) {
    setAgentMemories(prev => prev.filter(m => m.id !== memoryId));
    try {
      await api(`/api/ai/memories/${encodeURIComponent(memoryId)}`, { method: 'DELETE' });
    } catch {
      void loadAgentMemories();
    }
  }

  useEffect(() => {
    void loadAiPermissions();
  }, [loadAiPermissions]);

  async function grantAllPermissions() {
    if (grantingFullPerms) return;
    setGrantingFullPerms(true);
    try {
      const res = await apiPost<{ ok: boolean; permissions?: AiPermissionState }>('/api/ai/permissions', {
        autoExecuteActions: true,
        allowChatSearch: true,
        allowSendMessages: true,
        allowPostSocial: true,
        allowComment: true,
        allowAgentControl: true,
      });
      if (res.ok && res.permissions) {
        setAiPerms(res.permissions);
        setTurns(prev => prev.map(t => ({ ...t, permissionPrompt: null })));
        setPermsToast(lang === 'en' ? 'Full permissions enabled ✓' : 'تم تفعيل الصلاحيات الكاملة ✓');
        window.setTimeout(() => setPermsToast(''), 2400);
      }
    } catch {
      setPermsToast(lang === 'en' ? 'Could not update permissions' : 'تعذر تحديث الصلاحيات');
      window.setTimeout(() => setPermsToast(''), 2400);
    } finally {
      setGrantingFullPerms(false);
    }
  }

  async function toggleAiPerm(key: keyof AiPermissionState) {
    const nextVal = !aiPerms[key];
    setAiPerms(prev => ({ ...prev, [key]: nextVal }));
    try {
      const res = await apiPost<{ ok: boolean; permissions?: AiPermissionState }>('/api/ai/permissions', {
        [key]: nextVal,
      });
      if (res.ok && res.permissions) setAiPerms(res.permissions);
    } catch {
      setAiPerms(prev => ({ ...prev, [key]: !nextVal }));
    }
  }

  async function handleExecutePendingAction(turnId: string, act: PendingAiAction) {
    if (executingActionId || act.executed) return;
    setExecutingActionId(act.id);
    try {
      const res = await apiPost<{ ok: boolean; message: string; publishedPost?: PublishedPostBubble | null }>(
        '/api/ai/execute-action',
        { action: act }
      );
      setTurns(prev =>
        prev.map(t =>
          t.id !== turnId
            ? t
            : {
                ...t,
                pendingActions: (t.pendingActions || []).map(a =>
                  a.id === act.id ? { ...a, executed: true, resultMessage: res.message } : a
                ),
                publishedPosts: res.publishedPost
                  ? [...(t.publishedPosts || []), res.publishedPost]
                  : t.publishedPosts,
              }
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر التنفيذ';
      setTurns(prev =>
        prev.map(t =>
          t.id !== turnId
            ? t
            : {
                ...t,
                pendingActions: (t.pendingActions || []).map(a =>
                  a.id === act.id ? { ...a, resultMessage: msg } : a
                ),
              }
        )
      );
    } finally {
      setExecutingActionId(null);
    }
  }

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadProviderStatus = useCallback(async () => {
    try {
      const res = await apiGet<{ ok: boolean; providers: Record<string, unknown> }>('/api/providers');
      const p = res.providers;
      const next: Record<string, boolean> = {};
      for (const comp of AI_COMPANIES) {
        next[comp.id] = comp.id === 'ollama' ? Boolean(p.ollamaUrl) : Boolean(p[comp.statusField]);
      }
      setProviderStatus(next);
    } catch {
      // ignore
    }
  }, []);

  const loadSessions = useCallback(async () => {
    try {
      const res = await apiGet<{ ok: boolean; sessions: AiSessionRow[] }>(`/api/ai/sessions?userId=${user.id}`);
      setSessions(res.sessions);
    } catch {
      // ignore
    }
  }, [user.id]);

  const fetchLiveModels = useCallback(async (companyId: string, force = false) => {
    setLiveLoadingCompany(companyId);
    try {
      const res = await apiGet<{ ok: boolean; live: boolean; models: AiCompanyModel[] }>(
        `/api/providers/${companyId}/models${force ? '?refresh=1' : ''}`
      );
      if (res.models && res.models.length > 0) {
        setLiveModelsByCompany(prev => ({ ...prev, [companyId]: res.models }));
      }
    } catch {
      // keep curated catalog seamlessly
    } finally {
      setLiveLoadingCompany(cur => (cur === companyId ? null : cur));
    }
  }, []);

  const [serverPendingInProgress, setServerPendingInProgress] = useState(false);

  const syncSessionFromServer = useCallback(
    async (sid: string) => {
      try {
        const res = await apiGet<{
          ok: boolean;
          inProgress?: boolean;
          pendingGeneration?: { assistantMsgId?: string; statusText?: string; partialText?: string } | null;
          sessionMessageCount?: number;
          sessionMaxMessages?: number;
          sessionLimitReached?: boolean;
          messages: Array<{
            id: string;
            role: 'user' | 'assistant';
            content: string;
            audio_url?: string | null;
            transcript?: string | null;
            attachment_url?: string | null;
            company_id?: string;
            model_label?: string;
            meta?: {
              sources?: AiSourceCitation[];
              pendingActions?: PendingAiAction[];
              publishedPosts?: PublishedPostBubble[];
              platformResults?: PlatformSearchCard[];
              externalImages?: ExternalWebImageItem[];
            } | null;
          }>;
        }>(`/api/ai/sessions/${sid}/messages`);

        const mapped: AiTurn[] = (res.messages || []).map(m => ({
          id: m.id,
          role: m.role,
          content: m.content,
          audioUrl: m.audio_url || null,
          transcript: m.transcript || null,
          attachmentUrl: m.attachment_url || null,
          companyId: m.company_id || selectedCompanyId,
          modelLabel: m.model_label ? shortenModelLabel(m.model_label) : undefined,
          sources: Array.isArray(m.meta?.sources) ? m.meta.sources : undefined,
          pendingActions: Array.isArray(m.meta?.pendingActions) ? m.meta.pendingActions : undefined,
          publishedPosts: Array.isArray(m.meta?.publishedPosts) ? m.meta.publishedPosts : undefined,
          platformResults: Array.isArray(m.meta?.platformResults) ? m.meta.platformResults : undefined,
          externalImages: Array.isArray(m.meta?.externalImages) ? m.meta.externalImages : undefined,
          feedback: null,
        }));

        if (res.inProgress) {
          mapped.push({
            id: res.pendingGeneration?.assistantMsgId || `pending_${sid}`,
            role: 'assistant',
            content: res.pendingGeneration?.partialText || '',
            statusText: res.pendingGeneration?.statusText || 'جارٍ استكمال الإجابة...',
            streaming: true,
            companyId: selectedCompanyId,
            feedback: null,
          });
          setServerPendingInProgress(true);
        } else {
          setServerPendingInProgress(false);
        }

        if (mapped.length > 0) {
          setTurns(mapped);
          setSessionUsage({
            count: res.sessionMessageCount ?? mapped.length,
            max: res.sessionMaxMessages ?? 30,
            limitReached: Boolean(res.sessionLimitReached) || mapped.length >= (res.sessionMaxMessages ?? 30),
          });
        } else {
          setSessionId(null);
          setSessionUsage(null);
          setTurns([]);
        }
      } catch {
        // ignore transient sync error
      }
    },
    [selectedCompanyId, setSessionId]
  );

  // Restore saved user session ONLY on mount / user switch (NEVER reset when user changes model!)
  const restoredForUserRef = useRef<string | null>(null);
  useEffect(() => {
    loadProviderStatus();
    loadSessions();
    fetchLiveModels(selectedCompanyId);
    if (restoredForUserRef.current === user.id) return;
    restoredForUserRef.current = user.id;

    const savedSess = (() => {
      try {
        return localStorage.getItem(activeSessionStorageKey) || sessionStorage.getItem('lm_ai_refresh_session');
      } catch {
        return null;
      }
    })();
    if (savedSess) {
      setSessionIdState(savedSess);
      void syncSessionFromServer(savedSess);
    } else {
      setSessionIdState(null);
      setTurns([]);
      setSessionUsage(null);
    }
  }, [user.id, activeSessionStorageKey, loadProviderStatus, loadSessions, fetchLiveModels, syncSessionFromServer, selectedCompanyId]);

  // Listen to WebSocket background AI completion & poll cleanly if session is still finishing server-side
  useEffect(() => {
    if (!lastWsEvent || lastWsEvent.event !== 'ai:session_updated') return;
    const payload = lastWsEvent.payload as { sessionId?: string } | undefined;
    if (payload?.sessionId && payload.sessionId === sessionId) {
      loadSessions();
      void syncSessionFromServer(payload.sessionId);
    }
  }, [lastWsEvent, sessionId, loadSessions, syncSessionFromServer]);

  useEffect(() => {
    if (!serverPendingInProgress || !sessionId || loading) return;
    const iv = window.setInterval(() => {
      void syncSessionFromServer(sessionId);
    }, 1500);
    return () => window.clearInterval(iv);
  }, [serverPendingInProgress, sessionId, loading, syncSessionFromServer]);

  // Auto-refresh live models whenever user drills into a company
  useEffect(() => {
    if (browsingCompany) {
      setModelSearch('');
      fetchLiveModels(browsingCompany.id);
    }
  }, [browsingCompany, fetchLiveModels]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns.length, loading]);

  // Accept prompt prefill from Smart Search ("Ask LM AI")
  useEffect(() => {
    try {
      const pending = localStorage.getItem('lm_ai_prefill_prompt');
      if (pending) {
        localStorage.removeItem('lm_ai_prefill_prompt');
        setPrompt(pending);
      }
    } catch {
      // ignore
    }
    const onAiAsk = (ev: Event) => {
      const q = (ev as CustomEvent<{ prompt?: string }>).detail?.prompt;
      if (q) {
        try {
          localStorage.removeItem('lm_ai_prefill_prompt');
        } catch {
          // ignore
        }
        setPrompt(q);
      }
    };
    window.addEventListener('lm:ai-ask', onAiAsk);
    return () => window.removeEventListener('lm:ai-ask', onAiAsk);
  }, []);

  const activeCompany = AI_COMPANIES.find(c => c.id === selectedCompanyId) || AI_COMPANIES[0];
  const activeCompanyModels = liveModelsByCompany[activeCompany.id] || activeCompany.models;
  const activeModel = activeCompanyModels.find(m => m.id === selectedModelId) || activeCompanyModels[0] || activeCompany.models[0];

  function openSetupForCompany(comp: AiCompanyDef) {
    setApiKeyDraft(comp.id === 'ollama' ? 'http://localhost:11434' : '');
    setSetupFeedback('');
    setSetupCompany(comp);
  }

  async function saveInlineApiKey(e: React.FormEvent) {
    e.preventDefault();
    if (!setupCompany || !apiKeyDraft.trim()) return;
    await apiPost('/api/providers', { [setupCompany.configField]: apiKeyDraft.trim() });
    await loadProviderStatus();
    // Immediately pull live models for this newly connected company!
    fetchLiveModels(setupCompany.id, true);
    setSetupFeedback('تم الحفظ وتحديث قائمة النماذج تلقائيًا.');
    setTimeout(() => {
      setSetupCompany(null);
      setSetupFeedback('');
    }, 950);
  }

  async function openHistorySession(sess: AiSessionRow) {
    setHistoryOpen(false);
    setSessionId(sess.id);
    if (sess.company_id) setSelectedCompanyId(sess.company_id);
    if (sess.model_id) setSelectedModelId(sess.model_id);
    await syncSessionFromServer(sess.id);
  }

  async function deleteSession(id: string, e?: React.MouseEvent) {
    e?.stopPropagation();
    await api(`/api/ai/sessions/${id}`, { method: 'DELETE' });
    setSessions(prev => prev.filter(s => s.id !== id));
    if (sessionId === id) {
      setSessionId(null);
      setTurns([]);
      setSessionUsage(null);
    }
  }

  function showUploadNotice(msg: string) {
    setUploadNotice(msg);
    setTimeout(() => setUploadNotice(cur => (cur === msg ? null : cur)), 3400);
  }

  async function handleAttach(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!/^image\/(jpeg|png|webp|gif)$/i.test(f.type)) {
      showUploadNotice('يمكن إرفاق صورة واحدة فقط (JPG / PNG / WebP / GIF) بحد أقصى 8MB.');
      return;
    }
    try {
      const up = await apiUploadFile(f, 'ai_image');
      // Strictly 1 image per message — selecting a new image replaces the previous one
      setAttachedFile({ name: f.name, url: up.url });
      setUploadNotice(null);
    } catch (err) {
      showUploadNotice(err instanceof Error ? err.message : 'تعذر رفع الصورة.');
    }
  }

  async function streamAiIntoTurn(
    assistantId: string,
    payload: Record<string, unknown>,
    onDoneMeta?: (meta: {
      sessionId?: string | null;
      userMsgId?: string | null;
      transcribedPrompt?: string | null;
      sessionMessageCount?: number;
      sessionMaxMessages?: number;
      sessionLimitReached?: boolean;
      modelUsed?: string;
      needsApiKey?: boolean;
      missingProvider?: string;
      reply?: string;
      pendingActions?: PendingAiAction[];
      executedActions?: string[];
    }) => void
  ) {
    const token = getAuthToken();
    const resp = await fetch('/api/ai/chat/stream', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    if (!resp.ok || !resp.body) {
      throw new Error(`HTTP ${resp.status}`);
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr) continue;
        try {
          const ev = JSON.parse(jsonStr) as {
            type: 'session' | 'delta' | 'status' | 'done' | 'error';
            text?: string;
            message?: string;
            reply?: string;
            modelUsed?: string;
            sources?: AiSourceCitation[];
            sessionId?: string | null;
            userMsgId?: string | null;
            transcribedPrompt?: string | null;
            sessionMessageCount?: number;
            sessionMaxMessages?: number;
            sessionLimitReached?: boolean;
            needsApiKey?: boolean;
            missingProvider?: string;
            pendingActions?: PendingAiAction[];
            executedActions?: string[];
            publishedPosts?: PublishedPostBubble[];
            externalImages?: ExternalWebImageItem[];
            platformResults?: PlatformSearchCard[];
            permissionPrompt?: { autoExecuteEnabled: boolean; ctaLabel: string } | null;
          };
          if (ev.type === 'session') {
            if (ev.sessionId) {
              setSessionId(ev.sessionId);
              loadSessions();
            }
          } else if (ev.type === 'status' && ev.text) {
            setTurns(prev =>
              prev.map(t => (t.id === assistantId ? { ...t, statusText: ev.text } : t))
            );
          } else if (ev.type === 'delta' && ev.text) {
            setTurns(prev =>
              prev.map(t => (t.id === assistantId ? { ...t, content: t.content + ev.text, statusText: undefined } : t))
            );
          } else if (ev.type === 'done') {
            setTurns(prev =>
              prev.map(t =>
                t.id === assistantId
                  ? {
                      ...t,
                      content: ev.reply || t.content,
                      streaming: false,
                      statusText: undefined,
                      sources: Array.isArray(ev.sources) && ev.sources.length > 0 ? ev.sources : t.sources,
                      modelLabel: shortenModelLabel(ev.modelUsed || activeModel.label),
                      needsApiKey: ev.needsApiKey,
                      missingProvider: ev.missingProvider,
                      pendingActions: Array.isArray(ev.pendingActions) ? ev.pendingActions : undefined,
                      executedActions: Array.isArray(ev.executedActions) ? ev.executedActions : undefined,
                      publishedPosts:
                        Array.isArray(ev.publishedPosts) && ev.publishedPosts.length > 0
                          ? ev.publishedPosts
                          : undefined,
                      externalImages:
                        Array.isArray(ev.externalImages) && ev.externalImages.length > 0
                          ? ev.externalImages
                          : undefined,
                      platformResults: Array.isArray(ev.platformResults) && ev.platformResults.length > 0 ? ev.platformResults : undefined,
                      permissionPrompt: ev.permissionPrompt || null,
                    }
                  : t
              )
            );
            if (typeof ev.sessionMessageCount === 'number' || ev.sessionLimitReached) {
              setSessionUsage({
                count: ev.sessionMessageCount ?? 0,
                max: ev.sessionMaxMessages ?? 30,
                limitReached: Boolean(ev.sessionLimitReached),
              });
            }
            onDoneMeta?.(ev);
          } else if (ev.type === 'error') {
            setTurns(prev =>
              prev.map(t =>
                t.id === assistantId
                  ? { ...t, content: ev.message || 'تعذر الاتصال بالمساعد.', streaming: false, statusText: undefined }
                  : t
              )
            );
            if (ev.sessionLimitReached) {
              setSessionUsage({
                count: ev.sessionMessageCount ?? 30,
                max: ev.sessionMaxMessages ?? 30,
                limitReached: true,
              });
            }
          }
        } catch {
          // ignore partial JSON frame
        }
      }
    }
  }

  const sessionMax = sessionUsage?.max ?? 30;
  const sessionLimitReached = Boolean(sessionUsage?.limitReached) || turns.length >= sessionMax;

  async function handleContinueInNewChat() {
    if (continuingSession) return;
    setContinuingSession(true);
    try {
      if (sessionId) {
        const res = await apiPost<{
          ok: boolean;
          newSessionId: string;
          messages: Array<{ id: string; role: 'assistant' | 'user'; content: string; company_id?: string; model_label?: string }>;
          sessionMessageCount?: number;
          sessionMaxMessages?: number;
          sessionLimitReached?: boolean;
        }>(`/api/ai/sessions/${sessionId}/continue`, {});
        if (res.ok && res.newSessionId) {
          setSessionId(res.newSessionId);
          setTurns(
            (res.messages || []).map(m => ({
              id: m.id,
              role: m.role,
              content: m.content,
              companyId: m.company_id || activeCompany.id,
              modelLabel: m.model_label ? shortenModelLabel(m.model_label) : undefined,
              feedback: null,
            }))
          );
          setSessionUsage({
            count: res.sessionMessageCount ?? 1,
            max: res.sessionMaxMessages ?? 30,
            limitReached: false,
          });
          loadSessions();
          window.setTimeout(() => desktopTaRef.current?.focus(), 60);
          return;
        }
      }
      const bullets = turns
        .slice(-6)
        .map(t => `- ${t.role === 'assistant' ? 'LM AI' : 'أنت'}: ${(t.transcript || t.content).replace(/\s+/g, ' ').trim().slice(0, 140)}`)
        .join('\n');
      setSessionId(null);
      setSessionUsage(null);
      setTurns([
        {
          id: `handoff_${Date.now()}`,
          role: 'assistant',
          content: `تم بدء محادثة جديدة من حيث توقفت${bullets ? `:\n\n${bullets}` : '.'}`,
          companyId: activeCompany.id,
          modelLabel: shortenModelLabel(activeModel.label),
          feedback: null,
        },
      ]);
      window.setTimeout(() => desktopTaRef.current?.focus(), 60);
    } catch {
      // ignore and fall back cleanly
      setSessionId(null);
      setSessionUsage(null);
      setTurns([]);
    } finally {
      setContinuingSession(false);
    }
  }

  async function sendPrompt(textToSend: string, reuseLastUser = false) {
    if (sessionLimitReached && !reuseLastUser) return;
    const clean = textToSend.trim();
    const currentAttachment = attachedFile;
    if ((!clean && !currentAttachment) || loading) return;
    setPrompt('');
    setComposerFocused(false);
    setAttachedFile(null);

    const apiPrompt = clean || (currentAttachment ? 'حلّل هذه الصورة بالتفصيل' : '');
    const assistantId = `a_${Date.now()}`;

    if (!reuseLastUser) {
      setTurns(prev => [
        ...prev,
        {
          id: `u_${Date.now()}`,
          role: 'user',
          content: clean,
          attachmentUrl: currentAttachment?.url || null,
          attachmentName: currentAttachment?.name || null,
        },
        {
          id: assistantId,
          role: 'assistant',
          content: '',
          streaming: true,
          companyId: activeCompany.id,
          modelLabel: shortenModelLabel(activeModel.label),
          feedback: null,
        },
      ]);
    } else {
      setTurns(prev => [
        ...prev,
        {
          id: assistantId,
          role: 'assistant',
          content: '',
          streaming: true,
          companyId: activeCompany.id,
          modelLabel: shortenModelLabel(activeModel.label),
          feedback: null,
        },
      ]);
    }
    setLoading(true);

    try {
      await streamAiIntoTurn(
        assistantId,
        {
          userId: user.id,
          prompt: apiPrompt,
          attachmentUrl: currentAttachment?.url || null,
          attachmentName: currentAttachment?.name || null,
          provider: activeCompany.id,
          model: activeModel.id,
          sessionId,
          source: 'ai_tab',
          explicitUserConsent: true,
        },
        ev => {
          if (ev.sessionId) {
            setSessionId(ev.sessionId);
            loadSessions();
          }
          if (ev.needsApiKey && ev.missingProvider) {
            const comp = AI_COMPANIES.find(c => c.id === ev.missingProvider);
            if (comp) openSetupForCompany(comp);
          }
        }
      );
    } catch (e) {
      setTurns(prev =>
        prev.map(t =>
          t.id === assistantId
            ? {
                ...t,
                content: e instanceof Error ? e.message : 'تعذر الاتصال بالمساعد.',
                streaming: false,
              }
            : t
        )
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleSendVoicePrompt(file: File, _durationSec: number, liveTranscript?: string | null) {
    setRecordingVoice(false);
    if (loading) return;
    setLoading(true);
    const tempUserId = `u_voice_${Date.now()}`;
    const assistantId = `a_${Date.now() + 1}`;
    const localAudioUrl = URL.createObjectURL(file);
    setTurns(prev => [
      ...prev,
      {
        id: tempUserId,
        role: 'user',
        content: 'رسالة صوتية',
        audioUrl: localAudioUrl,
        transcript: liveTranscript || null,
      },
      {
        id: assistantId,
        role: 'assistant',
        content: '',
        streaming: true,
        companyId: activeCompany.id,
        modelLabel: shortenModelLabel(activeModel.label),
        feedback: null,
      },
    ]);
    try {
      const up = await apiUploadFile(file, 'voice');
      setTurns(prev =>
        prev.map(t => (t.id === tempUserId ? { ...t, audioUrl: up.url } : t))
      );

      await streamAiIntoTurn(
        assistantId,
        {
          userId: user.id,
          prompt: '',
          audioUrl: up.url,
          transcript: liveTranscript || null,
          provider: activeCompany.id,
          model: activeModel.id,
          sessionId,
          source: 'ai_tab',
          explicitUserConsent: true,
        },
        ev => {
          if (ev.sessionId) {
            setSessionId(ev.sessionId);
            loadSessions();
          }
          setTurns(prev =>
            prev.map(t =>
              t.id === tempUserId
                ? {
                    ...t,
                    id: ev.userMsgId || t.id,
                    transcript: ev.transcribedPrompt || t.transcript,
                  }
                : t
            )
          );
          if (ev.needsApiKey && ev.missingProvider) {
            const comp = AI_COMPANIES.find(c => c.id === ev.missingProvider);
            if (comp) openSetupForCompany(comp);
          }
        }
      );
    } catch (e) {
      setTurns(prev =>
        prev.map(t =>
          t.id === assistantId
            ? {
                ...t,
                content: e instanceof Error ? e.message : 'تعذر معالجة الرسالة الصوتية.',
                streaming: false,
              }
            : t
        )
      );
    } finally {
      setLoading(false);
    }
  }

  function handleCopy(id: string, text: string) {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  }

  const [aiReactions, setAiReactions] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem('lm_ai_reactions');
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });

  function reactToAiTurn(turnId: string, reactionId: string) {
    setAiReactions(prev => {
      const next = { ...prev };
      if (next[turnId] === reactionId) {
        delete next[turnId];
      } else {
        next[turnId] = reactionId;
      }
      try {
        localStorage.setItem('lm_ai_reactions', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }

  function regenerateFrom(aiIdx: number) {
    for (let i = aiIdx - 1; i >= 0; i--) {
      if (turns[i].role === 'user') {
        sendPrompt(turns[i].content, true);
        break;
      }
    }
  }

  return (
    <div
      onClick={() => {
        setPickerOpen(false);
        setBrowsingCompany(null);
        setHistoryOpen(false);
        setPermsOpen(false);
        setComposerFocused(false);
        setMobileNavExpanded(false);
      }}
      className="h-full w-full bg-[#121212] text-[#F2F2F5] relative flex flex-col overflow-hidden"
    >
      {/* FLOATING COMPACT MODEL PILL + SAVED HISTORY TRIGGER (Zero Top Header Bar!) */}
      <div
        onClick={e => e.stopPropagation()}
        className="absolute top-3.5 inset-x-4 z-30 flex items-center justify-between pointer-events-none"
      >
        <AiProviderPicker
          lang={lang}
          pickerOpen={pickerOpen}
          activeCompany={activeCompany}
          activeModel={activeModel}
          browsingCompany={browsingCompany}
          selectedCompanyId={selectedCompanyId}
          selectedModelId={selectedModelId}
          modelSearch={modelSearch}
          liveModelsByCompany={liveModelsByCompany}
          liveLoadingCompany={liveLoadingCompany}
          providerStatus={providerStatus}
          onTogglePicker={() => {
            setPickerOpen(v => !v);
            setBrowsingCompany(null);
            setHistoryOpen(false);
            setPermsOpen(false);
          }}
          onSelectBrowsingCompany={setBrowsingCompany}
          onModelSearchChange={setModelSearch}
          onRefreshModels={cid => void fetchLiveModels(cid, true)}
          onOpenSetup={comp => {
            setPickerOpen(false);
            openSetupForCompany(comp);
          }}
          onSelectModel={(cid, mid) => {
            setSelectedCompanyId(cid);
            setSelectedModelId(mid);
            setPickerOpen(false);
            setBrowsingCompany(null);
          }}
        />

        {/* Floating Permissions, History & New Chat Triggers */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setPermsOpen(v => !v);
              setHistoryOpen(false);
              setPickerOpen(false);
              void loadAiPermissions();
              void loadAgentMemories();
            }}
            title="صلاحيات التنفيذ التلقائي"
            className={`h-9 px-3 rounded-full bg-[#181922]/78 hover:bg-[#222430]/90 backdrop-blur-xl text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
              permsOpen || aiPerms.autoExecuteActions
                ? 'text-[#25F4EE] bg-[#25F4EE]/12'
                : 'text-[#D4D4D8] hover:text-white'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">الصلاحيات</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setHistoryOpen(v => !v);
              setPermsOpen(false);
              setPickerOpen(false);
              loadSessions();
            }}
            title="المحادثات السابقة"
            className={`h-9 px-3 rounded-full bg-[#181922]/78 hover:bg-[#222430]/90 backdrop-blur-xl text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
              historyOpen ? 'text-white bg-white/[0.14]' : 'text-[#D4D4D8] hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t(lang, 'ai_history')}</span>
          </button>

          {turns.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setTurns([]);
                setSessionId(null);
                setSessionUsage(null);
              }}
              className="h-9 px-3 rounded-full bg-[#181922]/78 hover:bg-[#222430]/90 backdrop-blur-xl text-xs text-[#D4D4D8] hover:text-white flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t(lang, 'ai_new_chat')}</span>
            </button>
          )}
        </div>
      </div>

      <AiPermissionsPopover
        open={permsOpen}
        permissions={aiPerms}
        memories={agentMemories}
        memoriesLoading={memoriesLoading}
        onToggle={k => void toggleAiPerm(k)}
        onDeleteMemory={id => void deleteAgentMemory(id)}
      />

      <AiHistoryDrawer
        open={historyOpen}
        sessions={sessions}
        activeSessionId={sessionId}
        historySearch={historySearch}
        pinnedSessionIds={pinnedSessionIds}
        onSearchChange={setHistorySearch}
        onNewChat={() => {
          setTurns([]);
          setSessionId(null);
          setHistoryOpen(false);
        }}
        onSelectSession={openHistorySession}
        onTogglePinSession={togglePinSession}
        onDeleteSession={id => void deleteSession(id)}
      />

      {/* Main ChatGPT / Gemini Open Conversation Stage */}
      <div className="flex-1 overflow-y-auto px-4 pt-20 pb-52 md:pb-60 relative z-10">
        <div className="max-w-[740px] mx-auto min-h-full flex flex-col">
          {turns.length === 0 ? (
            <div className="my-auto flex flex-col items-center text-center space-y-5 px-2 sm:px-4 w-full">
              <div className="space-y-3 flex flex-col items-center">
                <div className="w-12 h-12 rounded-2xl bg-[#14141A] border border-white/[0.1] flex items-center justify-center">
                  {activeCompany.renderLogo(26)}
                </div>
                <h1
                  style={{
                    background: 'linear-gradient(90deg, #FFFFFF 0%, #FFFFFF 64%, #7A7A85 100%)',
                    WebkitBackgroundClip: 'text',
                    WebkitTextFillColor: 'transparent',
                  }}
                  className="text-3xl sm:text-4xl font-semibold tracking-tight"
                >
                  {t(lang, 'ai_greeting')}
                </h1>
                {!providerStatus[activeCompany.id] && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      openSetupForCompany(activeCompany);
                    }}
                    className="mt-1 px-4 py-1.5 rounded-full bg-[#15151C] border border-white/[0.12] hover:border-white/30 text-xs text-[#C4C4CC] hover:text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>ربط مفتاح {activeCompany.name}</span>
                  </button>
                )}
              </div>

              {/* ChatGPT-Style Centered Floating Desktop Composer Card when Stage is Empty! */}
              <div onClick={e => e.stopPropagation()} className="hidden md:block w-full max-w-[720px] pt-2 text-start">
                {uploadNotice && (
                  <div className="mb-2 px-3.5 py-2 rounded-2xl bg-[#EF4444]/14 border border-[#FB7185]/35 text-xs text-[#FDA4AF]">
                    {uploadNotice}
                  </div>
                )}
                {attachedFile && (
                  <div className="mb-2.5 relative w-fit">
                    <img
                      src={attachedFile.url}
                      alt=""
                      className="w-20 h-20 rounded-2xl object-cover shadow-lg block"
                    />
                    <CloseOrbButton
                      size="xs"
                      title="إزالة الصورة"
                      onClick={() => setAttachedFile(null)}
                      className="!absolute -top-2 -end-2 !bg-black/85"
                    />
                  </div>
                )}

                {recordingVoice ? (
                  <LiveVoiceRecorder onCancel={() => setRecordingVoice(false)} onSend={handleSendVoicePrompt} />
                ) : (
                  <form
                    onSubmit={e => {
                      e.preventDefault();
                      sendPrompt(prompt);
                    }}
                    className="w-full rounded-[28px] bg-transparent border border-white/[0.16] focus-within:bg-[#14141B] focus-within:border-white/[0.26] focus-within:shadow-[0_24px_64px_rgba(0,0,0,0.68)] px-4 pt-3.5 pb-2.5 transition-all duration-200"
                  >
                    <textarea
                      ref={desktopTaRef}
                      rows={1}
                      value={prompt}
                      onChange={e => setPrompt(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          if ((prompt.trim() || attachedFile) && !loading) sendPrompt(prompt);
                        }
                      }}
                      placeholder={lang === 'ar' ? 'اكتب رسالتك أو اسأل أي شيء...' : 'Message anything...'}
                      className="w-full bg-transparent text-[15px] leading-relaxed text-[#F2F2F5] placeholder:text-[#6C6C78] outline-none resize-none overflow-y-auto max-h-[168px] text-start"
                    />
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          title="إرفاق صورة واحدة (حتى 8MB)"
                          className="w-9 h-9 rounded-full hover:bg-white/[0.06] flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <PhotoLens2026Icon active className="w-[19px] h-[19px]" />
                        </button>
                      </div>

                      {prompt.trim() || attachedFile ? (
                        <ChromeArrowButton type="submit" disabled={loading} size={38} />
                      ) : (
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
                      )}
                    </div>
                  </form>
                )}
              </div>

              {/* Categorized Daily-Rotating Smart Welcome Prompt Chips */}
              <div onClick={e => e.stopPropagation()} className="w-full max-w-[720px] grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {getDailyWelcomePrompts(lang).map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => sendPrompt(item.prompt)}
                    className="group rounded-2xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-white/[0.18] px-3 py-2.5 text-start transition-all cursor-pointer"
                  >
                    <div className="inline-flex items-center gap-1 text-[10px] font-bold text-[#25F4EE] mb-1">
                      <Sparkles className="w-2.5 h-2.5" />
                      <span>{item.tag}</span>
                    </div>
                    <div className="text-xs font-semibold text-white/95 group-hover:text-white leading-snug">
                      {item.title}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-7 pt-2">
              {turns.map((t, idx) => {
                const turnCompany = AI_COMPANIES.find(c => c.id === t.companyId) || activeCompany;
                return t.role === 'user' ? (
                  /* User Turn: Borderless Floating Image + Borderless Text Underneath when image is attached! */
                  <div key={t.id} className="group flex flex-col items-end gap-1.5">
                    {t.audioUrl ? (
                      <div
                        onClick={e => e.stopPropagation()}
                        className="max-w-[85%] py-1"
                      >
                        <SmartVoicePill
                          url={t.audioUrl}
                          transcript={t.transcript}
                          recordId={t.id}
                          table="ai_messages"
                          isMine
                        />
                      </div>
                    ) : t.attachmentUrl ? (
                      /* ZERO Container around the image AND ZERO Container around the text written underneath! */
                      <div onClick={e => e.stopPropagation()} className="max-w-[82%] flex flex-col items-end gap-2">
                        <img
                          src={t.attachmentUrl}
                          alt=""
                          className="max-w-[290px] sm:max-w-[360px] max-h-[64dvh] w-auto h-auto rounded-2xl object-contain block shadow-[0_14px_38px_rgba(0,0,0,0.45)]"
                        />
                        {t.content && (
                          <div className="text-[14.5px] leading-relaxed text-[#F2F2F5] whitespace-pre-wrap text-start">
                            <RichMessageText text={t.content} />
                          </div>
                        )}
                      </div>
                    ) : (
                      <div
                        onClick={e => {
                          e.stopPropagation();
                          setHistoryOpen(true);
                          loadSessions();
                        }}
                        title="اضغط لعرض المحادثات السابقة"
                        className="max-w-[82%] rounded-3xl rounded-ee-md bg-[#1B1B22] px-4 py-2.5 text-[14.5px] leading-relaxed text-[#F2F2F5] whitespace-pre-wrap cursor-pointer hover:bg-[#22222B] transition-colors"
                      >
                        <RichMessageText text={t.content} />
                      </div>
                    )}
                    <div className="flex items-center gap-1 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity px-1 text-[#7A7A85]">
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          sendPrompt(t.transcript || t.content);
                        }}
                        title="إعادة الإرسال"
                        className="w-6 h-6 rounded-full hover:bg-white/[0.08] hover:text-white flex items-center justify-center cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          setPrompt(t.transcript || t.content);
                          desktopTaRef.current?.focus();
                        }}
                        title="تعديل وإعادة السؤال"
                        className="w-6 h-6 rounded-full hover:bg-white/[0.08] hover:text-white flex items-center justify-center cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          handleCopy(t.id, t.transcript || t.content);
                        }}
                        title="نسخ"
                        className="w-6 h-6 rounded-full hover:bg-white/[0.08] hover:text-white flex items-center justify-center cursor-pointer"
                      >
                        {copiedId === t.id ? <Check className="w-3 h-3 text-[#22C55E]" /> : <Copy className="w-3 h-3" />}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div key={t.id} className="flex items-start gap-3">
                    <div className="mt-1 w-7 h-7 rounded-xl bg-[#14141A] border border-white/[0.1] flex items-center justify-center shrink-0">
                      {turnCompany.renderLogo(16)}
                    </div>
                    <div className="flex-1 min-w-0 space-y-2.5">
                      {t.streaming && !t.content ? (
                        <div className="flex items-center gap-2 py-2">
                          <div className="flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#FDE68A] animate-bounce [animation-delay:0ms]" />
                            <span className="w-1.5 h-1.5 rounded-full bg-[#FDE68A] animate-bounce [animation-delay:150ms]" />
                            <span className="w-1.5 h-1.5 rounded-full bg-[#FDE68A] animate-bounce [animation-delay:300ms]" />
                          </div>
                          {t.statusText && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/[0.05] text-[11px] font-medium text-[#25F4EE]">
                              <Globe className="w-3 h-3 animate-spin" />
                              <span>{t.statusText}</span>
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="text-[14.5px] leading-[1.75] text-[#F2F2F5] space-y-2">
                          <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_LINK_COMPONENTS}>
                            {t.content}
                          </ReactMarkdown>
                          {t.streaming && (
                            <span className="inline-block w-1.5 h-4 align-middle bg-[#FDE68A] rounded-full animate-pulse ms-1" />
                          )}
                        </div>
                      )}

                      {/* Rich Clickable & Playable LM Platform Results (Posts, Voice/Songs, Videos, Chats, Profiles) */}
                      {!t.streaming && t.platformResults && t.platformResults.length > 0 && (
                        <div className="pt-1.5 space-y-2">
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#C4B5FD]">
                            <Sparkles className="w-3 h-3" />
                            <span>{lang === 'en' ? `LM Platform Results (${t.platformResults.length})` : `نتائج من منصة LM (${t.platformResults.length})`}</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {t.platformResults.map(card => {
                              const isCardPlaying = playingCardId === card.id;
                              const kindLabel =
                                card.kind === 'post'
                                  ? 'منشور'
                                  : card.kind === 'video'
                                    ? 'نبض'
                                    : card.kind === 'track'
                                      ? 'صوت / أغنية'
                                      : card.kind === 'live'
                                        ? 'بث مباشر'
                                        : card.kind === 'chat'
                                          ? 'محادثة'
                                          : 'حساب';
                              const KindIcon =
                                card.kind === 'track'
                                  ? MusicDisc2026Icon
                                  : card.kind === 'video'
                                    ? Film
                                    : card.kind === 'live'
                                      ? Radio
                                      : card.kind === 'chat'
                                        ? MessageCircle
                                        : card.kind === 'user'
                                          ? UserIcon
                                          : FileText;
                              const canNavigate =
                                card.kind !== 'track' ||
                                (card.targetTab === 'social' && card.targetId.startsWith('p_')) ||
                                (card.targetTab === 'videos' && card.targetId.startsWith('v_'));

                               return (
                                <div
                                  key={card.id}
                                  data-testid={`ai-platform-card-${card.targetId}`}
                                  onPointerDown={e => {
                                    if ((e.target as HTMLElement | null)?.closest('button')) return;
                                    cardLongPressRef.current = { active: false, startX: e.clientX, startY: e.clientY };
                                    if (cardHoldTimerRef.current) window.clearTimeout(cardHoldTimerRef.current);
                                    cardHoldTimerRef.current = window.setTimeout(() => {
                                      cardLongPressRef.current.active = true;
                                      setMenuCard(card);
                                      try { navigator.vibrate?.(16); } catch { /* ignore */ }
                                    }, 420);
                                  }}
                                  onPointerMove={e => {
                                    if (!cardHoldTimerRef.current) return;
                                    if (
                                      Math.abs(e.clientX - cardLongPressRef.current.startX) > 8 ||
                                      Math.abs(e.clientY - cardLongPressRef.current.startY) > 8
                                    ) {
                                      window.clearTimeout(cardHoldTimerRef.current);
                                      cardHoldTimerRef.current = null;
                                    }
                                  }}
                                  onPointerUp={() => {
                                    if (cardHoldTimerRef.current) {
                                      window.clearTimeout(cardHoldTimerRef.current);
                                      cardHoldTimerRef.current = null;
                                    }
                                  }}
                                  onPointerCancel={() => {
                                    if (cardHoldTimerRef.current) {
                                      window.clearTimeout(cardHoldTimerRef.current);
                                      cardHoldTimerRef.current = null;
                                    }
                                  }}
                                  onContextMenu={e => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setMenuCard(card);
                                  }}
                                  onClick={e => {
                                    e.stopPropagation();
                                    if (cardLongPressRef.current.active) {
                                      cardLongPressRef.current.active = false;
                                      return;
                                    }
                                    if (canNavigate) navigateToPlatformCard(card);
                                    else if (card.audioUrl) toggleCardAudio(card.id, card.audioUrl);
                                  }}
                                  className="group rounded-2xl bg-[#181922]/90 hover:bg-[#1F212D] border border-white/[0.1] hover:border-[#25F4EE]/40 p-2.5 flex items-center gap-2.5 cursor-pointer transition-all shadow-lg select-none"
                                >
                                  {card.audioUrl ? (
                                    <button
                                      type="button"
                                      onClick={e => {
                                        e.stopPropagation();
                                        toggleCardAudio(card.id, card.audioUrl!);
                                      }}
                                      title={isCardPlaying ? 'إيقاف الصوت' : 'تشغيل الصوت داخل الدردشة'}
                                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-colors relative overflow-hidden ${
                                        isCardPlaying
                                          ? 'bg-[#25F4EE] text-black'
                                          : 'bg-white/[0.08] hover:bg-[#25F4EE]/25 text-white'
                                      }`}
                                    >
                                      {card.mediaUrl && !isCardPlaying && (
                                        <img src={card.mediaUrl} alt="" className="absolute inset-0 w-full h-full object-cover opacity-45" />
                                      )}
                                      <span className="relative z-10 flex items-center justify-center">
                                        {isCardPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                                      </span>
                                    </button>
                                  ) : card.mediaUrl || card.avatarUrl ? (
                                    <img
                                      src={card.mediaUrl || card.avatarUrl || ''}
                                      alt=""
                                      className="w-10 h-10 rounded-xl object-cover shrink-0 border border-white/[0.08]"
                                    />
                                  ) : (
                                    <span className="w-10 h-10 rounded-xl bg-white/[0.06] text-[#25F4EE] flex items-center justify-center shrink-0">
                                      <KindIcon className="w-4 h-4" />
                                    </span>
                                  )}

                                  <div className="min-w-0 flex-1 text-start">
                                    <div className="flex items-center gap-1.5">
                                      <span className="px-1.5 py-0.5 rounded-md bg-white/[0.07] text-[9.5px] font-bold text-[#25F4EE] shrink-0">
                                        {kindLabel}
                                      </span>
                                      <span className="text-xs font-semibold text-white truncate">{card.title}</span>
                                    </div>
                                    {card.subtitle && (
                                      <div className="text-[11px] text-[#A1A1AA] truncate mt-0.5">{card.subtitle}</div>
                                    )}
                                    {card.snippet && (
                                      <div className="text-[11px] text-[#7A7A85] truncate mt-0.5">{card.snippet}</div>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    {canNavigate && (
                                      <span className="px-2.5 py-1 rounded-full bg-white/[0.06] group-hover:bg-[#25F4EE] group-hover:text-black text-[10.5px] font-semibold text-[#D4D4D8] shrink-0 transition-colors">
                                        فتح
                                      </span>
                                    )}
                                    {(card.audioUrl || canNavigate) && (
                                      <button
                                        type="button"
                                        aria-label="خيارات"
                                        onClick={e => {
                                          e.stopPropagation();
                                          setMenuCard(card);
                                        }}
                                        className="w-7 h-7 rounded-full hover:bg-white/[0.1] text-[#8E8E98] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                                      >
                                        <MoreVertical className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Live Web Source Citation Chips (Perplexity / Gemini Style!) */}
                      {!t.streaming && t.sources && t.sources.length > 0 && (
                        <div className="pt-1 space-y-1.5">
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#9E9EA8]">
                            <Globe className="w-3 h-3 text-[#25F4EE]" />
                            <span>المصادر الحية ({t.sources.length})</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {t.sources.map((src, sIdx) => (
                              <a
                                key={`${t.id}_src_${sIdx}`}
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={e => e.stopPropagation()}
                                className="max-w-[230px] px-2.5 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.09] hover:border-[#25F4EE]/40 flex items-center gap-1.5 text-[11px] text-[#E4E4E7] transition-colors"
                              >
                                <span className="w-4 h-4 rounded-full bg-[#25F4EE]/15 text-[#25F4EE] text-[9.5px] font-bold font-mono-num flex items-center justify-center shrink-0">
                                  {sIdx + 1}
                                </span>
                                <span className="truncate font-medium">{src.title || src.host}</span>
                                <ExternalLink className="w-3 h-3 text-[#8E8E93] shrink-0" />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* External Web Library Photos Gallery (ChatGPT-Style Visual Results) */}
                      {!t.streaming && t.externalImages && t.externalImages.length > 0 && (
                        <div className="pt-2 space-y-2">
                          <div className="text-[11px] font-semibold text-[#9E9EA8] flex items-center gap-1.5">
                            <Globe className="w-3.5 h-3.5 text-[#34D399]" />
                            <span>صور مختارة من المكتبة الخارجية ({t.externalImages.length})</span>
                          </div>
                          <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1">
                            {t.externalImages.map((img, iIdx) => (
                              <a
                                key={`${t.id}_extimg_${iIdx}`}
                                href={img.pageUrl || img.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={e => e.stopPropagation()}
                                className="w-32 shrink-0 rounded-2xl overflow-hidden border border-white/[0.1] bg-[#14151D] hover:border-[#25F4EE]/55 transition-colors flex flex-col"
                              >
                                <img
                                  src={img.thumbUrl || img.url}
                                  alt={img.title}
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  className="w-full h-24 object-cover"
                                />
                                <div className="p-2 space-y-0.5 text-start">
                                  <div className="text-[10.5px] font-semibold text-white line-clamp-1">
                                    {img.title}
                                  </div>
                                  <div className="text-[9.5px] text-[#8E8E93] line-clamp-1">
                                    {img.source}
                                  </div>
                                </div>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Squircle Post Bubble with Side Circular Accents — Direct Tap Opens the Published Post! */}
                      {!t.streaming && t.publishedPosts && t.publishedPosts.length > 0 && (
                        <div className="pt-2 space-y-2.5">
                          {t.publishedPosts.map(pub => (
                            <button
                              key={pub.id}
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                onOpenPost?.(pub.id);
                              }}
                              className="group relative w-full max-w-[380px] rounded-[20px] border border-white/[0.16] hover:border-[#25F4EE]/60 bg-[#151722] p-3.5 text-start cursor-pointer transition-colors block"
                            >
                              {/* Distinct Side Circular Accent Orbit Dots on Bubble Edges */}
                              <span className="pointer-events-none absolute -top-1.5 -start-1.5 w-3.5 h-3.5 rounded-full bg-[#25F4EE] border-2 border-[#0E1017]" />
                              <span className="pointer-events-none absolute -top-1.5 -end-1.5 w-3.5 h-3.5 rounded-full bg-[#FE2C55] border-2 border-[#0E1017]" />
                              <span className="pointer-events-none absolute -bottom-1.5 -start-1.5 w-3.5 h-3.5 rounded-full bg-[#FBBF24] border-2 border-[#0E1017]" />
                              <span className="pointer-events-none absolute -bottom-1.5 -end-1.5 w-3.5 h-3.5 rounded-full bg-[#34D399] border-2 border-[#0E1017]" />

                              <div className="flex items-start gap-3">
                                {pub.mediaUrl && (
                                  <img
                                    src={pub.mediaUrl}
                                    alt=""
                                    referrerPolicy="no-referrer"
                                    className="w-16 h-16 rounded-2xl object-cover border border-white/[0.12] shrink-0"
                                  />
                                )}
                                <div className="min-w-0 flex-1 space-y-1.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#34D399]/16 text-[#6EE7B7] text-[10px] font-bold">
                                      <span>تم النشر في المجتمع ✓</span>
                                    </span>
                                    {pub.topic && (
                                      <span className="text-[10px] text-[#8E8E93] font-semibold">{pub.topic}</span>
                                    )}
                                  </div>
                                  <p className="text-xs font-medium text-white line-clamp-3 leading-relaxed">
                                    {pub.content}
                                  </p>
                                  {pub.mediaSourceLabel && (
                                    <div className="text-[10px] text-[#25F4EE] truncate">
                                      {pub.mediaSourceLabel}
                                    </div>
                                  )}
                                  <div className="pt-0.5 flex items-center justify-between text-[11px] font-bold text-[#25F4EE] group-hover:text-white transition-colors">
                                    <span>عرض المنشور الذي تم نشره</span>
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </div>
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}

                      {!t.streaming && t.pendingActions && t.pendingActions.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          {t.pendingActions.map(act => (
                            <div
                              key={act.id}
                              className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-2xl bg-white/[0.04] border border-white/[0.08] text-xs"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="font-semibold text-white truncate">
                                  {act.title} — {act.targetLabel}
                                </div>
                                <div className="text-[11px] text-[#A1A1AA] truncate">
                                  {act.resultMessage || act.previewText}
                                </div>
                              </div>
                              {act.executed ? (
                                <span className="shrink-0 px-2.5 py-1 rounded-full bg-[#22C55E]/15 text-[#4ADE80] text-[11px] font-medium">
                                  تم التنفيذ ✓
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={executingActionId === act.id}
                                  onClick={e => {
                                    e.stopPropagation();
                                    void handleExecutePendingAction(t.id, act);
                                  }}
                                  className="shrink-0 px-3 py-1 rounded-full bg-white text-black hover:bg-[#E4E4E7] disabled:opacity-50 text-[11px] font-semibold cursor-pointer transition-colors"
                                >
                                  {executingActionId === act.id ? 'جارٍ التنفيذ...' : '✓ تنفيذ باسمي'}
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {t.needsApiKey && t.missingProvider && (
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            const c = AI_COMPANIES.find(x => x.id === t.missingProvider);
                            if (c) openSetupForCompany(c);
                          }}
                          className="px-3.5 py-1.5 rounded-full bg-white text-black text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>إضافة مفتاح {turnCompany.name}</span>
                        </button>
                      )}

                      {!t.streaming && t.permissionPrompt && !aiPerms.autoExecuteActions && idx === turns.length - 1 && (
                        <div className="pt-1">
                          <button
                            type="button"
                            data-testid="grant-full-perms-btn"
                            disabled={grantingFullPerms}
                            onClick={e => {
                              e.stopPropagation();
                              void grantAllPermissions();
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#34D399]/16 hover:bg-[#34D399]/28 border border-[#34D399]/40 text-[#6EE7B7] text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>
                              {grantingFullPerms
                                ? lang === 'en'
                                  ? 'Enabling...'
                                  : 'جارٍ التفعيل...'
                                : t.permissionPrompt.ctaLabel || (lang === 'en' ? 'Enable Full Permissions' : 'تفعيل الصلاحيات الكاملة')}
                            </span>
                          </button>
                        </div>
                      )}

                      <div className="flex items-center gap-2.5 text-[#8E8E93] pt-1 flex-wrap">
                        {(() => {
                          const myRx = aiReactions[t.id] || null;
                          const rxCounts: Record<string, number> = myRx ? { [myRx]: 1 } : {};
                          return (
                            <FacebookReactionButton
                              compact
                              reactions={rxCounts}
                              myReaction={myRx}
                              totalCount={myRx ? 1 : 0}
                              onReact={rxId => reactToAiTurn(t.id, rxId)}
                              lang={lang}
                            />
                          );
                        })()}

                        <button
                          type="button"
                          onClick={() => handleCopy(t.id, t.content)}
                          title="نسخ"
                          className="w-8 h-8 rounded-full hover:bg-white/[0.08] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                        >
                          {copiedId === t.id ? <Check className="w-4 h-4 text-[#22C55E]" /> : <Copy className="w-4 h-4" />}
                        </button>

                        {!t.streaming && t.content && typeof window !== 'undefined' && 'speechSynthesis' in window && (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              toggleSpeakTurn(t.id, t.content);
                            }}
                            title={speakingTurnId === t.id ? 'إيقاف القراءة الصوتية' : 'استمع للرد'}
                            className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                              speakingTurnId === t.id
                                ? 'bg-[#25F4EE]/20 text-[#25F4EE]'
                                : 'hover:bg-white/[0.08] hover:text-white'
                            }`}
                          >
                            {speakingTurnId === t.id ? (
                              <VolumeX className="w-4 h-4" />
                            ) : (
                              <Volume2 className="w-4 h-4" />
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => regenerateFrom(idx)}
                          title="إعادة التوليد"
                          className="w-8 h-8 rounded-full hover:bg-white/[0.08] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>

                        {t.modelLabel && (
                          <span className="ms-1 text-[11px] font-mono-num text-[#71717A]">{t.modelLabel}</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              {loading && !turns.some(t => t.streaming) && (
                <div className="flex items-center gap-3">
                  <div className="w-7 h-7 rounded-xl bg-[#14141A] border border-white/[0.1] flex items-center justify-center">
                    {activeCompany.renderLogo(16)}
                  </div>
                  <span className="text-xs text-[#7A7A85]">جارٍ التفكير...</span>
                </div>
              )}
              <div className="h-32 sm:h-40 shrink-0" aria-hidden="true" />
              <div ref={endRef} />
            </div>
          )}
        </div>
      </div>

      {/* Strictly Single Image Attachment ONLY (No PDFs, No scripts, No multiple files) */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={handleAttach}
        className="hidden"
      />

      {/* FLOATING COMPOSER: Lifts ONLY composer above mobile keyboard (NOT the whole site!) */}
      {!mobileNavExpanded && (
        <div
          onClick={e => e.stopPropagation()}
          style={{
            bottom: 'max(14px, env(safe-area-inset-bottom) + 10px)',
            transform: 'translate3d(0, calc(-1 * var(--lm-kb-offset, 0px)), 0)',
          }}
          className={`pointer-events-none absolute inset-x-3.5 md:inset-x-6 z-20 flex justify-center transition-transform duration-200 ease-out ${
            turns.length === 0 ? 'md:hidden' : ''
          }`}
        >
          <div className="pointer-events-auto w-full max-w-[740px] space-y-2">
            {uploadNotice && (
              <div className="px-3.5 py-2 rounded-2xl bg-[#EF4444]/14 border border-[#FB7185]/35 text-xs text-[#FDA4AF]">
                {uploadNotice}
              </div>
            )}
            {attachedFile && !sessionLimitReached && (
              <div className="relative w-fit">
                <img
                  src={attachedFile.url}
                  alt=""
                  className="w-16 h-16 rounded-2xl object-cover shadow-lg block"
                />
                <CloseOrbButton
                  size="xs"
                  title="إزالة الصورة"
                  onClick={() => setAttachedFile(null)}
                  className="!absolute -top-2 -end-2 !bg-black/85"
                />
              </div>
            )}

            {sessionLimitReached ? (
              <div className="w-full rounded-[24px] bg-[#181A22]/95 backdrop-blur-xl border border-white/[0.14] px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-2xl">
                <div className="min-w-0 flex-1 text-start">
                  <div className="text-xs font-bold text-white">
                    {lang === 'en' ? 'Conversation limit reached' : 'وصلت المحادثة للحد الأقصى'}
                  </div>
                  <div className="text-[11px] text-[#9E9EA8] mt-0.5">
                    {lang === 'en'
                      ? 'Continue smoothly in a fresh chat with a concise handoff summary.'
                      : 'تابع في محادثة جديدة مع حفظ ملخص ما وصلت إليه تلقائيًا.'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={continuingSession}
                  onClick={() => void handleContinueInNewChat()}
                  className="lm-blend-btn lm-blend-white h-9 px-4 text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>
                    {continuingSession
                      ? lang === 'en'
                        ? 'Preparing...'
                        : 'جارٍ التجهيز...'
                      : lang === 'en'
                        ? 'Continue in New Chat'
                        : 'متابعة في محادثة جديدة'}
                  </span>
                </button>
              </div>
            ) : (
              <>
            {/* DESKTOP ChatGPT-Style 2-Row Floating Card (Unified Voice/Send Button — Zero Blue!) */}
            <div className="hidden md:block">
              {recordingVoice ? (
                <LiveVoiceRecorder onCancel={() => setRecordingVoice(false)} onSend={handleSendVoicePrompt} />
              ) : (
                <form
                  onSubmit={e => {
                    e.preventDefault();
                    sendPrompt(prompt);
                  }}
                  className="w-full rounded-[24px] bg-transparent border border-white/[0.16] focus-within:bg-[#1C1D24] focus-within:border-white/[0.24] px-4 pt-3 pb-2.5 transition-all duration-200"
                >
                  <textarea
                    ref={desktopTaRef}
                    rows={1}
                    value={prompt}
                    onChange={e => setPrompt(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if ((prompt.trim() || attachedFile) && !loading) sendPrompt(prompt);
                      }
                    }}
                    placeholder={lang === 'ar' ? 'اكتب رسالتك...' : 'Message...'}
                    className="w-full bg-transparent text-[14.5px] leading-relaxed text-[#F2F2F5] placeholder:text-[#6C6C78] outline-none resize-none overflow-y-auto max-h-[168px] text-start"
                  />
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      title="إرفاق صورة واحدة (حتى 8MB)"
                      className="w-8 h-8 rounded-full hover:bg-white/[0.06] flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <PhotoLens2026Icon active className="w-[18px] h-[18px]" />
                    </button>

                    {prompt.trim() || attachedFile ? (
                      <ChromeArrowButton type="submit" disabled={loading} size={36} />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRecordingVoice(true)}
                        title="تسجيل رسالة صوتية"
                        className="chrome-rim-btn w-[36px] h-[36px] shrink-0 cursor-pointer"
                      >
                        <span className="chrome-rim-btn-inner text-[#D4D4D8] hover:text-white transition-colors">
                          <Mic className="w-[16px] h-[16px]" strokeWidth={1.9} />
                        </span>
                      </button>
                    )}
                  </div>
                </form>
              )}
            </div>

            {/* MOBILE Floating Split Orb + Pill with Unified Voice/Send */}
            <div className="flex md:hidden items-end gap-2.5">
              <SplitComposerOrb onAttach={() => fileInputRef.current?.click()} showNavOption />

              <div className="flex-1 min-w-0">
                {recordingVoice ? (
                  <LiveVoiceRecorder onCancel={() => setRecordingVoice(false)} onSend={handleSendVoicePrompt} />
                ) : (
                  <ObsidianComposerPill
                    transparent
                    value={prompt}
                    onChange={setPrompt}
                    onSubmit={e => {
                      e.preventDefault();
                      sendPrompt(prompt);
                    }}
                    onFocus={() => setComposerFocused(true)}
                    onBlur={() => setTimeout(() => setComposerFocused(false), 140)}
                    placeholder={lang === 'ar' ? 'اكتب رسالتك...' : 'Message...'}
                    disabled={(!prompt.trim() && !attachedFile) || loading}
                    customAction={
                      prompt.trim() || attachedFile ? (
                        <ChromeArrowButton type="submit" disabled={loading} size={38} />
                      ) : (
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
                      )
                    }
                  />
                )}
              </div>
            </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Telegram-style Blurred Floating Context Menu for Song & Post Cards */}
      {menuCard && (
        <div
          onClick={() => setMenuCard(null)}
          className="fixed inset-0 z-[70] bg-black/68 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-[340px] space-y-2.5 animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="rounded-2xl bg-[#1A1C24]/95 border border-white/[0.14] p-3 flex items-center gap-3 shadow-2xl">
              {menuCard.mediaUrl || menuCard.avatarUrl ? (
                <img
                  src={menuCard.mediaUrl || menuCard.avatarUrl || ''}
                  alt=""
                  className="w-11 h-11 rounded-xl object-cover shrink-0 border border-white/[0.08]"
                />
              ) : (
                <span className="w-11 h-11 rounded-xl bg-white/[0.08] flex items-center justify-center shrink-0">
                  <MusicDisc2026Icon active className="w-5 h-5" />
                </span>
              )}
              <div className="min-w-0 flex-1 text-start">
                <div className="text-xs font-bold text-white truncate">{menuCard.title}</div>
                {menuCard.subtitle && (
                  <div className="text-[11px] text-[#A1A1AA] truncate mt-0.5">{menuCard.subtitle}</div>
                )}
              </div>
            </div>

            <div className="rounded-2xl bg-[#181A22]/96 border border-white/[0.12] overflow-hidden divide-y divide-white/[0.06] shadow-2xl text-start">
              {menuCard.audioUrl && (
                <button
                  type="button"
                  onClick={() => {
                    const c = menuCard;
                    setMenuCard(null);
                    if (c.audioUrl) toggleCardAudio(c.id, c.audioUrl);
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-white hover:bg-white/[0.06] cursor-pointer transition-colors"
                >
                  <span>
                    {playingCardId === menuCard.id
                      ? lang === 'en' ? 'Pause audio' : 'إيقاف الصوت'
                      : lang === 'en' ? 'Play audio' : 'تشغيل الصوت'}
                  </span>
                  {playingCardId === menuCard.id ? <Pause className="w-4 h-4 text-[#25F4EE]" /> : <Play className="w-4 h-4 text-[#25F4EE]" />}
                </button>
              )}

              {menuCard.audioUrl && onUseAudioInSocial && (
                <button
                  type="button"
                  data-testid="ai-menu-use-social"
                  onClick={() => {
                    const c = menuCard;
                    setMenuCard(null);
                    onUseAudioInSocial({ url: c.audioUrl!, title: c.audioTitle || c.title });
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-white hover:bg-white/[0.06] cursor-pointer transition-colors"
                >
                  <span>{lang === 'en' ? 'Use in Community post' : 'استخدام في منشور بالمجتمع'}</span>
                  <Plus className="w-4 h-4 text-[#34D399]" />
                </button>
              )}

              {menuCard.audioUrl && onUseAudioInPulse && (
                <button
                  type="button"
                  data-testid="ai-menu-use-pulse"
                  onClick={() => {
                    const c = menuCard;
                    setMenuCard(null);
                    onUseAudioInPulse({ url: c.audioUrl!, title: c.audioTitle || c.title });
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-white hover:bg-white/[0.06] cursor-pointer transition-colors"
                >
                  <span>{lang === 'en' ? 'Use in Pulse' : 'استخدام في نبض'}</span>
                  <Film className="w-4 h-4 text-[#FE2C55]" />
                </button>
              )}

              {(menuCard.kind !== 'track' ||
                (menuCard.targetTab === 'social' && menuCard.targetId.startsWith('p_')) ||
                (menuCard.targetTab === 'videos' && menuCard.targetId.startsWith('v_'))) && (
                <button
                  type="button"
                  data-testid="ai-menu-open-post"
                  onClick={() => {
                    const c = menuCard;
                    setMenuCard(null);
                    navigateToPlatformCard(c);
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-white hover:bg-white/[0.06] cursor-pointer transition-colors"
                >
                  <span>{lang === 'en' ? 'Open item' : 'فتح المنشور'}</span>
                  <ExternalLink className="w-4 h-4 text-[#A78BFA]" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {permsToast && (
        <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-[75] px-4 py-2 rounded-full bg-[#1C1E26]/95 border border-[#34D399]/35 text-xs font-semibold text-[#6EE7B7] shadow-xl">
          {permsToast}
        </div>
      )}

      <AiSetupModal
        setupCompany={setupCompany}
        apiKeyDraft={apiKeyDraft}
        setupFeedback={setupFeedback}
        onApiKeyDraftChange={setApiKeyDraft}
        onSubmit={saveInlineApiKey}
        onClose={() => setSetupCompany(null)}
      />
    </div>
  );
}
