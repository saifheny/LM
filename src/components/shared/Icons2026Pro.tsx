import React, { useId } from 'react';

interface NavIconProps {
  active?: boolean;
  className?: string;
}

/**
 * 2026 Luminous Jewel-Toned Duotone Icon System
 * - Every SVG uses a unique React useId() gradient ID so display:none duplicates NEVER break url(#...)!
 * - Active icons pair a vivid translucent jewel core with a bright luminous outer silhouette stroke
 *   so outer shapes pop cleanly against pitch-black (#000000) and obsidian (#0A0A0C) surfaces!
 * - ZERO electric blue on AI or voice icons!
 */
export function NavCommunityIcon({ active, className = 'w-[22px] h-[22px]' }: NavIconProps) {
  const gid = `comm_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="50%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#FB7185" />
        </linearGradient>
      </defs>
      <rect
        x="3"
        y="3"
        width="8.5"
        height="11"
        rx="3.2"
        fill={active ? `url(#${gid})` : 'none'}
        fillOpacity={active ? '0.28' : '0'}
        stroke={active ? `url(#${gid})` : 'currentColor'}
        strokeWidth="1.8"
      />
      <rect
        x="13.5"
        y="3"
        width="7.5"
        height="7.5"
        rx="3"
        fill={active ? '#FBBF24' : 'none'}
        fillOpacity={active ? '0.92' : '0'}
        stroke={active ? '#FDE68A' : 'currentColor'}
        strokeWidth={active ? '1.3' : '1.8'}
      />
      <rect
        x="3"
        y="16"
        width="8.5"
        height="5"
        rx="2.5"
        fill={active ? '#FB7185' : 'none'}
        fillOpacity={active ? '0.92' : '0'}
        stroke={active ? '#FECDD3' : 'currentColor'}
        strokeWidth={active ? '1.3' : '1.8'}
      />
      <rect
        x="13.5"
        y="12.5"
        width="7.5"
        height="8.5"
        rx="3"
        fill={active ? `url(#${gid})` : 'none'}
        fillOpacity={active ? '0.28' : '0'}
        stroke={active ? `url(#${gid})` : 'currentColor'}
        strokeWidth="1.8"
      />
    </svg>
  );
}

/** Pulse ("نبض") Short Video 2026 Sculpted Icon — Crimson-Rose Outer Frame + Luminous Core Play Glyph */
export function NavPulseIcon({ active, className = 'w-[22px] h-[22px]' }: NavIconProps) {
  const gid = `pulse_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF2D55" />
          <stop offset="55%" stopColor="#FB7185" />
          <stop offset="100%" stopColor="#FBBF24" />
        </linearGradient>
      </defs>
      <rect
        x="3.2"
        y="3.2"
        width="17.6"
        height="17.6"
        rx="5.6"
        fill={active ? `url(#${gid})` : 'none'}
        fillOpacity={active ? '0.24' : '0'}
        stroke={active ? `url(#${gid})` : 'currentColor'}
        strokeWidth="1.85"
      />
      <path
        d="M9.65 9.12C9.65 8.42 10.42 7.98 11.02 8.34L15.46 11.02C16.04 11.37 16.04 12.21 15.46 12.56L11.02 15.24C10.42 15.6 9.65 15.16 9.65 14.46V9.12Z"
        fill={active ? '#FFFFFF' : 'currentColor'}
      />
    </svg>
  );
}

/** Live ("مباشر") 2026 Signal Core Icon — Ruby Core + Vivid Orange-Amber Outer Signal Arcs */
export function NavLiveIcon({ active, className = 'w-[22px] h-[22px]' }: NavIconProps) {
  const gid = `live_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="4" y1="5" x2="20" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF3B30" />
          <stop offset="55%" stopColor="#F97316" />
          <stop offset="100%" stopColor="#FBBF24" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r={active ? '3.4' : '2.7'} fill={active ? '#FF3B30' : 'currentColor'} />
      <path d="M7.8 8.2A6 6 0 0 0 7.8 15.8" stroke={active ? `url(#${gid})` : 'currentColor'} strokeWidth="1.9" strokeLinecap="round" />
      <path d="M16.2 8.2A6 6 0 0 1 16.2 15.8" stroke={active ? `url(#${gid})` : 'currentColor'} strokeWidth="1.9" strokeLinecap="round" />
      <path d="M4.8 5.4A9.8 9.8 0 0 0 4.8 18.6" stroke={active ? '#FBBF24' : 'currentColor'} strokeWidth="1.75" strokeLinecap="round" opacity={active ? '0.95' : '0.55'} />
      <path d="M19.2 5.4A9.8 9.8 0 0 1 19.2 18.6" stroke={active ? '#FBBF24' : 'currentColor'} strokeWidth="1.75" strokeLinecap="round" opacity={active ? '0.95' : '0.55'} />
    </svg>
  );
}

/** Chat ("الدردشة") 2026 Sculpted Speech Squircle — Luminous Mint-Emerald Rim + Glowing White/Mint Dots */
export function NavChatIcon({ active, className = 'w-[22px] h-[22px]' }: NavIconProps) {
  const gid = `chat_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A7F3D0" />
          <stop offset="45%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>
      </defs>
      <path
        d="M12 3.3C6.9 3.3 2.9 6.95 2.9 11.5C2.9 13.95 4.05 16.1 5.9 17.65L4.55 20.9L8.45 19.65C9.55 19.95 10.75 20.15 12 20.15C17.1 20.15 21.1 16.5 21.1 11.5C21.1 6.95 17.1 3.3 12 3.3Z"
        fill={active ? `url(#${gid})` : 'none'}
        fillOpacity={active ? '0.24' : '0'}
        stroke={active ? `url(#${gid})` : 'currentColor'}
        strokeWidth="1.85"
        strokeLinejoin="round"
      />
      <circle cx="8.6" cy="11.7" r="1.25" fill={active ? '#ECFDF5' : 'currentColor'} />
      <circle cx="12" cy="11.7" r="1.25" fill={active ? '#6EE7B7' : 'currentColor'} />
      <circle cx="15.4" cy="11.7" r="1.25" fill={active ? '#ECFDF5' : 'currentColor'} />
    </svg>
  );
}

/** AI 2026 Neural Star Emblem — Luminous Pearl-White & Champagne-Gold (ZERO Blue!) */
export function NavAiIcon({ active, className = 'w-[22px] h-[22px]' }: NavIconProps) {
  const gid = `ai_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#FDE68A" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      <path
        d="M11.5 3C12.2 7.9 15.1 10.8 20 11.5C15.1 12.2 12.2 15.1 11.5 20C10.8 15.1 7.9 12.2 3 11.5C7.9 10.8 10.8 7.9 11.5 3Z"
        fill={active ? `url(#${gid})` : 'none'}
        fillOpacity={active ? '0.32' : '0'}
        stroke={active ? `url(#${gid})` : 'currentColor'}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M18.8 3.2C19 4.7 19.8 5.5 21.3 5.7C19.8 5.9 19 6.7 18.8 8.2C18.6 6.7 17.8 5.9 16.3 5.7C17.8 5.5 18.6 4.7 18.8 3.2Z"
        fill={active ? '#FEF3C7' : 'currentColor'}
      />
    </svg>
  );
}

/** 2026 Sculpted Portrait Studio Glyph (Replaces generic Lucide Camera on Avatar Edit!) */
export function PortraitStudioIcon({ className = 'w-4 h-4' }: { className?: string }) {
  const gid = `portrait_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="50%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#FB7185" />
        </linearGradient>
      </defs>
      <path d="M4 8.5V6.5C4 5.1 5.1 4 6.5 4H8.5" stroke={`url(#${gid})`} strokeWidth="2" strokeLinecap="round" />
      <path d="M15.5 4H17.5C18.9 4 20 5.1 20 6.5V8.5" stroke={`url(#${gid})`} strokeWidth="2" strokeLinecap="round" />
      <path d="M20 15.5V17.5C20 18.9 18.9 20 17.5 20H15.5" stroke={`url(#${gid})`} strokeWidth="2" strokeLinecap="round" />
      <path d="M8.5 20H6.5C5.1 20 4 18.9 4 17.5V15.5" stroke={`url(#${gid})`} strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="10.2" r="2.7" fill={`url(#${gid})`} />
      <path d="M8.2 16.5C8.9 14.7 10.3 13.8 12 13.8C13.7 13.8 15.1 14.7 15.8 16.5" stroke={`url(#${gid})`} strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

/** 2026 Editorial Cover Canvas Icon */
export function CoverCanvasIcon({ className = 'w-4 h-4' }: { className?: string }) {
  const gid = `cover_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="3" y1="4" x2="21" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6EE7B7" />
          <stop offset="100%" stopColor="#FBBF24" />
        </linearGradient>
      </defs>
      <rect x="3" y="4.5" width="18" height="15" rx="4" stroke={`url(#${gid})`} strokeWidth="1.8" fill={`url(#${gid})`} fillOpacity="0.18" />
      <circle cx="8.5" cy="9.5" r="1.6" fill="#FDE68A" />
      <path d="M4.8 17.2L9.4 12.7C10.1 12 11.2 12 11.9 12.7L14.2 15L16.3 13C17 12.3 18.1 12.3 18.8 13L20.2 14.5" stroke={`url(#${gid})`} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 2026 Precision Calligraphic Stylus Edit Icon */
export function StylusEditIcon({ className = 'w-4 h-4' }: { className?: string }) {
  const gid = `stylus_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF3C7" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      <path
        d="M15.8 4.4L19.6 8.2L9.4 18.4L4.5 19.5L5.6 14.6L15.8 4.4Z"
        fill={`url(#${gid})`}
        fillOpacity="0.24"
        stroke={`url(#${gid})`}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M13.5 6.7L17.3 10.5" stroke={`url(#${gid})`} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/** 2026 Futuristic Remove Emblem (Replaces Ugly Trash Can Icon Everywhere!) */
export function RemoveCrossIcon({ className = 'w-4 h-4' }: { className?: string }) {
  const gid = `remove_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDA4AF" />
          <stop offset="100%" stopColor="#EF4444" />
        </linearGradient>
      </defs>
      <rect x="3.5" y="3.5" width="17" height="17" rx="6" fill={`url(#${gid})`} fillOpacity="0.2" stroke={`url(#${gid})`} strokeWidth="1.75" />
      <path d="M9.2 9.2L14.8 14.8M14.8 9.2L9.2 14.8" stroke="#FFE4E6" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** 2026 Sculpted Jewel Notification Bell */
export function NavBellIcon({ active, className = 'w-[20px] h-[20px]' }: NavIconProps) {
  const gid = `bell_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="5" y1="3" x2="19" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="55%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#FB7185" />
        </linearGradient>
      </defs>
      <path
        d="M18 10A6 6 0 0 0 6 10C6 15.2 4 17 4 17H20C20 17 18 15.2 18 10Z"
        fill={active ? `url(#${gid})` : 'none'}
        fillOpacity={active ? '0.28' : '0'}
        stroke={active ? `url(#${gid})` : 'currentColor'}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M10 20A2.2 2.2 0 0 0 14 20" stroke={active ? '#FDA4AF' : 'currentColor'} strokeWidth="1.85" strokeLinecap="round" />
    </svg>
  );
}

/** Sleek 2026 Organic Curved Translucent Play Glyph for Pulse Videos */
export function PulsePlayGlyph({ className = 'w-16 h-16' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className}>
      <path
        d="M22.5 15.8C22.5 12.4 26.2 10.3 29.1 12.1L51.3 25.8C54 27.5 54 31.5 51.3 33.2L29.1 46.9C26.2 48.7 22.5 46.6 22.5 43.2V15.8Z"
        fill="rgba(255,255,255,0.62)"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1.5"
      />
    </svg>
  );
}

/** Authentic Telegram-Style Circular Video Message Camera Icon */
export function TelegramVideoNoteIcon({ className = 'w-[19px] h-[19px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <rect x="3" y="4.5" width="18" height="15" rx="5.2" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="3.4" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="17.2" cy="8.2" r="1" fill="currentColor" />
    </svg>
  );
}

function ShareIconCopy() {
  const gid = `sp_copy_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 48 48" className="w-full h-full block" fill="none">
      <defs>
        <linearGradient id={gid} x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2A2E39" />
          <stop offset="100%" stopColor="#14161D" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="24" fill={`url(#${gid})`} />
      <rect x="0.75" y="0.75" width="46.5" height="46.5" rx="23.25" stroke="#FFFFFF" strokeOpacity="0.16" strokeWidth="1.5" />
      <path d="M21.4 26.6a5.1 5.1 0 0 0 7.22.15l3.2-3.2a5.1 5.1 0 0 0-7.21-7.21l-1.55 1.55" stroke="#25F4EE" strokeWidth="2.7" strokeLinecap="round" />
      <path d="M26.6 21.4a5.1 5.1 0 0 0-7.22-.15l-3.2 3.2a5.1 5.1 0 1 0 7.21 7.21l1.55-1.55" stroke="#FFFFFF" strokeWidth="2.7" strokeLinecap="round" />
    </svg>
  );
}

function ShareIconWhatsapp() {
  const gid = `sp_wa_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 48 48" className="w-full h-full block" fill="none">
      <defs>
        <linearGradient id={gid} x1="10" y1="4" x2="38" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#5FF281" />
          <stop offset="55%" stopColor="#25D366" />
          <stop offset="100%" stopColor="#129E48" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="24" fill={`url(#${gid})`} />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M24.1 11.4C17.1 11.4 11.5 17 11.5 23.9C11.5 26.35 12.2 28.65 13.45 30.6L11.75 36.6L17.95 34.95C19.8 35.95 21.9 36.5 24.1 36.5C31.05 36.5 36.65 30.85 36.65 23.95C36.65 17.05 31.05 11.4 24.1 11.4ZM24.1 33.9C22.15 33.9 20.25 33.35 18.65 32.35L18.25 32.1L14.95 33L15.85 29.75L15.6 29.35C14.5 27.7 13.95 25.8 13.95 23.9C13.95 18.35 18.5 13.85 24.1 13.85C29.65 13.85 34.2 18.35 34.2 23.9C34.2 29.45 29.65 33.9 24.1 33.9ZM29.75 26.35C29.45 26.2 27.95 25.45 27.65 25.35C27.35 25.25 27.15 25.2 26.95 25.5C26.75 25.8 26.15 26.5 25.95 26.75C25.75 26.95 25.6 27 25.3 26.85C25 26.7 24.05 26.4 22.9 25.35C22 24.55 21.4 23.55 21.2 23.25C21.05 22.95 21.18 22.8 21.33 22.65C21.46 22.52 21.63 22.3 21.78 22.13C21.93 21.95 21.98 21.82 22.08 21.62C22.18 21.42 22.13 21.25 22.05 21.1C21.98 20.95 21.38 19.45 21.13 18.85C20.88 18.28 20.63 18.35 20.43 18.35H19.83C19.63 18.35 19.3 18.42 19.03 18.72C18.76 19.02 18 19.72 18 21.18C18 22.64 19.05 24.05 19.2 24.25C19.35 24.45 21.3 27.45 24.3 28.75C26.75 29.8 27.3 29.6 27.85 29.55C28.4 29.5 29.65 28.82 29.9 28.12C30.15 27.42 30.15 26.82 30.08 26.7C30 26.58 29.85 26.45 29.75 26.35Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function ShareIconTelegram() {
  const gid = `sp_tg_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 48 48" className="w-full h-full block" fill="none">
      <defs>
        <linearGradient id={gid} x1="24" y1="0" x2="24" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#42B9F5" />
          <stop offset="100%" stopColor="#1B8ED1" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="24" fill={`url(#${gid})`} />
      <path d="M35.1 14.3L11.7 23.3C10.65 23.7 10.7 25.15 11.75 25.5L17.6 27.35L31.1 18.85C31.6 18.54 32.05 19.2 31.62 19.6L20.7 29.45L20.28 34.95C20.28 35.62 21.05 35.95 21.55 35.48L24.95 32.2L30.72 36.45C31.66 37.12 32.98 36.6 33.24 35.46L36.8 15.95C37.05 14.62 36.22 13.86 35.1 14.3Z" fill="#FFFFFF" />
      <path d="M17.6 27.35L20.28 34.95L20.7 29.45L31.62 19.6L17.6 27.35Z" fill="#C7E4F8" />
    </svg>
  );
}

function ShareIconInstagram() {
  const gid = `sp_ig_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 48 48" className="w-full h-full block" fill="none">
      <defs>
        <radialGradient id={gid} cx="13" cy="43" r="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFDC80" />
          <stop offset="25%" stopColor="#FCAF45" />
          <stop offset="52%" stopColor="#F56040" />
          <stop offset="76%" stopColor="#D62976" />
          <stop offset="100%" stopColor="#4F5BD5" />
        </radialGradient>
      </defs>
      <rect width="48" height="48" rx="24" fill={`url(#${gid})`} />
      <rect x="13" y="13" width="22" height="22" rx="6.6" stroke="#FFFFFF" strokeWidth="2.5" />
      <circle cx="24" cy="24" r="5.3" stroke="#FFFFFF" strokeWidth="2.5" />
      <circle cx="30.8" cy="17.2" r="1.55" fill="#FFFFFF" />
    </svg>
  );
}

function ShareIconX() {
  const gid = `sp_x_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 48 48" className="w-full h-full block" fill="none">
      <defs>
        <linearGradient id={gid} x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#23252F" />
          <stop offset="100%" stopColor="#090A0D" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="24" fill={`url(#${gid})`} />
      <rect x="0.75" y="0.75" width="46.5" height="46.5" rx="23.25" stroke="#FFFFFF" strokeOpacity="0.2" strokeWidth="1.5" />
      <path d="M29.8 14.5H33.4L25.55 23.45L34.75 35.5H27.5L21.85 28.1L15.35 35.5H11.75L20.15 25.9L11.3 14.5H18.75L23.85 21.25L29.8 14.5ZM28.55 33.35H30.55L17.6 16.55H15.45L28.55 33.35Z" fill="#FFFFFF" />
    </svg>
  );
}

function ShareIconFacebook() {
  const gid = `sp_fb_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 48 48" className="w-full h-full block" fill="none">
      <defs>
        <linearGradient id={gid} x1="24" y1="0" x2="24" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2592FF" />
          <stop offset="100%" stopColor="#0859DC" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="24" fill={`url(#${gid})`} />
      <path d="M26.4 39V26.6H30.6L31.3 21.6H26.4V18.45C26.4 17.02 26.8 16.05 28.85 16.05H31.45V11.6C31 11.53 29.45 11.4 27.68 11.4C23.95 11.4 21.4 13.68 21.4 17.85V21.6H17.2V26.6H21.4V39H26.4Z" fill="#FFFFFF" />
    </svg>
  );
}

function ShareIconSms() {
  const gid = `sp_sms_${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 48 48" className="w-full h-full block" fill="none">
      <defs>
        <linearGradient id={gid} x1="8" y1="4" x2="40" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4CE8A7" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="24" fill={`url(#${gid})`} />
      <path d="M24 12.8C16.7 12.8 11.4 17.55 11.4 23.55C11.4 26.8 13.05 29.7 15.68 31.65L13.95 36L19.45 34.2C20.9 34.62 22.42 34.85 24 34.85C31.3 34.85 36.6 30.1 36.6 23.55C36.6 17.55 31.3 12.8 24 12.8Z" fill="#FFFFFF" />
      <circle cx="19.2" cy="23.7" r="1.75" fill="#059669" />
      <circle cx="24" cy="23.7" r="1.75" fill="#059669" />
      <circle cx="28.8" cy="23.7" r="1.75" fill="#059669" />
    </svg>
  );
}

/** Flagship 2026 Multi-Layer Full-Bleed Vector Social Brand Medallions (Scoped useId -> NEVER vanishes in responsive duplicates!) */
export const SharePlatformIcons = {
  copy: <ShareIconCopy />,
  whatsapp: <ShareIconWhatsapp />,
  telegram: <ShareIconTelegram />,
  instagram: <ShareIconInstagram />,
  x: <ShareIconX />,
  facebook: <ShareIconFacebook />,
  sms: <ShareIconSms />,
};
