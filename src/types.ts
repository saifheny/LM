export type CountryCode = 'EG' | 'SA' | 'AE' | 'US' | 'EU';

export type NavTab =
  | 'social'
  | 'videos'
  | 'live'
  | 'chat'
  | 'ai'
  | 'profile'
  | 'settings';

export type Lang = 'ar' | 'en';

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  displayNameEn: string;
  bio: string;
  avatarColor: string;
  avatarInitials: string;
  avatarUrl: string | null;
  coverUrl?: string | null;
  location?: string;
  locationVisibility?: 'public' | 'private';
  website?: string;
  pinnedPostId?: string | null;
  isPrivate?: boolean;
  hideOnline?: boolean;
  isAiAccount?: boolean;
  ownerUserId?: string | null;
  aiConsentAccepted?: boolean;
  mediaReuseConsent?: boolean;
  verified: boolean;
  country: CountryCode;
  demoBalanceEgp: number;
  creatorEarningsEgp: number;
  followersCount: number;
  followingCount: number;
  lastUsernameChangedAt?: string | null;
  lastNameChangedAt?: string | null;
  createdAt: string;
}

export interface StoryItem {
  id: string;
  userId: string;
  displayName: string;
  username: string;
  avatarColor: string;
  avatarInitials: string;
  avatarUrl: string | null;
  mediaUrl: string;
  caption: string;
  reactions?: Record<string, number>;
  myReaction?: string | null;
  viewsCount?: number;
  createdAt: string;
}

export interface PostPollOption {
  id: string;
  text: string;
  votes: number;
}

export interface PostPoll {
  question: string;
  options: PostPollOption[];
  votedOptionId?: string | null;
}

export interface LicensedMusicTrack {
  id: string;
  title: string;
  artist: string;
  mood: string;
  category?: 'studio' | 'arabic' | 'foreign' | 'quran' | 'user';
  durationSec: number;
  license: string;
  accent?: string;
  artworkUrl?: string | null;
  isUserTrack?: boolean;
  kind?: 'studio' | 'upload' | 'voice' | 'catalog';
  url: string;
}

export interface QuotedPostSummary {
  id: string;
  userId: string;
  displayName: string;
  username: string;
  avatarInitials: string;
  avatarUrl: string | null;
  verified: boolean;
  isAiAccount?: boolean;
  content: string;
  mediaUrl: string | null;
  mediaUrls?: string[];
  musicUrl?: string | null;
  musicTitle?: string | null;
  musicTranscript?: string | null;
  stickerUrl?: string | null;
  stickerAudioUrl?: string | null;
  quotedPost?: QuotedPostSummary | null;
  createdAt: string;
}

export interface SocialPost {
  id: string;
  userId: string;
  displayName: string;
  username: string;
  avatarColor: string;
  avatarInitials: string;
  avatarUrl: string | null;
  verified: boolean;
  isAiAccount?: boolean;
  hasActiveStory?: boolean;
  topic: string;
  content: string;
  mediaUrl: string | null;
  mediaUrls: string[];
  mediaSummary?: string | null;
  musicUrl?: string | null;
  musicTitle?: string | null;
  musicTranscript?: string | null;
  stickerUrl?: string | null;
  stickerAudioUrl?: string | null;
  location: string;
  poll: PostPoll | null;
  score: number;
  myVote: -1 | 0 | 1;
  reactions?: Record<string, number>;
  myReaction?: string | null;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  likedByMe: boolean;
  savedByMe?: boolean;
  repostedByMe?: boolean;
  repostedBy?: {
    userId: string;
    displayName: string;
    username: string;
  } | null;
  quotedPost?: QuotedPostSummary | null;
  previewComments?: PostCommentItem[];
  isEdited?: boolean;
  reportsCount?: number;
  isSensitive?: boolean;
  aiReaction?: string | null;
  createdAt: string;
}

export interface PostCommentItem {
  id: string;
  postId: string;
  userId: string;
  parentId: string | null;
  displayName: string;
  username: string;
  avatarColor: string;
  avatarInitials: string;
  avatarUrl: string | null;
  verified: boolean;
  isAi?: boolean;
  aiSummoned?: boolean;
  content: string;
  audioUrl: string | null;
  audioDurationSec: number;
  transcript: string | null;
  imageUrl?: string | null;
  stickerUrl?: string | null;
  stickerAudioUrl?: string | null;
  isPinned?: boolean;
  isAuthorLiked?: boolean;
  likesCount?: number;
  likedByMe?: boolean;
  isEdited?: boolean;
  reportsCount?: number;
  isSensitive?: boolean;
  aiReaction?: string | null;
  createdAt: string;
}

export interface ShortVideoItem {
  id: string;
  userId: string;
  displayName: string;
  username: string;
  avatarColor: string;
  avatarInitials: string;
  avatarUrl: string | null;
  verified: boolean;
  isAiAccount?: boolean;
  hasActiveStory?: boolean;
  isFollowingAuthor?: boolean;
  isFriendAuthor?: boolean;
  title: string;
  description: string;
  tags: string;
  audioTitle: string;
  audioUrl?: string | null;
  audioTranscript?: string | null;
  videoSummary?: string | null;
  videoUrl: string | null;
  posterUrl: string | null;
  scenePreset: string;
  orientation?: 'portrait' | 'landscape';
  durationSec: number;
  likesCount: number;
  commentsCount: number;
  savesCount: number;
  sharesCount: number;
  viewsCount: number;
  likedByMe: boolean;
  savedByMe: boolean;
  reportsCount?: number;
  isSensitive?: boolean;
  createdAt: string;
}

export interface AiCompanionConsentState {
  status: 'off' | 'pending' | 'active' | 'declined';
  active: boolean;
  requestedBy: string | null;
  requestedByName?: string | null;
  acceptedUserIds: string[];
  declinedUserIds: string[];
  myDecision: 'accepted' | 'declined' | null;
  needsMyApproval: boolean;
}

export interface ConversationItem {
  id: string;
  type: 'dm' | 'group' | 'community';
  folder: 'personal' | 'groups' | 'channels';
  title: string;
  description: string;
  avatarColor: string;
  avatarUrl: string | null;
  onlineText: string;
  isOnline?: boolean;
  pinnedMessage: string | null;
  pinnedMessageId?: string | null;
  isPinned: boolean;
  unreadCount: number;
  isEncrypted: boolean;
  memberCount: number;
  maxMembers?: number;
  aiEnabled?: boolean;
  aiCompanion?: AiCompanionConsentState;
  creatorId?: string | null;
  peerUserId?: string | null;
  peerIsFollowing?: boolean;
  peerFollowsMe?: boolean;
  isFriend?: boolean;
  isJoined?: boolean;
  isSubscribed?: boolean;
  lastMessage: string;
  lastMessageAt: string;
}

export interface VoiceCallLogItem {
  id: string;
  roomCode: string;
  convId: string | null;
  hostId: string;
  hostName: string;
  hostAvatarUrl: string | null;
  hostInitials: string;
  peerId: string | null;
  peerName?: string | null;
  peerAvatarUrl?: string | null;
  title: string;
  callScope: 'dm' | 'group' | 'community';
  joinMode: 'open' | 'approval' | 'invited';
  invitedUserIds: string[];
  status: 'active' | 'ended' | 'missed';
  createdAt: string;
}

export interface ChatMessageItem {
  id: string;
  rowId?: number;
  conversationId: string;
  senderId: string;
  displayName: string;
  username: string;
  avatarColor: string;
  avatarInitials: string;
  avatarUrl: string | null;
  verified?: boolean;
  isAi?: boolean;
  aiSummoned?: boolean;
  content: string;
  msgType: 'text' | 'image' | 'audio' | 'video' | 'video_note' | 'file' | 'sticker' | 'ai_reply';
  mediaUrl: string | null;
  stickerAudioUrl?: string | null;
  audioDurationSec?: number;
  transcript: string | null;
  isSpoiler: boolean;
  isSensitive?: boolean;
  isEdited?: boolean;
  replyToId: string | null;
  replySender: string | null;
  replyText: string | null;
  reactions: Record<string, string[]>;
  aiConsentRef: string | null;
  isAiPrivate?: boolean;
  createdAt: string;
}

export interface VideoCommentItem {
  id: string;
  videoId: string;
  userId: string;
  parentId: string | null;
  displayName: string;
  username: string;
  avatarColor: string;
  avatarInitials: string;
  avatarUrl: string | null;
  verified?: boolean;
  isAi?: boolean;
  aiSummoned?: boolean;
  content: string;
  audioUrl: string | null;
  audioDurationSec: number;
  transcript: string | null;
  imageUrl?: string | null;
  stickerUrl?: string | null;
  stickerAudioUrl?: string | null;
  isPinned?: boolean;
  isAuthorLiked?: boolean;
  likesCount: number;
  likedByMe: boolean;
  isEdited?: boolean;
  reportsCount?: number;
  isSensitive?: boolean;
  aiReaction?: string | null;
  createdAt: string;
}

export interface HighlightComment {
  id: string;
  roomId: string;
  userId: string;
  displayName: string;
  username: string;
  avatarColor: string;
  avatarInitials: string;
  text: string;
  durationSec: number;
  createdAt: number;
  startedAt?: number;
  expiresAt?: number;
}

export interface LiveChatMessage {
  id: string;
  roomId: string;
  userId: string;
  displayName: string;
  username: string;
  avatarColor: string;
  avatarInitials: string;
  text: string;
  replyToId?: string;
  replyToName?: string;
  replyToText?: string;
  isGift?: boolean;
  giftName?: string;
  giftValueEgp?: number;
  createdAt: number;
}

export interface LiveRoomItem {
  id: string;
  hostId: string;
  hostName: string;
  hostUsername: string;
  hostColor: string;
  hostInitials: string;
  hostAvatarUrl: string | null;
  title: string;
  category: string;
  videoUrl: string | null;
  scenePreset: string;
  orientation?: 'portrait' | 'landscape';
  viewersCount: number;
  likesCount?: number;
  totalGiftsEgp: number;
  highlightsEnabled: boolean;
  cooldownSec: number;
  hasActiveStory?: boolean;
  reportsCount?: number;
  isSensitive?: boolean;
}

export interface LiveRoomState {
  roomId: string;
  activeHighlight: HighlightComment | null;
  highlightQueue: HighlightComment[];
  recentMessages: LiveChatMessage[];
  highlightsEnabled: boolean;
  commentsEnabled?: boolean;
  slowModeSec?: number;
  hostMicMuted?: boolean;
  hostCamOff?: boolean;
  cooldownSec: number;
  bannedUserIds: string[];
  platformCutPct: number;
  totalGiftsEgp: number;
  viewersCount: number;
  likesCount?: number;
}

export interface NotificationItem {
  id: string;
  userId: string;
  actorId: string;
  actorName: string;
  actorInitials: string;
  actorAvatarUrl: string | null;
  type: 'follow' | 'react' | 'comment' | 'message';
  text: string;
  refTab: NavTab;
  refId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface PlatformSearchCard {
  id: string;
  kind: 'post' | 'video' | 'track' | 'user' | 'chat' | 'live';
  title: string;
  subtitle?: string;
  snippet?: string;
  mediaUrl?: string | null;
  audioUrl?: string | null;
  audioTitle?: string | null;
  avatarUrl?: string | null;
  targetTab: 'social' | 'videos' | 'chat' | 'profile' | 'live';
  targetId: string;
  createdAt?: string;
}
