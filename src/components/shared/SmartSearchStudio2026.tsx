import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Flame, Hash, Pause, Play, Search, Sparkles, TrendingUp, Users, Video, X } from 'lucide-react';
import type { Lang, UserProfile } from '../../types';
import { useBackLayer } from '../../context/LayoutContext';
import { apiGet } from '../../lib/api';
import { UserAvatar, VerifiedIcon } from './LmBrandMark';
import { CloseOrbButton } from './ModalChrome2026';
import { MusicDisc2026Icon } from './Icons2026Pro';
import { formatShortDisplayName } from '../../lib/nameFormat';

interface TrendingSearchItem {
  query: string;
  kind: 'hashtag' | 'music' | 'video' | 'creator' | 'topic';
  sublabel: string;
  hot?: boolean;
}

interface SearchTrackItem {
  id: string;
  title: string;
  artist?: string | null;
  mood: string;
  duration_sec: number;
  url: string;
}

interface SmartSearchResults {
  users: UserProfile[];
  posts: Array<Record<string, unknown>>;
  videos: Array<Record<string, unknown>>;
  groups: Array<Record<string, unknown>>;
  tracks: SearchTrackItem[];
  hashtags: string[];
}

const HISTORY_KEY = 'lm_smart_search_history_v1';

function loadSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 10) : [];
  } catch {
    return [];
  }
}

function saveSearchHistory(list: string[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 10)));
  } catch {
    // ignore
  }
}

/**
 * Full-Page 2026 TikTok+ Smart Search Studio:
 * - Zero container boxes — open borderless dark surface
 * - Live Trending Searches (رائج الآن), Recent Searches, and Instant Multi-Entity Autocomplete
 * - Unified Results across Top, Accounts, Posts, Pulse Videos, Music/Audio, Groups, and Hashtags + Ask AI Insight
 */
export function SmartSearchStudio2026({
  open,
  lang,
  onClose,
  onOpenProfile,
  onSelectPost,
  onSelectVideo,
  onSelectHashtag,
  onSelectGroup,
  onAskAi,
  onUseMusic,
}: {
  open: boolean;
  lang: Lang;
  onClose: () => void;
  onOpenProfile: (userId: string) => void;
  onSelectPost: (postId: string) => void;
  onSelectVideo: (videoId: string) => void;
  onSelectHashtag: (tag: string) => void;
  onSelectGroup: (convId: string) => void;
  onAskAi: (promptText: string) => void;
  onUseMusic?: (music: { url: string; title: string }) => void;
}) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'all' | 'users' | 'posts' | 'videos' | 'music' | 'hashtags'>('all');
  const [trending, setTrending] = useState<TrendingSearchItem[]>([]);
  const [history, setHistory] = useState<string[]>(loadSearchHistory);
  const [results, setResults] = useState<SmartSearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [playingTrackUrl, setPlayingTrackUrl] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  useBackLayer(open, 'smart_search_2026', onClose);

  useEffect(() => {
    if (!open) {
      if (previewAudioRef.current) {
        try {
          previewAudioRef.current.pause();
        } catch {
          // ignore
        }
        previewAudioRef.current = null;
      }
      setPlayingTrackUrl(null);
      return;
    }

    setTimeout(() => inputRef.current?.focus(), 60);
    apiGet<{ ok: boolean; trending: TrendingSearchItem[] }>('/api/search/trending')
      .then(res => {
        if (Array.isArray(res.trending)) setTrending(res.trending);
      })
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    const timer = window.setTimeout(() => {
      apiGet<SmartSearchResults & { ok: boolean }>(`/api/search?q=${encodeURIComponent(trimmed)}`)
        .then(res => {
          setResults({
            users: res.users || [],
            posts: res.posts || [],
            videos: res.videos || [],
            groups: res.groups || [],
            tracks: res.tracks || [],
            hashtags: res.hashtags || [],
          });
        })
        .catch(() => {
          setResults({ users: [], posts: [], videos: [], groups: [], tracks: [], hashtags: [] });
        })
        .finally(() => setLoading(false));
    }, 150);

    return () => window.clearTimeout(timer);
  }, [open, query]);

  function commitSearch(term: string) {
    const clean = term.trim();
    if (!clean) return;
    setQuery(clean);
    const next = [clean, ...history.filter(h => h !== clean)].slice(0, 10);
    setHistory(next);
    saveSearchHistory(next);
  }

  function removeHistoryItem(term: string) {
    const next = history.filter(h => h !== term);
    setHistory(next);
    saveSearchHistory(next);
  }

  function toggleTrackPreview(url: string) {
    if (playingTrackUrl === url) {
      previewAudioRef.current?.pause();
      previewAudioRef.current = null;
      setPlayingTrackUrl(null);
      return;
    }
    previewAudioRef.current?.pause();
    const audio = new Audio(url);
    audio.onended = () => setPlayingTrackUrl(null);
    audio.onerror = () => setPlayingTrackUrl(null);
    previewAudioRef.current = audio;
    setPlayingTrackUrl(url);
    void audio.play().catch(() => setPlayingTrackUrl(null));
  }

  const totalHits = useMemo(() => {
    if (!results) return 0;
    return (
      results.users.length +
      results.posts.length +
      results.videos.length +
      results.groups.length +
      results.tracks.length +
      results.hashtags.length
    );
  }, [results]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      dir={lang === 'en' ? 'ltr' : 'rtl'}
      style={{ height: 'var(--lm-vv-h, 100dvh)' }}
      className="fixed inset-0 z-[245] lm-surface-canvas text-white flex flex-col overflow-hidden"
    >
      {/* Floating Translucent Search Header */}
      <header
        style={{ paddingTop: 'max(14px, env(safe-area-inset-top))' }}
        className="sticky top-0 z-20 px-3.5 sm:px-5 pb-4 bg-gradient-to-b from-[var(--lm-bg)] via-[color-mix(in_srgb,var(--lm-bg)_78%,transparent)] to-transparent flex items-center gap-2.5 shrink-0"
      >
        <CloseOrbButton size="md" onClick={onClose} title={lang === 'en' ? 'Back' : 'رجوع'} />

        <form
          onSubmit={e => {
            e.preventDefault();
            commitSearch(query);
          }}
          className="flex-1 h-10 rounded-full bg-white/[0.08] px-3.5 flex items-center gap-2"
        >
          <Search className="w-4 h-4 text-[#A1A1AA] shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={lang === 'en' ? 'Search people, videos, music, topics...' : 'ابحث عن أشخاص، فيديوهات، أغاني، مواضيع...'}
            className="flex-1 bg-transparent text-sm text-white placeholder:text-[#7A7A85] outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="text-[#8E8E93] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </form>

        {query.trim() && (
          <button
            type="button"
            onClick={() => commitSearch(query)}
            className="text-xs font-bold text-[#FE2C55] px-1.5 cursor-pointer shrink-0"
          >
            {lang === 'en' ? 'Search' : 'بحث'}
          </button>
        )}
      </header>

      {/* Containerless Filter Underline Tabs when querying */}
      {query.trim() && (
        <div className="px-4 pb-2 flex items-center gap-5 overflow-x-auto no-scrollbar border-b border-white/[0.07] shrink-0">
          {[
            { id: 'all' as const, label: lang === 'en' ? 'Top' : 'الكل' },
            { id: 'users' as const, label: `${lang === 'en' ? 'Accounts' : 'أشخاص'} (${results?.users.length ?? 0})` },
            { id: 'videos' as const, label: `${lang === 'en' ? 'Pulse' : 'نبض'} (${results?.videos.length ?? 0})` },
            { id: 'posts' as const, label: `${lang === 'en' ? 'Posts' : 'منشورات'} (${results?.posts.length ?? 0})` },
            { id: 'music' as const, label: `${lang === 'en' ? 'Sounds' : 'صوتيات'} (${results?.tracks.length ?? 0})` },
            { id: 'hashtags' as const, label: `${lang === 'en' ? 'Tags' : 'هاشتاجات'} (${results?.hashtags.length ?? 0})` },
          ].map(tItem => (
            <button
              key={tItem.id}
              type="button"
              onClick={() => setTab(tItem.id)}
              className={`pb-2 text-xs font-bold relative whitespace-nowrap cursor-pointer transition-colors ${
                tab === tItem.id ? 'text-white' : 'text-[#7A7A85] hover:text-white'
              }`}
            >
              <span>{tItem.label}</span>
              {tab === tItem.id && <span className="absolute bottom-0 inset-x-0 h-[2px] rounded-full bg-[#FE2C55]" />}
            </button>
          ))}
        </div>
      )}

      {/* Main Scrollable Open Stage (ZERO outer boxes!) */}
      <div
        style={{ paddingBottom: 'max(28px, env(safe-area-inset-bottom))' }}
        className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 max-w-[700px] w-full mx-auto space-y-6"
      >
        {!query.trim() ? (
          <>
            {/* Recent Searches */}
            {history.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold text-[#A1A1AA]">
                  <span>{lang === 'en' ? 'Recent searches' : 'عمليات البحث الأخيرة'}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setHistory([]);
                      saveSearchHistory([]);
                    }}
                    className="text-[11px] text-[#7A7A85] hover:text-white cursor-pointer"
                  >
                    {lang === 'en' ? 'Clear' : 'مسح الكل'}
                  </button>
                </div>
                <div className="divide-y divide-white/[0.05]">
                  {history.map(item => (
                    <div key={item} className="flex items-center justify-between py-2.5 gap-2">
                      <button
                        type="button"
                        onClick={() => commitSearch(item)}
                        className="flex-1 flex items-center gap-2.5 text-sm text-[#E4E4E7] hover:text-white text-start cursor-pointer truncate"
                      >
                        <Search className="w-3.5 h-3.5 text-[#7A7A85] shrink-0" />
                        <span className="truncate">{item}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeHistoryItem(item)}
                        className="p-1 text-[#7A7A85] hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* TikTok-Style Live Trending Searches ("رائج الآن") */}
            <section className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-extrabold text-white">
                <TrendingUp className="w-4 h-4 text-[#FE2C55]" />
                <span>{lang === 'en' ? 'Trending on LM' : 'رائج الآن على LM'}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 divide-y sm:divide-y-0 divide-white/[0.05]">
                {trending.map((tr, idx) => (
                  <button
                    key={`${tr.query}_${idx}`}
                    type="button"
                    onClick={() => commitSearch(tr.query)}
                    className="py-2.5 flex items-center gap-3 text-start cursor-pointer group"
                  >
                    <span
                      className={`w-5 text-xs font-mono-num font-extrabold text-center shrink-0 ${
                        idx === 0
                          ? 'text-[#FE2C55]'
                          : idx === 1
                            ? 'text-[#F59E0B]'
                            : idx === 2
                              ? 'text-[#25F4EE]'
                              : 'text-[#7A7A85]'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-[#F1F1F2] group-hover:text-white truncate flex items-center gap-1.5">
                        <span className="truncate">{tr.query}</span>
                        {tr.hot && <Flame className="w-3.5 h-3.5 text-[#FE2C55] shrink-0" />}
                      </div>
                      <div className="text-[11px] text-[#7A7A85] truncate">{tr.sublabel}</div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          </>
        ) : (
          <>
            {/* Smart AI Query Upgrade (Smarter than TikTok!) */}
            <button
              type="button"
              onClick={() => {
                onClose();
                onAskAi(query.trim());
              }}
              className="w-full py-2.5 flex items-center justify-between gap-3 border-b border-white/[0.08] text-start cursor-pointer group"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Sparkles className="w-4 h-4 text-[#FDE68A] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#FDE68A]">
                    {lang === 'en' ? 'Smart AI Answer' : 'اسأل الذكاء الاصطناعي'}
                  </div>
                  <div className="text-xs text-[#A1A1AA] truncate">
                    {lang === 'en' ? `Ask LM AI about "${query.trim()}"` : `احصل على إجابة ذكية حول "${query.trim()}"`}
                  </div>
                </div>
              </div>
              <span className="text-[11px] font-bold text-white/70 group-hover:text-white shrink-0">LM AI →</span>
            </button>

            {loading ? (
              <div className="py-12 flex justify-center">
                <div className="w-6 h-6 rounded-full border-2 border-white/25 border-t-white animate-spin" />
              </div>
            ) : totalHits === 0 ? (
              <div className="py-12 text-center text-xs text-[#8E8E93]">
                {lang === 'en' ? 'No matching results found — try Smart AI above.' : 'لا توجد نتائج مطابقة — جرب السؤال الذكي بالذكاء الاصطناعي بالأعلى.'}
              </div>
            ) : (
              <div className="space-y-6">
                {/* Accounts */}
                {(tab === 'all' || tab === 'users') && results && results.users.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#8E8E93]">
                      <Users className="w-3.5 h-3.5" />
                      <span>{lang === 'en' ? 'Accounts' : 'الحسابات'}</span>
                    </div>
                    <div className="divide-y divide-white/[0.06]">
                      {results.users.map(u => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            onOpenProfile(u.id);
                            onClose();
                          }}
                          className="w-full py-2.5 flex items-center gap-3 text-start cursor-pointer"
                        >
                          <UserAvatar initials={u.avatarInitials} avatarUrl={u.avatarUrl} size={40} />
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-bold text-white flex items-center gap-1.5 truncate">
                              <span className="truncate">{formatShortDisplayName(u.displayName)}</span>
                              {u.verified && <VerifiedIcon />}
                            </div>
                            <div className="text-[11px] text-[#7A7A85] truncate">@{u.username}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Music / Audio Tracks */}
                {(tab === 'all' || tab === 'music') && results && results.tracks.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#8E8E93]">
                      <MusicDisc2026Icon active className="w-4 h-4" />
                      <span>{lang === 'en' ? 'Sounds & Music' : 'الأغاني والصوتيات'}</span>
                    </div>
                    <div className="divide-y divide-white/[0.06]">
                      {results.tracks.map(tr => {
                        const playing = playingTrackUrl === tr.url;
                        return (
                          <div key={tr.id} className="py-2.5 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => toggleTrackPreview(tr.url)}
                                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                                  playing ? 'bg-[#25F4EE] text-black' : 'bg-white/[0.08] text-white'
                                }`}
                              >
                                {playing ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                              </button>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-white truncate">{tr.title}</div>
                                <div className="text-[11px] text-[#7A7A85] truncate">{tr.artist || tr.mood}</div>
                              </div>
                            </div>
                            {onUseMusic && (
                              <button
                                type="button"
                                onClick={() => {
                                  onUseMusic({ url: tr.url, title: tr.title });
                                  onClose();
                                }}
                                className="text-xs font-bold text-[#25F4EE] cursor-pointer shrink-0"
                              >
                                {lang === 'en' ? 'Use' : 'استخدام'}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Hashtags */}
                {(tab === 'all' || tab === 'hashtags') && results && results.hashtags.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#8E8E93]">
                      <Hash className="w-3.5 h-3.5" />
                      <span>{lang === 'en' ? 'Hashtags' : 'الهاشتاجات'}</span>
                    </div>
                    <div className="flex flex-wrap gap-3">
                      {results.hashtags.map(tag => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            onSelectHashtag(tag.replace(/^#/, ''));
                            onClose();
                          }}
                          className="text-sm font-bold text-[#25F4EE] hover:underline cursor-pointer"
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Pulse Videos */}
                {(tab === 'all' || tab === 'videos') && results && results.videos.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#8E8E93]">
                      <Video className="w-3.5 h-3.5" />
                      <span>{lang === 'en' ? 'Pulse Videos' : 'فيديوهات نبض'}</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {results.videos.map(v => (
                        <button
                          key={String(v.id)}
                          type="button"
                          onClick={() => {
                            onSelectVideo(String(v.id));
                            onClose();
                          }}
                          className="relative aspect-[9/14] rounded-2xl overflow-hidden bg-black text-start cursor-pointer"
                        >
                          {v.poster_url ? (
                            <img src={String(v.poster_url)} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <video src={String(v.video_url || '')} muted className="w-full h-full object-cover" />
                          )}
                          <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/90 to-transparent">
                            <div className="text-[11px] font-semibold text-white line-clamp-2">{String(v.title || '')}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Community Posts */}
                {(tab === 'all' || tab === 'posts') && results && results.posts.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="text-xs font-bold text-[#8E8E93]">
                      {lang === 'en' ? 'Community Posts' : 'منشورات المجتمع'}
                    </div>
                    <div className="divide-y divide-white/[0.06]">
                      {results.posts.map(p => (
                        <button
                          key={String(p.id)}
                          type="button"
                          onClick={() => {
                            onSelectPost(String(p.id));
                            onClose();
                          }}
                          className="w-full py-3 text-start cursor-pointer space-y-1"
                        >
                          <div className="text-xs font-bold text-[#A1A1AA]">
                            {formatShortDisplayName(String(p.display_name || ''))}
                          </div>
                          <div className="text-sm text-white line-clamp-2">{String(p.content || '')}</div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Groups & Channels */}
                {tab === 'all' && results && results.groups.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="text-xs font-bold text-[#8E8E93]">{lang === 'en' ? 'Groups' : 'المجموعات والقنوات'}</div>
                    <div className="divide-y divide-white/[0.06]">
                      {results.groups.map(g => (
                        <button
                          key={String(g.id)}
                          type="button"
                          onClick={() => {
                            onSelectGroup(String(g.id));
                            onClose();
                          }}
                          className="w-full py-2.5 flex items-center justify-between text-start cursor-pointer"
                        >
                          <span className="text-sm font-semibold text-white">{String(g.title || '')}</span>
                          <span className="text-xs text-[#25F4EE]">فتح →</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
