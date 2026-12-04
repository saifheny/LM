import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { Lang, NavTab, NotificationItem, UserProfile } from './types';
import { apiGet, apiPost, setAuthToken } from './lib/api';
import { buildAppRouteUrl, parseAppRoute } from './lib/urlRoutes';
import { ensureE2eeKeyRegistered } from './lib/e2ee';
import { registerPwaServiceWorker, syncPushSubscription } from './lib/pushClient';
import { registerWsUser, subscribeWs, subscribeWsStatus } from './lib/wsHub';
import { LayoutProvider, useLayout } from './context/LayoutContext';
import { useMobileKeyboardInset } from './lib/useKeyboardInset';
import { AppShell } from './components/layout/AppShell';
import { CallLaunchRequest, WebRtcCallController } from './components/shared/WebRtcCallModal';
import { LmErrorState404 } from './components/shared/LmErrorState404';
import { SharePayload, ShareSheetModal } from './components/shared/ShareSheetModal';

// React.lazy Route-Level Code Splitting for instant sub-second mobile startup!
const AuthScreen = lazy(() => import('./components/auth/AuthScreen').then(m => ({ default: m.AuthScreen })));
const SocialView = lazy(() => import('./components/social/SocialView').then(m => ({ default: m.SocialView })));
const ShortVideosView = lazy(() => import('./components/videos/ShortVideosView').then(m => ({ default: m.ShortVideosView })));
const LiveView = lazy(() => import('./components/live/LiveView').then(m => ({ default: m.LiveView })));
const ChatView = lazy(() => import('./components/chat/ChatView').then(m => ({ default: m.ChatView })));
const AiView = lazy(() => import('./components/ai/AiView').then(m => ({ default: m.AiView })));
const ProfileView = lazy(() => import('./components/profile/ProfileView').then(m => ({ default: m.ProfileView })));
const ApiHubView = lazy(() => import('./components/settings/ApiHubView').then(m => ({ default: m.ApiHubView })));

const VALID_TABS: NavTab[] = ['social', 'videos', 'live', 'chat', 'ai', 'profile', 'settings'];

class AppViewErrorBoundary extends React.Component<
  { resetKey: string; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { resetKey: string; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }
  render() {
    if (this.state.hasError) {
      return (
        <LmErrorState404
          mode="error"
          onGoHome={() => {
            this.setState({ hasError: false });
            try {
              window.history.replaceState(null, '', '/?tab=social');
            } catch {
              window.location.href = '/?tab=social';
              return;
            }
            window.location.reload();
          }}
        />
      );
    }
    return this.props.children;
  }
}

function LayerPopBridge({ popRef }: { popRef: React.MutableRefObject<(() => boolean) | null> }) {
  const { popTopBackLayer } = useLayout();
  popRef.current = popTopBackLayer;
  return null;
}

function ViewLoadingFallback() {
  return (
    <div className="h-full w-full bg-[#0A0A0C] flex items-center justify-center">
      <div className="flex items-center gap-1.5">
        <span className="w-1.5 h-1.5 rounded-full bg-[#FBBF24] animate-bounce [animation-delay:0ms]" />
        <span className="w-1.5 h-1.5 rounded-full bg-[#FB7185] animate-bounce [animation-delay:120ms]" />
        <span className="w-1.5 h-1.5 rounded-full bg-[#34D399] animate-bounce [animation-delay:240ms]" />
      </div>
    </div>
  );
}

function readInitialTab(): NavTab {
  try {
    const parsed = parseAppRoute(window.location.pathname, window.location.search);
    if (parsed.tab && VALID_TABS.includes(parsed.tab)) return parsed.tab;
    const saved = localStorage.getItem('lm_active_tab') as NavTab | null;
    if (saved && VALID_TABS.includes(saved)) return saved;
  } catch {
    // ignore
  }
  return 'social';
}

function readInitialLang(): Lang {
  try {
    const saved = localStorage.getItem('lm_lang');
    if (saved === 'en' || saved === 'ar') return saved;
  } catch {
    // ignore
  }
  return 'ar';
}

export function App() {
  useMobileKeyboardInset();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [loggedOut, setLoggedOut] = useState(false);
  const [activeTab, setActiveTabState] = useState<NavTab>(readInitialTab);
  const [routeNotFound, setRouteNotFound] = useState<boolean>(() => {
    try {
      return parseAppRoute(window.location.pathname, window.location.search).isNotFound;
    } catch {
      return false;
    }
  });
  const [pendingSocialAudio, setPendingSocialAudio] = useState<{ key: number; url: string; title: string } | null>(null);
  const [pendingPulseAudio, setPendingPulseAudio] = useState<{ key: number; url: string; title: string } | null>(null);
  const [visitedTabs, setVisitedTabs] = useState<Set<NavTab>>(() => new Set([readInitialTab()]));
  const [lang, setLangState] = useState<Lang>(readInitialLang);

  useEffect(() => {
    setVisitedTabs(prev => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);

  // Warm lazy bundles quietly right after startup so tab switches (Social <-> Chat) have zero loading flicker
  useEffect(() => {
    const t = window.setTimeout(() => {
      void import('./components/chat/ChatView');
      void import('./components/social/SocialView');
      void import('./components/ai/AiView');
    }, 900);
    return () => window.clearTimeout(t);
  }, []);
  const [wsOnline, setWsOnline] = useState(false);
  const [lastWsEvent, setLastWsEvent] = useState<{ event: string; payload: unknown; ts: number } | null>(null);

  const [profileUserId, setProfileUserId] = useState<string>(() => {
    try {
      return localStorage.getItem('lm_profile_user_id') || '';
    } catch {
      return '';
    }
  });
  const [pendingChatConvId, setPendingChatConvId] = useState<string | null>(() => {
    try {
      return parseAppRoute(window.location.pathname, window.location.search).chatConvId;
    } catch {
      return null;
    }
  });
  const [activeChatConvId, setActiveChatConvId] = useState<string>(() => {
    try {
      return (
        parseAppRoute(window.location.pathname, window.location.search).chatConvId ||
        localStorage.getItem('lm_chat_conv_id') ||
        ''
      );
    } catch {
      return '';
    }
  });
  const [activeHashtag, setActiveHashtag] = useState<string | null>(null);
  const [focusedPostId, setFocusedPostId] = useState<string | null>(null);
  const [postReturnTab, setPostReturnTab] = useState<'social' | 'profile' | 'ai' | null>(null);
  const [focusedVideoId, setFocusedVideoId] = useState<string | null>(null);
  const [sharePayload, setSharePayload] = useState<SharePayload | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [outgoingCall, setOutgoingCall] = useState<CallLaunchRequest | null>(null);
  const [liveToast, setLiveToast] = useState<{
    id: string;
    actorName: string;
    text: string;
    refTab: NavTab;
    refId: string | null;
  } | null>(null);
  const liveToastTimerRef = useRef<number | null>(null);

  // ── Global SPA Back-Stack: system Back walks to the previous in-app screen instead of leaving the site ──
  const tabRef = useRef<NavTab>(activeTab);
  tabRef.current = activeTab;
  const profileRef = useRef<string>(profileUserId);
  profileRef.current = profileUserId;
  const navStackRef = useRef<Array<{ tab: NavTab; profileId: string }>>([]);
  const guardRef = useRef(false);
  const layerCountRef = useRef(0);
  const navReadyRef = useRef(false);
  const popLayerRef = useRef<(() => boolean) | null>(null);

  const ensureGuard = useCallback(() => {
    if (guardRef.current) return;
    try {
      window.history.pushState({ lm: 1 }, '');
      guardRef.current = true;
    } catch {
      // ignore
    }
  }, []);

  const pushNav = useCallback(() => {
    if (!navReadyRef.current) return;
    const entry = { tab: tabRef.current, profileId: profileRef.current };
    const last = navStackRef.current[navStackRef.current.length - 1];
    if (last && last.tab === entry.tab && last.profileId === entry.profileId) return;
    navStackRef.current.push(entry);
    if (navStackRef.current.length > 40) navStackRef.current.shift();
    ensureGuard();
  }, [ensureGuard]);

  const handleLayerCount = useCallback(
    (count: number) => {
      layerCountRef.current = count;
      if (count > 0) ensureGuard();
    },
    [ensureGuard]
  );

  useEffect(() => {
    const onPop = () => {
      const hadGuard = guardRef.current;
      guardRef.current = false;
      if (popLayerRef.current?.()) {
        if (layerCountRef.current > 0 || navStackRef.current.length > 0) ensureGuard();
        return;
      }
      const prev = navStackRef.current.pop();
      if (prev) {
        setProfileUserId(prev.profileId);
        profileRef.current = prev.profileId;
        setActiveTabState(prev.tab);
        try {
          localStorage.setItem('lm_active_tab', prev.tab);
          if (prev.profileId) localStorage.setItem('lm_profile_user_id', prev.profileId);
        } catch {
          // ignore
        }
        if (navStackRef.current.length > 0 || layerCountRef.current > 0) ensureGuard();
        return;
      }
      // Nothing left inside the app to go back to → let the browser leave normally.
      if (hadGuard) window.history.back();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [ensureGuard]);

  // Block mobile long-press browser Save/Copy Image & Video menus everywhere
  useEffect(() => {
    const preventMediaMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('img, video, .sticker-item, [data-media-guard]')) {
        e.preventDefault();
      }
    };
    window.addEventListener('contextmenu', preventMediaMenu);
    return () => window.removeEventListener('contextmenu', preventMediaMenu);
  }, []);

  // Open any user's active stories seamlessly when clicked from Profile or Feed Story Emblem
  useEffect(() => {
    const onOpenStory = (ev: Event) => {
      const uid = (ev as CustomEvent<{ userId?: string }>).detail?.userId;
      if (!uid) return;
      try {
        localStorage.setItem('lm_pending_story_user', uid);
      } catch {
        // ignore
      }
      setActiveTabState('social');
    };
    window.addEventListener('lm:open-user-story', onOpenStory);
    return () => window.removeEventListener('lm:open-user-story', onOpenStory);
  }, []);

  const shareApp = useCallback(() => {
    const sectionUrl = buildAppRouteUrl({
      tab: activeTab,
      chatConvId: activeTab === 'chat' ? pendingChatConvId || activeChatConvId : null,
      profileUserId: activeTab === 'profile' ? profileUserId || currentUser?.id : null,
      focusedPostId: activeTab === 'social' ? focusedPostId : null,
      focusedVideoId: activeTab === 'videos' ? focusedVideoId : null,
      hashtag: activeTab === 'social' ? activeHashtag : null,
    });
    const sectionLabels: Record<NavTab, string> = {
      social: 'المجتمع على LM',
      videos: 'نبض على LM',
      live: 'البث المباشر على LM',
      chat: 'الدردشة على LM',
      ai: 'مساعد LM AI',
      profile: 'الملف الشخصي على LM',
      settings: 'الإعدادات على LM',
    };
    setSharePayload({
      kind: 'app',
      title: sectionLabels[activeTab] || 'LM — Connected World',
      snippet: 'CONNECTED WORLD · المجتمع، نبض، بث مباشر، دردشة فورية، وLM AI في عالم واحد متصل.',
      imageUrl: '/lm-share-world.jpg',
      avatarUrl: null,
      avatarInitials: 'LM',
      badge: 'CONNECTED WORLD',
      path: sectionUrl,
    });
  }, [activeTab, activeChatConvId, pendingChatConvId, profileUserId, currentUser?.id, focusedPostId, focusedVideoId, activeHashtag]);

  const setActiveTab = useCallback((t: NavTab) => {
    if (t !== tabRef.current) pushNav();
    setActiveTabState(prev => {
      try {
        if (t !== 'ai' || prev !== 'ai') {
          sessionStorage.removeItem('lm_ai_refresh_session');
          localStorage.removeItem('lm_ai_session_id');
        }
      } catch {
        // ignore
      }
      return t;
    });
    try {
      localStorage.setItem('lm_active_tab', t);
    } catch {
      // ignore
    }
  }, [pushNav]);

  const openProfile = useCallback(
    (uid: string) => {
      if (tabRef.current === 'profile' && profileRef.current !== uid) pushNav();
      setProfileUserId(uid);
      profileRef.current = uid;
      try {
        localStorage.setItem('lm_profile_user_id', uid);
      } catch {
        // ignore
      }
      setActiveTab('profile');
    },
    [setActiveTab, pushNav]
  );

  const openProfileByUsername = useCallback(
    async (username: string) => {
      const clean = username.replace(/^@/, '').trim().toLowerCase();
      if (!clean) return;
      const localMatch = users.find(u => u.username.toLowerCase() === clean);
      if (localMatch) {
        openProfile(localMatch.id);
        return;
      }
      try {
        const res = await apiGet<{ ok: boolean; user?: UserProfile }>(`/api/users/by-username/${encodeURIComponent(clean)}`);
        if (res.user?.id) openProfile(res.user.id);
      } catch {
        // user handle does not exist
      }
    },
    [users, openProfile]
  );

  const openHashtagFeed = useCallback(
    (tag: string) => {
      const clean = tag.replace(/^#/, '').trim();
      if (!clean) return;
      setActiveHashtag(clean);
      setActiveTab('social');
    },
    [setActiveTab]
  );

  const openDirectChatWithUser = useCallback(
    async (targetUserId: string) => {
      if (!currentUser) return;
      try {
        const res = await apiPost<{ ok: boolean; id: string }>('/api/conversations/dm', {
          userId: currentUser.id,
          targetUserId,
        });
        if (res.id) {
          setPendingChatConvId(res.id);
          try {
            localStorage.setItem('lm_chat_conv_id', res.id);
            localStorage.setItem('lm_chat_in_thread', '1');
          } catch {
            // ignore
          }
          setActiveTab('chat');
        }
      } catch {
        // ignore
      }
    },
    [currentUser, setActiveTab]
  );

  const toggleLang = useCallback(() => {
    setLangState(prev => {
      const next: Lang = prev === 'ar' ? 'en' : 'ar';
      try {
        localStorage.setItem('lm_lang', next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const selectUser = useCallback((u: UserProfile) => {
    setLoggedOut(false);
    setCurrentUser(prev => {
      if (prev && prev.id !== u.id) {
        try {
          localStorage.removeItem('lm_chat_conv_id');
          localStorage.removeItem('lm_chat_in_thread');
        } catch {
          // ignore
        }
        setActiveChatConvId('');
        setPendingChatConvId(null);
      }
      return u;
    });
    try {
      localStorage.setItem('lm_current_user_id', u.id);
    } catch {
      // ignore
    }
  }, []);

  const loadUsers = useCallback(async () => {
    try {
      const [res, meRes] = await Promise.all([
        apiGet<{ ok: boolean; users: UserProfile[] }>('/api/auth/users'),
        apiGet<{ ok: boolean; user: UserProfile | null; token?: string }>('/api/auth/me').catch(() => ({
          ok: true,
          user: null,
          token: undefined as string | undefined,
        })),
      ]);
      setUsers(res.users);
      if (meRes.token) setAuthToken(meRes.token);
      setCurrentUser(prev => {
        if (prev) return res.users.find(u => u.id === prev.id) || prev;
        // Strict Device-Bound & Cryptographic Session Auto-Login (ZERO unverified userId spoofing!)
        if (meRes.user) {
          return res.users.find(u => u.id === meRes.user!.id) || meRes.user;
        }
        return null;
      });
    } catch {
      // retry on reconnect
    } finally {
      setAuthLoaded(true);
      navReadyRef.current = true;
    }
  }, []);

  const loadNotifications = useCallback(async (uid: string) => {
    try {
      const res = await apiGet<{ ok: boolean; notifications: NotificationItem[]; unreadCount: number }>(
        `/api/notifications?userId=${uid}`
      );
      setNotifications(res.notifications);
      setUnreadNotifications(res.unreadCount);
    } catch {
      // ignore
    }
  }, []);

  const markNotificationsRead = useCallback(
    async (id?: string) => {
      if (!currentUser) return;
      await apiPost('/api/notifications/read', { userId: currentUser.id, id });
      loadNotifications(currentUser.id);
    },
    [currentUser, loadNotifications]
  );

  const handleOpenNotification = useCallback(
    (n: NotificationItem) => {
      markNotificationsRead(n.id);
      if (n.refTab === 'chat' && n.refId) {
        setPendingChatConvId(n.refId);
        try {
          localStorage.setItem('lm_chat_conv_id', n.refId);
          localStorage.setItem('lm_chat_in_thread', '1');
        } catch {
          // ignore
        }
        setActiveTab('chat');
      } else if (n.refTab === 'live' && n.refId) {
        try {
          localStorage.setItem('lm_live_focus_room_id', n.refId);
        } catch {
          // ignore
        }
        setActiveTab('live');
      } else if (n.refTab === 'profile' && n.refId) {
        openProfile(n.refId);
      } else {
        setActiveTab(n.refTab || 'social');
      }
    },
    [markNotificationsRead, openProfile, setActiveTab]
  );

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  // Deep-Link Auto-Router: Opens the EXACT shared Post, Profile, Pulse Video, Live Room, or Section!
  useEffect(() => {
    const parsed = parseAppRoute(window.location.pathname, window.location.search);

    if (parsed.postId) {
      setFocusedPostId(parsed.postId);
      setActiveTab('social');
      return;
    }

    if (parsed.hashtag) {
      setActiveHashtag(parsed.hashtag);
      setActiveTab('social');
      return;
    }

    if (parsed.profileHandle) {
      openProfileByUsername(parsed.profileHandle);
      return;
    }

    if (parsed.profileUserId) {
      openProfile(parsed.profileUserId);
      return;
    }

    if (parsed.videoId) {
      setFocusedVideoId(parsed.videoId);
      setActiveTab('videos');
      return;
    }

    if (parsed.liveRoomId) {
      try {
        localStorage.setItem('lm_live_focus_room_id', parsed.liveRoomId);
      } catch {
        // ignore
      }
      setActiveTab('live');
      return;
    }

    if (parsed.callCode) {
      setActiveTab('chat');
      setOutgoingCall({
        targetName: 'مكالمة صوتية',
        targetInitials: 'LM',
        joinRoomCode: parsed.callCode,
      });
      return;
    }

    if (parsed.chatConvId) {
      setPendingChatConvId(parsed.chatConvId);
      setActiveChatConvId(parsed.chatConvId);
      try {
        localStorage.setItem('lm_chat_conv_id', parsed.chatConvId);
        localStorage.setItem('lm_chat_in_thread', '1');
      } catch {
        // ignore
      }
      setActiveTab('chat');
      return;
    }

    if (parsed.tab && parsed.tab !== tabRef.current) {
      setActiveTabState(parsed.tab);
    }
  }, [openProfile, openProfileByUsername, setActiveTab]);

  // Keep browser URL cleanly synchronized with the active section & item for direct link copying
  useEffect(() => {
    if (!authLoaded || !currentUser || loggedOut || routeNotFound) return;
    const targetUrl = buildAppRouteUrl({
      tab: activeTab,
      chatConvId: activeTab === 'chat' ? pendingChatConvId || activeChatConvId : null,
      profileUserId: activeTab === 'profile' ? profileUserId || currentUser.id : null,
      focusedPostId: activeTab === 'social' ? focusedPostId : null,
      focusedVideoId: activeTab === 'videos' ? focusedVideoId : null,
      hashtag: activeTab === 'social' ? activeHashtag : null,
    });
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl !== targetUrl) {
      try {
        window.history.replaceState(window.history.state, '', targetUrl);
      } catch {
        // ignore
      }
    }
  }, [
    authLoaded,
    currentUser,
    loggedOut,
    activeTab,
    routeNotFound,
    pendingChatConvId,
    activeChatConvId,
    profileUserId,
    focusedPostId,
    focusedVideoId,
    activeHashtag,
  ]);

  // Register active user with zero-drop WebSocket Hub, WebCrypto E2EE identity & PWA Push
  useEffect(() => {
    registerWsUser(currentUser?.id || null);
    if (currentUser?.id) {
      loadNotifications(currentUser.id);
      void ensureE2eeKeyRegistered(currentUser.id);
      void registerPwaServiceWorker().then(() => syncPushSubscription(false));
    }
  }, [currentUser?.id, loadNotifications]);

  useEffect(() => {
    const unsubStatus = subscribeWsStatus(setWsOnline);
    const unsubEvents = subscribeWs(frame => {
      if (!frame.event.startsWith('rtc:')) {
        setLastWsEvent(frame);
      }
    });
    return () => {
      unsubStatus();
      unsubEvents();
    };
  }, []);

  useEffect(() => {
    if (lastWsEvent?.event === 'notification:new' && currentUser?.id) {
      const payload = lastWsEvent.payload as {
        id?: string;
        userId?: string;
        actorName?: string;
        text?: string;
        refTab?: NavTab;
        refId?: string | null;
      };
      if (!payload?.userId || payload.userId === currentUser.id) {
        loadNotifications(currentUser.id);
        // Show floating Dynamic Notification Banner when event isn't already open in current tab!
        if (payload?.text && !(payload.refTab === 'chat' && activeTab === 'chat')) {
          if (liveToastTimerRef.current) window.clearTimeout(liveToastTimerRef.current);
          setLiveToast({
            id: payload.id || `toast_${Date.now()}`,
            actorName: payload.actorName || 'LM',
            text: payload.text,
            refTab: payload.refTab || 'social',
            refId: payload.refId || null,
          });
          liveToastTimerRef.current = window.setTimeout(() => {
            setLiveToast(null);
          }, 4600);
        }
      }
    }
  }, [lastWsEvent, currentUser?.id, activeTab, loadNotifications]);

  useEffect(() => {
    return () => {
      if (liveToastTimerRef.current) window.clearTimeout(liveToastTimerRef.current);
    };
  }, []);

  // Keep outer landing page strictly LTR/English and inside app synchronized with user language
  const showingLanding = !currentUser || loggedOut;
  useEffect(() => {
    if (showingLanding) {
      document.documentElement.dir = 'ltr';
      document.documentElement.lang = 'en';
    } else {
      document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
      document.documentElement.lang = lang;
    }
  }, [showingLanding, lang]);

  if (routeNotFound) {
    return (
      <LmErrorState404
        mode="404"
        lang={lang}
        onGoHome={() => {
          setRouteNotFound(false);
          setFocusedPostId(null);
          setFocusedVideoId(null);
          setActiveHashtag(null);
          setActiveTabState('social');
          try {
            window.history.replaceState({ lm: 1 }, '', currentUser ? '/?tab=social' : '/');
          } catch {
            // ignore
          }
        }}
      />
    );
  }

  if (!authLoaded) {
    return <div className="h-screen w-screen bg-[#050409]" />;
  }

  if (showingLanding) {
    return (
      <Suspense fallback={<div className="h-screen w-screen bg-[#050409]" />}>
        <AuthScreen
          users={users}
          lang={lang}
          onToggleLang={toggleLang}
          onAuthenticated={(u) => {
            selectUser(u);
            loadUsers();
          }}
        />
      </Suspense>
    );
  }

  return (
    <LayoutProvider activeTab={activeTab} onSelectTab={setActiveTab} onLayerCountChange={handleLayerCount}>
      <LayerPopBridge popRef={popLayerRef} />
      <AppShell
        scrollResetKey={`${activeTab}:${profileUserId}`}
        user={currentUser}
        allUsers={users}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        lang={lang}
        onToggleLang={toggleLang}
        wsOnline={wsOnline}
        onSwitchUser={selectUser}
        onOpenProfile={openProfile}
        notifications={notifications}
        unreadNotifications={unreadNotifications}
        onMarkNotificationsRead={markNotificationsRead}
        onOpenNotification={handleOpenNotification}
        onShareApp={shareApp}
        onOpenPostFromSearch={pid => {
          setPostReturnTab(activeTab === 'social' || activeTab === 'profile' || activeTab === 'ai' ? activeTab : null);
          setFocusedPostId(pid);
          setActiveTab('social');
        }}
        onOpenVideoFromSearch={vid => {
          setFocusedVideoId(vid);
          setActiveTab('videos');
        }}
        onOpenHashtagFromSearch={openHashtagFeed}
        onOpenAiFromSearch={promptText => {
          try {
            localStorage.setItem('lm_ai_prefill_prompt', promptText);
          } catch {
            // ignore
          }
          setActiveTab('ai');
          window.dispatchEvent(new CustomEvent('lm:ai-ask', { detail: { prompt: promptText } }));
        }}
        onUseMusicFromSearch={music => {
          setPendingSocialAudio({ ...music, key: Date.now() });
          setActiveTab('social');
        }}
        onLogout={() => {
          apiPost('/api/auth/logout', {}).catch(() => {});
          setAuthToken(null);
          try {
            localStorage.removeItem('lm_current_user_id');
            localStorage.removeItem('lm_chat_conv_id');
            localStorage.removeItem('lm_chat_in_thread');
            localStorage.removeItem('lm_profile_user_id');
          } catch {
            // ignore
          }
          setActiveChatConvId('');
          setPendingChatConvId(null);
          setProfileUserId('');
          setCurrentUser(null);
          setLoggedOut(true);
        }}
      >
        <AppViewErrorBoundary resetKey={activeTab}>
          <Suspense fallback={<ViewLoadingFallback />}>
          {(visitedTabs.has('social') || activeTab === 'social') && (
            <div className={activeTab === 'social' ? 'h-full w-full' : 'hidden'}>
              <SocialView
                user={currentUser}
                allUsers={users}
                lang={lang}
                lastWsEvent={lastWsEvent}
                activeHashtag={activeHashtag}
                focusedPostId={focusedPostId}
                injectedAudio={pendingSocialAudio}
                onConsumedInjectedAudio={() => setPendingSocialAudio(null)}
                onClearFocusedPost={() => {
                  setFocusedPostId(null);
                  if (postReturnTab === 'profile' || postReturnTab === 'ai') {
                    const ret = postReturnTab;
                    setPostReturnTab(null);
                    setActiveTab(ret);
                  }
                }}
                onSelectHashtag={setActiveHashtag}
                onOpenProfile={openProfile}
                onOpenProfileByUsername={openProfileByUsername}
                onMessageUser={openDirectChatWithUser}
                onOpenVideo={vidId => {
                  setFocusedVideoId(vidId);
                  setActiveTab('videos');
                }}
                onOpenVideosWithAudio={() => setActiveTab('videos')}
                onOpenLive={() => setActiveTab('live')}
                onOpenSmartSearch={() => window.dispatchEvent(new CustomEvent('lm:open-smart-search'))}
                onShare={setSharePayload}
              />
            </div>
          )}
          {activeTab === 'videos' && (
            <ShortVideosView
              user={currentUser}
              lang={lang}
              focusedVideoId={focusedVideoId}
              injectedAudio={pendingPulseAudio}
              onConsumedInjectedAudio={() => setPendingPulseAudio(null)}
              onOpenProfile={openProfile}
              onOpenProfileByUsername={openProfileByUsername}
              onOpenHashtag={openHashtagFeed}
              onOpenSocialWithAudio={() => setActiveTab('social')}
            />
          )}
          {activeTab === 'live' && (
            <LiveView
              user={currentUser}
              lang={lang}
              lastWsEvent={lastWsEvent}
              onOpenProfile={openProfile}
              onShare={setSharePayload}
            />
          )}
          {(visitedTabs.has('chat') || activeTab === 'chat') && (
            <div className={activeTab === 'chat' ? 'h-full w-full' : 'hidden'}>
              <ChatView
                user={currentUser}
                lang={lang}
                lastWsEvent={lastWsEvent}
                openConvId={pendingChatConvId}
                onConsumedOpenConv={() => setPendingChatConvId(null)}
                onOpenProfile={openProfile}
                onOpenProfileByUsername={openProfileByUsername}
                onOpenHashtag={openHashtagFeed}
                onOpenVideo={vidId => {
                  setFocusedVideoId(vidId);
                  setActiveTab('videos');
                }}
                onOpenPost={postId => {
                  setFocusedPostId(postId);
                  setPostReturnTab(null);
                  setActiveTab('social');
                }}
                onStartCall={setOutgoingCall}
                onShare={setSharePayload}
                onActiveConvChange={setActiveChatConvId}
              />
            </div>
          )}
          {(visitedTabs.has('ai') || activeTab === 'ai') && (
            <div className={activeTab === 'ai' ? 'h-full w-full' : 'hidden'}>
              <AiView
                user={currentUser}
                lang={lang}
                lastWsEvent={lastWsEvent}
                onUseAudioInSocial={music => {
                  setPendingSocialAudio({ ...music, key: Date.now() });
                  setActiveTab('social');
                }}
                onUseAudioInPulse={music => {
                  setPendingPulseAudio({ ...music, key: Date.now() });
                  setActiveTab('videos');
                }}
                onOpenPost={postId => {
                  setFocusedPostId(postId);
                  setPostReturnTab('ai');
                  setActiveTab('social');
                }}
                onOpenVideo={vidId => {
                  setFocusedVideoId(vidId);
                  setActiveTab('videos');
                }}
                onOpenProfile={openProfile}
                onOpenChat={convId => {
                  setPendingChatConvId(convId);
                  try {
                    localStorage.setItem('lm_chat_conv_id', convId);
                    localStorage.setItem('lm_chat_in_thread', '1');
                  } catch {
                    // ignore
                  }
                  setActiveTab('chat');
                }}
                onOpenLive={roomId => {
                  if (roomId) {
                    try {
                      localStorage.setItem('lm_live_focus_room_id', roomId);
                    } catch {
                      // ignore
                    }
                  }
                  setActiveTab('live');
                }}
              />
            </div>
          )}
          {activeTab === 'profile' && (
            <ProfileView
              profileUserId={profileUserId || currentUser.id}
              currentUser={currentUser}
              lang={lang}
              onOpenProfile={openProfile}
              onOpenProfileByUsername={openProfileByUsername}
              onOpenHashtag={openHashtagFeed}
              onShare={setSharePayload}
              onProfileUpdated={updated => {
                setCurrentUser(updated);
                loadUsers();
              }}
              onMessageUser={openDirectChatWithUser}
              onOpenPostComments={postId => {
                setPostReturnTab('profile');
                setFocusedPostId(postId);
                setActiveTab('social');
              }}
              onOpenVideo={vidId => {
                setFocusedVideoId(vidId);
                setActiveTab('videos');
              }}
              onOpenVideos={() => setActiveTab('videos')}
              onCreateVideo={() => {
                setActiveTab('videos');
                setTimeout(() => {
                  window.dispatchEvent(new CustomEvent('lm:quick-create', { detail: { tab: 'videos' } }));
                }, 80);
              }}
              onCreatePost={() => {
                setActiveTab('social');
                setTimeout(() => {
                  window.dispatchEvent(new CustomEvent('lm:quick-create', { detail: { tab: 'social' } }));
                }, 60);
              }}
              onOpenAiCreatePost={() => {
                const promptText = 'انشر لي منشوراً مميزاً وجديداً في المجتمع باختيار صورة مناسبة من المنصة أو من الإنترنت';
                try {
                  localStorage.setItem('lm_ai_prefill_prompt', promptText);
                } catch {
                  // ignore
                }
                setActiveTab('ai');
                window.dispatchEvent(new CustomEvent('lm:ai-ask', { detail: { prompt: promptText } }));
              }}
            />
          )}
          {activeTab === 'settings' && (
            <ApiHubView lang={lang} />
          )}
          </Suspense>
        </AppViewErrorBoundary>
      </AppShell>

      {/* Global Real WebRTC Voice-Only Call Studio (Works across ALL tabs!) */}
      <WebRtcCallController
        currentUser={currentUser}
        allUsers={users}
        lang={lang}
        outgoingRequest={outgoingCall}
        onClearOutgoing={() => setOutgoingCall(null)}
      />

      {/* Global In-App Dynamic Notification Banner (Tapping Jumps Directly to the Event!) */}
      {liveToast && (
        <div
          style={{ top: 'max(14px, calc(env(safe-area-inset-top) + 10px))' }}
          className="fixed inset-x-3 z-[92] flex justify-center pointer-events-none"
        >
          <div
            onClick={() => {
              const target = liveToast;
              setLiveToast(null);
              markNotificationsRead(target.id);
              if (target.refTab === 'chat' && target.refId) {
                setPendingChatConvId(target.refId);
                try {
                  localStorage.setItem('lm_chat_conv_id', target.refId);
                  localStorage.setItem('lm_chat_in_thread', '1');
                } catch {
                  // ignore
                }
                setActiveTab('chat');
              } else if (target.refTab === 'live' && target.refId) {
                try {
                  localStorage.setItem('lm_live_focus_room_id', target.refId);
                } catch {
                  // ignore
                }
                setActiveTab('live');
              } else if (target.refTab === 'profile' && target.refId) {
                openProfile(target.refId);
              } else {
                setActiveTab(target.refTab || 'social');
              }
            }}
            className="pointer-events-auto w-full max-w-[390px] rounded-full bg-[#181922]/94 backdrop-blur-2xl border border-white/[0.16] shadow-[0_18px_46px_rgba(0,0,0,0.65)] px-3.5 py-2.5 flex items-center gap-2.5 cursor-pointer hover:bg-[#222430] transition-all"
          >
            <span className="w-8 h-8 rounded-full bg-[#25F4EE]/15 text-[#25F4EE] flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1 text-start">
              <div className="text-xs font-bold text-white truncate">{liveToast.actorName}</div>
              <div className="text-[11.5px] text-[#D4D4D8] truncate">{liveToast.text}</div>
            </div>
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setLiveToast(null);
              }}
              aria-label="إغلاق الإشعار"
              className="w-7 h-7 rounded-full hover:bg-white/10 text-[#9E9EA8] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Global Universal Context-Aware Share Sheet */}
      <ShareSheetModal
        payload={sharePayload}
        currentUser={currentUser}
        onClose={() => setSharePayload(null)}
      />
    </LayoutProvider>
  );
}

export default App;
