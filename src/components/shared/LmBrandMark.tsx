import React, { useEffect, useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import type { Components } from 'react-markdown';
import { segmentLineWithProfanitySpoilers } from '../../lib/profanityFilter';

export function LmBrandMark({ size = 34 }: { size?: number }) {
  return (
    <div
      style={{ width: size, height: size }}
      className="bg-transparent text-white flex items-center justify-center shrink-0 select-none relative"
    >
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none">
        <ellipse cx="20" cy="20" rx="17" ry="6.5" transform="rotate(-24 20 20)" stroke="#25F4EE" strokeOpacity="0.55" strokeWidth="1.35" />
        <ellipse cx="20" cy="20" rx="17" ry="6.5" transform="rotate(24 20 20)" stroke="#FFFFFF" strokeOpacity="0.25" strokeWidth="1.1" />
        <path d="M9.5 13V26.5H17.5" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M20.5 26.5V13L25.5 21.5L30.5 13V26.5" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="33.5" cy="11.5" r="1.6" fill="#25F4EE" />
      </svg>
    </div>
  );
}

/**
 * Containerless Deep-Space Black "LM / CONNECTED WORLD" Share Showcase Emblem (Zero borders, zero boxes)
 */
export function LmConnectedWorldEmblem({ compact = false }: { compact?: boolean }) {
  return (
    <div
      dir="ltr"
      className={`relative bg-black flex flex-col items-center justify-center overflow-hidden select-none ${
        compact ? 'w-12 h-12 rounded-xl' : 'w-full py-5 px-4'
      }`}
    >
      <img
        src="/lm-share-world.jpg"
        alt="LM Connected World"
        className="w-full h-full object-cover block"
      />
    </div>
  );
}

/**
 * Luxury Distinct AI Summon Emblem — unmistakably marks any user message/comment/voice calling LM AI
 */
export function AiSummonBadge({ label = 'AI', compact = false }: { label?: string; compact?: boolean }) {
  return (
    <span className={`lm-ai-badge ${compact ? '!px-1.5 !py-[1px] !text-[9px]' : ''}`}>
      <Sparkles className={compact ? 'w-2.5 h-2.5 fill-current' : 'w-3 h-3 fill-current'} strokeWidth={1.8} />
      <span className="font-mono-num leading-none">{label}</span>
    </span>
  );
}

export function UserAvatar({
  initials,
  color = '#27272A',
  avatarUrl,
  size = 40,
  online = false,
}: {
  initials: string;
  color?: string;
  avatarUrl?: string | null;
  size?: number;
  online?: boolean;
}) {
  const [imgErr, setImgErr] = useState(false);

  useEffect(() => {
    setImgErr(false);
  }, [avatarUrl]);

  const isNeutralAvatar = avatarUrl === 'lm:neutral';
  const isAiBotAvatar = typeof avatarUrl === 'string' && avatarUrl.startsWith('lm:ai-bot:');
  const isArtAvatar = typeof avatarUrl === 'string' && avatarUrl.startsWith('lm:art:');
  const aiAccent = isAiBotAvatar ? (avatarUrl.split(':')[3] || '#25F4EE') : '#25F4EE';
  const artParts = isArtAvatar ? avatarUrl.split(':') : [];
  const artStyle = artParts[2] || 'monogram';
  const artBg1 = artParts[3] ? `#${artParts[3].replace(/^#/, '')}` : '#1E1B4B';
  const artBg2 = artParts[4] ? `#${artParts[4].replace(/^#/, '')}` : '#0F766E';
  const artAccent = artParts[5] ? `#${artParts[5].replace(/^#/, '')}` : '#38BDF8';
  const artUid = isArtAvatar ? avatarUrl.replace(/[^a-zA-Z0-9]/g, '') : '';

  return (
    <div style={{ width: size, height: size }} className="relative shrink-0 select-none">
      {isArtAvatar ? (
        <div
          style={{
            width: size,
            height: size,
            background: `linear-gradient(135deg, ${artBg1} 0%, ${artBg2} 100%)`,
          }}
          className="rounded-full border border-white/[0.14] flex items-center justify-center overflow-hidden shadow-inner relative"
        >
          {artStyle === 'portrait_classic' || artStyle === 'portrait_glasses' || artStyle === 'portrait_wave' ? (
            <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
              <circle cx="50" cy="14" r="14" fill={artAccent} fillOpacity="0.18" />
              <path
                d="M14 58C15.8 45.5 22.8 40 32 40C41.2 40 48.2 45.5 50 58"
                fill="#FFFFFF"
                fillOpacity="0.9"
              />
              <circle cx="32" cy="24" r="10.5" fill="#FFFFFF" fillOpacity="0.95" />
              {artStyle === 'portrait_wave' && (
                <path
                  d="M21.5 22C23.5 14 39 12 42.5 22C42 15.5 37 11 31.5 11C25 11 21 16 21.5 22Z"
                  fill={artBg1}
                  fillOpacity="0.72"
                />
              )}
              {artStyle === 'portrait_glasses' && (
                <g stroke={artBg1} strokeWidth="1.9" fill="none">
                  <rect x="23" y="21.5" width="7.2" height="4.8" rx="2" />
                  <rect x="33.8" y="21.5" width="7.2" height="4.8" rx="2" />
                  <path d="M30.2 23.8H33.8" />
                </g>
              )}
            </svg>
          ) : artStyle === 'dunes' ? (
            <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
              <circle cx="44" cy="20" r="8" fill={artAccent} fillOpacity="0.9" />
              <path d="M0 44C14 34 26 36 38 43C48 49 56 42 64 39V64H0V44Z" fill="#0B0F17" fillOpacity="0.45" />
              <path d="M0 50C18 42 32 48 48 43C55 41 60 44 64 46V64H0V50Z" fill="#0B0F17" fillOpacity="0.65" />
            </svg>
          ) : artStyle === 'orbit' ? (
            <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
              <circle cx="32" cy="32" r="20" stroke={artAccent} strokeOpacity="0.45" strokeWidth="1.6" strokeDasharray="4 4" />
              <ellipse cx="32" cy="32" rx="24" ry="9" transform="rotate(-24 32 32)" stroke="#FFFFFF" strokeOpacity="0.65" strokeWidth="1.6" />
              <circle cx="32" cy="32" r="8.5" fill={artAccent} />
              <circle cx="51" cy="23" r="3" fill="#FFFFFF" />
            </svg>
          ) : artStyle === 'prism' ? (
            <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
              <defs>
                <linearGradient id={`p_${artUid}`} x1="8" y1="8" x2="56" y2="56">
                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.88" />
                  <stop offset="100%" stopColor={artAccent} stopOpacity="0.45" />
                </linearGradient>
              </defs>
              <polygon points="32,12 52,32 32,52 12,32" fill={`url(#p_${artUid})`} />
              <polygon points="32,12 52,32 32,34" fill="#FFFFFF" fillOpacity="0.28" />
            </svg>
          ) : artStyle === 'botanic' ? (
            <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
              <path d="M18 46C18 28 32 16 48 16C48 34 36 46 18 46Z" fill={artAccent} fillOpacity="0.82" />
              <path d="M22 42L44 20" stroke={artBg1} strokeWidth="2.2" strokeLinecap="round" />
              <circle cx="20" cy="20" r="4.5" fill="#FFFFFF" fillOpacity="0.55" />
            </svg>
          ) : (
            <span
              style={{
                color: '#FFFFFF',
                fontSize: Math.max(11, Math.round(size * 0.36)),
                textShadow: `0 2px 10px ${artAccent}66`,
              }}
              className="font-bold tracking-tight relative z-10"
            >
              {initials}
            </span>
          )}
        </div>
      ) : isAiBotAvatar ? (
        <div
          style={{
            width: size,
            height: size,
            borderColor: `${aiAccent}55`,
            boxShadow: `inset 0 0 10px ${aiAccent}22`,
          }}
          className="rounded-full border bg-[#0D111A] flex items-center justify-center overflow-hidden"
        >
          {/* Distinct Minimal Geometric AI Companion Vector Emblem (NEVER a human face!) */}
          <svg width={Math.round(size * 0.6)} height={Math.round(size * 0.6)} viewBox="0 0 24 24" fill="none">
            <rect x="4" y="6" width="16" height="12" rx="5" stroke={aiAccent} strokeWidth="1.9" />
            <circle cx="9.5" cy="12" r="1.4" fill={aiAccent} />
            <circle cx="14.5" cy="12" r="1.4" fill={aiAccent} />
            <path d="M12 2.5V6" stroke={aiAccent} strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="12" cy="2.5" r="1.1" fill="#FFFFFF" />
          </svg>
        </div>
      ) : isNeutralAvatar ? (
        <div
          style={{ width: size, height: size }}
          className="rounded-full border border-white/[0.14] bg-gradient-to-b from-[#23232D] to-[#111117] flex items-center justify-center overflow-hidden shadow-inner"
        >
          {/* Universally Gender-Neutral Sculpted Silhouette Avatar (Zero gender markers) */}
          <svg
            width={Math.round(size * 0.62)}
            height={Math.round(size * 0.62)}
            viewBox="0 0 32 32"
            fill="none"
            className="text-[#D4D4DC]"
          >
            <circle cx="16" cy="11.5" r="5.2" fill="currentColor" fillOpacity="0.88" />
            <path
              d="M6.5 26.8C7.4 21.8 11.2 19 16 19C20.8 19 24.6 21.8 25.5 26.8"
              stroke="currentColor"
              strokeWidth="2.8"
              strokeLinecap="round"
              fill="currentColor"
              fillOpacity="0.22"
            />
          </svg>
        </div>
      ) : avatarUrl && !imgErr ? (
        <img
          src={avatarUrl}
          alt={initials}
          onError={() => setImgErr(true)}
          style={{ width: size, height: size }}
          className="rounded-full object-cover block border border-white/[0.1]"
        />
      ) : (
        <div
          style={{
            width: size,
            height: size,
            backgroundColor: '#141417',
            borderColor: color ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.1)',
            fontSize: Math.max(11, Math.round(size * 0.34)),
          }}
          className="rounded-full border flex items-center justify-center font-semibold text-[#E4E4E7] tracking-tight"
        >
          {initials}
        </div>
      )}
      {online && (
        <span
          style={{ width: Math.max(9, size * 0.24), height: Math.max(9, size * 0.24) }}
          className="absolute bottom-0 end-0 rounded-full bg-[#22C55E] border-2 border-black"
        />
      )}
    </div>
  );
}

export function VerifiedIcon() {
  return (
    <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-[#F5F5F7] text-black shrink-0">
      <Check className="w-2.5 h-2.5" strokeWidth={3.2} />
    </span>
  );
}

/** Shared ReactMarkdown link renderer with bright white specular shine effect */
export const MARKDOWN_LINK_COMPONENTS: Components = {
  a: ({ href, children, ...props }) => (
    <a
      {...props}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={e => e.stopPropagation()}
      className="lm-link-shine"
    >
      {children}
    </a>
  ),
};

const RICH_ENTITY_RX = /(https?:\/\/[^\s<>()]+|www\.[^\s<>()]+|@[A-Za-z0-9_]{2,30}|#[\p{L}\p{N}_]{2,40})/giu;

function renderTextWithRichEntities(
  str: string,
  keyPrefix: string,
  onMentionClick?: (username: string) => void,
  onHashtagClick?: (tag: string) => void
) {
  const nodes: React.ReactNode[] = [];
  let lastIdx = 0;
  RICH_ENTITY_RX.lastIndex = 0;

  let m: RegExpExecArray | null;
  let tokenIdx = 0;
  while ((m = RICH_ENTITY_RX.exec(str)) !== null) {
    const matchText = m[0];
    const start = m.index;
    const prevChar = start > 0 ? str[start - 1] : '';

    // Avoid matching emails like name@domain.com as @mentions
    if (matchText.startsWith('@') && /[A-Za-z0-9._+-]/.test(prevChar)) {
      continue;
    }

    if (start > lastIdx) {
      nodes.push(
        <React.Fragment key={`${keyPrefix}-txt-${tokenIdx++}`}>{str.slice(lastIdx, start)}</React.Fragment>
      );
    }

    if (/^(https?:\/\/|www\.)/i.test(matchText)) {
      const href = /^https?:\/\//i.test(matchText) ? matchText : `https://${matchText}`;
      nodes.push(
        <a
          key={`${keyPrefix}-lnk-${tokenIdx++}`}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={e => e.stopPropagation()}
          dir="ltr"
          className="lm-link-shine"
        >
          {matchText}
        </a>
      );
    } else if (matchText.startsWith('@')) {
      const handle = matchText.slice(1);
      nodes.push(
        onMentionClick ? (
          <button
            key={`${keyPrefix}-mnt-${tokenIdx++}`}
            type="button"
            dir="ltr"
            onClick={e => {
              e.stopPropagation();
              onMentionClick(handle);
            }}
            className="inline font-semibold text-[#FBBF24] hover:text-[#FDE68A] hover:underline cursor-pointer transition-colors"
          >
            {matchText}
          </button>
        ) : (
          <span key={`${keyPrefix}-mnt-${tokenIdx++}`} dir="ltr" className="font-semibold text-[#FBBF24]">
            {matchText}
          </span>
        )
      );
    } else if (matchText.startsWith('#')) {
      const tag = matchText.slice(1);
      nodes.push(
        onHashtagClick ? (
          <button
            key={`${keyPrefix}-tag-${tokenIdx++}`}
            type="button"
            onClick={e => {
              e.stopPropagation();
              onHashtagClick(tag);
            }}
            className="lm-hashtag-mirror inline-block cursor-pointer"
          >
            {matchText}
          </button>
        ) : (
          <span key={`${keyPrefix}-tag-${tokenIdx++}`} className="lm-hashtag-mirror inline-block">
            {matchText}
          </span>
        )
      );
    }

    lastIdx = start + matchText.length;
  }

  if (lastIdx < str.length) {
    nodes.push(<React.Fragment key={`${keyPrefix}-end`}>{str.slice(lastIdx)}</React.Fragment>);
  }
  return nodes;
}

/**
 * Inline Telegram-style frosted particle spoiler blur for profanity (±1 surrounding word).
 * Tap reveals smoothly with an expanding center-outward blur dissolve.
 */
export function InlineProfanitySpoiler({ children }: { children: React.ReactNode }) {
  const [revealed, setRevealed] = useState(false);
  return (
    <span
      role="button"
      tabIndex={0}
      onClick={e => {
        e.stopPropagation();
        setRevealed(v => !v);
      }}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          setRevealed(v => !v);
        }
      }}
      title={revealed ? 'انقر لإخفاء الكلام' : 'محتوى حساس — اضغط للعرض'}
      className={`relative inline-block rounded-md px-1.5 -mx-0.5 align-baseline cursor-pointer transition-all duration-300 ${
        revealed ? '' : 'bg-white/[0.06] overflow-hidden'
      }`}
    >
      <span
        className={`inline transition-[filter,opacity,color,text-shadow] duration-400 ease-out ${
          revealed ? 'blur-0 opacity-100 select-text' : 'lm-spoiler-text-hidden blur-[4px] opacity-85 select-none'
        }`}
      >
        {children}
      </span>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 rounded-md lm-spoiler-particles-a transition-[opacity,transform] duration-400 ease-out ${
          revealed ? 'opacity-0 scale-125' : 'opacity-90 scale-100'
        }`}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 rounded-md lm-spoiler-particles-b transition-[opacity,transform] duration-500 ease-out ${
          revealed ? 'opacity-0 scale-150' : 'opacity-75 scale-100'
        }`}
      />
    </span>
  );
}

/**
 * Plain-text wrapper that blurs profane phrases ±1 word for Live comments and pinned previews.
 */
export function SpoilerAwareText({ text, className = '' }: { text: string; className?: string }) {
  const segments = React.useMemo(() => segmentLineWithProfanitySpoilers(text || '', 1), [text]);
  return (
    <span className={className}>
      {segments.map((seg, idx) =>
        seg.isSpoiler ? (
          <InlineProfanitySpoiler key={idx}>{seg.text}</InlineProfanitySpoiler>
        ) : (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        )
      )}
    </span>
  );
}

export function RichMessageText({
  text,
  onMentionClick,
  onHashtagClick,
  maxChars,
  lang = 'ar',
}: {
  text: string;
  onMentionClick?: (username: string) => void;
  onHashtagClick?: (tag: string) => void;
  maxChars?: number;
  lang?: 'ar' | 'en';
}) {
  const [expanded, setExpanded] = React.useState(false);

  // Unified Text + Hashtag Collapsing:
  // If there are > 2 hashtags in text, show up to the 1st hashtag + "عرض المزيد".
  // If text length > maxChars, clamp smoothly at maxChars and show "عرض المزيد".
  const { displayText, isTruncated } = React.useMemo(() => {
    const raw = text || '';
    const tagMatches = [...raw.matchAll(/#[\p{L}\p{N}_]+/gu)];
    let cutoff = raw.length;
    if (maxChars && raw.length > maxChars) {
      cutoff = Math.min(cutoff, maxChars);
    }
    if (tagMatches.length > 2) {
      const firstTag = tagMatches[0];
      const firstTagEnd = (firstTag.index ?? 0) + firstTag[0].length;
      if (firstTagEnd < raw.length) {
        cutoff = Math.min(cutoff, firstTagEnd);
      }
    }
    if (cutoff < raw.length && !expanded) {
      return {
        displayText: `${raw.slice(0, cutoff).trimEnd()}...`,
        isTruncated: true,
      };
    }
    return {
      displayText: raw,
      isTruncated: cutoff < raw.length,
    };
  }, [text, maxChars, expanded]);

  const lines = displayText.split('\n');
  const renderFormattedFragment = (frag: string, fragKey: string) => {
    const tokens = frag.split(/(\*\*[^*]+\*\*|`[^`]+`|_[^_]+_)/g);
    return tokens.map((tok, i) => {
      if (tok.startsWith('**') && tok.endsWith('**')) {
        return <strong key={`${fragKey}-${i}`} className="font-semibold text-white">{tok.slice(2, -2)}</strong>;
      }
      if (tok.startsWith('`') && tok.endsWith('`')) {
        return (
          <code key={`${fragKey}-${i}`} dir="ltr" className="px-1.5 py-0.5 rounded bg-white/[0.07] font-mono-num text-[11px] inline-block">
            {tok.slice(1, -1)}
          </code>
        );
      }
      if (tok.startsWith('_') && tok.endsWith('_') && tok.length > 2) {
        return <em key={`${fragKey}-${i}`} className="opacity-85">{tok.slice(1, -1)}</em>;
      }
      return (
        <React.Fragment key={`${fragKey}-${i}`}>
          {renderTextWithRichEntities(tok, `${fragKey}-${i}`, onMentionClick, onHashtagClick)}
        </React.Fragment>
      );
    });
  };

  const renderInline = (line: string, lineIdx: number) => {
    const segments = segmentLineWithProfanitySpoilers(line, 1);
    return segments.map((seg, sIdx) => {
      const content = renderFormattedFragment(seg.text, `${lineIdx}-${sIdx}`);
      if (seg.isSpoiler) {
        return <InlineProfanitySpoiler key={`${lineIdx}-${sIdx}`}>{content}</InlineProfanitySpoiler>;
      }
      return <React.Fragment key={`${lineIdx}-${sIdx}`}>{content}</React.Fragment>;
    });
  };

  return (
    <div className="space-y-1">
      {lines.map((line, idx) => {
        if (!line.trim()) return <div key={idx} className="h-1" />;
        if (line.trim() === '---') return <hr key={idx} className="border-white/[0.08] my-1.5" />;
        if (line.startsWith('> ')) {
          return (
            <div key={idx} className="border-s-2 border-white/25 ps-2.5 py-0.5 text-[#A1A1AA]">
              {renderInline(line.slice(2), idx)}
            </div>
          );
        }
        return <div key={idx}>{renderInline(line, idx)}</div>;
      })}
      {(isTruncated || expanded) && (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            setExpanded(v => !v);
          }}
          className="text-xs font-semibold text-[#A1A1AA] hover:text-white cursor-pointer transition-colors pt-0.5"
        >
          {expanded ? (lang === 'ar' ? 'عرض أقل' : 'Show less') : (lang === 'ar' ? 'عرض المزيد' : 'Show more')}
        </button>
      )}
    </div>
  );
}
