import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AtSign,
  Check,
  FlipHorizontal2,
  MapPin,
  RefreshCw,
  RotateCcw,
  Scissors,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  SwitchCamera,
  Upload,
  Wand2,
  ZoomIn,
} from 'lucide-react';
import type { Lang, UserProfile } from '../../types';
import { api, apiGet, apiUploadFile } from '../../lib/api';
import { countNameWords, clampNameToMaxWords } from '../../lib/nameFormat';
import { validateOfficialProfileWebsite } from '../../lib/safeExternalUrl';
import {
  applyWideMinimumCameraZoom,
  confirmAndToggleScreenOrientation,
  restoreScreenOrientation,
} from '../../lib/cameraOrientation';
import { UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import {
  CameraShutter2026Icon,
  CoverCanvasIcon,
  DefaultProfileCoverArt,
  PhotoLens2026Icon,
  PrivateLock2026Icon,
  PublicWorld2026Icon,
  RotateScreen2026Icon,
  PortraitStudioIcon,
  RemoveCrossIcon,
  StylusEditIcon,
} from '../shared/Icons2026Pro';
import { BackOrbButton, CloseOrbButton, PublishActionButton } from '../shared/ModalChrome2026';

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

const SMART_NICHE_PRESETS: Array<{
  id: string;
  label: string;
  bios: string[];
}> = [
  {
    id: 'creator',
    label: 'صانع محتوى',
    bios: [
      'أصنع قصصًا وفيديوهات قصيرة بنبض مختلف كل يوم ✨',
      'بين الكاميرا والفكرة — محتوى يومي أصيل على LM 🎬',
      'هنا أشارك تجاربي ولحظاتي الإبداعية دون تكلّف ⚡',
    ],
  },
  {
    id: 'tech',
    label: 'تقني وابتكار',
    bios: [
      'شغوف بالتقنية والذكاء الاصطناعي وبناء تجارب المستقبل 🚀',
      'أفكّك الأفكار المعقدة إلى حلول بسيطة ومفيدة 💡',
      'تقنية · تصميم رقمي · شغف لا يتوقف بالتعلم ⚙️',
    ],
  },
  {
    id: 'music',
    label: 'موسيقى وفن',
    bios: [
      'الموسيقى لغة الروح — أشارككم مقاطع وصوتيات مختارة 🎵',
      'أبحث عن الجمال في الصوت والصورة وكل تفصيلة هادئة 🎧',
      'فن بصري وألحان تلهم اليوم — تواصلوا معي عبر LM ✨',
    ],
  },
  {
    id: 'lifestyle',
    label: 'يوميات وسفر',
    bios: [
      'أعيش اللحظة وأوثق أجمل الطرق والمدن والذكريات 🌍',
      'قهوة هادئة، رحلات جديدة، وأفكار تستحق المشاركة ☕',
      'ببساطة وصدق — يوميات من الواقع على منصة LM 🌿',
    ],
  },
];

function computeCooldownRemainingDays(lastChangedIso: string | null | undefined, cooldownDays: number): number {
  if (!lastChangedIso) return 0;
  const iso = lastChangedIso.includes('T') ? lastChangedIso : `${lastChangedIso.replace(' ', 'T')}Z`;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts) || ts <= 0) return 0;
  const limitMs = cooldownDays * 24 * 60 * 60 * 1000;
  const elapsed = Date.now() - ts;
  if (elapsed >= 0 && elapsed < limitMs) {
    return Math.max(1, Math.ceil((limitMs - elapsed) / (24 * 60 * 60 * 1000)));
  }
  return 0;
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
  const [locationVisibility, setLocationVisibility] = useState<'public' | 'private'>(
    user.locationVisibility === 'private' ? 'private' : 'public'
  );
  const [locatingGeo, setLocatingGeo] = useState(false);
  const [geoNotice, setGeoNotice] = useState('');
  const [website, setWebsite] = useState(user.website || '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user.avatarUrl || null);
  const [coverUrl, setCoverUrl] = useState<string | null>(user.coverUrl || null);

  // Live uniqueness & advanced handle suggestion state
  const [handleCheck, setHandleCheck] = useState<{
    checking: boolean;
    available: boolean;
    reason: string | null;
    suggestions: string[];
  }>({ checking: false, available: true, reason: null, suggestions: [] });
  const [selectedNiche, setSelectedNiche] = useState<string>('creator');
  const [bioSugIndex, setBioSugIndex] = useState(0);

  // Advanced Avatar Studio state
  const [sourcePhotoUrl, setSourcePhotoUrl] = useState<string | null>(
    user.avatarUrl && !user.avatarUrl.startsWith('lm:') ? user.avatarUrl : null
  );
  const [cropZoom, setCropZoom] = useState(1.1);
  const [cropPanX, setCropPanX] = useState(0);
  const [cropPanY, setCropPanY] = useState(0);
  const [filterId, setFilterId] = useState<AvatarFilterId>('none');
  const [ringId, setRingId] = useState<RingPresetId>('none');
  const [artStyle, setArtStyle] = useState('orbit');
  const [artPaletteIdx, setArtPaletteIdx] = useState(0);
  const [applyingAvatar, setApplyingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

  // Full-Screen Live Camera Capture Studio (for both Avatar & Cover)
  const [cameraMode, setCameraMode] = useState<'avatar' | 'cover' | null>(null);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [cameraMirrored, setCameraMirrored] = useState(true);
  const [cameraOrientation, setCameraOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState('');

  const websiteCheck = useMemo(() => validateOfficialProfileWebsite(website), [website]);

  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const fileAvatarRef = useRef<HTMLInputElement | null>(null);
  const fileCoverRef = useRef<HTMLInputElement | null>(null);
  const camVideoRef = useRef<HTMLVideoElement | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const cropImgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  const nameCooldownDaysLeft = useMemo(
    () => computeCooldownRemainingDays(user.lastNameChangedAt, 7),
    [user.lastNameChangedAt]
  );
  const usernameCooldownDaysLeft = useMemo(
    () => computeCooldownRemainingDays(user.lastUsernameChangedAt, 14),
    [user.lastUsernameChangedAt]
  );

  useEffect(() => {
    if (!open) return;
    setSection(initialSection);
    setDisplayName(clampNameToMaxWords(user.displayName, 3));
    setUsername(user.username || '');
    setBio(user.bio || '');
    setLocation(user.location || '');
    setLocationVisibility(user.locationVisibility === 'private' ? 'private' : 'public');
    setGeoNotice('');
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
    setCameraMode(null);
    setCapturedPreviewUrl(null);
    setCameraError('');
  }, [open, user, initialSection]);

  const stopCameraTracks = useCallback(() => {
    camStreamRef.current?.getTracks().forEach(t => t.stop());
    camStreamRef.current = null;
  }, []);

  const closeFullScreenCamera = useCallback(() => {
    stopCameraTracks();
    restoreScreenOrientation();
    setCameraMode(null);
    setCameraOrientation('portrait');
    setCapturedPreviewUrl(null);
    setCameraError('');
  }, [stopCameraTracks]);

  useEffect(() => {
    if (!open) closeFullScreenCamera();
  }, [open, closeFullScreenCamera]);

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

  const isUsernameChanged = cleanUsername !== (user.username || '').toLowerCase();
  const isNameChanged = displayName.trim().replace(/\s+/g, ' ') !== (user.displayName || '').trim().replace(/\s+/g, ' ');

  const triggerHandleCheck = useCallback(
    async (candidate: string) => {
      setHandleCheck(prev => ({ ...prev, checking: true }));
      try {
        const res = await apiGet<{
          ok: boolean;
          available: boolean;
          reason: string | null;
          suggestions: string[];
        }>(
          `/api/users/check-username?username=${encodeURIComponent(candidate)}&excludeUserId=${encodeURIComponent(user.id)}&displayName=${encodeURIComponent(displayName)}`
        );
        setHandleCheck({
          checking: false,
          available: Boolean(res.available),
          reason: res.reason || null,
          suggestions: Array.isArray(res.suggestions) ? res.suggestions : [],
        });
      } catch {
        setHandleCheck(prev => ({ ...prev, checking: false }));
      }
    },
    [user.id, displayName]
  );

  useEffect(() => {
    if (!open) return;
    if (!cleanUsername) {
      setHandleCheck({
        checking: false,
        available: false,
        reason: 'المعرف مطلوب (3 أحرف إنجليزية على الأقل).',
        suggestions: [],
      });
      return;
    }
    const timer = window.setTimeout(() => {
      void triggerHandleCheck(cleanUsername);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [open, cleanUsername, triggerHandleCheck]);

  const startFullScreenCamera = useCallback(
    async (mode: 'avatar' | 'cover', facing: 'user' | 'environment' = mode === 'avatar' ? 'user' : 'environment') => {
      setCameraError('');
      setCapturedPreviewUrl(null);
      setCameraMode(mode);
      setCameraFacing(facing);
      setCameraMirrored(facing === 'user');
      stopCameraTracks();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: facing,
            width: { ideal: mode === 'cover' ? 1280 : 1280 },
            height: { ideal: mode === 'cover' ? 720 : 960 },
          },
        });
        camStreamRef.current = stream;
        void applyWideMinimumCameraZoom(stream);
        requestAnimationFrame(() => {
          if (camVideoRef.current) {
            camVideoRef.current.srcObject = stream;
            void camVideoRef.current.play().catch(() => {});
          }
        });
      } catch {
        setCameraError('تعذر تشغيل الكاميرا — تأكد من منح الإذن أو اختر صورة من جهازك.');
      }
    },
    [stopCameraTracks]
  );

  const handleDetectGovernorate = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoNotice('متصفحك لا يدعم تحديد الموقع التلقائي — أدخل المحافظة يدويًا.');
      return;
    }
    setLocatingGeo(true);
    setGeoNotice('يرجى السماح بإذن الموقع في المتصفح لتحديد محافظتك...');
    navigator.geolocation.getCurrentPosition(
      async pos => {
        try {
          const { latitude, longitude } = pos.coords;
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}&accept-language=ar`
          );
          const data = (await res.json()) as {
            address?: {
              state?: string;
              governorate?: string;
              city?: string;
              town?: string;
              county?: string;
              country?: string;
            };
          };
          const addr = data?.address || {};
          const rawGov = addr.state || addr.governorate || addr.city || addr.county || addr.town || '';
          const cleanGov = rawGov.replace(/^محافظة\s+/i, '').trim();
          const cleanCountry = (addr.country || '').trim();
          const label = cleanGov && cleanCountry && !cleanGov.includes(cleanCountry)
            ? `${cleanGov}، ${cleanCountry}`
            : cleanGov || cleanCountry || 'القاهرة، مصر';
          setLocation(label.slice(0, 60));
          setGeoNotice(`تم تحديد موقعك: ${label}`);
        } catch {
          setGeoNotice('تم أخذ الإحداثيات — تعذر جلب اسم المحافظة، يمكنك كتابتها أو اختيارها بالأسفل.');
        } finally {
          setLocatingGeo(false);
        }
      },
      err => {
        setLocatingGeo(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoNotice('تم رفض إذن الموقع من المتصفح — يمكنك كتابة المحافظة أو اختيارها.');
        } else {
          setGeoNotice('تعذر تحديد الموقع حاليًا — تأكد من تفعيل GPS أو اختر المحافظة.');
        }
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 180000 }
    );
  }, []);

  function snapCameraFrame() {
    const vid = camVideoRef.current;
    if (!vid || !vid.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = vid.videoWidth;
    c.height = vid.videoHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    if (cameraMirrored) {
      ctx.translate(c.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(vid, 0, 0);
    const dataUrl = c.toDataURL('image/png');
    setCapturedPreviewUrl(dataUrl);
    stopCameraTracks();
  }

  async function confirmCapturedFrame() {
    if (!capturedPreviewUrl || !cameraMode) return;
    if (cameraMode === 'avatar') {
      setSourcePhotoUrl(capturedPreviewUrl);
      setCropZoom(1.1);
      setCropPanX(0);
      setCropPanY(0);
      setFilterId('none');
      closeFullScreenCamera();
      return;
    }
    // Upload cover directly from captured full-screen frame
    setUploadingCover(true);
    try {
      const blob = await (await fetch(capturedPreviewUrl)).blob();
      const file = new File([blob], `cover_cam_${Date.now()}.png`, { type: 'image/png' });
      const up = await apiUploadFile(file, 'cover');
      setCoverUrl(up.url);
      closeFullScreenCamera();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'تعذر رفع صورة الغلاف الملتقطة.');
    } finally {
      setUploadingCover(false);
    }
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
    if (isNameChanged && nameCooldownDaysLeft > 0) {
      setErrMsg(`حمايةً للهوية، لا يمكن تغيير الاسم باستمرار — يمكنك التغيير بعد ${nameCooldownDaysLeft} يوم.`);
      setSection('identity');
      return;
    }
    if (cleanUsername.length < 3) {
      setErrMsg('المعرف (@username) 3 أحرف إنجليزية على الأقل.');
      setSection('identity');
      return;
    }
    if (isUsernameChanged) {
      if (usernameCooldownDaysLeft > 0) {
        setErrMsg(`حمايةً للهوية، لا يمكن تغيير المعرف باستمرار — يمكنك التغيير بعد ${usernameCooldownDaysLeft} يوم.`);
        setSection('identity');
        return;
      }
      if (!handleCheck.available) {
        setErrMsg(handleCheck.reason || 'هذا المعرف غير متاح — يرجى اختيار معرف مختلف تمامًا.');
        setSection('identity');
        return;
      }
    }

    if (!websiteCheck.ok) {
      setErrMsg(websiteCheck.error || 'الرابط غير آمن أو غير رسمي.');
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
          locationVisibility,
          website: websiteCheck.normalized,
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
  const activeNiche = SMART_NICHE_PRESETS.find(n => n.id === selectedNiche) || SMART_NICHE_PRESETS[0];
  const saveBlocked =
    wordCount === 0 ||
    tooManyWords ||
    cleanUsername.length < 3 ||
    (isUsernameChanged && (!handleCheck.available || usernameCooldownDaysLeft > 0)) ||
    (isNameChanged && nameCooldownDaysLeft > 0);

  return createPortal(
    <>
      <div
        dir={lang === 'en' ? 'ltr' : 'rtl'}
        className="fixed inset-0 z-[240] h-[100dvh] lm-surface-canvas text-white flex flex-col overflow-hidden transition-colors duration-300"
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

        {/* Floating Containerless Top Controls — ZERO Top Bar Box! */}
        <div
          style={{ paddingTop: 'max(14px, env(safe-area-inset-top))' }}
          className="fixed top-0 inset-x-0 z-30 px-4 pb-5 bg-gradient-to-b from-black/75 via-black/35 to-transparent flex items-center justify-between gap-3 pointer-events-none"
        >
          <div className="pointer-events-auto flex items-center gap-3 min-w-0">
            <BackOrbButton onClick={onClose} lang={lang} />
            <div className="min-w-0 drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
              <h1 className="text-sm sm:text-base font-bold text-white truncate">
                {lang === 'en' ? 'Edit Profile Studio' : 'استوديو تعديل الحساب'}
              </h1>
              <p className="text-[11px] text-white/75 truncate">
                {lang === 'en' ? 'Name, @handle & photo studio' : 'الاسم، المعرف والصورة'}
              </p>
            </div>
          </div>

          <div className="pointer-events-auto shrink-0">
            <PublishActionButton
              type="button"
              onClick={() => void handleSaveAll()}
              loading={saving}
              disabled={saveBlocked}
              label={lang === 'en' ? 'Save' : 'حفظ التغييرات'}
              loadingLabel={lang === 'en' ? 'Saving...' : 'جارٍ الحفظ...'}
              icon={<Check className="w-3.5 h-3.5" />}
            />
          </div>
        </div>

        {/* Main Open Full-Page Content (ZERO Outer Card Containers!) */}
        <div className="flex-1 overflow-y-auto pb-28">
          <div className="max-w-[680px] mx-auto">
            {/* Open Full-Bleed Live Identity Preview (ZERO Outer Box!) */}
            <div className="relative h-48 sm:h-56 w-full overflow-hidden lm-cover-canvas">
              {coverUrl ? (
                coverUrl.startsWith('grad:') ? (
                  <div className="w-full h-full" style={{ background: coverUrl.slice(5) }} />
                ) : (
                  <img src={coverUrl} alt="" className="w-full h-full object-cover" />
                )
              ) : (
                <DefaultProfileCoverArt compact />
              )}
              <div className="pointer-events-none absolute inset-0 lm-cover-melt" />

              {/* Centered Containerless Device Cover Trigger directly over the cover */}
              <button
                type="button"
                disabled={uploadingCover}
                onClick={() => fileCoverRef.current?.click()}
                className="absolute inset-0 m-auto w-fit h-fit px-4 py-2 flex items-center gap-2 text-xs font-bold text-white/90 hover:text-white cursor-pointer drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]"
              >
                <PhotoLens2026Icon active className="w-5 h-5" />
                <span>{uploadingCover ? 'جارٍ الرفع...' : 'اختيار صورة الغلاف من الجهاز'}</span>
              </button>
            </div>

            <div className="px-4 sm:px-6 -mt-11 relative z-10 flex items-end gap-3.5 pb-4">
              <button
                type="button"
                onClick={() => setSection('avatar')}
                className="relative group cursor-pointer shrink-0"
              >
                <UserAvatar
                  initials={wordList.slice(0, 2).map(w => w[0]).join('') || user.avatarInitials}
                  avatarUrl={avatarUrl}
                  size={82}
                />
                <span
                  style={{ borderColor: 'var(--lm-bg, #121212)' }}
                  className="absolute -bottom-1 -end-1 w-8 h-8 rounded-full lm-blend-btn lm-blend-dark border-2 flex items-center justify-center"
                >
                  <CameraShutter2026Icon className="w-4.5 h-4.5" />
                </span>
              </button>
              <div className="flex-1 min-w-0 pb-1">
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

            {/* Borderless Underline Section Switcher (ZERO Container Box!) */}
            <div className="px-4 sm:px-6 border-b border-white/[0.08] flex items-center gap-7 overflow-x-auto no-scrollbar">
              {[
                {
                  id: 'identity' as const,
                  label: lang === 'en' ? 'Identity & Handle' : 'الاسم والمعرف',
                  icon: <StylusEditIcon className="w-4 h-4" />,
                  bar: 'bg-[#FE2C55]',
                },
                {
                  id: 'avatar' as const,
                  label: lang === 'en' ? 'Photo Studio' : 'استوديو الصورة',
                  icon: <PortraitStudioIcon className="w-4 h-4" />,
                  bar: 'bg-[#25F4EE]',
                },
                {
                  id: 'cover' as const,
                  label: lang === 'en' ? 'Cover' : 'الغلاف',
                  icon: <CoverCanvasIcon className="w-4 h-4" />,
                  bar: 'bg-[#FBBF24]',
                },
              ].map(tab => {
                const active = section === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSection(tab.id)}
                    className={`pb-3 pt-1 text-[13px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors relative shrink-0 ${
                      active ? 'text-white' : 'text-[#8E8E93] hover:text-white'
                    }`}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                    {active && <span className={`absolute bottom-0 inset-x-0 h-[2.5px] rounded-full ${tab.bar}`} />}
                  </button>
                );
              })}
            </div>

            <div className="px-4 sm:px-6 py-5 space-y-6">
              {errMsg && (
                <div className="text-xs font-semibold text-[#FDA4AF] flex items-center gap-2 py-1">
                  <ShieldAlert className="w-4 h-4 shrink-0 text-[#FE2C55]" />
                  <span>{errMsg}</span>
                </div>
              )}
              {infoMsg && (
                <div className="text-xs font-semibold text-[#6EE7B7] flex items-center gap-2 py-1">
                  <ShieldCheck className="w-4 h-4 shrink-0 text-[#34D399]" />
                  <span>{infoMsg}</span>
                </div>
              )}

              {/* SECTION 1: DISPLAY NAME + UNIQUE HANDLE (@username) + SMART BIO STUDIO */}
              {section === 'identity' && (
                <div className="space-y-6">
                  {/* Display Name with Strict 3-Word Visualizer + Anti-Spam Cooldown Guard */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-white">الاسم الظاهر (بحد أقصى 3 أسماء)</label>
                      <span
                        className={`text-[11px] font-mono-num font-bold ${
                          tooManyWords ? 'text-[#FDA4AF]' : wordCount === 3 ? 'text-[#25F4EE]' : 'text-[#A6A7B2]'
                        }`}
                      >
                        {wordCount} / 3 أسماء
                      </span>
                    </div>

                    {nameCooldownDaysLeft > 0 && (
                      <div className="text-[11px] text-[#FBBF24] flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          الاسم محمي من التغيير العشوائي المتكرر — يمكنك تعديل الاسم بعد {nameCooldownDaysLeft} يوم.
                        </span>
                      </div>
                    )}

                    <input
                      value={displayName}
                      maxLength={48}
                      readOnly={nameCooldownDaysLeft > 0}
                      onChange={e => {
                        if (nameCooldownDaysLeft > 0) return;
                        const nextVal = e.target.value;
                        const words = nextVal.trim().split(/\s+/).filter(Boolean);
                        if (words.length > 3) {
                          setDisplayName(words.slice(0, 3).join(' '));
                          setErrMsg('الحد الأقصى للاسم هو 3 أسماء فقط.');
                          return;
                        }
                        setErrMsg('');
                        setDisplayName(nextVal);
                      }}
                      placeholder="مثال: عمرو محمد عابدين"
                      className={`w-full h-11 bg-transparent border-b text-sm font-semibold text-white outline-none transition-colors ${
                        tooManyWords
                          ? 'border-[#FE2C55]'
                          : nameCooldownDaysLeft > 0
                            ? 'border-white/[0.08] text-white/60 cursor-not-allowed'
                            : 'border-white/[0.14] focus:border-[#25F4EE]'
                      }`}
                    />

                    {/* Visual Word Slots */}
                    <div className="flex items-center gap-2 flex-wrap pt-0.5">
                      {[0, 1, 2].map(slotIdx => {
                        const w = wordList[slotIdx];
                        return (
                          <span
                            key={slotIdx}
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors ${
                              w
                                ? 'bg-white/[0.07] border-white/[0.15] text-white'
                                : 'bg-transparent border-dashed border-white/[0.1] text-[#63636C]'
                            }`}
                          >
                            {w ? `${slotIdx + 1}. ${w}` : `الاسم ${slotIdx + 1}`}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  {/* Unique Handle (@username) — ONLY writes "المعرف" + Maximum Uniqueness Guard */}
                  <div className="space-y-3 pt-4 border-t border-white/[0.08]">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-white flex items-center gap-1.5">
                        <AtSign className="w-3.5 h-3.5 text-[#25F4EE]" />
                        <span>المعرف (@username)</span>
                      </label>
                      <span className="text-[10.5px] font-mono-num text-[#8E8E93]">{cleanUsername.length}/24</span>
                    </div>

                    {usernameCooldownDaysLeft > 0 && (
                      <div className="text-[11px] text-[#FBBF24] flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          حمايةً من انتحال وتكرار الحسابات، تغيير المعرف مقفل الآن لمدة {usernameCooldownDaysLeft} يوم.
                        </span>
                      </div>
                    )}

                    <div
                      dir="ltr"
                      className={`h-11 bg-transparent border-b flex items-center gap-2 transition-colors ${
                        isUsernameChanged && !handleCheck.available
                          ? 'border-[#FE2C55]'
                          : 'border-white/[0.14] focus-within:border-[#25F4EE]'
                      }`}
                    >
                      <span className="text-[#25F4EE] font-bold">@</span>
                      <input
                        value={username}
                        maxLength={24}
                        readOnly={usernameCooldownDaysLeft > 0}
                        onChange={e => {
                          if (usernameCooldownDaysLeft > 0) return;
                          setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''));
                        }}
                        placeholder="amr_abdeen"
                        className={`flex-1 bg-transparent text-sm font-mono-num outline-none ${
                          usernameCooldownDaysLeft > 0 ? 'text-white/55 cursor-not-allowed' : 'text-white'
                        }`}
                      />
                      {handleCheck.checking ? (
                        <span className="w-3.5 h-3.5 rounded-full border-2 border-white/25 border-t-[#25F4EE] animate-spin" />
                      ) : isUsernameChanged ? (
                        handleCheck.available ? (
                          <ShieldCheck className="w-4 h-4 text-[#34D399]" />
                        ) : (
                          <ShieldAlert className="w-4 h-4 text-[#FE2C55]" />
                        )
                      ) : null}
                    </div>

                    {/* Real-Time Uniqueness Verdict */}
                    {isUsernameChanged && !handleCheck.checking && (
                      <div
                        className={`text-[11.5px] font-semibold flex items-center gap-1.5 ${
                          handleCheck.available ? 'text-[#6EE7B7]' : 'text-[#FDA4AF]'
                        }`}
                      >
                        {handleCheck.available ? (
                          <span>✓ هذا المعرف فريد ومتاح لك فقط</span>
                        ) : (
                          <span>{handleCheck.reason || 'هذا المعرف مستخدم بالفعل — يجب اختيار معرف آخر'}</span>
                        )}
                      </div>
                    )}

                    {/* Advanced Server-Verified Unique Handle Suggestions */}
                    {usernameCooldownDaysLeft === 0 && (
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#A1A1AA]">
                            معرفات فريدة مقترحة (تم التحقق من توفرها):
                          </span>
                          <button
                            type="button"
                            onClick={() => void triggerHandleCheck(cleanUsername || 'lm_user')}
                            className="inline-flex items-center gap-1 text-[11px] text-[#25F4EE] hover:text-white cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>توليد بدائل</span>
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {handleCheck.suggestions.map(sug => (
                            <button
                              key={sug}
                              type="button"
                              dir="ltr"
                              onClick={() => setUsername(sug)}
                              className={`px-3 py-1 rounded-full text-[11px] font-mono-num border cursor-pointer transition-colors ${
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
                    )}
                  </div>

                  {/* Advanced Smart Bio & Identity Generator */}
                  <div className="space-y-3 pt-4 border-t border-white/[0.08]">
                    <div className="flex items-center justify-between text-xs">
                      <label className="font-bold text-white flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-[#FBBF24]" />
                        <span>النبذة الذكية واقتراحات الهوية</span>
                      </label>
                      <span className="font-mono-num text-[10.5px] text-[#8E8E93]">{bio.length}/160</span>
                    </div>
                    <textarea
                      rows={3}
                      maxLength={160}
                      value={bio}
                      onChange={e => setBio(e.target.value)}
                      placeholder="عرّف الناس بشغفك ومجالك..."
                      className="w-full bg-transparent border-b border-white/[0.14] focus:border-[#A78BFA] py-2 text-xs sm:text-sm text-white outline-none resize-none leading-relaxed"
                    />

                    {/* Niche Mode Selector + Instant Cycling Generator */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                          {SMART_NICHE_PRESETS.map(niche => (
                            <button
                              key={niche.id}
                              type="button"
                              onClick={() => {
                                setSelectedNiche(niche.id);
                                setBioSugIndex(0);
                              }}
                              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer shrink-0 transition-colors ${
                                selectedNiche === niche.id
                                  ? 'bg-white text-black'
                                  : 'bg-white/[0.06] text-[#D4D4D8] hover:text-white'
                              }`}
                            >
                              {niche.label}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const nextIdx = (bioSugIndex + 1) % activeNiche.bios.length;
                            setBioSugIndex(nextIdx);
                            setBio(activeNiche.bios[nextIdx]);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FBBF24] hover:text-white cursor-pointer"
                        >
                          <Wand2 className="w-3.5 h-3.5" />
                          <span>اقتراح متقدم ✨</span>
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {activeNiche.bios.map((preset, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setBio(preset)}
                            className="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.11] text-[11px] text-[#D4D4D8] cursor-pointer text-start"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Location & Website */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-white/[0.08]">
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-[#D4D4D8] flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#34D399]" />
                          <span>المحافظة / المدينة</span>
                        </label>
                        <button
                          type="button"
                          onClick={handleDetectGovernorate}
                          disabled={locatingGeo}
                          className="h-7 px-3 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-[11px] font-bold text-[#34D399] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <MapPin className="w-3 h-3" />
                          <span>{locatingGeo ? 'جاري تحديد المحافظة...' : 'تحديد موقعي الآن'}</span>
                        </button>
                      </div>
                      <input
                        value={location}
                        maxLength={60}
                        onChange={e => setLocation(e.target.value)}
                        placeholder="مثال: القاهرة، مصر"
                        className="w-full h-10 bg-transparent border-b border-white/[0.14] focus:border-[#34D399] text-xs text-white outline-none"
                      />
                      {/* Quick Governorate Presets */}
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {['القاهرة، مصر', 'الإسكندرية، مصر', 'الجيزة، مصر', 'المنصورة، مصر', 'الرياض، السعودية', 'دبي، الإمارات'].map(gov => (
                          <button
                            key={gov}
                            type="button"
                            onClick={() => setLocation(gov)}
                            className={`h-6 px-2.5 rounded-full text-[10px] font-semibold border cursor-pointer ${
                              location.trim() === gov
                                ? 'bg-white text-black border-white'
                                : 'bg-white/[0.04] text-zinc-400 border-white/[0.1] hover:text-white'
                            }`}
                          >
                            {gov}
                          </button>
                        ))}
                      </div>
                      {/* 2-Icon Privacy Toggle: Public vs Private (Owner Only) */}
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setLocationVisibility('public')}
                          className={`h-10 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer ${
                            locationVisibility === 'public'
                              ? 'bg-[#34D399]/14 border-[#34D399]/60 text-white'
                              : 'bg-white/[0.03] border-white/[0.1] text-zinc-400 hover:text-white'
                          }`}
                        >
                          <PublicWorld2026Icon active={locationVisibility === 'public'} className="w-4.5 h-4.5" />
                          <span>للعامة (يظهر)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setLocationVisibility('private')}
                          className={`h-10 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer ${
                            locationVisibility === 'private'
                              ? 'bg-sky-400/14 border-sky-400/60 text-white'
                              : 'bg-white/[0.03] border-white/[0.1] text-zinc-400 hover:text-white'
                          }`}
                        >
                          <PrivateLock2026Icon active={locationVisibility === 'private'} className="w-4.5 h-4.5" />
                          <span>خاص بي فقط</span>
                        </button>
                      </div>
                      {geoNotice && (
                        <p className="text-[11px] font-medium text-[#34D399]/90">{geoNotice}</p>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-[#D4D4D8]">الرابط الشخصي الرسمي</label>
                        {website.trim() && (
                          <span className={`text-[10px] font-bold ${websiteCheck.ok ? 'text-[#34D399]' : 'text-rose-400'}`}>
                            {websiteCheck.ok ? 'HTTPS آمن ورسمي' : 'رابط مرفوض'}
                          </span>
                        )}
                      </div>
                      <input
                        dir="ltr"
                        value={website}
                        maxLength={180}
                        onChange={e => setWebsite(e.target.value)}
                        placeholder="https://example.com"
                        className={`w-full h-10 bg-transparent border-b text-xs font-mono-num text-white outline-none ${
                          website.trim() && !websiteCheck.ok
                            ? 'border-rose-400 focus:border-rose-400'
                            : 'border-white/[0.14] focus:border-[#34D399]'
                        }`}
                      />
                      <p className={`text-[10px] ${website.trim() && !websiteCheck.ok ? 'text-rose-400 font-semibold' : 'text-zinc-500'}`}>
                        {website.trim() && !websiteCheck.ok
                          ? websiteCheck.error
                          : 'يُقبل فقط روابط HTTPS رسمية وموثوقة؛ الروابط الطويلة تُعرض مختصرة بأمان.'}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* SECTION 2: CONTAINERLESS ADVANCED PHOTO & AVATAR STUDIO */}
              {section === 'avatar' && (
                <div className="space-y-6">
                  {/* Open Containerless Source Actions Row */}
                  <div className="flex items-center justify-center gap-3 flex-wrap">
                    <button
                      type="button"
                      onClick={() => fileAvatarRef.current?.click()}
                      className="h-10 px-4 rounded-full bg-white/[0.07] hover:bg-white/[0.13] text-xs font-semibold text-white flex items-center gap-2 cursor-pointer"
                    >
                      <Upload className="w-4 h-4 text-[#25F4EE]" />
                      <span>من الجهاز</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void startFullScreenCamera('avatar', 'user')}
                      className="h-10 px-5 rounded-full lm-blend-btn lm-blend-rose text-xs font-bold flex items-center gap-2 cursor-pointer"
                    >
                      <CameraShutter2026Icon className="w-4.5 h-4.5" />
                      <span>التقاط صورة (شاشة كاملة)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSourcePhotoUrl(null);
                        setAvatarUrl('lm:neutral');
                      }}
                      className="h-10 px-4 rounded-full text-xs font-semibold text-[#FDA4AF] hover:text-white flex items-center gap-1.5 cursor-pointer"
                    >
                      <RemoveCrossIcon className="w-4 h-4" />
                      <span>إزالة</span>
                    </button>
                  </div>

                  {/* Containerless Interactive Crop + Zoom + Filter Studio */}
                  {sourcePhotoUrl && (
                    <div className="pt-4 border-t border-white/[0.08] space-y-4">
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
                            ? `0 0 0 3px ${activeRing.stroke}`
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

                  {/* Containerless Artistic Presets */}
                  <div className="pt-4 border-t border-white/[0.08] space-y-3">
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

              {/* SECTION 3: CENTERED CONTAINERLESS COVER SELECTION */}
              {section === 'cover' && (
                <div className="py-10 flex flex-col items-center justify-center text-center space-y-5">
                  <button
                    type="button"
                    disabled={uploadingCover}
                    onClick={() => fileCoverRef.current?.click()}
                    className="group flex flex-col items-center gap-3 cursor-pointer"
                  >
                    <PhotoLens2026Icon active className="w-12 h-12" />
                    <span className="text-sm font-bold text-white group-hover:text-[#25F4EE] transition-colors">
                      {uploadingCover ? 'جارٍ رفع الغلاف...' : 'اختيار صورة الغلاف من الجهاز'}
                    </span>
                  </button>

                  <div className="flex items-center justify-center gap-3 flex-wrap">
                    <button
                      type="button"
                      onClick={() => void startFullScreenCamera('cover', 'environment')}
                      className="h-10 px-5 rounded-full lm-blend-btn lm-blend-dark text-xs font-bold flex items-center gap-2 cursor-pointer"
                    >
                      <CameraShutter2026Icon className="w-4.5 h-4.5" />
                      <span>التقاط غلاف بالكاميرا</span>
                    </button>
                    {coverUrl && (
                      <button
                        type="button"
                        onClick={() => setCoverUrl(null)}
                        className="h-10 px-4 rounded-full text-xs font-semibold text-[#FDA4AF] hover:text-white flex items-center gap-1.5 cursor-pointer"
                      >
                        <RemoveCrossIcon className="w-4 h-4" />
                        <span>إزالة الغلاف</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* FULL-SCREEN LIVE CAMERA CAPTURE OVERLAY (100dvh!) */}
      {cameraMode &&
        createPortal(
          <div className="fixed inset-0 z-[260] h-[100dvh] w-full bg-black text-white flex flex-col justify-between overflow-hidden select-none">
            {/* Floating Camera Top Controls */}
            <div
              style={{ paddingTop: 'max(16px, env(safe-area-inset-top))' }}
              className="relative z-20 px-4 pb-3 flex items-center justify-between bg-gradient-to-b from-black/75 to-transparent"
            >
              <CloseOrbButton onClick={closeFullScreenCamera} />
              <span className="text-xs font-bold text-white/90">
                {cameraMode === 'cover' ? 'التقاط صورة الغلاف' : 'التقاط الصورة الشخصية'}
              </span>
              <div className="flex items-center gap-2">
                {!capturedPreviewUrl && (
                  <>
                    <button
                      type="button"
                      onClick={() => setCameraMirrored(m => !m)}
                      title="عكس الصورة"
                      className="w-10 h-10 rounded-full bg-black/55 border border-white/15 flex items-center justify-center cursor-pointer"
                    >
                      <FlipHorizontal2 className="w-4.5 h-4.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void (async () => {
                          const next = cameraOrientation === 'portrait' ? 'landscape' : 'portrait';
                          const ok = await confirmAndToggleScreenOrientation(next, 'ar');
                          if (ok) setCameraOrientation(next);
                        })();
                      }}
                      title={cameraOrientation === 'landscape' ? 'العودة للوضع الرأسي' : 'تدوير للشاشة بالعرض'}
                      className={`h-10 px-3 rounded-full border flex items-center gap-1.5 text-xs font-bold cursor-pointer ${
                        cameraOrientation === 'landscape'
                          ? 'bg-sky-400/20 border-sky-400/50 text-sky-200'
                          : 'bg-black/55 border-white/15 text-white'
                      }`}
                    >
                      <RotateScreen2026Icon landscape={cameraOrientation === 'landscape'} className="w-4.5 h-4.5" />
                      <span className="hidden sm:inline">{cameraOrientation === 'landscape' ? 'رأسي' : 'عرضي'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void startFullScreenCamera(
                          cameraMode,
                          cameraFacing === 'user' ? 'environment' : 'user'
                        )
                      }
                      title="تبديل الكاميرا"
                      className="w-10 h-10 rounded-full bg-black/55 border border-white/15 flex items-center justify-center cursor-pointer"
                    >
                      <SwitchCamera className="w-4.5 h-4.5" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Live Full-Screen Camera Viewport */}
            <div className="relative flex-1 flex items-center justify-center overflow-hidden">
              {capturedPreviewUrl ? (
                <img src={capturedPreviewUrl} alt="" className="w-full h-full object-contain bg-black" />
              ) : cameraError ? (
                <div className="px-6 text-center space-y-4">
                  <CameraShutter2026Icon className="w-12 h-12 mx-auto" />
                  <p className="text-sm text-[#FCA5A5]">{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      const targetMode = cameraMode;
                      closeFullScreenCamera();
                      if (targetMode === 'cover') fileCoverRef.current?.click();
                      else fileAvatarRef.current?.click();
                    }}
                    className="px-5 py-2.5 rounded-full bg-white text-black text-xs font-bold cursor-pointer"
                  >
                    اختيار من الجهاز بدلًا من الكاميرا
                  </button>
                </div>
              ) : (
                <>
                  <video
                    ref={camVideoRef}
                    autoPlay
                    playsInline
                    muted
                    style={{ transform: cameraMirrored ? 'scaleX(-1)' : 'none' }}
                    className="w-full h-full object-contain bg-black"
                  />
                  {/* Framing Guide Overlay */}
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    {cameraMode === 'avatar' ? (
                      <div className="w-64 h-64 sm:w-72 sm:h-72 rounded-full border-2 border-white/75 shadow-[0_0_0_9999px_rgba(0,0,0,0.42)]" />
                    ) : (
                      <div className="w-[88%] max-w-[520px] aspect-[16/7] rounded-2xl border-2 border-white/75 shadow-[0_0_0_9999px_rgba(0,0,0,0.42)]" />
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Floating Camera Bottom Shutter Bar */}
            <div
              style={{ paddingBottom: 'max(22px, calc(env(safe-area-inset-bottom) + 12px))' }}
              className="relative z-20 px-6 pt-4 bg-gradient-to-t from-black/85 to-transparent flex items-center justify-center gap-6"
            >
              {capturedPreviewUrl ? (
                <>
                  <button
                    type="button"
                    onClick={() => void startFullScreenCamera(cameraMode, cameraFacing)}
                    className="h-11 px-5 rounded-full bg-white/15 text-xs font-bold text-white flex items-center gap-2 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>إعادة الالتقاط</span>
                  </button>
                  <button
                    type="button"
                    disabled={uploadingCover}
                    onClick={() => void confirmCapturedFrame()}
                    className="h-11 px-7 rounded-full lm-blend-btn lm-blend-cyan text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    <span>{uploadingCover ? 'جارٍ الحفظ...' : 'اعتماد الصورة'}</span>
                  </button>
                </>
              ) : (
                !cameraError && (
                  <button
                    type="button"
                    onClick={snapCameraFrame}
                    aria-label="التقاط"
                    className="w-[74px] h-[74px] rounded-full border-4 border-white flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
                  >
                    <span className="w-[56px] h-[56px] rounded-full bg-white flex items-center justify-center text-black">
                      <CameraShutter2026Icon className="w-7 h-7" />
                    </span>
                  </button>
                )
              )}
            </div>
          </div>,
          document.body
        )}
    </>,
    document.body
  );
}
