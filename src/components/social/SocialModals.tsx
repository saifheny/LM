import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Download, Heart, ImagePlus, Repeat2, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { Lang, SocialPost, UserProfile } from '../../types';
import { UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { PhotoLens2026Icon } from '../shared/Icons2026Pro';
import { resolveReaction } from '../shared/TelegramReactions';
import { CloseOrbButton, PublishActionButton, StudioModalOverlay } from '../shared/ModalChrome2026';
import { useBackLayer } from '../../context/LayoutContext';
import { apiGet, apiPost, apiUploadFile } from '../../lib/api';
import { countTags, isVideoMediaUrl, QuotedPostCard } from './socialHelpers';

interface LightboxState {
  urls: string[];
  index: number;
  caption: string;
  author: string;
}

/**
 * Full-screen media Lightbox modal with gallery navigation, zoom toggle, download, and quick reuse.
 */
export const SocialLightboxModal = React.memo(function SocialLightboxModal({
  lightbox,
  lang,
  onClose,
  onIndexChange,
  onUsePhoto,
}: {
  lightbox: LightboxState | null;
  lang: Lang;
  onClose: () => void;
  onIndexChange: (nextIndex: number) => void;
  onUsePhoto: (url: string) => void;
}) {
  const [zoomed, setZoomed] = useState(false);

  useBackLayer(Boolean(lightbox), 'soc_lightbox', onClose);

  useEffect(() => {
    setZoomed(false);
  }, [lightbox?.index, lightbox?.urls]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox, onClose]);

  if (!lightbox) return null;

  const currentUrl = lightbox.urls[lightbox.index] || '';
  const isVid = isVideoMediaUrl(currentUrl);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[75] bg-black/92 backdrop-blur-md flex flex-col items-center justify-between p-4"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-full max-w-4xl flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2">
          <CloseOrbButton onClick={onClose} />
          {lightbox.urls.length > 1 && (
            <span className="text-xs font-mono-num text-[#D4D4D8] px-2.5 py-1 rounded-full bg-white/[0.08]">
              {lightbox.index + 1} / {lightbox.urls.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!isVid && (
            <button
              type="button"
              onClick={() => setZoomed(z => !z)}
              title={zoomed ? (lang === 'en' ? 'Zoom out' : 'تصغير') : lang === 'en' ? 'Zoom in' : 'تكبير'}
              className="w-9 h-9 rounded-full bg-white/[0.1] hover:bg-white/[0.2] text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
            </button>
          )}

          {!isVid && currentUrl && (
            <button
              type="button"
              onClick={() => {
                onUsePhoto(currentUrl);
                onClose();
              }}
              className="h-9 px-3 rounded-full bg-white/[0.1] hover:bg-white/[0.2] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'Use in post' : 'استخدام في منشور'}</span>
            </button>
          )}

          {currentUrl && (
            <a
              href={currentUrl}
              download
              target="_blank"
              rel="noopener noreferrer"
              className="w-9 h-9 rounded-full bg-white/[0.1] hover:bg-white/[0.2] text-white flex items-center justify-center transition-colors"
              title={lang === 'en' ? 'Download' : 'تحميل'}
            >
              <Download className="w-4 h-4" />
            </a>
          )}
        </div>
      </div>

      <div
        onClick={e => e.stopPropagation()}
        className="relative flex-1 w-full max-w-5xl flex items-center justify-center overflow-hidden my-3"
      >
        {lightbox.urls.length > 1 && (
          <button
            type="button"
            onClick={() => onIndexChange((lightbox.index - 1 + lightbox.urls.length) % lightbox.urls.length)}
            className="absolute start-2 z-10 w-10 h-10 rounded-full bg-black/60 hover:bg-black/85 border border-white/20 text-white flex items-center justify-center cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}

        {isVid ? (
          <video
            key={currentUrl}
            src={currentUrl}
            controls
            autoPlay
            playsInline
            className="max-w-full max-h-[75vh] rounded-2xl bg-black"
          />
        ) : (
          <img
            src={currentUrl}
            alt={lightbox.author}
            onClick={() => setZoomed(z => !z)}
            className={`max-w-full max-h-[75vh] rounded-2xl object-contain transition-transform duration-200 cursor-pointer ${
              zoomed ? 'scale-125' : 'scale-100'
            }`}
          />
        )}

        {lightbox.urls.length > 1 && (
          <button
            type="button"
            onClick={() => onIndexChange((lightbox.index + 1) % lightbox.urls.length)}
            className="absolute end-2 z-10 w-10 h-10 rounded-full bg-black/60 hover:bg-black/85 border border-white/20 text-white flex items-center justify-center cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}
      </div>

      {(lightbox.author || lightbox.caption) && (
        <div
          onClick={e => e.stopPropagation()}
          className="w-full max-w-2xl text-center space-y-1 px-3 py-2 rounded-2xl bg-white/[0.06] border border-white/[0.08]"
        >
          {lightbox.author && <div className="text-xs font-bold text-white">{lightbox.author}</div>}
          {lightbox.caption && <div className="text-xs text-[#D4D4D8] line-clamp-2">{lightbox.caption}</div>}
        </div>
      )}
    </div>
  );
});

/**
 * Isolated Repost / Quote Post modal.
 */
export const SocialQuoteComposerModal = React.memo(function SocialQuoteComposerModal({
  post,
  user,
  lang,
  onClose,
  onRepost,
  onUploadError,
  onQuotePublished,
}: {
  post: SocialPost | null;
  user: UserProfile;
  lang: Lang;
  onClose: () => void;
  onRepost: (postId: string) => Promise<void>;
  onUploadError: (err: unknown) => void;
  onQuotePublished: () => Promise<void>;
}) {
  const [quoteDraft, setQuoteDraft] = useState('');
  const [quoteMediaUrl, setQuoteMediaUrl] = useState<string | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [publishingQuote, setPublishingQuote] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useBackLayer(Boolean(post), 'soc_quote', onClose);

  useEffect(() => {
    if (post) {
      setQuoteDraft('');
      setQuoteMediaUrl(null);
      setPublishingQuote(false);
      setUploadingMedia(false);
    }
  }, [post?.id]);

  if (!post || typeof document === 'undefined') return null;

  async function handleAttachPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setUploadingMedia(true);
    try {
      const up = await apiUploadFile(f, 'post_image');
      setQuoteMediaUrl(up.url);
    } catch (err) {
      onUploadError(err);
    } finally {
      setUploadingMedia(false);
    }
  }

  async function publishQuotePost() {
    if (!post || publishingQuote || uploadingMedia) return;
    if (!quoteDraft.trim() && !quoteMediaUrl) {
      await onRepost(post.id);
      onClose();
      return;
    }
    if (countTags(quoteDraft) > 5) return;
    setPublishingQuote(true);
    try {
      await apiPost('/api/posts', {
        userId: user.id,
        content: quoteDraft.trim(),
        mediaUrls: quoteMediaUrl ? [quoteMediaUrl] : undefined,
        quotedPostId: post.id,
      });
      setQuoteDraft('');
      setQuoteMediaUrl(null);
      onClose();
      await onQuotePublished();
    } catch (err) {
      onUploadError(err);
    } finally {
      setPublishingQuote(false);
    }
  }

  return createPortal(
    <div
      dir={lang === 'en' ? 'ltr' : 'rtl'}
      style={{ height: 'var(--lm-vv-h, 100dvh)' }}
      className="fixed inset-0 z-[240] lm-surface-canvas text-white flex flex-col overflow-hidden"
    >
      <input ref={fileRef} type="file" accept="image/*" onChange={handleAttachPhoto} className="hidden" />

      {/* Floating Open Borderless Top Header */}
      <header
        style={{ paddingTop: 'max(14px, env(safe-area-inset-top))' }}
        className="pointer-events-none sticky top-0 z-20 px-4 sm:px-6 pb-4 bg-gradient-to-b from-[var(--lm-bg)] via-[color-mix(in_srgb,var(--lm-bg)_72%,transparent)] to-transparent flex items-center justify-between gap-3 shrink-0"
      >
        <div className="pointer-events-auto flex items-center gap-2.5">
          <CloseOrbButton onClick={onClose} title={lang === 'en' ? 'Close' : 'إغلاق'} />
          <span className="text-sm font-bold text-white flex items-center gap-2">
            <Repeat2 className="w-4 h-4 text-[#25F4EE]" />
            <span>{lang === 'en' ? 'Repost & Quote Studio' : 'إعادة النشر والاقتباس'}</span>
          </span>
        </div>

        <div className="pointer-events-auto">
          <PublishActionButton
            type="button"
            disabled={publishingQuote || uploadingMedia || countTags(quoteDraft) > 5}
            loading={publishingQuote}
            label={
              quoteDraft.trim() || quoteMediaUrl
                ? lang === 'en'
                  ? 'Publish Quote'
                  : 'نشر الاقتباس'
                : lang === 'en'
                  ? 'Repost'
                  : 'إعادة نشر'
            }
            onClick={publishQuotePost}
          />
        </div>
      </header>

      {/* Containerless Full-Page Stage (ZERO Boxed Containers!) */}
      <div
        style={{ paddingBottom: 'max(28px, env(safe-area-inset-bottom))' }}
        className="flex-1 overflow-y-auto px-4 sm:px-6 pt-2 max-w-[660px] w-full mx-auto space-y-5"
      >
        {/* Instant One-Tap Direct Repost Action (Open Borderless) */}
        <div className="pb-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={async () => {
              await onRepost(post.id);
              onClose();
            }}
            className={`inline-flex items-center gap-2 text-sm font-bold cursor-pointer transition-colors ${
              post.repostedByMe ? 'text-[#25F4EE]' : 'text-white hover:text-[#25F4EE]'
            }`}
          >
            <Repeat2 className="w-5 h-5" />
            <span>
              {post.repostedByMe
                ? lang === 'en'
                  ? 'Undo direct repost'
                  : 'إلغاء إعادة النشر المباشرة'
                : lang === 'en'
                  ? 'Repost directly to your followers'
                  : 'إعادة نشر مباشرة لمتابعيك'}
            </span>
          </button>

          <span className="text-[11px] font-mono-num text-[#7A7A85]">{post.sharesCount || 0}</span>
        </div>

        {/* Author + Open Borderless Quote Textarea */}
        <div className="flex items-start gap-3">
          <UserAvatar initials={user.avatarInitials} avatarUrl={user.avatarUrl} size={42} />
          <div className="flex-1 min-w-0 space-y-3">
            <div className="text-sm font-bold text-white flex items-center gap-1.5">
              <span>{user.displayName}</span>
              {user.verified && <VerifiedIcon />}
            </div>

            <textarea
              autoFocus
              rows={4}
              value={quoteDraft}
              onChange={e => setQuoteDraft(e.target.value)}
              placeholder={lang === 'en' ? 'Add your thoughts, @mentions or #hashtags...' : 'أضف تعليقك أو رأيك لاقتباس هذا المنشور...'}
              className="w-full bg-transparent text-[16px] leading-relaxed text-white placeholder-[#686A75] outline-none resize-none"
            />

            {countTags(quoteDraft) > 5 && (
              <div className="text-xs font-semibold text-[#FE2C55]">الحد الأقصى هو 5 هاشتاجات فقط.</div>
            )}

            {quoteMediaUrl && (
              <div className="relative w-fit max-w-full">
                <img src={quoteMediaUrl} alt="" className="max-h-60 rounded-2xl object-cover" />
                <button
                  type="button"
                  onClick={() => setQuoteMediaUrl(null)}
                  className="absolute top-2 end-2 w-7 h-7 rounded-full bg-black/80 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Open Floating Toolbar (Quick Photo + Instant Mood Chips) */}
            <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
              <button
                type="button"
                disabled={uploadingMedia}
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D4D4D8] hover:text-[#25F4EE] cursor-pointer"
              >
                <PhotoLens2026Icon active className="w-5 h-5" />
                <span>{uploadingMedia ? (lang === 'en' ? 'Uploading...' : 'جارٍ الرفع...') : lang === 'en' ? 'Add Photo' : 'إرفاق صورة'}</span>
              </button>

              <div className="flex items-center gap-3 text-xs text-[#8E8E93]">
                {['#LM', '#رأي', '#متداول'].map(tag => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setQuoteDraft(prev => (prev.trim() ? `${prev.trim()} ${tag} ` : `${tag} `))}
                    className="hover:text-[#25F4EE] cursor-pointer transition-colors"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>

            {/* Containerless Original Quoted Post (Vertical Accent Hairline ONLY — Zero Boxes!) */}
            <div className="pt-2">
              <QuotedPostCard
                quoted={{
                  id: post.id,
                  userId: post.userId,
                  displayName: post.displayName,
                  username: post.username,
                  avatarInitials: post.avatarInitials,
                  avatarUrl: post.avatarUrl,
                  verified: post.verified,
                  content: post.content,
                  mediaUrl: post.mediaUrl,
                  mediaUrls: post.mediaUrls,
                  musicUrl: post.musicUrl,
                  musicTitle: post.musicTitle,
                  musicTranscript: post.musicTranscript,
                  createdAt: post.createdAt,
                }}
                lang={lang}
              />
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
});

/**
 * Isolated Post Reactions breakdown sheet ("عرض المتفاعلين").
 */
export const SocialReactorsSheet = React.memo(function SocialReactorsSheet({
  post,
  lang,
  onClose,
  onOpenProfile,
}: {
  post: SocialPost | null;
  lang: Lang;
  onClose: () => void;
  onOpenProfile?: (userId: string) => void;
}) {
  const [reactorsList, setReactorsList] = useState<
    Array<{
      userId: string;
      username: string;
      displayName: string;
      avatarInitials: string;
      avatarUrl: string | null;
      verified: boolean;
      reaction: string;
    }>
  >([]);
  const [reactorsFilter, setReactorsFilter] = useState('all');
  const [loadingReactors, setLoadingReactors] = useState(false);

  useBackLayer(Boolean(post), 'soc_reactors', onClose);

  useEffect(() => {
    if (!post) return;
    let cancelled = false;
    setReactorsFilter('all');
    setLoadingReactors(true);
    setReactorsList([]);
    apiGet<{ ok: boolean; reactors: typeof reactorsList }>(`/api/posts/${post.id}/reactions`)
      .then(res => {
        if (!cancelled) setReactorsList(res.reactors || []);
      })
      .catch(() => {
        if (!cancelled) setReactorsList([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingReactors(false);
      });
    return () => {
      cancelled = true;
    };
  }, [post?.id]);

  if (!post) return null;

  const reactionCounts: Record<string, number> = {};
  for (const r of reactorsList) {
    reactionCounts[r.reaction] = (reactionCounts[r.reaction] || 0) + 1;
  }
  const filtered = reactorsFilter === 'all' ? reactorsList : reactorsList.filter(r => r.reaction === reactorsFilter);

  return (
    <StudioModalOverlay onClose={onClose}>
      <div className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Heart className="w-4 h-4 text-[#FE2C55]" />
            <span>{lang === 'en' ? 'Reactions' : 'المتفاعلون'}</span>
          </div>
          <CloseOrbButton onClick={onClose} />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setReactorsFilter('all')}
            className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer shrink-0 ${
              reactorsFilter === 'all' ? 'bg-white text-black' : 'bg-white/[0.07] text-[#A1A1AA] hover:text-white'
            }`}
          >
            {lang === 'en' ? 'All' : 'الكل'} ({reactorsList.length})
          </button>
          {Object.entries(reactionCounts).map(([rxId, cnt]) => {
            const def = resolveReaction(rxId);
            return (
              <button
                key={rxId}
                type="button"
                onClick={() => setReactorsFilter(rxId)}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
                  reactorsFilter === rxId ? 'bg-white text-black' : 'bg-white/[0.07] text-[#D4D4D8] hover:text-white'
                }`}
              >
                {def.renderIcon(15)}
                <span className="font-mono-num">{cnt}</span>
              </button>
            );
          })}
        </div>

        <div className="max-h-[55vh] overflow-y-auto space-y-2">
          {loadingReactors ? (
            <div className="py-8 text-center text-xs text-[#7A7A85]">جاري التحميل...</div>
          ) : filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#7A7A85]">لا توجد تفاعلات بعد.</div>
          ) : (
            filtered.map(r => {
              const def = resolveReaction(r.reaction);
              return (
                <button
                  key={`${r.userId}_${r.reaction}`}
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenProfile?.(r.userId);
                  }}
                  className="w-full p-2.5 rounded-2xl bg-white/[0.04] hover:bg-white/[0.09] flex items-center justify-between gap-3 cursor-pointer transition-colors text-start"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar initials={r.avatarInitials} avatarUrl={r.avatarUrl} size={36} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 text-xs font-bold text-white truncate">
                        <span className="truncate">{r.displayName}</span>
                        {r.verified && <VerifiedIcon />}
                      </div>
                      <div className="text-[11px] text-[#7A7A85] truncate">@{r.username}</div>
                    </div>
                  </div>
                  <span className="shrink-0">{def.renderIcon(20)}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </StudioModalOverlay>
  );
});
