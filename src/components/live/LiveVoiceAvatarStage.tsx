import React, { useEffect, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { UserAvatar } from '../shared/LmBrandMark';

interface LiveVoiceAvatarStageProps {
  avatarUrl: string | null;
  initials: string;
  hostName: string;
  title: string;
  stream: MediaStream | null;
  micMuted: boolean;
}

/**
 * Real-Time Audio-Reactive Avatar Stage for Camera-Off / Voice-Only Live Broadcasts.
 * Reads live microphone (or WebRTC remote audio) FFT frequencies via Web Audio API AnalyserNode
 * so concentric rings + 12 vocal frequency bars animate internally without re-rendering LiveView.
 */
export const LiveVoiceAvatarStage = React.memo(function LiveVoiceAvatarStage({
  avatarUrl,
  initials,
  hostName,
  title,
  stream,
  micMuted,
}: LiveVoiceAvatarStageProps) {
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [bars, setBars] = useState<number[]>(() => Array(12).fill(6));

  useEffect(() => {
    if (!stream || micMuted || stream.getAudioTracks().length === 0) {
      setVoiceLevel(0);
      setBars(Array(12).fill(6));
      return;
    }

    let rafId = 0;
    let audioCtx: AudioContext | null = null;
    try {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.76;
      source.connect(analyser);
      const freqData = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(freqData);
        let sum = 0;
        const nextBars: number[] = [];
        for (let i = 0; i < 12; i++) {
          const binIdx = Math.min(freqData.length - 1, i + 1);
          const v = freqData[binIdx] / 255;
          sum += v;
          nextBars.push(Math.round(6 + v * 36));
        }
        const avg = Math.min(1, (sum / 12) * 1.45);
        setVoiceLevel(avg);
        setBars(nextBars);
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    } catch {
      // ignore if AudioContext restricted
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      audioCtx?.close().catch(() => {});
    };
  }, [stream, micMuted]);

  return (
    <div className="w-full h-full bg-gradient-to-b from-[#171923] via-[#121216] to-[#0B0B0E] flex flex-col items-center justify-center gap-5 px-6 text-center select-none">
      {/* Audio-Reactive Concentric Rings + Host Profile Picture */}
      <div className="relative flex items-center justify-center w-48 h-48">
        <span
          style={{
            transform: `scale(${1 + voiceLevel * 0.55})`,
            opacity: micMuted ? 0.08 : 0.14 + voiceLevel * 0.42,
          }}
          className="pointer-events-none absolute w-32 h-32 rounded-full bg-[#FE2C55] transition-transform duration-75"
        />
        <span
          style={{
            transform: `scale(${1 + voiceLevel * 0.34})`,
            opacity: micMuted ? 0.12 : 0.2 + voiceLevel * 0.5,
          }}
          className="pointer-events-none absolute w-32 h-32 rounded-full border-2 border-[#25F4EE] transition-transform duration-75"
        />
        <div className="relative z-10 p-1 rounded-full bg-[#121216] border-2 border-white/20">
          <UserAvatar initials={initials} avatarUrl={avatarUrl} size={112} />
        </div>
        {micMuted && (
          <span className="absolute bottom-3 end-5 z-20 w-9 h-9 rounded-full bg-[#EF4444] border-2 border-[#121216] text-white flex items-center justify-center">
            <MicOff className="w-4 h-4" />
          </span>
        )}
      </div>

      {/* Host Identity + Live Status */}
      <div className="space-y-1 max-w-xs">
        <div className="text-base font-bold text-white truncate">{hostName}</div>
        <div className="text-xs text-[#9E9EA8] line-clamp-1">{title}</div>
      </div>

      {/* Live Vocal Frequency Waveform Equalizer (12 Real-Time Spectrum Bars) */}
      <div className="h-11 flex items-center justify-center gap-1.5 px-4">
        {bars.map((h, i) => (
          <span
            key={i}
            style={{ height: `${micMuted ? 5 : h}px` }}
            className={`w-1.5 rounded-full transition-[height] duration-75 ${
              micMuted ? 'bg-white/20' : i % 2 === 0 ? 'bg-[#25F4EE]' : 'bg-[#FE2C55]'
            }`}
          />
        ))}
      </div>

      <div className="px-3.5 py-1 rounded-full bg-white/[0.06] text-[11.5px] font-semibold text-[#D4D4D8] inline-flex items-center gap-1.5">
        {micMuted ? (
          <>
            <MicOff className="w-3.5 h-3.5 text-[#FF595A]" />
            <span>الميكروفون مكتوم · الكاميرا مغلقة</span>
          </>
        ) : (
          <>
            <Mic className="w-3.5 h-3.5 text-[#25F4EE]" />
            <span>بث صوتي مباشر · الكاميرا مغلقة</span>
          </>
        )}
      </div>
    </div>
  );
});
