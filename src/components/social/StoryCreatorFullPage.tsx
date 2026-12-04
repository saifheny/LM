import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, Loader2, Palette, RefreshCw, Type } from 'lucide-react';
import type { Lang, UserProfile } from '../../types';
import { apiPost, apiUploadFile } from '../../lib/api';
import { useBackLayer } from '../../context/LayoutContext';
import { BackOrbButton, CloseOrbButton } from '../shared/ModalChrome2026';
import { AudioWave2026Icon, CameraShutter2026Icon, GalleryMedia2026Icon, RotateScreen2026Icon } from '../shared/Icons2026Pro';
import {
  applyWideMinimumCameraZoom,
  confirmAndToggleScreenOrientation,
  restoreScreenOrientation,
} from '../../lib/cameraOrientation';

export const STORY_BG_PRESETS = [
  { id: 'sunset', label: 'شفق', grad: 'from-[#3B0D1E] via-[#7A1638] to-[#14080E]', c1: '#3B0D1E', c2: '#7A1638', c3: '#14080E', swatch: '#E11D48' },
  { id: 'obsidian', label: 'أوبسيديان', grad: 'from-[#1C1F2B] via-[#12131A] to-[#08090C]', c1: '#1C1F2B', c2: '#12131A', c3: '#08090C', swatch: '#27272A' },
  { id: 'cyan', label: 'محيط', grad: 'from-[#092C38] via-[#0E4A5A] to-[#07151C]', c1: '#092C38', c2: '#0E4A5A', c3: '#07151C', swatch: '#06B6D4' },
  { id: 'amber', label: 'ذهبي', grad: 'from-[#422306] via-[#6E3E0B] to-[#1A0D03]', c1: '#422306', c2: '#6E3E0B', c3: '#1A0D03', swatch: '#F59E0B' },
  { id: 'emerald', label: 'زمردي', grad: 'from-[#073327] via-[#0B523F] to-[#051813]', c1: '#073327', c2: '#0B523F', c3: '#051813', swatch: '#10B981' },
  { id: 'violet', label: 'بنفسجي', grad: 'from-[#2E1065] via-[#5B21B6] to-[#0F0720]', c1: '#2E1065', c2: '#5B21B6', c3: '#0F0720', swatch: '#8B5CF6' },
] as const;

const MAX_STORY_VIDEO_SEC = 60;

const TEXT_FONTS = [
  { id: 'sans', label: 'عادي', className: 'font-bold tracking-normal' },
  { id: 'serif', label: 'كلاسيكي', className: 'font-serif font-semibold' },
  { id: 'mono', label: 'عريض', className: 'font-extrabold tracking-tight' },
] as const;

interface StoryCreatorFullPageProps {
  open: boolean;
  user: UserProfile;
  lang: Lang;
  onClose: () => void;
  onPublished: () => Promise<void>;
  onUploadError: (err: unknown) => void;
}

function fmtDuration(sec: number): string {
  const clean = Math.max(0, Math.floor(sec));
  const m = Math.floor(clean / 60);
  const s = clean % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c)) return c;
    } catch {
      // ignore
    }
  }
  return '';
}

/**
 * Authentic WhatsApp-Style Story Studio:
 * 1) Opens live camera immediately (tap to photo, hold or toggle to record up to 60s video)
 * 2) Direct gallery picker for photos or videos with sleek <= 60s video timeline trimmer
 * 3) One-tap full-screen WhatsApp Text Status composer (background cycler + typography toggle)
 */
export function StoryCreatorFullPage({
  open,
  user,
  lang,
  onClose,
  onPublished,
  onUploadError,
}: StoryCreatorFullPageProps) {
  const [stage, setStage] = useState<'camera' | 'preview' | 'text'>('camera');
  const [captureMode, setCaptureMode] = useState<'photo' | 'video'>('photo');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');

  // Camera state
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordElapsedSec, setRecordElapsedSec] = useState(0);

  // Picked / captured media preview state
  const [previewKind, setPreviewKind] = useState<'photo' | 'video'>('photo');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreviewUrl, setMediaPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState('');

  // Video <= 60s timeline trimmer state
  const [videoDuration, setVideoDuration] = useState(0);
  const [startSec, setStartSec] = useState(0);
  const [clipLen, setClipLen] = useState(MAX_STORY_VIDEO_SEC);
  const [videoMuted, setVideoMuted] = useState(false);

  // WhatsApp Text Status state
  const [bgPresetIdx, setBgPresetIdx] = useState(0);
  const [fontIdx, setFontIdx] = useState(0);
  const [textStatus, setTextStatus] = useState('');

  const [publishing, setPublishing] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const camVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdStartedRecordingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleCloseStory = useCallback(() => {
    restoreScreenOrientation();
    onClose();
  }, [onClose]);

  useBackLayer(open, 'whatsapp_story_studio', handleCloseStory);

  const stopCameraTracks = useCallback(() => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (camVideoRef.current) {
      camVideoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setRecording(false);
    setRecordElapsedSec(0);
  }, []);

  const clearPreviewMedia = useCallback(() => {
    setMediaPreviewUrl(prev => {
      if (prev && prev.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(prev);
        } catch {
          // ignore
        }
      }
      return null;
    });
    setMediaFile(null);
    setCaption('');
    setVideoDuration(0);
    setStartSec(0);
    setClipLen(MAX_STORY_VIDEO_SEC);
    setVideoMuted(false);
    setStatusError(null);
  }, []);

  useEffect(() => {
    if (!open) {
      stopCameraTracks();
      clearPreviewMedia();
      setStage('camera');
      setCaptureMode('photo');
      setTextStatus('');
      setPublishing(false);
      setStatusError(null);
      setCameraError(null);
      return;
    }

    if (stage !== 'camera') {
      stopCameraTracks();
      return;
    }

    let cancelled = false;
    setCameraError(null);
    setCameraReady(false);

    async function bootCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(lang === 'en' ? 'Camera unavailable — pick a photo or video below.' : 'الكاميرا غير متاحة — يمكنك اختيار فيديو أو صورة من جهازك.');
        return;
      }

      let stream: MediaStream | null = null;
      try {
        const wantLandscape = orientation === 'landscape';
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode,
            width: { ideal: wantLandscape ? 1920 : 1280 },
            height: { ideal: wantLandscape ? 1080 : 960 },
          },
          audio: true,
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode },
            audio: false,
          });
        } catch {
          if (!cancelled) {
            setCameraError(
              lang === 'en'
                ? 'Allow camera access or pick a photo/video from gallery.'
                : 'اسمح بالوصول للكاميرا أو اختر صورة أو فيديو مباشرة من جهازك.'
            );
          }
          return;
        }
      }

      if (cancelled) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }

      streamRef.current = stream;
      void applyWideMinimumCameraZoom(stream);
      if (camVideoRef.current) {
        camVideoRef.current.srcObject = stream;
        void camVideoRef.current.play().catch(() => {});
      }
      setCameraReady(true);
    }

    void bootCamera();
    return () => {
      cancelled = true;
      stopCameraTracks();
    };
  }, [open, stage, facingMode, orientation, lang, stopCameraTracks, clearPreviewMedia]);

  const loadSelectedFileIntoPreview = useCallback((file: File) => {
    setStatusError(null);
    const url = URL.createObjectURL(file);
    setMediaPreviewUrl(prev => {
      if (prev && prev.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(prev);
        } catch {
          // ignore
        }
      }
      return url;
    });
    setMediaFile(file);
    setCaption('');
    if (file.type.startsWith('video/')) {
      setPreviewKind('video');
      setStartSec(0);
      setClipLen(MAX_STORY_VIDEO_SEC);
      setVideoDuration(0);
      setVideoMuted(false);
    } else {
      setPreviewKind('photo');
    }
    setStage('preview');
  }, []);

  const snapPhotoFromCamera = useCallback(() => {
    const video = camVideoRef.current;
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (facingMode === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      blob => {
        if (!blob) return;
        const file = new File([blob], `story_${Date.now()}.jpg`, { type: 'image/jpeg' });
        loadSelectedFileIntoPreview(file);
      },
      'image/jpeg',
      0.92
    );
  }, [facingMode, loadSelectedFileIntoPreview]);

  const stopVideoRecording = useCallback(() => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
    setRecording(false);
  }, []);

  const startVideoRecording = useCallback(() => {
    const stream = streamRef.current;
    if (!stream || recording || typeof MediaRecorder === 'undefined') return;

    try {
      const mimeType = pickRecorderMimeType();
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recordedChunksRef.current = [];

      rec.ondataavailable = ev => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      rec.onstop = () => {
        const finalType = rec.mimeType || mimeType || 'video/webm';
        const ext = finalType.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(recordedChunksRef.current, { type: finalType });
        recordedChunksRef.current = [];
        recorderRef.current = null;
        if (blob.size > 512) {
          const file = new File([blob], `story_cam_${Date.now()}.${ext}`, { type: finalType });
          loadSelectedFileIntoPreview(file);
        }
      };

      recorderRef.current = rec;
      rec.start(250);
      setRecording(true);
      const startedAt = Date.now();
      setRecordElapsedSec(0);

      recordTimerRef.current = window.setInterval(() => {
        const elapsed = (Date.now() - startedAt) / 1000;
        setRecordElapsedSec(elapsed);
        if (elapsed >= MAX_STORY_VIDEO_SEC) {
          stopVideoRecording();
        }
      }, 100);
    } catch {
      setStatusError(lang === 'en' ? 'Could not start video recording.' : 'تعذر بدء تسجيل الفيديو.');
    }
  }, [recording, loadSelectedFileIntoPreview, stopVideoRecording, lang]);

  function handleShutterPointerDown() {
    if (!cameraReady) return;
    if (captureMode === 'video') return;
    holdStartedRecordingRef.current = false;
    holdTimerRef.current = window.setTimeout(() => {
      holdStartedRecordingRef.current = true;
      startVideoRecording();
    }, 240);
  }

  function handleShutterPointerUp() {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (captureMode === 'video') {
      if (recording) stopVideoRecording();
      else startVideoRecording();
      return;
    }
    if (holdStartedRecordingRef.current || recording) {
      stopVideoRecording();
      holdStartedRecordingRef.current = false;
    } else {
      snapPhotoFromCamera();
    }
  }

  function handleGalleryPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
      setStatusError(lang === 'en' ? 'Choose a photo or video file.' : 'اختر ملف صورة أو فيديو صالح.');
      return;
    }
    loadSelectedFileIntoPreview(file);
  }

  async function publishMediaStory(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!mediaFile || publishing) return;

    setPublishing(true);
    setStatusError(null);
    try {
      let finalMediaUrl = '';
      if (previewKind === 'photo') {
        const up = await apiUploadFile(mediaFile, 'story');
        finalMediaUrl = up.url;
      } else {
        const effectiveDur = Math.min(MAX_STORY_VIDEO_SEC, Math.max(1, videoDuration > 0 ? Math.min(clipLen, videoDuration - startSec) : clipLen));
        const needsServerTrim =
          videoMuted ||
          videoDuration > MAX_STORY_VIDEO_SEC + 0.35 ||
          startSec > 0.25 ||
          (videoDuration > 0 && effectiveDur < videoDuration - 0.35) ||
          mediaFile.size > 34 * 1024 * 1024;

        if (!needsServerTrim) {
          // Fast direct normal video publish when <= 60s and un-trimmed
          const up = await apiUploadFile(mediaFile, 'story');
          finalMediaUrl = up.url;
        } else {
          const rawUp = await apiUploadFile(mediaFile, 'story_raw');
          const trimmed = await apiPost<{ ok: boolean; mediaUrl: string }>('/api/stories/trim-video', {
            userId: user.id,
            videoUrl: rawUp.url,
            startSec,
            durationSec: effectiveDur,
            muteAudio: videoMuted,
          });
          finalMediaUrl = trimmed.mediaUrl;
        }
      }

      await apiPost('/api/stories', {
        userId: user.id,
        mediaUrl: finalMediaUrl,
        caption: caption.trim(),
      });

      await onPublished();
      onClose();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : lang === 'en' ? 'Failed to publish story.' : 'تعذر نشر القصة.');
      onUploadError(err);
    } finally {
      setPublishing(false);
    }
  }

  async function publishTextStory() {
    const clean = textStatus.trim();
    if (!clean || publishing) return;
    setPublishing(true);
    setStatusError(null);
    try {
      const preset = STORY_BG_PRESETS[bgPresetIdx] || STORY_BG_PRESETS[0];
      await apiPost('/api/stories', {
        userId: user.id,
        mediaUrl: `text:${preset.id}`,
        caption: clean,
      });
      await onPublished();
      onClose();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : lang === 'en' ? 'Failed to publish status.' : 'تعذر نشر الحالة.');
      onUploadError(err);
    } finally {
      setPublishing(false);
    }
  }

  if (!open || typeof document === 'undefined') return null;

  const activePreset = STORY_BG_PRESETS[bgPresetIdx] || STORY_BG_PRESETS[0];
  const activeFont = TEXT_FONTS[fontIdx] || TEXT_FONTS[0];
  const maxTrimStart = Math.max(0, videoDuration - clipLen);
  const progressRatio = Math.min(1, recordElapsedSec / MAX_STORY_VIDEO_SEC);
  const circleRadius = 35;
  const circleCircumference = 2 * Math.PI * circleRadius;

  return createPortal(
    <div
      style={{ height: 'var(--lm-vv-h, 100dvh)' }}
      className="fixed inset-0 z-[75] bg-black text-white flex flex-col select-none overflow-hidden"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
        onChange={handleGalleryPick}
        className="hidden"
      />

      {/* STAGE 1: LIVE WHATSAPP CAMERA */}
      {stage === 'camera' && (
        <div className="relative flex-1 bg-black overflow-hidden">
          <video
            ref={camVideoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-contain bg-black ${facingMode === 'user' ? '-scale-x-100' : ''}`}
          />

          {/* Top Bar */}
          <div
            style={{ paddingTop: 'max(16px, env(safe-area-inset-top))' }}
            className="absolute inset-x-0 top-0 z-20 px-4 flex items-center justify-between gap-3 bg-gradient-to-b from-black/65 to-transparent pb-6"
          >
            <CloseOrbButton size="md" onClick={handleCloseStory} title={lang === 'en' ? 'Close' : 'إغلاق'} />

            {recording ? (
              <div className="px-3.5 py-1 rounded-full bg-[#FE2C55] text-white text-xs font-mono-num font-bold flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                <span>{fmtDuration(recordElapsedSec)} / 1:00</span>
              </div>
            ) : (
              <span className="text-xs font-semibold text-white/80">
                {lang === 'en' ? 'Max 1 min video' : 'الحد الأقصى دقيقة واحدة'}
              </span>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={recording}
                onClick={() => {
                  void (async () => {
                    const next = orientation === 'portrait' ? 'landscape' : 'portrait';
                    const ok = await confirmAndToggleScreenOrientation(next, lang);
                    if (ok) setOrientation(next);
                  })();
                }}
                title={
                  orientation === 'landscape'
                    ? lang === 'en'
                      ? 'Portrait Mode'
                      : 'الوضع الطولي'
                    : lang === 'en'
                      ? 'Rotate Landscape'
                      : 'تدوير بالعرض'
                }
                className={`lm-blend-nav-btn h-9 px-2.5 flex items-center gap-1 text-[11px] font-bold cursor-pointer disabled:opacity-45 ${
                  orientation === 'landscape' ? 'text-[#25F4EE]' : 'text-white'
                }`}
              >
                <RotateScreen2026Icon landscape={orientation === 'landscape'} className="w-4 h-4" />
                <span className="hidden sm:inline">
                  {orientation === 'landscape'
                    ? lang === 'en'
                      ? 'Portrait'
                      : 'طولي'
                    : lang === 'en'
                      ? 'Rotate'
                      : 'عرضي'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setFacingMode(f => (f === 'user' ? 'environment' : 'user'))}
                title={lang === 'en' ? 'Flip Camera' : 'تبديل الكاميرا'}
                className="lm-blend-nav-btn w-9 h-9 flex items-center justify-center cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Non-blocking Fallback if Camera Permission Denied / Desktop No Webcam */}
          {cameraError && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-5 px-6 text-center bg-[#0C0D12]">
              <GalleryMedia2026Icon active className="w-16 h-16" />
              <p className="text-sm text-[#D4D4D8] max-w-[300px] leading-relaxed">{cameraError}</p>
              <div className="flex items-center gap-3 flex-wrap justify-center">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="lm-blend-btn lm-blend-rose h-10 px-6 text-xs font-bold flex items-center gap-2 cursor-pointer"
                >
                  <GalleryMedia2026Icon active className="w-4 h-4" />
                  <span>{lang === 'en' ? 'Choose Photo or Video' : 'اختيار فيديو أو صورة'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStage('text')}
                  className="lm-blend-btn lm-blend-dark h-10 px-5 text-xs font-bold flex items-center gap-2 cursor-pointer"
                >
                  <Type className="w-4 h-4" />
                  <span>{lang === 'en' ? 'Text Status' : 'حالة نصية'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Bottom WhatsApp Controls: Gallery | Shutter (60s Ring) | Text Status */}
          <div
            style={{ paddingBottom: 'max(22px, env(safe-area-inset-bottom))' }}
            className="absolute inset-x-0 bottom-0 z-20 pt-10 px-6 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex flex-col items-center gap-4"
          >
            <div className="w-full max-w-[340px] flex items-center justify-between gap-4">
              {/* Direct Gallery Button */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title={lang === 'en' ? 'Gallery' : 'المعرض (فيديو / صورة)'}
                className="w-12 h-12 rounded-2xl bg-black/55 border border-white/25 flex items-center justify-center cursor-pointer"
              >
                <GalleryMedia2026Icon active className="w-6 h-6" />
              </button>

              {/* WhatsApp Shutter Button with 60s Live Circular Progress */}
              <button
                type="button"
                disabled={!cameraReady}
                onPointerDown={handleShutterPointerDown}
                onPointerUp={handleShutterPointerUp}
                onPointerCancel={() => {
                  if (holdTimerRef.current) {
                    window.clearTimeout(holdTimerRef.current);
                    holdTimerRef.current = null;
                  }
                  if (recording) stopVideoRecording();
                }}
                aria-label={captureMode === 'video' ? 'تسجيل فيديو' : 'التقاط'}
                className="relative w-20 h-20 flex items-center justify-center cursor-pointer disabled:opacity-40"
              >
                <svg viewBox="0 0 80 80" className="w-full h-full -rotate-90">
                  <circle cx="40" cy="40" r={circleRadius} stroke="rgba(255,255,255,0.45)" strokeWidth="4" fill="none" />
                  {recording && (
                    <circle
                      cx="40"
                      cy="40"
                      r={circleRadius}
                      stroke="#FE2C55"
                      strokeWidth="4.5"
                      strokeLinecap="round"
                      fill="none"
                      strokeDasharray={circleCircumference}
                      strokeDashoffset={circleCircumference * (1 - progressRatio)}
                    />
                  )}
                </svg>
                <span
                  className={`absolute transition-all ${
                    recording
                      ? 'w-7 h-7 rounded-lg bg-[#FE2C55]'
                      : captureMode === 'video'
                        ? 'w-14 h-14 rounded-full bg-[#FE2C55]'
                        : 'w-14 h-14 rounded-full bg-white'
                  }`}
                />
              </button>

              {/* Switch directly to WhatsApp Text Status */}
              <button
                type="button"
                onClick={() => setStage('text')}
                title={lang === 'en' ? 'Write Status' : 'حالة نصية'}
                className="w-12 h-12 rounded-2xl bg-black/55 border border-white/25 flex items-center justify-center text-white cursor-pointer"
              >
                <Type className="w-5 h-5" strokeWidth={2.2} />
              </button>
            </div>

            {/* Bottom WhatsApp Mode Switcher */}
            <div className="flex items-center justify-center gap-6 text-xs font-bold">
              <button
                type="button"
                onClick={() => setStage('text')}
                className="text-white/65 hover:text-white cursor-pointer"
              >
                {lang === 'en' ? 'Text' : 'نص'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!recording) setCaptureMode('photo');
                }}
                className={`cursor-pointer ${captureMode === 'photo' ? 'text-white underline underline-offset-4' : 'text-white/60'}`}
              >
                {lang === 'en' ? 'Photo' : 'صورة'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!recording) setCaptureMode('video');
                }}
                className={`cursor-pointer ${captureMode === 'video' ? 'text-[#FE2C55] underline underline-offset-4' : 'text-white/60'}`}
              >
                {lang === 'en' ? 'Video (1m)' : 'فيديو (دقيقة)'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STAGE 2: PHOTO / VIDEO PREVIEW & <= 60s TRIMMER */}
      {stage === 'preview' && mediaPreviewUrl && (
        <div className="relative flex-1 bg-black flex flex-col overflow-hidden">
          {previewKind === 'video' ? (
            <video
              ref={previewVideoRef}
              src={mediaPreviewUrl}
              autoPlay
              loop
              playsInline
              muted={videoMuted}
              onLoadedMetadata={e => {
                const dur = e.currentTarget.duration || 0;
                setVideoDuration(dur);
                setStartSec(0);
                setClipLen(dur > 0 ? Math.min(MAX_STORY_VIDEO_SEC, dur) : MAX_STORY_VIDEO_SEC);
                e.currentTarget.currentTime = 0;
                void e.currentTarget.play().catch(() => {});
              }}
              onTimeUpdate={e => {
                const vid = e.currentTarget;
                const end = startSec + clipLen;
                if (vid.currentTime < startSec || vid.currentTime >= end) {
                  vid.currentTime = startSec;
                }
              }}
              className="w-full h-full object-contain bg-black"
            />
          ) : (
            <img src={mediaPreviewUrl} alt="" className="w-full h-full object-contain bg-black" />
          )}

          {/* Top Bar & WhatsApp Video Timeline (Max 60s / 1 minute) */}
          <div
            style={{ paddingTop: 'max(16px, env(safe-area-inset-top))' }}
            className="absolute inset-x-0 top-0 z-20 px-4 pb-6 bg-gradient-to-b from-black/80 via-black/45 to-transparent space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <BackOrbButton
                lang={lang}
                size="md"
                onClick={() => {
                  clearPreviewMedia();
                  setStage('camera');
                }}
              />

              {previewKind === 'video' && (
                <div className="flex items-center gap-2">
                  <span className="px-3 py-1 rounded-full bg-black/65 text-[11px] font-mono-num text-[#25F4EE]">
                    {fmtDuration(startSec)} - {fmtDuration(Math.min(videoDuration || clipLen, startSec + clipLen))} · {Math.round(Math.min(MAX_STORY_VIDEO_SEC, clipLen))}ث
                  </span>
                  <button
                    type="button"
                    onClick={() => setVideoMuted(m => !m)}
                    title={videoMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
                    className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${
                      videoMuted ? 'bg-black/70 text-white' : 'bg-[#25F4EE] text-black'
                    }`}
                  >
                    <AudioWave2026Icon muted={videoMuted} className="w-4.5 h-4.5" />
                  </button>
                </div>
              )}
            </div>

            {previewKind === 'video' && videoDuration > 1.5 && (
              <div className="px-2 space-y-1.5">
                {videoDuration > MAX_STORY_VIDEO_SEC + 0.35 && (
                  <div className="flex items-center justify-between text-[11px] text-[#FDE68A]">
                    <span>{lang === 'en' ? 'Select up to 1 minute segment' : 'حدد حتى دقيقة واحدة (60 ثانية) للنشر'}</span>
                    <input
                      type="range"
                      min={0}
                      max={maxTrimStart}
                      step={0.5}
                      value={Math.min(startSec, maxTrimStart)}
                      onChange={e => {
                        const next = Number(e.target.value);
                        setStartSec(next);
                        if (previewVideoRef.current) previewVideoRef.current.currentTime = next;
                      }}
                      className="w-40 accent-[#FE2C55]"
                    />
                  </div>
                )}

                <div className="flex items-center gap-3 text-[11px] text-[#D4D4D8]">
                  <span className="shrink-0">{lang === 'en' ? 'Duration:' : 'المدة:'}</span>
                  <input
                    type="range"
                    min={1}
                    max={Math.min(MAX_STORY_VIDEO_SEC, Math.max(1, videoDuration - startSec))}
                    step={0.5}
                    value={Math.min(clipLen, Math.max(1, videoDuration - startSec))}
                    onChange={e => setClipLen(Number(e.target.value))}
                    className="flex-1 accent-[#25F4EE]"
                  />
                  <span className="font-mono-num w-10 text-end">{Math.round(clipLen)}s</span>
                </div>
              </div>
            )}
          </div>

          {statusError && (
            <div className="absolute top-28 inset-x-4 z-30 px-4 py-2 rounded-2xl bg-[#FE2C55]/90 text-xs text-white text-center">
              {statusError}
            </div>
          )}

          {/* Bottom WhatsApp Caption + Circular Publish Button */}
          <form
            onSubmit={publishMediaStory}
            style={{ paddingBottom: 'max(18px, env(safe-area-inset-bottom))' }}
            className="absolute inset-x-0 bottom-0 z-20 px-4 pt-10 bg-gradient-to-t from-black/88 via-black/45 to-transparent flex items-center gap-2.5"
          >
            <input
              value={caption}
              onChange={e => setCaption(e.target.value)}
              maxLength={220}
              placeholder={lang === 'en' ? 'Add a caption...' : 'أضف شرحاً...'}
              className="flex-1 h-11 rounded-full bg-black/60 backdrop-blur-md border border-white/20 px-4 text-sm text-white placeholder:text-white/60 outline-none text-start"
            />
            <button
              type="submit"
              disabled={publishing}
              aria-label={lang === 'en' ? 'Publish Story' : 'نشر القصة'}
              className="lm-blend-btn lm-blend-rose w-11 h-11 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
            >
              {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUp className="w-5 h-5" strokeWidth={2.4} />}
            </button>
          </form>
        </div>
      )}

      {/* STAGE 3: WHATSAPP TEXT STATUS */}
      {stage === 'text' && (
        <div className={`relative flex-1 bg-gradient-to-br ${activePreset.grad} flex flex-col justify-between`}>
          <div
            style={{ paddingTop: 'max(16px, env(safe-area-inset-top))' }}
            className="px-4 flex items-center justify-between gap-2 z-20"
          >
            <CloseOrbButton size="md" onClick={onClose} title={lang === 'en' ? 'Close' : 'إغلاق'} />

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setStage('camera')}
                title={lang === 'en' ? 'Camera' : 'الكاميرا'}
                className="lm-blend-nav-btn w-9 h-9 flex items-center justify-center cursor-pointer"
              >
                <CameraShutter2026Icon className="w-4.5 h-4.5" />
              </button>
              <button
                type="button"
                onClick={() => setFontIdx(i => (i + 1) % TEXT_FONTS.length)}
                title={activeFont.label}
                className="lm-blend-nav-btn w-9 h-9 flex items-center justify-center text-sm font-bold cursor-pointer"
              >
                T
              </button>
              <button
                type="button"
                onClick={() => setBgPresetIdx(i => (i + 1) % STORY_BG_PRESETS.length)}
                title={activePreset.label}
                className="lm-blend-nav-btn w-9 h-9 flex items-center justify-center cursor-pointer"
              >
                <Palette className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 flex items-center justify-center px-6">
            <textarea
              value={textStatus}
              onChange={e => setTextStatus(e.target.value)}
              maxLength={400}
              autoFocus
              rows={4}
              placeholder={lang === 'en' ? 'Type a status...' : 'اكتب حالة...'}
              className={`w-full max-w-[440px] bg-transparent text-white placeholder:text-white/55 text-2xl sm:text-3xl leading-relaxed text-center outline-none resize-none ${activeFont.className}`}
            />
          </div>

          {statusError && (
            <div className="mx-6 mb-2 px-4 py-2 rounded-2xl bg-black/55 text-xs text-[#FDA4AF] text-center">
              {statusError}
            </div>
          )}

          <div
            style={{ paddingBottom: 'max(22px, env(safe-area-inset-bottom))' }}
            className="px-6 flex items-center justify-end"
          >
            <button
              type="button"
              disabled={!textStatus.trim() || publishing}
              onClick={() => void publishTextStory()}
              aria-label={lang === 'en' ? 'Send Status' : 'نشر الحالة'}
              className="lm-blend-btn lm-blend-rose w-12 h-12 flex items-center justify-center cursor-pointer disabled:opacity-40"
            >
              {publishing ? <Loader2 className="w-5 h-5 animate-spin" /> : <ArrowUp className="w-5 h-5" strokeWidth={2.4} />}
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
