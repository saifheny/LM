import { TRANSLATE_SHEET_LANGUAGES } from '../shared/TranslateSheetModal';
import { SharePlatformIcons } from '../shared/Icons2026Pro';

export const PULSE_TRANSLATE_LANGS = TRANSLATE_SHEET_LANGUAGES.map(l => ({
  code: l.code,
  label: l.native,
}));

export const SHARE_PLATFORMS: Array<{ id: keyof typeof SharePlatformIcons; label: string; bg: string }> = [
  { id: 'copy', label: 'نسخ الرابط', bg: '#25252D' },
  { id: 'whatsapp', label: 'واتساب', bg: '#16A34A' },
  { id: 'telegram', label: 'تيليجرام', bg: '#0EA5E9' },
  { id: 'instagram', label: 'إنستجرام', bg: '#E1306C' },
  { id: 'x', label: 'X', bg: '#18181D' },
  { id: 'facebook', label: 'فيسبوك', bg: '#2563EB' },
  { id: 'sms', label: 'رسائل', bg: '#10B981' },
];

export function compactNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Generates a crisp JPEG thumbnail File from a user-selected video File right in the browser.
 */
export async function generateVideoThumbnail(
  videoFile: File
): Promise<{ file: File | null; orientation: 'portrait' | 'landscape' }> {
  return new Promise(resolve => {
    const objectUrl = URL.createObjectURL(videoFile);
    const vid = document.createElement('video');
    vid.preload = 'auto';
    vid.muted = true;
    vid.playsInline = true;
    vid.crossOrigin = 'anonymous';
    vid.src = objectUrl;

    let done = false;
    const finish = (file: File | null, orientation: 'portrait' | 'landscape' = 'portrait') => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(objectUrl);
      resolve({ file, orientation });
    };

    const timeout = window.setTimeout(() => finish(null, 'portrait'), 6000);

    const captureFrame = () => {
      try {
        const w = vid.videoWidth || 720;
        const h = vid.videoHeight || 1280;
        const detectedOrient: 'portrait' | 'landscape' = w > h * 1.08 ? 'landscape' : 'portrait';
        const scale = Math.min(1, 720 / Math.max(w, 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(160, Math.round(w * scale));
        canvas.height = Math.max(160, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return finish(null, detectedOrient);
        ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          blob => {
            window.clearTimeout(timeout);
            if (!blob) return finish(null, detectedOrient);
            finish(new File([blob], `pulse_thumb_${Date.now()}.jpg`, { type: 'image/jpeg' }), detectedOrient);
          },
          'image/jpeg',
          0.86
        );
      } catch {
        window.clearTimeout(timeout);
        finish(null, 'portrait');
      }
    };

    vid.onloadeddata = () => {
      const targetTime = Number.isFinite(vid.duration) && vid.duration > 0.6 ? Math.min(0.9, vid.duration * 0.22) : 0.05;
      try {
        vid.currentTime = targetTime;
      } catch {
        captureFrame();
      }
    };
    vid.onseeked = captureFrame;
    vid.onerror = () => {
      window.clearTimeout(timeout);
      finish(null, 'portrait');
    };
  });
}
