import React from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight } from 'lucide-react';
import type { Lang, ShortVideoItem } from '../../types';
import { useBackLayer } from '../../context/LayoutContext';
import { CameraShutter2026Icon, MusicDisc2026Icon } from '../shared/Icons2026Pro';
import { compactNum } from './pulseHelpers';

interface PulseAudioPageProps {
  audioTitle: string | null;
  audioVideo: ShortVideoItem | null;
  videos: ShortVideoItem[];
  orderedVideos: ShortVideoItem[];
  lang: Lang;
  onClose: () => void;
  onUseAudioInPulse: (url: string, title: string) => void;
  onUseAudioInSocial: (url: string, title: string) => void;
  onSelectVideoIndex: (idx: number) => void;
}

export const PulseAudioPage = React.memo(function PulseAudioPage({
  audioTitle,
  audioVideo,
  videos,
  orderedVideos,
  lang,
  onClose,
  onUseAudioInPulse,
  onUseAudioInSocial,
  onSelectVideoIndex,
}: PulseAudioPageProps) {
  useBackLayer(Boolean(audioTitle), 'pulse_audio', onClose);
  if (!audioTitle) return null;

  const matchingVideos = videos.filter(v => (v.audioTitle || 'الصوت الأصلي') === audioTitle);

  return createPortal(
    <div
      dir={lang === 'en' ? 'ltr' : 'rtl'}
      className="fixed inset-0 z-[260] h-[100dvh] lm-surface-canvas text-white flex flex-col overflow-y-auto"
    >
      <div
        style={{ paddingTop: 'max(14px, calc(env(safe-area-inset-top) + 8px))' }}
        className="pointer-events-none px-4 pb-4 bg-gradient-to-b from-[var(--lm-bg)] via-[color-mix(in_srgb,var(--lm-bg)_75%,transparent)] to-transparent flex items-center justify-between gap-3 sticky top-0 z-20"
      >
        <div className="pointer-events-auto flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            title="رجوع"
            className="p-1.5 text-white hover:text-[#25F4EE] flex items-center justify-center cursor-pointer transition-colors shrink-0"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
          <span className="text-sm font-bold text-white truncate">صفحة الصوت · LM</span>
        </div>
      </div>

      <div
        onClick={e => e.stopPropagation()}
        style={{ paddingBottom: 'max(22px, calc(env(safe-area-inset-bottom) + 14px))' }}
        className="max-w-[540px] w-full mx-auto px-4 py-6 flex flex-col gap-5 flex-1"
      >
        <div className="space-y-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#25F4EE]/15 to-[#FE2C55]/15 flex items-center justify-center shrink-0">
              <MusicDisc2026Icon active className="w-8 h-8" />
            </div>
            <div className="min-w-0">
              <div className="text-base font-bold text-white truncate">{audioTitle}</div>
              <div className="text-xs text-[#8E8E93] font-mono-num mt-0.5">{matchingVideos.length} فيديو نبض</div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                const url = audioVideo?.audioUrl || audioVideo?.videoUrl || '';
                onUseAudioInPulse(url, audioTitle);
              }}
              className="w-full h-11 rounded-2xl bg-[#FE2C55] hover:bg-[#EA284E] text-xs font-bold text-white flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <CameraShutter2026Icon className="w-4.5 h-4.5" />
              <span>استخدام الصوت في نبض</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const url = audioVideo?.audioUrl || audioVideo?.videoUrl || '';
                onUseAudioInSocial(url, audioTitle);
              }}
              className="w-full h-11 rounded-2xl bg-white/[0.08] hover:bg-white/[0.15] text-xs font-bold text-white flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <MusicDisc2026Icon active className="w-4.5 h-4.5" />
              <span>نشر الصوت في المجتمع</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {matchingVideos.map(vid => (
            <button
              key={vid.id}
              type="button"
              onClick={() => {
                const targetIdx = orderedVideos.findIndex(item => item.id === vid.id);
                onClose();
                if (targetIdx >= 0) onSelectVideoIndex(targetIdx);
              }}
              className="relative aspect-[9/14] rounded-xl overflow-hidden bg-black cursor-pointer group text-start"
            >
              {vid.posterUrl ? (
                <img
                  src={vid.posterUrl}
                  alt=""
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                />
              ) : (
                <video src={vid.videoUrl || ''} muted className="w-full h-full object-cover" />
              )}
              <div className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/85 to-transparent text-[10px] font-mono-num text-white flex items-center gap-1">
                <span>▶ {compactNum(vid.viewsCount)}</span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
});
