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
      className="fixed inset-0 h-[100dvh] w-full overflow-hidden flex flex-col items-center justify-center px-4 py-4 sm:py-8 select-none"
      style={{
        background:
          'linear-gradient(180deg, #88BCEF 0%, #B8D6F5 34%, #DCEAF9 68%, #EEF4FC 100%)',
      }}
    >
      {/* Soft diffused sky clouds background matching editorial 404 stage */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          style={{ filter: 'blur(42px)' }}
          className="absolute -top-12 start-[8%] w-56 sm:w-72 h-36 sm:h-44 rounded-full bg-white/55"
        />
        <div
          style={{ filter: 'blur(52px)' }}
          className="absolute top-[18%] end-[10%] w-64 sm:w-96 h-40 sm:h-52 rounded-full bg-white/60"
        />
        <div
          style={{ filter: 'blur(48px)' }}
          className="absolute top-[42%] start-1/2 -translate-x-1/2 w-[360px] sm:w-[540px] h-52 sm:h-64 rounded-full bg-white/70"
        />
      </div>

      {/* Subtle clean LM platform identity (containerless) */}
      <div className="pointer-events-none absolute top-4 sm:top-5 start-5 sm:start-6 flex items-center gap-2 text-[#1A253B]/85">
        <span className="text-base font-black tracking-tight">LM</span>
      </div>

      {/* Responsive Fit-All-Devices Stage (Zero Vertical Dragging / Overflow on Mobile or Laptop!) */}
      <div className="relative z-10 w-full max-w-[680px] flex flex-col items-center text-center">
        <div
          dir="ltr"
          className="relative w-full flex items-center justify-center h-[clamp(165px,30dvh,320px)]"
        >
          {/* Giant Translucent Pure White Typography */}
          {mode === '404' ? (
            <div
              aria-hidden="true"
              className="flex items-center justify-center gap-4 sm:gap-8 md:gap-12 font-black tracking-tighter text-white/95 leading-none drop-shadow-[0_12px_36px_rgba(88,136,192,0.18)]"
              style={{ fontSize: 'clamp(112px, 26vw, 270px)' }}
            >
              <span>4</span>
              <span className="opacity-95">0</span>
              <span>4</span>
            </div>
          ) : (
            <div
              aria-hidden="true"
              className="font-black tracking-tighter text-white/90 leading-none drop-shadow-[0_12px_36px_rgba(88,136,192,0.18)]"
              style={{ fontSize: 'clamp(96px, 22vw, 210px)' }}
            >
              OOPS
            </div>
          )}

          {/* Cute Fluffy Blue Character Perfectly Centered Over the Stage */}
          <img
            src="/lm-404-buddy.png"
            alt="LM 404"
            draggable={false}
            className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 h-[clamp(145px,27dvh,290px)] w-auto max-w-[74vw] object-contain z-20"
            style={{
              filter: 'drop-shadow(0 18px 26px rgba(38, 69, 108, 0.28))',
            }}
          />
        </div>

        <h1 className="mt-3 sm:mt-4 text-xl sm:text-3xl md:text-4xl font-extrabold tracking-tight text-[#1B253B] px-2">
          {headline}
        </h1>
        <p className="mt-1.5 text-xs sm:text-base font-medium text-[#4D607E] max-w-[400px] px-2">
          {subtitle}
        </p>

        <button
          type="button"
          onClick={onGoHome}
          className="mt-5 sm:mt-6 h-11 px-6 rounded-full bg-white hover:bg-white/95 text-[#1B253B] shadow-lg text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer transition-opacity"
        >
          {isEn ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
          <span>{isEn ? 'Go to Website' : 'الذهاب للموقع الرئيسي'}</span>
        </button>
      </div>
    </div>
  );
}
