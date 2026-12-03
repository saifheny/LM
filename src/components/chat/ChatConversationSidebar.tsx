import React, { useMemo, useRef, useState } from 'react';
import { Check, Link2, Phone, PhoneCall, Plus, Search, X } from 'lucide-react';
import type { ConversationItem, Lang, VoiceCallLogItem } from '../../types';
import { UserAvatar } from '../shared/LmBrandMark';
import type { CallLaunchRequest } from '../shared/WebRtcCallModal';
import { t } from '../../lib/i18n';
import { formatChatListTime, formatRelativeTime } from '../../lib/time';
import { PullRefreshBlack2026, usePullRefreshTouch } from '../shared/PullRefreshBlack2026';
import { Pin2026Icon, Unpin2026Icon } from './chatHelpers';

interface ChatConversationSidebarProps {
  visible: boolean;
  lang: Lang;
  currentUserId: string;
  conversations: ConversationItem[];
  activeConvId: string;
  folder: 'all' | 'personal' | 'groups' | 'channels' | 'calls';
  callLogs: VoiceCallLogItem[];
  onChangeFolder: (folder: 'all' | 'personal' | 'groups' | 'channels' | 'calls') => void;
  onSelectConversation: (convId: string) => void;
  onTogglePinConversation: (convId: string) => void;
  onLongPressConversation: (conv: ConversationItem) => void;
  onOpenNewChat: () => void;
  onStartCall?: (req: CallLaunchRequest) => void;
  onScrollList: (scrollTop: number) => void;
  onRefreshList?: () => Promise<void> | void;
}

export const ChatConversationSidebar = React.memo(function ChatConversationSidebar({
  visible,
  lang,
  currentUserId,
  conversations,
  activeConvId,
  folder,
  callLogs,
  onChangeFolder,
  onSelectConversation,
  onTogglePinConversation,
  onLongPressConversation,
  onOpenNewChat,
  onStartCall,
  onScrollList,
  onRefreshList,
}: ChatConversationSidebarProps) {
  const [search, setSearch] = useState('');
  const [copiedCallId, setCopiedCallId] = useState<string | null>(null);
  const convHoldTimerRef = useRef<number | null>(null);
  const convDidHoldRef = useRef(false);
  const canPullConvList = React.useCallback((el: HTMLDivElement) => el.scrollTop <= 1, []);
  const convPull = usePullRefreshTouch<HTMLDivElement>({
    enabled: Boolean(onRefreshList),
    onRefresh: () => onRefreshList?.(),
    canPull: canPullConvList,
  });

  const filteredConvs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations
      .filter(c => {
        if (folder !== 'all' && folder !== 'calls' && c.folder !== folder) return false;
        if (q && !c.title.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
  }, [conversations, folder, search]);

  return (
    <aside
      className={`${
        visible ? 'flex' : 'hidden lg:flex'
      } w-full lg:w-[320px] xl:w-[340px] shrink-0 flex-col bg-[#16171D] lg:border-e lg:border-[#F1F1F2]/[0.1]`}
    >
      <div className="px-3.5 pt-3.5 pb-1 space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="flex-1 h-10 rounded-full bg-[#1E1F26] border border-[#F1F1F2]/[0.12] focus-within:border-[#FE2C55]/60 px-3.5 flex items-center gap-2 transition-colors duration-200">
            <Search className="w-3.5 h-3.5 text-[#8E8E93] shrink-0" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={lang === 'ar' ? 'بحث في المحادثات...' : 'Search chats...'}
              className="flex-1 bg-transparent text-[13px] text-white placeholder:text-[#8E8E93] outline-none"
            />
            {search.trim() && (
              <button
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={() => setSearch('')}
                className="w-5 h-5 rounded-full bg-white/[0.1] text-white/75 flex items-center justify-center cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onOpenNewChat}
            title="محادثة جديدة"
            className="w-10 h-10 rounded-full bg-[#1E1F26] hover:bg-[#FE2C55]/25 border border-[#F1F1F2]/[0.15] hover:border-[#FE2C55]/55 text-[#F1F1F2] hover:text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-3.5 text-[12.5px] border-b border-[#F1F1F2]/[0.1] overflow-x-auto no-scrollbar">
          {[
            { id: 'all' as const, label: t(lang, 'all') },
            { id: 'personal' as const, label: t(lang, 'chat_personal') },
            { id: 'groups' as const, label: t(lang, 'chat_groups') },
            { id: 'channels' as const, label: t(lang, 'chat_communities') },
            { id: 'calls' as const, label: t(lang, 'chat_calls') },
          ].map(f => (
            <button
              key={f.id}
              type="button"
              onClick={() => onChangeFolder(f.id)}
              className={`pb-2.5 relative transition-colors cursor-pointer shrink-0 ${
                folder === f.id ? 'text-white font-semibold' : 'text-[#8E8E93] hover:text-white'
              }`}
            >
              <span>{f.label}</span>
              {folder === f.id && (
                <span className="absolute bottom-0 inset-x-0 h-[2.5px] rounded-full bg-gradient-to-r from-[#FE2C55] to-[#25F4EE]" />
              )}
            </button>
          ))}
        </div>
      </div>

      <div
        onScroll={e => onScrollList(e.currentTarget.scrollTop)}
        {...convPull.touchHandlers}
        className="flex-1 overflow-y-auto divide-y divide-white/[0.05] pb-20 md:pb-0 relative"
      >
        <PullRefreshBlack2026 pullDistance={convPull.pullDistance} refreshing={convPull.refreshing} />
        {folder === 'calls' ? (
          callLogs.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-2.5">
              <div className="w-12 h-12 mx-auto rounded-full bg-white/[0.05] border border-white/[0.1] flex items-center justify-center text-[#8E8E93]">
                <PhoneCall className="w-5 h-5" />
              </div>
              <div className="text-xs font-semibold text-white">
                {lang === 'en' ? 'No voice calls yet' : 'لا توجد مكالمات صوتية بعد'}
              </div>
              <div className="text-[11px] text-[#7A7A85] leading-relaxed">
                {lang === 'en'
                  ? 'Start a voice call from any chat, group, or community to see it here.'
                  : 'ابدأ مكالمة صوتية من أي محادثة أو مجموعة لتظهر هنا مع رابط الانضمام.'}
              </div>
            </div>
          ) : (
            callLogs.map(call => {
              const isActive = call.status === 'active';
              return (
                <div
                  key={call.id}
                  className="px-3.5 py-3 flex items-center gap-3 hover:bg-white/[0.03] transition-colors"
                >
                  <div className="relative shrink-0">
                    <UserAvatar initials={call.hostInitials} avatarUrl={call.hostAvatarUrl} size={42} />
                    {isActive && (
                      <span className="absolute -bottom-0.5 -end-0.5 w-3.5 h-3.5 rounded-full bg-[#34D399] border-2 border-[#121212] animate-pulse" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0 text-start">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[13px] font-semibold text-white truncate">{call.title}</span>
                      {isActive && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#10B981]/20 text-[#6EE7B7] text-[9.5px] font-bold shrink-0">
                          {t(lang, 'active_call')}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#8E8E93] flex items-center gap-1.5 truncate mt-0.5">
                      <span>{call.hostName}</span>
                      <span>·</span>
                      <span className="font-mono-num">{formatRelativeTime(call.createdAt, lang)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isActive ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(`${window.location.origin}/call/${call.roomCode}`);
                            setCopiedCallId(call.id);
                            setTimeout(() => setCopiedCallId(cur => (cur === call.id ? null : cur)), 1800);
                          }}
                          title={t(lang, 'copy_call_link')}
                          className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-white flex items-center justify-center cursor-pointer"
                        >
                          {copiedCallId === call.id ? (
                            <Check className="w-3.5 h-3.5 text-[#34D399]" />
                          ) : (
                            <Link2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onStartCall?.({
                              targetName: call.title,
                              targetInitials: call.hostInitials,
                              targetAvatarUrl: call.hostAvatarUrl,
                              joinRoomCode: call.roomCode,
                            })
                          }
                          className="px-3 py-1.5 rounded-full bg-[#34D399] text-black text-[11px] font-bold cursor-pointer hover:opacity-90"
                        >
                          {lang === 'en' ? 'Join' : 'انضمام'}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          onStartCall?.({
                            targetUserId: call.peerId || (call.hostId !== currentUserId ? call.hostId : null),
                            targetName: call.title,
                            targetInitials: call.hostInitials,
                            targetAvatarUrl: call.hostAvatarUrl,
                            callScope: call.callScope,
                            convId: call.convId || undefined,
                          })
                        }
                        title={t(lang, 'voice_call')}
                        className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-[#10B981]/20 text-[#D4D4D8] hover:text-[#6EE7B7] flex items-center justify-center cursor-pointer transition-colors"
                      >
                        <Phone className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )
        ) : (
          filteredConvs.map(conv => {
            const active = conv.id === activeConvId;
            return (
              <div
                key={conv.id}
                onTouchStart={() => {
                  convDidHoldRef.current = false;
                  if (convHoldTimerRef.current) window.clearTimeout(convHoldTimerRef.current);
                  convHoldTimerRef.current = window.setTimeout(() => {
                    convDidHoldRef.current = true;
                    try {
                      navigator.vibrate?.(16);
                    } catch {
                      /* ignore */
                    }
                    onLongPressConversation(conv);
                  }, 430);
                }}
                onTouchMove={() => {
                  if (convHoldTimerRef.current) {
                    window.clearTimeout(convHoldTimerRef.current);
                    convHoldTimerRef.current = null;
                  }
                }}
                onTouchEnd={() => {
                  if (convHoldTimerRef.current) {
                    window.clearTimeout(convHoldTimerRef.current);
                    convHoldTimerRef.current = null;
                  }
                }}
                onContextMenu={e => {
                  e.preventDefault();
                  onLongPressConversation(conv);
                }}
                onClick={() => {
                  if (convDidHoldRef.current) {
                    convDidHoldRef.current = false;
                    return;
                  }
                  onSelectConversation(conv.id);
                }}
                className={`group w-full px-3.5 py-3 flex items-center gap-3 text-start transition-colors cursor-pointer select-none ${
                  active ? 'bg-white/[0.05]' : 'hover:bg-white/[0.025]'
                }`}
              >
                <UserAvatar
                  initials={(conv.title || 'LM').slice(0, 2)}
                  avatarUrl={conv.avatarUrl}
                  size={44}
                  online={(conv.onlineText || '').includes('متصل')}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[13.5px] font-semibold text-[#F2F2F5] truncate">{conv.title}</span>
                      {conv.isPinned && (
                        <span className="text-[#25F4EE] shrink-0 inline-flex items-center">
                          <Pin2026Icon active size={13} />
                        </span>
                      )}
                    </div>
                    <span className="text-[10.5px] text-[#7A7A85] font-mono-num shrink-0">
                      {formatChatListTime(conv.lastMessageAt, lang)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <span className="text-xs text-[#8E8E93] truncate">{conv.lastMessage || conv.description}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onTogglePinConversation(conv.id);
                        }}
                        title={conv.isPinned ? t(lang, 'unpin_chat') : t(lang, 'pin_chat')}
                        className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-all ${
                          conv.isPinned
                            ? 'text-[#25F4EE] bg-[#25F4EE]/12 opacity-100 hover:bg-[#25F4EE]/22'
                            : 'text-[#7A7A85] hover:text-white hover:bg-white/[0.08] opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {conv.isPinned ? <Unpin2026Icon size={13} /> : <Pin2026Icon size={13} />}
                      </button>
                      {conv.unreadCount > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-gradient-to-tr from-[#10B981] to-[#34D399] text-black text-[10px] font-mono-num font-bold flex items-center justify-center">
                          {conv.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
});
