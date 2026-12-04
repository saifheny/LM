import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronLeft,
  ChevronRight,
  ListMusic,
  Mic,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Square,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Lang, LicensedMusicTrack, SocialPost, UserProfile } from '../../types';
import { UserAvatar } from '../shared/LmBrandMark';
import { MusicDisc2026Icon } from '../shared/Icons2026Pro';
import { SmartVoicePill } from '../shared/VoiceStudio2026';
import { CloseOrbButton } from '../shared/ModalChrome2026';
import { useBackLayer } from '../../context/LayoutContext';
import { api, apiGet, apiPost, apiUploadFile } from '../../lib/api';
import { t } from '../../lib/i18n';
import { formatDurationMMSS } from './socialHelpers';

interface SocialAudioLibraryModalProps {
  open: boolean;
  user: UserProfile;
  lang: Lang;
  musicLibrary: LicensedMusicTrack[];
  selectedMusic: { url: string; title: string } | null;
  previewingMusicUrl: string | null;
  onClose: () => void;
  onMusicLibraryChange: React.Dispatch<React.SetStateAction<LicensedMusicTrack[]>>;
  onSelectMusic: (music: { url: string; title: string } | null) => void;
  onTogglePreviewTrack: (url: string) => void;
  onStopPreviewMusic: () => void;
  onUploadError: (err: unknown) => void;
}

export const SocialAudioLibraryModal = React.memo(function SocialAudioLibraryModal({
  open,
  user,
  lang,
  musicLibrary,
  selectedMusic,
  previewingMusicUrl,
  onClose,
  onMusicLibraryChange,
  onSelectMusic,
  onTogglePreviewTrack,
  onStopPreviewMusic,
  onUploadError,
}: SocialAudioLibraryModalProps) {
  const [musicMoodFilter, setMusicMoodFilter] = useState<string>('all');
  const [musicSearchQuery, setMusicSearchQuery] = useState('');
  const [musicSearchResults, setMusicSearchResults] = useState<LicensedMusicTrack[] | null>(null);
  const [musicSearching, setMusicSearching] = useState(false);
  const [refreshingBatch, setRefreshingBatch] = useState(false);
  const [customAudioTitle, setCustomAudioTitle] = useState('');
  const [uploadingCustomAudio, setUploadingCustomAudio] = useState(false);
  const [libRecording, setLibRecording] = useState(false);
  const [libRecordSec, setLibRecordSec] = useState(0);
  const [libRecBars, setLibRecBars] = useState<number[]>(() => Array(18).fill(18));

  // Full-Page 2026 Music Player & Side Queue Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTrack, setActiveTrack] = useState<LicensedMusicTrack | null>(null);
  const [deckPlaying, setDeckPlaying] = useState(false);
  const [deckCurSec, setDeckCurSec] = useState(0);
  const [deckDurSec, setDeckDurSec] = useState(0);
  const [deckMuted, setDeckMuted] = useState(false);
  const [deckSpeed, setDeckSpeed] = useState<number>(1);
  const [shuffleOn, setShuffleOn] = useState(false);
  const [repeatOn, setRepeatOn] = useState(false);

  const deckAudioRef = useRef<HTMLAudioElement | null>(null);

  const customAudioRef = useRef<HTMLInputElement | null>(null);
  const libRecRef = useRef<MediaRecorder | null>(null);
  const libStreamRef = useRef<MediaStream | null>(null);
  const libAudioCtxRef = useRef<AudioContext | null>(null);
  const libRafRef = useRef<number>(0);
  const libChunksRef = useRef<Blob[]>([]);
  const libTimerRef = useRef<number | null>(null);
  const libSecRef = useRef(0);

  useBackLayer(open, 'soc_music_picker', onClose);

  useEffect(() => {
    if (!open) return;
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
  }, [open, musicSearchQuery, musicMoodFilter]);

  useEffect(() => {
    return () => {
      if (libTimerRef.current) window.clearInterval(libTimerRef.current);
      if (libRafRef.current) cancelAnimationFrame(libRafRef.current);
      libAudioCtxRef.current?.close().catch(() => {});
      libStreamRef.current?.getTracks().forEach(tr => tr.stop());
    };
  }, []);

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
        try {
          libRecRef.current.requestData();
        } catch {
          /* ignore */
        }
        libRecRef.current.stop();
      }
    } catch {
      setLibRecording(false);
    }
  }

  async function startLibVoiceRec() {
    if (libRecording || uploadingCustomAudio) return;
    onStopPreviewMusic();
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
          onMusicLibraryChange(prev => [saved.track, ...prev.filter(tr => tr.id !== saved.track.id)]);
          onSelectMusic({ url: saved.track.url, title: saved.track.title });
          setMusicMoodFilter('mine');
        } catch (err) {
          onUploadError(err);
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
        if (sec >= 60) stopLibVoiceRec();
      }, 200);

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
      onUploadError(new Error(lang === 'en' ? 'Microphone access denied.' : 'يرجى السماح بالوصول للميكروفون للتسجيل الصوتي.'));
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
      onMusicLibraryChange(prev => [saved.track, ...prev.filter(tr => tr.id !== saved.track.id)]);
      onSelectMusic({ url: saved.track.url, title: saved.track.title });
      setMusicMoodFilter('mine');
      onStopPreviewMusic();
    } catch (err) {
      onUploadError(err);
    } finally {
      setUploadingCustomAudio(false);
      e.target.value = '';
    }
  }

  async function deleteUserAudioTrack(trackId: string) {
    try {
      await api(`/api/music/user-tracks/${trackId}?userId=${encodeURIComponent(user.id)}`, { method: 'DELETE' });
      const removed = musicLibrary.find(tr => tr.id === trackId);
      if (removed && selectedMusic?.url === removed.url) onSelectMusic(null);
      if (removed && previewingMusicUrl === removed.url) onStopPreviewMusic();
      onMusicLibraryChange(prev => prev.filter(tr => tr.id !== trackId));
    } catch {
      // ignore
    }
  }

  async function refreshDiverseBatch() {
    if (refreshingBatch) return;
    setRefreshingBatch(true);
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
        if (musicSearchQuery.trim()) {
          setMusicSearchQuery('');
          setMusicSearchResults(null);
        }
        onMusicLibraryChange(prev => {
          const mine = prev.filter(x => x.isUserTrack);
          const studio = prev.filter(x => !x.isUserTrack && x.kind === 'studio');
          const keepOther =
            cat === 'all' ? [] : prev.filter(x => !x.isUserTrack && x.kind !== 'studio' && x.category !== cat);
          const merged = [...mine, ...res.tracks, ...keepOther, ...studio];
          const seen = new Set<string>();
          return merged.filter(x => (seen.has(x.url) ? false : (seen.add(x.url), true)));
        });
      }
    } catch {
      // ignore
    } finally {
      setRefreshingBatch(false);
    }
  }

  const stopDeckAudio = () => {
    if (deckAudioRef.current) {
      try {
        deckAudioRef.current.pause();
      } catch {
        // ignore
      }
    }
    setDeckPlaying(false);
  };

  useEffect(() => {
    if (!open) {
      stopDeckAudio();
      setDrawerOpen(false);
      return;
    }
    onStopPreviewMusic();
    if (!activeTrack && musicLibrary.length > 0) {
      const matched = selectedMusic
        ? musicLibrary.find(tr => tr.url === selectedMusic.url) || musicLibrary[0]
        : musicLibrary[0];
      setActiveTrack(matched);
      setDeckCurSec(0);
      setDeckDurSec(matched.durationSec || 30);
    }
  }, [open, musicLibrary.length]);

  const playTrackOnDeck = (track: LicensedMusicTrack) => {
    onStopPreviewMusic();
    setActiveTrack(track);
    setDeckCurSec(0);
    setDeckDurSec(track.durationSec || 30);
    setDeckPlaying(true);
    window.setTimeout(() => {
      const el = deckAudioRef.current;
      if (!el) return;
      el.currentTime = 0;
      el.playbackRate = deckSpeed;
      el.muted = deckMuted;
      void el.play().catch(() => setDeckPlaying(false));
    }, 30);
  };

  const toggleDeckPlayPause = () => {
    const el = deckAudioRef.current;
    if (!el || !activeTrack) return;
    if (deckPlaying) {
      el.pause();
      setDeckPlaying(false);
    } else {
      el.playbackRate = deckSpeed;
      el.muted = deckMuted;
      void el.play().then(() => setDeckPlaying(true)).catch(() => setDeckPlaying(false));
    }
  };

  const handleClose = () => {
    cancelLibVoiceRec();
    stopDeckAudio();
    onStopPreviewMusic();
    onClose();
  };

  const userTracks = useMemo(() => musicLibrary.filter(tr => tr.isUserTrack), [musicLibrary]);
  const moods = useMemo(
    () =>
      Array.from(new Set(musicLibrary.filter(tr => !tr.isUserTrack).map(tr => tr.mood))).sort((a, b) => {
        const rank = (m: string) =>
          m === 'القرآن الكريم' ? 0 : m === 'أغاني عربية' ? 1 : m === 'أغاني أجنبية' ? 2 : 3;
        return rank(a) - rank(b);
      }),
    [musicLibrary]
  );
  const activeList = musicSearchQuery.trim() && musicSearchResults !== null ? musicSearchResults : musicLibrary;
  const filteredTracks = musicSearchQuery.trim()
    ? activeList
    : musicMoodFilter === 'all'
      ? activeList
      : musicMoodFilter === 'mine'
        ? userTracks
        : activeList.filter(tr => !tr.isUserTrack && tr.mood === musicMoodFilter);

  const stepTrack = (dir: 1 | -1) => {
    const pool = filteredTracks.length > 0 ? filteredTracks : musicLibrary;
    if (pool.length === 0) return;
    if (shuffleOn && pool.length > 1) {
      const rand = pool[Math.floor(Math.random() * pool.length)];
      playTrackOnDeck(rand);
      return;
    }
    const idx = activeTrack ? pool.findIndex(tItem => tItem.id === activeTrack.id || tItem.url === activeTrack.url) : -1;
    const nextIdx = idx < 0 ? 0 : (idx + dir + pool.length) % pool.length;
    playTrackOnDeck(pool[nextIdx]);
  };

  if (!open || typeof document === 'undefined') return null;

  const isRtl = lang !== 'en';
  const currentAccent = activeTrack?.accent || (activeTrack?.isUserTrack ? '#34D399' : '#25F4EE');
  const eqBars = [34, 68, 48, 88, 62, 95, 52, 78, 42, 84, 58, 74, 46, 90, 64, 40];

  return createPortal(
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      style={{ height: 'var(--lm-vv-h, 100dvh)' }}
      className="fixed inset-0 z-[250] bg-[#07080B] text-white flex flex-col overflow-hidden select-none"
    >
      <input
        ref={customAudioRef}
        type="file"
        accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm"
        onChange={handleCustomAudioSelect}
        className="hidden"
      />

      {activeTrack && (
        <audio
          ref={deckAudioRef}
          src={activeTrack.url}
          muted={deckMuted}
          loop={repeatOn}
          onLoadedMetadata={e => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDeckDurSec(d);
          }}
          onTimeUpdate={e => setDeckCurSec(e.currentTarget.currentTime)}
          onEnded={() => {
            if (!repeatOn) stepTrack(1);
          }}
          onError={() => setDeckPlaying(false)}
          className="hidden"
        />
      )}

      {/* Subtle Ambient Aura Behind Stage */}
      <div
        style={{
          background: `radial-gradient(circle at 50% 34%, ${currentAccent}22 0%, rgba(7,8,11,0) 64%)`,
        }}
        className="pointer-events-none absolute inset-0"
      />

      {/* Floating Full-Page Player Header */}
      <header
        style={{ paddingTop: 'max(14px, env(safe-area-inset-top))' }}
        className="pointer-events-none sticky top-0 z-20 px-4 sm:px-6 pb-4 bg-gradient-to-b from-black/75 via-black/30 to-transparent flex items-center justify-between gap-3 shrink-0"
      >
        <div className="pointer-events-auto flex items-center gap-2.5">
          <CloseOrbButton onClick={handleClose} title={lang === 'en' ? 'Close' : 'إغلاق'} />
          <div className="min-w-0 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]">
            <div className="text-sm font-extrabold tracking-tight text-white">{t(lang, 'audio_library')}</div>
            <div className="text-[11px] text-[#8E8E93]">{musicLibrary.length} مقطع صوتي</div>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshDiverseBatch()}
            disabled={refreshingBatch}
            title={lang === 'en' ? 'Discover fresh mix' : 'تشكيلة جديدة'}
            className="h-9 px-3 rounded-full bg-white/[0.07] hover:bg-white/[0.12] text-xs font-bold text-[#25F4EE] inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingBatch ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{lang === 'en' ? 'Discover' : 'تشكيلة'}</span>
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="h-9 px-3.5 rounded-full bg-white/[0.1] hover:bg-white/[0.16] text-xs font-bold text-white inline-flex items-center gap-2 cursor-pointer transition-colors"
          >
            <ListMusic className="w-4 h-4 text-[#25F4EE]" />
            <span>{lang === 'en' ? 'Playlist & Studio' : 'القائمة والاستوديو'}</span>
          </button>
        </div>
      </header>

      {/* Main Spotify/Apple-Style Full-Page Music Player Stage */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-between px-5 sm:px-8 py-4 max-w-[540px] w-full mx-auto overflow-y-auto">
        {/* Spinning Vinyl / Album Centerpiece */}
        <div className="flex-1 flex flex-col items-center justify-center w-full gap-5 py-2">
          <motion.div
            animate={deckPlaying ? { rotate: 360 } : { rotate: 0 }}
            transition={
              deckPlaying
                ? { duration: 14, repeat: Infinity, ease: 'linear' }
                : { duration: 0.45, ease: 'easeOut' }
            }
            className="relative w-52 h-52 sm:w-64 sm:h-64 rounded-full bg-[#11131A] border border-white/[0.14] flex items-center justify-center shadow-[0_24px_64px_rgba(0,0,0,0.85)] overflow-hidden shrink-0"
          >
            {activeTrack?.artworkUrl ? (
              <img src={activeTrack.artworkUrl} alt="" className="w-full h-full object-cover opacity-85" />
            ) : (
              <MusicDisc2026Icon active className="w-24 h-24" />
            )}
            <span className="absolute w-11 h-11 rounded-full bg-[#07080B] border-2 border-white/25" />
          </motion.div>

          {/* Animated Acoustic Equalizer */}
          <div className="h-7 flex items-end justify-center gap-1.5">
            {eqBars.map((h, i) => (
              <motion.span
                key={i}
                animate={
                  deckPlaying
                    ? { height: [`${Math.max(18, h * 0.35)}%`, `${h}%`, `${Math.max(22, h * 0.5)}%`] }
                    : { height: '24%' }
                }
                transition={{
                  duration: 0.65 + (i % 5) * 0.14,
                  repeat: deckPlaying ? Infinity : 0,
                  repeatType: 'mirror',
                }}
                style={{ backgroundColor: currentAccent }}
                className="w-1 rounded-full opacity-85"
              />
            ))}
          </div>

          {/* Track Metadata */}
          <div className="text-center space-y-1 max-w-full px-2">
            <h2 className="text-lg sm:text-xl font-extrabold text-white truncate">
              {activeTrack?.title || (lang === 'en' ? 'Choose a track' : 'اختر مقطعا صوتيا')}
            </h2>
            <p className="text-xs sm:text-sm text-[#A1A1AA] truncate">
              {activeTrack ? `${activeTrack.artist || 'LM'} · ${activeTrack.mood}` : ''}
            </p>
          </div>
        </div>

        {/* Interactive Timeline, Controls & Quick Actions */}
        <div
          style={{ paddingBottom: 'max(18px, env(safe-area-inset-bottom))' }}
          className="w-full space-y-4 shrink-0"
        >
          {/* Scrubber Bar (LTR-locked) */}
          <div dir="ltr" className="space-y-1.5">
            <input
              type="range"
              min={0}
              max={Math.max(1, deckDurSec)}
              step={0.1}
              value={Math.min(deckCurSec, Math.max(1, deckDurSec))}
              onChange={e => {
                const next = Number(e.target.value);
                setDeckCurSec(next);
                if (deckAudioRef.current) deckAudioRef.current.currentTime = next;
              }}
              className="w-full accent-[#25F4EE] cursor-pointer"
            />
            <div className="flex items-center justify-between text-[11px] font-mono-num text-[#8E8E93]">
              <span>{formatDurationMMSS(Math.floor(deckCurSec))}</span>
              <span>{formatDurationMMSS(Math.floor(deckDurSec))}</span>
            </div>
          </div>

          {/* Player Controls Row */}
          <div dir="ltr" className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setShuffleOn(s => !s)}
              title={lang === 'en' ? 'Shuffle' : 'عشوائي'}
              className={`p-2 cursor-pointer transition-colors ${shuffleOn ? 'text-[#25F4EE]' : 'text-[#8E8E93] hover:text-white'}`}
            >
              <Shuffle className="w-4.5 h-4.5" />
            </button>

            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={() => stepTrack(-1)}
                title={lang === 'en' ? 'Previous' : 'السابق'}
                className="p-2 text-white hover:text-[#25F4EE] cursor-pointer"
              >
                <SkipBack className="w-6 h-6 fill-current" />
              </button>

              <button
                type="button"
                onClick={toggleDeckPlayPause}
                aria-label={deckPlaying ? 'Pause' : 'Play'}
                className="w-14 h-14 rounded-full bg-white text-black flex items-center justify-center cursor-pointer"
              >
                {deckPlaying ? (
                  <Pause className="w-6 h-6 fill-current" />
                ) : (
                  <Play className="w-6 h-6 fill-current translate-x-[1.5px]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => stepTrack(1)}
                title={lang === 'en' ? 'Next' : 'التالي'}
                className="p-2 text-white hover:text-[#25F4EE] cursor-pointer"
              >
                <SkipForward className="w-6 h-6 fill-current" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setRepeatOn(r => !r)}
              title={lang === 'en' ? 'Repeat' : 'تكرار'}
              className={`p-2 cursor-pointer transition-colors ${repeatOn ? 'text-[#25F4EE]' : 'text-[#8E8E93] hover:text-white'}`}
            >
              <Repeat className="w-4.5 h-4.5" />
            </button>
          </div>

          {/* Speed + Mute + Primary Use Track Action */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const steps = [0.75, 1, 1.25, 1.5];
                  const next = steps[(steps.indexOf(deckSpeed) + 1) % steps.length];
                  setDeckSpeed(next);
                  if (deckAudioRef.current) deckAudioRef.current.playbackRate = next;
                }}
                className="px-2.5 py-1 rounded-full bg-white/[0.08] text-[11px] font-mono-num font-bold text-[#D4D4D8] cursor-pointer"
              >
                {deckSpeed}x
              </button>

              <button
                type="button"
                onClick={() => setDeckMuted(m => !m)}
                className="p-2 text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                {deckMuted ? <VolumeX className="w-4 h-4 text-[#FB7185]" /> : <Volume2 className="w-4 h-4" />}
              </button>
            </div>

            <button
              type="button"
              disabled={!activeTrack}
              onClick={() => {
                if (!activeTrack) return;
                onSelectMusic({
                  url: activeTrack.url,
                  title: activeTrack.isUserTrack ? activeTrack.title : `${activeTrack.title} — ${activeTrack.artist}`,
                });
                handleClose();
              }}
              className="lm-blend-btn lm-blend-rose h-10 px-6 text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-40"
            >
              <MusicDisc2026Icon active className="w-4 h-4" />
              <span>{lang === 'en' ? 'Use Track in Post' : 'استخدام المقطع في المنشور'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Animated Side Playlist & Recording Drawer (Slides Smoothly From Side Edge!) */}
      <AnimatePresence>
        {drawerOpen && (
          <div
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 z-30 bg-black/70 backdrop-blur-xs flex justify-end"
          >
            <motion.aside
              initial={{ x: isRtl ? '-100%' : '100%' }}
              animate={{ x: 0 }}
              exit={{ x: isRtl ? '-100%' : '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              onClick={e => e.stopPropagation()}
              style={{
                paddingTop: 'max(14px, env(safe-area-inset-top))',
                paddingBottom: 'max(18px, env(safe-area-inset-bottom))',
              }}
              className="w-[88vw] max-w-[400px] h-full bg-[#101118] border-s border-white/[0.1] flex flex-col overflow-hidden"
            >
              <div className="px-4 pb-3 flex items-center justify-between gap-2 shrink-0">
                <span className="text-sm font-bold text-white flex items-center gap-2">
                  <ListMusic className="w-4 h-4 text-[#25F4EE]" />
                  <span>{lang === 'en' ? 'Tracks & Voice Studio' : 'المكتبة واستوديو التسجيل'}</span>
                </span>
                <CloseOrbButton size="sm" onClick={() => setDrawerOpen(false)} />
              </div>

              <div className="p-3.5 space-y-3 overflow-y-auto flex-1">
                {/* Inline Voice Record + MP3 Upload Studio */}
                {libRecording ? (
                  <div className="p-3 rounded-2xl bg-[#161922] border border-[#25F4EE]/35 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-mono-num text-[#25F4EE]">
                        <span className="w-2 h-2 rounded-full bg-[#25F4EE] animate-pulse" />
                        <span>{formatDurationMMSS(libRecordSec)}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={cancelLibVoiceRec}
                          className="px-2.5 py-1 rounded-full bg-white/[0.08] text-[11px] text-[#D4D4D8] cursor-pointer"
                        >
                          {t(lang, 'cancel')}
                        </button>
                        <button
                          type="button"
                          onClick={stopLibVoiceRec}
                          className="px-3 py-1 rounded-full bg-[#25F4EE] text-black text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          <span>{lang === 'en' ? 'Save' : 'حفظ'}</span>
                        </button>
                      </div>
                    </div>
                    <div className="h-7 flex items-center justify-center gap-[3px]">
                      {libRecBars.map((h, i) => (
                        <span key={i} style={{ height: `${h}%` }} className="flex-1 max-w-[8px] rounded-full bg-[#25F4EE]/85" />
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 border-b border-white/[0.1] pb-1.5">
                      <MusicDisc2026Icon active className="w-4 h-4 shrink-0" />
                      <input
                        value={customAudioTitle}
                        onChange={e => setCustomAudioTitle(e.target.value)}
                        maxLength={44}
                        placeholder={lang === 'en' ? 'Custom audio title...' : 'اسم الصوت المخصص (اختياري)...'}
                        className="flex-1 bg-transparent text-xs text-white placeholder:text-[#6E707D] outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={uploadingCustomAudio}
                        onClick={startLibVoiceRec}
                        className="py-2.5 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Mic className="w-3.5 h-3.5 text-[#25F4EE]" />
                        <span className="truncate">{t(lang, 'record_voice_1m')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={uploadingCustomAudio}
                        onClick={() => customAudioRef.current?.click()}
                        className="py-2.5 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#34D399]" />
                        <span className="truncate">{uploadingCustomAudio ? 'جارٍ الرفع...' : t(lang, 'upload_audio')}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Search + Categories */}
                <div className="flex items-center gap-2 rounded-full bg-white/[0.06] px-3 py-1.5">
                  <Search className="w-3.5 h-3.5 text-[#8E8E93]" />
                  <input
                    value={musicSearchQuery}
                    onChange={e => setMusicSearchQuery(e.target.value)}
                    placeholder={lang === 'en' ? 'Search tracks...' : 'ابحث عن أغنية أو قارئ...'}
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

                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                  <button
                    type="button"
                    onClick={() => setMusicMoodFilter('all')}
                    className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer ${
                      musicMoodFilter === 'all' ? 'bg-white text-black' : 'bg-white/[0.06] text-[#A1A1AA]'
                    }`}
                  >
                    {t(lang, 'all')} ({musicLibrary.length})
                  </button>
                  {userTracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setMusicMoodFilter('mine')}
                      className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer ${
                        musicMoodFilter === 'mine' ? 'bg-[#34D399] text-black' : 'bg-white/[0.06] text-[#6EE7B7]'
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
                      className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer ${
                        musicMoodFilter === mood ? 'bg-white text-black' : 'bg-white/[0.06] text-[#A1A1AA]'
                      }`}
                    >
                      {mood}
                    </button>
                  ))}
                </div>

                {/* Playlist Track Queue */}
                <div className="divide-y divide-white/[0.06]">
                  {musicSearching && !refreshingBatch ? (
                    <div className="py-8 text-center text-xs text-[#8E8E93]">{lang === 'en' ? 'Searching...' : 'جارٍ البحث...'}</div>
                  ) : filteredTracks.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[#8E8E93]">{lang === 'en' ? 'No tracks found' : 'لا توجد نتائج'}</div>
                  ) : (
                    filteredTracks.map(track => {
                      const isCurrent = activeTrack?.id === track.id || activeTrack?.url === track.url;
                      return (
                        <div
                          key={track.id}
                          onClick={() => playTrackOnDeck(track)}
                          className={`py-2.5 flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                            isCurrent ? 'text-[#25F4EE]' : 'text-white'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <span
                              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                                isCurrent ? 'bg-[#25F4EE] text-black' : 'bg-white/[0.08] text-white'
                              }`}
                            >
                              {isCurrent && deckPlaying ? (
                                <Pause className="w-3.5 h-3.5 fill-current" />
                              ) : (
                                <Play className="w-3.5 h-3.5 fill-current" />
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-bold truncate">{track.title}</div>
                              <div className="text-[10.5px] text-[#8E8E93] truncate">
                                {track.artist} · {formatDurationMMSS(track.durationSec)}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                            {track.isUserTrack && (
                              <button
                                type="button"
                                onClick={() => deleteUserAudioTrack(track.id)}
                                className="p-1 text-[#8E8E93] hover:text-[#FB7185] cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                onSelectMusic({
                                  url: track.url,
                                  title: track.isUserTrack ? track.title : `${track.title} — ${track.artist}`,
                                });
                                handleClose();
                              }}
                              className="px-2.5 py-1 rounded-full bg-white/[0.1] hover:bg-white hover:text-black text-[11px] font-semibold text-white cursor-pointer"
                            >
                              {lang === 'en' ? 'Use' : 'استخدام'}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </div>,
    document.body
  );
});

interface SocialAudioHubPortalProps {
  audioHubPost: SocialPost | null;
  posts: SocialPost[];
  lang: Lang;
  onClose: () => void;
  onOpenProfile?: (userId: string) => void;
  onOpenVideosWithAudio?: () => void;
  onUseAudioInPost: (music: { url: string; title: string }) => void;
  onOpenPostDetail: (postId: string) => void;
}

export const SocialAudioHubPortal = React.memo(function SocialAudioHubPortal({
  audioHubPost,
  posts,
  lang,
  onClose,
  onOpenProfile,
  onOpenVideosWithAudio,
  onUseAudioInPost,
  onOpenPostDetail,
}: SocialAudioHubPortalProps) {
  useBackLayer(Boolean(audioHubPost), 'soc_audio_hub', onClose);
  if (!audioHubPost || !audioHubPost.musicUrl) return null;

  const related = posts.filter(p => p.musicUrl === audioHubPost.musicUrl && p.id !== audioHubPost.id);

  return createPortal(
    <div dir={lang === 'en' ? 'ltr' : 'rtl'} className="fixed inset-0 z-[260] h-[100dvh] bg-[#0B0C10] text-white flex flex-col overflow-y-auto">
      <div
        style={{ top: 'max(14px, calc(env(safe-area-inset-top) + 8px))' }}
        className="pointer-events-none sticky inset-x-0 px-4 flex items-center justify-between gap-3 z-20"
      >
        <button
          type="button"
          onClick={onClose}
          title={lang === 'en' ? 'Back' : 'رجوع'}
          className="pointer-events-auto p-1.5 text-white hover:text-[#25F4EE] inline-flex items-center gap-2 cursor-pointer transition-colors shrink-0"
        >
          {lang === 'ar' ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />}
          <span className="text-sm font-bold truncate">{lang === 'en' ? 'Sound Hub' : 'صفحة استخدام الصوت'}</span>
        </button>
        <span className="pointer-events-none text-[#25F4EE] text-[11px] font-bold shrink-0">LM Audio</span>
      </div>

      <div
        style={{ paddingBottom: 'max(28px, env(safe-area-inset-bottom) + 18px)' }}
        className="max-w-[640px] w-full mx-auto px-5 py-7 space-y-7 flex-1"
      >
        <div className="flex items-center gap-3.5">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#25F4EE]/15 to-[#FE2C55]/15 flex items-center justify-center shrink-0">
            <MusicDisc2026Icon active className="w-8 h-8" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-white truncate">
              {audioHubPost.musicTitle || `${audioHubPost.displayName} · LM`}
            </h2>
            <button
              type="button"
              onClick={() => {
                const uid = audioHubPost.userId;
                onClose();
                onOpenProfile?.(uid);
              }}
              className="mt-1 flex items-center gap-2 text-xs text-[#A6A7B2] hover:text-white cursor-pointer"
            >
              <UserAvatar initials={audioHubPost.avatarInitials} avatarUrl={audioHubPost.avatarUrl} size={20} />
              <span>{audioHubPost.displayName}</span>
              <span>·</span>
              <span>{posts.filter(p => p.musicUrl === audioHubPost.musicUrl).length} منشور</span>
            </button>
          </div>
        </div>

        <div className="py-2">
          <SmartVoicePill
            url={audioHubPost.musicUrl}
            transcript={audioHubPost.musicTranscript}
            title={audioHubPost.musicTitle || (lang === 'en' ? 'Audio Track · LM' : 'مقطع صوتي · LM')}
          />
        </div>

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
              onClose();
              onOpenVideosWithAudio?.();
            }}
            className="lm-blend-btn lm-blend-rose h-12 px-5 text-sm font-bold flex items-center justify-center gap-2.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" strokeWidth={2.5} />
            <span>{lang === 'en' ? 'Use Audio in Pulse' : 'استخدام الصوت في نبض'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onUseAudioInPost({
                url: audioHubPost.musicUrl!,
                title: audioHubPost.musicTitle || `${audioHubPost.displayName} · LM`,
              });
              onClose();
            }}
            className="h-12 px-5 rounded-2xl bg-white/[0.08] hover:bg-white/[0.15] text-white text-sm font-bold flex items-center justify-center gap-2.5 cursor-pointer transition-colors"
          >
            <MusicDisc2026Icon active className="w-4.5 h-4.5" />
            <span>{lang === 'en' ? 'Use Audio in Post' : 'استخدام الصوت في منشور'}</span>
          </button>
        </div>

        {related.length > 0 && (
          <div className="pt-4 border-t border-white/[0.07] space-y-3">
            <div className="text-xs font-semibold text-[#8E8E93]">منشورات أخرى تستخدم هذا الصوت</div>
            <div className="divide-y divide-white/[0.06]">
              {related.slice(0, 6).map(rp => (
                <button
                  key={rp.id}
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPostDetail(rp.id);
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
        )}
      </div>
    </div>,
    document.body
  );
});
