export const LIVE_CATEGORIES = ['عام', 'دردشة', 'تقنية', 'موسيقى', 'ألعاب', 'رياضة'] as const;

export interface LivePollPublic {
  id: string;
  roomId: string;
  question: string;
  totalVotes: number;
  myVote: string | null;
  options: Array<{ id: string; text: string; votes: number; percent: number }>;
  createdAt: number;
}

export interface PostLiveSummary {
  title: string;
  durationSec: number;
  peakViewers: number;
  likesCount: number;
  commentsCount: number;
}

export interface BlockedLiveUser {
  id: string;
  username: string;
  displayName: string;
  avatarInitials: string;
  avatarUrl: string | null;
}

export interface LiveReplyTarget {
  id: string;
  userId?: string;
  displayName: string;
  text: string;
}

export interface GoLiveBroadcastConfig {
  title: string;
  category: string;
  orientation: 'portrait' | 'landscape';
  facing: 'user' | 'environment';
  allowComments: boolean;
  slowMode: boolean;
  audience: 'everyone' | 'followers';
}

export function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.max(0, Math.floor(n)));
}

export function formatLiveDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}
