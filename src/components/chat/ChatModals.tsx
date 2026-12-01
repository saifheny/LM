import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Search, Sparkles, Trash2, Users } from 'lucide-react';
import type { ChatMessageItem, ConversationItem, Lang, UserProfile } from '../../types';
import { UserAvatar } from '../shared/LmBrandMark';
import { CloseOrbButton, PublishActionButton, StudioModalOverlay } from '../shared/ModalChrome2026';
import { TranslateSheetModal, TRANSLATE_SHEET_LANGUAGES } from '../shared/TranslateSheetModal';
import { apiGet, apiPost } from '../../lib/api';
import { t } from '../../lib/i18n';
import { Pin2026Icon, Unpin2026Icon } from './chatHelpers';

interface ChatNewChatModalProps {
  open: boolean;
  currentUserId: string;
  lang: Lang;
  onClose: () => void;
  onStartDirectDm: (target: UserProfile) => Promise<void>;
  onCreatedGroup: (convId: string) => Promise<void>;
}

export const ChatNewChatModal = React.memo(function ChatNewChatModal({
  open,
  currentUserId,
  lang,
  onClose,
  onStartDirectDm,
  onCreatedGroup,
}: ChatNewChatModalProps) {
  const [newChatType, setNewChatType] = useState<'dm' | 'group' | 'community'>('dm');
  const [newChatTitle, setNewChatTitle] = useState('');
  const [newChatDesc, setNewChatDesc] = useState('');
  const [newChatAiEnabled, setNewChatAiEnabled] = useState(false);
  const [newChatMemberIds, setNewChatMemberIds] = useState<string[]>([]);
  const [newChatMemberSearch, setNewChatMemberSearch] = useState('');
  const [dmSearch, setDmSearch] = useState('');
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);

  useEffect(() => {
    if (!open) return;
    apiGet<{ ok: boolean; users: UserProfile[] }>('/api/auth/users')
      .then(r => setAllUsers(r.users))
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  async function createConversation(e: React.FormEvent) {
    e.preventDefault();
    if (!newChatTitle.trim()) return;
    const res = await apiPost<{ ok: boolean; id: string }>('/api/conversations', {
      title: newChatTitle.trim(),
      description: newChatDesc.trim() || undefined,
      type: newChatType,
      creatorId: currentUserId,
      aiEnabled: newChatAiEnabled,
      memberCount: Math.max(2, newChatMemberIds.length + 1),
    });
    setNewChatTitle('');
    setNewChatDesc('');
    setNewChatMemberIds([]);
    setNewChatMemberSearch('');
    setNewChatAiEnabled(false);
    onClose();
    await onCreatedGroup(res.id);
  }

  return (
    <StudioModalOverlay onClose={onClose}>
      <div className="p-5 space-y-3.5 max-h-[86vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
          <span className="text-sm font-bold text-white">{t(lang, 'new_chat')}</span>
          <CloseOrbButton onClick={onClose} />
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          {[
            { id: 'dm' as const, label: lang === 'en' ? 'Direct Chat' : 'محادثة فردية' },
            { id: 'group' as const, label: lang === 'en' ? 'Group' : 'مجموعة' },
            { id: 'community' as const, label: lang === 'en' ? 'Community' : 'مجتمع' },
          ].map(tabItem => (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setNewChatType(tabItem.id)}
              className={`flex-1 py-2 rounded-full border cursor-pointer transition-colors ${
                newChatType === tabItem.id
                  ? 'bg-white text-black border-white font-semibold'
                  : 'border-white/[0.1] text-[#A1A1AA] hover:text-white'
              }`}
            >
              {tabItem.label}
            </button>
          ))}
        </div>

        {newChatType === 'dm' ? (
          <div className="space-y-2.5">
            <div className="h-10 rounded-full bg-[#121212] border border-white/[0.1] px-3.5 flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-[#7A7A85]" />
              <input
                autoFocus
                value={dmSearch}
                onChange={e => setDmSearch(e.target.value)}
                placeholder={lang === 'en' ? 'Search by name or @username...' : 'ابحث بالاسم أو @اسم_المستخدم...'}
                className="flex-1 bg-transparent text-xs text-white placeholder:text-[#585860] outline-none"
              />
            </div>

            <div className="max-h-[260px] overflow-y-auto divide-y divide-white/[0.06] rounded-2xl border border-white/[0.07] bg-[#0B0B0F]">
              {allUsers
                .filter(u => u.id !== currentUserId)
                .filter(
                  u =>
                    !dmSearch.trim() ||
                    u.displayName.toLowerCase().includes(dmSearch.toLowerCase()) ||
                    u.username.toLowerCase().includes(dmSearch.toLowerCase())
                )
                .map(u => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={async () => {
                      setDmSearch('');
                      await onStartDirectDm(u);
                    }}
                    className="w-full px-3.5 py-2.5 flex items-center gap-3 hover:bg-white/[0.05] text-start cursor-pointer transition-colors"
                  >
                    <UserAvatar initials={u.avatarInitials} avatarUrl={u.avatarUrl} size={36} />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white truncate">{u.displayName}</div>
                    </div>
                    <span className="text-[11px] text-[#34D399] font-medium">{t(lang, 'message')}</span>
                  </button>
                ))}
            </div>
          </div>
        ) : (
          <form onSubmit={createConversation} className="space-y-3">
            <div className="px-3.5 py-2 rounded-2xl bg-[#10B981]/10 border border-[#34D399]/25 flex items-center justify-between text-[11px]">
              <span className="text-[#6EE7B7] font-semibold flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                <span>
                  {newChatType === 'community'
                    ? lang === 'en'
                      ? 'Community Capacity'
                      : 'سعة المجتمع'
                    : lang === 'en'
                      ? 'Group Capacity'
                      : 'سعة المجموعة'}
                </span>
              </span>
              <span className="font-mono-num font-bold text-white">
                {newChatType === 'community'
                  ? lang === 'en'
                    ? 'Up to 100,000 members'
                    : 'حتى 100,000 عضو'
                  : lang === 'en'
                    ? 'Up to 1,000 members'
                    : 'حتى 1,000 عضو'}
              </span>
            </div>

            <input
              value={newChatTitle}
              onChange={e => setNewChatTitle(e.target.value)}
              placeholder={
                newChatType === 'group'
                  ? lang === 'en'
                    ? 'Group name...'
                    : 'اسم المجموعة...'
                  : lang === 'en'
                    ? 'Community name...'
                    : 'اسم المجتمع...'
              }
              className="w-full h-11 rounded-2xl bg-[#121212] border border-white/[0.1] px-3.5 text-xs text-white outline-none focus:border-[#34D399]/50"
            />

            <input
              value={newChatDesc}
              onChange={e => setNewChatDesc(e.target.value)}
              placeholder={lang === 'en' ? 'Short description (optional)...' : 'وصف مختصر (اختياري)...'}
              className="w-full h-10 rounded-2xl bg-[#121212] border border-white/[0.1] px-3.5 text-xs text-white outline-none focus:border-[#34D399]/50"
            />

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#A1A1AA] px-1">
                <span>{lang === 'en' ? 'Add initial members' : 'إضافة أعضاء (اختياري)'}</span>
                <span className="font-mono-num text-[#34D399]">{newChatMemberIds.length}</span>
              </div>
              <div className="h-9 rounded-full bg-[#121212] border border-white/[0.09] px-3 flex items-center gap-2">
                <Search className="w-3 h-3 text-[#7A7A85]" />
                <input
                  value={newChatMemberSearch}
                  onChange={e => setNewChatMemberSearch(e.target.value)}
                  placeholder={lang === 'en' ? 'Filter people...' : 'ابحث عن أعضاء...'}
                  className="flex-1 bg-transparent text-[11.5px] text-white placeholder:text-[#585860] outline-none"
                />
              </div>
              <div className="max-h-[130px] overflow-y-auto divide-y divide-white/[0.05] rounded-2xl border border-white/[0.07] bg-[#0B0B0F]">
                {allUsers
                  .filter(u => u.id !== currentUserId)
                  .filter(
                    u =>
                      !newChatMemberSearch.trim() ||
                      u.displayName.toLowerCase().includes(newChatMemberSearch.toLowerCase()) ||
                      u.username.toLowerCase().includes(newChatMemberSearch.toLowerCase())
                  )
                  .map(u => {
                    const selected = newChatMemberIds.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() =>
                          setNewChatMemberIds(prev =>
                            prev.includes(u.id) ? prev.filter(id => id !== u.id) : [...prev, u.id]
                          )
                        }
                        className="w-full px-3 py-2 flex items-center gap-2.5 hover:bg-white/[0.05] text-start cursor-pointer"
                      >
                        <UserAvatar initials={u.avatarInitials} avatarUrl={u.avatarUrl} size={28} />
                        <div className="min-w-0 flex-1">
                          <div className="text-[11.5px] font-semibold text-white truncate">{u.displayName}</div>
                        </div>
                        <span
                          className={`w-4.5 h-4.5 rounded-full border flex items-center justify-center ${
                            selected ? 'bg-[#34D399] border-[#34D399] text-black' : 'border-white/25'
                          }`}
                        >
                          {selected && <Check className="w-3 h-3" strokeWidth={3} />}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setNewChatAiEnabled(v => !v)}
              className={`w-full px-3.5 py-2.5 rounded-2xl border text-xs flex items-center justify-between cursor-pointer transition-colors text-start gap-2 ${
                newChatAiEnabled
                  ? 'bg-white/[0.08] border-white/25 text-white'
                  : 'bg-[#121212] border-white/[0.08] text-[#8E8E93]'
              }`}
            >
              <span className="flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>{t(lang, 'ai_permanent_member')}</span>
              </span>
              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${newChatAiEnabled ? 'bg-[#34D399]' : 'bg-[#585860]'}`} />
            </button>

            <div className="flex justify-end pt-1">
              <PublishActionButton
                type="submit"
                variant="luminous"
                disabled={!newChatTitle.trim()}
                label={
                  newChatType === 'group'
                    ? lang === 'en'
                      ? 'Create Group'
                      : 'إنشاء المجموعة'
                    : lang === 'en'
                      ? 'Create Community'
                      : 'إنشاء المجتمع'
                }
              />
            </div>
          </form>
        )}
      </div>
    </StudioModalOverlay>
  );
});

interface ChatModalsAndOverlaysProps {
  activeConv: ConversationItem | undefined;
  conversations: ConversationItem[];
  hubOpen: boolean;
  consentLoading: boolean;
  dismissedConsentIds: Record<string, boolean>;
  chatLightbox: { urls: string[]; idx: number } | null;
  quickTranslateMsg: ChatMessageItem | null;
  longPressConv: ConversationItem | null;
  lang: Lang;
  onDismissConsent: (convId: string) => void;
  onSubmitAiConsent: (convId: string, decision: 'accept' | 'decline' | 'disable') => void;
  onUpdateLightbox: (updater: { urls: string[]; idx: number } | null) => void;
  onCloseQuickTranslate: () => void;
  onTranslateMessage: (msg: ChatMessageItem, code: string, label: string) => void;
  onCloseLongPressConv: () => void;
  onTogglePinConversation: (convId: string) => void;
  onDeleteConversationById: (convId: string) => void;
}

export const ChatModalsAndOverlays = React.memo(function ChatModalsAndOverlays({
  activeConv,
  conversations,
  hubOpen,
  consentLoading,
  dismissedConsentIds,
  chatLightbox,
  quickTranslateMsg,
  longPressConv,
  lang,
  onDismissConsent,
  onSubmitAiConsent,
  onUpdateLightbox,
  onCloseQuickTranslate,
  onTranslateMessage,
  onCloseLongPressConv,
  onTogglePinConversation,
  onDeleteConversationById,
}: ChatModalsAndOverlaysProps) {
  const pendingConv =
    activeConv?.aiCompanion?.needsMyApproval && !dismissedConsentIds[activeConv.id]
      ? activeConv
      : conversations.find(c => c.aiCompanion?.needsMyApproval && !dismissedConsentIds[c.id]) || null;

  return (
    <>
      <AnimatePresence>
        {pendingConv && !hubOpen && (
          <motion.div
            key={`consent_${pendingConv.id}`}
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 36 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            style={{
              bottom: 'max(14px, env(safe-area-inset-bottom) + 10px)',
              transform: 'translate3d(0, calc(-1 * var(--lm-kb-offset, 0px)), 0)',
            }}
            className="fixed inset-x-3 sm:inset-x-auto sm:end-5 z-[68] sm:w-[390px] rounded-2xl bg-[#181920]/98 backdrop-blur-2xl border border-[#25F4EE]/35 p-4 shadow-2xl space-y-3 text-start"
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-full bg-[#25F4EE]/15 text-[#25F4EE] flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">دعوة لتفعيل الـ AI المتفاعل</div>
                  <div className="text-[11px] text-[#A6A7B2] leading-snug mt-0.5">
                    <span className="font-semibold text-white">
                      {pendingConv.aiCompanion?.requestedByName || pendingConv.title}
                    </span>{' '}
                    وافق على مشاركة AI معكما كشخص ثالث في الدردشة. لو موافق على التجربة اضغط موافق.
                  </div>
                </div>
              </div>
              <CloseOrbButton size="xs" onClick={() => onDismissConsent(pendingConv.id)} />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={consentLoading}
                onClick={() => onSubmitAiConsent(pendingConv.id, 'accept')}
                className="h-9 rounded-xl bg-[#FE2C55] hover:bg-[#E5254B] text-xs font-bold text-white cursor-pointer transition-colors disabled:opacity-50"
              >
                موافق، فعّل الآن
              </button>
              <button
                type="button"
                disabled={consentLoading}
                onClick={() => onSubmitAiConsent(pendingConv.id, 'decline')}
                className="h-9 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-[#D4D4D8] cursor-pointer transition-colors disabled:opacity-50"
              >
                رفض
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {chatLightbox && (
        <div
          onClick={() => onUpdateLightbox(null)}
          className="fixed inset-0 z-[80] bg-[#000000]/92 backdrop-blur-lg flex flex-col items-center justify-center p-4"
        >
          <div className="absolute top-4 end-4 z-10 flex items-center gap-2">
            {chatLightbox.urls.length > 1 && (
              <span className="px-3 py-1 rounded-full bg-white/10 text-xs font-mono-num text-white">
                {chatLightbox.idx + 1} / {chatLightbox.urls.length}
              </span>
            )}
            <CloseOrbButton onClick={() => onUpdateLightbox(null)} />
          </div>
          <img
            src={chatLightbox.urls[chatLightbox.idx]}
            alt=""
            onClick={e => e.stopPropagation()}
            className="max-h-[82dvh] max-w-[94vw] rounded-2xl object-contain shadow-2xl"
          />
          {chatLightbox.urls.length > 1 && (
            <div onClick={e => e.stopPropagation()} className="mt-4 flex items-center gap-2 overflow-x-auto max-w-full px-2">
              {chatLightbox.urls.map((u, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => onUpdateLightbox({ ...chatLightbox, idx: i })}
                  className={`w-12 h-12 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer transition-all ${
                    i === chatLightbox.idx ? 'border-[#FE2C55] scale-105' : 'border-transparent opacity-60 hover:opacity-100'
                  }`}
                >
                  <img src={u} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <TranslateSheetModal
        open={Boolean(quickTranslateMsg)}
        lang={lang}
        onClose={onCloseQuickTranslate}
        onSelectLanguage={code => {
          if (quickTranslateMsg) {
            const matched = TRANSLATE_SHEET_LANGUAGES.find(l => l.code === code);
            onTranslateMessage(quickTranslateMsg, code, matched?.native || code);
          }
        }}
      />

      <AnimatePresence>
        {longPressConv && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onCloseLongPressConv}
            className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-md flex flex-col items-center justify-center p-5 gap-5"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: 10 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              onClick={e => e.stopPropagation()}
              className="w-full max-w-[320px] rounded-2xl bg-[#181A22] border border-white/[0.1] p-3.5 flex items-center gap-3 shadow-2xl"
            >
              <UserAvatar
                initials={(longPressConv.title || 'LM').slice(0, 2)}
                avatarUrl={longPressConv.avatarUrl}
                size={44}
                online={(longPressConv.onlineText || '').includes('متصل')}
              />
              <div className="min-w-0 flex-1 text-start">
                <div className="text-sm font-bold text-white truncate">{longPressConv.title}</div>
                <div className="text-xs text-[#8E8E93] truncate">{longPressConv.lastMessage || longPressConv.description}</div>
              </div>
            </motion.div>

            <div onClick={e => e.stopPropagation()} className="flex items-center justify-center gap-3.5 flex-wrap">
              <motion.button
                type="button"
                initial={{ opacity: 0, y: 18, scale: 0.85 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.85 }}
                transition={{ type: 'spring', stiffness: 440, damping: 24, delay: 0.03 }}
                onClick={() => {
                  const cid = longPressConv.id;
                  onCloseLongPressConv();
                  onTogglePinConversation(cid);
                }}
                className="h-12 px-5 rounded-full bg-[#1C232B] hover:bg-[#25F4EE] text-white hover:text-black border border-[#25F4EE]/35 text-xs font-bold flex items-center gap-2 shadow-xl cursor-pointer transition-colors"
              >
                {longPressConv.isPinned ? <Unpin2026Icon size={16} /> : <Pin2026Icon active size={16} />}
                <span>
                  {longPressConv.isPinned
                    ? lang === 'en'
                      ? 'Unpin'
                      : 'إلغاء التثبيت'
                    : lang === 'en'
                      ? 'Pin Chat'
                      : 'تثبيت للأعلى'}
                </span>
              </motion.button>

              <motion.button
                type="button"
                initial={{ opacity: 0, y: 18, scale: 0.85 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.85 }}
                transition={{ type: 'spring', stiffness: 440, damping: 24, delay: 0.08 }}
                onClick={() => {
                  const cid = longPressConv.id;
                  onCloseLongPressConv();
                  onDeleteConversationById(cid);
                }}
                className="h-12 px-5 rounded-full bg-[#2B171D] hover:bg-[#FE2C55] text-[#FDA4AF] hover:text-white border border-[#FE2C55]/40 text-xs font-bold flex items-center gap-2 shadow-xl cursor-pointer transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>{lang === 'en' ? 'Delete' : 'حذف المحادثة'}</span>
              </motion.button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
});
