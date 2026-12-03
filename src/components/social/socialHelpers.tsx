import React from 'react';
import type { Lang, QuotedPostSummary } from '../../types';
import { UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { MediaCollageGrid } from '../shared/MediaCollageGrid';
import { SmartVoicePill } from '../shared/VoiceStudio2026';
import { StickerAttachment } from '../shared/StickerAttachment';
import { TRANSLATE_SHEET_LANGUAGES } from '../shared/TranslateSheetModal';
import { formatRelativeTime } from '../../lib/time';

export const COMMENT_TRANSLATE_LANGS = TRANSLATE_SHEET_LANGUAGES.map(l => ({
  code: l.code,
  label: l.native,
}));

export function formatDurationMMSS(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function isVideoMediaUrl(url: string): boolean {
  return /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url);
}

export function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function countTags(s: string): number {
  return new Set((String(s || '').match(/#[\p{L}\p{N}_]+/gu) || []).map(tag => tag.toLowerCase())).size;
}

interface QuotedPostCardProps {
  quoted: QuotedPostSummary;
  lang: Lang;
  depth?: number;
  onOpenProfile?: (userId: string) => void;
}

export const QuotedPostCard = React.memo(function QuotedPostCard({
  quoted,
  lang,
  depth = 0,
  onOpenProfile,
}: QuotedPostCardProps) {
  if (!quoted || depth > 2) return null;
  const mediaList =
    quoted.mediaUrls && quoted.mediaUrls.length > 0
      ? quoted.mediaUrls
      : quoted.mediaUrl
        ? [quoted.mediaUrl]
        : [];

  return (
    <div
      onClick={e => {
        e.stopPropagation();
        onOpenProfile?.(quoted.userId);
      }}
      className={`rounded-2xl border border-white/[0.1] hover:border-white/[0.22] p-3 space-y-2 cursor-pointer transition-colors ${
        depth === 0 ? 'mt-3 bg-[#111116]' : 'mt-2 bg-[#0B0C11]'
      }`}
    >
      <div className="flex items-center gap-2 text-xs min-w-0">
        <UserAvatar initials={quoted.avatarInitials} avatarUrl={quoted.avatarUrl} size={22} />
        <span className="font-semibold text-white truncate">{quoted.displayName}</span>
        {quoted.verified && <VerifiedIcon />}
        <span className="text-[#585860]">·</span>
        <span className="text-[10.5px] text-[#7A7A85] shrink-0">{formatRelativeTime(quoted.createdAt, lang)}</span>
      </div>

      {quoted.content && (
        <div className="text-[13px] text-[#D4D4D8] leading-relaxed line-clamp-4 whitespace-pre-wrap">
          {quoted.content}
        </div>
      )}

      {quoted.stickerUrl && (
        <div onClick={e => e.stopPropagation()}>
          <StickerAttachment
            imageUrl={quoted.stickerUrl}
            audioUrl={quoted.stickerAudioUrl}
            size="comment"
            alt="ملصق"
          />
        </div>
      )}

      {quoted.musicUrl && mediaList.length === 0 && (
        <div onClick={e => e.stopPropagation()} className="max-w-[300px]">
          <SmartVoicePill
            url={quoted.musicUrl}
            transcript={quoted.musicTranscript}
            title={quoted.musicTitle || (lang === 'en' ? 'Attached Audio' : 'مقطع صوتي')}
            compact
          />
        </div>
      )}

      {mediaList.length > 0 && (
        <div className="rounded-xl overflow-hidden border border-white/[0.08]">
          <MediaCollageGrid urls={mediaList} onSelect={() => {}} />
        </div>
      )}

      {quoted.quotedPost && (
        <QuotedPostCard quoted={quoted.quotedPost} lang={lang} depth={depth + 1} onOpenProfile={onOpenProfile} />
      )}
    </div>
  );
});
