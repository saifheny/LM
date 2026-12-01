import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowLeft,
  ArrowRight,
  MessageCircle,
  Repeat2,
  Image as ImageIcon,
  BarChart2,
  X,
  CornerDownLeft,
  Mic,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  Download,
  Bookmark,
  Share2,
  Maximize2,
  Minimize2,
  Plus,
  Sparkles,
  Check,
  Flag,
  Music,
  Play,
  Pause,
  Upload,
  Volume2,
  VolumeX,
  Send,
  Languages,
  Square,
  Link2,
  Quote,
  Heart,
  Eye,
  ExternalLink,
  ArrowUp,
  ImagePlus,
  Music2,
  Search,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { Swiper, SwiperSlide } from 'swiper/react';
import { Pagination } from 'swiper/modules';
import 'swiper/css';
import 'swiper/css/pagination';

import { Lang, LicensedMusicTrack, PostCommentItem, PostPoll, QuotedPostSummary, ShortVideoItem, SocialPost, StoryItem, UserProfile } from '../../types';
import { AiSummonBadge, MARKDOWN_LINK_COMPONENTS, RichMessageText, UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { ChromeArrowButton, ObsidianComposerPill } from '../shared/HardwareUI';
import { MediaCollageGrid } from '../shared/MediaCollageGrid';
import { SmartVoicePill, LiveVoiceRecorder } from '../shared/VoiceStudio2026';
import { FacebookReactionButton, REACTION_LIST, resolveReaction } from '../shared/TelegramReactions';
import { useBackLayer } from '../../context/LayoutContext';
import { NavAiIcon, StylusEditIcon } from '../shared/Icons2026Pro';
import { ActionMenuOrb, QuickRemovePill } from '../shared/ActionOrb2026';
import { CloseOrbButton, PublishActionButton, StudioModalOverlay } from '../shared/ModalChrome2026';
import type { SharePayload } from '../shared/ShareSheetModal';
import { ReportContentModal, ReportRequest, SensitiveCommentShield, SensitiveMediaShield } from '../shared/SensitiveShield';
import { TranslateSheetModal, TRANSLATE_SHEET_LANGUAGES } from '../shared/TranslateSheetModal';
import { CommentListSkeleton, EmptyState2026 } from '../shared/EmptyState2026';
import { api, apiGet, apiPost, apiUploadFile } from '../../lib/api';
import { t } from '../../lib/i18n';
import { formatRelativeTime, useRelativeTimeTick } from '../../lib/time';

const COMMENT_TRANSLATE_LANGS = TRANSLATE_SHEET_LANGUAGES.map(l => ({ code: l.code, label: l.native }));

function formatDurationMMSS(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

interface SocialViewProps {
  user: UserProfile;
  allUsers?: UserProfile[];
  lang: Lang;
  lastWsEvent: { event: string; payload: unknown; ts: number } | null;
  activeHashtag?: string | null;
  focusedPostId?: string | null;
  onClearFocusedPost?: () => void;
  onSelectHashtag?: (tag: string | null) => void;
  onOpenProfile?: (userId: string) => void;
  onOpenProfileByUsername?: (username: string) => void;
  onMessageUser?: (userId: string) => void;
  onOpenVideo?: (videoId: string) => void;
  onOpenVideosWithAudio?: () => void;
  onShare?: (payload: SharePayload) => void;
}

function isVideoMediaUrl(url: string): boolean {
  return /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url);
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function renderRecursiveQuotedCard(
  quoted: QuotedPostSummary,
  lang: Lang,
  depth: number,
  onOpenProfile?: (userId: string) => void
): React.ReactNode {
  if (!quoted || depth > 2) return null;
  const mediaList =
    quoted.mediaUrls && quoted.mediaUrls.length > 0
      ? quoted.mediaUrls
      : quoted.mediaUrl
        ? [quoted.mediaUrl]
        : [];

  return (
    <div
      onClick={e => {
        e.stopPropagation();
        onOpenProfile?.(quoted.userId);
      }}
      className={`rounded-2xl border border-white/[0.1] hover:border-white/[0.22] p-3 space-y-2 cursor-pointer transition-colors ${
        depth === 0 ? 'mt-3 bg-[#111116]' : 'mt-2 bg-[#0B0C11]'
      }`}
    >
      <div className="flex items-center gap-2 text-xs min-w-0">
        <UserAvatar initials={quoted.avatarInitials} avatarUrl={quoted.avatarUrl} size={22} />
        <span className="font-semibold text-white truncate">{quoted.displayName}</span>
        {quoted.verified && <VerifiedIcon />}
        <span className="text-[#585860]">·</span>
        <span className="text-[10.5px] text-[#7A7A85] shrink-0">{formatRelativeTime(quoted.createdAt, lang)}</span>
      </div>

      {quoted.content && (
        <div className="text-[13px] text-[#D4D4D8] leading-relaxed line-clamp-4 whitespace-pre-wrap">
          {quoted.content}
        </div>
      )}

      {quoted.musicUrl && mediaList.length === 0 && (
        <div onClick={e => e.stopPropagation()} className="max-w-[300px]">
          <SmartVoicePill
            url={quoted.musicUrl}
            transcript={quoted.musicTranscript}
            title={quoted.musicTitle || (lang === 'en' ? 'Attached Audio' : 'مقطع صوتي')}
            compact
          />
        </div>
      )}

      {mediaList.length > 0 && (
        <div className="rounded-xl overflow-hidden border border-white/[0.08]">
          <MediaCollageGrid urls={mediaList} onSelect={() => {}} />
        </div>
      )}

      {quoted.quotedPost && renderRecursiveQuotedCard(quoted.quotedPost, lang, depth + 1, onOpenProfile)}
    </div>
  );
}

export function SocialView({
  user,
  allUsers = [],
  lang,
  lastWsEvent,
  activeHashtag = null,
  focusedPostId = null,
  onClearFocusedPost,
  onSelectHashtag,
  onOpenProfile,
  onOpenProfileByUsername,
  onMessageUser,
  onOpenVideo,
  onOpenVideosWithAudio,
  onShare,
}: SocialViewProps) {
  useRelativeTimeTick(30_000);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editingPostText, setEditingPostText] = useState('');
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [savingCommentEdit, setSavingCommentEdit] = useState(false);
  const [expandedReplyCounts, setExpandedReplyCounts] = useState<Record<string, number>>({});
  const [focusCommentId, setFocusCommentId] = useState<string | null>(null);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [myActiveStory, setMyActiveStory] = useState(false);
  const [activeStory, setActiveStory] = useState<StoryItem | null>(null);
  const [storyReplyText, setStoryReplyText] = useState('');
  const [sendingStoryReply, setSendingStoryReply] = useState(false);
  const [storyFeedback, setStoryFeedback] = useState<string | null>(null);
  const [storyBurstRx, setStoryBurstRx] = useState<string | null>(null);
  const [storyParticles, setStoryParticles] = useState<Array<{ id: number; reaction: string; xPct: number; drift: number }>>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Unified Full-Screen Hashtag Page (Returns BOTH Community Posts + Pulse Videos!)
  const [hashtagVideos, setHashtagVideos] = useState<ShortVideoItem[]>([]);
  const [hashtagFilter, setHashtagFilter] = useState<'all' | 'posts' | 'videos'>('all');
  const [hashtagVisibleVideos, setHashtagVisibleVideos] = useState(6);
  const [hashtagVisiblePosts, setHashtagVisiblePosts] = useState(6);
  const [hashtagSearchDraft, setHashtagSearchDraft] = useState('');

  // Licensed Royalty-Free Studio Music Library + Pinned User Uploads + 60s Voice Recorder
  const [musicLibrary, setMusicLibrary] = useState<LicensedMusicTrack[]>([]);
  const [musicPickerOpen, setMusicPickerOpen] = useState(false);
  const [musicMoodFilter, setMusicMoodFilter] = useState<string>('all');
  const [musicSearchQuery, setMusicSearchQuery] = useState('');
  const [musicSearchResults, setMusicSearchResults] = useState<LicensedMusicTrack[] | null>(null);
  const [musicSearching, setMusicSearching] = useState(false);
  const [selectedMusic, setSelectedMusic] = useState<{ url: string; title: string } | null>(null);
  const [customAudioTitle, setCustomAudioTitle] = useState('');
  const [trendingHashtags, setTrendingHashtags] = useState<string[]>(['#LM', '#القاهرة', '#تصوير', '#تقنية', '#موسيقى']);
  const [audioHubPost, setAudioHubPost] = useState<SocialPost | null>(null);
  const [uploadingCustomAudio, setUploadingCustomAudio] = useState(false);
  const [previewingMusicUrl, setPreviewingMusicUrl] = useState<string | null>(null);
  const [playingPostMusicId, setPlayingPostMusicId] = useState<string | null>(null);
  const [libRecording, setLibRecording] = useState(false);
  const [libRecordSec, setLibRecordSec] = useState(0);
  const [libRecBars, setLibRecBars] = useState<number[]>(() => Array(18).fill(18));
  const customAudioRef = useRef<HTMLInputElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const postMusicAudioRef = useRef<HTMLAudioElement | null>(null);
  const libRecRef = useRef<MediaRecorder | null>(null);
  const libStreamRef = useRef<MediaStream | null>(null);
  const libAudioCtxRef = useRef<AudioContext | null>(null);
  const libRafRef = useRef<number>(0);
  const libChunksRef = useRef<Blob[]>([]);
  const libTimerRef = useRef<number | null>(null);
  const libSecRef = useRef(0);

  // Inline Multi-Language Comment Translation & Comment Loading Skeleton State
  const [loadingCommentsByPost, setLoadingCommentsByPost] = useState<Record<string, boolean>>({});
  const [commentTranslations, setCommentTranslations] = useState<Record<string, { text: string; lang: string }>>({});
  const [translatingCommentId, setTranslatingCommentId] = useState<string | null>(null);
  const [translateTargetComment, setTranslateTargetComment] = useState<{ id: string; content: string } | null>(null);

  // 2026 Repost Menu & Quote Repost Studio
  const [repostMenuPostId, setRepostMenuPostId] = useState<string | null>(null);
  const [quotingPost, setQuotingPost] = useState<SocialPost | null>(null);
  const [quoteDraft, setQuoteDraft] = useState('');
  const [publishingQuote, setPublishingQuote] = useState(false);

  // Sensitive Content Blur & Universal Reporting
  const [reportRequest, setReportRequest] = useState<ReportRequest | null>(null);
  const [revealedPosts, setRevealedPosts] = useState<Record<string, boolean>>({});
  const [revealedComments, setRevealedComments] = useState<Record<string, boolean>>({});
  const [revealedTagVideos, setRevealedTagVideos] = useState<Record<string, boolean>>({});

  // Story Studio Upload Modal State
  const [storyStudioOpen, setStoryStudioOpen] = useState(false);
  const [storyMediaUrl, setStoryMediaUrl] = useState<string | null>(null);
  const [storyCaption, setStoryCaption] = useState('');
  const [uploadingStory, setUploadingStory] = useState(false);
  const [publishingStory, setPublishingStory] = useState(false);
  const storyFileRef = useRef<HTMLInputElement | null>(null);

  // Full-Screen Interactive Lightbox State
  const [lightbox, setLightbox] = useState<{ urls: string[]; index: number; caption: string; author: string } | null>(null);
  const [lightboxZoomed, setLightboxZoomed] = useState(false);

  const tapTimersRef = useRef<Record<string, number>>({});
  const lastTapMsRef = useRef<Record<string, number>>({});

  // Post Composer State (Supports up to 4 images + Full-Page Expand Mode!)
  const [draft, setDraft] = useState('');
  const [composerActive, setComposerActive] = useState(false);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [uploadedMediaUrls, setUploadedMediaUrls] = useState<string[]>([]);
  const [showPollBuilder, setShowPollBuilder] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOpts, setPollOpts] = useState(['', '']);
  const [publishing, setPublishing] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Session-Only Newly Published Post Hoisting (Shows brand-new post #1 right in front of you until you leave/reload!)
  const [sessionNewPostIds, setSessionNewPostIds] = useState<string[]>([]);
  const [feedMode, setFeedMode] = useState<'for_you' | 'following' | 'top'>('for_you');
  const [followingIdSet, setFollowingIdSet] = useState<Set<string>>(() => new Set());
  const [hasPendingNewPosts, setHasPendingNewPosts] = useState(false);

  // Facebook-Style Post Reactions Breakdown Sheet
  const [reactorsSheetPost, setReactorsSheetPost] = useState<SocialPost | null>(null);
  const [reactorsList, setReactorsList] = useState<
    Array<{ userId: string; username: string; displayName: string; avatarInitials: string; avatarUrl: string | null; verified: boolean; reaction: string }>
  >([]);
  const [reactorsFilter, setReactorsFilter] = useState<string>('all');
  const [loadingReactors, setLoadingReactors] = useState(false);

  // Comment Sort Mode in Post Detail
  const [commentSort, setCommentSort] = useState<'latest' | 'top'>('latest');

  // Upgraded Instagram-Grade Stories Progress, Hold-to-Pause & Viewers Sheet
  const [storyProgressPct, setStoryProgressPct] = useState(0);
  const [storyPaused, setStoryPaused] = useState(false);
  const [storyViewersOpen, setStoryViewersOpen] = useState(false);
  const [storyViewers, setStoryViewers] = useState<
    Array<{ id: string; username: string; displayName: string; avatarInitials: string; avatarUrl: string | null; verified: boolean; reaction: string | null; viewedAt: string }>
  >([]);

  // Facebook-Style Dedicated Post Detail Page (Post on TOP + Full Comments BELOW!)
  const [detailPostId, setDetailPostId] = useState<string | null>(focusedPostId || null);

  // Comments + In-Composer Voice Replies + AI Summon (Drafts persisted across close & browser refresh!)
  const [openThreads, setOpenThreads] = useState<Record<string, boolean>>({});
  const [commentsByPost, setCommentsByPost] = useState<Record<string, PostCommentItem[]>>({});
  const [replyDrafts, setReplyDraftsState] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem('lm_draft_social_comments');
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });
  const [replyParentByPost, setReplyParentByPost] = useState<
    Record<string, { id: string; name: string; snippet?: string; isAi?: boolean } | null>
  >({});
  const [replyAiModeByPost, setReplyAiModeByPost] = useState<Record<string, boolean>>({});
  const [recordingPostId, setRecordingPostId] = useState<string | null>(null);
  const [submittingCommentPost, setSubmittingCommentPost] = useState<string | null>(null);
  const [aiTypingPostId, setAiTypingPostId] = useState<string | null>(null);
  const [aiTypingParentByPost, setAiTypingParentByPost] = useState<Record<string, string | null>>({});
  const [doubleTapPostId, setDoubleTapPostId] = useState<string | null>(null);

  // Live @mention autocomplete query in Post Composer
  const mentionMatch = draft.match(/(?:^|\s)@([A-Za-z0-9_\u0600-\u06FF]*)$/);
  const mentionSuggestions = React.useMemo(() => {
    if (!mentionMatch) return [];
    const q = mentionMatch[1].toLowerCase();
    return allUsers
      .filter(u => !q || u.username.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q))
      .slice(0, 5);
  }, [mentionMatch, allUsers]);

  function insertMentionHandle(username: string) {
    setDraft(prev => prev.replace(/(^|\s)@[A-Za-z0-9_\u0600-\u06FF]*$/, `$1@${username} `));
  }

  const setReplyDraftForPost = useCallback((postId: string, val: string) => {
    setReplyDraftsState(prev => {
      const next = { ...prev, [postId]: val };
      try {
        localStorage.setItem('lm_draft_social_comments', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const loadFeed = useCallback(async () => {
    const sPromise = apiGet<{ ok: boolean; stories: StoryItem[]; myActiveStory?: boolean }>(
      `/api/stories?userId=${user.id}`
    );
    if (activeHashtag) {
      const [hRes, sRes] = await Promise.all([
        apiGet<{ ok: boolean; posts: SocialPost[]; videos: ShortVideoItem[] }>(
          `/api/hashtags/${encodeURIComponent(activeHashtag)}?userId=${user.id}`
        ),
        sPromise,
      ]);
      setPosts(hRes.posts || []);
      setHashtagVideos(hRes.videos || []);
      setStories(sRes.stories || []);
      setMyActiveStory(Boolean(sRes.myActiveStory));
      return;
    }

    const [pRes, sRes] = await Promise.all([
      apiGet<{ ok: boolean; posts: SocialPost[] }>(`/api/posts?userId=${user.id}`),
      sPromise,
    ]);
    setPosts(pRes.posts || []);
    setHashtagVideos([]);
    setStories(sRes.stories || []);
    setMyActiveStory(Boolean(sRes.myActiveStory));
  }, [user.id, activeHashtag]);

  useEffect(() => {
    setHashtagFilter('all');
    setHashtagVisibleVideos(6);
    setHashtagVisiblePosts(6);
    setHashtagSearchDraft(activeHashtag ? `#${activeHashtag}` : '');
    loadFeed();
  }, [loadFeed, activeHashtag]);

  useEffect(() => {
    const onPullRefresh = () => {
      void loadFeed();
      setHasPendingNewPosts(false);
    };
    window.addEventListener('lm:pull-refresh', onPullRefresh);
    return () => window.removeEventListener('lm:pull-refresh', onPullRefresh);
  }, [loadFeed]);

  useEffect(() => {
    try {
      const staged = localStorage.getItem('lm_social_reused_audio');
      if (staged) {
        localStorage.removeItem('lm_social_reused_audio');
        const parsed = JSON.parse(staged) as { url?: string; title?: string };
        if (parsed?.url) {
          setSelectedMusic({ url: parsed.url, title: parsed.title || 'صوت مستخدم' });
          setComposerActive(true);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const loadMusicLibrary = useCallback(async () => {
    try {
      const res = await apiGet<{ ok: boolean; tracks: LicensedMusicTrack[] }>(
        `/api/music/library?userId=${encodeURIComponent(user.id)}`
      );
      setMusicLibrary(res.tracks || []);
    } catch {
      // ignore
    }
  }, [user.id]);

  useEffect(() => {
    loadMusicLibrary();
    apiGet<{ ok: boolean; hashtags: string[] }>('/api/hashtags/trending')
      .then(res => {
        if (Array.isArray(res.hashtags) && res.hashtags.length > 0) {
          setTrendingHashtags(res.hashtags.slice(0, 5));
        }
      })
      .catch(() => {});
  }, [loadMusicLibrary]);

  // Debounced live $0 Arabic & Foreign Song Search inside Music Picker
  useEffect(() => {
    if (!musicPickerOpen) return;
    const q = musicSearchQuery.trim();
    if (!q) {
      setMusicSearchResults(null);
      setMusicSearching(false);
      return;
    }
    let cancelled = false;
    setMusicSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const cat =
          musicMoodFilter === 'القرآن الكريم'
            ? 'quran'
            : musicMoodFilter === 'أغاني عربية'
              ? 'arabic'
              : musicMoodFilter === 'أغاني أجنبية'
                ? 'foreign'
                : 'all';
        const res = await apiGet<{ ok: boolean; tracks: LicensedMusicTrack[] }>(
          `/api/music/search?q=${encodeURIComponent(q)}&category=${cat}`
        );
        if (!cancelled) setMusicSearchResults(res.tracks || []);
      } catch {
        if (!cancelled) setMusicSearchResults([]);
      } finally {
        if (!cancelled) setMusicSearching(false);
      }
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [musicPickerOpen, musicSearchQuery, musicMoodFilter]);

  useEffect(() => {
    return () => {
      previewAudioRef.current?.pause();
      postMusicAudioRef.current?.pause();
      if (libTimerRef.current) window.clearInterval(libTimerRef.current);
      libStreamRef.current?.getTracks().forEach(tr => tr.stop());
    };
  }, []);

  useEffect(() => {
    apiGet<{ ok: boolean; followingList?: UserProfile[] }>(`/api/users/${user.id}/profile?viewerId=${user.id}`)
      .then(r => setFollowingIdSet(new Set((r.followingList || []).map(u => u.id))))
      .catch(() => {});
  }, [user.id]);

  const toggleFollowAuthor = useCallback(
    async (authorId: string) => {
      if (!authorId || authorId === user.id) return;
      const wasFollowing = followingIdSet.has(authorId);
      setFollowingIdSet(prev => {
        const next = new Set(prev);
        if (wasFollowing) next.delete(authorId);
        else next.add(authorId);
        return next;
      });
      try {
        const r = await apiPost<{ ok: boolean; following: boolean }>(`/api/users/${authorId}/follow`, {
          followerId: user.id,
        });
        setFollowingIdSet(prev => {
          const next = new Set(prev);
          if (r.following) next.add(authorId);
          else next.delete(authorId);
          return next;
        });
      } catch {
        setFollowingIdSet(prev => {
          const next = new Set(prev);
          if (wasFollowing) next.add(authorId);
          else next.delete(authorId);
          return next;
        });
      }
    },
    [followingIdSet, user.id]
  );

  // Story View Tracking + Automatic 6-Second Smooth Progress Bar + Auto-Advance!
  useEffect(() => {
    if (!activeStory) {
      setStoryProgressPct(0);
      setStoryPaused(false);
      setStoryViewersOpen(false);
      return;
    }
    setStoryProgressPct(0);
    // Record unique view on backend
    apiPost<{ ok: boolean; viewsCount?: number }>(`/api/stories/${activeStory.id}/view`, { viewerId: user.id })
      .then(res => {
        if (typeof res.viewsCount === 'number') {
          setStories(prev => prev.map(s => (s.id === activeStory.id ? { ...s, viewsCount: res.viewsCount } : s)));
          setActiveStory(cur => (cur && cur.id === activeStory.id ? { ...cur, viewsCount: res.viewsCount } : cur));
        }
      })
      .catch(() => {});
  }, [activeStory?.id, user.id]);

  useEffect(() => {
    if (!activeStory || storyPaused || storyViewersOpen) return;
    const durationMs = 6000;
    const stepMs = 60;
    const timer = window.setInterval(() => {
      setStoryProgressPct(prev => {
        const next = prev + (stepMs / durationMs) * 100;
        if (next >= 100) {
          const authorSlides = stories.filter(s => s.userId === activeStory.userId);
          const slideIdx = authorSlides.findIndex(s => s.id === activeStory.id);
          if (slideIdx >= 0 && slideIdx < authorSlides.length - 1) {
            setActiveStory(authorSlides[slideIdx + 1]);
            return 0;
          }
          // Finished all stories of current author -> advance to next author cleanly
          const authorIds: string[] = [];
          for (const st of stories) {
            if (!authorIds.includes(st.userId)) authorIds.push(st.userId);
          }
          const aIdx = authorIds.indexOf(activeStory.userId);
          if (aIdx >= 0 && aIdx < authorIds.length - 1) {
            const nextAuthorFirst = stories.find(s => s.userId === authorIds[aIdx + 1]);
            if (nextAuthorFirst) {
              setActiveStory(nextAuthorFirst);
              return 0;
            }
          }
          setActiveStory(null);
          return 100;
        }
        return next;
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [activeStory, storyPaused, storyViewersOpen, stories]);

  async function openStoryViewers(storyId: string) {
    setStoryViewersOpen(true);
    setStoryPaused(true);
    try {
      const res = await apiGet<{
        ok: boolean;
        viewers: Array<{ id: string; username: string; displayName: string; avatarInitials: string; avatarUrl: string | null; verified: boolean; reaction: string | null; viewedAt: string }>;
      }>(`/api/stories/${storyId}/viewers`);
      setStoryViewers(res.viewers || []);
    } catch {
      setStoryViewers([]);
    }
  }

  async function openReactorsSheet(post: SocialPost) {
    setReactorsSheetPost(post);
    setReactorsFilter('all');
    setLoadingReactors(true);
    try {
      const res = await apiGet<{
        ok: boolean;
        reactors: Array<{ userId: string; username: string; displayName: string; avatarInitials: string; avatarUrl: string | null; verified: boolean; reaction: string }>;
      }>(`/api/posts/${post.id}/reactions`);
      setReactorsList(res.reactors || []);
    } catch {
      setReactorsList([]);
    } finally {
      setLoadingReactors(false);
    }
  }

  async function togglePostCommentLike(postId: string, commentId: string) {
    setCommentsByPost(prev => ({
      ...prev,
      [postId]: (prev[postId] || []).map(c =>
        c.id === commentId
          ? {
              ...c,
              likedByMe: !c.likedByMe,
              likesCount: Math.max(0, (c.likesCount || 0) + (c.likedByMe ? -1 : 1)),
            }
          : c
      ),
    }));
    try {
      const res = await apiPost<{ ok: boolean; liked: boolean; likesCount: number }>(`/api/post-comments/${commentId}/like`, {
        userId: user.id,
      });
      setCommentsByPost(prev => ({
        ...prev,
        [postId]: (prev[postId] || []).map(c =>
          c.id === commentId ? { ...c, likedByMe: res.liked, likesCount: res.likesCount } : c
        ),
      }));
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!lastWsEvent) return;
    if (lastWsEvent.event === 'social:new_post') {
      const p = lastWsEvent.payload as { userId?: string; deleted?: boolean };
      if (p?.deleted || p?.userId === user.id) {
        loadFeed();
      } else {
        setHasPendingNewPosts(true);
      }
      return;
    }
    if (lastWsEvent.event === 'story:new') {
      loadFeed();
      return;
    }
    if (lastWsEvent.event === 'content:reported') {
      const payload = lastWsEvent.payload as {
        targetType?: string;
        targetId?: string;
        reportsCount?: number;
        isSensitive?: boolean;
      };
      if (payload.targetType === 'post' && payload.targetId) {
        setPosts(prev =>
          prev.map(p =>
            p.id === payload.targetId
              ? { ...p, reportsCount: payload.reportsCount, isSensitive: payload.isSensitive }
              : p
          )
        );
      } else if (payload.targetType === 'post_comment' && payload.targetId) {
        setCommentsByPost(prev => {
          const next = { ...prev };
          for (const pid of Object.keys(next)) {
            next[pid] = next[pid].map(c =>
              c.id === payload.targetId
                ? { ...c, reportsCount: payload.reportsCount, isSensitive: payload.isSensitive }
                : c
            );
          }
          return next;
        });
      }
    }
  }, [lastWsEvent, loadFeed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightbox) {
          setLightbox(null);
          setLightboxZoomed(false);
          return;
        }
        if (detailPostId) {
          setDetailPostId(null);
          onClearFocusedPost?.();
          return;
        }
        setActiveStory(null);
        setStoryStudioOpen(false);
        setComposerExpanded(false);
        setMusicPickerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox, detailPostId, onClearFocusedPost]);

  // System Back button closes the top-most open layer (viewer / sheet / page) before leaving the section
  useBackLayer(Boolean(lightbox), 'soc_lightbox', () => {
    setLightbox(null);
    setLightboxZoomed(false);
  });
  useBackLayer(Boolean(detailPostId), 'soc_detail', () => {
    setDetailPostId(null);
    onClearFocusedPost?.();
  });
  useBackLayer(Boolean(activeStory), 'soc_story', () => setActiveStory(null));
  useBackLayer(Boolean(activeHashtag), 'soc_hashtag', () => onSelectHashtag?.(null));
  useBackLayer(Boolean(quotingPost), 'soc_quote', () => setQuotingPost(null));
  useBackLayer(composerExpanded, 'soc_composer', () => setComposerExpanded(false));
  useBackLayer(storyStudioOpen, 'soc_story_studio', () => setStoryStudioOpen(false));
  useBackLayer(Boolean(audioHubPost), 'soc_audio_hub', () => setAudioHubPost(null));
  useBackLayer(Boolean(reactorsSheetPost), 'soc_reactors', () => setReactorsSheetPost(null));
  useBackLayer(musicPickerOpen, 'soc_music_picker', () => setMusicPickerOpen(false));

  function stopPreviewMusic() {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
    }
    setPreviewingMusicUrl(null);
  }

  function togglePreviewTrack(url: string) {
    if (previewingMusicUrl === url) {
      stopPreviewMusic();
      return;
    }
    postMusicAudioRef.current?.pause();
    setPlayingPostMusicId(null);
    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
      previewAudioRef.current.loop = true;
    }
    previewAudioRef.current.src = url;
    previewAudioRef.current.play().catch(() => {});
    setPreviewingMusicUrl(url);
  }

  function togglePostMusic(postId: string, musicUrl: string) {
    stopPreviewMusic();
    if (playingPostMusicId === postId) {
      postMusicAudioRef.current?.pause();
      setPlayingPostMusicId(null);
      return;
    }
    if (!postMusicAudioRef.current) {
      postMusicAudioRef.current = new Audio();
      postMusicAudioRef.current.loop = true;
    }
    postMusicAudioRef.current.src = musicUrl;
    postMusicAudioRef.current.play().catch(() => {});
    setPlayingPostMusicId(postId);
  }

  function notifyUploadError(err: unknown) {
    const msg = err instanceof Error ? err.message : 'تعذر رفع الملف.';
    setUploadError(msg);
    setTimeout(() => setUploadError(cur => (cur === msg ? null : cur)), 3800);
  }

  async function handleStoryReact(storyId: string, reactionId: string) {
    setStoryBurstRx(reactionId);
    setTimeout(() => setStoryBurstRx(cur => (cur === reactionId ? null : cur)), 650);
    const pid = Date.now() + Math.floor(Math.random() * 10000);
    const burst = [
      { id: pid, reaction: reactionId, xPct: 22 + Math.random() * 56, drift: (Math.random() - 0.5) * 44 },
      ...(reactionId === 'love'
        ? [{ id: pid + 1, reaction: 'love', xPct: 28 + Math.random() * 44, drift: (Math.random() - 0.5) * 52 }]
        : []),
    ];
    setStoryParticles(prev => [...prev.slice(-14), ...burst]);
    setTimeout(() => {
      setStoryParticles(prev => prev.filter(p => !burst.some(b => b.id === p.id)));
    }, 1250);
    try {
      const res = await apiPost<{ ok: boolean; reactions: Record<string, number>; myReaction: string | null }>(
        `/api/stories/${storyId}/react`,
        { userId: user.id, reaction: reactionId, multiTap: true }
      );
      setStories(prev =>
        prev.map(s => (s.id === storyId ? { ...s, reactions: res.reactions, myReaction: res.myReaction } : s))
      );
      setActiveStory(prev =>
        prev && prev.id === storyId ? { ...prev, reactions: res.reactions, myReaction: res.myReaction } : prev
      );
    } catch {
      // ignore
    }
  }

  async function handleStoryReplySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStory || !storyReplyText.trim() || sendingStoryReply) return;
    setSendingStoryReply(true);
    try {
      await apiPost(`/api/stories/${activeStory.id}/reply`, {
        userId: user.id,
        text: storyReplyText.trim(),
      });
      setStoryReplyText('');
      setStoryFeedback('تم إرسال ردك في المحادثة');
      setTimeout(() => setStoryFeedback(null), 2600);
    } catch (err) {
      setStoryFeedback(err instanceof Error ? err.message : 'تعذر إرسال الرد');
      setTimeout(() => setStoryFeedback(null), 2600);
    } finally {
      setSendingStoryReply(false);
    }
  }

  async function handleCustomAudioSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploadingCustomAudio(true);
    try {
      const up = await apiUploadFile(f, 'music');
      const saved = await apiPost<{ ok: boolean; track: LicensedMusicTrack }>('/api/music/user-tracks', {
        userId: user.id,
        url: up.url,
        title: customAudioTitle.trim() || undefined,
        kind: 'upload',
        durationSec: 30,
      });
      setCustomAudioTitle('');
      // Instant local state update (ZERO redundant library roundtrip delay!)
      setMusicLibrary(prev => [saved.track, ...prev.filter(tr => tr.id !== saved.track.id)]);
      setSelectedMusic({ url: saved.track.url, title: saved.track.title });
      setMusicMoodFilter('mine');
      stopPreviewMusic();
    } catch (err) {
      notifyUploadError(err);
    } finally {
      setUploadingCustomAudio(false);
      e.target.value = '';
    }
  }

  function cleanupLibAudioAnalyser() {
    if (libRafRef.current) {
      cancelAnimationFrame(libRafRef.current);
      libRafRef.current = 0;
    }
    if (libAudioCtxRef.current) {
      libAudioCtxRef.current.close().catch(() => {});
      libAudioCtxRef.current = null;
    }
  }

  function cancelLibVoiceRec() {
    if (libTimerRef.current) {
      window.clearInterval(libTimerRef.current);
      libTimerRef.current = null;
    }
    cleanupLibAudioAnalyser();
    try {
      if (libRecRef.current && libRecRef.current.state !== 'inactive') {
        libRecRef.current.onstop = null;
        libRecRef.current.stop();
      }
    } catch {
      // ignore
    }
    libStreamRef.current?.getTracks().forEach(tr => tr.stop());
    libStreamRef.current = null;
    libRecRef.current = null;
    libChunksRef.current = [];
    libSecRef.current = 0;
    setLibRecording(false);
    setLibRecordSec(0);
    setLibRecBars(Array(18).fill(18));
  }

  function stopLibVoiceRec() {
    if (libTimerRef.current) {
      window.clearInterval(libTimerRef.current);
      libTimerRef.current = null;
    }
    cleanupLibAudioAnalyser();
    try {
      if (libRecRef.current && libRecRef.current.state !== 'inactive') {
        try { libRecRef.current.requestData(); } catch { /* ignore */ }
        libRecRef.current.stop();
      }
    } catch {
      setLibRecording(false);
    }
  }

  async function startLibVoiceRec() {
    if (libRecording || uploadingCustomAudio) return;
    stopPreviewMusic();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      libStreamRef.current = stream;
      libChunksRef.current = [];
      libSecRef.current = 0;
      setLibRecordSec(0);
      setLibRecBars(Array(18).fill(18));
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';
      const mr = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      libRecRef.current = mr;
      mr.ondataavailable = ev => {
        if (ev.data.size > 0) libChunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        const finalSec = Math.max(1, Math.min(60, Math.round(libSecRef.current) || 1));
        cleanupLibAudioAnalyser();
        stream.getTracks().forEach(tr => tr.stop());
        libStreamRef.current = null;
        setLibRecording(false);
        const blob = new Blob(libChunksRef.current, { type: mr.mimeType || 'audio/webm' });
        libChunksRef.current = [];
        if (blob.size < 250) return;
        setUploadingCustomAudio(true);
        try {
          const ext = (mr.mimeType || '').includes('mp4') ? 'm4a' : (mr.mimeType || '').includes('ogg') ? 'ogg' : 'webm';
          const file = new File([blob], `lm_voice_${Date.now()}.${ext}`, { type: blob.type || 'audio/webm' });
          const up = await apiUploadFile(file, 'voice');
          const saved = await apiPost<{ ok: boolean; track: LicensedMusicTrack }>('/api/music/user-tracks', {
            userId: user.id,
            url: up.url,
            title: customAudioTitle.trim() || undefined,
            kind: 'voice',
            durationSec: finalSec,
          });
          setCustomAudioTitle('');
          setMusicLibrary(prev => [saved.track, ...prev.filter(tr => tr.id !== saved.track.id)]);
          setSelectedMusic({ url: saved.track.url, title: saved.track.title });
          setMusicMoodFilter('mine');
        } catch (err) {
          notifyUploadError(err);
        } finally {
          setUploadingCustomAudio(false);
          setLibRecordSec(0);
        }
      };
      mr.start(100);
      setLibRecording(true);
      const startedAt = Date.now();
      libTimerRef.current = window.setInterval(() => {
        const sec = (Date.now() - startedAt) / 1000;
        libSecRef.current = sec;
        setLibRecordSec(Math.floor(sec));
        if (sec >= 60) {
          stopLibVoiceRec();
        }
      }, 200);

      // Live Web Audio RMS waveform meter so recording feels immediate and tactile!
      try {
        const ctx = new AudioContext();
        libAudioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        let lastTick = 0;
        const pump = (now: number) => {
          if (!libAudioCtxRef.current) return;
          if (now - lastTick >= 70) {
            lastTick = now;
            analyser.getByteTimeDomainData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i++) {
              const v = (data[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / data.length);
            const h = Math.max(16, Math.min(100, Math.round(16 + Math.pow(Math.max(0, rms - 0.008) * 4.5, 0.72) * 84)));
            setLibRecBars(prev => [...prev.slice(1), h]);
          }
          libRafRef.current = requestAnimationFrame(pump);
        };
        libRafRef.current = requestAnimationFrame(pump);
      } catch {
        // ignore visualizer failure
      }
    } catch {
      notifyUploadError(new Error(lang === 'en' ? 'Microphone access denied.' : 'يرجى السماح بالوصول للميكروفون للتسجيل الصوتي.'));
    }
  }

  async function deleteUserAudioTrack(trackId: string) {
    try {
      await api(`/api/music/user-tracks/${trackId}?userId=${encodeURIComponent(user.id)}`, { method: 'DELETE' });
      const removed = musicLibrary.find(tr => tr.id === trackId);
      if (removed && selectedMusic?.url === removed.url) setSelectedMusic(null);
      if (removed && previewingMusicUrl === removed.url) stopPreviewMusic();
      setMusicLibrary(prev => prev.filter(tr => tr.id !== trackId));
    } catch {
      // ignore
    }
  }

  async function handleStoryFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploadingStory(true);
    try {
      const up = await apiUploadFile(f, 'story');
      setStoryMediaUrl(up.url);
    } catch (err) {
      notifyUploadError(err);
    } finally {
      setUploadingStory(false);
      e.target.value = '';
    }
  }

  async function publishStory(e: React.FormEvent) {
    e.preventDefault();
    if (!storyMediaUrl || publishingStory) return;
    setPublishingStory(true);
    try {
      await apiPost('/api/stories', {
        userId: user.id,
        mediaUrl: storyMediaUrl,
        caption: storyCaption.trim(),
      });
      setStoryStudioOpen(false);
      setStoryMediaUrl(null);
      setStoryCaption('');
      loadFeed();
    } finally {
      setPublishingStory(false);
    }
  }

  async function deleteStory(storyId: string) {
    await api(`/api/stories/${storyId}?userId=${user.id}`, { method: 'DELETE' });
    setActiveStory(null);
    loadFeed();
  }

  async function toggleSavePost(postId: string) {
    setPosts(prev => prev.map(p => (p.id === postId ? { ...p, savedByMe: !p.savedByMe } : p)));
    try {
      const res = await apiPost<{ ok: boolean; saved: boolean }>(`/api/posts/${postId}/save`, { userId: user.id });
      setPosts(prev => prev.map(p => (p.id === postId ? { ...p, savedByMe: res.saved } : p)));
    } catch {
      loadFeed();
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const remainingSlots = Math.max(0, 4 - uploadedMediaUrls.length);
    const slice = files.slice(0, remainingSlots);
    const urls: string[] = [];
    for (const f of slice) {
      try {
        const up = await apiUploadFile(f, 'post_image');
        urls.push(up.url);
      } catch (err) {
        notifyUploadError(err);
      }
    }
    if (urls.length > 0) {
      setUploadedMediaUrls(prev => [...prev, ...urls].slice(0, 4));
      setComposerActive(true);
    }
    e.target.value = '';
  }

  function removeUploadedImg(idx: number) {
    setUploadedMediaUrls(prev => prev.filter((_, i) => i !== idx));
  }

  const countTags = (s: string) =>
    new Set((String(s || '').match(/#[\p{L}\p{N}_]+/gu) || []).map(t => t.toLowerCase())).size;

  async function submitPost(e: React.FormEvent) {
    e.preventDefault();
    const rawContent = draft.trim() || pollQuestion.trim() || '';
    if (!draft.trim() && uploadedMediaUrls.length === 0 && !selectedMusic) return;
    if (countTags(rawContent) > 5) {
      notifyUploadError('الحد الأقصى المسموح به هو 5 هاشتاجات فقط.');
      return;
    }
    setPublishing(true);
    try {
      const validPoll =
        showPollBuilder && pollQuestion.trim() && pollOpts.filter(o => o.trim()).length >= 2
          ? { question: pollQuestion.trim(), options: pollOpts.filter(o => o.trim()) }
          : null;

      const created = await apiPost<{ ok: boolean; id?: string }>('/api/posts', {
        userId: user.id,
        content: draft.trim() || pollQuestion.trim() || '',
        mediaUrls: uploadedMediaUrls,
        poll: validPoll,
        musicUrl: selectedMusic?.url || null,
        musicTitle: selectedMusic?.title || null,
      });
      if (created?.id) {
        setSessionNewPostIds(prev => [created.id!, ...prev.filter(x => x !== created.id)]);
      }
      setDraft('');
      setUploadedMediaUrls([]);
      setSelectedMusic(null);
      setMusicPickerOpen(false);
      stopPreviewMusic();
      setShowPollBuilder(false);
      setPollQuestion('');
      setPollOpts(['', '']);
      setComposerExpanded(false);
      setComposerActive(false);
      await loadFeed();
    } finally {
      setPublishing(false);
    }
  }

  async function handlePostReact(postId: string, reactionId: string, forceSet = false) {
    // Optimistic instant update so Facebook-style floating reactions feel instantaneous!
    setPosts(prev =>
      prev.map(p => {
        if (p.id !== postId) return p;
        const curRx = { ...(p.reactions || {}) };
        const prevMine = p.myReaction || null;
        let nextMine: string | null = reactionId;
        let delta = 0;

        if (prevMine === reactionId && !forceSet) {
          if (curRx[reactionId]) curRx[reactionId] = Math.max(0, curRx[reactionId] - 1);
          nextMine = null;
          delta = -1;
        } else {
          if (prevMine && curRx[prevMine]) curRx[prevMine] = Math.max(0, curRx[prevMine] - 1);
          else delta = 1;
          curRx[reactionId] = (curRx[reactionId] || 0) + 1;
        }
        return {
          ...p,
          reactions: curRx,
          myReaction: nextMine,
          score: Math.max(0, p.score + delta),
          likesCount: Math.max(0, p.likesCount + delta),
        };
      })
    );

    try {
      const res = await apiPost<{
        ok: boolean;
        reactions: Record<string, number>;
        myReaction: string | null;
        score: number;
        likesCount: number;
      }>(`/api/posts/${postId}/react`, {
        userId: user.id,
        reaction: reactionId,
        forceSet,
      });
      setPosts(prev =>
        prev.map(p =>
          p.id === postId
            ? {
                ...p,
                reactions: res.reactions,
                myReaction: res.myReaction,
                score: res.score,
                likesCount: res.likesCount,
              }
            : p
        )
      );
    } catch {
      // ignore
    }
  }

  function handleMediaTap(post: SocialPost, mediaIndex: number) {
    const now = Date.now();
    const prev = lastTapMsRef.current[post.id] || 0;
    lastTapMsRef.current[post.id] = now;

    if (now - prev < 260) {
      window.clearTimeout(tapTimersRef.current[post.id]);
      lastTapMsRef.current[post.id] = 0;
      handlePostReact(post.id, 'love', true);
      setDoubleTapPostId(post.id);
      setTimeout(() => setDoubleTapPostId(cur => (cur === post.id ? null : cur)), 650);
      return;
    }

    window.clearTimeout(tapTimersRef.current[post.id]);
    tapTimersRef.current[post.id] = window.setTimeout(() => {
      setLightboxZoomed(false);
      setLightbox({
        urls: post.mediaUrls,
        index: mediaIndex,
        caption: post.content,
        author: post.displayName,
      });
    }, 260);
  }

  async function handlePollVote(postId: string, optionId: string) {
    const res = await apiPost<{ ok: boolean; poll: PostPoll }>(`/api/posts/${postId}/poll-vote`, {
      userId: user.id,
      optionId,
    });
    setPosts(prev => prev.map(p => (p.id === postId ? { ...p, poll: res.poll } : p)));
  }

  async function handleRepost(postId: string) {
    // Optimistic X-style single-action toggle (strictly 1 repost per user)
    setPosts(prev =>
      prev.map(p => {
        if (p.id !== postId) return p;
        const nextReposted = !p.repostedByMe;
        return {
          ...p,
          repostedByMe: nextReposted,
          sharesCount: Math.max(0, p.sharesCount + (nextReposted ? 1 : -1)),
          repostedBy: nextReposted
            ? { userId: user.id, displayName: user.displayName, username: user.username }
            : p.repostedBy?.userId === user.id
              ? null
              : p.repostedBy,
        };
      })
    );
    try {
      const res = await apiPost<{ ok: boolean; reposted: boolean; sharesCount: number }>(
        `/api/posts/${postId}/repost`,
        { userId: user.id }
      );
      setPosts(prev =>
        prev.map(p =>
          p.id === postId
            ? {
                ...p,
                repostedByMe: res.reposted,
                sharesCount: res.sharesCount,
                repostedBy: res.reposted
                  ? { userId: user.id, displayName: user.displayName, username: user.username }
                  : p.repostedBy?.userId === user.id
                    ? null
                    : p.repostedBy,
              }
            : p
        )
      );
    } catch {
      loadFeed();
    }
  }

  async function submitQuotePost(e: React.FormEvent) {
    e.preventDefault();
    if (!quotingPost || publishingQuote) return;
    setPublishingQuote(true);
    try {
      const trimmed = quoteDraft.trim();
      if (!trimmed) {
        // Direct Repost when user didn't add custom thoughts
        if (!quotingPost.repostedByMe) {
          await handleRepost(quotingPost.id);
        }
        setQuotingPost(null);
        setQuoteDraft('');
        return;
      }
      if (countTags(trimmed) > 5) {
        notifyUploadError('الحد الأقصى المسموح به هو 5 هاشتاجات فقط.');
        return;
      }
      const created = await apiPost<{ ok: boolean; id?: string }>('/api/posts', {
        userId: user.id,
        content: trimmed,
        quotedPostId: quotingPost.id,
      });
      if (created?.id) {
        setSessionNewPostIds(prev => [created.id!, ...prev.filter(x => x !== created.id)]);
      }
      setQuotingPost(null);
      setQuoteDraft('');
      await loadFeed();
    } finally {
      setPublishingQuote(false);
    }
  }

  async function translateCommentText(commentId: string, text: string, targetLang: string) {
    if (!text.trim()) return;
    setTranslateTargetComment(null);
    setTranslatingCommentId(commentId);
    try {
      const res = await apiPost<{ ok: boolean; translated: string }>('/api/translate', { text, targetLang });
      if (res.translated) {
        setCommentTranslations(prev => ({
          ...prev,
          [commentId]: { text: res.translated, lang: targetLang },
        }));
      }
    } catch {
      // ignore
    } finally {
      setTranslatingCommentId(cur => (cur === commentId ? null : cur));
    }
  }

  async function saveEditedPost(postId: string) {
    if (!editingPostText.trim()) return;
    if (countTags(editingPostText) > 5) {
      notifyUploadError('الحد الأقصى المسموح به هو 5 هاشتاجات فقط.');
      return;
    }
    await api(`/api/posts/${postId}`, {
      method: 'PATCH',
      body: JSON.stringify({ userId: user.id, content: editingPostText.trim() }),
    });
    setEditingPostId(null);
    setEditingPostText('');
    await loadFeed();
  }

  async function saveEditedComment(postId: string, commentId: string) {
    if (!editingCommentText.trim() || savingCommentEdit) return;
    if (countTags(editingCommentText) > 5) {
      notifyUploadError('الحد الأقصى المسموح به هو 5 هاشتاجات فقط.');
      return;
    }
    setSavingCommentEdit(true);
    try {
      const clean = editingCommentText.trim();
      await api(`/api/post-comments/${commentId}`, {
        method: 'PATCH',
        body: JSON.stringify({ userId: user.id, content: clean }),
      });
      setCommentsByPost(prev => ({
        ...prev,
        [postId]: (prev[postId] || []).map(c => (c.id === commentId ? { ...c, content: clean, isEdited: true } : c)),
      }));
      setEditingCommentId(null);
      setEditingCommentText('');
    } catch (err) {
      notifyUploadError(err);
    } finally {
      setSavingCommentEdit(false);
    }
  }

  async function deletePost(postId: string) {
    await api(`/api/posts/${postId}?userId=${user.id}`, { method: 'DELETE' });
    setPosts(prev => prev.filter(p => p.id !== postId));
    setSessionNewPostIds(prev => prev.filter(id => id !== postId));
    if (detailPostId === postId) {
      closePostDetail();
    }
  }

  async function deleteComment(postId: string, commentId: string) {
    await api(`/api/post-comments/${commentId}?userId=${user.id}`, { method: 'DELETE' });
    const res = await apiGet<{ ok: boolean; comments: PostCommentItem[] }>(`/api/posts/${postId}/comments`);
    setCommentsByPost(prev => ({ ...prev, [postId]: res.comments }));
    setPosts(prev => prev.map(p => (p.id === postId ? { ...p, commentsCount: res.comments.length } : p)));
  }

  const loadCommentsForPost = useCallback(async (postId: string) => {
    setLoadingCommentsByPost(prev => ({ ...prev, [postId]: true }));
    try {
      const res = await apiGet<{ ok: boolean; comments: PostCommentItem[] }>(
        `/api/posts/${postId}/comments?userId=${encodeURIComponent(user.id)}`
      );
      setCommentsByPost(prev => ({ ...prev, [postId]: res.comments }));
    } finally {
      setLoadingCommentsByPost(prev => ({ ...prev, [postId]: false }));
    }
  }, [user.id]);

  const openPostDetail = useCallback(
    (postId: string) => {
      setDetailPostId(postId);
      void loadCommentsForPost(postId);
    },
    [loadCommentsForPost]
  );

  const closePostDetail = useCallback(() => {
    setDetailPostId(null);
    setRecordingPostId(null);
    setExpandedReplyCounts({});
    setFocusCommentId(null);
    setEditingCommentId(null);
    onClearFocusedPost?.();
  }, [onClearFocusedPost]);

  // Automatically open Facebook-style Post Detail when navigated from Profile or /post/:id link!
  useEffect(() => {
    if (focusedPostId) {
      openPostDetail(focusedPostId);
    }
  }, [focusedPostId, openPostDetail]);

  // Smoothly scroll & highlight target comment when opened via Facebook-style random preview comment click!
  useEffect(() => {
    if (!detailPostId || !focusCommentId || loadingCommentsByPost[detailPostId]) return;
    const t = window.setTimeout(() => {
      const el = document.getElementById(`post-comment-${focusCommentId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 120);
    return () => window.clearTimeout(t);
  }, [detailPostId, focusCommentId, loadingCommentsByPost, commentsByPost]);

  async function toggleThread(postId: string) {
    openPostDetail(postId);
  }

  async function submitComment(postId: string, e: React.FormEvent) {
    e.preventDefault();
    const text = (replyDrafts[postId] || '').trim();
    if (!text || submittingCommentPost === postId) return;
    if (countTags(text) > 5) {
      notifyUploadError('الحد الأقصى المسموح به هو 5 هاشتاجات فقط.');
      return;
    }
    const parent = replyParentByPost[postId];
    const invokeAi =
      Boolean(replyAiModeByPost[postId]) ||
      Boolean(parent?.isAi) ||
      /^(\/ai|-ai|\/|@(lm\s*ai|ai))/i.test(text);
    const cleanedText = text.replace(/^(\/ai|-ai|\/)\s*/i, '').trim() || text;

    const existingList = commentsByPost[postId] || [];
    const parentRowObj = parent ? existingList.find(x => x.id === parent.id) : null;
    const rootParentId = parentRowObj?.parentId || parent?.id || null;
    const tempId = `tmp_pc_${Date.now()}`;
    const typingSlotId = invokeAi ? rootParentId || tempId : null;

    // 1. Immediately clear draft & show the user's comment optimistically (0ms feedback!)
    setReplyDraftForPost(postId, '');
    setReplyParentByPost(prev => ({ ...prev, [postId]: null }));
    setReplyAiModeByPost(prev => ({ ...prev, [postId]: false }));

    const tempComment: PostCommentItem = {
      id: tempId,
      postId,
      userId: user.id,
      parentId: rootParentId,
      displayName: user.displayName,
      username: user.username,
      avatarColor: user.avatarColor,
      avatarInitials: user.avatarInitials,
      avatarUrl: user.avatarUrl,
      verified: user.verified,
      aiSummoned: invokeAi,
      content: cleanedText,
      audioUrl: null,
      audioDurationSec: 0,
      transcript: null,
      createdAt: new Date().toISOString(),
    };
    setCommentsByPost(prev => ({ ...prev, [postId]: [...(prev[postId] || []), tempComment] }));
    if (rootParentId) {
      setExpandedReplyCounts(prev => ({ ...prev, [rootParentId]: Math.max(prev[rootParentId] ?? 0, 24) }));
    }

    setSubmittingCommentPost(postId);
    if (invokeAi) {
      setAiTypingPostId(postId);
      setAiTypingParentByPost(prev => ({ ...prev, [postId]: typingSlotId }));
    }

    try {
      const postRes = await apiPost<{ ok: boolean; id?: string; parentId?: string | null }>(`/api/posts/${postId}/comments`, {
        userId: user.id,
        content: cleanedText,
        parentId: parent?.id || null,
        invokeAi,
      });

      const res = await apiGet<{ ok: boolean; comments: PostCommentItem[] }>(`/api/posts/${postId}/comments`);
      setCommentsByPost(prev => ({ ...prev, [postId]: res.comments }));
      setPosts(prev => prev.map(p => (p.id === postId ? { ...p, commentsCount: res.comments.length } : p)));
      const autoExpandKey = postRes.parentId || rootParentId || postRes.id;
      if (autoExpandKey && invokeAi) {
        setExpandedReplyCounts(prev => ({ ...prev, [autoExpandKey]: Math.max(prev[autoExpandKey] ?? 0, 24) }));
      }
    } catch {
      const res = await apiGet<{ ok: boolean; comments: PostCommentItem[] }>(`/api/posts/${postId}/comments`).catch(() => null);
      if (res) setCommentsByPost(prev => ({ ...prev, [postId]: res.comments }));
    } finally {
      setSubmittingCommentPost(null);
      setAiTypingPostId(cur => (cur === postId ? null : cur));
      setAiTypingParentByPost(prev => ({ ...prev, [postId]: null }));
    }
  }

  async function submitVoiceComment(postId: string, file: File, durationSec: number, liveTranscript?: string | null) {
    setRecordingPostId(null);
    const parent = replyParentByPost[postId];
    const invokeAi = Boolean(replyAiModeByPost[postId]) || Boolean(parent?.isAi);

    const existingList = commentsByPost[postId] || [];
    const parentRowObj = parent ? existingList.find(x => x.id === parent.id) : null;
    const rootParentId = parentRowObj?.parentId || parent?.id || null;
    const tempId = `tmp_pc_${Date.now()}`;
    const localAudioUrl = URL.createObjectURL(file);
    const typingSlotId = invokeAi ? rootParentId || tempId : null;

    setReplyParentByPost(prev => ({ ...prev, [postId]: null }));
    setReplyAiModeByPost(prev => ({ ...prev, [postId]: false }));

    const tempComment: PostCommentItem = {
      id: tempId,
      postId,
      userId: user.id,
      parentId: rootParentId,
      displayName: user.displayName,
      username: user.username,
      avatarColor: user.avatarColor,
      avatarInitials: user.avatarInitials,
      avatarUrl: user.avatarUrl,
      verified: user.verified,
      aiSummoned: invokeAi,
      content: '',
      audioUrl: localAudioUrl,
      audioDurationSec: durationSec,
      transcript: liveTranscript || null,
      createdAt: new Date().toISOString(),
    };
    setCommentsByPost(prev => ({ ...prev, [postId]: [...(prev[postId] || []), tempComment] }));
    if (rootParentId) {
      setExpandedReplyCounts(prev => ({ ...prev, [rootParentId]: Math.max(prev[rootParentId] ?? 0, 24) }));
    }

    if (invokeAi) {
      setAiTypingPostId(postId);
      setAiTypingParentByPost(prev => ({ ...prev, [postId]: typingSlotId }));
    }

    try {
      const up = await apiUploadFile(file, 'voice');
      const postRes = await apiPost<{ ok: boolean; id?: string; parentId?: string | null }>(`/api/posts/${postId}/comments`, {
        userId: user.id,
        content: '',
        parentId: parent?.id || null,
        audioUrl: up.url,
        audioDurationSec: durationSec,
        transcript: liveTranscript || null,
        invokeAi,
      });
      const res = await apiGet<{ ok: boolean; comments: PostCommentItem[] }>(`/api/posts/${postId}/comments`);
      setCommentsByPost(prev => ({ ...prev, [postId]: res.comments }));
      setPosts(prev => prev.map(p => (p.id === postId ? { ...p, commentsCount: res.comments.length } : p)));
      const autoExpandKey = postRes.parentId || rootParentId || postRes.id;
      if (autoExpandKey && invokeAi) {
        setExpandedReplyCounts(prev => ({ ...prev, [autoExpandKey]: Math.max(prev[autoExpandKey] ?? 0, 24) }));
      }
    } catch (err) {
      setCommentsByPost(prev => ({
        ...prev,
        [postId]: (prev[postId] || []).filter(c => c.id !== tempId),
      }));
      notifyUploadError(err);
    } finally {
      try { URL.revokeObjectURL(localAudioUrl); } catch { /* ignore */ }
      setAiTypingPostId(cur => (cur === postId ? null : cur));
      setAiTypingParentByPost(prev => ({ ...prev, [postId]: null }));
    }
  }

  const showExpandIcon = composerActive || draft.length > 0 || uploadedMediaUrls.length > 0;
  const myStories = stories.filter(s => s.userId === user.id);
  const myLatestStory = myStories[0] || null;
  const followedStoryAuthors = Array.from(
    stories
      .filter(s => s.userId !== user.id)
      .reduce((map, st) => {
        if (!map.has(st.userId)) map.set(st.userId, st);
        return map;
      }, new Map<string, StoryItem>())
      .values()
  );

  return (
    <div
      onClick={() => {
        if (repostMenuPostId) setRepostMenuPostId(null);
        setExpandedReplyCounts({});
        // Clicking anywhere outside an open comments section collapses it while PRESERVING drafts!
        if (Object.values(openThreads).some(Boolean)) {
          setOpenThreads({});
          setRecordingPostId(null);
        }
      }}
      className="min-h-full w-full max-w-full overflow-x-hidden bg-[#121212] text-[#F2F2F5]"
    >
      {/* Seamless Borderless Feed Column (ZERO Side Walls/Borders on Laptop, ZERO Sideways Overflow on Mobile!) */}
      <div className="max-w-[620px] w-full mx-auto min-h-full px-1 sm:px-0 overflow-x-hidden">
        {/* Stories Strip: Clean Borderless Avatars (ZERO Rings / ZERO Red "قصتك" Card!) */}
        <div
          style={{ paddingTop: 'max(14px, calc(env(safe-area-inset-top) + 8px))' }}
          className="px-3.5 sm:px-4 pb-3 flex items-center gap-3.5 sm:gap-4 overflow-x-auto no-scrollbar"
        >
          {/* Your Story Tile (Clean Avatar + '+' to publish multiple stories anytime!) */}
          <div className="flex flex-col items-center gap-1.5 shrink-0 group">
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  if (myLatestStory) {
                    setActiveStory(myLatestStory);
                  } else {
                    setStoryMediaUrl(null);
                    setStoryCaption('');
                    setStoryStudioOpen(true);
                  }
                }}
                className="block rounded-full cursor-pointer transition-transform group-hover:scale-[1.03]"
              >
                <UserAvatar initials={user.avatarInitials} avatarUrl={user.avatarUrl} size={50} />
              </button>
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  setStoryMediaUrl(null);
                  setStoryCaption('');
                  setStoryStudioOpen(true);
                }}
                title="نشر قصة جديدة"
                className="absolute -bottom-0.5 -end-0.5 w-5 h-5 rounded-full bg-white text-black border-2 border-[#0A0A0C] flex items-center justify-center shadow-md hover:scale-110 transition-transform cursor-pointer"
              >
                <Plus className="w-3 h-3" strokeWidth={2.8} />
              </button>
            </div>
            <span className="text-[11px] font-medium max-w-[64px] truncate text-[#A1A1AA]">
              {myStories.length > 1
                ? `${lang === 'ar' ? 'القصص' : 'Stories'} (${myStories.length})`
                : lang === 'ar' ? 'نشر قصة' : 'Add Story'}
            </span>
          </div>

          {followedStoryAuthors.map(st => {
            const slideCount = stories.filter(s => s.userId === st.userId).length;
            return (
              <button
                key={st.userId}
                type="button"
                onClick={() => setActiveStory(st)}
                className="flex flex-col items-center gap-1.5 shrink-0 cursor-pointer group"
              >
                <div className="relative group-hover:scale-[1.04] transition-transform">
                  <UserAvatar initials={st.avatarInitials} avatarUrl={st.avatarUrl} size={50} />
                  {slideCount > 1 && (
                    <span className="absolute -bottom-0.5 -end-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#181920] text-white text-[9.5px] font-mono-num font-bold flex items-center justify-center">
                      {slideCount}
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-[#C4C4CC] group-hover:text-white max-w-[64px] truncate transition-colors">
                  {st.displayName.split(' ')[0]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Hidden Multi-Image, Story & Custom Audio File Inputs */}
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple onChange={handleFileSelect} className="hidden" />
        <input ref={storyFileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" onChange={handleStoryFile} className="hidden" />
        <input ref={customAudioRef} type="file" accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm" onChange={handleCustomAudioSelect} className="hidden" />

        {uploadError && (
          <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-2xl bg-[#EF4444]/14 border border-[#FB7185]/35 text-xs text-[#FDA4AF] flex items-center justify-between gap-2">
            <span>{uploadError}</span>
            <CloseOrbButton size="xs" onClick={() => setUploadError(null)} />
          </div>
        )}

        {/* Inline Post Composer — Stays naturally visible in viewport above keyboard (never drops to bottom!) */}
        <form
          onSubmit={submitPost}
          className="px-4 py-3 border-b border-white/[0.06] flex gap-3 relative transition-colors duration-200 hover:bg-white/[0.015]"
        >
          <button
            type="button"
            onClick={() => onOpenProfile?.(user.id)}
            className="shrink-0 h-fit cursor-pointer hover:opacity-85 transition-opacity"
          >
            <UserAvatar initials={user.avatarInitials} avatarUrl={user.avatarUrl} size={38} />
          </button>
          <div className="flex-1 min-w-0">
            {/* Top Row with Collapse/Expand Icon when Typing / Active */}
            <div className="flex items-start gap-2">
              <textarea
                rows={2}
                value={draft}
                onFocus={() => setComposerActive(true)}
                onChange={e => {
                  setDraft(e.target.value);
                  setComposerActive(true);
                }}
                placeholder={lang === 'ar' ? 'شارك لحظة أو فكرة...' : 'Share something...'}
                className="flex-1 bg-transparent resize-none text-[15px] text-[#F2F2F5] placeholder:text-[#63636C] outline-none leading-relaxed"
              />

              <div className="flex items-center gap-1 shrink-0">
                {composerActive && !composerExpanded && (
                  <button
                    type="button"
                    onClick={() => setComposerActive(false)}
                    title="إخفاء"
                    className="md:hidden w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                {showExpandIcon && (
                  <button
                    type="button"
                    onClick={() => setComposerExpanded(true)}
                    title="توسيع لصفحة كاملة"
                    className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-[#C4C4CC] hover:text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Live @mention Autocomplete Popover */}
            {mentionSuggestions.length > 0 && (
              <div className="mt-2 rounded-2xl bg-[#14141B]/98 backdrop-blur-2xl border border-white/[0.13] p-1.5 shadow-2xl space-y-0.5">
                {mentionSuggestions.map(u => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => insertMentionHandle(u.username)}
                    className="w-full px-2.5 py-1.5 rounded-xl hover:bg-white/[0.07] flex items-center gap-2.5 text-start cursor-pointer transition-colors"
                  >
                    <UserAvatar initials={u.avatarInitials} avatarUrl={u.avatarUrl} size={26} />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white truncate flex items-center gap-1">
                        <span>{u.displayName}</span>
                        {u.verified && <VerifiedIcon />}
                      </div>
                      <div className="text-[10.5px] text-[#FBBF24] font-mono-num">@{u.username}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {/* Selected Music Pill in Composer */}
            {selectedMusic && (
              <div className="mt-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#10B981]/12 border border-[#34D399]/35 text-xs text-[#6EE7B7]">
                <Music className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-[200px] font-medium">{selectedMusic.title}</span>
                <button
                  type="button"
                  onClick={() => togglePreviewTrack(selectedMusic.url)}
                  className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
                >
                  {previewingMusicUrl === selectedMusic.url ? (
                    <Pause className="w-2.5 h-2.5" />
                  ) : (
                    <Play className="w-2.5 h-2.5 fill-current" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopPreviewMusic();
                    setSelectedMusic(null);
                  }}
                  className="text-white/60 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Inline Preview of Up to 4 Selected Photos */}
            {uploadedMediaUrls.length > 0 && (
              <div
                className={`mt-2.5 grid gap-1.5 ${
                  uploadedMediaUrls.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                }`}
              >
                {uploadedMediaUrls.map((url, idx) => (
                  <div key={idx} className="relative rounded-2xl overflow-hidden border border-white/[0.09] bg-[#131318]">
                    <img
                      src={url}
                      alt=""
                      className={`w-full object-cover block ${uploadedMediaUrls.length === 1 ? 'max-h-[280px]' : 'h-[150px]'}`}
                    />
                    <button
                      type="button"
                      onClick={() => removeUploadedImg(idx)}
                      className="absolute top-2 end-2 w-6 h-6 rounded-full bg-black/80 border border-white/15 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {showPollBuilder && (
              <div className="mt-2.5 pt-2.5 border-t border-white/[0.07] space-y-2">
                <input
                  value={pollQuestion}
                  onChange={e => setPollQuestion(e.target.value)}
                  placeholder="سؤال الاستطلاع..."
                  className="w-full h-9 rounded-xl bg-[#131318] border border-white/[0.09] px-3 text-xs text-white placeholder:text-[#585860] outline-none"
                />
                {pollOpts.map((opt, idx) => (
                  <input
                    key={idx}
                    value={opt}
                    onChange={e => {
                      const next = [...pollOpts];
                      next[idx] = e.target.value;
                      setPollOpts(next);
                    }}
                    placeholder={`الخيار ${idx + 1}`}
                    className="w-full h-8 rounded-xl bg-[#131318] border border-white/[0.08] px-3 text-xs text-white placeholder:text-[#585860] outline-none"
                  />
                ))}
                {pollOpts.length < 4 && (
                  <button
                    type="button"
                    onClick={() => setPollOpts([...pollOpts, ''])}
                    className="text-[11px] text-[#8E8E93] hover:text-white cursor-pointer"
                  >
                    + خيار إضافي
                  </button>
                )}
              </div>
            )}

            <div className="mt-2 space-y-2 pt-2 border-t border-white/[0.06]">
              {/* Quiet Single-Line Horizontally Scrollable 5 Trending Hashtags */}
              {composerActive && (
                <div
                  className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
                  style={{ scrollbarWidth: 'none' }}
                >
                  {trendingHashtags.slice(0, 5).map(tag => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() =>
                        setDraft(prev => (prev.toLowerCase().includes(tag.toLowerCase()) ? prev : `${prev.trim()} ${tag}`.trim()))
                      }
                      className="px-2.5 py-0.5 rounded-full bg-white/[0.04] hover:bg-white/[0.09] text-[11px] font-medium text-[#8E929E] hover:text-[#25F4EE] shrink-0 cursor-pointer transition-colors"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  title="إضافة صور"
                  className="w-9 h-9 rounded-full hover:bg-white/[0.08] text-[#A6A7B2] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                >
                  <ImageIcon className="w-5 h-5" strokeWidth={1.85} />
                </button>
                <button
                  type="button"
                  onClick={() => setMusicPickerOpen(true)}
                  title="إضافة موسيقى"
                  className={`w-9 h-9 rounded-full hover:bg-white/[0.08] flex items-center justify-center cursor-pointer transition-colors ${
                    selectedMusic ? 'text-[#25F4EE]' : 'text-[#A6A7B2] hover:text-white'
                  }`}
                >
                  <Music className="w-5 h-5" strokeWidth={1.85} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowPollBuilder(v => !v)}
                  title="استطلاع"
                  className={`w-9 h-9 rounded-full hover:bg-white/[0.08] flex items-center justify-center cursor-pointer transition-colors ${
                    showPollBuilder ? 'text-[#FE2C55]' : 'text-[#A6A7B2] hover:text-white'
                  }`}
                >
                  <BarChart2 className="w-5 h-5" strokeWidth={1.85} />
                </button>
              </div>

              <div className="flex items-center gap-2.5">
                {Array.from(new Set(draft.match(/#[\p{L}\p{N}_]+/gu) || [])).length > 5 && (
                  <span className="text-[10.5px] font-medium text-[#FE2C55]">
                    الحد الأقصى 5 هاشتاجات
                  </span>
                )}
                <PublishActionButton
                  type="submit"
                  variant="luminous"
                  loading={publishing}
                  disabled={(!draft.trim() && uploadedMediaUrls.length === 0 && !selectedMusic) || countTags(draft) > 5}
                  label={lang === 'ar' ? 'نشر' : 'Post'}
                  loadingLabel="جارٍ النشر..."
                />
              </div>
              </div>
            </div>
          </div>
        </form>

        {/* Shared Post Deep-Link Banner (Appears when opened via /post/:id!) */}
        {focusedPostId && posts.some(p => p.id === focusedPostId) && (
          <div className="px-4 py-2.5 border-b border-white/[0.08] bg-white/[0.04] flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">منشور مشارَك</span>
            <button
              type="button"
              onClick={() => onClearFocusedPost?.()}
              className="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-[11px] text-[#E4E4E7] flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>عرض كل المنشورات</span>
            </button>
          </div>
        )}

        {/* Floating Top Feed Tabs: لك | المتابَعون | الأكثر تفاعلًا + New Posts Trigger (Zero Container) */}
        {!activeHashtag && (
          <div
            style={{ top: 'max(10px, env(safe-area-inset-top))' }}
            className="sticky z-20 px-3 py-1.5 flex items-center justify-center pointer-events-none"
          >
            <div className="pointer-events-auto inline-flex items-center gap-5 py-1 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
              {[
                { id: 'for_you' as const, ar: 'لك', en: 'For You' },
                { id: 'following' as const, ar: 'المتابَعون', en: 'Following' },
                { id: 'top' as const, ar: 'الأكثر تفاعلًا', en: 'Trending' },
              ].map(tab => {
                const active = feedMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFeedMode(tab.id)}
                    className={`py-0.5 text-[13px] font-bold relative cursor-pointer transition-colors ${
                      active ? 'text-white' : 'text-[#8E8E93] hover:text-white'
                    }`}
                  >
                    <span>{lang === 'ar' ? tab.ar : tab.en}</span>
                    {active && <span className="absolute -bottom-1 inset-x-0 h-[2px] rounded-full bg-[#FE2C55]" />}
                  </button>
                );
              })}
              {hasPendingNewPosts && (
                <button
                  type="button"
                  onClick={async () => {
                    setHasPendingNewPosts(false);
                    await loadFeed();
                  }}
                  className="px-2.5 py-0.5 rounded-full bg-[#25F4EE] text-black text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer hover:opacity-90 transition-opacity"
                >
                  <ArrowUp className="w-3 h-3" strokeWidth={2.6} />
                  <span>{lang === 'ar' ? 'جديد' : 'New'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Open Borderless Feed (ZERO Post Boxes — Session-newly-published posts hoisted #1 right in front of you!) */}
        {(!activeHashtag || hashtagFilter !== 'videos') && (
        <div className="divide-y divide-white/[0.08]">
          {(() => {
            let list = [...posts];
            if (!activeHashtag) {
              if (feedMode === 'following') {
                const fl = list.filter(p => p.userId === user.id || followingIdSet.has(p.userId));
                list = fl.length > 0 ? fl : list;
              } else if (feedMode === 'top') {
                list.sort((a, b) => b.score + b.commentsCount * 2 - (a.score + a.commentsCount * 2));
              }
            }
            if (sessionNewPostIds.length > 0) {
              const pinnedSet = new Set(sessionNewPostIds);
              const pinned = sessionNewPostIds
                .map(id => list.find(p => p.id === id))
                .filter((p): p is SocialPost => Boolean(p));
              list = [...pinned, ...list.filter(p => !pinnedSet.has(p.id))];
            }
            if (focusedPostId && list.some(p => p.id === focusedPostId)) {
              list = [...list.filter(p => p.id === focusedPostId), ...list.filter(p => p.id !== focusedPostId)];
            }
            return list;
          })().map(post => {
            const isThreadOpen = Boolean(openThreads[post.id]);
            const postComments = commentsByPost[post.id] || [];
            const rootComments = postComments.filter(c => !c.parentId);
            const getReplies = (parentId: string) => postComments.filter(c => c.parentId === parentId);
            const totalPollVotes = post.poll ? post.poll.options.reduce((acc, o) => acc + o.votes, 0) : 0;
            const aiMode = Boolean(replyAiModeByPost[post.id]);
            const commentText = replyDrafts[post.id] || '';
            const hasCommentText = commentText.trim().length > 0;
            const isPostMusicPlaying = playingPostMusicId === post.id;
            const isPostSensitiveHidden = Boolean(post.isSensitive) && !revealedPosts[post.id];

            return (
              <article key={post.id} className="px-3.5 sm:px-4 py-4 max-w-full overflow-x-clip">
                {/* X-Style Single-Action Repost Attribution Banner */}
                {post.repostedBy && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      onOpenProfile?.(post.repostedBy!.userId);
                    }}
                    className="mb-2 ps-12 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#8E8E93] hover:text-[#34D399] transition-colors cursor-pointer"
                  >
                    <Repeat2 className="w-3.5 h-3.5 text-[#34D399]" />
                    <span>
                      {post.repostedBy.userId === user.id
                        ? lang === 'en'
                          ? 'You reposted'
                          : 'أعدت النشر'
                        : lang === 'en'
                          ? `${post.repostedBy.displayName} reposted`
                          : `أعاد ${post.repostedBy.displayName} النشر`}
                    </span>
                  </button>
                )}

                <div className="flex gap-3">
                  <div className="flex flex-col items-center">
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onOpenProfile?.(post.userId);
                      }}
                      className="cursor-pointer rounded-full"
                    >
                      <UserAvatar initials={post.avatarInitials} avatarUrl={post.avatarUrl} size={40} />
                    </button>
                    {isThreadOpen && <div className="w-[1.5px] flex-1 bg-white/[0.12] mt-2" />}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            onOpenProfile?.(post.userId);
                          }}
                          className="text-[14px] font-semibold text-[#F2F2F5] hover:underline truncate cursor-pointer"
                        >
                          {post.displayName}
                        </button>
                        {post.verified && <VerifiedIcon />}
                        
                        <span className="text-[#585860]">·</span>
                        <span className="text-xs text-[#7A7A85]">{formatRelativeTime(post.createdAt, lang)}</span>
                        {post.isEdited && <span className="text-[10.5px] text-[#7A7A85]">(معدّل)</span>}
                      </div>

                      <div onClick={e => e.stopPropagation()} className="flex items-center gap-2 shrink-0">
                        {post.userId !== user.id && (
                          <button
                            type="button"
                            onClick={() => toggleFollowAuthor(post.userId)}
                            className={`px-1 py-0.5 text-[12px] font-bold cursor-pointer transition-colors ${
                              followingIdSet.has(post.userId)
                                ? 'text-[#8E8E93] hover:text-[#FDA4AF]'
                                : 'text-[#FE2C55] hover:text-[#FB7185]'
                            }`}
                          >
                            {followingIdSet.has(post.userId)
                              ? lang === 'en'
                                ? 'Unfollow'
                                : 'إلغاء المتابعة'
                              : lang === 'en'
                                ? 'Follow'
                                : 'متابعة'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (onShare) {
                              const rawTxt = (post.content || '').replace(/\s+/g, ' ').trim();
                              const headline = rawTxt
                                ? rawTxt.length > 64
                                  ? `${rawTxt.slice(0, 61)}...`
                                  : rawTxt
                                : post.musicTitle
                                  ? `مقطع صوتي: ${post.musicTitle}`
                                  : `منشور بقلم ${post.displayName}`;
                              const firstPhoto =
                                post.mediaUrls.find(u => !isVideoMediaUrl(u)) || null;
                              onShare({
                                kind: 'post',
                                targetId: post.id,
                                title: headline,
                                subtitle: post.displayName,
                                snippet: `${rawTxt || 'منشور مشارَك على منصة LM'}\n👍 ${post.score} · 💬 ${post.commentsCount}`,
                                imageUrl: firstPhoto,
                                avatarUrl: post.avatarUrl,
                                avatarInitials: post.avatarInitials,
                                path: `/post/${post.id}`,
                                onShared: (nextCount) => {
                                  setPosts(prev =>
                                    prev.map(p => (p.id === post.id ? { ...p, sharesCount: nextCount } : p))
                                  );
                                },
                              });
                            } else {
                              navigator.clipboard?.writeText(`${window.location.origin}/post/${post.id}`);
                              apiPost<{ ok: boolean; sharesCount: number }>('/api/shares/track', {
                                targetType: 'post',
                                targetId: post.id,
                                userId: user.id,
                                channel: 'copy',
                              })
                                .then(r => {
                                  if (r.ok) {
                                    setPosts(prev =>
                                      prev.map(p => (p.id === post.id ? { ...p, sharesCount: r.sharesCount } : p))
                                    );
                                  }
                                })
                                .catch(() => {});
                            }
                          }}
                          title={lang === 'en' ? 'Share post' : 'مشاركة المنشور'}
                          className="w-9 h-9 rounded-full text-[#A6A7B2] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Share2 className="w-[19px] h-[19px]" strokeWidth={1.9} />
                        </button>

                        {post.userId === user.id && (
                          <ActionMenuOrb
                            editLabel={lang === 'en' ? 'Edit post' : 'تعديل المنشور'}
                            removeLabel={lang === 'en' ? 'Delete post' : 'حذف المنشور'}
                            onEdit={() => {
                              setEditingPostId(post.id);
                              setEditingPostText(post.content);
                            }}
                            onRemove={() => deletePost(post.id)}
                          />
                        )}
                      </div>
                    </div>

                    {editingPostId === post.id ? (
                      <div onClick={e => e.stopPropagation()} className="mt-2 space-y-2">
                        <textarea
                          rows={3}
                          value={editingPostText}
                          onChange={e => setEditingPostText(e.target.value)}
                          className="w-full rounded-2xl bg-[#131318] border border-white/[0.15] p-3 text-sm text-white outline-none resize-none"
                        />
                        {countTags(editingPostText) > 5 && (
                          <div className="text-[11px] font-semibold text-[#FE2C55]">
                            الحد الأقصى المسموح به هو 5 هاشتاجات فقط.
                          </div>
                        )}
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingPostId(null)}
                            className="px-3 py-1.5 rounded-full bg-white/[0.07] text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
                          >
                            إلغاء
                          </button>
                          <button
                            type="button"
                            disabled={!editingPostText.trim() || countTags(editingPostText) > 5}
                            onClick={() => saveEditedPost(post.id)}
                            className="px-3.5 py-1.5 rounded-full bg-white text-black text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>حفظ</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      post.content && (
                        post.mediaUrls.length === 0 && isPostSensitiveHidden ? (
                          <div className="relative mt-2 min-h-[124px] rounded-2xl overflow-hidden border border-white/[0.08] bg-[#121216] p-3">
                            <div className="text-[15px] text-[#F2F2F5] leading-[1.6] whitespace-pre-wrap select-none blur-md">
                              {post.content}
                            </div>
                            <SensitiveMediaShield
                              compact
                              revealed={false}
                              onReveal={() => setRevealedPosts(prev => ({ ...prev, [post.id]: true }))}
                            />
                          </div>
                        ) : (
                          <div
                            onDoubleClick={() => handlePostReact(post.id, 'love', true)}
                            className="mt-1.5 text-[15px] text-[#F2F2F5] leading-[1.6] whitespace-pre-wrap select-text"
                          >
                            <RichMessageText
                              text={post.content}
                              maxChars={260}
                              lang={lang}
                              onMentionClick={onOpenProfileByUsername}
                              onHashtagClick={tag => onSelectHashtag?.(tag)}
                            />
                          </div>
                        )
                      )
                    )}

                    {/* Frameless Floating Community Voice Note (ZERO outer container box — pre-transcribed for instant CC!) */}
                    {post.musicUrl && post.mediaUrls.length === 0 && (
                      <div
                        onClick={e => e.stopPropagation()}
                        className="mt-2.5 max-w-[340px]"
                      >
                        <SmartVoicePill
                          url={post.musicUrl}
                          transcript={post.musicTranscript}
                          title={post.musicTitle || (lang === 'en' ? 'Audio Post · LM' : 'مقطع صوتي · LM')}
                        />
                      </div>
                    )}

                    {/* Media: Telegram-Grade Seamless Collage Grid | Single-Tap opens Lightbox | Double-Tap triggers Upvote */}
                    {post.mediaUrls.length > 0 && (
                      <div className="relative mt-2.5 rounded-[16px] overflow-hidden border border-white/[0.08] bg-[#121212]">
                        <MediaCollageGrid
                          urls={post.mediaUrls}
                          onSelect={idx => handleMediaTap(post, idx)}
                        />

                        {/* Telegram-Style Animated Particle Sensitive Blur (Auto-Triggered at 3 Reports) */}
                        {isPostSensitiveHidden && (
                          <SensitiveMediaShield
                            revealed={false}
                            onReveal={() => setRevealedPosts(prev => ({ ...prev, [post.id]: true }))}
                          />
                        )}

                        {/* Facebook-Style Floating Photo Music Bar + Speaker Toggle */}
                        {post.musicUrl && !isPostSensitiveHidden && (
                          <div
                            onClick={e => e.stopPropagation()}
                            className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex items-center justify-between gap-2"
                          >
                            <div className="pointer-events-auto flex items-center gap-1.5 max-w-[82%]">
                              <div className="flex items-center gap-1.5 py-0.5 drop-shadow-[0_1px_5px_rgba(0,0,0,0.95)] min-w-0">
                                <Music
                                  className={`w-3.5 h-3.5 shrink-0 transition-colors ${
                                    isPostMusicPlaying ? 'text-[#34D399]' : 'text-white/80'
                                  }`}
                                />
                                {isPostMusicPlaying && (
                                  <span className="inline-flex items-end gap-[2px] h-3 shrink-0">
                                    <span className="w-[2px] h-2 bg-[#34D399] rounded-full animate-pulse" />
                                    <span className="w-[2px] h-3 bg-[#34D399] rounded-full animate-pulse [animation-delay:150ms]" />
                                    <span className="w-[2px] h-1.5 bg-[#34D399] rounded-full animate-pulse [animation-delay:300ms]" />
                                  </span>
                                )}
                                <span className="text-[11.5px] font-medium text-white truncate">
                                  {post.musicTitle || (lang === 'en' ? 'Attached Audio' : 'موسيقى مرفقة')}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  setAudioHubPost(post);
                                }}
                                title={lang === 'en' ? 'Use this audio' : 'استخدام الصوت'}
                                className="p-1 text-white/90 hover:text-[#25F4EE] drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)] shrink-0 flex items-center justify-center cursor-pointer transition-colors"
                              >
                                <Plus className="w-4 h-4" strokeWidth={2.5} />
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                togglePostMusic(post.id, post.musicUrl!);
                              }}
                              title={isPostMusicPlaying ? 'إيقاف الموسيقى' : 'تشغيل الموسيقى'}
                              className={`pointer-events-auto p-1.5 flex items-center justify-center cursor-pointer drop-shadow-[0_1px_5px_rgba(0,0,0,0.95)] transition-all ${
                                isPostMusicPlaying
                                  ? 'text-[#34D399] scale-110'
                                  : 'text-white/90 hover:text-white'
                              }`}
                            >
                              {isPostMusicPlaying ? (
                                <Volume2 className="w-4 h-4" strokeWidth={2.1} />
                              ) : (
                                <VolumeX className="w-4 h-4" strokeWidth={2.1} />
                              )}
                            </button>
                          </div>
                        )}

                        {doubleTapPostId === post.id && (
                          <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-20">
                            <div className="flex items-center justify-center animate-ping">
                              {resolveReaction('love').renderIcon(48)}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {post.poll && (
                      <div className="mt-3 space-y-2">
                        <div className="text-[13.5px] font-medium text-[#E4E4E7]">{post.poll.question}</div>
                        {post.poll.options.map(opt => {
                          const pct = totalPollVotes > 0 ? Math.round((opt.votes / totalPollVotes) * 100) : 0;
                          const chosen = post.poll?.votedOptionId === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => handlePollVote(post.id, opt.id)}
                              className={`relative w-full h-9 rounded-lg border overflow-hidden flex items-center justify-between px-3 text-xs cursor-pointer transition-colors ${
                                chosen ? 'border-white/35 text-white font-semibold' : 'border-white/[0.09] text-[#D4D4D8] hover:border-white/20'
                              }`}
                            >
                              <span
                                style={{ width: `${pct}%` }}
                                className={`absolute inset-y-0 start-0 transition-all duration-300 ${
                                  chosen ? 'bg-white/[0.16]' : 'bg-white/[0.06]'
                                }`}
                              />
                              <span className="relative z-10 truncate">{opt.text}</span>
                              <span className="relative z-10 font-mono-num text-[11px] text-[#A1A1AA]">{pct}%</span>
                            </button>
                          );
                        })}
                        <div className="text-[11px] text-[#7A7A85] font-mono-num">{formatCount(totalPollVotes)} صوت</div>
                      </div>
                    )}

                    {/* Embedded Recursive Multi-Level Quoted Post Card */}
                    {post.quotedPost && renderRecursiveQuotedCard(post.quotedPost, lang, 0, onOpenProfile)}

                    {/* Rich Link Preview Card inside Community Posts when external URL is shared */}
                    {(() => {
                      if (!post.content || post.mediaUrls.length > 0) return null;
                      const urlMatch = post.content.match(/\bhttps?:\/\/[^\s<>"{}|\\^`[\]]+/i);
                      if (!urlMatch) return null;
                      const rawUrl = urlMatch[0].replace(/[.,!?;:)\]]+$/, '');
                      let host = '';
                      let pathLabel = '';
                      try {
                        const u = new URL(rawUrl);
                        host = u.hostname.replace(/^www\./, '');
                        pathLabel = `${u.pathname}${u.search}`.replace(/\/$/, '') || host;
                      } catch {
                        return null;
                      }
                      return (
                        <a
                          href={rawUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={e => e.stopPropagation()}
                          dir="ltr"
                          className="mt-2.5 rounded-2xl bg-[#181A22] border border-white/[0.08] hover:border-[#38BDF8]/45 px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-[#38BDF8] truncate">{host}</div>
                            <div className="text-[11.5px] text-[#A6A7B2] truncate mt-0.5">{pathLabel}</div>
                          </div>
                          <span className="w-8 h-8 rounded-xl bg-[#38BDF8]/15 text-[#38BDF8] flex items-center justify-center shrink-0">
                            <ExternalLink className="w-4 h-4" />
                          </span>
                        </a>
                      );
                    })()}

                    {/* Action Row — Enlarged, Evenly Spaced, ZERO Overlap on Mobile or Laptop! */}
                    <div className="mt-3.5 flex items-center justify-between gap-3 text-[#A6A7B2] min-w-0">
                      <div className="flex items-center gap-5 sm:gap-6 min-w-0 flex-wrap">
                        <div className="inline-flex items-center gap-1">
                          <FacebookReactionButton
                            reactions={post.reactions}
                            myReaction={post.myReaction}
                            totalCount={post.score}
                            onReact={rxId => handlePostReact(post.id, rxId)}
                            lang={lang}
                          />
                          {post.score > 0 && (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                openReactorsSheet(post);
                              }}
                              title={lang === 'ar' ? 'عرض المتفاعلين' : 'View reactions'}
                              className="px-1 py-0.5 text-[11px] text-[#8E8E93] hover:text-white cursor-pointer transition-colors"
                            >
                              •••
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            toggleThread(post.id);
                          }}
                          className={`flex items-center gap-2 text-[13px] hover:text-white transition-colors cursor-pointer py-1 ${
                            isThreadOpen ? 'text-white' : ''
                          }`}
                        >
                          <MessageCircle className="w-5 h-5" strokeWidth={1.85} />
                          <span className="font-mono-num">{formatCount(post.commentsCount)}</span>
                        </button>

                        {/* Direct Full-Page Repost & Quote Composer Trigger (NO 2-item popup!) */}
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setQuotingPost(post);
                            setQuoteDraft('');
                          }}
                          title={lang === 'en' ? 'Repost' : 'إعادة النشر'}
                          className={`flex items-center gap-2 text-[13px] transition-colors cursor-pointer py-1 ${
                            post.repostedByMe ? 'text-[#25F4EE] font-semibold' : 'hover:text-white'
                          }`}
                        >
                          <Repeat2 className="w-5 h-5" strokeWidth={post.repostedByMe ? 2.2 : 1.85} />
                          <span className="font-mono-num">{formatCount(post.sharesCount)}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {post.musicUrl && (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              setAudioHubPost(post);
                            }}
                            title={lang === 'en' ? 'Use this sound' : 'استخدام هذا الصوت'}
                            className="p-1 text-[#A6A7B2] hover:text-[#25F4EE] flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <Plus className="w-5 h-5" strokeWidth={2.1} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleSavePost(post.id)}
                          title={post.savedByMe ? (lang === 'en' ? 'Unsave' : 'إزالة من المحفوظات') : lang === 'en' ? 'Save post' : 'حفظ المنشور'}
                          className={`p-1 flex items-center justify-center cursor-pointer transition-colors ${
                            post.savedByMe ? 'text-[#FACC15]' : 'hover:text-white'
                          }`}
                        >
                          <Bookmark className={`w-5 h-5 ${post.savedByMe ? 'fill-current' : ''}`} strokeWidth={1.85} />
                        </button>
                      </div>
                    </div>

                    {/* Facebook-Style 1-2 Random Preview Comments Directly Under Post (Tap jumps right to comment!) */}
                    {!isThreadOpen && post.previewComments && post.previewComments.length > 0 && (
                      <div
                        onClick={e => e.stopPropagation()}
                        className="mt-2.5 space-y-2 ps-2 border-s border-white/[0.12]"
                      >
                        {post.previewComments.slice(0, 2).map(pc => (
                          <button
                            key={pc.id}
                            type="button"
                            onClick={() => {
                              setFocusCommentId(pc.id);
                              openPostDetail(post.id);
                            }}
                            className="w-full flex items-start gap-2 text-start group/pc hover:opacity-90 cursor-pointer transition-opacity"
                          >
                            <UserAvatar initials={pc.avatarInitials} avatarUrl={pc.avatarUrl} size={22} />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5 text-[11.5px]">
                                <span className="font-semibold text-white group-hover/pc:underline truncate">
                                  {pc.displayName}
                                </span>
                                {pc.isAi && <AiSummonBadge label="AI" compact />}
                                <span className="text-[10px] text-[#7A7A85]">· {formatRelativeTime(pc.createdAt, lang)}</span>
                              </div>
                              <div className="text-[12.5px] text-[#D4D4D8] truncate">
                                {pc.audioUrl ? (pc.transcript || '🎤 رسالة صوتية') : pc.content}
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Threaded Comments with In-Composer Voice Button + Luxury AI Summon + Sensitive Shield + Report */}
                    {isThreadOpen && (
                      <div
                        onClick={e => e.stopPropagation()}
                        className="mt-3.5 pt-3 border-t border-white/[0.08] space-y-3.5"
                      >
                        {loadingCommentsByPost[post.id] ? (
                          <CommentListSkeleton rows={2} />
                        ) : rootComments.length === 0 ? (
                          <EmptyState2026
                            compact
                            icon={<MessageCircle className="w-4 h-4" />}
                            title={lang === 'en' ? 'No comments yet' : 'لا توجد تعليقات بعد'}
                            subtitle={lang === 'en' ? 'Start the conversation below.' : 'كن أول من يضيف تعليقًا على هذا المنشور.'}
                          />
                        ) : (
                        rootComments.map(c => {
                          const replies = getReplies(c.id);
                          return (
                            <div key={c.id} className="space-y-2.5">
                              <div className="flex gap-2.5">
                                {c.isAi ? (
                                  <UserAvatar initials={c.avatarInitials} avatarUrl={c.avatarUrl} size={28} />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onOpenProfile?.(c.userId)}
                                    className="shrink-0 h-fit cursor-pointer hover:opacity-85 transition-opacity"
                                  >
                                    <UserAvatar initials={c.avatarInitials} avatarUrl={c.avatarUrl} size={28} />
                                  </button>
                                )}
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 text-xs flex-wrap">
                                    {c.isAi ? (
                                      <span className="font-semibold text-[#F2F2F5]">{c.displayName}</span>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => onOpenProfile?.(c.userId)}
                                        className="font-semibold text-[#F2F2F5] hover:underline cursor-pointer"
                                      >
                                        {c.displayName}
                                      </button>
                                    )}
                                    {c.verified && <VerifiedIcon />}
                                    {c.isAi && <AiSummonBadge label="AI" compact />}
                                    {!c.isAi && c.aiSummoned && <AiSummonBadge label="AI" compact />}
                                    <span className="text-[#7A7A85]">· {formatRelativeTime(c.createdAt, lang)}{c.isEdited ? ' (معدّل)' : ''}</span>
                                  </div>

                                  <SensitiveCommentShield
                                    revealed={!c.isSensitive || Boolean(revealedComments[c.id])}
                                    onReveal={() => setRevealedComments(prev => ({ ...prev, [c.id]: true }))}
                                  >
                                    {c.audioUrl ? (
                                      <div className="mt-1.5 max-w-[300px]">
                                        <SmartVoicePill
                                          url={c.audioUrl}
                                          transcript={c.transcript}
                                          recordId={c.id}
                                          table="post_comments"
                                          accent={c.aiSummoned ? 'ai' : 'default'}
                                          compact
                                        />
                                      </div>
                                    ) : editingCommentId === c.id ? (
                                      <div className="mt-1.5 space-y-1.5">
                                        <textarea
                                          rows={2}
                                          value={editingCommentText}
                                          onChange={e => setEditingCommentText(e.target.value)}
                                          className="w-full rounded-xl bg-[#0A0A0D] border border-white/[0.15] p-2 text-xs text-white outline-none resize-none"
                                        />
                                        {countTags(editingCommentText) > 5 && (
                                          <div className="text-[10.5px] font-semibold text-[#FE2C55]">
                                            الحد الأقصى 5 هاشتاجات فقط.
                                          </div>
                                        )}
                                        <div className="flex items-center justify-end gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => setEditingCommentId(null)}
                                            className="px-2.5 py-1 rounded-full bg-white/[0.07] text-[10.5px] text-[#A1A1AA] hover:text-white cursor-pointer"
                                          >
                                            إلغاء
                                          </button>
                                          <button
                                            type="button"
                                            disabled={savingCommentEdit || !editingCommentText.trim() || countTags(editingCommentText) > 5}
                                            onClick={() => saveEditedComment(post.id, c.id)}
                                            className="px-3 py-1 rounded-full bg-white text-black text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                                          >
                                            <Check className="w-3 h-3" />
                                            <span>حفظ</span>
                                          </button>
                                        </div>
                                      </div>
                                    ) : c.userId === 'lm_ai' ? (
                                      <div className="text-[13.5px] text-[#E4E4E7] mt-0.5 leading-relaxed">
                                        <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_LINK_COMPONENTS}>
                                          {c.content}
                                        </ReactMarkdown>
                                      </div>
                                    ) : (
                                      <div className="text-[13.5px] text-[#E4E4E7] mt-0.5 leading-relaxed">
                                        <RichMessageText
                                          text={c.content}
                                          maxChars={220}
                                          lang={lang}
                                          onMentionClick={onOpenProfileByUsername}
                                          onHashtagClick={tag => onSelectHashtag?.(tag)}
                                        />
                                      </div>
                                    )}
                                  </SensitiveCommentShield>

                                  {/* Inline Translated Comment Block */}
                                  {commentTranslations[c.id] && (
                                    <div className="mt-1.5 ps-2.5 border-s-2 border-[#34D399]/60 py-0.5 text-[12.5px] text-[#D4D4D8] leading-relaxed flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <span className="text-[10px] font-semibold text-[#34D399] block mb-0.5">
                                          {COMMENT_TRANSLATE_LANGS.find(l => l.code === commentTranslations[c.id].lang)?.label || commentTranslations[c.id].lang}
                                        </span>
                                        <span>{commentTranslations[c.id].text}</span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setCommentTranslations(prev => {
                                            const copy = { ...prev };
                                            delete copy[c.id];
                                            return copy;
                                          })
                                        }
                                        className="text-[#7A7A85] hover:text-white cursor-pointer shrink-0"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </div>
                                  )}

                                  <div className="mt-1 flex items-center gap-3 flex-wrap">
                                    <button
                                      type="button"
                                      onClick={() => togglePostCommentLike(post.id, c.id)}
                                      className={`inline-flex items-center gap-1.5 text-[12.5px] font-medium cursor-pointer py-0.5 transition-colors ${
                                        c.likedByMe ? 'text-[#FE2C55]' : 'text-[#A6A7B2] hover:text-white'
                                      }`}
                                    >
                                      <Heart className={`w-4 h-4 ${c.likedByMe ? 'fill-current' : ''}`} />
                                      {(c.likesCount || 0) > 0 && <span className="font-mono-num">{c.likesCount}</span>}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReplyParentByPost(prev => ({
                                          ...prev,
                                          [post.id]: {
                                            id: c.id,
                                            name: c.displayName,
                                            snippet: c.audioUrl ? (c.transcript || 'رسالة صوتية') : c.content.slice(0, 56),
                                            isAi: Boolean(c.isAi),
                                          },
                                        }));
                                        if (c.userId === 'lm_ai') setReplyAiModeByPost(prev => ({ ...prev, [post.id]: true }));
                                      }}
                                        className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#A6A7B2] hover:text-white cursor-pointer py-0.5"
                                      >
                                        <CornerDownLeft className="w-4 h-4" />
                                        <span>{c.userId === 'lm_ai' ? (lang === 'en' ? 'Reply to AI' : 'الرد على AI') : t(lang, 'reply')}</span>
                                      </button>

                                      {!c.audioUrl && c.content.trim() && (
                                        <button
                                          type="button"
                                          disabled={translatingCommentId === c.id}
                                          onClick={() => setTranslateTargetComment({ id: c.id, content: c.content })}
                                          className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#A6A7B2] hover:text-[#25F4EE] cursor-pointer disabled:opacity-50 py-0.5"
                                        >
                                          <Languages className="w-4 h-4" />
                                          <span>{translatingCommentId === c.id ? '...' : t(lang, 'translate')}</span>
                                        </button>
                                      )}

                                      {c.userId === user.id && !c.audioUrl && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingCommentId(c.id);
                                            setEditingCommentText(c.content);
                                          }}
                                          className="inline-flex items-center gap-1 text-[12px] font-medium text-[#A6A7B2] hover:text-[#FBBF24] cursor-pointer py-0.5"
                                        >
                                          <StylusEditIcon className="w-3.5 h-3.5" />
                                          <span>تعديل</span>
                                        </button>
                                      )}

                                      {c.userId === user.id && (
                                        <QuickRemovePill onRemove={() => deleteComment(post.id, c.id)} />
                                      )}

                                      {/* Report strictly LAST & hidden on own comments */}
                                      {!c.isAi && c.userId !== user.id && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setReportRequest({
                                              targetType: 'post_comment',
                                              targetId: c.id,
                                              label: lang === 'en' ? 'this comment' : 'هذا التعليق',
                                            })
                                          }
                                          className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#A6A7B2] hover:text-[#FB7185] cursor-pointer py-0.5"
                                        >
                                          <Flag className="w-3.5 h-3.5" />
                                          <span>{t(lang, 'report')}</span>
                                        </button>
                                      )}
                                  </div>
                                </div>
                              </div>

                              {(replies.length > 0 || (aiTypingPostId === post.id && aiTypingParentByPost[post.id] === c.id)) && (() => {
                                const defaultPreview = replies.length > 1 ? 1 : 0;
                                const shownCount = expandedReplyCounts[c.id] ?? defaultPreview;
                                const visibleReplies = replies.slice(0, shownCount);
                                const remainingReplies = replies.length - shownCount;
                                return (
                                <div onClick={e => e.stopPropagation()} className="ms-3.5 ps-3.5 border-s border-white/[0.12] space-y-2.5">
                                  {visibleReplies.map(rep => (
                                    <div key={rep.id} className="flex gap-2">
                                      {rep.isAi ? (
                                        <UserAvatar initials={rep.avatarInitials} avatarUrl={rep.avatarUrl} size={24} />
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => onOpenProfile?.(rep.userId)}
                                          className="shrink-0 h-fit cursor-pointer hover:opacity-85 transition-opacity"
                                        >
                                          <UserAvatar initials={rep.avatarInitials} avatarUrl={rep.avatarUrl} size={24} />
                                        </button>
                                      )}
                                      <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-1.5 text-[11.5px] flex-wrap">
                                          {rep.isAi ? (
                                            <span className="font-semibold text-[#F2F2F5] flex items-center gap-1">
                                              {rep.displayName}
                                            </span>
                                          ) : (
                                            <button
                                              type="button"
                                              onClick={() => onOpenProfile?.(rep.userId)}
                                              className="font-semibold text-[#F2F2F5] hover:underline flex items-center gap-1 cursor-pointer"
                                            >
                                              {rep.displayName}
                                            </button>
                                          )}
                                          {rep.isAi && <AiSummonBadge label="AI" compact />}
                                          {!rep.isAi && rep.aiSummoned && <AiSummonBadge label="AI" compact />}
                                          <span className="text-[#7A7A85]">· {formatRelativeTime(rep.createdAt, lang)}</span>
                                        </div>

                                        <SensitiveCommentShield
                                          revealed={!rep.isSensitive || Boolean(revealedComments[rep.id])}
                                          onReveal={() => setRevealedComments(prev => ({ ...prev, [rep.id]: true }))}
                                        >
                                          {rep.audioUrl ? (
                                            <div className="mt-1 max-w-[280px]">
                                              <SmartVoicePill
                                                url={rep.audioUrl}
                                                transcript={rep.transcript}
                                                recordId={rep.id}
                                                table="post_comments"
                                                accent={rep.aiSummoned ? 'ai' : 'default'}
                                                compact
                                              />
                                            </div>
                                          ) : rep.userId === 'lm_ai' ? (
                                            <div className="text-[13px] text-[#D4D4D8] mt-0.5 leading-relaxed">
                                              <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_LINK_COMPONENTS}>
                                                {rep.content}
                                              </ReactMarkdown>
                                            </div>
                                          ) : (
                                            <div className="text-[13px] text-[#D4D4D8] mt-0.5 leading-relaxed">
                                              <RichMessageText
                                                text={rep.content}
                                                maxChars={200}
                                                lang={lang}
                                                onMentionClick={onOpenProfileByUsername}
                                                onHashtagClick={tag => onSelectHashtag?.(tag)}
                                              />
                                            </div>
                                          )}
                                        </SensitiveCommentShield>

                                        {commentTranslations[rep.id] && (
                                          <div className="mt-1 ps-2 border-s-2 border-[#34D399]/60 py-0.5 text-[12px] text-[#D4D4D8] leading-relaxed flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                              <span className="text-[9.5px] font-semibold text-[#34D399] block mb-0.5">
                                                {COMMENT_TRANSLATE_LANGS.find(l => l.code === commentTranslations[rep.id].lang)?.label || commentTranslations[rep.id].lang}
                                              </span>
                                              <span>{commentTranslations[rep.id].text}</span>
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setCommentTranslations(prev => {
                                                  const copy = { ...prev };
                                                  delete copy[rep.id];
                                                  return copy;
                                                })
                                              }
                                              className="text-[#7A7A85] hover:text-white cursor-pointer shrink-0"
                                            >
                                              <X className="w-3 h-3" />
                                            </button>
                                          </div>
                                        )}

                                          <div className="mt-1.5 flex items-center gap-4 flex-wrap">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setReplyParentByPost(prev => ({
                                                  ...prev,
                                                  [post.id]: {
                                                    id: rep.id,
                                                    name: rep.displayName,
                                                    snippet: rep.audioUrl ? (rep.transcript || 'رسالة صوتية') : rep.content.slice(0, 56),
                                                    isAi: Boolean(rep.isAi),
                                                  },
                                                }));
                                                if (rep.userId === 'lm_ai') setReplyAiModeByPost(prev => ({ ...prev, [post.id]: true }));
                                              }}
                                              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#A6A7B2] hover:text-white cursor-pointer py-0.5"
                                            >
                                              <CornerDownLeft className="w-3.5 h-3.5" />
                                              <span>{rep.userId === 'lm_ai' ? (lang === 'en' ? 'Reply to AI' : 'الرد على AI') : t(lang, 'reply')}</span>
                                            </button>

                                            {!rep.audioUrl && rep.content.trim() && (
                                              <button
                                                type="button"
                                                disabled={translatingCommentId === rep.id}
                                                onClick={() => setTranslateTargetComment({ id: rep.id, content: rep.content })}
                                                className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#A6A7B2] hover:text-[#25F4EE] cursor-pointer disabled:opacity-50 py-0.5"
                                              >
                                                <Languages className="w-3.5 h-3.5" />
                                                <span>{translatingCommentId === rep.id ? '...' : t(lang, 'translate')}</span>
                                              </button>
                                            )}

                                            {rep.userId === user.id && (
                                              <QuickRemovePill onRemove={() => deleteComment(post.id, rep.id)} />
                                            )}

                                            {!rep.isAi && rep.userId !== user.id && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setReportRequest({
                                                    targetType: 'post_comment',
                                                    targetId: rep.id,
                                                    label: lang === 'en' ? 'this reply' : 'هذا الرد',
                                                  })
                                                }
                                                className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#A6A7B2] hover:text-[#FB7185] cursor-pointer py-0.5"
                                              >
                                                <Flag className="w-3.5 h-3.5" />
                                                <span>{t(lang, 'report')}</span>
                                              </button>
                                            )}
                                          </div>
                                      </div>
                                    </div>
                                  ))}
                                  {aiTypingPostId === post.id && aiTypingParentByPost[post.id] === c.id && (
                                    <div className="flex items-center gap-2 py-1">
                                      <UserAvatar initials="AI" avatarUrl={null} size={22} />
                                      <div className="px-3 py-1 rounded-2xl bg-[#15151C] border border-white/[0.13] text-[11.5px] text-[#D4D4D8] flex items-center gap-2">
                                        <Sparkles className="w-3 h-3 text-white animate-pulse" />
                                        <span>LM AI يكتب الآن</span>
                                        <span className="inline-flex items-center gap-1">
                                          <span className="w-1 h-1 rounded-full bg-white/75 animate-bounce [animation-delay:0ms]" />
                                          <span className="w-1 h-1 rounded-full bg-white/75 animate-bounce [animation-delay:140ms]" />
                                          <span className="w-1 h-1 rounded-full bg-white/75 animate-bounce [animation-delay:280ms]" />
                                        </span>
                                      </div>
                                    </div>
                                  )}
                                  <div className="flex items-center gap-3 pt-0.5">
                                    {remainingReplies > 0 && (
                                      <button
                                        type="button"
                                        onClick={e => {
                                          e.stopPropagation();
                                          setExpandedReplyCounts(prev => ({
                                            ...prev,
                                            [c.id]: Math.min(replies.length, (prev[c.id] ?? defaultPreview) + 12),
                                          }));
                                        }}
                                        className="text-[11.5px] font-semibold text-[#9CA3AF] hover:text-white cursor-pointer"
                                      >
                                        {shownCount === 0
                                          ? `عرض الردود (${remainingReplies})`
                                          : `عرض المزيد من الردود (${remainingReplies})`}
                                      </button>
                                    )}
                                    {shownCount > defaultPreview && (
                                      <button
                                        type="button"
                                        onClick={e => {
                                          e.stopPropagation();
                                          setExpandedReplyCounts(prev => {
                                            const next = { ...prev };
                                            delete next[c.id];
                                            return next;
                                          });
                                        }}
                                        className="text-[11.5px] font-medium text-[#7A7A85] hover:text-white cursor-pointer"
                                      >
                                        إخفاء الردود
                                      </button>
                                    )}
                                  </div>
                                </div>
                                );
                              })()}
                            </div>
                          );
                        })
                        )}

                        {/* Live LM AI Typing Indicator inside Community Comments (top-level only) */}
                        {aiTypingPostId === post.id && !aiTypingParentByPost[post.id] && (
                          <div className="flex items-center gap-2.5 ps-3 py-1.5">
                            <UserAvatar initials="AI" avatarUrl={null} size={24} />
                            <div className="px-3 py-1.5 rounded-2xl bg-[#15151C] border border-white/[0.13] text-xs text-[#D4D4D8] flex items-center gap-2">
                              <Sparkles className="w-3 h-3 text-white animate-pulse" />
                              <span>LM AI يكتب الآن</span>
                              <span className="inline-flex items-center gap-1">
                                <span className="w-1 h-1 rounded-full bg-white/75 animate-bounce [animation-delay:0ms]" />
                                <span className="w-1 h-1 rounded-full bg-white/75 animate-bounce [animation-delay:140ms]" />
                                <span className="w-1 h-1 rounded-full bg-white/75 animate-bounce [animation-delay:280ms]" />
                              </span>
                            </div>
                          </div>
                        )}

                        {/* Unified Floating Comment Composer */}
                        <div onClick={e => e.stopPropagation()} className="pt-1 flex flex-col gap-2">
                          {/* Compact Side-Aligned Reply Banner */}
                          {replyParentByPost[post.id] && (
                            <div className="w-fit max-w-[290px] self-start rounded-2xl bg-[#15151C]/95 backdrop-blur-xl border border-white/[0.11] px-3 py-1.5 flex items-center gap-2.5 shadow-md">
                              <span className="w-[2.5px] self-stretch rounded-full shrink-0 bg-white/50" />
                              <div className="min-w-0">
                                <div className="text-[10.5px] font-semibold text-white truncate">
                                  الرد على {replyParentByPost[post.id]?.name}
                                </div>
                                {replyParentByPost[post.id]?.snippet && (
                                  <div className="text-[11px] text-[#9E9EA8] truncate max-w-[195px]">
                                    {replyParentByPost[post.id]?.snippet}
                                  </div>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => setReplyParentByPost(prev => ({ ...prev, [post.id]: null }))}
                                className="w-5 h-5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          )}

                          {recordingPostId === post.id ? (
                            <LiveVoiceRecorder
                              onCancel={() => setRecordingPostId(null)}
                              onSend={(file, sec, liveTxt) => submitVoiceComment(post.id, file, sec, liveTxt)}
                            />
                          ) : (
                            <ObsidianComposerPill
                              value={commentText}
                              onChange={v => setReplyDraftForPost(post.id, v)}
                              onSubmit={e => submitComment(post.id, e)}
                              placeholder={aiMode ? 'اسأل الذكاء الاصطناعي...' : 'أضف تعليقًا...'}
                              extraEnd={
                                <button
                                  type="button"
                                  onClick={() => setReplyAiModeByPost(prev => ({ ...prev, [post.id]: !prev[post.id] }))}
                                  title="استدعاء الذكاء الاصطناعي"
                                  className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                                    aiMode
                                      ? 'bg-white/[0.15] text-white border border-white/25'
                                      : 'text-[#7A7A85] hover:text-white'
                                  }`}
                                >
                                  <NavAiIcon active={aiMode} className="w-[17px] h-[17px]" />
                                </button>
                              }
                              customAction={
                                hasCommentText ? (
                                  <ChromeArrowButton
                                    type="submit"
                                    disabled={submittingCommentPost === post.id}
                                    size={36}
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setRecordingPostId(post.id)}
                                    title="رد صوتي"
                                    className="chrome-rim-btn w-[36px] h-[36px] shrink-0 cursor-pointer"
                                  >
                                    <span className="chrome-rim-btn-inner text-[#D4D4D8] hover:text-white transition-colors">
                                      <Mic className="w-[16px] h-[16px]" strokeWidth={1.9} />
                                    </span>
                                  </button>
                                )
                              }
                            />
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
        )}
      </div>

      {/* FACEBOOK-STYLE DEDICATED POST DETAIL PAGE (Post on TOP + Full Threaded Comments BELOW + Sticky Composer!) */}
      {detailPostId && (() => {
        const dPost = posts.find(p => p.id === detailPostId) || null;
        const dComments = commentsByPost[detailPostId] || [];
        const dRootComments = dComments.filter(c => !c.parentId);
        const getDReplies = (parentId: string) => dComments.filter(c => c.parentId === parentId);
        const dAiMode = Boolean(replyAiModeByPost[detailPostId]);
        const dCommentText = replyDrafts[detailPostId] || '';
        const dHasCommentText = dCommentText.trim().length > 0;
        const dTotalPollVotes = dPost?.poll ? dPost.poll.options.reduce((acc, o) => acc + o.votes, 0) : 0;
        const dMusicPlaying = dPost ? playingPostMusicId === dPost.id : false;
        const dSensitiveHidden = Boolean(dPost?.isSensitive) && dPost ? !revealedPosts[dPost.id] : false;
        const BackArrow = lang === 'en' ? ArrowLeft : ArrowRight;

        return (
          <div
            onClick={e => e.stopPropagation()}
            className="fixed inset-0 z-[55] bg-[#121212] text-[#EEF2F7] flex flex-col overflow-hidden"
          >
            {/* Floating Corner Controls (ZERO Solid Top Bar!) */}
            <header
              style={{ top: 'max(12px, calc(env(safe-area-inset-top) + 6px))' }}
              className="pointer-events-none absolute inset-x-3 sm:inset-x-5 z-30 flex items-center justify-between gap-2 max-w-[680px] mx-auto"
            >
              <button
                type="button"
                onClick={closePostDetail}
                aria-label={t(lang, 'back')}
                className="pointer-events-auto h-10 ps-2 pe-3.5 rounded-full bg-[#181920]/82 backdrop-blur-xl border border-white/[0.1] text-white inline-flex items-center gap-2 cursor-pointer shadow-lg transition-colors"
              >
                <BackArrow className="w-4 h-4 shrink-0" />
                <span className="text-xs font-bold truncate max-w-[170px]">
                  {dPost ? (lang === 'en' ? `${dPost.displayName}` : `${dPost.displayName}`) : lang === 'en' ? 'Post' : 'المنشور'}
                </span>
              </button>

              <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-[#181920]/82 backdrop-blur-xl border border-white/[0.1] shadow-lg shrink-0">
                {dPost && onShare && (
                  <button
                    type="button"
                    onClick={() => {
                      const rawTxt = (dPost.content || '').replace(/\s+/g, ' ').trim();
                      const headline = rawTxt
                        ? rawTxt.length > 64
                          ? `${rawTxt.slice(0, 61)}...`
                          : rawTxt
                        : dPost.musicTitle
                          ? `مقطع صوتي: ${dPost.musicTitle}`
                          : `منشور بقلم ${dPost.displayName}`;
                      const firstPhoto =
                        dPost.mediaUrls.find(u => !isVideoMediaUrl(u)) || null;
                      onShare({
                        kind: 'post',
                        targetId: dPost.id,
                        title: headline,
                        subtitle: dPost.displayName,
                        snippet: `${rawTxt || 'منشور على منصة LM'}\n👍 ${dPost.score} · 💬 ${dPost.commentsCount}`,
                        imageUrl: firstPhoto,
                        avatarUrl: dPost.avatarUrl,
                        avatarInitials: dPost.avatarInitials,
                        path: `/post/${dPost.id}`,
                        onShared: nextCount => {
                          setPosts(prev => prev.map(p => (p.id === dPost.id ? { ...p, sharesCount: nextCount } : p)));
                        },
                      });
                    }}
                    title={lang === 'en' ? 'Share' : 'مشاركة'}
                    className="w-8 h-8 rounded-full text-[#D4D4D8] hover:text-white hover:bg-white/[0.08] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                )}
                {dPost && dPost.userId === user.id && (
                  <ActionMenuOrb
                    editLabel={lang === 'en' ? 'Edit post' : 'تعديل المنشور'}
                    removeLabel={lang === 'en' ? 'Delete post' : 'حذف المنشور'}
                    onEdit={() => {
                      setEditingPostId(dPost.id);
                      setEditingPostText(dPost.content);
                      closePostDetail();
                    }}
                    onRemove={() => deletePost(dPost.id)}
                  />
                )}
              </div>
            </header>

            {/* Scrollable Stage: OPEN BORDERLESS POST ON TOP + OPEN BORDERLESS COMMENTS BELOW */}
            <div className="flex-1 overflow-y-auto px-3.5 sm:px-5 pt-16 pb-28">
              <div className="max-w-[660px] mx-auto space-y-4">
                {!dPost ? (
                  <div className="py-6">
                    <CommentListSkeleton rows={3} />
                  </div>
                ) : (
                  <>
                    {/* TOP SECTION: OPEN FULL POST (ZERO Outer Card Box!) */}
                    <article className="pb-4 border-b border-white/[0.08] space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            closePostDetail();
                            onOpenProfile?.(dPost.userId);
                          }}
                          className="flex items-center gap-2.5 min-w-0 text-start cursor-pointer group"
                        >
                          <UserAvatar initials={dPost.avatarInitials} avatarUrl={dPost.avatarUrl} size={42} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[14.5px] font-bold text-white group-hover:underline truncate">
                              <span className="truncate">{dPost.displayName}</span>
                              {dPost.verified && <VerifiedIcon />}
                            </div>
                            <div className="text-[11.5px] text-[#8DA2BC] font-mono-num">
                              {formatRelativeTime(dPost.createdAt, lang)}
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center gap-2 shrink-0">
                          {dPost.userId !== user.id && (
                            <button
                              type="button"
                              onClick={() => toggleFollowAuthor(dPost.userId)}
                              className={`px-1 py-0.5 text-[12px] font-bold cursor-pointer transition-colors ${
                                followingIdSet.has(dPost.userId)
                                  ? 'text-[#8E8E93] hover:text-[#FDA4AF]'
                                  : 'text-[#FE2C55] hover:text-[#FB7185]'
                              }`}
                            >
                              {followingIdSet.has(dPost.userId)
                                ? lang === 'en'
                                  ? 'Unfollow'
                                  : 'إلغاء المتابعة'
                                : lang === 'en'
                                  ? 'Follow'
                                  : 'متابعة'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleSavePost(dPost.id)}
                            title={dPost.savedByMe ? 'إزالة من المحفوظات' : 'حفظ المنشور'}
                            className={`p-1 flex items-center justify-center cursor-pointer transition-colors ${
                              dPost.savedByMe ? 'text-[#FACC15]' : 'text-[#96A7BC] hover:text-white'
                            }`}
                          >
                            <Bookmark className={`w-4 h-4 ${dPost.savedByMe ? 'fill-current' : ''}`} />
                          </button>
                        </div>
                      </div>

                      {dPost.content && (
                        <div className="text-[15.5px] leading-[1.7] text-[#F2F6FB] whitespace-pre-wrap break-words">
                          <RichMessageText
                            text={dPost.content}
                            maxChars={4000}
                            lang={lang}
                            onMentionClick={u => {
                              closePostDetail();
                              onOpenProfileByUsername?.(u);
                            }}
                            onHashtagClick={tag => {
                              closePostDetail();
                              onSelectHashtag?.(tag);
                            }}
                          />
                        </div>
                      )}

                      {dPost.musicUrl && dPost.mediaUrls.length === 0 && (
                        <div className="max-w-[340px]">
                          <SmartVoicePill
                            url={dPost.musicUrl}
                            transcript={dPost.musicTranscript}
                            title={dPost.musicTitle || (lang === 'en' ? 'Attached Audio · LM' : 'مقطع صوتي · LM')}
                          />
                        </div>
                      )}

                      {dPost.mediaUrls.length > 0 && (
                        <div className="relative rounded-[16px] overflow-hidden border border-white/[0.08] bg-[#121212]">
                          <MediaCollageGrid
                            urls={dPost.mediaUrls}
                            onSelect={idx =>
                              setLightbox({
                                urls: dPost.mediaUrls,
                                index: idx,
                                caption: dPost.content,
                                author: dPost.displayName,
                              })
                            }
                          />
                          {dSensitiveHidden && (
                            <SensitiveMediaShield
                              revealed={false}
                              onReveal={() => setRevealedPosts(prev => ({ ...prev, [dPost.id]: true }))}
                            />
                          )}
                        </div>
                      )}

                      {dPost.poll && (
                        <div className="p-3 rounded-2xl bg-[#101925] border border-[#94B3D6]/[0.12] space-y-2">
                          <div className="text-xs font-semibold text-white">{dPost.poll.question}</div>
                          {dPost.poll.options.map(opt => {
                            const pct = dTotalPollVotes > 0 ? Math.round((opt.votes / dTotalPollVotes) * 100) : 0;
                            const chosen = dPost.poll?.votedOptionId === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => handlePollVote(dPost.id, opt.id)}
                                className={`relative w-full h-9 rounded-lg border overflow-hidden flex items-center justify-between px-3 text-xs cursor-pointer transition-colors ${
                                  chosen ? 'border-[#7C5CFF] text-white font-semibold' : 'border-white/[0.1] text-[#D7E3F0]'
                                }`}
                              >
                                <span
                                  style={{ width: `${pct}%` }}
                                  className={`absolute inset-y-0 start-0 transition-all duration-300 ${
                                    chosen ? 'bg-[#7C5CFF]/30' : 'bg-white/[0.06]'
                                  }`}
                                />
                                <span className="relative z-10 truncate">{opt.text}</span>
                                <span className="relative z-10 font-mono-num text-[11px] text-[#A9BCD3]">{pct}%</span>
                              </button>
                            );
                          })}
                          <div className="text-[11px] text-[#8DA2BC] font-mono-num">{formatCount(dTotalPollVotes)} صوت</div>
                        </div>
                      )}

                      {dPost.quotedPost &&
                        renderRecursiveQuotedCard(dPost.quotedPost, lang, 0, uid => {
                          closePostDetail();
                          onOpenProfile?.(uid);
                        })}

                      {/* Post Engagement Bar */}
                      <div className="pt-3 border-t border-[#94B3D6]/[0.12] flex items-center justify-between gap-3 text-[#96A7BC]">
                        <div className="flex items-center gap-4 sm:gap-6 flex-wrap">
                          <FacebookReactionButton
                            reactions={dPost.reactions}
                            myReaction={dPost.myReaction}
                            totalCount={dPost.score}
                            onReact={rxId => handlePostReact(dPost.id, rxId)}
                            lang={lang}
                          />

                          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                            <MessageCircle className="w-4 h-4 text-[#60A5FA]" strokeWidth={1.9} />
                            <span className="font-mono-num">{formatCount(dPost.commentsCount)}</span>
                            <span>{lang === 'en' ? 'Comments' : 'تعليق'}</span>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setQuotingPost(dPost);
                              setQuoteDraft('');
                            }}
                            className={`flex items-center gap-1.5 text-[13px] cursor-pointer transition-colors ${
                              dPost.repostedByMe ? 'text-[#25F4EE] font-semibold' : 'hover:text-white'
                            }`}
                          >
                            <Repeat2 className="w-5 h-5" />
                            <span className="font-mono-num">{formatCount(dPost.sharesCount)}</span>
                          </button>

                          {dPost.musicUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                closePostDetail();
                                setAudioHubPost(dPost);
                              }}
                              title={lang === 'en' ? 'Use this sound' : 'استخدام الصوت'}
                              className="w-9 h-9 rounded-full hover:bg-white/[0.08] text-[#96A7BC] hover:text-[#25F4EE] flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Plus className="w-5 h-5" strokeWidth={2.1} />
                            </button>
                          )}
                        </div>
                      </div>
                    </article>

                    {/* COMMENTS SECTION HEADER + Sort Filter (الأحدث / الأكثر تفاعلًا) */}
                    <div className="flex items-center justify-between px-1 pt-1 gap-2">
                      <div className="flex items-center gap-1.5 text-[13.5px] font-bold text-white">
                        <span>{lang === 'en' ? 'Comments' : 'التعليقات'}</span>
                        <span className="text-[12px] font-mono-num text-[#8E8E93]">
                          {dComments.length}
                        </span>
                      </div>
                      <div className="flex items-center gap-3.5">
                        {[
                          { id: 'latest' as const, label: lang === 'en' ? 'Latest' : 'الأحدث' },
                          { id: 'top' as const, label: lang === 'en' ? 'Top' : 'الأكثر إعجابًا' },
                        ].map(s => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => setCommentSort(s.id)}
                            className={`pb-0.5 text-[12px] font-bold cursor-pointer transition-colors ${
                              commentSort === s.id
                                ? 'text-white border-b-2 border-[#FE2C55]'
                                : 'text-[#8E8E93] hover:text-white'
                            }`}
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* ALL THREADED COMMENTS & NESTED REPLIES — COMPLETELY OPEN BORDERLESS! */}
                    <div className="divide-y divide-white/[0.06]">
                      {loadingCommentsByPost[dPost.id] ? (
                        <CommentListSkeleton rows={3} />
                      ) : dRootComments.length === 0 ? (
                        <div className="py-8">
                          <EmptyState2026
                            compact
                            icon={<MessageCircle className="w-5 h-5" />}
                            title={lang === 'en' ? 'No comments yet' : 'لا توجد تعليقات بعد'}
                            subtitle={lang === 'en' ? 'Be the first to share your thoughts below.' : 'كن أول من يضيف تعليقًا في الأسفل.'}
                          />
                        </div>
                      ) : (
                        (commentSort === 'top'
                          ? [...dRootComments].sort((a, b) => (b.likesCount || 0) - (a.likesCount || 0))
                          : [...dRootComments].reverse()
                        ).map(c => {
                          const replies = getDReplies(c.id);
                          const isFocusedComment = focusCommentId === c.id;
                          return (
                            <div
                              id={`post-comment-${c.id}`}
                              key={c.id}
                              className={`py-3.5 space-y-2.5 transition-colors rounded-xl ${
                                isFocusedComment ? 'bg-white/[0.04] px-2 -mx-2' : ''
                              }`}
                            >
                              <div className="flex gap-3 items-start">
                                {c.isAi ? (
                                  <UserAvatar initials={c.avatarInitials} avatarUrl={c.avatarUrl} size={34} />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      closePostDetail();
                                      onOpenProfile?.(c.userId);
                                    }}
                                    className="shrink-0 cursor-pointer hover:opacity-85"
                                  >
                                    <UserAvatar initials={c.avatarInitials} avatarUrl={c.avatarUrl} size={34} />
                                  </button>
                                )}

                                <div className="flex-1 min-w-0">
                                  <div>
                                    <div className="flex items-center gap-1.5 text-xs flex-wrap mb-1">
                                      <span className="font-bold text-white">{c.displayName}</span>
                                      {c.verified && <VerifiedIcon />}
                                      {c.isAi && <AiSummonBadge label="AI" compact />}
                                      {!c.isAi && c.aiSummoned && <AiSummonBadge label="AI" compact />}
                                      <span className="text-[11px] text-[#A6A7B2]">· {formatRelativeTime(c.createdAt, lang)}</span>
                                      {c.isEdited && <span className="text-[10px] text-[#A6A7B2]">(معدّل)</span>}
                                    </div>

                                    <SensitiveCommentShield
                                      revealed={!c.isSensitive || Boolean(revealedComments[c.id])}
                                      onReveal={() => setRevealedComments(prev => ({ ...prev, [c.id]: true }))}
                                    >
                                      {c.audioUrl ? (
                                        <div className="mt-1 max-w-[300px]">
                                          <SmartVoicePill
                                            url={c.audioUrl}
                                            transcript={c.transcript}
                                            recordId={c.id}
                                            table="post_comments"
                                            accent={c.aiSummoned ? 'ai' : 'default'}
                                            compact
                                          />
                                        </div>
                                      ) : editingCommentId === c.id ? (
                                        <div className="mt-1.5 space-y-1.5">
                                          <textarea
                                            rows={2}
                                            value={editingCommentText}
                                            onChange={e => setEditingCommentText(e.target.value)}
                                            className="w-full rounded-xl bg-[#0A0A0D] border border-white/[0.15] p-2 text-xs text-white outline-none resize-none"
                                          />
                                          {countTags(editingCommentText) > 5 && (
                                            <div className="text-[10.5px] font-semibold text-[#FE2C55]">
                                              الحد الأقصى 5 هاشتاجات فقط.
                                            </div>
                                          )}
                                          <div className="flex items-center justify-end gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => setEditingCommentId(null)}
                                              className="px-2.5 py-1 rounded-full bg-white/[0.07] text-[10.5px] text-[#A1A1AA] hover:text-white cursor-pointer"
                                            >
                                              إلغاء
                                            </button>
                                            <button
                                              type="button"
                                              disabled={savingCommentEdit || !editingCommentText.trim() || countTags(editingCommentText) > 5}
                                              onClick={() => saveEditedComment(dPost.id, c.id)}
                                              className="px-3 py-1 rounded-full bg-white text-black text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                                            >
                                              <Check className="w-3 h-3" />
                                              <span>حفظ</span>
                                            </button>
                                          </div>
                                        </div>
                                      ) : c.isAi ? (
                                        <div className="text-[14px] text-[#E6EEF7] leading-relaxed">
                                          <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_LINK_COMPONENTS}>
                                            {c.content}
                                          </ReactMarkdown>
                                        </div>
                                      ) : (
                                        <div className="text-[14px] text-[#E6EEF7] leading-relaxed">
                                          <RichMessageText
                                            text={c.content}
                                            maxChars={500}
                                            lang={lang}
                                            onMentionClick={u => {
                                              closePostDetail();
                                              onOpenProfileByUsername?.(u);
                                            }}
                                            onHashtagClick={tag => {
                                              closePostDetail();
                                              onSelectHashtag?.(tag);
                                            }}
                                          />
                                        </div>
                                      )}
                                    </SensitiveCommentShield>

                                    {commentTranslations[c.id] && (
                                      <div className="mt-2 ps-2.5 border-s-2 border-[#34D399]/60 py-0.5 text-[13px] text-[#D7E3F0] flex items-start justify-between gap-2">
                                        <span>{commentTranslations[c.id].text}</span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setCommentTranslations(prev => {
                                              const copy = { ...prev };
                                              delete copy[c.id];
                                              return copy;
                                            })
                                          }
                                          className="text-[#8DA2BC] hover:text-white cursor-pointer shrink-0"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    )}
                                  </div>

                                  <div className="mt-2 px-1 flex items-center gap-4 flex-wrap">
                                    <button
                                      type="button"
                                      onClick={() => togglePostCommentLike(dPost.id, c.id)}
                                      className={`inline-flex items-center gap-1.5 text-[12.5px] font-medium cursor-pointer py-0.5 transition-colors ${
                                        c.likedByMe ? 'text-[#FE2C55]' : 'text-[#A6A7B2] hover:text-white'
                                      }`}
                                    >
                                      <Heart className={`w-4 h-4 ${c.likedByMe ? 'fill-current' : ''}`} />
                                      {(c.likesCount || 0) > 0 && <span className="font-mono-num">{c.likesCount}</span>}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReplyParentByPost(prev => ({
                                          ...prev,
                                          [dPost.id]: {
                                            id: c.id,
                                            name: c.displayName,
                                            snippet: c.audioUrl ? (c.transcript || 'رسالة صوتية') : c.content.slice(0, 56),
                                            isAi: Boolean(c.isAi),
                                          },
                                        }));
                                        if (c.userId === 'lm_ai') setReplyAiModeByPost(prev => ({ ...prev, [dPost.id]: true }));
                                      }}
                                      className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#A6A7B2] hover:text-white cursor-pointer py-0.5"
                                    >
                                      <CornerDownLeft className="w-4 h-4" />
                                      <span>{t(lang, 'reply')}</span>
                                    </button>

                                    {!c.audioUrl && c.content.trim() && (
                                      <button
                                        type="button"
                                        disabled={translatingCommentId === c.id}
                                        onClick={() => setTranslateTargetComment({ id: c.id, content: c.content })}
                                        className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#A6A7B2] hover:text-[#25F4EE] cursor-pointer py-0.5"
                                      >
                                        <Languages className="w-4 h-4" />
                                        <span>{translatingCommentId === c.id ? '...' : t(lang, 'translate')}</span>
                                      </button>
                                    )}

                                    {c.userId === user.id && !c.audioUrl && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingCommentId(c.id);
                                          setEditingCommentText(c.content);
                                        }}
                                        className="inline-flex items-center gap-1 text-[12px] font-medium text-[#A6A7B2] hover:text-[#FBBF24] cursor-pointer py-0.5"
                                      >
                                        <StylusEditIcon className="w-3.5 h-3.5" />
                                        <span>تعديل</span>
                                      </button>
                                    )}

                                    {c.userId === user.id && (
                                      <QuickRemovePill onRemove={() => deleteComment(dPost.id, c.id)} />
                                    )}

                                    {!c.isAi && c.userId !== user.id && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setReportRequest({
                                            targetType: 'post_comment',
                                            targetId: c.id,
                                            label: lang === 'en' ? 'this comment' : 'هذا التعليق',
                                          })
                                        }
                                        className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#A6A7B2] hover:text-[#FB7185] cursor-pointer py-0.5"
                                      >
                                        <Flag className="w-3.5 h-3.5" />
                                        <span>{t(lang, 'report')}</span>
                                      </button>
                                    )}
                                  </div>

                                  {(replies.length > 0 || (aiTypingPostId === dPost.id && aiTypingParentByPost[dPost.id] === c.id)) && (() => {
                                    const defaultPreview = replies.length > 1 ? 1 : 0;
                                    const shownCount = expandedReplyCounts[c.id] ?? defaultPreview;
                                    const visibleReplies = replies.slice(0, shownCount);
                                    const remainingReplies = replies.length - shownCount;
                                    return (
                                    <div className="mt-2.5 ms-2 ps-3 border-s border-white/[0.12] space-y-2.5">
                                      {visibleReplies.map(rep => (
                                        <div key={rep.id} className="flex gap-2.5 items-start">
                                          <UserAvatar initials={rep.avatarInitials} avatarUrl={rep.avatarUrl} size={26} />
                                          <div className="flex-1 min-w-0">
                                            <div>
                                              <div className="flex items-center gap-1.5 text-[11.5px] flex-wrap mb-0.5">
                                                <span className="font-bold text-white">{rep.displayName}</span>
                                                {rep.verified && <VerifiedIcon />}
                                                {rep.isAi && <AiSummonBadge label="AI" compact />}
                                                <span className="text-[10.5px] text-[#A6A7B2]">· {formatRelativeTime(rep.createdAt, lang)}</span>
                                              </div>
                                              {rep.audioUrl ? (
                                                <SmartVoicePill
                                                  url={rep.audioUrl}
                                                  transcript={rep.transcript}
                                                  recordId={rep.id}
                                                  table="post_comments"
                                                  compact
                                                />
                                              ) : (
                                                <div className="text-[13.5px] text-[#DCE6F2] leading-relaxed">
                                                  <RichMessageText text={rep.content} maxChars={320} lang={lang} />
                                                </div>
                                              )}
                                              {commentTranslations[rep.id] && (
                                                <div className="mt-1.5 ps-2 border-s-2 border-[#25F4EE]/60 py-0.5 text-[12.5px] text-[#D7E3F0] flex items-start justify-between gap-2">
                                                  <span>{commentTranslations[rep.id].text}</span>
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      setCommentTranslations(prev => {
                                                        const copy = { ...prev };
                                                        delete copy[rep.id];
                                                        return copy;
                                                      })
                                                    }
                                                    className="text-[#8DA2BC] hover:text-white cursor-pointer shrink-0"
                                                  >
                                                    <X className="w-3.5 h-3.5" />
                                                  </button>
                                                </div>
                                              )}
                                            </div>
                                            <div className="mt-1.5 px-1 flex items-center gap-4 flex-wrap">
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setReplyParentByPost(prev => ({
                                                    ...prev,
                                                    [dPost.id]: {
                                                      id: c.id,
                                                      name: rep.displayName,
                                                      snippet: rep.content.slice(0, 56),
                                                      isAi: Boolean(rep.isAi),
                                                    },
                                                  }));
                                                }}
                                                className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#A6A7B2] hover:text-white cursor-pointer py-0.5"
                                              >
                                                <CornerDownLeft className="w-3.5 h-3.5" />
                                                <span>{t(lang, 'reply')}</span>
                                              </button>
                                              {!rep.audioUrl && rep.content.trim() && (
                                                <button
                                                  type="button"
                                                  disabled={translatingCommentId === rep.id}
                                                  onClick={() => setTranslateTargetComment({ id: rep.id, content: rep.content })}
                                                  className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#A6A7B2] hover:text-[#25F4EE] cursor-pointer py-0.5"
                                                >
                                                  <Languages className="w-3.5 h-3.5" />
                                                  <span>{translatingCommentId === rep.id ? '...' : t(lang, 'translate')}</span>
                                                </button>
                                              )}
                                              {rep.userId === user.id && (
                                                <QuickRemovePill onRemove={() => deleteComment(dPost.id, rep.id)} />
                                              )}
                                            </div>
                                          </div>
                                        </div>
                                      ))}
                                      {aiTypingPostId === dPost.id && aiTypingParentByPost[dPost.id] === c.id && (
                                        <div className="flex items-center gap-2 py-1">
                                          <UserAvatar initials="AI" avatarUrl={null} size={24} />
                                          <div className="px-3 py-1.5 rounded-2xl bg-[#17212B] border border-white/[0.14] text-xs text-[#E2EEFF] flex items-center gap-2">
                                            <Sparkles className="w-3 h-3 text-white animate-pulse" />
                                            <span>LM AI يكتب الآن...</span>
                                          </div>
                                        </div>
                                      )}
                                      <div className="flex items-center gap-3 pt-0.5">
                                        {remainingReplies > 0 && (
                                          <button
                                            type="button"
                                            onClick={e => {
                                              e.stopPropagation();
                                              setExpandedReplyCounts(prev => ({
                                                ...prev,
                                                [c.id]: Math.min(replies.length, (prev[c.id] ?? defaultPreview) + 12),
                                              }));
                                            }}
                                            className="text-[11.5px] font-semibold text-[#9CA3AF] hover:text-white cursor-pointer"
                                          >
                                            {shownCount === 0
                                              ? `عرض الردود (${remainingReplies})`
                                              : `عرض المزيد من الردود (${remainingReplies})`}
                                          </button>
                                        )}
                                        {shownCount > defaultPreview && (
                                          <button
                                            type="button"
                                            onClick={e => {
                                              e.stopPropagation();
                                              setExpandedReplyCounts(prev => {
                                                const next = { ...prev };
                                                delete next[c.id];
                                                return next;
                                              });
                                            }}
                                            className="text-[11.5px] font-medium text-[#7A7A85] hover:text-white cursor-pointer"
                                          >
                                            إخفاء الردود
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                    );
                                  })()}
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}

                      {aiTypingPostId === dPost.id && !aiTypingParentByPost[dPost.id] && (
                        <div className="flex items-center gap-2.5 py-1.5">
                          <UserAvatar initials="AI" avatarUrl={null} size={28} />
                          <div className="px-3.5 py-2 rounded-2xl bg-[#17212B] border border-[#7C5CFF]/30 text-xs text-[#E2EEFF] flex items-center gap-2">
                            <Sparkles className="w-3.5 h-3.5 text-[#A78BFA] animate-pulse" />
                            <span>LM AI يكتب الآن...</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Borderless Floating Comment Composer — ONLY input pill lifts cleanly above mobile keyboard! */}
            {dPost && (
              <div
                style={{
                  bottom: 'max(10px, env(safe-area-inset-bottom) + 6px)',
                  transform: 'translate3d(0, calc(-1 * var(--lm-kb-offset, 0px)), 0)',
                }}
                className="pointer-events-none fixed inset-x-3 sm:inset-x-4 z-[58] transition-transform duration-200 ease-out"
              >
                <div className="pointer-events-auto max-w-[660px] mx-auto space-y-2">
                  {replyParentByPost[dPost.id] && (
                    <div className="w-fit max-w-[300px] rounded-2xl bg-[#1D2C3D] border border-[#94B3D6]/[0.18] px-3 py-1.5 flex items-center gap-2.5">
                      <span className="w-[2.5px] self-stretch rounded-full bg-[#7C5CFF]" />
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-white truncate">
                          الرد على {replyParentByPost[dPost.id]?.name}
                        </div>
                        {replyParentByPost[dPost.id]?.snippet && (
                          <div className="text-[11px] text-[#96A7BC] truncate max-w-[200px]">
                            {replyParentByPost[dPost.id]?.snippet}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setReplyParentByPost(prev => ({ ...prev, [dPost.id]: null }))}
                        className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  {recordingPostId === dPost.id ? (
                    <LiveVoiceRecorder
                      onCancel={() => setRecordingPostId(null)}
                      onSend={(file, sec, liveTxt) => submitVoiceComment(dPost.id, file, sec, liveTxt)}
                    />
                  ) : (
                    <ObsidianComposerPill
                      value={dCommentText}
                      onChange={v => setReplyDraftForPost(dPost.id, v)}
                      onSubmit={e => submitComment(dPost.id, e)}
                      placeholder={dAiMode ? 'اسأل الذكاء الاصطناعي...' : 'اكتب تعليقًا...'}
                      extraEnd={
                        <button
                          type="button"
                          onClick={() => setReplyAiModeByPost(prev => ({ ...prev, [dPost.id]: !prev[dPost.id] }))}
                          title="استدعاء الذكاء الاصطناعي"
                          className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                            dAiMode
                              ? 'bg-[#7C5CFF]/25 text-white border border-[#7C5CFF]/45'
                              : 'text-[#8DA2BC] hover:text-white'
                          }`}
                        >
                          <NavAiIcon active={dAiMode} className="w-[17px] h-[17px]" />
                        </button>
                      }
                      customAction={
                        dHasCommentText ? (
                          <ChromeArrowButton
                            type="submit"
                            disabled={submittingCommentPost === dPost.id}
                            size={36}
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => setRecordingPostId(dPost.id)}
                            title="رد صوتي"
                            className="chrome-rim-btn w-[36px] h-[36px] shrink-0 cursor-pointer"
                          >
                            <span className="chrome-rim-btn-inner text-[#D7E3F0] hover:text-white transition-colors">
                              <Mic className="w-[16px] h-[16px]" strokeWidth={1.9} />
                            </span>
                          </button>
                        )
                      }
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* FULL-PAGE EXPANDED COMPOSER (ZERO Glowing Buttons, ZERO Bottom Container, ZERO 4/4 or Char Counters!) */}
      {composerExpanded && (
        <form
          onSubmit={submitPost}
          className="fixed inset-0 z-50 bg-[#121212] flex flex-col justify-between"
        >
          {/* Floating Borderless Top Bar */}
          <div
            style={{ paddingTop: 'max(14px, calc(env(safe-area-inset-top) + 8px))' }}
            className="px-4 sm:px-5 pb-3 flex items-center justify-between max-w-[780px] w-full mx-auto"
          >
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setComposerExpanded(false)}
                title="تصغير"
                className="w-9 h-9 rounded-full text-[#D4D4D8] hover:text-white hover:bg-white/[0.08] flex items-center justify-center cursor-pointer transition-colors"
              >
                <Minimize2 className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2.5">
                <UserAvatar initials={user.avatarInitials} avatarUrl={user.avatarUrl} size={34} />
                <span className="text-sm font-semibold text-white">{user.displayName}</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={publishing || (!draft.trim() && uploadedMediaUrls.length === 0 && !selectedMusic)}
              className="h-9 px-5 rounded-full bg-[#FE2C55] hover:bg-[#E5254B] text-white text-xs font-bold cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              {publishing ? 'جارٍ النشر...' : 'نشر'}
            </button>
          </div>

          {/* Spacious Full-Height Writing Area */}
          <div
            style={{ paddingBottom: 'calc(7rem + var(--lm-kb-offset, 0px))' }}
            className="flex-1 overflow-y-auto px-4 sm:px-5 pt-5 max-w-[780px] w-full mx-auto"
          >
            <textarea
              autoFocus
              value={draft}
              onChange={e => setDraft(e.target.value)}
              placeholder={lang === 'ar' ? 'اكتب فكرتك بحرية...' : 'Write freely...'}
              className="w-full min-h-[220px] bg-transparent resize-none text-[18px] leading-[1.8] text-[#F1F1F2] placeholder:text-[#6E707D] outline-none"
            />

            {/* Quiet Single-Line Horizontally Scrollable 5 Trending Hashtags */}
            <div
              className="mt-2 mb-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1"
              style={{ scrollbarWidth: 'none' }}
            >
              {trendingHashtags.slice(0, 5).map(tag => (
                <button
                  key={tag}
                  type="button"
                  onClick={() =>
                    setDraft(prev => (prev.toLowerCase().includes(tag.toLowerCase()) ? prev : `${prev.trim()} ${tag}`.trim()))
                  }
                  className="px-2.5 py-0.5 rounded-full bg-white/[0.04] hover:bg-white/[0.09] text-[11.5px] font-medium text-[#8E929E] hover:text-[#25F4EE] shrink-0 cursor-pointer transition-colors"
                >
                  {tag}
                </button>
              ))}
            </div>

            {uploadedMediaUrls.length > 0 && (
              <div className="mt-4 flex items-center gap-2.5 overflow-x-auto no-scrollbar">
                {uploadedMediaUrls.map((url, idx) => (
                  <div key={idx} className="relative w-24 h-24 rounded-2xl overflow-hidden shrink-0">
                    <img src={url} alt="" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removeUploadedImg(idx)}
                      className="absolute top-1 end-1 w-6 h-6 rounded-full bg-black/75 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {showPollBuilder && (
              <div className="mt-4 pt-4 border-t border-white/[0.08] space-y-2.5 max-w-[520px]">
                <input
                  value={pollQuestion}
                  onChange={e => setPollQuestion(e.target.value)}
                  placeholder="سؤال الاستطلاع..."
                  className="w-full h-10 rounded-xl bg-[#1E1F26] px-3.5 text-sm text-white outline-none"
                />
                {pollOpts.map((opt, idx) => (
                  <input
                    key={idx}
                    value={opt}
                    onChange={e => {
                      const next = [...pollOpts];
                      next[idx] = e.target.value;
                      setPollOpts(next);
                    }}
                    placeholder={`الخيار ${idx + 1}`}
                    className="w-full h-9 rounded-xl bg-[#1E1F26] px-3.5 text-xs text-white outline-none"
                  />
                ))}
                {pollOpts.length < 4 && (
                  <button
                    type="button"
                    onClick={() => setPollOpts([...pollOpts, ''])}
                    className="text-xs text-[#A6A7B2] hover:text-white cursor-pointer"
                  >
                    + خيار إضافي
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Floating Borderless Icon Tools Lifting Cleanly Above Keyboard (ZERO Container Box, ZERO 4/4 or Char Counters!) */}
          <div
            style={{
              bottom: 'max(12px, env(safe-area-inset-bottom) + 8px)',
              transform: 'translate3d(0, calc(-1 * var(--lm-kb-offset, 0px)), 0)',
            }}
            className="fixed inset-x-4 z-50 transition-transform duration-200 ease-out"
          >
            <div className="max-w-[780px] mx-auto flex items-center gap-3">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                title="إضافة صور"
                className="w-10 h-10 rounded-full text-[#D4D4D8] hover:text-white hover:bg-white/[0.08] flex items-center justify-center cursor-pointer transition-colors"
              >
                <ImageIcon className="w-5 h-5" strokeWidth={1.9} />
              </button>
              <button
                type="button"
                onClick={() => setMusicPickerOpen(true)}
                title={selectedMusic ? selectedMusic.title : 'إضافة موسيقى'}
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  selectedMusic
                    ? 'text-[#25F4EE] bg-[#25F4EE]/12'
                    : 'text-[#D4D4D8] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <Music className="w-5 h-5" strokeWidth={1.9} />
              </button>
              <button
                type="button"
                onClick={() => setShowPollBuilder(v => !v)}
                title="استطلاع"
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  showPollBuilder
                    ? 'text-[#FE2C55] bg-[#FE2C55]/15'
                    : 'text-[#D4D4D8] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <BarChart2 className="w-5 h-5" strokeWidth={1.9} />
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Full-Screen Interactive Lightbox Image Viewer */}
      {lightbox && (
        <div
          onClick={() => {
            setLightbox(null);
            setLightboxZoomed(false);
          }}
          className="fixed inset-0 z-[80] bg-black/95 backdrop-blur-md flex flex-col justify-between p-4"
        >
          <div onClick={e => e.stopPropagation()} className="flex items-center justify-between max-w-5xl w-full mx-auto">
            <div className="text-xs font-medium text-white/80">
              {lightbox.author}
              {lightbox.urls.length > 1 && (
                <span className="ms-2 font-mono-num text-white/50">
                  {lightbox.index + 1} / {lightbox.urls.length}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const chosenUrl = lightbox.urls[lightbox.index];
                  if (chosenUrl) {
                    setUploadedMediaUrls(prev => (prev.includes(chosenUrl) ? prev : [...prev, chosenUrl].slice(0, 4)));
                    setLightbox(null);
                    setLightboxZoomed(false);
                    setComposerExpanded(true);
                  }
                }}
                title={lang === 'en' ? 'Use image in post' : 'استخدم الصورة في منشور'}
                className="h-9 px-3 rounded-full bg-[#25F4EE]/15 hover:bg-[#25F4EE] hover:text-black text-[#25F4EE] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? 'Use Photo' : 'استخدم في منشور'}</span>
              </button>
              <button
                type="button"
                onClick={() => setLightboxZoomed(z => !z)}
                className="w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-white flex items-center justify-center cursor-pointer"
              >
                {lightboxZoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
              </button>
              <a
                href={lightbox.urls[lightbox.index]}
                download
                className="w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-white flex items-center justify-center"
              >
                <Download className="w-4 h-4" />
              </a>
              <CloseOrbButton
                onClick={() => {
                  setLightbox(null);
                  setLightboxZoomed(false);
                }}
              />
            </div>
          </div>

          <div className="flex-1 flex items-center justify-center relative overflow-hidden my-3">
            {lightbox.urls.length > 1 && lightbox.index > 0 && (
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  setLightboxZoomed(false);
                  setLightbox(prev => (prev ? { ...prev, index: prev.index - 1 } : null));
                }}
                className="absolute start-3 z-20 w-10 h-10 rounded-full bg-black/70 border border-white/15 text-white flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}

            <img
              src={lightbox.urls[lightbox.index]}
              alt=""
              onClick={e => {
                e.stopPropagation();
                setLightboxZoomed(z => !z);
              }}
              className={`max-h-[78vh] max-w-[92vw] rounded-2xl object-contain transition-transform duration-200 cursor-zoom-in ${
                lightboxZoomed ? 'scale-150 cursor-zoom-out' : 'scale-100'
              }`}
            />

            {lightbox.urls.length > 1 && lightbox.index < lightbox.urls.length - 1 && (
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  setLightboxZoomed(false);
                  setLightbox(prev => (prev ? { ...prev, index: prev.index + 1 } : null));
                }}
                className="absolute end-3 z-20 w-10 h-10 rounded-full bg-black/70 border border-white/15 text-white flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
          </div>

          {lightbox.caption && (
            <div onClick={e => e.stopPropagation()} className="max-w-2xl mx-auto text-center text-xs text-white/80 line-clamp-2 pb-2">
              {lightbox.caption}
            </div>
          )}
        </div>
      )}

      {/* Story Viewer (Image & Video Stories + Interactive Reactions + Direct DM Reply!) */}
      {activeStory && (
        <div
          onClick={() => {
            setActiveStory(null);
            setStoryReplyText('');
            setStoryFeedback(null);
          }}
          className="fixed inset-0 z-[70] bg-black/94 backdrop-blur-md flex items-center justify-center p-3 sm:p-4"
        >
          <div
            onClick={e => e.stopPropagation()}
            onPointerDown={() => setStoryPaused(true)}
            onPointerUp={() => setStoryPaused(false)}
            onPointerCancel={() => setStoryPaused(false)}
            className="relative w-full max-w-[420px] h-[86vh] rounded-[30px] overflow-hidden border border-white/[0.14] bg-black shadow-[0_32px_90px_rgba(0,0,0,0.9)] select-none"
          >
            {isVideoMediaUrl(activeStory.mediaUrl) ? (
              <video src={activeStory.mediaUrl} autoPlay loop playsInline className="w-full h-full object-cover" />
            ) : (
              <img src={activeStory.mediaUrl} alt="" className="w-full h-full object-cover" />
            )}

            {/* Tap Left/Right Invisible Zones to Flip Through Person's Stories -> Next Author! */}
            {stories.length > 1 && (
              <div className="absolute inset-x-0 top-16 bottom-36 z-10 flex">
                <button
                  type="button"
                  aria-label="القصة السابقة"
                  onClick={e => {
                    e.stopPropagation();
                    const authorSlides = stories.filter(s => s.userId === activeStory.userId);
                    const slideIdx = authorSlides.findIndex(s => s.id === activeStory.id);
                    if (slideIdx > 0) {
                      setActiveStory(authorSlides[slideIdx - 1]);
                    } else {
                      const authorIds: string[] = [];
                      for (const st of stories) {
                        if (!authorIds.includes(st.userId)) authorIds.push(st.userId);
                      }
                      const aIdx = authorIds.indexOf(activeStory.userId);
                      if (aIdx > 0) {
                        const prevSlides = stories.filter(s => s.userId === authorIds[aIdx - 1]);
                        if (prevSlides.length > 0) setActiveStory(prevSlides[prevSlides.length - 1]);
                      } else {
                        setStoryProgressPct(0);
                      }
                    }
                  }}
                  className="w-1/3 h-full bg-transparent cursor-pointer"
                />
                <div className="flex-1" />
                <button
                  type="button"
                  aria-label="القصة التالية"
                  onClick={e => {
                    e.stopPropagation();
                    const authorSlides = stories.filter(s => s.userId === activeStory.userId);
                    const slideIdx = authorSlides.findIndex(s => s.id === activeStory.id);
                    if (slideIdx >= 0 && slideIdx < authorSlides.length - 1) {
                      setActiveStory(authorSlides[slideIdx + 1]);
                    } else {
                      const authorIds: string[] = [];
                      for (const st of stories) {
                        if (!authorIds.includes(st.userId)) authorIds.push(st.userId);
                      }
                      const aIdx = authorIds.indexOf(activeStory.userId);
                      if (aIdx >= 0 && aIdx < authorIds.length - 1) {
                        const nextFirst = stories.find(s => s.userId === authorIds[aIdx + 1]);
                        if (nextFirst) setActiveStory(nextFirst);
                      } else {
                        setActiveStory(null);
                      }
                    }
                  }}
                  className="w-1/3 h-full bg-transparent cursor-pointer"
                />
              </div>
            )}

            {/* Multi-Segment Progress Bars Matched Cleanly to Current Person's Stories */}
            <div className="pointer-events-none absolute inset-x-3 top-2.5 z-30 flex items-center gap-1">
              {(() => {
                const authorSlides = stories.filter(s => s.userId === activeStory.userId);
                const activeIdx = authorSlides.findIndex(s => s.id === activeStory.id);
                return authorSlides.map((st, idx) => (
                  <div key={st.id} className="flex-1 h-[2.5px] rounded-full bg-white/30 overflow-hidden">
                    <div
                      style={{
                        width: idx < activeIdx ? '100%' : idx === activeIdx ? `${storyProgressPct}%` : '0%',
                      }}
                      className="h-full bg-white rounded-full transition-[width] duration-75 linear"
                    />
                  </div>
                ));
              })()}
            </div>

            {/* Multiple Rising Floating Animated Heart / Reaction Particles Across Story */}
            {storyParticles.map(pt => (
              <motion.div
                key={pt.id}
                initial={{ opacity: 0, scale: 0.5, y: 0, x: 0 }}
                animate={{ opacity: [0, 1, 1, 0], scale: [0.6, 1.35, 1.15, 0.9], y: -260, x: pt.drift }}
                transition={{ duration: 1.2, ease: 'easeOut' }}
                style={{ left: `${pt.xPct}%`, bottom: '120px' }}
                className="pointer-events-none fixed sm:absolute z-30 drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)]"
              >
                {resolveReaction(pt.reaction).renderIcon(32)}
              </motion.div>
            ))}

            {/* Floating Story Reaction Burst Animation */}
            {storyBurstRx && (
              <motion.div
                key={`sburst_${storyBurstRx}_${Date.now()}`}
                initial={{ opacity: 0, scale: 0.4, y: 24 }}
                animate={{ opacity: [0, 1, 1, 0], scale: [0.4, 1.45, 1.2, 1.5], y: [24, -18, -45, -80] }}
                transition={{ duration: 0.65 }}
                className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
              >
                {resolveReaction(storyBurstRx).renderIcon(56)}
              </motion.div>
            )}

            {/* Top Header */}
            <div className="absolute inset-x-0 top-3 z-20 p-4 bg-gradient-to-b from-black/82 via-black/35 to-transparent flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const uid = activeStory.userId;
                  setActiveStory(null);
                  onOpenProfile?.(uid);
                }}
                className="flex items-center gap-2.5 cursor-pointer group"
              >
                <UserAvatar initials={activeStory.avatarInitials} avatarUrl={activeStory.avatarUrl} size={34} />
                <div className="text-start">
                  <div className="text-xs font-semibold text-white group-hover:underline">{activeStory.displayName}</div>
                  <div className="text-[10px] text-white/65">
                    {formatRelativeTime(activeStory.createdAt, lang)} {storyPaused ? '· متوقف مؤقتًا' : ''}
                  </div>
                </div>
              </button>
              <div className="flex items-center gap-2">
                {activeStory.userId === user.id && (
                  <>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        openStoryViewers(activeStory.id);
                      }}
                      className="px-2.5 py-1 rounded-full bg-black/65 border border-white/15 text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer hover:bg-white/15"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#25F4EE]" />
                      <span className="font-mono-num">{activeStory.viewsCount || 0}</span>
                    </button>
                    <div className="px-2.5 py-1 rounded-full bg-black/65 border border-white/15">
                      <QuickRemovePill onRemove={() => deleteStory(activeStory.id)} />
                    </div>
                  </>
                )}
                <CloseOrbButton
                  onClick={() => {
                    setActiveStory(null);
                    setStoryReplyText('');
                    setStoryFeedback(null);
                  }}
                />
              </div>
            </div>

            {/* Own Story Viewers Bottom Sheet Overlay */}
            {storyViewersOpen && (
              <div
                onClick={e => {
                  e.stopPropagation();
                  setStoryViewersOpen(false);
                  setStoryPaused(false);
                }}
                className="absolute inset-0 z-40 bg-black/65 flex items-end"
              >
                <div
                  onClick={e => e.stopPropagation()}
                  className="w-full max-h-[58%] rounded-t-[26px] bg-[#161820] border-t border-white/[0.12] flex flex-col overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold text-white">
                      <Eye className="w-4 h-4 text-[#25F4EE]" />
                      <span>المشاهدون ({storyViewers.length})</span>
                    </div>
                    <CloseOrbButton
                      size="xs"
                      onClick={() => {
                        setStoryViewersOpen(false);
                        setStoryPaused(false);
                      }}
                    />
                  </div>
                  <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
                    {storyViewers.length === 0 ? (
                      <div className="py-10 text-center text-xs text-[#8E8E93]">لا توجد مشاهدات مسجّلة بعد</div>
                    ) : (
                      storyViewers.map(vw => (
                        <button
                          key={vw.id}
                          type="button"
                          onClick={() => {
                            setActiveStory(null);
                            onOpenProfile?.(vw.id);
                          }}
                          className="w-full px-4 py-3 flex items-center justify-between gap-2 hover:bg-white/[0.05] text-start cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <UserAvatar initials={vw.avatarInitials} avatarUrl={vw.avatarUrl} size={34} />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white truncate flex items-center gap-1">
                                <span>{vw.displayName}</span>
                                {vw.verified && <VerifiedIcon />}
                              </div>
                            </div>
                          </div>
                          {vw.reaction && <span className="shrink-0">{resolveReaction(vw.reaction).renderIcon(20)}</span>}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Bottom Interactive Stage: Caption + Sculpted Reaction Strip + Direct DM Reply Composer */}
            <div className="absolute inset-x-0 bottom-0 z-20 p-4 pt-12 bg-gradient-to-t from-black/95 via-black/75 to-transparent space-y-3">
              {activeStory.caption && (
                <div className="text-sm text-white leading-relaxed drop-shadow">
                  <RichMessageText
                    text={activeStory.caption}
                    onMentionClick={handle => {
                      setActiveStory(null);
                      onOpenProfileByUsername?.(handle);
                    }}
                    onHashtagClick={tag => {
                      setActiveStory(null);
                      onSelectHashtag?.(tag);
                    }}
                  />
                </div>
              )}

              {/* Floating Borderless Animated Story Reactions Strip (Unlimited Multi-Tap Hearts!) */}
              <div className="flex items-center justify-around gap-1 py-1">
                {REACTION_LIST.slice(0, 6).map(rx => {
                  const chosen = activeStory.myReaction === rx.id;
                  const count = activeStory.reactions?.[rx.id] || 0;
                  return (
                    <motion.button
                      key={rx.id}
                      type="button"
                      animate={{ y: [0, -3, 0] }}
                      transition={{ duration: 2.2, repeat: Infinity, delay: REACTION_LIST.indexOf(rx) * 0.18 }}
                      whileHover={{ scale: 1.24, y: -4 }}
                      whileTap={{ scale: 0.85 }}
                      onClick={() => handleStoryReact(activeStory.id, rx.id)}
                      title={rx.label}
                      className={`px-1.5 py-1 flex items-center gap-1 cursor-pointer drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] transition-transform ${
                        chosen ? 'scale-110' : ''
                      }`}
                    >
                      {rx.renderIcon(24)}
                      {count > 0 && (
                        <span className="text-[11px] font-mono-num font-bold text-white drop-shadow">{count}</span>
                      )}
                    </motion.button>
                  );
                })}
              </div>

              {storyFeedback && (
                <div className="px-3 py-1.5 rounded-full bg-[#10B981]/20 border border-[#34D399]/40 text-[11px] text-[#6EE7B7] flex items-center justify-between gap-2">
                  <span>{storyFeedback}</span>
                  {activeStory.userId !== user.id && onMessageUser && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetUid = activeStory.userId;
                        setActiveStory(null);
                        onMessageUser(targetUid);
                      }}
                      className="font-bold text-white underline cursor-pointer"
                    >
                      فتح المحادثة
                    </button>
                  )}
                </div>
              )}

              {/* Direct Reply to Story Author (Sends straight to real 1-on-1 DM!) */}
              {activeStory.userId !== user.id && (
                <form onSubmit={handleStoryReplySubmit} className="flex items-center gap-2">
                  <input
                    value={storyReplyText}
                    onChange={e => setStoryReplyText(e.target.value)}
                    placeholder={`رد على قصة ${activeStory.displayName.split(' ')[0]}...`}
                    className="flex-1 h-10 rounded-full bg-black/60 backdrop-blur-xl border border-white/[0.18] focus:border-white/40 px-4 text-xs text-white placeholder:text-white/55 outline-none transition-colors"
                  />
                  {storyReplyText.trim() ? (
                    <button
                      type="submit"
                      disabled={sendingStoryReply}
                      title="إرسال الرد"
                      className="w-10 h-10 rounded-full bg-white text-black hover:opacity-90 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 transition-opacity"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  ) : (
                    onMessageUser && (
                      <button
                        type="button"
                        onClick={() => {
                          const targetUid = activeStory.userId;
                          setActiveStory(null);
                          onMessageUser(targetUid);
                        }}
                        title={`مراسلة ${activeStory.displayName}`}
                        className="w-10 h-10 rounded-full bg-white/[0.1] hover:bg-white/[0.2] border border-white/[0.18] text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                      >
                        <MessageCircle className="w-4 h-4" />
                      </button>
                    )
                  )}
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2026 Story Studio Upload Modal */}
      {storyStudioOpen && (
        <StudioModalOverlay onClose={() => setStoryStudioOpen(false)}>
          <form onSubmit={publishStory}>
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
              <span className="text-sm font-bold text-white">إنشاء قصة جديدة</span>
              <CloseOrbButton onClick={() => setStoryStudioOpen(false)} />
            </div>

            <div className="p-4 space-y-3.5">
              {storyMediaUrl ? (
                <div className="relative aspect-[9/13] max-h-[50vh] mx-auto rounded-2xl overflow-hidden border border-white/[0.12] bg-black">
                  {isVideoMediaUrl(storyMediaUrl) ? (
                    <video src={storyMediaUrl} autoPlay loop muted playsInline className="w-full h-full object-cover" />
                  ) : (
                    <img src={storyMediaUrl} alt="" className="w-full h-full object-cover" />
                  )}
                  <button
                    type="button"
                    onClick={() => storyFileRef.current?.click()}
                    className="absolute top-3 end-3 px-3 py-1.5 rounded-full bg-black/70 backdrop-blur-md border border-white/15 text-[11px] font-medium text-white hover:bg-white hover:text-black transition-colors cursor-pointer"
                  >
                    تغيير
                  </button>
                  {storyCaption && (
                    <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/85 to-transparent text-xs text-white">
                      {storyCaption}
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  disabled={uploadingStory}
                  onClick={() => storyFileRef.current?.click()}
                  className="w-full aspect-[9/11] max-h-[42vh] rounded-2xl border border-dashed border-white/[0.18] hover:border-[#FB7185]/60 bg-[#0B0B0F] flex flex-col items-center justify-center gap-3 cursor-pointer transition-colors group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#F59E0B]/20 via-[#FB7185]/20 to-[#FF2D55]/20 border border-[#FB7185]/35 flex items-center justify-center text-[#FB7185] group-hover:scale-105 transition-transform">
                    <ImageIcon className="w-6 h-6" />
                  </div>
                  <div className="text-center space-y-1">
                    <div className="text-xs font-semibold text-white">
                      {uploadingStory ? 'جارٍ الفحص والرفع...' : 'اختر صورة أو فيديو قصير لقصتك'}
                    </div>
                    <div className="text-[11px] text-[#7A7A85]">JPG · PNG · WebP (10MB) · MP4 · WEBM (35MB)</div>
                  </div>
                </button>
              )}

              <input
                value={storyCaption}
                onChange={e => setStoryCaption(e.target.value)}
                placeholder="أضف تعليقًا أو #هاشتاج أو @منشن (اختياري)..."
                className="w-full h-11 rounded-2xl bg-[#0A0A0D] border border-white/[0.1] focus:border-[#FB7185]/50 px-3.5 text-xs text-white placeholder:text-[#63636C] outline-none transition-colors"
              />

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setStoryStudioOpen(false)}
                  className="h-9 px-4 rounded-full bg-white/[0.07] hover:bg-white/[0.12] text-xs text-[#C4C4CC] hover:text-white cursor-pointer transition-colors"
                >
                  إلغاء
                </button>
                <PublishActionButton
                  type="submit"
                  variant="rose"
                  loading={publishingStory}
                  disabled={!storyMediaUrl}
                  label="نشر القصة"
                  loadingLabel="جارٍ النشر..."
                />
              </div>
            </div>
          </form>
        </StudioModalOverlay>
      )}

      {/* 2026 Studio Audio & Music Library Modal (Pinned User Audio + 60s Voice Recorder + 10 Distinct Melodies) */}
      {musicPickerOpen && (
        <StudioModalOverlay
          zClass="z-[75]"
          onClose={() => {
            cancelLibVoiceRec();
            stopPreviewMusic();
            setMusicPickerOpen(false);
          }}
        >
          <div className="max-h-[85vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-2xl bg-[#10B981]/15 border border-[#34D399]/30 flex items-center justify-center text-[#34D399]">
                  <Music className="w-4 h-4" />
                </span>
                <div>
                  <div className="text-sm font-bold text-white">{t(lang, 'audio_library')}</div>
                  <div className="text-[10.5px] text-[#8E8E93]">
                    {lang === 'en'
                      ? 'Record voice up to 1:00, upload audio, or pick studio melodies'
                      : 'سجّل صوتك حتى دقيقة أو ارفع مقطعًا أو اختر من ألحان الاستوديو'}
                  </div>
                </div>
              </div>
              <CloseOrbButton
                onClick={() => {
                  cancelLibVoiceRec();
                  stopPreviewMusic();
                  setMusicPickerOpen(false);
                }}
              />
            </div>

            <div className="p-4 space-y-3 overflow-y-auto">
              {/* Studio Capture Strip: Sleek Non-Red Live Cyan Voice Recorder OR Fast Audio File Upload */}
              {libRecording ? (
                <div className="p-3.5 rounded-2xl bg-[#191C26] border border-[#25F4EE]/35 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#25F4EE] animate-pulse shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">
                          {user.displayName} · LM
                        </div>
                        <div className="text-[11px] font-mono-num text-[#25F4EE]">
                          {formatDurationMMSS(libRecordSec)} / 1:00
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={cancelLibVoiceRec}
                        className="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-[11px] text-[#D4D4D8] cursor-pointer"
                      >
                        {t(lang, 'cancel')}
                      </button>
                      <button
                        type="button"
                        onClick={stopLibVoiceRec}
                        className="px-3.5 py-1.5 rounded-full bg-[#25F4EE] text-black text-[11px] font-bold flex items-center gap-1.5 cursor-pointer hover:opacity-90"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>{lang === 'en' ? 'Save Audio' : 'حفظ الصوت'}</span>
                      </button>
                    </div>
                  </div>
                  {/* Live Real-Time Cyan Voice Waveform */}
                  <div className="h-7 flex items-center justify-center gap-[3px] px-1">
                    {libRecBars.map((h, i) => (
                      <span
                        key={i}
                        style={{ height: `${h}%` }}
                        className="flex-1 max-w-[8px] rounded-full bg-[#25F4EE]/85 transition-[height] duration-75"
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 border-b border-white/[0.1] focus-within:border-[#25F4EE] pb-1.5 transition-colors">
                    <Music2 className="w-4 h-4 text-[#25F4EE] shrink-0" />
                    <input
                      value={customAudioTitle}
                      onChange={e => setCustomAudioTitle(e.target.value)}
                      maxLength={44}
                      placeholder={lang === 'en' ? 'Optional audio name (LM added automatically)' : 'اسم الصوت اختياري (يُضاف LM بعده تلقائيًا)'}
                      className="flex-1 bg-transparent text-xs text-white placeholder:text-[#6E707D] outline-none"
                    />
                    <span className="text-[10.5px] font-bold text-[#25F4EE] shrink-0">LM</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={uploadingCustomAudio}
                      onClick={startLibVoiceRec}
                      className="px-3 py-3 rounded-2xl border border-white/[0.12] hover:border-[#25F4EE]/55 bg-[#181A22] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-45"
                    >
                      <Mic className="w-4 h-4 text-[#25F4EE] shrink-0" />
                      <span className="truncate">{t(lang, 'record_voice_1m')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={uploadingCustomAudio}
                      onClick={() => customAudioRef.current?.click()}
                      className="px-3 py-3 rounded-2xl border border-dashed border-white/[0.18] hover:border-[#34D399]/60 bg-[#181A22] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-45"
                    >
                      <Upload className="w-4 h-4 text-[#34D399] shrink-0" />
                      <span className="truncate">
                        {uploadingCustomAudio ? (lang === 'en' ? 'Uploading...' : 'جارٍ الحفظ السريع...') : t(lang, 'upload_audio')}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Music Search + Holy Qur'an + Massive Diverse Arabic & Foreign Songs */}
              {(() => {
                const userTracks = musicLibrary.filter(tr => tr.isUserTrack);
                const moods = Array.from(
                  new Set(musicLibrary.filter(tr => !tr.isUserTrack).map(tr => tr.mood))
                ).sort((a, b) => {
                  const rank = (m: string) =>
                    m === 'القرآن الكريم' ? 0 : m === 'أغاني عربية' ? 1 : m === 'أغاني أجنبية' ? 2 : 3;
                  return rank(a) - rank(b);
                });
                const activeList = musicSearchQuery.trim() && musicSearchResults !== null ? musicSearchResults : musicLibrary;
                const filteredTracks =
                  musicSearchQuery.trim()
                    ? activeList
                    : musicMoodFilter === 'all'
                      ? activeList
                      : musicMoodFilter === 'mine'
                        ? userTracks
                        : activeList.filter(tr => !tr.isUserTrack && tr.mood === musicMoodFilter);

                async function refreshDiverseBatch() {
                  setMusicSearching(true);
                  try {
                    const cat =
                      musicMoodFilter === 'القرآن الكريم'
                        ? 'quran'
                        : musicMoodFilter === 'أغاني عربية'
                          ? 'arabic'
                          : musicMoodFilter === 'أغاني أجنبية'
                            ? 'foreign'
                            : 'all';
                    const res = await apiGet<{ ok: boolean; tracks: LicensedMusicTrack[] }>(
                      `/api/music/discover?category=${cat}&t=${Date.now()}`
                    );
                    if (Array.isArray(res.tracks) && res.tracks.length > 0) {
                      setMusicLibrary(prev => {
                        const mine = prev.filter(x => x.isUserTrack);
                        const studio = prev.filter(x => !x.isUserTrack && x.kind === 'studio');
                        const keepOther =
                          cat === 'all'
                            ? []
                            : prev.filter(x => !x.isUserTrack && x.kind !== 'studio' && x.category !== cat);
                        const merged = [...mine, ...res.tracks, ...keepOther, ...studio];
                        const seen = new Set<string>();
                        return merged.filter(x => (seen.has(x.url) ? false : (seen.add(x.url), true)));
                      });
                    }
                  } catch {
                    // ignore
                  } finally {
                    setMusicSearching(false);
                  }
                }

                return (
                  <>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 flex items-center gap-2 rounded-full bg-white/[0.06] border border-white/[0.1] focus-within:border-[#25F4EE]/60 px-3 py-1.5">
                        <Search className="w-3.5 h-3.5 text-[#8E8E93] shrink-0" />
                        <input
                          value={musicSearchQuery}
                          onChange={e => setMusicSearchQuery(e.target.value)}
                          placeholder={
                            lang === 'en'
                              ? 'Search Arabic/English songs, artists, or Quran Surahs...'
                              : 'ابحث عن أغنية عربية أو أجنبية أو سورة قرآنية / قارئ...'
                          }
                          className="flex-1 bg-transparent text-xs text-white placeholder:text-[#6E707D] outline-none"
                        />
                        {musicSearchQuery && (
                          <button
                            type="button"
                            onClick={() => {
                              setMusicSearchQuery('');
                              setMusicSearchResults(null);
                            }}
                            className="text-[#8E8E93] hover:text-white cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={musicSearching}
                        onClick={() => void refreshDiverseBatch()}
                        title={lang === 'en' ? 'Load fresh diverse tracks' : 'تشكيلة جديدة متنوعة'}
                        className="h-8 px-3 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-[11px] font-semibold text-[#25F4EE] shrink-0 cursor-pointer transition-colors disabled:opacity-45"
                      >
                        {lang === 'en' ? 'Shuffle More' : 'تشكيلة جديدة'}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                      <button
                        type="button"
                        onClick={() => setMusicMoodFilter('all')}
                        className={`px-3 py-1 rounded-full text-[11px] font-medium shrink-0 cursor-pointer transition-colors ${
                          musicMoodFilter === 'all'
                            ? 'bg-white text-black font-semibold'
                            : 'bg-white/[0.06] text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        {t(lang, 'all')} ({musicLibrary.length})
                      </button>
                      {userTracks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setMusicMoodFilter('mine')}
                          className={`px-3 py-1 rounded-full text-[11px] font-medium shrink-0 cursor-pointer transition-colors ${
                            musicMoodFilter === 'mine'
                              ? 'bg-[#34D399] text-black font-semibold'
                              : 'bg-[#10B981]/15 text-[#6EE7B7] border border-[#34D399]/30 hover:bg-[#10B981]/25'
                          }`}
                        >
                          {t(lang, 'my_uploads')} ({userTracks.length})
                        </button>
                      )}
                      {moods.map(mood => (
                        <button
                          key={mood}
                          type="button"
                          onClick={() => setMusicMoodFilter(mood)}
                          className={`px-3 py-1 rounded-full text-[11px] font-medium shrink-0 cursor-pointer transition-colors ${
                            musicMoodFilter === mood
                              ? mood === 'القرآن الكريم'
                                ? 'bg-[#10B981] text-black font-semibold'
                                : 'bg-white text-black font-semibold'
                              : mood === 'القرآن الكريم'
                                ? 'bg-[#10B981]/14 text-[#6EE7B7] border border-[#34D399]/25 hover:bg-[#10B981]/22'
                                : 'bg-white/[0.06] text-[#A1A1AA] hover:text-white'
                          }`}
                        >
                          {mood}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-1.5">
                      {musicSearching ? (
                        <div className="py-6 text-center text-xs text-[#8E8E93]">جارٍ البحث عن الأغاني...</div>
                      ) : filteredTracks.length === 0 ? (
                        <div className="py-6 text-center text-xs text-[#8E8E93]">لا توجد نتائج مطابقة — جرّب اسم فنان أو أغنية أخرى.</div>
                      ) : filteredTracks.map(track => {
                        const isPreviewing = previewingMusicUrl === track.url;
                        const isChosen = selectedMusic?.url === track.url;
                        const accent = track.accent || (track.isUserTrack ? '#34D399' : '#FBBF24');
                        return (
                          <div
                            key={track.id}
                            className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2.5 transition-colors ${
                              isChosen
                                ? 'bg-[#10B981]/14 border-[#34D399]/45'
                                : track.isUserTrack
                                  ? 'bg-[#111514] border-[#34D399]/22 hover:border-[#34D399]/45'
                                  : 'bg-[#0C0C10] border-white/[0.08] hover:border-white/[0.16]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => togglePreviewTrack(track.url)}
                              style={isPreviewing ? { backgroundColor: accent, color: '#0A0A0C' } : undefined}
                              className={`relative w-9 h-9 rounded-full overflow-hidden flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                                isPreviewing ? '' : 'bg-white/[0.08] text-white hover:bg-white/[0.16]'
                              }`}
                            >
                              {track.artworkUrl && !isPreviewing && (
                                <img src={track.artworkUrl} alt="" className="absolute inset-0 w-full h-full object-cover opacity-55" />
                              )}
                              <span className="relative z-10 flex items-center justify-center">
                                {isPreviewing ? (
                                  <Pause className="w-4 h-4" />
                                ) : (
                                  <Play className="w-4 h-4 fill-current" />
                                )}
                              </span>
                            </button>

                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-semibold text-white truncate">{track.title}</span>
                                {track.isUserTrack && (
                                  <span className="px-1.5 py-0.5 rounded-md bg-[#34D399]/18 text-[#6EE7B7] text-[9.5px] font-semibold shrink-0">
                                    {track.kind === 'voice' ? (lang === 'en' ? 'Voice' : 'تسجيلك') : t(lang, 'my_uploads')}
                                  </span>
                                )}
                                {isPreviewing && (
                                  <span className="inline-flex items-end gap-[2px] h-3 shrink-0 ms-0.5">
                                    <span style={{ backgroundColor: accent }} className="w-[2px] h-2 rounded-full animate-pulse" />
                                    <span style={{ backgroundColor: accent }} className="w-[2px] h-3 rounded-full animate-pulse [animation-delay:140ms]" />
                                    <span style={{ backgroundColor: accent }} className="w-[2px] h-1.5 rounded-full animate-pulse [animation-delay:280ms]" />
                                  </span>
                                )}
                              </div>
                              <div className="text-[10.5px] text-[#8E8E93] flex items-center gap-1.5 truncate mt-0.5">
                                <span>{track.artist}</span>
                                <span>·</span>
                                <span>{track.mood}</span>
                                <span>·</span>
                                <span className="font-mono-num text-[#C4C4CC]">{formatDurationMMSS(track.durationSec)}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {track.isUserTrack && (
                                <button
                                  type="button"
                                  onClick={() => deleteUserAudioTrack(track.id)}
                                  title={t(lang, 'remove')}
                                  className="w-7 h-7 rounded-full bg-white/[0.06] hover:bg-[#FB7185]/20 text-[#8E8E93] hover:text-[#FB7185] flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedMusic({
                                    url: track.url,
                                    title: track.isUserTrack ? track.title : `${track.title} — ${track.artist}`,
                                  });
                                  stopPreviewMusic();
                                  setMusicPickerOpen(false);
                                }}
                                className={`px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                                  isChosen
                                    ? 'bg-[#34D399] text-black'
                                    : 'bg-white/[0.09] hover:bg-white hover:text-black text-white'
                                }`}
                              >
                                {isChosen ? (lang === 'en' ? 'Selected' : 'محدّد') : lang === 'en' ? 'Select' : 'اختيار'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </StudioModalOverlay>
      )}

      {/* FULL-PAGE REPOST & QUOTE COMPOSER PAGE ("شارك لحظة أو اكتب أفكارك" + Full Original Post & Real Stats Below!) */}
      {quotingPost && (
        <form
          onSubmit={submitQuotePost}
          onClick={e => e.stopPropagation()}
          className="fixed inset-0 z-[78] bg-[#121212] text-[#F1F1F2] flex flex-col overflow-hidden"
        >
          {/* Floating Borderless Top Header */}
          <header
            style={{ paddingTop: 'max(14px, calc(env(safe-area-inset-top) + 8px))' }}
            className="shrink-0 px-4 sm:px-6 pb-3 flex items-center justify-between max-w-[760px] w-full mx-auto"
          >
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setQuotingPost(null)}
                aria-label={t(lang, 'back')}
                className="w-10 h-10 rounded-full text-white hover:bg-white/[0.08] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
              >
                {lang === 'en' ? <ArrowLeft className="w-5 h-5" /> : <ArrowRight className="w-5 h-5" />}
              </button>
              <div className="min-w-0">
                <div className="text-[15px] font-bold text-white truncate">
                  {lang === 'en' ? 'Repost' : 'إعادة النشر'}
                </div>
                <div className="text-[11px] text-[#8E8E93] truncate">
                  {lang === 'en' ? 'Write your thoughts or publish directly' : 'اكتب أفكارك واقتباسك أو انشر مباشرة'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {quotingPost.repostedByMe && !quoteDraft.trim() && (
                <button
                  type="button"
                  onClick={async () => {
                    await handleRepost(quotingPost.id);
                    setQuotingPost(null);
                  }}
                  className="h-9 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-[#FDA4AF] cursor-pointer transition-colors"
                >
                  {lang === 'en' ? 'Undo Repost' : 'إلغاء الإعادة'}
                </button>
              )}
              <button
                type="submit"
                disabled={publishingQuote}
                className="h-9 px-5 rounded-full bg-[#FE2C55] hover:bg-[#E5254B] text-white text-xs font-bold cursor-pointer disabled:opacity-40 transition-colors"
              >
                {publishingQuote
                  ? lang === 'en'
                    ? 'Publishing...'
                    : 'جارٍ النشر...'
                  : quoteDraft.trim()
                    ? lang === 'en'
                      ? 'Publish'
                      : 'نشر الاقتباس'
                    : lang === 'en'
                      ? 'Repost Now'
                      : 'نشر'}
              </button>
            </div>
          </header>

          {/* Open Spacious Composer + Full Original Post with Likes, Comments & Shares Below */}
          <div
            style={{ paddingBottom: 'calc(6rem + var(--lm-kb-offset, 0px))' }}
            className="flex-1 overflow-y-auto px-4 sm:px-6 pt-3 max-w-[760px] w-full mx-auto space-y-6"
          >
            {/* User Quote / Moment Writing Area */}
            <div className="flex items-start gap-3">
              <UserAvatar initials={user.avatarInitials} avatarUrl={user.avatarUrl} size={42} />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold text-white mb-1">{user.displayName}</div>
                <textarea
                  autoFocus
                  rows={4}
                  value={quoteDraft}
                  onChange={e => setQuoteDraft(e.target.value)}
                  placeholder={
                    lang === 'en'
                      ? 'Share a moment or write your thoughts on this post... (optional)'
                      : 'شارك اللحظة أو اكتب أفكارك واقتباسك هنا... (اختياري)'
                  }
                  className="w-full min-h-[120px] bg-transparent resize-none text-[17px] leading-[1.75] text-[#F1F1F2] placeholder:text-[#6E707D] outline-none"
                />
              </div>
            </div>

            {/* Full Original Post Preview Below — Exact Layout + Likes, Comments & Reposts Counts! */}
            <div className="rounded-3xl bg-[#181920] border border-white/[0.09] p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <UserAvatar initials={quotingPost.avatarInitials} avatarUrl={quotingPost.avatarUrl} size={38} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-sm font-bold text-white truncate">
                    <span className="truncate">{quotingPost.displayName}</span>
                    {quotingPost.verified && <VerifiedIcon />}
                  </div>
                  <div className="text-[11.5px] text-[#8E8E93] font-mono-num truncate">
                    {formatRelativeTime(quotingPost.createdAt, lang)}
                  </div>
                </div>
              </div>

              {quotingPost.content && (
                <div className="text-[14.5px] text-[#E8E8EE] leading-[1.65] whitespace-pre-wrap break-words">
                  <RichMessageText text={quotingPost.content} maxChars={600} lang={lang} />
                </div>
              )}

              {quotingPost.musicUrl && quotingPost.mediaUrls.length === 0 && (
                <div className="max-w-[320px]">
                  <SmartVoicePill
                    url={quotingPost.musicUrl}
                    transcript={quotingPost.musicTranscript}
                    title={quotingPost.musicTitle || (lang === 'en' ? 'Attached Audio · LM' : 'مقطع صوتي · LM')}
                    compact
                  />
                </div>
              )}

              {quotingPost.mediaUrls.length > 0 && (
                <div className="rounded-2xl overflow-hidden border border-white/[0.08]">
                  <MediaCollageGrid urls={quotingPost.mediaUrls} onSelect={() => {}} />
                </div>
              )}

              {quotingPost.quotedPost && renderRecursiveQuotedCard(quotingPost.quotedPost, lang, 1)}

              {/* Exact Original Post Metrics Bar (Likes + Comments + Reposts/Shares) */}
              <div className="pt-3 border-t border-white/[0.08] flex items-center gap-6 text-xs text-[#A6A7B2] flex-wrap">
                <span className="inline-flex items-center gap-1.5">
                  {resolveReaction(quotingPost.myReaction || 'love').renderIcon(16)}
                  <span className="font-mono-num font-semibold text-white">{formatCount(quotingPost.score)}</span>
                  <span>{lang === 'en' ? 'Likes' : 'إعجاب'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4 text-[#A6A7B2]" />
                  <span className="font-mono-num font-semibold text-white">{formatCount(quotingPost.commentsCount)}</span>
                  <span>{lang === 'en' ? 'Comments' : 'تعليق'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Repeat2 className="w-4 h-4 text-[#25F4EE]" />
                  <span className="font-mono-num font-semibold text-white">{formatCount(quotingPost.sharesCount)}</span>
                  <span>{lang === 'en' ? 'Reposts' : 'إعادة نشر'}</span>
                </span>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* Facebook-Style Post Reactions Breakdown Sheet */}
      {reactorsSheetPost && (
        <div
          onClick={() => setReactorsSheetPost(null)}
          className="fixed inset-0 z-[84] bg-black/65 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{ paddingBottom: 'max(18px, calc(env(safe-area-inset-bottom) + 10px))' }}
            className="w-full sm:max-w-[420px] max-h-[70vh] rounded-t-[26px] sm:rounded-[26px] bg-[#171920] border-t sm:border border-white/[0.1] flex flex-col overflow-hidden"
          >
            <div className="px-4 pt-3 pb-2.5 border-b border-white/[0.08] space-y-2.5 shrink-0">
              <div className="w-10 h-1 rounded-full bg-white/25 mx-auto sm:hidden" />
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-white">
                  {lang === 'en' ? 'Reactions' : `المتفاعلون (${reactorsList.length})`}
                </span>
                <CloseOrbButton size="sm" onClick={() => setReactorsSheetPost(null)} />
              </div>

              {/* Reaction Filter Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => setReactorsFilter('all')}
                  className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer shrink-0 ${
                    reactorsFilter === 'all' ? 'bg-white text-black' : 'bg-white/[0.06] text-[#A6A7B2] hover:text-white'
                  }`}
                >
                  الكل ({reactorsList.length})
                </button>
                {Array.from(new Set(reactorsList.map(r => r.reaction))).map(rxId => (
                  <button
                    key={rxId}
                    type="button"
                    onClick={() => setReactorsFilter(rxId)}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 ${
                      reactorsFilter === rxId ? 'bg-white text-black' : 'bg-white/[0.06] text-[#E4E4E7] hover:bg-white/[0.12]'
                    }`}
                  >
                    {resolveReaction(rxId).renderIcon(16)}
                    <span className="font-mono-num">{reactorsList.filter(r => r.reaction === rxId).length}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
              {loadingReactors ? (
                <div className="py-10 text-center text-xs text-[#8E8E93]">جارٍ التحميل...</div>
              ) : reactorsList.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#8E8E93]">لا توجد تفاعلات بعد</div>
              ) : (
                reactorsList
                  .filter(r => reactorsFilter === 'all' || r.reaction === reactorsFilter)
                  .map(r => (
                    <button
                      key={`${r.userId}_${r.reaction}`}
                      type="button"
                      onClick={() => {
                        setReactorsSheetPost(null);
                        onOpenProfile?.(r.userId);
                      }}
                      className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.05] text-start cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <UserAvatar initials={r.avatarInitials} avatarUrl={r.avatarUrl} size={36} />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate flex items-center gap-1">
                            <span>{r.displayName}</span>
                            {r.verified && <VerifiedIcon />}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0">{resolveReaction(r.reaction).renderIcon(22)}</span>
                    </button>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Smooth Scrollable Bottom Language Sheet for Comment Translation */}
      <TranslateSheetModal
        open={Boolean(translateTargetComment)}
        lang={lang}
        onClose={() => setTranslateTargetComment(null)}
        onSelectLanguage={code => {
          if (translateTargetComment) {
            translateCommentText(translateTargetComment.id, translateTargetComment.content, code);
          }
        }}
      />

      {/* Universal Discreet Content Reporting Sheet/Modal */}
      <ReportContentModal
        request={reportRequest}
        reporterId={user.id}
        lang={lang}
        onClose={() => setReportRequest(null)}
        onReported={res => {
          if (res.targetType === 'post') {
            setPosts(prev =>
              prev.map(p =>
                p.id === res.targetId
                  ? { ...p, reportsCount: res.reportsCount, isSensitive: res.isSensitive }
                  : p
              )
            );
          } else if (res.targetType === 'post_comment') {
            setCommentsByPost(prev => {
              const next = { ...prev };
              for (const pid of Object.keys(next)) {
                next[pid] = next[pid].map(c =>
                  c.id === res.targetId
                    ? { ...c, reportsCount: res.reportsCount, isSensitive: res.isSensitive }
                    : c
                );
              }
              return next;
            });
          }
        }}
      />

      {/* Full-Screen Frameless Audio Reuse Page (Portaled to document.body — ZERO Bottom Dock / Top Navbar!) */}
      {audioHubPost && audioHubPost.musicUrl && createPortal(
        <div
          dir={lang === 'en' ? 'ltr' : 'rtl'}
          className="fixed inset-0 z-[260] h-[100dvh] bg-[#0B0C10] text-white flex flex-col overflow-y-auto"
        >
          <div
            style={{ top: 'max(14px, calc(env(safe-area-inset-top) + 8px))' }}
            className="pointer-events-none sticky inset-x-0 px-4 flex items-center justify-between gap-3 z-20"
          >
            <button
              type="button"
              onClick={() => setAudioHubPost(null)}
              title={lang === 'en' ? 'Back' : 'رجوع'}
              className="pointer-events-auto p-1.5 text-white hover:text-[#25F4EE] inline-flex items-center gap-2 cursor-pointer transition-colors shrink-0"
            >
              {lang === 'ar' ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />}
              <span className="text-sm font-bold truncate">
                {lang === 'en' ? 'Sound Hub' : 'صفحة استخدام الصوت'}
              </span>
            </button>
            <span className="pointer-events-none text-[#25F4EE] text-[11px] font-bold shrink-0">
              LM Audio
            </span>
          </div>

          <div
            style={{ paddingBottom: 'max(28px, env(safe-area-inset-bottom) + 18px)' }}
            className="max-w-[640px] w-full mx-auto px-5 py-7 space-y-7 flex-1"
          >
            {/* Audio Showcase & Author Info */}
            <div className="flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#25F4EE]/20 to-[#FE2C55]/20 flex items-center justify-center text-[#25F4EE] shrink-0">
                <Music2 className="w-7 h-7" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-bold text-white truncate">
                  {audioHubPost.musicTitle || `${audioHubPost.displayName} · LM`}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    const uid = audioHubPost.userId;
                    setAudioHubPost(null);
                    onOpenProfile?.(uid);
                  }}
                  className="mt-1 flex items-center gap-2 text-xs text-[#A6A7B2] hover:text-white cursor-pointer"
                >
                  <UserAvatar initials={audioHubPost.avatarInitials} avatarUrl={audioHubPost.avatarUrl} size={20} />
                  <span>{audioHubPost.displayName}</span>
                  <span>·</span>
                  <span>
                    {posts.filter(p => p.musicUrl === audioHubPost.musicUrl).length} منشور
                  </span>
                </button>
              </div>
            </div>

            {/* Interactive Frameless Voice Player Preview */}
            <div className="py-2">
              <SmartVoicePill
                url={audioHubPost.musicUrl}
                transcript={audioHubPost.musicTranscript}
                title={audioHubPost.musicTitle || (lang === 'en' ? 'Audio Track · LM' : 'مقطع صوتي · LM')}
              />
            </div>

            {/* Primary Reuse Destination Actions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.setItem(
                      'lm_pulse_reused_audio',
                      JSON.stringify({
                        url: audioHubPost.musicUrl!,
                        title: audioHubPost.musicTitle || `${audioHubPost.displayName} · LM`,
                      })
                    );
                  } catch {
                    // ignore
                  }
                  setAudioHubPost(null);
                  onOpenVideosWithAudio?.();
                }}
                className="h-12 px-5 rounded-2xl bg-[#FE2C55] hover:bg-[#EA284E] text-white text-sm font-bold flex items-center justify-center gap-2.5 cursor-pointer transition-colors"
              >
                <Plus className="w-4 h-4" strokeWidth={2.5} />
                <span>{lang === 'en' ? 'Use Audio in Pulse' : 'استخدام الصوت في نبض'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedMusic({
                    url: audioHubPost.musicUrl!,
                    title: audioHubPost.musicTitle || `${audioHubPost.displayName} · LM`,
                  });
                  setAudioHubPost(null);
                  setComposerActive(true);
                  setComposerExpanded(true);
                }}
                className="h-12 px-5 rounded-2xl bg-white/[0.08] hover:bg-white/[0.15] text-white text-sm font-bold flex items-center justify-center gap-2.5 cursor-pointer transition-colors"
              >
                <Music className="w-4 h-4 text-[#25F4EE]" />
                <span>{lang === 'en' ? 'Use Audio in Post' : 'استخدام الصوت في منشور'}</span>
              </button>
            </div>

            {/* Other Community Posts Sharing This Audio */}
            {(() => {
              const related = posts.filter(p => p.musicUrl === audioHubPost.musicUrl && p.id !== audioHubPost.id);
              if (related.length === 0) return null;
              return (
                <div className="pt-4 border-t border-white/[0.07] space-y-3">
                  <div className="text-xs font-semibold text-[#8E8E93]">منشورات أخرى تستخدم هذا الصوت</div>
                  <div className="divide-y divide-white/[0.06]">
                    {related.slice(0, 6).map(rp => (
                      <button
                        key={rp.id}
                        type="button"
                        onClick={() => {
                          setAudioHubPost(null);
                          setDetailPostId(rp.id);
                        }}
                        className="w-full py-3 flex items-center gap-3 text-start hover:bg-white/[0.03] transition-colors cursor-pointer"
                      >
                        <UserAvatar initials={rp.avatarInitials} avatarUrl={rp.avatarUrl} size={32} />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">{rp.displayName}</div>
                          <div className="text-[11.5px] text-[#8E8E93] truncate">{rp.content || rp.musicTitle}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>,
        document.body
      )}

      {/* Full-Screen Dedicated Hashtag & Search Explore Page (Like Search Page — Paginated Videos 6+ & Posts 6+!) */}
      {activeHashtag && createPortal(
        <div
          dir={lang === 'en' ? 'ltr' : 'rtl'}
          className="fixed inset-0 z-[240] h-[100dvh] bg-[#121212] text-white flex flex-col overflow-y-auto"
        >
          {/* Floating Minimal Top Bar: Back + Live Tag Search Input + Tabs */}
          <div
            style={{ paddingTop: 'max(14px, calc(env(safe-area-inset-top) + 8px))' }}
            className="sticky top-0 z-20 bg-[#121212]/95 backdrop-blur-xl px-4 pb-3 border-b border-white/[0.07] space-y-3"
          >
            <div className="max-w-[680px] mx-auto flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onSelectHashtag?.(null)}
                title={lang === 'en' ? 'Back' : 'رجوع'}
                className="p-1.5 text-white hover:text-[#25F4EE] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
              >
                {lang === 'ar' ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />}
              </button>
              <form
                onSubmit={e => {
                  e.preventDefault();
                  const clean = hashtagSearchDraft.replace(/^#+/, '').trim();
                  if (clean) onSelectHashtag?.(clean);
                }}
                className="flex-1 h-10 rounded-full bg-[#1B1C22] border border-white/[0.1] px-3.5 flex items-center gap-2"
              >
                <Search className="w-4 h-4 text-[#8E8E93] shrink-0" />
                <input
                  value={hashtagSearchDraft}
                  onChange={e => setHashtagSearchDraft(e.target.value)}
                  placeholder="ابحث عن هاشتاج أو موضوع..."
                  className="flex-1 bg-transparent text-xs text-white placeholder:text-[#7A7A85] outline-none"
                />
              </form>
            </div>

            <div className="max-w-[680px] mx-auto flex items-center gap-5 text-[13px] font-bold">
              {[
                { id: 'all' as const, label: `الكل (${posts.length + hashtagVideos.length})` },
                { id: 'posts' as const, label: `المجتمع (${posts.length})` },
                { id: 'videos' as const, label: `الفيديوهات (${hashtagVideos.length})` },
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHashtagFilter(tab.id)}
                  className={`pb-1 relative cursor-pointer transition-colors ${
                    hashtagFilter === tab.id ? 'text-white' : 'text-[#8E8E93] hover:text-white'
                  }`}
                >
                  <span>{tab.label}</span>
                  {hashtagFilter === tab.id && (
                    <span className="absolute bottom-0 inset-x-0 h-[2px] rounded-full bg-[#FE2C55]" />
                  )}
                </button>
              ))}
            </div>
          </div>

          <div
            style={{ paddingBottom: 'max(28px, calc(env(safe-area-inset-bottom) + 18px))' }}
            className="max-w-[680px] w-full mx-auto px-4 py-5 space-y-7 flex-1"
          >
            {/* Videos Section: Shows 6 Initially -> "عرض المزيد من الفيديوهات" / "عرض جميع الفيديوهات" */}
            {(hashtagFilter === 'all' || hashtagFilter === 'videos') && hashtagVideos.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs font-bold text-[#D4D4D8]">
                  <span>الفيديوهات ({hashtagVideos.length})</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {hashtagVideos.slice(0, hashtagVisibleVideos).map(v => (
                    <div
                      key={v.id}
                      onClick={() => {
                        onSelectHashtag?.(null);
                        onOpenVideo?.(v.id);
                      }}
                      className="group relative aspect-[9/14] rounded-2xl overflow-hidden bg-[#121217] cursor-pointer"
                    >
                      {v.posterUrl ? (
                        <img
                          src={v.posterUrl}
                          alt=""
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <video src={v.videoUrl || ''} muted className="w-full h-full object-cover" />
                      )}
                      {v.isSensitive && (
                        <SensitiveMediaShield
                          compact
                          revealed={Boolean(revealedTagVideos[v.id])}
                          onReveal={() => setRevealedTagVideos(prev => ({ ...prev, [v.id]: true }))}
                        />
                      )}
                      <div className="absolute inset-x-0 bottom-0 z-20 p-2 bg-gradient-to-t from-black/90 via-black/45 to-transparent space-y-0.5 pointer-events-none">
                        <p className="text-[11px] font-medium text-white line-clamp-2 leading-snug">{v.title}</p>
                        <div className="flex items-center justify-between text-[10px] text-white/75 font-mono-num">
                          <span className="truncate">{v.displayName}</span>
                          <span className="flex items-center gap-0.5 shrink-0">
                            <Play className="w-2.5 h-2.5 fill-current text-[#FF2D55]" />
                            {formatCount(v.viewsCount)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                {hashtagVideos.length > hashtagVisibleVideos && (
                  <div className="flex items-center justify-center gap-4 pt-1 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setHashtagVisibleVideos(c => c + 6)}
                      className="text-xs font-bold text-white hover:text-[#25F4EE] cursor-pointer transition-colors"
                    >
                      عرض المزيد من الفيديوهات ({Math.min(6, hashtagVideos.length - hashtagVisibleVideos)}+)
                    </button>
                    <button
                      type="button"
                      onClick={() => setHashtagVisibleVideos(hashtagVideos.length)}
                      className="text-xs font-semibold text-[#9CA3AF] hover:text-white cursor-pointer transition-colors"
                    >
                      عرض جميع الفيديوهات ({hashtagVideos.length})
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Community Posts Section: Shows 6 Initially -> "عرض المزيد" */}
            {(hashtagFilter === 'all' || hashtagFilter === 'posts') && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-[#D4D4D8]">منشورات المجتمع ({posts.length})</div>
                {posts.length === 0 ? (
                  <EmptyState2026
                    compact
                    icon={<Search className="w-5 h-5" />}
                    title="لا توجد منشورات لهذا الوسم بعد"
                    subtitle="جرّب البحث عن وسم أو موضوع آخر أعلاه."
                  />
                ) : (
                  <div className="divide-y divide-white/[0.07]">
                    {posts.slice(0, hashtagVisiblePosts).map(hp => (
                      <div
                        key={hp.id}
                        onClick={() => {
                          onSelectHashtag?.(null);
                          openPostDetail(hp.id);
                        }}
                        className="py-3.5 space-y-2 cursor-pointer hover:bg-white/[0.02] transition-colors"
                      >
                        <div className="flex items-center gap-2 text-xs">
                          <UserAvatar initials={hp.avatarInitials} avatarUrl={hp.avatarUrl} size={28} />
                          <span className="font-semibold text-white">{hp.displayName}</span>
                          {hp.verified && <VerifiedIcon />}
                          <span className="text-[#7A7A85]">· {formatRelativeTime(hp.createdAt, lang)}</span>
                        </div>
                        {hp.content && (
                          <div className="text-[14px] text-[#E4E4E7] leading-relaxed">
                            <RichMessageText
                              text={hp.content}
                              maxChars={220}
                              lang={lang}
                              onMentionClick={onOpenProfileByUsername}
                              onHashtagClick={tag => onSelectHashtag?.(tag)}
                            />
                          </div>
                        )}
                        {hp.mediaUrls.length > 0 && (
                          <div className="rounded-xl overflow-hidden max-w-[360px]">
                            <MediaCollageGrid urls={hp.mediaUrls} onSelect={() => {}} />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {posts.length > hashtagVisiblePosts && (
                  <div className="pt-2 text-center">
                    <button
                      type="button"
                      onClick={() => setHashtagVisiblePosts(c => c + 6)}
                      className="text-xs font-bold text-white hover:text-[#25F4EE] cursor-pointer transition-colors"
                    >
                      عرض المزيد ({posts.length - hashtagVisiblePosts} متبقي)
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
