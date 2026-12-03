import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Swiper, SwiperSlide } from 'swiper/react';
import { Keyboard } from 'swiper/modules';
import type { Swiper as SwiperClass } from 'swiper';
import 'swiper/css';
import {
  ArrowUp,
  Eye,
  Heart,
  Mic,
  MicOff,
  Pin,
  Radio,
  RefreshCw,
  Share2,
  SlidersHorizontal,
  Square,
  Video,
  VideoOff,
} from 'lucide-react';
import { Lang, LiveChatMessage, LiveRoomItem, LiveRoomState, UserProfile } from '../../types';
import { UserAvatar } from '../shared/LmBrandMark';
import { PollPulse2026Icon } from '../shared/Icons2026Pro';
import { SplitComposerOrb } from '../layout/AppShell';
import type { SharePayload } from '../shared/ShareSheetModal';
import { useBackLayer, useLayout } from '../../context/LayoutContext';
import { TapBurstItem, TapBurstOverlay, createTapBurst } from '../shared/TapComboBurst';
import { ReportContentModal, ReportRequest, SensitiveMediaShield } from '../shared/SensitiveShield';
import { VolumeOrbControl, readSavedMediaVolume, saveMediaVolume } from '../shared/VolumeOrbControl';
import { PullRefreshBlack2026, usePullRefreshTouch } from '../shared/PullRefreshBlack2026';
import { api, apiGet, apiPost } from '../../lib/api';
import { RTC_CONFIG, sendWsSignal, subscribeWs } from '../../lib/wsHub';
import { t } from '../../lib/i18n';
import {
  formatCompact,
  formatLiveDuration,
  type BlockedLiveUser,
  type GoLiveBroadcastConfig,
  type LivePollPublic,
  type LiveReplyTarget,
  type PostLiveSummary,
} from './liveHelpers';
import { LiveVoiceAvatarStage } from './LiveVoiceAvatarStage';
import { LivePollCard } from './LivePollCard';
import { LiveCommentComposerBar, LiveCommentsOverlay } from './LiveCommentsFeed';
import { LiveGoLiveStudio } from './LiveGoLiveStudio';
import {
  LiveCommentModerationSheet,
  LiveHostControlSheet,
  LivePollCreatorModal,
  LivePostSummaryModal,
} from './LiveModerationSheets';

interface LiveViewProps {
  user: UserProfile;
  lang: Lang;
  lastWsEvent: { event: string; payload: unknown; ts: number } | null;
  onOpenProfile?: (userId: string) => void;
  onShare?: (payload: SharePayload) => void;
}

export function LiveView({ user, lang, lastWsEvent, onOpenProfile, onShare }: LiveViewProps) {
  const { setComposerFocused, mobileNavExpanded, setMobileNavExpanded } = useLayout();
  const [rooms, setRooms] = useState<LiveRoomItem[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string>(() => {
    try {
      const focusId = localStorage.getItem('lm_live_focus_room_id');
      if (focusId) {
        localStorage.removeItem('lm_live_focus_room_id');
        return focusId;
      }
    } catch {
      // ignore
    }
    return '';
  });
  const [activeIndex, setActiveIndex] = useState(0);
  const [roomState, setRoomState] = useState<LiveRoomState | null>(null);
  const roomStateCacheRef = useRef<Record<string, LiveRoomState>>({});

  const [pinMode, setPinMode] = useState(false);
  const [muted, setMuted] = useState(false);
  const [mediaVolume, setMediaVolume] = useState<number>(() => readSavedMediaVolume(0.85));
  const [volumeSliderOpen, setVolumeSliderOpen] = useState(false);
  const lastVolumeCloseTsRef = useRef(0);
  const handleVolumeSliderOpenChange = useCallback((open: boolean) => {
    setVolumeSliderOpen(prev => {
      if (prev && !open) lastVolumeCloseTsRef.current = Date.now();
      return open;
    });
  }, []);
  const [statusMsg, setStatusMsg] = useState('');
  const [cleanView, setCleanView] = useState(false);
  const twoFingerSwipeRef = useRef<{ startX: number; startY: number; triggered: boolean } | null>(null);

  const [replyToLiveComment, setReplyToLiveComment] = useState<LiveReplyTarget | null>(null);
  const activeRoomIdRef = useRef(activeRoomId);
  activeRoomIdRef.current = activeRoomId;

  const [tapProgress, setTapProgress] = useState(0);
  const [gaugePulse, setGaugePulse] = useState(false);
  const [optimisticLikes, setOptimisticLikes] = useState<Record<string, number>>({});
  const pendingLikeBatchRef = useRef<{ roomId: string; count: number; timer: number | null }>({
    roomId: '',
    count: 0,
    timer: null,
  });

  const [goLiveOpen, setGoLiveOpen] = useState(false);
  const [hostMicMuted, setHostMicMuted] = useState(false);
  const [hostCamOff, setHostCamOff] = useState(false);
  const [hostFacing, setHostFacing] = useState<'user' | 'environment'>('user');
  const [hostControlsOpen, setHostControlsOpen] = useState(false);
  useBackLayer(hostControlsOpen, 'live_host_controls', () => setHostControlsOpen(false));
  const [hostModerateMsg, setHostModerateMsg] = useState<LiveChatMessage | null>(null);
  const [blockedUsersList, setBlockedUsersList] = useState<BlockedLiveUser[]>([]);

  const [startingLive, setStartingLive] = useState(false);
  const [hostingRoomId, setHostingRoomId] = useState<string | null>(null);
  const [livePeerCount, setLivePeerCount] = useState(0);

  const [livePoll, setLivePoll] = useState<LivePollPublic | null>(null);
  const [myPollVotes, setMyPollVotes] = useState<Record<string, string>>({});
  const [pollCreatorOpen, setPollCreatorOpen] = useState(false);
  const [creatingPoll, setCreatingPoll] = useState(false);
  const [liveSummary, setLiveSummary] = useState<PostLiveSummary | null>(null);
  const [liveElapsedSec, setLiveElapsedSec] = useState(0);
  const broadcastStartedAtRef = useRef<number>(0);
  const broadcastTitleRef = useRef<string>('');
  const peakViewersRef = useRef<number>(1);

  const [viewerConnected, setViewerConnected] = useState(false);
  const [viewerConnecting, setViewerConnecting] = useState(false);

  const [reportRequest, setReportRequest] = useState<ReportRequest | null>(null);
  const [revealedRooms, setRevealedRooms] = useState<Record<string, boolean>>({});

  const [bursts, setBursts] = useState<TapBurstItem[]>([]);
  const comboRef = useRef({ count: 0, lastMs: 0 });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const gaugeRef = useRef<HTMLDivElement | null>(null);
  const swiperRef = useRef<SwiperClass | null>(null);
  const wheelLockUntilRef = useRef<number>(0);

  const slideVideoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const camVideoRef = useRef<HTMLVideoElement | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const remoteLiveVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteLiveStreamRef = useRef<MediaStream | null>(null);
  const hostPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const viewerPcRef = useRef<RTCPeerConnection | null>(null);
  const viewerHostClientRef = useRef<string | null>(null);

  const showNotice = useCallback((msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(cur => (cur === msg ? '' : cur)), 2800);
  }, []);

  const hostingRoomIdRef = useRef<string | null>(null);
  hostingRoomIdRef.current = hostingRoomId;

  useEffect(() => {
    const onUnload = () => {
      const rid = hostingRoomIdRef.current;
      if (!rid) return;
      try {
        fetch(`/api/live/rooms/${encodeURIComponent(rid)}?hostId=${encodeURIComponent(user.id)}`, {
          method: 'DELETE',
          keepalive: true,
        }).catch(() => {});
      } catch {
        // ignore
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [user.id]);

  useEffect(() => {
    const onQuickCreate = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tab?: string }>).detail;
      if (detail?.tab === 'live') {
        setGoLiveOpen(true);
      }
    };
    window.addEventListener('lm:quick-create', onQuickCreate);
    return () => window.removeEventListener('lm:quick-create', onQuickCreate);
  }, []);

  const loadRooms = useCallback(async () => {
    const res = await apiGet<{ ok: boolean; rooms: LiveRoomItem[] }>(`/api/live/rooms?userId=${user.id}`);
    const list = (res.rooms || []).filter(r => {
      // Never show an orphaned WebRTC room under our own account when we aren't actively broadcasting!
      if (r.scenePreset === 'webrtc_live' && r.hostId === user.id && hostingRoomIdRef.current !== r.id) {
        return false;
      }
      return true;
    });
    setRooms(list);
    if (list.length > 0) {
      const currentId = activeRoomIdRef.current;
      const idx = list.findIndex(r => r.id === currentId);
      if (idx >= 0) {
        setActiveIndex(idx);
      } else {
        setActiveIndex(0);
        setActiveRoomId(list[0].id);
      }
    }
  }, [user.id]);

  const loadState = useCallback(
    async (id: string) => {
      try {
        const res = await apiGet<{ ok: boolean; state: LiveRoomState }>(
          `/api/live/rooms/${id}/state?userId=${encodeURIComponent(user.id)}`
        );
        roomStateCacheRef.current[id] = res.state;
        setRoomState(prev => {
          if (prev && prev.roomId !== id && activeRoomIdRef.current !== id) return prev;
          return res.state;
        });
        setOptimisticLikes(prev => {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
      } catch {
        // room unavailable or blocked
      }
    },
    [user.id]
  );

  const loadPoll = useCallback(
    async (id: string) => {
      try {
        const res = await apiGet<{ ok: boolean; poll: LivePollPublic | null }>(
          `/api/live/rooms/${id}/poll?userId=${encodeURIComponent(user.id)}`
        );
        if (activeRoomIdRef.current !== id) return;
        setLivePoll(res.poll || null);
        if (res.poll?.myVote) {
          setMyPollVotes(prev => ({ ...prev, [res.poll!.id]: res.poll!.myVote! }));
        }
      } catch {
        // ignore
      }
    },
    [user.id]
  );

  useEffect(() => {
    loadRooms();
  }, [loadRooms]);

  useEffect(() => {
    if (activeRoomId) {
      setPinMode(false);
      setReplyToLiveComment(null);
      const cached = roomStateCacheRef.current[activeRoomId];
      setRoomState(cached || null);
      setLivePoll(null);
      loadState(activeRoomId);
      loadPoll(activeRoomId);
    }
  }, [activeRoomId, loadState, loadPoll]);

  useEffect(() => {
    if (rooms.length === 0) return;
    const idx = rooms.findIndex(r => r.id === activeRoomId);
    if (idx >= 0 && idx !== activeIndex) {
      setActiveIndex(idx);
      swiperRef.current?.slideTo(idx, 250);
    }
  }, [activeRoomId, rooms, activeIndex]);

  useEffect(() => {
    Object.entries(slideVideoRefs.current).forEach(([rid, el]) => {
      if (!el) return;
      el.volume = mediaVolume;
      if (rid === activeRoomId) {
        el.muted = muted;
        const playPromise = el.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            if (!muted) {
              el.muted = true;
              setMuted(true);
              el.play().catch(() => {});
            }
          });
        }
      } else {
        el.pause();
      }
    });
    if (remoteLiveVideoRef.current) {
      remoteLiveVideoRef.current.volume = mediaVolume;
      remoteLiveVideoRef.current.muted = muted;
    }
  }, [activeRoomId, rooms.length, muted, mediaVolume]);

  const teardownViewerRtc = useCallback(() => {
    if (viewerHostClientRef.current && activeRoomId) {
      sendWsSignal('rtc:live:leave', {
        roomId: activeRoomId,
        targetClientId: viewerHostClientRef.current,
      });
    }
    viewerPcRef.current?.close();
    viewerPcRef.current = null;
    viewerHostClientRef.current = null;
    remoteLiveStreamRef.current = null;
    setViewerConnected(false);
    setViewerConnecting(false);
  }, [activeRoomId]);

  useEffect(() => {
    if (!lastWsEvent) return;
    if (lastWsEvent.event === 'live:state') {
      const st = lastWsEvent.payload as LiveRoomState;
      roomStateCacheRef.current[st.roomId] = st;
      if (st.roomId === activeRoomId) {
        setRoomState(st);
        setOptimisticLikes(prev => {
          if (!(st.roomId in prev)) return prev;
          const next = { ...prev };
          delete next[st.roomId];
          return next;
        });
      }
    } else if (lastWsEvent.event === 'live:rooms_updated') {
      loadRooms();
    } else if (lastWsEvent.event === 'live:poll') {
      const p = lastWsEvent.payload as { roomId?: string; poll?: LivePollPublic | null };
      if (p?.roomId === activeRoomId) setLivePoll(p.poll || null);
    } else if (lastWsEvent.event === 'live:room_ended') {
      const p = lastWsEvent.payload as { roomId?: string };
      if (p?.roomId === activeRoomId) {
        showNotice('انتهى هذا البث المباشر');
        setViewerConnected(false);
        setViewerConnecting(false);
      }
      loadRooms();
    } else if (lastWsEvent.event === 'live:user_blocked') {
      const p = lastWsEvent.payload as { blockedUserId?: string };
      if (p?.blockedUserId === user.id) {
        teardownViewerRtc();
        showNotice('لم يعد هذا البث متاحًا لك');
        loadRooms();
      }
    } else if (lastWsEvent.event === 'content:reported') {
      const payload = lastWsEvent.payload as {
        targetType?: string;
        targetId?: string;
        reportsCount?: number;
        isSensitive?: boolean;
      };
      if (payload.targetType === 'live' && payload.targetId) {
        setRooms(prev =>
          prev.map(r =>
            r.id === payload.targetId
              ? { ...r, reportsCount: payload.reportsCount, isSensitive: payload.isSensitive }
              : r
          )
        );
      }
    }
  }, [lastWsEvent, activeRoomId, loadRooms, showNotice, teardownViewerRtc, user.id]);

  const activeRoom = rooms[activeIndex] || rooms.find(r => r.id === activeRoomId) || rooms[0];
  const isHostingActiveRoom = Boolean(hostingRoomId && activeRoom?.id === hostingRoomId);
  const isOwnerOfActiveRoom = Boolean(activeRoom && activeRoom.hostId === user.id);

  function handleSingleLiveWheel(e: React.WheelEvent<HTMLDivElement>) {
    if (goLiveOpen || reportRequest || rooms.length <= 1) return;
    if ((e.target as HTMLElement | null)?.closest('.live-comments-scroll')) return;
    if (Math.abs(e.deltaY) < 16) return;
    const now = Date.now();
    if (now < wheelLockUntilRef.current) return;
    wheelLockUntilRef.current = now + 620;
    if (e.deltaY > 0) swiperRef.current?.slideNext();
    else swiperRef.current?.slidePrev();
  }

  const queueLiveLike = useCallback(
    (roomId: string) => {
      const batch = pendingLikeBatchRef.current;
      if (batch.roomId && batch.roomId !== roomId && batch.count > 0) {
        const prevRoom = batch.roomId;
        const prevCount = batch.count;
        batch.count = 0;
        if (batch.timer) window.clearTimeout(batch.timer);
        apiPost(`/api/live/rooms/${prevRoom}/like`, { userId: user.id, count: prevCount }).catch(() => {});
      }
      batch.roomId = roomId;
      batch.count += 1;
      if (batch.timer) window.clearTimeout(batch.timer);
      batch.timer = window.setTimeout(() => {
        const sendRoom = batch.roomId;
        const sendCount = batch.count;
        batch.count = 0;
        batch.timer = null;
        if (sendRoom && sendCount > 0) {
          apiPost(`/api/live/rooms/${sendRoom}/like`, { userId: user.id, count: sendCount }).catch(() => {});
        }
      }, 380);
    },
    [user.id]
  );

  useEffect(() => {
    if (!hostingRoomId) {
      setLiveElapsedSec(0);
      return;
    }
    const tick = () => {
      if (broadcastStartedAtRef.current > 0) {
        setLiveElapsedSec(Math.max(0, Math.floor((Date.now() - broadcastStartedAtRef.current) / 1000)));
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [hostingRoomId]);

  const stopHostingBroadcast = useCallback(
    async (notifyApi = true) => {
      const rid = hostingRoomId;
      const elapsedSec =
        broadcastStartedAtRef.current > 0
          ? Math.max(1, Math.floor((Date.now() - broadcastStartedAtRef.current) / 1000))
          : liveElapsedSec;
      const roomSnapshot = rooms.find(r => r.id === rid);
      const stateSnapshot = (rid && roomStateCacheRef.current[rid]) || (roomState?.roomId === rid ? roomState : null);
      const finalLikes =
        (stateSnapshot?.likesCount || roomSnapshot?.likesCount || 0) + (rid ? optimisticLikes[rid] || 0 : 0);
      const finalComments = stateSnapshot?.recentMessages?.length || 0;
      const finalTitle = broadcastTitleRef.current || roomSnapshot?.title || 'بث مباشر على LM';
      const finalPeak = Math.max(1, peakViewersRef.current, livePeerCount + 1, stateSnapshot?.viewersCount || 1);

      hostPeersRef.current.forEach(pc => pc.close());
      hostPeersRef.current.clear();
      setLivePeerCount(0);
      camStreamRef.current?.getTracks().forEach(tr => tr.stop());
      camStreamRef.current = null;
      setHostingRoomId(null);
      setLivePoll(null);
      if (notifyApi && rid) {
        setLiveSummary({
          title: finalTitle,
          durationSec: elapsedSec,
          peakViewers: finalPeak,
          likesCount: finalLikes,
          commentsCount: finalComments,
        });
        try {
          await api(`/api/live/rooms/${rid}?hostId=${user.id}`, { method: 'DELETE' });
        } catch {
          // ignore
        }
        loadRooms();
      }
    },
    [hostingRoomId, user.id, loadRooms, liveElapsedSec, rooms, roomState, optimisticLikes, livePeerCount]
  );

  const handleCreateLivePoll = useCallback(
    async (question: string, options: string[]): Promise<boolean> => {
      if (!activeRoom?.id || creatingPoll) return false;
      const cleanOpts = options.map(o => o.trim()).filter(Boolean);
      if (!question.trim() || cleanOpts.length < 2) {
        showNotice('أدخل السؤال وخيارين على الأقل');
        return false;
      }
      setCreatingPoll(true);
      try {
        const res = await apiPost<{ ok: boolean; poll: LivePollPublic }>(`/api/live/rooms/${activeRoom.id}/poll`, {
          hostId: user.id,
          question: question.trim(),
          options: cleanOpts,
        });
        setLivePoll(res.poll);
        setPollCreatorOpen(false);
        showNotice('تم إطلاق الاستطلاع المباشر');
        return true;
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'تعذر إنشاء الاستطلاع');
        return false;
      } finally {
        setCreatingPoll(false);
      }
    },
    [activeRoom?.id, creatingPoll, user.id, showNotice]
  );

  const handleCloseLivePoll = useCallback(async () => {
    if (!activeRoom?.id) return;
    try {
      await apiPost(`/api/live/rooms/${activeRoom.id}/poll`, { hostId: user.id, close: true });
      setLivePoll(null);
      showNotice('تم إنهاء الاستطلاع');
    } catch {
      // ignore
    }
  }, [activeRoom?.id, user.id, showNotice]);

  const handleVoteLivePoll = useCallback(
    async (optionId: string) => {
      if (!activeRoom?.id || !livePoll) return;
      setMyPollVotes(prev => ({ ...prev, [livePoll.id]: optionId }));
      try {
        const res = await apiPost<{ ok: boolean; poll: LivePollPublic }>(`/api/live/rooms/${activeRoom.id}/poll-vote`, {
          userId: user.id,
          optionId,
        });
        if (res.poll) setLivePoll(res.poll);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'تعذر تسجيل صوتك');
      }
    },
    [activeRoom?.id, livePoll, user.id, showNotice]
  );

  useEffect(() => {
    return () => {
      if (pendingLikeBatchRef.current.timer) window.clearTimeout(pendingLikeBatchRef.current.timer);
      hostPeersRef.current.forEach(pc => pc.close());
      hostPeersRef.current.clear();
      viewerPcRef.current?.close();
      camStreamRef.current?.getTracks().forEach(tr => tr.stop());
    };
  }, []);

  useEffect(() => {
    if (isHostingActiveRoom && !hostCamOff && camStreamRef.current && camVideoRef.current) {
      camVideoRef.current.srcObject = camStreamRef.current;
    }
  }, [isHostingActiveRoom, hostCamOff, activeIndex]);

  useEffect(() => {
    if (viewerConnected && remoteLiveStreamRef.current && remoteLiveVideoRef.current) {
      remoteLiveVideoRef.current.srcObject = remoteLiveStreamRef.current;
    }
  }, [viewerConnected, activeIndex, roomState?.hostCamOff]);

  const loadBlockedUsers = useCallback(async () => {
    try {
      const res = await apiGet<{ ok: boolean; blockedUsers: BlockedLiveUser[] }>(`/api/users/${user.id}/blocks`);
      setBlockedUsersList(res.blockedUsers || []);
    } catch {
      // ignore
    }
  }, [user.id]);

  const moderateActiveRoom = useCallback(
    async (
      action:
        | 'delete_active'
        | 'delete_message'
        | 'toggle_highlights'
        | 'toggle_comments'
        | 'set_slow_mode'
        | 'set_host_media'
        | 'ban_user'
        | 'unban_user',
      extra?: Record<string, unknown>
    ) => {
      if (!activeRoom?.id) return;
      try {
        const res = await apiPost<{ ok: boolean; state?: LiveRoomState }>(`/api/live/rooms/${activeRoom.id}/moderate`, {
          action,
          hostId: user.id,
          ...extra,
        });
        if (res.state) {
          roomStateCacheRef.current[activeRoom.id] = res.state;
          setRoomState(res.state);
        }
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'تعذر تنفيذ الإجراء');
      }
    },
    [activeRoom?.id, user.id, showNotice]
  );

  const toggleHostMic = useCallback(() => {
    setHostMicMuted(prev => {
      const nextMuted = !prev;
      camStreamRef.current?.getAudioTracks().forEach(tr => {
        tr.enabled = !nextMuted;
      });
      void moderateActiveRoom('set_host_media', { micMuted: nextMuted });
      showNotice(nextMuted ? 'تم كتم الميكروفون' : 'تم تشغيل الميكروفون');
      return nextMuted;
    });
  }, [moderateActiveRoom, showNotice]);

  const toggleHostCam = useCallback(() => {
    setHostCamOff(prev => {
      const nextCamOff = !prev;
      camStreamRef.current?.getVideoTracks().forEach(tr => {
        tr.enabled = !nextCamOff;
      });
      void moderateActiveRoom('set_host_media', { camOff: nextCamOff });
      showNotice(nextCamOff ? 'تم إغلاق الكاميرا — بث صوتي بصورتك الشخصية' : 'تم تشغيل الكاميرا');
      return nextCamOff;
    });
  }, [moderateActiveRoom, showNotice]);

  async function flipLiveCamera() {
    if (!isHostingActiveRoom || hostCamOff || !navigator.mediaDevices?.getUserMedia) return;
    const nextFacing = hostFacing === 'user' ? 'environment' : 'user';
    try {
      const newVidStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: nextFacing } },
        audio: false,
      });
      const newTrack = newVidStream.getVideoTracks()[0];
      if (!newTrack) return;
      const currentStream = camStreamRef.current;
      if (currentStream) {
        currentStream.getVideoTracks().forEach(oldTrack => {
          oldTrack.stop();
          currentStream.removeTrack(oldTrack);
        });
        currentStream.addTrack(newTrack);
        if (camVideoRef.current) camVideoRef.current.srcObject = currentStream;
      }
      hostPeersRef.current.forEach(pc => {
        const sender = pc.getSenders().find(s => s.track?.kind === 'video');
        if (sender) sender.replaceTrack(newTrack).catch(() => {});
      });
      setHostFacing(nextFacing);
      showNotice(nextFacing === 'environment' ? 'تم التبديل للكاميرا الخلفية' : 'تم التبديل للكاميرا الأمامية');
    } catch {
      showNotice('تعذر تبديل الكاميرا على هذا الجهاز');
    }
  }

  const unblockUserFromLive = useCallback(
    async (targetUserId: string) => {
      await api(`/api/users/${targetUserId}/block?blockerId=${encodeURIComponent(user.id)}`, { method: 'DELETE' });
      setBlockedUsersList(prev => prev.filter(u => u.id !== targetUserId));
      showNotice('تم إلغاء الحظر');
    },
    [user.id, showNotice]
  );

  useEffect(() => {
    teardownViewerRtc();
    if (!activeRoom || activeRoom.videoUrl || activeRoom.scenePreset !== 'webrtc_live') return;
    if (hostingRoomId === activeRoom.id) return;

    setViewerConnecting(true);
    sendWsSignal('rtc:live:join', {
      roomId: activeRoom.id,
      targetUserId: activeRoom.hostId,
      fromUserId: user.id,
    });

    const retry = window.setTimeout(() => {
      if (!viewerPcRef.current) {
        sendWsSignal('rtc:live:join', {
          roomId: activeRoom.id,
          targetUserId: activeRoom.hostId,
          fromUserId: user.id,
        });
      }
    }, 2000);

    return () => {
      window.clearTimeout(retry);
      teardownViewerRtc();
    };
  }, [activeRoom?.id, activeRoom?.videoUrl, activeRoom?.scenePreset, activeRoom?.hostId, hostingRoomId, user.id, teardownViewerRtc]);

  useEffect(() => {
    return subscribeWs(async frame => {
      const p = (frame.payload || {}) as Record<string, unknown>;

      if (frame.event === 'rtc:live:join') {
        const roomId = String(p.roomId || '');
        const viewerClientId = String(p.fromClientId || '');
        if (!hostingRoomId || roomId !== hostingRoomId || !viewerClientId || !camStreamRef.current) return;

        hostPeersRef.current.get(viewerClientId)?.close();
        const pc = new RTCPeerConnection(RTC_CONFIG);
        hostPeersRef.current.set(viewerClientId, pc);
        setLivePeerCount(hostPeersRef.current.size);

        camStreamRef.current.getTracks().forEach(track => {
          if (camStreamRef.current) pc.addTrack(track, camStreamRef.current);
        });

        pc.onicecandidate = ev => {
          if (!ev.candidate) return;
          sendWsSignal('rtc:live:ice', {
            roomId,
            role: 'host',
            candidate: ev.candidate.toJSON(),
            targetClientId: viewerClientId,
          });
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.connectionState === 'disconnected') {
            pc.close();
            hostPeersRef.current.delete(viewerClientId);
            setLivePeerCount(hostPeersRef.current.size);
          }
        };

        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendWsSignal('rtc:live:offer', { roomId, sdp: offer, targetClientId: viewerClientId });
        } catch {
          pc.close();
          hostPeersRef.current.delete(viewerClientId);
          setLivePeerCount(hostPeersRef.current.size);
        }
        return;
      }

      if (frame.event === 'rtc:live:answer') {
        const roomId = String(p.roomId || '');
        const viewerClientId = String(p.fromClientId || '');
        if (!hostingRoomId || roomId !== hostingRoomId) return;
        const pc = hostPeersRef.current.get(viewerClientId);
        if (pc && p.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(p.sdp as RTCSessionDescriptionInit)).catch(() => {});
        }
        return;
      }

      if (frame.event === 'rtc:live:leave') {
        const viewerClientId = String(p.fromClientId || '');
        const pc = hostPeersRef.current.get(viewerClientId);
        if (pc) {
          pc.close();
          hostPeersRef.current.delete(viewerClientId);
          setLivePeerCount(hostPeersRef.current.size);
        }
        return;
      }

      if (frame.event === 'rtc:live:offer') {
        const roomId = String(p.roomId || '');
        const hostClientId = String(p.fromClientId || '');
        if (!activeRoom || roomId !== activeRoom.id || hostingRoomId === roomId || !p.sdp) return;

        viewerPcRef.current?.close();
        const pc = new RTCPeerConnection(RTC_CONFIG);
        viewerPcRef.current = pc;
        viewerHostClientRef.current = hostClientId;

        const remoteStream = new MediaStream();
        remoteLiveStreamRef.current = remoteStream;

        pc.ontrack = ev => {
          ev.streams[0]?.getTracks().forEach(tr => remoteStream.addTrack(tr));
          if (!ev.streams[0] && ev.track) remoteStream.addTrack(ev.track);
          setViewerConnecting(false);
          setViewerConnected(true);
          setTimeout(() => {
            if (remoteLiveVideoRef.current) remoteLiveVideoRef.current.srcObject = remoteStream;
          }, 50);
        };

        pc.onicecandidate = ev => {
          if (!ev.candidate) return;
          sendWsSignal('rtc:live:ice', {
            roomId,
            role: 'viewer',
            candidate: ev.candidate.toJSON(),
            targetClientId: hostClientId,
          });
        };

        try {
          await pc.setRemoteDescription(new RTCSessionDescription(p.sdp as RTCSessionDescriptionInit));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendWsSignal('rtc:live:answer', { roomId, sdp: answer, targetClientId: hostClientId });
        } catch {
          setViewerConnecting(false);
        }
        return;
      }

      if (frame.event === 'rtc:live:ice' && p.candidate) {
        const cand = new RTCIceCandidate(p.candidate as RTCIceCandidateInit);
        if (p.role === 'host' && viewerPcRef.current) {
          await viewerPcRef.current.addIceCandidate(cand).catch(() => {});
        } else if (p.role === 'viewer') {
          const viewerClientId = String(p.fromClientId || '');
          const pc = hostPeersRef.current.get(viewerClientId);
          if (pc) await pc.addIceCandidate(cand).catch(() => {});
        }
      }
    });
  }, [hostingRoomId, activeRoom]);

  const handleStartBroadcast = useCallback(
    async (config: GoLiveBroadcastConfig): Promise<boolean> => {
      if (!config.title.trim() || startingLive) return false;
      setStartingLive(true);
      try {
        let stream: MediaStream | null = null;
        if (navigator.mediaDevices?.getUserMedia) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: config.facing, width: { ideal: 1280 }, height: { ideal: 720 } },
              audio: true,
            });
          } catch {
            try {
              stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            } catch {
              stream = null;
            }
          }
        }

        const res = await apiPost<{ ok: boolean; room: LiveRoomItem }>('/api/live/rooms', {
          hostId: user.id,
          title: config.title.trim(),
          category: config.category,
          orientation: config.orientation,
        });

        camStreamRef.current = stream;
        broadcastStartedAtRef.current = Date.now();
        broadcastTitleRef.current = config.title.trim();
        peakViewersRef.current = 1;
        setLiveElapsedSec(0);
        setLiveSummary(null);
        setHostMicMuted(false);
        setHostCamOff(!stream || stream.getVideoTracks().length === 0);
        setHostFacing(config.facing);
        setHostingRoomId(res.room.id);
        setActiveRoomId(res.room.id);
        setGoLiveOpen(false);

        if (!config.allowComments || config.slowMode || !stream || stream.getVideoTracks().length === 0) {
          apiPost(`/api/live/rooms/${res.room.id}/moderate`, {
            action: 'toggle_comments',
            hostId: user.id,
            commentsEnabled: config.allowComments,
          }).catch(() => {});
          if (config.slowMode) {
            apiPost(`/api/live/rooms/${res.room.id}/moderate`, {
              action: 'set_slow_mode',
              hostId: user.id,
              slowModeSec: 8,
            }).catch(() => {});
          }
          if (!stream || stream.getVideoTracks().length === 0) {
            apiPost(`/api/live/rooms/${res.room.id}/moderate`, {
              action: 'set_host_media',
              hostId: user.id,
              camOff: true,
            }).catch(() => {});
          }
        }

        const refreshed = await apiGet<{ ok: boolean; rooms: LiveRoomItem[] }>(`/api/live/rooms?userId=${user.id}`);
        const list = refreshed.rooms || [];
        setRooms(list);
        const newIdx = Math.max(0, list.findIndex(r => r.id === res.room.id));
        setActiveIndex(newIdx);
        setTimeout(() => {
          swiperRef.current?.slideTo(newIdx, 0);
          if (camVideoRef.current && stream) camVideoRef.current.srcObject = stream;
        }, 80);
        showNotice(
          stream
            ? lang === 'en'
              ? 'You are LIVE!'
              : 'أنت الآن على البث المباشر!'
            : lang === 'en'
              ? 'Live room opened (camera unavailable)'
              : 'تم فتح غرفة البث (الكاميرا غير متاحة على هذا الجهاز)'
        );
        return true;
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'تعذر بدء البث المباشر');
        return false;
      } finally {
        setStartingLive(false);
      }
    },
    [startingLive, user.id, lang, showNotice]
  );

  const livePull = usePullRefreshTouch<HTMLDivElement>({
    enabled: activeIndex === 0,
    onRefresh: loadRooms,
  });

  function handleStageTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    livePull.touchHandlers.onTouchStart(e);
    if (e.touches.length === 2) {
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      twoFingerSwipeRef.current = { startX: midX, startY: midY, triggered: false };
    } else {
      twoFingerSwipeRef.current = null;
    }
  }

  function handleStageTouchMove(e: React.TouchEvent<HTMLDivElement>) {
    livePull.touchHandlers.onTouchMove(e);
    const g = twoFingerSwipeRef.current;
    if (!g || g.triggered || e.touches.length !== 2) return;
    const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
    const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
    const dx = midX - g.startX;
    const dy = midY - g.startY;
    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      g.triggered = true;
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate?.(14);
      setCleanView(prev => {
        const next = !prev;
        showNotice(next ? 'الوضع الصافي مفعّل — اسحب بإصبعين للعودة' : 'تم إظهار التعليقات والأدوات');
        return next;
      });
    }
  }

  function triggerStageTapBurst(clientX?: number, clientY?: number) {
    const stageRect = stageRef.current?.getBoundingClientRect();
    const x = clientX !== undefined && stageRect ? clientX - stageRect.left : (stageRect?.width || 360) * 0.5;
    const y = clientY !== undefined && stageRect ? clientY - stageRect.top : (stageRect?.height || 640) * 0.5;

    const now = Date.now();
    comboRef.current.count = now - comboRef.current.lastMs < 800 ? comboRef.current.count + 1 : 1;
    comboRef.current.lastMs = now;

    const item = createTapBurst(x, y, comboRef.current.count);
    setBursts(prev => [...prev.slice(-7), item]);
    setTimeout(() => setBursts(prev => prev.filter(b => b.id !== item.id)), 820);

    setTapProgress(prev => {
      const next = prev + 100 / 50;
      return next >= 100 ? 6 : next;
    });
    setGaugePulse(true);
    setTimeout(() => setGaugePulse(false), 180);

    if (activeRoom?.id) {
      setOptimisticLikes(prev => ({ ...prev, [activeRoom.id]: (prev[activeRoom.id] || 0) + 1 }));
      queueLiveLike(activeRoom.id);
    }
  }

  const handleSendComment = useCallback(
    async (text: string) => {
      if (!activeRoom?.id) return;
      const activeReply = replyToLiveComment;
      setReplyToLiveComment(null);
      try {
        if (pinMode && isOwnerOfActiveRoom) {
          await apiPost(`/api/live/rooms/${activeRoom.id}/highlight`, { userId: user.id, text });
          setPinMode(false);
        } else {
          await apiPost(`/api/live/rooms/${activeRoom.id}/comment`, {
            userId: user.id,
            text,
            replyToId: activeReply?.id,
            replyToName: activeReply?.displayName,
            replyToText: activeReply?.text,
            replyToUserId: activeReply?.userId,
          });
        }
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'تعذر الإرسال');
      }
    },
    [activeRoom?.id, replyToLiveComment, pinMode, isOwnerOfActiveRoom, user.id, showNotice]
  );

  const displayedViewers = isHostingActiveRoom
    ? Math.max(1, livePeerCount + 1)
    : roomState?.viewersCount || activeRoom?.viewersCount || 0;

  const baseLikes =
    (roomState && activeRoom && roomState.roomId === activeRoom.id ? roomState.likesCount : activeRoom?.likesCount) || 0;
  const displayedLikes = baseLikes + (activeRoom ? optimisticLikes[activeRoom.id] || 0 : 0);

  useEffect(() => {
    if (isHostingActiveRoom && displayedViewers > peakViewersRef.current) {
      peakViewersRef.current = displayedViewers;
    }
  }, [isHostingActiveRoom, displayedViewers]);

  useEffect(() => {
    setComposerFocused(false);
  }, [activeRoomId, cleanView, goLiveOpen, mobileNavExpanded, setComposerFocused]);

  const activePollMyVote = livePoll ? myPollVotes[livePoll.id] || livePoll.myVote : null;

  return (
    <div
      onWheel={handleSingleLiveWheel}
      className="w-full h-full bg-black relative overflow-hidden flex items-center justify-center"
    >
      <PullRefreshBlack2026 pullDistance={livePull.pullDistance} refreshing={livePull.refreshing} />
      <div
        ref={stageRef}
        onTouchStart={handleStageTouchStart}
        onTouchMove={handleStageTouchMove}
        onTouchEnd={() => {
          twoFingerSwipeRef.current = null;
          livePull.touchHandlers.onTouchEnd();
        }}
        onTouchCancel={livePull.touchHandlers.onTouchCancel}
        onClick={e => {
          setComposerFocused(false);
          setMobileNavExpanded(false);
          if (volumeSliderOpen || Date.now() - lastVolumeCloseTsRef.current < 420) {
            return;
          }
          if (muted) setMuted(false);
          if (!cleanView) triggerStageTapBurst(e.clientX, e.clientY);
        }}
        className="relative w-full h-full max-w-[520px] mx-auto bg-black overflow-hidden cursor-pointer"
      >
        <Swiper
          direction="vertical"
          modules={[Keyboard]}
          keyboard={{ enabled: true }}
          initialSlide={activeIndex}
          speed={400}
          slidesPerView={1}
          watchSlidesProgress
          onSwiper={(sw: SwiperClass) => {
            swiperRef.current = sw;
          }}
          onSlideChange={(sw: SwiperClass) => {
            const nextIdx = sw.activeIndex;
            setActiveIndex(nextIdx);
            const nextRoom = rooms[nextIdx];
            if (nextRoom) setActiveRoomId(nextRoom.id);
          }}
          className="w-full h-full"
        >
          {rooms.map((room, idx) => {
            const isCurrent = idx === activeIndex;
            const isHostingThis = Boolean(hostingRoomId && room.id === hostingRoomId);
            const isLandscape = room.orientation === 'landscape';
            const remoteHostCamOff = Boolean(roomState && roomState.roomId === room.id && roomState.hostCamOff);
            const remoteHostMicMuted = Boolean(roomState && roomState.roomId === room.id && roomState.hostMicMuted);

            const mediaNode = isHostingThis ? (
              camStreamRef.current && !hostCamOff && camStreamRef.current.getVideoTracks().length > 0 ? (
                <video
                  ref={camVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full ${hostFacing === 'user' ? 'scale-x-[-1]' : ''} ${
                    isLandscape ? 'object-contain bg-black' : 'object-cover'
                  }`}
                />
              ) : (
                <LiveVoiceAvatarStage
                  avatarUrl={user.avatarUrl}
                  initials={user.avatarInitials}
                  hostName={user.displayName}
                  title={room.title}
                  stream={camStreamRef.current}
                  micMuted={hostMicMuted}
                />
              )
            ) : isCurrent && viewerConnected ? (
              <>
                <video
                  ref={remoteLiveVideoRef}
                  autoPlay
                  playsInline
                  muted={muted}
                  className={
                    remoteHostCamOff
                      ? 'hidden'
                      : `w-full h-full ${isLandscape ? 'object-contain bg-black' : 'object-cover'}`
                  }
                />
                {remoteHostCamOff && (
                  <LiveVoiceAvatarStage
                    avatarUrl={room.hostAvatarUrl}
                    initials={room.hostInitials}
                    hostName={room.hostName}
                    title={room.title}
                    stream={remoteLiveStreamRef.current}
                    micMuted={remoteHostMicMuted}
                  />
                )}
              </>
            ) : room.videoUrl ? (
              isCurrent ? (
                <video
                  ref={el => {
                    slideVideoRefs.current[room.id] = el;
                  }}
                  src={room.videoUrl}
                  autoPlay
                  loop
                  playsInline
                  preload="auto"
                  muted={muted}
                  className="w-full h-full object-cover"
                />
              ) : Math.abs(idx - activeIndex) <= 1 ? (
                <video
                  src={room.videoUrl}
                  loop
                  playsInline
                  preload="metadata"
                  muted
                  className="w-full h-full object-cover pointer-events-none"
                />
              ) : (
                <div className="w-full h-full bg-black" />
              )
            ) : (
              <div className="w-full h-full bg-black" />
            );

            return (
              <SwiperSlide key={room.id} className="w-full h-full relative bg-black overflow-hidden">
                {isLandscape ? (
                  <div
                    style={{
                      paddingTop: 'max(106px, calc(env(safe-area-inset-top) + 98px))',
                      paddingBottom: 'max(220px, calc(env(safe-area-inset-bottom) + 210px))',
                    }}
                    className="w-full h-full bg-[#060608] flex flex-col items-center justify-center px-3 sm:px-4"
                  >
                    <div className="relative w-full aspect-video bg-black rounded-[28px] sm:rounded-[32px] border border-white/[0.14] overflow-hidden shadow-[0_18px_50px_rgba(0,0,0,0.85)]">
                      {mediaNode}
                      <span className="pointer-events-none absolute top-2.5 end-3 px-2 py-0.5 rounded-full bg-black/65 backdrop-blur-md border border-white/15 text-[9.5px] font-mono-num text-white/85">
                        16:9
                      </span>
                    </div>
                  </div>
                ) : (
                  mediaNode
                )}

                {room.isSensitive && !revealedRooms[room.id] && (
                  <SensitiveMediaShield
                    revealed={false}
                    onReveal={() => setRevealedRooms(prev => ({ ...prev, [room.id]: true }))}
                  />
                )}
              </SwiperSlide>
            );
          })}
        </Swiper>

        {!cleanView && <TapBurstOverlay items={bursts} />}

        <div
          className={`pointer-events-none absolute inset-x-0 top-0 z-10 h-32 bg-gradient-to-b from-black/75 to-transparent transition-opacity duration-200 ${
            cleanView ? 'opacity-0' : 'opacity-100'
          }`}
        />
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 h-72 bg-gradient-to-t from-black/90 via-black/45 to-transparent transition-opacity duration-200 ${
            cleanView ? 'opacity-0' : 'opacity-100'
          }`}
        />

        {/* Top Floating Host Pill + Energy Gauge + Matte HUD Controls */}
        <div
          onClick={e => e.stopPropagation()}
          style={{ top: 'max(12px, calc(env(safe-area-inset-top) + 8px))' }}
          className={`absolute inset-x-3 sm:inset-x-4 z-20 flex items-start justify-between gap-2 transition-all duration-200 ${
            cleanView ? 'opacity-0 -translate-y-4 pointer-events-none' : 'opacity-100 translate-y-0'
          }`}
        >
          {activeRoom && (
            <div className="flex flex-col items-start gap-1.5 min-w-0 shrink">
              <button
                type="button"
                onClick={() => onOpenProfile?.(activeRoom.hostId)}
                className={`flex items-center rounded-full bg-black/55 hover:bg-black/70 cursor-pointer text-start transition-all duration-200 min-w-0 max-w-full overflow-hidden ${
                  volumeSliderOpen ? 'p-1 gap-0' : 'gap-2 ps-1.5 pe-3 py-1'
                }`}
              >
                <UserAvatar initials={activeRoom.hostInitials} avatarUrl={activeRoom.hostAvatarUrl} size={32} online />
                <div
                  className={`flex items-center overflow-hidden transition-all duration-200 ${
                    volumeSliderOpen ? 'max-w-0 opacity-0 pointer-events-none' : 'max-w-[210px] opacity-100'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate max-w-[96px] sm:max-w-[122px]">
                      {activeRoom.hostName}
                    </div>
                    <div className="text-[10.5px] text-white/75 truncate max-w-[96px] sm:max-w-[122px]">
                      {activeRoom.title}
                    </div>
                  </div>
                  <span className="ms-1.5 px-2 py-0.5 rounded-full bg-[#FE2C55] text-white text-[10px] font-bold shrink-0">
                    {isHostingActiveRoom ? `LIVE · ${formatLiveDuration(liveElapsedSec)}` : 'LIVE'}
                  </span>
                </div>
              </button>

              <div
                ref={gaugeRef}
                className={`relative overflow-hidden px-3 py-1 rounded-full bg-black/55 flex items-center gap-2 min-w-[136px] transition-transform duration-150 ${
                  gaugePulse ? 'scale-105' : 'scale-100'
                }`}
              >
                <div
                  style={{ width: `${Math.min(100, Math.max(8, tapProgress))}%` }}
                  className="pointer-events-none absolute inset-y-0 start-0 bg-[#FE2C55]/45 transition-[width] duration-150"
                />
                <span className="relative z-10 w-4 h-4 rounded-full bg-[#FE2C55] text-white flex items-center justify-center shrink-0">
                  <ArrowUp className="w-3 h-3" strokeWidth={2.6} />
                </span>
                <span className="relative z-10 text-xs font-mono-num font-bold text-white flex items-center gap-1">
                  <Heart className="w-3.5 h-3.5 text-[#FE2C55] fill-current" />
                  <span>{formatCompact(displayedLikes)}</span>
                </span>
              </div>

              {((isHostingActiveRoom && hostMicMuted && !hostCamOff) ||
                (!isHostingActiveRoom &&
                  roomState?.roomId === activeRoom.id &&
                  roomState.hostMicMuted &&
                  !roomState.hostCamOff)) && (
                <div className="px-2.5 py-1 rounded-full bg-[#EF4444]/85 text-[11px] font-bold text-white inline-flex items-center gap-1.5">
                  <MicOff className="w-3.5 h-3.5" />
                  <span>المذيع كتم الصوت</span>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <VolumeOrbControl
              muted={muted}
              volume={mediaVolume}
              popoverSide="start"
              inlineFlow
              onSliderOpenChange={handleVolumeSliderOpenChange}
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
                Object.values(slideVideoRefs.current).forEach(el => {
                  if (el) {
                    el.volume = saved;
                    el.muted = nextMuted;
                  }
                });
                if (remoteLiveVideoRef.current) {
                  remoteLiveVideoRef.current.volume = saved;
                  remoteLiveVideoRef.current.muted = nextMuted;
                }
              }}
              className="h-10 min-w-[40px] px-1.5 rounded-full bg-black/50 backdrop-blur-md justify-center"
            />
            <div
              className={`h-10 rounded-full bg-black/55 items-center gap-1.5 text-xs font-semibold font-mono-num text-white transition-all duration-200 overflow-hidden ${
                volumeSliderOpen ? 'hidden sm:flex px-3 max-w-[82px]' : 'flex px-3 max-w-[82px]'
              }`}
            >
              <Eye className="w-4 h-4 text-white/85 shrink-0" />
              <span className="truncate">{formatCompact(displayedViewers)}</span>
            </div>

            {hostingRoomId ? (
              <button
                type="button"
                onClick={() => stopHostingBroadcast(true)}
                title={t(lang, 'end_live')}
                className="lm-blend-btn lm-blend-red h-10 px-3.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>{t(lang, 'end_live')}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setGoLiveOpen(true)}
                title={t(lang, 'go_live')}
                className="lm-blend-btn lm-blend-rose h-10 px-3.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Radio className="w-4 h-4" />
                <span>{t(lang, 'go_live')}</span>
              </button>
            )}
          </div>
        </div>

        {!cleanView && livePoll && activeRoom && livePoll.roomId === activeRoom.id && (
          <LivePollCard
            poll={livePoll}
            myVote={activePollMyVote}
            isOwner={isOwnerOfActiveRoom}
            onClosePoll={handleCloseLivePoll}
            onVote={handleVoteLivePoll}
          />
        )}

        <LiveCommentsOverlay
          cleanView={cleanView}
          roomState={roomState}
          activeRoomId={activeRoom?.id}
          currentUserId={user.id}
          isOwner={isOwnerOfActiveRoom}
          onOpenProfile={onOpenProfile}
          onUnpinHighlight={() => {
            moderateActiveRoom('delete_active');
            showNotice('تمت إزالة التعليق المثبت');
          }}
          onModerateMessage={setHostModerateMsg}
          onReplyMessage={target => {
            setReplyToLiveComment(target);
            setComposerFocused(true);
          }}
        />

        {/* Uniform Side Action Buttons */}
        <div
          onClick={e => e.stopPropagation()}
          style={{ bottom: 'calc(82px + env(safe-area-inset-bottom))' }}
          className={`absolute end-3.5 z-20 flex flex-col items-center gap-3 transition-all duration-200 ${
            cleanView ? 'opacity-0 translate-x-4 pointer-events-none' : 'opacity-100 translate-x-0'
          }`}
        >
          {isHostingActiveRoom && (
            <>
              <button
                type="button"
                onClick={toggleHostMic}
                title={hostMicMuted ? 'تشغيل الميكروفون' : 'كتم الميكروفون'}
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  hostMicMuted ? 'bg-[#EF4444] text-white' : 'bg-black/55 hover:bg-black/75 text-white'
                }`}
              >
                {hostMicMuted ? <MicOff className="w-5 h-5" strokeWidth={2} /> : <Mic className="w-5 h-5" strokeWidth={2} />}
              </button>

              <button
                type="button"
                onClick={toggleHostCam}
                title={hostCamOff ? 'تشغيل الكاميرا' : 'إغلاق الكاميرا (صوت فقط)'}
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  hostCamOff ? 'bg-[#EF4444] text-white' : 'bg-black/55 hover:bg-black/75 text-white'
                }`}
              >
                {hostCamOff ? <VideoOff className="w-5 h-5" strokeWidth={2} /> : <Video className="w-5 h-5" strokeWidth={2} />}
              </button>

              {!hostCamOff && (
                <button
                  type="button"
                  onClick={flipLiveCamera}
                  title="تبديل الكاميرا"
                  className="w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer transition-colors"
                >
                  <RefreshCw className="w-5 h-5" strokeWidth={2} />
                </button>
              )}
            </>
          )}

          {isOwnerOfActiveRoom && (
            <>
              <button
                type="button"
                onClick={() => setPollCreatorOpen(true)}
                title="إنشاء استطلاع مباشر"
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  livePoll ? 'bg-[#25F4EE] text-black' : 'bg-black/55 hover:bg-black/75 text-white'
                }`}
              >
                <PollPulse2026Icon active={Boolean(livePoll)} className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  loadBlockedUsers();
                  setHostControlsOpen(true);
                }}
                title="لوحة تحكم المذيع"
                className="w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-[#25F4EE] flex items-center justify-center cursor-pointer transition-colors"
              >
                <SlidersHorizontal className="w-5 h-5" strokeWidth={2} />
              </button>

              <button
                type="button"
                onClick={() => setPinMode(v => !v)}
                title="تثبيت تعليق (لصاحب البث فقط)"
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  pinMode ? 'bg-[#FE2C55] text-white' : 'bg-black/55 hover:bg-black/75 text-white'
                }`}
              >
                <Pin className="w-5 h-5" strokeWidth={2} />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              if (activeRoom && onShare) {
                onShare({
                  kind: 'live',
                  title: activeRoom.title,
                  subtitle: activeRoom.hostName,
                  snippet: `شاهد البث المباشر الآن على LM • ${activeRoom.category}`,
                  avatarUrl: activeRoom.hostAvatarUrl,
                  avatarInitials: activeRoom.hostInitials,
                  path: `/live/${activeRoom.id}`,
                  onReport:
                    activeRoom.hostId !== user.id
                      ? () =>
                          setReportRequest({
                            targetType: 'live',
                            targetId: activeRoom.id,
                            label: lang === 'en' ? 'this live broadcast' : 'هذا البث المباشر',
                          })
                      : undefined,
                });
              } else {
                navigator.clipboard?.writeText(window.location.href);
                showNotice('تم نسخ رابط البث');
              }
            }}
            title={activeRoom && activeRoom.hostId !== user.id ? 'مشاركة أو إبلاغ' : 'مشاركة البث'}
            className="w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <Share2 className="w-5 h-5" strokeWidth={2} />
          </button>
        </div>

        {statusMsg && (
          <div className="pointer-events-none absolute top-28 inset-x-8 z-30 py-1.5 px-3 rounded-full bg-black/80 text-center text-xs font-medium text-white">
            {statusMsg}
          </div>
        )}

        {!mobileNavExpanded && !cleanView && (
          <LiveCommentComposerBar
            lang={lang}
            isOwner={isOwnerOfActiveRoom}
            commentsDisabled={roomState?.roomId === activeRoom?.id && roomState?.commentsEnabled === false}
            pinMode={pinMode}
            replyTarget={replyToLiveComment}
            onClearReply={() => {
              setReplyToLiveComment(null);
              setComposerFocused(false);
            }}
            onComposerFocusChange={setComposerFocused}
            onSendComment={handleSendComment}
          />
        )}

        {!mobileNavExpanded && cleanView && (
          <div
            onClick={e => e.stopPropagation()}
            style={{ bottom: 'max(14px, env(safe-area-inset-bottom) + 10px)' }}
            className="md:hidden fixed start-3.5 z-30"
          >
            <SplitComposerOrb directDockMode transparent />
          </div>
        )}
      </div>

      <LiveGoLiveStudio
        open={goLiveOpen}
        user={user}
        lang={lang}
        startingLive={startingLive}
        onClose={() => setGoLiveOpen(false)}
        onStartBroadcast={handleStartBroadcast}
      />

      {activeRoom && (
        <LiveCommentModerationSheet
          message={hostModerateMsg}
          onClose={() => setHostModerateMsg(null)}
          onReply={target => {
            setReplyToLiveComment({
              id: target.id,
              userId: target.userId,
              displayName: target.displayName,
              text: target.text,
            });
            setComposerFocused(true);
          }}
          onPin={async target => {
            setHostModerateMsg(null);
            await apiPost(`/api/live/rooms/${activeRoom.id}/highlight`, {
              userId: user.id,
              text: `${target.displayName}: ${target.text}`,
            }).catch(() => {});
            showNotice('تم تثبيت التعليق');
          }}
          onDelete={async target => {
            setHostModerateMsg(null);
            await moderateActiveRoom('delete_message', { messageId: target.id });
            showNotice('تم حذف التعليق من البث');
          }}
          onBanUser={async target => {
            setHostModerateMsg(null);
            await moderateActiveRoom('ban_user', { userId: target.userId, blockGlobally: true });
            showNotice(`تم حظر ${target.displayName} من البث ومن رؤية ملفك الشخصي`);
          }}
        />
      )}

      {activeRoom && (
        <LiveHostControlSheet
          open={hostControlsOpen}
          isHosting={isHostingActiveRoom}
          hostMicMuted={hostMicMuted}
          hostCamOff={hostCamOff}
          roomState={roomState}
          hasLivePoll={Boolean(livePoll)}
          blockedUsers={blockedUsersList}
          onClose={() => setHostControlsOpen(false)}
          onToggleMic={toggleHostMic}
          onToggleCam={toggleHostCam}
          onToggleComments={() => moderateActiveRoom('toggle_comments')}
          onSetSlowMode={sec => moderateActiveRoom('set_slow_mode', { slowModeSec: sec })}
          onClearPin={() => {
            moderateActiveRoom('delete_active');
            showNotice('تمت إزالة التعليق المثبت');
          }}
          onOpenPollCreator={() => setPollCreatorOpen(true)}
          onUnblockUser={unblockUserFromLive}
        />
      )}

      {activeRoom && (
        <LivePollCreatorModal
          open={pollCreatorOpen}
          existingPoll={livePoll}
          creating={creatingPoll}
          onClose={() => setPollCreatorOpen(false)}
          onCreatePoll={handleCreateLivePoll}
          onCloseExistingPoll={handleCloseLivePoll}
        />
      )}

      <LivePostSummaryModal
        summary={liveSummary}
        user={user}
        onClose={() => setLiveSummary(null)}
      />

      <ReportContentModal
        request={reportRequest}
        reporterId={user.id}
        lang={lang}
        onClose={() => setReportRequest(null)}
        onReported={res => {
          if (res.targetType === 'live') {
            setRooms(prev =>
              prev.map(r =>
                r.id === res.targetId
                  ? { ...r, reportsCount: res.reportsCount, isSensitive: res.isSensitive }
                  : r
              )
            );
          }
        }}
      />
    </div>
  );
}
