import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Star, Volume2, VolumeX } from 'lucide-react';
import { motion } from 'framer-motion';
import { apiPost } from '../../lib/api';

export type StickerDisplaySize = 'preview' | 'comment' | 'post' | 'chat';

const SIZE_CLASSES: Record<StickerDisplaySize, string> = {
  preview: 'w-[54px] h-[54px]',
  comment: 'w-[108px] h-[108px] sm:w-[122px] sm:h-[122px]',
  post: 'w-[140px] h-[140px] sm:w-[160px] sm:h-[160px]',
  chat: 'w-[144px] h-[144px] sm:w-[168px] sm:h-[168px]',
};

let activeStopSoundCb: (() => void) | null = null;

function resolveViewerUserId(explicit?: string | null): string {
  if (explicit) return explicit;
  try {
    return localStorage.getItem('lm_current_user_id') || '';
  } catch {
    return '';
  }
}

export function isVideoStickerUrl(url: string): boolean {
  return /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url);
}

/**
 * TikTok-authentic frameless Photo & Animated Video Sticker component:
 * - Renders static WebP/PNG or silent looping MP4/WebM seamlessly without card borders
 * - Top-corner Speaker toggle turns video/sticker audio ON/OFF with single active sound playback
 * - Quick top Star action saves/removes any sticker into the viewer's Favorites
 * - Viewer can collapse/hide or reveal the sticker inline at any time
 */
export function StickerAttachment({
  imageUrl,
  audioUrl,
  alt = 'ملصق',
  size = 'comment',
  className = '',
  currentUserId,
  title,
  onImageClick,
}: {
  imageUrl: string;
  audioUrl?: string | null;
  alt?: string;
  size?: StickerDisplaySize;
  className?: string;
  currentUserId?: string;
  title?: string;
  onImageClick?: () => void;
}) {
  const isVideo = isVideoStickerUrl(imageUrl);
  const hasSound = Boolean(audioUrl);

  const [soundOn, setSoundOn] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [favorited, setFavorited] = useState(false);
  const [favPending, setFavPending] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
      if (videoRef.current) {
        videoRef.current.muted = true;
      }
    };
  }, []);

  function stopOwnSound() {
    setSoundOn(false);
    if (videoRef.current) {
      videoRef.current.muted = true;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }

  function toggleSound(e: React.MouseEvent) {
    e.stopPropagation();
    if (!hasSound) return;

    if (soundOn) {
      stopOwnSound();
      if (activeStopSoundCb === stopOwnSound) activeStopSoundCb = null;
      return;
    }

    if (activeStopSoundCb && activeStopSoundCb !== stopOwnSound) {
      activeStopSoundCb();
    }
    activeStopSoundCb = stopOwnSound;

    if (isVideo) {
      setSoundOn(true);
      if (videoRef.current) {
        videoRef.current.muted = false;
        void videoRef.current.play().catch(() => stopOwnSound());
      }
      return;
    }

    if (audioUrl) {
      const audio = audioRef.current || new Audio(audioUrl);
      audioRef.current = audio;
      audio.src = audioUrl;
      audio.onended = () => setSoundOn(false);
      audio.onerror = () => setSoundOn(false);
      setSoundOn(true);
      void audio.play().catch(() => setSoundOn(false));
    }
  }

  async function toggleFavorite(e: React.MouseEvent) {
    e.stopPropagation();
    const uid = resolveViewerUserId(currentUserId);
    if (!uid || favPending) return;
    setFavPending(true);
    const optimistic = !favorited;
    setFavorited(optimistic);
    try {
      const res = await apiPost<{ ok: boolean; favorited: boolean }>('/api/stickers/favorite', {
        userId: uid,
        stickerUrl: imageUrl,
        stickerAudioUrl: audioUrl || null,
        title: title || alt,
        mediaType: isVideo ? 'video' : 'image',
      });
      setFavorited(Boolean(res.favorited));
    } catch {
      setFavorited(!optimistic);
    } finally {
      setFavPending(false);
    }
  }

  if (hidden && size !== 'preview') {
    return (
      <button
        type="button"
        onClick={e => {
          e.stopPropagation();
          setHidden(false);
        }}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] text-[#A1A1AA] hover:text-white cursor-pointer transition-colors"
      >
        <Eye className="w-3.5 h-3.5" />
        <span>إظهار الملصق</span>
      </button>
    );
  }

  return (
    <motion.div
      onClick={e => {
        e.stopPropagation();
        if (hasSound) toggleSound(e);
        else onImageClick?.();
      }}
      whileHover={{ scale: size === 'preview' ? 1.02 : 1.03 }}
      animate={soundOn && !isVideo ? { scale: [1, 1.05, 0.98, 1.02, 1] } : undefined}
      transition={{ duration: 0.6, repeat: soundOn && !isVideo ? Infinity : 0 }}
      className={`group/stk relative inline-flex items-center justify-center bg-transparent select-none ${
        hasSound ? 'cursor-pointer' : ''
      } ${SIZE_CLASSES[size]} ${className}`}
    >
      {isVideo ? (
        <video
          ref={videoRef}
          src={imageUrl}
          autoPlay
          loop
          playsInline
          muted={!soundOn}
          style={{ filter: 'drop-shadow(0 6px 14px rgba(0, 0, 0, 0.5))' }}
          className="w-full h-full object-cover rounded-[18px] bg-black/20"
        />
      ) : (
        <img
          src={imageUrl}
          alt={alt}
          loading="lazy"
          draggable={false}
          style={{ filter: 'drop-shadow(0 6px 14px rgba(0, 0, 0, 0.5))' }}
          className="w-full h-full object-contain pointer-events-none select-none"
        />
      )}

      {/* Top Sound Toggle Pill (Matches TikTok upper corner audio icon directly on sticker) */}
      {hasSound && (
        <button
          type="button"
          onClick={toggleSound}
          aria-label={soundOn ? 'كتم صوت الملصق' : 'تشغيل صوت الملصق'}
          title={soundOn ? 'كتم الصوت' : 'تشغيل الصوت'}
          className={`absolute top-1 end-1 z-10 flex items-center justify-center rounded-full shadow-md cursor-pointer transition-all ${
            size === 'preview' ? 'w-5 h-5' : 'w-6 h-6'
          } ${
            soundOn
              ? 'bg-[#25F4EE] text-[#081214] scale-105'
              : 'bg-black/70 text-white hover:bg-black/90 border border-white/20'
          }`}
        >
          {soundOn ? (
            <Volume2 className={size === 'preview' ? 'w-3 h-3' : 'w-3.5 h-3.5'} strokeWidth={2.3} />
          ) : (
            <VolumeX className={size === 'preview' ? 'w-3 h-3' : 'w-3.5 h-3.5'} strokeWidth={2.3} />
          )}
        </button>
      )}

      {/* Quick Top-Start Star (Save to Favorites) & Hide Sticker controls on hover/touch */}
      {size !== 'preview' && (
        <div className="opacity-0 group-hover/stk:opacity-100 focus-within:opacity-100 transition-opacity absolute top-1 start-1 z-10 flex items-center gap-1">
          <button
            type="button"
            onClick={e => void toggleFavorite(e)}
            title={favorited ? 'في المفضلة' : 'حفظ في المفضلة'}
            aria-label={favorited ? 'في المفضلة' : 'حفظ في المفضلة'}
            className={`w-6 h-6 rounded-full flex items-center justify-center shadow cursor-pointer transition-colors ${
              favorited
                ? 'bg-[#FACC15] text-black'
                : 'bg-black/70 hover:bg-black/90 text-white border border-white/20'
            }`}
          >
            <Star className={`w-3 h-3 ${favorited ? 'fill-current' : ''}`} strokeWidth={2.2} />
          </button>
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              stopOwnSound();
              setHidden(true);
            }}
            title="إخفاء الملصق"
            aria-label="إخفاء الملصق"
            className="w-6 h-6 rounded-full bg-black/70 hover:bg-black/90 border border-white/20 text-white flex items-center justify-center shadow cursor-pointer"
          >
            <EyeOff className="w-3 h-3" strokeWidth={2.1} />
          </button>
        </div>
      )}
    </motion.div>
  );
}
