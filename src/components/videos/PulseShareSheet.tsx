import React from 'react';
import { Check, Download, EyeOff, Flag, Repeat2, Send } from 'lucide-react';
import type { ConversationItem, Lang, ShortVideoItem } from '../../types';
import { UserAvatar } from '../shared/LmBrandMark';
import { SharePlatformIcons } from '../shared/Icons2026Pro';
import type { ReportRequest } from '../shared/SensitiveShield';
import { useBackLayer } from '../../context/LayoutContext';
import { t } from '../../lib/i18n';
import { SHARE_PLATFORMS } from './pulseHelpers';

interface PulseShareSheetProps {
  video: ShortVideoItem | null;
  currentUserId: string;
  lang: Lang;
  contacts: ConversationItem[];
  sentToIds: Record<string, boolean>;
  onClose: () => void;
  onSendToContact: (conv: ConversationItem) => void;
  onTrackShare: (videoId: string, channel: string) => void;
  onShowToast: (msg: string) => void;
  onRequestReport: (req: ReportRequest) => void;
}

export const PulseShareSheet = React.memo(function PulseShareSheet({
  video,
  currentUserId,
  lang,
  contacts,
  sentToIds,
  onClose,
  onSendToContact,
  onTrackShare,
  onShowToast,
  onRequestReport,
}: PulseShareSheetProps) {
  useBackLayer(Boolean(video), 'pulse_share', onClose);
  if (!video) return null;

  return (
    <div onClick={onClose} className="absolute inset-0 z-50 bg-black/58 flex items-end justify-center">
      <div
        onClick={e => e.stopPropagation()}
        style={{ paddingBottom: 'max(20px, calc(env(safe-area-inset-bottom) + 12px))' }}
        className="w-full rounded-t-[24px] bg-[#181920] border-t border-white/[0.1] pt-2.5 px-4 space-y-4"
      >
        <div className="flex flex-col items-center gap-2">
          <div className="w-9 h-1 rounded-full bg-white/25" />
          <span className="text-[13px] font-bold text-white">مشاركة</span>
        </div>

        {/* Row 1: Direct LM Contacts */}
        {contacts.length > 0 && (
          <div className="flex items-center gap-3.5 overflow-x-auto no-scrollbar pb-0.5">
            {contacts.map(c => {
              const sent = Boolean(sentToIds[c.id]);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSendToContact(c)}
                  className="flex flex-col items-center gap-1.5 shrink-0 w-16 cursor-pointer"
                >
                  <div className="relative">
                    <UserAvatar initials={c.title.slice(0, 2)} avatarUrl={c.avatarUrl} size={46} />
                    <span
                      className={`absolute -bottom-0.5 -end-0.5 w-5 h-5 rounded-full flex items-center justify-center border-2 border-[#131318] ${
                        sent ? 'bg-[#22C55E] text-black' : 'bg-white text-black'
                      }`}
                    >
                      {sent ? <Check className="w-3 h-3" strokeWidth={2.5} /> : <Send className="w-2.5 h-2.5" />}
                    </span>
                  </div>
                  <span className="text-[10.5px] text-[#D4D4D8] truncate w-full text-center">
                    {c.title.split(' ')[0]}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Row 2: Authentic Vector Social Brand Icons + Report Right Beside Them */}
        <div className="flex items-center gap-3.5 overflow-x-auto no-scrollbar pt-2 border-t border-white/[0.07]">
          {SHARE_PLATFORMS.map(p => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                const deepUrl = `${window.location.origin}/pulse/${video.id}`;
                const txt = video.title;
                onTrackShare(video.id, p.id);
                if (p.id === 'copy') {
                  navigator.clipboard?.writeText(deepUrl);
                  onShowToast('تم نسخ رابط الفيديو');
                } else if (p.id === 'whatsapp') {
                  window.open(`https://wa.me/?text=${encodeURIComponent(`${txt}\n${deepUrl}`)}`, '_blank', 'noopener');
                } else if (p.id === 'telegram') {
                  window.open(
                    `https://t.me/share/url?url=${encodeURIComponent(deepUrl)}&text=${encodeURIComponent(txt)}`,
                    '_blank',
                    'noopener'
                  );
                } else if (p.id === 'x') {
                  window.open(
                    `https://twitter.com/intent/tweet?text=${encodeURIComponent(txt)}&url=${encodeURIComponent(deepUrl)}`,
                    '_blank',
                    'noopener'
                  );
                } else if (p.id === 'facebook') {
                  window.open(
                    `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(deepUrl)}`,
                    '_blank',
                    'noopener'
                  );
                } else if (p.id === 'sms') {
                  window.open(`sms:?body=${encodeURIComponent(`${txt}\n${deepUrl}`)}`, '_self');
                } else {
                  navigator.clipboard?.writeText(deepUrl);
                  onShowToast(`تم نسخ الرابط للمشاركة عبر ${p.label}`);
                }
                onClose();
              }}
              className="flex flex-col items-center gap-1.5 shrink-0 w-14 cursor-pointer"
            >
              <div className="w-12 h-12 rounded-full flex items-center justify-center overflow-hidden shadow-md">
                {SharePlatformIcons[p.id]}
              </div>
              <span className="text-[10.5px] text-[#A1A1AA] truncate w-full text-center">{p.label}</span>
            </button>
          ))}

          {video.userId !== currentUserId && (
            <button
              type="button"
              onClick={() => {
                const vidId = video.id;
                onClose();
                onRequestReport({
                  targetType: 'video',
                  targetId: vidId,
                  label: lang === 'en' ? 'this Pulse video' : 'فيديو نبض',
                });
              }}
              className="flex flex-col items-center gap-1.5 shrink-0 w-14 cursor-pointer"
            >
              <div className="w-12 h-12 rounded-full bg-[#FB7185]/16 hover:bg-[#FB7185]/26 text-[#FDA4AF] border border-[#FB7185]/30 flex items-center justify-center transition-colors">
                <Flag className="w-5 h-5" strokeWidth={2} />
              </div>
              <span className="text-[10.5px] text-[#FDA4AF] truncate w-full text-center">{t(lang, 'report')}</span>
            </button>
          )}
        </div>

        {/* Row 3: Quick Actions */}
        <div className="flex items-center gap-3.5 overflow-x-auto no-scrollbar pt-2 border-t border-white/[0.07]">
          {[
            {
              id: 'repost',
              label: 'إعادة نشر',
              icon: Repeat2,
              action: () => {
                onTrackShare(video.id, 'repost');
                onShowToast('تمت إعادة النشر');
                onClose();
              },
            },
            {
              id: 'download',
              label: 'حفظ الفيديو',
              icon: Download,
              action: () => {
                const a = document.createElement('a');
                a.href = video.videoUrl || '/uploads/seed/reel1.mp4';
                a.download = `lm-pulse-${video.id}.mp4`;
                a.click();
                onShowToast('بدأ تنزيل الفيديو');
                onClose();
              },
            },
            {
              id: 'not_interested',
              label: lang === 'en' ? 'Not interested' : 'غير مهتم',
              icon: EyeOff,
              action: () => {
                onShowToast(lang === 'en' ? 'Showing less similar content' : 'سنعرض محتوى أقل مشابهًا');
                onClose();
              },
            },
          ].map(act => {
            const Icon = act.icon;
            return (
              <button
                key={act.id}
                type="button"
                onClick={act.action}
                className="flex flex-col items-center gap-1.5 shrink-0 w-14 cursor-pointer"
              >
                <div className="w-11 h-11 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-[#E4E4E7] flex items-center justify-center transition-colors">
                  <Icon className="w-4 h-4" />
                </div>
                <span className="text-[10.5px] text-[#A1A1AA] truncate w-full text-center">{act.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});
