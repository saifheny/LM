import React, { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  CornerDownLeft,
  Flag,
  Heart,
  Image as ImageIcon,
  Languages,
  MessageCircle,
  Mic,
  Pin,
  Sparkles,
  Sticker,
  X,
} from 'lucide-react';
import type { Lang, ShortVideoItem, UserProfile, VideoCommentItem } from '../../types';
import { AiSummonBadge, MARKDOWN_LINK_COMPONENTS, RichMessageText, UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { ChromeArrowButton, ObsidianComposerPill } from '../shared/HardwareUI';
import { LiveVoiceRecorder, SmartVoicePill } from '../shared/VoiceStudio2026';
import { NavAiIcon, StylusEditIcon } from '../shared/Icons2026Pro';
import { QuickRemovePill } from '../shared/ActionOrb2026';
import { ReportContentModal, ReportRequest, SensitiveCommentShield } from '../shared/SensitiveShield';
import { TranslateSheetModal } from '../shared/TranslateSheetModal';
import { CommentListSkeleton, EmptyState2026 } from '../shared/EmptyState2026';
import { StickerPickerSheet } from '../shared/StickerPickerSheet';
import {
  CommentCreatorMetaBadges,
  CommentImagePreviewChip,
  CommentMediaAttachmentView,
  uploadCommentImageFile,
} from '../shared/RichCommentExtras';
import { useBackLayer } from '../../context/LayoutContext';
import { api, apiGet, apiPost, apiUploadFile } from '../../lib/api';
import { aiReactionToEmoji, reconcileSubmittedComments } from '../../lib/commentSync';
import { t } from '../../lib/i18n';
import { formatRelativeTime, useRelativeTimeTick } from '../../lib/time';
import { PULSE_TRANSLATE_LANGS } from './pulseHelpers';

interface PulseCommentsSheetProps {
  video: ShortVideoItem | null;
  user: UserProfile;
  lang: Lang;
  onClose: () => void;
  onCommentsCountChange: (videoId: string, count: number) => void;
  onShowToast: (msg: string) => void;
  onOpenProfile?: (userId: string) => void;
  onOpenProfileByUsername?: (username: string) => void;
  onOpenHashtag?: (tag: string) => void;
}

export const PulseCommentsSheet = React.memo(function PulseCommentsSheet({
  video,
  user,
  lang,
  onClose,
  onCommentsCountChange,
  onShowToast,
  onOpenProfile,
  onOpenProfileByUsername,
  onOpenHashtag,
}: PulseCommentsSheetProps) {
  const [comments, setComments] = useState<VideoCommentItem[]>([]);
  useRelativeTimeTick(30_000);
  const [loadingComments, setLoadingComments] = useState(false);
  const commentsCacheRef = useRef<Record<string, VideoCommentItem[]>>({});

  const [commentDraftsByVideo, setCommentDraftsByVideo] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem('lm_draft_pulse_comments');
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });
  const [replyTo, setReplyTo] = useState<{ id: string; name: string; snippet?: string; isAi?: boolean } | null>(null);
  const [expandedReplyCounts, setExpandedReplyCounts] = useState<Record<string, number>>({});
  const [aiMode, setAiMode] = useState(false);
  const [aiTyping, setAiTyping] = useState(false);
  const [aiTypingParentId, setAiTypingParentId] = useState<string | null>(null);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);

  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [savingCommentEdit, setSavingCommentEdit] = useState(false);

  const [revealedComments, setRevealedComments] = useState<Record<string, boolean>>({});
  const [commentTranslations, setCommentTranslations] = useState<Record<string, { text: string; lang: string }>>({});
  const [translatingCommentId, setTranslatingCommentId] = useState<string | null>(null);
  const [translateTargetComment, setTranslateTargetComment] = useState<{ id: string; content: string } | null>(null);
  const [reportRequest, setReportRequest] = useState<ReportRequest | null>(null);
  const [commentImageUrl, setCommentImageUrl] = useState<string | null>(null);
  const [uploadingCommentImg, setUploadingCommentImg] = useState(false);
  const [stickerPickerOpen, setStickerPickerOpen] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);

  const handleClose = useCallback(() => {
    setRecordingVoice(false);
    setExpandedReplyCounts({});
    setCommentImageUrl(null);
    setStickerPickerOpen(false);
    setPreviewImageUrl(null);
    onClose();
  }, [onClose]);

  useBackLayer(Boolean(video), 'pulse_comments', handleClose);

  useEffect(() => {
    if (!video) return;
    let cancelled = false;
    setRecordingVoice(false);
    setExpandedReplyCounts({});
    setReplyTo(null);
    setEditingCommentId(null);
    setCommentImageUrl(null);
    setStickerPickerOpen(false);
    setPreviewImageUrl(null);

    const cached = commentsCacheRef.current[video.id];
    if (cached) {
      setComments(cached);
      setLoadingComments(false);
    } else {
      setComments([]);
      setLoadingComments(true);
    }

    apiGet<{ ok: boolean; comments: VideoCommentItem[] }>(`/api/videos/${video.id}/comments?userId=${user.id}`)
      .then(res => {
        if (cancelled) return;
        commentsCacheRef.current[video.id] = res.comments;
        setComments(res.comments);
      })
      .finally(() => {
        if (!cancelled) setLoadingComments(false);
      });

    return () => {
      cancelled = true;
    };
  }, [video?.id, user.id]);

  const commentDraft = video ? commentDraftsByVideo[video.id] || '' : '';
  const setCommentDraft = useCallback(
    (val: string) => {
      if (!video) return;
      setCommentDraftsByVideo(prev => {
        const next = { ...prev, [video.id]: val };
        try {
          localStorage.setItem('lm_draft_pulse_comments', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    [video]
  );

  async function translatePulseComment(commentId: string, text: string, targetLang: string) {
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

  async function submitTextComment(e: React.FormEvent) {
    e.preventDefault();
    if (!video || (!commentDraft.trim() && !commentImageUrl) || submittingComment) return;
    const raw = commentDraft.trim();
    const pendingImg = commentImageUrl;
    const cleaned = raw ? raw.replace(/^(\/ai|-ai|\/)\s*/i, '').trim() || raw : '';
    const activeReply = replyTo;
    const shouldInvokeAi =
      aiMode ||
      Boolean(activeReply?.isAi) ||
      /@(lm\s*ai|ai|lm)\b/i.test(raw) ||
      /^(\/ai|-ai|\/)/i.test(raw);
    const vidId = video.id;
    const existingReplyRow = activeReply ? comments.find(x => x.id === activeReply.id) : null;
    const rootParentId = existingReplyRow?.parentId || activeReply?.id || null;
    const tempId = `tmp_vc_${Date.now()}`;
    const typingSlotId = shouldInvokeAi ? rootParentId || tempId : null;

    setCommentDraft('');
    setCommentImageUrl(null);
    setReplyTo(null);
    setAiMode(false);
    setSubmittingComment(true);
    if (shouldInvokeAi) {
      setAiTyping(true);
      setAiTypingParentId(typingSlotId);
    }

    const tempComment: VideoCommentItem = {
      id: tempId,
      videoId: vidId,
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
    setComments(prev => [...prev, tempComment]);
    if (rootParentId) {
      setExpandedReplyCounts(prev => ({ ...prev, [rootParentId]: Math.max(prev[rootParentId] ?? 0, 24) }));
    }

    try {
      const postRes = await apiPost<{
        ok: boolean;
        id?: string;
        parentId?: string | null;
        aiReaction?: string | null;
        userComment?: VideoCommentItem | null;
        aiComment?: VideoCommentItem | null;
      }>(`/api/videos/${vidId}/comments`, {
        userId: user.id,
        content: cleaned,
        parentId: activeReply?.id || null,
        imageUrl: pendingImg || null,
        invokeAi: shouldInvokeAi,
      });

      setComments(prev => {
        const nextList = reconcileSubmittedComments(
          prev,
          tempId,
          postRes.userComment,
          postRes.aiComment,
          postRes.aiReaction
        );
        commentsCacheRef.current[vidId] = nextList;
        onCommentsCountChange(vidId, nextList.length);
        return nextList;
      });

      const autoExpandKey =
        postRes.aiComment?.parentId ||
        postRes.userComment?.parentId ||
        postRes.parentId ||
        rootParentId ||
        postRes.userComment?.id ||
        postRes.id;
      if (autoExpandKey && (shouldInvokeAi || rootParentId || postRes.aiComment)) {
        setExpandedReplyCounts(prev => ({ ...prev, [autoExpandKey]: Math.max(prev[autoExpandKey] ?? 0, 24) }));
      }

      if (!postRes.userComment) {
        const res = await apiGet<{ ok: boolean; comments: VideoCommentItem[] }>(
          `/api/videos/${vidId}/comments?userId=${user.id}`
        );
        commentsCacheRef.current[vidId] = res.comments;
        setComments(res.comments);
        onCommentsCountChange(vidId, res.comments.length);
      }
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (isAbort) {
        try {
          const res = await apiGet<{ ok: boolean; comments: VideoCommentItem[] }>(
            `/api/videos/${vidId}/comments?userId=${user.id}`
          );
          commentsCacheRef.current[vidId] = res.comments;
          setComments(res.comments);
          onCommentsCountChange(vidId, res.comments.length);
        } catch {
          // keep optimistic comment
        }
      } else {
        setComments(prev => prev.filter(c => c.id !== tempId));
        onShowToast(err instanceof Error ? err.message : 'تعذر إرسال التعليق.');
      }
    } finally {
      setSubmittingComment(false);
      setAiTyping(false);
      setAiTypingParentId(null);
    }
  }

  async function submitVoiceComment(file: File, durationSec: number, liveTranscript?: string | null) {
    if (!video) return;
    setRecordingVoice(false);
    const activeReply = replyTo;
    const shouldInvokeAi = aiMode || Boolean(activeReply?.isAi);
    const vidId = video.id;
    const existingReplyRow = activeReply ? comments.find(x => x.id === activeReply.id) : null;
    const rootParentId = existingReplyRow?.parentId || activeReply?.id || null;
    const tempId = `tmp_vc_${Date.now()}`;
    const localAudioUrl = URL.createObjectURL(file);
    const typingSlotId = shouldInvokeAi ? rootParentId || tempId : null;

    setReplyTo(null);
    setAiMode(false);
    if (shouldInvokeAi) {
      setAiTyping(true);
      setAiTypingParentId(typingSlotId);
    }

    const tempComment: VideoCommentItem = {
      id: tempId,
      videoId: vidId,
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
    setComments(prev => [...prev, tempComment]);
    if (rootParentId) {
      setExpandedReplyCounts(prev => ({ ...prev, [rootParentId]: Math.max(prev[rootParentId] ?? 0, 24) }));
    }

    try {
      const up = await apiUploadFile(file, 'voice');
      const postRes = await apiPost<{
        ok: boolean;
        id?: string;
        parentId?: string | null;
        aiReaction?: string | null;
        userComment?: VideoCommentItem | null;
        aiComment?: VideoCommentItem | null;
      }>(`/api/videos/${vidId}/comments`, {
        userId: user.id,
        content: '',
        parentId: activeReply?.id || null,
        audioUrl: up.url,
        audioDurationSec: durationSec,
        transcript: liveTranscript || null,
        invokeAi: shouldInvokeAi,
      });

      setComments(prev => {
        const nextList = reconcileSubmittedComments(
          prev,
          tempId,
          postRes.userComment,
          postRes.aiComment,
          postRes.aiReaction
        );
        commentsCacheRef.current[vidId] = nextList;
        onCommentsCountChange(vidId, nextList.length);
        return nextList;
      });

      const autoExpandKey =
        postRes.aiComment?.parentId ||
        postRes.userComment?.parentId ||
        postRes.parentId ||
        rootParentId ||
        postRes.userComment?.id ||
        postRes.id;
      if (autoExpandKey && (shouldInvokeAi || rootParentId || postRes.aiComment)) {
        setExpandedReplyCounts(prev => ({ ...prev, [autoExpandKey]: Math.max(prev[autoExpandKey] ?? 0, 24) }));
      }

      if (!postRes.userComment) {
        const res = await apiGet<{ ok: boolean; comments: VideoCommentItem[] }>(
          `/api/videos/${vidId}/comments?userId=${user.id}`
        );
        commentsCacheRef.current[vidId] = res.comments;
        setComments(res.comments);
        onCommentsCountChange(vidId, res.comments.length);
      }
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (isAbort) {
        try {
          const res = await apiGet<{ ok: boolean; comments: VideoCommentItem[] }>(
            `/api/videos/${vidId}/comments?userId=${user.id}`
          );
          commentsCacheRef.current[vidId] = res.comments;
          setComments(res.comments);
          onCommentsCountChange(vidId, res.comments.length);
        } catch {
          // keep optimistic comment
        }
      } else {
        setComments(prev => prev.filter(c => c.id !== tempId));
        onShowToast(err instanceof Error ? err.message : 'تعذر إرسال الرسالة الصوتية.');
      }
    } finally {
      try {
        URL.revokeObjectURL(localAudioUrl);
      } catch {
        /* ignore */
      }
      setAiTyping(false);
      setAiTypingParentId(null);
    }
  }

  async function toggleCommentLike(commentId: string) {
    setComments(prev =>
      prev.map(c =>
        c.id === commentId
          ? {
              ...c,
              likedByMe: !c.likedByMe,
              likesCount: Math.max(0, c.likesCount + (c.likedByMe ? -1 : 1)),
            }
          : c
      )
    );
    try {
      const res = await apiPost<{ ok: boolean; likesCount: number; liked: boolean }>(
        `/api/video-comments/${commentId}/like`,
        { userId: user.id }
      );
      setComments(prev =>
        prev.map(c =>
          c.id === commentId
            ? {
                ...c,
                likesCount: res.likesCount,
                likedByMe: res.liked,
                isAuthorLiked: video && user.id === video.userId ? res.liked : c.isAuthorLiked,
              }
            : c
        )
      );
    } catch {
      // ignore
    }
  }

  async function handleCommentImagePick(file: File) {
    if (!file.type.startsWith('image/')) return;
    setUploadingCommentImg(true);
    try {
      const url = await uploadCommentImageFile(file);
      setCommentImageUrl(url);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'تعذر رفع الصورة.');
    } finally {
      setUploadingCommentImg(false);
    }
  }

  async function sendStickerComment(sticker: { imageUrl: string; audioUrl?: string | null; title?: string }) {
    if (!video || submittingComment) return;
    const activeReply = replyTo;
    const vidId = video.id;
    const existingReplyRow = activeReply ? comments.find(x => x.id === activeReply.id) : null;
    const rootParentId = existingReplyRow?.parentId || activeReply?.id || null;
    const tempId = `tmp_vc_stk_${Date.now()}`;

    setReplyTo(null);
    const tempComment: VideoCommentItem = {
      id: tempId,
      videoId: vidId,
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
    setComments(prev => [...prev, tempComment]);

    try {
      const postRes = await apiPost<{
        ok: boolean;
        userComment?: VideoCommentItem | null;
        aiComment?: VideoCommentItem | null;
      }>(`/api/videos/${vidId}/comments`, {
        userId: user.id,
        content: '',
        parentId: activeReply?.id || null,
        stickerUrl: sticker.imageUrl,
        stickerAudioUrl: sticker.audioUrl || null,
      });

      setComments(prev => {
        const nextList = reconcileSubmittedComments(prev, tempId, postRes.userComment, postRes.aiComment);
        commentsCacheRef.current[vidId] = nextList;
        onCommentsCountChange(vidId, nextList.length);
        return nextList;
      });
      if (rootParentId) {
        setExpandedReplyCounts(prev => ({ ...prev, [rootParentId]: Math.max(prev[rootParentId] ?? 0, 24) }));
      }
      if (!postRes.userComment) {
        const res = await apiGet<{ ok: boolean; comments: VideoCommentItem[] }>(
          `/api/videos/${vidId}/comments?userId=${user.id}`
        );
        commentsCacheRef.current[vidId] = res.comments;
        setComments(res.comments);
        onCommentsCountChange(vidId, res.comments.length);
      }
    } catch (err) {
      setComments(prev => prev.filter(c => c.id !== tempId));
      onShowToast(err instanceof Error ? err.message : 'تعذر إرسال الملصق.');
    }
  }

  async function togglePinComment(commentId: string) {
    if (!video) return;
    try {
      const res = await apiPost<{ ok: boolean; pinned: boolean }>(
        `/api/videos/${video.id}/comments/${commentId}/pin`,
        { userId: user.id }
      );
      setComments(prev => {
        const next = prev.map(c => ({
          ...c,
          isPinned: c.id === commentId ? res.pinned : false,
        }));
        commentsCacheRef.current[video.id] = next;
        return next;
      });
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'تعذر تحديث تثبيت التعليق.');
    }
  }

  async function saveEditedComment(commentId: string) {
    if (!editingCommentText.trim() || savingCommentEdit) return;
    const tagCount = new Set((editingCommentText.match(/#[\p{L}\p{N}_]+/gu) || []).map(tag => tag.toLowerCase())).size;
    if (tagCount > 5) return;
    setSavingCommentEdit(true);
    try {
      const clean = editingCommentText.trim();
      await api(`/api/video-comments/${commentId}`, {
        method: 'PATCH',
        body: JSON.stringify({ userId: user.id, content: clean }),
      });
      setComments(prev => prev.map(c => (c.id === commentId ? { ...c, content: clean, isEdited: true } : c)));
      setEditingCommentId(null);
      setEditingCommentText('');
    } finally {
      setSavingCommentEdit(false);
    }
  }

  async function deleteComment(commentId: string) {
    if (!video) return;
    await api(`/api/video-comments/${commentId}?userId=${user.id}`, { method: 'DELETE' });
    setComments(prev => {
      const next = prev.filter(c => c.id !== commentId && c.parentId !== commentId);
      commentsCacheRef.current[video.id] = next;
      onCommentsCountChange(video.id, next.length);
      return next;
    });
  }

  if (!video) return null;

  const rootComments = comments
    .filter(c => !c.parentId)
    .slice()
    .sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)));
  const repliesOf = (id: string) => comments.filter(c => c.parentId === id);

  return (
    <>
      <div onClick={handleClose} className="absolute inset-0 z-50 bg-black/65 flex items-end justify-center">
        <div
          onClick={e => e.stopPropagation()}
          className="relative w-full h-[72%] rounded-t-[26px] bg-[#121216]/97 backdrop-blur-2xl border-t border-x border-white/[0.12] flex flex-col overflow-hidden"
        >
          <div className="px-4 pt-2.5 pb-3 border-b border-white/[0.08] flex flex-col items-center gap-2 shrink-0">
            <div className="w-10 h-1 rounded-full bg-white/25" />
            <span className="text-xs font-semibold text-white">
              {loadingComments ? video.commentsCount : comments.length} تعليق
            </span>
          </div>

          <div onClick={() => setExpandedReplyCounts({})} className="flex-1 overflow-y-auto px-4 pt-3 pb-28 space-y-4">
            {loadingComments ? (
              <CommentListSkeleton rows={4} />
            ) : rootComments.length === 0 ? (
              <EmptyState2026
                compact
                icon={<MessageCircle className="w-5 h-5" />}
                title={lang === 'en' ? 'No comments yet' : 'لا توجد تعليقات بعد'}
                subtitle={
                  lang === 'en'
                    ? 'Be the first to share your thoughts or summon LM AI.'
                    : 'كن أول من يضيف تعليقًا أو يبدأ النقاش على هذا الفيديو.'
                }
              />
            ) : (
              rootComments.map(c => {
                const sub = repliesOf(c.id);
                return (
                  <div key={c.id} className="space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      {c.isAi ? (
                        <UserAvatar initials={c.avatarInitials} avatarUrl={c.avatarUrl} size={32} />
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            handleClose();
                            onOpenProfile?.(c.userId);
                          }}
                          className="shrink-0 cursor-pointer hover:opacity-85 transition-opacity"
                        >
                          <UserAvatar initials={c.avatarInitials} avatarUrl={c.avatarUrl} size={32} />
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
                          {c.isAi && <AiSummonBadge label="AI" compact />}
                          {!c.isAi && c.aiSummoned && <AiSummonBadge label="AI" compact />}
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
                                durationSec={c.audioDurationSec}
                                transcript={c.transcript}
                                recordId={c.id}
                                table="video_comments"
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
                                  disabled={
                                    savingCommentEdit ||
                                    !editingCommentText.trim() ||
                                    new Set(
                                      (editingCommentText.match(/#[\p{L}\p{N}_]+/gu) || []).map(tag => tag.toLowerCase())
                                    ).size > 5
                                  }
                                  onClick={() => saveEditedComment(c.id)}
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
                                {c.content}
                              </ReactMarkdown>
                            </div>
                          ) : (
                            <>
                              {c.content.trim() && (
                                <div className="text-[13.5px] text-[#E4E4E7] mt-0.5 leading-relaxed">
                                  <RichMessageText
                                    text={c.content}
                                    maxChars={200}
                                    lang={lang}
                                    onMentionClick={handle => {
                                      handleClose();
                                      onOpenProfileByUsername?.(handle);
                                    }}
                                    onHashtagClick={tag => {
                                      handleClose();
                                      onOpenHashtag?.(tag);
                                    }}
                                  />
                                </div>
                              )}
                              <CommentMediaAttachmentView
                                imageUrl={c.imageUrl}
                                stickerUrl={c.stickerUrl}
                                stickerAudioUrl={c.stickerAudioUrl}
                                onOpenImage={img => setPreviewImageUrl(img)}
                              />
                            </>
                          )}
                          <CommentCreatorMetaBadges
                            isPinned={c.isPinned}
                            isAuthorLiked={c.isAuthorLiked}
                            lang={lang}
                          />
                        </SensitiveCommentShield>

                        {commentTranslations[c.id] && (
                          <div className="mt-1.5 ps-2.5 border-s-2 border-[#34D399]/60 py-0.5 text-[12px] text-[#D4D4D8] leading-relaxed flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <span className="text-[9.5px] font-semibold text-[#34D399] block mb-0.5">
                                {PULSE_TRANSLATE_LANGS.find(l => l.code === commentTranslations[c.id].lang)?.label ||
                                  commentTranslations[c.id].lang}
                              </span>
                              <span>{commentTranslations[c.id].text}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setCommentTranslations(prev => {
                                  const copy = { ...prev };
                                  delete copy[c.id];
                                  return copy;
                                })
                              }
                              className="text-[#7A7A85] hover:text-white cursor-pointer shrink-0"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        )}

                        <div className="mt-2 flex items-center gap-4 flex-wrap">
                          <button
                            type="button"
                            onClick={() => {
                              setReplyTo({
                                id: c.id,
                                name: c.displayName,
                                snippet: c.audioUrl
                                  ? c.transcript || 'رسالة صوتية'
                                  : c.stickerUrl
                                    ? '✨ ملصق'
                                    : c.content
                                      ? c.content.slice(0, 56)
                                      : '🖼️ صورة',
                                isAi: Boolean(c.isAi),
                              });
                              if (c.isAi) setAiMode(true);
                            }}
                            className="text-[12.5px] font-medium text-[#A6A7B2] hover:text-white flex items-center gap-1.5 cursor-pointer py-0.5"
                          >
                            <CornerDownLeft className="w-4 h-4" />
                            <span>{c.isAi ? (lang === 'en' ? 'Reply to AI' : 'الرد على AI') : t(lang, 'reply')}</span>
                          </button>

                          {!c.audioUrl && c.content.trim() && (
                            <button
                              type="button"
                              disabled={translatingCommentId === c.id}
                              onClick={() => setTranslateTargetComment({ id: c.id, content: c.content })}
                              className="text-[12.5px] font-medium text-[#A6A7B2] hover:text-[#25F4EE] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 py-0.5"
                            >
                              <Languages className="w-4 h-4" />
                              <span>{translatingCommentId === c.id ? '...' : t(lang, 'translate')}</span>
                            </button>
                          )}

                          {video.userId === user.id && (
                            <button
                              type="button"
                              onClick={() => void togglePinComment(c.id)}
                              className={`text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer py-0.5 transition-colors ${
                                c.isPinned ? 'text-[#25F4EE]' : 'text-[#A6A7B2] hover:text-[#25F4EE]'
                              }`}
                            >
                              <Pin className="w-3.5 h-3.5" />
                              <span>
                                {c.isPinned ? (lang === 'en' ? 'Unpin' : 'إلغاء التثبيت') : lang === 'en' ? 'Pin' : 'تثبيت'}
                              </span>
                            </button>
                          )}

                          {c.userId === user.id && !c.audioUrl && !c.stickerUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCommentId(c.id);
                                setEditingCommentText(c.content);
                              }}
                              className="text-[12.5px] font-medium text-[#A6A7B2] hover:text-[#FBBF24] flex items-center gap-1.5 cursor-pointer transition-colors py-0.5"
                            >
                              <StylusEditIcon className="w-3.5 h-3.5" />
                              <span>{t(lang, 'edit')}</span>
                            </button>
                          )}
                          {c.userId === user.id && <QuickRemovePill onRemove={() => deleteComment(c.id)} />}
                          {c.aiReaction && aiReactionToEmoji(c.aiReaction) && (
                            <span
                              title={lang === 'en' ? 'AI reacted' : 'تفاعل الذكاء الاصطناعي'}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-[10.5px] font-medium text-[#E4E4E7]"
                            >
                              <span>{aiReactionToEmoji(c.aiReaction)}</span>
                              <span className="text-[9.5px] text-[#38BDF8] font-semibold">AI</span>
                            </span>
                          )}
                          {!c.isAi && c.userId !== user.id && (
                            <button
                              type="button"
                              onClick={() =>
                                setReportRequest({
                                  targetType: 'video_comment',
                                  targetId: c.id,
                                  label: lang === 'en' ? 'this comment' : 'هذا التعليق',
                                })
                              }
                              className="text-[12.5px] font-medium text-[#A6A7B2] hover:text-[#FB7185] flex items-center gap-1.5 cursor-pointer py-0.5"
                            >
                              <Flag className="w-3.5 h-3.5" />
                              <span>{t(lang, 'report')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleCommentLike(c.id)}
                        className="flex flex-col items-center gap-0.5 text-[#7A7A85] hover:text-white cursor-pointer"
                      >
                        <Heart className={`w-4 h-4 ${c.likedByMe ? 'text-[#FF2D55] fill-current' : ''}`} />
                        <span className="text-[10px] font-mono-num">{c.likesCount}</span>
                      </button>
                    </div>

                    {(sub.length > 0 || (aiTyping && aiTypingParentId === c.id)) &&
                      (() => {
                        const hasAiSub = sub.some(r => r.isAi);
                        const defaultPreview = hasAiSub ? sub.length : sub.length > 1 ? 1 : 0;
                        const shownCount = expandedReplyCounts[c.id] ?? defaultPreview;
                        const visibleSub = sub.slice(0, shownCount);
                        const remainingSub = sub.length - shownCount;
                        return (
                          <div className="ms-4 ps-3.5 border-s border-white/[0.1] space-y-2.5">
                            {visibleSub.map(rep => (
                              <div key={rep.id} className="flex items-start gap-2">
                                {rep.isAi ? (
                                  <UserAvatar initials={rep.avatarInitials} avatarUrl={rep.avatarUrl} size={24} />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      handleClose();
                                      onOpenProfile?.(rep.userId);
                                    }}
                                    className="shrink-0 cursor-pointer hover:opacity-85 transition-opacity"
                                  >
                                    <UserAvatar initials={rep.avatarInitials} avatarUrl={rep.avatarUrl} size={24} />
                                  </button>
                                )}
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 text-[11.5px] flex-wrap">
                                    {rep.isAi ? (
                                      <span className="font-semibold text-[#F2F2F5]">{rep.displayName}</span>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          handleClose();
                                          onOpenProfile?.(rep.userId);
                                        }}
                                        className="font-semibold text-[#F2F2F5] hover:underline cursor-pointer"
                                      >
                                        {rep.displayName}
                                      </button>
                                    )}
                                    {rep.isAi && <AiSummonBadge label="AI" compact />}
                                    {!rep.isAi && rep.aiSummoned && <AiSummonBadge label="AI" compact />}
                                    <span className="text-[#7A7A85]">{formatRelativeTime(rep.createdAt, lang)}</span>
                                    {rep.isEdited && <span className="text-[10px] text-[#FBBF24]/80">(معدّل)</span>}
                                  </div>
                                  <SensitiveCommentShield
                                    revealed={!rep.isSensitive || Boolean(revealedComments[rep.id])}
                                    onReveal={() => setRevealedComments(prev => ({ ...prev, [rep.id]: true }))}
                                  >
                                    {rep.audioUrl ? (
                                      <div className="mt-1 max-w-[280px]">
                                        <SmartVoicePill
                                          url={rep.audioUrl}
                                          durationSec={rep.audioDurationSec}
                                          transcript={rep.transcript}
                                          recordId={rep.id}
                                          table="video_comments"
                                          accent={rep.aiSummoned ? 'ai' : 'default'}
                                          compact
                                        />
                                      </div>
                                    ) : editingCommentId === rep.id ? (
                                      <div className="mt-1 space-y-1.5">
                                        <textarea
                                          rows={2}
                                          value={editingCommentText}
                                          onChange={e => setEditingCommentText(e.target.value)}
                                          className="w-full rounded-xl bg-[#0A0A0C] border border-white/[0.15] p-2 text-xs text-white outline-none resize-none"
                                        />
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
                                            disabled={
                                              savingCommentEdit ||
                                              !editingCommentText.trim() ||
                                              new Set(
                                                (editingCommentText.match(/#[\p{L}\p{N}_]+/gu) || []).map(tag =>
                                                  tag.toLowerCase()
                                                )
                                              ).size > 5
                                            }
                                            onClick={() => saveEditedComment(rep.id)}
                                            className="px-3 py-1 rounded-full bg-white text-black text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                                          >
                                            <Check className="w-3 h-3" />
                                            <span>حفظ</span>
                                          </button>
                                        </div>
                                      </div>
                                    ) : rep.isAi ? (
                                      <div className="text-[13px] text-[#D4D4D8] mt-0.5 leading-relaxed">
                                        <ReactMarkdown
                                          remarkPlugins={[remarkGfm]}
                                          components={MARKDOWN_LINK_COMPONENTS}
                                        >
                                          {rep.content}
                                        </ReactMarkdown>
                                      </div>
                                    ) : (
                                      <>
                                        {rep.content.trim() && (
                                          <div className="text-[13px] text-[#D4D4D8] mt-0.5">
                                            <RichMessageText
                                              text={rep.content}
                                              maxChars={180}
                                              lang={lang}
                                              onMentionClick={handle => {
                                                handleClose();
                                                onOpenProfileByUsername?.(handle);
                                              }}
                                              onHashtagClick={tag => {
                                                handleClose();
                                                onOpenHashtag?.(tag);
                                              }}
                                            />
                                          </div>
                                        )}
                                        <CommentMediaAttachmentView
                                          imageUrl={rep.imageUrl}
                                          stickerUrl={rep.stickerUrl}
                                          stickerAudioUrl={rep.stickerAudioUrl}
                                          onOpenImage={img => setPreviewImageUrl(img)}
                                        />
                                      </>
                                    )}
                                    <CommentCreatorMetaBadges
                                      isPinned={rep.isPinned}
                                      isAuthorLiked={rep.isAuthorLiked}
                                      lang={lang}
                                    />
                                  </SensitiveCommentShield>

                                  {commentTranslations[rep.id] && (
                                    <div className="mt-1 ps-2 border-s-2 border-[#34D399]/60 py-0.5 text-[11.5px] text-[#D4D4D8] leading-relaxed flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <span className="text-[9.5px] font-semibold text-[#34D399] block mb-0.5">
                                          {PULSE_TRANSLATE_LANGS.find(l => l.code === commentTranslations[rep.id].lang)
                                            ?.label || commentTranslations[rep.id].lang}
                                        </span>
                                        <span>{commentTranslations[rep.id].text}</span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setCommentTranslations(prev => {
                                            const copy = { ...prev };
                                            delete copy[rep.id];
                                            return copy;
                                          })
                                        }
                                        className="text-[#7A7A85] hover:text-white cursor-pointer shrink-0"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </div>
                                  )}

                                  <div className="mt-1.5 flex items-center gap-4 flex-wrap">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReplyTo({
                                          id: rep.id,
                                          name: rep.displayName,
                                          snippet: rep.audioUrl
                                            ? rep.transcript || 'رسالة صوتية'
                                            : rep.stickerUrl
                                              ? '✨ ملصق'
                                              : rep.content
                                                ? rep.content.slice(0, 56)
                                                : '🖼️ صورة',
                                          isAi: Boolean(rep.isAi),
                                        });
                                        if (rep.isAi) setAiMode(true);
                                      }}
                                      className="text-[12px] font-medium text-[#A6A7B2] hover:text-white flex items-center gap-1.5 cursor-pointer py-0.5"
                                    >
                                      <CornerDownLeft className="w-3.5 h-3.5" />
                                      <span>
                                        {rep.isAi ? (lang === 'en' ? 'Reply to AI' : 'الرد على AI') : t(lang, 'reply')}
                                      </span>
                                    </button>

                                    {!rep.audioUrl && rep.content.trim() && (
                                      <button
                                        type="button"
                                        disabled={translatingCommentId === rep.id}
                                        onClick={() => setTranslateTargetComment({ id: rep.id, content: rep.content })}
                                        className="text-[12px] font-medium text-[#A6A7B2] hover:text-[#25F4EE] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 py-0.5"
                                      >
                                        <Languages className="w-3.5 h-3.5" />
                                        <span>{translatingCommentId === rep.id ? '...' : t(lang, 'translate')}</span>
                                      </button>
                                    )}

                                    {rep.userId === user.id && !rep.audioUrl && !rep.stickerUrl && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingCommentId(rep.id);
                                          setEditingCommentText(rep.content);
                                        }}
                                        className="text-[12px] font-medium text-[#A6A7B2] hover:text-[#FBBF24] flex items-center gap-1.5 cursor-pointer transition-colors py-0.5"
                                      >
                                        <StylusEditIcon className="w-3.5 h-3.5" />
                                        <span>{t(lang, 'edit')}</span>
                                      </button>
                                    )}
                                    {rep.userId === user.id && (
                                      <QuickRemovePill onRemove={() => deleteComment(rep.id)} />
                                    )}
                                    {rep.aiReaction && aiReactionToEmoji(rep.aiReaction) && (
                                      <span
                                        title={lang === 'en' ? 'AI reacted' : 'تفاعل الذكاء الاصطناعي'}
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-[10.5px] font-medium text-[#E4E4E7]"
                                      >
                                        <span>{aiReactionToEmoji(rep.aiReaction)}</span>
                                        <span className="text-[9.5px] text-[#38BDF8] font-semibold">AI</span>
                                      </span>
                                    )}
                                    {!rep.isAi && rep.userId !== user.id && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setReportRequest({
                                            targetType: 'video_comment',
                                            targetId: rep.id,
                                            label: lang === 'en' ? 'this reply' : 'هذا الرد',
                                          })
                                        }
                                        className="text-[12px] font-medium text-[#A6A7B2] hover:text-[#FB7185] flex items-center gap-1.5 cursor-pointer py-0.5"
                                      >
                                        <Flag className="w-3.5 h-3.5" />
                                        <span>{t(lang, 'report')}</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            ))}

                            {aiTyping && aiTypingParentId === c.id && (
                              <div className="flex items-center gap-2 py-1">
                                <UserAvatar initials="AI" avatarUrl={null} size={22} />
                                <div className="px-3 py-1 rounded-2xl bg-[#181820] border border-white/[0.13] text-[11.5px] text-[#D4D4D8] flex items-center gap-2">
                                  <Sparkles className="w-3 h-3 text-white animate-pulse" />
                                  <span>LM AI يكتب الآن</span>
                                  <span className="inline-flex items-center gap-1">
                                    <span className="w-1 h-1 rounded-full bg-white/75 animate-bounce [animation-delay:0ms]" />
                                    <span className="w-1 h-1 rounded-full bg-white/75 animate-bounce [animation-delay:140ms]" />
                                    <span className="w-1 h-1 rounded-full bg-white/75 animate-bounce [animation-delay:280ms]" />
                                  </span>
                                </div>
                              </div>
                            )}

                            <div className="flex items-center gap-3 pt-0.5">
                              {remainingSub > 0 && (
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    setExpandedReplyCounts(prev => ({
                                      ...prev,
                                      [c.id]: Math.min(sub.length, (prev[c.id] ?? defaultPreview) + 12),
                                    }));
                                  }}
                                  className="text-[11.5px] font-semibold text-[#9CA3AF] hover:text-white cursor-pointer"
                                >
                                  {shownCount === 0
                                    ? `عرض الردود (${remainingSub})`
                                    : `عرض المزيد من الردود (${remainingSub})`}
                                </button>
                              )}
                              {shownCount > defaultPreview && (
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    setExpandedReplyCounts(prev => {
                                      const next = { ...prev };
                                      delete next[c.id];
                                      return next;
                                    });
                                  }}
                                  className="text-[11.5px] font-medium text-[#7A7A85] hover:text-white cursor-pointer"
                                >
                                  إخفاء الردود
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                  </div>
                );
              })
            )}

            {aiTyping && !aiTypingParentId && (
              <div className="flex items-center gap-2.5 ps-2 py-1">
                <UserAvatar initials="AI" avatarUrl={null} size={24} />
                <div className="px-3 py-1.5 rounded-2xl bg-[#181820] border border-white/[0.13] text-xs text-[#D4D4D8] flex items-center gap-2">
                  <Sparkles className="w-3 h-3 text-white animate-pulse" />
                  <span>LM AI يكتب الآن</span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-1 h-1 rounded-full bg-white/75 animate-bounce [animation-delay:0ms]" />
                    <span className="w-1 h-1 rounded-full bg-white/75 animate-bounce [animation-delay:140ms]" />
                    <span className="w-1 h-1 rounded-full bg-white/75 animate-bounce [animation-delay:280ms]" />
                  </span>
                </div>
              </div>
            )}
          </div>

          <div
            style={{
              bottom: 'max(12px, env(safe-area-inset-bottom) + 8px)',
              transform: 'translate3d(0, calc(-1 * var(--lm-kb-offset, 0px)), 0)',
            }}
            className="pointer-events-none absolute inset-x-3 z-20 flex flex-col gap-2 transition-transform duration-200 ease-out"
          >
            {replyTo && (
              <div className="pointer-events-auto w-fit max-w-[280px] self-start rounded-2xl bg-[#16161D]/96 backdrop-blur-xl border border-white/[0.12] px-3 py-1.5 flex items-center gap-2.5 shadow-xl">
                <span className="w-[2.5px] self-stretch rounded-full shrink-0 bg-white/50" />
                <div className="min-w-0">
                  <div className="text-[10.5px] font-semibold text-white truncate">الرد على {replyTo.name}</div>
                  {replyTo.snippet && (
                    <div className="text-[11px] text-[#9E9EA8] truncate max-w-[185px]">{replyTo.snippet}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  className="w-5 h-5 rounded-full bg-white/[0.07] hover:bg-white/[0.15] text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {aiMode && (
              <div className="pointer-events-auto w-fit self-start rounded-full bg-[#7C5CFF]/22 border border-[#7C5CFF]/45 px-3 py-1 flex items-center gap-2 text-[11px] font-semibold text-white">
                <NavAiIcon active className="w-3.5 h-3.5 text-[#C4B5FD]" />
                <span>{lang === 'en' ? 'LM AI active for this video' : 'LM AI مفعّل للرد على سؤالك عن الفيديو'}</span>
                <button
                  type="button"
                  onClick={() => setAiMode(false)}
                  className="w-4 h-4 rounded-full bg-white/10 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
            )}

            <div className="pointer-events-auto space-y-2">
              <CommentImagePreviewChip
                imageUrl={commentImageUrl}
                uploading={uploadingCommentImg}
                onRemove={() => setCommentImageUrl(null)}
              />

              <input
                ref={imgInputRef}
                type="file"
                accept="image/*"
                onChange={e => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleCommentImagePick(f);
                }}
                className="hidden"
              />

              {recordingVoice ? (
                <LiveVoiceRecorder onCancel={() => setRecordingVoice(false)} onSend={submitVoiceComment} />
              ) : (
                <ObsidianComposerPill
                  value={commentDraft}
                  onChange={setCommentDraft}
                  onSubmit={submitTextComment}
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
                  placeholder={aiMode ? 'اسأل LM AI عن هذا الفيديو...' : lang === 'ar' ? 'أضف تعليقًا...' : 'Add comment...'}
                  extraEnd={
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => imgInputRef.current?.click()}
                        title={lang === 'en' ? 'Attach image reply' : 'إرفاق صورة للتعليق'}
                        className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                          commentImageUrl ? 'text-[#25F4EE]' : 'text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        <ImageIcon className="w-[15px] h-[15px]" strokeWidth={1.9} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setStickerPickerOpen(true)}
                        title={lang === 'en' ? 'Stickers & Studio' : 'ملصقات وصوتيات'}
                        className="w-7 h-7 rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-[#25F4EE] cursor-pointer transition-colors shrink-0"
                      >
                        <Sticker className="w-[15px] h-[15px]" strokeWidth={1.9} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setAiMode(v => !v)}
                        title="تفعيل أو إيقاف الذكاء الاصطناعي"
                        className={`h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer transition-colors shrink-0 ${
                          aiMode
                            ? 'bg-[#7C5CFF]/30 text-white border border-[#7C5CFF]/60'
                            : 'bg-white/[0.06] text-[#A1A1AA] hover:text-white border border-white/[0.08]'
                        }`}
                      >
                        <NavAiIcon active={aiMode} className="w-3.5 h-3.5" />
                        <span>AI</span>
                      </button>
                    </div>
                  }
                  customAction={
                    commentDraft.trim() || commentImageUrl ? (
                      <ChromeArrowButton type="submit" disabled={submittingComment || uploadingCommentImg} size={36} />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRecordingVoice(true)}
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
      </div>

      <StickerPickerSheet
        open={stickerPickerOpen}
        userId={user.id}
        lang={lang}
        onClose={() => setStickerPickerOpen(false)}
        onSelectSticker={s => void sendStickerComment(s)}
      />

      {previewImageUrl && (
        <div
          onClick={() => setPreviewImageUrl(null)}
          className="fixed inset-0 z-[120] bg-black/92 backdrop-blur-md flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setPreviewImageUrl(null)}
            aria-label="إغلاق"
            className="absolute top-4 end-4 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewImageUrl}
            alt="صورة التعليق"
            onClick={e => e.stopPropagation()}
            className="max-w-full max-h-[86vh] rounded-2xl object-contain shadow-2xl"
          />
        </div>
      )}

      <TranslateSheetModal
        open={Boolean(translateTargetComment)}
        lang={lang}
        onClose={() => setTranslateTargetComment(null)}
        onSelectLanguage={code => {
          if (translateTargetComment) {
            translatePulseComment(translateTargetComment.id, translateTargetComment.content, code);
          }
        }}
      />

      <ReportContentModal
        request={reportRequest}
        reporterId={user.id}
        lang={lang}
        onClose={() => setReportRequest(null)}
        onReported={res => {
          if (res.targetType === 'video_comment') {
            setComments(prev =>
              prev.map(c =>
                c.id === res.targetId ? { ...c, reportsCount: res.reportsCount, isSensitive: res.isSensitive } : c
              )
            );
          }
        }}
      />
    </>
  );
});
