import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AtSign,
  Camera,
  Check,
  Layers,
  MapPin,
  RotateCcw,
  Scissors,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Wand2,
  ZoomIn,
} from 'lucide-react';
import type { Lang, UserProfile } from '../../types';
import { api, apiUploadFile } from '../../lib/api';
import { countNameWords, clampNameToMaxWords } from '../../lib/nameFormat';
import { UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { DefaultProfileCoverArt, PhotoLens2026Icon } from '../shared/Icons2026Pro';
import { BackOrbButton, PublishActionButton } from '../shared/ModalChrome2026';

export type ProfileEditorInitialSection = 'identity' | 'avatar' | 'cover';

interface ProfileEditorFullPageProps {
  open: boolean;
  user: UserProfile;
  lang: Lang;
  initialSection?: ProfileEditorInitialSection;
  onClose: () => void;
  onSaved: (updated: UserProfile) => void;
}

type AvatarFilterId = 'none' | 'cinematic' | 'warm' | 'cool' | 'bright' | 'mono';
type RingPresetId = 'none' | 'rose' | 'cyan' | 'gold' | 'violet';

const AVATAR_FILTERS: Array<{ id: AvatarFilterId; ar: string; en: string; css: string }> = [
  { id: 'none', ar: 'أصلي', en: 'Original', css: 'none' },
  { id: 'cinematic', ar: 'سينمائي', en: 'Cinema', css: 'contrast(1.12) saturate(1.18)' },
  { id: 'warm', ar: 'دافئ', en: 'Warm', css: 'sepia(0.22) saturate(1.25) brightness(1.04)' },
  { id: 'cool', ar: 'نيون بارد', en: 'Cool Neon', css: 'hue-rotate(12deg) contrast(1.08) saturate(1.15)' },
  { id: 'bright', ar: 'بورتريه ساطع', en: 'Portrait+', css: 'brightness(1.1) contrast(1.06)' },
  { id: 'mono', ar: 'أبيض وأسود', en: 'Mono', css: 'grayscale(1) contrast(1.15)' },
];

const RING_PRESETS: Array<{ id: RingPresetId; ar: string; stroke: string; grad: [string, string] | null }> = [
  { id: 'none', ar: 'بدون إطار', stroke: 'transparent', grad: null },
  { id: 'rose', ar: 'تيك توك', stroke: '#FE2C55', grad: ['#FE2C55', '#25F4EE'] },
  { id: 'cyan', ar: 'سماوي', stroke: '#25F4EE', grad: ['#25F4EE', '#38BDF8'] },
  { id: 'gold', ar: 'ذهبي', stroke: '#FACC15', grad: ['#F59E0B', '#FDE68A'] },
  { id: 'violet', ar: 'بنفسجي', stroke: '#A78BFA', grad: ['#7C5CFF', '#E879F9'] },
];

const ART_STYLES = [
  { id: 'monogram', label: 'أحرف' },
  { id: 'orbit', label: 'مدار' },
  { id: 'prism', label: 'ماسة' },
  { id: 'dunes', label: 'كثبان' },
  { id: 'portrait_classic', label: 'بورتريه' },
  { id: 'portrait_glasses', label: 'نظارة' },
  { id: 'portrait_wave', label: 'موجي' },
];

const ART_PALETTES: Array<{ id: string; bg1: string; bg2: string; accent: string }> = [
  { id: 'crimson', bg1: '3F0D1D', bg2: '881337', accent: 'FE2C55' },
  { id: 'ocean', bg1: '0F172A', bg2: '0F766E', accent: '25F4EE' },
  { id: 'nebula', bg1: '1E1B4B', bg2: '581C87', accent: 'C084FC' },
  { id: 'amber', bg1: '27180B', bg2: '78350F', accent: 'FBBF24' },
  { id: 'graphite', bg1: '18181B', bg2: '27272A', accent: 'E4E4E7' },
];

function buildHandleSuggestions(displayName: string, currentHandle: string): string[] {
  const words = clampNameToMaxWords(displayName, 3).split(/\s+/).filter(Boolean);
  const asciiParts = words
    .map(w => w.toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);
  const base = asciiParts.length > 0 ? asciiParts.join('_') : 'lm_member';
  const suf = String(Math.floor(10 + Math.random() * 89));
  const rawList = [
    base.slice(0, 20),
    `${base.slice(0, 16)}_lm`,
    `${base.slice(0, 16)}_${suf}`,
    currentHandle.replace(/[^a-z0-9_]/gi, '').toLowerCase(),
  ].filter(h => h.length >= 3);
  return Array.from(new Set(rawList)).slice(0, 4);
}

export function ProfileEditorFullPage({
  open,
  user,
  lang,
  initialSection = 'identity',
  onClose,
  onSaved,
}: ProfileEditorFullPageProps) {
  const [section, setSection] = useState<ProfileEditorInitialSection>(initialSection);
  const [displayName, setDisplayName] = useState(clampNameToMaxWords(user.displayName, 3));
  const [username, setUsername] = useState(user.username || '');
  const [bio, setBio] = useState(user.bio || '');
  const [location, setLocation] = useState(user.location || '');
  const [website, setWebsite] = useState(user.website || '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user.avatarUrl || null);
  const [coverUrl, setCoverUrl] = useState<string | null>(user.coverUrl || null);

  // Advanced Avatar Studio state
  const [sourcePhotoUrl, setSourcePhotoUrl] = useState<string | null>(
    user.avatarUrl && !user.avatarUrl.startsWith('lm:') ? user.avatarUrl : null
  );
  const [cropZoom, setCropZoom] = useState(1.1);
  const [cropPanX, setCropPanX] = useState(0);
  const [cropPanY, setCropPanY] = useState(0);
  const [filterId, setFilterId] = useState<AvatarFilterId>('none');
  const [ringId, setRingId] = useState<RingPresetId>('none');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [artStyle, setArtStyle] = useState('orbit');
  const [artPaletteIdx, setArtPaletteIdx] = useState(0);
  const [applyingAvatar, setApplyingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const fileAvatarRef = useRef<HTMLInputElement | null>(null);
  const fileCoverRef = useRef<HTMLInputElement | null>(null);
  const camVideoRef = useRef<HTMLVideoElement | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const cropImgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    setSection(initialSection);
    setDisplayName(clampNameToMaxWords(user.displayName, 3));
    setUsername(user.username || '');
    setBio(user.bio || '');
    setLocation(user.location || '');
    setWebsite(user.website || '');
    setAvatarUrl(user.avatarUrl || null);
    setCoverUrl(user.coverUrl || null);
    setSourcePhotoUrl(user.avatarUrl && !user.avatarUrl.startsWith('lm:') ? user.avatarUrl : null);
    setCropZoom(1.1);
    setCropPanX(0);
    setCropPanY(0);
    setFilterId('none');
    setRingId('none');
    setErrMsg('');
    setInfoMsg('');
  }, [open, user, initialSection]);

  const stopCamera = useCallback(() => {
    camStreamRef.current?.getTracks().forEach(t => t.stop());
    camStreamRef.current = null;
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    if (!open) stopCamera();
  }, [open, stopCamera]);

  useEffect(() => {
    return () => {
      camStreamRef.current?.getTracks().forEach(t => t.stop());
    };
  }, []);

  const wordList = useMemo(
    () => displayName.trim().split(/\s+/).filter(Boolean),
    [displayName]
  );
  const wordCount = wordList.length;
  const tooManyWords = wordCount > 3;

  const cleanUsername = useMemo(
    () => username.trim().replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24),
    [username]
  );
  const handleSuggestions = useMemo(
    () => buildHandleSuggestions(displayName || user.displayName, user.username),
    [displayName, user.displayName, user.username]
  );

  async function handleStartCamera() {
    setErrMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 720, height: 720 } });
      camStreamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (camVideoRef.current) {
          camVideoRef.current.srcObject = stream;
          void camVideoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setErrMsg('تعذر الوصول إلى الكاميرا، يمكنك اختيار صورة من جهازك.');
    }
  }

  function handleSnapCamera() {
    const vid = camVideoRef.current;
    if (!vid || !vid.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = vid.videoWidth;
    c.height = vid.videoHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0);
    const dataUrl = c.toDataURL('image/png');
    setSourcePhotoUrl(dataUrl);
    setCropZoom(1.1);
    setCropPanX(0);
    setCropPanY(0);
    stopCamera();
  }

  function handlePickAvatarFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!/^image\/(jpeg|png|webp|gif)$/i.test(f.type)) {
      setErrMsg('الصيغ المدعومة للصورة: JPG / PNG / WebP / GIF');
      return;
    }
    setErrMsg('');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSourcePhotoUrl(reader.result);
        setCropZoom(1.1);
        setCropPanX(0);
        setCropPanY(0);
        setFilterId('none');
      }
    };
    reader.readAsDataURL(f);
  }

  async function applyEditedPhotoAvatar() {
    if (!sourcePhotoUrl) return;
    setApplyingAvatar(true);
    setErrMsg('');
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('تعذر تحميل الصورة للتحرير'));
        image.src = sourcePhotoUrl;
      });

      const SIZE = 512;
      const canvas = document.createElement('canvas');
      canvas.width = SIZE;
      canvas.height = SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      const ringPreset = RING_PRESETS.find(r => r.id === ringId);
      const pad = ringPreset?.grad ? 16 : 0;

      ctx.save();
      ctx.beginPath();
      ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2 - pad, 0, Math.PI * 2);
      ctx.clip();

      const activeFilter = AVATAR_FILTERS.find(f => f.id === filterId)?.css || 'none';
      if (activeFilter !== 'none') ctx.filter = activeFilter;

      const baseScale = Math.max(SIZE / img.width, SIZE / img.height);
      const drawW = img.width * baseScale * cropZoom;
      const drawH = img.height * baseScale * cropZoom;
      const dx = (SIZE - drawW) / 2 + (cropPanX / 100) * (SIZE * 0.45);
      const dy = (SIZE - drawH) / 2 + (cropPanY / 100) * (SIZE * 0.45);
      ctx.drawImage(img, dx, dy, drawW, drawH);
      ctx.restore();

      if (ringPreset?.grad) {
        const g = ctx.createLinearGradient(0, 0, SIZE, SIZE);
        g.addColorStop(0, ringPreset.grad[0]);
        g.addColorStop(1, ringPreset.grad[1]);
        ctx.strokeStyle = g;
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 8, 0, Math.PI * 2);
        ctx.stroke();
      }

      const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/webp', 0.92));
      if (!blob) throw new Error('تعذر تصدير الصورة');
      const file = new File([blob], `avatar_${Date.now()}.webp`, { type: 'image/webp' });
      const uploaded = await apiUploadFile(file, 'avatar');
      setAvatarUrl(uploaded.url);
      setInfoMsg('تم تجهيز الصورة وتحديث المعاينة — اضغط حفظ التغييرات بالأسفل أو الأعلى.');
      setTimeout(() => setInfoMsg(''), 3200);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'تعذر معالجة الصورة.');
    } finally {
      setApplyingAvatar(false);
    }
  }

  async function handleCoverUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setUploadingCover(true);
    setErrMsg('');
    try {
      const up = await apiUploadFile(f, 'cover');
      setCoverUrl(up.url);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'تعذر رفع الغلاف.');
    } finally {
      setUploadingCover(false);
    }
  }

  async function handleSaveAll(e?: React.FormEvent) {
    e?.preventDefault();
    if (saving) return;
    setErrMsg('');

    const cleanDisplay = displayName.trim().replace(/\s+/g, ' ');
    const wc = countNameWords(cleanDisplay);
    if (wc === 0) {
      setErrMsg('الاسم مطلوب.');
      setSection('identity');
      return;
    }
    if (wc > 3) {
      setErrMsg('الحد الأقصى للاسم الظاهر هو 3 أسماء فقط.');
      setSection('identity');
      return;
    }
    if (cleanUsername.length < 3) {
      setErrMsg('اسم المستخدم (@username) 3 أحرف إنجليزية على الأقل.');
      setSection('identity');
      return;
    }

    setSaving(true);
    try {
      const res = await api<{ ok: boolean; user: UserProfile; error?: string }>(`/api/users/${user.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: cleanDisplay,
          username: cleanUsername,
          bio: bio.trim(),
          location: location.trim(),
          website: website.trim(),
          avatarUrl,
          coverUrl,
        }),
      });
      onSaved(res.user);
      onClose();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'تعذر حفظ التعديلات.');
    } finally {
      setSaving(false);
    }
  }

  if (!open || typeof document === 'undefined') return null;

  const activeFilterCss = AVATAR_FILTERS.find(f => f.id === filterId)?.css || 'none';
  const activeRing = RING_PRESETS.find(r => r.id === ringId);

  return createPortal(
    <div
      dir={lang === 'en' ? 'ltr' : 'rtl'}
      className="fixed inset-0 z-[240] h-[100dvh] bg-[#0B0B10] text-white flex flex-col overflow-hidden"
    >
      <input
        ref={fileAvatarRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={handlePickAvatarFile}
        className="hidden"
      />
      <input
        ref={fileCoverRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={handleCoverUpload}
        className="hidden"
      />

      {/* Full-Page Top Bar */}
      <header
        style={{ paddingTop: 'max(14px, env(safe-area-inset-top))' }}
        className="px-4 pb-3 border-b border-white/[0.08] bg-[#101118]/92 backdrop-blur-xl flex items-center justify-between gap-3 shrink-0"
      >
        <div className="flex items-center gap-3 min-w-0">
          <BackOrbButton onClick={onClose} lang={lang} />
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold text-white truncate">
              {lang === 'en' ? 'Edit Profile Studio' : 'استوديو تعديل الحساب'}
            </h1>
            <p className="text-[11px] text-[#8E8E93] truncate">
              {lang === 'en' ? 'Name (max 3 words), @handle & photo studio' : 'الاسم الثلاثي، الاسم الثاني والصورة'}
            </p>
          </div>
        </div>

        <PublishActionButton
          type="button"
          onClick={() => void handleSaveAll()}
          loading={saving}
          disabled={wordCount === 0 || tooManyWords || cleanUsername.length < 3}
          label={lang === 'en' ? 'Save' : 'حفظ التغييرات'}
          loadingLabel={lang === 'en' ? 'Saving...' : 'جارٍ الحفظ...'}
          icon={<Check className="w-3.5 h-3.5" />}
        />
      </header>

      {/* Main Scrollable Full-Page Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pb-28">
        <div className="max-w-[660px] mx-auto py-4 space-y-5">
          {/* Live Identity Header Preview */}
          <div className="relative rounded-[24px] overflow-hidden border border-white/[0.08] bg-[#14151D]">
            <div className="relative h-28 w-full bg-[#191B24] overflow-hidden">
              {coverUrl ? (
                coverUrl.startsWith('grad:') ? (
                  <div className="w-full h-full" style={{ background: coverUrl.slice(5) }} />
                ) : (
                  <img src={coverUrl} alt="" className="w-full h-full object-cover" />
                )
              ) : (
                <DefaultProfileCoverArt compact />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#14151D] via-transparent to-black/25" />
            </div>

            <div className="px-4 pb-4 -mt-10 relative z-10 flex items-end gap-3.5">
              <button
                type="button"
                onClick={() => setSection('avatar')}
                className="relative group cursor-pointer shrink-0"
              >
                <UserAvatar
                  initials={wordList.slice(0, 2).map(w => w[0]).join('') || user.avatarInitials}
                  avatarUrl={avatarUrl}
                  size={74}
                />
                <span className="absolute -bottom-1 -end-1 w-7 h-7 rounded-full lm-blend-btn lm-blend-rose flex items-center justify-center shadow-lg">
                  <Camera className="w-3.5 h-3.5" />
                </span>
              </button>
              <div className="flex-1 min-w-0 pb-0.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-base font-extrabold text-white truncate">
                    {clampNameToMaxWords(displayName || user.displayName, 3)}
                  </span>
                  {user.verified && <VerifiedIcon />}
                </div>
                <div dir="ltr" className="text-xs font-mono-num text-[#25F4EE] truncate w-fit">
                  @{cleanUsername || user.username}
                </div>
                {bio.trim() && <div className="text-[11.5px] text-[#A6A7B2] truncate mt-0.5">{bio}</div>}
              </div>
            </div>
          </div>

          {/* Section Switcher Tabs */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[#15161F] border border-white/[0.08]">
            {[
              { id: 'identity' as const, label: lang === 'en' ? 'Names & Info' : 'الاسم والهوية', icon: Type },
              { id: 'avatar' as const, label: lang === 'en' ? 'Photo Studio' : 'استوديو الصورة', icon: Camera },
              { id: 'cover' as const, label: lang === 'en' ? 'Cover' : 'الغلاف', icon: Layers },
            ].map(tab => {
              const Icon = tab.icon;
              const active = section === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSection(tab.id)}
                  className={`h-10 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    active ? 'lm-blend-btn lm-blend-rose text-white' : 'text-[#9E9EA8] hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {errMsg && (
            <div className="px-4 py-2.5 rounded-2xl bg-[#FE2C55]/14 border border-[#FE2C55]/45 text-xs font-semibold text-[#FDA4AF]">
              {errMsg}
            </div>
          )}
          {infoMsg && (
            <div className="px-4 py-2.5 rounded-2xl bg-[#10B981]/14 border border-[#34D399]/45 text-xs font-semibold text-[#6EE7B7]">
              {infoMsg}
            </div>
          )}

          {/* SECTION 1: NAMES (3-WORD LIMIT + SECOND NAME @HANDLE + BIO) */}
          {section === 'identity' && (
            <div className="space-y-5">
              {/* Display Name with Strict 3-Word Visualizer */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-white">الاسم الظاهر (بحد أقصى 3 أسماء)</label>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-mono-num font-bold ${
                      tooManyWords
                        ? 'bg-[#FE2C55]/20 text-[#FDA4AF] border border-[#FE2C55]/45'
                        : wordCount === 3
                          ? 'bg-[#25F4EE]/15 text-[#25F4EE]'
                          : 'bg-white/[0.08] text-[#A6A7B2]'
                    }`}
                  >
                    {wordCount} / 3 أسماء
                  </span>
                </div>

                <input
                  value={displayName}
                  maxLength={48}
                  onChange={e => {
                    const nextVal = e.target.value;
                    const words = nextVal.trim().split(/\s+/).filter(Boolean);
                    // Block typing a 4th word while still letting user backspace/edit cleanly
                    if (words.length > 3) {
                      setDisplayName(words.slice(0, 3).join(' '));
                      setErrMsg('الحد الأقصى للاسم هو 3 أسماء فقط.');
                      return;
                    }
                    setErrMsg('');
                    setDisplayName(nextVal);
                  }}
                  placeholder="مثال: عمرو محمد عابدين"
                  className={`w-full h-12 rounded-2xl bg-[#14151D] border px-4 text-sm font-semibold text-white outline-none transition-colors ${
                    tooManyWords ? 'border-[#FE2C55]' : 'border-white/[0.12] focus:border-[#25F4EE]/70'
                  }`}
                />

                {/* Visual Word Slots (1 / 2 / 3) */}
                <div className="flex items-center gap-2 flex-wrap">
                  {[0, 1, 2].map(slotIdx => {
                    const w = wordList[slotIdx];
                    return (
                      <span
                        key={slotIdx}
                        className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                          w
                            ? 'bg-white/[0.09] border-white/[0.16] text-white'
                            : 'bg-transparent border-dashed border-white/[0.1] text-[#63636C]'
                        }`}
                      >
                        {w ? `${slotIdx + 1}. ${w}` : `الاسم ${slotIdx + 1}`}
                      </span>
                    );
                  })}
                  {wordCount > 3 && (
                    <button
                      type="button"
                      onClick={() => setDisplayName(clampNameToMaxWords(displayName, 3))}
                      className="px-3 py-1 rounded-full bg-[#FE2C55]/20 text-[#FDA4AF] text-[11px] font-bold cursor-pointer"
                    >
                      قص تلقائي إلى 3 أسماء
                    </button>
                  )}
                </div>
              </div>

              {/* Second Name / Unique Handle (@username) */}
              <div className="space-y-2.5 pt-2 border-t border-white/[0.07]">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-white flex items-center gap-1.5">
                    <AtSign className="w-3.5 h-3.5 text-[#25F4EE]" />
                    <span>الاسم الثاني / المعرّف (@username)</span>
                  </label>
                  <span className="text-[10.5px] font-mono-num text-[#8E8E93]">{cleanUsername.length}/24</span>
                </div>

                <div
                  dir="ltr"
                  className="h-12 rounded-2xl bg-[#14151D] border border-white/[0.12] focus-within:border-[#25F4EE]/70 px-4 flex items-center gap-2"
                >
                  <span className="text-[#25F4EE] font-bold">@</span>
                  <input
                    value={username}
                    maxLength={24}
                    onChange={e => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                    placeholder="amr_abdeen"
                    className="flex-1 bg-transparent text-sm font-mono-num text-white outline-none"
                  />
                </div>

                {/* Smart Handle Quick Picks */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10.5px] text-[#8E8E93]">اقتراحات سريعة:</span>
                  {handleSuggestions.map(sug => (
                    <button
                      key={sug}
                      type="button"
                      dir="ltr"
                      onClick={() => setUsername(sug)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-mono-num border cursor-pointer transition-colors ${
                        cleanUsername === sug
                          ? 'bg-[#25F4EE]/18 border-[#25F4EE]/55 text-[#25F4EE] font-bold'
                          : 'bg-white/[0.05] border-white/[0.1] text-[#D4D4D8] hover:text-white'
                      }`}
                    >
                      @{sug}
                    </button>
                  ))}
                </div>
              </div>

              {/* Bio + Quick Mood Bio Chips */}
              <div className="space-y-2 pt-2 border-t border-white/[0.07]">
                <div className="flex items-center justify-between text-xs">
                  <label className="font-bold text-white">النبذة التعريفية</label>
                  <span className="font-mono-num text-[10.5px] text-[#8E8E93]">{bio.length}/160</span>
                </div>
                <textarea
                  rows={3}
                  maxLength={160}
                  value={bio}
                  onChange={e => setBio(e.target.value)}
                  placeholder="عرّف الناس بشغفك ومجالك..."
                  className="w-full rounded-2xl bg-[#14151D] border border-white/[0.12] focus:border-[#A78BFA]/70 p-3.5 text-xs sm:text-sm text-white outline-none resize-none leading-relaxed"
                />
                <div className="flex items-center gap-1.5 flex-wrap">
                  {['صانع محتوى على LM ✨', 'تصوير وموسيقى 🎵', 'بث مباشر ويوميات 🎬', 'تقنية وأفكار 💡'].map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBio(preset)}
                      className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#D4D4D8] cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Location & Website */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/[0.07]">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#D4D4D8] flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#34D399]" />
                    <span>المدينة / الموقع</span>
                  </label>
                  <input
                    value={location}
                    maxLength={40}
                    onChange={e => setLocation(e.target.value)}
                    placeholder="مثال: القاهرة، مصر"
                    className="w-full h-11 rounded-2xl bg-[#14151D] border border-white/[0.12] px-3.5 text-xs text-white outline-none focus:border-[#34D399]/60"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#D4D4D8]">الرابط الشخصي</label>
                  <input
                    dir="ltr"
                    value={website}
                    maxLength={100}
                    onChange={e => setWebsite(e.target.value)}
                    placeholder="https://..."
                    className="w-full h-11 rounded-2xl bg-[#14151D] border border-white/[0.12] px-3.5 text-xs font-mono-num text-white outline-none focus:border-[#34D399]/60"
                  />
                </div>
              </div>
            </div>
          )}

          {/* SECTION 2: ADVANCED PHOTO & AVATAR STUDIO */}
          {section === 'avatar' && (
            <div className="space-y-5">
              {/* Source Actions */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => fileAvatarRef.current?.click()}
                  className="h-11 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-[#25F4EE]" />
                  <span>رفع صورة</span>
                </button>
                <button
                  type="button"
                  onClick={() => (cameraOpen ? stopCamera() : void handleStartCamera())}
                  className={`h-11 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    cameraOpen
                      ? 'bg-[#FE2C55]/20 border-[#FE2C55]/45 text-[#FDA4AF]'
                      : 'bg-white/[0.08] hover:bg-white/[0.14] border-white/[0.12] text-white'
                  }`}
                >
                  <Camera className="w-4 h-4 text-[#FE2C55]" />
                  <span>{cameraOpen ? 'إغلاق الكاميرا' : 'التقاط كاميرا'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSourcePhotoUrl(null);
                    setAvatarUrl('lm:neutral');
                  }}
                  className="h-11 rounded-2xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-xs font-semibold text-[#D4D4D8] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 text-[#FDA4AF]" />
                  <span>إزالة الصورة</span>
                </button>
              </div>

              {cameraOpen && (
                <div className="rounded-[24px] overflow-hidden border border-white/[0.14] bg-black p-3 space-y-3">
                  <div className="relative aspect-square max-w-[260px] mx-auto rounded-full overflow-hidden border-2 border-[#25F4EE]/60">
                    <video ref={camVideoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                  </div>
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={handleSnapCamera}
                      className="lm-blend-btn lm-blend-rose h-10 px-6 text-xs font-bold flex items-center gap-2 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      <span>التقاط الآن</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Interactive Photo Crop + Zoom + Pan + Filter Studio */}
              {sourcePhotoUrl && (
                <div className="rounded-[24px] bg-[#14151D] border border-white/[0.1] p-4 space-y-4">
                  <div className="flex items-center justify-between text-xs font-bold text-white">
                    <span className="flex items-center gap-1.5">
                      <Scissors className="w-3.5 h-3.5 text-[#25F4EE]" />
                      <span>قص وتعديل الصورة (اسحب للتحريك)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCropZoom(1.1);
                        setCropPanX(0);
                        setCropPanY(0);
                        setFilterId('none');
                        setRingId('none');
                      }}
                      className="text-[11px] text-[#A6A7B2] hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>إعادة ضبط</span>
                    </button>
                  </div>

                  {/* Interactive Draggable Circle Crop Viewport */}
                  <div
                    onPointerDown={e => {
                      dragStartRef.current = { x: e.clientX, y: e.clientY, px: cropPanX, py: cropPanY };
                    }}
                    onPointerMove={e => {
                      if (!dragStartRef.current) return;
                      const dx = e.clientX - dragStartRef.current.x;
                      const dy = e.clientY - dragStartRef.current.y;
                      setCropPanX(Math.max(-90, Math.min(90, Math.round(dragStartRef.current.px + dx * 0.45))));
                      setCropPanY(Math.max(-90, Math.min(90, Math.round(dragStartRef.current.py + dy * 0.45))));
                    }}
                    onPointerUp={() => {
                      dragStartRef.current = null;
                    }}
                    onPointerLeave={() => {
                      dragStartRef.current = null;
                    }}
                    style={{
                      touchAction: 'none',
                      boxShadow: activeRing?.grad
                        ? `0 0 0 3px ${activeRing.stroke}, 0 0 24px ${activeRing.stroke}44`
                        : '0 0 0 2px rgba(255,255,255,0.2)',
                    }}
                    className="relative w-52 h-52 mx-auto rounded-full overflow-hidden bg-black cursor-grab active:cursor-grabbing select-none"
                  >
                    <img
                      ref={cropImgRef}
                      src={sourcePhotoUrl}
                      alt=""
                      draggable={false}
                      style={{
                        filter: activeFilterCss,
                        transform: `translate(${cropPanX * 0.45}%, ${cropPanY * 0.45}%) scale(${cropZoom})`,
                      }}
                      className="w-full h-full object-cover pointer-events-none transition-transform duration-75"
                    />
                  </div>

                  {/* Zoom Control */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-[#A6A7B2]">
                      <span className="flex items-center gap-1">
                        <ZoomIn className="w-3.5 h-3.5" />
                        <span>التقريب</span>
                      </span>
                      <span className="font-mono-num">{cropZoom.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={2.4}
                      step={0.02}
                      value={cropZoom}
                      onChange={e => setCropZoom(Number(e.target.value))}
                      className="w-full accent-[#FE2C55] cursor-pointer"
                    />
                  </div>

                  {/* Filters Row */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#A6A7B2] flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5" />
                      <span>فلاتر الصورة</span>
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                      {AVATAR_FILTERS.map(f => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setFilterId(f.id)}
                          className={`px-3 py-1.5 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer transition-colors ${
                            filterId === f.id
                              ? 'bg-white text-black'
                              : 'bg-white/[0.07] text-[#D4D4D8] hover:text-white'
                          }`}
                        >
                          {f.ar}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Frame Rings Row */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#A6A7B2]">إطار الصورة الشخصي</div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {RING_PRESETS.map(r => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => setRingId(r.id)}
                          className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
                            ringId === r.id
                              ? 'border-white bg-white/[0.14] text-white'
                              : 'border-white/[0.1] bg-white/[0.04] text-[#A6A7B2] hover:text-white'
                          }`}
                        >
                          {r.ar}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={applyingAvatar}
                    onClick={() => void applyEditedPhotoAvatar()}
                    className="w-full h-10 lm-blend-btn lm-blend-cyan text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>{applyingAvatar ? 'جارٍ معالجة الصورة...' : 'تطبيق وتجهيز الصورة'}</span>
                  </button>
                </div>
              )}

              {/* Artistic Monogram / Custom Styled Avatar Studio */}
              <div className="rounded-[24px] bg-[#14151D] border border-white/[0.1] p-4 space-y-3">
                <div className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Wand2 className="w-3.5 h-3.5 text-[#A78BFA]" />
                  <span>أو اختر تصميم رمزي فني جاهز</span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {ART_STYLES.map(st => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setArtStyle(st.id);
                        const pal = ART_PALETTES[artPaletteIdx];
                        setAvatarUrl(`lm:art:${st.id}:${pal.bg1}:${pal.bg2}:${pal.accent}`);
                      }}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                        artStyle === st.id && avatarUrl?.startsWith('lm:art:')
                          ? 'bg-[#7C5CFF] text-white'
                          : 'bg-white/[0.07] text-[#D4D4D8] hover:text-white'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2.5 pt-1">
                  {ART_PALETTES.map((pal, idx) => (
                    <button
                      key={pal.id}
                      type="button"
                      onClick={() => {
                        setArtPaletteIdx(idx);
                        setAvatarUrl(`lm:art:${artStyle}:${pal.bg1}:${pal.bg2}:${pal.accent}`);
                      }}
                      style={{ background: `linear-gradient(135deg, #${pal.bg1}, #${pal.bg2})` }}
                      className={`w-8 h-8 rounded-full border-2 cursor-pointer ${
                        artPaletteIdx === idx ? 'border-white scale-110' : 'border-white/20'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* SECTION 3: COVER */}
          {section === 'cover' && (
            <div className="space-y-4">
              <div className="rounded-[24px] bg-[#14151D] border border-white/[0.1] p-4 space-y-4">
                <button
                  type="button"
                  disabled={uploadingCover}
                  onClick={() => fileCoverRef.current?.click()}
                  className="w-full h-12 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-bold text-white flex items-center justify-center gap-2 cursor-pointer"
                >
                  <PhotoLens2026Icon active className="w-4.5 h-4.5" />
                  <span>{uploadingCover ? 'جارٍ رفع الغلاف...' : 'اختيار صورة غلاف من الجهاز'}</span>
                </button>
                {coverUrl && (
                  <button
                    type="button"
                    onClick={() => setCoverUrl(null)}
                    className="w-full h-10 rounded-xl bg-[#FE2C55]/14 text-[#FDA4AF] text-xs font-semibold cursor-pointer"
                  >
                    إزالة الغلاف الحالي
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
