import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  Pause,
  Phone,
  Pin,
  Play,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import type { ChatMessageItem, ConversationItem, Lang } from '../../types';
import { UserAvatar } from '../shared/LmBrandMark';
import { t } from '../../lib/i18n';
import { formatClockTime } from '../../lib/time';

export interface FloatingVoiceState {
  msgId: string;
  senderLabel: string;
  timeLabel: string;
  playing: boolean;
  speed: number;
  progressPct: number;
}

interface ChatThreadHeaderProps {
  activeConv: ConversationItem;
  currentUserId: string;
  lang: Lang;
  remoteTypingName: string | null;
  followedIds: Set<string>;
  hubOpen: boolean;
  msgSearchOpen: boolean;
  messages: ChatMessageItem[];
  floatingVoice: FloatingVoiceState | null;
  floatingAudioElRef: React.MutableRefObject<HTMLAudioElement | null>;
  onCloseThreadMobile: () => void;
  onOpenHeaderDetails: () => void;
  onToggleFollow: (targetId: string) => void;
  onOpenHub: () => void;
  onStartVoiceCall: () => void;
  onCloseSearch: () => void;
  onJumpToMessage: (msgId: string) => void;
  onUnpinMessage: () => void;
  onUpdateFloatingVoice: (updater: (prev: FloatingVoiceState | null) => FloatingVoiceState | null) => void;
}

export const ChatThreadHeader = React.memo(function ChatThreadHeader({
  activeConv,
  currentUserId,
  lang,
  remoteTypingName,
  followedIds,
  hubOpen,
  msgSearchOpen,
  messages,
  floatingVoice,
  floatingAudioElRef,
  onCloseThreadMobile,
  onOpenHeaderDetails,
  onToggleFollow,
  onOpenHub,
  onStartVoiceCall,
  onCloseSearch,
  onJumpToMessage,
  onUnpinMessage,
  onUpdateFloatingVoice,
}: ChatThreadHeaderProps) {
  const [msgSearchQ, setMsgSearchQ] = useState('');
  const [searchMatchIdx, setSearchMatchIdx] = useState(0);

  const pinnedTargetMsgId = useMemo(() => {
    if (activeConv.pinnedMessageId) return activeConv.pinnedMessageId;
    const snip = (activeConv.pinnedMessage || '').trim();
    if (!snip) return null;
    const found = [...messages]
      .reverse()
      .find(m => `${m.transcript || m.content || ''}`.includes(snip.slice(0, 32)));
    return found?.id || messages[messages.length - 1]?.id || null;
  }, [activeConv.pinnedMessageId, activeConv.pinnedMessage, messages]);

  const searchMatches = useMemo(() => {
    const q = msgSearchQ.trim().toLowerCase();
    if (!q) return [];
    return messages.filter(m =>
      `${m.content || ''} ${m.transcript || ''} ${m.displayName || ''}`.toLowerCase().includes(q)
    );
  }, [messages, msgSearchQ]);

  const BackIcon = lang === 'en' ? ArrowLeft : ArrowRight;

  return (
    <>
      {msgSearchOpen ? (
        <motion.header
          initial={{ opacity: 0, y: -120 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -60 }}
          transition={{ type: 'spring', stiffness: 360, damping: 28 }}
          onClick={e => e.stopPropagation()}
          style={{
            ['--lm-search-y' as string]: 'calc(-1 * var(--lm-kb-offset, 0px))',
          }}
          className="pointer-events-none fixed md:absolute inset-x-3.5 md:inset-x-5 bottom-[calc(max(12px,env(safe-area-inset-bottom)+8px)+var(--lm-kb-offset,0px))] md:bottom-auto md:top-3 z-40 flex flex-col-reverse md:flex-col items-center gap-2 transition-[bottom] duration-150"
        >
          <div className="pointer-events-auto w-full max-w-[680px] h-11 rounded-full bg-[#181920]/96 backdrop-blur-2xl border border-[#25F4EE]/35 px-2 flex items-center gap-2 shadow-2xl">
            <button
              type="button"
              onClick={() => {
                setMsgSearchQ('');
                setSearchMatchIdx(0);
                onCloseSearch();
              }}
              title={t(lang, 'back')}
              className="w-8 h-8 rounded-full hover:bg-white/[0.1] text-white flex items-center justify-center cursor-pointer shrink-0"
            >
              <BackIcon className="w-4 h-4" />
            </button>
            <input
              autoFocus
              value={msgSearchQ}
              onChange={e => {
                setMsgSearchQ(e.target.value);
                setSearchMatchIdx(0);
              }}
              onKeyDown={e => {
                if (e.key === 'Enter' && searchMatches.length > 0) {
                  e.preventDefault();
                  const nextIdx = (searchMatchIdx + 1) % searchMatches.length;
                  setSearchMatchIdx(nextIdx);
                  onJumpToMessage(searchMatches[nextIdx].id);
                }
              }}
              placeholder={lang === 'en' ? 'Search messages in this chat...' : 'ابحث داخل رسائل هذه المحادثة...'}
              className="flex-1 bg-transparent text-xs text-white placeholder:text-[#8E8E93] outline-none"
            />
            {msgSearchQ.trim() && (
              <div className="flex items-center gap-1 shrink-0 pe-1">
                <span className="text-[11px] font-mono-num text-[#25F4EE] px-1">
                  {searchMatches.length > 0 ? `${searchMatchIdx + 1}/${searchMatches.length}` : '0'}
                </span>
                <button
                  type="button"
                  disabled={searchMatches.length === 0}
                  onClick={() => {
                    if (searchMatches.length === 0) return;
                    const prev = (searchMatchIdx - 1 + searchMatches.length) % searchMatches.length;
                    setSearchMatchIdx(prev);
                    onJumpToMessage(searchMatches[prev].id);
                  }}
                  className="w-7 h-7 rounded-full hover:bg-white/[0.1] text-white disabled:opacity-35 flex items-center justify-center cursor-pointer"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={searchMatches.length === 0}
                  onClick={() => {
                    if (searchMatches.length === 0) return;
                    const next = (searchMatchIdx + 1) % searchMatches.length;
                    setSearchMatchIdx(next);
                    onJumpToMessage(searchMatches[next].id);
                  }}
                  className="w-7 h-7 rounded-full hover:bg-white/[0.1] text-white disabled:opacity-35 flex items-center justify-center cursor-pointer"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {msgSearchQ.trim() && (
            <div className="pointer-events-auto w-full max-w-[680px] max-h-[38vh] md:max-h-[240px] overflow-y-auto rounded-2xl bg-[#181920]/97 backdrop-blur-2xl border border-white/[0.12] shadow-2xl divide-y divide-white/[0.06]">
              {searchMatches.length === 0 ? (
                <div className="py-5 text-center text-xs text-[#8E8E93]">
                  {lang === 'en' ? 'No matching messages' : 'لا توجد رسائل مطابقة للبحث'}
                </div>
              ) : (
                searchMatches.map((m, idx) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSearchMatchIdx(idx);
                      onJumpToMessage(m.id);
                    }}
                    className={`w-full px-3.5 py-2.5 text-start flex items-center justify-between gap-3 hover:bg-white/[0.06] cursor-pointer transition-colors ${
                      idx === searchMatchIdx ? 'bg-[#FE2C55]/12' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold text-[#25F4EE] truncate">{m.displayName}</div>
                      <div className="text-xs text-white/90 truncate">{m.transcript || m.content}</div>
                    </div>
                    <span className="text-[10px] font-mono-num text-[#7A7A85] shrink-0">
                      {formatClockTime(m.createdAt, lang)}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </motion.header>
      ) : (
        <header className="pointer-events-none absolute top-3 inset-x-3 md:inset-x-5 z-20 flex items-center justify-between gap-2">
          <div className="pointer-events-auto flex items-center gap-2.5 ps-1.5 pe-3.5 py-1.5 rounded-full bg-[#181920]/78 backdrop-blur-xl min-w-0">
            <button
              type="button"
              onClick={onCloseThreadMobile}
              className="lg:hidden w-7 h-7 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-white cursor-pointer shrink-0"
            >
              <BackIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onOpenHeaderDetails}
              className="flex items-center gap-2.5 min-w-0 text-start cursor-pointer group"
            >
              <UserAvatar
                initials={(activeConv.title || 'LM').slice(0, 2)}
                avatarUrl={activeConv.avatarUrl}
                size={34}
                online={Boolean(activeConv.isOnline) || (activeConv.onlineText || '').includes('متصل') || (activeConv.onlineText || '').includes('Online')}
              />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-white group-hover:underline truncate max-w-[165px] sm:max-w-[260px] flex items-center gap-1.5">
                  <span className="truncate">{activeConv.title}</span>
                  {(activeConv.aiCompanion?.active || (activeConv.type !== 'dm' && activeConv.aiEnabled)) && (
                    <Sparkles className="w-3 h-3 text-[#25F4EE] shrink-0" />
                  )}
                </div>
                <div
                  className={`text-[10.5px] truncate ${
                    remoteTypingName ? 'text-[#34D399] font-medium' : 'text-[#9E9EA8]'
                  }`}
                >
                  {remoteTypingName
                    ? `${remoteTypingName} ${lang === 'en' ? 'is typing...' : 'يكتب الآن...'}`
                    : activeConv.type !== 'dm'
                      ? lang === 'en'
                        ? `${activeConv.memberCount ?? 1} members · Tap for info`
                        : `${activeConv.memberCount ?? 1} عضو · اضغط للتفاصيل`
                      : activeConv.onlineText || ''}
                </div>
              </div>
            </button>
          </div>

          <div className="pointer-events-auto relative flex items-center gap-1 p-1 rounded-full bg-[#181920]/78 backdrop-blur-xl">
            {activeConv.type === 'dm' &&
              activeConv.peerUserId &&
              activeConv.peerUserId !== currentUserId &&
              (!followedIds.has(activeConv.peerUserId) ? (
                <button
                  type="button"
                  onClick={() => onToggleFollow(activeConv.peerUserId!)}
                  className="h-8 px-2.5 text-[11px] font-bold text-[#FE2C55] hover:text-[#FB7185] inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>متابعة</span>
                </button>
              ) : activeConv.isFriend || activeConv.peerFollowsMe ? (
                <span className="px-2 text-[10.5px] font-semibold text-[#34D399]">أصدقاء</span>
              ) : null)}
            <button
              type="button"
              onClick={onOpenHub}
              title={lang === 'en' ? 'Chat Hub' : 'المجمع (البحث والألوان وAI)'}
              className={`relative w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                hubOpen ? 'bg-white/[0.14] text-[#25F4EE]' : 'hover:bg-white/[0.09] text-[#D4D4D8] hover:text-white'
              }`}
            >
              <LayoutGrid className="w-[18px] h-[18px]" strokeWidth={1.85} />
              {activeConv.aiCompanion?.needsMyApproval ? (
                <span className="absolute top-1.5 end-1.5 w-2 h-2 rounded-full bg-[#FE2C55] animate-ping" />
              ) : activeConv.aiCompanion?.active ? (
                <span className="absolute top-1.5 end-1.5 w-2 h-2 rounded-full bg-[#25F4EE]" />
              ) : activeConv.aiCompanion?.status === 'pending' ? (
                <span className="absolute top-1.5 end-1.5 w-2 h-2 rounded-full bg-[#FBBF24]" />
              ) : null}
            </button>
            <button
              type="button"
              onClick={onStartVoiceCall}
              title={t(lang, 'voice_call')}
              className="w-9 h-9 rounded-full hover:bg-[#10B981]/20 text-[#D4D4D8] hover:text-[#6EE7B7] flex items-center justify-center cursor-pointer transition-colors"
            >
              <Phone className="w-[18px] h-[18px]" strokeWidth={1.85} />
            </button>
          </div>
        </header>
      )}

      {/* Floating Pinned Message + Top Audio Bar (always visible in front of user in center!) */}
      {(activeConv.pinnedMessage || floatingVoice) && !msgSearchOpen && (
        <div className="pointer-events-none absolute top-[62px] inset-x-3 md:inset-x-5 z-20 flex flex-col items-center gap-1.5">
          {activeConv.pinnedMessage && (
            <div className="pointer-events-auto max-w-[min(92%,460px)] rounded-2xl bg-[#181B24]/88 backdrop-blur-xl border border-[#38BDF8]/25 ps-3 pe-1.5 py-1.5 flex items-center gap-2 shadow-lg">
              <button
                type="button"
                onClick={() => {
                  if (pinnedTargetMsgId) onJumpToMessage(pinnedTargetMsgId);
                }}
                title={lang === 'en' ? 'Jump to pinned message' : 'الانتقال إلى الرسالة المثبتة'}
                className="flex items-center gap-2 min-w-0 flex-1 text-start cursor-pointer group"
              >
                <span className="w-6 h-6 rounded-full bg-[#38BDF8]/15 text-[#38BDF8] flex items-center justify-center shrink-0">
                  <Pin className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-bold text-[#38BDF8] leading-tight">
                    {lang === 'en' ? 'Pinned message' : 'رسالة مثبتة'}
                  </div>
                  <div className="text-[11.5px] text-white/92 group-hover:underline truncate leading-tight">
                    {activeConv.pinnedMessage}
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onUnpinMessage();
                }}
                title={lang === 'en' ? 'Unpin' : 'إلغاء التثبيت'}
                aria-label={lang === 'en' ? 'Unpin' : 'إلغاء التثبيت'}
                className="w-6 h-6 rounded-full hover:bg-white/[0.1] text-[#8E8E93] hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {floatingVoice && (
            <div className="pointer-events-auto relative w-full max-w-[540px] rounded-full bg-[#1A1B22]/92 backdrop-blur-xl px-3 py-1.5 flex items-center gap-2.5 overflow-hidden shadow-lg">
              <button
                type="button"
                onClick={() => {
                  const el = floatingAudioElRef.current;
                  if (!el) return;
                  if (el.paused) el.play().catch(() => {});
                  else el.pause();
                }}
                className="w-7 h-7 rounded-full bg-[#38BDF8]/20 text-[#38BDF8] flex items-center justify-center shrink-0 cursor-pointer"
              >
                {floatingVoice.playing ? (
                  <Pause className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current ms-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onJumpToMessage(floatingVoice.msgId)}
                className="flex-1 min-w-0 text-start cursor-pointer"
              >
                <div className="text-xs font-semibold text-white truncate">
                  {floatingVoice.senderLabel}{' '}
                  <span className="font-normal text-[#9CA3AF] font-mono-num">{floatingVoice.timeLabel}</span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  const el = floatingAudioElRef.current;
                  if (!el) return;
                  const next = floatingVoice.speed === 1 ? 1.5 : floatingVoice.speed === 1.5 ? 2 : 1;
                  el.playbackRate = next;
                  onUpdateFloatingVoice(prev => (prev ? { ...prev, speed: next } : null));
                }}
                className="px-2 py-0.5 rounded-full bg-white/[0.1] text-[10.5px] font-mono-num font-bold text-white cursor-pointer shrink-0"
              >
                {floatingVoice.speed}X
              </button>
              <button
                type="button"
                onClick={() => {
                  floatingAudioElRef.current?.pause();
                  floatingAudioElRef.current = null;
                  onUpdateFloatingVoice(() => null);
                }}
                className="w-6 h-6 rounded-full hover:bg-white/[0.1] text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
              <div
                dir="ltr"
                onClick={e => {
                  e.stopPropagation();
                  const el = floatingAudioElRef.current;
                  if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(rect.width, 1)));
                  el.currentTime = ratio * el.duration;
                  onUpdateFloatingVoice(prev => (prev ? { ...prev, progressPct: ratio * 100 } : null));
                }}
                className="absolute bottom-0 inset-x-0 h-[5px] cursor-pointer flex items-end"
              >
                <span
                  style={{ width: `${floatingVoice.progressPct}%` }}
                  className="pointer-events-none block h-[2.5px] bg-[#38BDF8] transition-[width] duration-150"
                />
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
});
