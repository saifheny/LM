import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';

const VOLUME_STORAGE_KEY = 'lm_media_volume';

export function readSavedMediaVolume(fallback = 0.85): number {
  try {
    const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw === null) return fallback;
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 0 && num <= 1) return num;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export function saveMediaVolume(val: number): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(val) ? val : 0.85));
  try {
    localStorage.setItem(VOLUME_STORAGE_KEY, String(Math.round(clamped * 100) / 100));
  } catch {
    // ignore storage errors
  }
  return clamped;
}

interface VolumeOrbControlProps {
  muted: boolean;
  volume: number;
  onToggleMute: () => void;
  onVolumeChange: (nextVolume: number) => void;
  popoverSide?: 'end' | 'start';
  inlineFlow?: boolean;
  onSliderOpenChange?: (open: boolean) => void;
  className?: string;
}

/**
 * Interactive top audio control:
 * - Short tap toggles mute/unmute cleanly.
 * - Long press (~260ms) smoothly reveals a light translucent side volume slider.
 * - When inlineFlow=true, expands inside header flex row so adjacent tabs glide aside without overlap.
 */
export function VolumeOrbControl({
  muted,
  volume,
  onToggleMute,
  onVolumeChange,
  popoverSide = 'end',
  inlineFlow = false,
  onSliderOpenChange,
  className = '',
}: VolumeOrbControlProps) {
  const [sliderOpen, setSliderOpenState] = useState(false);
  const setSliderOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setSliderOpenState(prev => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        onSliderOpenChange?.(resolved);
        return resolved;
      });
    },
    [onSliderOpenChange]
  );
  const [dragging, setDragging] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const idleCloseTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const resetAutoHide = useCallback(() => {
    if (idleCloseTimerRef.current !== null) {
      window.clearTimeout(idleCloseTimerRef.current);
    }
    idleCloseTimerRef.current = window.setTimeout(() => {
      setSliderOpen(false);
    }, 3800);
  }, []);

  useEffect(() => {
    if (!sliderOpen || dragging) {
      if (idleCloseTimerRef.current !== null) {
        window.clearTimeout(idleCloseTimerRef.current);
        idleCloseTimerRef.current = null;
      }
      return;
    }
    resetAutoHide();
    const handleOutside = (ev: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setSliderOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside, true);
    return () => {
      window.removeEventListener('pointerdown', handleOutside, true);
    };
  }, [sliderOpen, dragging, resetAutoHide]);

  useEffect(() => {
    return () => {
      clearLongPressTimer();
      if (idleCloseTimerRef.current !== null) window.clearTimeout(idleCloseTimerRef.current);
    };
  }, []);

  const effectiveVolume = muted ? 0 : volume;
  const pct = Math.round(effectiveVolume * 100);

  const updateVolumeFromClientX = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      // Track is dir="ltr" left=0% right=100%
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const snapped = ratio <= 0.03 ? 0 : Math.round(ratio * 100) / 100;
      onVolumeChange(snapped);
      resetAutoHide();
    },
    [onVolumeChange, resetAutoHide]
  );

  const handleBtnPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    longPressFiredRef.current = false;
    pressOriginRef.current = { x: e.clientX, y: e.clientY };
    clearLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressFiredRef.current = true;
      setSliderOpen(true);
      resetAutoHide();
    }, 260);
  };

  const handleBtnPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!pressOriginRef.current || longPressFiredRef.current) return;
    const dx = Math.abs(e.clientX - pressOriginRef.current.x);
    const dy = Math.abs(e.clientY - pressOriginRef.current.y);
    if (dx > 12 || dy > 12) {
      clearLongPressTimer();
    }
  };

  const handleBtnPointerUpOrCancel = () => {
    clearLongPressTimer();
    pressOriginRef.current = null;
  };

  const handleBtnClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      return;
    }
    onToggleMute();
    if (sliderOpen) resetAutoHide();
  };

  const VolumeIcon = muted || effectiveVolume <= 0.01 ? VolumeX : effectiveVolume < 0.45 ? Volume1 : Volume2;

  return (
    <div
      ref={rootRef}
      onClick={e => e.stopPropagation()}
      onPointerDown={e => e.stopPropagation()}
      className={`pointer-events-auto relative inline-flex items-center select-none ${className}`}
    >
      <button
        type="button"
        onPointerDown={handleBtnPointerDown}
        onPointerMove={handleBtnPointerMove}
        onPointerUp={handleBtnPointerUpOrCancel}
        onPointerCancel={handleBtnPointerUpOrCancel}
        onContextMenu={e => {
          e.preventDefault();
          setSliderOpen(true);
          resetAutoHide();
        }}
        onClick={handleBtnClick}
        aria-label={muted ? 'تشغيل الصوت (اضغط مطولاً لضبط مستوى الصوت)' : 'كتم الصوت (اضغط مطولاً لضبط مستوى الصوت)'}
        title="ضغطة: كتم/تشغيل · ضغطة مطولة: مستوى الصوت"
        className={`p-1.5 text-white/90 hover:text-white flex items-center justify-center cursor-pointer drop-shadow-[0_1px_5px_rgba(0,0,0,0.95)] transition-transform ${
          sliderOpen ? 'scale-110 text-white' : 'active:scale-95'
        }`}
      >
        <VolumeIcon className="w-5 h-5" />
      </button>

      <AnimatePresence>
        {sliderOpen && (
          <motion.div
            initial={inlineFlow ? { width: 0, opacity: 0 } : { opacity: 0, scale: 0.84, x: popoverSide === 'end' ? -10 : 10 }}
            animate={inlineFlow ? { width: 128, opacity: 1 } : { opacity: 1, scale: 1, x: 0 }}
            exit={inlineFlow ? { width: 0, opacity: 0 } : { opacity: 0, scale: 0.86, x: popoverSide === 'end' ? -8 : 8 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30, mass: 0.72 }}
            className={`${
              inlineFlow
                ? 'relative ms-1.5 overflow-hidden shrink-0'
                : `absolute top-1/2 -translate-y-1/2 ${popoverSide === 'end' ? 'start-full ms-2' : 'end-full me-2'} z-50`
            } h-8 px-2.5 rounded-full bg-white/[0.11] backdrop-blur-xl border border-white/[0.16] flex items-center gap-2`}
          >
            <div
              ref={trackRef}
              dir="ltr"
              role="slider"
              aria-label="مستوى الصوت"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              tabIndex={0}
              onPointerDown={e => {
                e.stopPropagation();
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore synthetic/non-capturable pointer events
                }
                setDragging(true);
                updateVolumeFromClientX(e.clientX);
              }}
              onPointerMove={e => {
                if (!dragging) return;
                e.stopPropagation();
                updateVolumeFromClientX(e.clientX);
              }}
              onPointerUp={e => {
                e.stopPropagation();
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                setDragging(false);
                resetAutoHide();
              }}
              onPointerCancel={() => {
                setDragging(false);
                resetAutoHide();
              }}
              onKeyDown={e => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  onVolumeChange(Math.min(1, volume + 0.1));
                  resetAutoHide();
                } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                  e.preventDefault();
                  onVolumeChange(Math.max(0, volume - 0.1));
                  resetAutoHide();
                }
              }}
              className={`relative ${inlineFlow ? 'w-[76px]' : 'w-24 sm:w-28'} h-7 flex items-center cursor-pointer touch-none`}
            >
              <div className="w-full h-1.5 rounded-full bg-white/25 overflow-hidden relative">
                <div
                  style={{ width: `${pct}%` }}
                  className="h-full rounded-full bg-white/95 transition-[width] duration-75"
                />
              </div>
              <div
                style={{ left: `calc(${pct}% - 6px)` }}
                className={`absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white shadow-sm transition-transform ${
                  dragging ? 'scale-125' : 'scale-100'
                }`}
              />
            </div>

            <span className="font-mono-num text-[10px] font-semibold text-white/95 w-7 text-center shrink-0">
              {pct}%
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
