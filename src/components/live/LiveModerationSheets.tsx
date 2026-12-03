import React, { useState } from 'react';
import {
  Clock,
  CornerDownLeft,
  Heart,
  MessageCircle,
  Mic,
  MicOff,
  Pin,
  Plus,
  ShieldBan,
  Sparkles,
  Trash2,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import type { LiveChatMessage, LiveRoomState, UserProfile } from '../../types';
import { UserAvatar } from '../shared/LmBrandMark';
import { PollPulse2026Icon } from '../shared/Icons2026Pro';
import {
  formatCompact,
  formatLiveDuration,
  type BlockedLiveUser,
  type LivePollPublic,
  type PostLiveSummary,
} from './liveHelpers';

interface LiveCommentModerationSheetProps {
  message: LiveChatMessage | null;
  onClose: () => void;
  onReply: (msg: LiveChatMessage) => void;
  onPin: (msg: LiveChatMessage) => Promise<void>;
  onDelete: (msg: LiveChatMessage) => Promise<void>;
  onBanUser: (msg: LiveChatMessage) => Promise<void>;
}

export const LiveCommentModerationSheet = React.memo(function LiveCommentModerationSheet({
  message,
  onClose,
  onReply,
  onPin,
  onDelete,
  onBanUser,
}: LiveCommentModerationSheetProps) {
  if (!message) return null;
  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[74] bg-black/62 backdrop-blur-sm flex items-end justify-center p-3"
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{ paddingBottom: 'max(18px, calc(env(safe-area-inset-bottom) + 12px))' }}
        className="w-full max-w-[440px] rounded-2xl bg-[#181920] border border-white/[0.1] overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#25F4EE] truncate">{message.displayName}</div>
            <div className="text-xs text-[#D4D4D8] line-clamp-2 mt-0.5">{message.text}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-white/[0.08] text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="divide-y divide-white/[0.06] text-sm font-medium text-[#F1F1F2]">
          <button
            type="button"
            onClick={() => {
              onClose();
              onReply(message);
            }}
            className="w-full h-12 px-4 flex items-center justify-between hover:bg-white/[0.06] cursor-pointer"
          >
            <span>الرد على التعليق</span>
            <CornerDownLeft className="w-[18px] h-[18px] text-[#25F4EE]" />
          </button>

          <button
            type="button"
            onClick={() => onPin(message)}
            className="w-full h-12 px-4 flex items-center justify-between hover:bg-white/[0.06] cursor-pointer"
          >
            <span>تثبيت التعليق في البث</span>
            <Pin className="w-[18px] h-[18px] text-[#FBBF24]" />
          </button>

          <button
            type="button"
            onClick={() => onDelete(message)}
            className="w-full h-12 px-4 flex items-center justify-between hover:bg-white/[0.06] text-[#FBBF24] cursor-pointer"
          >
            <span>حذف هذا التعليق</span>
            <Trash2 className="w-[18px] h-[18px]" />
          </button>

          <button
            type="button"
            onClick={() => onBanUser(message)}
            className="w-full h-12 px-4 flex items-center justify-between hover:bg-[#FF595A]/12 text-[#FF595A] cursor-pointer"
          >
            <span>حظر الشخص (من البث والملف الشخصي)</span>
            <ShieldBan className="w-[18px] h-[18px]" />
          </button>
        </div>
      </div>
    </div>
  );
});

interface LiveHostControlSheetProps {
  open: boolean;
  isHosting: boolean;
  hostMicMuted: boolean;
  hostCamOff: boolean;
  roomState: LiveRoomState | null;
  hasLivePoll: boolean;
  blockedUsers: BlockedLiveUser[];
  onClose: () => void;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onToggleComments: () => void;
  onSetSlowMode: (sec: number) => void;
  onClearPin: () => void;
  onOpenPollCreator: () => void;
  onUnblockUser: (userId: string) => void;
}

export const LiveHostControlSheet = React.memo(function LiveHostControlSheet({
  open,
  isHosting,
  hostMicMuted,
  hostCamOff,
  roomState,
  hasLivePoll,
  blockedUsers,
  onClose,
  onToggleMic,
  onToggleCam,
  onToggleComments,
  onSetSlowMode,
  onClearPin,
  onOpenPollCreator,
  onUnblockUser,
}: LiveHostControlSheetProps) {
  if (!open) return null;
  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[74] bg-black/62 backdrop-blur-sm flex items-end justify-center"
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{ paddingBottom: 'max(22px, calc(env(safe-area-inset-bottom) + 14px))' }}
        className="w-full max-w-[520px] max-h-[80vh] overflow-y-auto rounded-t-[24px] bg-[#181920] border-t border-white/[0.1] px-5 pt-3 space-y-5"
      >
        <div className="flex flex-col items-center gap-2 pb-2 border-b border-white/[0.08]">
          <div className="w-10 h-1 rounded-full bg-white/25" />
          <div className="w-full flex items-center justify-between">
            <span className="text-sm font-bold text-white">أدوات التحكم في البث المباشر</span>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/[0.08] text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {isHosting && (
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onToggleMic}
              className={`h-11 rounded-xl px-3 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                hostMicMuted ? 'bg-[#EF4444] text-white' : 'bg-[#22242E] hover:bg-[#2C2F3C] text-white'
              }`}
            >
              {hostMicMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-[#25F4EE]" />}
              <span>{hostMicMuted ? 'فتح المايك' : 'كتم المايك'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleCam}
              className={`h-11 rounded-xl px-3 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                hostCamOff ? 'bg-[#EF4444] text-white' : 'bg-[#22242E] hover:bg-[#2C2F3C] text-white'
              }`}
            >
              {hostCamOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4 text-[#25F4EE]" />}
              <span>{hostCamOff ? 'تشغيل الكاميرا' : 'إغلاق الكاميرا'}</span>
            </button>
          </div>
        )}

        <div className="space-y-3.5 text-xs">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-semibold text-white">السماح بالتعليقات</div>
              <div className="text-[11px] text-[#8E8E93]">إيقاف أو تشغيل تعليقات المشاهدين فورًا</div>
            </div>
            <button
              type="button"
              onClick={onToggleComments}
              className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                roomState?.commentsEnabled !== false ? 'bg-[#25F4EE]' : 'bg-white/15'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-black transition-transform ${
                  roomState?.commentsEnabled !== false ? '-translate-x-5 rtl:-translate-x-5 ltr:translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-white">وضع التهدئة (Slow Mode)</div>
              <div className="text-[11px] text-[#8E8E93]">تحديد مهلة بين تعليقات نفس المشاهد</div>
            </div>
            <div className="flex items-center gap-1">
              {[0, 5, 15, 30].map(sec => {
                const active = (roomState?.slowModeSec || 0) === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => onSetSlowMode(sec)}
                    className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                      active ? 'bg-[#FE2C55] text-white' : 'bg-[#22242E] text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {sec === 0 ? 'إيقاف' : `${sec}ث`}
                  </button>
                );
              })}
            </div>
          </div>

          {roomState?.activeHighlight && (
            <button
              type="button"
              onClick={onClearPin}
              className="w-full h-10 rounded-xl bg-[#22242E] hover:bg-[#2C2F3C] text-xs font-semibold text-[#FBBF24] flex items-center justify-center gap-2 cursor-pointer"
            >
              <Pin className="w-4 h-4" />
              <span>إزالة التعليق المثبت الحالي</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenPollCreator();
            }}
            className="w-full h-10 rounded-xl bg-[#25F4EE]/15 hover:bg-[#25F4EE]/25 border border-[#25F4EE]/30 text-xs font-bold text-[#25F4EE] flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <PollPulse2026Icon active className="w-4.5 h-4.5" />
            <span>{hasLivePoll ? 'تحديث الاستطلاع المباشر' : 'إطلاق استطلاع مباشر للمشاهدين'}</span>
          </button>
        </div>

        <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              <ShieldBan className="w-4 h-4 text-[#FF595A]" />
              <span>المحظورون من البث والملف الشخصي ({blockedUsers.length})</span>
            </span>
          </div>

          {blockedUsers.length === 0 ? (
            <div className="py-3 text-center text-[11.5px] text-[#7A7A85]">
              لا يوجد مستخدمون محظورون — اضغط على أي تعليق في البث لحذفه أو حظر صاحبه.
            </div>
          ) : (
            <div className="space-y-2 max-h-44 overflow-y-auto">
              {blockedUsers.map(bu => (
                <div key={bu.id} className="flex items-center justify-between gap-2.5 py-1.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar initials={bu.avatarInitials} avatarUrl={bu.avatarUrl} size={32} />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{bu.displayName}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onUnblockUser(bu.id)}
                    className="h-8 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-[11px] font-semibold text-white cursor-pointer shrink-0"
                  >
                    إلغاء الحظر
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
});

interface LivePollCreatorModalProps {
  open: boolean;
  existingPoll: LivePollPublic | null;
  creating: boolean;
  onClose: () => void;
  onCreatePoll: (question: string, options: string[]) => Promise<boolean>;
  onCloseExistingPoll: () => Promise<void>;
}

export const LivePollCreatorModal = React.memo(function LivePollCreatorModal({
  open,
  existingPoll,
  creating,
  onClose,
  onCreatePoll,
  onCloseExistingPoll,
}: LivePollCreatorModalProps) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onCreatePoll(question, options);
    if (ok) {
      setQuestion('');
      setOptions(['', '']);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[76] bg-black/68 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <form
        onSubmit={handleSubmit}
        onClick={e => e.stopPropagation()}
        style={{ paddingBottom: 'max(22px, calc(env(safe-area-inset-bottom) + 14px))' }}
        className="w-full max-w-[460px] rounded-t-[24px] sm:rounded-2xl bg-[#181920] border border-white/[0.1] px-5 pt-4 space-y-4"
      >
        <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <PollPulse2026Icon active className="w-4.5 h-4.5" />
            <span>إنشاء استطلاع مباشر</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/[0.08] text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2">
          <label className="text-[11px] font-semibold text-[#A1A1AA]">سؤال الاستطلاع</label>
          <input
            value={question}
            onChange={e => setQuestion(e.target.value)}
            maxLength={120}
            placeholder="مثال: نكمل الموضوع ده ولا نبدأ فقرة الأسئلة؟"
            className="w-full h-11 rounded-xl bg-black/45 border border-white/[0.1] focus:border-[#25F4EE] px-3.5 text-sm text-white placeholder:text-[#7A7A85] outline-none"
          />
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {[
              { q: 'رأيكم في موضوع البث النهاردة؟', opts: ['جامد جدًا 🔥', 'ممتاز ومفيد 👍'] },
              { q: 'الفقرة الجاية تكون إيه؟', opts: ['أسئلة وأجوبة 💬', 'دردشة مفتوحة 🎙️'] },
            ].map((preset, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setQuestion(preset.q);
                  setOptions(preset.opts);
                }}
                className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#D4D4D8] cursor-pointer"
              >
                {preset.q}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-semibold text-[#A1A1AA]">الخيارات ({options.length}/4)</label>
            {options.length < 4 && (
              <button
                type="button"
                onClick={() => setOptions(prev => [...prev, ''])}
                className="text-[11px] font-bold text-[#25F4EE] inline-flex items-center gap-1 cursor-pointer hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة خيار</span>
              </button>
            )}
          </div>
          {options.map((opt, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <input
                value={opt}
                onChange={e => setOptions(prev => prev.map((v, i) => (i === idx ? e.target.value : v)))}
                maxLength={60}
                placeholder={`الخيار ${idx + 1}`}
                className="flex-1 h-10 rounded-xl bg-black/45 border border-white/[0.1] focus:border-[#25F4EE] px-3 text-xs text-white placeholder:text-[#7A7A85] outline-none"
              />
              {options.length > 2 && (
                <button
                  type="button"
                  onClick={() => setOptions(prev => prev.filter((_, i) => i !== idx))}
                  className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-[#EF4444]/20 text-[#A1A1AA] hover:text-[#EF4444] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2 pt-1">
          {existingPoll && (
            <button
              type="button"
              onClick={async () => {
                await onCloseExistingPoll();
                onClose();
              }}
              className="h-11 px-4 rounded-xl bg-[#EF4444]/15 hover:bg-[#EF4444]/25 text-xs font-bold text-[#FF595A] cursor-pointer"
            >
              إنهاء الحالي
            </button>
          )}
          <button
            type="submit"
            disabled={creating || !question.trim() || options.filter(o => o.trim()).length < 2}
            className="flex-1 h-11 rounded-xl bg-[#25F4EE] hover:bg-[#1BE3DD] disabled:opacity-45 text-black text-xs font-extrabold cursor-pointer transition-colors"
          >
            {creating ? 'جارٍ الإطلاق...' : 'إطلاق الاستطلاع الآن'}
          </button>
        </div>
      </form>
    </div>
  );
});

interface LivePostSummaryModalProps {
  summary: PostLiveSummary | null;
  user: UserProfile;
  onClose: () => void;
}

export const LivePostSummaryModal = React.memo(function LivePostSummaryModal({
  summary,
  user,
  onClose,
}: LivePostSummaryModalProps) {
  if (!summary) return null;
  return (
    <div className="fixed inset-0 z-[78] bg-black/82 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-[400px] rounded-[26px] bg-gradient-to-b from-[#1B1D26] to-[#121319] border border-white/[0.12] p-6 text-center space-y-5 shadow-[0_24px_64px_rgba(0,0,0,0.7)]">
        <div className="flex flex-col items-center gap-2.5">
          <div className="p-1 rounded-full bg-gradient-to-tr from-[#FE2C55] to-[#25F4EE]">
            <div className="p-0.5 rounded-full bg-[#121319]">
              <UserAvatar initials={user.avatarInitials} avatarUrl={user.avatarUrl} size={68} />
            </div>
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-white/[0.08] text-[11px] font-bold text-[#25F4EE] mb-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>ملخص البث المباشر</span>
            </div>
            <h3 className="text-lg font-extrabold text-white">انتهى البث بنجاح</h3>
            <p className="text-xs text-[#9E9EA8] mt-0.5 line-clamp-1">{summary.title}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl bg-white/[0.05] border border-white/[0.07] p-3.5 flex flex-col items-center gap-1">
            <Clock className="w-4 h-4 text-[#25F4EE]" />
            <span className="text-lg font-extrabold font-mono-num text-white">
              {formatLiveDuration(summary.durationSec)}
            </span>
            <span className="text-[11px] text-[#9E9EA8]">مدة البث</span>
          </div>
          <div className="rounded-2xl bg-white/[0.05] border border-white/[0.07] p-3.5 flex flex-col items-center gap-1">
            <Users className="w-4 h-4 text-[#A78BFA]" />
            <span className="text-lg font-extrabold font-mono-num text-white">
              {formatCompact(summary.peakViewers)}
            </span>
            <span className="text-[11px] text-[#9E9EA8]">ذروة المشاهدين</span>
          </div>
          <div className="rounded-2xl bg-white/[0.05] border border-white/[0.07] p-3.5 flex flex-col items-center gap-1">
            <Heart className="w-4 h-4 text-[#FE2C55] fill-current" />
            <span className="text-lg font-extrabold font-mono-num text-white">
              {formatCompact(summary.likesCount)}
            </span>
            <span className="text-[11px] text-[#9E9EA8]">إجمالي الإعجابات</span>
          </div>
          <div className="rounded-2xl bg-white/[0.05] border border-white/[0.07] p-3.5 flex flex-col items-center gap-1">
            <MessageCircle className="w-4 h-4 text-[#34D399]" />
            <span className="text-lg font-extrabold font-mono-num text-white">
              {formatCompact(summary.commentsCount)}
            </span>
            <span className="text-[11px] text-[#9E9EA8]">التعليقات</span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full h-11 rounded-full bg-white hover:bg-[#E4E4E7] text-black text-sm font-extrabold cursor-pointer transition-colors"
        >
          تم — العودة للبثوث
        </button>
      </div>
    </div>
  );
});
