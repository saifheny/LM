import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import type { ShortVideoItem } from '../../types';
import { StylusEditIcon } from '../shared/Icons2026Pro';
import { CloseOrbButton, PublishActionButton, StudioModalOverlay } from '../shared/ModalChrome2026';
import { useBackLayer } from '../../context/LayoutContext';
import { api } from '../../lib/api';

interface PulseEditVideoModalProps {
  video: ShortVideoItem | null;
  currentUserId: string;
  onClose: () => void;
  onSaved: (updated: ShortVideoItem) => void;
}

export const PulseEditVideoModal = React.memo(function PulseEditVideoModal({
  video,
  currentUserId,
  onClose,
  onSaved,
}: PulseEditVideoModalProps) {
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editTags, setEditTags] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  useBackLayer(Boolean(video), 'pulse_edit', onClose);

  useEffect(() => {
    if (video) {
      setEditTitle(video.title);
      setEditDesc(video.description || '');
      setEditTags(video.tags || '');
    }
  }, [video]);

  if (!video) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTitle.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      const res = await api<{ ok: boolean; video: ShortVideoItem }>(`/api/videos/${video.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          userId: currentUserId,
          title: editTitle.trim(),
          description: editDesc.trim(),
          tags: editTags.trim(),
        }),
      });
      if (res.video) onSaved(res.video);
      onClose();
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <StudioModalOverlay onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="px-5 pt-4 pb-3 flex items-center justify-between bg-gradient-to-b from-white/[0.04] to-transparent">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <StylusEditIcon className="w-4 h-4 text-[#25F4EE]" />
            <span>تعديل الفيديو</span>
          </div>
          <CloseOrbButton onClick={onClose} />
        </div>

        <div className="p-5 space-y-4">
          <div>
            <textarea
              rows={4}
              maxLength={120}
              value={editTitle}
              onChange={e => setEditTitle(e.target.value.slice(0, 120))}
              placeholder="اكتب عنوان أو وصف الفيديو..."
              className="w-full rounded-xl bg-[#121212] border border-white/[0.1] focus:border-[#FE2C55]/60 p-3.5 text-sm text-white outline-none resize-none transition-colors"
            />
            <div className="mt-1 text-[11px] text-[#8E8E93] font-mono-num">{editTitle.length}/120 حرف</div>
          </div>

          <input
            value={editTags}
            onChange={e => {
              const limited = e.target.value.split(/\s+/).filter(Boolean).slice(0, 5).join(' ');
              setEditTags(e.target.value.endsWith(' ') ? `${limited} ` : limited);
            }}
            placeholder="الوسوم (بحد أقصى 5 وسوم: #LM #نبض)..."
            className="w-full h-11 rounded-xl bg-[#121212] border border-white/[0.1] focus:border-[#FE2C55]/60 px-3.5 text-xs text-white outline-none transition-colors"
          />

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full bg-white/[0.07] text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
            >
              إلغاء
            </button>
            <PublishActionButton
              type="submit"
              variant="rose"
              loading={savingEdit}
              disabled={!editTitle.trim()}
              label="حفظ التعديلات"
              loadingLabel="جارٍ الحفظ..."
              icon={<Check className="w-3.5 h-3.5" />}
            />
          </div>
        </div>
      </form>
    </StudioModalOverlay>
  );
});
