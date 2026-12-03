import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Check,
  Crop,
  Eraser,
  Film,
  Image as ImageIcon,
  Loader2,
  Paintbrush,
  RotateCcw,
  Scissors,
  Square,
  Type,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Lang } from '../../types';
import { apiPost, apiUploadFile } from '../../lib/api';
import { useBackLayer } from '../../context/LayoutContext';
import type { SavedStickerItem } from './StickerPickerSheet';

export interface StickerSoundPreset {
  id: string;
  labelAr: string;
  labelEn: string;
  url: string;
  durationSec: number;
}

type StickerShape = 'freeform' | 'circle' | 'squircle' | 'heart';

const CANVAS_SIZE = 512;
const MAX_VIDEO_STICKER_SEC = 6;

const BRUSH_COLORS = ['#FFFFFF', '#FE2C55', '#25F4EE', '#FACC15', '#34D399'];

interface StrokeOp {
  points: Array<{ x: number; y: number }>;
  color: string;
  size: number;
  erase: boolean;
}

function traceShapePath(ctx: CanvasRenderingContext2D, shape: StickerShape, size: number, pad = 26) {
  const s = size - pad * 2;
  const cx = size / 2;
  const r = s / 2;
  ctx.beginPath();
  if (shape === 'circle') {
    ctx.arc(cx, size / 2, r, 0, Math.PI * 2);
  } else if (shape === 'squircle') {
    ctx.roundRect(pad, pad, s, s, s * 0.24);
  } else if (shape === 'heart') {
    const topY = pad + s * 0.24;
    ctx.moveTo(cx, pad + s * 0.94);
    ctx.bezierCurveTo(pad + s * 0.04, pad + s * 0.68, pad, topY, cx - r * 0.48, topY);
    ctx.bezierCurveTo(pad + s * 0.14, pad + s * 0.04, cx, pad + s * 0.14, cx, pad + s * 0.34);
    ctx.bezierCurveTo(cx, pad + s * 0.14, size - pad - s * 0.14, pad + s * 0.04, cx + r * 0.48, topY);
    ctx.bezierCurveTo(size - pad, topY, size - pad - s * 0.04, pad + s * 0.68, cx, pad + s * 0.94);
    ctx.closePath();
  } else {
    ctx.rect(0, 0, size, size);
  }
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

/**
 * Full-Page TikTok-Style Sticker Creator (صفحة كاملة - بدون إطارات منبثقة):
 * - Direct media picker ("اختيار صورة أو فيديو") with zero explanatory clutter
 * - Photo -> crisp static transparent/shaped/outlined sticker
 * - Video -> looping animated sticker with exact segment trimming (for long videos) & top mute/unmute toggle
 */
export function StickerStudioModal({
  open,
  userId,
  lang,
  onClose,
  onCreated,
}: {
  open: boolean;
  userId: string;
  lang: Lang;
  soundPresets?: StickerSoundPreset[];
  onClose: () => void;
  onCreated: (sticker: SavedStickerItem) => void;
}) {
  const [mode, setMode] = useState<'pick' | 'image' | 'video'>('pick');
  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null);

  // Image sticker subtle quick tools
  const [shape, setShape] = useState<StickerShape>('freeform');
  const [outlineOn, setOutlineOn] = useState(true);
  const [bgRemove, setBgRemove] = useState(false);
  const [caption, setCaption] = useState('');
  const [showTextBar, setShowTextBar] = useState(false);
  const [drawActive, setDrawActive] = useState<'none' | 'brush' | 'erase'>('none');
  const [brushColor, setBrushColor] = useState('#FFFFFF');
  const [strokes, setStrokes] = useState<StrokeOp[]>([]);

  // Video sticker state
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState(0);
  const [startSec, setStartSec] = useState(0);
  const [clipLen, setClipLen] = useState(5);
  const [muteVideo, setMuteVideo] = useState(false);
  const [cropSquare, setCropSquare] = useState(true);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeStrokeRef = useRef<StrokeOp | null>(null);

  useBackLayer(open, 'sticker_studio_fullpage', onClose);

  const resetAll = useCallback(() => {
    if (videoPreviewUrl) {
      try {
        URL.revokeObjectURL(videoPreviewUrl);
      } catch {
        // ignore
      }
    }
    setMode('pick');
    setSourceImg(null);
    setShape('freeform');
    setOutlineOn(true);
    setBgRemove(false);
    setCaption('');
    setShowTextBar(false);
    setDrawActive('none');
    setStrokes([]);
    setVideoFile(null);
    setVideoPreviewUrl(null);
    setVideoDuration(0);
    setStartSec(0);
    setClipLen(5);
    setMuteVideo(false);
    setCropSquare(true);
    setErrorMsg(null);
    setSaving(false);
  }, [videoPreviewUrl]);

  useEffect(() => {
    if (!open) {
      resetAll();
    }
  }, [open]);

  const handlePickedFile = useCallback((file: File) => {
    setErrorMsg(null);
    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          setSourceImg(img);
          setStrokes([]);
          setMode('image');
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
      return;
    }

    if (file.type.startsWith('video/')) {
      if (videoPreviewUrl) {
        try {
          URL.revokeObjectURL(videoPreviewUrl);
        } catch {
          // ignore
        }
      }
      const url = URL.createObjectURL(file);
      setVideoFile(file);
      setVideoPreviewUrl(url);
      setStartSec(0);
      setClipLen(MAX_VIDEO_STICKER_SEC);
      setMuteVideo(false);
      setMode('video');
      return;
    }

    setErrorMsg(lang === 'en' ? 'Select a valid image or video.' : 'اختر صورة أو فيديو صالح.');
  }, [lang, videoPreviewUrl]);

  // Keep looping video preview cleanly within [startSec, startSec + clipLen]
  useEffect(() => {
    const vid = videoRef.current;
    if (mode !== 'video' || !vid) return;
    const endSec = Math.min(videoDuration || MAX_VIDEO_STICKER_SEC, startSec + clipLen);
    const onTime = () => {
      if (vid.currentTime < startSec - 0.1 || vid.currentTime >= endSec) {
        vid.currentTime = startSec;
      }
    };
    vid.addEventListener('timeupdate', onTime);
    return () => vid.removeEventListener('timeupdate', onTime);
  }, [mode, startSec, clipLen, videoDuration]);

  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || mode !== 'image' || !sourceImg) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    const art = document.createElement('canvas');
    art.width = CANVAS_SIZE;
    art.height = CANVAS_SIZE;
    const actx = art.getContext('2d', { willReadFrequently: true });
    if (!actx) return;

    actx.save();
    if (shape !== 'freeform') {
      traceShapePath(actx, shape, CANVAS_SIZE, 28);
      actx.clip();
    }

    const pad = 28;
    const maxDim = CANVAS_SIZE - pad * 2;
    const ratio = Math.min(maxDim / sourceImg.width, maxDim / sourceImg.height);
    const w = sourceImg.width * ratio;
    const h = sourceImg.height * ratio;
    actx.drawImage(sourceImg, (CANVAS_SIZE - w) / 2, (CANVAS_SIZE - h) / 2, w, h);

    if (bgRemove) {
      const imgData = actx.getImageData(0, 0, CANVAS_SIZE, CANVAS_SIZE);
      const d = imgData.data;
      const corners = [
        [28, 28],
        [CANVAS_SIZE - 29, 28],
        [28, CANVAS_SIZE - 29],
        [CANVAS_SIZE - 29, CANVAS_SIZE - 29],
      ];
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let count = 0;
      for (const [cx, cy] of corners) {
        const idx = (cy * CANVAS_SIZE + cx) * 4;
        if (d[idx + 3] > 20) {
          sr += d[idx];
          sg += d[idx + 1];
          sb += d[idx + 2];
          count++;
        }
      }
      if (count > 0) {
        const br = sr / count;
        const bg = sg / count;
        const bb = sb / count;
        const tol = 46;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 8) continue;
          const dist = Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb);
          if (dist < tol) d[i + 3] = 0;
          else if (dist < tol + 16) d[i + 3] = Math.round(((dist - tol) / 16) * d[i + 3]);
        }
        actx.putImageData(imgData, 0, 0);
      }
    }

    for (const s of strokes) {
      if (s.points.length === 0) continue;
      actx.save();
      actx.lineCap = 'round';
      actx.lineJoin = 'round';
      actx.lineWidth = s.size;
      if (s.erase) {
        actx.globalCompositeOperation = 'destination-out';
        actx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        actx.strokeStyle = s.color;
      }
      actx.beginPath();
      actx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) actx.lineTo(s.points[i].x, s.points[i].y);
      actx.stroke();
      actx.restore();
    }

    if (caption.trim()) {
      actx.save();
      actx.font = '900 42px system-ui, -apple-system, sans-serif';
      actx.textAlign = 'center';
      actx.textBaseline = 'middle';
      actx.lineJoin = 'round';
      actx.lineWidth = 10;
      actx.strokeStyle = '#0B0B10';
      actx.fillStyle = '#FFFFFF';
      const y = CANVAS_SIZE - 58;
      actx.strokeText(caption.trim().slice(0, 26), CANVAS_SIZE / 2, y);
      actx.fillText(caption.trim().slice(0, 26), CANVAS_SIZE / 2, y);
      actx.restore();
    }
    actx.restore();

    if (outlineOn) {
      ctx.save();
      ctx.shadowColor = '#FFFFFF';
      ctx.shadowBlur = 0;
      const ring = 9;
      for (let a = 0; a < 12; a++) {
        const ang = (Math.PI * 2 * a) / 12;
        ctx.shadowOffsetX = Math.cos(ang) * ring;
        ctx.shadowOffsetY = Math.sin(ang) * ring;
        ctx.drawImage(art, 0, 0);
      }
      ctx.restore();
    }
    ctx.drawImage(art, 0, 0);
  }, [mode, sourceImg, shape, bgRemove, strokes, caption, outlineOn]);

  useEffect(() => {
    renderCanvas();
  }, [renderCanvas]);

  function getPt(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * CANVAS_SIZE,
      y: ((e.clientY - r.top) / r.height) * CANVAS_SIZE,
    };
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (drawActive === 'none') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const op: StrokeOp = {
      points: [getPt(e)],
      color: brushColor,
      size: drawActive === 'erase' ? 28 : 14,
      erase: drawActive === 'erase',
    };
    activeStrokeRef.current = op;
    setStrokes(prev => [...prev, op]);
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!activeStrokeRef.current || drawActive === 'none') return;
    activeStrokeRef.current.points.push(getPt(e));
    renderCanvas();
  }

  function onPointerUp() {
    activeStrokeRef.current = null;
  }

  async function saveImageSticker() {
    const canvas = canvasRef.current;
    if (!canvas || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const blob = await new Promise<Blob | null>(resolve => {
        canvas.toBlob(b => resolve(b || null), 'image/webp', 0.92);
      });
      const finalBlob = blob || (await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png')));
      if (!finalBlob) throw new Error('تعذر تجهيز الملصق.');
      const ext = finalBlob.type.includes('webp') ? 'webp' : 'png';
      const file = new File([finalBlob], `sticker_${Date.now()}.${ext}`, { type: finalBlob.type });
      const up = await apiUploadFile(file, 'sticker');
      const saved = await apiPost<{ ok: boolean; sticker: SavedStickerItem }>('/api/stickers', {
        userId,
        title: caption.trim() || 'ملصق',
        imageUrl: up.url,
        audioUrl: null,
        audioDurationSec: 0,
        shape,
        mediaType: 'image',
      });
      onCreated(saved.sticker);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ الملصق.');
    } finally {
      setSaving(false);
    }
  }

  async function saveVideoSticker() {
    if (!videoFile || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const up = await apiUploadFile(videoFile, 'sticker');
      const trimmed = await apiPost<{ ok: boolean; sticker: SavedStickerItem }>('/api/stickers/trim-video', {
        userId,
        videoUrl: up.url,
        startSec,
        durationSec: Math.min(MAX_VIDEO_STICKER_SEC, videoDuration > 0 ? Math.min(clipLen, videoDuration - startSec) : clipLen),
        muteAudio: muteVideo,
        cropSquare,
        title: caption.trim() || 'ملصق متحرك',
      });
      onCreated(trimmed.sticker);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تجهيز ملصق الفيديو.');
    } finally {
      setSaving(false);
    }
  }

  if (!open || typeof document === 'undefined') return null;

  const isLongVideo = videoDuration > MAX_VIDEO_STICKER_SEC + 0.35;
  const maxStart = Math.max(0, videoDuration - clipLen);

  return createPortal(
    <div
      onPaste={e => {
        const items = Array.from(e.clipboardData?.items || []);
        for (const it of items) {
          if (it.type.startsWith('image/') || it.type.startsWith('video/')) {
            const f = it.getAsFile();
            if (f) {
              e.preventDefault();
              handlePickedFile(f);
            }
            break;
          }
        }
      }}
      onDragOver={e => e.preventDefault()}
      onDrop={e => {
        e.preventDefault();
        const f = e.dataTransfer?.files?.[0];
        if (f) handlePickedFile(f);
      }}
      className="fixed inset-0 z-[130] bg-[#09090D] text-white flex flex-col select-none"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        onChange={e => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) handlePickedFile(f);
        }}
        className="hidden"
      />

      {/* Top Full-Page Bar */}
      <header
        style={{ paddingTop: 'max(14px, env(safe-area-inset-top))' }}
        className="px-4 pb-3 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0"
      >
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (mode === 'pick') onClose();
              else resetAll();
            }}
            aria-label={mode === 'pick' ? (lang === 'en' ? 'Close' : 'إغلاق') : lang === 'en' ? 'Back' : 'رجوع'}
            className="lm-blend-nav-btn w-9 h-9 flex items-center justify-center cursor-pointer"
          >
            {mode === 'pick' ? <X className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
          </button>
          <span className="text-sm font-bold">{lang === 'en' ? 'Create Sticker' : 'إنشاء ملصق'}</span>
        </div>

        {mode !== 'pick' && (
          <button
            type="button"
            disabled={saving}
            onClick={() => (mode === 'image' ? void saveImageSticker() : void saveVideoSticker())}
            className="lm-blend-btn lm-blend-rose h-9 px-5 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            <span>{saving ? (lang === 'en' ? 'Creating...' : 'جارٍ الحفظ...') : lang === 'en' ? 'Save Sticker' : 'حفظ الملصق'}</span>
          </button>
        )}
      </header>

      {errorMsg && (
        <div className="mx-4 mt-3 px-4 py-2 rounded-2xl bg-[#FE2C55]/15 border border-[#FE2C55]/40 text-xs text-[#FDA4AF] flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-white cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Stage */}
      <div className="flex-1 flex flex-col items-center justify-center p-4 overflow-y-auto">
        {mode === 'pick' ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full max-w-[340px] aspect-square rounded-[32px] border border-dashed border-white/[0.2] bg-white/[0.03] hover:bg-white/[0.06] flex flex-col items-center justify-center gap-4 cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-3">
              <span className="w-14 h-14 rounded-2xl bg-[#FE2C55]/20 text-[#FE2C55] flex items-center justify-center">
                <ImageIcon className="w-7 h-7" />
              </span>
              <span className="w-14 h-14 rounded-2xl bg-[#25F4EE]/20 text-[#25F4EE] flex items-center justify-center">
                <Film className="w-7 h-7" />
              </span>
            </div>
            <span className="text-base font-bold text-white">
              {lang === 'en' ? 'Choose Photo or Video' : 'اختيار صورة أو فيديو'}
            </span>
          </button>
        ) : mode === 'image' ? (
          <div className="w-full max-w-[380px] flex flex-col items-center gap-4">
            <div
              style={{
                backgroundImage:
                  'linear-gradient(45deg, rgba(255,255,255,0.04) 25%, transparent 25%), linear-gradient(-45deg, rgba(255,255,255,0.04) 25%, transparent 25%)',
                backgroundSize: '20px 20px',
              }}
              className="w-[290px] h-[290px] sm:w-[320px] sm:h-[320px] rounded-3xl overflow-hidden flex items-center justify-center"
            >
              <canvas
                ref={canvasRef}
                width={CANVAS_SIZE}
                height={CANVAS_SIZE}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                className={`w-full h-full touch-none ${drawActive !== 'none' ? 'cursor-crosshair' : ''}`}
              />
            </div>

            {showTextBar && (
              <input
                value={caption}
                onChange={e => setCaption(e.target.value)}
                maxLength={26}
                autoFocus
                placeholder={lang === 'en' ? 'Caption...' : 'نص قصير...'}
                className="w-full h-10 rounded-full bg-white/[0.08] border border-white/[0.15] px-4 text-sm text-white outline-none text-center"
              />
            )}

            {drawActive === 'brush' && (
              <div className="flex items-center gap-2">
                {BRUSH_COLORS.map(c => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setBrushColor(c)}
                    style={{ backgroundColor: c }}
                    className={`w-6 h-6 rounded-full cursor-pointer border-2 ${
                      brushColor === c ? 'border-white scale-110' : 'border-transparent'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="w-full max-w-[400px] flex flex-col items-center gap-4">
            {/* Video Preview with Top Sound Toggle */}
            <div className="relative w-[240px] h-[240px] sm:w-[270px] sm:h-[270px] flex items-center justify-center">
              {videoPreviewUrl && (
                <video
                  ref={videoRef}
                  src={videoPreviewUrl}
                  autoPlay
                  loop
                  playsInline
                  muted={muteVideo}
                  onLoadedMetadata={e => {
                    const dur = e.currentTarget.duration || 5;
                    setVideoDuration(dur);
                    setStartSec(0);
                    setClipLen(Math.min(MAX_VIDEO_STICKER_SEC, Math.max(1, Math.round(dur * 10) / 10)));
                    e.currentTarget.currentTime = 0;
                    void e.currentTarget.play().catch(() => {});
                  }}
                  className={`w-full h-full rounded-[24px] bg-black ${cropSquare ? 'object-cover' : 'object-contain'}`}
                />
              )}

              <button
                type="button"
                onClick={() => setMuteVideo(m => !m)}
                aria-label={muteVideo ? 'تشغيل الصوت' : 'كتم الصوت'}
                className={`absolute top-2.5 end-2.5 w-9 h-9 rounded-full flex items-center justify-center shadow-lg cursor-pointer transition-colors ${
                  muteVideo ? 'bg-black/75 text-white border border-white/25' : 'bg-[#25F4EE] text-black'
                }`}
              >
                {muteVideo ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            </div>

            {/* Segment Trimmer when Video > 6s */}
            {videoDuration > 0 && (
              <div className="w-full rounded-2xl bg-white/[0.05] border border-white/[0.09] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-mono-num text-[#D4D4D8]">
                  <span>
                    {fmtSec(startSec)} ← {fmtSec(Math.min(videoDuration, startSec + clipLen))}
                  </span>
                  <span className="text-[#25F4EE] font-bold">
                    {Math.min(clipLen, Math.max(0.8, videoDuration - startSec)).toFixed(1)}s
                  </span>
                </div>

                {isLongVideo && (
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <span className="text-[11px] text-[#A1A1AA] block">
                        {lang === 'en' ? 'Select part of video' : 'حدد الجزء من الفيديو'}
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={maxStart}
                        step={0.2}
                        value={Math.min(startSec, maxStart)}
                        onChange={e => {
                          const next = Number(e.target.value);
                          setStartSec(next);
                          if (videoRef.current) videoRef.current.currentTime = next;
                        }}
                        className="w-full accent-[#FE2C55]"
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] text-[#A1A1AA] block">
                        {lang === 'en' ? 'Duration (1-6s)' : 'مدة الملصق (1 إلى 6 ثوانٍ)'}
                      </span>
                      <input
                        type="range"
                        min={1}
                        max={Math.min(MAX_VIDEO_STICKER_SEC, videoDuration)}
                        step={0.5}
                        value={clipLen}
                        onChange={e => setClipLen(Number(e.target.value))}
                        className="w-full accent-[#25F4EE]"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Minimalist Action Dock */}
      {mode === 'image' && (
        <footer
          style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}
          className="px-3 pt-2.5 border-t border-white/[0.08] flex items-center justify-center gap-2 flex-wrap shrink-0"
        >
          <button
            type="button"
            onClick={() => setBgRemove(v => !v)}
            className={`h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              bgRemove ? 'bg-[#25F4EE] text-black' : 'bg-white/[0.08] text-white'
            }`}
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>{lang === 'en' ? 'Cutout' : 'قص الخلفية'}</span>
          </button>

          <button
            type="button"
            onClick={() => setOutlineOn(v => !v)}
            className={`h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              outlineOn ? 'bg-white text-black' : 'bg-white/[0.08] text-white'
            }`}
          >
            <Square className="w-3.5 h-3.5" />
            <span>{lang === 'en' ? 'Border' : 'إطار'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const order: StickerShape[] = ['freeform', 'squircle', 'circle', 'heart'];
              setShape(order[(order.indexOf(shape) + 1) % order.length]);
            }}
            className="h-9 px-3 rounded-full bg-white/[0.08] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Crop className="w-3.5 h-3.5 text-[#FACC15]" />
            <span>
              {shape === 'freeform'
                ? lang === 'en' ? 'Original' : 'أصلي'
                : shape === 'squircle'
                  ? 'مربع'
                  : shape === 'circle'
                    ? 'دائري'
                    : 'قلب'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowTextBar(v => !v)}
            className={`h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              showTextBar || caption.trim() ? 'bg-[#FACC15] text-black' : 'bg-white/[0.08] text-white'
            }`}
          >
            <Type className="w-3.5 h-3.5" />
            <span>{lang === 'en' ? 'Text' : 'نص'}</span>
          </button>

          <button
            type="button"
            onClick={() => setDrawActive(d => (d === 'brush' ? 'none' : 'brush'))}
            className={`h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              drawActive === 'brush' ? 'bg-[#FE2C55] text-white' : 'bg-white/[0.08] text-white'
            }`}
          >
            <Paintbrush className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setDrawActive(d => (d === 'erase' ? 'none' : 'erase'))}
            className={`h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              drawActive === 'erase' ? 'bg-[#FE2C55] text-white' : 'bg-white/[0.08] text-white'
            }`}
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>

          {strokes.length > 0 && (
            <button
              type="button"
              onClick={() => setStrokes(prev => prev.slice(0, -1))}
              className="h-9 px-3 rounded-full bg-white/[0.08] text-white flex items-center justify-center cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </footer>
      )}

      {mode === 'video' && (
        <footer
          style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}
          className="px-4 pt-2.5 border-t border-white/[0.08] flex items-center justify-center gap-3 shrink-0"
        >
          <button
            type="button"
            onClick={() => setMuteVideo(m => !m)}
            className={`h-10 px-4 rounded-full text-xs font-bold flex items-center gap-2 cursor-pointer ${
              muteVideo ? 'bg-white/[0.08] text-[#A1A1AA]' : 'bg-[#25F4EE] text-black'
            }`}
          >
            {muteVideo ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            <span>{muteVideo ? (lang === 'en' ? 'Muted' : 'بدون صوت') : lang === 'en' ? 'Video Sound On' : 'تشغيل صوت الفيديو'}</span>
          </button>

          <button
            type="button"
            onClick={() => setCropSquare(c => !c)}
            className={`h-10 px-4 rounded-full text-xs font-bold flex items-center gap-2 cursor-pointer ${
              cropSquare ? 'bg-white text-black' : 'bg-white/[0.08] text-white'
            }`}
          >
            <Crop className="w-4 h-4" />
            <span>{cropSquare ? '1:1' : lang === 'en' ? 'Original Ratio' : 'المقاس الأصلي'}</span>
          </button>
        </footer>
      )}
    </div>,
    document.body
  );
}
