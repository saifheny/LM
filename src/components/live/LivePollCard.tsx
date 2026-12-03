import React from 'react';
import { Check } from 'lucide-react';
import { PollPulse2026Icon } from '../shared/Icons2026Pro';
import type { LivePollPublic } from './liveHelpers';

interface LivePollCardProps {
  poll: LivePollPublic;
  myVote: string | null;
  isOwner: boolean;
  onClosePoll: () => void;
  onVote: (optionId: string) => void;
}

export const LivePollCard = React.memo(function LivePollCard({
  poll,
  myVote,
  isOwner,
  onClosePoll,
  onVote,
}: LivePollCardProps) {
  return (
    <div
      onClick={e => e.stopPropagation()}
      onPointerDown={e => e.stopPropagation()}
      className="swiper-no-swiping absolute top-[128px] start-3.5 end-16 z-20 max-w-[330px] rounded-2xl bg-black/72 backdrop-blur-md border border-white/[0.14] px-3.5 py-3 shadow-[0_12px_32px_rgba(0,0,0,0.45)] space-y-2"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 text-[10px] font-bold text-[#25F4EE] mb-0.5">
            <PollPulse2026Icon active className="w-3.5 h-3.5" />
            <span>استطلاع مباشر</span>
            <span className="text-white/55 font-mono-num">· {poll.totalVotes} صوت</span>
          </div>
          <div className="text-[12.5px] font-bold text-white leading-snug">{poll.question}</div>
        </div>
        {isOwner && (
          <button
            type="button"
            onClick={onClosePoll}
            title="إنهاء الاستطلاع"
            className="shrink-0 px-2 py-0.5 rounded-full bg-white/[0.1] hover:bg-[#EF4444] text-[10px] font-bold text-white/90 cursor-pointer transition-colors"
          >
            إنهاء
          </button>
        )}
      </div>

      <div className="space-y-1.5">
        {poll.options.map(opt => {
          const picked = myVote === opt.id;
          const showResults = Boolean(myVote) || isOwner || poll.totalVotes > 0;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onVote(opt.id)}
              className={`relative w-full overflow-hidden rounded-xl px-3 py-2 text-start text-[12px] font-semibold transition-all cursor-pointer border ${
                picked
                  ? 'border-[#25F4EE] bg-[#25F4EE]/15 text-white'
                  : 'border-white/[0.1] bg-white/[0.06] hover:bg-white/[0.12] text-white/95'
              }`}
            >
              {showResults && (
                <div
                  style={{ width: `${Math.max(0, Math.min(100, opt.percent))}%` }}
                  className={`pointer-events-none absolute inset-y-0 start-0 transition-[width] duration-300 ${
                    picked ? 'bg-[#25F4EE]/28' : 'bg-white/[0.12]'
                  }`}
                />
              )}
              <div className="relative z-10 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 truncate">
                  {picked && <Check className="w-3.5 h-3.5 text-[#25F4EE] shrink-0" />}
                  <span className="truncate">{opt.text}</span>
                </span>
                {showResults && (
                  <span className="text-[11px] font-mono-num font-bold text-white/90 shrink-0">
                    {opt.percent}%
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
});
