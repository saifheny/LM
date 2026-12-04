import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ExternalLink,
  MessageCircle,
  Pin,
  Plus,
  Repeat2,
  Share2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Lang, SocialPost } from '../../types';
import { AiSummonBadge, RichMessageText, UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { MusicDisc2026Icon, StoryActiveEmblem2026 } from '../shared/Icons2026Pro';
import { MediaCollageGrid } from '../shared/MediaCollageGrid';
import { StickerAttachment } from '../shared/StickerAttachment';
import { PreviewCommentVoiceButton, SmartVoicePill } from '../shared/VoiceStudio2026';
import { FacebookReactionButton, resolveReaction } from '../shared/TelegramReactions';
import { type ActionMenuExtraItem, ActionMenuOrb } from '../shared/ActionOrb2026';
import { SensitiveMediaShield } from '../shared/SensitiveShield';
import {
  PostTranslateIconButton,
  PostTranslateSpoilerVeil,
  usePostTranslation,
} from '../shared/PostTranslateOverlay';
import type { SharePayload } from '../shared/ShareSheetModal';
import { formatRelativeTime } from '../../lib/time';
import { formatShortDisplayName, shortenCommentPreview } from '../../lib/nameFormat';
import { countTags, formatCount, isVideoMediaUrl, QuotedPostCard } from './socialHelpers';

interface SocialPostCardProps {
  post: SocialPost;
  currentUserId: string;
  lang: Lang;
  isFollowingAuthor: boolean;
  isMusicPlaying: boolean;
  isSensitiveRevealed: boolean;
  startEditSignal?: number;
  pinnedLabel?: string | null;
  extraMenuItems?: ActionMenuExtraItem[];
  onRevealSensitive: (postId: string) => void;
  onToggleFollow: (authorId: string) => void;
  onToggleSave: (postId: string) => void;
  onReact: (postId: string, reactionId: string, forceSet?: boolean) => void;
  onPollVote: (postId: string, optionId: string) => void;
  onSaveEdit: (postId: string, content: string) => Promise<void>;
  onDelete: (postId: string) => void;
  onOpenDetail: (postId: string, focusCommentId?: string, startWithAi?: boolean) => void;
  onOpenQuote: (post: SocialPost) => void;
  onOpenReactors: (post: SocialPost) => void;
  onOpenAudioHub: (post: SocialPost) => void;
  onToggleMusic: (postId: string, musicUrl: string) => void;
  onOpenLightbox: (payload: { urls: string[]; index: number; caption: string; author: string }) => void;
  onSharePost: (post: SocialPost) => void;
  onOpenProfile?: (userId: string) => void;
  onOpenProfileByUsername?: (username: string) => void;
  onSelectHashtag?: (tag: string | null) => void;
}

/**
 * Memoized SocialPostCard owning its inline editing, media double-tap timer, and burst flash state.
 * Interacting with one post does not re-render any other card in the feed.
 */
export const SocialPostCard = React.memo(function SocialPostCard({
  post: rawPost,
  currentUserId,
  lang,
  isFollowingAuthor,
  isMusicPlaying,
  isSensitiveRevealed,
  startEditSignal = 0,
  pinnedLabel = null,
  extraMenuItems,
  onRevealSensitive,
  onToggleFollow,
  onToggleSave,
  onReact,
  onPollVote,
  onSaveEdit,
  onDelete,
  onOpenDetail,
  onOpenQuote,
  onOpenReactors,
  onOpenAudioHub,
  onToggleMusic,
  onOpenLightbox,
  onSharePost,
  onOpenProfile,
  onOpenProfileByUsername,
  onSelectHashtag,
}: SocialPostCardProps) {
  const {
    phase: translatePhase,
    isTranslated,
    canTranslate,
    displayPost,
    toggleTranslate,
  } = usePostTranslation(rawPost, lang);
  const post = displayPost || rawPost;

  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState('');
  const [doubleTapFlash, setDoubleTapFlash] = useState(false);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapMsRef = useRef(0);

  useEffect(() => {
    if (startEditSignal > 0) {
      setEditText(rawPost.content);
      setEditing(true);
    }
  }, [startEditSignal, rawPost.content]);

  function handleMediaTap(mediaIndex: number) {
    const now = Date.now();
    const prev = lastTapMsRef.current;
    lastTapMsRef.current = now;

    if (now - prev < 260) {
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      lastTapMsRef.current = 0;
      onReact(post.id, 'love', true);
      setDoubleTapFlash(true);
      setTimeout(() => setDoubleTapFlash(false), 650);
      return;
    }

    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => {
      onOpenLightbox({
        urls: post.mediaUrls,
        index: mediaIndex,
        caption: post.content,
        author: post.displayName,
      });
    }, 260);
  }

  const totalPollVotes = post.poll ? post.poll.options.reduce((acc, o) => acc + o.votes, 0) : 0;
  const isPostSensitiveHidden = Boolean(post.isSensitive) && !isSensitiveRevealed;

  function handlePostEmptyTap(e: React.MouseEvent<HTMLElement>) {
    const sel = window.getSelection?.()?.toString().trim();
    if (sel) return;
    const target = e.target as HTMLElement | null;
    if (!target || target.closest('button, a, input, textarea, video, audio, [role="button"], .lm-post-interactive')) {
      return;
    }
    onReact(post.id, post.myReaction || 'like');
  }

  return (
    <article
      onClick={handlePostEmptyTap}
      className="relative px-3.5 sm:px-4 py-4 max-w-full overflow-x-clip cursor-pointer"
    >
      <PostTranslateSpoilerVeil phase={translatePhase} />
      {pinnedLabel && (
        <div className="mb-2 ps-12 inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#25F4EE]">
          <Pin className="w-3.5 h-3.5" />
          <span>{pinnedLabel}</span>
        </div>
      )}
      {post.repostedBy && (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            onOpenProfile?.(post.repostedBy!.userId);
          }}
          className="mb-2 ps-12 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#8E8E93] hover:text-[#34D399] transition-colors cursor-pointer"
        >
          <Repeat2 className="w-3.5 h-3.5 text-[#34D399]" />
          <span>
            {post.repostedBy.userId === currentUserId
              ? lang === 'en'
                ? 'You reposted'
                : 'أعدت النشر'
              : lang === 'en'
                ? `${post.repostedBy.displayName} reposted`
                : `أعاد ${post.repostedBy.displayName} النشر`}
          </span>
        </button>
      )}

      <div className="flex gap-3">
        <div className="flex flex-col items-center">
          <button
            type="button"
            title={
              post.hasActiveStory
                ? lang === 'en'
                  ? 'View active story'
                  : 'مشاهدة القصة النشطة'
                : undefined
            }
            onClick={e => {
              e.stopPropagation();
              if (post.hasActiveStory) {
                window.dispatchEvent(new CustomEvent('lm:open-user-story', { detail: { userId: post.userId } }));
              } else {
                onOpenProfile?.(post.userId);
              }
            }}
            className="cursor-pointer rounded-full"
          >
            {post.hasActiveStory ? (
              <StoryActiveEmblem2026 size={40} />
            ) : (
              <UserAvatar initials={post.avatarInitials} avatarUrl={post.avatarUrl} size={40} />
            )}
          </button>
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onOpenProfile?.(post.userId);
                }}
                className="text-[14px] font-semibold text-[#F2F2F5] hover:underline truncate max-w-[175px] cursor-pointer"
              >
                {formatShortDisplayName(post.displayName)}
              </button>
              {post.verified && <VerifiedIcon />}
              {post.userId !== currentUserId && !isFollowingAuthor && (
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onToggleFollow(post.userId);
                  }}
                  className="ms-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FE2C55]/14 border border-[#FE2C55]/35 text-[#FE2C55] cursor-pointer transition-colors"
                >
                  {lang === 'en' ? 'Follow' : 'متابعة'}
                </button>
              )}
              <span className="text-[#585860]">·</span>
              <span className="text-xs text-[#7A7A85]">{formatRelativeTime(post.createdAt, lang)}</span>
              {post.isEdited && <span className="text-[10.5px] text-[#7A7A85]">(معدّل)</span>}
              {canTranslate && !editing && (
                <PostTranslateIconButton
                  active={isTranslated}
                  loading={translatePhase !== 'idle'}
                  lang={lang}
                  onClick={toggleTranslate}
                />
              )}
            </div>

            <div onClick={e => e.stopPropagation()} className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onToggleSave(post.id)}
                title={post.savedByMe ? (lang === 'en' ? 'Unsave' : 'إزالة من المحفوظات') : lang === 'en' ? 'Save post' : 'حفظ المنشور'}
                className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  post.savedByMe ? 'text-[#FACC15]' : 'text-[#A6A7B2] hover:text-white'
                }`}
              >
                <Bookmark className={`w-[18px] h-[18px] ${post.savedByMe ? 'fill-current' : ''}`} strokeWidth={1.9} />
              </button>
              <button
                type="button"
                onClick={() => onSharePost(post)}
                title={lang === 'en' ? 'Share post' : 'مشاركة المنشور'}
                className="w-8 h-8 rounded-full text-[#A6A7B2] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <Share2 className="w-[18px] h-[18px]" strokeWidth={1.9} />
              </button>

              {(post.userId === currentUserId || (extraMenuItems && extraMenuItems.length > 0)) && (
                <ActionMenuOrb
                  editLabel={lang === 'en' ? 'Edit post' : 'تعديل المنشور'}
                  removeLabel={lang === 'en' ? 'Delete post' : 'حذف المنشور'}
                  extraItems={extraMenuItems}
                  onEdit={
                    post.userId === currentUserId
                      ? () => {
                          setEditText(rawPost.content);
                          setEditing(true);
                        }
                      : undefined
                  }
                  onRemove={post.userId === currentUserId ? () => onDelete(post.id) : undefined}
                />
              )}
            </div>
          </div>

          {editing ? (
            <div onClick={e => e.stopPropagation()} className="mt-2 space-y-2">
              <textarea
                rows={3}
                value={editText}
                onChange={e => setEditText(e.target.value)}
                className="w-full rounded-2xl bg-[#131318] border border-white/[0.15] p-3 text-sm text-white outline-none resize-none"
              />
              {countTags(editText) > 5 && (
                <div className="text-[11px] font-semibold text-[#FE2C55]">الحد الأقصى المسموح به هو 5 هاشتاجات فقط.</div>
              )}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-3 py-1.5 rounded-full bg-white/[0.07] text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={!editText.trim() || countTags(editText) > 5}
                  onClick={async () => {
                    await onSaveEdit(post.id, editText);
                    setEditing(false);
                    setEditText('');
                  }}
                  className="px-3.5 py-1.5 rounded-full bg-white text-black text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>حفظ</span>
                </button>
              </div>
            </div>
          ) : (
            post.content &&
            (post.mediaUrls.length === 0 && isPostSensitiveHidden ? (
              <div className="relative mt-2 min-h-[124px] rounded-2xl overflow-hidden border border-white/[0.08] bg-[#121216] p-3">
                <div className="text-[15px] text-[#F2F2F5] leading-[1.6] whitespace-pre-wrap select-none blur-md">
                  {post.content}
                </div>
                <SensitiveMediaShield compact revealed={false} onReveal={() => onRevealSensitive(post.id)} />
              </div>
            ) : (
              <div
                onDoubleClick={() => onReact(post.id, 'love', true)}
                className="mt-1.5 text-[15px] text-[#F2F2F5] leading-[1.6] whitespace-pre-wrap select-text"
              >
                <RichMessageText
                  text={post.content}
                  maxChars={260}
                  lang={lang}
                  onMentionClick={onOpenProfileByUsername}
                  onHashtagClick={tag => onSelectHashtag?.(tag)}
                />
              </div>
            ))
          )}

          {post.musicUrl && post.mediaUrls.length === 0 && (
            <div onClick={e => e.stopPropagation()} className="mt-2.5 max-w-[340px]">
              <SmartVoicePill
                url={post.musicUrl}
                transcript={post.musicTranscript}
                title={post.musicTitle || (lang === 'en' ? 'Audio Post · LM' : 'مقطع صوتي · LM')}
                onTitleClick={() => onOpenAudioHub(post)}
              />
            </div>
          )}

          {post.mediaUrls.length > 0 && (
            <div
              onClick={e => e.stopPropagation()}
              className="relative mt-2.5 rounded-[16px] overflow-hidden border border-white/[0.08] bg-[#121212]"
            >
              <MediaCollageGrid urls={post.mediaUrls} onSelect={handleMediaTap} />

              {isPostSensitiveHidden && (
                <SensitiveMediaShield revealed={false} onReveal={() => onRevealSensitive(post.id)} />
              )}

              {post.musicUrl && !isPostSensitiveHidden && (
                <div
                  onClick={e => e.stopPropagation()}
                  className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex items-center justify-between gap-2"
                >
                  <div className="pointer-events-auto flex items-center gap-1.5 max-w-[82%]">
                    <button
                      type="button"
                      onClick={() => onOpenAudioHub(post)}
                      title={lang === 'en' ? 'Use this sound' : 'استخدام هذه الموسيقى'}
                      className="flex items-center gap-1.5 py-0.5 drop-shadow-[0_1px_5px_rgba(0,0,0,0.95)] min-w-0 hover:text-[#25F4EE] cursor-pointer transition-colors"
                    >
                      <MusicDisc2026Icon active={isMusicPlaying} className="w-4 h-4 shrink-0" />
                      {isMusicPlaying && (
                        <span className="inline-flex items-end gap-[2px] h-3 shrink-0">
                          <span className="w-[2px] h-2 bg-[#34D399] rounded-full animate-pulse" />
                          <span className="w-[2px] h-3 bg-[#34D399] rounded-full animate-pulse [animation-delay:150ms]" />
                          <span className="w-[2px] h-1.5 bg-[#34D399] rounded-full animate-pulse [animation-delay:300ms]" />
                        </span>
                      )}
                      <span className="text-[11.5px] font-medium text-white truncate hover:underline">
                        {post.musicTitle || (lang === 'en' ? 'Attached Audio' : 'موسيقى مرفقة')}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onOpenAudioHub(post);
                      }}
                      title={lang === 'en' ? 'Use this audio' : 'استخدام الصوت'}
                      className="p-1 text-white/90 hover:text-[#25F4EE] drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)] shrink-0 flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <Plus className="w-4 h-4" strokeWidth={2.5} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      onToggleMusic(post.id, post.musicUrl!);
                    }}
                    title={isMusicPlaying ? 'إيقاف الموسيقى' : 'تشغيل الموسيقى'}
                    className={`pointer-events-auto p-1.5 flex items-center justify-center cursor-pointer drop-shadow-[0_1px_5px_rgba(0,0,0,0.95)] transition-all ${
                      isMusicPlaying ? 'text-[#34D399] scale-110' : 'text-white/90 hover:text-white'
                    }`}
                  >
                    {isMusicPlaying ? (
                      <Volume2 className="w-4 h-4" strokeWidth={2.1} />
                    ) : (
                      <VolumeX className="w-4 h-4" strokeWidth={2.1} />
                    )}
                  </button>
                </div>
              )}

              {doubleTapFlash && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-20">
                  <div className="flex items-center justify-center animate-ping">
                    {resolveReaction('love').renderIcon(48)}
                  </div>
                </div>
              )}
            </div>
          )}

          {post.stickerUrl && !isPostSensitiveHidden && (
            <div onClick={e => e.stopPropagation()} className="mt-2.5 w-fit">
              <StickerAttachment
                imageUrl={post.stickerUrl}
                audioUrl={post.stickerAudioUrl}
                size="post"
                alt="ملصق المنشور"
              />
            </div>
          )}

          {post.poll && (
            <div onClick={e => e.stopPropagation()} className="mt-3 space-y-2">
              <div className="text-[13.5px] font-medium text-[#E4E4E7]">{post.poll.question}</div>
              {post.poll.options.map(opt => {
                const pct = totalPollVotes > 0 ? Math.round((opt.votes / totalPollVotes) * 100) : 0;
                const chosen = post.poll?.votedOptionId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onPollVote(post.id, opt.id)}
                    className={`relative w-full h-9 rounded-lg border overflow-hidden flex items-center justify-between px-3 text-xs cursor-pointer transition-colors ${
                      chosen ? 'border-white/35 text-white font-semibold' : 'border-white/[0.09] text-[#D4D4D8] hover:border-white/20'
                    }`}
                  >
                    <span
                      style={{ width: `${pct}%` }}
                      className={`absolute inset-y-0 start-0 transition-all duration-300 ${
                        chosen ? 'bg-white/[0.16]' : 'bg-white/[0.06]'
                      }`}
                    />
                    <span className="relative z-10 truncate">{opt.text}</span>
                    <span className="relative z-10 font-mono-num text-[11px] text-[#A1A1AA]">{pct}%</span>
                  </button>
                );
              })}
              <div className="text-[11px] text-[#7A7A85] font-mono-num">{formatCount(totalPollVotes)} صوت</div>
            </div>
          )}

          {post.quotedPost && <QuotedPostCard quoted={post.quotedPost} lang={lang} depth={0} onOpenProfile={onOpenProfile} />}

          {(() => {
            if (!post.content || post.mediaUrls.length > 0) return null;
            const urlMatch = post.content.match(/\bhttps?:\/\/[^\s<>"{}|\\^`[\]]+/i);
            if (!urlMatch) return null;
            const rawUrl = urlMatch[0].replace(/[.,!?;:)\]]+$/, '');
            let host = '';
            let pathLabel = '';
            try {
              const u = new URL(rawUrl);
              host = u.hostname.replace(/^www\./, '');
              pathLabel = `${u.pathname}${u.search}`.replace(/\/$/, '') || host;
            } catch {
              return null;
            }
            return (
              <a
                href={rawUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={e => e.stopPropagation()}
                dir="ltr"
                className="mt-2.5 rounded-2xl bg-[#181A22] border border-white/[0.08] hover:border-[#38BDF8]/45 px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[#38BDF8] truncate">{host}</div>
                  <div className="text-[11.5px] text-[#A6A7B2] truncate mt-0.5">{pathLabel}</div>
                </div>
                <span className="w-8 h-8 rounded-xl bg-[#38BDF8]/15 text-[#38BDF8] flex items-center justify-center shrink-0">
                  <ExternalLink className="w-4 h-4" />
                </span>
              </a>
            );
          })()}

          <div className="mt-3 w-full flex items-center justify-between gap-2 text-[#A6A7B2] min-w-0">
            <div className="inline-flex items-center shrink-0">
              <FacebookReactionButton
                reactions={post.reactions}
                myReaction={post.myReaction}
                totalCount={post.score}
                onReact={rxId => onReact(post.id, rxId)}
                onOpenReactors={() => onOpenReactors(post)}
                lang={lang}
              />
            </div>

            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onOpenDetail(post.id);
              }}
              className="inline-flex items-center gap-1.5 text-[13px] hover:text-white transition-colors cursor-pointer py-1.5 px-1 min-h-[36px] shrink-0"
            >
              <MessageCircle className="w-[19px] h-[19px] sm:w-5 sm:h-5" strokeWidth={1.85} />
              <span className="font-mono-num">{formatCount(post.commentsCount)}</span>
            </button>

            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onOpenQuote(post);
              }}
              title={lang === 'en' ? 'Repost' : 'إعادة النشر'}
              className={`inline-flex items-center gap-1.5 text-[13px] transition-colors cursor-pointer py-1.5 px-1 min-h-[36px] shrink-0 ${
                post.repostedByMe ? 'text-[#25F4EE] font-semibold' : 'hover:text-white'
              }`}
            >
              <Repeat2 className="w-[19px] h-[19px] sm:w-5 sm:h-5" strokeWidth={post.repostedByMe ? 2.2 : 1.85} />
              <span className="font-mono-num">{formatCount(post.sharesCount)}</span>
            </button>
          </div>

          {post.previewComments && post.previewComments.length > 0 && (
            <div onClick={e => e.stopPropagation()} className="mt-2.5 space-y-2 ps-2 border-s border-white/[0.12]">
              {post.previewComments.slice(0, 2).map(pc => (
                <div
                  key={pc.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpenDetail(post.id, pc.id)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenDetail(post.id, pc.id);
                    }
                  }}
                  className="w-full flex items-start gap-2 text-start group/pc hover:opacity-95 cursor-pointer transition-opacity"
                >
                  <UserAvatar initials={pc.avatarInitials} avatarUrl={pc.avatarUrl} size={22} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 text-[11.5px] min-w-0">
                      <span className="font-semibold text-white group-hover/pc:underline truncate max-w-[140px]">
                        {formatShortDisplayName(pc.displayName)}
                      </span>
                      {pc.isAi && <AiSummonBadge label="AI" compact />}
                      <span className="text-[10px] text-[#7A7A85] shrink-0">· {formatRelativeTime(pc.createdAt, lang)}</span>
                    </div>
                    {pc.audioUrl ? (
                      <div onClick={e => e.stopPropagation()} className="mt-1.5">
                        <PreviewCommentVoiceButton url={pc.audioUrl} durationSec={pc.audioDurationSec} isAi={Boolean(pc.isAi)} />
                      </div>
                    ) : (
                      <div className="mt-0.5 space-y-1">
                        {pc.content?.trim() && (
                          <div className="text-[12.5px] text-[#D4D4D8] truncate">{shortenCommentPreview(pc.content)}</div>
                        )}
                        {pc.imageUrl && (
                          <img
                            src={pc.imageUrl}
                            alt=""
                            loading="lazy"
                            className="w-11 h-11 rounded-xl object-cover border border-white/[0.12] block"
                          />
                        )}
                        {pc.stickerUrl && (
                          <div onClick={e => e.stopPropagation()} className="w-fit">
                            <StickerAttachment
                              imageUrl={pc.stickerUrl}
                              audioUrl={pc.stickerAudioUrl}
                              currentUserId={currentUserId}
                              size="preview"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </article>
  );
});

export function buildPostSharePayload(
  post: SocialPost,
  onShared: (nextCount: number) => void
): SharePayload {
  const rawTxt = (post.content || '').replace(/\s+/g, ' ').trim();
  const headline = rawTxt
    ? rawTxt.length > 64
      ? `${rawTxt.slice(0, 61)}...`
      : rawTxt
    : post.musicTitle
      ? `مقطع صوتي: ${post.musicTitle}`
      : `منشور بقلم ${post.displayName}`;
  const firstPhoto = post.mediaUrls.find(u => !isVideoMediaUrl(u)) || null;
  return {
    kind: 'post',
    targetId: post.id,
    title: headline,
    subtitle: post.displayName,
    snippet: `${rawTxt || 'منشور مشارَك على منصة LM'}\n👍 ${post.score} · 💬 ${post.commentsCount}`,
    imageUrl: firstPhoto,
    avatarUrl: post.avatarUrl,
    avatarInitials: post.avatarInitials,
    path: `/post/${post.id}`,
    onShared,
  };
}
