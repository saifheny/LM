import React, { useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, CheckCheck, CornerUpLeft, ExternalLink, FileText, Languages, Lock, Play } from 'lucide-react';
import type { ChatMessageItem, Lang } from '../../types';
import { AiSummonBadge, LmBrandMark, MARKDOWN_LINK_COMPONENTS, RichMessageText, UserAvatar } from '../shared/LmBrandMark';
import { TelegramReactionPill } from '../shared/TelegramReactions';
import { SmartVoicePill } from '../shared/VoiceStudio2026';
import { StickerAttachment } from '../shared/StickerAttachment';
import { MediaCollageGrid, parseMediaUrls } from '../shared/MediaCollageGrid';
import { SensitiveMediaShield } from '../shared/SensitiveShield';
import { formatClockTime } from '../../lib/time';
import { formatShortDisplayName } from '../../lib/nameFormat';
import { extractChatRichEmbed, isMostlyLatin } from './chatHelpers';
import type { FloatingVoiceState } from './ChatThreadHeader';

interface ChatMessageBubbleProps {
  msg: ChatMessageItem;
  currentUserId: string;
  convType: 'dm' | 'group' | 'community';
  lang: Lang;
  showDateDivider: boolean;
  dateBucketLabel: string;
  isGroupedWithPrev: boolean;
  isLastInBurst: boolean;
  isHighlighted: boolean;
  isBeingEdited: boolean;
  translated?: { text: string; langLabel: string; loading?: boolean };
  isSpoilerRevealed: boolean;
  isExpandedVideoNote: boolean;
  peerLastReadRowId?: number;
  registerNode: (msgId: string, el: HTMLDivElement | null) => void;
  onRevealSpoiler: (msgId: string) => void;
  onToggleExpandVideoNote: (msgId: string) => void;
  onSelectReply: (msg: ChatMessageItem) => void;
  onOpenContext: (msg: ChatMessageItem) => void;
  onToggleReaction: (msgId: string, reactionKey: string) => void;
  onClearTranslation: (msgId: string) => void;
  onQuickTranslate: (msg: ChatMessageItem) => void;
  onJumpToMessage: (msgId: string) => void;
  onOpenLightbox: (urls: string[], idx: number) => void;
  onPlayVoice: (state: FloatingVoiceState, el: HTMLAudioElement) => void;
  onOpenProfile?: (userId: string) => void;
  onOpenProfileByUsername?: (username: string) => void;
  onOpenHashtag?: (tag: string) => void;
  onOpenVideo?: (videoId: string) => void;
  onOpenPost?: (postId: string) => void;
}

/**
 * Memoized ChatMessageBubble with isolated per-bubble swipe-to-reply & double-tap/long-press gesture state.
 * Swiping or tapping one bubble only re-renders THAT single bubble, never the whole conversation.
 */
function renderDeliveryTick(isMine: boolean, isReadByPeer: boolean, readColor = 'text-[#38BDF8]') {
  if (!isMine) return null;
  if (isReadByPeer) return <CheckCheck className={`w-3.5 h-3.5 ${readColor}`} strokeWidth={2.2} />;
  return <Check className="w-3.5 h-3.5 text-white/70" strokeWidth={2.2} />;
}

export const ChatMessageBubble = React.memo(function ChatMessageBubble({
  msg,
  currentUserId,
  convType,
  lang,
  showDateDivider,
  dateBucketLabel,
  isGroupedWithPrev,
  isLastInBurst,
  isHighlighted,
  isBeingEdited,
  translated,
  isSpoilerRevealed,
  isExpandedVideoNote,
  peerLastReadRowId = 0,
  registerNode,
  onRevealSpoiler,
  onToggleExpandVideoNote,
  onSelectReply,
  onOpenContext,
  onToggleReaction,
  onClearTranslation,
  onQuickTranslate,
  onJumpToMessage,
  onOpenLightbox,
  onPlayVoice,
  onOpenProfile,
  onOpenProfileByUsername,
  onOpenHashtag,
  onOpenVideo,
  onOpenPost,
}: ChatMessageBubbleProps) {
  const [swipeDx, setSwipeDx] = useState(0);
  const swipeTouchRef = useRef<{ startX: number; startY: number; active: boolean; offset: number } | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapMsRef = useRef(0);

  const isMine = msg.senderId === currentUserId;
  const isReadByPeer = convType === 'dm' ? Boolean(msg.rowId && peerLastReadRowId >= msg.rowId) : true;
  const isAi = msg.senderId === 'lm_ai' || msg.msgType === 'ai_reply';
  const reactionEntries = Object.entries(msg.reactions || {}).filter(([, arr]) => arr.length > 0);
  const showAutoTranslateChip =
    msg.msgType !== 'audio' && msg.msgType !== 'video_note' && isMostlyLatin(msg.content) && !translated;
  const swipePct = Math.min(1, Math.abs(swipeDx) / 42);

  function handleTouchStart(e: React.TouchEvent) {
    if (e.touches.length !== 1) return;
    if ((e.target as HTMLElement | null)?.closest('a, button, audio, video, input, textarea, [data-no-msg-menu="true"]')) {
      return;
    }
    const touch = e.touches[0];
    longPressedRef.current = false;
    swipeTouchRef.current = { startX: touch.clientX, startY: touch.clientY, active: false, offset: 0 };
    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = window.setTimeout(() => {
      if (swipeTouchRef.current && Math.abs(swipeTouchRef.current.offset) < 8) {
        longPressedRef.current = true;
        onOpenContext(msg);
      }
    }, 340);
  }

  function handleTouchMove(e: React.TouchEvent) {
    const st = swipeTouchRef.current;
    if (!st || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - st.startX;
    const dy = touch.clientY - st.startY;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      if (holdTimerRef.current) {
        window.clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
    }
    if (!st.active && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      st.active = true;
    }
    if (st.active) {
      const clamped = Math.max(-62, Math.min(62, dx * 0.65));
      st.offset = clamped;
      setSwipeDx(clamped);
    }
  }

  function handleTouchEnd() {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    const st = swipeTouchRef.current;
    swipeTouchRef.current = null;
    if (st && st.active && Math.abs(st.offset) >= 38) {
      try {
        navigator.vibrate?.(16);
      } catch {
        // ignore
      }
      onSelectReply(msg);
      longPressedRef.current = true;
    }
    setSwipeDx(0);
  }

  function handleBubbleClick(e: React.MouseEvent) {
    e.stopPropagation();
    if (longPressedRef.current) {
      longPressedRef.current = false;
      return;
    }
    if ((e.target as HTMLElement | null)?.closest('a, button, audio, video, input, textarea, [data-no-msg-menu="true"]')) {
      return;
    }
    const now = Date.now();
    if (now - lastTapMsRef.current < 260) {
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      lastTapMsRef.current = 0;
      onToggleReaction(msg.id, 'love');
      return;
    }
    lastTapMsRef.current = now;
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => {
      tapTimerRef.current = null;
      onOpenContext(msg);
    }, 220);
  }

  const richEmbed = extractChatRichEmbed(msg);
  const isSharedPulseCard = richEmbed?.kind === 'pulse';
  const isCircularVideoNote = msg.msgType === 'video_note' && msg.mediaUrl && !isSharedPulseCard;
  const isStandardVideo = msg.msgType === 'video' && Boolean(msg.mediaUrl);
  const imgUrls = msg.msgType === 'image' ? parseMediaUrls(msg.mediaUrl) : [];
  const trimmedText = (msg.content || '').trim();
  const mediaCaption =
    trimmedText && trimmedText !== 'صورة' && trimmedText !== 'Photo' && trimmedText !== 'فيديو' ? trimmedText : '';
  const thumbIsVideo = Boolean(
    richEmbed && 'thumbUrl' in richEmbed && richEmbed.thumbUrl && /\.(mp4|webm|mov)(\?|$)/i.test(richEmbed.thumbUrl)
  );

  return (
    <>
      {showDateDivider && (
        <div className="flex justify-center py-2">
          <span className="px-3 py-1 rounded-full bg-[#181920]/75 backdrop-blur-md text-[11px] font-semibold text-white/85">
            {dateBucketLabel}
          </span>
        </div>
      )}
      <div
        ref={el => registerNode(msg.id, el)}
        data-msg-id={msg.id}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => {
          swipeTouchRef.current = null;
          setSwipeDx(0);
        }}
        onContextMenu={e => {
          e.preventDefault();
          e.stopPropagation();
          onOpenContext(msg);
        }}
        className={`relative flex flex-col rounded-2xl transition-colors duration-200 select-none ${
          isGroupedWithPrev ? 'mt-0.5' : 'mt-2'
        } ${isMine ? 'items-end' : 'items-start'} ${
          isBeingEdited ? 'ring-1 ring-[#FE2C55]/50 rounded-[18px]' : ''
        }`}
      >
        {swipePct > 0.08 && (
          <div
            style={{
              opacity: swipePct,
              transform: `translateY(-50%) scale(${0.65 + swipePct * 0.35})`,
            }}
            className={`pointer-events-none absolute top-1/2 ${
              swipeDx > 0 ? 'left-2' : 'right-2'
            } z-10 w-8 h-8 rounded-full bg-[#1F2C3B] border border-white/15 text-[#25F4EE] flex items-center justify-center`}
          >
            <CornerUpLeft className="w-4 h-4" strokeWidth={2.2} />
          </div>
        )}

        <div
          style={
            swipeDx !== 0
              ? { transform: `translateX(${swipeDx}px)`, transition: 'none' }
              : { transform: 'translateX(0px)', transition: 'transform 180ms cubic-bezier(0.22,1,0.36,1)' }
          }
          className={`relative w-full flex items-end gap-2 ${
            isMine ? 'flex-row-reverse justify-start' : 'flex-row justify-start'
          }`}
        >
          {!isMine &&
            (!isLastInBurst ? (
              <div className="w-7 shrink-0" />
            ) : isAi ? (
              <UserAvatar initials={msg.avatarInitials} avatarUrl={msg.avatarUrl} size={28} />
            ) : (
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onOpenProfile?.(msg.senderId);
                }}
                className="shrink-0 cursor-pointer hover:opacity-85 transition-opacity"
              >
                <UserAvatar initials={msg.avatarInitials} avatarUrl={msg.avatarUrl} size={28} />
              </button>
            ))}

          <div className={`max-w-[78%] sm:max-w-[66%] min-w-0 flex flex-col gap-1 ${isMine ? 'items-end' : 'items-start'}`}>
            {msg.replyText && (
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  if (msg.replyToId) onJumpToMessage(msg.replyToId);
                }}
                className={`max-w-full px-2.5 py-1 rounded-xl bg-[#1A1B23]/88 backdrop-blur-md border border-white/[0.08] text-start text-[11px] flex items-center gap-1.5 cursor-pointer hover:bg-[#252731] transition-colors ${
                  isMine ? 'border-e-2 border-e-[#FE2C55]' : 'border-s-2 border-s-[#38BDF8]'
                }`}
              >
                <CornerUpLeft className="w-3 h-3 text-[#8E8E93] shrink-0" />
                <div className="min-w-0 truncate">
                  <span className="font-semibold text-white/90 me-1">{msg.replySender}:</span>
                  <span className="text-[#A6A7B2]">{msg.replyText}</span>
                </div>
              </button>
            )}

            <div className="relative max-w-full min-w-0">
              {msg.msgType === 'sticker' && msg.mediaUrl ? (
                <div
                  onClick={handleBubbleClick}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} gap-1 cursor-pointer ${
                    isHighlighted ? 'lm-msg-jump-highlight rounded-2xl p-1' : ''
                  }`}
                >
                  {!isMine && !isAi && convType !== 'dm' && (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onOpenProfile?.(msg.senderId);
                      }}
                      className="px-1 text-[11px] font-semibold text-[#60A5FA] hover:underline cursor-pointer"
                    >
                      {msg.displayName}
                    </button>
                  )}
                  <StickerAttachment
                    imageUrl={msg.mediaUrl}
                    audioUrl={msg.stickerAudioUrl}
                    currentUserId={currentUserId}
                    title={msg.content || 'ملصق'}
                    alt={msg.content || 'ملصق'}
                    size="chat"
                  />
                  <div className="px-2 py-0.5 rounded-full bg-black/50 backdrop-blur-md flex items-center gap-1 text-[10px] font-mono-num text-white/90">
                    <span>{formatClockTime(msg.createdAt, lang)}</span>
                    {renderDeliveryTick(isMine, isReadByPeer, 'text-[#38BDF8]')}
                  </div>
                </div>
              ) : isCircularVideoNote ? (
                <div
                  onClick={e => {
                    e.stopPropagation();
                    onToggleExpandVideoNote(msg.id);
                  }}
                  className={`rounded-full overflow-hidden lm-media-rim cursor-pointer transition-all duration-200 ${
                    isExpandedVideoNote ? 'w-60 h-60' : 'w-44 h-44'
                  } ${isHighlighted ? 'lm-msg-jump-highlight' : ''}`}
                >
                  <video
                    src={msg.mediaUrl!}
                    autoPlay
                    loop
                    playsInline
                    muted={!isExpandedVideoNote}
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : isSharedPulseCard && richEmbed ? (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      onOpenVideo?.(richEmbed.id);
                    }}
                    className={`relative w-[245px] sm:w-[280px] aspect-[10/13] max-h-[340px] rounded-[20px] overflow-hidden lm-media-rim bg-[#181920] cursor-pointer group block text-start ${
                      isHighlighted ? 'lm-msg-jump-highlight' : ''
                    }`}
                  >
                    {richEmbed.thumbUrl ? (
                      thumbIsVideo ? (
                        <video
                          src={richEmbed.thumbUrl}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        />
                      ) : (
                        <img
                          src={richEmbed.thumbUrl}
                          alt=""
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        />
                      )
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-[#1E1F26] to-[#121212] flex items-center justify-center">
                        <LmBrandMark size={44} />
                      </div>
                    )}
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/82 via-black/10 to-black/25" />
                    <span className="absolute top-3 start-3 px-2.5 py-0.5 rounded-full bg-black/55 backdrop-blur-md text-[10.5px] font-bold text-white flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#FE2C55]" />
                      <span>نبض</span>
                    </span>
                    <div className="absolute inset-0 flex items-center justify-center">
                      <span className="w-13 h-13 rounded-full bg-black/55 backdrop-blur-md border border-white/30 text-white flex items-center justify-center group-hover:scale-110 transition-transform">
                        <Play className="w-6 h-6 fill-current ms-0.5" />
                      </span>
                    </div>
                    <div className="absolute inset-x-3 bottom-2.5 flex items-end justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-semibold text-white line-clamp-2 leading-snug drop-shadow">
                          {richEmbed.title}
                        </div>
                      </div>
                      <div className="px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-md flex items-center gap-1 text-[10px] font-mono-num text-white/95 shrink-0">
                        <span>{formatClockTime(msg.createdAt, lang)}</span>
                        {renderDeliveryTick(isMine, isReadByPeer, 'text-[#38BDF8]')}
                      </div>
                    </div>
                  </button>
                </div>
              ) : isStandardVideo && msg.mediaUrl ? (
                <div className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} gap-1.5`}>
                  <div
                    onClick={e => e.stopPropagation()}
                    className={`relative w-[255px] sm:w-[305px] rounded-[20px] overflow-hidden lm-media-rim bg-black ${
                      isHighlighted ? 'lm-msg-jump-highlight' : ''
                    }`}
                  >
                    <video
                      src={msg.mediaUrl}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full max-h-[360px] object-contain bg-black block"
                    />
                    {(msg.isSensitive || msg.isSpoiler) && !isSpoilerRevealed && (
                      <SensitiveMediaShield
                        compact
                        revealed={false}
                        onReveal={() => onRevealSpoiler(msg.id)}
                      />
                    )}
                    <div className="pointer-events-none absolute top-2.5 end-2.5 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-md flex items-center gap-1 text-[10px] font-mono-num text-white/95">
                      <span>{formatClockTime(msg.createdAt, lang)}</span>
                      {renderDeliveryTick(isMine, isReadByPeer, 'text-[#38BDF8]')}
                    </div>
                  </div>
                  {mediaCaption && (
                    <div
                      onClick={handleBubbleClick}
                      className="lm-floating-caption rounded-2xl px-3.5 py-2 text-[14px] text-[#F1F1F2] leading-relaxed max-w-[295px] cursor-pointer"
                    >
                      <RichMessageText
                        text={translated ? translated.text : mediaCaption}
                        maxChars={320}
                        lang={lang}
                        onMentionClick={onOpenProfileByUsername}
                        onHashtagClick={onOpenHashtag}
                      />
                    </div>
                  )}
                </div>
              ) : imgUrls.length > 0 ? (
                <div className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} gap-1.5`}>
                  {!isMine && !isAi && convType !== 'dm' && (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onOpenProfile?.(msg.senderId);
                      }}
                      className="px-1 text-[11.5px] font-semibold text-[#60A5FA] hover:underline cursor-pointer"
                    >
                      {msg.displayName}
                    </button>
                  )}
                  <div
                    onClick={e => e.stopPropagation()}
                    className={`relative ${
                      imgUrls.length === 1 ? 'w-fit max-w-[280px] sm:max-w-[330px]' : 'w-[260px] sm:w-[310px]'
                    } rounded-[20px] overflow-hidden lm-media-rim ${
                      isHighlighted ? 'lm-msg-jump-highlight' : ''
                    }`}
                  >
                    <MediaCollageGrid
                      urls={imgUrls}
                      compact
                      onSelect={photoIdx => onOpenLightbox(imgUrls, photoIdx)}
                      overlayBadge={
                        <div className="pointer-events-none absolute bottom-2 end-2 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-md flex items-center gap-1 text-[10px] font-mono-num text-white/95">
                          <span>{formatClockTime(msg.createdAt, lang)}</span>
                          {renderDeliveryTick(isMine, isReadByPeer, 'text-[#38BDF8]')}
                        </div>
                      }
                    />
                    {(msg.isSensitive || msg.isSpoiler) && !isSpoilerRevealed && (
                      <SensitiveMediaShield
                        compact
                        revealed={false}
                        onReveal={() => onRevealSpoiler(msg.id)}
                      />
                    )}
                  </div>
                  {mediaCaption && (
                    <div
                      onClick={handleBubbleClick}
                      className="lm-floating-caption rounded-2xl px-3.5 py-2 text-[14px] text-[#F1F1F2] leading-relaxed max-w-[305px] cursor-pointer"
                    >
                      <RichMessageText
                        text={translated ? translated.text : mediaCaption}
                        maxChars={320}
                        lang={lang}
                        onMentionClick={onOpenProfileByUsername}
                        onHashtagClick={onOpenHashtag}
                      />
                    </div>
                  )}
                </div>
              ) : msg.msgType === 'audio' && msg.mediaUrl ? (
                <div
                  onClick={handleBubbleClick}
                  style={{ WebkitTouchCallout: 'none' }}
                  className={`cursor-pointer py-1.5 px-2 max-w-[300px] sm:max-w-[330px] rounded-[16px] border border-transparent drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)] ${
                    isHighlighted ? 'lm-msg-jump-highlight' : ''
                  }`}
                >
                  {(isAi || msg.aiSummoned) && (
                    <div className={`mb-1 flex items-center ${isMine ? 'justify-end' : 'justify-start'}`}>
                      <AiSummonBadge label="AI" compact />
                    </div>
                  )}
                  {!isMine && !isAi && convType !== 'dm' && (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onOpenProfile?.(msg.senderId);
                      }}
                      className="mb-1 block text-[11px] font-semibold text-[#60A5FA] hover:underline cursor-pointer truncate max-w-[180px]"
                    >
                      {formatShortDisplayName(msg.displayName)}
                    </button>
                  )}
                  <SmartVoicePill
                    compact
                    url={msg.mediaUrl}
                    durationSec={msg.audioDurationSec}
                    transcript={msg.transcript}
                    recordId={msg.id}
                    table="messages"
                    accent={msg.aiSummoned ? 'ai' : 'default'}
                    isMine={isMine}
                    onPlayActive={el =>
                      onPlayVoice(
                        {
                          msgId: msg.id,
                          senderLabel: isMine ? (lang === 'en' ? 'You' : 'أنت') : msg.displayName,
                          timeLabel: formatClockTime(msg.createdAt, lang),
                          playing: true,
                          speed: el.playbackRate || 1,
                          progressPct: 0,
                        },
                        el
                      )
                    }
                  />
                  <div
                    className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] font-mono-num ${
                      isMine ? 'text-white/80' : 'text-[#8E8E93]'
                    }`}
                  >
                    {msg.isAiPrivate && (
                      <span
                        title={lang === 'en' ? 'Only visible to you' : 'مرئي لك فقط'}
                        className="inline-flex items-center gap-0.5 text-[#E9D5FF] me-1"
                      >
                        <Lock className="w-2.5 h-2.5" />
                        <span>{lang === 'en' ? 'Private ·' : 'خاص ·'}</span>
                      </span>
                    )}
                    {msg.isEdited && <span>معدّلة ·</span>}
                    <span>{formatClockTime(msg.createdAt, lang)}</span>
                    {renderDeliveryTick(isMine, isReadByPeer, 'text-[#38BDF8]')}
                  </div>
                </div>
              ) : (
                <div
                  onClick={handleBubbleClick}
                  style={{ WebkitTouchCallout: 'none' }}
                  className={`cursor-pointer px-2.5 py-1.5 text-[13.5px] leading-[1.48] break-words ${
                    isMine ? 'rounded-[16px] rounded-ee-[5px] lm-msg-out' : 'rounded-[16px] rounded-es-[5px] lm-msg-in'
                  } ${isHighlighted ? 'lm-msg-jump-highlight' : ''}`}
                >
                  {(isAi || msg.aiSummoned) && (
                    <div className={`mb-1 flex items-center ${isMine ? 'justify-end' : 'justify-start'}`}>
                      <AiSummonBadge label="AI" compact />
                    </div>
                  )}

                  {!isMine && !isAi && convType !== 'dm' && (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onOpenProfile?.(msg.senderId);
                      }}
                      className="mb-0.5 block text-[11px] font-semibold text-[#60A5FA] hover:underline cursor-pointer"
                    >
                      {msg.displayName}
                    </button>
                  )}

                  {msg.isSpoiler && !isSpoilerRevealed ? (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onRevealSpoiler(msg.id);
                      }}
                      className="px-2.5 py-1 rounded bg-white/[0.12] text-xs text-white/90 cursor-pointer"
                    >
                      محتوى مخفي
                    </button>
                  ) : (
                    <div>
                      {isAi && !translated ? (
                        <div className="prose-sm space-y-1.5 text-[#EEF2F7] leading-relaxed">
                          <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_LINK_COMPONENTS}>
                            {msg.content}
                          </ReactMarkdown>
                        </div>
                      ) : (
                        <RichMessageText
                          text={translated ? translated.text : msg.content}
                          maxChars={380}
                          lang={lang}
                          onMentionClick={onOpenProfileByUsername}
                          onHashtagClick={onOpenHashtag}
                        />
                      )}

                      {richEmbed?.kind === 'post' && (
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            onOpenPost?.(richEmbed.id);
                          }}
                          className={`mt-2 w-full min-w-[210px] text-start rounded-xl overflow-hidden border-s-[3px] border-[#25F4EE] p-2.5 transition-colors cursor-pointer block ${
                            isMine ? 'bg-black/22 hover:bg-black/32' : 'bg-white/[0.06] hover:bg-white/[0.11]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            {richEmbed.thumbUrl && !thumbIsVideo && (
                              <img src={richEmbed.thumbUrl} alt="" className="w-12 h-12 rounded-lg object-cover shrink-0" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] font-bold text-[#25F4EE] flex items-center gap-1">
                                <FileText className="w-3 h-3 shrink-0" />
                                <span>منشور على LM</span>
                              </div>
                              <div className="text-[12.5px] font-semibold text-white line-clamp-2 mt-0.5">
                                {richEmbed.title}
                              </div>
                            </div>
                          </div>
                        </button>
                      )}

                      {richEmbed?.kind === 'link' && (
                        <a
                          href={richEmbed.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={e => e.stopPropagation()}
                          dir="ltr"
                          className={`mt-2 w-full min-w-[205px] text-left rounded-xl border-s-[3px] border-[#38BDF8] px-3 py-2 flex items-center justify-between gap-2.5 transition-colors ${
                            isMine ? 'bg-black/20 hover:bg-black/30' : 'bg-white/[0.06] hover:bg-white/[0.11]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-[11.5px] font-bold text-[#7DD3FC] truncate">{richEmbed.host}</div>
                            <div className="text-[11px] text-white/80 truncate">{richEmbed.path}</div>
                          </div>
                          <span className="w-7 h-7 rounded-lg bg-[#38BDF8]/18 text-[#7DD3FC] flex items-center justify-center shrink-0">
                            <ExternalLink className="w-3.5 h-3.5" />
                          </span>
                        </a>
                      )}
                    </div>
                  )}

                  <div
                    className={`mt-1 flex items-center justify-end gap-1 text-[10px] font-mono-num ${
                      isMine ? 'text-white/80' : 'text-[#8E8E93]'
                    }`}
                  >
                    {msg.isAiPrivate && (
                      <span
                        title={lang === 'en' ? 'Only visible to you' : 'مرئي لك فقط'}
                        className="inline-flex items-center gap-0.5 text-[#E9D5FF] me-1"
                      >
                        <Lock className="w-2.5 h-2.5" />
                        <span>{lang === 'en' ? 'Private ·' : 'خاص ·'}</span>
                      </span>
                    )}
                    {msg.isEdited && <span>معدّلة ·</span>}
                    <span>{formatClockTime(msg.createdAt, lang)}</span>
                    {renderDeliveryTick(isMine, isReadByPeer, 'text-[#7DD3FC]')}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {(reactionEntries.length > 0 || showAutoTranslateChip || Boolean(translated)) && (
          <div
            onClick={e => e.stopPropagation()}
            className={`mt-1 max-w-[82vw] sm:max-w-[360px] flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 ${
              isMine ? 'pe-0.5' : 'ps-9'
            }`}
          >
            {reactionEntries.map(([rKey, usersList]) => (
              <TelegramReactionPill
                key={rKey}
                reactionKey={rKey}
                count={usersList.length}
                active={usersList.includes(currentUserId)}
                hasAi={usersList.includes('lm_ai')}
                onToggle={() => onToggleReaction(msg.id, rKey)}
              />
            ))}

            {(showAutoTranslateChip || Boolean(translated)) && (
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  if (translated) onClearTranslation(msg.id);
                  else onQuickTranslate(msg);
                }}
                title={translated ? 'إظهار النص الأصلي' : 'ترجمة سريعة'}
                className={`shrink-0 px-1 py-0.5 flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                  translated ? 'text-[#25F4EE]' : 'text-[#38BDF8] hover:text-white'
                }`}
              >
                <Languages className="w-3.5 h-3.5 shrink-0" />
                {translated ? (
                  <span className="text-[10.5px] font-semibold">{translated.loading ? '...' : 'الأصل'}</span>
                ) : reactionEntries.length === 0 ? (
                  <span className="text-[11px] font-medium">ترجمة سريعة</span>
                ) : null}
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
});
