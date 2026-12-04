import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { Lang, UserProfile } from '../../types';
import { UserAvatar } from '../shared/LmBrandMark';
import { RotateScreen2026Icon } from '../shared/Icons2026Pro';
import {
  applyWideMinimumCameraZoom,
  confirmAndToggleScreenOrientation,
  restoreScreenOrientation,
} from '../../lib/cameraOrientation';
import { useBackLayer } from '../../context/LayoutContext';
import { t } from '../../lib/i18n';
import { LIVE_CATEGORIES, type GoLiveBroadcastConfig } from './liveHelpers';

interface LiveGoLiveStudioProps {
  open: boolean;
  user: UserProfile;
  lang: Lang;
  startingLive: boolean;
  onClose: () => void;
  onStartBroadcast: (config: GoLiveBroadcastConfig) => Promise<boolean>;
}

/**
 * Full-Screen TikTok-Style Live Camera Studio with self-contained camera preview,
 * title, category, orientation, facing, filter, and settings state.
 */
export const LiveGoLiveStudio = React.memo(function LiveGoLiveStudio({
  open,
  user,
  lang,
  startingLive,
  onClose,
  onStartBroadcast,
}: LiveGoLiveStudioProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('دردشة');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [filter, setFilter] = useState<'none' | 'warm' | 'crisp'>('none');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [allowComments, setAllowComments] = useState(true);
  const [slowMode, setSlowMode] = useState(false);
  const [audience, setAudience] = useState<'everyone' | 'followers'>('everyone');

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewStreamRef = useRef<MediaStream | null>(null);

  useBackLayer(open, 'live_studio', () => {
    setSettingsOpen(false);
    onClose();
  });
  useBackLayer(settingsOpen, 'live_studio_settings', () => setSettingsOpen(false));

  useEffect(() => {
    if (!open) {
      previewStreamRef.current?.getTracks().forEach(tr => tr.stop());
      previewStreamRef.current = null;
      restoreScreenOrientation();
      setSettingsOpen(false);
      return;
    }
    let cancelled = false;
    (async () => {
      previewStreamRef.current?.getTracks().forEach(tr => tr.stop());
      previewStreamRef.current = null;
      if (!navigator.mediaDevices?.getUserMedia) return;
      try {
        const wantLandscape = orientation === 'landscape';
        const s = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: facing,
            width: { ideal: wantLandscape ? 1920 : 1080 },
            height: { ideal: wantLandscape ? 1080 : 1920 },
            aspectRatio: { ideal: wantLandscape ? 16 / 9 : 9 / 16 },
          },
          audio: false,
        });
        if (cancelled) {
          s.getTracks().forEach(tr => tr.stop());
          return;
        }
        previewStreamRef.current = s;
        void applyWideMinimumCameraZoom(s);
        if (previewVideoRef.current) previewVideoRef.current.srcObject = s;
      } catch {
        // camera unavailable
      }
    })();
    return () => {
      cancelled = true;
      previewStreamRef.current?.getTracks().forEach(tr => tr.stop());
      previewStreamRef.current = null;
    };
  }, [open, orientation, facing]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || startingLive) return;
    previewStreamRef.current?.getTracks().forEach(tr => tr.stop());
    previewStreamRef.current = null;
    const ok = await onStartBroadcast({
      title: title.trim(),
      category,
      orientation,
      facing,
      allowComments,
      slowMode,
      audience,
    });
    if (ok) setTitle('');
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[72] h-[100dvh] w-full bg-black text-white overflow-hidden select-none"
        >
          {/* 100% Full-Screen Live Camera Feed Background */}
          <div className="absolute inset-0 bg-gradient-to-b from-[#17121E] via-[#0B0B10] to-black flex items-center justify-center">
            <video
              ref={previewVideoRef}
              autoPlay
              playsInline
              muted
              style={{
                filter:
                  filter === 'warm'
                    ? 'contrast(1.06) saturate(1.18) brightness(1.04)'
                    : filter === 'crisp'
                      ? 'contrast(1.12) brightness(1.05)'
                      : 'none',
              }}
              className={`${
                orientation === 'landscape'
                  ? 'w-full max-w-4xl aspect-video max-h-[68dvh] rounded-2xl object-contain bg-black'
                  : 'w-full h-full object-contain bg-black'
              } ${facing === 'user' ? 'scale-x-[-1]' : ''}`}
            />
            <div className="pointer-events-none absolute inset-x-0 top-0 h-52 bg-gradient-to-b from-black/70 via-black/25 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/82 via-black/30 to-transparent" />
          </div>

          <form
            onSubmit={handleSubmit}
            className="relative z-10 h-full w-full max-w-[560px] mx-auto flex flex-col justify-between px-4"
            style={{
              paddingTop: 'max(14px, calc(env(safe-area-inset-top) + 10px))',
              paddingBottom: 'calc(max(22px, env(safe-area-inset-bottom) + 16px) + var(--lm-kb-offset, 0px))',
            }}
          >
            {/* TOP FLOATING ZONE */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    onClose();
                  }}
                  aria-label={t(lang, 'back')}
                  className="lm-blend-nav-btn w-10 h-10 flex items-center justify-center cursor-pointer"
                >
                  {lang === 'en' ? <ArrowLeft className="w-5 h-5" /> : <ArrowRight className="w-5 h-5" />}
                </button>

                <span className="px-3 py-1 rounded-full bg-black/40 backdrop-blur-md text-[11px] font-mono-num text-white/90 inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#EF4444] animate-pulse" />
                  <span>{orientation === 'landscape' ? '16:9 · عرضي' : '9:16 · طولي'}</span>
                </span>
              </div>

              <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#26262C]/55 backdrop-blur-md">
                <UserAvatar initials={user.avatarInitials} avatarUrl={user.avatarUrl} size={36} />
                <input
                  value={title}
                  maxLength={50}
                  onChange={e => setTitle(e.target.value.slice(0, 50))}
                  placeholder={lang === 'en' ? 'Add a broadcast title...' : 'اكتب عنوان البث هنا...'}
                  className="flex-1 min-w-0 bg-transparent text-sm font-medium text-white placeholder:text-white/75 outline-none"
                />
                <span className="text-[10.5px] font-mono-num text-white/60 shrink-0">{title.length}/50</span>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                {LIVE_CATEGORIES.map(cat => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`px-3.5 py-1.5 rounded-full text-xs shrink-0 backdrop-blur-md cursor-pointer transition-all ${
                      category === cat
                        ? 'bg-white text-black font-bold shadow-md'
                        : 'bg-[#26262C]/50 text-white/90 hover:bg-black/60'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* RIGHT FLOATING STUDIO CONTROLS */}
            <div className="absolute end-3.5 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center gap-4">
              <button
                type="button"
                onClick={() => setFacing(f => (f === 'user' ? 'environment' : 'user'))}
                className="flex flex-col items-center gap-1 cursor-pointer group"
              >
                <span className="w-10 h-10 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md text-white flex items-center justify-center transition-colors">
                  <RefreshCw className="w-[18px] h-[18px]" />
                </span>
                <span className="text-[10px] font-medium text-white drop-shadow">عكس</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  void (async () => {
                    const next = orientation === 'portrait' ? 'landscape' : 'portrait';
                    const ok = await confirmAndToggleScreenOrientation(next, lang);
                    if (ok) setOrientation(next);
                  })();
                }}
                className="flex flex-col items-center gap-1 cursor-pointer"
              >
                <span
                  className={`w-10 h-10 rounded-full backdrop-blur-md flex items-center justify-center transition-colors ${
                    orientation === 'landscape'
                      ? 'bg-amber-400/20 border border-amber-400/50 text-[#FBBF24]'
                      : 'bg-black/45 hover:bg-black/70 text-white'
                  }`}
                >
                  <RotateScreen2026Icon landscape={orientation === 'landscape'} className="w-[18px] h-[18px]" />
                </span>
                <span className="text-[10px] font-medium text-white drop-shadow">
                  {orientation === 'landscape' ? 'عرضي' : 'طولي'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilter(f => (f === 'none' ? 'warm' : f === 'warm' ? 'crisp' : 'none'))}
                className="flex flex-col items-center gap-1 cursor-pointer"
              >
                <span
                  className={`w-10 h-10 rounded-full backdrop-blur-md flex items-center justify-center transition-colors ${
                    filter !== 'none' ? 'bg-white text-black' : 'bg-black/45 hover:bg-black/70 text-white'
                  }`}
                >
                  <Sparkles className="w-[18px] h-[18px]" />
                </span>
                <span className="text-[10px] font-medium text-white drop-shadow">
                  {filter === 'warm' ? 'دافئ' : filter === 'crisp' ? 'واضح' : 'تحسين'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="flex flex-col items-center gap-1 cursor-pointer"
              >
                <span className="w-10 h-10 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md text-white flex items-center justify-center transition-colors">
                  <SlidersHorizontal className="w-[18px] h-[18px]" />
                </span>
                <span className="text-[10px] font-medium text-white drop-shadow">الإعدادات</span>
              </button>
            </div>

            {/* BOTTOM FLOATING START BROADCAST BUTTON */}
            <div className="flex flex-col items-center gap-2 pt-2">
              <button
                type="submit"
                disabled={startingLive || !title.trim()}
                className="lm-blend-btn lm-blend-rose w-full max-w-[280px] h-12 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Radio className="w-4 h-4" />
                <span>
                  {startingLive
                    ? lang === 'en'
                      ? 'Going Live...'
                      : 'جارٍ بدء البث...'
                    : lang === 'en'
                      ? 'Go LIVE'
                      : 'ابدأ البث المباشر'}
                </span>
              </button>
            </div>
          </form>

          {/* TikTok-Style Live Settings Bottom Sheet */}
          <AnimatePresence>
            {settingsOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setSettingsOpen(false)}
                className="fixed inset-0 z-30 bg-black/55 flex items-end justify-center"
              >
                <motion.div
                  initial={{ y: 40, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: 40, opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  onClick={e => e.stopPropagation()}
                  style={{ paddingBottom: 'max(22px, calc(env(safe-area-inset-bottom) + 14px))' }}
                  className="w-full max-w-[520px] rounded-t-[26px] bg-[#13131A]/96 backdrop-blur-2xl border-t border-white/[0.12] px-5 pt-3 space-y-4"
                >
                  <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
                    <span className="text-sm font-bold text-white">إعدادات البث</span>
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(false)}
                      aria-label="إغلاق"
                      className="lm-blend-nav-btn w-8 h-8 flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between py-1">
                      <div>
                        <div className="font-semibold text-white">السماح بالتعليقات</div>
                        <div className="text-[11px] text-[#8E8E93]">تمكين المشاهدين من الكتابة أثناء البث</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAllowComments(v => !v)}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                          allowComments ? 'bg-[#34D399]' : 'bg-white/15'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                            allowComments ? '-translate-x-5 rtl:-translate-x-5 ltr:translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="flex items-center justify-between py-1">
                      <div>
                        <div className="font-semibold text-white">تهدئة التعليقات (Slow Mode)</div>
                        <div className="text-[11px] text-[#8E8E93]">منع تكرار التعليقات السريعة أثناء البث</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSlowMode(v => !v)}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                          slowMode ? 'bg-[#34D399]' : 'bg-white/15'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                            slowMode ? '-translate-x-5 rtl:-translate-x-5 ltr:translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="flex items-center justify-between py-1">
                      <div>
                        <div className="font-semibold text-white">من يمكنه المشاهدة</div>
                        <div className="text-[11px] text-[#8E8E93]">اختر جمهور البث المباشر</div>
                      </div>
                      <div className="inline-flex rounded-full bg-white/[0.07] p-0.5">
                        <button
                          type="button"
                          onClick={() => setAudience('everyone')}
                          className={`px-3 py-1 rounded-full text-[11px] cursor-pointer ${
                            audience === 'everyone' ? 'bg-white text-black font-semibold' : 'text-[#A1A1AA]'
                          }`}
                        >
                          الجميع
                        </button>
                        <button
                          type="button"
                          onClick={() => setAudience('followers')}
                          className={`px-3 py-1 rounded-full text-[11px] cursor-pointer ${
                            audience === 'followers' ? 'bg-white text-black font-semibold' : 'text-[#A1A1AA]'
                          }`}
                        >
                          المتابعون
                        </button>
                      </div>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
