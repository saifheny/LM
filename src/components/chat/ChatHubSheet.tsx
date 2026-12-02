import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { LayoutGrid, LogOut, Palette, Search, Sparkles, UserCheck, UserPlus, Users } from 'lucide-react';
import type { ConversationItem, Lang } from '../../types';
import { CloseOrbButton } from '../shared/ModalChrome2026';
import { apiPost } from '../../lib/api';
import { CHAT_WALLPAPERS } from './chatHelpers';

interface AiDigestPayload {
  summaryBullets: string[];
  vibe: { mood: string; emoji: string; labelAr: string; labelEn: string };
  suggestedReplies: string[];
  messageCountAnalyzed: number;
}

interface ChatHubSheetProps {
  open: boolean;
  activeConv: ConversationItem | undefined;
  currentUserId: string;
  lang: Lang;
  followedIds: Set<string>;
  membershipLoading: boolean;
  consentLoading: boolean;
  chatWallpaper: string;
  onClose: () => void;
  onOpenSearch: () => void;
  onOpenInfo: () => void;
  onOpenProfile?: (userId: string) => void;
  onToggleFollow: (userId: string) => void;
  onJoinOrSubscribe: (convId: string, isChannel: boolean) => void;
  onLeaveOrUnsubscribe: (convId: string, isChannel: boolean) => void;
  onSelectWallpaper: (wpId: string) => void;
  onSubmitAiConsent: (convId: string, decision: 'accept' | 'decline' | 'disable') => void;
  onApplySmartReply?: (replyText: string) => void;
}

export const ChatHubSheet = React.memo(function ChatHubSheet({
  open,
  activeConv,
  currentUserId,
  lang,
  followedIds,
  membershipLoading,
  consentLoading,
  chatWallpaper,
  onClose,
  onOpenSearch,
  onOpenInfo,
  onOpenProfile,
  onToggleFollow,
  onJoinOrSubscribe,
  onLeaveOrUnsubscribe,
  onSelectWallpaper,
  onSubmitAiConsent,
  onApplySmartReply,
}: ChatHubSheetProps) {
  const [digest, setDigest] = useState<AiDigestPayload | null>(null);
  const [digestLoading, setDigestLoading] = useState(false);

  useEffect(() => {
    setDigest(null);
  }, [activeConv?.id, open]);

  async function runAiCatchUp() {
    if (!activeConv || digestLoading) return;
    setDigestLoading(true);
    try {
      const res = await apiPost<{ ok: boolean } & AiDigestPayload>(
        `/api/conversations/${activeConv.id}/ai-digest`,
        { userId: currentUserId }
      );
      if (res.ok) {
        setDigest({
          summaryBullets: res.summaryBullets || [],
          vibe: res.vibe,
          suggestedReplies: res.suggestedReplies || [],
          messageCountAnalyzed: res.messageCountAnalyzed || 0,
        });
      }
    } catch {
      // ignore transient error
    } finally {
      setDigestLoading(false);
    }
  }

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
            <div className="px-4 pt-3.5 pb-2 flex items-center justify-between gap-2 sticky top-0 bg-[#16171D]/92 backdrop-blur-xl z-10">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-full bg-white/[0.08] flex items-center justify-center text-[#25F4EE]">
                  <LayoutGrid className="w-4 h-4" />
                </span>
                <div>
                  <div className="text-sm font-bold text-white">المجمع</div>
                  <div className="text-[11px] text-[#8E8E93] truncate max-w-[220px]">{activeConv.title}</div>
                </div>
              </div>
              <CloseOrbButton size="sm" onClick={onClose} />
            </div>

            <div className="p-4 space-y-4">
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
                  <span>البحث في المحادثة</span>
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
                  <span>{activeConv.type !== 'dm' ? 'تفاصيل المجموعة' : 'الملف الشخصي'}</span>
                </button>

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
                      <span>متابعة {activeConv.title}</span>
                    </button>
                  ) : activeConv.isFriend || activeConv.peerFollowsMe ? (
                    <div className="col-span-2 h-10 px-4 rounded-2xl bg-[#10B981]/12 border border-[#34D399]/30 flex items-center justify-center gap-2 text-xs font-bold text-[#6EE7B7]">
                      <UserCheck className="w-4 h-4" />
                      <span>أنت و{activeConv.title} أصدقاء</span>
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

              <div className="rounded-2xl bg-[#1E1F28] border border-white/[0.08] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <Sparkles className="w-4 h-4 text-[#C084FC]" />
                    <span>{lang === 'en' ? 'AI Thread Catch-Up' : 'ملخص السياق الذكي'}</span>
                  </div>
                  {digest?.vibe && (
                    <span className="px-2 py-0.5 rounded-full bg-white/[0.08] text-[10.5px] font-semibold text-[#E4E4E7]">
                      {digest.vibe.emoji} {lang === 'en' ? digest.vibe.labelEn : digest.vibe.labelAr}
                    </span>
                  )}
                </div>

                {!digest ? (
                  <button
                    type="button"
                    disabled={digestLoading}
                    onClick={() => void runAiCatchUp()}
                    className="w-full h-10 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.09] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors"
                  >
                    <Sparkles className={`w-3.5 h-3.5 text-[#C084FC] ${digestLoading ? 'animate-spin' : ''}`} />
                    <span>
                      {digestLoading
                        ? lang === 'en'
                          ? 'Analyzing messages...'
                          : 'جارٍ تلخيص ما فاتك...'
                        : lang === 'en'
                          ? 'Summarize recent messages'
                          : 'لخّص ما فاتني بالذكاء الاصطناعي'}
                    </span>
                  </button>
                ) : (
                  <div className="space-y-2.5">
                    <ul className="space-y-1.5 text-[11.5px] text-[#E4E4E7] leading-relaxed">
                      {digest.summaryBullets.map((b, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="text-[#C084FC] mt-0.5">•</span>
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                    {digest.suggestedReplies.length > 0 && onApplySmartReply && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {digest.suggestedReplies.map((r, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => {
                              onApplySmartReply(r);
                              onClose();
                            }}
                            className="px-2.5 py-1 rounded-full bg-[#25F4EE]/12 hover:bg-[#25F4EE]/22 border border-[#25F4EE]/25 text-[11px] font-medium text-[#7DD3FC] cursor-pointer transition-colors"
                          >
                            {r}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-[#1E1F28] border border-white/[0.08] p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Palette className="w-4 h-4 text-[#25F4EE]" />
                  <span>ألوان وخلفية المحادثة</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {CHAT_WALLPAPERS.map(wp => {
                    const active = chatWallpaper === wp.id;
                    return (
                      <button
                        key={wp.id}
                        type="button"
                        onClick={() => onSelectWallpaper(wp.id)}
                        className={`p-2 rounded-xl border flex flex-col items-center gap-1.5 text-[11px] cursor-pointer transition-colors ${
                          active
                            ? 'bg-white/[0.1] border-[#25F4EE]/55 text-white font-semibold'
                            : 'bg-[#16171D] border-white/[0.08] text-[#A6A7B2] hover:text-white'
                        }`}
                      >
                        <span
                          style={{ backgroundColor: wp.swatch, borderColor: wp.accent }}
                          className="w-6 h-6 rounded-full border-2 block"
                        />
                        <span className="truncate max-w-full">{lang === 'en' ? wp.labelEn : wp.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl bg-[#1E1F28] border border-white/[0.08] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#25F4EE]" />
                    <span className="text-xs font-bold text-white">تجربة الـ AI المتفاعل كشخص ثالث</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                      activeConv.aiCompanion?.active
                        ? 'bg-[#25F4EE]/15 text-[#25F4EE]'
                        : activeConv.aiCompanion?.status === 'pending'
                          ? 'bg-[#FBBF24]/15 text-[#FBBF24]'
                          : activeConv.aiCompanion?.status === 'declined'
                            ? 'bg-[#FE2C55]/15 text-[#FE2C55]'
                            : 'bg-white/[0.08] text-[#8E8E93]'
                    }`}
                  >
                    {activeConv.aiCompanion?.active
                      ? 'مفعّل بموافقة الطرفين ✓'
                      : activeConv.aiCompanion?.status === 'pending'
                        ? 'بانتظار موافقة الطرف الثاني'
                        : activeConv.aiCompanion?.status === 'declined'
                          ? 'غير مفعّل (تم الرفض)'
                          : 'متوقف'}
                  </span>
                </div>

                <p className="text-[11.5px] text-[#A6A7B2] leading-relaxed">
                  عند الموافقة، يشارك معكما LM AI كشخص ثالث طبيعي: يتفاعل بالإيموجي على الرسائل ويجيب عند الحاجة على
                  فترات متقطعة. يتطلب موافقة الطرف الثاني دائمًا (بينما سؤاله عبر @LM متاح لك فورًا في أي وقت بدون إذن).
                </p>

                {activeConv.aiCompanion?.active ? (
                  <button
                    type="button"
                    disabled={consentLoading}
                    onClick={() => onSubmitAiConsent(activeConv.id, 'disable')}
                    className="w-full h-10 rounded-xl bg-white/[0.08] hover:bg-[#FE2C55]/20 text-xs font-semibold text-white hover:text-[#FE2C55] cursor-pointer transition-colors disabled:opacity-50"
                  >
                    إيقاف التفاعل التلقائي في هذه المحادثة
                  </button>
                ) : activeConv.aiCompanion?.needsMyApproval ? (
                  <div className="p-3 rounded-xl bg-[#16171D] border border-[#25F4EE]/30 space-y-2.5">
                    <div className="text-xs font-semibold text-white">
                      {activeConv.aiCompanion.requestedByName || activeConv.title} وافق على التجربة — هل توافق أنت أيضًا؟
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={consentLoading}
                        onClick={() => onSubmitAiConsent(activeConv.id, 'accept')}
                        className="h-9 rounded-xl bg-[#FE2C55] hover:bg-[#E5254B] text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                      >
                        موافق
                      </button>
                      <button
                        type="button"
                        disabled={consentLoading}
                        onClick={() => onSubmitAiConsent(activeConv.id, 'decline')}
                        className="h-9 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-[#D4D4D8] cursor-pointer disabled:opacity-50"
                      >
                        رفض
                      </button>
                    </div>
                  </div>
                ) : activeConv.aiCompanion?.myDecision === 'accepted' ? (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-[#FBBF24] font-medium">
                      وافقت ✓ — في انتظار موافقة الطرف الثاني
                    </span>
                    <button
                      type="button"
                      disabled={consentLoading}
                      onClick={() => onSubmitAiConsent(activeConv.id, 'disable')}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.08] text-[11px] text-white cursor-pointer"
                    >
                      إلغاء الطلب
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={consentLoading}
                    onClick={() => onSubmitAiConsent(activeConv.id, 'accept')}
                    className="w-full h-10 rounded-xl bg-[#FE2C55] hover:bg-[#E5254B] text-xs font-bold text-white flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>موافق — إرسال دعوة التفعيل للطرف الثاني</span>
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
