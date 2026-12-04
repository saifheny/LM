import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Search, Sparkles, Users } from 'lucide-react';
import type { Lang, LicensedMusicTrack, PostPoll, SocialPost, StoryItem, UserProfile } from '../../types';
import type { SharePayload } from '../shared/ShareSheetModal';
import { LiveTv2026Icon } from '../shared/Icons2026Pro';
import { ReportContentModal, ReportRequest } from '../shared/SensitiveShield';
import { EmptyState2026 } from '../shared/EmptyState2026';
import { api, apiGet, apiPost } from '../../lib/api';
import { useRelativeTimeTick } from '../../lib/time';
import { SocialStoriesSection } from './SocialStoriesStrip';
import { SocialAudioHubPortal, SocialAudioLibraryModal } from './SocialAudioLibraryModal';
import { SocialPostComposer } from './SocialPostComposer';
import { buildPostSharePayload, SocialPostCard } from './SocialPostCard';
import { SocialPostDetailModal } from './SocialPostDetailModal';
import { SocialExplorePage } from './SocialExplorePage';
import { SocialLightboxModal, SocialQuoteComposerModal, SocialReactorsSheet } from './SocialModals';

interface SocialViewProps {
  user: UserProfile;
  allUsers: UserProfile[];
  lang: Lang;
  lastWsEvent?: { event: string; payload: unknown; seq?: number } | null;
  activeHashtag?: string | null;
  focusedPostId?: string | null;
  injectedAudio?: { key: number; url: string; title: string } | null;
  onConsumedInjectedAudio?: () => void;
  onClearFocusedPost?: () => void;
  onSelectHashtag?: (tag: string | null) => void;
  onOpenProfile?: (userId: string) => void;
  onOpenProfileByUsername?: (username: string) => void;
  onMessageUser?: (userId: string) => void;
  onOpenVideo?: (videoId: string) => void;
  onOpenVideosWithAudio?: () => void;
  onOpenLive?: () => void;
  onOpenSmartSearch?: () => void;
  onShare?: (payload: SharePayload) => void;
}

export function SocialView({
  user,
  allUsers,
  lang,
  lastWsEvent,
  activeHashtag = null,
  focusedPostId,
  injectedAudio = null,
  onConsumedInjectedAudio,
  onClearFocusedPost,
  onSelectHashtag,
  onOpenProfile,
  onOpenProfileByUsername,
  onMessageUser,
  onOpenVideo,
  onOpenVideosWithAudio,
  onOpenLive,
  onOpenSmartSearch,
  onShare,
}: SocialViewProps) {
  useRelativeTimeTick(30_000);

  const [stories, setStories] = useState<StoryItem[]>([]);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedMode, setFeedMode] = useState<'for_you' | 'following' | 'top'>('for_you');
  const [hasPendingNewPosts, setHasPendingNewPosts] = useState(false);
  const [sessionNewPostIds, setSessionNewPostIds] = useState<string[]>([]);
  const [followingIds, setFollowingIds] = useState<Record<string, boolean>>({});
  const [revealedSensitivePosts, setRevealedSensitivePosts] = useState<Record<string, boolean>>({});
  const [trendingHashtags, setTrendingHashtags] = useState<string[]>(['#LM', '#القاهرة', '#تصوير', '#تقنية', '#مباشر']);
  const [nextBeforeRowId, setNextBeforeRowId] = useState<number | null>(null);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [loadingMorePosts, setLoadingMorePosts] = useState(false);

  const [musicLibrary, setMusicLibrary] = useState<LicensedMusicTrack[]>([]);
  const [selectedMusic, setSelectedMusic] = useState<{ url: string; title: string } | null>(null);
  const [previewingMusicUrl, setPreviewingMusicUrl] = useState<string | null>(null);
  const [playingPostMusicId, setPlayingPostMusicId] = useState<string | null>(null);
  const [showMusicPicker, setShowMusicPicker] = useState(false);
  const [audioHubPost, setAudioHubPost] = useState<SocialPost | null>(null);

  const [expandedComposer, setExpandedComposer] = useState(false);
  const [injectedMedia, setInjectedMedia] = useState<{ key: number; url: string } | null>(null);
  const [uploadErrMsg, setUploadErrMsg] = useState<string | null>(null);

  const [detailPostId, setDetailPostId] = useState<string | null>(focusedPostId || null);
  const [detailFocusCommentId, setDetailFocusCommentId] = useState<string | null>(null);
  const [detailInitialAiMode, setDetailInitialAiMode] = useState(false);
  const [justPublishedPostId, setJustPublishedPostId] = useState<string | null>(null);
  const [detailFallbackPost, setDetailFallbackPost] = useState<SocialPost | null>(null);
  const [editSignalMap, setEditSignalMap] = useState<Record<string, number>>({});

  const [quotePost, setQuotePost] = useState<SocialPost | null>(null);
  const [reactorsPost, setReactorsPost] = useState<SocialPost | null>(null);
  const [lightbox, setLightbox] = useState<{
    urls: string[];
    index: number;
    caption: string;
    author: string;
  } | null>(null);
  const [reportRequest, setReportRequest] = useState<ReportRequest | null>(null);

  const postMusicAudioRef = useRef<HTMLAudioElement | null>(null);
  const inlineTabsRef = useRef<HTMLDivElement | null>(null);
  const [tabsFloating, setTabsFloating] = useState(false);

  useEffect(() => {
    const el = inlineTabsRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      entries => {
        const entry = entries[0];
        if (!entry) return;
        setTabsFloating(!entry.isIntersecting && entry.boundingClientRect.top < 12);
      },
      { threshold: 0 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [activeHashtag]);

  const selectFeedModeAndScrollTop = useCallback((mode: 'for_you' | 'following' | 'top') => {
    setFeedMode(mode);
    const scrollHost = inlineTabsRef.current?.closest('main');
    scrollHost?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const showUploadError = useCallback((err: unknown) => {
    const msg =
      err instanceof Error ? err.message : typeof err === 'string' ? err : 'حدث خطأ أثناء تنفيذ العملية.';
    setUploadErrMsg(msg);
  }, []);

  useEffect(() => {
    if (!uploadErrMsg) return;
    const t = window.setTimeout(() => setUploadErrMsg(null), 5000);
    return () => window.clearTimeout(t);
  }, [uploadErrMsg]);

  const stopAllAudio = useCallback(() => {
    if (postMusicAudioRef.current) {
      try {
        postMusicAudioRef.current.pause();
        postMusicAudioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
      postMusicAudioRef.current = null;
    }
    setPreviewingMusicUrl(null);
    setPlayingPostMusicId(null);
  }, []);

  useEffect(() => () => stopAllAudio(), [stopAllAudio]);

  useEffect(() => {
    if (!injectedAudio) return;
    setSelectedMusic({ url: injectedAudio.url, title: injectedAudio.title });
    setExpandedComposer(true);
    onConsumedInjectedAudio?.();
  }, [injectedAudio, onConsumedInjectedAudio]);

  useEffect(() => {
    const onQuickCreate = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tab?: string }>).detail;
      if (detail?.tab === 'social' || detail?.tab === 'settings') {
        setExpandedComposer(true);
      }
    };
    window.addEventListener('lm:quick-create', onQuickCreate);
    const onFollowChanged = (e: Event) => {
      const det = (e as CustomEvent<{ userId?: string; following?: boolean }>).detail;
      if (det?.userId) {
        setFollowingIds(prev => ({ ...prev, [det.userId!]: Boolean(det.following) }));
      }
    };
    window.addEventListener('lm:follow-changed', onFollowChanged);
    return () => {
      window.removeEventListener('lm:quick-create', onQuickCreate);
      window.removeEventListener('lm:follow-changed', onFollowChanged);
    };
  }, []);

  const loadFeed = useCallback(async () => {
    try {
      const [pRes, sRes] = await Promise.all([
        apiGet<{ ok: boolean; posts: SocialPost[]; hasMore?: boolean; nextBeforeRowId?: number | null }>(
          `/api/posts?userId=${encodeURIComponent(user.id)}&limit=20`
        ),
        apiGet<{ ok: boolean; stories: StoryItem[] }>('/api/stories'),
      ]);
      setPosts(pRes.posts || []);
      setHasMorePosts(Boolean(pRes.hasMore));
      setNextBeforeRowId(typeof pRes.nextBeforeRowId === 'number' ? pRes.nextBeforeRowId : null);
      setStories(sRes.stories || []);
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, [user.id]);

  const loadMorePosts = useCallback(async () => {
    if (loadingMorePosts || !hasMorePosts || !nextBeforeRowId) return;
    setLoadingMorePosts(true);
    try {
      const res = await apiGet<{ ok: boolean; posts: SocialPost[]; hasMore?: boolean; nextBeforeRowId?: number | null }>(
        `/api/posts?userId=${encodeURIComponent(user.id)}&limit=20&beforeRowId=${nextBeforeRowId}`
      );
      setPosts(prev => {
        const seen = new Set(prev.map(p => p.id));
        const extra = (res.posts || []).filter(p => !seen.has(p.id));
        return [...prev, ...extra];
      });
      setHasMorePosts(Boolean(res.hasMore));
      setNextBeforeRowId(typeof res.nextBeforeRowId === 'number' ? res.nextBeforeRowId : null);
    } catch {
      // ignore
    } finally {
      setLoadingMorePosts(false);
    }
  }, [loadingMorePosts, hasMorePosts, nextBeforeRowId, user.id]);

  const loadMeta = useCallback(async () => {
    try {
      const [mRes, hRes, profRes] = await Promise.all([
        apiGet<{ ok: boolean; tracks: LicensedMusicTrack[] }>('/api/music/library'),
        apiGet<{ ok: boolean; hashtags: string[] }>('/api/hashtags/trending'),
        apiGet<{ ok: boolean; followingList?: Array<{ id: string }> }>(
          `/api/users/${encodeURIComponent(user.id)}/profile?viewerId=${encodeURIComponent(user.id)}`
        ),
      ]);
      setMusicLibrary(mRes.tracks || []);
      if (hRes.hashtags?.length) setTrendingHashtags(hRes.hashtags.slice(0, 5));
      const fMap: Record<string, boolean> = {};
      for (const u of profRes.followingList || []) {
        fMap[u.id] = true;
      }
      setFollowingIds(fMap);
    } catch {
      // ignore meta error
    }
  }, [user.id]);

  useEffect(() => {
    setLoading(true);
    void loadFeed();
    void loadMeta();
  }, [loadFeed, loadMeta]);

  // Listen to global mobile pull-to-refresh dispatched by AppShell
  useEffect(() => {
    const onPullRefresh = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tab?: string }>).detail;
      if (!detail?.tab || detail.tab === 'social') {
        setHasPendingNewPosts(false);
        void loadFeed();
        void loadMeta();
      }
    };
    window.addEventListener('lm:pull-refresh', onPullRefresh);
    return () => window.removeEventListener('lm:pull-refresh', onPullRefresh);
  }, [loadFeed, loadMeta]);

  // Sync externally focused post (from notifications or profile)
  useEffect(() => {
    if (focusedPostId) {
      setDetailPostId(focusedPostId);
      setDetailFocusCommentId(null);
    }
  }, [focusedPostId]);

  // Real-time WebSocket feed & story sync
  useEffect(() => {
    if (!lastWsEvent) return;
    const ev = lastWsEvent.event;
    const payload = (lastWsEvent.payload || {}) as {
      id?: string;
      userId?: string;
      deleted?: boolean;
      targetType?: string;
      targetId?: string;
      reportsCount?: number;
      isSensitive?: boolean;
    };

    if (ev === 'social:new_post') {
      if (payload.deleted || payload.userId === user.id || detailPostId) {
        void loadFeed();
      } else {
        setHasPendingNewPosts(true);
      }
    } else if (ev === 'story:new') {
      apiGet<{ ok: boolean; stories: StoryItem[] }>('/api/stories')
        .then(r => setStories(r.stories || []))
        .catch(() => {});
    } else if (ev === 'content:reported' && payload.targetType === 'post' && payload.targetId) {
      setPosts(prev =>
        prev.map(p =>
          p.id === payload.targetId
            ? { ...p, reportsCount: payload.reportsCount, isSensitive: Boolean(payload.isSensitive) }
            : p
        )
      );
    }
  }, [lastWsEvent, loadFeed, user.id, detailPostId]);

  const handleTogglePreviewTrack = useCallback(
    (url: string) => {
      if (previewingMusicUrl === url) {
        stopAllAudio();
        return;
      }
      stopAllAudio();
      const audio = new Audio(url);
      audio.loop = true;
      audio.onended = () => setPreviewingMusicUrl(null);
      postMusicAudioRef.current = audio;
      setPreviewingMusicUrl(url);
      void audio.play().catch(() => {});
    },
    [previewingMusicUrl, stopAllAudio]
  );

  const handleTogglePostMusic = useCallback(
    (postId: string, musicUrl: string) => {
      if (playingPostMusicId === postId) {
        stopAllAudio();
        return;
      }
      stopAllAudio();
      const audio = new Audio(musicUrl);
      audio.loop = true;
      audio.onended = () => setPlayingPostMusicId(null);
      audio.onerror = () => setPlayingPostMusicId(null);
      postMusicAudioRef.current = audio;
      setPlayingPostMusicId(postId);
      void audio.play().catch(() => {
        setPlayingPostMusicId(null);
      });
    },
    [playingPostMusicId, stopAllAudio]
  );

  const handleRevealSensitive = useCallback((postId: string) => {
    setRevealedSensitivePosts(prev => ({ ...prev, [postId]: true }));
  }, []);

  const handleToggleFollow = useCallback(
    async (authorId: string) => {
      const prevState = Boolean(followingIds[authorId]);
      setFollowingIds(prev => ({ ...prev, [authorId]: !prevState }));
      try {
        const res = await apiPost<{ ok: boolean; following: boolean }>(
          `/api/users/${encodeURIComponent(authorId)}/follow`,
          { followerId: user.id }
        );
        setFollowingIds(prev => ({ ...prev, [authorId]: Boolean(res.following) }));
        window.dispatchEvent(
          new CustomEvent('lm:follow-changed', { detail: { userId: authorId, following: Boolean(res.following) } })
        );
      } catch {
        setFollowingIds(prev => ({ ...prev, [authorId]: prevState }));
      }
    },
    [followingIds, user.id]
  );

  const handleToggleSave = useCallback(
    async (postId: string) => {
      setPosts(prev => prev.map(p => (p.id === postId ? { ...p, savedByMe: !p.savedByMe } : p)));
      setDetailFallbackPost(prev => (prev && prev.id === postId ? { ...prev, savedByMe: !prev.savedByMe } : prev));
      try {
        const res = await apiPost<{ ok: boolean; saved: boolean }>(`/api/posts/${postId}/save`, { userId: user.id });
        setPosts(prev => prev.map(p => (p.id === postId ? { ...p, savedByMe: res.saved } : p)));
        setDetailFallbackPost(prev => (prev && prev.id === postId ? { ...prev, savedByMe: res.saved } : prev));
      } catch {
        // ignore transient error
      }
    },
    [user.id]
  );

  const handleReact = useCallback(
    async (postId: string, reactionId: string, forceSet = false) => {
      try {
        const res = await apiPost<{
          ok: boolean;
          reactions: Record<string, number>;
          myReaction: string | null;
          score: number;
          likesCount?: number;
        }>(`/api/posts/${postId}/react`, {
          userId: user.id,
          reaction: reactionId,
          forceSet,
        });
        const patchPost = (p: SocialPost): SocialPost => ({
          ...p,
          reactions: res.reactions,
          myReaction: res.myReaction,
          score: res.score,
          likesCount: typeof res.likesCount === 'number' ? res.likesCount : res.score,
          likedByMe: Boolean(res.myReaction),
        });
        setPosts(prev => prev.map(p => (p.id === postId ? patchPost(p) : p)));
        setDetailFallbackPost(prev => (prev && prev.id === postId ? patchPost(prev) : prev));
      } catch (err) {
        showUploadError(err);
      }
    },
    [user.id, showUploadError]
  );

  const handlePollVote = useCallback(
    async (postId: string, optionId: string) => {
      try {
        const res = await apiPost<{ ok: boolean; poll: PostPoll }>(`/api/posts/${postId}/poll-vote`, {
          userId: user.id,
          optionId,
        });
        setPosts(prev => prev.map(p => (p.id === postId ? { ...p, poll: res.poll } : p)));
        setDetailFallbackPost(prev => (prev && prev.id === postId ? { ...prev, poll: res.poll } : prev));
      } catch (err) {
        showUploadError(err);
      }
    },
    [user.id, showUploadError]
  );

  const handleRepost = useCallback(
    async (postId: string) => {
      try {
        const res = await apiPost<{ ok: boolean; reposted: boolean; sharesCount: number }>(
          `/api/posts/${postId}/repost`,
          { userId: user.id }
        );
        setPosts(prev =>
          prev.map(p =>
            p.id === postId
              ? { ...p, repostedByMe: res.reposted, sharesCount: res.sharesCount }
              : p
          )
        );
        setDetailFallbackPost(prev =>
          prev && prev.id === postId ? { ...prev, repostedByMe: res.reposted, sharesCount: res.sharesCount } : prev
        );
        void loadFeed();
      } catch (err) {
        showUploadError(err);
      }
    },
    [user.id, loadFeed, showUploadError]
  );

  const handleSavePostEdit = useCallback(
    async (postId: string, content: string) => {
      const clean = content.trim();
      await api(`/api/posts/${postId}`, {
        method: 'PATCH',
        body: JSON.stringify({ userId: user.id, content: clean }),
      });
      setPosts(prev => prev.map(p => (p.id === postId ? { ...p, content: clean, isEdited: true } : p)));
      setDetailFallbackPost(prev =>
        prev && prev.id === postId ? { ...prev, content: clean, isEdited: true } : prev
      );
    },
    [user.id]
  );

  const handleDeletePost = useCallback(
    async (postId: string) => {
      try {
        await api(`/api/posts/${postId}?userId=${encodeURIComponent(user.id)}`, { method: 'DELETE' });
        setPosts(prev => prev.filter(p => p.id !== postId));
        if (detailPostId === postId) {
          setDetailPostId(null);
          setDetailFallbackPost(null);
          onClearFocusedPost?.();
        }
      } catch (err) {
        showUploadError(err);
      }
    },
    [user.id, detailPostId, onClearFocusedPost, showUploadError]
  );

  const handleOpenDetail = useCallback((postId: string, focusCommentId?: string, startWithAi = false) => {
    setDetailFocusCommentId(focusCommentId || null);
    setDetailInitialAiMode(Boolean(startWithAi));
    setDetailPostId(postId);
  }, []);

  const handleCloseDetail = useCallback(() => {
    setDetailPostId(null);
    setDetailFocusCommentId(null);
    setDetailInitialAiMode(false);
    setDetailFallbackPost(null);
    onClearFocusedPost?.();
  }, [onClearFocusedPost]);

  const handleCommentsCountChange = useCallback((postId: string, count: number) => {
    setPosts(prev => prev.map(p => (p.id === postId ? { ...p, commentsCount: count } : p)));
    setDetailFallbackPost(prev => (prev && prev.id === postId ? { ...prev, commentsCount: count } : prev));
  }, []);

  const handleSharePost = useCallback(
    (post: SocialPost) => {
      const payload = buildPostSharePayload(post, nextCount => {
        setPosts(prev => prev.map(p => (p.id === post.id ? { ...p, sharesCount: nextCount } : p)));
      });
      if (post.userId !== user.id && !post.isAiAccount) {
        payload.onReport = () => setReportRequest({ targetType: 'post', targetId: post.id, label: 'هذا المنشور' });
      }
      onShare?.(payload);
    },
    [onShare, user.id]
  );

  const handleUsePhotoFromLightbox = useCallback((url: string) => {
    setInjectedMedia({ key: Date.now(), url });
    setExpandedComposer(true);
  }, []);

  const handlePostPublished = useCallback(
    async (createdId?: string) => {
      setSelectedMusic(null);
      stopAllAudio();
      setFeedMode('for_you');
      if (createdId) {
        setSessionNewPostIds(prev => [createdId, ...prev.filter(id => id !== createdId)]);
        setJustPublishedPostId(createdId);
      }
      await loadFeed();
      void loadMeta();
      if (createdId) {
        window.setTimeout(() => {
          const el = document.getElementById(`social-post-${createdId}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          } else {
            const mainEl = document.querySelector('main');
            if (mainEl) mainEl.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }, 90);
        window.setTimeout(() => {
          setJustPublishedPostId(cur => (cur === createdId ? null : cur));
        }, 2600);
      }
    },
    [loadFeed, loadMeta, stopAllAudio]
  );

  const handleUseAudioInPost = useCallback((music: { url: string; title: string }) => {
    setSelectedMusic(music);
    setExpandedComposer(true);
  }, []);

  const orderedPosts = useMemo(() => {
    let list = [...posts];
    if (feedMode === 'following') {
      const fl = list.filter(p => p.userId === user.id || Boolean(followingIds[p.userId]));
      list = fl.length > 0 ? fl : list;
    } else if (feedMode === 'top') {
      list.sort((a, b) => b.score + b.commentsCount * 2 - (a.score + a.commentsCount * 2));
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
  }, [posts, feedMode, user.id, followingIds, sessionNewPostIds, focusedPostId]);

  const detailPost = useMemo(() => {
    if (!detailPostId) return null;
    return posts.find(p => p.id === detailPostId) || (detailFallbackPost?.id === detailPostId ? detailFallbackPost : null);
  }, [detailPostId, posts, detailFallbackPost]);

  return (
    <div className="lm-surface-canvas min-h-full w-full max-w-full overflow-x-clip text-[var(--lm-text)]">
      {/* Fixed Containerless TikTok-Style Floating Header when scrolled past inline bar */}
      {!activeHashtag && tabsFloating && (
        <div
          style={{ paddingTop: 'max(10px, env(safe-area-inset-top))' }}
          className="pointer-events-none fixed top-0 inset-x-0 md:ps-[224px] z-30 pb-3 px-4 bg-gradient-to-b from-[var(--lm-bg)] via-[color-mix(in_srgb,var(--lm-bg)_75%,transparent)] to-transparent"
        >
          <div className="max-w-[620px] mx-auto flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onOpenLive?.()}
              aria-label={lang === 'en' ? 'Live' : 'مباشر'}
              title={lang === 'en' ? 'Live' : 'البث المباشر'}
              className="pointer-events-auto text-white hover:text-[#25F4EE] cursor-pointer p-1 bg-transparent"
            >
              <LiveTv2026Icon className="w-[24px] h-[24px]" />
            </button>

            <div className="pointer-events-auto inline-flex items-center gap-4 sm:gap-5 py-0.5">
              {[
                { id: 'for_you' as const, ar: 'لك', en: 'For You' },
                { id: 'following' as const, ar: 'المتابَعون', en: 'Following' },
                { id: 'top' as const, ar: 'الأكثر تفاعلًا', en: 'Trending' },
              ].map(tab => {
                const active = feedMode === tab.id;
                return (
                  <button
                    key={`fl_${tab.id}`}
                    type="button"
                    onClick={() => selectFeedModeAndScrollTop(tab.id)}
                    className={`py-0.5 text-[13px] font-bold relative cursor-pointer transition-colors ${
                      active ? 'text-white' : 'text-[#8E8E93] hover:text-white'
                    }`}
                  >
                    <span>{lang === 'ar' ? tab.ar : tab.en}</span>
                    {active && <span className="absolute -bottom-1 inset-x-0 h-[2px] rounded-full bg-[#FE2C55]" />}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => onOpenSmartSearch?.()}
              aria-label={lang === 'en' ? 'Search' : 'بحث'}
              title={lang === 'en' ? 'Search' : 'بحث ذكي'}
              className="pointer-events-auto text-white hover:text-[#25F4EE] cursor-pointer p-1 bg-transparent"
            >
              <Search className="w-[21px] h-[21px]" strokeWidth={2.1} />
            </button>
          </div>
        </div>
      )}

      {/* Seamless Borderless Feed Column (ZERO Outer Card Containers, generous bottom clearance for Scroll-Top pill) */}
      <div className="max-w-[620px] w-full mx-auto min-h-full px-1 sm:px-0 pb-24 overflow-x-clip">
        {uploadErrMsg && (
          <div className="mx-3 mt-2 px-4 py-2.5 rounded-2xl bg-[#FE2C55]/15 border border-[#FE2C55]/35 text-xs text-[#FDA4AF] flex items-center justify-between gap-2">
            <span>{uploadErrMsg}</span>
            <button
              type="button"
              onClick={() => setUploadErrMsg(null)}
              className="text-white/80 hover:text-white underline cursor-pointer shrink-0"
            >
              إغلاق
            </button>
          </div>
        )}

        {/* Stories Strip: Clean Borderless Avatars */}
        <SocialStoriesSection
          user={user}
          lang={lang}
          stories={stories}
          onStoriesChange={setStories}
          onReloadFeed={loadFeed}
          onUploadError={showUploadError}
          onOpenProfile={onOpenProfile}
          onOpenProfileByUsername={onOpenProfileByUsername}
          onSelectHashtag={onSelectHashtag}
          onMessageUser={onMessageUser}
        />

        {/* Borderless Post Composer (Inline & Full-Screen Expanded) */}
        <SocialPostComposer
          user={user}
          allUsers={allUsers}
          lang={lang}
          trendingHashtags={trendingHashtags}
          selectedMusic={selectedMusic}
          previewingMusicUrl={previewingMusicUrl}
          expanded={expandedComposer}
          injectedMedia={injectedMedia}
          onExpandedChange={setExpandedComposer}
          onClearSelectedMusic={() => setSelectedMusic(null)}
          onTogglePreviewTrack={handleTogglePreviewTrack}
          onOpenMusicPicker={() => setShowMusicPicker(true)}
          onUploadError={showUploadError}
          onOpenProfile={onOpenProfile}
          onPostPublished={handlePostPublished}
        />

        {/* Inline TikTok-Layout Header Bar: LIVE TV (Right/Start) | لك · المتابَعون · الأكثر تفاعلًا | Search (Left/End) */}
        {!activeHashtag && (
          <div ref={inlineTabsRef} className="px-3.5 py-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onOpenLive?.()}
              aria-label={lang === 'en' ? 'Live' : 'مباشر'}
              title={lang === 'en' ? 'Live' : 'البث المباشر'}
              className="text-[#E4E4E7] hover:text-white cursor-pointer p-1 bg-transparent shrink-0"
            >
              <LiveTv2026Icon className="w-[23px] h-[23px]" />
            </button>

            <div className="inline-flex items-center gap-4 sm:gap-5 py-1">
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
                    onClick={() => selectFeedModeAndScrollTop(tab.id)}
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

            <button
              type="button"
              onClick={() => onOpenSmartSearch?.()}
              aria-label={lang === 'en' ? 'Search' : 'بحث'}
              title={lang === 'en' ? 'Search' : 'بحث ذكي'}
              className="text-[#E4E4E7] hover:text-white cursor-pointer p-1 bg-transparent shrink-0"
            >
              <Search className="w-[21px] h-[21px]" strokeWidth={2.1} />
            </button>
          </div>
        )}

        {/* Open Borderless Feed (ZERO Outer Container Box!) */}
        <div className="divide-y divide-white/[0.08]">
          {loading && posts.length === 0 ? (
            <div className="px-4 py-6 space-y-5 animate-pulse">
              {[1, 2, 3].map(n => (
                <div key={n} className="space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-white/[0.08]" />
                    <div className="space-y-1.5 flex-1">
                      <div className="h-3 w-32 rounded-full bg-white/[0.09]" />
                      <div className="h-2.5 w-20 rounded-full bg-white/[0.06]" />
                    </div>
                  </div>
                  <div className="h-14 rounded-2xl bg-white/[0.06]" />
                </div>
              ))}
            </div>
          ) : orderedPosts.length === 0 ? (
            <EmptyState2026
              icon={feedMode === 'following' ? <Users className="w-6 h-6" /> : <Sparkles className="w-6 h-6" />}
              title={
                feedMode === 'following'
                  ? lang === 'en'
                    ? 'No posts from followed accounts yet'
                    : 'لا توجد منشورات من الحسابات التي تتابعها بعد'
                  : lang === 'en'
                    ? 'No posts yet'
                    : 'لا توجد منشورات بعد'
              }
              subtitle={
                feedMode === 'following'
                  ? lang === 'en'
                    ? 'Follow creators in For You to see their updates here.'
                    : 'تابع بعض المبدعين لتظهر منشوراتهم هنا.'
                  : lang === 'en'
                    ? 'Publish the first post above!'
                    : 'شارك أول منشور في المجتمع من الصندوق بالأعلى.'
              }
            />
          ) : (
            orderedPosts.map(p => (
              <div
                key={p.id}
                id={`social-post-${p.id}`}
                className={
                  justPublishedPostId === p.id
                    ? 'bg-[#25F4EE]/[0.04] ring-1 ring-[#25F4EE]/35 rounded-2xl transition-all duration-500'
                    : ''
                }
              >
                <SocialPostCard
                  post={p}
                  currentUserId={user.id}
                  lang={lang}
                  isFollowingAuthor={Boolean(followingIds[p.userId])}
                  isMusicPlaying={playingPostMusicId === p.id}
                  isSensitiveRevealed={Boolean(revealedSensitivePosts[p.id])}
                  startEditSignal={editSignalMap[p.id] || 0}
                  onRevealSensitive={handleRevealSensitive}
                  onToggleFollow={handleToggleFollow}
                  onToggleSave={handleToggleSave}
                  onReact={handleReact}
                  onPollVote={handlePollVote}
                  onSaveEdit={handleSavePostEdit}
                  onDelete={handleDeletePost}
                  onOpenDetail={handleOpenDetail}
                  onOpenQuote={setQuotePost}
                  onOpenReactors={setReactorsPost}
                  onOpenAudioHub={setAudioHubPost}
                  onToggleMusic={handleTogglePostMusic}
                  onOpenLightbox={setLightbox}
                  onSharePost={handleSharePost}
                  onOpenProfile={onOpenProfile}
                  onOpenProfileByUsername={onOpenProfileByUsername}
                  onSelectHashtag={onSelectHashtag}
                />
              </div>
            ))
          )}
          {hasMorePosts && (
            <div className="py-4 flex justify-center">
              <button
                type="button"
                disabled={loadingMorePosts}
                onClick={() => void loadMorePosts()}
                className="px-5 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-[#E4E4E7] cursor-pointer disabled:opacity-50 transition-colors"
              >
                {loadingMorePosts
                  ? lang === 'en'
                    ? 'Loading...'
                    : 'جاري التحميل...'
                  : lang === 'en'
                    ? 'Load older posts'
                    : 'عرض منشورات أقدم'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Isolated Sub-Views & Modals */}
      <SocialPostDetailModal
        post={detailPost}
        postId={detailPostId}
        user={user}
        lang={lang}
        focusCommentId={detailFocusCommentId}
        initialAiMode={detailInitialAiMode}
        lastWsEvent={lastWsEvent}
        isFollowingAuthor={Boolean(detailPost && followingIds[detailPost.userId])}
        isMusicPlaying={Boolean(detailPost && playingPostMusicId === detailPost.id)}
        isSensitiveRevealed={Boolean(detailPost && revealedSensitivePosts[detailPost.id])}
        onClose={handleCloseDetail}
        onRevealSensitive={handleRevealSensitive}
        onToggleFollow={handleToggleFollow}
        onToggleSave={handleToggleSave}
        onReact={handleReact}
        onPollVote={handlePollVote}
        onOpenQuote={setQuotePost}
        onOpenReactors={setReactorsPost}
        onOpenAudioHub={setAudioHubPost}
        onToggleMusic={handleTogglePostMusic}
        onOpenLightbox={setLightbox}
        onSharePost={handleSharePost}
        onEditPost={p => {
          setEditSignalMap(prev => ({ ...prev, [p.id]: (prev[p.id] || 0) + 1 }));
        }}
        onDeletePost={handleDeletePost}
        onCommentsCountChange={handleCommentsCountChange}
        onUploadError={showUploadError}
        onOpenProfile={onOpenProfile}
        onOpenProfileByUsername={onOpenProfileByUsername}
        onSelectHashtag={onSelectHashtag}
      />

      <SocialAudioLibraryModal
        open={showMusicPicker}
        user={user}
        lang={lang}
        musicLibrary={musicLibrary}
        selectedMusic={selectedMusic}
        previewingMusicUrl={previewingMusicUrl}
        onClose={() => {
          setShowMusicPicker(false);
          stopAllAudio();
        }}
        onMusicLibraryChange={setMusicLibrary}
        onSelectMusic={setSelectedMusic}
        onTogglePreviewTrack={handleTogglePreviewTrack}
        onStopPreviewMusic={stopAllAudio}
        onUploadError={showUploadError}
      />

      <SocialAudioHubPortal
        audioHubPost={audioHubPost}
        posts={posts}
        lang={lang}
        onClose={() => setAudioHubPost(null)}
        onOpenProfile={onOpenProfile}
        onOpenVideosWithAudio={onOpenVideosWithAudio}
        onUseAudioInPost={handleUseAudioInPost}
        onOpenPostDetail={handleOpenDetail}
      />

      <SocialLightboxModal
        lightbox={lightbox}
        lang={lang}
        onClose={() => setLightbox(null)}
        onIndexChange={idx => setLightbox(cur => (cur ? { ...cur, index: idx } : null))}
        onUsePhoto={handleUsePhotoFromLightbox}
      />

      <SocialQuoteComposerModal
        post={quotePost}
        user={user}
        lang={lang}
        onClose={() => setQuotePost(null)}
        onRepost={handleRepost}
        onUploadError={showUploadError}
        onQuotePublished={loadFeed}
      />

      <SocialReactorsSheet
        post={reactorsPost}
        lang={lang}
        onClose={() => setReactorsPost(null)}
        onOpenProfile={onOpenProfile}
      />

      <SocialExplorePage
        activeHashtag={activeHashtag}
        userId={user.id}
        lang={lang}
        onSelectHashtag={tag => onSelectHashtag?.(tag)}
        onOpenVideo={onOpenVideo}
        onOpenPostDetail={p => {
          setDetailFallbackPost(p);
          handleOpenDetail(p.id);
        }}
        onOpenProfile={onOpenProfile}
        onOpenProfileByUsername={onOpenProfileByUsername}
      />

      <ReportContentModal
        request={reportRequest}
        reporterId={user.id}
        lang={lang}
        onClose={() => setReportRequest(null)}
        onReported={res => {
          if (res.targetType === 'post') {
            setPosts(prev =>
              prev.map(p =>
                p.id === res.targetId ? { ...p, reportsCount: res.reportsCount, isSensitive: res.isSensitive } : p
              )
            );
          }
        }}
      />
    </div>
  );
}
