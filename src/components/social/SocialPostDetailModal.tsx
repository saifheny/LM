import React, { useCallback, useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  CornerDownLeft,
  ExternalLink,
  Flag,
  Heart,
  Languages,
  MessageCircle,
  Mic,
  Music,
  Plus,
  Repeat2,
  Share2,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Lang, PostCommentItem, SocialPost, UserProfile } from '../../types';
import { AiSummonBadge, MARKDOWN_LINK_COMPONENTS, RichMessageText, UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { MediaCollageGrid } from '../shared/MediaCollageGrid';
import { ChromeArrowButton, ObsidianComposerPill } from '../shared/HardwareUI';
import { LiveVoiceRecorder, SmartVoicePill } from '../shared/VoiceStudio2026';
import { FacebookReactionButton, resolveReaction } from '../shared/TelegramReactions';
import { NavAiIcon, StylusEditIcon } from '../shared/Icons2026Pro';
import { ActionMenuOrb, QuickRemovePill } from '../shared/ActionOrb2026';
import { ReportContentModal, ReportRequest, SensitiveCommentShield, SensitiveMediaShield } from '../shared/SensitiveShield';
import { TranslateSheetModal } from '../shared/TranslateSheetModal';
import { CommentListSkeleton, EmptyState2026 } from '../shared/EmptyState2026';
import { useBackLayer } from '../../context/LayoutContext';
import { api, apiGet, apiPost, apiUploadFile } from '../../lib/api';
import { formatRelativeTime, useRelativeTimeTick } from '../../lib/time';
import { countTags, formatCount, isVideoMediaUrl, QuotedPostCard } from './socialHelpers';

interface SocialPostDetailModalProps {
  post: SocialPost | null;
  postId: string | null;
  user: UserProfile;
  lang: Lang;
  focusCommentId: string | null;
  lastWsEvent?: { event: string; payload: unknown; seq?: number } | null;
  isFollowingAuthor: boolean;
  isMusicPlaying: boolean;
  isSensitiveRevealed: boolean;
  onClose: () => void;
  onRevealSensitive: (postId: string) => void;
  onToggleFollow: (authorId: string) => void;
  onToggleSave: (postId: string) => void;
  onReact: (postId: string, reactionId: string, forceSet?: boolean) => void;
  onPollVote: (postId: string, optionId: string) => void;
  onOpenQuote: (post: SocialPost) => void;
  onOpenReactors: (post: SocialPost) => void;
  onOpenAudioHub: (post: SocialPost) => void;
  onToggleMusic: (postId: string, musicUrl: string) => void;
  onOpenLightbox: (payload: { urls: string[]; index: number; caption: string; author: string }) => void;
  onSharePost: (post: SocialPost) => void;
  onEditPost: (post: SocialPost) => void;
  onDeletePost: (postId: string) => void;
  onCommentsCountChange: (postId: string, count: number) => void;
  onUploadError: (err: unknown) => void;
  onOpenProfile?: (userId: string) => void;
  onOpenProfileByUsername?: (username: string) => void;
  onSelectHashtag?: (tag: string | null) => void;
}

/**
 * Isolated full-screen Post Detail & Threaded Comments view.
 * Keeps comment drafts, replies, voice recording, inline edits, AI typing state,
 * translations, and 30s time ticks scoped locally so typing doesn't re-render the feed.
 */
export const SocialPostDetailModal = React.memo(function SocialPostDetailModal({
  post,
  postId,
  user,
  lang,
  focusCommentId,
  lastWsEvent,
  isFollowingAuthor,
  isMusicPlaying,
  isSensitiveRevealed,
  onClose,
  onRevealSensitive,
  onToggleFollow,
  onToggleSave,
  onReact,
  onPollVote,
  onOpenQuote,
  onOpenReactors,
  onOpenAudioHub,
  onToggleMusic,
  onOpenLightbox,
  onSharePost,
  onEditPost,
  onDeletePost,
  onCommentsCountChange,
  onUploadError,
  onOpenProfile,
  onOpenProfileByUsername,
  onSelectHashtag,
}: SocialPostDetailModalProps) {
  useRelativeTimeTick(30_000);

  const [commentsByPost, setCommentsByPost] = useState<Record<string, PostCommentItem[]>>({});
  const [loadingCommentsByPost, setLoadingCommentsByPost] = useState<Record<string, boolean>>({});
  const [commentSort, setCommentSort] = useState<'latest' | 'top'>('latest');

  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem('lm_draft_social_comments');
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });
  const [replyParentByPost, setReplyParentByPost] = useState<
    Record<string, { id: string; name: string; snippet?: string; isAi?: boolean } | null>
  >({});
  const [replyAiModeByPost, setReplyAiModeByPost] = useState<Record<string, boolean>>({});
  const [recordingPostId, setRecordingPostId] = useState<string | null>(null);
  const [submittingCommentPost, setSubmittingCommentPost] = useState<string | null>(null);
  const [aiTypingPostId, setAiTypingPostId] = useState<string | null>(null);
  const [aiTypingParentByPost, setAiTypingParentByPost] = useState<Record<string, string | null>>({});
  const [expandedReplyCounts, setExpandedReplyCounts] = useState<Record<string, number>>({});

  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [savingCommentEdit, setSavingCommentEdit] = useState(false);

  const [commentTranslations, setCommentTranslations] = useState<Record<string, { text: string; lang: string }>>({});
  const [translatingCommentId, setTranslatingCommentId] = useState<string | null>(null);
  const [translateTargetComment, setTranslateTargetComment] = useState<{ id: string; content: string } | null>(null);
  const [revealedComments, setRevealedComments] = useState<Record<string, boolean>>({});
  const [reportRequest, setReportRequest] = useState<ReportRequest | null>(null);

  const handleClose = useCallback(() => {
    setRecordingPostId(null);
    onClose();
  }, [onClose]);

  useBackLayer(Boolean(postId), 'soc_detail', handleClose);

  const loadComments = useCallback(
    async (targetPostId: string, silent = false) => {
      if (!silent) {
        setLoadingCommentsByPost(prev => ({ ...prev, [targetPostId]: true }));
      }
      try {
        const res = await apiGet<{ ok: boolean; comments: PostCommentItem[] }>(
          `/api/posts/${targetPostId}/comments?userId=${encodeURIComponent(user.id)}`
        );
        setCommentsByPost(prev => ({ ...prev, [targetPostId]: res.comments }));
        onCommentsCountChange(targetPostId, res.comments.length);
      } catch {
        // ignore network hiccup
      } finally {
        if (!silent) {
          setLoadingCommentsByPost(prev => ({ ...prev, [targetPostId]: false }));
        }
      }
    },
    [user.id, onCommentsCountChange]
  );

  useEffect(() => {
    if (!postId) return;
    setRecordingPostId(null);
    setEditingCommentId(null);
    void loadComments(postId);
  }, [postId, loadComments]);

  // Listen to WebSocket events for live comment updates and discreet moderation updates
  useEffect(() => {
    if (!lastWsEvent || !postId) return;
    const ev = lastWsEvent.event;
    const payload = (lastWsEvent.payload || {}) as {
      id?: string;
      targetType?: string;
      targetId?: string;
      reportsCount?: number;
      isSensitive?: boolean;
    };

    if (ev === 'social:new_post' && payload.id === postId) {
      void loadComments(postId, true);
    }

    if (ev === 'content:reported' && payload.targetType === 'post_comment' && payload.targetId) {
      setCommentsByPost(prev => {
        const cur = prev[postId];
        if (!cur) return prev;
        return {
          ...prev,
          [postId]: cur.map(c =>
            c.id === payload.targetId
              ? {
                  ...c,
                  reportsCount: payload.reportsCount,
                  isSensitive: Boolean(payload.isSensitive),
                }
              : c
          ),
        };
      });
    }
  }, [lastWsEvent, postId, loadComments]);

  // Auto-expand and scroll to focused comment when navigated from preview / notification
  useEffect(() => {
    if (!postId || !focusCommentId) return;
    const list = commentsByPost[postId];
    if (!list || list.length === 0) return;
    const target = list.find(c => c.id === focusCommentId);
    if (target?.parentId) {
      setExpandedReplyCounts(prev => ({
        ...prev,
        [target.parentId!]: Math.max(prev[target.parentId!] ?? 0, 24),
      }));
    }
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`post-comment-${focusCommentId}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [postId, focusCommentId, commentsByPost]);

  const setReplyDraft = useCallback((pid: string, text: string) => {
    setReplyDrafts(prev => {
      const next = { ...prev, [pid]: text };
      try {
        localStorage.setItem('lm_draft_social_comments', JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);

  async function translatePostComment(commentId: string, text: string, targetLang: string) {
    if (!text.trim()) return;
    setTranslateTargetComment(null);
    setTranslatingCommentId(commentId);
    try {
      const res = await apiPost<{ ok: boolean; translated: string }>('/api/translate', { text, targetLang });
      if (res.translated) {
        setCommentTranslations(prev => ({
          ...prev,
          [commentId]: { text: res.translated, lang: targetLang },
        }));
      }
    } catch {
      // ignore
    } finally {
      setTranslatingCommentId(cur => (cur === commentId ? null : cur));
    }
  }

  async function sendTextComment(e: React.FormEvent, targetPostId: string) {
    e.preventDefault();
    const raw = (replyDrafts[targetPostId] || '').trim();
    if (!raw || submittingCommentPost === targetPostId) return;

    const cleaned = raw.replace(/^(\/ai|-ai|\/)\s*/i, '').trim() || raw;
    if (countTags(cleaned) > 5) return;

    const activeReply = replyParentByPost[targetPostId] || null;
    const existingList = commentsByPost[targetPostId] || [];
    const existingReplyRow = activeReply ? existingList.find(x => x.id === activeReply.id) : null;
    const rootParentId = existingReplyRow?.parentId || activeReply?.id || null;

    const shouldInvokeAi =
      Boolean(replyAiModeByPost[targetPostId]) ||
      Boolean(activeReply?.isAi) ||
      /^(\/ai|-ai|\/|@(lm\s*ai|ai))\b/i.test(raw);

    const tempId = `tmp_pc_${Date.now()}`;
    const typingSlotId = shouldInvokeAi ? rootParentId || tempId : null;

    setReplyDraft(targetPostId, '');
    setReplyParentByPost(prev => ({ ...prev, [targetPostId]: null }));
    setReplyAiModeByPost(prev => ({ ...prev, [targetPostId]: false }));
    setSubmittingCommentPost(targetPostId);

    if (shouldInvokeAi) {
      setAiTypingPostId(targetPostId);
      setAiTypingParentByPost(prev => ({ ...prev, [targetPostId]: typingSlotId }));
    }

    const tempComment: PostCommentItem = {
      id: tempId,
      postId: targetPostId,
      userId: user.id,
      parentId: rootParentId,
      displayName: user.displayName,
      username: user.username,
      avatarColor: user.avatarColor,
      avatarInitials: user.avatarInitials,
      avatarUrl: user.avatarUrl,
      verified: user.verified,
      aiSummoned: shouldInvokeAi,
      content: cleaned,
      audioUrl: null,
      audioDurationSec: 0,
      transcript: null,
      likesCount: 0,
      likedByMe: false,
      createdAt: new Date().toISOString(),
    };

    setCommentsByPost(prev => ({
      ...prev,
      [targetPostId]: [...(prev[targetPostId] || []), tempComment],
    }));

    if (rootParentId) {
      setExpandedReplyCounts(prev => ({
        ...prev,
        [rootParentId]: Math.max(prev[rootParentId] ?? 0, 24),
      }));
    }

    try {
      const postRes = await apiPost<{ ok: boolean; id?: string; parentId?: string | null }>(
        `/api/posts/${targetPostId}/comments`,
        {
          userId: user.id,
          content: cleaned,
          parentId: activeReply?.id || null,
          invokeAi: shouldInvokeAi,
        }
      );
      await loadComments(targetPostId, true);
      const autoExpandKey = postRes.parentId || rootParentId || postRes.id;
      if (autoExpandKey && (shouldInvokeAi || rootParentId)) {
        setExpandedReplyCounts(prev => ({
          ...prev,
          [autoExpandKey]: Math.max(prev[autoExpandKey] ?? 0, 24),
        }));
      }
    } catch (err) {
      setCommentsByPost(prev => ({
        ...prev,
        [targetPostId]: (prev[targetPostId] || []).filter(c => c.id !== tempId),
      }));
      onUploadError(err);
    } finally {
      setSubmittingCommentPost(null);
      setAiTypingPostId(null);
      setAiTypingParentByPost(prev => ({ ...prev, [targetPostId]: null }));
    }
  }

  async function sendVoiceComment(
    targetPostId: string,
    file: File,
    durationSec: number,
    liveTranscript?: string | null
  ) {
    setRecordingPostId(null);
    const activeReply = replyParentByPost[targetPostId] || null;
    const existingList = commentsByPost[targetPostId] || [];
    const existingReplyRow = activeReply ? existingList.find(x => x.id === activeReply.id) : null;
    const rootParentId = existingReplyRow?.parentId || activeReply?.id || null;
    const shouldInvokeAi = Boolean(replyAiModeByPost[targetPostId]) || Boolean(activeReply?.isAi);

    const tempId = `tmp_pc_${Date.now()}`;
    const localAudioUrl = URL.createObjectURL(file);
    const typingSlotId = shouldInvokeAi ? rootParentId || tempId : null;

    setReplyParentByPost(prev => ({ ...prev, [targetPostId]: null }));
    setReplyAiModeByPost(prev => ({ ...prev, [targetPostId]: false }));

    if (shouldInvokeAi) {
      setAiTypingPostId(targetPostId);
      setAiTypingParentByPost(prev => ({ ...prev, [targetPostId]: typingSlotId }));
    }

    const tempComment: PostCommentItem = {
      id: tempId,
      postId: targetPostId,
      userId: user.id,
      parentId: rootParentId,
      displayName: user.displayName,
      username: user.username,
      avatarColor: user.avatarColor,
      avatarInitials: user.avatarInitials,
      avatarUrl: user.avatarUrl,
      verified: user.verified,
      aiSummoned: shouldInvokeAi,
      content: '',
      audioUrl: localAudioUrl,
      audioDurationSec: durationSec,
      transcript: liveTranscript || null,
      likesCount: 0,
      likedByMe: false,
      createdAt: new Date().toISOString(),
    };

    setCommentsByPost(prev => ({
      ...prev,
      [targetPostId]: [...(prev[targetPostId] || []), tempComment],
    }));

    if (rootParentId) {
      setExpandedReplyCounts(prev => ({
        ...prev,
        [rootParentId]: Math.max(prev[rootParentId] ?? 0, 24),
      }));
    }

    try {
      const up = await apiUploadFile(file, 'voice');
      const postRes = await apiPost<{ ok: boolean; id?: string; parentId?: string | null }>(
        `/api/posts/${targetPostId}/comments`,
        {
          userId: user.id,
          content: '',
          parentId: activeReply?.id || null,
          audioUrl: up.url,
          audioDurationSec: durationSec,
          transcript: liveTranscript || null,
          invokeAi: shouldInvokeAi,
        }
      );
      await loadComments(targetPostId, true);
      const autoExpandKey = postRes.parentId || rootParentId || postRes.id;
      if (autoExpandKey && (shouldInvokeAi || rootParentId)) {
        setExpandedReplyCounts(prev => ({
          ...prev,
          [autoExpandKey]: Math.max(prev[autoExpandKey] ?? 0, 24),
        }));
      }
    } catch (err) {
      setCommentsByPost(prev => ({
        ...prev,
        [targetPostId]: (prev[targetPostId] || []).filter(c => c.id !== tempId),
      }));
      onUploadError(err);
    } finally {
      try {
        URL.revokeObjectURL(localAudioUrl);
      } catch {
        // ignore
      }
      setAiTypingPostId(null);
      setAiTypingParentByPost(prev => ({ ...prev, [targetPostId]: null }));
    }
  }

  async function toggleCommentLike(targetPostId: string, commentId: string) {
    setCommentsByPost(prev => ({
      ...prev,
      [targetPostId]: (prev[targetPostId] || []).map(c =>
        c.id === commentId
          ? {
              ...c,
              likedByMe: !c.likedByMe,
              likesCount: Math.max(0, (c.likesCount || 0) + (c.likedByMe ? -1 : 1)),
            }
          : c
      ),
    }));
    try {
      const res = await apiPost<{ ok: boolean; likesCount: number; liked: boolean }>(
        `/api/post-comments/${commentId}/like`,
        { userId: user.id }
      );
      setCommentsByPost(prev => ({
        ...prev,
        [targetPostId]: (prev[targetPostId] || []).map(c =>
          c.id === commentId ? { ...c, likesCount: res.likesCount, likedByMe: res.liked } : c
        ),
      }));
    } catch {
      // ignore
    }
  }

  async function saveEditedComment(targetPostId: string, commentId: string) {
    const clean = editingCommentText.trim();
    if (!clean || savingCommentEdit || countTags(clean) > 5) return;
    setSavingCommentEdit(true);
    try {
      await api(`/api/post-comments/${commentId}`, {
        method: 'PATCH',
        body: JSON.stringify({ userId: user.id, content: clean }),
      });
      setCommentsByPost(prev => ({
        ...prev,
        [targetPostId]: (prev[targetPostId] || []).map(c =>
          c.id === commentId ? { ...c, content: clean, isEdited: true } : c
        ),
      }));
      setEditingCommentId(null);
      setEditingCommentText('');
    } catch (err) {
      onUploadError(err);
    } finally {
      setSavingCommentEdit(false);
    }
  }

  async function deleteComment(targetPostId: string, commentId: string) {
    try {
      await api(`/api/post-comments/${commentId}?userId=${encodeURIComponent(user.id)}`, {
        method: 'DELETE',
      });
      setCommentsByPost(prev => {
        const next = (prev[targetPostId] || []).filter(c => c.id !== commentId && c.parentId !== commentId);
        onCommentsCountChange(targetPostId, next.length);
        return { ...prev, [targetPostId]: next };
      });
    } catch (err) {
      onUploadError(err);
    }
  }

  if (!postId || !post) return null;

  const list = commentsByPost[post.id] || [];
  const isLoading = Boolean(loadingCommentsByPost[post.id]);
  const rootComments = list
    .filter(c => !c.parentId)
    .sort((a, b) => {
      if (commentSort === 'top') return (b.likesCount || 0) - (a.likesCount || 0);
      return 0;
    });
  const repliesOf = (id: string) => list.filter(c => c.parentId === id);

  const activeReply = replyParentByPost[post.id] || null;
  const aiModeActive = Boolean(replyAiModeByPost[post.id]);
  const draftValue = replyDrafts[post.id] || '';
  const aiTypingParentId = aiTypingParentByPost[post.id] || null;
  const totalPollVotes = post.poll ? post.poll.options.reduce((acc, o) => acc + o.votes, 0) : 0;
  const activePostId = post.id;
  const isPostSensitiveHidden = Boolean(post.isSensitive) && !isSensitiveRevealed;

  function renderCommentNode(c: PostCommentItem, isReply: boolean) {
    const tr = commentTranslations[c.id];
    const displayContent = tr ? tr.text : c.content;
    const isFocused = focusCommentId === c.id;

    return (
      <div
        id={`post-comment-${c.id}`}
        key={c.id}
        className={`flex items-start gap-2.5 rounded-xl transition-colors ${
          isFocused ? 'bg-white/[0.06] p-2 -mx-2' : ''
        }`}
      >
        {c.isAi ? (
          <UserAvatar initials={c.avatarInitials} avatarUrl={c.avatarUrl} size={isReply ? 26 : 34} />
        ) : (
          <button
            type="button"
            onClick={() => {
              handleClose();
              onOpenProfile?.(c.userId);
            }}
            className="shrink-0 cursor-pointer hover:opacity-85 transition-opacity"
          >
            <UserAvatar initials={c.avatarInitials} avatarUrl={c.avatarUrl} size={isReply ? 26 : 34} />
          </button>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 text-xs flex-wrap">
            {c.isAi ? (
              <span className="font-semibold text-[#F2F2F5]">{c.displayName}</span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onOpenProfile?.(c.userId);
                }}
                className="font-semibold text-[#F2F2F5] hover:underline cursor-pointer"
              >
                {c.displayName}
              </button>
            )}
            {c.verified && <VerifiedIcon />}
            {(c.isAi || c.aiSummoned) && <AiSummonBadge label="AI" compact />}
            <span className="text-[#7A7A85]">{formatRelativeTime(c.createdAt, lang)}</span>
            {c.isEdited && <span className="text-[10px] text-[#FBBF24]/80">(معدّل)</span>}
          </div>

          <SensitiveCommentShield
            revealed={!c.isSensitive || Boolean(revealedComments[c.id])}
            onReveal={() => setRevealedComments(prev => ({ ...prev, [c.id]: true }))}
          >
            {c.audioUrl ? (
              <div className="mt-1.5 max-w-[300px]">
                <SmartVoicePill
                  url={c.audioUrl}
                  transcript={c.transcript}
                  recordId={c.id}
                  table="post_comments"
                  accent={c.aiSummoned ? 'ai' : 'default'}
                  compact
                />
              </div>
            ) : editingCommentId === c.id ? (
              <div className="mt-1.5 space-y-1.5">
                <textarea
                  rows={2}
                  value={editingCommentText}
                  onChange={e => setEditingCommentText(e.target.value)}
                  className="w-full rounded-xl bg-[#0A0A0C] border border-white/[0.15] p-2 text-xs text-white outline-none resize-none"
                />
                {countTags(editingCommentText) > 5 && (
                  <div className="text-[10.5px] font-semibold text-[#FE2C55]">الحد الأقصى هو 5 هاشتاجات فقط.</div>
                )}
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditingCommentId(null)}
                    className="px-2.5 py-1 rounded-full bg-white/[0.07] text-[10.5px] text-[#A1A1AA] hover:text-white cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={savingCommentEdit || !editingCommentText.trim() || countTags(editingCommentText) > 5}
                    onClick={() => saveEditedComment(activePostId, c.id)}
                    className="px-3 py-1 rounded-full bg-white text-black text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                  >
                    <Check className="w-3 h-3" />
                    <span>حفظ</span>
                  </button>
                </div>
              </div>
            ) : c.isAi ? (
              <div className="text-[13.5px] text-[#E4E4E7] mt-0.5 leading-relaxed">
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_LINK_COMPONENTS}>
                  {displayContent}
                </ReactMarkdown>
              </div>
            ) : (
              <div className="text-[13.5px] text-[#E4E4E7] mt-0.5 leading-relaxed whitespace-pre-wrap select-text">
                <RichMessageText
                  text={displayContent}
                  maxChars={420}
                  lang={lang}
                  onMentionClick={username => {
                    handleClose();
                    onOpenProfileByUsername?.(username);
                  }}
                  onHashtagClick={tag => {
                    handleClose();
                    onSelectHashtag?.(tag);
                  }}
                />
              </div>
            )}

            {tr && !c.audioUrl && (
              <div className="mt-1 inline-flex items-center gap-1.5 text-[10px] text-[#9E9EA8]">
                <Languages className="w-3 h-3 text-[#25F4EE]" />
                <span>مترجم ({tr.lang})</span>
                <button
                  type="button"
                  onClick={() =>
                    setCommentTranslations(prev => {
                      const cp = { ...prev };
                      delete cp[c.id];
                      return cp;
                    })
                  }
                  className="text-white/80 hover:text-white underline cursor-pointer"
                >
                  الأصلي
                </button>
              </div>
            )}
          </SensitiveCommentShield>

          <div className="mt-1.5 flex items-center gap-3.5 text-[11.5px] text-[#8E8E93] flex-wrap">
            <button
              type="button"
              onClick={() => toggleCommentLike(activePostId, c.id)}
              className={`inline-flex items-center gap-1 cursor-pointer transition-colors ${
                c.likedByMe ? 'text-[#FE2C55] font-semibold' : 'hover:text-white'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${c.likedByMe ? 'fill-current' : ''}`} strokeWidth={1.9} />
              <span className="font-mono-num">{c.likesCount || 0}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setReplyParentByPost(prev => ({
                  ...prev,
                  [activePostId]: {
                    id: c.id,
                    name: c.displayName,
                    snippet: c.audioUrl ? c.transcript || '🎤 رسالة صوتية' : c.content,
                    isAi: c.isAi,
                  },
                }))
              }
              className="inline-flex items-center gap-1 hover:text-white cursor-pointer transition-colors"
            >
              <CornerDownLeft className="w-3.5 h-3.5" />
              <span>رد</span>
            </button>

            {c.userId === user.id && (
              <>
                {!c.audioUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCommentId(c.id);
                      setEditingCommentText(c.content);
                    }}
                    title="تعديل"
                    className="inline-flex items-center gap-1 hover:text-white cursor-pointer transition-colors"
                  >
                    <StylusEditIcon className="w-3.5 h-3.5" />
                  </button>
                )}
                <QuickRemovePill onRemove={() => deleteComment(activePostId, c.id)} />
              </>
            )}

            {!c.audioUrl && c.content && (
              <button
                type="button"
                disabled={translatingCommentId === c.id}
                onClick={() => setTranslateTargetComment({ id: c.id, content: c.content })}
                title="ترجمة التعليق"
                className="inline-flex items-center gap-1 hover:text-white cursor-pointer transition-colors disabled:opacity-50"
              >
                <Languages className="w-3.5 h-3.5" />
                {translatingCommentId === c.id && <span>...</span>}
              </button>
            )}

            {c.userId !== user.id && !c.isAi && (
              <button
                type="button"
                onClick={() => setReportRequest({ targetType: 'post_comment', targetId: c.id, label: 'هذا التعليق' })}
                title="إبلاغ"
                className="inline-flex items-center justify-center w-6 h-6 rounded-full hover:bg-white/[0.08] text-[#8E8E93] hover:text-white cursor-pointer transition-colors"
              >
                <Flag className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="fixed inset-0 z-[55] bg-[#121212] flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 h-14 px-3.5 sm:px-5 bg-[#121212]/95 backdrop-blur-xl border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleClose}
              className="w-9 h-9 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-white flex items-center justify-center cursor-pointer transition-colors shrink-0"
              aria-label={lang === 'en' ? 'Back' : 'رجوع'}
            >
              {lang === 'en' ? <ArrowLeft className="w-4.5 h-4.5" /> : <ArrowRight className="w-4.5 h-4.5" />}
            </button>
            <h2 className="text-sm font-bold text-white truncate">{lang === 'en' ? 'Post' : 'المنشور'}</h2>
          </div>

          <div className="flex items-center gap-1 bg-white/[0.06] rounded-full p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setCommentSort('latest')}
              className={`px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                commentSort === 'latest' ? 'bg-white text-black' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              {lang === 'en' ? 'Latest' : 'الأحدث'}
            </button>
            <button
              type="button"
              onClick={() => setCommentSort('top')}
              className={`px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                commentSort === 'top' ? 'bg-white text-black' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              {lang === 'en' ? 'Top' : 'الأفضل'}
            </button>
          </div>
        </header>

        {/* Scrollable Post + Comments Content */}
        <div
          onClick={() => setExpandedReplyCounts({})}
          className="flex-1 overflow-y-auto px-3.5 sm:px-5 pt-4 pb-36 max-w-[680px] mx-auto w-full space-y-5"
        >
          <article className="space-y-3 pb-4 border-b border-white/[0.08]">
            {post.repostedBy && (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onOpenProfile?.(post.repostedBy!.userId);
                }}
                className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#8E8E93] hover:text-[#34D399] cursor-pointer"
              >
                <Repeat2 className="w-3.5 h-3.5 text-[#34D399]" />
                <span>
                  {post.repostedBy.userId === user.id
                    ? 'أعدت النشر'
                    : `أعاد ${post.repostedBy.displayName} النشر`}
                </span>
              </button>
            )}

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    handleClose();
                    onOpenProfile?.(post.userId);
                  }}
                  className="cursor-pointer shrink-0 rounded-full"
                >
                  <UserAvatar initials={post.avatarInitials} avatarUrl={post.avatarUrl} size={42} />
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        handleClose();
                        onOpenProfile?.(post.userId);
                      }}
                      className="text-[14.5px] font-bold text-white hover:underline truncate cursor-pointer"
                    >
                      {post.displayName}
                    </button>
                    {post.verified && <VerifiedIcon />}
                  </div>
                  <div className="text-[11.5px] text-[#7A7A85] flex items-center gap-1.5">
                    <span>@{post.username}</span>
                    <span>·</span>
                    <span>{formatRelativeTime(post.createdAt, lang)}</span>
                    {post.isEdited && <span>(معدّل)</span>}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {post.userId !== user.id && (
                  <button
                    type="button"
                    onClick={() => onToggleFollow(post.userId)}
                    className={`px-2 py-1 text-[12px] font-bold cursor-pointer transition-colors ${
                      isFollowingAuthor ? 'text-[#8E8E93] hover:text-[#FDA4AF]' : 'text-[#FE2C55] hover:text-[#FB7185]'
                    }`}
                  >
                    {isFollowingAuthor ? (lang === 'en' ? 'Unfollow' : 'إلغاء المتابعة') : lang === 'en' ? 'Follow' : 'متابعة'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSharePost(post)}
                  title={lang === 'en' ? 'Share post' : 'مشاركة المنشور'}
                  className="w-9 h-9 rounded-full text-[#A6A7B2] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                >
                  <Share2 className="w-[19px] h-[19px]" strokeWidth={1.9} />
                </button>
                {post.userId === user.id && (
                  <ActionMenuOrb
                    editLabel={lang === 'en' ? 'Edit post' : 'تعديل المنشور'}
                    removeLabel={lang === 'en' ? 'Delete post' : 'حذف المنشور'}
                    onEdit={() => {
                      handleClose();
                      onEditPost(post);
                    }}
                    onRemove={() => {
                      onDeletePost(post.id);
                      handleClose();
                    }}
                  />
                )}
              </div>
            </div>

            {post.content &&
              (post.mediaUrls.length === 0 && isPostSensitiveHidden ? (
                <div className="relative mt-2 min-h-[124px] rounded-2xl overflow-hidden border border-white/[0.08] bg-[#121216] p-3">
                  <div className="text-[15.5px] text-[#F2F2F5] leading-[1.65] whitespace-pre-wrap select-none blur-md">
                    {post.content}
                  </div>
                  <SensitiveMediaShield compact revealed={false} onReveal={() => onRevealSensitive(post.id)} />
                </div>
              ) : (
                <div className="text-[15.5px] text-[#F2F2F5] leading-[1.65] whitespace-pre-wrap select-text">
                  <RichMessageText
                    text={post.content}
                    maxChars={5000}
                    lang={lang}
                    onMentionClick={username => {
                      handleClose();
                      onOpenProfileByUsername?.(username);
                    }}
                    onHashtagClick={tag => {
                      handleClose();
                      onSelectHashtag?.(tag);
                    }}
                  />
                </div>
              ))}

            {post.musicUrl && post.mediaUrls.length === 0 && (
              <div className="max-w-[340px]">
                <SmartVoicePill
                  url={post.musicUrl}
                  transcript={post.musicTranscript}
                  title={post.musicTitle || (lang === 'en' ? 'Audio Post · LM' : 'مقطع صوتي · LM')}
                />
              </div>
            )}

            {post.mediaUrls.length > 0 && (
              <div className="relative rounded-[16px] overflow-hidden border border-white/[0.08] bg-[#121212]">
                <MediaCollageGrid
                  urls={post.mediaUrls}
                  onSelect={idx =>
                    onOpenLightbox({
                      urls: post.mediaUrls,
                      index: idx,
                      caption: post.content,
                      author: post.displayName,
                    })
                  }
                />
                {isPostSensitiveHidden && (
                  <SensitiveMediaShield revealed={false} onReveal={() => onRevealSensitive(post.id)} />
                )}
                {post.musicUrl && !isPostSensitiveHidden && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/75 via-black/30 to-transparent flex items-center justify-between gap-2 z-[5]">
                    <button
                      type="button"
                      onClick={() => onOpenAudioHub(post)}
                      className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/15 hover:border-[#25F4EE]/60 text-[11px] text-white font-semibold truncate max-w-[78%] cursor-pointer transition-colors"
                    >
                      <Music className="w-3 h-3 text-[#25F4EE] shrink-0" />
                      <span className="truncate">{post.musicTitle || 'نغم هادئ · LM'}</span>
                      <Plus className="w-3 h-3 text-[#25F4EE] shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleMusic(post.id, post.musicUrl!)}
                      className="pointer-events-auto w-8 h-8 rounded-full bg-black/65 backdrop-blur-md border border-white/20 text-white hover:border-white/50 flex items-center justify-center cursor-pointer transition-colors"
                    >
                      {isMusicPlaying ? <Volume2 className="w-4 h-4 text-[#25F4EE]" /> : <VolumeX className="w-4 h-4 text-white/85" />}
                    </button>
                  </div>
                )}
              </div>
            )}

            {post.poll && (
              <div className="space-y-2 pt-1">
                <div className="text-[13.5px] font-medium text-[#E4E4E7]">{post.poll.question}</div>
                {post.poll.options.map(opt => {
                  const pct = totalPollVotes > 0 ? Math.round((opt.votes / totalPollVotes) * 100) : 0;
                  const chosen = post.poll?.votedOptionId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onPollVote(post.id, opt.id)}
                      className={`relative w-full h-9 rounded-lg border overflow-hidden flex items-center justify-between px-3 text-xs cursor-pointer transition-colors ${
                        chosen ? 'border-white/35 text-white font-semibold' : 'border-white/[0.09] text-[#D4D4D8] hover:border-white/20'
                      }`}
                    >
                      <span
                        style={{ width: `${pct}%` }}
                        className={`absolute inset-y-0 start-0 transition-all duration-300 ${
                          chosen ? 'bg-white/[0.16]' : 'bg-white/[0.06]'
                        }`}
                      />
                      <span className="relative z-10 truncate">{opt.text}</span>
                      <span className="relative z-10 font-mono-num text-[11px] text-[#A1A1AA]">{pct}%</span>
                    </button>
                  );
                })}
                <div className="text-[11px] text-[#7A7A85] font-mono-num">{formatCount(totalPollVotes)} صوت</div>
              </div>
            )}

            {post.quotedPost && (
              <QuotedPostCard
                quoted={post.quotedPost}
                lang={lang}
                depth={0}
                onOpenProfile={uid => {
                  handleClose();
                  onOpenProfile?.(uid);
                }}
              />
            )}

            {(() => {
              if (!post.content || post.mediaUrls.length > 0) return null;
              const urlMatch = post.content.match(/\bhttps?:\/\/[^\s<>"{}|\\^`[\]]+/i);
              if (!urlMatch) return null;
              const rawUrl = urlMatch[0].replace(/[.,!?;:)\]]+$/, '');
              let host = '';
              let pathLabel = '';
              try {
                const u = new URL(rawUrl);
                host = u.hostname.replace(/^www\./, '');
                pathLabel = `${u.pathname}${u.search}`.replace(/\/$/, '') || host;
              } catch {
                return null;
              }
              return (
                <a
                  href={rawUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  dir="ltr"
                  className="rounded-2xl bg-[#181A22] border border-white/[0.08] hover:border-[#38BDF8]/45 px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-[#38BDF8] truncate">{host}</div>
                    <div className="text-[11.5px] text-[#A6A7B2] truncate mt-0.5">{pathLabel}</div>
                  </div>
                  <span className="w-8 h-8 rounded-xl bg-[#38BDF8]/15 text-[#38BDF8] flex items-center justify-center shrink-0">
                    <ExternalLink className="w-4 h-4" />
                  </span>
                </a>
              );
            })()}

            <div className="pt-2 flex items-center justify-between gap-3 text-[#A6A7B2]">
              <div className="flex items-center gap-5 sm:gap-6 flex-wrap">
                <div className="inline-flex items-center gap-1">
                  <FacebookReactionButton
                    reactions={post.reactions}
                    myReaction={post.myReaction}
                    totalCount={post.score}
                    onReact={rxId => onReact(post.id, rxId)}
                    lang={lang}
                  />
                  {post.score > 0 && (
                    <button
                      type="button"
                      onClick={() => onOpenReactors(post)}
                      title={lang === 'ar' ? 'عرض المتفاعلين' : 'View reactions'}
                      className="px-1 py-0.5 text-[11px] text-[#8E8E93] hover:text-white cursor-pointer transition-colors"
                    >
                      •••
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 text-[13px] text-[#E4E4E7]">
                  <MessageCircle className="w-5 h-5" strokeWidth={1.85} />
                  <span className="font-mono-num">{isLoading && list.length === 0 ? post.commentsCount : list.length}</span>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenQuote(post)}
                  title={lang === 'en' ? 'Repost' : 'إعادة النشر'}
                  className={`flex items-center gap-2 text-[13px] transition-colors cursor-pointer py-1 ${
                    post.repostedByMe ? 'text-[#25F4EE] font-semibold' : 'hover:text-white'
                  }`}
                >
                  <Repeat2 className="w-5 h-5" strokeWidth={post.repostedByMe ? 2.2 : 1.85} />
                  <span className="font-mono-num">{formatCount(post.sharesCount)}</span>
                </button>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {post.musicUrl && (
                  <button
                    type="button"
                    onClick={() => onOpenAudioHub(post)}
                    title={lang === 'en' ? 'Use this sound' : 'استخدام هذا الصوت'}
                    className="p-1 text-[#A6A7B2] hover:text-[#25F4EE] flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <Plus className="w-5 h-5" strokeWidth={2.1} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onToggleSave(post.id)}
                  className={`p-1 flex items-center justify-center cursor-pointer transition-colors ${
                    post.savedByMe ? 'text-[#FACC15]' : 'hover:text-white'
                  }`}
                >
                  <Bookmark className={`w-5 h-5 ${post.savedByMe ? 'fill-current' : ''}`} strokeWidth={1.85} />
                </button>
              </div>
            </div>
          </article>

          {/* Threaded Comments List */}
          <div className="space-y-4">
            <div className="text-xs font-semibold text-[#8E8E93]">
              {isLoading && list.length === 0 ? post.commentsCount : list.length}{' '}
              {lang === 'en' ? 'comments' : 'تعليق'}
            </div>

            {isLoading && list.length === 0 ? (
              <CommentListSkeleton rows={4} />
            ) : rootComments.length === 0 && aiTypingPostId !== post.id ? (
              <EmptyState2026
                compact
                icon={<MessageCircle className="w-5 h-5" />}
                title={lang === 'en' ? 'No comments yet' : 'لا توجد تعليقات بعد'}
                subtitle={
                  lang === 'en'
                    ? 'Be the first to share your thoughts or summon LM AI.'
                    : 'كن أول من يضيف تعليقًا أو يستدعي الذكاء الاصطناعي على هذا المنشور.'
                }
              />
            ) : (
              rootComments.map(c => {
                const sub = repliesOf(c.id);
                const visibleLimit = expandedReplyCounts[c.id] ?? 0;
                const shownReplies = sub.slice(0, visibleLimit);
                const remainingCount = Math.max(0, sub.length - shownReplies.length);
                const isAiTypingHere = aiTypingPostId === post.id && aiTypingParentId === c.id;

                return (
                  <div key={c.id} className="space-y-2.5">
                    {renderCommentNode(c, false)}

                    {(shownReplies.length > 0 || remainingCount > 0 || isAiTypingHere) && (
                      <div
                        onClick={e => e.stopPropagation()}
                        className="ms-9 ps-3 border-s border-white/[0.1] space-y-2.5"
                      >
                        {shownReplies.map(r => renderCommentNode(r, true))}

                        {isAiTypingHere && (
                          <div className="flex items-center gap-2 py-1 text-xs text-[#25F4EE]">
                            <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                            <span>الذكاء الاصطناعي يكتب ردًا...</span>
                          </div>
                        )}

                        {remainingCount > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedReplyCounts(prev => ({
                                ...prev,
                                [c.id]: (prev[c.id] ?? 0) + 12,
                              }))
                            }
                            className="text-[11.5px] font-semibold text-[#A1A1AA] hover:text-white cursor-pointer transition-colors"
                          >
                            {shownReplies.length === 0
                              ? lang === 'en'
                                ? `View ${remainingCount} replies`
                                : `عرض الردود (${remainingCount})`
                              : lang === 'en'
                                ? `Show more replies (${remainingCount})`
                                : `إظهار المزيد من الردود (${remainingCount})`}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {aiTypingPostId === post.id && !aiTypingParentId && (
              <div className="flex items-center gap-2 py-1.5 text-xs text-[#25F4EE]">
                <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                <span>الذكاء الاصطناعي يكتب ردًا...</span>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Bottom Comment Composer */}
        <div
          style={{
            paddingBottom: 'max(12px, env(safe-area-inset-bottom) + 8px)',
            transform: 'translate3d(0, calc(-1 * var(--lm-kb-offset, 0px)), 0)',
          }}
          className="fixed inset-x-0 bottom-0 z-20 bg-[#121212]/96 backdrop-blur-xl border-t border-white/[0.08] px-3 sm:px-5 pt-2.5 transition-transform duration-200 ease-out"
        >
          <div className="max-w-[680px] mx-auto space-y-2">
            {activeReply && (
              <div className="w-fit max-w-[300px] rounded-2xl bg-[#181820] border border-white/[0.12] px-3 py-1.5 flex items-center gap-2.5">
                <span className="w-[2.5px] self-stretch rounded-full bg-white/50 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[10.5px] font-semibold text-white truncate">الرد على {activeReply.name}</div>
                  {activeReply.snippet && (
                    <div className="text-[11px] text-[#9E9EA8] truncate max-w-[200px]">{activeReply.snippet}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setReplyParentByPost(prev => ({ ...prev, [post.id]: null }))}
                  className="w-5 h-5 rounded-full bg-white/[0.07] hover:bg-white/[0.15] text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {recordingPostId === post.id ? (
              <LiveVoiceRecorder
                onCancel={() => setRecordingPostId(null)}
                onSend={(file, sec, transcript) => sendVoiceComment(post.id, file, sec, transcript)}
              />
            ) : (
              <ObsidianComposerPill
                value={draftValue}
                onChange={v => setReplyDraft(post.id, v)}
                onSubmit={e => sendTextComment(e, post.id)}
                placeholder={
                  aiModeActive
                    ? 'اسأل الذكاء الاصطناعي...'
                    : lang === 'en'
                      ? 'Add a comment...'
                      : 'أضف تعليقًا...'
                }
                extraEnd={
                  <button
                    type="button"
                    onClick={() => setReplyAiModeByPost(prev => ({ ...prev, [post.id]: !prev[post.id] }))}
                    title="استدعاء الذكاء الاصطناعي"
                    className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                      aiModeActive ? 'bg-white/[0.15] text-white border border-white/25' : 'text-[#7A7A85] hover:text-white'
                    }`}
                  >
                    <NavAiIcon active={aiModeActive} className="w-[17px] h-[17px]" />
                  </button>
                }
                customAction={
                  draftValue.trim() ? (
                    <ChromeArrowButton
                      type="submit"
                      disabled={submittingCommentPost === post.id || countTags(draftValue) > 5}
                      size={36}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setRecordingPostId(post.id)}
                      title="رد صوتي"
                      className="chrome-rim-btn w-[36px] h-[36px] shrink-0 cursor-pointer"
                    >
                      <span className="chrome-rim-btn-inner text-[#D4D4D8] hover:text-white transition-colors">
                        <Mic className="w-[16px] h-[16px]" strokeWidth={1.9} />
                      </span>
                    </button>
                  )
                }
              />
            )}
          </div>
        </div>
      </div>

      <TranslateSheetModal
        open={Boolean(translateTargetComment)}
        lang={lang}
        onClose={() => setTranslateTargetComment(null)}
        onSelectLanguage={code => {
          if (translateTargetComment) {
            void translatePostComment(translateTargetComment.id, translateTargetComment.content, code);
          }
        }}
      />

      <ReportContentModal
        request={reportRequest}
        reporterId={user.id}
        lang={lang}
        onClose={() => setReportRequest(null)}
        onReported={res => {
          if (res.targetType === 'post_comment') {
            setCommentsByPost(prev => ({
              ...prev,
              [post.id]: (prev[post.id] || []).map(c =>
                c.id === res.targetId ? { ...c, reportsCount: res.reportsCount, isSensitive: res.isSensitive } : c
              ),
            }));
          }
        }}
      />
    </>
  );
});
