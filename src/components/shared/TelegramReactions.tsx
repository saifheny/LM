import React, { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Sparkles, ThumbsUp } from 'lucide-react';

export interface ReactionDef {
  id: string;
  label: string;
  labelEn: string;
  accent: string;
  extra?: boolean;
  particleColors: [string, string, string];
  idleMotion: {
    scale?: number[];
    scaleX?: number[];
    scaleY?: number[];
    rotate?: number[];
  };
  renderIcon: (size?: number) => React.ReactNode;
}

/**
 * 2026 Sleek Multi-Layered Glossy Reaction Vectors (Scoped Unique Gradient IDs — ZERO DOM ID Collisions / Blur!)
 */
function SculptedReactionSvg({ id, size = 22 }: { id: string; size?: number }) {
  const uid = useId().replace(/:/g, '');
  const g1 = `${uid}_a`;
  const g2 = `${uid}_b`;

  switch (id) {
    case 'like':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
          <defs>
            <linearGradient id={g1} x1="5" y1="3" x2="28" y2="29" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#60A5FA" />
              <stop offset="55%" stopColor="#3B82F6" />
              <stop offset="100%" stopColor="#1D4ED8" />
            </linearGradient>
            <linearGradient id={g2} x1="9" y1="5" x2="23" y2="25" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#DBEAFE" />
            </linearGradient>
          </defs>
          <path
            d="M12.4 13.5L15.6 5.6C16.2 4.3 18.2 4.7 18.2 6.2V11.2H24.6C26.4 11.2 27.6 12.9 27.2 14.7L25.5 23.2C25.1 24.9 23.7 26.2 21.9 26.2H12.4V13.5Z"
            fill={`url(#${g1})`}
          />
          <rect x="4.8" y="13.2" width="5.6" height="13" rx="2.4" fill={`url(#${g2})`} />
          <path d="M16.8 7.8C16.8 7.2 17.5 7.2 17.5 8V11.2H16.1L16.8 7.8Z" fill="#FFFFFF" fillOpacity="0.45" />
        </svg>
      );

    case 'love':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
          <defs>
            <radialGradient id={g1} cx="35%" cy="28%" r="72%">
              <stop offset="0%" stopColor="#FF758F" />
              <stop offset="52%" stopColor="#FE2C55" />
              <stop offset="100%" stopColor="#BE123C" />
            </radialGradient>
          </defs>
          <path
            d="M16 27.6S4.2 20.1 4.2 11.6C4.2 7.2 7.6 4.2 11.6 4.2C14.1 4.2 16 5.6 16 7.5C16 5.6 17.9 4.2 20.4 4.2C24.4 4.2 27.8 7.2 27.8 11.6C27.8 20.1 16 27.6 16 27.6Z"
            fill={`url(#${g1})`}
          />
          <ellipse cx="10.4" cy="9.4" rx="2.6" ry="1.4" transform="rotate(-28 10.4 9.4)" fill="#FFFFFF" fillOpacity="0.48" />
        </svg>
      );

    case 'haha':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
          <defs>
            <radialGradient id={g1} cx="36%" cy="26%" r="74%">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="55%" stopColor="#FACC15" />
              <stop offset="100%" stopColor="#EA580C" />
            </radialGradient>
          </defs>
          <circle cx="16" cy="16" r="13.2" fill={`url(#${g1})`} />
          <path d="M8.5 11.6L12.1 13.1L8.5 14.6" stroke="#18181B" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M23.5 11.6L19.9 13.1L23.5 14.6" stroke="#18181B" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M8.8 17.3H23.2C22.8 22.3 19.8 25.4 16 25.4C12.2 25.4 9.2 22.3 8.8 17.3Z" fill="#18181B" />
          <path d="M12.2 22.8C13.3 21.5 18.7 21.5 19.8 22.8C18.7 24.1 17.4 24.8 16 24.8C14.6 24.8 13.3 24.1 12.2 22.8Z" fill="#FB7185" />
        </svg>
      );

    case 'fire':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
          <defs>
            <linearGradient id={g1} x1="16" y1="3" x2="16" y2="29" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FDE047" />
              <stop offset="48%" stopColor="#FB923C" />
              <stop offset="100%" stopColor="#DC2626" />
            </linearGradient>
          </defs>
          <path
            d="M17.2 3.4C17.2 3.4 25.8 9.2 25.8 18.2C25.8 24.2 21.5 28.8 16 28.8C10.5 28.8 6.4 24.4 6.4 18.8C6.4 14.3 9.2 10.3 11.8 8.6C11.8 12.1 13.9 13.8 13.9 13.8C13.9 9.2 16 5.6 17.2 3.4Z"
            fill={`url(#${g1})`}
          />
          <path
            d="M16.2 16.5C16.2 16.5 20.1 19.1 20.1 22.7C20.1 25.2 18.3 27 16 27C13.7 27 12.1 25.2 12.1 22.9C12.1 20.3 14.1 17.8 16.2 16.5Z"
            fill="#FEF9C3"
          />
        </svg>
      );

    case 'wow':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
          <defs>
            <radialGradient id={g1} cx="35%" cy="28%" r="74%">
              <stop offset="0%" stopColor="#E9D5FF" />
              <stop offset="50%" stopColor="#C084FC" />
              <stop offset="100%" stopColor="#7C3AED" />
            </radialGradient>
          </defs>
          <circle cx="16" cy="16" r="13.2" fill={`url(#${g1})`} />
          <path d="M9.2 9.4C10.4 8.3 12.1 8.3 13.1 9.1" stroke="#3B0764" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M18.9 9.1C19.9 8.3 21.6 8.3 22.8 9.4" stroke="#3B0764" strokeWidth="1.7" strokeLinecap="round" />
          <ellipse cx="11.3" cy="13.3" rx="1.9" ry="2.3" fill="#FFFFFF" />
          <ellipse cx="20.7" cy="13.3" rx="1.9" ry="2.3" fill="#FFFFFF" />
          <ellipse cx="16" cy="21.2" rx="3.4" ry="4.4" fill="#18181B" />
        </svg>
      );

    case 'zap':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
          <defs>
            <linearGradient id={g1} x1="8" y1="3" x2="24" y2="29" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#25F4EE" />
              <stop offset="55%" stopColor="#34D399" />
              <stop offset="100%" stopColor="#059669" />
            </linearGradient>
          </defs>
          <path d="M18.2 3.2L7.4 17.8H15.2L13.4 28.8L24.6 14.2H16.8L18.2 3.2Z" fill={`url(#${g1})`} />
          <path d="M17.2 6.8L10.8 16.2H15.6" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );

    case 'sad':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
          <defs>
            <radialGradient id={g1} cx="35%" cy="28%" r="74%">
              <stop offset="0%" stopColor="#BAE6FD" />
              <stop offset="55%" stopColor="#38BDF8" />
              <stop offset="100%" stopColor="#0369A1" />
            </radialGradient>
          </defs>
          <circle cx="16" cy="16" r="13.2" fill={`url(#${g1})`} />
          <circle cx="11.3" cy="13.8" r="1.7" fill="#0F172A" />
          <circle cx="20.7" cy="13.8" r="1.7" fill="#0F172A" />
          <path d="M11.4 21.8C13 19.3 19 19.3 20.6 21.8" stroke="#0F172A" strokeWidth="2.1" strokeLinecap="round" />
          <path d="M22.5 16.5C22.5 16.5 24.8 19.6 24.8 21.3C24.8 22.6 23.8 23.6 22.5 23.6C21.2 23.6 20.2 22.6 20.2 21.3C20.2 19.6 22.5 16.5 22.5 16.5Z" fill="#E0F2FE" />
        </svg>
      );

    case 'celebrate':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
          <defs>
            <linearGradient id={g1} x1="4" y1="3" x2="28" y2="29" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FDE047" />
              <stop offset="50%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#D97706" />
            </linearGradient>
          </defs>
          <path
            d="M16 3.5L19.4 11.4L28 12.2L21.5 17.8L23.5 26.2L16 21.7L8.5 26.2L10.5 17.8L4 12.2L12.6 11.4L16 3.5Z"
            fill={`url(#${g1})`}
          />
          <circle cx="16" cy="15.5" r="3" fill="#FFFFFF" fillOpacity="0.65" />
        </svg>
      );

    case 'mindblown':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
          <defs>
            <linearGradient id={g1} x1="6" y1="3" x2="26" y2="29" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#5EEAD4" />
              <stop offset="100%" stopColor="#0F766E" />
            </linearGradient>
          </defs>
          <path
            d="M16 4.2C11.4 4.2 7.7 7.9 7.7 12.5C7.7 15.6 9.4 18.2 11.9 19.7V22.2C11.9 23.1 12.6 23.8 13.5 23.8H18.5C19.4 23.8 20.1 23.1 20.1 22.2V19.7C22.6 18.2 24.3 15.6 24.3 12.5C24.3 7.9 20.6 4.2 16 4.2Z"
            fill={`url(#${g1})`}
          />
          <rect x="13" y="25.4" width="6" height="2.4" rx="1.2" fill="#99F6E4" />
          <path d="M16 8.5L17.4 11.7L20.8 12L18.2 14.3L19 17.6L16 15.8L13 17.6L13.8 14.3L11.2 12L14.6 11.7L16 8.5Z" fill="#FFFFFF" />
        </svg>
      );

    case 'hundred':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
          <defs>
            <linearGradient id={g1} x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FB7185" />
              <stop offset="100%" stopColor="#BE123C" />
            </linearGradient>
          </defs>
          <path d="M7.5 18.5V9.5M14.5 9.5C12.3 9.5 11.2 11.4 11.2 14C11.2 16.6 12.3 18.5 14.5 18.5C16.7 18.5 17.8 16.6 17.8 14C17.8 11.4 16.7 9.5 14.5 9.5ZM23.5 9.5C21.3 9.5 20.2 11.4 20.2 14C20.2 16.6 21.3 18.5 23.5 18.5C25.7 18.5 26.8 16.6 26.8 14C26.8 11.4 25.7 9.5 23.5 9.5Z" stroke={`url(#${g1})`} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M6.5 23.4H26.5M8.5 26.6H24.5" stroke="#FDE047" strokeWidth="2.3" strokeLinecap="round" />
        </svg>
      );

    default:
      // support / care floating heart-spark
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
          <defs>
            <radialGradient id={g1} cx="35%" cy="28%" r="74%">
              <stop offset="0%" stopColor="#FDE047" />
              <stop offset="100%" stopColor="#FB7185" />
            </radialGradient>
          </defs>
          <circle cx="16" cy="16" r="13.2" fill={`url(#${g1})`} />
          <path
            d="M16 24.4S10.2 20.6 10.2 16.8C10.2 14.8 11.7 13.4 13.5 13.4C14.7 13.4 15.6 14 16 14.9C16.4 14 17.3 13.4 18.5 13.4C20.3 13.4 21.8 14.8 21.8 16.8C21.8 20.6 16 24.4 16 24.4Z"
            fill="#FFFFFF"
          />
        </svg>
      );
  }
}

export const REACTION_LIST: ReactionDef[] = [
  {
    id: 'like',
    label: 'إعجاب',
    labelEn: 'Like',
    accent: '#60A5FA',
    particleColors: ['#60A5FA', '#3B82F6', '#BFDBFE'],
    idleMotion: { rotate: [0, -8, 4, 0], scale: [1, 1.06, 1] },
    renderIcon: (size = 20) => <SculptedReactionSvg id="like" size={size} />,
  },
  {
    id: 'love',
    label: 'أحببته',
    labelEn: 'Love',
    accent: '#FE2C55',
    particleColors: ['#FE2C55', '#FB7185', '#FECDD3'],
    idleMotion: { scale: [1, 1.13, 0.96, 1.09, 1] },
    renderIcon: (size = 20) => <SculptedReactionSvg id="love" size={size} />,
  },
  {
    id: 'haha',
    label: 'أضحكني',
    labelEn: 'Haha',
    accent: '#FACC15',
    particleColors: ['#FDE047', '#F59E0B', '#FEF9C3'],
    idleMotion: { rotate: [-7, 7, -5, 5, 0], scale: [1, 1.07, 0.97, 1.06, 1] },
    renderIcon: (size = 20) => <SculptedReactionSvg id="haha" size={size} />,
  },
  {
    id: 'fire',
    label: 'مذهل',
    labelEn: 'Fire',
    accent: '#FB923C',
    particleColors: ['#FBBF24', '#EA580C', '#FEF08A'],
    idleMotion: { scaleX: [1, 0.94, 1.06, 1], scaleY: [1, 1.08, 0.96, 1] },
    renderIcon: (size = 20) => <SculptedReactionSvg id="fire" size={size} />,
  },
  {
    id: 'wow',
    label: 'واو',
    labelEn: 'Wow',
    accent: '#C084FC',
    particleColors: ['#C084FC', '#7C3AED', '#E9D5FF'],
    idleMotion: { scale: [1, 1.11, 0.96, 1.06, 1] },
    renderIcon: (size = 20) => <SculptedReactionSvg id="wow" size={size} />,
  },
  {
    id: 'zap',
    label: 'قوي',
    labelEn: 'Zap',
    accent: '#25F4EE',
    particleColors: ['#25F4EE', '#34D399', '#A7F3D0'],
    idleMotion: { rotate: [0, 8, -7, 3, 0], scale: [1, 1.06, 1] },
    renderIcon: (size = 20) => <SculptedReactionSvg id="zap" size={size} />,
  },
  {
    id: 'sad',
    label: 'تأثر',
    labelEn: 'Sad',
    accent: '#38BDF8',
    particleColors: ['#7DD3FC', '#0284C7', '#BAE6FD'],
    idleMotion: { rotate: [-5, 4, -5], scale: [1, 0.96, 1] },
    renderIcon: (size = 20) => <SculptedReactionSvg id="sad" size={size} />,
  },
  {
    id: 'support',
    label: 'دعم',
    labelEn: 'Care',
    accent: '#FDA4AF',
    extra: true,
    particleColors: ['#FDA4AF', '#F59E0B', '#FECDD3'],
    idleMotion: { rotate: [-4, 4, -4], scale: [1, 1.08, 1] },
    renderIcon: (size = 20) => <SculptedReactionSvg id="support" size={size} />,
  },
  {
    id: 'celebrate',
    label: 'تهنئة',
    labelEn: 'Celebrate',
    accent: '#F59E0B',
    extra: true,
    particleColors: ['#F59E0B', '#34D399', '#FDE047'],
    idleMotion: { rotate: [-8, 8, -5, 5, 0], scale: [1, 1.09, 0.97, 1] },
    renderIcon: (size = 20) => <SculptedReactionSvg id="celebrate" size={size} />,
  },
  {
    id: 'mindblown',
    label: 'عبقري',
    labelEn: 'Genius',
    accent: '#2DD4BF',
    extra: true,
    particleColors: ['#2DD4BF', '#10B981', '#99F6E4'],
    idleMotion: { scale: [1, 1.12, 0.96, 1.08, 1], rotate: [0, 5, -5, 0] },
    renderIcon: (size = 20) => <SculptedReactionSvg id="mindblown" size={size} />,
  },
  {
    id: 'hundred',
    label: 'ممتاز',
    labelEn: '100%',
    accent: '#F43F5E',
    extra: true,
    particleColors: ['#F43F5E', '#FBBF24', '#FDA4AF'],
    idleMotion: { scale: [1, 1.1, 0.97, 1.07, 1], rotate: [-3, 3, -2, 0] },
    renderIcon: (size = 20) => <SculptedReactionSvg id="hundred" size={size} />,
  },
];

const CORE_PICKER_REACTIONS = REACTION_LIST.slice(0, 7);

const KEY_ALIAS: Record<string, string> = {
  heart: 'love',
  thumbs: 'like',
  laugh: 'haha',
  eyes: 'wow',
};

export function resolveReaction(key: string): ReactionDef {
  const mapped = KEY_ALIAS[key] || key;
  return REACTION_LIST.find(r => r.id === mapped) || REACTION_LIST[0];
}

const BURST_VECTORS = [
  { x: -34, y: -38, rot: -28, size: 7, shape: 'star' },
  { x: -16, y: -50, rot: -12, size: 6, shape: 'dot' },
  { x: 4, y: -54, rot: 14, size: 8, shape: 'ring' },
  { x: 24, y: -44, rot: 26, size: 6, shape: 'star' },
  { x: 38, y: -26, rot: 40, size: 5, shape: 'dot' },
  { x: -38, y: -16, rot: -35, size: 6, shape: 'ring' },
  { x: 16, y: -24, rot: 18, size: 5, shape: 'dot' },
] as const;

interface BurstEvent {
  uid: number;
  reactionId: string;
}

function ReactionBurstEffect({ bursts }: { bursts: BurstEvent[] }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-visible z-40">
      <AnimatePresence>
        {bursts.map(b => {
          const def = resolveReaction(b.reactionId);
          return (
            <div key={b.uid} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
              <motion.div
                initial={{ opacity: 0.95, y: 0, scale: 0.7 }}
                animate={{ opacity: 0, y: -44, scale: 1.25 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                className="absolute -left-3.5 -top-3.5"
              >
                {def.renderIcon(28)}
              </motion.div>

              <motion.span
                initial={{ opacity: 0.8, scale: 0.3 }}
                animate={{ opacity: 0, scale: 2.15 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.42, ease: 'easeOut' }}
                style={{ borderColor: def.accent }}
                className="absolute -left-3 -top-3 w-6 h-6 rounded-full border-2"
              />

              {BURST_VECTORS.map((vec, i) => {
                const color = def.particleColors[i % def.particleColors.length];
                return (
                  <motion.span
                    key={i}
                    initial={{ opacity: 1, x: 0, y: 0, scale: 0.5, rotate: 0 }}
                    animate={{
                      opacity: [1, 1, 0],
                      x: vec.x,
                      y: vec.y,
                      scale: [0.6, 1.15, 0.3],
                      rotate: vec.rot,
                    }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.54 + (i % 3) * 0.05, ease: [0.2, 0.85, 0.3, 1] }}
                    className="absolute left-0 top-0"
                  >
                    {vec.shape === 'star' ? (
                      <svg width={vec.size + 4} height={vec.size + 4} viewBox="0 0 12 12" fill={color}>
                        <path d="M6 0L7.5 4.5L12 6L7.5 7.5L6 12L4.5 7.5L0 6L4.5 4.5Z" />
                      </svg>
                    ) : vec.shape === 'ring' ? (
                      <span
                        style={{ width: vec.size, height: vec.size, borderColor: color }}
                        className="block rounded-full border-[1.75px]"
                      />
                    ) : (
                      <span
                        style={{ width: vec.size, height: vec.size, backgroundColor: color }}
                        className="block rounded-full"
                      />
                    )}
                  </motion.span>
                );
              })}
            </div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

/**
 * Hit-test any floating reaction icon along X/Y so sliding a finger left/right
 * (without lifting!) smoothly lifts whichever reaction the finger is pointing toward.
 */
function hitTestReactionFromPoint(stripEl: HTMLElement | null, clientX: number, clientY: number): string | null {
  if (!stripEl) return null;
  const stripRect = stripEl.getBoundingClientRect();
  // Generous vertical envelope: works both directly over icons AND right below while holding the trigger!
  if (clientY < stripRect.top - 72 || clientY > stripRect.bottom + 96) return null;
  const buttons = Array.from(stripEl.querySelectorAll<HTMLElement>('[data-rx-id]'));
  for (const btn of buttons) {
    const r = btn.getBoundingClientRect();
    if (clientX >= r.left - 4 && clientX <= r.right + 4) {
      return btn.dataset.rxId || null;
    }
  }
  return null;
}

/**
 * Containerless Floating Facebook-Style Reaction Strip
 * - ZERO box, ZERO blur/backdrop filter, ZERO bottom dots!
 * - Hovered / active / dragged reaction smoothly lifts UP!
 * - Supports direct press-and-slide gesture across icons without lifting finger!
 */
export function TelegramReactionStrip({
  onSelect,
  activeReactionId,
  highlightedId = null,
  stripRef,
  lang = 'ar',
}: {
  onSelect: (reactionId: string) => void;
  activeReactionId?: string | null;
  highlightedId?: string | null;
  stripRef?: React.RefObject<HTMLDivElement | null>;
  lang?: 'ar' | 'en';
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const localRef = useRef<HTMLDivElement | null>(null);
  const effectiveRef = stripRef || localRef;

  const focusedId = highlightedId || hoveredId;
  const focusedDef = focusedId ? REACTION_LIST.find(r => r.id === focusedId) || null : null;

  return (
    <motion.div
      ref={effectiveRef}
      initial={{ opacity: 0, y: 10, scale: 0.9 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.9 }}
      transition={{ type: 'spring', stiffness: 480, damping: 28 }}
      onPointerDown={e => e.stopPropagation()}
      className="relative select-none overflow-visible"
    >
      {/* Floating Name Tag Above Lifted Reaction */}
      <AnimatePresence>
        {focusedDef && (
          <motion.span
            key={focusedDef.id}
            initial={{ opacity: 0, y: 4, scale: 0.9 }}
            animate={{ opacity: 1, y: -12, scale: 1 }}
            exit={{ opacity: 0, y: 2, scale: 0.9 }}
            transition={{ duration: 0.12 }}
            className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-black/88 text-[11px] font-bold text-white whitespace-nowrap shadow-xl z-40"
          >
            {lang === 'en' ? focusedDef.labelEn : focusedDef.label}
          </motion.span>
        )}
      </AnimatePresence>

      <div
        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
        className="flex items-center gap-1.5 sm:gap-2 max-w-[calc(100vw-32px)] sm:max-w-none overflow-x-auto [&::-webkit-scrollbar]:hidden pt-4 -mt-3 pb-1 px-1.5 touch-none"
      >
        {CORE_PICKER_REACTIONS.map((r, idx) => {
          const isLifted = focusedId === r.id;
          const isSelected = activeReactionId === r.id;
          return (
            <motion.button
              key={r.id}
              data-rx-id={r.id}
              type="button"
              initial={{ opacity: 0, y: 8, scale: 0.6 }}
              animate={{
                opacity: 1,
                y: isLifted ? -13 : isSelected ? -4 : 0,
                scale: isLifted ? 1.36 : isSelected ? 1.14 : 1,
              }}
              transition={{
                type: 'spring',
                stiffness: 520,
                damping: 22,
                delay: isLifted ? 0 : Math.min(idx * 0.018, 0.12),
              }}
              onMouseEnter={() => setHoveredId(r.id)}
              onMouseLeave={() => setHoveredId(cur => (cur === r.id ? null : cur))}
              onClick={e => {
                e.stopPropagation();
                onSelect(r.id);
              }}
              className="relative w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center shrink-0 cursor-pointer overflow-visible"
            >
              <motion.span
                animate={isLifted ? { rotate: r.id === 'haha' ? [-6, 6, 0] : 0 } : r.idleMotion}
                transition={{
                  duration: 2 + (idx % 3) * 0.35,
                  repeat: Infinity,
                  repeatType: 'mirror',
                  ease: 'easeInOut',
                  delay: idx * 0.08,
                }}
                className="flex items-center justify-center"
              >
                {r.renderIcon(30)}
              </motion.span>
            </motion.button>
          );
        })}
      </div>
    </motion.div>
  );
}

/**
 * Facebook-Style Floating Multi-Effect Like / Reaction Trigger
 * - Containerless floating strip with zero blur & zero bottom dots!
 * - Supports press-hold -> slide thumb across reactions -> release to select!
 */
export function FacebookReactionButton({
  reactions = {},
  myReaction,
  totalCount,
  onReact,
  onOpenReactors,
  lang = 'ar',
  compact = false,
}: {
  reactions?: Record<string, number>;
  myReaction?: string | null;
  totalCount: number;
  onReact: (reactionId: string) => void;
  onOpenReactors?: () => void;
  lang?: 'ar' | 'en';
  compact?: boolean;
}) {
  const [dockOpen, setDockOpen] = useState(false);
  const [dragHoverId, setDragHoverId] = useState<string | null>(null);
  const [bursts, setBursts] = useState<BurstEvent[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);
  const dragHoverRef = useRef<string | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);

  const activeDef = myReaction ? resolveReaction(myReaction) : null;

  // Outside tap closes dock cleanly
  useEffect(() => {
    if (!dockOpen) return;
    const onOutside = (ev: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setDockOpen(false);
        setDragHoverId(null);
        dragHoverRef.current = null;
      }
    };
    document.addEventListener('pointerdown', onOutside, true);
    return () => document.removeEventListener('pointerdown', onOutside, true);
  }, [dockOpen]);

  // Horizontal swipe across Like button pops open the reaction tray immediately for one-thumb mobile selection
  useEffect(() => {
    const onSwipeCheck = (ev: PointerEvent) => {
      const st = pointerStartRef.current;
      if (!st || longPressedRef.current || dockOpen) return;
      const dx = Math.abs(ev.clientX - st.x);
      const dy = Math.abs(ev.clientY - st.y);
      if (dx >= 14 && dy < 32) {
        if (holdTimerRef.current) {
          window.clearTimeout(holdTimerRef.current);
          holdTimerRef.current = null;
        }
        longPressedRef.current = true;
        setDockOpen(true);
      }
    };
    const clearStart = () => {
      pointerStartRef.current = null;
    };
    window.addEventListener('pointermove', onSwipeCheck, { passive: true });
    window.addEventListener('pointerup', clearStart, true);
    window.addEventListener('pointercancel', clearStart, true);
    return () => {
      window.removeEventListener('pointermove', onSwipeCheck);
      window.removeEventListener('pointerup', clearStart, true);
      window.removeEventListener('pointercancel', clearStart, true);
    };
  }, [dockOpen]);

  // Press-hold-drag-and-release gesture tracking across the whole strip (pointer + non-passive touch for mobile Safari/Chrome!)
  useEffect(() => {
    if (!dockOpen) return;
    const updateHit = (clientX: number, clientY: number) => {
      const hit = hitTestReactionFromPoint(stripRef.current, clientX, clientY);
      if (hit !== dragHoverRef.current) {
        dragHoverRef.current = hit;
        setDragHoverId(hit);
        if (hit) {
          try {
            navigator.vibrate?.(8);
          } catch {
            // ignore
          }
        }
      }
    };
    const onMove = (ev: PointerEvent) => {
      if (!longPressedRef.current && ev.pointerType !== 'touch') return;
      updateHit(ev.clientX, ev.clientY);
    };
    const onTouchMove = (ev: TouchEvent) => {
      if (!longPressedRef.current || ev.touches.length === 0) return;
      ev.preventDefault();
      updateHit(ev.touches[0].clientX, ev.touches[0].clientY);
    };
    const onUp = () => {
      const picked = dragHoverRef.current;
      dragHoverRef.current = null;
      pointerStartRef.current = null;
      setDragHoverId(null);
      if (longPressedRef.current && picked) {
        longPressedRef.current = false;
        setDockOpen(false);
        if (myReaction !== picked) triggerBurst(picked);
        onReact(picked);
      }
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('touchend', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('touchend', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
    };
  }, [dockOpen, myReaction, onReact]);

  const topReactionKeys = Object.entries(reactions)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([key]) => key);

  function scheduleClose() {
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => setDockOpen(false), 300);
  }

  function keepOpen() {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setDockOpen(true);
  }

  function triggerBurst(reactionId: string) {
    const uid = Date.now() + Math.random();
    setBursts(prev => [...prev.slice(-4), { uid, reactionId }]);
    window.setTimeout(() => {
      setBursts(prev => prev.filter(x => x.uid !== uid));
    }, 680);
  }

  function handleSelect(reactionId: string) {
    setDockOpen(false);
    setDragHoverId(null);
    dragHoverRef.current = null;
    longPressedRef.current = false;
    if (myReaction !== reactionId) {
      triggerBurst(reactionId);
    }
    onReact(reactionId);
  }

  function handleQuickTap(e: React.MouseEvent) {
    e.stopPropagation();
    if (longPressedRef.current) {
      longPressedRef.current = false;
      return;
    }
    const targetId = myReaction || 'like';
    if (!myReaction) triggerBurst('like');
    onReact(targetId);
  }

  function startHold() {
    longPressedRef.current = false;
    dragHoverRef.current = null;
    setDragHoverId(null);
    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      setDockOpen(true);
      try {
        navigator.vibrate?.(16);
      } catch {
        // ignore
      }
    }, 230);
  }

  function cancelHold() {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }

  return (
    <div
      ref={containerRef}
      className="relative inline-flex items-center"
      onMouseEnter={() => {
        if (window.matchMedia?.('(hover: hover)').matches) keepOpen();
      }}
      onMouseLeave={() => {
        if (window.matchMedia?.('(hover: hover)').matches && !longPressedRef.current) scheduleClose();
      }}
    >
      <AnimatePresence>
        {dockOpen && (
          <div
            onClick={e => e.stopPropagation()}
            onMouseEnter={keepOpen}
            onMouseLeave={() => {
              if (!longPressedRef.current) scheduleClose();
            }}
            className="absolute bottom-full start-0 pb-3 z-40 overflow-visible"
          >
            <TelegramReactionStrip
              stripRef={stripRef}
              highlightedId={dragHoverId}
              activeReactionId={myReaction}
              onSelect={handleSelect}
              lang={lang}
            />
          </div>
        )}
      </AnimatePresence>

      <div className="inline-flex items-center gap-1.5">
        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          onContextMenu={e => e.preventDefault()}
          onPointerDown={e => {
            e.stopPropagation();
            pointerStartRef.current = { x: e.clientX, y: e.clientY };
            startHold();
          }}
          onPointerUp={cancelHold}
          onPointerCancel={cancelHold}
          onClick={handleQuickTap}
          style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', touchAction: dockOpen ? 'none' : 'manipulation' }}
          className={`relative inline-flex items-center gap-2 py-1.5 min-h-[36px] text-[13px] transition-colors cursor-pointer select-none ${
            activeDef ? 'text-white font-semibold' : 'text-[#A6A7B2] hover:text-white'
          }`}
        >
          <ReactionBurstEffect bursts={bursts} />

          <motion.span
            key={myReaction || 'none'}
            initial={{ scale: 0.65, rotate: -10 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 20 }}
            className="flex items-center justify-center"
          >
            {activeDef ? activeDef.renderIcon(compact ? 19 : 21) : <ThumbsUp className={compact ? 'w-[18px] h-[18px]' : 'w-5 h-5'} strokeWidth={1.9} />}
          </motion.span>

          <span
            style={activeDef ? { color: activeDef.accent } : undefined}
            className={`text-[12.5px] ${totalCount > 0 ? 'hidden sm:inline' : ''}`}
          >
            {activeDef ? (lang === 'en' ? activeDef.labelEn : activeDef.label) : lang === 'en' ? 'Like' : 'إعجاب'}
          </span>
        </motion.button>

        {totalCount > 0 && (
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              if (onOpenReactors) onOpenReactors();
              else handleQuickTap(e);
            }}
            title={lang === 'en' ? 'View reactions' : 'عرض المتفاعلين'}
            className="inline-flex items-center gap-1 ps-1.5 py-1 border-s border-white/[0.12] hover:opacity-90 cursor-pointer transition-opacity"
          >
            {topReactionKeys.length > 0 && (
              <span className="flex items-center -space-x-1 rtl:space-x-reverse">
                {topReactionKeys.map(k => (
                  <span key={k} className="inline-flex">
                    {resolveReaction(k).renderIcon(15)}
                  </span>
                ))}
              </span>
            )}
            <span className="font-mono-num text-[12px] text-[#D4D4D8]">{totalCount}</span>
          </button>
        )}
      </div>
    </div>
  );
}

/** Crisp Sculpted Reaction Counter Pill (Containerless Floating Style!) */
export function TelegramReactionPill({
  reactionKey,
  count,
  active,
  hasAi = false,
  onToggle,
}: {
  reactionKey: string;
  count: number;
  active: boolean;
  hasAi?: boolean;
  onToggle: () => void;
}) {
  const def = resolveReaction(reactionKey);
  const [bursts, setBursts] = useState<BurstEvent[]>([]);

  function handleClick(e: React.MouseEvent) {
    e.stopPropagation();
    if (!active) {
      const uid = Date.now() + Math.random();
      setBursts(prev => [...prev.slice(-2), { uid, reactionId: def.id }]);
      window.setTimeout(() => setBursts(prev => prev.filter(x => x.uid !== uid)), 620);
    }
    onToggle();
  }

  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.92 }}
      onClick={handleClick}
      title={hasAi ? 'تفاعل معه LM AI أيضًا' : undefined}
      className={`relative shrink-0 px-0.5 py-0.5 text-xs flex items-center gap-1 transition-colors cursor-pointer select-none ${
        active
          ? 'text-white font-bold'
          : hasAi
            ? 'text-[#25F4EE] font-semibold'
            : 'text-[#C4C4CC] hover:text-white'
      }`}
    >
      <ReactionBurstEffect bursts={bursts} />
      <span className="flex items-center justify-center">{def.renderIcon(16)}</span>
      {hasAi && <Sparkles className="w-2.5 h-2.5 text-[#25F4EE] shrink-0" />}
      <span className="text-[11px] font-mono-num font-semibold">{count}</span>
    </motion.button>
  );
}
