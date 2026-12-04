import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { LayoutGrid, LogOut, Search, Share2, UserCheck, UserPlus, Users } from 'lucide-react';
import type { ConversationItem, Lang } from '../../types';
import { CloseOrbButton } from '../shared/ModalChrome2026';

interface ChatHubSheetProps {
  open: boolean;
  activeConv: ConversationItem | undefined;
  currentUserId: string;
  lang: Lang;
  followedIds: Set<string>;
  membershipLoading: boolean;
  onClose: () => void;
  onOpenSearch: () => void;
  onOpenInfo: () => void;
  onOpenProfile?: (userId: string) => void;
  onToggleFollow: (userId: string) => void;
  onJoinOrSubscribe: (convId: string, isChannel: boolean) => void;
  onLeaveOrUnsubscribe: (convId: string, isChannel: boolean) => void;
  onShareConversation?: () => void;
}

export const ChatHubSheet = React.memo(function ChatHubSheet({
  open,
  activeConv,
  currentUserId,
  lang,
  followedIds,
  membershipLoading,
  onClose,
  onOpenSearch,
  onOpenInfo,
  onOpenProfile,
  onToggleFollow,
  onJoinOrSubscribe,
  onLeaveOrUnsubscribe,
  onShareConversation,
}: ChatHubSheetProps) {
  return (
    <AnimatePresence>
      {open && activeConv && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-[72] bg-black/62 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, y: 36 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 28 }}
            transition={{ type: 'spring', stiffness: 400, damping: 32 }}
            onClick={e => e.stopPropagation()}
            style={{ paddingBottom: 'max(18px, calc(env(safe-area-inset-bottom) + 12px))' }}
            className="w-full sm:max-w-[440px] max-h-[82dvh] rounded-t-[26px] sm:rounded-[26px] bg-[#16171D] border-t sm:border border-white/[0.1] overflow-y-auto text-start shadow-2xl"
          >
            <div className="pointer-events-none px-4 pt-3.5 pb-3 flex items-center justify-between gap-2 sticky top-0 bg-gradient-to-b from-[#16171D] via-[#16171D]/80 to-transparent z-10">
              <div className="pointer-events-auto flex items-center gap-2">
                <span className="w-8 h-8 rounded-full bg-white/[0.08] flex items-center justify-center text-[#25F4EE]">
                  <LayoutGrid className="w-4 h-4" />
                </span>
                <div>
                  <div className="text-sm font-bold text-white">{lang === 'en' ? 'Chat Hub' : 'المجمع'}</div>
                  <div className="text-[11px] text-[#8E8E93] truncate max-w-[220px]">{activeConv.title}</div>
                </div>
              </div>
              <div className="pointer-events-auto">
                <CloseOrbButton size="sm" onClick={onClose} />
              </div>
            </div>

            <div className="p-4 space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSearch();
                  }}
                  className="h-12 px-3.5 rounded-2xl bg-[#1E1F28] hover:bg-[#252731] border border-white/[0.08] flex items-center gap-2.5 text-xs font-semibold text-white cursor-pointer transition-colors"
                >
                  <Search className="w-4 h-4 text-[#25F4EE] shrink-0" />
                  <span>{lang === 'en' ? 'Search Chat' : 'البحث في المحادثة'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (activeConv.type !== 'dm') {
                      onOpenInfo();
                    } else if (activeConv.peerUserId && onOpenProfile) {
                      onOpenProfile(activeConv.peerUserId);
                    }
                  }}
                  className="h-12 px-3.5 rounded-2xl bg-[#1E1F28] hover:bg-[#252731] border border-white/[0.08] flex items-center gap-2.5 text-xs font-semibold text-white cursor-pointer transition-colors"
                >
                  <Users className="w-4 h-4 text-[#FE2C55] shrink-0" />
                  <span>
                    {activeConv.type !== 'dm'
                      ? lang === 'en'
                        ? 'Group Details'
                        : 'تفاصيل المجموعة'
                      : lang === 'en'
                        ? 'Profile'
                        : 'الملف الشخصي'}
                  </span>
                </button>

                {onShareConversation && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onShareConversation();
                    }}
                    className="col-span-2 h-11 px-4 rounded-2xl bg-[#1E1F28] hover:bg-[#252731] border border-white/[0.08] flex items-center justify-center gap-2 text-xs font-semibold text-white cursor-pointer transition-colors"
                  >
                    <Share2 className="w-4 h-4 text-[#25F4EE] shrink-0" />
                    <span>{lang === 'en' ? 'Share Conversation' : 'مشاركة المحادثة'}</span>
                  </button>
                )}

                {activeConv.type === 'dm' &&
                  activeConv.peerUserId &&
                  activeConv.peerUserId !== currentUserId &&
                  (!followedIds.has(activeConv.peerUserId) ? (
                    <button
                      type="button"
                      onClick={() => onToggleFollow(activeConv.peerUserId!)}
                      className="col-span-2 h-11 px-4 rounded-2xl border bg-[#FE2C55] border-[#FE2C55] text-white hover:bg-[#E5254B] flex items-center justify-center gap-2 text-xs font-bold cursor-pointer transition-colors"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>{lang === 'en' ? `Follow ${activeConv.title}` : `متابعة ${activeConv.title}`}</span>
                    </button>
                  ) : activeConv.isFriend || activeConv.peerFollowsMe ? (
                    <div className="col-span-2 h-10 px-4 rounded-2xl bg-[#10B981]/12 border border-[#34D399]/30 flex items-center justify-center gap-2 text-xs font-bold text-[#6EE7B7]">
                      <UserCheck className="w-4 h-4" />
                      <span>{lang === 'en' ? `You & ${activeConv.title} are friends` : `أنت و${activeConv.title} أصدقاء`}</span>
                    </div>
                  ) : null)}

                {activeConv.type !== 'dm' && (
                  <button
                    type="button"
                    disabled={membershipLoading}
                    onClick={() =>
                      activeConv.isJoined === false
                        ? onJoinOrSubscribe(activeConv.id, activeConv.type === 'community')
                        : onLeaveOrUnsubscribe(activeConv.id, activeConv.type === 'community')
                    }
                    className={`col-span-2 h-11 px-4 rounded-2xl border flex items-center justify-center gap-2 text-xs font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                      activeConv.isJoined === false
                        ? 'bg-[#10B981]/18 border-[#34D399]/35 text-[#6EE7B7]'
                        : 'bg-[#F59E0B]/12 border-[#FBBF24]/25 text-[#FDE68A] hover:bg-[#F59E0B]/20'
                    }`}
                  >
                    {activeConv.isJoined === false ? (
                      <>
                        <UserPlus className="w-4 h-4" />
                        <span>{activeConv.type === 'community' ? 'اشتراك في القناة' : 'انضمام للمجموعة'}</span>
                      </>
                    ) : (
                      <>
                        <LogOut className="w-4 h-4" />
                        <span>{activeConv.type === 'community' ? 'إلغاء الاشتراك' : 'مغادرة المجموعة'}</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
