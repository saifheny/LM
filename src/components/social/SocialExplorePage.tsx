import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Play, Search } from 'lucide-react';
import type { Lang, ShortVideoItem, SocialPost } from '../../types';
import { RichMessageText, UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { MediaCollageGrid } from '../shared/MediaCollageGrid';
import { SensitiveMediaShield } from '../shared/SensitiveShield';
import { EmptyState2026 } from '../shared/EmptyState2026';
import { useBackLayer } from '../../context/LayoutContext';
import { apiGet } from '../../lib/api';
import { formatRelativeTime } from '../../lib/time';
import { formatCount } from './socialHelpers';

interface SocialExplorePageProps {
  activeHashtag: string | null;
  userId: string;
  lang: Lang;
  onSelectHashtag: (tag: string | null) => void;
  onOpenVideo?: (videoId: string) => void;
  onOpenPostDetail: (post: SocialPost) => void;
  onOpenProfile?: (userId: string) => void;
  onOpenProfileByUsername?: (username: string) => void;
}

/**
 * Full-Screen Borderless Hashtag & Search Explore Page:
 * - Floating minimal search pill & underline tabs (ZERO solid boxed top container!)
 * - Paginated videos (6+) and containerless community posts with natural non-stretched media
 */
export const SocialExplorePage = React.memo(function SocialExplorePage({
  activeHashtag,
  userId,
  lang,
  onSelectHashtag,
  onOpenVideo,
  onOpenPostDetail,
  onOpenProfile,
  onOpenProfileByUsername,
}: SocialExplorePageProps) {
  const [hashtagResults, setHashtagResults] = useState<{
    posts: SocialPost[];
    videos: ShortVideoItem[];
    loading: boolean;
  }>({ posts: [], videos: [], loading: false });
  const [hashtagFilter, setHashtagFilter] = useState<'all' | 'posts' | 'videos'>('all');
  const [hashtagVisibleVideos, setHashtagVisibleVideos] = useState(6);
  const [hashtagVisiblePosts, setHashtagVisiblePosts] = useState(6);
  const [hashtagSearchDraft, setHashtagSearchDraft] = useState('');
  const [revealedTagVideos, setRevealedTagVideos] = useState<Record<string, boolean>>({});

  useBackLayer(Boolean(activeHashtag), 'soc_hashtag', () => onSelectHashtag(null));

  useEffect(() => {
    if (!activeHashtag) return;
    let cancelled = false;
    setHashtagFilter('all');
    setHashtagVisibleVideos(6);
    setHashtagVisiblePosts(6);
    setRevealedTagVideos({});
    setHashtagSearchDraft(`#${activeHashtag.replace(/^#+/, '')}`);
    setHashtagResults({ posts: [], videos: [], loading: true });

    apiGet<{ ok: boolean; posts: SocialPost[]; videos: ShortVideoItem[] }>(
      `/api/hashtags/${encodeURIComponent(activeHashtag)}?userId=${encodeURIComponent(userId)}`
    )
      .then(res => {
        if (!cancelled) {
          setHashtagResults({
            posts: res.posts || [],
            videos: res.videos || [],
            loading: false,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHashtagResults({ posts: [], videos: [], loading: false });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeHashtag, userId]);

  if (!activeHashtag || typeof document === 'undefined') return null;

  const { posts, videos, loading } = hashtagResults;

  return createPortal(
    <div
      dir={lang === 'en' ? 'ltr' : 'rtl'}
      className="fixed inset-0 z-[240] h-[100dvh] bg-[#121212] text-white flex flex-col overflow-y-auto"
    >
      {/* Floating Borderless Search & Tabs (ZERO Solid Boxed Top Container!) */}
      <div
        style={{ paddingTop: 'max(14px, calc(env(safe-area-inset-top) + 8px))' }}
        className="pointer-events-none sticky top-0 z-20 px-4 pb-3 bg-gradient-to-b from-[#121212] via-[#121212]/80 to-transparent space-y-3"
      >
        <div className="pointer-events-auto max-w-[680px] mx-auto flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onSelectHashtag(null)}
            title={lang === 'en' ? 'Back' : 'رجوع'}
            className="w-9 h-9 rounded-full bg-[#1B1C22]/85 backdrop-blur-xl border border-white/[0.1] text-white hover:text-[#25F4EE] flex items-center justify-center cursor-pointer shrink-0 shadow-lg transition-colors"
          >
            {lang === 'ar' ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />}
          </button>
          <form
            onSubmit={e => {
              e.preventDefault();
              const clean = hashtagSearchDraft.replace(/^#+/, '').trim();
              if (clean) onSelectHashtag(clean);
            }}
            className="flex-1 h-10 rounded-full bg-[#1B1C22]/88 backdrop-blur-xl border border-white/[0.1] px-3.5 flex items-center gap-2 shadow-lg"
          >
            <Search className="w-4 h-4 text-[#8E8E93] shrink-0" />
            <input
              value={hashtagSearchDraft}
              onChange={e => setHashtagSearchDraft(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') onSelectHashtag(null);
              }}
              placeholder="ابحث عن هاشتاج أو موضوع..."
              className="flex-1 bg-transparent text-xs text-white placeholder:text-[#7A7A85] outline-none"
            />
          </form>
        </div>

        <div className="pointer-events-auto max-w-[680px] mx-auto flex items-center gap-5 text-[13px] font-bold drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
          {[
            { id: 'all' as const, label: `الكل (${posts.length + videos.length})` },
            { id: 'posts' as const, label: `المجتمع (${posts.length})` },
            { id: 'videos' as const, label: `الفيديوهات (${videos.length})` },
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

      {/* Borderless Paginated Explore Content */}
      <div
        style={{ paddingBottom: 'max(28px, calc(env(safe-area-inset-bottom) + 18px))' }}
        className="max-w-[680px] w-full mx-auto px-4 py-4 space-y-7 flex-1"
      >
        {loading ? (
          <div className="space-y-4 animate-pulse">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {[1, 2, 3].map(n => (
                <div key={n} className="aspect-[9/14] rounded-2xl bg-white/[0.06]" />
              ))}
            </div>
            {[1, 2].map(n => (
              <div key={n} className="h-24 rounded-2xl bg-white/[0.06]" />
            ))}
          </div>
        ) : (
          <>
            {(hashtagFilter === 'all' || hashtagFilter === 'videos') && videos.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs font-bold text-[#D4D4D8]">
                  <span>الفيديوهات ({videos.length})</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {videos.slice(0, hashtagVisibleVideos).map(v => {
                    const vidHidden = Boolean(v.isSensitive) && !revealedTagVideos[v.id];
                    return (
                      <div
                        key={v.id}
                        onClick={() => {
                          if (vidHidden) return;
                          onSelectHashtag(null);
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
                          <video
                            src={v.videoUrl || ''}
                            className="w-full h-full object-cover"
                            muted
                            playsInline
                            preload="metadata"
                          />
                        )}
                        {vidHidden && (
                          <SensitiveMediaShield
                            compact
                            revealed={false}
                            onReveal={() => setRevealedTagVideos(prev => ({ ...prev, [v.id]: true }))}
                          />
                        )}
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 via-black/35 to-transparent space-y-1">
                          <div className="text-[11.5px] font-semibold text-white line-clamp-2">{v.title}</div>
                          <div className="flex items-center justify-between gap-2 text-[10px] text-white/75 font-mono-num">
                            <span className="truncate">{v.displayName}</span>
                            <span className="flex items-center gap-0.5 shrink-0">
                              <Play className="w-2.5 h-2.5 fill-current text-[#FF2D55]" />
                              {formatCount(v.viewsCount)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {videos.length > hashtagVisibleVideos && (
                  <div className="flex items-center justify-center gap-4 pt-1 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setHashtagVisibleVideos(c => c + 6)}
                      className="text-xs font-bold text-white hover:text-[#25F4EE] cursor-pointer transition-colors"
                    >
                      عرض المزيد من الفيديوهات ({Math.min(6, videos.length - hashtagVisibleVideos)}+)
                    </button>
                    <button
                      type="button"
                      onClick={() => setHashtagVisibleVideos(videos.length)}
                      className="text-xs font-semibold text-[#9CA3AF] hover:text-white cursor-pointer transition-colors"
                    >
                      عرض جميع الفيديوهات ({videos.length})
                    </button>
                  </div>
                )}
              </div>
            )}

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
                          onSelectHashtag(null);
                          onOpenPostDetail(hp);
                        }}
                        className="py-3.5 space-y-2 cursor-pointer hover:bg-white/[0.02] transition-colors"
                      >
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              onSelectHashtag(null);
                              onOpenProfile?.(hp.userId);
                            }}
                            className="flex items-center gap-2 cursor-pointer"
                          >
                            <UserAvatar initials={hp.avatarInitials} avatarUrl={hp.avatarUrl} size={28} />
                            <span className="font-semibold text-white hover:underline">{hp.displayName}</span>
                          </button>
                          {hp.verified && <VerifiedIcon />}
                          <span className="text-[#7A7A85]">· {formatRelativeTime(hp.createdAt, lang)}</span>
                        </div>
                        {hp.content && (
                          <div className="text-[14px] text-[#E4E4E7] leading-relaxed">
                            <RichMessageText
                              text={hp.content}
                              maxChars={220}
                              lang={lang}
                              onMentionClick={username => {
                                onSelectHashtag(null);
                                onOpenProfileByUsername?.(username);
                              }}
                              onHashtagClick={tag => onSelectHashtag(tag)}
                            />
                          </div>
                        )}
                        {hp.mediaUrls.length > 0 && (
                          <div className="rounded-xl overflow-hidden max-w-[360px]">
                            <MediaCollageGrid urls={hp.mediaUrls} compact />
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
          </>
        )}
      </div>
    </div>,
    document.body
  );
});
