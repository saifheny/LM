import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Eye, MessageCircle, Plus, Send } from 'lucide-react';
import type { Lang, StoryItem, UserProfile } from '../../types';
import { RichMessageText, UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { AudioWave2026Icon, StoryActiveEmblem2026 } from '../shared/Icons2026Pro';
import { REACTION_LIST, resolveReaction } from '../shared/TelegramReactions';
import { QuickRemovePill } from '../shared/ActionOrb2026';
import { CloseOrbButton } from '../shared/ModalChrome2026';
import { useBackLayer } from '../../context/LayoutContext';
import { api, apiGet, apiPost } from '../../lib/api';
import { formatRelativeTime } from '../../lib/time';
import { formatShortDisplayName } from '../../lib/nameFormat';
import { isVideoMediaUrl } from './socialHelpers';
import { STORY_BG_PRESETS, StoryCreatorFullPage } from './StoryCreatorFullPage';

interface SocialStoriesSectionProps {
  user: UserProfile;
  lang: Lang;
  stories: StoryItem[];
  onStoriesChange: React.Dispatch<React.SetStateAction<StoryItem[]>>;
  onReloadFeed: () => Promise<void>;
  onUploadError: (err: unknown) => void;
  onOpenProfile?: (userId: string) => void;
  onOpenProfileByUsername?: (username: string) => void;
  onSelectHashtag?: (tag: string | null) => void;
  onMessageUser?: (userId: string) => void;
}

function resolveStoryBgGradient(mediaUrl: string): string {
  const key = mediaUrl.replace(/^text:/, '');
  return STORY_BG_PRESETS.find(p => p.id === key)?.grad || STORY_BG_PRESETS[0].grad;
}

/**
 * Self-contained Stories Strip + Full-Screen Story Viewer (60ms progress timer, reactions,
 * viewers list, DM reply) + Full-Page Instagram/WhatsApp Story Studio (24h auto-expiry).
 */
export const SocialStoriesSection = React.memo(function SocialStoriesSection({
  user,
  lang,
  stories,
  onStoriesChange,
  onReloadFeed,
  onUploadError,
  onOpenProfile,
  onOpenProfileByUsername,
  onSelectHashtag,
  onMessageUser,
}: SocialStoriesSectionProps) {
  const [activeStory, setActiveStory] = useState<StoryItem | null>(null);
  const [storyProgressPct, setStoryProgressPct] = useState(0);
  const [storyPaused, setStoryPaused] = useState(false);
  const [storyViewersOpen, setStoryViewersOpen] = useState(false);
  const [storyViewers, setStoryViewers] = useState<
    Array<{
      id: string;
      username: string;
      displayName: string;
      avatarInitials: string;
      avatarUrl: string | null;
      verified: boolean;
      reaction: string | null;
      viewedAt: string;
    }>
  >([]);
  const [storyReplyText, setStoryReplyText] = useState('');
  const [sendingStoryReply, setSendingStoryReply] = useState(false);
  const [storyFeedback, setStoryFeedback] = useState<string | null>(null);
  const [storyBurstRx, setStoryBurstRx] = useState<string | null>(null);
  const [storyParticles, setStoryParticles] = useState<Array<{ id: number; reaction: string; xPct: number; drift: number }>>([]);

  const [storyStudioOpen, setStoryStudioOpen] = useState(false);

  useBackLayer(Boolean(activeStory), 'soc_story', () => setActiveStory(null));
  useBackLayer(storyStudioOpen, 'soc_story_studio', () => setStoryStudioOpen(false));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveStory(null);
        setStoryStudioOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!activeStory) {
      setStoryProgressPct(0);
      setStoryPaused(false);
      setStoryViewersOpen(false);
      return;
    }
    setStoryProgressPct(0);
    apiPost<{ ok: boolean; viewsCount?: number }>(`/api/stories/${activeStory.id}/view`, { viewerId: user.id })
      .then(res => {
        if (typeof res.viewsCount === 'number') {
          onStoriesChange(prev => prev.map(s => (s.id === activeStory.id ? { ...s, viewsCount: res.viewsCount } : s)));
          setActiveStory(cur => (cur && cur.id === activeStory.id ? { ...cur, viewsCount: res.viewsCount } : cur));
        }
      })
      .catch(() => {});
  }, [activeStory?.id, user.id, onStoriesChange]);

  const [storyMuted, setStoryMuted] = useState(false);
  const storyVideoRef = useRef<HTMLVideoElement | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; ts: number } | null>(null);
  const lastSwipeTsRef = useRef(0);

  const authorOrder = React.useMemo(() => {
    const ids: string[] = [];
    for (const st of stories) {
      if (!ids.includes(st.userId)) ids.push(st.userId);
    }
    return ids;
  }, [stories]);

  const goToPrevStory = useCallback(() => {
    setActiveStory(curr => {
      if (!curr) return null;
      const authorSlides = stories.filter(s => s.userId === curr.userId);
      const slideIdx = authorSlides.findIndex(s => s.id === curr.id);
      if (slideIdx > 0) {
        return authorSlides[slideIdx - 1];
      }
      const aIdx = authorOrder.indexOf(curr.userId);
      if (aIdx > 0) {
        const prevSlides = stories.filter(s => s.userId === authorOrder[aIdx - 1]);
        if (prevSlides.length > 0) return prevSlides[prevSlides.length - 1];
      }
      return curr;
    });
    setStoryProgressPct(0);
  }, [stories, authorOrder]);

  const advanceToNextStory = useCallback(() => {
    setActiveStory(curr => {
      if (!curr) return null;
      const authorSlides = stories.filter(s => s.userId === curr.userId);
      const slideIdx = authorSlides.findIndex(s => s.id === curr.id);
      if (slideIdx >= 0 && slideIdx < authorSlides.length - 1) {
        return authorSlides[slideIdx + 1];
      }
      const aIdx = authorOrder.indexOf(curr.userId);
      if (aIdx >= 0 && aIdx < authorOrder.length - 1) {
        return stories.find(s => s.userId === authorOrder[aIdx + 1]) || null;
      }
      return null;
    });
    setStoryProgressPct(0);
  }, [stories, authorOrder]);

  const jumpToAuthorGroup = useCallback(
    (delta: -1 | 1) => {
      setActiveStory(curr => {
        if (!curr) return null;
        if (authorOrder.length <= 1) {
          const authorSlides = stories.filter(s => s.userId === curr.userId);
          const idx = authorSlides.findIndex(s => s.id === curr.id);
          const nextIdx = idx + delta;
          if (nextIdx >= 0 && nextIdx < authorSlides.length) return authorSlides[nextIdx];
          return curr;
        }
        const aIdx = authorOrder.indexOf(curr.userId);
        const targetIdx = aIdx + delta;
        if (targetIdx < 0 || targetIdx >= authorOrder.length) return delta > 0 ? null : curr;
        return stories.find(s => s.userId === authorOrder[targetIdx]) || curr;
      });
      setStoryProgressPct(0);
    },
    [stories, authorOrder]
  );

  useEffect(() => {
    const openForUser = (uid: string) => {
      if (!uid) return;
      const found = stories.find(s => s.userId === uid);
      if (found) {
        setActiveStory(found);
        return;
      }
      apiGet<{ ok: boolean; stories: StoryItem[] }>('/api/stories')
        .then(res => {
          const list = res.stories || [];
          onStoriesChange(list);
          const match = list.find(s => s.userId === uid);
          if (match) setActiveStory(match);
        })
        .catch(() => {});
    };

    try {
      const pendingUid = localStorage.getItem('lm_pending_story_user');
      if (pendingUid) {
        localStorage.removeItem('lm_pending_story_user');
        openForUser(pendingUid);
      }
    } catch {
      // ignore
    }

    const onOpenEvent = (ev: Event) => {
      const uid = (ev as CustomEvent<{ userId?: string }>).detail?.userId;
      if (uid) openForUser(uid);
    };
    window.addEventListener('lm:open-user-story', onOpenEvent);
    return () => window.removeEventListener('lm:open-user-story', onOpenEvent);
  }, [stories, onStoriesChange]);

  useEffect(() => {
    const vid = storyVideoRef.current;
    if (!vid) return;
    if (storyPaused || storyViewersOpen) {
      vid.pause();
    } else {
      void vid.play().catch(() => {});
    }
  }, [storyPaused, storyViewersOpen, activeStory?.id]);

  useEffect(() => {
    if (!activeStory || storyPaused || storyViewersOpen) return;
    if (isVideoMediaUrl(activeStory.mediaUrl)) return;
    const durationMs = 6000;
    const stepMs = 60;
    const timer = window.setInterval(() => {
      setStoryProgressPct(prev => {
        const next = prev + (stepMs / durationMs) * 100;
        if (next >= 100) {
          advanceToNextStory();
          return 100;
        }
        return next;
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [activeStory, storyPaused, storyViewersOpen, advanceToNextStory]);

  async function openStoryViewers(storyId: string) {
    setStoryViewersOpen(true);
    setStoryPaused(true);
    try {
      const res = await apiGet<{ ok: boolean; viewers: typeof storyViewers }>(`/api/stories/${storyId}/viewers`);
      setStoryViewers(res.viewers || []);
    } catch {
      setStoryViewers([]);
    }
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
      onStoriesChange(prev =>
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

  async function deleteStory(storyId: string) {
    await api(`/api/stories/${storyId}?userId=${user.id}`, { method: 'DELETE' });
    setActiveStory(null);
    await onReloadFeed();
  }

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
    <>
      {/* Stories Strip */}
      <div
        style={{ paddingTop: 'max(14px, calc(env(safe-area-inset-top) + 8px))' }}
        className="px-3.5 sm:px-4 pb-3 flex items-center gap-3.5 sm:gap-4 overflow-x-auto no-scrollbar"
      >
        <div className="flex flex-col items-center gap-1.5 shrink-0 group">
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                if (myLatestStory) {
                  setActiveStory(myLatestStory);
                } else {
                  setStoryStudioOpen(true);
                }
              }}
              className="block rounded-full cursor-pointer"
            >
              {myLatestStory ? (
                <StoryActiveEmblem2026 size={52} />
              ) : (
                <UserAvatar initials={user.avatarInitials} avatarUrl={user.avatarUrl} size={50} />
              )}
            </button>
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setStoryStudioOpen(true);
              }}
              title="نشر قصة جديدة"
              className="absolute -bottom-0.5 -end-0.5 w-5 h-5 rounded-full bg-white text-black border-2 border-[#0A0A0C] flex items-center justify-center shadow-md cursor-pointer"
            >
              <Plus className="w-3 h-3" strokeWidth={2.8} />
            </button>
          </div>
          <span className="text-[11px] font-medium max-w-[64px] truncate text-[#A1A1AA]">
            {myStories.length > 1
              ? `${lang === 'ar' ? 'القصص' : 'Stories'} (${myStories.length})`
              : lang === 'ar'
                ? 'نشر قصة'
                : 'Add Story'}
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
              <div className="relative">
                <StoryActiveEmblem2026 size={52} />
                {slideCount > 1 && (
                  <span className="absolute -bottom-0.5 -end-0.5 min-w-[17px] h-4 px-1 rounded-full bg-[#181920] border border-white/15 text-white text-[9.5px] font-mono-num font-bold flex items-center justify-center">
                    {slideCount}
                  </span>
                )}
              </div>
              <span className="text-[11px] text-[#C4C4CC] group-hover:text-white max-w-[64px] truncate transition-colors">
                {formatShortDisplayName(st.displayName, 2, 14)}
              </span>
            </button>
          );
        })}
      </div>

      {/* Story Viewer */}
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
            onPointerDown={e => {
              swipeStartRef.current = { x: e.clientX, y: e.clientY, ts: Date.now() };
              setStoryPaused(true);
            }}
            onPointerUp={e => {
              setStoryPaused(false);
              const start = swipeStartRef.current;
              swipeStartRef.current = null;
              if (!start) return;
              const dx = e.clientX - start.x;
              const dy = Math.abs(e.clientY - start.y);
              if (Math.abs(dx) > 46 && Math.abs(dx) > dy * 1.1) {
                lastSwipeTsRef.current = Date.now();
                // Facebook-Style horizontal swipe smoothly switches between story authors (respects RTL!)
                const isRtl = lang !== 'en';
                const goNext = isRtl ? dx > 0 : dx < 0;
                jumpToAuthorGroup(goNext ? 1 : -1);
              }
            }}
            onPointerCancel={() => {
              swipeStartRef.current = null;
              setStoryPaused(false);
            }}
            style={{ touchAction: 'pan-y' }}
            className="relative w-full max-w-[420px] h-[86vh] rounded-[30px] overflow-hidden border border-white/[0.14] bg-black shadow-[0_32px_90px_rgba(0,0,0,0.9)] select-none"
          >
            {activeStory.mediaUrl.startsWith('text:') ? (
              <div
                className={`w-full h-full bg-gradient-to-br ${resolveStoryBgGradient(activeStory.mediaUrl)} flex items-center justify-center px-8 text-center`}
              >
                <div className="text-xl sm:text-2xl font-bold text-white leading-relaxed drop-shadow-[0_4px_20px_rgba(0,0,0,0.45)] break-words max-w-full">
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
              </div>
            ) : isVideoMediaUrl(activeStory.mediaUrl) ? (
              <video
                ref={storyVideoRef}
                key={activeStory.id}
                src={activeStory.mediaUrl}
                autoPlay
                playsInline
                muted={storyMuted}
                onLoadedMetadata={e => {
                  e.currentTarget.currentTime = 0;
                  setStoryProgressPct(0);
                  if (!storyPaused && !storyViewersOpen) {
                    void e.currentTarget.play().catch(() => {});
                  }
                }}
                onTimeUpdate={e => {
                  const vid = e.currentTarget;
                  const capDur = Math.min(60, Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 60);
                  setStoryProgressPct(Math.min(100, (vid.currentTime / capDur) * 100));
                  if (vid.currentTime >= 60) {
                    advanceToNextStory();
                  }
                }}
                onEnded={() => advanceToNextStory()}
                className="w-full h-full object-contain bg-black"
              />
            ) : (
              <img src={activeStory.mediaUrl} alt="" className="w-full h-full object-cover" />
            )}

            {stories.length > 1 && (
              <div className="absolute inset-x-0 top-16 bottom-36 z-10 flex">
                <button
                  type="button"
                  aria-label={lang === 'en' ? 'Previous Story' : 'القصة التالية'}
                  onClick={e => {
                    e.stopPropagation();
                    if (Date.now() - lastSwipeTsRef.current < 260) return;
                    if (lang === 'en') goToPrevStory();
                    else advanceToNextStory();
                  }}
                  className="w-1/3 h-full bg-transparent cursor-pointer"
                />
                <div className="flex-1" />
                <button
                  type="button"
                  aria-label={lang === 'en' ? 'Next Story' : 'القصة السابقة'}
                  onClick={e => {
                    e.stopPropagation();
                    if (Date.now() - lastSwipeTsRef.current < 260) return;
                    if (lang === 'en') advanceToNextStory();
                    else goToPrevStory();
                  }}
                  className="w-1/3 h-full bg-transparent cursor-pointer"
                />
              </div>
            )}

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
                {isVideoMediaUrl(activeStory.mediaUrl) && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      setStoryMuted(m => !m);
                    }}
                    title={storyMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
                    className="w-8 h-8 rounded-full bg-black/65 border border-white/15 text-white flex items-center justify-center cursor-pointer"
                  >
                    <AudioWave2026Icon muted={storyMuted} className="w-4 h-4" />
                  </button>
                )}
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

            <div className="absolute inset-x-0 bottom-0 z-20 p-4 pt-12 bg-gradient-to-t from-black/95 via-black/75 to-transparent space-y-3">
              {activeStory.caption && !activeStory.mediaUrl.startsWith('text:') && (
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

              <div className="flex items-center justify-around gap-1 py-1">
                {REACTION_LIST.slice(0, 6).map(rx => {
                  const chosen = activeStory.myReaction === rx.id;
                  const count = activeStory.reactions?.[rx.id] || 0;
                  return (
                    <motion.button
                      key={rx.id}
                      type="button"
                      whileTap={{ scale: 0.9 }}
                      onClick={() => handleStoryReact(activeStory.id, rx.id)}
                      title={rx.label}
                      className={`px-1.5 py-1 flex items-center gap-1 cursor-pointer drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] ${
                        chosen ? 'opacity-100' : 'opacity-90'
                      }`}
                    >
                      {rx.renderIcon(24)}
                      {count > 0 && <span className="text-[11px] font-mono-num font-bold text-white drop-shadow">{count}</span>}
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

      {/* Full-Page Instagram + WhatsApp Story Creator Studio */}
      <StoryCreatorFullPage
        open={storyStudioOpen}
        user={user}
        lang={lang}
        onClose={() => setStoryStudioOpen(false)}
        onPublished={onReloadFeed}
        onUploadError={onUploadError}
      />
    </>
  );
});
