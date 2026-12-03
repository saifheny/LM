import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart2, Image as ImageIcon, Maximize2, Minimize2, Music, Pause, Play, Sticker, X } from 'lucide-react';
import type { Lang, UserProfile } from '../../types';
import { UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { PublishActionButton } from '../shared/ModalChrome2026';
import { StickerAttachment } from '../shared/StickerAttachment';
import { StickerPickerSheet } from '../shared/StickerPickerSheet';
import { useBackLayer } from '../../context/LayoutContext';
import { apiPost, apiUploadFile } from '../../lib/api';
import { countTags } from './socialHelpers';

interface SocialPostComposerProps {
  user: UserProfile;
  allUsers: UserProfile[];
  lang: Lang;
  trendingHashtags: string[];
  selectedMusic: { url: string; title: string } | null;
  previewingMusicUrl: string | null;
  expanded: boolean;
  injectedMedia?: { key: number; url: string } | null;
  onExpandedChange: (expanded: boolean) => void;
  onClearSelectedMusic: () => void;
  onTogglePreviewTrack: (url: string) => void;
  onOpenMusicPicker: () => void;
  onUploadError: (err: unknown) => void;
  onOpenProfile?: (userId: string) => void;
  onPostPublished: (createdId?: string) => Promise<void>;
}

/**
 * Isolated inline & full-page Social post composer.
 * Keeps draft keystrokes, @mention filtering, photo uploads, and poll builder state local
 * so typing never re-renders the main feed list.
 */
export const SocialPostComposer = React.memo(function SocialPostComposer({
  user,
  allUsers,
  lang,
  trendingHashtags,
  selectedMusic,
  previewingMusicUrl,
  expanded,
  injectedMedia,
  onExpandedChange,
  onClearSelectedMusic,
  onTogglePreviewTrack,
  onOpenMusicPicker,
  onUploadError,
  onOpenProfile,
  onPostPublished,
}: SocialPostComposerProps) {
  const [draft, setDraft] = useState('');
  const [composerActive, setComposerActive] = useState(false);
  const [uploadedMediaUrls, setUploadedMediaUrls] = useState<string[]>([]);
  const [selectedSticker, setSelectedSticker] = useState<{ imageUrl: string; audioUrl?: string | null; title?: string } | null>(null);
  const [stickerPickerOpen, setStickerPickerOpen] = useState(false);
  const [showPollBuilder, setShowPollBuilder] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOpts, setPollOpts] = useState(['', '']);
  const [publishing, setPublishing] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [dragOverComposer, setDragOverComposer] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useBackLayer(expanded, 'soc_composer', () => onExpandedChange(false));

  useEffect(() => {
    if (selectedMusic) setComposerActive(true);
  }, [selectedMusic?.url]);

  useEffect(() => {
    if (injectedMedia?.url) {
      setUploadedMediaUrls(prev => (prev.includes(injectedMedia.url) ? prev : [...prev, injectedMedia.url].slice(0, 4)));
      setComposerActive(true);
    }
  }, [injectedMedia?.key]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && expanded) onExpandedChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded, onExpandedChange]);

  const mentionSuggestions = useMemo(() => {
    const m = draft.match(/(?:^|\s)@([A-Za-z0-9_\u0600-\u06FF]*)$/);
    if (!m) return [];
    const q = m[1].toLowerCase();
    return allUsers
      .filter(u => !q || u.username.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q))
      .slice(0, 5);
  }, [draft, allUsers]);

  function insertMentionHandle(username: string) {
    setDraft(prev => prev.replace(/(^|\s)@[A-Za-z0-9_\u0600-\u06FF]*$/, `$1@${username} `));
  }

  async function uploadImageFiles(files: File[]) {
    const imageFiles = files.filter(f => f.type.startsWith('image/'));
    if (imageFiles.length === 0) return;
    const remainingSlots = Math.max(0, 4 - uploadedMediaUrls.length);
    if (remainingSlots <= 0) return;
    setUploadingMedia(true);
    const urls: string[] = [];
    try {
      for (const f of imageFiles.slice(0, remainingSlots)) {
        try {
          const up = await apiUploadFile(f, 'post_image');
          urls.push(up.url);
        } catch (err) {
          onUploadError(err);
        }
      }
      if (urls.length > 0) {
        setUploadedMediaUrls(prev => [...prev, ...urls].slice(0, 4));
        setComposerActive(true);
      }
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    await uploadImageFiles(files);
  }

  function handleComposerPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = Array.from(e.clipboardData?.items || []);
    const pastedImages: File[] = [];
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) pastedImages.push(f);
      }
    }
    if (pastedImages.length === 0 && e.clipboardData?.files?.length) {
      for (const f of Array.from(e.clipboardData.files)) {
        if (f.type.startsWith('image/')) pastedImages.push(f);
      }
    }
    if (pastedImages.length > 0) {
      e.preventDefault();
      void uploadImageFiles(pastedImages);
    }
  }

  function handleComposerDragOver(e: React.DragEvent) {
    if (Array.from(e.dataTransfer?.types || []).includes('Files')) {
      e.preventDefault();
      if (!dragOverComposer) setDragOverComposer(true);
    }
  }

  function handleComposerDragLeave(e: React.DragEvent) {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setDragOverComposer(false);
    }
  }

  function handleComposerDrop(e: React.DragEvent) {
    setDragOverComposer(false);
    const files = Array.from(e.dataTransfer?.files || []).filter(f => f.type.startsWith('image/'));
    if (files.length > 0) {
      e.preventDefault();
      void uploadImageFiles(files);
    }
  }

  function removeUploadedImg(idx: number) {
    setUploadedMediaUrls(prev => prev.filter((_, i) => i !== idx));
  }

  async function submitPost(e: React.FormEvent) {
    e.preventDefault();
    const rawContent = draft.trim() || pollQuestion.trim() || '';
    if (!draft.trim() && uploadedMediaUrls.length === 0 && !selectedMusic && !selectedSticker) return;
    if (countTags(rawContent) > 5) {
      onUploadError('الحد الأقصى المسموح به هو 5 هاشتاجات فقط.');
      return;
    }
    setPublishing(true);
    try {
      const validPoll =
        showPollBuilder && pollQuestion.trim() && pollOpts.filter(o => o.trim()).length >= 2
          ? { question: pollQuestion.trim(), options: pollOpts.filter(o => o.trim()) }
          : null;

      const created = await apiPost<{ ok: boolean; id?: string }>('/api/posts', {
        userId: user.id,
        content: draft.trim() || pollQuestion.trim() || '',
        mediaUrls: uploadedMediaUrls,
        poll: validPoll,
        musicUrl: selectedMusic?.url || null,
        musicTitle: selectedMusic?.title || null,
        stickerUrl: selectedSticker?.imageUrl || null,
        stickerAudioUrl: selectedSticker?.audioUrl || null,
      });
      setDraft('');
      setUploadedMediaUrls([]);
      setSelectedSticker(null);
      onClearSelectedMusic();
      setShowPollBuilder(false);
      setPollQuestion('');
      setPollOpts(['', '']);
      onExpandedChange(false);
      setComposerActive(false);
      await onPostPublished(created?.id);
    } finally {
      setPublishing(false);
    }
  }

  const showExpandIcon = composerActive || draft.length > 0 || uploadedMediaUrls.length > 0 || Boolean(selectedSticker);

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        multiple
        onChange={handleFileSelect}
        className="hidden"
      />

      {/* Inline Post Composer (Supports Drag & Drop + Clipboard Paste Images) */}
      <form
        onSubmit={submitPost}
        onDragOver={handleComposerDragOver}
        onDragLeave={handleComposerDragLeave}
        onDrop={handleComposerDrop}
        className={`px-4 py-3 border-b border-white/[0.06] flex gap-3 relative transition-colors duration-200 ${
          dragOverComposer
            ? 'bg-[#38BDF8]/[0.06] ring-1 ring-inset ring-[#38BDF8]/45'
            : 'hover:bg-white/[0.015]'
        }`}
      >
        <button
          type="button"
          onClick={() => onOpenProfile?.(user.id)}
          className="shrink-0 h-fit cursor-pointer hover:opacity-85 transition-opacity"
        >
          <UserAvatar initials={user.avatarInitials} avatarUrl={user.avatarUrl} size={38} />
        </button>
        <div className="flex-1 min-w-0">
          {dragOverComposer && (
            <div className="mb-2 px-3 py-1.5 rounded-xl bg-[#38BDF8]/12 border border-[#38BDF8]/35 text-xs font-medium text-[#7DD3FC] text-center">
              أفلت الصورة هنا لإضافتها إلى المنشور
            </div>
          )}
          <div className="flex items-start gap-2">
            <textarea
              rows={2}
              value={draft}
              onFocus={() => setComposerActive(true)}
              onPaste={handleComposerPaste}
              onChange={e => {
                setDraft(e.target.value);
                setComposerActive(true);
              }}
              placeholder={lang === 'ar' ? 'شارك لحظة أو فكرة...' : 'Share something...'}
              className="flex-1 bg-transparent resize-none text-[15px] text-[#F2F2F5] placeholder:text-[#63636C] outline-none leading-relaxed"
            />

            <div className="flex items-center gap-1 shrink-0">
              {composerActive && !expanded && (
                <button
                  type="button"
                  onClick={() => setComposerActive(false)}
                  title="إخفاء"
                  className="md:hidden w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              {showExpandIcon && (
                <button
                  type="button"
                  onClick={() => onExpandedChange(true)}
                  title="توسيع لصفحة كاملة"
                  className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-[#C4C4CC] hover:text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {mentionSuggestions.length > 0 && (
            <div className="mt-2 rounded-2xl bg-[#14141B]/98 backdrop-blur-2xl border border-white/[0.13] p-1.5 shadow-2xl space-y-0.5">
              {mentionSuggestions.map(u => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => insertMentionHandle(u.username)}
                  className="w-full px-2.5 py-1.5 rounded-xl hover:bg-white/[0.07] flex items-center gap-2.5 text-start cursor-pointer transition-colors"
                >
                  <UserAvatar initials={u.avatarInitials} avatarUrl={u.avatarUrl} size={26} />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-white truncate flex items-center gap-1">
                      <span>{u.displayName}</span>
                      {u.verified && <VerifiedIcon />}
                    </div>
                    <div className="text-[10.5px] text-[#FBBF24] font-mono-num">@{u.username}</div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {selectedMusic && (
            <div className="mt-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#10B981]/12 border border-[#34D399]/35 text-xs text-[#6EE7B7]">
              <Music className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[200px] font-medium">{selectedMusic.title}</span>
              <button
                type="button"
                onClick={() => onTogglePreviewTrack(selectedMusic.url)}
                className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
              >
                {previewingMusicUrl === selectedMusic.url ? (
                  <Pause className="w-2.5 h-2.5" />
                ) : (
                  <Play className="w-2.5 h-2.5 fill-current" />
                )}
              </button>
              <button type="button" onClick={onClearSelectedMusic} className="text-white/60 hover:text-white cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {uploadedMediaUrls.length > 0 && (
            <div className={`mt-2.5 grid gap-1.5 ${uploadedMediaUrls.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
              {uploadedMediaUrls.map((url, idx) => (
                <div
                  key={idx}
                  className={`relative rounded-2xl overflow-hidden border border-white/[0.09] bg-[#131318] ${
                    uploadedMediaUrls.length === 1 ? 'w-fit max-w-full mx-auto' : ''
                  }`}
                >
                  <img
                    src={url}
                    alt=""
                    className={
                      uploadedMediaUrls.length === 1
                        ? 'w-auto max-w-full h-auto max-h-[520px] object-contain block'
                        : 'w-full h-[150px] object-cover block'
                    }
                  />
                  <button
                    type="button"
                    onClick={() => removeUploadedImg(idx)}
                    className="absolute top-2 end-2 w-6 h-6 rounded-full bg-black/80 border border-white/15 text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {selectedSticker && (
            <div className="mt-2.5 relative inline-flex items-center">
              <StickerAttachment imageUrl={selectedSticker.imageUrl} audioUrl={selectedSticker.audioUrl} size="comment" />
              <button
                type="button"
                onClick={() => setSelectedSticker(null)}
                className="absolute -top-1 -end-1 w-6 h-6 rounded-full bg-black/85 border border-white/20 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {showPollBuilder && (
            <div className="mt-2.5 pt-2.5 border-t border-white/[0.07] space-y-2">
              <input
                value={pollQuestion}
                onChange={e => setPollQuestion(e.target.value)}
                placeholder="سؤال الاستطلاع..."
                className="w-full h-9 rounded-xl bg-[#131318] border border-white/[0.09] px-3 text-xs text-white placeholder:text-[#585860] outline-none"
              />
              {pollOpts.map((opt, idx) => (
                <input
                  key={idx}
                  value={opt}
                  onChange={e => {
                    const next = [...pollOpts];
                    next[idx] = e.target.value;
                    setPollOpts(next);
                  }}
                  placeholder={`الخيار ${idx + 1}`}
                  className="w-full h-8 rounded-xl bg-[#131318] border border-white/[0.08] px-3 text-xs text-white placeholder:text-[#585860] outline-none"
                />
              ))}
              {pollOpts.length < 4 && (
                <button
                  type="button"
                  onClick={() => setPollOpts([...pollOpts, ''])}
                  className="text-[11px] text-[#8E8E93] hover:text-white cursor-pointer"
                >
                  + خيار إضافي
                </button>
              )}
            </div>
          )}

          <div className="mt-2 space-y-2 pt-2 border-t border-white/[0.06]">
            {composerActive && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5" style={{ scrollbarWidth: 'none' }}>
                {trendingHashtags.slice(0, 5).map(tag => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() =>
                      setDraft(prev => (prev.toLowerCase().includes(tag.toLowerCase()) ? prev : `${prev.trim()} ${tag}`.trim()))
                    }
                    className="px-2.5 py-0.5 rounded-full bg-white/[0.04] hover:bg-white/[0.09] text-[11px] font-medium text-[#8E929E] hover:text-[#25F4EE] shrink-0 cursor-pointer transition-colors"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  title="إضافة صور"
                  className="w-9 h-9 rounded-full hover:bg-white/[0.08] text-[#A6A7B2] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                >
                  <ImageIcon className="w-5 h-5" strokeWidth={1.85} />
                </button>
                <button
                  type="button"
                  onClick={onOpenMusicPicker}
                  title="إضافة موسيقى"
                  className={`w-9 h-9 rounded-full hover:bg-white/[0.08] flex items-center justify-center cursor-pointer transition-colors ${
                    selectedMusic ? 'text-[#25F4EE]' : 'text-[#A6A7B2] hover:text-white'
                  }`}
                >
                  <Music className="w-5 h-5" strokeWidth={1.85} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowPollBuilder(v => !v)}
                  title="استطلاع"
                  className={`w-9 h-9 rounded-full hover:bg-white/[0.08] flex items-center justify-center cursor-pointer transition-colors ${
                    showPollBuilder ? 'text-[#FE2C55]' : 'text-[#A6A7B2] hover:text-white'
                  }`}
                >
                  <BarChart2 className="w-5 h-5" strokeWidth={1.85} />
                </button>
                <button
                  type="button"
                  onClick={() => setStickerPickerOpen(true)}
                  title={lang === 'en' ? 'Add sticker or sound sticker' : 'إضافة ملصق أو ملصق صوتي'}
                  className={`w-9 h-9 rounded-full hover:bg-white/[0.08] flex items-center justify-center cursor-pointer transition-colors ${
                    selectedSticker ? 'text-[#25F4EE]' : 'text-[#A6A7B2] hover:text-white'
                  }`}
                >
                  <Sticker className="w-5 h-5" strokeWidth={1.85} />
                </button>
              </div>

              <div className="flex items-center gap-2.5">
                {uploadingMedia && (
                  <span className="text-[11px] font-medium text-[#7DD3FC]">جارٍ تجهيز الصورة...</span>
                )}
                {Array.from(new Set(draft.match(/#[\p{L}\p{N}_]+/gu) || [])).length > 5 && (
                  <span className="text-[10.5px] font-medium text-[#FE2C55]">الحد الأقصى 5 هاشتاجات</span>
                )}
                <PublishActionButton
                  type="submit"
                  variant="luminous"
                  loading={publishing}
                  disabled={(!draft.trim() && uploadedMediaUrls.length === 0 && !selectedMusic && !selectedSticker) || countTags(draft) > 5}
                  label={lang === 'ar' ? 'نشر' : 'Post'}
                  loadingLabel="جارٍ النشر..."
                />
              </div>
            </div>
          </div>
        </div>
      </form>

      {/* Full-Page Expanded Composer */}
      {expanded && (
        <form
          onSubmit={submitPost}
          onDragOver={handleComposerDragOver}
          onDragLeave={handleComposerDragLeave}
          onDrop={handleComposerDrop}
          className="fixed inset-0 z-50 bg-[#121212] flex flex-col justify-between"
        >
          <div
            style={{ paddingTop: 'max(14px, calc(env(safe-area-inset-top) + 8px))' }}
            className="px-4 sm:px-5 pb-3 flex items-center justify-between max-w-[780px] w-full mx-auto"
          >
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onExpandedChange(false)}
                title="تصغير"
                className="w-9 h-9 rounded-full text-[#D4D4D8] hover:text-white hover:bg-white/[0.08] flex items-center justify-center cursor-pointer transition-colors"
              >
                <Minimize2 className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2.5">
                <UserAvatar initials={user.avatarInitials} avatarUrl={user.avatarUrl} size={34} />
                <span className="text-sm font-semibold text-white">{user.displayName}</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={publishing || (!draft.trim() && uploadedMediaUrls.length === 0 && !selectedMusic && !selectedSticker)}
              className="lm-blend-btn lm-blend-rose h-9 px-5 text-xs font-bold cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            >
              {publishing ? 'جارٍ النشر...' : 'نشر'}
            </button>
          </div>

          <div
            style={{ paddingBottom: 'calc(7rem + var(--lm-kb-offset, 0px))' }}
            className="flex-1 overflow-y-auto px-4 sm:px-5 pt-5 max-w-[780px] w-full mx-auto"
          >
            <textarea
              autoFocus
              value={draft}
              onPaste={handleComposerPaste}
              onChange={e => setDraft(e.target.value)}
              placeholder={lang === 'ar' ? 'اكتب فكرتك بحرية...' : 'Write freely...'}
              className="w-full min-h-[220px] bg-transparent resize-none text-[18px] leading-[1.8] text-[#F1F1F2] placeholder:text-[#6E707D] outline-none"
            />

            <div className="mt-2 mb-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1" style={{ scrollbarWidth: 'none' }}>
              {trendingHashtags.slice(0, 5).map(tag => (
                <button
                  key={tag}
                  type="button"
                  onClick={() =>
                    setDraft(prev => (prev.toLowerCase().includes(tag.toLowerCase()) ? prev : `${prev.trim()} ${tag}`.trim()))
                  }
                  className="px-2.5 py-0.5 rounded-full bg-white/[0.04] hover:bg-white/[0.09] text-[11.5px] font-medium text-[#8E929E] hover:text-[#25F4EE] shrink-0 cursor-pointer transition-colors"
                >
                  {tag}
                </button>
              ))}
            </div>

            {uploadedMediaUrls.length > 0 && (
              <div className="mt-4 flex items-center gap-2.5 overflow-x-auto no-scrollbar">
                {uploadedMediaUrls.map((url, idx) => (
                  <div key={idx} className="relative w-24 h-24 rounded-2xl overflow-hidden shrink-0">
                    <img src={url} alt="" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removeUploadedImg(idx)}
                      className="absolute top-1 end-1 w-6 h-6 rounded-full bg-black/75 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {showPollBuilder && (
              <div className="mt-4 pt-4 border-t border-white/[0.08] space-y-2.5 max-w-[520px]">
                <input
                  value={pollQuestion}
                  onChange={e => setPollQuestion(e.target.value)}
                  placeholder="سؤال الاستطلاع..."
                  className="w-full h-10 rounded-xl bg-[#1E1F26] px-3.5 text-sm text-white outline-none"
                />
                {pollOpts.map((opt, idx) => (
                  <input
                    key={idx}
                    value={opt}
                    onChange={e => {
                      const next = [...pollOpts];
                      next[idx] = e.target.value;
                      setPollOpts(next);
                    }}
                    placeholder={`الخيار ${idx + 1}`}
                    className="w-full h-9 rounded-xl bg-[#1E1F26] px-3.5 text-xs text-white outline-none"
                  />
                ))}
                {pollOpts.length < 4 && (
                  <button
                    type="button"
                    onClick={() => setPollOpts([...pollOpts, ''])}
                    className="text-xs text-[#A6A7B2] hover:text-white cursor-pointer"
                  >
                    + خيار إضافي
                  </button>
                )}
              </div>
            )}
          </div>

          <div
            style={{
              bottom: 'max(12px, env(safe-area-inset-bottom) + 8px)',
              transform: 'translate3d(0, calc(-1 * var(--lm-kb-offset, 0px)), 0)',
            }}
            className="fixed inset-x-4 z-50 transition-transform duration-200 ease-out"
          >
            <div className="max-w-[780px] mx-auto flex items-center gap-3">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                title="إضافة صور"
                className="w-10 h-10 rounded-full text-[#D4D4D8] hover:text-white hover:bg-white/[0.08] flex items-center justify-center cursor-pointer transition-colors"
              >
                <ImageIcon className="w-5 h-5" strokeWidth={1.9} />
              </button>
              <button
                type="button"
                onClick={onOpenMusicPicker}
                title={selectedMusic ? selectedMusic.title : 'إضافة موسيقى'}
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  selectedMusic ? 'text-[#25F4EE] bg-[#25F4EE]/12' : 'text-[#D4D4D8] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <Music className="w-5 h-5" strokeWidth={1.9} />
              </button>
              <button
                type="button"
                onClick={() => setShowPollBuilder(v => !v)}
                title="استطلاع"
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  showPollBuilder ? 'text-[#FE2C55] bg-[#FE2C55]/15' : 'text-[#D4D4D8] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <BarChart2 className="w-5 h-5" strokeWidth={1.9} />
              </button>
              <button
                type="button"
                onClick={() => setStickerPickerOpen(true)}
                title={lang === 'en' ? 'Add sticker or sound sticker' : 'إضافة ملصق أو ملصق صوتي'}
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  selectedSticker ? 'text-[#25F4EE] bg-[#25F4EE]/12' : 'text-[#D4D4D8] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <Sticker className="w-5 h-5" strokeWidth={1.9} />
              </button>
            </div>
          </div>
        </form>
      )}

      <StickerPickerSheet
        open={stickerPickerOpen}
        userId={user.id}
        lang={lang}
        onClose={() => setStickerPickerOpen(false)}
        onSelectSticker={s => {
          setSelectedSticker(s);
          setComposerActive(true);
        }}
      />
    </>
  );
});
