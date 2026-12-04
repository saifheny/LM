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

/**
 * 2026 Interlocking Multi-Layered Vector Cluster for Stickers & Unified Composer
 * Overlapping tilted rose card + translucent cyan peeled sticker + champagne spark (zero outer glow)
 */
export function StickerCluster2026Icon({ className = 'w-6 h-6' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gA = `stk_a_${uid}`;
  const gB = `stk_b_${uid}`;
  const gC = `stk_c_${uid}`;
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className}>
      <defs>
        <linearGradient id={gA} x1="2" y1="4" x2="18" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF5E84" />
          <stop offset="100%" stopColor="#FE2C55" />
        </linearGradient>
        <linearGradient id={gB} x1="10" y1="6" x2="26" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67FFF9" />
          <stop offset="100%" stopColor="#06B6D4" />
        </linearGradient>
        <linearGradient id={gC} x1="17" y1="2" x2="26" y2="11" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      {/* Back tilted rounded media frame */}
      <rect
        x="3.2"
        y="6.2"
        width="14.2"
        height="15.2"
        rx="4.6"
        transform="rotate(-9 10.3 13.8)"
        fill={`url(#${gA})`}
        fillOpacity="0.34"
        stroke={`url(#${gA})`}
        strokeWidth="1.6"
      />
      {/* Interlocking foreground translucent sticker sheet with curled bottom-right corner */}
      <path
        d="M11.6 7.4C11.6 5.95 12.78 4.8 14.22 4.8H21.2C22.65 4.8 23.8 5.95 23.8 7.4V16.6L18.4 22H14.22C12.78 22 11.6 20.85 11.6 19.4V7.4Z"
        fill="#131620"
        fillOpacity="0.82"
        stroke={`url(#${gB})`}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M11.6 7.4C11.6 5.95 12.78 4.8 14.22 4.8H21.2C22.65 4.8 23.8 5.95 23.8 7.4V16.6L18.4 22H14.22C12.78 22 11.6 20.85 11.6 19.4V7.4Z"
        fill={`url(#${gB})`}
        fillOpacity="0.22"
      />
      {/* Curled peel fold */}
      <path
        d="M18.4 22V17.9C18.4 17.18 18.98 16.6 19.7 16.6H23.8L18.4 22Z"
        fill={`url(#${gB})`}
      />
      {/* Interlocked interior smile arc */}
      <circle cx="15.3" cy="11.2" r="1.05" fill="#E0FFFE" />
      <circle cx="19.9" cy="11.2" r="1.05" fill="#E0FFFE" />
      <path d="M15.4 14.1C16.5 15.35 18.7 15.35 19.8 14.1" stroke="#E0FFFE" strokeWidth="1.45" strokeLinecap="round" />
      {/* Interlocking 4-point spark gem overlapping the corner */}
      <path
        d="M8.4 2.4C8.8 4.5 9.7 5.4 11.8 5.8C9.7 6.2 8.8 7.1 8.4 9.2C8 7.1 7.1 6.2 5 5.8C7.1 5.4 8 4.5 8.4 2.4Z"
        fill={`url(#${gC})`}
      />
    </svg>
  );
}

/**
 * 2026 Interlocking Multi-Plane Studio Layers Cluster (Photo + Motion Reel + Peel Corner)
 */
export function StudioLayers2026Icon({ className = 'w-8 h-8' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gBack = `st_bk_${uid}`;
  const gFront = `st_fr_${uid}`;
  const gGold = `st_gd_${uid}`;
  return (
    <svg viewBox="0 0 36 36" fill="none" className={className}>
      <defs>
        <linearGradient id={gBack} x1="4" y1="6" x2="24" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FB7185" />
          <stop offset="100%" stopColor="#FE2C55" />
        </linearGradient>
        <linearGradient id={gFront} x1="12" y1="8" x2="32" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67FFF9" />
          <stop offset="100%" stopColor="#0891B2" />
        </linearGradient>
        <linearGradient id={gGold} x1="22" y1="2" x2="32" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      {/* Rear overlapping film card */}
      <rect
        x="4.5"
        y="7.5"
        width="17"
        height="19"
        rx="5"
        transform="rotate(-10 13 17)"
        fill={`url(#${gBack})`}
        fillOpacity="0.28"
        stroke={`url(#${gBack})`}
        strokeWidth="1.75"
      />
      <path d="M8.4 13.5L12.6 15.8L8.8 18.6Z" fill="#FFE4E6" fillOpacity="0.88" />
      {/* Interlocking foreground frosted sticker card */}
      <path
        d="M14.5 9.2C14.5 7.45 15.92 6 17.7 6H27.3C29.08 6 30.5 7.45 30.5 9.2V21.8L24.2 28.1H17.7C15.92 28.1 14.5 26.68 14.5 24.9V9.2Z"
        fill="#141722"
        fillOpacity="0.86"
        stroke={`url(#${gFront})`}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M14.5 9.2C14.5 7.45 15.92 6 17.7 6H27.3C29.08 6 30.5 7.45 30.5 9.2V21.8L24.2 28.1H17.7C15.92 28.1 14.5 26.68 14.5 24.9V9.2Z"
        fill={`url(#${gFront})`}
        fillOpacity="0.18"
      />
      {/* Peeled layer fold */}
      <path d="M24.2 28.1V23.2C24.2 22.42 24.82 21.8 25.6 21.8H30.5L24.2 28.1Z" fill={`url(#${gFront})`} />
      {/* Intersecting mountain & sun horizon */}
      <circle cx="20.2" cy="12.6" r="1.9" fill={`url(#${gGold})`} />
      <path d="M16.8 21.5L20.3 17.6C20.9 16.95 21.95 16.95 22.55 17.6L24.5 19.7L26.2 18.1C26.75 17.55 27.65 17.58 28.18 18.16L29.1 19.2" stroke="#E0FFFE" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      {/* Interlocked + glyph floating upper left */}
      <path d="M27.8 3.2V8.8M25 6H30.6" stroke={`url(#${gGold})`} strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 2026 Interlocking Background Cutout Vector (Sliced Prism + Separated Layer Plane)
 */
export function CutoutMagic2026Icon({ className = 'w-5 h-5' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gid = `cut_${uid}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67FFF9" />
          <stop offset="100%" stopColor="#A7F3D0" />
        </linearGradient>
      </defs>
      <path d="M5 14.5C5 10.6 8.1 7.5 12 7.5C15.9 7.5 19 10.6 19 14.5" fill={`url(#${gid})`} fillOpacity="0.22" stroke={`url(#${gid})`} strokeWidth="1.75" strokeLinecap="round" />
      <path d="M9.2 14.2L12 4.2L14.8 14.2" stroke="#FFFFFF" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4.2 18.2H19.8" stroke={`url(#${gid})`} strokeWidth="1.8" strokeLinecap="round" strokeDasharray="3.2 2.6" />
    </svg>
  );
}

/**
 * 2026 Interlocking Geometric Morph Icon (Overlapping Circle + Squircle Plane)
 */
export function ShapeMorph2026Icon({ className = 'w-5 h-5' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gid = `shp_${uid}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="100%" stopColor="#FB7185" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="11.5" height="11.5" rx="3.8" fill={`url(#${gid})`} fillOpacity="0.24" stroke={`url(#${gid})`} strokeWidth="1.7" />
      <circle cx="14.5" cy="14.5" r="5.5" fill="#141722" fillOpacity="0.82" stroke="#67FFF9" strokeWidth="1.7" />
    </svg>
  );
}

/**
 * 2026 Interlocking Dual-Plane Star Icon for Favorites
 */
export function FavoriteStar2026Icon({ active = false, className = 'w-5 h-5' }: { active?: boolean; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gid = `fav_${uid}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      <path
        d="M14.8 4.4L16.5 8.1L20.5 8.7L17.6 11.5L18.3 15.5L14.8 13.6L11.3 15.5L12 11.5L9.1 8.7L13.1 8.1L14.8 4.4Z"
        fill={active ? `url(#${gid})` : 'none'}
        fillOpacity={active ? '0.32' : '0'}
        stroke={active ? `url(#${gid})` : 'currentColor'}
        strokeOpacity={active ? '0.65' : '0.45'}
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M10.4 5.5L12.1 9.1L16.1 9.7L13.2 12.5L13.9 16.5L10.4 14.6L6.9 16.5L7.6 12.5L4.7 9.7L8.7 9.1L10.4 5.5Z"
        fill={active ? `url(#${gid})` : '#141722'}
        fillOpacity={active ? '0.92' : '0.88'}
        stroke={active ? '#FEF08A' : 'currentColor'}
        strokeWidth="1.65"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * 2026 Interlocking Twin-Card Gallery Media Icon
 */
export function GalleryMedia2026Icon({ active = false, className = 'w-5 h-5' }: { active?: boolean; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gid = `gal_${uid}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF7A98" />
          <stop offset="100%" stopColor="#25F4EE" />
        </linearGradient>
      </defs>
      <rect
        x="4"
        y="6.2"
        width="12"
        height="13.5"
        rx="3.4"
        transform="rotate(-8 10 13)"
        stroke={active ? '#FF7A98' : 'currentColor'}
        strokeOpacity={active ? '0.85' : '0.5'}
        strokeWidth="1.55"
      />
      <rect
        x="8.2"
        y="5.2"
        width="12"
        height="13.5"
        rx="3.4"
        fill="#141722"
        fillOpacity="0.88"
        stroke={active ? `url(#${gid})` : 'currentColor'}
        strokeWidth="1.7"
      />
      <circle cx="12.2" cy="9.4" r="1.35" fill={active ? '#FEF08A' : 'currentColor'} />
      <path
        d="M9.6 16.4L12.6 13.2L14.7 15.1L16.5 13.5L18.8 15.8"
        stroke={active ? '#25F4EE' : 'currentColor'}
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * 2026 Interlocking Dual Acoustic Ribbon Icon
 */
export function AudioWave2026Icon({ muted = false, className = 'w-5 h-5' }: { muted?: boolean; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gid = `aud_${uid}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="4" y1="5" x2="20" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67FFF9" />
          <stop offset="100%" stopColor="#34D399" />
        </linearGradient>
      </defs>
      <path d="M4.5 9.8V14.2H7.8L12.4 18V6L7.8 9.8H4.5Z" fill={muted ? 'none' : `url(#${gid})`} fillOpacity="0.26" stroke={muted ? 'currentColor' : `url(#${gid})`} strokeWidth="1.75" strokeLinejoin="round" />
      {muted ? (
        <path d="M16 9.5L20 14.5M20 9.5L16 14.5" stroke="#FB7185" strokeWidth="1.9" strokeLinecap="round" />
      ) : (
        <>
          <path d="M15.8 9.2A4.2 4.2 0 0 1 15.8 14.8" stroke={`url(#${gid})`} strokeWidth="1.75" strokeLinecap="round" />
          <path d="M18.4 6.8A7.4 7.4 0 0 1 18.4 17.2" stroke="#A7F3D0" strokeWidth="1.7" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

/**
 * 2026 Interlocking Vinyl + Holographic Sound Note Icon for Music
 */
export function MusicDisc2026Icon({ active = false, className = 'w-5 h-5' }: { active?: boolean; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gDisc = `md_d_${uid}`;
  const gNote = `md_n_${uid}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gDisc} x1="3" y1="4" x2="18" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#25F4EE" />
        </linearGradient>
        <linearGradient id={gNote} x1="11" y1="3" x2="21" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF7A98" />
          <stop offset="100%" stopColor="#FE2C55" />
        </linearGradient>
      </defs>
      {/* Rear sculpted disc */}
      <circle
        cx="10.2"
        cy="12.6"
        r="7.1"
        fill={active ? `url(#${gDisc})` : '#141722'}
        fillOpacity={active ? '0.24' : '0.88'}
        stroke={active ? `url(#${gDisc})` : 'currentColor'}
        strokeOpacity={active ? '0.95' : '0.7'}
        strokeWidth="1.65"
      />
      <path d="M6.4 10.6A4.5 4.5 0 0 1 10.2 8.1" stroke={active ? '#A7F3D0' : 'currentColor'} strokeOpacity="0.65" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="10.2" cy="12.6" r="2.1" fill="#141722" stroke={active ? '#25F4EE' : 'currentColor'} strokeWidth="1.5" />
      {/* Interlocking foreground frosted double-beamed note */}
      <path
        d="M14.4 15.2V6.3L20.4 4.8V13.4"
        stroke={active ? `url(#${gNote})` : '#67FFF9'}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="12.6" cy="15.8" r="2.2" fill="#141722" stroke={active ? '#FE2C55' : '#67FFF9'} strokeWidth="1.7" />
      <circle cx="18.6" cy="14" r="2.1" fill="#141722" stroke={active ? '#FF7A98' : '#34D399'} strokeWidth="1.7" />
    </svg>
  );
}

/**
 * 2026 Multi-Layer Frosted Lens & Twin Card Icon for Photos
 */
export function PhotoLens2026Icon({ active = false, className = 'w-5 h-5' }: { active?: boolean; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gA = `ph_a_${uid}`;
  const gB = `ph_b_${uid}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gA} x1="3" y1="5" x2="18" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="100%" stopColor="#FE2C55" />
        </linearGradient>
        <linearGradient id={gB} x1="7" y1="4" x2="21" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67FFF9" />
          <stop offset="100%" stopColor="#34D399" />
        </linearGradient>
      </defs>
      {/* Back tilted warm sunset card */}
      <rect
        x="3.2"
        y="6.2"
        width="13.2"
        height="13.2"
        rx="4"
        transform="rotate(-9 9.8 12.8)"
        fill={`url(#${gA})`}
        fillOpacity={active ? '0.32' : '0.18'}
        stroke={`url(#${gA})`}
        strokeWidth="1.55"
      />
      {/* Foreground interlocking frosted frame */}
      <rect
        x="7.6"
        y="4.6"
        width="13.2"
        height="13.2"
        rx="4.2"
        fill="#141722"
        fillOpacity="0.88"
        stroke={active ? `url(#${gB})` : 'currentColor'}
        strokeWidth="1.68"
      />
      <circle cx="11.6" cy="8.9" r="1.45" fill="#FDE68A" />
      <path
        d="M9.1 15.6L12.3 12.1C12.75 11.62 13.5 11.62 13.95 12.1L15.6 13.85L17.05 12.45C17.48 12.02 18.18 12.04 18.58 12.49L19.6 13.6"
        stroke={active ? `url(#${gB})` : '#67FFF9'}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * 2026 Multi-Layer Interlocking Isometric Bars + Decision Pulse for Polls
 */
export function PollPulse2026Icon({ active = false, className = 'w-5 h-5' }: { active?: boolean; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const g1 = `pl_1_${uid}`;
  const g2 = `pl_2_${uid}`;
  const g3 = `pl_3_${uid}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={g1} x1="4" y1="6" x2="18" y2="6" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67FFF9" />
          <stop offset="100%" stopColor="#06B6D4" />
        </linearGradient>
        <linearGradient id={g2} x1="4" y1="12" x2="21" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF7A98" />
          <stop offset="100%" stopColor="#FE2C55" />
        </linearGradient>
        <linearGradient id={g3} x1="4" y1="18" x2="15" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      {/* Interlocking horizontal pill tracks */}
      <rect x="3.5" y="4.8" width="12.5" height="3.8" rx="1.9" fill={`url(#${g1})`} fillOpacity={active ? '0.95' : '0.35'} stroke={`url(#${g1})`} strokeWidth="1.35" />
      <rect x="3.5" y="10.2" width="17" height="3.8" rx="1.9" fill={`url(#${g2})`} fillOpacity={active ? '0.95' : '0.35'} stroke={`url(#${g2})`} strokeWidth="1.35" />
      <rect x="3.5" y="15.6" width="9.5" height="3.8" rx="1.9" fill={`url(#${g3})`} fillOpacity={active ? '0.95' : '0.35'} stroke={`url(#${g3})`} strokeWidth="1.35" />
      {/* Interlocked precision decision ring bridging bar 1 & 2 */}
      <circle cx="17.5" cy="6.7" r="2.2" fill="#141722" stroke="#67FFF9" strokeWidth="1.5" />
    </svg>
  );
}

/**
 * 2026 Containerless TikTok-Style Live TV Badge Icon (For Top Corner Navigation)
 */
export function LiveTv2026Icon({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className}>
      <path d="M9.5 4.2L14 7.8L18.5 4.2" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="3.5" y="7.8" width="21" height="15.2" rx="4.2" stroke="currentColor" strokeWidth="1.9" />
      <text
        x="14"
        y="17.8"
        textAnchor="middle"
        fill="currentColor"
        fontSize="7.4"
        fontWeight="800"
        fontFamily="Inter, system-ui, sans-serif"
        letterSpacing="0.4"
      >
        LIVE
      </text>
    </svg>
  );
}

/**
 * Executive 2026 Theme-Adaptive Default Profile Cover Backdrop:
 * Matches pure pitch-black (#000000) in OLED mode AND exact Matte Gray (#121212) in Dark mode seamlessly!
 */
export function DefaultProfileCoverArt({ compact = false }: { compact?: boolean }) {
  return (
    <div
      style={{ backgroundColor: 'var(--lm-cover-bg, #121212)' }}
      className="relative w-full h-full overflow-hidden select-none transition-colors duration-300"
    >
      <svg
        viewBox="0 0 800 320"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full block"
        fill="none"
      >
        <circle cx="400" cy="146" r="185" stroke="#FFFFFF" strokeOpacity="0.04" strokeWidth="1" />
        <circle cx="400" cy="146" r="118" stroke="#FFFFFF" strokeOpacity="0.06" strokeWidth="1" />
      </svg>

      {/* Dead-Center Minimalist Architectural Emblem Matched to Active Theme */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-5">
        <div
          style={{ backgroundColor: 'var(--lm-emblem-bg, #191B23)' }}
          className={`${
            compact ? 'w-11 h-11 rounded-[15px]' : 'w-14 h-14 sm:w-16 sm:h-16 rounded-[20px]'
          } border border-white/[0.12] flex items-center justify-center transition-colors duration-300`}
        >
          <svg viewBox="0 0 36 36" fill="none" className={compact ? 'w-6 h-6' : 'w-8 h-8 sm:w-9 sm:h-9'}>
            <path
              d="M9.5 10V24.5H15.5"
              stroke="#FFFFFF"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M17.5 24.5V11L22.2 17.5L26.8 11V24.5"
              stroke="#E4E4E7"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>
    </div>
  );
}

/**
 * 2026 Unified Share + QR Identity Emblem (Combines QR finder corners & Share Vector in ONE crisp glyph!)
 */
export function UnifiedShareQr2026Icon({ className = 'w-5 h-5' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gid = `sq_${uid}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67FFF9" />
          <stop offset="100%" stopColor="#A78BFA" />
        </linearGradient>
      </defs>
      {/* Interlocking QR Matrix Corners */}
      <rect x="3.5" y="3.5" width="6.2" height="6.2" rx="1.8" stroke="currentColor" strokeWidth="1.75" />
      <rect x="5.6" y="5.6" width="2" height="2" rx="0.6" fill={`url(#${gid})`} />
      <rect x="3.5" y="14.3" width="6.2" height="6.2" rx="1.8" stroke="currentColor" strokeWidth="1.75" />
      <rect x="5.6" y="16.4" width="2" height="2" rx="0.6" fill="currentColor" />
      <path d="M14.3 14.3H17V17M14.3 19.8H20.2V14.3" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      {/* Interlocking Top-End Share Vector Arrow */}
      <path d="M14.2 9.8L20 4M15.8 4H20V8.2" stroke={`url(#${gid})`} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * 2026 Precision Aperture Lens Shutter Icon (Replaces flat Lucide Camera everywhere!)
 */
export function CameraShutter2026Icon({ className = 'w-5 h-5' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gid = `cam_${uid}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF7A98" />
          <stop offset="55%" stopColor="#FE2C55" />
          <stop offset="100%" stopColor="#25F4EE" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="8.8" stroke={`url(#${gid})`} strokeWidth="1.85" fill={`url(#${gid})`} fillOpacity="0.14" />
      <circle cx="12" cy="12" r="3.4" stroke="#FFFFFF" strokeWidth="1.7" />
      <path d="M12 3.2L14.2 8.9M20.3 9.2L15.1 10.6M17.5 19.2L13.7 14.9M6.5 19.2L10.3 14.9M3.7 9.2L8.9 10.6" stroke={`url(#${gid})`} strokeWidth="1.45" strokeLinecap="round" opacity="0.88" />
    </svg>
  );
}

/**
 * 2026 Futuristic Layered Active-Story Beacon Emblem:
 * Replaces static bare profile photos when a member has published an active 24h Story!
 */
export function StoryActiveEmblem2026({ size = 44, className = '' }: { size?: number; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const g1 = `st1_${uid}`;
  const g2 = `st2_${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      className={className}
    >
      <defs>
        <linearGradient id={g1} x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF2D55" />
          <stop offset="50%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#25F4EE" />
        </linearGradient>
        <linearGradient id={g2} x1="10" y1="12" x2="38" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#67FFF9" />
        </linearGradient>
      </defs>
      {/* Dynamic Orbital Split Story Frame */}
      <circle cx="24" cy="24" r="21" stroke={`url(#${g1})`} strokeWidth="2.4" strokeDasharray="36 8 18 8" strokeLinecap="round" />
      <circle cx="24" cy="24" r="16.5" fill="var(--lm-emblem-bg, #181920)" stroke={`url(#${g1})`} strokeOpacity="0.4" strokeWidth="1.4" />
      {/* Interlocking Layered Story Cards & Live Flame Spark */}
      <rect x="17" y="14.5" width="12.5" height="16.5" rx="3.8" transform="rotate(-7 23 23)" stroke={`url(#${g1})`} strokeWidth="1.7" fill={`url(#${g1})`} fillOpacity="0.18" />
      <rect x="19.2" y="16" width="12.5" height="16.5" rx="3.8" fill="#121318" stroke={`url(#${g2})`} strokeWidth="1.7" />
      <path d="M23.5 21.5L28 24.2L23.5 26.9V21.5Z" fill={`url(#${g2})`} />
      <circle cx="37.5" cy="10.5" r="3.4" fill="#25F4EE" />
    </svg>
  );
}

/**
 * 2026 Stacked Canvas + Sparkle Stylus Icon (Used for Empty Posts CTA & AI Post Creator)
 */
export function CreatePostSpark2026Icon({ className = 'w-12 h-12' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gid = `cps_${uid}`;
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="8" y1="8" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67FFF9" />
          <stop offset="52%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#FE2C55" />
        </linearGradient>
      </defs>
      <rect x="8" y="13" width="24" height="24" rx="7" transform="rotate(-6 20 25)" stroke={`url(#${gid})`} strokeOpacity="0.45" strokeWidth="1.8" />
      <rect x="13" y="12" width="24" height="24" rx="7" fill="var(--lm-emblem-bg, #181920)" stroke={`url(#${gid})`} strokeWidth="2" />
      <path d="M25 19V29M20 24H30" stroke="#FFFFFF" strokeWidth="2.3" strokeLinecap="round" />
      <path d="M36.5 7C37 10 38.2 11.2 41.2 11.7C38.2 12.2 37 13.4 36.5 16.4C36 13.4 34.8 12.2 31.8 11.7C34.8 11.2 36 10 36.5 7Z" fill="#FDE68A" />
    </svg>
  );
}

/**
 * 2026 Empty Pulse Video Creator Icon (Direct Manual Video Studio CTA — zero AI badge)
 */
export function CreateVideoSpark2026Icon({ className = 'w-14 h-14' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gid = `cvs_${uid}`;
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF2D55" />
          <stop offset="55%" stopColor="#FB7185" />
          <stop offset="100%" stopColor="#25F4EE" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="20" stroke={`url(#${gid})`} strokeOpacity="0.35" strokeWidth="1.6" strokeDasharray="18 6" />
      <rect x="10" y="12" width="28" height="24" rx="8" fill="var(--lm-emblem-bg, #14151B)" stroke={`url(#${gid})`} strokeWidth="2" />
      <path d="M21 19.2L30.2 24L21 28.8V19.2Z" fill="#FFFFFF" stroke={`url(#${gid})`} strokeWidth="1.2" strokeLinejoin="round" />
      <circle cx="37" cy="11" r="3" fill="#25F4EE" />
    </svg>
  );
}

/**
 * 2026 Futuristic Overlapping Orbital-Prism Pin Icon (Chat sidebar pinned rows, thread header & AI drawer)
 */
export function Pin2026ProIcon({
  active = true,
  className = 'w-4 h-4',
  size,
}: {
  active?: boolean;
  className?: string;
  size?: number;
}) {
  const uid = useId().replace(/:/g, '');
  const prismId = `pin_p_${uid}`;
  const arcId = `pin_a_${uid}`;
  const wingId = `pin_w_${uid}`;
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      width={size}
      height={size}
      className={size ? undefined : className}
    >
      <defs>
        <linearGradient id={prismId} x1="5" y1="3" x2="19" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67FFF9" />
          <stop offset="52%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#818CF8" />
        </linearGradient>
        <linearGradient id={arcId} x1="3" y1="4" x2="21" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#25F4EE" />
          <stop offset="100%" stopColor="#A78BFA" />
        </linearGradient>
        <linearGradient id={wingId} x1="11" y1="5" x2="20" y2="14" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67FFF9" />
          <stop offset="100%" stopColor="#F472B6" />
        </linearGradient>
      </defs>
      {/* Interlocking orbital beacon arcs wrapping behind the diagonal crystal pin */}
      <path
        d="M5.2 13.8C3.2 10.6 4.4 6.2 8.1 4.4C11.3 2.8 15.1 3.7 17.3 6.2"
        stroke={active ? `url(#${arcId})` : 'currentColor'}
        strokeOpacity={active ? '0.82' : '0.34'}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M18.9 10.5C20.2 13.8 18.6 17.7 15.1 19.3"
        stroke={active ? `url(#${arcId})` : 'currentColor'}
        strokeOpacity={active ? '0.6' : '0.26'}
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      {/* Overlapping back translucent wing plane for 2026 geometric depth */}
      {active && (
        <path
          d="M15.4 5.2L19.6 9.4L15.1 13.9L10.9 9.7L15.4 5.2Z"
          fill={`url(#${wingId})`}
          fillOpacity="0.28"
        />
      )}
      {/* Foreground tilted faceted crystal pinhead & sharp tapered anchor tip */}
      <path
        d="M14.6 3.5L20.5 9.4L18.4 11.5L15.2 11.1L12.1 14.2L12.5 17.4L10.3 19.6L4.4 13.7L6.6 11.5L9.8 11.9L12.9 8.8L12.5 5.6L14.6 3.5Z"
        fill={active ? `url(#${prismId})` : 'none'}
        fillOpacity={active ? '0.94' : '0'}
        stroke={active ? '#FFFFFF' : 'currentColor'}
        strokeOpacity={active ? '0.95' : '0.88'}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M7.3 16.6L3.4 20.5"
        stroke={active ? '#67FFF9' : 'currentColor'}
        strokeWidth="2.05"
        strokeLinecap="round"
      />
      {active && (
        <>
          <path
            d="M12.9 8.8L15.2 11.1"
            stroke="#FFFFFF"
            strokeOpacity="0.58"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          <path
            d="M19.2 3.1L19.55 4.2L20.65 4.55L19.55 4.9L19.2 6L18.85 4.9L17.75 4.55L18.85 4.2Z"
            fill="#FFFFFF"
          />
        </>
      )}
    </svg>
  );
}

/**
 * 2026 Futuristic Unpin Action Icon (Crisp oblique release stroke over geometric pin)
 */
export function Unpin2026ProIcon({ className = 'w-4 h-4', size }: { className?: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" width={size} height={size} className={size ? undefined : className}>
      <path
        d="M14.6 3.5L20.5 9.4L18.4 11.5L15.2 11.1L13.5 12.8M10.4 15.9L10.3 19.6L4.4 13.7L6.6 11.5L9.8 11.9L11.5 10.2"
        stroke="currentColor"
        strokeOpacity="0.82"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M7.3 16.6L3.4 20.5" stroke="currentColor" strokeOpacity="0.82" strokeWidth="1.95" strokeLinecap="round" />
      <path d="M4.2 4.2L19.8 19.8" stroke="#FB7185" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 2026 Public World Visibility Icon (Futuristic Orbital Globe)
 */
export function PublicWorld2026Icon({ active = false, className = 'w-4 h-4' }: { active?: boolean; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gid = `pub_${uid}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#25F4EE" />
        </linearGradient>
      </defs>
      <circle
        cx="12"
        cy="12"
        r="8.8"
        fill={active ? `url(#${gid})` : 'none'}
        fillOpacity={active ? '0.2' : '0'}
        stroke={active ? `url(#${gid})` : 'currentColor'}
        strokeWidth="1.8"
      />
      <ellipse cx="12" cy="12" rx="4.2" ry="8.8" stroke={active ? '#A7F3D0' : 'currentColor'} strokeWidth="1.4" />
      <path d="M3.5 12H20.5" stroke={active ? '#A7F3D0' : 'currentColor'} strokeWidth="1.4" />
      <circle cx="17.8" cy="6.2" r="1.6" fill={active ? '#67FFF9' : 'currentColor'} />
    </svg>
  );
}

/**
 * 2026 Private Vault Shield-Lock Icon (Private Profile Visibility)
 */
export function PrivateLock2026Icon({ active = false, className = 'w-4 h-4' }: { active?: boolean; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gid = `prv_${uid}`;
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <defs>
        <linearGradient id={gid} x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FBBF24" />
          <stop offset="100%" stopColor="#FB7185" />
        </linearGradient>
      </defs>
      <path
        d="M8.5 10.5V7.8C8.5 5.8 10.1 4.2 12 4.2C13.9 4.2 15.5 5.8 15.5 7.8V10.5"
        stroke={active ? `url(#${gid})` : 'currentColor'}
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <rect
        x="5.2"
        y="10.2"
        width="13.6"
        height="10.4"
        rx="3.6"
        fill={active ? `url(#${gid})` : 'none'}
        fillOpacity={active ? '0.25' : '0'}
        stroke={active ? `url(#${gid})` : 'currentColor'}
        strokeWidth="1.85"
      />
      <circle cx="12" cy="15.4" r="1.5" fill={active ? '#FDE68A' : 'currentColor'} />
    </svg>
  );
}

/**
 * 2026 Screen Rotate / Wide Landscape Camera Toggle Icon
 */
export function RotateScreen2026Icon({ landscape = false, className = 'w-4 h-4' }: { landscape?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <rect
        x={landscape ? '3' : '6.5'}
        y={landscape ? '6.5' : '3'}
        width={landscape ? '18' : '11'}
        height={landscape ? '11' : '18'}
        rx="2.6"
        stroke={landscape ? '#25F4EE' : 'currentColor'}
        strokeWidth="1.8"
      />
      <path
        d="M17.5 3.5C19.6 4.7 21 6.9 21 9.4M17.5 3.5L19.6 3.2M17.5 3.5L17.9 5.5"
        stroke={landscape ? '#25F4EE' : '#FDE68A'}
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
