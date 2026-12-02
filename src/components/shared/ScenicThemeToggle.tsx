import React, { useRef, useState } from 'react';
import type { Lang } from '../../types';

interface ScenicThemeToggleProps {
  theme: 'dark' | 'oled';
  lang: Lang;
  onChange: (next: 'dark' | 'oled') => void;
}

/**
 * Interactive scenic horizon toggle modeled cleanly with slow liquid glide,
 * concentric halo rings, and click + horizontal pointer-drag support
 * strictly between LM's two appearances ('oled' | 'dark').
 */
export function ScenicThemeToggle({ theme, lang, onChange }: ScenicThemeToggleProps) {
  const isOled = theme === 'oled';
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startProgress: number;
    moved: boolean;
  } | null>(null);
  const [dragProgress, setDragProgress] = useState<number | null>(null);
  const pointerHandledRef = useRef(false);

  // Progress 0 = Left (Pure OLED Night), 1 = Right (Matte Horizon Dark)
  const progress = dragProgress !== null ? dragProgress : isOled ? 0 : 1;

  // Compute physical left pixel travel inside the 144px wide pill (48px inner knob width -> ~88px range)
  const knobTravelPx = progress * 88;
  const darkOpacity = 1 - progress;
  const horizonOpacity = progress;

  function commitTheme(next: 'dark' | 'oled') {
    if (next === theme) return;
    if (typeof document !== 'undefined') {
      document.documentElement.classList.add('lm-theme-animating');
      window.setTimeout(() => {
        document.documentElement.classList.remove('lm-theme-animating');
      }, 860);
    }
    onChange(next);
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events without active pointerId
    }
    dragRef.current = {
      startX: e.clientX,
      startProgress: isOled ? 0 : 1,
      moved: false,
    };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const st = dragRef.current;
    if (!st) return;
    const dx = e.clientX - st.startX;
    if (Math.abs(dx) > 4) st.moved = true;
    const nextP = Math.max(0, Math.min(1, st.startProgress + dx / 88));
    setDragProgress(nextP);
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const st = dragRef.current;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    pointerHandledRef.current = true;
    window.setTimeout(() => {
      pointerHandledRef.current = false;
    }, 80);
    if (!st || !st.moved) {
      setDragProgress(null);
      commitTheme(isOled ? 'dark' : 'oled');
      return;
    }
    const finalP = dragProgress !== null ? dragProgress : st.startProgress;
    setDragProgress(null);
    commitTheme(finalP >= 0.5 ? 'dark' : 'oled');
  }

  function handleClickFallback() {
    if (pointerHandledRef.current) return;
    commitTheme(isOled ? 'dark' : 'oled');
  }

  const transitionStyle =
    dragProgress !== null
      ? 'none'
      : 'transform 820ms cubic-bezier(0.22, 1, 0.36, 1), opacity 780ms cubic-bezier(0.22, 1, 0.36, 1)';

  return (
    <div dir="ltr" className="flex flex-col items-center justify-center gap-2 select-none">
      <div
        ref={trackRef}
        role="switch"
        tabIndex={0}
        aria-checked={isOled}
        aria-label={lang === 'en' ? 'Switch appearance between Pure OLED and Matte Dark' : 'تبديل مظهر المنصة بين الوضعين'}
        data-theme-toggle="scenic"
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            commitTheme(isOled ? 'dark' : 'oled');
          }
        }}
        onClick={handleClickFallback}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          dragRef.current = null;
          setDragProgress(null);
        }}
        className="relative w-[144px] h-[54px] rounded-full bg-[#1C1D24] p-[4px] border border-white/[0.11] shadow-[inset_0_2px_7px_rgba(0,0,0,0.85),0_12px_26px_rgba(0,0,0,0.55)] cursor-grab active:cursor-grabbing touch-none outline-none focus-visible:ring-2 focus-visible:ring-[#25F4EE]/60"
      >
        <div className="relative w-full h-full rounded-full overflow-hidden shadow-[inset_0_1px_8px_rgba(0,0,0,0.55)]">
          {/* Scene 1: Pure OLED Cosmic Night Sky (Thumb Left -> Scene Right) */}
          <div
            style={{ opacity: darkOpacity, transition: transitionStyle }}
            className="absolute inset-0"
          >
            <svg viewBox="0 0 136 46" className="w-full h-full block" preserveAspectRatio="none">
              <defs>
                <linearGradient id="lmNightSky" x1="0" y1="0" x2="1" y2="0.9">
                  <stop offset="0%" stopColor="#1B1830" />
                  <stop offset="52%" stopColor="#352B63" />
                  <stop offset="100%" stopColor="#65499C" />
                </linearGradient>
              </defs>
              <rect width="136" height="46" fill="url(#lmNightSky)" />
              {/* Distant stars */}
              <circle cx="84" cy="11" r="0.8" fill="#FFFFFF" opacity="0.65" />
              <circle cx="96" cy="17" r="0.6" fill="#FFFFFF" opacity="0.5" />
              <circle cx="122" cy="19" r="0.85" fill="#E9D5FF" opacity="0.7" />
              <circle cx="72" cy="15" r="0.65" fill="#FFFFFF" opacity="0.45" />
              <line x1="94" y1="18" x2="105" y2="11" stroke="#FFFFFF" strokeWidth="0.6" strokeOpacity="0.28" strokeLinecap="round" />
              {/* Glowing Crescent Moon */}
              <path
                d="M113 7.5 A5.4 5.4 0 1 0 118.4 14.8 A4.2 4.2 0 1 1 113 7.5 Z"
                fill="#FFFFFF"
                filter="drop-shadow(0 0 3px rgba(255,255,255,0.85))"
              />
              {/* Shadowed Desert Dunes */}
              <path d="M44 46 C64 25, 86 22, 114 35 C124 39, 132 38, 136 41 L136 46 Z" fill="#231B45" />
              <path d="M62 46 C80 35, 100 32, 136 44 L136 46 Z" fill="#171130" />
            </svg>
          </div>

          {/* Scene 2: Matte Horizon Warm Dunes (Thumb Right -> Scene Left) */}
          <div
            style={{ opacity: horizonOpacity, transition: transitionStyle }}
            className="absolute inset-0"
          >
            <svg viewBox="0 0 136 46" className="w-full h-full block" preserveAspectRatio="none">
              <defs>
                <linearGradient id="lmHorizonSky" x1="0" y1="0" x2="1" y2="0.85">
                  <stop offset="0%" stopColor="#FBE5E3" />
                  <stop offset="48%" stopColor="#EE9B99" />
                  <stop offset="100%" stopColor="#AE476B" />
                </linearGradient>
              </defs>
              <rect width="136" height="46" fill="url(#lmHorizonSky)" />
              {/* Soft Drifting Clouds */}
              <path d="M18 17 C18 14, 21 12, 24 13 C26 10, 31 11, 32 14 C34 14, 36 16, 35 18 L18 18 Z" fill="#FFFFFF" opacity="0.52" />
              <path d="M52 14 C52 12, 54 10.5, 56 11 C57.5 9, 61 9.5, 62 12 C63.5 12, 65 13.5, 64 15 L52 15 Z" fill="#FFFFFF" opacity="0.38" />
              {/* Warm Sunset Dunes */}
              <path d="M-2 46 C22 21, 38 15, 62 28 C82 38, 96 42, 112 46 Z" fill="#D55770" />
              <path d="M-2 46 C14 33, 30 29, 54 41 C65 44, 72 45, 84 46 Z" fill="#9E2B57" />
              <path d="M8 46 C20 39, 34 38, 46 46 Z" fill="#731941" />
            </svg>
          </div>

          {/* Concentric Luminous Ripples Gliding Directly Behind the Circular Knob */}
          <div
            style={{
              transform: `translate3d(${knobTravelPx}px, 0, 0)`,
              transition: transitionStyle,
            }}
            className="pointer-events-none absolute top-[1px] left-[1px] w-[44px] h-[44px] flex items-center justify-center"
          >
            <span className="absolute w-[112px] h-[112px] rounded-full bg-white/[0.08]" />
            <span className="absolute w-[84px] h-[84px] rounded-full bg-white/[0.11]" />
            <span className="absolute w-[62px] h-[62px] rounded-full bg-white/[0.15]" />

            {/* Circular Matte-Dark Obsidian Thumb */}
            <span className="relative w-[44px] h-[44px] rounded-full bg-gradient-to-b from-[#23252C] to-[#121318] border border-white/[0.16] shadow-[0_4px_14px_rgba(0,0,0,0.72),inset_0_1px_1px_rgba(255,255,255,0.18)]" />
          </div>
        </div>
      </div>

      <span className="text-[11px] font-semibold tracking-wide text-[#B4B4BE]">
        {isOled
          ? lang === 'en'
            ? 'Pure OLED'
            : 'أسود OLED'
          : lang === 'en'
            ? 'Matte Dark'
            : 'داكن مطفي'}
      </span>
    </div>
  );
}
