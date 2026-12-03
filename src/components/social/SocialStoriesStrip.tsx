import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Eye, Image as ImageIcon, MessageCircle, Plus, Send, Type } from 'lucide-react';
import type { Lang, StoryItem, UserProfile } from '../../types';
import { RichMessageText, UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { REACTION_LIST, resolveReaction } from '../shared/TelegramReactions';
import { QuickRemovePill } from '../shared/ActionOrb2026';
import { CloseOrbButton, PublishActionButton, StudioModalOverlay } from '../shared/ModalChrome2026';
import { useBackLayer } from '../../context/LayoutContext';
import { api, apiGet, apiPost, apiUploadFile } from '../../lib/api';
import { formatRelativeTime } from '../../lib/time';
import { isVideoMediaUrl } from './socialHelpers';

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

const STORY_BG_PRESETS = [
  { id: 'sunset', label: 'شفق', grad: 'from-[#3B0D1E] via-[#7A1638] to-[#14080E]', swatch: '#E11D48' },
  { id: 'obsidian', label: 'أوبسيديان', grad: 'from-[#1C1F2B] via-[#12131A] to-[#08090C]', swatch: '#27272A' },
  { id: 'cyan', label: 'محيط', grad: 'from-[#092C38] via-[#0E4A5A] to-[#07151C]', swatch: '#06B6D4' },
  { id: 'amber', label: 'ذهبي', grad: 'from-[#422306] via-[#6E3E0B] to-[#1A0D03]', swatch: '#F59E0B' },
  { id: 'emerald', label: 'زمردي', grad: 'from-[#073327] via-[#0B523F] to-[#051813]', swatch: '#10B981' },
] as const;

function resolveStoryBgGradient(mediaUrl: string): string {
  const key = mediaUrl.replace(/^text:/, '');
  return STORY_BG_PRESETS.find(p => p.id === key)?.grad || STORY_BG_PRESETS[0].grad;
}

/**
 * Self-contained Stories Strip + Full-Screen Story Viewer (60ms progress timer, reactions,
 * viewers list, DM reply) + Modern Story Studio Modal (24h auto-expiry).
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
  const [storyMode, setStoryMode] = useState<'media' | 'text'>('media');
  const [storyBgPreset, setStoryBgPreset] = useState<string>('sunset');
  const [storyMediaUrl, setStoryMediaUrl] = useState<string | null>(null);
  const [storyCaption, setStoryCaption] = useState('');
  const [uploadingStory, setUploadingStory] = useState(false);
  const [publishingStory, setPublishingStory] = useState(false);
  const storyFileRef = useRef<HTMLInputElement | null>(null);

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

  async function handleStoryFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploadingStory(true);
    try {
      const up = await apiUploadFile(f, 'story');
      setStoryMediaUrl(up.url);
    } catch (err) {
      onUploadError(err);
    } finally {
      setUploadingStory(false);
      e.target.value = '';
    }
  }

  async function publishStory(e: React.FormEvent) {
    e.preventDefault();
    const isTextMode = storyMode === 'text';
    const targetMedia = isTextMode ? `text:${storyBgPreset}` : storyMediaUrl;
    if (!targetMedia || (isTextMode && !storyCaption.trim()) || publishingStory) return;
    setPublishingStory(true);
    try {
      await apiPost('/api/stories', {
        userId: user.id,
        mediaUrl: targetMedia,
        caption: storyCaption.trim(),
      });
      setStoryStudioOpen(false);
      setStoryMediaUrl(null);
      setStoryCaption('');
      setStoryMode('media');
      await onReloadFeed();
    } finally {
      setPublishingStory(false);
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
      <input
        ref={storyFileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"
        onChange={handleStoryFile}
        className="hidden"
      />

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
            onPointerDown={() => setStoryPaused(true)}
            onPointerUp={() => setStoryPaused(false)}
            onPointerCancel={() => setStoryPaused(false)}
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
              <video src={activeStory.mediaUrl} autoPlay loop playsInline className="w-full h-full object-cover" />
            ) : (
              <img src={activeStory.mediaUrl} alt="" className="w-full h-full object-cover" />
            )}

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

      {/* Story Studio Upload Modal */}
      {storyStudioOpen && (
        <StudioModalOverlay onClose={() => setStoryStudioOpen(false)}>
          <form onSubmit={publishStory}>
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-white">إنشاء قصة</span>
                <span className="px-2 py-0.5 rounded-full bg-white/[0.08] text-[10px] font-semibold text-[#A6A7B2]">
                  24 ساعة
                </span>
              </div>
              <CloseOrbButton onClick={() => setStoryStudioOpen(false)} />
            </div>

            <div className="p-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-[#0C0C10] border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setStoryMode('media')}
                  className={`h-8 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    storyMode === 'media' ? 'bg-white text-black' : 'text-[#9E9EA8] hover:text-white'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>صورة / فيديو</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStoryMode('text')}
                  className={`h-8 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    storyMode === 'text' ? 'bg-white text-black' : 'text-[#9E9EA8] hover:text-white'
                  }`}
                >
                  <Type className="w-3.5 h-3.5" />
                  <span>قصة نصية</span>
                </button>
              </div>

              {storyMode === 'text' ? (
                <div className="space-y-3">
                  <div
                    className={`relative aspect-[9/13] max-h-[46vh] mx-auto rounded-[24px] overflow-hidden border border-white/[0.14] bg-gradient-to-br ${resolveStoryBgGradient(
                      `text:${storyBgPreset}`
                    )} flex items-center justify-center p-6`}
                  >
                    <textarea
                      value={storyCaption}
                      onChange={e => setStoryCaption(e.target.value)}
                      maxLength={220}
                      rows={4}
                      placeholder="اكتب قصتك..."
                      className="w-full bg-transparent text-center text-lg sm:text-xl font-bold text-white placeholder:text-white/45 outline-none resize-none leading-relaxed"
                    />
                  </div>
                  <div className="flex items-center justify-center gap-2.5">
                    {STORY_BG_PRESETS.map(p => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setStoryBgPreset(p.id)}
                        title={p.label}
                        style={{ backgroundColor: p.swatch }}
                        className={`w-7 h-7 rounded-full border-2 cursor-pointer transition-transform ${
                          storyBgPreset === p.id ? 'border-white scale-115 shadow-lg' : 'border-white/25 hover:scale-105'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {storyMediaUrl ? (
                    <div className="relative aspect-[9/13] max-h-[46vh] mx-auto rounded-[24px] overflow-hidden border border-white/[0.12] bg-black">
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
                        <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/85 to-transparent text-xs text-white text-center">
                          {storyCaption}
                        </div>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={uploadingStory}
                      onClick={() => storyFileRef.current?.click()}
                      className="w-full aspect-[9/11] max-h-[40vh] rounded-[24px] border border-dashed border-white/[0.18] hover:border-[#FB7185]/60 bg-[#0B0B0F] flex flex-col items-center justify-center gap-3 cursor-pointer transition-colors group"
                    >
                      <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#F59E0B]/20 via-[#FB7185]/20 to-[#FF2D55]/20 border border-[#FB7185]/35 flex items-center justify-center text-[#FB7185] group-hover:scale-105 transition-transform">
                        <ImageIcon className="w-6 h-6" />
                      </div>
                      <div className="text-xs font-semibold text-white">
                        {uploadingStory ? 'جارٍ الرفع...' : 'اختر صورة أو فيديو'}
                      </div>
                    </button>
                  )}

                  <input
                    value={storyCaption}
                    onChange={e => setStoryCaption(e.target.value)}
                    placeholder="تعليق مختصر (اختياري)..."
                    className="w-full h-11 rounded-2xl bg-[#0A0A0D] border border-white/[0.1] focus:border-[#FB7185]/50 px-3.5 text-xs text-white placeholder:text-[#63636C] outline-none transition-colors"
                  />
                </>
              )}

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
                  disabled={storyMode === 'text' ? !storyCaption.trim() : !storyMediaUrl}
                  label="نشر القصة"
                  loadingLabel="جارٍ النشر..."
                />
              </div>
            </div>
          </form>
        </StudioModalOverlay>
      )}
    </>
  );
});
