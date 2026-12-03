import React, { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import type { Lang } from '../../types';
import { api, apiGet, apiPost } from '../../lib/api';
import { useBackLayer } from '../../context/LayoutContext';
import { isVideoStickerUrl } from './StickerAttachment';
import {
  AudioWave2026Icon,
  FavoriteStar2026Icon,
  GalleryMedia2026Icon,
  StudioLayers2026Icon,
} from './Icons2026Pro';
import { CloseOrbButton } from './ModalChrome2026';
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
  mediaType?: 'image' | 'video';
  favorited?: boolean;
}

/**
 * TikTok-style Sticker Grid Panel:
 * - Zero system-created icon packs — contains ONLY user-created stickers, favorited stickers,
 *   the `+` full-page Creator button, and an optional Photo Reply shortcut for Comments.
 */
export function StickerTrayPanel({
  userId,
  lang,
  active,
  onPickPhoto,
  onSelectSticker,
  onOpenFullStudio,
  compact = false,
}: {
  userId: string;
  lang: Lang;
  active: boolean;
  onPickPhoto?: () => void;
  onSelectSticker: (sticker: { imageUrl: string; audioUrl?: string | null; title?: string }) => void;
  onOpenFullStudio: () => void;
  compact?: boolean;
}) {
  const [myStickers, setMyStickers] = useState<SavedStickerItem[]>([]);
  const [favoriteStickers, setFavoriteStickers] = useState<SavedStickerItem[]>([]);
  const [tab, setTab] = useState<'mine' | 'favorites'>('mine');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setLoading(true);
    apiGet<{
      ok: boolean;
      myStickers: SavedStickerItem[];
      favoriteStickers: SavedStickerItem[];
      soundPresets: StickerSoundPreset[];
    }>(`/api/stickers?userId=${encodeURIComponent(userId)}`)
      .then(res => {
        if (cancelled) return;
        setMyStickers(res.myStickers || []);
        setFavoriteStickers(res.favoriteStickers || []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [active, userId]);

  async function removeMySticker(e: React.MouseEvent, id: string) {
    e.stopPropagation();
    setMyStickers(prev => prev.filter(s => s.id !== id));
    try {
      await api(`/api/stickers/${encodeURIComponent(id)}?userId=${encodeURIComponent(userId)}`, { method: 'DELETE' });
    } catch {
      // ignore
    }
  }

  async function removeFavoriteSticker(e: React.MouseEvent, stickerUrl: string) {
    e.stopPropagation();
    setFavoriteStickers(prev => prev.filter(s => s.imageUrl !== stickerUrl));
    try {
      await apiPost('/api/stickers/favorite', {
        userId,
        stickerUrl,
        forceState: 'remove',
      });
    } catch {
      // ignore
    }
  }

  const list = tab === 'mine' ? myStickers : favoriteStickers;

  return (
    <div className={`space-y-3 ${compact ? '' : 'px-4 pb-4 pt-2'}`}>
      {/* Open Borderless 2026 Navigation Bar (Zero boxed pill containers!) */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-4">
          <button
            type="button"
            onClick={() => setTab('mine')}
            className={`pb-1.5 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border-b-2 transition-colors ${
              tab === 'mine'
                ? 'border-[#25F4EE] text-white'
                : 'border-transparent text-[#8E8E93] hover:text-white'
            }`}
          >
            <StudioLayers2026Icon className="w-4 h-4" />
            <span>{lang === 'en' ? `My Stickers (${myStickers.length})` : `ملصقاتي (${myStickers.length})`}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('favorites')}
            className={`pb-1.5 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border-b-2 transition-colors ${
              tab === 'favorites'
                ? 'border-[#FACC15] text-[#FACC15]'
                : 'border-transparent text-[#8E8E93] hover:text-white'
            }`}
          >
            <FavoriteStar2026Icon active={tab === 'favorites'} className="w-4 h-4" />
            <span>{lang === 'en' ? `Favorites (${favoriteStickers.length})` : `المفضلة (${favoriteStickers.length})`}</span>
          </button>
        </div>

        {onPickPhoto && (
          <button
            type="button"
            onClick={onPickPhoto}
            className="pb-1.5 text-xs font-bold text-[#E4E4E7] hover:text-[#25F4EE] inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
          >
            <GalleryMedia2026Icon active className="w-4 h-4" />
            <span>{lang === 'en' ? 'Photo' : 'صورة'}</span>
          </button>
        )}
      </div>

      {/* Containerless Open Sticker Grid (ZERO outer squares, ZERO dashed boxes!) */}
      <div className={`${compact ? 'max-h-[210px]' : 'max-h-[300px]'} overflow-y-auto no-scrollbar`}>
        {loading && list.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#8E8E93]">
            {lang === 'en' ? 'Loading...' : 'جارٍ التحميل...'}
          </div>
        ) : (
          <div className="grid grid-cols-4 sm:grid-cols-5 gap-3 py-1">
            {tab === 'mine' && (
              <button
                type="button"
                onClick={onOpenFullStudio}
                className="aspect-square flex flex-col items-center justify-center gap-1.5 text-xs font-bold text-white cursor-pointer bg-transparent"
              >
                <StudioLayers2026Icon className="w-10 h-10" />
                <span className="text-[11px] text-[#E4E4E7]">{lang === 'en' ? 'Create' : 'إنشاء'}</span>
              </button>
            )}

            {list.map(s => {
              const isVid = s.mediaType === 'video' || isVideoStickerUrl(s.imageUrl);
              return (
                <div
                  key={`${tab}_${s.id}_${s.imageUrl}`}
                  onClick={() => onSelectSticker({ imageUrl: s.imageUrl, audioUrl: s.audioUrl, title: s.title })}
                  className="group relative aspect-square flex items-center justify-center cursor-pointer bg-transparent select-none"
                >
                  {isVid ? (
                    <video
                      src={s.imageUrl}
                      autoPlay
                      loop
                      muted
                      playsInline
                      className="w-full h-full object-cover rounded-2xl pointer-events-none"
                    />
                  ) : (
                    <img src={s.imageUrl} alt={s.title} className="w-full h-full object-contain pointer-events-none" />
                  )}

                  {s.audioUrl && (
                    <span className="absolute bottom-0.5 end-0.5 w-4.5 h-4.5 rounded-full bg-black/75 text-[#25F4EE] flex items-center justify-center pointer-events-none">
                      <AudioWave2026Icon className="w-3 h-3" />
                    </span>
                  )}

                  {tab === 'mine' ? (
                    <button
                      type="button"
                      onClick={e => void removeMySticker(e, s.id)}
                      title={lang === 'en' ? 'Delete' : 'حذف'}
                      className="opacity-0 group-hover:opacity-100 absolute top-0 start-0 w-5 h-5 rounded-full bg-black/80 text-[#F87171] flex items-center justify-center cursor-pointer transition-opacity"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={e => void removeFavoriteSticker(e, s.imageUrl)}
                      title={lang === 'en' ? 'Remove favorite' : 'إزالة من المفضلة'}
                      className="opacity-0 group-hover:opacity-100 absolute top-0 start-0 w-5 h-5 rounded-full bg-black/80 text-[#FACC15] flex items-center justify-center cursor-pointer transition-opacity"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {!loading && tab === 'favorites' && favoriteStickers.length === 0 && (
          <div className="py-7 text-center text-xs text-[#8E8E93]">
            {lang === 'en' ? 'Star any sticker in comments or chat to save it here' : 'اضغط نجمة على أي ملصق لحفظه في المفضلة'}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Reusable Modal Sheet wrapper for Chat (uses the exact same TikTok StickerTrayPanel & launches Full-Page Studio).
 */
export function StickerPickerSheet({
  open,
  userId,
  lang,
  onClose,
  onSelectSticker,
}: {
  open: boolean;
  userId: string;
  lang: Lang;
  onClose: () => void;
  onSelectSticker: (sticker: { imageUrl: string; audioUrl?: string | null; title?: string }) => void;
}) {
  const [studioOpen, setStudioOpen] = useState(false);

  useBackLayer(open && !studioOpen, 'sticker_picker', onClose);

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
            className="w-full sm:max-w-[460px] rounded-t-[28px] sm:rounded-[28px] bg-[#16171F] border border-white/[0.1] shadow-2xl overflow-hidden flex flex-col"
          >
            <div className="px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-white flex items-center gap-2">
                <StudioLayers2026Icon className="w-5 h-5" />
                <span>{lang === 'en' ? 'Stickers' : 'الملصقات'}</span>
              </span>
              <CloseOrbButton size="sm" onClick={onClose} title={lang === 'en' ? 'Close' : 'إغلاق'} />
            </div>

            <StickerTrayPanel
              userId={userId}
              lang={lang}
              active={open && !studioOpen}
              onSelectSticker={s => {
                onSelectSticker(s);
                onClose();
              }}
              onOpenFullStudio={() => setStudioOpen(true)}
            />
          </div>
        </div>
      )}

      <StickerStudioModal
        open={studioOpen}
        userId={userId}
        lang={lang}
        onClose={() => setStudioOpen(false)}
        onCreated={stk => {
          setStudioOpen(false);
          onSelectSticker({ imageUrl: stk.imageUrl, audioUrl: stk.audioUrl, title: stk.title });
          onClose();
        }}
      />
    </>
  );
}
