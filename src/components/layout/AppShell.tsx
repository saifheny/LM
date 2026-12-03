import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  SlidersHorizontal,
  LogOut,
  Plus,
  Paperclip,
  LayoutGrid,
  PanelRightClose,
  PanelLeftClose,
  CheckCheck,
  User,
  Download,
  Share2,
  ArrowRight,
  ArrowLeft,
  Globe,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  ShieldBan,
  Smartphone,
  KeyRound,
  Lock,
  EyeOff,
  Contrast,
  Sparkles,
  ArrowUp,
  RotateCw,
} from 'lucide-react';
import { Lang, NavTab, NotificationItem, UserProfile } from '../../types';
import { LmBrandMark, UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { CloseOrbButton, StudioModalOverlay } from '../shared/ModalChrome2026';
import { ScenicThemeToggle } from '../shared/ScenicThemeToggle';
import {
  NavCommunityIcon,
  NavPulseIcon,
  NavLiveIcon,
  NavChatIcon,
  NavAiIcon,
  NavBellIcon,
} from '../shared/Icons2026Pro';
import { useBackLayer, useLayout } from '../../context/LayoutContext';
import { api, apiGet, apiPost } from '../../lib/api';
import { t } from '../../lib/i18n';
import { formatRelativeTime, useRelativeTimeTick } from '../../lib/time';

interface AppShellProps {
  user: UserProfile;
  allUsers: UserProfile[];
  activeTab: NavTab;
  onSelectTab: (t: NavTab) => void;
  lang: Lang;
  onToggleLang: () => void;
  wsOnline: boolean;
  onSwitchUser: (u: UserProfile) => void;
  onOpenProfile: (userId: string) => void;
  notifications: NotificationItem[];
  unreadNotifications: number;
  onMarkNotificationsRead: (id?: string) => void;
  onOpenNotification: (n: NotificationItem) => void;
  onShareApp?: () => void;
  onLogout: () => void;
  scrollResetKey?: string;
  children: React.ReactNode;
}

export const NAV_ITEMS: Array<{
  id: NavTab;
  ar: string;
  en: string;
  icon: React.ComponentType<{ active?: boolean; className?: string }>;
  liveDot?: boolean;
  activePill: string;
  activeBar: string;
}> = [
  {
    id: 'social',
    ar: 'المجتمع',
    en: 'Feed',
    icon: NavCommunityIcon,
    activePill: 'bg-gradient-to-l from-[#F59E0B]/15 to-[#FB7185]/10 border border-[#F59E0B]/28 text-white font-semibold',
    activeBar: 'bg-gradient-to-r from-[#F59E0B] to-[#FB7185]',
  },
  {
    id: 'videos',
    ar: 'نبض',
    en: 'Pulse',
    icon: NavPulseIcon,
    activePill: 'bg-gradient-to-l from-[#FF2D55]/16 to-[#FB7185]/10 border border-[#FF2D55]/28 text-white font-semibold',
    activeBar: 'bg-gradient-to-r from-[#FF2D55] to-[#FB7185]',
  },
  {
    id: 'live',
    ar: 'مباشر',
    en: 'Live',
    icon: NavLiveIcon,
    liveDot: true,
    activePill: 'bg-gradient-to-l from-[#EF4444]/16 to-[#F97316]/10 border border-[#EF4444]/28 text-white font-semibold',
    activeBar: 'bg-gradient-to-r from-[#EF4444] to-[#F97316]',
  },
  {
    id: 'chat',
    ar: 'الدردشة',
    en: 'Chat',
    icon: NavChatIcon,
    activePill: 'bg-gradient-to-l from-[#10B981]/16 to-[#34D399]/10 border border-[#10B981]/28 text-white font-semibold',
    activeBar: 'bg-gradient-to-r from-[#10B981] to-[#34D399]',
  },
  {
    id: 'ai',
    ar: 'LM AI',
    en: 'LM AI',
    icon: NavAiIcon,
    activePill: 'bg-gradient-to-l from-[#FDE68A]/14 to-white/[0.06] border border-[#FDE68A]/26 text-white font-semibold',
    activeBar: 'bg-gradient-to-r from-[#FDE68A] to-white',
  },
];

/**
 * Responsive Split-Action Orb beside Floating Composers:
 * - On LAPTOP / DESKTOP (md+): Direct single Paperclip button (only if onAttach is provided; hidden if not needed!)
 * - On MOBILE (< md): Tactile + Orb that splits upward smoothly into 2 ascending pills:
 *     1) إرفاق ملف (Attach)
 *     2) الشريط السفلي (Opens full-width pitch-black-edged Bottom Dock — NO X button!)
 */
export function SplitComposerOrb({
  onAttach,
  showNavOption = true,
  directDockMode = false,
  transparent = false,
}: {
  onAttach?: () => void;
  showNavOption?: boolean;
  directDockMode?: boolean;
  transparent?: boolean;
}) {
  const { composerFocused, setMobileNavExpanded, setBottomDockHidden } = useLayout();
  const [splitOpen, setSplitOpen] = useState(false);

  useEffect(() => {
    if (composerFocused) setSplitOpen(false);
  }, [composerFocused]);

  // Direct Bottom-Dock button mode (Used in Live so users tap the Bottom Dock icon directly instead of "+")
  if (directDockMode) {
    return (
      <AnimatePresence initial={false}>
        {!composerFocused && (
          <motion.button
            key="direct-dock-orb"
            type="button"
            initial={{ opacity: 0, width: 0, scale: 0.82 }}
            animate={{ opacity: 1, width: 46, scale: 1 }}
            exit={{ opacity: 0, width: 0, scale: 0.82 }}
            transition={{ duration: 0.26, ease: [0.32, 0.72, 0, 1] }}
            onClick={e => {
              e.stopPropagation();
              setBottomDockHidden(false);
              setMobileNavExpanded(true);
            }}
            aria-label="الشريط السفلي"
            title="الشريط السفلي"
            className={`md:hidden w-[46px] h-[46px] rounded-full flex items-center justify-center shrink-0 cursor-pointer active:scale-90 transition-all duration-200 ${
              transparent
                ? 'bg-transparent border border-white/[0.2] text-white/75 hover:text-white'
                : 'bg-[#17212B]/96 backdrop-blur-xl border border-[#94B3D6]/[0.24] text-white shadow-lg'
            }`}
          >
            <LayoutGrid className="w-[19px] h-[19px]" strokeWidth={1.9} />
          </motion.button>
        )}
      </AnimatePresence>
    );
  }

  return (
    <>
      {/* LAPTOP / DESKTOP: Direct Clean Paperclip Button ONLY (No + menu clutter!) */}
      {onAttach && (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            onAttach();
          }}
          title="إرفاق ملف"
          className="hidden md:flex w-[48px] h-[48px] rounded-full bg-[#17212B]/94 backdrop-blur-xl border border-[#94B3D6]/[0.16] text-[#96A7BC] hover:text-white hover:border-[#94B3D6]/30 items-center justify-center cursor-pointer shrink-0 transition-colors"
        >
          <Paperclip className="w-[19px] h-[19px]" strokeWidth={1.85} />
        </button>
      )}

      {/* MOBILE: Ascending 2-Choice Split Orb (Collapses smoothly when typing!) */}
      <AnimatePresence initial={false}>
        {!composerFocused && (
          <motion.div
            key="split-orb-mobile"
            initial={{ opacity: 0, width: 0, scale: 0.82 }}
            animate={{ opacity: 1, width: 'auto', scale: 1 }}
            exit={{ opacity: 0, width: 0, scale: 0.82 }}
            transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
            className="md:hidden relative shrink-0"
          >
            <AnimatePresence>
              {splitOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 16, scale: 0.8 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 12, scale: 0.8 }}
                  transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                  onClick={e => e.stopPropagation()}
                  className="absolute bottom-[58px] start-0 z-40 flex flex-col gap-2 items-start"
                >
                  {onAttach && (
                    <motion.button
                      type="button"
                      initial={{ opacity: 0, y: 14, scale: 0.85 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ delay: 0.03, duration: 0.25, ease: [0.32, 0.72, 0, 1] }}
                      onClick={() => {
                        setSplitOpen(false);
                        onAttach();
                      }}
                      className="h-10 px-4 rounded-full bg-[#09090C]/96 backdrop-blur-2xl border border-white/[0.15] text-xs font-medium text-[#F2F2F5] hover:bg-white hover:text-black flex items-center gap-2 whitespace-nowrap cursor-pointer shadow-2xl transition-colors"
                    >
                      <Paperclip className="w-3.5 h-3.5" />
                      <span>إرفاق ملف</span>
                    </motion.button>
                  )}

                  {showNavOption && (
                    <motion.button
                      type="button"
                      initial={{ opacity: 0, y: 20, scale: 0.85 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ delay: 0.07, duration: 0.25, ease: [0.32, 0.72, 0, 1] }}
                      onClick={() => {
                        setSplitOpen(false);
                        setBottomDockHidden(false);
                        setMobileNavExpanded(true);
                      }}
                      className="h-10 px-4 rounded-full bg-[#09090C]/96 backdrop-blur-2xl border border-white/[0.15] text-xs font-medium text-[#F2F2F5] hover:bg-white hover:text-black flex items-center gap-2 whitespace-nowrap cursor-pointer shadow-2xl transition-colors"
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      <span>الشريط السفلي</span>
                    </motion.button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setSplitOpen(v => !v);
              }}
              aria-label="خيارات"
              className={`w-[48px] h-[48px] rounded-full border transition-all duration-200 flex items-center justify-center cursor-pointer active:scale-95 ${
                splitOpen
                  ? 'border-white/35 text-white bg-[#1A1A22]'
                  : transparent
                    ? 'bg-transparent border-white/[0.16] text-white/75 hover:text-white'
                    : 'bg-[#0B0B0E]/95 backdrop-blur-2xl border-white/[0.13] text-[#D4D4D8] hover:text-white'
              }`}
            >
              <Plus className={`w-5 h-5 transition-transform duration-200 ${splitOpen ? 'rotate-45' : ''}`} strokeWidth={1.9} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

export function AppShell({
  user,
  allUsers,
  activeTab,
  onSelectTab,
  lang,
  onToggleLang,
  wsOnline,
  onSwitchUser,
  onOpenProfile,
  notifications,
  unreadNotifications,
  onMarkNotificationsRead,
  onOpenNotification,
  onShareApp,
  onLogout,
  scrollResetKey,
  children,
}: AppShellProps) {
  const {
    composerFocused,
    mobileNavExpanded,
    bottomDockHidden,
    chatInThread,
    setComposerFocused,
    setMobileNavExpanded,
    setBottomDockHidden,
  } = useLayout();

  // Auto-collapse Desktop Sidebar on Tablet / Compact viewports (< 1180px) unless explicitly toggled open!
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('lm_sidebar_collapsed');
      if (saved === '1') return true;
      if (typeof window !== 'undefined' && window.innerWidth < 1180) return true;
      return false;
    } catch {
      return false;
    }
  });
  const manualSidebarRef = useRef(false);

  useEffect(() => {
    const onResize = () => {
      if (manualSidebarRef.current) return;
      if (window.innerWidth >= 768 && window.innerWidth < 1180) {
        setSidebarCollapsed(true);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  function toggleSidebarCollapsed(next: boolean) {
    manualSidebarRef.current = true;
    setSidebarCollapsed(next);
    try {
      localStorage.setItem('lm_sidebar_collapsed', next ? '1' : '0');
    } catch {
      // ignore
    }
  }

  const [accountOpen, setAccountOpen] = useState(false);
  const [notifsOpen, setNotifsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchVisiblePosts, setSearchVisiblePosts] = useState(6);
  const [searchVisibleVideos, setSearchVisibleVideos] = useState(6);
  const [installPromptEvt, setInstallPromptEvt] = useState<{ prompt: () => Promise<void> } | null>(null);
  const [trustedDevices, setTrustedDevices] = useState<
    Array<{ deviceId: string; deviceName: string; screenInfo: string; lastIp: string; isCurrent: boolean; lastSeenAt: string }>
  >([]);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [passwordSavedMsg, setPasswordSavedMsg] = useState('');
  const [appTheme, setAppTheme] = useState<'dark' | 'oled'>(() => {
    try {
      const saved = localStorage.getItem('lm_app_theme');
      if (saved === 'oled' || saved === 'dark') return saved;
    } catch {
      // ignore
    }
    return 'dark';
  });
  const [isPrivateAcc, setIsPrivateAcc] = useState(Boolean(user.isPrivate));
  const [hideOnlineAcc, setHideOnlineAcc] = useState(Boolean(user.hideOnline));
  const [blockedUsersList, setBlockedUsersList] = useState<
    Array<{ id: string; username: string; displayName: string; avatarInitials: string; avatarUrl: string | null }>
  >([]);

  useEffect(() => {
    document.documentElement.dataset.theme = appTheme;
    try {
      localStorage.setItem('lm_app_theme', appTheme);
    } catch {
      // ignore
    }
  }, [appTheme]);

  useEffect(() => {
    setIsPrivateAcc(Boolean(user.isPrivate));
    setHideOnlineAcc(Boolean(user.hideOnline));
  }, [user.id, user.isPrivate, user.hideOnline]);

  useEffect(() => {
    if (!accountOpen) return;
    setPasswordSavedMsg('');
    apiGet<{
      ok: boolean;
      devices: Array<{ deviceId: string; deviceName: string; screenInfo: string; lastIp: string; isCurrent: boolean; lastSeenAt: string }>;
    }>('/api/auth/devices')
      .then(r => setTrustedDevices(r.devices || []))
      .catch(() => {});
    apiGet<{
      ok: boolean;
      blockedUsers: Array<{ id: string; username: string; displayName: string; avatarInitials: string; avatarUrl: string | null }>;
    }>(`/api/users/${user.id}/blocks`)
      .then(r => setBlockedUsersList(r.blockedUsers || []))
      .catch(() => {});
  }, [accountOpen, user.id]);

  async function togglePrivacyFlag(field: 'isPrivate' | 'hideOnline', nextVal: boolean) {
    if (field === 'isPrivate') setIsPrivateAcc(nextVal);
    else setHideOnlineAcc(nextVal);
    try {
      const res = await api<{ ok: boolean; user?: UserProfile }>(`/api/users/${user.id}/privacy`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: nextVal }),
      });
      if (res.user) onSwitchUser(res.user);
    } catch {
      // revert silently if failed
    }
  }

  async function unblockUserFromHub(blockedId: string) {
    setBlockedUsersList(prev => prev.filter(b => b.id !== blockedId));
    try {
      await api(`/api/users/${blockedId}/block?blockerId=${encodeURIComponent(user.id)}`, { method: 'DELETE' });
    } catch {
      // ignore
    }
  }

  async function handleSaveAccountPassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPasswordInput.trim().length < 4) return;
    try {
      await apiPost('/api/auth/set-password', { password: newPasswordInput.trim() });
      setNewPasswordInput('');
      setPasswordSavedMsg(lang === 'en' ? 'Password saved securely!' : 'تم حفظ كلمة المرور بأمان');
      setTimeout(() => setPasswordSavedMsg(''), 3000);
    } catch {
      setPasswordSavedMsg(lang === 'en' ? 'Could not save password' : 'تعذر حفظ كلمة المرور');
    }
  }

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvt(e as unknown as { prompt: () => Promise<void> });
    };
    const onInstalled = () => setInstallPromptEvt(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  const [searchQ, setSearchQ] = useState('');
  const [searchRes, setSearchRes] = useState<{
    users: UserProfile[];
    posts: Array<Record<string, unknown>>;
    videos: Array<Record<string, unknown>>;
    groups: Array<Record<string, unknown>>;
  } | null>(null);

  const mainRef = useRef<HTMLElement | null>(null);
  const lastScrollTopRef = useRef(0);
  const scrollAccumRef = useRef(0);
  const lastScrollDirRef = useRef<1 | -1 | 0>(0);

  useEffect(() => {
    setComposerFocused(false);
    setMobileNavExpanded(false);
    setBottomDockHidden(false);
  }, [activeTab, setComposerFocused, setMobileNavExpanded, setBottomDockHidden]);

  useLayoutEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
  }, [activeTab, scrollResetKey]);

  useBackLayer(accountOpen, 'shell_account', () => setAccountOpen(false));
  useBackLayer(searchOpen, 'shell_search', () => setSearchOpen(false));
  useBackLayer(notifsOpen, 'shell_notifs', () => setNotifsOpen(false));
  useRelativeTimeTick(30_000);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(v => !v);
      }
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setAccountOpen(false);
        setNotifsOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const t = setTimeout(() => {
      apiGet<{
        ok: boolean;
        users: UserProfile[];
        posts: Array<Record<string, unknown>>;
        videos: Array<Record<string, unknown>>;
        groups: Array<Record<string, unknown>>;
      }>(`/api/search?q=${encodeURIComponent(searchQ)}`)
        .then(d => setSearchRes(d))
        .catch(() => {});
    }, 150);
    return () => clearTimeout(t);
  }, [searchQ, searchOpen]);

  function handleMainScroll(e: React.UIEvent<HTMLElement>) {
    const top = e.currentTarget.scrollTop;
    const delta = top - lastScrollTopRef.current;
    lastScrollTopRef.current = top;
    setMainScrolledDeep(top > 420);

    if (top <= 24) {
      scrollAccumRef.current = 0;
      lastScrollDirRef.current = 0;
      if (bottomDockHidden) setBottomDockHidden(false);
      return;
    }

    if (Math.abs(delta) < 0.5) return;
    const dir: 1 | -1 = delta > 0 ? 1 : -1;
    if (dir !== lastScrollDirRef.current) {
      lastScrollDirRef.current = dir;
      scrollAccumRef.current = 0;
    }
    scrollAccumRef.current += Math.abs(delta);

    // Reveal bottom bar INSTANTLY on gentle upward scroll (>= 10px cumulative), hide cleanly on downward scroll (>= 30px)
    // Only auto-hide on scrollable feed tabs (social/profile/settings), never lock out Live/Chat/AI
    if (activeTab === 'live' || activeTab === 'chat' || activeTab === 'ai' || activeTab === 'videos') {
      if (bottomDockHidden) setBottomDockHidden(false);
      return;
    }
    if (dir === -1 && scrollAccumRef.current >= 10) {
      if (bottomDockHidden) setBottomDockHidden(false);
      scrollAccumRef.current = 0;
    } else if (dir === 1 && scrollAccumRef.current >= 30) {
      if (!bottomDockHidden) setBottomDockHidden(true);
      scrollAccumRef.current = 0;
    }
  }

  const isComposerManagedView =
    activeTab === 'ai' ||
    (activeTab === 'chat' && chatInThread) ||
    activeTab === 'live';

  const shouldRenderMobileBottomDock =
    (!composerFocused || activeTab === 'live') && (!isComposerManagedView || mobileNavExpanded);

  const isFullHeightViewport = activeTab === 'videos' || activeTab === 'live' || activeTab === 'chat' || activeTab === 'ai';
  const CollapseIcon = lang === 'ar' ? PanelRightClose : PanelLeftClose;

  const [mainScrolledDeep, setMainScrolledDeep] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const pullTouchStartRef = useRef<{ x: number; y: number } | null>(null);

  function handleMainTouchStart(e: React.TouchEvent<HTMLElement>) {
    if (isFullHeightViewport || pullRefreshing) return;
    const el = mainRef.current;
    if (!el || el.scrollTop > 1 || e.touches.length !== 1) {
      pullTouchStartRef.current = null;
      return;
    }
    pullTouchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }

  function handleMainTouchMove(e: React.TouchEvent<HTMLElement>) {
    const start = pullTouchStartRef.current;
    if (!start || isFullHeightViewport || pullRefreshing || e.touches.length !== 1) return;
    const el = mainRef.current;
    if (!el || el.scrollTop > 1) {
      pullTouchStartRef.current = null;
      if (pullDistance > 0) setPullDistance(0);
      return;
    }
    const dx = Math.abs(e.touches[0].clientX - start.x);
    const dy = e.touches[0].clientY - start.y;
    if (dx > dy && dy < 18) {
      pullTouchStartRef.current = null;
      if (pullDistance > 0) setPullDistance(0);
      return;
    }
    if (dy > 8) {
      setPullDistance(Math.min(76, Math.round((dy - 8) * 0.45)));
    } else if (pullDistance > 0) {
      setPullDistance(0);
    }
  }

  function handleMainTouchEnd() {
    pullTouchStartRef.current = null;
    if (pullDistance >= 46 && !pullRefreshing) {
      setPullRefreshing(true);
      setPullDistance(50);
      window.dispatchEvent(new CustomEvent('lm:pull-refresh', { detail: { tab: activeTab } }));
      window.setTimeout(() => {
        setPullRefreshing(false);
        setPullDistance(0);
      }, 650);
    } else if (pullDistance > 0) {
      setPullDistance(0);
    }
  }

  function scrollMainToTop() {
    mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    setBottomDockHidden(false);
  }

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="h-[var(--lm-vv-h,100%)] max-h-[var(--lm-vv-h,100%)] w-full bg-[#121212] text-[#F1F1F2] overflow-hidden flex select-none"
    >
      {/* DESKTOP / LAPTOP SEAMLESS INTEGRATED SIDEBAR (Blends organically into #121212 canvas — ZERO boxed wall!) */}
      <aside
        style={{ contain: 'layout style' }}
        className={`hidden md:flex flex-col justify-between shrink-0 h-full bg-[#121212] py-5 px-3 z-30 overflow-hidden transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[224px]'
        }`}
      >
        <div className="space-y-4">
          {/* Top Brand + Collapse/Expand Toggle */}
          <div className={`flex items-center h-10 ${sidebarCollapsed ? 'justify-center' : 'justify-between px-1.5'}`}>
            <button
              type="button"
              onClick={() => {
                if (sidebarCollapsed) toggleSidebarCollapsed(false);
                else onSelectTab('social');
              }}
              title={sidebarCollapsed ? 'توسيع القائمة' : 'LM'}
              className="flex items-center gap-2.5 cursor-pointer group shrink-0"
            >
              <LmBrandMark size={34} />
              {!sidebarCollapsed && (
                <span className="text-[16px] font-semibold tracking-tight text-white">LM</span>
              )}
            </button>

            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={() => toggleSidebarCollapsed(true)}
                title="تصغير القائمة"
                className="w-8 h-8 rounded-xl hover:bg-white/[0.07] text-[#7A7A85] hover:text-white flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                <CollapseIcon className="w-[18px] h-[18px]" strokeWidth={1.8} />
              </button>
            )}
          </div>

          <nav className="space-y-1">
            {NAV_ITEMS.map(item => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  title={lang === 'ar' ? item.ar : item.en}
                  className={`w-full h-11 rounded-2xl flex items-center transition-colors cursor-pointer ${
                    sidebarCollapsed ? 'justify-center px-0' : 'gap-3.5 px-3'
                  } text-[14px] ${
                    active
                      ? item.activePill
                      : 'border border-transparent text-[#8E8E93] hover:text-white hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="relative flex items-center justify-center shrink-0">
                    <Icon active={active} className="w-[21px] h-[21px]" />
                    {item.liveDot && (
                      <span className="absolute -top-0.5 -end-0.5 w-1.5 h-1.5 rounded-full bg-[#EF4444]" />
                    )}
                  </span>
                  {!sidebarCollapsed && <span className="truncate">{lang === 'ar' ? item.ar : item.en}</span>}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              title={lang === 'ar' ? 'بحث' : 'Search'}
              className={`w-full h-11 rounded-2xl flex items-center text-[14px] text-[#8E8E93] hover:text-white hover:bg-white/[0.04] transition-colors cursor-pointer ${
                sidebarCollapsed ? 'justify-center px-0' : 'gap-3.5 px-3'
              }`}
            >
              <Search className="w-[20px] h-[20px] shrink-0" strokeWidth={1.75} />
              {!sidebarCollapsed && <span className="truncate">{lang === 'ar' ? 'بحث' : 'Search'}</span>}
            </button>

            <button
              type="button"
              onClick={() => setNotifsOpen(v => !v)}
              title={lang === 'ar' ? 'الإشعارات' : 'Notifications'}
              className={`w-full h-11 rounded-2xl flex items-center text-[14px] transition-colors cursor-pointer ${
                sidebarCollapsed ? 'justify-center px-0' : 'gap-3.5 px-3'
              } ${
                notifsOpen ? 'bg-white/[0.11] text-white font-semibold' : 'text-[#8E8E93] hover:text-white hover:bg-white/[0.04]'
              }`}
            >
              <span className="relative flex items-center justify-center shrink-0">
                <NavBellIcon active={notifsOpen || unreadNotifications > 0} className="w-[20px] h-[20px]" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -end-1 min-w-[14px] h-[14px] px-1 rounded-full bg-gradient-to-tr from-[#EF4444] to-[#F97316] text-white text-[9px] font-mono-num font-bold flex items-center justify-center">
                    {unreadNotifications > 9 ? '9+' : unreadNotifications}
                  </span>
                )}
              </span>
              {!sidebarCollapsed && (
                <span className="truncate flex-1 text-start">{lang === 'ar' ? 'الإشعارات' : 'Notifications'}</span>
              )}
            </button>
          </nav>
        </div>

        <div className="space-y-1.5">
          {onShareApp && (
            <button
              type="button"
              onClick={onShareApp}
              title={lang === 'ar' ? 'مشاركة التطبيق' : 'Share LM'}
              className={`w-full h-10 rounded-2xl flex items-center text-[13.5px] text-[#8E8E93] hover:text-white hover:bg-white/[0.04] transition-colors cursor-pointer ${
                sidebarCollapsed ? 'justify-center px-0' : 'gap-3.5 px-3'
              }`}
            >
              <Share2 className="w-[18px] h-[18px] shrink-0" strokeWidth={1.8} />
              {!sidebarCollapsed && <span className="truncate">{lang === 'ar' ? 'مشاركة التطبيق' : 'Share App'}</span>}
            </button>
          )}

          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            title="API Hub"
            className={`w-full h-10 rounded-2xl flex items-center text-[13.5px] transition-colors cursor-pointer ${
              sidebarCollapsed ? 'justify-center px-0' : 'gap-3.5 px-3'
            } ${
              activeTab === 'settings'
                ? 'bg-white/[0.11] text-white font-semibold'
                : 'text-[#8E8E93] hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            <SlidersHorizontal className="w-[18px] h-[18px] shrink-0" strokeWidth={1.8} />
            {!sidebarCollapsed && <span className="truncate">API Hub</span>}
          </button>

          <div className={`flex items-center gap-1 ${sidebarCollapsed ? 'justify-center' : ''}`}>
            <button
              type="button"
              onClick={() => onOpenProfile(user.id)}
              title="الملف الشخصي"
              className={`flex-1 min-w-0 p-2 rounded-2xl flex items-center cursor-pointer transition-colors text-start ${
                sidebarCollapsed ? 'justify-center' : 'gap-2.5'
              } ${activeTab === 'profile' ? 'bg-white/[0.11]' : 'hover:bg-white/[0.05]'}`}
            >
              <UserAvatar initials={user.avatarInitials} avatarUrl={user.avatarUrl} size={34} online={wsOnline} />
              {!sidebarCollapsed && (
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white truncate">{user.displayName}</div>
  
                </div>
              )}
            </button>

            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setAccountOpen(true)}
                title="الحسابات والإعدادات"
                className="w-8 h-8 rounded-xl hover:bg-white/[0.07] text-[#7A7A85] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <User className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Stage */}
      <main
        ref={mainRef}
        onScroll={handleMainScroll}
        onTouchStart={handleMainTouchStart}
        onTouchMove={handleMainTouchMove}
        onTouchEnd={handleMainTouchEnd}
        onTouchCancel={handleMainTouchEnd}
        className={`flex-1 min-w-0 h-full max-w-full relative overflow-x-hidden ${
          activeTab === 'videos' || activeTab === 'live' ? 'bg-black' : 'bg-[#121212]'
        } ${
          isFullHeightViewport
            ? 'overflow-hidden'
            : 'overflow-y-auto pb-[calc(96px+env(safe-area-inset-bottom))] md:pb-24'
        }`}
      >
        {(pullDistance > 8 || pullRefreshing) && !isFullHeightViewport && (
          <div
            style={{
              transform: `translate3d(-50%, ${Math.max(8, pullDistance - 24)}px, 0)`,
              opacity: Math.min(1, pullDistance / 36),
            }}
            className="pointer-events-none fixed top-2 left-1/2 z-50 px-3 py-1.5 rounded-full bg-[#191922]/95 border border-white/[0.14] text-white shadow-xl flex items-center gap-2 text-xs font-semibold"
          >
            <RotateCw className={`w-3.5 h-3.5 text-[#25F4EE] ${pullRefreshing ? 'animate-spin' : ''}`} />
            <span>{pullRefreshing ? (lang === 'en' ? 'Refreshing...' : 'جارٍ التحديث...') : pullDistance >= 46 ? (lang === 'en' ? 'Release to refresh' : 'اترك للتحديث') : (lang === 'en' ? 'Pull to refresh' : 'اسحب للتحديث')}</span>
          </div>
        )}
        {children}
      </main>

      {/* Community Scroll-to-Top Floating Orb (Tucked cleanly at corner — NEVER overlaps last post actions!) */}
      <AnimatePresence>
        {activeTab === 'social' && !composerFocused && (bottomDockHidden || mainScrolledDeep) && (
          <motion.button
            key="community-scroll-top"
            type="button"
            initial={{ opacity: 0, y: 18, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.92 }}
            transition={{ duration: 0.18 }}
            onClick={scrollMainToTop}
            style={{
              bottom: 'max(18px, calc(env(safe-area-inset-bottom) + 14px))',
            }}
            title={lang === 'en' ? 'Back to top' : 'الرجوع للأعلى'}
            className={`fixed end-4 sm:end-7 z-40 h-10 w-10 sm:w-auto sm:px-3.5 rounded-full bg-[#17171F]/95 hover:bg-[#1E1E28] border border-white/[0.14] text-white shadow-xl items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer ${
              !bottomDockHidden ? 'hidden md:flex' : 'flex'
            }`}
          >
            <ArrowUp className="w-4 h-4 text-[#25F4EE]" />
            <span className="hidden sm:inline">{lang === 'en' ? 'Back to top' : 'الرجوع للأعلى'}</span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* 2026 FLOATING PILL + DETACHED CTA BOTTOM DOCK (Safe-Area Lifted, Active Pill Label + Icon-Only Rest) */}
      <AnimatePresence>
        {shouldRenderMobileBottomDock && (
          <motion.nav
            key="mobile-bottom-sheet-dock"
            style={{
              paddingBottom: 'max(14px, calc(env(safe-area-inset-bottom) + 8px))',
              willChange: 'transform, opacity',
            }}
            initial={{ y: 24, scale: 0.9, opacity: 0, filter: 'blur(6px)' }}
            animate={
              bottomDockHidden && !isComposerManagedView
                ? {
                    y: 22,
                    scale: 0.88,
                    opacity: 0,
                    filter: 'blur(6px)',
                    pointerEvents: 'none' as const,
                  }
                : {
                    y: 0,
                    scale: 1,
                    opacity: 1,
                    filter: 'blur(0px)',
                    pointerEvents: 'auto' as const,
                  }
            }
            exit={{ y: 22, scale: 0.88, opacity: 0, filter: 'blur(6px)' }}
            transition={{ type: 'spring', stiffness: 360, damping: 30, mass: 0.78 }}
            onClick={e => e.stopPropagation()}
            className="lm-mobile-dock md:hidden pointer-events-none fixed bottom-0 inset-x-0 z-40 px-2 pt-2 max-w-full overflow-hidden"
          >
            <div className="mx-auto flex items-center justify-center gap-1.5 w-full max-w-[364px]">
              {/* Main Floating Navigation Capsule (Silky Balanced Pill Motion & Centered Icons) */}
              <div
                className={`pointer-events-auto h-[46px] max-w-[calc(100%-52px)] flex items-center gap-0.5 px-1.5 rounded-full backdrop-blur-2xl border shadow-[0_10px_28px_rgba(0,0,0,0.55)] overflow-hidden transition-colors duration-300 ${
                  appTheme === 'oled'
                    ? 'bg-[#121318]/92 border-white/[0.14]'
                    : 'bg-[#191B23]/92 border-white/[0.13]'
                }`}
              >
                {NAV_ITEMS.map(item => {
                  const Icon = item.icon;
                  const active = activeTab === item.id && !accountOpen;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectTab(item.id);
                        setAccountOpen(false);
                        setMobileNavExpanded(false);
                      }}
                      aria-label={lang === 'ar' ? item.ar : item.en}
                      title={lang === 'ar' ? item.ar : item.en}
                      className={`relative flex items-center justify-center rounded-full transition-all duration-300 cursor-pointer shrink-0 ${
                        active
                          ? 'h-[36px] px-2.5 gap-1.5 text-white'
                          : 'w-[34px] h-[34px] text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="dock-active-pill"
                          transition={{ type: 'spring', stiffness: 280, damping: 28, mass: 0.88 }}
                          className="absolute inset-0 rounded-full bg-white/[0.14] border border-white/[0.14]"
                        />
                      )}
                      <span className="relative z-10 w-[18px] h-[18px] flex items-center justify-center shrink-0">
                        <Icon active={active} className="w-[17px] h-[17px]" />
                        {item.liveDot && (
                          <span className="absolute -top-0.5 -end-1 w-1.5 h-1.5 rounded-full bg-[#EF4444]" />
                        )}
                      </span>
                      {active && (
                        <motion.span
                          initial={{ opacity: 0, scale: 0.92 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ duration: 0.24 }}
                          className="relative z-10 text-[10.5px] font-bold leading-none whitespace-nowrap truncate max-w-[64px]"
                        >
                          {lang === 'ar' ? item.ar : item.en}
                        </motion.span>
                      )}
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => setAccountOpen(true)}
                  aria-label={lang === 'ar' ? 'حسابي' : 'Me'}
                  title={lang === 'ar' ? 'حسابي' : 'Me'}
                  className={`relative flex items-center justify-center rounded-full transition-all duration-300 cursor-pointer shrink-0 ${
                    accountOpen ? 'h-[36px] px-2.5 gap-1.5 text-white' : 'w-[34px] h-[34px] text-[#8A8A96] hover:text-white'
                  }`}
                >
                  {accountOpen && (
                    <motion.span
                      layoutId="dock-active-pill"
                      transition={{ type: 'spring', stiffness: 280, damping: 28, mass: 0.88 }}
                      className="absolute inset-0 rounded-full bg-white/[0.14] border border-white/[0.14]"
                    />
                  )}
                  <span className="relative z-10 w-[20px] h-[20px] grid place-items-center leading-none shrink-0">
                    <UserAvatar initials={user.avatarInitials} avatarUrl={user.avatarUrl} size={20} />
                    {unreadNotifications > 0 && (
                      <span className="absolute -top-0.5 -end-0.5 w-2 h-2 rounded-full bg-gradient-to-tr from-[#EF4444] to-[#F97316] border border-black" />
                    )}
                  </span>
                  {accountOpen && (
                    <motion.span
                      initial={{ opacity: 0, scale: 0.92 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.24 }}
                      className="relative z-10 text-[10.5px] font-bold leading-none whitespace-nowrap truncate max-w-[54px]"
                    >
                      {lang === 'ar' ? 'حسابي' : 'Me'}
                    </motion.span>
                  )}
                </button>
              </div>

              {/* Detached Matte Circular Quick-Create CTA Orb (ZERO Neon Glow!) */}
              <motion.button
                type="button"
                whileTap={{ scale: 0.91 }}
                onClick={() => {
                  setAccountOpen(false);
                  if (activeTab === 'social') {
                    scrollMainToTop();
                  } else if (activeTab === 'settings') {
                    onSelectTab('social');
                  }
                  window.dispatchEvent(new CustomEvent('lm:quick-create', { detail: { tab: activeTab } }));
                }}
                aria-label={lang === 'ar' ? 'إنشاء سريع' : 'Quick Create'}
                title={
                  activeTab === 'videos'
                    ? 'إنشاء فيديو نبض'
                    : activeTab === 'live'
                    ? 'بدء بث مباشر'
                    : activeTab === 'chat'
                    ? 'محادثة جديدة'
                    : activeTab === 'ai'
                    ? 'محادثة LM AI جديدة'
                    : 'نشر منشور جديد'
                }
                className="pointer-events-auto w-[44px] h-[44px] rounded-full shrink-0 bg-[#272934] hover:bg-[#313443] border border-white/[0.16] text-white shadow-[0_6px_18px_rgba(0,0,0,0.45)] flex items-center justify-center cursor-pointer transition-colors"
              >
                <Plus className="w-[19px] h-[19px]" strokeWidth={2.1} />
              </motion.button>
            </div>
          </motion.nav>
        )}
      </AnimatePresence>

      {/* Bottom-dock corner orb moved inside Pulse right next to the Music icon for cleaner video HUD */}

      {/* 2026 Full-Screen Mobile Account Hub Page + Refined Desktop Account Sheet */}
      <AnimatePresence>
        {accountOpen && (
          <>
            {/* MOBILE FULL-SCREEN ACCOUNT HUB PAGE (With Sculpted Top Back Arrow!) */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 18 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              onClick={e => e.stopPropagation()}
              className="md:hidden fixed inset-0 z-[120] h-[var(--lm-vv-h,100dvh)] bg-[#121212] text-[#F1F1F2] flex flex-col overflow-hidden text-start"
            >
              {/* Floating Corner Navigation Controls (Zero Top Header Strip!) */}
              <div
                style={{ top: 'max(14px, calc(env(safe-area-inset-top) + 8px))' }}
                className="pointer-events-none absolute inset-x-4 z-20 flex items-center justify-between gap-3"
              >
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={() => setAccountOpen(false)}
                  aria-label={t(lang, 'back')}
                  className="pointer-events-auto h-10 px-3.5 rounded-full bg-[#181920]/82 backdrop-blur-xl border border-white/[0.14] text-white inline-flex items-center gap-2 cursor-pointer shadow-lg transition-colors"
                >
                  {lang === 'ar' ? <ArrowRight className="w-[17px] h-[17px]" /> : <ArrowLeft className="w-[17px] h-[17px]" />}
                  <span className="text-xs font-bold">{t(lang, 'account_hub')}</span>
                </motion.button>
                <div className="pointer-events-auto w-10 h-10 rounded-full bg-[#181920]/82 backdrop-blur-xl border border-white/[0.12] flex items-center justify-center shadow-lg">
                  <LmBrandMark size={24} />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-4 pt-20 pb-12 space-y-6">
                {/* Floating Profile Hero Row */}
                <button
                  type="button"
                  onClick={() => {
                    onOpenProfile(user.id);
                    setAccountOpen(false);
                  }}
                  className="w-full py-2 flex items-center gap-3.5 text-start cursor-pointer group"
                >
                  <UserAvatar initials={user.avatarInitials} avatarUrl={user.avatarUrl} size={58} online={wsOnline} />
                  <div className="flex-1 min-w-0">
                    <div className="text-base font-bold text-white flex items-center gap-1.5 truncate">
                      <span>{user.displayName}</span>
                      {user.verified && <VerifiedIcon />}
                    </div>
  
                    <div className="text-[11px] text-[#FBBF24] mt-0.5">{t(lang, 'my_profile')}</div>
                  </div>
                  {lang === 'ar' ? (
                    <ChevronLeft className="w-4 h-4 text-[#7A7A85]" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-[#7A7A85]" />
                  )}
                </button>

                {/* Primary Controls */}
                <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
                  <button
                    type="button"
                    onClick={() => {
                      setAccountOpen(false);
                      setNotifsOpen(true);
                    }}
                    className="w-full py-3.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-white/[0.02]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-9 h-9 rounded-full bg-white/[0.06] flex items-center justify-center">
                        <NavBellIcon active={unreadNotifications > 0} className="w-5 h-5" />
                      </span>
                      <span className="text-sm font-medium text-white">{t(lang, 'notifications')}</span>
                    </div>
                    {unreadNotifications > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-gradient-to-tr from-[#EF4444] to-[#F97316] text-white text-[11px] font-mono-num font-bold">
                        {unreadNotifications}
                      </span>
                    )}
                  </button>

                  {onShareApp && (
                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        onShareApp();
                      }}
                      className="w-full py-3.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-white/[0.02]"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-9 h-9 rounded-full bg-white/[0.06] text-[#E4E4E7] flex items-center justify-center">
                          <Share2 className="w-4 h-4" />
                        </span>
                        <span className="text-sm font-medium text-white">{t(lang, 'share_app')}</span>
                      </div>
                    </button>
                  )}

                  {installPromptEvt && (
                    <button
                      type="button"
                      onClick={async () => {
                        await installPromptEvt.prompt();
                        setInstallPromptEvt(null);
                        setAccountOpen(false);
                      }}
                      className="w-full py-3.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-white/[0.02]"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center">
                          <Download className="w-4 h-4" />
                        </span>
                        <span className="text-sm font-semibold text-white">{t(lang, 'install_app')}</span>
                      </div>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onToggleLang}
                    className="w-full py-3.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-white/[0.02]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-9 h-9 rounded-full bg-white/[0.06] text-[#34D399] flex items-center justify-center">
                        <Globe className="w-4 h-4" />
                      </span>
                      <span className="text-sm font-medium text-white">{t(lang, 'language')}</span>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-white/[0.08] text-xs font-medium text-[#E4E4E7]">
                      {t(lang, 'switch_lang_label')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onSelectTab('settings');
                      setAccountOpen(false);
                    }}
                    className="w-full py-3.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-white/[0.02]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-9 h-9 rounded-full bg-white/[0.06] text-[#FBBF24] flex items-center justify-center">
                        <SlidersHorizontal className="w-4 h-4" />
                      </span>
                      <span className="text-sm font-medium text-white">{t(lang, 'api_hub')}</span>
                    </div>
                  </button>
                </div>

                {/* Centered Scenic Dual-State Appearance Switch (Matte Dark | Pure OLED) */}
                <div className="space-y-3">
                  <div className="flex items-center justify-center gap-2 text-xs font-semibold text-[#8E8E93]">
                    <Contrast className="w-4 h-4 text-[#25F4EE]" />
                    <span>{lang === 'en' ? 'Appearance' : 'مظهر المنصة'}</span>
                  </div>
                  <div className="py-1 flex justify-center">
                    <ScenicThemeToggle theme={appTheme} lang={lang} onChange={setAppTheme} />
                  </div>
                </div>

                {/* Privacy Controls & Blocked Accounts Manager */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#8E8E93] px-1">
                    <Lock className="w-4 h-4 text-[#FBBF24]" />
                    <span>{lang === 'en' ? 'Privacy & Blocked Users' : 'الخصوصية والمحظورون'}</span>
                  </div>
                  <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] divide-y divide-white/[0.06]">
                    <button
                      type="button"
                      onClick={() => togglePrivacyFlag('isPrivate', !isPrivateAcc)}
                      className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-xs cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 text-white font-medium">
                        <Lock className="w-4 h-4 text-[#FBBF24]" />
                        <span>{lang === 'en' ? 'Private account' : 'حساب خاص'}</span>
                      </span>
                      <span
                        className={`w-10 h-5 rounded-full transition-colors p-0.5 flex items-center ${
                          isPrivateAcc ? 'bg-[#25F4EE] justify-end' : 'bg-white/[0.15] justify-start'
                        }`}
                      >
                        <span className="w-4 h-4 rounded-full bg-white block shadow" />
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePrivacyFlag('hideOnline', !hideOnlineAcc)}
                      className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-xs cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 text-white font-medium">
                        <EyeOff className="w-4 h-4 text-[#A1A1AA]" />
                        <span>{lang === 'en' ? 'Hide online status' : 'إخفاء حالة متصل الآن'}</span>
                      </span>
                      <span
                        className={`w-10 h-5 rounded-full transition-colors p-0.5 flex items-center ${
                          hideOnlineAcc ? 'bg-[#25F4EE] justify-end' : 'bg-white/[0.15] justify-start'
                        }`}
                      >
                        <span className="w-4 h-4 rounded-full bg-white block shadow" />
                      </span>
                    </button>
                    {blockedUsersList.length > 0 && (
                      <div className="p-3 space-y-2">
                        <div className="text-[11px] font-semibold text-[#FDA4AF] flex items-center gap-1.5">
                          <ShieldBan className="w-3.5 h-3.5" />
                          <span>{lang === 'en' ? `Blocked (${blockedUsersList.length})` : `المحظورون (${blockedUsersList.length})`}</span>
                        </div>
                        {blockedUsersList.map(bu => (
                          <div key={bu.id} className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <UserAvatar initials={bu.avatarInitials} avatarUrl={bu.avatarUrl} size={26} />
                              <span className="text-white truncate">{bu.displayName}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => unblockUserFromHub(bu.id)}
                              className="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-[11px] text-[#25F4EE] font-semibold cursor-pointer shrink-0"
                            >
                              {lang === 'en' ? 'Unblock' : 'فك الحظر'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Trusted Device Binding & Account Protection (ZERO unauthorized switching into other people's accounts!) */}
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#8E8E93] px-1">
                    <ShieldCheck className="w-4 h-4 text-[#34D399]" />
                    <span>{lang === 'en' ? 'Trusted Devices & Security' : 'حماية الحساب والأجهزة المرتبطة'}</span>
                  </div>

                  <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-3.5 space-y-2.5">
                    {trustedDevices.length > 0 ? (
                      trustedDevices.slice(0, 3).map(d => (
                        <div key={d.deviceId} className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Smartphone className="w-4 h-4 text-[#34D399] shrink-0" />
                            <div className="min-w-0">
                              <div className="font-medium text-white truncate">
                                {d.deviceName} {d.isCurrent ? (lang === 'en' ? '(This device)' : '(هذا الجهاز)') : ''}
                              </div>
                              <div className="text-[10.5px] text-[#7A7A85] font-mono-num truncate">
                                {d.lastIp} {d.screenInfo ? `· ${d.screenInfo}` : ''}
                              </div>
                            </div>
                          </div>
                          {d.isCurrent && (
                            <span className="px-2 py-0.5 rounded-full bg-[#34D399]/15 text-[#6EE7B7] text-[10px] font-semibold shrink-0">
                              {lang === 'en' ? 'Auto-login' : 'دخول تلقائي'}
                            </span>
                          )}
                        </div>
                      ))
                    ) : (
                      <div className="text-xs text-[#9E9EA8] flex items-center gap-2">
                        <Smartphone className="w-4 h-4 text-[#34D399]" />
                        <span>{lang === 'en' ? 'Your account is bound securely to this device.' : 'حسابك مربوط تلقائيًا بهذا الجهاز ولا يمكن لغيرك دخوله.'}</span>
                      </div>
                    )}

                    <form onSubmit={handleSaveAccountPassword} className="pt-2 border-t border-white/[0.07] flex items-center gap-2">
                      <KeyRound className="w-3.5 h-3.5 text-[#8E8E93] shrink-0" />
                      <input
                        type="password"
                        value={newPasswordInput}
                        onChange={e => setNewPasswordInput(e.target.value)}
                        placeholder={lang === 'en' ? 'Set password for another device...' : 'تعيين كلمة مرور للدخول من جهاز آخر...'}
                        className="flex-1 min-w-0 bg-transparent text-xs text-white placeholder:text-[#63636C] outline-none"
                      />
                      <button
                        type="submit"
                        disabled={newPasswordInput.trim().length < 4}
                        className="px-3 py-1 rounded-full bg-white text-black text-[11px] font-bold cursor-pointer disabled:opacity-35 shrink-0"
                      >
                        {lang === 'en' ? 'Save' : 'حفظ'}
                      </button>
                    </form>
                    {passwordSavedMsg && <div className="text-[11px] text-[#6EE7B7]">{passwordSavedMsg}</div>}
                  </div>
                </div>

                {/* Sign Out */}
                <button
                  type="button"
                  onClick={() => {
                    setAccountOpen(false);
                    onLogout();
                  }}
                  className="w-full py-3 rounded-2xl bg-[#EF4444]/10 border border-[#EF4444]/25 text-sm font-semibold text-[#F87171] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{t(lang, 'logout')}</span>
                </button>
              </div>
            </motion.div>

            {/* DESKTOP REFINED ACCOUNT MODAL */}
            <div className="hidden md:block">
              <StudioModalOverlay onClose={() => setAccountOpen(false)}>
                <div>
                  <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onOpenProfile(user.id);
                        setAccountOpen(false);
                      }}
                      className="flex items-center gap-2.5 min-w-0 text-start cursor-pointer group"
                    >
                      <UserAvatar initials={user.avatarInitials} avatarUrl={user.avatarUrl} size={38} online={wsOnline} />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white group-hover:underline flex items-center gap-1.5 truncate">
                          <span>{user.displayName}</span>
                          {user.verified && <VerifiedIcon />}
                        </div>
                      </div>
                    </button>
                    <CloseOrbButton onClick={() => setAccountOpen(false)} />
                  </div>

                  <div className="px-4 py-3 border-b border-white/[0.08] flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onOpenProfile(user.id);
                        setAccountOpen(false);
                      }}
                      className="flex-1 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <User className="w-3.5 h-3.5 text-[#FBBF24]" />
                      <span>{t(lang, 'my_profile')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        setNotifsOpen(true);
                      }}
                      className="flex-1 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer relative"
                    >
                      <NavBellIcon active={unreadNotifications > 0} className="w-4 h-4" />
                      <span>{t(lang, 'notifications')}</span>
                      {unreadNotifications > 0 && (
                        <span className="px-1.5 py-0.2 rounded-full bg-gradient-to-tr from-[#EF4444] to-[#F97316] text-white text-[10px] font-mono-num">
                          {unreadNotifications}
                        </span>
                      )}
                    </button>
                  </div>

                  <div className="px-4 py-2.5 border-b border-white/[0.08] flex items-center gap-2">
                    {onShareApp && (
                      <button
                        type="button"
                        onClick={() => {
                          setAccountOpen(false);
                          onShareApp();
                        }}
                        className="flex-1 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>{t(lang, 'share_app')}</span>
                      </button>
                    )}
                    {installPromptEvt && (
                      <button
                        type="button"
                        onClick={async () => {
                          await installPromptEvt.prompt();
                          setInstallPromptEvt(null);
                          setAccountOpen(false);
                        }}
                        className="flex-1 py-2 rounded-xl bg-white hover:bg-white/90 text-black text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{t(lang, 'install_app')}</span>
                      </button>
                    )}
                  </div>

                  {/* Centered Desktop Scenic Appearance Switch + Privacy Quick Strip */}
                  <div className="px-4 py-3 border-b border-white/[0.08] space-y-3">
                    <div className="flex justify-center py-0.5">
                      <ScenicThemeToggle theme={appTheme} lang={lang} onChange={setAppTheme} />
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => togglePrivacyFlag('isPrivate', !isPrivateAcc)}
                        className={`flex-1 py-1.5 px-2.5 rounded-xl text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                          isPrivateAcc ? 'bg-[#FBBF24]/18 text-[#FDE68A]' : 'bg-white/[0.05] text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>{isPrivateAcc ? 'حساب خاص ✓' : 'حساب عام'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => togglePrivacyFlag('hideOnline', !hideOnlineAcc)}
                        className={`flex-1 py-1.5 px-2.5 rounded-xl text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                          hideOnlineAcc ? 'bg-[#25F4EE]/18 text-[#25F4EE]' : 'bg-white/[0.05] text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>{hideOnlineAcc ? 'الظهور مخفي ✓' : 'متصل ظاهر'}</span>
                      </button>
                    </div>

                    {blockedUsersList.length > 0 && (
                      <div className="pt-1 space-y-1.5 max-h-24 overflow-y-auto">
                        {blockedUsersList.map(bu => (
                          <div key={bu.id} className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-[#FDA4AF] truncate flex items-center gap-1.5">
                              <ShieldBan className="w-3 h-3 shrink-0" />
                              <span className="truncate">{bu.displayName}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => unblockUserFromHub(bu.id)}
                              className="text-[#25F4EE] hover:underline font-semibold cursor-pointer shrink-0"
                            >
                              فك الحظر
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="px-4 py-3 border-b border-white/[0.08] space-y-2.5">
                    <div className="flex items-center justify-between text-[11.5px] text-[#9E9EA8]">
                      <span className="flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#34D399]" />
                        <span>{lang === 'en' ? 'Bound to this device' : 'حسابك مربوط بهذا الجهاز تلقائيًا'}</span>
                      </span>
                      <span className="font-mono-num text-[10.5px] text-[#7A7A85]">
                        {trustedDevices.find(d => d.isCurrent)?.deviceName || 'Web'}
                      </span>
                    </div>
                    <form onSubmit={handleSaveAccountPassword} className="flex items-center gap-2">
                      <input
                        type="password"
                        value={newPasswordInput}
                        onChange={e => setNewPasswordInput(e.target.value)}
                        placeholder={lang === 'en' ? 'Set account password...' : 'تعيين كلمة مرور للحساب...'}
                        className="flex-1 h-8 rounded-xl bg-[#0A0A0E] border border-white/[0.1] px-2.5 text-xs text-white placeholder:text-[#63636C] outline-none"
                      />
                      <button
                        type="submit"
                        disabled={newPasswordInput.trim().length < 4}
                        className="h-8 px-3 rounded-xl bg-white text-black text-[11px] font-bold cursor-pointer disabled:opacity-35"
                      >
                        {lang === 'en' ? 'Save' : 'حفظ'}
                      </button>
                    </form>
                    {passwordSavedMsg && <div className="text-[11px] text-[#6EE7B7]">{passwordSavedMsg}</div>}
                  </div>

                  <div className="p-2.5 flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTab('settings');
                        setAccountOpen(false);
                      }}
                      className="flex-1 px-3 py-2 rounded-xl hover:bg-white/[0.05] text-xs text-[#E4E4E7] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>{t(lang, 'api_hub')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={onToggleLang}
                      className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
                    >
                      <Globe className="w-3.5 h-3.5 text-[#34D399]" />
                      <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        onLogout();
                      }}
                      title={t(lang, 'logout')}
                      className="px-3 py-2 rounded-xl hover:bg-white/[0.05] text-xs text-[#EF4444] flex items-center gap-1 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </StudioModalOverlay>
            </div>
          </>
        )}
      </AnimatePresence>

      {/* Search Overlay (Desktop: Top Modal | Mobile: Smoothly Glides Down Above Virtual Keyboard!) */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSearchOpen(false)}
            style={{ paddingBottom: 'calc(max(12px, env(safe-area-inset-bottom) + 8px) + var(--lm-kb-offset, 0px))' }}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex flex-col justify-end md:justify-start md:pt-16 md:pb-4 items-center px-3.5 md:px-4 transition-[padding] duration-150"
          >
            <motion.div
              initial={{ opacity: 0, y: -64, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              onClick={e => e.stopPropagation()}
              className="w-full max-w-[540px] flex flex-col-reverse md:flex-col gap-2"
            >
              <div className="bg-[#181920] border border-white/[0.12] focus-within:border-[#25F4EE]/45 rounded-full md:rounded-2xl px-4 py-2.5 md:py-3 flex items-center gap-3 shadow-2xl">
                <Search className="w-4 h-4 text-[#8E8E93] shrink-0" />
                <input
                  autoFocus
                  value={searchQ}
                  onChange={e => setSearchQ(e.target.value)}
                  placeholder={lang === 'ar' ? 'ابحث في LM أو اكتب أمراً سريعاً (⌘K)...' : 'Search LM or quick command (⌘K)...'}
                  className="flex-1 bg-transparent text-sm text-white placeholder:text-[#8E8E93] outline-none"
                />
                <CloseOrbButton size="sm" onClick={() => setSearchOpen(false)} />
              </div>

              {!searchQ.trim() && (
                <div className="rounded-2xl bg-[#131318]/96 border border-white/[0.1] p-2.5 flex flex-wrap items-center gap-1.5 shadow-xl">
                  {[
                    { label: lang === 'en' ? 'Ask LM AI ✨' : 'اسأل LM AI ✨', act: () => onSelectTab('ai') },
                    { label: lang === 'en' ? 'Feed' : 'المجتمع', act: () => onSelectTab('social') },
                    { label: lang === 'en' ? 'Pulse' : 'نبض', act: () => onSelectTab('videos') },
                    { label: lang === 'en' ? 'Chat' : 'الدردشة', act: () => onSelectTab('chat') },
                    { label: lang === 'en' ? 'Live' : 'مباشر', act: () => onSelectTab('live') },
                    {
                      label: appTheme === 'oled' ? (lang === 'en' ? 'Switch Matte Dark' : 'تبديل: داكن مطفي') : (lang === 'en' ? 'Switch Pure OLED' : 'تبديل: أسود OLED'),
                      act: () => setAppTheme(appTheme === 'oled' ? 'dark' : 'oled'),
                      accent: true,
                    },
                  ].map((cmd, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        cmd.act();
                        if (!cmd.accent) setSearchOpen(false);
                      }}
                      className={`px-3 py-1.5 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        cmd.accent
                          ? 'bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/35 hover:bg-[#25F4EE]/25'
                          : 'bg-white/[0.06] text-[#E4E4E7] hover:bg-white/[0.12]'
                      }`}
                    >
                      {cmd.accent && <Sparkles className="w-3 h-3" />}
                      <span>{cmd.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {(searchRes?.users?.length || searchRes?.posts?.length || searchRes?.videos?.length || searchRes?.groups?.length) ? (
                <div className="bg-[#131318] border border-white/[0.12] rounded-2xl overflow-hidden text-start max-h-[44vh] md:max-h-[60vh] overflow-y-auto divide-y divide-white/[0.08] shadow-2xl">
                  {searchRes?.users && searchRes.users.length > 0 && (
                    <div className="py-2">
                      {searchRes.users.map(u => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            onOpenProfile(u.id);
                            setSearchOpen(false);
                          }}
                          className="w-full px-4 py-2 flex items-center gap-3 hover:bg-white/[0.04] cursor-pointer text-start"
                        >
                          <UserAvatar initials={u.avatarInitials} avatarUrl={u.avatarUrl} size={32} />
                          <div>
                            <div className="text-xs font-semibold text-white">{u.displayName}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchRes?.posts && searchRes.posts.length > 0 && (
                    <div className="py-2">
                      {searchRes.posts.slice(0, searchVisiblePosts).map(p => (
                        <button
                          key={String(p.id)}
                          type="button"
                          onClick={() => {
                            onSelectTab('social');
                            setSearchOpen(false);
                          }}
                          className="w-full px-4 py-2 hover:bg-white/[0.04] cursor-pointer text-start"
                        >
                          <div className="text-xs text-[#E4E4E7] line-clamp-1">{String(p.content)}</div>
                        </button>
                      ))}
                      {searchRes.posts.length > searchVisiblePosts && (
                        <button
                          type="button"
                          onClick={() => setSearchVisiblePosts(c => c + 6)}
                          className="w-full px-4 py-2 text-start text-[11.5px] font-semibold text-[#9CA3AF] hover:text-white cursor-pointer"
                        >
                          عرض المزيد من المنشورات ({searchRes.posts.length - searchVisiblePosts})
                        </button>
                      )}
                    </div>
                  )}

                  {searchRes?.groups && searchRes.groups.length > 0 && (
                    <div className="py-2">
                      {searchRes.groups.slice(0, 5).map(g => (
                        <button
                          key={String(g.id)}
                          type="button"
                          onClick={() => {
                            try {
                              localStorage.setItem('lm_chat_conv_id', String(g.id));
                              localStorage.setItem('lm_chat_in_thread', '1');
                            } catch {
                              // ignore
                            }
                            onSelectTab('chat');
                            setSearchOpen(false);
                          }}
                          className="w-full px-4 py-2 hover:bg-white/[0.04] cursor-pointer text-start flex items-center justify-between gap-2"
                        >
                          <div className="text-xs font-semibold text-white truncate">{String(g.title || '')}</div>
                          <span className="text-[10.5px] text-[#25F4EE] shrink-0">دردشة</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchRes?.videos && searchRes.videos.length > 0 && (
                    <div className="py-2">
                      {searchRes.videos.slice(0, searchVisibleVideos).map(v => (
                        <button
                          key={String(v.id)}
                          type="button"
                          onClick={() => {
                            onSelectTab('videos');
                            setSearchOpen(false);
                          }}
                          className="w-full px-4 py-2 hover:bg-white/[0.04] cursor-pointer text-start"
                        >
                          <div className="text-xs text-[#E4E4E7] line-clamp-1">{String(v.title)}</div>
                        </button>
                      ))}
                      {searchRes.videos.length > searchVisibleVideos && (
                        <button
                          type="button"
                          onClick={() => setSearchVisibleVideos(c => c + 6)}
                          className="w-full px-4 py-2 text-start text-[11.5px] font-semibold text-[#9CA3AF] hover:text-white cursor-pointer"
                        >
                          عرض المزيد من الفيديوهات ({searchRes.videos.length - searchVisibleVideos})
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : null}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Floating Simple Notifications Drawer */}
      {notifsOpen && (
        <div
          onClick={() => setNotifsOpen(false)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end md:items-start md:justify-start justify-center p-4 md:pt-16 md:ps-[240px]"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-[360px] max-h-[68vh] rounded-[24px] bg-[#131319]/96 backdrop-blur-2xl border border-white/[0.12] overflow-hidden shadow-2xl flex flex-col text-start"
          >
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <NavBellIcon active className="w-4 h-4" />
                <span>الإشعارات</span>
                {unreadNotifications > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-gradient-to-tr from-[#EF4444] to-[#F97316] text-white text-[10px] font-mono-num">
                    {unreadNotifications}
                  </span>
                )}
              </div>
              {unreadNotifications > 0 && (
                <button
                  type="button"
                  onClick={() => onMarkNotificationsRead()}
                  className="text-[11px] text-[#A1A1AA] hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>قراءة الكل</span>
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
              {notifications.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#7A7A85]">لا توجد إشعارات جديدة</div>
              ) : (
                notifications.map(n => (
                  <div
                    key={n.id}
                    onClick={() => {
                      onOpenNotification(n);
                      setNotifsOpen(false);
                    }}
                    className={`w-full px-4 py-3 flex items-start gap-3 text-start hover:bg-white/[0.05] transition-colors cursor-pointer ${
                      !n.isRead ? 'bg-white/[0.03]' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onOpenProfile(n.actorId);
                        setNotifsOpen(false);
                      }}
                      className="shrink-0 cursor-pointer hover:opacity-85 transition-opacity"
                    >
                      <UserAvatar initials={n.actorInitials} avatarUrl={n.actorAvatarUrl} size={34} />
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs text-[#F2F2F5] leading-snug">
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            onOpenProfile(n.actorId);
                            setNotifsOpen(false);
                          }}
                          className="font-semibold me-1 hover:underline cursor-pointer"
                        >
                          {n.actorName}
                        </button>
                        <span className="text-[#C4C4CC]">{n.text}</span>
                      </div>
                      <div className="mt-1 text-[10.5px] text-[#7A7A85]">{formatRelativeTime(n.createdAt, lang)}</div>
                    </div>
                    {!n.isRead && <span className="mt-1.5 w-2 h-2 rounded-full bg-gradient-to-tr from-[#EF4444] to-[#F97316] shrink-0" />}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
