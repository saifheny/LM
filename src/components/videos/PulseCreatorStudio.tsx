import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  Film,
  Hash,
  Monitor,
  RefreshCw,
  Sliders,
  Smartphone,
  Timer,
  X,
} from 'lucide-react';
import type { Lang } from '../../types';
import { useBackLayer } from '../../context/LayoutContext';
import { CameraShutter2026Icon, MusicDisc2026Icon, RotateScreen2026Icon } from '../shared/Icons2026Pro';
import {
  applyWideMinimumCameraZoom,
  confirmAndToggleScreenOrientation,
  restoreScreenOrientation,
} from '../../lib/cameraOrientation';
import { apiPost, apiUploadFile } from '../../lib/api';
import { fmtSec, generateVideoThumbnail } from './pulseHelpers';

interface PulseCreatorStudioProps {
  open: boolean;
  userId: string;
  lang: Lang;
  trendingHashtags: string[];
  reusedAudio: { url: string; title: string } | null;
  onClearReusedAudio: () => void;
  onClose: () => void;
  onPublished: () => Promise<void>;
  onShowToast: (msg: string) => void;
}

export const PulseCreatorStudio = React.memo(function PulseCreatorStudio({
  open,
  userId,
  lang,
  trendingHashtags,
  reusedAudio,
  onClearReusedAudio,
  onClose,
  onPublished,
  onShowToast,
}: PulseCreatorStudioProps) {
  const [studioStep, setStudioStep] = useState<'capture' | 'publish'>('capture');
  const [studioDurationSec, setStudioDurationSec] = useState<15 | 60>(60);
  const [studioOrientation, setStudioOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [studioCountdownSec, setStudioCountdownSec] = useState<0 | 3 | 10>(0);
  const [countdownLeft, setCountdownLeft] = useState<number>(0);
  const [studioFilter, setStudioFilter] = useState<'normal' | 'cinema' | 'warm' | 'bw'>('normal');
  const countdownTimerRef = useRef<number | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [isRecordingClip, setIsRecordingClip] = useState(false);
  const [recordElapsedSec, setRecordElapsedSec] = useState(0);
  const [studioCameraIsWide, setStudioCameraIsWide] = useState(false);

  const studioVideoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const studioStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [newTags, setNewTags] = useState('');
  const [uploadedVideoUrl, setUploadedVideoUrl] = useState<string | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [uploadedPosterUrl, setUploadedPosterUrl] = useState<string | null>(null);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [generatingThumb, setGeneratingThumb] = useState(false);
  const [publishingVideo, setPublishingVideo] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const posterFileRef = useRef<HTMLInputElement | null>(null);

  const stopStudioCamera = useCallback(() => {
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdownLeft(0);
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    setIsRecordingClip(false);
    setRecordElapsedSec(0);
    if (studioStreamRef.current) {
      studioStreamRef.current.getTracks().forEach(tr => tr.stop());
      studioStreamRef.current = null;
    }
    if (studioVideoPreviewRef.current) {
      studioVideoPreviewRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const handleClose = useCallback(() => {
    stopStudioCamera();
    restoreScreenOrientation();
    if (localPreviewUrl) {
      URL.revokeObjectURL(localPreviewUrl);
      setLocalPreviewUrl(null);
    }
    setStudioStep('capture');
    setNewTitle('');
    setNewTags('');
    setUploadedVideoUrl(null);
    setUploadedPosterUrl(null);
    setCameraError('');
    onClose();
  }, [stopStudioCamera, localPreviewUrl, onClose]);

  useBackLayer(open, 'pulse_studio', handleClose);

  useEffect(() => {
    if (!open || studioStep !== 'capture') {
      stopStudioCamera();
      return;
    }
    let cancelled = false;
    setCameraError('');
    setCameraReady(false);
    setStudioCameraIsWide(false);

    async function bootCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          lang === 'en'
            ? 'Camera unavailable on this device. Choose a video from Gallery.'
            : 'الكاميرا غير متاحة على هذا الجهاز — يمكنك اختيار فيديو من المعرض.'
        );
        return;
      }
      try {
        const wantLandscape = studioOrientation === 'landscape';
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: cameraFacing },
            width: { ideal: wantLandscape ? 1920 : 1080 },
            height: { ideal: wantLandscape ? 1080 : 1920 },
            aspectRatio: { ideal: wantLandscape ? 16 / 9 : 9 / 16 },
          },
          audio: true,
        });
        if (cancelled) {
          stream.getTracks().forEach(tr => tr.stop());
          return;
        }
        try {
          const vTrack = stream.getVideoTracks()[0];
          const caps = vTrack?.getCapabilities?.() as { zoom?: { min?: number } } | undefined;
          if (vTrack && caps?.zoom && typeof caps.zoom.min === 'number') {
            await vTrack.applyConstraints({
              advanced: [{ zoom: caps.zoom.min } as MediaTrackConstraintSet],
            });
          }
        } catch {
          // ignore
        }
        studioStreamRef.current = stream;
        void applyWideMinimumCameraZoom(stream);
        if (studioVideoPreviewRef.current) {
          studioVideoPreviewRef.current.srcObject = stream;
          studioVideoPreviewRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch {
        if (!cancelled) {
          setCameraError(
            lang === 'en'
              ? 'Camera permission skipped — tap Gallery below to pick any video.'
              : 'يمكنك السماح بالكاميرا للتصوير أو اختيار فيديو مباشرة من المعرض بالأسفل.'
          );
        }
      }
    }

    bootCamera();
    return () => {
      cancelled = true;
      stopStudioCamera();
    };
  }, [open, studioStep, cameraFacing, studioOrientation, lang, stopStudioCamera]);

  async function processSelectedVideoFile(f: File, keepChosenOrient = false) {
    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    const previewObj = URL.createObjectURL(f);
    setLocalPreviewUrl(previewObj);
    setStudioStep('publish');
    setUploadingVideo(true);
    setGeneratingThumb(true);
    try {
      const [upVideo, thumbResult] = await Promise.all([apiUploadFile(f, 'pulse_video'), generateVideoThumbnail(f)]);
      setUploadedVideoUrl(upVideo.url);
      if (!keepChosenOrient) setStudioOrientation(thumbResult.orientation);
      if (thumbResult.file) {
        const upThumb = await apiUploadFile(thumbResult.file, 'pulse_poster');
        setUploadedPosterUrl(upThumb.url);
      }
    } catch (err) {
      setStudioStep('capture');
      setLocalPreviewUrl(null);
      try {
        URL.revokeObjectURL(previewObj);
      } catch {
        /* ignore */
      }
      onShowToast(err instanceof Error ? err.message : 'تعذر رفع الفيديو.');
    } finally {
      setUploadingVideo(false);
      setGeneratingThumb(false);
    }
  }

  async function handleVideoUploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    await processSelectedVideoFile(f);
  }

  function beginStudioRecordingNow() {
    const stream = studioStreamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      fileRef.current?.click();
      return;
    }

    try {
      recordedChunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = ev => {
        if (ev.data && ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const chunks = recordedChunksRef.current;
        if (chunks.length === 0) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
        const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
        const file = new File([blob], `lm_pulse_${Date.now()}.${ext}`, { type: blob.type });
        void processSelectedVideoFile(file, true);
      };

      recorder.start(250);
      setIsRecordingClip(true);
      setRecordElapsedSec(0);
      const startedAt = Date.now();
      recordTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        setRecordElapsedSec(elapsed);
        if (elapsed >= studioDurationSec && recorder.state !== 'inactive') {
          recorder.stop();
          if (recordTimerRef.current) {
            window.clearInterval(recordTimerRef.current);
            recordTimerRef.current = null;
          }
          setIsRecordingClip(false);
        }
      }, 250);
    } catch {
      fileRef.current?.click();
    }
  }

  function toggleStudioRecording() {
    if (countdownLeft > 0) {
      if (countdownTimerRef.current) {
        window.clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      setCountdownLeft(0);
      return;
    }
    if (isRecordingClip) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      setIsRecordingClip(false);
      return;
    }

    if (studioCountdownSec > 0) {
      let rem = studioCountdownSec;
      setCountdownLeft(rem);
      countdownTimerRef.current = window.setInterval(() => {
        rem -= 1;
        if (rem <= 0) {
          if (countdownTimerRef.current) {
            window.clearInterval(countdownTimerRef.current);
            countdownTimerRef.current = null;
          }
          setCountdownLeft(0);
          beginStudioRecordingNow();
        } else {
          setCountdownLeft(rem);
        }
      }, 1000);
      return;
    }

    beginStudioRecordingNow();
  }

  async function handleManualPosterFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setGeneratingThumb(true);
    try {
      const up = await apiUploadFile(f, 'pulse_poster');
      setUploadedPosterUrl(up.url);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'تعذر رفع صورة الغلاف.');
    } finally {
      setGeneratingThumb(false);
      e.target.value = '';
    }
  }

  async function publishPulse(e: React.FormEvent) {
    e.preventDefault();
    if ((!newTitle.trim() && !uploadedVideoUrl) || uploadingVideo || publishingVideo) return;
    setPublishingVideo(true);
    try {
      const uniqueTags = Array.from(new Set(newTitle.match(/#[\p{L}\p{N}_]+/gu) || [])).slice(0, 5);
      const safeTitle = newTitle.trim().slice(0, 120);
      const safeTags = (newTags.trim() || uniqueTags.join(' ') || '#LM')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 5)
        .join(' ');
      await apiPost('/api/videos', {
        userId,
        title: safeTitle,
        description: '',
        tags: safeTags,
        videoUrl: uploadedVideoUrl || '/uploads/seed/reel1.mp4',
        posterUrl: uploadedPosterUrl,
        orientation: studioOrientation,
        ...(reusedAudio ? { audioUrl: reusedAudio.url, audioTitle: reusedAudio.title } : {}),
      });
      onClearReusedAudio();
      handleClose();
      await onPublished();
      onShowToast('تم نشر الفيديو بنجاح');
    } finally {
      setPublishingVideo(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[72] bg-[#0B0B0D] flex flex-col">
      <input
        ref={fileRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        onChange={handleVideoUploadFile}
        className="hidden"
      />
      <input
        ref={posterFileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleManualPosterFile}
        className="hidden"
      />

      {studioStep === 'capture' ? (
        <div
          className={`relative flex-1 w-full ${
            studioOrientation === 'landscape' ? 'max-w-5xl' : 'max-w-[540px]'
          } mx-auto bg-black flex flex-col overflow-hidden transition-all duration-200`}
        >
          <div
            className={
              studioOrientation === 'landscape'
                ? 'absolute inset-x-3 sm:inset-x-8 top-1/2 -translate-y-1/2 aspect-video max-h-[64dvh] rounded-2xl overflow-hidden bg-black border border-white/[0.12]'
                : 'absolute inset-0 bg-black'
            }
          >
            <video
              ref={studioVideoPreviewRef}
              autoPlay
              muted
              playsInline
              style={{
                filter:
                  studioFilter === 'cinema'
                    ? 'contrast(1.14) saturate(1.22)'
                    : studioFilter === 'warm'
                      ? 'sepia(0.24) saturate(1.28) brightness(1.04)'
                      : studioFilter === 'bw'
                        ? 'grayscale(1) contrast(1.18)'
                        : 'none',
              }}
              onLoadedMetadata={e => {
                setStudioCameraIsWide(e.currentTarget.videoWidth > e.currentTarget.videoHeight);
              }}
              className={`w-full h-full bg-black object-contain ${cameraFacing === 'user' ? 'scale-x-[-1]' : ''} ${cameraReady ? 'opacity-100' : 'opacity-0'}`}
            />
          </div>

          {countdownLeft > 0 && (
            <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/25">
              <div className="w-28 h-28 rounded-full bg-black/65 backdrop-blur-md border-2 border-[#25F4EE] text-white text-5xl font-extrabold font-mono-num flex items-center justify-center animate-pulse">
                {countdownLeft}
              </div>
            </div>
          )}

          {!cameraReady && (
            <div className="absolute inset-0 bg-[#121212] flex flex-col items-center justify-center px-6 text-center gap-4">
              <div className="w-16 h-16 rounded-full bg-[#1C1D24] flex items-center justify-center text-white/80">
                <CameraShutter2026Icon className="w-9 h-9" />
              </div>
              <div className="space-y-1.5 max-w-xs">
                <div className="text-base font-bold text-white">استوديو نشر فيديو جديد</div>
                <p className="text-xs text-[#9E9EA8] leading-relaxed">
                  {cameraError || 'جارٍ تجهيز الكاميرا... أو يمكنك اختيار فيديو مباشرة من جهازك.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="h-11 px-6 rounded-xl bg-[#FE2C55] hover:bg-[#EA284E] text-sm font-bold text-white flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Film className="w-4 h-4" />
                <span>اختيار فيديو من المعرض</span>
              </button>
            </div>
          )}

          {/* Top Bar */}
          <div
            style={{ paddingTop: 'max(16px, calc(env(safe-area-inset-top) + 10px))' }}
            className="relative z-20 px-4 pb-3 flex items-center justify-between"
          >
            <button
              type="button"
              onClick={handleClose}
              aria-label="إغلاق"
              className="w-10 h-10 rounded-full bg-black/55 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            {isRecordingClip ? (
              <div className="px-3.5 py-1 rounded-full bg-[#FE2C55] text-xs font-bold font-mono-num text-white flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                <span>
                  {fmtSec(recordElapsedSec)} / {fmtSec(studioDurationSec)}
                </span>
              </div>
            ) : (
              <span className="text-sm font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">إنشاء فيديو</span>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isRecordingClip}
                onClick={() => {
                  void (async () => {
                    const next = studioOrientation === 'portrait' ? 'landscape' : 'portrait';
                    const ok = await confirmAndToggleScreenOrientation(next, lang);
                    if (ok) setStudioOrientation(next);
                  })();
                }}
                aria-label="تغيير اتجاه الفيديو"
                className={`h-10 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45 ${
                  studioOrientation === 'landscape' ? 'bg-sky-500/25 border border-sky-400/50 text-[#25F4EE]' : 'bg-black/55 text-white'
                }`}
              >
                <RotateScreen2026Icon landscape={studioOrientation === 'landscape'} className="w-4 h-4" />
                <span>{studioOrientation === 'landscape' ? 'عريض' : 'طولي'}</span>
              </button>

              <button
                type="button"
                onClick={() => setCameraFacing(f => (f === 'user' ? 'environment' : 'user'))}
                aria-label="تبديل الكاميرا"
                className="w-10 h-10 rounded-full bg-black/55 text-white flex items-center justify-center cursor-pointer"
              >
                <RefreshCw className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="flex-1" />

          {/* Bottom TikTok Creator Dock */}
          <div
            style={{ paddingBottom: 'max(28px, calc(env(safe-area-inset-bottom) + 18px))' }}
            className="relative z-20 px-6 pt-6 bg-gradient-to-t from-black/90 via-black/45 to-transparent space-y-5"
          >
            {!isRecordingClip && (
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setStudioCountdownSec(c => (c === 0 ? 3 : c === 3 ? 10 : 0))}
                  className={`h-8 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    studioCountdownSec > 0
                      ? 'bg-[#25F4EE] text-black'
                      : 'bg-white/[0.1] text-white/85 hover:bg-white/[0.18]'
                  }`}
                >
                  <Timer className="w-3.5 h-3.5" />
                  <span>{studioCountdownSec > 0 ? `مؤقت ${studioCountdownSec}s` : 'مؤقت: إيقاف'}</span>
                </button>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  <Sliders className="w-3.5 h-3.5 text-white/60 shrink-0" />
                  {[
                    { id: 'normal' as const, label: 'عادي' },
                    { id: 'cinema' as const, label: 'سينمائي' },
                    { id: 'warm' as const, label: 'دافئ' },
                    { id: 'bw' as const, label: 'أبيض وأسود' },
                  ].map(flt => (
                    <button
                      key={flt.id}
                      type="button"
                      onClick={() => setStudioFilter(flt.id)}
                      className={`h-7 px-2.5 rounded-full text-[11px] font-medium cursor-pointer shrink-0 transition-colors ${
                        studioFilter === flt.id
                          ? 'bg-white text-black font-bold'
                          : 'bg-white/[0.1] text-white/80 hover:text-white'
                      }`}
                    >
                      {flt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-center gap-6 text-xs font-bold">
              {([15, 60] as const).map(sec => (
                <button
                  key={sec}
                  type="button"
                  disabled={isRecordingClip}
                  onClick={() => setStudioDurationSec(sec)}
                  className={`pb-1 transition-colors cursor-pointer ${
                    studioDurationSec === sec
                      ? 'text-white border-b-2 border-[#FE2C55]'
                      : 'text-white/55 hover:text-white/85'
                  }`}
                >
                  {`${sec}s`}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-around">
              <div className="w-16 flex flex-col items-center">
                {uploadedVideoUrl && (
                  <button
                    type="button"
                    onClick={() => setStudioStep('publish')}
                    className="flex flex-col items-center gap-1 text-white cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-xl bg-[#25F4EE] text-black flex items-center justify-center">
                      <Check className="w-5 h-5" strokeWidth={2.5} />
                    </div>
                    <span className="text-[11px] font-semibold">التالي</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={toggleStudioRecording}
                aria-label={isRecordingClip ? 'إيقاف التصوير' : 'بدء التصوير'}
                className="w-[78px] h-[78px] rounded-full border-[4px] border-white flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
              >
                <span
                  className={`transition-all duration-150 bg-[#FE2C55] block ${
                    isRecordingClip ? 'w-7 h-7 rounded-lg' : 'w-[62px] h-[62px] rounded-full'
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="w-16 flex flex-col items-center gap-1.5 cursor-pointer group"
              >
                <div className="w-12 h-12 rounded-xl bg-[#1C1D24] border border-white/25 group-hover:border-white/60 flex items-center justify-center text-white transition-colors">
                  <Film className="w-5 h-5" />
                </div>
                <span className="text-[11px] font-semibold text-white">رفع</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={publishPulse} className="flex-1 w-full max-w-[640px] mx-auto bg-[#121212] flex flex-col">
          <div
            style={{ paddingTop: 'max(14px, calc(env(safe-area-inset-top) + 8px))' }}
            className="px-4 pb-3 flex items-center justify-between shrink-0"
          >
            <button
              type="button"
              onClick={() => setStudioStep('capture')}
              className="flex items-center gap-1.5 text-sm font-semibold text-[#F1F1F2] hover:text-white cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
              <span>رجوع</span>
            </button>
            <span className="text-[15px] font-bold text-white">نشر</span>
            <button
              type="button"
              onClick={handleClose}
              aria-label="إغلاق"
              className="w-9 h-9 rounded-full hover:bg-white/[0.08] text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
            <div className="flex items-start gap-3.5 pb-5 border-b border-white/[0.08]">
              <div className="flex-1 min-w-0 space-y-2">
                <div className="relative min-h-[126px] w-full">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none whitespace-pre-wrap break-words text-[15px] leading-relaxed font-normal text-[#F1F1F2] min-h-[126px]"
                  >
                    {newTitle ? (
                      <>
                        {newTitle.split(/(#[\p{L}\p{N}_]+|@[\p{L}\p{N}_]+)/gu).map((part, idx) =>
                          part.startsWith('#') ? (
                            <span key={idx} className="text-[#25F4EE] font-semibold">
                              {part}
                            </span>
                          ) : part.startsWith('@') ? (
                            <span key={idx} className="text-[#FBBF24] font-semibold">
                              {part}
                            </span>
                          ) : (
                            <React.Fragment key={idx}>{part}</React.Fragment>
                          )
                        )}
                        {newTitle.endsWith('\n') ? '\u200B' : ''}
                      </>
                    ) : (
                      <span className="text-[#71717A]">
                        اكتب وصفًا أو عنوانًا للفيديو... اكتب #هاشتاج وسيتلوّن تلقائيًا
                      </span>
                    )}
                  </div>

                  <textarea
                    rows={5}
                    maxLength={120}
                    value={newTitle}
                    onChange={e => setNewTitle(e.target.value.slice(0, 120))}
                    aria-label="وصف الفيديو والهاشتاجات"
                    className="absolute inset-0 w-full h-full bg-transparent text-[15px] leading-relaxed font-normal text-transparent caret-white selection:bg-[#25F4EE]/30 outline-none resize-none overflow-hidden"
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#8E8E93] font-mono-num">
                  <span>{newTitle.length}/120 حرف · بحد أقصى 5 هاشتاجات</span>
                  {reusedAudio && (
                    <button
                      type="button"
                      onClick={onClearReusedAudio}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#25F4EE]/15 text-[#25F4EE] cursor-pointer"
                      title="إلغاء استخدام هذا الصوت"
                    >
                      <MusicDisc2026Icon active className="w-3.5 h-3.5" />
                      <span className="truncate max-w-[120px]">{reusedAudio.title}</span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {(() => {
                  const liveTags = Array.from(new Set(newTitle.match(/#[\p{L}\p{N}_]+/gu) || []));
                  if (liveTags.length === 0) return null;
                  return (
                    <div className="flex items-center gap-1.5 flex-wrap pt-1">
                      {liveTags.slice(0, 5).map(ht => (
                        <span
                          key={ht}
                          className="px-2 py-0.5 rounded-full bg-[#25F4EE]/15 text-[#25F4EE] text-[11px] font-semibold"
                        >
                          {ht}
                        </span>
                      ))}
                      {liveTags.length > 5 && (
                        <span className="text-[11px] text-[#FE2C55] font-medium">سيتم اعتماد أول 5 هاشتاجات فقط</span>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div
                className={`rounded-xl overflow-hidden bg-black border border-white/[0.1] shrink-0 relative flex items-center justify-center transition-all ${
                  studioOrientation === 'landscape' ? 'w-36 h-24' : 'w-24 h-36'
                }`}
              >
                {uploadedPosterUrl ? (
                  <img
                    src={uploadedPosterUrl}
                    alt=""
                    className={`w-full h-full ${studioOrientation === 'landscape' ? 'object-contain' : 'object-cover'}`}
                  />
                ) : localPreviewUrl || uploadedVideoUrl ? (
                  <video
                    src={localPreviewUrl || uploadedVideoUrl || ''}
                    muted
                    playsInline
                    className={`w-full h-full ${studioOrientation === 'landscape' ? 'object-contain' : 'object-cover'}`}
                  />
                ) : (
                  <Film className="w-6 h-6 text-[#71717A]" />
                )}

                {(uploadingVideo || generatingThumb) && (
                  <div className="absolute inset-0 bg-black/65 flex items-center justify-center">
                    <span className="w-6 h-6 rounded-full border-2 border-white/25 border-t-[#FE2C55] animate-spin" />
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => posterFileRef.current?.click()}
                  className="absolute inset-x-0 bottom-0 py-1.5 bg-black/75 text-[10.5px] font-semibold text-white text-center cursor-pointer"
                >
                  تغيير الغلاف
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 py-1">
              <span className="text-xs font-semibold text-[#D4D4D8]">وضع عرض الفيديو</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStudioOrientation('portrait')}
                  className={`h-9 px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                    studioOrientation === 'portrait'
                      ? 'bg-[#FE2C55] text-white'
                      : 'bg-[#1E1F28] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <Smartphone className="w-4 h-4" />
                  <span>طولي 9:16</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStudioOrientation('landscape')}
                  className={`h-9 px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                    studioOrientation === 'landscape'
                      ? 'bg-[#25F4EE] text-black font-bold'
                      : 'bg-[#1E1F28] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <Monitor className="w-4 h-4" />
                  <span>عريض 16:9</span>
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5" style={{ scrollbarWidth: 'none' }}>
                {trendingHashtags.slice(0, 5).map(tag => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() =>
                      setNewTitle(prev =>
                        prev.toLowerCase().includes(tag.toLowerCase()) ? prev : `${prev.trim()} ${tag}`.trim().slice(0, 120)
                      )
                    }
                    className="h-7 px-2.5 rounded-full bg-white/[0.04] hover:bg-white/[0.1] text-[11px] font-medium text-[#9CA3AF] hover:text-[#25F4EE] inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                  >
                    <Hash className="w-3 h-3 text-[#25F4EE]/75" />
                    <span>{tag.replace(/^#/, '')}</span>
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-end">
                <button
                  type="button"
                  disabled={uploadingVideo}
                  onClick={() => fileRef.current?.click()}
                  className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[#D4D4D8] cursor-pointer transition-colors disabled:opacity-50"
                >
                  {uploadingVideo ? 'جارٍ رفع الفيديو...' : 'تغيير الفيديو'}
                </button>
              </div>
            </div>
          </div>

          <div
            style={{
              paddingBottom: 'calc(max(16px, env(safe-area-inset-bottom) + 12px) + var(--lm-kb-offset, 0px))',
            }}
            className="px-4 pt-3 border-t border-white/[0.08] flex items-center gap-3 shrink-0 transition-[padding-bottom] duration-150"
          >
            <button
              type="button"
              onClick={handleClose}
              className="h-12 px-5 rounded-xl bg-[#1E1F28] hover:bg-[#272936] text-sm font-semibold text-[#D4D4D8] cursor-pointer transition-colors"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={(!newTitle.trim() && !uploadedVideoUrl) || uploadingVideo || publishingVideo}
              className="flex-1 h-12 rounded-xl bg-[#FE2C55] hover:bg-[#EA284E] disabled:opacity-45 text-sm font-bold text-white cursor-pointer transition-colors"
            >
              {publishingVideo ? 'جارٍ النشر...' : uploadingVideo ? 'جارٍ تجهيز الفيديو...' : 'نشر'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
});
