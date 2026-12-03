import React from 'react';
import { Heart, Loader2, Pin, X } from 'lucide-react';
import type { Lang } from '../../types';
import { apiUploadFile } from '../../lib/api';
import { StickerAttachment } from './StickerAttachment';

export async function uploadCommentImageFile(file: File): Promise<string> {
  const res = await apiUploadFile(file, 'post_image');
  return res.url;
}

/**
 * Renders comment/reply attached image thumbnail (TikTok/Facebook compact clickable frame)
 * and/or authentic WhatsApp/TikTok silent or sound Sticker.
 */
export function CommentMediaAttachmentView({
  imageUrl,
  stickerUrl,
  stickerAudioUrl,
  onOpenImage,
}: {
  imageUrl?: string | null;
  stickerUrl?: string | null;
  stickerAudioUrl?: string | null;
  onOpenImage?: (url: string) => void;
}) {
  if (!imageUrl && !stickerUrl) return null;

  return (
    <div className="mt-1.5 flex flex-col items-start gap-2">
      {imageUrl && (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            onOpenImage?.(imageUrl);
          }}
          className="relative rounded-2xl overflow-hidden border border-white/[0.1] bg-[#16171F] w-fit max-w-[168px] sm:max-w-[196px] cursor-pointer hover:brightness-105 transition-all group"
        >
          <img
            src={imageUrl}
            alt="صورة التعليق"
            loading="lazy"
            className="w-auto max-w-full max-h-[168px] object-cover block"
          />
        </button>
      )}
      {stickerUrl && (
        <StickerAttachment
          imageUrl={stickerUrl}
          audioUrl={stickerAudioUrl}
          size="comment"
          alt="ملصق التعليق"
        />
      )}
    </div>
  );
}

/**
 * TikTok-style Pinned Comment & Creator-Liked badges.
 */
export function CommentCreatorMetaBadges({
  isPinned,
  isAuthorLiked,
  lang,
}: {
  isPinned?: boolean;
  isAuthorLiked?: boolean;
  lang: Lang;
}) {
  if (!isPinned && !isAuthorLiked) return null;
  return (
    <div className="mt-1 flex items-center gap-1.5 flex-wrap">
      {isPinned && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#25F4EE]/15 border border-[#25F4EE]/30 text-[10px] font-bold text-[#25F4EE]">
          <Pin className="w-2.5 h-2.5" />
          <span>{lang === 'en' ? 'Pinned' : 'مثبّت'}</span>
        </span>
      )}
      {isAuthorLiked && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FE2C55]/15 border border-[#FE2C55]/30 text-[10px] font-bold text-[#FDA4AF]">
          <Heart className="w-2.5 h-2.5 fill-current" />
          <span>{lang === 'en' ? 'Liked by creator' : 'أعجب به الناشر'}</span>
        </span>
      )}
    </div>
  );
}

/**
 * Compact preview chip shown right above comment composer while uploading or staging an image reply.
 */
export function CommentImagePreviewChip({
  imageUrl,
  uploading,
  onRemove,
}: {
  imageUrl: string | null;
  uploading: boolean;
  onRemove: () => void;
}) {
  if (!imageUrl && !uploading) return null;
  return (
    <div className="w-fit rounded-2xl bg-[#181922]/95 border border-white/[0.12] p-1.5 flex items-center gap-2 shadow-xl">
      {uploading ? (
        <div className="w-12 h-12 rounded-xl bg-white/[0.06] flex items-center justify-center text-[#25F4EE]">
          <Loader2 className="w-4 h-4 animate-spin" />
        </div>
      ) : imageUrl ? (
        <div className="relative">
          <img src={imageUrl} alt="" className="w-14 h-14 rounded-xl object-cover block" />
          <button
            type="button"
            onClick={onRemove}
            aria-label="إزالة الصورة"
            className="absolute -top-1.5 -end-1.5 w-5 h-5 rounded-full bg-black/85 border border-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
