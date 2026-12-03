import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignCenter,
  Camera,
  Check,
  Image as ImageIcon,
  Palette,
  PenTool,
  RotateCcw,
  Sliders,
  Smile,
  Trash2,
  Type,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Lang, UserProfile } from '../../types';
import { apiPost, apiUploadFile } from '../../lib/api';
import { CloseOrbButton, PublishActionButton } from '../shared/ModalChrome2026';
import { isVideoMediaUrl } from './socialHelpers';

export const STORY_BG_PRESETS = [
  { id: 'sunset', label: 'شفق', grad: 'from-[#3B0D1E] via-[#7A1638] to-[#14080E]', c1: '#3B0D1E', c2: '#7A1638', c3: '#14080E', swatch: '#E11D48' },
  { id: 'obsidian', label: 'أوبسيديان', grad: 'from-[#1C1F2B] via-[#12131A] to-[#08090C]', c1: '#1C1F2B', c2: '#12131A', c3: '#08090C', swatch: '#27272A' },
  { id: 'cyan', label: 'محيط', grad: 'from-[#092C38] via-[#0E4A5A] to-[#07151C]', c1: '#092C38', c2: '#0E4A5A', c3: '#07151C', swatch: '#06B6D4' },
  { id: 'amber', label: 'ذهبي', grad: 'from-[#422306] via-[#6E3E0B] to-[#1A0D03]', c1: '#422306', c2: '#6E3E0B', c3: '#1A0D03', swatch: '#F59E0B' },
  { id: 'emerald', label: 'زمردي', grad: 'from-[#073327] via-[#0B523F] to-[#051813]', c1: '#073327', c2: '#0B523F', c3: '#051813', swatch: '#10B981' },
  { id: 'violet', label: 'سماوي بنفسجي', grad: 'from-[#2E1065] via-[#5B21B6] to-[#0F0720]', c1: '#2E1065', c2: '#5B21B6', c3: '#0F0720', swatch: '#8B5CF6' },
] as const;

type StoryFilterId = 'none' | 'warm' | 'cinema' | 'neon' | 'sunset' | 'mono';
type StoryTextStyle = 'clean' | 'pill_dark' | 'pill_white' | 'glow';

const PHOTO_FILTERS: Array<{ id: StoryFilterId; label: string; css: string }> = [
  { id: 'none', label: 'أصلي', css: 'none' },
  { id: 'warm', label: 'دافئ', css: 'sepia(0.24) saturate(1.25) brightness(1.04)' },
  { id: 'cinema', label: 'سينمائي', css: 'contrast(1.16) saturate(1.12)' },
  { id: 'neon', label: 'نيون', css: 'hue-rotate(14deg) saturate(1.35) contrast(1.08)' },
  { id: 'sunset', label: 'شفق', css: 'sepia(0.35) hue-rotate(-14deg) saturate(1.3)' },
  { id: 'mono', label: 'أحادي', css: 'grayscale(1) contrast(1.15)' },
];

const BRUSH_COLORS = ['#FFFFFF', '#FE2C55', '#25F4EE', '#FACC15', '#34D399', '#A78BFA', '#111115'];
const QUICK_STAMPS = ['🔥', '❤️', '✨', '😂', '🎵', '🌙', '📍 القاهرة', '🎉 لحظة'];

interface BrushStroke {
  color: string;
  size: number;
  points: Array<{ x: number; y: number }>;
}

interface PlacedStamp {
  id: string;
  text: string;
  xPct: number;
  yPct: number;
}

interface StoryCreatorFullPageProps {
  open: boolean;
  user: UserProfile;
  lang: Lang;
  onClose: () => void;
  onPublished: () => Promise<void>;
  onUploadError: (err: unknown) => void;
}

export function StoryCreatorFullPage({
  open,
  user,
  lang,
  onClose,
  onPublished,
  onUploadError,
}: StoryCreatorFullPageProps) {
  const [mode, setMode] = useState<'media' | 'text'>('media');
  const [bgPresetId, setBgPresetId] = useState<string>('sunset');
  const [mediaFileUrl, setMediaFileUrl] = useState<string | null>(null);
  const [mediaIsVideo, setMediaIsVideo] = useState(false);
  const [muteVideo, setMuteVideo] = useState(false);
  const [uploadedVideoUrl, setUploadedVideoUrl] = useState<string | null>(null);

  const [filterId, setFilterId] = useState<StoryFilterId>('none');
  const [overlayText, setOverlayText] = useState('');
  const [textY, setTextY] = useState(50);
  const [textStyle, setTextStyle] = useState<StoryTextStyle>('clean');
  const [textSize, setTextSize] = useState(26);
  const [caption, setCaption] = useState('');

  // Drawing brush state (normalized 0..1 coordinates on stage canvas)
  const [activeTool, setActiveTool] = useState<'none' | 'text' | 'draw' | 'filter' | 'stamp'>('none');
  const [brushColor, setBrushColor] = useState('#FFFFFF');
  const [brushSize, setBrushSize] = useState(6);
  const [strokes, setStrokes] = useState<BrushStroke[]>([]);
  const [stamps, setStamps] = useState<PlacedStamp[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const camVideoRef = useRef<HTMLVideoElement | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const activeStrokeRef = useRef<BrushStroke | null>(null);
  const draggingTextRef = useRef(false);
  const draggingStampIdRef = useRef<string | null>(null);

  const stopCamera = useCallback(() => {
    camStreamRef.current?.getTracks().forEach(t => t.stop());
    camStreamRef.current = null;
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }
    setMode('media');
    setBgPresetId('sunset');
    setMediaFileUrl(null);
    setMediaIsVideo(false);
    setMuteVideo(false);
    setUploadedVideoUrl(null);
    setFilterId('none');
    setOverlayText('');
    setTextY(50);
    setTextStyle('clean');
    setTextSize(26);
    setCaption('');
    setActiveTool('none');
    setStrokes([]);
    setStamps([]);
    setErrMsg('');
  }, [open, stopCamera]);

  useEffect(() => {
    return () => {
      camStreamRef.current?.getTracks().forEach(t => t.stop());
    };
  }, []);

  // Re-render live doodle strokes onto stage canvas
  const redrawDoodles = useCallback((strokeList: BrushStroke[], inProgress?: BrushStroke | null) => {
    const c = drawCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    const list = inProgress ? [...strokeList, inProgress] : strokeList;
    for (const st of list) {
      if (st.points.length === 0) continue;
      ctx.strokeStyle = st.color;
      ctx.lineWidth = st.size * (c.width / 360);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      st.points.forEach((pt, idx) => {
        const px = pt.x * c.width;
        const py = pt.y * c.height;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }
  }, []);

  useEffect(() => {
    redrawDoodles(strokes);
  }, [strokes, redrawDoodles, open]);

  async function startCamera() {
    setErrMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 720, height: 1280 } });
      camStreamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (camVideoRef.current) {
          camVideoRef.current.srcObject = stream;
          void camVideoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setErrMsg('تعذر فتح الكاميرا — يمكنك اختيار صورة أو فيديو من جهازك.');
    }
  }

  function snapCameraPhoto() {
    const vid = camVideoRef.current;
    if (!vid || !vid.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = vid.videoWidth;
    c.height = vid.videoHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0);
    setMediaFileUrl(c.toDataURL('image/png'));
    setMediaIsVideo(false);
    setUploadedVideoUrl(null);
    setMode('media');
    stopCamera();
  }

  async function handlePickedStoryFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setErrMsg('');

    if (f.type.startsWith('video/')) {
      setUploading(true);
      try {
        const up = await apiUploadFile(f, 'story');
        setMediaFileUrl(up.url);
        setUploadedVideoUrl(up.url);
        setMediaIsVideo(true);
        setMode('media');
      } catch (err) {
        onUploadError(err);
      } finally {
        setUploading(false);
      }
      return;
    }

    if (f.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setMediaFileUrl(reader.result);
          setUploadedVideoUrl(null);
          setMediaIsVideo(false);
          setMode('media');
          setFilterId('none');
        }
      };
      reader.readAsDataURL(f);
      return;
    }
    setErrMsg('الرجاء اختيار صورة أو فيديو صالح.');
  }

  function addStamp(stampText: string) {
    setStamps(prev => [
      ...prev.slice(-7),
      {
        id: `smp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        text: stampText,
        xPct: 30 + Math.random() * 40,
        yPct: 24 + Math.random() * 42,
      },
    ]);
  }

  function handleCanvasPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (activeTool !== 'draw') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / Math.max(1, rect.width);
    const y = (e.clientY - rect.top) / Math.max(1, rect.height);
    const st: BrushStroke = { color: brushColor, size: brushSize, points: [{ x, y }] };
    activeStrokeRef.current = st;
    redrawDoodles(strokes, st);
  }

  function handleCanvasPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!activeStrokeRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / Math.max(1, rect.width);
    const y = (e.clientY - rect.top) / Math.max(1, rect.height);
    activeStrokeRef.current.points.push({ x, y });
    redrawDoodles(strokes, activeStrokeRef.current);
  }

  function handleCanvasPointerUp() {
    if (!activeStrokeRef.current) return;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    setStrokes(prev => [...prev, finished]);
  }

  async function renderCompositedImageFile(): Promise<File> {
    const W = 720;
    const H = 1280;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not available');

    const preset = STORY_BG_PRESETS.find(p => p.id === bgPresetId) || STORY_BG_PRESETS[0];
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, preset.c1);
    grad.addColorStop(0.55, preset.c2);
    grad.addColorStop(1, preset.c3);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    if (mode === 'media' && mediaFileUrl && !mediaIsVideo) {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('Image load error'));
        im.src = mediaFileUrl;
      });
      ctx.save();
      const filterCss = PHOTO_FILTERS.find(f => f.id === filterId)?.css || 'none';
      if (filterCss !== 'none') ctx.filter = filterCss;
      const scale = Math.max(W / img.width, H / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
      ctx.restore();
    }

    // Strokes
    for (const st of strokes) {
      if (st.points.length === 0) continue;
      ctx.strokeStyle = st.color;
      ctx.lineWidth = st.size * (W / 360);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      st.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x * W, pt.y * H);
        else ctx.lineTo(pt.x * W, pt.y * H);
      });
      ctx.stroke();
    }

    // Overlay Text (when image mode OR text-mode with decorations)
    if (overlayText.trim()) {
      const cy = (textY / 100) * H;
      const fs = Math.round(textSize * 2);
      ctx.font = `700 ${fs}px "Cairo", "Inter", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lines = overlayText.trim().split('\n').slice(0, 6);
      const lineH = fs * 1.38;
      const startY = cy - ((lines.length - 1) * lineH) / 2;

      lines.forEach((ln, idx) => {
        const ly = startY + idx * lineH;
        const tw = Math.min(W - 80, ctx.measureText(ln).width + 44);
        if (textStyle === 'pill_dark') {
          ctx.fillStyle = 'rgba(0,0,0,0.72)';
          ctx.beginPath();
          ctx.roundRect((W - tw) / 2, ly - lineH * 0.44, tw, lineH * 0.88, 18);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
        } else if (textStyle === 'pill_white') {
          ctx.fillStyle = 'rgba(255,255,255,0.94)';
          ctx.beginPath();
          ctx.roundRect((W - tw) / 2, ly - lineH * 0.44, tw, lineH * 0.88, 18);
          ctx.fill();
          ctx.fillStyle = '#111115';
        } else if (textStyle === 'glow') {
          ctx.shadowColor = '#25F4EE';
          ctx.shadowBlur = 18;
          ctx.fillStyle = '#FFFFFF';
        } else {
          ctx.shadowColor = 'rgba(0,0,0,0.65)';
          ctx.shadowBlur = 10;
          ctx.fillStyle = '#FFFFFF';
        }
        ctx.fillText(ln, W / 2, ly, W - 64);
        ctx.shadowBlur = 0;
      });
    }

    // Stamps / Emojis
    for (const smp of stamps) {
      const sx = (smp.xPct / 100) * W;
      const sy = (smp.yPct / 100) * H;
      const isBadge = smp.text.length > 3;
      ctx.save();
      if (isBadge) {
        ctx.font = '700 28px "Cairo", "Inter", sans-serif';
        const bw = ctx.measureText(smp.text).width + 32;
        ctx.fillStyle = 'rgba(15, 16, 22, 0.82)';
        ctx.beginPath();
        ctx.roundRect(sx - bw / 2, sy - 24, bw, 48, 24);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(smp.text, sx, sy);
      } else {
        ctx.font = '74px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(smp.text, sx, sy);
      }
      ctx.restore();
    }

    const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/webp', 0.92));
    if (!blob) throw new Error('Failed to create story graphic');
    return new File([blob], `story_${Date.now()}.webp`, { type: 'image/webp' });
  }

  async function handlePublishStory() {
    if (publishing || uploading) return;
    if (mode === 'text' && !overlayText.trim() && strokes.length === 0 && stamps.length === 0) {
      setErrMsg('اكتب نصاً أو أضف لمسة على القصة أولاً.');
      return;
    }
    if (mode === 'media' && !mediaFileUrl) {
      setErrMsg('اختر صورة أو فيديو لقصة الوسائط.');
      return;
    }

    setPublishing(true);
    setErrMsg('');
    try {
      let finalMediaUrl = '';
      let finalCaption = caption.trim();

      if (mode === 'media' && mediaIsVideo && uploadedVideoUrl) {
        finalMediaUrl = uploadedVideoUrl;
        if (!finalCaption && overlayText.trim()) finalCaption = overlayText.trim();
      } else if (mode === 'text' && strokes.length === 0 && stamps.length === 0 && textStyle === 'clean' && overlayText.trim()) {
        // Pure clean text card preserves editable native gradient
        finalMediaUrl = `text:${bgPresetId}`;
        finalCaption = overlayText.trim();
      } else {
        const composedFile = await renderCompositedImageFile();
        const up = await apiUploadFile(composedFile, 'story');
        finalMediaUrl = up.url;
      }

      await apiPost('/api/stories', {
        userId: user.id,
        mediaUrl: finalMediaUrl,
        caption: finalCaption,
      });
      await onPublished();
      onClose();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'تعذر نشر القصة الآن.');
    } finally {
      setPublishing(false);
    }
  }

  if (!open || typeof document === 'undefined') return null;

  const activePreset = STORY_BG_PRESETS.find(p => p.id === bgPresetId) || STORY_BG_PRESETS[0];
  const filterCss = PHOTO_FILTERS.find(f => f.id === filterId)?.css || 'none';
  const canPublish =
    mode === 'text'
      ? Boolean(overlayText.trim() || strokes.length > 0 || stamps.length > 0)
      : Boolean(mediaFileUrl);

  return createPortal(
    <div
      dir={lang === 'en' ? 'ltr' : 'rtl'}
      className="fixed inset-0 z-[235] h-[100dvh] bg-[#07070B] text-white flex flex-col overflow-hidden select-none"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"
        onChange={handlePickedStoryFile}
        className="hidden"
      />

      {/* TOP INSTAGRAM / WHATSAPP FLOATING HEADER */}
      <header
        style={{ paddingTop: 'max(14px, env(safe-area-inset-top))' }}
        className="px-4 pb-2.5 flex items-center justify-between gap-2 shrink-0 z-20"
      >
        <div className="flex items-center gap-2.5">
          <CloseOrbButton onClick={onClose} />
          <div className="p-0.5 rounded-full bg-white/[0.08] border border-white/[0.1] flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => {
                setMode('media');
                stopCamera();
              }}
              className={`h-8 px-3 rounded-full text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                mode === 'media' ? 'lm-blend-btn lm-blend-rose text-white' : 'text-[#A6A7B2] hover:text-white'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>وسائط</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('text');
                stopCamera();
              }}
              className={`h-8 px-3 rounded-full text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                mode === 'text' ? 'lm-blend-btn lm-blend-rose text-white' : 'text-[#A6A7B2] hover:text-white'
              }`}
            >
              <Type className="w-3.5 h-3.5" />
              <span>قصة نصية</span>
            </button>
          </div>
        </div>

        {/* Studio Action Tools Row */}
        <div className="flex items-center gap-1.5">
          {strokes.length > 0 && (
            <button
              type="button"
              onClick={() => setStrokes(prev => prev.slice(0, -1))}
              title="تراجع عن الرسم"
              className="w-9 h-9 rounded-full bg-white/[0.1] hover:bg-white/[0.18] flex items-center justify-center cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTool(t => (t === 'text' ? 'none' : 'text'))}
            title="إضافة وتنسيق نص"
            className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
              activeTool === 'text' ? 'lm-blend-btn lm-blend-rose' : 'bg-white/[0.1] hover:bg-white/[0.18]'
            }`}
          >
            <Type className="w-4 h-4" />
          </button>
          {(!mediaIsVideo || mode === 'text') && (
            <>
              <button
                type="button"
                onClick={() => setActiveTool(t => (t === 'draw' ? 'none' : 'draw'))}
                title="الرسم على القصة"
                className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  activeTool === 'draw' ? 'lm-blend-btn lm-blend-cyan' : 'bg-white/[0.1] hover:bg-white/[0.18]'
                }`}
              >
                <PenTool className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setActiveTool(t => (t === 'stamp' ? 'none' : 'stamp'))}
                title="رموز وعلامات القصة"
                className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  activeTool === 'stamp' ? 'lm-blend-btn lm-blend-rose' : 'bg-white/[0.1] hover:bg-white/[0.18]'
                }`}
              >
                <Smile className="w-4 h-4" />
              </button>
            </>
          )}
          {mode === 'media' && mediaFileUrl && !mediaIsVideo && (
            <button
              type="button"
              onClick={() => setActiveTool(t => (t === 'filter' ? 'none' : 'filter'))}
              title="فلاتر الألوان"
              className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                activeTool === 'filter' ? 'lm-blend-btn lm-blend-rose' : 'bg-white/[0.1] hover:bg-white/[0.18]'
              }`}
            >
              <Sliders className="w-4 h-4" />
            </button>
          )}
          {mediaIsVideo && mediaFileUrl && (
            <button
              type="button"
              onClick={() => setMuteVideo(m => !m)}
              title={muteVideo ? 'تشغيل الصوت' : 'كتم الصوت'}
              className="w-9 h-9 rounded-full bg-white/[0.1] hover:bg-white/[0.18] flex items-center justify-center cursor-pointer"
            >
              {muteVideo ? <VolumeX className="w-4 h-4 text-[#FDA4AF]" /> : <Volume2 className="w-4 h-4 text-[#25F4EE]" />}
            </button>
          )}
        </div>
      </header>

      {errMsg && (
        <div className="mx-4 mb-2 px-3.5 py-2 rounded-2xl bg-[#FE2C55]/18 border border-[#FE2C55]/45 text-xs text-[#FDA4AF] text-center">
          {errMsg}
        </div>
      )}

      {/* FULL-BLEED 9:16 INTERACTIVE STAGE */}
      <div className="flex-1 flex items-center justify-center px-3 overflow-hidden relative">
        <div
          onPointerMove={e => {
            const rect = e.currentTarget.getBoundingClientRect();
            const yPct = Math.max(12, Math.min(88, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100));
            const xPct = Math.max(10, Math.min(90, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
            if (draggingTextRef.current) setTextY(yPct);
            if (draggingStampIdRef.current) {
              const sid = draggingStampIdRef.current;
              setStamps(prev => prev.map(s => (s.id === sid ? { ...s, xPct, yPct } : s)));
            }
          }}
          onPointerUp={() => {
            draggingTextRef.current = false;
            draggingStampIdRef.current = null;
          }}
          className={`relative aspect-[9/16] h-full max-h-[66vh] sm:max-h-[71vh] rounded-[28px] overflow-hidden border border-white/[0.14] shadow-2xl flex items-center justify-center ${
            mode === 'text' ? `bg-gradient-to-br ${activePreset.grad}` : 'bg-[#101118]'
          }`}
        >
          {/* Media Layer */}
          {cameraOpen ? (
            <div className="relative w-full h-full">
              <video ref={camVideoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
              <div className="absolute bottom-5 inset-x-0 flex justify-center gap-3 z-20">
                <button
                  type="button"
                  onClick={snapCameraPhoto}
                  className="w-16 h-16 rounded-full bg-white border-4 border-[#FE2C55] shadow-2xl cursor-pointer active:scale-90 transition-transform"
                />
              </div>
            </div>
          ) : mode === 'media' && !mediaFileUrl ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-4 p-6 text-center">
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="w-full max-w-[230px] py-5 px-4 rounded-3xl bg-white/[0.06] hover:bg-white/[0.11] border border-dashed border-white/[0.22] flex flex-col items-center gap-2.5 cursor-pointer transition-colors"
              >
                <span className="w-12 h-12 rounded-2xl lm-blend-btn lm-blend-rose flex items-center justify-center">
                  <Upload className="w-5 h-5" />
                </span>
                <span className="text-xs font-bold text-white">
                  {uploading ? 'جارٍ رفع الفيديو...' : 'اختيار صورة أو فيديو'}
                </span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="h-10 px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.14] text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-[#25F4EE]" />
                  <span>فتح الكاميرا</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('text')}
                  className="h-10 px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.14] text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Palette className="w-4 h-4 text-[#A78BFA]" />
                  <span>نص بالخلفيات</span>
                </button>
              </div>
            </div>
          ) : mode === 'media' && mediaFileUrl ? (
            mediaIsVideo || isVideoMediaUrl(mediaFileUrl) ? (
              <video
                src={mediaFileUrl}
                autoPlay
                loop
                muted={muteVideo}
                playsInline
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                src={mediaFileUrl}
                alt=""
                style={{ filter: filterCss }}
                className="w-full h-full object-cover"
              />
            )
          ) : null}

          {/* Change Media Quick Pill */}
          {mode === 'media' && mediaFileUrl && !cameraOpen && (
            <div className="absolute top-3 end-3 z-20 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-white hover:bg-white hover:text-black cursor-pointer"
              >
                تغيير
              </button>
              <button
                type="button"
                onClick={() => {
                  setMediaFileUrl(null);
                  setUploadedVideoUrl(null);
                  setMediaIsVideo(false);
                }}
                className="w-7 h-7 rounded-full bg-black/65 backdrop-blur-md border border-white/15 text-[#FDA4AF] flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Freehand Drawing Canvas */}
          {(!mediaIsVideo || mode === 'text') && (
            <canvas
              ref={drawCanvasRef}
              width={360}
              height={640}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerLeave={handleCanvasPointerUp}
              style={{ touchAction: activeTool === 'draw' ? 'none' : 'auto' }}
              className={`absolute inset-0 w-full h-full z-10 ${
                activeTool === 'draw' ? 'cursor-crosshair pointer-events-auto' : 'pointer-events-none'
              }`}
            />
          )}

          {/* Draggable / Inline Editable Text Layer */}
          {(mode === 'text' || overlayText.trim() || activeTool === 'text') && !cameraOpen && (
            <div
              onPointerDown={() => {
                if (activeTool !== 'draw') draggingTextRef.current = true;
              }}
              style={{ top: `${textY}%`, transform: 'translateY(-50%)' }}
              className="absolute inset-x-5 z-20 flex justify-center cursor-ns-resize"
            >
              <textarea
                value={overlayText}
                maxLength={220}
                rows={3}
                onChange={e => setOverlayText(e.target.value)}
                onClick={e => e.stopPropagation()}
                placeholder={mode === 'text' ? 'اكتب قصتك هنا...' : 'أضف نصًا فوق القصة...'}
                style={{
                  fontSize: `${textSize}px`,
                  textShadow: textStyle === 'glow' ? '0 0 16px rgba(37,244,238,0.85)' : '0 2px 10px rgba(0,0,0,0.65)',
                }}
                className={`w-full bg-transparent text-center font-bold outline-none resize-none leading-snug rounded-2xl px-3 py-2 ${
                  textStyle === 'pill_dark'
                    ? 'bg-black/70 text-white'
                    : textStyle === 'pill_white'
                      ? 'bg-white/92 text-black placeholder:text-black/45'
                      : 'text-white placeholder:text-white/50'
                }`}
              />
            </div>
          )}

          {/* Draggable Emojis & Story Stamps */}
          {stamps.map(s => (
            <button
              key={s.id}
              type="button"
              onPointerDown={e => {
                e.stopPropagation();
                draggingStampIdRef.current = s.id;
              }}
              onDoubleClick={() => setStamps(prev => prev.filter(x => x.id !== s.id))}
              title="اسحب للتحريك · نقرتان للحذف"
              style={{
                left: `${s.xPct}%`,
                top: `${s.yPct}%`,
                transform: 'translate(-50%, -50%)',
              }}
              className={`absolute z-20 cursor-move select-none ${
                s.text.length > 3
                  ? 'px-3 py-1 rounded-full bg-black/75 border border-white/25 text-xs font-bold text-white shadow-lg'
                  : 'text-4xl drop-shadow-xl'
              }`}
            >
              {s.text}
            </button>
          ))}
        </div>
      </div>

      {/* CONTEXTUAL SUB-TOOLBAR + BOTTOM PUBLISH STRIP */}
      <footer
        style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}
        className="px-4 pt-2.5 border-t border-white/[0.08] bg-[#0B0B10]/96 space-y-2.5 shrink-0 z-20"
      >
        {/* Contextual Tool Tray */}
        {activeTool === 'text' && (
          <div className="max-w-[520px] mx-auto flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'clean', label: 'عادي' },
                  { id: 'pill_dark', label: 'شريط داكن' },
                  { id: 'pill_white', label: 'شريط فاتح' },
                  { id: 'glow', label: 'متوهج' },
                ] as const
              ).map(st => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setTextStyle(st.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                    textStyle === st.id ? 'bg-white text-black' : 'bg-white/[0.08] text-[#D4D4D8]'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-[#A6A7B2]">
              <AlignCenter className="w-3.5 h-3.5" />
              <input
                type="range"
                min={18}
                max={42}
                value={textSize}
                onChange={e => setTextSize(Number(e.target.value))}
                className="w-24 accent-[#FE2C55] cursor-pointer"
              />
            </div>
          </div>
        )}

        {activeTool === 'draw' && (
          <div className="max-w-[520px] mx-auto flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              {BRUSH_COLORS.map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setBrushColor(c)}
                  style={{ backgroundColor: c }}
                  className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                    brushColor === c ? 'border-white scale-115 shadow-lg' : 'border-white/25'
                  }`}
                />
              ))}
            </div>
            <input
              type="range"
              min={3}
              max={16}
              value={brushSize}
              onChange={e => setBrushSize(Number(e.target.value))}
              className="w-24 accent-[#25F4EE] cursor-pointer"
            />
          </div>
        )}

        {activeTool === 'filter' && mode === 'media' && !mediaIsVideo && (
          <div className="max-w-[520px] mx-auto flex items-center gap-2 overflow-x-auto no-scrollbar">
            {PHOTO_FILTERS.map(f => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterId(f.id)}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer ${
                  filterId === f.id ? 'bg-white text-black' : 'bg-white/[0.08] text-[#D4D4D8]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}

        {activeTool === 'stamp' && (
          <div className="max-w-[520px] mx-auto flex items-center gap-2 overflow-x-auto no-scrollbar">
            {QUICK_STAMPS.map(s => (
              <button
                key={s}
                type="button"
                onClick={() => addStamp(s)}
                className="px-3 py-1 rounded-full bg-white/[0.09] hover:bg-white/[0.16] text-xs font-semibold shrink-0 cursor-pointer"
              >
                {s}
              </button>
            ))}
          </div>
        )}

        {mode === 'text' && (
          <div className="max-w-[520px] mx-auto flex items-center justify-center gap-2">
            {STORY_BG_PRESETS.map(p => (
              <button
                key={p.id}
                type="button"
                onClick={() => setBgPresetId(p.id)}
                title={p.label}
                style={{ backgroundColor: p.swatch }}
                className={`w-7 h-7 rounded-full border-2 cursor-pointer transition-transform ${
                  bgPresetId === p.id ? 'border-white scale-115 shadow-lg' : 'border-white/25 hover:scale-105'
                }`}
              />
            ))}
          </div>
        )}

        {/* Caption & Publish Row */}
        <div className="max-w-[520px] mx-auto flex items-center gap-2.5">
          <input
            value={caption}
            onChange={e => setCaption(e.target.value)}
            maxLength={140}
            placeholder={lang === 'en' ? 'Add a caption (optional)...' : 'أضف وصفًا قصيرًا (اختياري)...'}
            className="flex-1 h-10 rounded-full bg-[#15161F] border border-white/[0.1] px-4 text-xs text-white placeholder:text-[#7A7A85] outline-none"
          />
          <PublishActionButton
            type="button"
            variant="rose"
            onClick={() => void handlePublishStory()}
            loading={publishing}
            disabled={!canPublish || uploading}
            label="نشر القصة"
            loadingLabel="جارٍ النشر..."
            icon={<Check className="w-3.5 h-3.5" />}
          />
        </div>
      </footer>
    </div>,
    document.body
  );
}
