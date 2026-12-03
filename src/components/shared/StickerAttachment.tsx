import React, { useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { motion } from 'framer-motion';

export type StickerDisplaySize = 'preview' | 'comment' | 'post' | 'chat';

const SIZE_CLASSES: Record<StickerDisplaySize, string> = {
  preview: 'w-[54px] h-[54px]',
  comment: 'w-[108px] h-[108px] sm:w-[122px] sm:h-[122px]',
  post: 'w-[144px] h-[144px] sm:w-[164px] sm:h-[164px]',
  chat: 'w-[144px] h-[144px] sm:w-[168px] sm:h-[168px]',
};

let activeStickerAudioEl: HTMLAudioElement | null = null;
let stopActiveStickerCb: (() => void) | null = null;

/**
 * Renders any custom or pack sticker in native WhatsApp/TikTok frameless proportions
 * with optional one-tap sound playback when `audioUrl` is attached.
 */
export function StickerAttachment({
  imageUrl,
  audioUrl,
  alt = 'ملصق',
  size = 'comment',
  className = '',
  onImageClick,
}: {
  imageUrl: string;
  audioUrl?: string | null;
  alt?: string;
  size?: StickerDisplaySize;
  className?: string;
  onImageClick?: () => void;
}) {
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        if (activeStickerAudioEl === audioRef.current) {
          activeStickerAudioEl = null;
          stopActiveStickerCb = null;
        }
      }
    };
  }, []);

  function handleTap(e: React.MouseEvent) {
    e.stopPropagation();
    if (!audioUrl) {
      onImageClick?.();
      return;
    }

    if (playing && audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      setPlaying(false);
      return;
    }

    if (activeStickerAudioEl && activeStickerAudioEl !== audioRef.current) {
      activeStickerAudioEl.pause();
      activeStickerAudioEl.currentTime = 0;
      stopActiveStickerCb?.();
    }

    const audio = audioRef.current || new Audio(audioUrl);
    audioRef.current = audio;
    audio.src = audioUrl;
    audio.onended = () => setPlaying(false);
    audio.onerror = () => setPlaying(false);
    activeStickerAudioEl = audio;
    stopActiveStickerCb = () => setPlaying(false);
    setPlaying(true);
    void audio.play().catch(() => setPlaying(false));
  }

  return (
    <motion.button
      type="button"
      onClick={handleTap}
      whileHover={{ scale: 1.04 }}
      whileTap={{ scale: 0.94 }}
      animate={playing ? { scale: [1, 1.06, 0.98, 1.03, 1], rotate: [-1.5, 1.5, -1, 0] } : undefined}
      transition={playing ? { duration: 0.65, repeat: Infinity } : { type: 'spring', stiffness: 420, damping: 24 }}
      aria-label={audioUrl ? 'تشغيل صوت الملصق' : alt}
      className={`relative inline-flex items-center justify-center bg-transparent border-0 p-0 cursor-pointer select-none ${SIZE_CLASSES[size]} ${className}`}
    >
      <img
        src={imageUrl}
        alt={alt}
        loading="lazy"
        draggable={false}
        style={{ filter: 'drop-shadow(0 6px 14px rgba(0, 0, 0, 0.48))' }}
        className="w-full h-full object-contain pointer-events-none select-none"
      />
      {audioUrl && (
        <span
          className={`pointer-events-none absolute -bottom-0.5 -end-0.5 flex items-center justify-center rounded-full shadow-lg transition-all ${
            size === 'preview' ? 'w-4.5 h-4.5' : 'w-6 h-6'
          } ${
            playing
              ? 'bg-[#25F4EE] text-[#081214] scale-110'
              : 'bg-black/75 text-white border border-white/25'
          }`}
        >
          <Volume2 className={size === 'preview' ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'} strokeWidth={2.3} />
        </span>
      )}
    </motion.button>
  );
}
