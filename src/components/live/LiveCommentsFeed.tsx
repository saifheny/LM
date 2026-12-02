import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, CornerDownLeft, Pin, X } from 'lucide-react';
import type { Lang, LiveChatMessage, LiveRoomState } from '../../types';
import { ObsidianComposerPill } from '../shared/HardwareUI';
import { SpoilerAwareText } from '../shared/LmBrandMark';
import { SplitComposerOrb } from '../layout/AppShell';
import { t } from '../../lib/i18n';
import type { LiveReplyTarget } from './liveHelpers';

interface LiveCommentsOverlayProps {
  cleanView: boolean;
  roomState: LiveRoomState | null;
  activeRoomId: string | undefined;
  currentUserId: string;
  isOwner: boolean;
  onOpenProfile?: (userId: string) => void;
  onUnpinHighlight: () => void;
  onModerateMessage: (msg: LiveChatMessage) => void;
  onReplyMessage: (target: LiveReplyTarget) => void;
}

/**
 * Isolated pinned highlight + scrollable live comment stream.
 * Manages its own scroll-up tracking so scroll events don't re-render LiveView.
 */
export const LiveCommentsOverlay = React.memo(function LiveCommentsOverlay({
  cleanView,
  roomState,
  activeRoomId,
  currentUserId,
  isOwner,
  onOpenProfile,
  onUnpinHighlight,
  onModerateMessage,
  onReplyMessage,
}: LiveCommentsOverlayProps) {
  const [scrolledUpComments, setScrolledUpComments] = useState(false);
  const commentsScrollRef = useRef<HTMLDivElement | null>(null);
  const userScrolledUpRef = useRef(false);
  const commentsEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    userScrolledUpRef.current = false;
    setScrolledUpComments(false);
  }, [activeRoomId]);

  const msgCount = roomState && roomState.roomId === activeRoomId ? roomState.recentMessages.length : 0;
  useEffect(() => {
    if (!userScrolledUpRef.current) {
      commentsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [msgCount]);

  const handleCommentsScroll = () => {
    const el = commentsScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const up = distanceFromBottom > 36;
    userScrolledUpRef.current = up;
    setScrolledUpComments(up);
  };

  const jumpToLatestComments = () => {
    userScrolledUpRef.current = false;
    setScrolledUpComments(false);
    commentsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const activeHighlight =
    roomState && roomState.roomId === activeRoomId ? roomState.activeHighlight : null;
  const messages =
    roomState && roomState.roomId === activeRoomId ? roomState.recentMessages : [];

  return (
    <>
      {/* Active Pinned Comment (Hides in Clear-Display Mode + Host 1-Tap Unpin) */}
      {!cleanView && activeHighlight && (
        <div
          onClick={e => e.stopPropagation()}
          className="absolute bottom-[300px] start-4 end-16 z-20 px-3 py-2 rounded-xl bg-black/70 border-s-2 border-[#FBBF24] flex items-center gap-2"
        >
          <Pin className="w-4 h-4 text-[#FBBF24] shrink-0" />
          <div className="min-w-0 flex-1 text-xs">
            <button
              type="button"
              onClick={() => onOpenProfile?.(activeHighlight.userId)}
              className="font-semibold text-white hover:underline me-1.5 cursor-pointer"
            >
              {activeHighlight.displayName}:
            </button>
            <SpoilerAwareText text={activeHighlight.text} className="text-white/90" />
          </div>
          {isOwner && (
            <button
              type="button"
              onClick={onUnpinHighlight}
              title="إزالة التثبيت"
              className="w-6 h-6 rounded-full hover:bg-white/15 text-white/75 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Full-History Scrollable Live Comments */}
      <div
        onClick={e => e.stopPropagation()}
        onPointerDown={e => e.stopPropagation()}
        style={{ bottom: 'calc(80px + env(safe-area-inset-bottom))' }}
        className={`swiper-no-swiping absolute start-3.5 sm:start-4 z-20 w-[76%] max-w-[350px] transition-all duration-200 ${
          cleanView ? 'opacity-0 translate-y-4 pointer-events-none' : 'opacity-100 translate-y-0'
        }`}
      >
        <div
          ref={commentsScrollRef}
          onScroll={handleCommentsScroll}
          className="live-comments-scroll max-h-[210px] overflow-y-auto overscroll-contain touch-pan-y no-scrollbar space-y-2 py-2"
        >
          {messages.map(msg => {
            const isReply = Boolean(msg.replyToName);
            return (
              <div
                key={msg.id}
                onClick={() => {
                  if (isOwner && msg.userId !== currentUserId) {
                    onModerateMessage(msg);
                  } else {
                    onReplyMessage({
                      id: msg.id,
                      userId: msg.userId,
                      displayName: msg.displayName,
                      text: msg.text,
                    });
                  }
                }}
                className="group cursor-pointer transition-colors px-2 py-1 rounded-xl bg-black/32 hover:bg-black/48"
              >
                {isReply && (
                  <div className="flex items-center gap-1 text-[10.5px] font-medium text-white/65 mb-0.5 truncate">
                    <CornerDownLeft className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      ردًا على {msg.replyToName}
                      {msg.replyToText ? `: ${msg.replyToText.slice(0, 34)}` : ''}
                    </span>
                  </div>
                )}
                <div className="flex items-start justify-between gap-2 text-[13px] leading-snug drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={ev => {
                        ev.stopPropagation();
                        onOpenProfile?.(msg.userId);
                      }}
                      className="font-semibold hover:underline me-1.5 cursor-pointer text-white/95 hover:text-white truncate max-w-[140px] inline-block align-bottom"
                    >
                      {msg.displayName}
                    </button>
                    <SpoilerAwareText text={msg.text} className="text-white break-words" />
                  </div>
                  <button
                    type="button"
                    onClick={ev => {
                      ev.stopPropagation();
                      onReplyMessage({
                        id: msg.id,
                        userId: msg.userId,
                        displayName: msg.displayName,
                        text: msg.text,
                      });
                    }}
                    title="الرد على هذا التعليق"
                    className="shrink-0 text-[10.5px] font-medium text-white/55 hover:text-white opacity-80 sm:opacity-0 sm:group-hover:opacity-100 flex items-center gap-0.5 cursor-pointer pt-0.5 transition-opacity"
                  >
                    <CornerDownLeft className="w-3 h-3" />
                    <span>رد</span>
                  </button>
                </div>
              </div>
            );
          })}
          <div ref={commentsEndRef} />
        </div>

        {scrolledUpComments && (
          <button
            type="button"
            onClick={jumpToLatestComments}
            className="mt-1 px-3 py-1 rounded-full bg-black/75 text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer hover:bg-white hover:text-black transition-colors"
          >
            <ArrowDown className="w-3.5 h-3.5" />
            <span>أحدث التعليقات</span>
          </button>
        )}
      </div>
    </>
  );
});

interface LiveCommentComposerBarProps {
  lang: Lang;
  isOwner: boolean;
  commentsDisabled: boolean;
  pinMode: boolean;
  replyTarget: LiveReplyTarget | null;
  onClearReply: () => void;
  onComposerFocusChange: (focused: boolean) => void;
  onSendComment: (text: string) => Promise<void>;
}

/**
 * Isolated bottom comment bar with local draft state so typing doesn't re-render the video stage.
 */
export const LiveCommentComposerBar = React.memo(function LiveCommentComposerBar({
  lang,
  isOwner,
  commentsDisabled,
  pinMode,
  replyTarget,
  onClearReply,
  onComposerFocusChange,
  onSendComment,
}: LiveCommentComposerBarProps) {
  const [commentText, setCommentTextState] = useState<string>(() => {
    try {
      return localStorage.getItem('lm_draft_live') || '';
    } catch {
      return '';
    }
  });
  const [focused, setFocused] = useState(false);

  const setCommentText = useCallback((v: string) => {
    setCommentTextState(v);
    try {
      localStorage.setItem('lm_draft_live', v);
    } catch {
      // ignore
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentText.trim();
    if (!trimmed) return;
    setCommentText('');
    onComposerFocusChange(false);
    await onSendComment(trimmed);
  };

  return (
    <div
      onClick={e => e.stopPropagation()}
      style={{
        bottom: 'max(14px, env(safe-area-inset-bottom) + 10px)',
        transform: 'translate3d(0, calc(-1 * var(--lm-kb-offset, 0px)), 0)',
      }}
      className="absolute inset-x-3.5 z-20 flex flex-col gap-2 transition-transform duration-200 ease-out"
    >
      {replyTarget && (
        <div className="w-fit max-w-[85%] self-start rounded-xl bg-black/78 backdrop-blur-md border-s-2 border-white/55 px-3 py-1.5 flex items-center gap-2.5">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-white/90 truncate">
              الرد على {replyTarget.displayName}
            </div>
            <div className="text-[11px] text-white/75 truncate max-w-[200px]">
              {replyTarget.text}
            </div>
          </div>
          <button
            type="button"
            onClick={onClearReply}
            className="w-6 h-6 rounded-full hover:bg-white/10 text-white/70 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex items-end gap-2">
        <SplitComposerOrb
          directDockMode
          transparent={!focused && !commentText.trim()}
        />
        <div className="flex-1 min-w-0">
          {!isOwner && commentsDisabled ? (
            <div className="h-11 px-4 rounded-full bg-black/60 text-xs font-medium text-[#A1A1AA] flex items-center justify-center">
              أوقف صاحب البث التعليقات مؤقتًا
            </div>
          ) : (
            <ObsidianComposerPill
              transparent
              value={commentText}
              onChange={setCommentText}
              onSubmit={handleSubmit}
              onFocus={() => {
                setFocused(true);
                onComposerFocusChange(true);
              }}
              onBlur={() => {
                setFocused(false);
                setTimeout(() => onComposerFocusChange(false), 140);
              }}
              placeholder={
                replyTarget
                  ? `اكتب ردك على ${replyTarget.displayName}...`
                  : pinMode && isOwner
                    ? lang === 'en'
                      ? 'Pinned comment...'
                      : 'تعليق مثبت...'
                    : t(lang, 'add_comment')
              }
              disabled={!commentText.trim()}
            />
          )}
        </div>
      </div>
    </div>
  );
});
