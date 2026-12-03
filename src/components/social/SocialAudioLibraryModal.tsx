import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Mic, Music, Music2, Pause, Play, Plus, RefreshCw, Search, Square, Upload, X } from 'lucide-react';
import type { Lang, LicensedMusicTrack, SocialPost, UserProfile } from '../../types';
import { UserAvatar } from '../shared/LmBrandMark';
import { SmartVoicePill } from '../shared/VoiceStudio2026';
import { CloseOrbButton, StudioModalOverlay } from '../shared/ModalChrome2026';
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

  const handleClose = () => {
    cancelLibVoiceRec();
    onStopPreviewMusic();
    onClose();
  };

  if (!open) return null;

  const userTracks = musicLibrary.filter(tr => tr.isUserTrack);
  const moods = Array.from(new Set(musicLibrary.filter(tr => !tr.isUserTrack).map(tr => tr.mood))).sort((a, b) => {
    const rank = (m: string) =>
      m === 'القرآن الكريم' ? 0 : m === 'أغاني عربية' ? 1 : m === 'أغاني أجنبية' ? 2 : 3;
    return rank(a) - rank(b);
  });
  const activeList = musicSearchQuery.trim() && musicSearchResults !== null ? musicSearchResults : musicLibrary;
  const filteredTracks = musicSearchQuery.trim()
    ? activeList
    : musicMoodFilter === 'all'
      ? activeList
      : musicMoodFilter === 'mine'
        ? userTracks
        : activeList.filter(tr => !tr.isUserTrack && tr.mood === musicMoodFilter);

  return (
    <StudioModalOverlay zClass="z-[75]" onClose={handleClose}>
      <input
        ref={customAudioRef}
        type="file"
        accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm"
        onChange={handleCustomAudioSelect}
        className="hidden"
      />
      <div className="max-h-[85vh] flex flex-col">
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-2xl bg-[#10B981]/15 border border-[#34D399]/30 flex items-center justify-center text-[#34D399]">
              <Music className="w-4 h-4" />
            </span>
            <div>
              <div className="text-sm font-bold text-white">{t(lang, 'audio_library')}</div>
            </div>
          </div>
          <CloseOrbButton onClick={handleClose} />
        </div>

        <div className="p-4 space-y-3 overflow-y-auto">
          {libRecording ? (
            <div className="p-3.5 rounded-2xl bg-[#191C26] border border-[#25F4EE]/35 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#25F4EE] animate-pulse shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{user.displayName} · LM</div>
                    <div className="text-[11px] font-mono-num text-[#25F4EE]">
                      {formatDurationMMSS(libRecordSec)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={cancelLibVoiceRec}
                    className="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-[11px] text-[#D4D4D8] cursor-pointer"
                  >
                    {t(lang, 'cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={stopLibVoiceRec}
                    className="px-3.5 py-1.5 rounded-full bg-[#25F4EE] text-black text-[11px] font-bold flex items-center gap-1.5 cursor-pointer hover:opacity-90"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>{lang === 'en' ? 'Save Audio' : 'حفظ الصوت'}</span>
                  </button>
                </div>
              </div>
              <div className="h-7 flex items-center justify-center gap-[3px] px-1">
                {libRecBars.map((h, i) => (
                  <span
                    key={i}
                    style={{ height: `${h}%` }}
                    className="flex-1 max-w-[8px] rounded-full bg-[#25F4EE]/85 transition-[height] duration-75"
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 border-b border-white/[0.1] focus-within:border-[#25F4EE] pb-1.5 transition-colors">
                <Music2 className="w-4 h-4 text-[#25F4EE] shrink-0" />
                <input
                  value={customAudioTitle}
                  onChange={e => setCustomAudioTitle(e.target.value)}
                  maxLength={44}
                  placeholder={
                    lang === 'en' ? 'Optional audio name (LM added automatically)' : 'اسم الصوت اختياري (يُضاف LM بعده تلقائيًا)'
                  }
                  className="flex-1 bg-transparent text-xs text-white placeholder:text-[#6E707D] outline-none"
                />
                <span className="text-[10.5px] font-bold text-[#25F4EE] shrink-0">LM</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={uploadingCustomAudio}
                  onClick={startLibVoiceRec}
                  className="px-3 py-3 rounded-2xl border border-white/[0.12] hover:border-[#25F4EE]/55 bg-[#181A22] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-45"
                >
                  <Mic className="w-4 h-4 text-[#25F4EE] shrink-0" />
                  <span className="truncate">{t(lang, 'record_voice_1m')}</span>
                </button>
                <button
                  type="button"
                  disabled={uploadingCustomAudio}
                  onClick={() => customAudioRef.current?.click()}
                  className="px-3 py-3 rounded-2xl border border-dashed border-white/[0.18] hover:border-[#34D399]/60 bg-[#181A22] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-45"
                >
                  <Upload className="w-4 h-4 text-[#34D399] shrink-0" />
                  <span className="truncate">
                    {uploadingCustomAudio ? (lang === 'en' ? 'Uploading...' : 'جارٍ الحفظ السريع...') : t(lang, 'upload_audio')}
                  </span>
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2">
            <div className="flex-1 flex items-center gap-2 rounded-full bg-white/[0.06] border border-white/[0.1] focus-within:border-[#25F4EE]/60 px-3 py-1.5">
              <Search className="w-3.5 h-3.5 text-[#8E8E93] shrink-0" />
              <input
                value={musicSearchQuery}
                onChange={e => setMusicSearchQuery(e.target.value)}
                placeholder={
                  lang === 'en'
                    ? 'Search Arabic/English songs, artists, or Quran Surahs...'
                    : 'ابحث عن أغنية عربية أو أجنبية أو سورة قرآنية / قارئ...'
                }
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
            <button
              type="button"
              disabled={refreshingBatch}
              onClick={() => void refreshDiverseBatch()}
              title={lang === 'en' ? 'Load fresh diverse tracks' : 'تشكيلة جديدة متنوعة'}
              className="h-8 px-3 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-[11px] font-semibold text-[#25F4EE] inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-3 h-3 ${refreshingBatch ? 'animate-spin' : ''}`} />
              <span>{lang === 'en' ? 'Shuffle More' : 'تشكيلة جديدة'}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setMusicMoodFilter('all')}
              className={`px-3 py-1 rounded-full text-[11px] font-medium shrink-0 cursor-pointer transition-colors ${
                musicMoodFilter === 'all' ? 'bg-white text-black font-semibold' : 'bg-white/[0.06] text-[#A1A1AA] hover:text-white'
              }`}
            >
              {t(lang, 'all')} ({musicLibrary.length})
            </button>
            {userTracks.length > 0 && (
              <button
                type="button"
                onClick={() => setMusicMoodFilter('mine')}
                className={`px-3 py-1 rounded-full text-[11px] font-medium shrink-0 cursor-pointer transition-colors ${
                  musicMoodFilter === 'mine'
                    ? 'bg-[#34D399] text-black font-semibold'
                    : 'bg-[#10B981]/15 text-[#6EE7B7] border border-[#34D399]/30 hover:bg-[#10B981]/25'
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
                className={`px-3 py-1 rounded-full text-[11px] font-medium shrink-0 cursor-pointer transition-colors ${
                  musicMoodFilter === mood
                    ? mood === 'القرآن الكريم'
                      ? 'bg-[#10B981] text-black font-semibold'
                      : 'bg-white text-black font-semibold'
                    : mood === 'القرآن الكريم'
                      ? 'bg-[#10B981]/14 text-[#6EE7B7] border border-[#34D399]/25 hover:bg-[#10B981]/22'
                      : 'bg-white/[0.06] text-[#A1A1AA] hover:text-white'
                }`}
              >
                {mood}
              </button>
            ))}
          </div>

          <div className="space-y-1.5 min-h-[240px]">
            {musicSearching && !refreshingBatch ? (
              <div className="py-6 text-center text-xs text-[#8E8E93]">جارٍ البحث عن الأغاني...</div>
            ) : filteredTracks.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#8E8E93]">لا توجد نتائج مطابقة — جرّب اسم فنان أو أغنية أخرى.</div>
            ) : (
              filteredTracks.map(track => {
                const isPreviewing = previewingMusicUrl === track.url;
                const isChosen = selectedMusic?.url === track.url;
                const accent = track.accent || (track.isUserTrack ? '#34D399' : '#FBBF24');
                return (
                  <div
                    key={track.id}
                    className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2.5 transition-colors ${
                      isChosen
                        ? 'bg-[#10B981]/14 border-[#34D399]/45'
                        : track.isUserTrack
                          ? 'bg-[#111514] border-[#34D399]/22 hover:border-[#34D399]/45'
                          : 'bg-[#0C0C10] border-white/[0.08] hover:border-white/[0.16]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onTogglePreviewTrack(track.url)}
                      style={isPreviewing ? { backgroundColor: accent, color: '#0A0A0C' } : undefined}
                      className={`relative w-9 h-9 rounded-full overflow-hidden flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                        isPreviewing ? '' : 'bg-white/[0.08] text-white hover:bg-white/[0.16]'
                      }`}
                    >
                      {track.artworkUrl && !isPreviewing && (
                        <img src={track.artworkUrl} alt="" className="absolute inset-0 w-full h-full object-cover opacity-55" />
                      )}
                      <span className="relative z-10 flex items-center justify-center">
                        {isPreviewing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                      </span>
                    </button>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-white truncate">{track.title}</span>
                        {track.isUserTrack && (
                          <span className="px-1.5 py-0.5 rounded-md bg-[#34D399]/18 text-[#6EE7B7] text-[9.5px] font-semibold shrink-0">
                            {track.kind === 'voice' ? (lang === 'en' ? 'Voice' : 'تسجيلك') : t(lang, 'my_uploads')}
                          </span>
                        )}
                        {isPreviewing && (
                          <span className="inline-flex items-end gap-[2px] h-3 shrink-0 ms-0.5">
                            <span style={{ backgroundColor: accent }} className="w-[2px] h-2 rounded-full animate-pulse" />
                            <span style={{ backgroundColor: accent }} className="w-[2px] h-3 rounded-full animate-pulse [animation-delay:140ms]" />
                            <span style={{ backgroundColor: accent }} className="w-[2px] h-1.5 rounded-full animate-pulse [animation-delay:280ms]" />
                          </span>
                        )}
                      </div>
                      <div className="text-[10.5px] text-[#8E8E93] flex items-center gap-1.5 truncate mt-0.5">
                        <span>{track.artist}</span>
                        <span>·</span>
                        <span>{track.mood}</span>
                        <span>·</span>
                        <span className="font-mono-num text-[#C4C4CC]">{formatDurationMMSS(track.durationSec)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {track.isUserTrack && (
                        <button
                          type="button"
                          onClick={() => deleteUserAudioTrack(track.id)}
                          title={t(lang, 'remove')}
                          className="w-7 h-7 rounded-full bg-white/[0.06] hover:bg-[#FB7185]/20 text-[#8E8E93] hover:text-[#FB7185] flex items-center justify-center cursor-pointer transition-colors"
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
                          onStopPreviewMusic();
                          onClose();
                        }}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                          isChosen ? 'bg-[#34D399] text-black' : 'bg-white/[0.09] hover:bg-white hover:text-black text-white'
                        }`}
                      >
                        {isChosen ? (lang === 'en' ? 'Selected' : 'محدّد') : lang === 'en' ? 'Select' : 'اختيار'}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </StudioModalOverlay>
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
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#25F4EE]/20 to-[#FE2C55]/20 flex items-center justify-center text-[#25F4EE] shrink-0">
            <Music2 className="w-7 h-7" />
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
            className="h-12 px-5 rounded-2xl bg-[#FE2C55] hover:bg-[#EA284E] text-white text-sm font-bold flex items-center justify-center gap-2.5 cursor-pointer transition-colors"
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
            <Music className="w-4 h-4 text-[#25F4EE]" />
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
