import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Eye, Film, FileText, Hash, Heart, Search, X } from 'lucide-react';
import type { Lang, ShortVideoItem, SocialPost } from '../../types';
import { UserAvatar } from '../shared/LmBrandMark';
import { SensitiveMediaShield } from '../shared/SensitiveShield';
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
}

/**
 * Isolated full-page portaled Hashtag & Search Explore view.
 * Fetches matching posts & videos on tag change and owns filter/pagination locally.
 */
export const SocialExplorePage = React.memo(function SocialExplorePage({
  activeHashtag,
  userId,
  lang,
  onSelectHashtag,
  onOpenVideo,
  onOpenPostDetail,
  onOpenProfile,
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
    setHashtagSearchDraft(activeHashtag);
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

  return createPortal(
    <div
      dir={lang === 'en' ? 'ltr' : 'rtl'}
      className="fixed inset-0 z-[240] bg-[#121212] flex flex-col"
    >
      {/* Top Explore & Search Header */}
      <header className="sticky top-0 z-20 shrink-0 bg-[#121212]/95 backdrop-blur-xl border-b border-white/[0.08] px-4 py-3 space-y-3">
        <div className="max-w-[920px] mx-auto flex items-center gap-3">
          <button
            type="button"
            onClick={() => onSelectHashtag(null)}
            className="w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-white flex items-center justify-center cursor-pointer transition-colors shrink-0"
            aria-label={lang === 'en' ? 'Back' : 'رجوع'}
          >
            {lang === 'en' ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
          </button>

          <form
            onSubmit={e => {
              e.preventDefault();
              const clean = hashtagSearchDraft.trim().replace(/^#/, '');
              if (clean) onSelectHashtag(clean);
            }}
            className="flex-1 min-w-0 relative flex items-center"
          >
            <Search className="w-4 h-4 text-[#7A7A85] absolute start-3.5 pointer-events-none" />
            <input
              type="text"
              value={hashtagSearchDraft}
              onChange={e => setHashtagSearchDraft(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') onSelectHashtag(null);
              }}
              placeholder={lang === 'en' ? 'Search hashtags or topics...' : 'ابحث عن هاشتاج أو موضوع...'}
              className="w-full h-10 rounded-full bg-[#1C1C22] border border-white/[0.1] focus:border-white/30 ps-10 pe-9 text-sm text-white placeholder-[#7A7A85] outline-none transition-colors"
            />
            {hashtagSearchDraft && (
              <button
                type="button"
                onClick={() => setHashtagSearchDraft('')}
                className="absolute end-3 text-[#7A7A85] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </form>
        </div>

        <div className="max-w-[920px] mx-auto flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-full bg-[#38BDF8]/15 text-[#38BDF8] flex items-center justify-center">
              <Hash className="w-4 h-4" />
            </span>
            <h2 className="text-base font-bold text-white">#{activeHashtag}</h2>
            <span className="text-xs text-[#7A7A85] font-mono-num">
              ({hashtagResults.posts.length + hashtagResults.videos.length})
            </span>
          </div>

          <div className="flex items-center gap-1.5 bg-white/[0.05] rounded-full p-1">
            {(
              [
                ['all', lang === 'en' ? 'All' : 'الكل'],
                ['posts', `${lang === 'en' ? 'Posts' : 'المنشورات'} (${hashtagResults.posts.length})`],
                ['videos', `${lang === 'en' ? 'Videos' : 'الفيديوهات'} (${hashtagResults.videos.length})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setHashtagFilter(k)}
                className={`px-3 py-1 rounded-full text-[11.5px] font-semibold cursor-pointer transition-colors ${
                  hashtagFilter === k ? 'bg-white text-black' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Scrollable Results Grid */}
      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="max-w-[920px] mx-auto space-y-8 pb-10">
          {hashtagResults.loading ? (
            <div className="space-y-4 animate-pulse">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[1, 2, 3].map(n => (
                  <div key={n} className="aspect-[9/14] rounded-2xl bg-white/[0.06]" />
                ))}
              </div>
              {[1, 2].map(n => (
                <div key={n} className="h-24 rounded-2xl bg-white/[0.06]" />
              ))}
            </div>
          ) : hashtagResults.posts.length === 0 && hashtagResults.videos.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-white/[0.06] text-[#7A7A85] mx-auto flex items-center justify-center">
                <Hash className="w-6 h-6" />
              </div>
              <div className="text-sm font-semibold text-white">
                {lang === 'en' ? `No content found for #${activeHashtag}` : `لا توجد منشورات أو فيديوهات لـ #${activeHashtag}`}
              </div>
              <div className="text-xs text-[#7A7A85]">
                {lang === 'en' ? 'Try another hashtag above.' : 'جرّب البحث بهاشتاج آخر في الأعلى.'}
              </div>
            </div>
          ) : (
            <>
              {(hashtagFilter === 'all' || hashtagFilter === 'videos') && hashtagResults.videos.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#A1A1AA]">
                    <Film className="w-4 h-4 text-[#FE2C55]" />
                    <span>{lang === 'en' ? 'Pulse Videos' : 'فيديوهات نبض'}</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {hashtagResults.videos.slice(0, hashtagVisibleVideos).map(v => {
                      const vidHidden = Boolean(v.isSensitive) && !revealedTagVideos[v.id];
                      return (
                        <div
                          key={v.id}
                          onClick={() => {
                            if (vidHidden) return;
                            onSelectHashtag(null);
                            onOpenVideo?.(v.id);
                          }}
                          className="relative aspect-[9/15] rounded-2xl overflow-hidden bg-[#18181E] border border-white/[0.08] hover:border-white/25 cursor-pointer group transition-colors"
                        >
                          {v.posterUrl ? (
                            <img src={v.posterUrl} alt={v.title} className="w-full h-full object-cover" />
                          ) : v.videoUrl ? (
                            <video src={v.videoUrl} className="w-full h-full object-cover" muted playsInline preload="metadata" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#1C1C26] to-[#121216] text-[#7A7A85]">
                              <Film className="w-8 h-8" />
                            </div>
                          )}

                          {vidHidden && (
                            <SensitiveMediaShield
                              compact
                              revealed={false}
                              onReveal={() => setRevealedTagVideos(prev => ({ ...prev, [v.id]: true }))}
                            />
                          )}

                          <div className="pointer-events-none absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/85 via-black/40 to-transparent space-y-1">
                            <div className="text-xs font-bold text-white line-clamp-2">{v.title}</div>
                            <div className="flex items-center justify-between text-[10.5px] text-[#D4D4D8]">
                              <span className="truncate">@{v.username}</span>
                              <span className="inline-flex items-center gap-2 shrink-0 font-mono-num">
                                <span className="inline-flex items-center gap-0.5">
                                  <Eye className="w-3 h-3" /> {formatCount(v.viewsCount || 0)}
                                </span>
                                <span className="inline-flex items-center gap-0.5">
                                  <Heart className="w-3 h-3 text-[#FE2C55]" /> {formatCount(v.likesCount || 0)}
                                </span>
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {hashtagVisibleVideos < hashtagResults.videos.length && (
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        onClick={() => setHashtagVisibleVideos(v => v + 6)}
                        className="px-4 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-white cursor-pointer"
                      >
                        عرض المزيد ({hashtagResults.videos.length - hashtagVisibleVideos})
                      </button>
                    </div>
                  )}
                </section>
              )}

              {(hashtagFilter === 'all' || hashtagFilter === 'posts') && hashtagResults.posts.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#A1A1AA]">
                    <FileText className="w-4 h-4 text-[#38BDF8]" />
                    <span>{lang === 'en' ? 'Community Posts' : 'منشورات المجتمع'}</span>
                  </div>
                  <div className="space-y-2.5">
                    {hashtagResults.posts.slice(0, hashtagVisiblePosts).map(p => (
                      <div
                        key={p.id}
                        onClick={() => {
                          onSelectHashtag(null);
                          onOpenPostDetail(p);
                        }}
                        className="rounded-2xl bg-[#18181E] border border-white/[0.08] hover:border-white/25 p-4 space-y-2.5 cursor-pointer transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              onSelectHashtag(null);
                              onOpenProfile?.(p.userId);
                            }}
                            className="flex items-center gap-2 min-w-0 cursor-pointer"
                          >
                            <UserAvatar initials={p.avatarInitials} avatarUrl={p.avatarUrl} size={32} />
                            <span className="text-xs font-bold text-white hover:underline truncate">{p.displayName}</span>
                          </button>
                          <span className="text-[11px] text-[#7A7A85] shrink-0">
                            {formatRelativeTime(p.createdAt, lang)}
                          </span>
                        </div>
                        {p.content && <p className="text-sm text-[#E4E4E7] leading-relaxed line-clamp-3">{p.content}</p>}
                        {p.mediaUrls?.[0] && !/\.(mp4|webm|mov|m4v)(\?|$)/i.test(p.mediaUrls[0]) && (
                          <img
                            src={p.mediaUrls[0]}
                            alt={p.displayName}
                            className="w-full max-h-52 object-cover rounded-xl border border-white/[0.06]"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                  {hashtagVisiblePosts < hashtagResults.posts.length && (
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        onClick={() => setHashtagVisiblePosts(v => v + 6)}
                        className="px-4 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-white cursor-pointer"
                      >
                        عرض المزيد ({hashtagResults.posts.length - hashtagVisiblePosts})
                      </button>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
});
