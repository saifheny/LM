import React from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { Lang } from '../../types';

interface LmErrorState404Props {
  mode?: '404' | 'error';
  lang?: Lang;
  onGoHome: () => void;
}

export function LmErrorState404({ mode = '404', lang = 'ar', onGoHome }: LmErrorState404Props) {
  const isEn = lang === 'en';
  const headline =
    mode === 'error'
      ? isEn
        ? 'Oops, something went wrong'
        : 'عذرًا، حدث خلل مؤقت'
      : isEn
        ? "Oops, I think we're lost"
        : 'عذرًا، يبدو أننا تائهون';

  const subtitle = isEn
    ? "Let's get you back somewhere familiar..."
    : 'دعنا نعيدك إلى الصفحة الرئيسية...';

  return (
    <div
      dir={isEn ? 'ltr' : 'rtl'}
      className="relative min-h-[100dvh] h-full w-full overflow-hidden flex flex-col items-center justify-center px-4 py-10 select-none"
      style={{
        background:
          'linear-gradient(180deg, #88BCEF 0%, #B8D6F5 34%, #DCEAF9 68%, #EEF4FC 100%)',
      }}
    >
      {/* Soft diffused sky clouds background matching editorial 404 stage */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          style={{ filter: 'blur(42px)' }}
          className="absolute -top-12 start-[8%] w-72 h-44 rounded-full bg-white/55"
        />
        <div
          style={{ filter: 'blur(52px)' }}
          className="absolute top-[18%] end-[10%] w-96 h-52 rounded-full bg-white/60"
        />
        <div
          style={{ filter: 'blur(48px)' }}
          className="absolute top-[42%] start-1/2 -translate-x-1/2 w-[540px] h-64 rounded-full bg-white/70"
        />
      </div>

      {/* Subtle clean LM platform identity (no third-party marks) */}
      <div className="pointer-events-none absolute top-5 start-6 flex items-center gap-2 text-[#1A253B]/80">
        <span className="w-7 h-7 rounded-lg bg-[#1A253B] text-white text-xs font-black tracking-tight flex items-center justify-center shadow-sm">
          LM
        </span>
        <span className="text-sm font-bold tracking-tight">LM</span>
      </div>

      {/* Center Stage: Huge 4 [Fluffy Buddy standing over 0] 4 */}
      <div className="relative z-10 w-full max-w-[780px] flex flex-col items-center text-center">
        <div
          dir="ltr"
          className="relative w-full flex items-center justify-center h-[240px] sm:h-[320px] md:h-[360px]"
        >
          {/* Giant Translucent Pure White 404 Backdrop Typography */}
          <div
            aria-hidden="true"
            className="flex items-center justify-center gap-4 sm:gap-8 md:gap-12 font-black tracking-tighter text-white/95 leading-none drop-shadow-[0_12px_36px_rgba(88,136,192,0.18)]"
            style={{ fontSize: 'clamp(145px, 32vw, 310px)' }}
          >
            <span>4</span>
            <span className="opacity-95">0</span>
            <span>4</span>
          </div>

          {/* Fluffy Confused Sky-Blue Character standing right in front of the '0' */}
          <img
            src="/lm-404-buddy.png"
            alt="LM 404"
            draggable={false}
            className="relative z-20 -ms-[198px] sm:-ms-[270px] md:-ms-[330px] pointer-events-none"
            style={{
              position: 'absolute',
              left: '50%',
              bottom: '6px',
              transform: 'translateX(-50%)',
              marginInlineStart: 0,
              height: 'clamp(185px, 42vw, 335px)',
              width: 'auto',
              objectFit: 'contain',
              filter: 'drop-shadow(0 18px 26px rgba(38, 69, 108, 0.28))',
            }}
          />
        </div>

        <h1 className="mt-2 sm:mt-4 text-2xl sm:text-4xl font-extrabold tracking-tight text-[#1B253B]">
          {headline}
        </h1>
        <p className="mt-2 text-xs sm:text-base font-medium text-[#5A6C89] max-w-[420px]">
          {subtitle}
        </p>

        <button
          type="button"
          onClick={onGoHome}
          className="lm-blend-btn lm-blend-white mt-6 sm:mt-7 h-11 px-6 text-xs sm:text-sm font-bold text-[#1B253B] inline-flex items-center gap-2 cursor-pointer shadow-[0_12px_28px_rgba(32,60,104,0.16)]"
        >
          {isEn ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
          <span>{isEn ? 'Back to home' : 'العودة إلى الرئيسية'}</span>
        </button>
      </div>
    </div>
  );
}
