import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Swiper, SwiperSlide } from 'swiper/react';
import { Keyboard } from 'swiper/modules';
import type { Swiper as SwiperClass } from 'swiper';
import 'swiper/css';
import {
  Bookmark,
  Check,
  Eye,
  FastForward,
  Heart,
  LayoutGrid,
  MessageCircle,
  Plus,
  Share2,
} from 'lucide-react';
import { ConversationItem, Lang, ShortVideoItem, UserProfile } from '../../types';
import { VolumeOrbControl, readSavedMediaVolume, saveMediaVolume } from '../shared/VolumeOrbControl';
import { RichMessageText, UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { TapBurstItem, TapBurstOverlay, createTapBurst } from '../shared/TapComboBurst';
import { MusicDisc2026Icon, PulsePlayGlyph } from '../shared/Icons2026Pro';
import { ActionMenuOrb } from '../shared/ActionOrb2026';
import { PullRefreshBlack2026, usePullRefreshTouch } from '../shared/PullRefreshBlack2026';
import { ReportContentModal, ReportRequest, SensitiveMediaShield } from '../shared/SensitiveShield';
import { useLayout } from '../../context/LayoutContext';
import { api, apiGet, apiPost } from '../../lib/api';
import { formatShortDisplayName } from '../../lib/nameFormat';
import { compactNum, fmtSec } from './pulseHelpers';
import { PulseShareSheet } from './PulseShareSheet';
import { PulseCommentsSheet } from './PulseCommentsSheet';
import { PulseCreatorStudio } from './PulseCreatorStudio';
import { PulseEditVideoModal } from './PulseEditVideoModal';
import { PulseAudioPage } from './PulseAudioPage';

interface ShortVideosViewProps {
  user: UserProfile;
  lang: Lang;
  focusedVideoId?: string | null;
  injectedAudio?: { key: number; url: string; title: string } | null;
  onConsumedInjectedAudio?: () => void;
  onOpenProfile?: (userId: string) => void;
  onOpenProfileByUsername?: (username: string) => void;
  onOpenHashtag?: (tag: string) => void;
  onOpenSocialWithAudio?: () => void;
}

export function ShortVideosView({
  user,
  lang,
  focusedVideoId = null,
  injectedAudio = null,
  onConsumedInjectedAudio,
  onOpenProfile,
  onOpenProfileByUsername,
  onOpenHashtag,
  onOpenSocialWithAudio,
}: ShortVideosViewProps) {
  const { bottomDockHidden, setBottomDockHidden } = useLayout();
  const [videos, setVideos] = useState<ShortVideoItem[]>([]);
  const [videoBuffering, setVideoBuffering] = useState(false);
  const likeInFlightRef = useRef<Record<string, boolean>>({});
  const [feedTab, setFeedTabState] = useState<'following' | 'friends' | 'for_you'>(() => {
    try {
      const saved = localStorage.getItem('lm_pulse_tab');
      if (saved === 'following' || saved === 'friends' || saved === 'for_you') return saved;
    } catch {
      // ignore
    }
    return 'for_you';
  });
  const [activeIndex, setActiveIndex] = useState<number>(0);

  const setFeedTab = useCallback((nextTab: 'following' | 'friends' | 'for_you') => {
    setFeedTabState(nextTab);
    try {
      localStorage.setItem('lm_pulse_tab', nextTab);
    } catch {
      // ignore
    }
  }, []);

  const [muted, setMuted] = useState(false);
  const [mediaVolume, setMediaVolume] = useState<number>(() => readSavedMediaVolume(0.85));
  const [paused, setPaused] = useState(false);
  const [speed2x, setSpeed2x] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(15);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubHover, setScrubHover] = useState(false);
  const scrubberBarRef = useRef<HTMLDivElement | null>(null);
  const [expandedCaptions, setExpandedCaptions] = useState<Record<string, boolean>>({});

  const [bursts, setBursts] = useState<TapBurstItem[]>([]);
  const comboRef = useRef({ count: 0, lastMs: 0 });
  const singleTapTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const prevSlideIdxRef = useRef(0);
  const swiperRef = useRef<SwiperClass | null>(null);
  const wheelLockUntilRef = useRef<number>(0);
  const videoRefs = useRef<Record<number, HTMLVideoElement | null>>({});

  const [drawerVideo, setDrawerVideo] = useState<ShortVideoItem | null>(null);
  const [shareVideo, setShareVideo] = useState<ShortVideoItem | null>(null);
  const [contacts, setContacts] = useState<ConversationItem[]>([]);
  const [sentToIds, setSentToIds] = useState<Record<string, boolean>>({});
  const [shareToast, setShareToast] = useState('');

  const [clearDisplayMode, setClearDisplayMode] = useState(false);
  const [clearNotice, setClearNotice] = useState('');
  const clearNoticeTimerRef = useRef<number | null>(null);
  const twoFingerSwipeRef = useRef<{ active: boolean; startX: number; handled: boolean }>({
    active: false,
    startX: 0,
    handled: false,
  });
  const viewedInSessionRef = useRef<Set<string>>(new Set());

  const [audioSheetTitle, setAudioSheetTitle] = useState<string | null>(null);
  const [audioSheetVideo, setAudioSheetVideo] = useState<ShortVideoItem | null>(null);
  const [reusedAudio, setReusedAudio] = useState<{ url: string; title: string } | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [trendingHashtags, setTrendingHashtags] = useState<string[]>(['#LM', '#القاهرة', '#تصوير', '#تقنية', '#موسيقى']);
  const [editingVideo, setEditingVideo] = useState<ShortVideoItem | null>(null);
  const [reportRequest, setReportRequest] = useState<ReportRequest | null>(null);
  const [revealedVideos, setRevealedVideos] = useState<Record<string, boolean>>({});

  const showToast = useCallback((msg: string) => {
    setShareToast(msg);
    setTimeout(() => setShareToast(cur => (cur === msg ? '' : cur)), 2000);
  }, []);

  const loadVideos = useCallback(async () => {
    const res = await apiGet<{ ok: boolean; videos: ShortVideoItem[] }>(`/api/videos?userId=${user.id}`);
    setVideos(res.videos);
  }, [user.id]);

  useEffect(() => {
    if (!injectedAudio) return;
    setReusedAudio({ url: injectedAudio.url, title: injectedAudio.title });
    setUploadOpen(true);
    onConsumedInjectedAudio?.();
  }, [injectedAudio, onConsumedInjectedAudio]);

  useEffect(() => {
    // Auto-collapse mobile bottom dock immediately upon entering Pulse (re-expands only on user orb tap or exit)
    setBottomDockHidden(true);
    loadVideos();
    const onFollowChanged = (e: Event) => {
      const det = (e as CustomEvent<{ userId?: string; following?: boolean }>).detail;
      if (det?.userId) {
        setVideos(prev =>
          prev.map(item => (item.userId === det.userId ? { ...item, isFollowingAuthor: Boolean(det.following) } : item))
        );
      }
    };
    window.addEventListener('lm:follow-changed', onFollowChanged);
    return () => {
      window.removeEventListener('lm:follow-changed', onFollowChanged);
      setBottomDockHidden(false);
    };
  }, [loadVideos, setBottomDockHidden]);

  useEffect(() => {
    apiGet<{ ok: boolean; hashtags: string[] }>('/api/hashtags/trending')
      .then(res => {
        if (Array.isArray(res.hashtags) && res.hashtags.length > 0) {
          setTrendingHashtags(res.hashtags.slice(0, 5));
        }
      })
      .catch(() => {});
    try {
      const staged = localStorage.getItem('lm_pulse_reused_audio');
      if (staged) {
        localStorage.removeItem('lm_pulse_reused_audio');
        const parsed = JSON.parse(staged) as { url?: string; title?: string };
        if (parsed?.url) {
          setReusedAudio({ url: parsed.url, title: parsed.title || 'صوت مستخدم' });
          setUploadOpen(true);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const onQuickCreate = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tab?: string }>).detail;
      if (detail?.tab === 'videos') {
        setUploadOpen(true);
      }
    };
    window.addEventListener('lm:quick-create', onQuickCreate);
    return () => window.removeEventListener('lm:quick-create', onQuickCreate);
  }, []);

  const orderedVideos = useMemo(() => {
    if (feedTab === 'following') {
      const followed = videos.filter(v => v.isFollowingAuthor || v.userId === user.id);
      return followed.length > 0 ? followed : [...videos].reverse();
    }
    if (feedTab === 'friends') {
      const friends = videos.filter(v => v.isFriendAuthor || v.userId === user.id);
      return friends.length > 0 ? friends : videos.filter(v => v.isFollowingAuthor || v.userId === user.id);
    }
    return videos;
  }, [videos, feedTab, user.id]);

  useEffect(() => {
    Object.values(videoRefs.current).forEach(el => {
      if (!el) return;
      el.volume = mediaVolume;
      el.muted = muted;
    });
  }, [mediaVolume, muted, activeIndex, orderedVideos.length]);

  const activeVideoId = orderedVideos[activeIndex]?.id ?? null;

  useEffect(() => {
    if (!focusedVideoId || orderedVideos.length === 0) return;
    const targetIdx = orderedVideos.findIndex(v => v.id === focusedVideoId);
    if (targetIdx >= 0) {
      setActiveIndex(targetIdx);
      swiperRef.current?.slideTo(targetIdx, 0);
    }
  }, [focusedVideoId, orderedVideos]);

  useEffect(() => {
    setPaused(false);
    setSpeed2x(false);
    setCurrentTime(0);
    const activeEl = videoRefs.current[activeIndex];
    setVideoBuffering(activeEl ? activeEl.readyState < 3 : true);
    Object.entries(videoRefs.current).forEach(([idxStr, el]) => {
      if (!el) return;
      el.playbackRate = 1;
      if (Number(idxStr) === activeIndex) {
        el.currentTime = 0;
        const p = el.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            el.muted = true;
            setMuted(true);
            el.play().catch(() => {
              setVideoBuffering(false);
            });
          });
        }
      } else {
        el.pause();
      }
    });
    if (!activeVideoId || viewedInSessionRef.current.has(activeVideoId)) return;
    const viewTimer = window.setTimeout(() => {
      if (viewedInSessionRef.current.has(activeVideoId)) return;
      viewedInSessionRef.current.add(activeVideoId);
      apiPost(`/api/videos/${activeVideoId}/view`, { userId: user.id }).catch(() => {});
    }, 1200);
    return () => window.clearTimeout(viewTimer);
  }, [activeIndex, activeVideoId, feedTab, user.id]);

  function handleSingleVideoWheel(e: React.WheelEvent<HTMLDivElement>) {
    if (drawerVideo || shareVideo || uploadOpen || editingVideo || reportRequest) return;
    if (Math.abs(e.deltaY) < 16) return;
    const now = Date.now();
    if (now < wheelLockUntilRef.current) return;
    wheelLockUntilRef.current = now + 620;
    if (e.deltaY > 0) swiperRef.current?.slideNext();
    else swiperRef.current?.slidePrev();
  }

  function togglePlayPause() {
    const el = videoRefs.current[activeIndex];
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
      setPaused(false);
    } else {
      el.pause();
      setPaused(true);
    }
  }

  function scrubTo(nextSec: number) {
    const el = videoRefs.current[activeIndex];
    if (!el) return;
    el.currentTime = nextSec;
    setCurrentTime(nextSec);
  }

  function scrubFromPointer(clientX: number) {
    const bar = scrubberBarRef.current;
    if (!bar || duration <= 0) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(rect.width, 1)));
    scrubTo(ratio * duration);
  }

  function handleStagePointerDown() {
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      const el = videoRefs.current[activeIndex];
      if (el && !el.paused) {
        longPressTriggeredRef.current = true;
        el.playbackRate = 2;
        setSpeed2x(true);
      }
    }, 280);
  }

  function releaseLongPressSpeed() {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (longPressTriggeredRef.current) {
      const el = videoRefs.current[activeIndex];
      if (el) el.playbackRate = 1;
      setSpeed2x(false);
    }
  }

  function toggleClearDisplayBySwipe() {
    setClearDisplayMode(prev => {
      const next = !prev;
      if (clearNoticeTimerRef.current) window.clearTimeout(clearNoticeTimerRef.current);
      setClearNotice(next ? 'الوضع الصافي مفعّل — اسحب بإصبعين للعودة' : 'تمت استعادة واجهة نبض');
      clearNoticeTimerRef.current = window.setTimeout(() => setClearNotice(''), 2000);
      return next;
    });
  }

  async function followCreator(creatorId: string) {
    if (creatorId === user.id) return;
    const prevFollowed = Boolean(videos.find(x => x.userId === creatorId)?.isFollowingAuthor);
    setVideos(prev =>
      prev.map(item => (item.userId === creatorId ? { ...item, isFollowingAuthor: !prevFollowed } : item))
    );
    try {
      const res = await apiPost<{ ok: boolean; following: boolean }>(`/api/users/${creatorId}/follow`, {
        followerId: user.id,
      });
      setVideos(prev =>
        prev.map(item => (item.userId === creatorId ? { ...item, isFollowingAuthor: res.following } : item))
      );
      window.dispatchEvent(
        new CustomEvent('lm:follow-changed', { detail: { userId: creatorId, following: Boolean(res.following) } })
      );
      showToast(res.following ? 'تمت المتابعة' : 'تم إلغاء المتابعة');
    } catch {
      loadVideos();
    }
  }

  async function toggleLike(v: ShortVideoItem, forceLike = false) {
    if (forceLike && v.likedByMe) return;
    if (likeInFlightRef.current[v.id]) return;
    likeInFlightRef.current[v.id] = true;

    const optimisticLiked = forceLike ? true : !v.likedByMe;
    const optimisticDelta = optimisticLiked === v.likedByMe ? 0 : optimisticLiked ? 1 : -1;
    if (optimisticDelta !== 0) {
      setVideos(prev =>
        prev.map(item =>
          item.id === v.id
            ? { ...item, likedByMe: optimisticLiked, likesCount: Math.max(0, item.likesCount + optimisticDelta) }
            : item
        )
      );
    }

    try {
      const res = await apiPost<{ ok: boolean; liked: boolean; likesCount?: number }>(`/api/videos/${v.id}/like`, {
        userId: user.id,
        forceLike,
      });
      setVideos(prev =>
        prev.map(item =>
          item.id === v.id
            ? {
                ...item,
                likedByMe: res.liked,
                likesCount: typeof res.likesCount === 'number' ? res.likesCount : item.likesCount,
              }
            : item
        )
      );
    } catch {
      loadVideos();
    } finally {
      likeInFlightRef.current[v.id] = false;
    }
  }

  function handleStageClick(e: React.MouseEvent<HTMLDivElement>, v: ShortVideoItem) {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const now = Date.now();

    if (now - comboRef.current.lastMs < 340) {
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      comboRef.current.count += 1;
      comboRef.current.lastMs = now;

      const burst = createTapBurst(x, y, comboRef.current.count);
      setBursts(prev => [...prev.slice(-14), burst]);
      setTimeout(() => setBursts(prev => prev.filter(b => b.id !== burst.id)), 900);
      toggleLike(v, true);
      return;
    }

    comboRef.current.count = 1;
    comboRef.current.lastMs = now;

    if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
    singleTapTimerRef.current = window.setTimeout(() => {
      togglePlayPause();
      singleTapTimerRef.current = null;
    }, 240);
  }

  const trackPulseShare = useCallback(
    (videoId: string, channel: string) => {
      apiPost<{ ok: boolean; counted: boolean; sharesCount: number }>('/api/shares/track', {
        targetType: 'video',
        targetId: videoId,
        userId: user.id,
        channel,
      })
        .then(res => {
          if (res.ok) {
            setVideos(prev =>
              prev.map(item => (item.id === videoId ? { ...item, sharesCount: res.sharesCount } : item))
            );
          }
        })
        .catch(() => {});
    },
    [user.id]
  );

  async function toggleSave(v: ShortVideoItem) {
    const nextSaved = !v.savedByMe;
    setVideos(prev =>
      prev.map(item =>
        item.id === v.id
          ? { ...item, savedByMe: nextSaved, savesCount: Math.max(0, item.savesCount + (nextSaved ? 1 : -1)) }
          : item
      )
    );
    try {
      const res = await apiPost<{ ok: boolean; saved: boolean }>(`/api/videos/${v.id}/save`, { userId: user.id });
      if (res.saved !== nextSaved) {
        setVideos(prev =>
          prev.map(item =>
            item.id === v.id
              ? { ...item, savedByMe: res.saved, savesCount: Math.max(0, item.savesCount + (res.saved ? 1 : -1)) }
              : item
          )
        );
      }
    } catch {
      loadVideos();
    }
  }

  async function openShareSheet(v: ShortVideoItem) {
    setShareVideo(v);
    setSentToIds({});
    try {
      const res = await apiGet<{ ok: boolean; conversations: ConversationItem[] }>('/api/conversations');
      setContacts(res.conversations);
    } catch {
      // ignore
    }
  }

  const sendPulseToContact = useCallback(
    async (conv: ConversationItem) => {
      if (!shareVideo) return;
      setSentToIds(prev => ({ ...prev, [conv.id]: true }));
      trackPulseShare(shareVideo.id, 'lm_chat');
      const deepUrl = `${window.location.origin}/pulse/${shareVideo.id}`;
      await apiPost(`/api/conversations/${conv.id}/messages`, {
        senderId: user.id,
        content: `${shareVideo.title.slice(0, 90)}\n${deepUrl}`,
        msgType: 'video_note',
        mediaUrl: shareVideo.posterUrl || shareVideo.videoUrl || '/uploads/seed/reel1.mp4',
      });
      showToast(`تم الإرسال إلى ${conv.title}`);
    },
    [shareVideo, trackPulseShare, user.id, showToast]
  );

  async function deleteOwnVideo(videoId: string) {
    await api(`/api/videos/${videoId}?userId=${user.id}`, { method: 'DELETE' });
    setVideos(prev => prev.filter(v => v.id !== videoId));
    showToast('تمت إزالة الفيديو');
  }

  function openAudioSheet(v: ShortVideoItem) {
    setAudioSheetVideo(v);
    setAudioSheetTitle(v.audioTitle || 'الصوت الأصلي');
  }

  const handleCommentsCountChange = useCallback((vidId: string, count: number) => {
    setVideos(prev => prev.map(v => (v.id === vidId ? { ...v, commentsCount: count } : v)));
  }, []);

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const pulsePull = usePullRefreshTouch<HTMLDivElement>({
    enabled: activeIndex === 0,
    onRefresh: loadVideos,
  });

  return (
    <div
      onWheel={handleSingleVideoWheel}
      {...pulsePull.touchHandlers}
      className="w-full h-full bg-black relative overflow-hidden flex items-center justify-center"
    >
      <PullRefreshBlack2026 pullDistance={pulsePull.pullDistance} refreshing={pulsePull.refreshing} />
      <div className="relative w-full h-full max-w-[500px] mx-auto bg-black overflow-hidden">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/70 via-black/30 to-transparent z-20" />
        {/* Centered Top Tabs */}
        <div
          style={{ top: 'max(14px, calc(env(safe-area-inset-top) + 8px))' }}
          className="absolute inset-x-3.5 sm:inset-x-4 z-30 flex items-center justify-between gap-2 pointer-events-none"
        >
          <VolumeOrbControl
            muted={muted}
            volume={mediaVolume}
            popoverSide="end"
            inlineFlow
            onToggleMute={() => {
              setMuted(prev => {
                const next = !prev;
                if (!next && mediaVolume <= 0.02) {
                  const restored = saveMediaVolume(0.85);
                  setMediaVolume(restored);
                }
                return next;
              });
            }}
            onVolumeChange={nextVol => {
              const saved = saveMediaVolume(nextVol);
              setMediaVolume(saved);
              const nextMuted = saved <= 0.02;
              setMuted(nextMuted);
              Object.values(videoRefs.current).forEach(el => {
                if (el) {
                  el.volume = saved;
                  el.muted = nextMuted;
                }
              });
            }}
          />

          <div className="pointer-events-auto flex items-center gap-3.5 sm:gap-5 text-[13.5px] sm:text-[14.5px] font-bold py-1 drop-shadow-[0_1px_6px_rgba(0,0,0,0.95)] transition-all duration-200 min-w-0">
            {[
              { id: 'following' as const, ar: 'متابعون', en: 'Following' },
              { id: 'friends' as const, ar: 'أصدقاء', en: 'Friends' },
              { id: 'for_you' as const, ar: 'لك', en: 'For You' },
            ].map(tab => {
              const active = feedTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFeedTab(tab.id)}
                  className={`pb-0.5 relative transition-colors cursor-pointer drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] ${
                    active ? 'text-white' : 'text-white/70 hover:text-white'
                  }`}
                >
                  <span>{lang === 'ar' ? tab.ar : tab.en}</span>
                  {active && <span className="absolute -bottom-0.5 inset-x-0.5 h-[2px] rounded-full bg-white" />}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            aria-label="نشر فيديو جديد"
            className="pointer-events-auto p-1.5 text-white hover:text-[#FE2C55] flex items-center justify-center cursor-pointer drop-shadow-[0_1px_5px_rgba(0,0,0,0.95)] active:scale-95 transition-all"
          >
            <Plus className="w-6 h-6" strokeWidth={2.6} />
          </button>
        </div>

        {speed2x && (
          <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-40 px-3.5 py-1 rounded-full bg-black/70 backdrop-blur-md border border-white/15 text-xs font-mono-num font-semibold text-white flex items-center gap-1.5">
            <FastForward className="w-3.5 h-3.5 fill-current" />
            <span>2x</span>
          </div>
        )}

        <Swiper
          direction="vertical"
          modules={[Keyboard]}
          keyboard={{ enabled: true }}
          initialSlide={activeIndex}
          speed={400}
          slidesPerView={1}
          onSwiper={(sw: SwiperClass) => {
            swiperRef.current = sw;
          }}
          onSlideChange={(sw: SwiperClass) => {
            const nextIdx = sw.activeIndex;
            if (nextIdx > prevSlideIdxRef.current) setBottomDockHidden(true);
            prevSlideIdxRef.current = nextIdx;
            setActiveIndex(nextIdx);
          }}
          className="w-full h-full"
        >
          {orderedVideos.map((v, idx) => {
            const isLong = v.title.length > 78;
            const isExpanded = Boolean(expandedCaptions[v.id]);

            return (
              <SwiperSlide key={`${feedTab}-${v.id}`} className="w-full h-full relative bg-black">
                <div
                  onPointerDown={handleStagePointerDown}
                  onPointerUp={releaseLongPressSpeed}
                  onPointerLeave={releaseLongPressSpeed}
                  onPointerCancel={releaseLongPressSpeed}
                  onTouchStart={e => {
                    if (e.touches.length === 2) {
                      releaseLongPressSpeed();
                      const avgX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
                      twoFingerSwipeRef.current = { active: true, startX: avgX, handled: false };
                    }
                  }}
                  onTouchMove={e => {
                    const st = twoFingerSwipeRef.current;
                    if (!st.active || st.handled || e.touches.length < 2) return;
                    const avgX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
                    if (Math.abs(avgX - st.startX) >= 42) {
                      st.handled = true;
                      toggleClearDisplayBySwipe();
                    }
                  }}
                  onTouchEnd={e => {
                    if (e.touches.length < 2) twoFingerSwipeRef.current.active = false;
                  }}
                  onContextMenu={e => e.preventDefault()}
                  onClick={e => handleStageClick(e, v)}
                  style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}
                  className="w-full h-full relative cursor-pointer select-none"
                >
                  {idx === activeIndex ? (
                    <video
                      ref={el => {
                        videoRefs.current[idx] = el;
                        if (el) {
                          el.volume = mediaVolume;
                        }
                      }}
                      src={v.videoUrl || '/uploads/seed/reel1.mp4'}
                      poster={v.posterUrl || undefined}
                      autoPlay
                      loop
                      playsInline
                      preload="auto"
                      muted={muted}
                      disablePictureInPicture
                      controlsList="nodownload noplaybackrate"
                      onContextMenu={e => e.preventDefault()}
                      onLoadStart={() => setVideoBuffering(true)}
                      onWaiting={() => setVideoBuffering(true)}
                      onLoadedData={() => setVideoBuffering(false)}
                      onCanPlay={() => setVideoBuffering(false)}
                      onCanPlayThrough={() => setVideoBuffering(false)}
                      onPlaying={() => setVideoBuffering(false)}
                      onError={() => setVideoBuffering(false)}
                      onTimeUpdate={e => {
                        setVideoBuffering(false);
                        if (!isScrubbing) {
                          setCurrentTime(e.currentTarget.currentTime);
                          if (e.currentTarget.duration) setDuration(e.currentTarget.duration);
                        }
                      }}
                      onLoadedMetadata={e => {
                        if (e.currentTarget.duration) setDuration(e.currentTarget.duration);
                      }}
                      className={`pointer-events-none w-full h-full bg-black select-none ${
                        v.orientation === 'landscape' ? 'object-contain' : 'object-cover'
                      }`}
                    />
                  ) : v.posterUrl ? (
                    <img
                      src={v.posterUrl}
                      alt=""
                      loading="lazy"
                      draggable={false}
                      className={`pointer-events-none w-full h-full bg-black select-none ${
                        v.orientation === 'landscape' ? 'object-contain' : 'object-cover'
                      }`}
                    />
                  ) : (
                    <div className="pointer-events-none w-full h-full bg-[#0C0C10]" />
                  )}

                  {idx === activeIndex && videoBuffering && !paused && (
                    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                      <span className="w-9 h-9 rounded-full border-2 border-white/25 border-t-white animate-spin" />
                    </div>
                  )}

                  {idx === activeIndex && <TapBurstOverlay items={bursts} />}

                  {v.isSensitive && !revealedVideos[v.id] && (
                    <SensitiveMediaShield
                      revealed={false}
                      onReveal={() => setRevealedVideos(prev => ({ ...prev, [v.id]: true }))}
                    />
                  )}

                  {idx === activeIndex && paused && (!v.isSensitive || revealedVideos[v.id]) && (
                    <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                      <PulsePlayGlyph className="w-[72px] h-[72px] drop-shadow-[0_6px_24px_rgba(0,0,0,0.45)]" />
                    </div>
                  )}

                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-60 bg-gradient-to-t from-black/90 via-black/40 to-transparent" />

                  {!clearDisplayMode && (
                    <div
                      onClick={e => e.stopPropagation()}
                      onPointerDown={e => e.stopPropagation()}
                      className={`absolute z-20 space-y-1.5 transition-all duration-200 ease-out md:bottom-12 md:start-4 md:end-20 md:items-start md:text-start flex flex-col ${
                        bottomDockHidden
                          ? 'bottom-[max(48px,calc(env(safe-area-inset-bottom)+42px))] start-4 end-20 items-start text-start'
                          : 'bottom-[calc(118px+env(safe-area-inset-bottom))] start-4 end-20 items-start text-start'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-sm font-semibold text-white max-w-full min-w-0">
                        <button
                          type="button"
                          onClick={() => onOpenProfile?.(v.userId)}
                          className="inline-flex items-center gap-2 hover:underline cursor-pointer min-w-0 max-w-full"
                        >
                          <span className="shrink-0">
                            <UserAvatar initials={v.avatarInitials} avatarUrl={v.avatarUrl} size={30} />
                          </span>
                          <span className="truncate max-w-[180px] text-sm font-semibold">{formatShortDisplayName(v.displayName)}</span>
                        </button>
                        {v.verified && (
                          <span className="shrink-0">
                            <VerifiedIcon />
                          </span>
                        )}
                        {v.userId !== user.id && !v.isFollowingAuthor && (
                          <button
                            type="button"
                            onClick={() => followCreator(v.userId)}
                            className="ms-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)] inline-flex items-center gap-1 cursor-pointer transition-colors shrink-0 border bg-[#FE2C55]/90 border-[#FE2C55] text-white"
                          >
                            <Plus className="w-3 h-3" strokeWidth={2.8} />
                            <span>{lang === 'en' ? 'Follow' : 'متابعة'}</span>
                          </button>
                        )}
                      </div>

                      {v.title && (
                        <div className="text-[13.5px] text-white/95 leading-snug max-w-full break-words">
                          {isLong && !isExpanded ? (
                            <div className="inline">
                              <RichMessageText
                                text={`${v.title.slice(0, 74)}...`}
                                onMentionClick={onOpenProfileByUsername}
                                onHashtagClick={onOpenHashtag}
                              />{' '}
                              <button
                                type="button"
                                onClick={() => setExpandedCaptions(prev => ({ ...prev, [v.id]: true }))}
                                className="text-white/85 hover:text-white font-semibold cursor-pointer inline"
                              >
                                المزيد
                              </button>
                            </div>
                          ) : (
                            <div className="inline">
                              <RichMessageText
                                text={v.title}
                                onMentionClick={onOpenProfileByUsername}
                                onHashtagClick={onOpenHashtag}
                              />
                              {isLong && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedCaptions(prev => ({ ...prev, [v.id]: false }))}
                                  className="ms-1.5 text-white/85 hover:text-white font-semibold cursor-pointer inline"
                                >
                                  أقل
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {(() => {
                        if (!v.tags || (!isExpanded && isLong)) return null;
                        const titleTags = new Set(
                          (v.title.match(/#[\p{L}\p{N}_]+/gu) || []).map(tag => tag.toLowerCase())
                        );
                        const extraTokens = v.tags
                          .trim()
                          .split(/\s+/)
                          .filter(tok => tok && !titleTags.has(tok.toLowerCase()));
                        if (extraTokens.length === 0) return null;
                        return (
                          <div className="text-xs text-[#25F4EE] max-w-full">
                            <RichMessageText
                              text={extraTokens.join(' ')}
                              onMentionClick={onOpenProfileByUsername}
                              onHashtagClick={onOpenHashtag}
                            />
                          </div>
                        );
                      })()}

                      <button
                        type="button"
                        onClick={() => openAudioSheet(v)}
                        className="flex items-center gap-2 text-xs text-white/90 hover:text-[#25F4EE] pt-0.5 max-w-full justify-start cursor-pointer transition-colors"
                      >
                        <MusicDisc2026Icon active className="w-4 h-4 shrink-0" />
                        <span className="truncate">{v.audioTitle}</span>
                      </button>
                    </div>
                  )}

                  {clearNotice && (
                    <div className="pointer-events-none absolute top-20 inset-x-4 z-40 flex justify-center">
                      <div className="px-3.5 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-[11.5px] font-semibold text-white inline-flex items-center gap-1.5">
                        <Eye className="w-3.5 h-3.5 text-[#25F4EE]" />
                        <span>{clearNotice}</span>
                      </div>
                    </div>
                  )}

                  {!clearDisplayMode && (
                    <div
                      onClick={e => e.stopPropagation()}
                      onPointerDown={e => e.stopPropagation()}
                      className={`absolute end-3 z-20 flex flex-col items-center gap-4 transition-all duration-200 ease-out md:bottom-12 ${
                        bottomDockHidden
                          ? 'bottom-[max(48px,calc(env(safe-area-inset-bottom)+42px))]'
                          : 'bottom-[calc(118px+env(safe-area-inset-bottom))]'
                      }`}
                    >
                      {!v.isFollowingAuthor && v.userId !== user.id && (
                        <div className="relative mb-1">
                          <button
                            type="button"
                            onClick={() => onOpenProfile?.(v.userId)}
                            title={formatShortDisplayName(v.displayName)}
                            className="block rounded-full cursor-pointer"
                          >
                            <UserAvatar initials={v.avatarInitials} avatarUrl={v.avatarUrl} size={42} />
                          </button>

                          <button
                            type="button"
                            onClick={() => followCreator(v.userId)}
                            title={lang === 'en' ? `Follow ${formatShortDisplayName(v.displayName)}` : `متابعة ${formatShortDisplayName(v.displayName)}`}
                            className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full border-2 border-black flex items-center justify-center cursor-pointer bg-[#FE2C55] text-white"
                          >
                            <Plus className="w-3 h-3" strokeWidth={3} />
                          </button>
                        </div>
                      )}
                      {v.userId === user.id && (
                        <div className="relative mb-1">
                          <button
                            type="button"
                            onClick={() => onOpenProfile?.(v.userId)}
                            title={formatShortDisplayName(v.displayName)}
                            className="block rounded-full cursor-pointer"
                          >
                            <UserAvatar initials={v.avatarInitials} avatarUrl={v.avatarUrl} size={42} />
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => toggleLike(v)}
                        className="flex flex-col items-center gap-1 cursor-pointer active:scale-95 transition-transform"
                      >
                        <Heart
                          className={`w-7 h-7 ${v.likedByMe ? 'text-[#FE2C55] fill-current' : 'text-white'}`}
                          strokeWidth={2}
                        />
                        <span className="text-[11.5px] font-semibold font-mono-num text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
                          {compactNum(v.likesCount)}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDrawerVideo(v)}
                        className="flex flex-col items-center gap-1 cursor-pointer active:scale-95 transition-transform"
                      >
                        <MessageCircle className="w-7 h-7 text-white" strokeWidth={2} />
                        <span className="text-[11.5px] font-semibold font-mono-num text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
                          {compactNum(v.commentsCount)}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleSave(v)}
                        className="flex flex-col items-center gap-1 cursor-pointer active:scale-95 transition-transform"
                      >
                        <Bookmark
                          className={`w-7 h-7 ${v.savedByMe ? 'text-[#FACC15] fill-current' : 'text-white'}`}
                          strokeWidth={2}
                        />
                        <span className="text-[11.5px] font-semibold font-mono-num text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
                          {compactNum(v.savesCount)}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openShareSheet(v)}
                        title={lang === 'en' ? 'Share' : 'مشاركة'}
                        className="flex flex-col items-center gap-1 cursor-pointer active:scale-95 transition-transform"
                      >
                        <Share2 className="w-7 h-7 text-white" strokeWidth={2} />
                        <span className="text-[11.5px] font-semibold font-mono-num text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
                          {compactNum(v.sharesCount)}
                        </span>
                      </button>

                      {v.userId === user.id && (
                        <ActionMenuOrb
                          align="end"
                          direction="up"
                          editLabel="تعديل الفيديو"
                          removeLabel="إزالة الفيديو"
                          onEdit={() => setEditingVideo(v)}
                          onRemove={() => deleteOwnVideo(v.id)}
                        />
                      )}

                      <div className="relative">
                        {bottomDockHidden && (
                          <button
                            type="button"
                            onClick={() => setBottomDockHidden(false)}
                            aria-label="إظهار الشريط السفلي"
                            title="الشريط السفلي"
                            className="md:hidden absolute end-full me-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-transparent text-white/75 hover:text-white flex items-center justify-center cursor-pointer drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]"
                          >
                            <LayoutGrid className="w-[18px] h-[18px]" strokeWidth={1.9} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openAudioSheet(v)}
                          title={v.audioTitle || 'صفحة الصوت'}
                          className="p-1 text-white hover:text-[#25F4EE] flex items-center justify-center cursor-pointer drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]"
                        >
                          <MusicDisc2026Icon active className="w-6 h-6" />
                        </button>
                      </div>
                    </div>
                  )}

                  {idx === activeIndex && (
                    <div
                      dir="ltr"
                      onClick={e => e.stopPropagation()}
                      onMouseEnter={() => setScrubHover(true)}
                      onMouseLeave={() => {
                        if (!isScrubbing) setScrubHover(false);
                      }}
                      onPointerDown={e => {
                        e.stopPropagation();
                        e.currentTarget.setPointerCapture(e.pointerId);
                        setIsScrubbing(true);
                        scrubFromPointer(e.clientX);
                      }}
                      onPointerMove={e => {
                        if (!isScrubbing) return;
                        e.stopPropagation();
                        scrubFromPointer(e.clientX);
                      }}
                      onPointerUp={e => {
                        e.stopPropagation();
                        setIsScrubbing(false);
                        setScrubHover(false);
                      }}
                      onPointerCancel={e => {
                        e.stopPropagation();
                        setIsScrubbing(false);
                        setScrubHover(false);
                      }}
                      className={`absolute md:inset-x-4 z-30 h-9 flex items-center cursor-pointer touch-none select-none transition-all duration-200 md:bottom-2 ${
                        bottomDockHidden
                          ? 'inset-x-3 bottom-[max(14px,calc(env(safe-area-inset-bottom)+10px))]'
                          : 'inset-x-3 bottom-[calc(82px+env(safe-area-inset-bottom))]'
                      }`}
                    >
                      {isScrubbing && (
                        <div className="pointer-events-none absolute -top-11 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-[#161823]/95 border border-white/15 text-[13px] font-mono-num text-white flex items-center gap-2 whitespace-nowrap">
                          <span className="font-bold text-white">{fmtSec(currentTime)}</span>
                          <span className="text-white/40">/</span>
                          <span className="text-white/75">{fmtSec(duration)}</span>
                        </div>
                      )}

                      <div
                        ref={scrubberBarRef}
                        className={`relative w-full rounded-full bg-white/30 transition-all duration-150 ${
                          isScrubbing || scrubHover ? 'h-[8px]' : 'h-[4px]'
                        }`}
                      >
                        <div style={{ width: `${progressPct}%` }} className="h-full rounded-full bg-[#FE2C55] relative">
                          <span
                            className={`absolute -end-2 top-1/2 -translate-y-1/2 rounded-full bg-white border border-black/30 block transition-all duration-150 ${
                              isScrubbing || scrubHover ? 'w-4 h-4' : 'w-2.5 h-2.5'
                            }`}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </SwiperSlide>
            );
          })}
        </Swiper>

        {shareToast && (
          <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-1.5 rounded-full bg-[#1C1D24]/95 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap">
            <Check className="w-3.5 h-3.5 text-[#25F4EE]" strokeWidth={2.5} />
            <span>{shareToast}</span>
          </div>
        )}

        <PulseShareSheet
          video={shareVideo}
          currentUserId={user.id}
          lang={lang}
          contacts={contacts}
          sentToIds={sentToIds}
          onClose={() => setShareVideo(null)}
          onSendToContact={sendPulseToContact}
          onTrackShare={trackPulseShare}
          onShowToast={showToast}
          onRequestReport={setReportRequest}
        />

        <PulseCommentsSheet
          video={drawerVideo}
          user={user}
          lang={lang}
          onClose={() => setDrawerVideo(null)}
          onCommentsCountChange={handleCommentsCountChange}
          onShowToast={showToast}
          onOpenProfile={onOpenProfile}
          onOpenProfileByUsername={onOpenProfileByUsername}
          onOpenHashtag={onOpenHashtag}
        />
      </div>

      <PulseCreatorStudio
        open={uploadOpen}
        userId={user.id}
        lang={lang}
        trendingHashtags={trendingHashtags}
        reusedAudio={reusedAudio}
        onClearReusedAudio={() => setReusedAudio(null)}
        onClose={() => setUploadOpen(false)}
        onPublished={async () => {
          await loadVideos();
          setActiveIndex(0);
          swiperRef.current?.slideTo(0, 0);
        }}
        onShowToast={showToast}
      />

      <PulseEditVideoModal
        video={editingVideo}
        currentUserId={user.id}
        onClose={() => setEditingVideo(null)}
        onSaved={updated => {
          setVideos(prev => prev.map(v => (v.id === updated.id ? { ...v, ...updated } : v)));
          showToast('تم حفظ تعديلات الفيديو');
        }}
      />

      <PulseAudioPage
        audioTitle={audioSheetTitle}
        audioVideo={audioSheetVideo}
        videos={videos}
        orderedVideos={orderedVideos}
        lang={lang}
        onClose={() => setAudioSheetTitle(null)}
        onUseAudioInPulse={(url, title) => {
          if (url) setReusedAudio({ url, title });
          setAudioSheetTitle(null);
          setAudioSheetVideo(null);
          setUploadOpen(true);
        }}
        onUseAudioInSocial={(url, title) => {
          if (url) {
            try {
              localStorage.setItem('lm_social_reused_audio', JSON.stringify({ url, title }));
            } catch {
              // ignore
            }
          }
          setAudioSheetTitle(null);
          setAudioSheetVideo(null);
          onOpenSocialWithAudio?.();
        }}
        onSelectVideoIndex={idx => {
          setActiveIndex(idx);
          swiperRef.current?.slideTo(idx, 0);
        }}
      />

      <ReportContentModal
        request={reportRequest}
        reporterId={user.id}
        lang={lang}
        onClose={() => setReportRequest(null)}
        onReported={res => {
          if (res.targetType === 'video') {
            setVideos(prev =>
              prev.map(v =>
                v.id === res.targetId ? { ...v, reportsCount: res.reportsCount, isSensitive: res.isSensitive } : v
              )
            );
          }
        }}
      />
    </div>
  );
}
