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
  Image as ImageIcon,
  Languages,
  MessageCircle,
  Mic,
  Music,
  Pin,
  Plus,
  Repeat2,
  Share2,
  Sparkles,
  Sticker,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Lang, PostCommentItem, SocialPost, UserProfile } from '../../types';
import { AiSummonBadge, MARKDOWN_LINK_COMPONENTS, RichMessageText, UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { MediaCollageGrid } from '../shared/MediaCollageGrid';
import { ChromeArrowButton, ObsidianComposerPill } from '../shared/HardwareUI';
import { LiveVoiceRecorder, SmartVoicePill } from '../shared/VoiceStudio2026';
import { FacebookReactionButton } from '../shared/TelegramReactions';
import { NavAiIcon, StylusEditIcon } from '../shared/Icons2026Pro';
import { ActionMenuOrb, QuickRemovePill } from '../shared/ActionOrb2026';
import { ReportContentModal, ReportRequest, SensitiveCommentShield, SensitiveMediaShield } from '../shared/SensitiveShield';
import { TranslateSheetModal } from '../shared/TranslateSheetModal';
import { StickerAttachment } from '../shared/StickerAttachment';
import { StickerPickerSheet } from '../shared/StickerPickerSheet';
import {
  CommentCreatorMetaBadges,
  CommentImagePreviewChip,
  CommentMediaAttachmentView,
  uploadCommentImageFile,
} from '../shared/RichCommentExtras';
import {
  PostTranslateIconButton,
  PostTranslateSpoilerVeil,
  usePostTranslation,
} from '../shared/PostTranslateOverlay';
import { CommentListSkeleton, EmptyState2026 } from '../shared/EmptyState2026';
import { useBackLayer } from '../../context/LayoutContext';
import { api, apiGet, apiPost, apiUploadFile } from '../../lib/api';
import { aiReactionToEmoji, reconcileSubmittedComments } from '../../lib/commentSync';
import { t } from '../../lib/i18n';
import { formatRelativeTime, useRelativeTimeTick } from '../../lib/time';
import { countTags, formatCount, QuotedPostCard } from './socialHelpers';

interface SocialPostDetailModalProps {
  post: SocialPost | null;
  postId: string | null;
  user: UserProfile;
  lang: Lang;
  focusCommentId: string | null;
  initialAiMode?: boolean;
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
 * Dedicated Borderless Post Detail Page:
 * - Floating corner back & action pills (ZERO solid top header bar!)
 * - Borderless open post + inline borderless comments & nested replies
 * - Borderless floating bottom comment composer pill (ZERO bottom bar container!)
 */
export const SocialPostDetailModal = React.memo(function SocialPostDetailModal({
  post: rawPost,
  postId,
  user,
  lang,
  focusCommentId,
  initialAiMode = false,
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

  const {
    phase: translatePhase,
    isTranslated,
    canTranslate,
    displayPost,
    toggleTranslate,
  } = usePostTranslation(rawPost, lang);
  const post = displayPost || rawPost;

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
  const [commentImageUrl, setCommentImageUrl] = useState<string | null>(null);
  const [uploadingCommentImg, setUploadingCommentImg] = useState(false);
  const [commentStickerOpen, setCommentStickerOpen] = useState(false);
  const commentImgInputRef = React.useRef<HTMLInputElement | null>(null);

  const handleClose = useCallback(() => {
    setRecordingPostId(null);
    onClose();
  }, [onClose]);

  useBackLayer(Boolean(postId), 'soc_detail', handleClose);

  useEffect(() => {
    if (!postId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [postId, handleClose]);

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
        // ignore transient network error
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
    if (initialAiMode) {
      setReplyAiModeByPost(prev => ({ ...prev, [postId]: true }));
    }
    void loadComments(postId);
  }, [postId, initialAiMode, loadComments]);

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
              ? { ...c, reportsCount: payload.reportsCount, isSensitive: Boolean(payload.isSensitive) }
              : c
          ),
        };
      });
    }
  }, [lastWsEvent, postId, loadComments]);

  // Auto-expand and scroll to focused comment when navigated from preview / notification
  useEffect(() => {
    if (!postId || !focusCommentId || loadingCommentsByPost[postId]) return;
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
  }, [postId, focusCommentId, loadingCommentsByPost, commentsByPost]);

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
    const pendingImg = commentImageUrl;
    if ((!raw && !pendingImg) || submittingCommentPost === targetPostId) return;

    const cleaned = raw.replace(/^(\/ai|-ai|\/)\s*/i, '').trim() || raw;
    if (cleaned && countTags(cleaned) > 5) return;

    const activeReply = replyParentByPost[targetPostId] || null;
    const existingList = commentsByPost[targetPostId] || [];
    const existingReplyRow = activeReply ? existingList.find(x => x.id === activeReply.id) : null;
    const rootParentId = existingReplyRow?.parentId || activeReply?.id || null;

    const shouldInvokeAi =
      Boolean(replyAiModeByPost[targetPostId]) ||
      Boolean(activeReply?.isAi) ||
      /@(lm\s*ai|ai|lm)\b/i.test(raw) ||
      /^(\/ai|-ai|\/)/i.test(raw);

    const tempId = `tmp_pc_${Date.now()}`;
    const typingSlotId = shouldInvokeAi ? rootParentId || tempId : null;

    setReplyDraft(targetPostId, '');
    setCommentImageUrl(null);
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
      imageUrl: pendingImg || null,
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
      const postRes = await apiPost<{
        ok: boolean;
        id?: string;
        parentId?: string | null;
        aiReaction?: string | null;
        userComment?: PostCommentItem | null;
        aiComment?: PostCommentItem | null;
      }>(`/api/posts/${targetPostId}/comments`, {
        userId: user.id,
        content: cleaned,
        parentId: activeReply?.id || null,
        imageUrl: pendingImg || null,
        invokeAi: shouldInvokeAi,
      });

      setCommentsByPost(prev => ({
        ...prev,
        [targetPostId]: reconcileSubmittedComments(
          prev[targetPostId] || [],
          tempId,
          postRes.userComment,
          postRes.aiComment,
          postRes.aiReaction
        ),
      }));

      const autoExpandKey =
        postRes.aiComment?.parentId ||
        postRes.userComment?.parentId ||
        postRes.parentId ||
        rootParentId ||
        postRes.userComment?.id ||
        postRes.id;
      if (autoExpandKey && (shouldInvokeAi || rootParentId || postRes.aiComment)) {
        setExpandedReplyCounts(prev => ({
          ...prev,
          [autoExpandKey]: Math.max(prev[autoExpandKey] ?? 0, 24),
        }));
      }

      if (!postRes.userComment) {
        await loadComments(targetPostId, true);
      }
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (isAbort) {
        await loadComments(targetPostId, true);
      } else {
        setCommentsByPost(prev => ({
          ...prev,
          [targetPostId]: (prev[targetPostId] || []).filter(c => c.id !== tempId),
        }));
        onUploadError(err);
      }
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
      const postRes = await apiPost<{
        ok: boolean;
        id?: string;
        parentId?: string | null;
        aiReaction?: string | null;
        userComment?: PostCommentItem | null;
        aiComment?: PostCommentItem | null;
      }>(`/api/posts/${targetPostId}/comments`, {
        userId: user.id,
        content: '',
        parentId: activeReply?.id || null,
        audioUrl: up.url,
        audioDurationSec: durationSec,
        transcript: liveTranscript || null,
        invokeAi: shouldInvokeAi,
      });

      setCommentsByPost(prev => ({
        ...prev,
        [targetPostId]: reconcileSubmittedComments(
          prev[targetPostId] || [],
          tempId,
          postRes.userComment,
          postRes.aiComment,
          postRes.aiReaction
        ),
      }));

      const autoExpandKey =
        postRes.aiComment?.parentId ||
        postRes.userComment?.parentId ||
        postRes.parentId ||
        rootParentId ||
        postRes.userComment?.id ||
        postRes.id;
      if (autoExpandKey && (shouldInvokeAi || rootParentId || postRes.aiComment)) {
        setExpandedReplyCounts(prev => ({
          ...prev,
          [autoExpandKey]: Math.max(prev[autoExpandKey] ?? 0, 24),
        }));
      }

      if (!postRes.userComment) {
        await loadComments(targetPostId, true);
      }
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (isAbort) {
        await loadComments(targetPostId, true);
      } else {
        setCommentsByPost(prev => ({
          ...prev,
          [targetPostId]: (prev[targetPostId] || []).filter(c => c.id !== tempId),
        }));
        onUploadError(err);
      }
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

  async function handleCommentImagePick(file: File) {
    if (!file.type.startsWith('image/')) return;
    setUploadingCommentImg(true);
    try {
      const url = await uploadCommentImageFile(file);
      setCommentImageUrl(url);
    } catch (err) {
      onUploadError(err);
    } finally {
      setUploadingCommentImg(false);
    }
  }

  async function sendStickerComment(
    targetPostId: string,
    sticker: { imageUrl: string; audioUrl?: string | null; title?: string }
  ) {
    if (submittingCommentPost === targetPostId) return;
    const activeReply = replyParentByPost[targetPostId] || null;
    const existingList = commentsByPost[targetPostId] || [];
    const existingReplyRow = activeReply ? existingList.find(x => x.id === activeReply.id) : null;
    const rootParentId = existingReplyRow?.parentId || activeReply?.id || null;
    const tempId = `tmp_stk_${Date.now()}`;

    setReplyParentByPost(prev => ({ ...prev, [targetPostId]: null }));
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
      content: '',
      audioUrl: null,
      audioDurationSec: 0,
      transcript: null,
      stickerUrl: sticker.imageUrl,
      stickerAudioUrl: sticker.audioUrl || null,
      likesCount: 0,
      likedByMe: false,
      createdAt: new Date().toISOString(),
    };
    setCommentsByPost(prev => ({
      ...prev,
      [targetPostId]: [...(prev[targetPostId] || []), tempComment],
    }));

    try {
      const postRes = await apiPost<{
        ok: boolean;
        userComment?: PostCommentItem | null;
        aiComment?: PostCommentItem | null;
      }>(`/api/posts/${targetPostId}/comments`, {
        userId: user.id,
        content: '',
        parentId: activeReply?.id || null,
        stickerUrl: sticker.imageUrl,
        stickerAudioUrl: sticker.audioUrl || null,
      });
      setCommentsByPost(prev => ({
        ...prev,
        [targetPostId]: reconcileSubmittedComments(
          prev[targetPostId] || [],
          tempId,
          postRes.userComment,
          postRes.aiComment
        ),
      }));
      if (rootParentId) {
        setExpandedReplyCounts(prev => ({
          ...prev,
          [rootParentId]: Math.max(prev[rootParentId] ?? 0, 24),
        }));
      }
      if (!postRes.userComment) await loadComments(targetPostId, true);
    } catch (err) {
      setCommentsByPost(prev => ({
        ...prev,
        [targetPostId]: (prev[targetPostId] || []).filter(c => c.id !== tempId),
      }));
      onUploadError(err);
    }
  }

  async function togglePinComment(targetPostId: string, commentId: string) {
    try {
      const res = await apiPost<{ ok: boolean; pinned: boolean }>(
        `/api/posts/${targetPostId}/comments/${commentId}/pin`,
        { userId: user.id }
      );
      setCommentsByPost(prev => ({
        ...prev,
        [targetPostId]: (prev[targetPostId] || []).map(c => ({
          ...c,
          isPinned: c.id === commentId ? res.pinned : false,
        })),
      }));
    } catch (err) {
      onUploadError(err);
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

  if (!postId) return null;

  const activePostId = post?.id || postId;
  const list = commentsByPost[activePostId] || [];
  const isLoading = Boolean(loadingCommentsByPost[activePostId]);
  const rootComments = list.filter(c => !c.parentId);
  const byPinnedFirst = (arr: PostCommentItem[]) => [
    ...arr.filter(c => c.isPinned),
    ...arr.filter(c => !c.isPinned),
  ];
  const sortedRootComments = byPinnedFirst(
    commentSort === 'top'
      ? [...rootComments].sort((a, b) => (b.likesCount || 0) - (a.likesCount || 0))
      : [...rootComments].reverse()
  );
  const repliesOf = (id: string) => list.filter(c => c.parentId === id);

  const activeReply = replyParentByPost[activePostId] || null;
  const aiModeActive = Boolean(replyAiModeByPost[activePostId]);
  const draftValue = replyDrafts[activePostId] || '';
  const aiTypingParentId = aiTypingParentByPost[activePostId] || null;
  const totalPollVotes = post?.poll ? post.poll.options.reduce((acc, o) => acc + o.votes, 0) : 0;
  const isPostSensitiveHidden = Boolean(post?.isSensitive) && !isSensitiveRevealed;
  const BackArrow = lang === 'en' ? ArrowLeft : ArrowRight;

  function renderCommentNode(c: PostCommentItem, isReply: boolean) {
    const tr = commentTranslations[c.id];
    const displayContent = tr ? tr.text : c.content;
    const isFocused = focusCommentId === c.id;

    return (
      <div
        id={`post-comment-${c.id}`}
        key={c.id}
        className={`flex items-start gap-2.5 rounded-xl transition-colors ${
          isFocused ? 'bg-white/[0.05] p-2 -mx-2' : ''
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
          <div className="flex items-center gap-1.5 text-xs flex-wrap mb-0.5">
            {c.isAi ? (
              <span className="font-bold text-white">{c.displayName}</span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onOpenProfile?.(c.userId);
                }}
                className="font-bold text-white hover:underline cursor-pointer"
              >
                {c.displayName}
              </button>
            )}
            {c.verified && <VerifiedIcon />}
            {(c.isAi || c.aiSummoned) && <AiSummonBadge label="AI" compact />}
            <span className="text-[11px] text-[#8E8E93]">· {formatRelativeTime(c.createdAt, lang)}</span>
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
                  durationSec={c.audioDurationSec}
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
                  className="w-full rounded-xl bg-[#0A0A0D] border border-white/[0.15] p-2 text-xs text-white outline-none resize-none"
                />
                {countTags(editingCommentText) > 5 && (
                  <div className="text-[10.5px] font-semibold text-[#FE2C55]">الحد الأقصى 5 هاشتاجات فقط.</div>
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
            ) : (
              <>
                {displayContent.trim() &&
                  (c.isAi ? (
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
                  ))}
                <CommentMediaAttachmentView
                  imageUrl={c.imageUrl}
                  stickerUrl={c.stickerUrl}
                  stickerAudioUrl={c.stickerAudioUrl}
                  onOpenImage={img =>
                    onOpenLightbox({
                      urls: [img],
                      index: 0,
                      caption: c.content || '',
                      author: c.displayName,
                    })
                  }
                />
              </>
            )}
            <CommentCreatorMetaBadges
              isPinned={c.isPinned}
              isAuthorLiked={c.isAuthorLiked}
              lang={lang}
            />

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

          <div className="mt-1.5 flex items-center gap-3.5 text-[12px] text-[#A6A7B2] flex-wrap">
            <button
              type="button"
              onClick={() => toggleCommentLike(activePostId, c.id)}
              className={`inline-flex items-center gap-1 cursor-pointer py-0.5 transition-colors ${
                c.likedByMe ? 'text-[#FE2C55] font-semibold' : 'hover:text-white'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${c.likedByMe ? 'fill-current' : ''}`} strokeWidth={1.9} />
              <span className="font-mono-num">{c.likesCount || 0}</span>
            </button>

            {c.aiReaction && aiReactionToEmoji(c.aiReaction) && (
              <span
                title={lang === 'en' ? 'AI reacted' : 'تفاعل الذكاء الاصطناعي'}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-[10.5px] font-medium text-[#E4E4E7]"
              >
                <span>{aiReactionToEmoji(c.aiReaction)}</span>
                <span className="text-[9.5px] text-[#38BDF8] font-semibold">AI</span>
              </span>
            )}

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
              className="inline-flex items-center gap-1 hover:text-white cursor-pointer py-0.5 transition-colors"
            >
              <CornerDownLeft className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'Reply' : 'رد'}</span>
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
                    title={lang === 'en' ? 'Edit' : 'تعديل'}
                    className="inline-flex items-center gap-1 hover:text-white cursor-pointer py-0.5 transition-colors"
                  >
                    <StylusEditIcon className="w-3.5 h-3.5" />
                  </button>
                )}
                <QuickRemovePill onRemove={() => deleteComment(activePostId, c.id)} />
              </>
            )}

            {!c.audioUrl && c.content.trim() && (
              <button
                type="button"
                disabled={translatingCommentId === c.id}
                onClick={() => setTranslateTargetComment({ id: c.id, content: c.content })}
                className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#A6A7B2] hover:text-[#25F4EE] cursor-pointer py-0.5 disabled:opacity-50"
              >
                <Languages className="w-3.5 h-3.5" />
                <span>{translatingCommentId === c.id ? '...' : t(lang, 'translate')}</span>
              </button>
            )}

            {!isReply && post?.userId === user.id && !c.isAi && (
              <button
                type="button"
                onClick={() => togglePinComment(activePostId, c.id)}
                title={c.isPinned ? (lang === 'en' ? 'Unpin comment' : 'إلغاء تثبيت التعليق') : lang === 'en' ? 'Pin comment' : 'تثبيت التعليق'}
                className={`inline-flex items-center gap-1 text-[12px] font-medium cursor-pointer py-0.5 transition-colors ${
                  c.isPinned ? 'text-[#25F4EE]' : 'text-[#A6A7B2] hover:text-[#25F4EE]'
                }`}
              >
                <Pin className="w-3.5 h-3.5" />
                <span>{c.isPinned ? (lang === 'en' ? 'Pinned' : 'مثبّت') : lang === 'en' ? 'Pin' : 'تثبيت'}</span>
              </button>
            )}

            {c.userId !== user.id && !c.isAi && (
              <button
                type="button"
                onClick={() =>
                  setReportRequest({
                    targetType: 'post_comment',
                    targetId: c.id,
                    label: lang === 'en' ? 'this comment' : 'هذا التعليق',
                  })
                }
                className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#A6A7B2] hover:text-[#FB7185] cursor-pointer py-0.5"
              >
                <Flag className="w-3.5 h-3.5" />
                <span>{t(lang, 'report')}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div
        onClick={e => e.stopPropagation()}
        className="fixed inset-0 z-[55] bg-[#121212] text-[#EEF2F7] flex flex-col overflow-hidden"
      >
        {/* Floating Corner Controls (ZERO Solid Top Bar!) */}
        <header
          style={{ top: 'max(12px, calc(env(safe-area-inset-top) + 6px))' }}
          className="pointer-events-none absolute inset-x-3 sm:inset-x-5 z-30 flex items-center justify-between gap-2 max-w-[680px] mx-auto"
        >
          <button
            type="button"
            onClick={handleClose}
            aria-label={t(lang, 'back')}
            className="pointer-events-auto h-10 ps-2 pe-3.5 rounded-full bg-[#181920]/82 backdrop-blur-xl border border-white/[0.1] text-white inline-flex items-center gap-2 cursor-pointer shadow-lg transition-colors"
          >
            <BackArrow className="w-4 h-4 shrink-0" />
            <span className="text-xs font-bold truncate max-w-[170px]">
              {post ? post.displayName : lang === 'en' ? 'Post' : 'المنشور'}
            </span>
          </button>

          {post && (
            <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-[#181920]/82 backdrop-blur-xl border border-white/[0.1] shadow-lg shrink-0">
              <button
                type="button"
                onClick={() => onSharePost(post)}
                title={lang === 'en' ? 'Share' : 'مشاركة'}
                className="w-8 h-8 rounded-full text-[#D4D4D8] hover:text-white hover:bg-white/[0.08] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
              >
                <Share2 className="w-4 h-4" />
              </button>
              {post.userId === user.id && (
                <ActionMenuOrb
                  editLabel={lang === 'en' ? 'Edit post' : 'تعديل المنشور'}
                  removeLabel={lang === 'en' ? 'Delete post' : 'حذف المنشور'}
                  onEdit={() => {
                    handleClose();
                    if (rawPost) onEditPost(rawPost);
                  }}
                  onRemove={() => {
                    onDeletePost(post.id);
                    handleClose();
                  }}
                />
              )}
            </div>
          )}
        </header>

        {/* Scrollable Stage: OPEN BORDERLESS POST ON TOP + OPEN BORDERLESS COMMENTS BELOW */}
        <div className="flex-1 overflow-y-auto px-3.5 sm:px-5 pt-16 pb-28">
          <div className="max-w-[660px] mx-auto space-y-4">
            {!post ? (
              <div className="py-6">
                <CommentListSkeleton rows={3} />
              </div>
            ) : (
              <>
                <article className="relative pb-4 border-b border-white/[0.08] space-y-3.5">
                  <PostTranslateSpoilerVeil phase={translatePhase} />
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
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          handleClose();
                          onOpenProfile?.(post.userId);
                        }}
                        className="flex items-center gap-2.5 min-w-0 text-start cursor-pointer group"
                      >
                        <UserAvatar initials={post.avatarInitials} avatarUrl={post.avatarUrl} size={42} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[14.5px] font-bold text-white truncate">
                            <span className="truncate group-hover:underline">{post.displayName}</span>
                            {post.verified && <VerifiedIcon />}
                          </div>
                          <div className="text-[11.5px] text-[#8DA2BC] font-mono-num">
                            {formatRelativeTime(post.createdAt, lang)}
                            {post.isEdited ? ' · (معدّل)' : ''}
                          </div>
                        </div>
                      </button>
                      {canTranslate && (
                        <PostTranslateIconButton
                          active={isTranslated}
                          loading={translatePhase !== 'idle'}
                          lang={lang}
                          onClick={toggleTranslate}
                        />
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {post.userId !== user.id && (
                        <button
                          type="button"
                          onClick={() => onToggleFollow(post.userId)}
                          className={`px-1 py-0.5 text-[12px] font-bold cursor-pointer transition-colors ${
                            isFollowingAuthor ? 'text-[#8E8E93] hover:text-[#FDA4AF]' : 'text-[#FE2C55] hover:text-[#FB7185]'
                          }`}
                        >
                          {isFollowingAuthor
                            ? lang === 'en'
                              ? 'Unfollow'
                              : 'إلغاء المتابعة'
                            : lang === 'en'
                              ? 'Follow'
                              : 'متابعة'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onToggleSave(post.id)}
                        title={post.savedByMe ? 'إزالة من المحفوظات' : 'حفظ المنشور'}
                        className={`p-1 flex items-center justify-center cursor-pointer transition-colors ${
                          post.savedByMe ? 'text-[#FACC15]' : 'text-[#96A7BC] hover:text-white'
                        }`}
                      >
                        <Bookmark className={`w-4 h-4 ${post.savedByMe ? 'fill-current' : ''}`} />
                      </button>
                    </div>
                  </div>

                  {post.content &&
                    (post.mediaUrls.length === 0 && isPostSensitiveHidden ? (
                      <div className="relative mt-2 min-h-[124px] rounded-2xl overflow-hidden border border-white/[0.08] bg-[#121216] p-3">
                        <div className="text-[15.5px] text-[#F2F6FB] leading-[1.7] whitespace-pre-wrap select-none blur-md">
                          {post.content}
                        </div>
                        <SensitiveMediaShield compact revealed={false} onReveal={() => onRevealSensitive(post.id)} />
                      </div>
                    ) : (
                      <div className="text-[15.5px] leading-[1.7] text-[#F2F6FB] whitespace-pre-wrap break-words">
                        <RichMessageText
                          text={post.content}
                          maxChars={4000}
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

                  {post.stickerUrl && (
                    <div className="pt-1">
                      <StickerAttachment imageUrl={post.stickerUrl} audioUrl={post.stickerAudioUrl} size="post" alt="ملصق" />
                    </div>
                  )}

                  {post.musicUrl && post.mediaUrls.length === 0 && (
                    <div className="max-w-[340px]">
                      <SmartVoicePill
                        url={post.musicUrl}
                        transcript={post.musicTranscript}
                        title={post.musicTitle || (lang === 'en' ? 'Attached Audio · LM' : 'مقطع صوتي · LM')}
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
                        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex items-center justify-between gap-2">
                          <div className="pointer-events-auto flex items-center gap-1.5 max-w-[82%]">
                            <Music className={`w-3.5 h-3.5 shrink-0 ${isMusicPlaying ? 'text-[#34D399]' : 'text-white/80'}`} />
                            <span className="text-[11.5px] font-medium text-white truncate drop-shadow">
                              {post.musicTitle || 'موسيقى مرفقة'}
                            </span>
                            <button
                              type="button"
                              onClick={() => onOpenAudioHub(post)}
                              className="p-1 text-white/90 hover:text-[#25F4EE] cursor-pointer"
                            >
                              <Plus className="w-4 h-4" strokeWidth={2.4} />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => onToggleMusic(post.id, post.musicUrl!)}
                            className="pointer-events-auto p-1.5 text-white/90 hover:text-white cursor-pointer"
                          >
                            {isMusicPlaying ? <Volume2 className="w-4 h-4 text-[#34D399]" /> : <VolumeX className="w-4 h-4" />}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {post.poll && (
                    <div className="p-3 rounded-2xl bg-[#101925] border border-[#94B3D6]/[0.12] space-y-2">
                      <div className="text-xs font-semibold text-white">{post.poll.question}</div>
                      {post.poll.options.map(opt => {
                        const pct = totalPollVotes > 0 ? Math.round((opt.votes / totalPollVotes) * 100) : 0;
                        const chosen = post.poll?.votedOptionId === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onPollVote(post.id, opt.id)}
                            className={`relative w-full h-9 rounded-lg border overflow-hidden flex items-center justify-between px-3 text-xs cursor-pointer transition-colors ${
                              chosen ? 'border-[#7C5CFF] text-white font-semibold' : 'border-white/[0.1] text-[#D7E3F0]'
                            }`}
                          >
                            <span
                              style={{ width: `${pct}%` }}
                              className={`absolute inset-y-0 start-0 transition-all duration-300 ${
                                chosen ? 'bg-[#7C5CFF]/30' : 'bg-white/[0.06]'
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

                  <div className="pt-1 w-full flex items-center justify-between gap-2 text-[#A6A7B2]">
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

                    {post.musicUrl ? (
                      <button
                        type="button"
                        onClick={() => onOpenAudioHub(post)}
                        title={lang === 'en' ? 'Use this sound' : 'استخدام هذا الصوت'}
                        className="p-1 text-[#A6A7B2] hover:text-[#25F4EE] flex items-center justify-center cursor-pointer transition-colors"
                      >
                        <Plus className="w-5 h-5" strokeWidth={2.1} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSharePost(post)}
                        title={lang === 'en' ? 'Share' : 'مشاركة'}
                        className="p-1 text-[#A6A7B2] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                      >
                        <Share2 className="w-[18px] h-[18px]" strokeWidth={1.85} />
                      </button>
                    )}
                  </div>
                </article>

                {/* INLINE BORDERLESS COMMENTS HEADER + SORT (الأحدث / الأكثر إعجابًا) */}
                <div className="flex items-center justify-between px-1 pt-1 gap-2">
                  <div className="flex items-center gap-1.5 text-[13.5px] font-bold text-white">
                    <span>{lang === 'en' ? 'Comments' : 'التعليقات'}</span>
                    <span className="text-[12px] font-mono-num text-[#8E8E93]">
                      {isLoading && list.length === 0 ? post.commentsCount : list.length}
                    </span>
                  </div>
                  <div className="flex items-center gap-3.5">
                    {[
                      { id: 'latest' as const, label: lang === 'en' ? 'Latest' : 'الأحدث' },
                      { id: 'top' as const, label: lang === 'en' ? 'Top' : 'الأكثر إعجابًا' },
                    ].map(s => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setCommentSort(s.id)}
                        className={`pb-0.5 text-[12px] font-bold cursor-pointer transition-colors ${
                          commentSort === s.id
                            ? 'text-white border-b-2 border-[#FE2C55]'
                            : 'text-[#8E8E93] hover:text-white'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* OPEN BORDERLESS THREADED COMMENTS */}
                <div className="divide-y divide-white/[0.06]">
                  {isLoading && list.length === 0 ? (
                    <CommentListSkeleton rows={3} />
                  ) : sortedRootComments.length === 0 && aiTypingPostId !== activePostId ? (
                    <div className="py-8">
                      <EmptyState2026
                        compact
                        icon={<MessageCircle className="w-5 h-5" />}
                        title={lang === 'en' ? 'No comments yet' : 'لا توجد تعليقات بعد'}
                        subtitle={
                          lang === 'en'
                            ? 'Be the first to share your thoughts below.'
                            : 'كن أول من يضيف تعليقًا في الأسفل.'
                        }
                      />
                    </div>
                  ) : (
                    sortedRootComments.map(c => {
                      const replies = repliesOf(c.id);
                      const isAiTypingHere = aiTypingPostId === activePostId && aiTypingParentId === c.id;
                      const hasAiReply = replies.some(r => r.isAi);
                      const defaultPreview = hasAiReply ? replies.length : replies.length > 1 ? 1 : 0;
                      const shownCount = expandedReplyCounts[c.id] ?? defaultPreview;
                      const visibleReplies = replies.slice(0, shownCount);
                      const remainingReplies = Math.max(0, replies.length - shownCount);

                      return (
                        <div key={c.id} className="py-3.5 space-y-2.5">
                          {renderCommentNode(c, false)}

                          {(replies.length > 0 || isAiTypingHere) && (
                            <div className="mt-2.5 ms-9 ps-3 border-s border-white/[0.12] space-y-2.5">
                              {visibleReplies.map(rep => renderCommentNode(rep, true))}

                              {isAiTypingHere && (
                                <div className="flex items-center gap-2 py-1">
                                  <UserAvatar initials="AI" avatarUrl={null} size={24} />
                                  <div className="px-3 py-1.5 rounded-2xl bg-[#17212B] border border-white/[0.14] text-xs text-[#E2EEFF] flex items-center gap-2">
                                    <Sparkles className="w-3 h-3 text-white animate-pulse" />
                                    <span>LM AI يكتب الآن...</span>
                                  </div>
                                </div>
                              )}

                              <div className="flex items-center gap-3 pt-0.5">
                                {remainingReplies > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedReplyCounts(prev => ({
                                        ...prev,
                                        [c.id]: Math.min(replies.length, (prev[c.id] ?? defaultPreview) + 12),
                                      }))
                                    }
                                    className="text-[11.5px] font-semibold text-[#9CA3AF] hover:text-white cursor-pointer"
                                  >
                                    {shownCount === 0
                                      ? `عرض الردود (${remainingReplies})`
                                      : `عرض المزيد من الردود (${remainingReplies})`}
                                  </button>
                                )}
                                {shownCount > defaultPreview && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedReplyCounts(prev => {
                                        const next = { ...prev };
                                        delete next[c.id];
                                        return next;
                                      })
                                    }
                                    className="text-[11.5px] font-medium text-[#7A7A85] hover:text-white cursor-pointer"
                                  >
                                    إخفاء الردود
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}

                  {aiTypingPostId === activePostId && !aiTypingParentId && (
                    <div className="py-3 flex items-center gap-2">
                      <UserAvatar initials="AI" avatarUrl={null} size={26} />
                      <div className="px-3 py-1.5 rounded-2xl bg-[#17212B] border border-white/[0.14] text-xs text-[#E2EEFF] flex items-center gap-2">
                        <Sparkles className="w-3 h-3 text-white animate-pulse" />
                        <span>LM AI يكتب الآن...</span>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Borderless Floating Comment Composer — ZERO Bottom Bar Container! */}
        {post && (
          <div
            style={{
              bottom: 'max(10px, env(safe-area-inset-bottom) + 6px)',
              transform: 'translate3d(0, calc(-1 * var(--lm-kb-offset, 0px)), 0)',
            }}
            className="pointer-events-none fixed inset-x-3 sm:inset-x-4 z-[58] transition-transform duration-200 ease-out"
          >
            <div className="pointer-events-auto max-w-[660px] mx-auto space-y-2">
              {activeReply && (
                <div className="w-fit max-w-[300px] rounded-2xl bg-[#1D2C3D] border border-[#94B3D6]/[0.18] px-3 py-1.5 flex items-center gap-2.5">
                  <span className="w-[2.5px] self-stretch rounded-full bg-[#7C5CFF] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-white truncate">الرد على {activeReply.name}</div>
                    {activeReply.snippet && (
                      <div className="text-[11px] text-[#96A7BC] truncate max-w-[200px]">{activeReply.snippet}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyParentByPost(prev => ({ ...prev, [activePostId]: null }))}
                    className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {aiModeActive && (
                <div className="w-fit rounded-full bg-[#7C5CFF]/20 border border-[#7C5CFF]/45 px-3 py-1 flex items-center gap-2 text-[11px] font-semibold text-white">
                  <NavAiIcon active className="w-3.5 h-3.5 text-[#C4B5FD]" />
                  <span>{lang === 'en' ? 'LM AI is active for your reply' : 'LM AI مفعّل للرد على تعليقك'}</span>
                  <button
                    type="button"
                    onClick={() => setReplyAiModeByPost(prev => ({ ...prev, [activePostId]: false }))}
                    className="w-4 h-4 rounded-full bg-white/10 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              )}

              <CommentImagePreviewChip
                imageUrl={commentImageUrl}
                uploading={uploadingCommentImg}
                onRemove={() => setCommentImageUrl(null)}
              />

              <input
                ref={commentImgInputRef}
                type="file"
                accept="image/*"
                onChange={e => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleCommentImagePick(f);
                }}
                className="hidden"
              />

              {recordingPostId === activePostId ? (
                <LiveVoiceRecorder
                  onCancel={() => setRecordingPostId(null)}
                  onSend={(file, sec, transcript) => sendVoiceComment(activePostId, file, sec, transcript)}
                />
              ) : (
                <ObsidianComposerPill
                  value={draftValue}
                  onChange={v => setReplyDraft(activePostId, v)}
                  onSubmit={e => sendTextComment(e, activePostId)}
                  onPaste={e => {
                    const items = Array.from(e.clipboardData?.items || []);
                    for (const item of items) {
                      if (item.type.startsWith('image/')) {
                        const f = item.getAsFile();
                        if (f) {
                          e.preventDefault();
                          void handleCommentImagePick(f);
                        }
                        break;
                      }
                    }
                  }}
                  placeholder={aiModeActive ? 'اسأل LM AI عن هذا المنشور...' : 'اكتب تعليقًا...'}
                  extraEnd={
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => commentImgInputRef.current?.click()}
                        title={lang === 'en' ? 'Attach image reply' : 'إرفاق صورة للتعليق'}
                        className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                          commentImageUrl ? 'text-[#25F4EE]' : 'text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        <ImageIcon className="w-[15px] h-[15px]" strokeWidth={1.9} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCommentStickerOpen(true)}
                        title={lang === 'en' ? 'Stickers & Studio' : 'ملصقات وصوتيات'}
                        className="w-7 h-7 rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-[#25F4EE] cursor-pointer transition-colors shrink-0"
                      >
                        <Sticker className="w-[15px] h-[15px]" strokeWidth={1.9} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setReplyAiModeByPost(prev => ({ ...prev, [activePostId]: !prev[activePostId] }))}
                        title="تفعيل أو إيقاف رد الذكاء الاصطناعي"
                        className={`h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer transition-colors shrink-0 ${
                          aiModeActive
                            ? 'bg-[#7C5CFF]/30 text-white border border-[#7C5CFF]/60'
                            : 'bg-white/[0.06] text-[#A1A1AA] hover:text-white border border-white/[0.08]'
                        }`}
                      >
                        <NavAiIcon active={aiModeActive} className="w-3.5 h-3.5" />
                        <span>AI</span>
                      </button>
                    </div>
                  }
                  customAction={
                    draftValue.trim() || commentImageUrl ? (
                      <ChromeArrowButton
                        type="submit"
                        disabled={submittingCommentPost === activePostId || countTags(draftValue) > 5 || uploadingCommentImg}
                        size={36}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRecordingPostId(activePostId)}
                        title="رد صوتي"
                        className="chrome-rim-btn w-[36px] h-[36px] shrink-0 cursor-pointer"
                      >
                        <span className="chrome-rim-btn-inner text-[#D7E3F0] hover:text-white transition-colors">
                          <Mic className="w-[16px] h-[16px]" strokeWidth={1.9} />
                        </span>
                      </button>
                    )
                  }
                />
              )}
            </div>
          </div>
        )}
      </div>

      <StickerPickerSheet
        open={commentStickerOpen}
        userId={user.id}
        lang={lang}
        onClose={() => setCommentStickerOpen(false)}
        onSelectSticker={s => {
          void sendStickerComment(activePostId, s);
        }}
      />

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
              [activePostId]: (prev[activePostId] || []).map(c =>
                c.id === res.targetId ? { ...c, reportsCount: res.reportsCount, isSensitive: res.isSensitive } : c
              ),
            }));
          }
        }}
      />
    </>
  );
});
