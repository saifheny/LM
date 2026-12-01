import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Sparkles, Users } from 'lucide-react';
import type { Lang, LicensedMusicTrack, PostPoll, SocialPost, StoryItem, UserProfile } from '../../types';
import type { SharePayload } from '../shared/ShareSheetModal';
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
  onClearFocusedPost?: () => void;
  onSelectHashtag?: (tag: string | null) => void;
  onOpenProfile?: (userId: string) => void;
  onOpenProfileByUsername?: (username: string) => void;
  onMessageUser?: (userId: string) => void;
  onOpenVideo?: (videoId: string) => void;
  onOpenVideosWithAudio?: () => void;
  onShare?: (payload: SharePayload) => void;
}

const FEED_PAGE_SIZE = 16;

export function SocialView({
  user,
  allUsers,
  lang,
  lastWsEvent,
  activeHashtag = null,
  focusedPostId,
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

  const [stories, setStories] = useState<StoryItem[]>([]);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedTab, setFeedTab] = useState<'all' | 'following'>('all');
  const [visibleCount, setVisibleCount] = useState(FEED_PAGE_SIZE);
  const [followingIds, setFollowingIds] = useState<Record<string, boolean>>({});
  const [revealedSensitivePosts, setRevealedSensitivePosts] = useState<Record<string, boolean>>({});
  const [trendingHashtags, setTrendingHashtags] = useState<string[]>([]);

  const [musicLibrary, setMusicLibrary] = useState<LicensedMusicTrack[]>([]);
  const [selectedMusic, setSelectedMusic] = useState<{ url: string; title: string } | null>(null);
  const [previewingMusicUrl, setPreviewingMusicUrl] = useState<string | null>(null);
  const [playingPostMusicId, setPlayingPostMusicId] = useState<string | null>(null);
  const [showMusicPicker, setShowMusicPicker] = useState(false);
  const [audioHubPost, setAudioHubPost] = useState<SocialPost | null>(null);

  const [expandedComposer, setExpandedComposer] = useState(false);
  const [injectedMedia, setInjectedMedia] = useState<{ key: number; url: string } | null>(null);
  const [uploadErrMsg, setUploadErrMsg] = useState<string | null>(null);

  const [detailPostId, setDetailPostId] = useState<string | null>(null);
  const [detailFocusCommentId, setDetailFocusCommentId] = useState<string | null>(null);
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

  const loadFeed = useCallback(async () => {
    try {
      const [pRes, sRes] = await Promise.all([
        apiGet<{ ok: boolean; posts: SocialPost[] }>(`/api/posts?userId=${encodeURIComponent(user.id)}`),
        apiGet<{ ok: boolean; stories: StoryItem[] }>('/api/stories'),
      ]);
      setPosts(pRes.posts || []);
      setStories(sRes.stories || []);
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, [user.id]);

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
      setTrendingHashtags(hRes.hashtags || []);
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
      targetType?: string;
      targetId?: string;
      reportsCount?: number;
      isSensitive?: boolean;
    };

    if (ev === 'social:new_post') {
      void loadFeed();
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
  }, [lastWsEvent, loadFeed]);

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
      postMusicAudioRef.current = audio;
      setPlayingPostMusicId(postId);
      void audio.play().catch(() => {});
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
      } catch {
        setFollowingIds(prev => ({ ...prev, [authorId]: prevState }));
      }
    },
    [followingIds, user.id]
  );

  const handleToggleSave = useCallback(
    async (postId: string) => {
      setPosts(prev => prev.map(p => (p.id === postId ? { ...p, savedByMe: !p.savedByMe } : p)));
      try {
        const res = await apiPost<{ ok: boolean; saved: boolean }>(`/api/posts/${postId}/save`, { userId: user.id });
        setPosts(prev => prev.map(p => (p.id === postId ? { ...p, savedByMe: res.saved } : p)));
      } catch {
        // revert on error on next sync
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
        setPosts(prev =>
          prev.map(p =>
            p.id === postId
              ? {
                  ...p,
                  reactions: res.reactions,
                  myReaction: res.myReaction,
                  score: res.score,
                  likesCount: typeof res.likesCount === 'number' ? res.likesCount : res.score,
                  likedByMe: Boolean(res.myReaction),
                }
              : p
          )
        );
        setDetailFallbackPost(prev =>
          prev && prev.id === postId
            ? {
                ...prev,
                reactions: res.reactions,
                myReaction: res.myReaction,
                score: res.score,
                likesCount: typeof res.likesCount === 'number' ? res.likesCount : res.score,
                likedByMe: Boolean(res.myReaction),
              }
            : prev
        );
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
          onClearFocusedPost?.();
        }
      } catch (err) {
        showUploadError(err);
      }
    },
    [user.id, detailPostId, onClearFocusedPost, showUploadError]
  );

  const handleOpenDetail = useCallback((postId: string, focusCommentId?: string) => {
    setDetailFocusCommentId(focusCommentId || null);
    setDetailPostId(postId);
  }, []);

  const handleCloseDetail = useCallback(() => {
    setDetailPostId(null);
    setDetailFocusCommentId(null);
    setDetailFallbackPost(null);
    onClearFocusedPost?.();
  }, [onClearFocusedPost]);

  const handleCommentsCountChange = useCallback((postId: string, count: number) => {
    setPosts(prev => prev.map(p => (p.id === postId ? { ...p, commentsCount: count } : p)));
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

  const handlePostPublished = useCallback(async () => {
    setSelectedMusic(null);
    stopAllAudio();
    await loadFeed();
    void loadMeta();
  }, [loadFeed, loadMeta, stopAllAudio]);

  const handleUseAudioInPost = useCallback((music: { url: string; title: string }) => {
    setSelectedMusic(music);
    setExpandedComposer(true);
  }, []);

  const filteredPosts = useMemo(() => {
    if (feedTab === 'following') {
      return posts.filter(p => p.userId === user.id || Boolean(followingIds[p.userId]));
    }
    return posts;
  }, [posts, feedTab, user.id, followingIds]);

  const visiblePosts = useMemo(
    () => filteredPosts.slice(0, visibleCount),
    [filteredPosts, visibleCount]
  );

  const detailPost = useMemo(() => {
    if (!detailPostId) return null;
    return posts.find(p => p.id === detailPostId) || (detailFallbackPost?.id === detailPostId ? detailFallbackPost : null);
  }, [detailPostId, posts, detailFallbackPost]);

  return (
    <div className="max-w-[680px] mx-auto px-2 sm:px-3 pt-2 pb-28 space-y-2.5">
      {uploadErrMsg && (
        <div className="px-4 py-2.5 rounded-2xl bg-[#FE2C55]/15 border border-[#FE2C55]/35 text-xs text-[#FDA4AF] flex items-center justify-between gap-2">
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

      {/* Stories Carousel + Full-screen Viewer + Upload Studio */}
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

      {/* Post Composer (Inline & Full-Screen Expanded) */}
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

      {/* Feed Filter Switcher + Trending Hashtag Chips */}
      <div className="flex items-center justify-between gap-2 px-1.5 pt-1 flex-wrap">
        <div className="inline-flex items-center bg-[#18181D] border border-white/[0.08] rounded-full p-0.5">
          <button
            type="button"
            onClick={() => {
              setFeedTab('all');
              setVisibleCount(FEED_PAGE_SIZE);
            }}
            className={`px-3.5 py-1 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
              feedTab === 'all' ? 'bg-white text-black' : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            {lang === 'en' ? 'For You' : 'الكل'}
          </button>
          <button
            type="button"
            onClick={() => {
              setFeedTab('following');
              setVisibleCount(FEED_PAGE_SIZE);
            }}
            className={`px-3.5 py-1 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
              feedTab === 'following' ? 'bg-white text-black' : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            {lang === 'en' ? 'Following' : 'المتابَعون'}
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadFeed();
            void loadMeta();
          }}
          title={lang === 'en' ? 'Refresh feed' : 'تحديث المنشورات'}
          className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {trendingHashtags.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 px-1 no-scrollbar">
          {trendingHashtags.map(tag => {
            const clean = tag.replace(/^#/, '');
            return (
              <button
                key={clean}
                type="button"
                onClick={() => onSelectHashtag?.(clean)}
                className="px-3 py-1 rounded-full bg-[#18181D] border border-white/[0.08] hover:border-[#38BDF8]/50 text-[11.5px] font-medium text-[#38BDF8] whitespace-nowrap cursor-pointer transition-colors shrink-0"
              >
                #{clean}
              </button>
            );
          })}
        </div>
      )}

      {/* Feed List */}
      <div className="rounded-3xl bg-[#16161B]/65 border border-white/[0.07] divide-y divide-white/[0.07]">
        {loading && posts.length === 0 ? (
          <div className="p-5 space-y-5 animate-pulse">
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
        ) : visiblePosts.length === 0 ? (
          <EmptyState2026
            icon={feedTab === 'following' ? <Users className="w-6 h-6" /> : <Sparkles className="w-6 h-6" />}
            title={
              feedTab === 'following'
                ? lang === 'en'
                  ? 'No posts from followed accounts yet'
                  : 'لا توجد منشورات من الحسابات التي تتابعها بعد'
                : lang === 'en'
                  ? 'No posts yet'
                  : 'لا توجد منشورات بعد'
            }
            subtitle={
              feedTab === 'following'
                ? lang === 'en'
                  ? 'Follow creators in For You to see their updates here.'
                  : 'تابع بعض المبدعين من تبويب الكل لتظهر منشوراتهم هنا.'
                : lang === 'en'
                  ? 'Publish the first post above!'
                  : 'شارك أول منشور في المجتمع من الصندوق بالأعلى.'
            }
          />
        ) : (
          visiblePosts.map(p => (
            <SocialPostCard
              key={p.id}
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
          ))
        )}
      </div>

      {filteredPosts.length > visiblePosts.length && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleCount(c => c + FEED_PAGE_SIZE)}
            className="px-5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.1] text-xs font-semibold text-white cursor-pointer transition-colors"
          >
            {lang === 'en'
              ? `Load more (${filteredPosts.length - visiblePosts.length})`
              : `عرض المزيد من المنشورات (${filteredPosts.length - visiblePosts.length})`}
          </button>
        </div>
      )}

      {/* Isolated Sub-Views & Modals */}
      <SocialPostDetailModal
        post={detailPost}
        postId={detailPostId}
        user={user}
        lang={lang}
        focusCommentId={detailFocusCommentId}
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
