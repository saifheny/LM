import type { NavTab } from '../types';

export const APP_VALID_TABS: NavTab[] = ['social', 'videos', 'live', 'chat', 'ai', 'profile', 'settings'];

export interface ParsedAppRoute {
  tab: NavTab | null;
  postId: string | null;
  profileHandle: string | null;
  profileUserId: string | null;
  videoId: string | null;
  liveRoomId: string | null;
  chatConvId: string | null;
  callCode: string | null;
  hashtag: string | null;
  isNotFound: boolean;
}

export function parseAppRoute(pathname: string, search: string): ParsedAppRoute {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search || '');

  const postMatch = cleanPath.match(/^\/post\/([^/]+)$/);
  const userMatch = cleanPath.match(/^\/u\/([^/]+)$/);
  const videoMatch = cleanPath.match(/^\/pulse\/([^/]+)$/);
  const liveMatch = cleanPath.match(/^\/live\/([^/]+)$/);
  const callMatch = cleanPath.match(/^\/call\/([^/]+)$/);

  const rawTab = params.get('tab');
  const hasInvalidTabParam = Boolean(rawTab && !APP_VALID_TABS.includes(rawTab as NavTab));
  let tab: NavTab | null = rawTab && APP_VALID_TABS.includes(rawTab as NavTab) ? (rawTab as NavTab) : null;

  const isKnownPath =
    cleanPath === '/' ||
    cleanPath === '/index.html' ||
    Boolean(postMatch || userMatch || videoMatch || liveMatch || callMatch);
  const isNotFound = !isKnownPath || hasInvalidTabParam;

  const postId = postMatch ? decodeURIComponent(postMatch[1]) : params.get('post');
  const profileHandle = userMatch ? decodeURIComponent(userMatch[1]) : params.get('handle');
  const profileUserId = params.get('user');
  const videoId = videoMatch ? decodeURIComponent(videoMatch[1]) : params.get('video');
  const liveRoomId = liveMatch ? decodeURIComponent(liveMatch[1]) : params.get('live');
  const chatConvId = params.get('conv');
  const callCode = callMatch ? decodeURIComponent(callMatch[1]) : params.get('call');
  const hashtag = params.get('tag');

  if (!tab) {
    if (postId || hashtag) tab = 'social';
    else if (profileHandle || profileUserId) tab = 'profile';
    else if (videoId) tab = 'videos';
    else if (liveRoomId) tab = 'live';
    else if (chatConvId || callCode) tab = 'chat';
  }

  return {
    tab,
    postId: postId || null,
    profileHandle: profileHandle || null,
    profileUserId: profileUserId || null,
    videoId: videoId || null,
    liveRoomId: liveRoomId || null,
    chatConvId: chatConvId || null,
    callCode: callCode || null,
    hashtag: hashtag || null,
    isNotFound,
  };
}

export function buildAppRouteUrl(opts: {
  tab: NavTab;
  chatConvId?: string | null;
  profileUserId?: string | null;
  focusedPostId?: string | null;
  focusedVideoId?: string | null;
  hashtag?: string | null;
}): string {
  const params = new URLSearchParams();
  params.set('tab', opts.tab);

  if (opts.tab === 'social') {
    if (opts.focusedPostId) params.set('post', opts.focusedPostId);
    if (opts.hashtag) params.set('tag', opts.hashtag);
  } else if (opts.tab === 'videos' && opts.focusedVideoId) {
    params.set('video', opts.focusedVideoId);
  } else if (opts.tab === 'chat' && opts.chatConvId) {
    params.set('conv', opts.chatConvId);
  } else if (opts.tab === 'profile' && opts.profileUserId) {
    params.set('user', opts.profileUserId);
  }

  return `/?${params.toString()}`;
}
