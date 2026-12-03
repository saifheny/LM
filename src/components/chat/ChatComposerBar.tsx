import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CornerUpLeft, Mic, Pencil, Sparkles, UserPlus, X } from 'lucide-react';
import type { ChatMessageItem, ConversationItem, Lang } from '../../types';
import { ChromeArrowButton, ObsidianComposerPill } from '../shared/HardwareUI';
import { LiveVoiceRecorder } from '../shared/VoiceStudio2026';
import { NavAiIcon, TelegramVideoNoteIcon } from '../shared/Icons2026Pro';
import { CloseOrbButton } from '../shared/ModalChrome2026';
import { SplitComposerOrb } from '../layout/AppShell';
import { apiPost, apiUploadFile } from '../../lib/api';

interface ChatComposerBarProps {
  activeConv: ConversationItem;
  currentUserId: string;
  currentDisplayName: string;
  lang: Lang;
  mobileNavExpanded: boolean;
  msgSearchOpen: boolean;
  editingMsg: ChatMessageItem | null;
  replyTarget: ChatMessageItem | null;
  sharedForAi: ChatMessageItem | null;
  invokeAiMode: boolean;
  membershipLoading: boolean;
  prefillDraft?: { key: number; text: string } | null;
  onComposerFocusChange: (focused: boolean) => void;
  onToggleInvokeAiMode: () => void;
  onClearContextBar: () => void;
  onSendText: (content: string) => Promise<void>;
  onSendVoice: (file: File, durationSec: number, liveTranscript?: string | null) => Promise<void>;
  onAttachFiles: (files: File[], caption: string, clearDraft: () => void) => Promise<void>;
  onJoinOrSubscribe: (convId: string, isChannel: boolean) => void;
  onReloadMessages: (convId: string) => Promise<void>;
  onReloadConversations: () => void;
}

/**
 * Isolated chat composer + circular video note recorder.
 * Owns draft keystrokes locally so typing never re-renders the message list or sidebar.
 */
export const ChatComposerBar = React.memo(function ChatComposerBar({
  activeConv,
  currentUserId,
  currentDisplayName,
  lang,
  mobileNavExpanded,
  msgSearchOpen,
  editingMsg,
  replyTarget,
  sharedForAi,
  invokeAiMode,
  membershipLoading,
  prefillDraft,
  onComposerFocusChange,
  onToggleInvokeAiMode,
  onClearContextBar,
  onSendText,
  onSendVoice,
  onAttachFiles,
  onJoinOrSubscribe,
  onReloadMessages,
  onReloadConversations,
}: ChatComposerBarProps) {
  const activeConvId = activeConv.id;
  const [draft, setDraftState] = useState<string>(() => {
    try {
      return localStorage.getItem(`lm_draft_chat_${activeConvId}`) || '';
    } catch {
      return '';
    }
  });
  const draftBeforeEditRef = useRef<string>('');
  const wasEditingRef = useRef<boolean>(false);

  const [mediaBtnMode, setMediaBtnMode] = useState<'voice' | 'video'>('voice');
  const [showQuickRecordHint, setShowQuickRecordHint] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [recordingVideoNote, setRecordingVideoNote] = useState(false);
  const [videoNoteError, setVideoNoteError] = useState<string | null>(null);
  const [videoNoteSec, setVideoNoteSec] = useState(0);
  const [uploadingVideoNote, setUploadingVideoNote] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const noteVideoRef = useRef<HTMLVideoElement | null>(null);
  const noteStreamRef = useRef<MediaStream | null>(null);
  const noteRecorderRef = useRef<MediaRecorder | null>(null);
  const noteChunksRef = useRef<Blob[]>([]);
  const noteTimerRef = useRef<number | null>(null);
  const noteSendFlagRef = useRef<boolean>(false);
  const holdTimerRef = useRef<number | null>(null);
  const didHoldRef = useRef(false);
  const lastTypingSentRef = useRef(0);
  const [smartOpen, setSmartOpen] = useState(false);
  const [smartLoading, setSmartLoading] = useState(false);
  const [smartReplies, setSmartReplies] = useState<string[]>([]);
  const [smartVibe, setSmartVibe] = useState<{ emoji: string; labelAr: string; labelEn: string } | null>(null);
  const [dragOverChat, setDragOverChat] = useState(false);

  const setDraft = useCallback(
    (v: string) => {
      setDraftState(v);
      try {
        localStorage.setItem(`lm_draft_chat_${activeConvId}`, v);
      } catch {
        // ignore
      }
    },
    [activeConvId]
  );

  // Sync draft when switching conversations
  useEffect(() => {
    try {
      setDraftState(localStorage.getItem(`lm_draft_chat_${activeConvId}`) || '');
    } catch {
      setDraftState('');
    }
    setShowQuickRecordHint(false);
    setSmartOpen(false);
    setSmartReplies([]);
  }, [activeConvId]);

  async function toggleSmartCoPilot() {
    if (smartOpen) {
      setSmartOpen(false);
      return;
    }
    setSmartOpen(true);
    setSmartLoading(true);
    try {
      const res = await apiPost<{
        ok: boolean;
        replies?: string[];
        vibe?: { emoji: string; labelAr: string; labelEn: string };
      }>(`/api/conversations/${activeConvId}/smart-replies`, { userId: currentUserId });
      if (res.ok) {
        setSmartReplies(res.replies || []);
        if (res.vibe) setSmartVibe(res.vibe);
      }
    } catch {
      // ignore
    } finally {
      setSmartLoading(false);
    }
  }

  // Sync draft when entering/leaving Telegram bottom-composer edit mode
  useEffect(() => {
    if (editingMsg) {
      if (!wasEditingRef.current) {
        draftBeforeEditRef.current = draft;
      }
      wasEditingRef.current = true;
      setDraft(editingMsg.content);
    } else if (wasEditingRef.current) {
      wasEditingRef.current = false;
      setDraft(draftBeforeEditRef.current || '');
      draftBeforeEditRef.current = '';
    }
  }, [editingMsg?.id]);

  useEffect(() => {
    if (prefillDraft && prefillDraft.text) {
      handleDraftChange(prefillDraft.text);
    }
  }, [prefillDraft?.key]);

  useEffect(() => {
    return () => {
      noteStreamRef.current?.getTracks().forEach(tr => tr.stop());
      if (noteTimerRef.current) window.clearInterval(noteTimerRef.current);
    };
  }, []);

  function handleDraftChange(v: string) {
    setDraft(v);
    if (v.trim()) {
      setShowQuickRecordHint(false);
      const now = Date.now();
      if (activeConvId && now - lastTypingSentRef.current > 2200) {
        lastTypingSentRef.current = now;
        apiPost(`/api/conversations/${activeConvId}/typing`, {
          userId: currentUserId,
          displayName: currentDisplayName,
        }).catch(() => {});
      }
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const raw = draft.trim();
    if (!raw) return;
    if (editingMsg) {
      draftBeforeEditRef.current = '';
    }
    setDraft('');
    onComposerFocusChange(false);
    await onSendText(raw);
  }

  async function startVideoNoteCapture() {
    setShowQuickRecordHint(false);
    setVideoNoteError(null);
    setVideoNoteSec(0);
    setUploadingVideoNote(false);
    setRecordingVideoNote(true);
    noteChunksRef.current = [];
    noteSendFlagRef.current = false;

    if (!navigator.mediaDevices?.getUserMedia) {
      setVideoNoteError('المتصفح لا يدعم تسجيل الفيديو من الكاميرا.');
      return;
    }

    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 480 } },
        audio: true,
      });
      noteStreamRef.current = s;
      setTimeout(() => {
        if (noteVideoRef.current) noteVideoRef.current.srcObject = s;
      }, 60);

      const mimeCandidates = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
      const mimeType =
        mimeCandidates.find(m => {
          try {
            return typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m);
          } catch {
            return false;
          }
        }) || '';
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      const rec = mimeType ? new MediaRecorder(s, { mimeType }) : new MediaRecorder(s);

      rec.ondataavailable = ev => {
        if (ev.data && ev.data.size > 0) noteChunksRef.current.push(ev.data);
      };

      rec.onstop = async () => {
        if (noteTimerRef.current) {
          window.clearInterval(noteTimerRef.current);
          noteTimerRef.current = null;
        }
        s.getTracks().forEach(tr => tr.stop());
        noteStreamRef.current = null;

        if (noteSendFlagRef.current && noteChunksRef.current.length > 0 && activeConvId) {
          setUploadingVideoNote(true);
          try {
            const actualType = mimeType || rec.mimeType || 'video/webm';
            const blob = new Blob(noteChunksRef.current, { type: actualType });
            const file = new File([blob], `videonote-${Date.now()}.${ext}`, { type: actualType });
            const up = await apiUploadFile(file, 'chat_media');
            await apiPost(`/api/conversations/${activeConvId}/messages`, {
              senderId: currentUserId,
              content: 'رسالة فيديو دائرية',
              msgType: 'video_note',
              mediaUrl: up.url,
            });
            await onReloadMessages(activeConvId);
            onReloadConversations();
          } finally {
            setUploadingVideoNote(false);
            setRecordingVideoNote(false);
          }
        } else {
          setRecordingVideoNote(false);
        }
      };

      noteRecorderRef.current = rec;
      rec.start(200);
      noteTimerRef.current = window.setInterval(() => setVideoNoteSec(sec => sec + 1), 1000);
    } catch {
      setVideoNoteError('يرجى السماح بالوصول للكاميرا والميكروفون لتسجيل فيديو دائري.');
    }
  }

  function finishVideoNoteCapture(send: boolean) {
    noteSendFlagRef.current = send;
    if (noteTimerRef.current) {
      window.clearInterval(noteTimerRef.current);
      noteTimerRef.current = null;
    }
    const rec = noteRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.requestData();
      } catch {
        // ignore
      }
      window.setTimeout(() => {
        if (rec.state !== 'inactive') rec.stop();
      }, 90);
    } else {
      noteStreamRef.current?.getTracks().forEach(tr => tr.stop());
      noteStreamRef.current = null;
      setRecordingVideoNote(false);
    }
  }

  function handleMediaBtnDown() {
    didHoldRef.current = false;
    holdTimerRef.current = window.setTimeout(() => {
      didHoldRef.current = true;
      if (mediaBtnMode === 'voice') {
        setShowQuickRecordHint(false);
        setRecordingVoice(true);
      } else {
        startVideoNoteCapture();
      }
    }, 320);
  }

  function handleMediaBtnUp() {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (!didHoldRef.current) {
      setMediaBtnMode(prev => (prev === 'voice' ? 'video' : 'voice'));
      setShowQuickRecordHint(true);
    }
  }

  async function handleFileInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    if (picked.length === 0) return;
    try {
      await onAttachFiles(picked, draft.trim(), () => setDraft(''));
    } catch (err) {
      setVideoNoteError(err instanceof Error ? err.message : 'تعذر رفع هذا الملف لأسباب أمنية أو تجاوز الحجم.');
      setTimeout(() => setVideoNoteError(null), 4000);
    }
  }

  function handleChatPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = Array.from(e.clipboardData?.items || []);
    const imgs: File[] = [];
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) imgs.push(f);
      }
    }
    if (imgs.length === 0 && e.clipboardData?.files?.length) {
      for (const f of Array.from(e.clipboardData.files)) {
        if (f.type.startsWith('image/')) imgs.push(f);
      }
    }
    if (imgs.length > 0) {
      e.preventDefault();
      void onAttachFiles(imgs, draft.trim(), () => setDraft('')).catch(err => {
        setVideoNoteError(err instanceof Error ? err.message : 'تعذر إرسال الصورة الملصوقة.');
        setTimeout(() => setVideoNoteError(null), 4000);
      });
    }
  }

  function handleChatDrop(e: React.DragEvent<HTMLDivElement>) {
    setDragOverChat(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length > 0) {
      e.preventDefault();
      void onAttachFiles(files, draft.trim(), () => setDraft('')).catch(err => {
        setVideoNoteError(err instanceof Error ? err.message : 'تعذر إرسال الملف المسحوب.');
        setTimeout(() => setVideoNoteError(null), 4000);
      });
    }
  }

  const hasText = draft.trim().length > 0;

  return (
    <>
      {recordingVideoNote && (
        <div className="absolute inset-0 z-30 bg-black/88 backdrop-blur-md flex flex-col items-center justify-center gap-5 p-4">
          <div className="relative w-60 h-60 rounded-full overflow-hidden border-2 border-white/30 bg-[#131317] flex items-center justify-center shadow-2xl">
            {videoNoteError ? (
              <div className="px-6 text-center text-xs text-[#F87171] leading-relaxed">{videoNoteError}</div>
            ) : (
              <video ref={noteVideoRef} autoPlay playsInline muted className="w-full h-full object-cover scale-x-[-1]" />
            )}
            {!videoNoteError && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/75 border border-white/15 flex items-center gap-1.5 text-xs font-mono-num text-white">
                <span className="w-2 h-2 rounded-full bg-[#EF4444] animate-pulse" />
                <span>{`${Math.floor(videoNoteSec / 60)}:${String(videoNoteSec % 60).padStart(2, '0')}`}</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={uploadingVideoNote}
              onClick={() => finishVideoNoteCapture(false)}
              className="px-5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs text-white cursor-pointer"
            >
              إلغاء
            </button>
            {!videoNoteError && (
              <button
                type="button"
                disabled={uploadingVideoNote}
                onClick={() => finishVideoNoteCapture(true)}
                className="px-6 py-2 rounded-full bg-white text-black text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {uploadingVideoNote ? 'جارٍ الإرسال...' : 'إرسال الفيديو'}
              </button>
            )}
          </div>
        </div>
      )}

      {!mobileNavExpanded && !msgSearchOpen && (
        <div
          style={{
            bottom: 'max(14px, env(safe-area-inset-bottom) + 10px)',
            transform: 'translate3d(0, calc(-1 * var(--lm-kb-offset, 0px)), 0)',
          }}
          onDragOver={e => {
            if (Array.from(e.dataTransfer?.types || []).includes('Files')) {
              e.preventDefault();
              if (!dragOverChat) setDragOverChat(true);
            }
          }}
          onDragLeave={e => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOverChat(false);
          }}
          onDrop={handleChatDrop}
          className="pointer-events-none absolute inset-x-3.5 md:inset-x-6 z-20 flex flex-col items-center transition-transform duration-200 ease-out"
        >
          <div className="pointer-events-auto w-full max-w-[780px] flex flex-col gap-2">
            {dragOverChat && (
              <div className="px-3.5 py-2 rounded-2xl bg-[#38BDF8]/15 border border-[#38BDF8]/40 text-xs font-medium text-[#BAE6FD] text-center backdrop-blur-xl">
                أفلت الصورة أو الملف هنا لإرساله في الدردشة
              </div>
            )}

            {invokeAiMode && !editingMsg && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-1">
                <span className="px-2.5 py-1 rounded-full bg-[#242632]/90 border border-white/[0.14] text-[10.5px] font-semibold text-white shrink-0 flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-[#38BDF8]" />
                  <span>{lang === 'en' ? 'LM AI Active in Chat' : 'LM AI مفعّل معك في الدردشة'}</span>
                </span>
                {[
                  lang === 'en' ? 'Summarize chat' : 'لخّص المحادثة',
                  lang === 'en' ? 'Draft reply' : 'اكتب لي رد مناسب',
                ].map((chip, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleDraftChange(chip)}
                    className="px-2.5 py-1 rounded-full bg-[#1C1E28]/85 hover:bg-white/[0.12] border border-white/[0.1] text-[11px] text-[#D4D4D8] hover:text-white shrink-0 cursor-pointer transition-colors"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}
            {(editingMsg || replyTarget || sharedForAi) && (
              <div className="w-full max-w-[380px] self-start rounded-2xl bg-[#1E1F28]/96 border border-white/[0.08] px-3.5 py-2 flex items-center gap-2.5">
                <span
                  className={`w-[3px] self-stretch rounded-full shrink-0 ${
                    editingMsg ? 'bg-[#FE2C55]' : sharedForAi ? 'bg-[#A78BFA]' : 'bg-[#38BDF8]'
                  }`}
                />
                {editingMsg ? (
                  <Pencil className="w-4 h-4 text-[#FE2C55] shrink-0" />
                ) : sharedForAi ? (
                  <Sparkles className="w-4 h-4 text-[#A78BFA] shrink-0" />
                ) : (
                  <CornerUpLeft className="w-4 h-4 text-[#38BDF8] shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <div
                    className={`text-[11.5px] font-bold truncate ${
                      editingMsg ? 'text-[#FE2C55]' : sharedForAi ? 'text-[#C4B5FD]' : 'text-[#38BDF8]'
                    }`}
                  >
                    {editingMsg
                      ? lang === 'en'
                        ? 'Edit Message'
                        : 'تعديل الرسالة'
                      : sharedForAi
                        ? `اسأل LM AI · ${sharedForAi.displayName}`
                        : `الرد على ${replyTarget?.displayName}`}
                  </div>
                  <div className="text-xs text-[#B8CAE0] truncate">
                    {(editingMsg
                      ? editingMsg.content
                      : sharedForAi
                        ? sharedForAi.transcript || sharedForAi.content
                        : replyTarget?.transcript || replyTarget?.content || ''
                    ).slice(0, 72)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClearContextBar}
                  aria-label="إلغاء"
                  className="w-7 h-7 rounded-full hover:bg-white/[0.1] text-[#8E8E93] hover:text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {showQuickRecordHint && !hasText && !recordingVoice && (
              <div className="flex justify-end px-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowQuickRecordHint(false);
                    if (mediaBtnMode === 'voice') setRecordingVoice(true);
                    else startVideoNoteCapture();
                  }}
                  className="px-3.5 py-1.5 rounded-full bg-[#16161C] border border-white/[0.15] text-xs text-white flex items-center gap-1.5 cursor-pointer hover:bg-white hover:text-black transition-colors"
                >
                  {mediaBtnMode === 'voice' ? <Mic className="w-3.5 h-3.5" /> : <TelegramVideoNoteIcon className="w-4 h-4" />}
                  <span>
                    {mediaBtnMode === 'voice'
                      ? invokeAiMode
                        ? 'تسجيل صوتي لـ AI'
                        : 'تسجيل صوتي'
                      : 'تسجيل فيديو دائري'}
                  </span>
                </button>
              </div>
            )}

            {smartOpen && !hasText && !editingMsg && !recordingVoice && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-1">
                {smartVibe && (
                  <span className="px-2.5 py-1 rounded-full bg-[#1C1D24]/90 border border-white/[0.1] text-[10.5px] font-semibold text-[#E4E4E7] shrink-0">
                    {smartVibe.emoji} {lang === 'en' ? smartVibe.labelEn : smartVibe.labelAr}
                  </span>
                )}
                {smartLoading ? (
                  <span className="px-3 py-1 rounded-full bg-[#181920]/90 text-[11px] text-[#9E9EA8]">
                    {lang === 'en' ? 'Thinking...' : 'جارٍ اقتراح ردود...'}
                  </span>
                ) : (
                  smartReplies.map((r, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        handleDraftChange(r);
                        setSmartOpen(false);
                      }}
                      className="px-3 py-1 rounded-full bg-[#191B24]/92 hover:bg-[#25F4EE]/18 border border-white/[0.12] hover:border-[#25F4EE]/45 text-[11.5px] font-medium text-[#E4E4E7] hover:text-white shrink-0 cursor-pointer transition-colors"
                    >
                      {r}
                    </button>
                  ))
                )}
              </div>
            )}

            {videoNoteError && !recordingVideoNote && (
              <div className="px-3.5 py-2 rounded-2xl bg-[#EF4444]/15 border border-[#FB7185]/35 text-xs text-[#FDA4AF] flex items-center justify-between gap-2">
                <span>{videoNoteError}</span>
                <CloseOrbButton size="xs" onClick={() => setVideoNoteError(null)} />
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,audio/mpeg,audio/wav,audio/ogg,audio/mp4,application/pdf"
              onChange={handleFileInputChange}
              className="hidden"
            />

            <div className="flex items-end gap-2">
              {activeConv.type !== 'dm' && activeConv.isJoined === false ? (
                <button
                  type="button"
                  disabled={membershipLoading}
                  onClick={() => onJoinOrSubscribe(activeConv.id, activeConv.type === 'community')}
                  className="w-full h-12 rounded-full bg-[#181920]/96 border border-[#34D399]/35 text-xs font-bold text-[#6EE7B7] hover:bg-[#10B981]/20 flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-xl disabled:opacity-50"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>
                    {activeConv.type === 'community'
                      ? 'أنت غير مشترك — اضغط للاشتراك في القناة'
                      : 'غادرت المجموعة — اضغط للانضمام مجددًا'}
                  </span>
                </button>
              ) : (
                <>
                  <SplitComposerOrb onAttach={() => fileInputRef.current?.click()} showNavOption />

                  <div className="flex-1 min-w-0">
                    {recordingVoice ? (
                      <LiveVoiceRecorder
                        onCancel={() => setRecordingVoice(false)}
                        onSend={async (f, dur, transcript) => {
                          setRecordingVoice(false);
                          await onSendVoice(f, dur, transcript);
                        }}
                      />
                    ) : (
                      <ObsidianComposerPill
                        value={draft}
                        onChange={handleDraftChange}
                        onSubmit={handleSubmit}
                        onPaste={handleChatPaste}
                        onFocus={() => onComposerFocusChange(true)}
                        onBlur={() => setTimeout(() => onComposerFocusChange(false), 140)}
                        placeholder={
                          editingMsg
                            ? lang === 'en'
                              ? 'Edit message...'
                              : 'عدّل نص الرسالة...'
                            : invokeAiMode
                              ? replyTarget
                                ? `اسأل AI عن رسالة ${replyTarget.displayName}...`
                                : 'اسأل الذكاء الاصطناعي...'
                              : lang === 'ar'
                                ? 'اكتب رسالة...'
                                : 'Message...'
                        }
                        extraEnd={
                          !editingMsg ? (
                            <div className="flex items-center gap-0.5 shrink-0">
                              {!hasText && (
                                <button
                                  type="button"
                                  onClick={() => void toggleSmartCoPilot()}
                                  title={lang === 'en' ? 'Smart quick replies' : 'اقتراح ردود ذكية'}
                                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                                    smartOpen ? 'text-[#C084FC] bg-[#C084FC]/15' : 'text-[#7A7A85] hover:text-[#C084FC]'
                                  }`}
                                >
                                  <Sparkles className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={onToggleInvokeAiMode}
                                title={invokeAiMode ? 'إيقاف استدعاء AI' : 'تفعيل استدعاء الذكاء الاصطناعي'}
                                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                                  invokeAiMode
                                    ? 'bg-white/[0.15] text-white border border-white/25'
                                    : 'text-[#7A7A85] hover:text-white'
                                }`}
                              >
                                <NavAiIcon active={invokeAiMode} className="w-[18px] h-[18px]" />
                              </button>
                            </div>
                          ) : undefined
                        }
                        customAction={
                          editingMsg ? (
                            <button
                              type="submit"
                              disabled={!hasText}
                              title={lang === 'en' ? 'Save edit' : 'حفظ التعديل'}
                              className="w-[38px] h-[38px] rounded-full bg-[#FE2C55] hover:bg-[#E5254B] disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                            >
                              <Check className="w-5 h-5" strokeWidth={2.5} />
                            </button>
                          ) : hasText ? (
                            <ChromeArrowButton type="submit" size={38} />
                          ) : invokeAiMode ? (
                            <button
                              type="button"
                              onClick={() => setRecordingVoice(true)}
                              title="تسجيل رسالة صوتية"
                              className="chrome-rim-btn w-[38px] h-[38px] shrink-0 cursor-pointer"
                            >
                              <span className="chrome-rim-btn-inner text-[#D4D4D8] hover:text-white transition-colors">
                                <Mic className="w-[17px] h-[17px]" strokeWidth={1.9} />
                              </span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onPointerDown={handleMediaBtnDown}
                              onPointerUp={handleMediaBtnUp}
                              onPointerLeave={() => {
                                if (holdTimerRef.current) {
                                  window.clearTimeout(holdTimerRef.current);
                                  holdTimerRef.current = null;
                                }
                              }}
                              className="chrome-rim-btn w-[38px] h-[38px] shrink-0 cursor-pointer"
                            >
                              <span className="chrome-rim-btn-inner text-[#D4D4D8] hover:text-white transition-colors">
                                {mediaBtnMode === 'voice' ? (
                                  <Mic className="w-[17px] h-[17px]" strokeWidth={1.9} />
                                ) : (
                                  <TelegramVideoNoteIcon className="w-[18px] h-[18px]" />
                                )}
                              </span>
                            </button>
                          )
                        }
                      />
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
});
