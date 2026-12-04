import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowUp,
  Bookmark,
  Check,
  Globe,
  Grid,
  Heart,
  Lock,
  MapPin,
  MessageCircle,
  Pin,
  Play,
  Repeat2,
  ShieldBan,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { Lang, PostPoll, ShortVideoItem, SocialPost, UserProfile } from '../../types';
import { RichMessageText, UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { formatCompactExternalUrl, validateOfficialProfileWebsite } from '../../lib/safeExternalUrl';
import type { SharePayload } from '../shared/ShareSheetModal';
const ProfileQrModal = React.lazy(() =>
  import('./ProfileQrModal').then(m => ({ default: m.ProfileQrModal }))
);
import { ProfileEditorFullPage, type ProfileEditorInitialSection } from './ProfileEditorFullPage';
import { ChromeArrowButton } from '../shared/HardwareUI';
import {
  CoverCanvasIcon,
  CreatePostSpark2026Icon,
  DefaultProfileCoverArt,
  NavAiIcon,
  NavCommunityIcon,
  NavPulseIcon,
  PortraitStudioIcon,
  StoryActiveEmblem2026,
  CreateVideoSpark2026Icon,
  PrivateLock2026Icon,
  StylusEditIcon,
  UnifiedShareQr2026Icon,
} from '../shared/Icons2026Pro';
import { type ActionMenuExtraItem, ActionMenuOrb } from '../shared/ActionOrb2026';
import { CloseOrbButton, PublishActionButton } from '../shared/ModalChrome2026';
import { buildPostSharePayload, SocialPostCard } from '../social/SocialPostCard';
import { SocialLightboxModal, SocialQuoteComposerModal, SocialReactorsSheet } from '../social/SocialModals';
import { SocialAudioHubPortal } from '../social/SocialAudioLibraryModal';
import { api, apiGet, apiPost } from '../../lib/api';
import { t } from '../../lib/i18n';
import { formatShortDisplayName } from '../../lib/nameFormat';
import { useRelativeTimeTick } from '../../lib/time';
import { useBackLayer } from '../../context/LayoutContext';

interface ProfileViewProps {
  profileUserId: string;
  currentUser: UserProfile;
  lang: Lang;
  onProfileUpdated: (u: UserProfile) => void;
  onMessageUser: (targetUserId: string) => void;
  onOpenProfile: (uid: string) => void;
  onOpenProfileByUsername?: (username: string) => void;
  onOpenHashtag?: (tag: string) => void;
  onShare?: (payload: SharePayload) => void;
  onOpenPostComments?: (postId: string) => void;
  onOpenVideo?: (videoId: string) => void;
  onOpenVideos: () => void;
  onCreatePost?: () => void;
  onOpenAiCreatePost?: () => void;
  onCreateVideo?: () => void;
}

function compactNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function ProfileView({
  profileUserId,
  currentUser,
  lang,
  onProfileUpdated,
  onMessageUser,
  onOpenProfile,
  onOpenProfileByUsername,
  onOpenHashtag,
  onShare,
  onOpenPostComments,
  onOpenVideo,
  onOpenVideos,
  onCreatePost,
  onOpenAiCreatePost,
  onCreateVideo,
}: ProfileViewProps) {
  useRelativeTimeTick(30_000);
  const [profileUser, setProfileUser] = useState<UserProfile | null>(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [isFriend, setIsFriend] = useState(false);
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [isBlockedFromViewing, setIsBlockedFromViewing] = useState(false);
  const [hasActiveStory, setHasActiveStory] = useState(false);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [videos, setVideos] = useState<ShortVideoItem[]>([]);
  const [savedPosts, setSavedPosts] = useState<SocialPost[]>([]);
  const [savedVideos, setSavedVideos] = useState<ShortVideoItem[]>([]);
  const [likedPosts, setLikedPosts] = useState<SocialPost[]>([]);
  const [savedFilter, setSavedFilter] = useState<'all' | 'posts' | 'videos'>('all');
  const [revealedSensitivePosts, setRevealedSensitivePosts] = useState<Record<string, boolean>>({});
  const [followersList, setFollowersList] = useState<UserProfile[]>([]);
  const [followingList, setFollowingList] = useState<UserProfile[]>([]);
  const [tab, setTab] = useState<'posts' | 'videos' | 'media' | 'likes' | 'saved'>('posts');
  const [loading, setLoading] = useState(true);
  const [qrOpen, setQrOpen] = useState(false);
  const [stickyHeaderVisible, setStickyHeaderVisible] = useState(false);
  const [tabsFloating, setTabsFloating] = useState(false);
  const coverSentinelRef = useRef<HTMLDivElement | null>(null);
  const tabsSentinelRef = useRef<HTMLDivElement | null>(null);

  // Interactive Followers / Following Directory Sheet
  const [peopleSheet, setPeopleSheet] = useState<'followers' | 'following' | null>(null);

  // 2026 Full-Page Profile & Identity Studio
  const [editOpen, setEditOpen] = useState(false);
  const [editSection, setEditSection] = useState<ProfileEditorInitialSection>('identity');

  // Unified Post Card interactive state (music, lightbox, quote, reactors, following map)
  const [playingPostMusicId, setPlayingPostMusicId] = useState<string | null>(null);
  const [followingAuthorMap, setFollowingAuthorMap] = useState<Record<string, boolean>>({});
  const [lightbox, setLightbox] = useState<{ urls: string[]; index: number; caption: string; author: string } | null>(null);
  const [quotePost, setQuotePost] = useState<SocialPost | null>(null);
  const [reactorsPost, setReactorsPost] = useState<SocialPost | null>(null);
  const [audioHubPost, setAudioHubPost] = useState<SocialPost | null>(null);
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);

  // Edit Own Pulse Video Modal
  const [editingVideo, setEditingVideo] = useState<ShortVideoItem | null>(null);
  const [editVidTitle, setEditVidTitle] = useState('');
  const [editVidDesc, setEditVidDesc] = useState('');
  const [editVidTags, setEditVidTags] = useState('');
  const [savingVideo, setSavingVideo] = useState(false);

  const isMe = profileUserId === currentUser.id;

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setIsBlockedFromViewing(false);
    try {
      const res = await apiGet<{
        ok: boolean;
        blocked?: boolean;
        user: UserProfile;
        isFollowing: boolean;
        followsViewer?: boolean;
        isFriend?: boolean;
        blockedByMe?: boolean;
        hasActiveStory?: boolean;
        posts: SocialPost[];
        videos: ShortVideoItem[];
        savedPosts?: SocialPost[];
        savedVideos?: ShortVideoItem[];
        likedPosts?: SocialPost[];
        followersList?: UserProfile[];
        followingList?: UserProfile[];
      }>(`/api/users/${profileUserId}/profile?viewerId=${currentUser.id}`);
      setProfileUser(res.user);
      setIsFollowing(res.isFollowing);
      setIsFriend(Boolean(res.isFriend));
      setBlockedByMe(Boolean(res.blockedByMe));
      setHasActiveStory(Boolean(res.hasActiveStory));
      setPosts(res.posts);
      setVideos(res.videos);
      setSavedPosts(res.savedPosts || []);
      setSavedVideos(res.savedVideos || []);
      setLikedPosts(res.likedPosts || []);
      setFollowersList(res.followersList || []);
      setFollowingList(res.followingList || []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('غير متاح') || msg.includes('403')) {
        setIsBlockedFromViewing(true);
        setProfileUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, [profileUserId, currentUser.id]);

  async function toggleBlockUser() {
    if (!profileUser || isMe) return;
    if (blockedByMe) {
      await api(`/api/users/${profileUser.id}/block?blockerId=${encodeURIComponent(currentUser.id)}`, { method: 'DELETE' });
      setBlockedByMe(false);
    } else {
      await apiPost(`/api/users/${profileUser.id}/block`, { blockerId: currentUser.id });
      setBlockedByMe(true);
      setIsFollowing(false);
      setIsFriend(false);
    }
  }

  useBackLayer(Boolean(peopleSheet), 'profile_people', () => setPeopleSheet(null));
  useBackLayer(qrOpen, 'profile_qr', () => setQrOpen(false));
  useBackLayer(editOpen, 'profile_edit', () => setEditOpen(false));
  useBackLayer(Boolean(editingVideo), 'profile_edit_vid', () => setEditingVideo(null));

  useEffect(() => {
    setPeopleSheet(null);
    setStickyHeaderVisible(false);
    setTabsFloating(false);
    setProfileUser(null);
    setTab('posts');
    loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    const onPullRefresh = (ev: Event) => {
      const targetTab = (ev as CustomEvent<{ tab?: string }>).detail?.tab;
      if (targetTab === 'profile') {
        void loadProfile();
      }
    };
    window.addEventListener('lm:pull-refresh', onPullRefresh);
    return () => window.removeEventListener('lm:pull-refresh', onPullRefresh);
  }, [loadProfile]);

  useEffect(() => {
    const el = coverSentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      entries => {
        setStickyHeaderVisible(!entries[0]?.isIntersecting);
      },
      { threshold: 0.05 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [profileUser?.id]);

  useEffect(() => {
    const el = tabsSentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      entries => {
        const entry = entries[0];
        if (!entry) return;
        setTabsFloating(!entry.isIntersecting && entry.boundingClientRect.top < 40);
      },
      { threshold: 0 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [profileUser?.id]);

  function scrollToProfileTop() {
    const scroller = tabsSentinelRef.current?.closest('main') as HTMLElement | null;
    if (scroller) {
      scroller.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  async function togglePinPost(postId: string) {
    if (!isMe || !profileUser) return;
    try {
      const res = await apiPost<{ ok: boolean; pinnedPostId: string | null; user: UserProfile }>(
        `/api/users/${currentUser.id}/pin-post`,
        { postId }
      );
      if (res.user) {
        setProfileUser(res.user);
        onProfileUpdated(res.user);
      }
      await loadProfile();
    } catch {
      // ignore
    }
  }

  function openEditStudio(initial: ProfileEditorInitialSection = 'identity') {
    if (!profileUser) return;
    setEditSection(initial);
    setEditOpen(true);
  }

  const patchAllPostLists = useCallback((postId: string, updater: (p: SocialPost) => SocialPost) => {
    setPosts(prev => prev.map(p => (p.id === postId ? updater(p) : p)));
    setLikedPosts(prev => prev.map(p => (p.id === postId ? updater(p) : p)));
    setSavedPosts(prev => prev.map(p => (p.id === postId ? updater(p) : p)));
  }, []);

  useEffect(() => {
    return () => {
      musicAudioRef.current?.pause();
      musicAudioRef.current = null;
    };
  }, []);

  async function handleProfilePostReact(postId: string, reactionId: string, forceSet = false) {
    // 0ms optimistic live reaction/like update inside Profile across Posts, Likes, and Saved!
    patchAllPostLists(postId, p => {
      const curRx = { ...(p.reactions || {}) };
      const prevMine = p.myReaction || null;
      if (forceSet && prevMine === reactionId) return p;
      let nextMine: string | null = reactionId;
      let delta = 0;
      if (prevMine === reactionId && !forceSet) {
        if (curRx[reactionId]) curRx[reactionId] = Math.max(0, curRx[reactionId] - 1);
        nextMine = null;
        delta = -1;
      } else {
        if (prevMine && curRx[prevMine]) curRx[prevMine] = Math.max(0, curRx[prevMine] - 1);
        else delta = 1;
        curRx[reactionId] = (curRx[reactionId] || 0) + 1;
      }
      return {
        ...p,
        reactions: curRx,
        myReaction: nextMine,
        score: Math.max(0, (p.score || 0) + delta),
        likesCount: Math.max(0, (p.likesCount || 0) + delta),
        likedByMe: Boolean(nextMine),
      };
    });
    try {
      const res = await apiPost<{
        ok: boolean;
        score: number;
        reactions: Record<string, number>;
        myReaction: string | null;
      }>(`/api/posts/${postId}/react`, {
        userId: currentUser.id,
        reaction: reactionId,
        forceSet,
      });
      patchAllPostLists(postId, p => ({
        ...p,
        score: res.score,
        likesCount: res.score,
        reactions: res.reactions,
        myReaction: res.myReaction,
        likedByMe: Boolean(res.myReaction),
      }));
    } catch {
      loadProfile();
    }
  }

  async function toggleFollow() {
    if (!profileUser || isMe) return;
    const prevFollow = isFollowing;
    setIsFollowing(!prevFollow);
    setProfileUser(prev =>
      prev
        ? { ...prev, followersCount: Math.max(0, prev.followersCount + (prevFollow ? -1 : 1)) }
        : prev
    );
    try {
      const res = await apiPost<{ ok: boolean; following: boolean; followersCount: number }>(
        `/api/users/${profileUser.id}/follow`,
        { followerId: currentUser.id }
      );
      setIsFollowing(res.following);
      setProfileUser(prev => (prev ? { ...prev, followersCount: res.followersCount } : prev));
      loadProfile();
    } catch {
      setIsFollowing(prevFollow);
    }
  }

  async function handleSavePostEdit(postId: string, content: string) {
    const clean = content.trim();
    if (!clean) return;
    await api(`/api/posts/${postId}`, {
      method: 'PATCH',
      body: JSON.stringify({ userId: currentUser.id, content: clean }),
    });
    patchAllPostLists(postId, p => ({ ...p, content: clean, isEdited: true }));
  }

  async function deletePost(postId: string) {
    await api(`/api/posts/${postId}?userId=${encodeURIComponent(currentUser.id)}`, { method: 'DELETE' });
    setPosts(prev => prev.filter(p => p.id !== postId));
    setLikedPosts(prev => prev.filter(p => p.id !== postId));
    setSavedPosts(prev => prev.filter(p => p.id !== postId));
  }

  async function undoRepost(postId: string) {
    await apiPost(`/api/posts/${postId}/repost`, { userId: currentUser.id });
    setPosts(prev => prev.filter(p => !(p.id === postId && p.repostedBy?.userId === currentUser.id)));
    await loadProfile();
  }

  async function handleRepost(postId: string) {
    try {
      const res = await apiPost<{ ok: boolean; reposted: boolean; sharesCount: number }>(
        `/api/posts/${postId}/repost`,
        { userId: currentUser.id }
      );
      patchAllPostLists(postId, p => ({ ...p, repostedByMe: res.reposted, sharesCount: res.sharesCount }));
      await loadProfile();
    } catch {
      // ignore
    }
  }

  async function handleToggleSavePost(postId: string) {
    patchAllPostLists(postId, p => ({ ...p, savedByMe: !p.savedByMe }));
    try {
      const res = await apiPost<{ ok: boolean; saved: boolean }>(`/api/posts/${postId}/save`, { userId: currentUser.id });
      patchAllPostLists(postId, p => ({ ...p, savedByMe: res.saved }));
      if (!res.saved) {
        setSavedPosts(prev => prev.filter(p => p.id !== postId));
      }
    } catch {
      // ignore
    }
  }

  async function handlePollVote(postId: string, optionId: string) {
    try {
      const res = await apiPost<{ ok: boolean; poll: PostPoll }>(`/api/posts/${postId}/poll-vote`, {
        userId: currentUser.id,
        optionId,
      });
      patchAllPostLists(postId, p => ({ ...p, poll: res.poll }));
    } catch {
      // ignore
    }
  }

  async function handleToggleFollowAuthor(authorId: string) {
    if (profileUser && authorId === profileUser.id) {
      await toggleFollow();
      return;
    }
    const prevState = Boolean(followingAuthorMap[authorId]);
    setFollowingAuthorMap(prev => ({ ...prev, [authorId]: !prevState }));
    try {
      const res = await apiPost<{ ok: boolean; following: boolean }>(
        `/api/users/${encodeURIComponent(authorId)}/follow`,
        { followerId: currentUser.id }
      );
      setFollowingAuthorMap(prev => ({ ...prev, [authorId]: Boolean(res.following) }));
    } catch {
      setFollowingAuthorMap(prev => ({ ...prev, [authorId]: prevState }));
    }
  }

  function handleTogglePostMusic(postId: string, musicUrl: string) {
    if (playingPostMusicId === postId) {
      musicAudioRef.current?.pause();
      musicAudioRef.current = null;
      setPlayingPostMusicId(null);
      return;
    }
    musicAudioRef.current?.pause();
    const audio = new Audio(musicUrl);
    audio.loop = true;
    audio.onended = () => setPlayingPostMusicId(null);
    audio.onerror = () => setPlayingPostMusicId(null);
    musicAudioRef.current = audio;
    setPlayingPostMusicId(postId);
    void audio.play().catch(() => setPlayingPostMusicId(null));
  }

  function handleSharePost(post: SocialPost) {
    if (!onShare) return;
    onShare(
      buildPostSharePayload(post, nextCount => {
        patchAllPostLists(post.id, p => ({ ...p, sharesCount: nextCount }));
      })
    );
  }

  function renderUnifiedPostCard(
    post: SocialPost,
    opts?: { keyPrefix?: string; pinnedLabel?: string | null; extraMenuItems?: ActionMenuExtraItem[] }
  ) {
    const key = `${opts?.keyPrefix || 'post'}_${post.id}`;
    const followingAuthor =
      profileUser && post.userId === profileUser.id
        ? isFollowing
        : Boolean(followingAuthorMap[post.userId]);
    return (
      <div
        key={key}
        onClick={() => onOpenPostComments?.(post.id)}
        className="cursor-pointer hover:bg-white/[0.015] transition-colors"
      >
        <SocialPostCard
          post={post}
          currentUserId={currentUser.id}
          lang={lang}
          isFollowingAuthor={followingAuthor}
          isMusicPlaying={playingPostMusicId === post.id}
          isSensitiveRevealed={Boolean(revealedSensitivePosts[post.id])}
          pinnedLabel={opts?.pinnedLabel || null}
          extraMenuItems={opts?.extraMenuItems}
          onRevealSensitive={pid => setRevealedSensitivePosts(prev => ({ ...prev, [pid]: true }))}
          onToggleFollow={aid => void handleToggleFollowAuthor(aid)}
          onToggleSave={pid => void handleToggleSavePost(pid)}
          onReact={(pid, rxId, forceSet) => void handleProfilePostReact(pid, rxId, forceSet)}
          onPollVote={(pid, oid) => void handlePollVote(pid, oid)}
          onSaveEdit={(pid, txt) => handleSavePostEdit(pid, txt)}
          onDelete={pid => void deletePost(pid)}
          onOpenDetail={pid => onOpenPostComments?.(pid)}
          onOpenQuote={p => setQuotePost(p)}
          onOpenReactors={p => setReactorsPost(p)}
          onOpenAudioHub={p => setAudioHubPost(p)}
          onToggleMusic={handleTogglePostMusic}
          onOpenLightbox={setLightbox}
          onSharePost={handleSharePost}
          onOpenProfile={onOpenProfile}
          onOpenProfileByUsername={onOpenProfileByUsername}
          onSelectHashtag={tag => {
            if (tag) onOpenHashtag?.(tag);
          }}
        />
      </div>
    );
  }

  function openVideoEditor(v: ShortVideoItem) {
    setEditingVideo(v);
    setEditVidTitle(v.title);
    setEditVidDesc(v.description || '');
    setEditVidTags(v.tags || '');
  }

  async function saveEditedVideo(e: React.FormEvent) {
    e.preventDefault();
    if (!editingVideo || !editVidTitle.trim() || savingVideo) return;
    setSavingVideo(true);
    try {
      await api(`/api/videos/${editingVideo.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          userId: currentUser.id,
          title: editVidTitle.trim(),
          description: editVidDesc.trim(),
          tags: editVidTags.trim(),
        }),
      });
      setEditingVideo(null);
      await loadProfile();
    } finally {
      setSavingVideo(false);
    }
  }

  async function deleteVideo(videoId: string) {
    await api(`/api/videos/${videoId}?userId=${currentUser.id}`, { method: 'DELETE' });
    setVideos(prev => prev.filter(v => v.id !== videoId));
  }

  if (loading && !profileUser) {
    return (
      <div className="min-h-full w-full bg-[#121212] text-[#F2F2F5]">
        <div className="max-w-[720px] mx-auto pb-28 animate-pulse">
          <div className="h-44 sm:h-56 w-full bg-white/[0.05]" />
          <div className="px-4 sm:px-6 -mt-12 space-y-5">
            <div className="flex items-end justify-between">
              <div className="w-24 h-24 rounded-full bg-[#1E1F28] border-4 border-[#121212]" />
              <div className="flex gap-2">
                <div className="w-10 h-10 rounded-full bg-white/[0.06]" />
                <div className="w-28 h-10 rounded-xl bg-white/[0.06]" />
              </div>
            </div>
            <div className="space-y-2">
              <div className="h-6 w-44 rounded-lg bg-white/[0.08]" />
              <div className="h-3.5 w-64 rounded-lg bg-white/[0.05]" />
            </div>
            <div className="flex gap-8">
              <div className="h-5 w-16 rounded-lg bg-white/[0.06]" />
              <div className="h-5 w-16 rounded-lg bg-white/[0.06]" />
              <div className="h-5 w-16 rounded-lg bg-white/[0.06]" />
            </div>
            <div className="space-y-4 pt-4">
              <div className="h-28 rounded-2xl bg-white/[0.04]" />
              <div className="h-44 rounded-2xl bg-white/[0.04]" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (isBlockedFromViewing) {
    return (
      <div className="min-h-full w-full bg-[#121212] flex flex-col items-center justify-center gap-3 px-6 text-center">
        <div className="w-14 h-14 rounded-full bg-[#1E1F28] flex items-center justify-center text-[#FF595A]">
          <ShieldBan className="w-6 h-6" />
        </div>
        <div className="text-base font-bold text-white">هذا الملف الشخصي غير متاح</div>
        <p className="text-xs text-[#8E8E93] max-w-xs leading-relaxed">
          قام صاحب هذا الحساب بتقييد الوصول إلى ملفه الشخصي وبثوثه المباشرة.
        </p>
      </div>
    );
  }

  if (!profileUser) {
    return (
      <div className="min-h-full w-full bg-[#121212] flex items-center justify-center text-xs text-[#7A7A85]">
        لم يتم العثور على هذا الحساب.
      </div>
    );
  }

  const websiteCheck = profileUser.website ? validateOfficialProfileWebsite(profileUser.website) : null;
  const websiteHref = websiteCheck?.ok ? websiteCheck.normalized : '';
  const compactWebsiteLabel = websiteHref ? formatCompactExternalUrl(websiteHref, 28) : '';

  const profileTabItems: Array<{
    id: 'posts' | 'videos' | 'media' | 'likes' | 'saved';
    label: string;
    shortLabel: string;
    indicatorClass: string;
    renderIcon: (active: boolean) => React.ReactNode;
  }> = [
    {
      id: 'posts',
      label: lang === 'ar' ? `المنشورات (${posts.length})` : `Posts (${posts.length})`,
      shortLabel: lang === 'ar' ? 'المنشورات' : 'Posts',
      indicatorClass: 'bg-[#FE2C55]',
      renderIcon: active => <NavCommunityIcon active={active} className="w-5 h-5" />,
    },
    {
      id: 'videos',
      label: lang === 'ar' ? `نبض (${videos.length})` : `Pulse (${videos.length})`,
      shortLabel: lang === 'ar' ? 'نبض' : 'Pulse',
      indicatorClass: 'bg-[#25F4EE]',
      renderIcon: active => <NavPulseIcon active={active} className="w-5 h-5" />,
    },
    {
      id: 'media',
      label: lang === 'ar' ? 'الوسائط' : 'Media',
      shortLabel: lang === 'ar' ? 'الوسائط' : 'Media',
      indicatorClass: 'bg-[#FBBF24]',
      renderIcon: active => <Grid className={`w-4 h-4 ${active ? 'text-[#FBBF24]' : ''}`} />,
    },
    {
      id: 'likes',
      label: lang === 'ar' ? `الإعجابات (${likedPosts.length})` : `Likes (${likedPosts.length})`,
      shortLabel: lang === 'ar' ? 'الإعجابات' : 'Likes',
      indicatorClass: 'bg-[#FE2C55]',
      renderIcon: active => <Heart className={`w-4 h-4 ${active ? 'text-[#FE2C55] fill-current' : ''}`} />,
    },
    ...(isMe
      ? [
          {
            id: 'saved' as const,
            label:
              lang === 'ar'
                ? `المحفوظات (${savedPosts.length + savedVideos.length})`
                : `Saved (${savedPosts.length + savedVideos.length})`,
            shortLabel: lang === 'ar' ? 'المحفوظات' : 'Saved',
            indicatorClass: 'bg-[#34D399]',
            renderIcon: (active: boolean) => (
              <Bookmark className={`w-5 h-5 ${active ? 'text-[#FE2C55] fill-current' : ''}`} />
            ),
          },
        ]
      : []),
  ];

  function renderProfileTabButtons(floatingMode: boolean) {
    return profileTabItems.map(item => {
      const active = tab === item.id;
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => {
            setTab(item.id);
            if (floatingMode) {
              scrollToProfileTop();
            }
          }}
          className={`${
            floatingMode ? 'pb-2 text-[12.5px]' : 'pb-3 text-[13px]'
          } font-semibold flex items-center gap-1.5 cursor-pointer transition-colors relative shrink-0 ${
            active ? 'text-white' : 'text-[#A1A1AA] hover:text-white'
          }`}
        >
          {item.renderIcon(active)}
          <span>{floatingMode ? item.shortLabel : item.label}</span>
          {active && (
            <span className={`absolute bottom-0 inset-x-0 h-[2.5px] rounded-full ${item.indicatorClass}`} />
          )}
        </button>
      );
    });
  }

  return (
    <div className="min-h-full w-full lm-surface-canvas text-[#F2F2F5] relative overflow-x-clip transition-colors duration-300">
      {/* Containerless Floating Top Tabs Strip when scrolled past inline tabs — click any tab to switch & return to top */}
      {tabsFloating && (
        <div
          style={{ paddingTop: 'max(10px, env(safe-area-inset-top))' }}
          className="fixed top-0 inset-x-0 md:ps-[76px] z-40 px-3 sm:px-6 pb-2 bg-gradient-to-b from-black/85 via-black/45 to-transparent pointer-events-none"
        >
          <div className="pointer-events-auto max-w-[700px] mx-auto flex items-center justify-between gap-2">
            <div className="flex items-center gap-5 overflow-x-auto no-scrollbar">
              {renderProfileTabButtons(true)}
            </div>
            <button
              type="button"
              onClick={scrollToProfileTop}
              aria-label={lang === 'en' ? 'Back to top' : 'العودة للأعلى'}
              className="shrink-0 w-8 h-8 flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Floating Scroll-Reveal Profile Pill (visible past cover before reaching tabs) */}
      {stickyHeaderVisible && !tabsFloating && (
        <div
          style={{ top: 'max(10px, env(safe-area-inset-top))' }}
          className="sticky z-30 px-3 sm:px-6 pointer-events-none"
        >
          <div className="pointer-events-auto max-w-[660px] mx-auto rounded-full bg-[#181920]/84 backdrop-blur-xl border border-white/[0.1] px-3.5 py-2 shadow-xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <UserAvatar initials={profileUser.avatarInitials} avatarUrl={profileUser.avatarUrl} size={32} />
              <div className="min-w-0">
                <div className="text-sm font-bold text-white flex items-center gap-1.5 truncate">
                  <span className="truncate">{formatShortDisplayName(profileUser.displayName)}</span>
                  {profileUser.verified && <VerifiedIcon />}
                </div>
              </div>
            </div>
            {isMe ? (
              <button
                type="button"
                onClick={() => openEditStudio('identity')}
                className="h-8 px-3.5 rounded-full bg-white/[0.09] hover:bg-white/[0.15] text-xs font-semibold text-white cursor-pointer shrink-0"
              >
                {lang === 'ar' ? 'تعديل' : 'Edit'}
              </button>
            ) : (
              <button
                type="button"
                onClick={toggleFollow}
                className={`h-8 px-4 rounded-full text-xs font-bold cursor-pointer shrink-0 transition-colors ${
                  isFollowing ? 'bg-white/[0.08] text-[#E4E4E7] hover:bg-white/[0.12]' : 'bg-[#FE2C55] text-white hover:bg-[#EA284E]'
                }`}
              >
                {isFollowing ? (lang === 'ar' ? 'إلغاء المتابعة' : 'Unfollow') : lang === 'ar' ? 'متابعة' : 'Follow'}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="max-w-[720px] mx-auto pb-28">
        {/* 2026 BORDERLESS FULL-BLEED COVER (ZERO Outer Container Box — Matches Active Theme 100%) */}
        <div ref={coverSentinelRef} className="relative h-44 sm:h-56 w-full overflow-hidden lm-cover-canvas">
          {profileUser.coverUrl ? (
            profileUser.coverUrl.startsWith('grad:') ? (
              <div className="w-full h-full" style={{ background: profileUser.coverUrl.slice(5) }} />
            ) : (
              <img
                src={profileUser.coverUrl}
                alt=""
                className="w-full h-full object-cover"
              />
            )
          ) : (
            <DefaultProfileCoverArt />
          )}
          {/* Seamless Theme-Matched Melt into Active Surface Canvas */}
          <div className="pointer-events-none absolute inset-0 lm-cover-melt" />

          {isMe && (
            <button
              type="button"
              onClick={() => openEditStudio('cover')}
              className="absolute top-4 end-4 h-10 px-4 rounded-full bg-black/55 hover:bg-black/75 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer transition-colors"
            >
              <CoverCanvasIcon className="w-4 h-4" />
              <span>تخصيص الغلاف</span>
            </button>
          )}
        </div>

        {/* FLOATING BORDERLESS IDENTITY STAGE (Directly on Open Canvas — ZERO Containers!) */}
        <div className="px-4 sm:px-6 -mt-12 relative z-10 space-y-5">
          <div className="flex items-end justify-between gap-4 flex-wrap">
            <div className="relative">
              <div
                role={hasActiveStory || isMe ? 'button' : undefined}
                tabIndex={hasActiveStory || isMe ? 0 : undefined}
                title={
                  hasActiveStory
                    ? lang === 'en'
                      ? 'View active story'
                      : 'مشاهدة القصة النشطة'
                    : isMe
                      ? lang === 'en'
                        ? 'Edit photo'
                        : 'تعديل الصورة'
                      : undefined
                }
                onClick={() => {
                  if (hasActiveStory) {
                    window.dispatchEvent(
                      new CustomEvent('lm:open-user-story', { detail: { userId: profileUser.id } })
                    );
                  } else if (isMe) {
                    openEditStudio('avatar');
                  }
                }}
                onKeyDown={e => {
                  if ((hasActiveStory || isMe) && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    if (hasActiveStory) {
                      window.dispatchEvent(
                        new CustomEvent('lm:open-user-story', { detail: { userId: profileUser.id } })
                      );
                    } else if (isMe) {
                      openEditStudio('avatar');
                    }
                  }
                }}
                className={hasActiveStory || isMe ? 'cursor-pointer rounded-full' : ''}
              >
                {hasActiveStory ? (
                  <StoryActiveEmblem2026 size={92} />
                ) : (
                  <UserAvatar
                    initials={profileUser.avatarInitials}
                    avatarUrl={profileUser.avatarUrl}
                    size={92}
                  />
                )}
              </div>

              {/* 2026 Sculpted Portrait Studio Trigger */}
              {isMe && (
                <button
                  type="button"
                  onClick={() => openEditStudio('avatar')}
                  title="استوديو تعديل الصورة"
                  style={{ borderColor: 'var(--lm-bg, #121212)' }}
                  className="absolute -bottom-1 -end-1 w-9 h-9 rounded-full lm-blend-btn lm-blend-dark border-2 flex items-center justify-center cursor-pointer transition-colors"
                >
                  <PortraitStudioIcon className="w-[18px] h-[18px]" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 pb-1 flex-wrap">
              {/* Unified Share Profile + QR Identity Icon (Single Balanced 2026 Control) */}
              <button
                type="button"
                onClick={() => setQrOpen(true)}
                title={lang === 'ar' ? 'مشاركة الملف وبطاقة QR' : 'Share & Profile QR'}
                className="w-10 h-10 rounded-full bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.1] text-[#25F4EE] flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                <UnifiedShareQr2026Icon className="w-[21px] h-[21px]" />
              </button>
              {isMe ? (
                <button
                  type="button"
                  onClick={() => openEditStudio('identity')}
                  className="h-10 px-4 rounded-xl bg-[#1E1F28] hover:bg-[#272936] text-xs font-semibold text-white flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <StylusEditIcon className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'تعديل الملف' : 'Edit Profile'}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={toggleFollow}
                    className={`h-10 px-5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                      isFollowing
                        ? 'bg-white/[0.08] text-[#E4E4E7] border border-white/[0.1] hover:bg-white/[0.12]'
                        : 'bg-[#FE2C55] text-white hover:bg-[#EA284E]'
                    }`}
                  >
                    {isFollowing ? <UserCheck className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                    <span>{isFollowing ? (lang === 'ar' ? 'إلغاء المتابعة' : 'Unfollow') : lang === 'ar' ? 'متابعة' : 'Follow'}</span>
                  </button>

                  {!profileUser.isAiAccount && (
                    <button
                      type="button"
                      onClick={() => onMessageUser(profileUser.id)}
                      className="h-10 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-semibold text-[#25F4EE] flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>{lang === 'ar' ? 'مراسلة' : 'Message'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={toggleBlockUser}
                    title={blockedByMe ? 'إلغاء الحظر' : 'حظر هذا المستخدم'}
                    className={`w-10 h-10 rounded-xl flex items-center justify-center cursor-pointer transition-colors ${
                      blockedByMe
                        ? 'bg-[#FF595A]/20 text-[#FF595A] hover:bg-[#FF595A]/30'
                        : 'bg-[#1E1F28] hover:bg-[#FF595A]/15 text-[#A1A1AA] hover:text-[#FF595A]'
                    }`}
                  >
                    <ShieldBan className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Name + Handle + Bio + Location + Website */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                {formatShortDisplayName(profileUser.displayName)}
              </h1>
              {profileUser.verified && <VerifiedIcon />}
              {!isMe && isFriend && (
                <span className="text-[11px] font-semibold text-[#34D399]">· {lang === 'ar' ? 'أصدقاء' : 'Friends'}</span>
              )}
              {profileUser.isPrivate && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.08] text-[10.5px] text-[#C4C4CC]">
                  <Lock className="w-3 h-3" />
                  <span>{lang === 'ar' ? 'حساب خاص' : 'Private'}</span>
                </span>
              )}
              
            </div>

            {profileUser.bio && (
              <div className="text-[14px] text-[#E4E4E7] leading-relaxed whitespace-pre-wrap">
                <RichMessageText
                  text={profileUser.bio}
                  maxChars={200}
                  lang={lang}
                  onMentionClick={onOpenProfileByUsername}
                  onHashtagClick={onOpenHashtag}
                />
              </div>
            )}

            {(profileUser.location || websiteHref) && (
              <div className="flex items-center gap-4 flex-wrap pt-0.5 text-xs text-[#9E9EA8]">
                {profileUser.location && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#FBBF24]" />
                    <span>{profileUser.location}</span>
                    {isMe && profileUser.locationVisibility === 'private' && (
                      <span
                        title={lang === 'en' ? 'Private (only visible to you)' : 'خاص — يظهر لك فقط'}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-sky-400/10 border border-sky-400/25 text-[10px] font-bold text-sky-300"
                      >
                        <PrivateLock2026Icon active className="w-2.5 h-2.5" />
                        <span>{lang === 'en' ? 'Only you' : 'خاص'}</span>
                      </span>
                    )}
                  </span>
                )}
                {websiteHref && (
                  <a
                    href={websiteHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={websiteHref}
                    dir="ltr"
                    className="inline-flex items-center gap-1.5 lm-link-shine text-xs max-w-[240px] truncate"
                  >
                    <Globe className="w-3.5 h-3.5 shrink-0 text-[#34D399]" />
                    <span className="truncate">{compactWebsiteLabel}</span>
                  </a>
                )}
              </div>
            )}
          </div>

          {/* OPEN FLOATING EDITORIAL METRICS (ZERO Boxed Stat Cards!) */}
          <div className="flex items-center gap-6 sm:gap-9 pt-1">
            <div className="flex items-baseline gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FBBF24] self-center" />
              <span className="text-lg font-mono-num font-bold text-white">{posts.length + videos.length}</span>
              <span className="text-xs text-[#8E8E93]">{lang === 'ar' ? 'محتوى' : 'Posts'}</span>
            </div>

            <span className="w-px h-5 bg-white/[0.09]" />

            <button
              type="button"
              onClick={() => setPeopleSheet('followers')}
              className="flex items-baseline gap-2 group cursor-pointer"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#34D399] self-center" />
              <span className="text-lg font-mono-num font-bold text-white group-hover:text-[#6EE7B7] transition-colors">
                {compactNum(profileUser.followersCount)}
              </span>
              <span className="text-xs text-[#8E8E93] group-hover:text-white transition-colors">
                {lang === 'ar' ? 'متابِع' : 'Followers'}
              </span>
            </button>

            <span className="w-px h-5 bg-white/[0.09]" />

            <button
              type="button"
              onClick={() => setPeopleSheet('following')}
              className="flex items-baseline gap-2 group cursor-pointer"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#FB7185] self-center" />
              <span className="text-lg font-mono-num font-bold text-white group-hover:text-[#FDA4AF] transition-colors">
                {compactNum(profileUser.followingCount)}
              </span>
              <span className="text-xs text-[#8E8E93] group-hover:text-white transition-colors">
                {lang === 'ar' ? 'يتابع' : 'Following'}
              </span>
            </button>
          </div>

          {/* BORDERLESS FLOATING UNDERLINE TABS */}
          <div
            ref={tabsSentinelRef}
            className="pt-2 border-b border-white/[0.08] flex items-center gap-7 overflow-x-auto no-scrollbar"
          >
            {renderProfileTabButtons(false)}
          </div>

        {/* Content Area — Completely Open Borderless Feed (ZERO Card Boxes!) */}
        {tab === 'posts' ? (
          <div className="mt-3 divide-y divide-white/[0.08]">
            {posts.length === 0 ? (
              isMe ? (
                <div className="py-14 px-4 flex flex-col items-center text-center gap-4">
                  <button
                    type="button"
                    onClick={() => onCreatePost?.()}
                    className="group flex flex-col items-center gap-3 cursor-pointer"
                  >
                    <CreatePostSpark2026Icon className="w-14 h-14 transition-opacity group-hover:opacity-90" />
                    <div className="space-y-1">
                      <div className="text-sm font-bold text-white">
                        {lang === 'en' ? 'Share your first moment' : 'انشر أول منشور في حسابك'}
                      </div>
                      <p className="text-xs text-[#8E8E93] max-w-[280px]">
                        {lang === 'en'
                          ? 'Create a post directly or ask LM AI to write & find matching visuals for you.'
                          : 'ابدأ بكتابة منشور أو اطلب من الذكاء الاصطناعي تجهيز صورة ونشره فورًا في المجتمع.'}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
                    {onCreatePost && (
                      <button
                        type="button"
                        onClick={onCreatePost}
                        className="lm-blend-btn lm-blend-rose h-10 px-5 text-xs font-bold flex items-center gap-2 cursor-pointer"
                      >
                        <StylusEditIcon className="w-4 h-4" />
                        <span>{lang === 'en' ? 'Create Post' : 'نشر منشور الآن'}</span>
                      </button>
                    )}
                    {onOpenAiCreatePost && (
                      <button
                        type="button"
                        onClick={onOpenAiCreatePost}
                        className="h-10 px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-semibold text-white flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <NavAiIcon active className="w-4 h-4" />
                        <span>{lang === 'en' ? 'Publish with LM AI' : 'إنشاء ونشر بالذكاء الاصطناعي'}</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="py-16 text-center text-sm text-[#8E8E93]">
                  {lang === 'en' ? 'No posts yet' : 'لا توجد منشورات بعد'}
                </div>
              )
            ) : (
              posts.map(post => {
                const isRepostItem = Boolean(post.repostedBy);
                const isOwnOriginal = post.userId === currentUser.id;
                const isPinnedPost = Boolean(
                  profileUser.pinnedPostId && profileUser.pinnedPostId === post.id && !isRepostItem
                );
                const extraMenuItems: ActionMenuExtraItem[] = [];
                if (isMe && isOwnOriginal && !isRepostItem) {
                  extraMenuItems.push({
                    id: 'pin_post',
                    label: isPinnedPost
                      ? lang === 'en'
                        ? 'Unpin from profile'
                        : 'إلغاء التثبيت'
                      : lang === 'en'
                        ? 'Pin to top of profile'
                        : 'تثبيت في أعلى الملف',
                    icon: <Pin className="w-4 h-4 text-[#25F4EE]" />,
                    onClick: () => void togglePinPost(post.id),
                  });
                }
                if (isMe && isRepostItem && post.repostedBy?.userId === currentUser.id) {
                  extraMenuItems.push({
                    id: 'undo_repost',
                    label: lang === 'en' ? 'Undo repost' : 'إلغاء إعادة النشر',
                    icon: <Repeat2 className="w-4 h-4 text-[#34D399]" />,
                    onClick: () => void undoRepost(post.id),
                  });
                }
                return renderUnifiedPostCard(post, {
                  keyPrefix: isRepostItem ? 'rp' : 'orig',
                  pinnedLabel: isPinnedPost ? (lang === 'en' ? 'Pinned Post' : 'منشور مثبّت') : null,
                  extraMenuItems: extraMenuItems.length > 0 ? extraMenuItems : undefined,
                });
              })
            )}
          </div>
        ) : tab === 'videos' ? (
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {videos.length === 0 ? (
              isMe ? (
                <div className="col-span-full py-14 px-4 flex flex-col items-center text-center gap-4">
                  <button
                    type="button"
                    onClick={() => onCreateVideo?.()}
                    className="group flex flex-col items-center gap-3 cursor-pointer"
                  >
                    <CreateVideoSpark2026Icon className="w-14 h-14 transition-opacity group-hover:opacity-90" />
                    <div className="space-y-1">
                      <div className="text-sm font-bold text-white">
                        {lang === 'en' ? 'Publish your first Pulse video' : 'انشر أول فيديو في نبض'}
                      </div>
                      <p className="text-xs text-[#8E8E93] max-w-[280px]">
                        {lang === 'en'
                          ? 'Record with your camera or upload a normal video directly to your Pulse feed.'
                          : 'سجّل فيديو بالكاميرا أو ارفع فيديو من جهازك وانشره مباشرة بدون ذكاء اصطناعي.'}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onCreateVideo?.()}
                    className="h-9 px-5 rounded-full bg-white text-[#0B0B0F] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Video className="w-3.5 h-3.5" />
                    <span>{lang === 'en' ? 'Publish Video Now' : 'نشر فيديو الآن'}</span>
                  </button>
                </div>
              ) : (
                <div className="col-span-full py-16 text-center text-xs text-[#7A7A85]">لا توجد فيديوهات نبض بعد</div>
              )
            ) : (
              videos.map(v => (
                <div
                  key={v.id}
                  onClick={() => (onOpenVideo ? onOpenVideo(v.id) : onOpenVideos())}
                  className="group relative aspect-[9/14] rounded-2xl overflow-hidden bg-[#121217] border border-white/[0.09] text-start cursor-pointer"
                >
                  {v.posterUrl ? (
                    <img
                      src={v.posterUrl}
                      alt=""
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <video src={v.videoUrl || ''} muted className="w-full h-full object-cover" />
                  )}

                  {/* Edit / Remove Floating Orb on Own Pulse Videos */}
                  {isMe && (
                    <div className="absolute top-2 end-2 z-20">
                      <ActionMenuOrb
                        compact
                        editLabel="تعديل الفيديو"
                        removeLabel="إزالة الفيديو"
                        onEdit={() => openVideoEditor(v)}
                        onRemove={() => deleteVideo(v.id)}
                      />
                    </div>
                  )}

                  <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/90 via-black/45 to-transparent space-y-1">
                    <p className="text-[11.5px] text-white line-clamp-2 leading-snug">{v.title}</p>
                    <div className="flex items-center gap-1 text-[10.5px] font-mono-num text-white/80">
                      <Play className="w-3 h-3 fill-current text-[#FF2D55]" />
                      <span>{compactNum(v.viewsCount)}</span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : tab === 'media' ? (
          /* Instagram-Style 3-Column Square Photo Gallery */
          (() => {
            const mediaItems = posts.flatMap(p =>
              p.mediaUrls.map((url, idx) => ({ postId: p.id, url, key: `${p.id}_${idx}` }))
            );
            return mediaItems.length === 0 ? (
              <div className="py-16 text-center text-xs text-[#7A7A85]">
                {lang === 'en' ? 'No photos yet' : 'لا توجد صور منشورة بعد'}
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-3 gap-1.5 sm:gap-2">
                {mediaItems.map(item => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onOpenPostComments?.(item.postId)}
                    className="group relative aspect-square rounded-xl overflow-hidden bg-[#181920] cursor-pointer"
                  >
                    <img
                      src={item.url}
                      alt=""
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </button>
                ))}
              </div>
            );
          })()
        ) : tab === 'likes' ? (
          <div className="mt-3 divide-y divide-white/[0.08]">
            {likedPosts.length === 0 ? (
              <div className="py-16 text-center text-xs text-[#7A7A85]">
                {lang === 'en' ? 'No liked posts yet' : 'لا توجد منشورات معجَب بها بعد'}
              </div>
            ) : (
              likedPosts.map(post => renderUnifiedPostCard(post, { keyPrefix: 'liked' }))
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-5">
            {/* Sub-Filter Chips inside Saved */}
            <div className="flex items-center gap-1.5">
              {[
                { id: 'all' as const, label: `الكل (${savedPosts.length + savedVideos.length})` },
                { id: 'posts' as const, label: `المنشورات (${savedPosts.length})` },
                { id: 'videos' as const, label: `نبض (${savedVideos.length})` },
              ].map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSavedFilter(f.id)}
                  className={`px-3 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                    savedFilter === f.id
                      ? 'bg-[#34D399]/18 border border-[#34D399]/40 text-[#6EE7B7]'
                      : 'bg-white/[0.04] border border-white/[0.08] text-[#8E8E93] hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {savedPosts.length === 0 && savedVideos.length === 0 ? (
              <div className="py-16 text-center text-xs text-[#7A7A85]">لم تحفظ أي منشورات أو فيديوهات بعد</div>
            ) : (
              <>
                {(savedFilter === 'all' || savedFilter === 'posts') && savedPosts.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-[#A1A1AA]">المنشورات المحفوظة</div>
                    <div className="divide-y divide-white/[0.07]">
                      {savedPosts.map(post => renderUnifiedPostCard(post, { keyPrefix: 'saved' }))}
                    </div>
                  </div>
                )}

                {(savedFilter === 'all' || savedFilter === 'videos') && savedVideos.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold text-[#A1A1AA]">فيديوهات نبض المحفوظة</div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {savedVideos.map(v => (
                        <div
                          key={v.id}
                          onClick={() => (onOpenVideo ? onOpenVideo(v.id) : onOpenVideos())}
                          className="group relative aspect-[9/14] rounded-2xl overflow-hidden bg-[#121217] border border-white/[0.09] text-start cursor-pointer"
                        >
                          {v.posterUrl ? (
                            <img
                              src={v.posterUrl}
                              alt=""
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          ) : (
                            <video src={v.videoUrl || ''} muted className="w-full h-full object-cover" />
                          )}
                          <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/90 via-black/45 to-transparent space-y-1">
                            <p className="text-[11.5px] text-white line-clamp-2 leading-snug">{v.title}</p>
                            <div className="flex items-center gap-1 text-[10.5px] font-mono-num text-white/80">
                              <Play className="w-3 h-3 fill-current text-[#FF2D55]" />
                              <span>{compactNum(v.viewsCount)}</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
        </div>
      </div>

      {/* 2026 FULL-PAGE PROFILE & IDENTITY STUDIO */}
      {profileUser && (
        <ProfileEditorFullPage
          open={editOpen}
          user={profileUser}
          lang={lang}
          initialSection={editSection}
          onClose={() => setEditOpen(false)}
          onSaved={updated => {
            setProfileUser(updated);
            onProfileUpdated(updated);
            void loadProfile();
          }}
        />
      )}

      {/* EDIT OWN PULSE VIDEO MODAL */}
      <AnimatePresence>
        {editingVideo && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setEditingVideo(null)}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              onClick={e => e.stopPropagation()}
              onSubmit={saveEditedVideo}
              className="w-full max-w-[430px] rounded-[26px] bg-[#131319] border border-white/[0.13] p-5 space-y-3.5 shadow-2xl"
            >
              <div className="flex items-center justify-between pb-2.5 border-b border-white/[0.08]">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <StylusEditIcon className="w-4 h-4" />
                  <span>تعديل فيديو نبض</span>
                </div>
                <CloseOrbButton onClick={() => setEditingVideo(null)} />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-[#9E9EA8] px-1">العنوان</label>
                <textarea
                  rows={2}
                  value={editVidTitle}
                  onChange={e => setEditVidTitle(e.target.value)}
                  className="w-full rounded-2xl bg-[#0A0A0E] border border-white/[0.1] p-3 text-xs text-white outline-none resize-none focus:border-[#FBBF24]/50"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-[#9E9EA8] px-1">الوصف</label>
                <input
                  value={editVidDesc}
                  onChange={e => setEditVidDesc(e.target.value)}
                  className="w-full h-10 rounded-2xl bg-[#0A0A0E] border border-white/[0.1] px-3.5 text-xs text-white outline-none focus:border-[#FBBF24]/50"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-[#9E9EA8] px-1">الوسوم</label>
                <input
                  value={editVidTags}
                  onChange={e => setEditVidTags(e.target.value)}
                  placeholder="#تصوير #القاهرة"
                  className="w-full h-10 rounded-2xl bg-[#0A0A0E] border border-white/[0.1] px-3.5 text-xs text-white outline-none focus:border-[#FBBF24]/50"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingVideo(null)}
                  className="h-9 px-4 rounded-full bg-white/[0.07] text-xs text-[#C4C4CC] hover:text-white cursor-pointer"
                >
                  إلغاء
                </button>
                <PublishActionButton
                  type="submit"
                  variant="rose"
                  loading={savingVideo}
                  disabled={!editVidTitle.trim()}
                  label="حفظ"
                  loadingLabel="جارٍ الحفظ..."
                  icon={<Check className="w-3.5 h-3.5" />}
                />
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* FOLLOWERS / FOLLOWING INTERACTIVE DIRECTORY SHEET */}
      <AnimatePresence>
        {peopleSheet && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPeopleSheet(null)}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              onClick={e => e.stopPropagation()}
              className="w-full max-w-[380px] max-h-[65vh] rounded-[26px] bg-[#131319] border border-white/[0.13] overflow-hidden shadow-2xl flex flex-col"
            >
              <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
                <span className="text-xs font-semibold text-white">
                  {peopleSheet === 'followers' ? 'المتابِعون' : 'يتابع'}
                </span>
                <CloseOrbButton size="sm" onClick={() => setPeopleSheet(null)} />
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
                {(peopleSheet === 'followers' ? followersList : followingList).length === 0 ? (
                  <div className="py-12 text-center text-xs text-[#7A7A85]">القائمة فارغة حاليًا</div>
                ) : (
                  (peopleSheet === 'followers' ? followersList : followingList).map(u => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setPeopleSheet(null);
                        onOpenProfile(u.id);
                      }}
                      className="w-full px-4 py-3 flex items-center gap-3 hover:bg-white/[0.05] text-start cursor-pointer transition-colors"
                    >
                      <UserAvatar initials={u.avatarInitials} avatarUrl={u.avatarUrl} size={38} />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-white flex items-center gap-1 truncate">
                          <span>{u.displayName}</span>
                          {u.verified && <VerifiedIcon />}
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <SocialAudioHubPortal
        audioHubPost={audioHubPost}
        posts={posts}
        lang={lang}
        onClose={() => setAudioHubPost(null)}
        onOpenProfile={onOpenProfile}
        onOpenVideosWithAudio={onOpenVideos}
        onUseAudioInPost={() => {
          if (audioHubPost) onOpenPostComments?.(audioHubPost.id);
        }}
        onOpenPostDetail={pid => onOpenPostComments?.(pid)}
      />

      <SocialLightboxModal
        lightbox={lightbox}
        lang={lang}
        onClose={() => setLightbox(null)}
        onIndexChange={idx => setLightbox(cur => (cur ? { ...cur, index: idx } : null))}
        onUsePhoto={() => {
          setLightbox(null);
        }}
      />

      <SocialQuoteComposerModal
        post={quotePost}
        user={currentUser}
        lang={lang}
        onClose={() => setQuotePost(null)}
        onRepost={handleRepost}
        onUploadError={() => {}}
        onQuotePublished={loadProfile}
      />

      <SocialReactorsSheet
        post={reactorsPost}
        lang={lang}
        onClose={() => setReactorsPost(null)}
        onOpenProfile={onOpenProfile}
      />

      {qrOpen && (
        <React.Suspense fallback={null}>
          <ProfileQrModal
            open={qrOpen}
            user={profileUser}
            lang={lang}
            onShareProfile={
              onShare
                ? () => {
                    const usableAvatar =
                      profileUser.avatarUrl && !profileUser.avatarUrl.startsWith('lm:')
                        ? profileUser.avatarUrl
                        : null;
                    const usableCover =
                      profileUser.coverUrl && !profileUser.coverUrl.startsWith('lm:')
                        ? profileUser.coverUrl
                        : null;
                    onShare({
                      kind: 'profile',
                      targetId: profileUser.id,
                      title: profileUser.displayName,
                      subtitle: profileUser.location || 'ملف شخصي على منصة LM',
                      snippet: profileUser.bio || profileUser.location || 'ملف شخصي على منصة LM',
                      imageUrl: usableAvatar || usableCover || null,
                      avatarUrl: usableAvatar,
                      avatarInitials: profileUser.avatarInitials,
                      path: `/u/${profileUser.username}`,
                    });
                  }
                : undefined
            }
            onClose={() => setQrOpen(false)}
          />
        </React.Suspense>
      )}
    </div>
  );
}
