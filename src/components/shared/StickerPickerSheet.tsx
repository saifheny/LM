import React, { useEffect, useState } from 'react';
import { Plus, Sparkles, Trash2, Volume2, X } from 'lucide-react';
import type { Lang } from '../../types';
import { api, apiGet } from '../../lib/api';
import { useBackLayer } from '../../context/LayoutContext';
import { StickerStudioModal, type StickerSoundPreset } from './StickerStudioModal';

export interface SavedStickerItem {
  id: string;
  userId: string;
  title: string;
  titleEn?: string;
  imageUrl: string;
  audioUrl: string | null;
  audioDurationSec: number;
  shape: string;
  isStarter?: boolean;
}

interface StickerPickerSheetProps {
  open: boolean;
  userId: string;
  lang: Lang;
  onClose: () => void;
  onSelectSticker: (sticker: { imageUrl: string; audioUrl?: string | null; title?: string }) => void;
}

/**
 * Reusable WhatsApp/TikTok-style Sticker Picker with instant Starter Pack (silent & sound-enabled),
 * personal saved stickers drawer, and one-tap launch into the full LM Sticker Studio.
 */
export function StickerPickerSheet({
  open,
  userId,
  lang,
  onClose,
  onSelectSticker,
}: StickerPickerSheetProps) {
  const [myStickers, setMyStickers] = useState<SavedStickerItem[]>([]);
  const [starterStickers, setStarterStickers] = useState<SavedStickerItem[]>([]);
  const [soundPresets, setSoundPresets] = useState<StickerSoundPreset[]>([]);
  const [loading, setLoading] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);

  useBackLayer(open && !studioOpen, 'sticker_picker', onClose);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    apiGet<{
      ok: boolean;
      myStickers: SavedStickerItem[];
      starterStickers: SavedStickerItem[];
      soundPresets: StickerSoundPreset[];
    }>(`/api/stickers?userId=${encodeURIComponent(userId)}`)
      .then(res => {
        if (cancelled) return;
        setMyStickers(res.myStickers || []);
        setStarterStickers(res.starterStickers || []);
        setSoundPresets(res.soundPresets || []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, userId]);

  async function handleDeleteMySticker(e: React.MouseEvent, id: string) {
    e.stopPropagation();
    setMyStickers(prev => prev.filter(s => s.id !== id));
    try {
      await api(`/api/stickers/${encodeURIComponent(id)}?userId=${encodeURIComponent(userId)}`, {
        method: 'DELETE',
      });
    } catch {
      // ignore non-fatal delete error
    }
  }

  function previewSound(e: React.MouseEvent, url: string) {
    e.stopPropagation();
    const audio = new Audio(url);
    void audio.play().catch(() => {});
  }

  if (!open && !studioOpen) return null;

  return (
    <>
      {open && !studioOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-[72] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full sm:max-w-[460px] rounded-t-[28px] sm:rounded-[28px] bg-[#16171F] border border-white/[0.1] shadow-2xl overflow-hidden max-h-[82vh] flex flex-col"
          >
            {/* Header */}
            <div className="px-4 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-4 h-4 text-[#25F4EE] shrink-0" />
                <span className="text-sm font-bold text-white truncate">
                  {lang === 'en' ? 'Stickers & Sound Stickers' : 'الملصقات والملصقات الصوتية'}
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-[#D4D4D8] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Studio Hero Trigger */}
            <div className="p-3.5 border-b border-white/[0.06]">
              <button
                type="button"
                onClick={() => setStudioOpen(true)}
                className="lm-blend-btn lm-blend-rose w-full h-11 px-4 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {lang === 'en'
                    ? 'Open Sticker Studio (Custom Art + Optional Sound)'
                    : 'صنع ملصق جديد في الاستوديو (صورة + قص + صوت اختياري)'}
                </span>
              </button>
            </div>

            {/* Grid Body */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
              {loading && starterStickers.length === 0 && (
                <div className="py-10 text-center text-xs text-[#8E8E93]">
                  {lang === 'en' ? 'Loading stickers...' : 'جارٍ تحميل الملصقات...'}
                </div>
              )}

              {myStickers.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11.5px] font-bold text-[#A1A1AA] px-1">
                    {lang === 'en' ? `My Studio Stickers (${myStickers.length})` : `ملصقاتي المصنوعة (${myStickers.length})`}
                  </div>
                  <div className="grid grid-cols-4 gap-2.5">
                    {myStickers.map(s => (
                      <div
                        key={s.id}
                        onClick={() => {
                          onSelectSticker({ imageUrl: s.imageUrl, audioUrl: s.audioUrl, title: s.title });
                          onClose();
                        }}
                        className="group relative aspect-square rounded-2xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.06] p-1.5 flex items-center justify-center cursor-pointer transition-all"
                      >
                        <img src={s.imageUrl} alt={s.title} className="w-full h-full object-contain" />
                        {s.audioUrl && (
                          <button
                            type="button"
                            onClick={e => previewSound(e, s.audioUrl!)}
                            title={lang === 'en' ? 'Preview sound' : 'استماع للصوت'}
                            className="absolute bottom-1 end-1 w-5 h-5 rounded-full bg-[#25F4EE] text-black flex items-center justify-center shadow"
                          >
                            <Volume2 className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={e => handleDeleteMySticker(e, s.id)}
                          title={lang === 'en' ? 'Delete' : 'حذف'}
                          className="opacity-0 group-hover:opacity-100 absolute top-1 start-1 w-5 h-5 rounded-full bg-black/80 text-[#F87171] flex items-center justify-center transition-opacity"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="text-[11.5px] font-bold text-[#A1A1AA] px-1">
                  {lang === 'en' ? 'Ready LM Pack' : 'حزمة LM الجاهزة (صوتية وصامتة)'}
                </div>
                <div className="grid grid-cols-4 gap-2.5">
                  {starterStickers.map(s => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        onSelectSticker({
                          imageUrl: s.imageUrl,
                          audioUrl: s.audioUrl,
                          title: lang === 'en' ? s.titleEn || s.title : s.title,
                        });
                        onClose();
                      }}
                      className="relative aspect-square rounded-2xl bg-white/[0.03] hover:bg-white/[0.09] border border-white/[0.06] p-1.5 flex items-center justify-center cursor-pointer transition-all active:scale-95"
                    >
                      <img src={s.imageUrl} alt={s.title} className="w-full h-full object-contain" />
                      {s.audioUrl && (
                        <span
                          onClick={e => previewSound(e, s.audioUrl!)}
                          title={lang === 'en' ? 'Sound sticker' : 'ملصق صوتي'}
                          className="absolute bottom-1 end-1 w-5 h-5 rounded-full bg-[#25F4EE] text-black flex items-center justify-center shadow"
                        >
                          <Volume2 className="w-3 h-3" />
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <StickerStudioModal
        open={studioOpen}
        userId={userId}
        lang={lang}
        soundPresets={soundPresets}
        onClose={() => setStudioOpen(false)}
        onCreated={saved => {
          setMyStickers(prev => [saved, ...prev]);
          setStudioOpen(false);
          onSelectSticker({
            imageUrl: saved.imageUrl,
            audioUrl: saved.audioUrl,
            title: saved.title,
          });
          onClose();
        }}
      />
    </>
  );
}
