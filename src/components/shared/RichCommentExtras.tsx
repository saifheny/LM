import React, { useEffect, useRef, useState } from 'react';
import { AtSign, Heart, Loader2, Mic, Pin, SmilePlus, X } from 'lucide-react';
import type { Lang } from '../../types';
import { apiUploadFile } from '../../lib/api';
import { NavAiIcon } from './Icons2026Pro';
import { ChromeArrowButton } from './HardwareUI';
import { StickerAttachment } from './StickerAttachment';
import { StickerTrayPanel } from './StickerPickerSheet';
import { StickerStudioModal } from './StickerStudioModal';

export async function uploadCommentImageFile(file: File): Promise<string> {
  const res = await apiUploadFile(file, 'post_image');
  return res.url;
}

/**
 * Renders comment/reply attached image thumbnail (TikTok/Facebook compact clickable frame)
 * and/or authentic TikTok photo/animated-video Sticker.
 */
export function CommentMediaAttachmentView({
  imageUrl,
  stickerUrl,
  stickerAudioUrl,
  currentUserId,
  onOpenImage,
}: {
  imageUrl?: string | null;
  stickerUrl?: string | null;
  stickerAudioUrl?: string | null;
  currentUserId?: string;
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
          currentUserId={currentUserId}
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
 * Compact preview chip shown inside the comment composer while uploading or staging an image reply.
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

const TIKTOK_QUICK_EMOJIS = ['😂', '😍', '😭', '❤️', '🔥', '👏', '🤩'];

/**
 * Authentic TikTok-style Comment Composer:
 * - Collapsed idle state: compact single pill with ONE combined Media/Sticker button + AI + Mic
 * - Expanded writing state (auto-triggered on focus/type/drawer): roomy top multi-line textarea
 *   above quick emojis and a dedicated bottom toolbar row (Text top, Tools bottom)
 * - Unified Photo + Sticker Drawer inside one trigger (NO duplicate side-by-side icons!)
 */
export function TikTokCommentComposer({
  userId,
  lang,
  value,
  onChange,
  onSubmit,
  imageUrl,
  uploadingImage,
  onPickImageFile,
  onClearImage,
  onSelectSticker,
  aiMode,
  onToggleAiMode,
  onStartVoice,
  disabled,
  placeholder,
}: {
  userId: string;
  lang: Lang;
  value: string;
  onChange: (next: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  imageUrl: string | null;
  uploadingImage: boolean;
  onPickImageFile: (file: File) => void;
  onClearImage: () => void;
  onSelectSticker: (sticker: { imageUrl: string; audioUrl?: string | null; title?: string }) => void;
  aiMode: boolean;
  onToggleAiMode: () => void;
  onStartVoice: () => void;
  disabled?: boolean;
  placeholder: string;
}) {
  const [focused, setFocused] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);

  const rootRef = useRef<HTMLFormElement | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const isExpanded = focused || Boolean(value.trim()) || Boolean(imageUrl) || uploadingImage || trayOpen;
  const canSend = Boolean(value.trim() || imageUrl) && !uploadingImage && !disabled;

  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = isExpanded ? '52px' : '22px';
    const sh = el.scrollHeight;
    const minH = isExpanded ? 52 : 22;
    el.style.height = `${Math.min(140, Math.max(minH, sh))}px`;
  }, [value, isExpanded]);

  useEffect(() => {
    if (!isExpanded) return;
    const onOutside = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setFocused(false);
        setTrayOpen(false);
      }
    };
    document.addEventListener('pointerdown', onOutside, true);
    return () => document.removeEventListener('pointerdown', onOutside, true);
  }, [isExpanded]);

  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = Array.from(e.clipboardData?.items || []);
    for (const it of items) {
      if (it.type.startsWith('image/')) {
        const f = it.getAsFile();
        if (f) {
          e.preventDefault();
          onPickImageFile(f);
        }
        break;
      }
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (canSend) {
        onSubmit(e as unknown as React.FormEvent);
        setTrayOpen(false);
        setFocused(false);
      }
    }
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSend) return;
    onSubmit(e);
    setTrayOpen(false);
    setFocused(false);
  }

  return (
    <>
      <form
        ref={rootRef}
        onSubmit={handleFormSubmit}
        className={`w-full transition-all duration-200 ${
          isExpanded
            ? 'rounded-[22px] bg-[#16171F]/98 backdrop-blur-2xl border border-white/[0.15] shadow-2xl p-3 space-y-2'
            : 'rounded-[24px] lm-composer-glass ps-4 pe-1.5 py-1.5 min-h-[46px] flex items-center gap-2'
        }`}
      >
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          onChange={e => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) {
              setTrayOpen(false);
              onPickImageFile(f);
            }
          }}
          className="hidden"
        />

        {/* Staged Photo Preview (Expanded Mode) */}
        {isExpanded && (imageUrl || uploadingImage) && (
          <CommentImagePreviewChip imageUrl={imageUrl} uploading={uploadingImage} onRemove={onClearImage} />
        )}

        {/* Textarea — On TOP in Expanded Mode, Single Compact Row in Collapsed Mode */}
        <textarea
          ref={taRef}
          rows={1}
          value={value}
          onChange={e => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onPaste={handlePaste}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={`scroll-mb-28 bg-transparent text-[14.5px] leading-[1.55] text-[#F1F1F2] placeholder:text-[#8E8E93] outline-none resize-none overflow-y-auto text-start ${
            isExpanded ? 'w-full min-h-[52px]' : 'flex-1 min-w-0 py-0'
          }`}
        />

        {/* Collapsed Single-Line End Controls vs Expanded Two-Row Bottom Toolbar */}
        {!isExpanded ? (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleAiMode}
              title={lang === 'en' ? 'Toggle LM AI' : 'تفعيل أو إيقاف الذكاء الاصطناعي'}
              className={`h-7 px-2 rounded-full inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer transition-colors ${
                aiMode
                  ? 'bg-[#7C5CFF]/30 text-white border border-[#7C5CFF]/60'
                  : 'bg-white/[0.06] text-[#A1A1AA] hover:text-white border border-white/[0.08]'
              }`}
            >
              <NavAiIcon active={aiMode} className="w-3.5 h-3.5" />
              <span>AI</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFocused(true);
                setTrayOpen(true);
              }}
              title={lang === 'en' ? 'Stickers & Photo' : 'ملصقات وصور'}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-[#25F4EE] cursor-pointer transition-colors"
            >
              <SmilePlus className="w-[18px] h-[18px]" strokeWidth={1.9} />
            </button>

            <button
              type="button"
              onClick={onStartVoice}
              title={lang === 'en' ? 'Voice comment' : 'رد صوتي'}
              className="chrome-rim-btn w-[36px] h-[36px] shrink-0 cursor-pointer"
            >
              <span className="chrome-rim-btn-inner text-[#D4D4D8] hover:text-white transition-colors">
                <Mic className="w-[16px] h-[16px]" strokeWidth={1.9} />
              </span>
            </button>
          </div>
        ) : (
          <div className="space-y-2 pt-1.5 border-t border-white/[0.07]">
            {/* Quick TikTok Emoji Strip */}
            <div className="flex items-center justify-between gap-1 overflow-x-auto no-scrollbar">
              {TIKTOK_QUICK_EMOJIS.map(em => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    onChange(`${value}${em}`);
                    taRef.current?.focus();
                  }}
                  className="text-[18px] leading-none p-1 rounded-lg hover:bg-white/[0.08] cursor-pointer transition-transform active:scale-90 shrink-0"
                >
                  {em}
                </button>
              ))}
            </div>

            {/* Bottom Controls Row: Start Tools + End Send/Mic */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onChange(value && !value.endsWith(' ') ? `${value} @` : `${value}@`);
                    taRef.current?.focus();
                  }}
                  title={lang === 'en' ? 'Mention user' : 'منشن لشخص'}
                  className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[#D4D4D8] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                >
                  <AtSign className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setTrayOpen(v => !v)}
                  title={lang === 'en' ? 'Stickers & Photo' : 'ملصقات وصور'}
                  className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                    trayOpen || imageUrl
                      ? 'bg-[#25F4EE]/20 text-[#25F4EE]'
                      : 'bg-white/[0.06] hover:bg-white/[0.12] text-[#D4D4D8] hover:text-white'
                  }`}
                >
                  <SmilePlus className="w-4 h-4" strokeWidth={2} />
                </button>

                <button
                  type="button"
                  onClick={onToggleAiMode}
                  title={lang === 'en' ? 'Toggle LM AI' : 'تفعيل أو إيقاف الذكاء الاصطناعي'}
                  className={`h-8 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer transition-colors ${
                    aiMode
                      ? 'bg-[#7C5CFF]/35 text-white border border-[#7C5CFF]/60'
                      : 'bg-white/[0.06] text-[#A1A1AA] hover:text-white border border-white/[0.08]'
                  }`}
                >
                  <NavAiIcon active={aiMode} className="w-3.5 h-3.5" />
                  <span>AI</span>
                </button>
              </div>

              {value.trim() || imageUrl ? (
                <ChromeArrowButton type="submit" disabled={!canSend} size={36} />
              ) : (
                <button
                  type="button"
                  onClick={onStartVoice}
                  title={lang === 'en' ? 'Voice comment' : 'رد صوتي'}
                  className="chrome-rim-btn w-[36px] h-[36px] shrink-0 cursor-pointer"
                >
                  <span className="chrome-rim-btn-inner text-[#D4D4D8] hover:text-white transition-colors">
                    <Mic className="w-[16px] h-[16px]" strokeWidth={1.9} />
                  </span>
                </button>
              )}
            </div>

            {/* Unified TikTok Drawer (My Stickers + Favorites + Photo Picker inside ONE icon!) */}
            {trayOpen && (
              <div className="pt-2 border-t border-white/[0.07]">
                <StickerTrayPanel
                  compact
                  userId={userId}
                  lang={lang}
                  active={trayOpen}
                  onPickPhoto={() => fileRef.current?.click()}
                  onSelectSticker={s => {
                    setTrayOpen(false);
                    setFocused(false);
                    onSelectSticker(s);
                  }}
                  onOpenFullStudio={() => setStudioOpen(true)}
                />
              </div>
            )}
          </div>
        )}
      </form>

      <StickerStudioModal
        open={studioOpen}
        userId={userId}
        lang={lang}
        onClose={() => setStudioOpen(false)}
        onCreated={stk => {
          setStudioOpen(false);
          setTrayOpen(false);
          setFocused(false);
          onSelectSticker({ imageUrl: stk.imageUrl, audioUrl: stk.audioUrl, title: stk.title });
        }}
      />
    </>
  );
}
