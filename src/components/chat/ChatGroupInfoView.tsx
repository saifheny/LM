import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CornerUpLeft,
  Eraser,
  Image as ImageIcon,
  LogOut,
  Phone,
  Search,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';
import type { ChatMessageItem, ConversationItem, Lang, UserProfile } from '../../types';
import { UserAvatar } from '../shared/LmBrandMark';
import { SmartVoicePill } from '../shared/VoiceStudio2026';
import { parseMediaUrls } from '../shared/MediaCollageGrid';
import { api, apiGet, apiPost, apiUploadFile } from '../../lib/api';
import { t } from '../../lib/i18n';
import { formatChatListTime } from '../../lib/time';
import { extractChatRichEmbed, Pin2026Icon } from './chatHelpers';

interface ChatGroupInfoViewProps {
  open: boolean;
  activeConv: ConversationItem | undefined;
  messages: ChatMessageItem[];
  currentUserId: string;
  lang: Lang;
  followedIds: Set<string>;
  membershipLoading: boolean;
  onClose: () => void;
  onTogglePinConversation: (convId: string) => void;
  onStartVoiceCall: () => void;
  onOpenLightbox: (urls: string[], idx: number) => void;
  onOpenProfile?: (userId: string) => void;
  onToggleFollow: (targetId: string) => void;
  onStartDirectDm: (target: UserProfile) => void;
  onLeaveOrUnsubscribe: (convId: string, isChannel: boolean) => void;
  onJoinOrSubscribe: (convId: string, isChannel: boolean) => void;
  onReloadConversations: () => Promise<void>;
  onConversationsUpdate: (updater: (prev: ConversationItem[]) => ConversationItem[]) => void;
  onMessagesCleared: () => void;
  onDeleteActiveConversation: (convId: string) => Promise<void>;
}

export const ChatGroupInfoView = React.memo(function ChatGroupInfoView({
  open,
  activeConv,
  messages,
  currentUserId,
  lang,
  followedIds,
  membershipLoading,
  onClose,
  onTogglePinConversation,
  onStartVoiceCall,
  onOpenLightbox,
  onOpenProfile,
  onToggleFollow,
  onStartDirectDm,
  onLeaveOrUnsubscribe,
  onJoinOrSubscribe,
  onReloadConversations,
  onConversationsUpdate,
  onMessagesCleared,
  onDeleteActiveConversation,
}: ChatGroupInfoViewProps) {
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [infoMemberSearch, setInfoMemberSearch] = useState('');
  const [sharedMediaTab, setSharedMediaTab] = useState<'photos' | 'videos' | 'links' | 'audio'>('photos');
  const [editingInfo, setEditingInfo] = useState(false);
  const [editConvTitle, setEditConvTitle] = useState('');
  const [editConvDesc, setEditConvDesc] = useState('');
  const [savingConvInfo, setSavingConvInfo] = useState(false);
  const [uploadingConvAvatar, setUploadingConvAvatar] = useState(false);
  const [togglingAiMode, setTogglingAiMode] = useState(false);
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [confirmDeleteConv, setConfirmDeleteConv] = useState(false);
  const [infoFeedback, setInfoFeedback] = useState<string | null>(null);
  const convAvatarInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open || !activeConv) return;
    setEditConvTitle(activeConv.title);
    setEditConvDesc(activeConv.description || '');
    setEditingInfo(false);
    setConfirmClearChat(false);
    setConfirmDeleteConv(false);
    setInfoFeedback(null);
    apiGet<{ ok: boolean; users: UserProfile[] }>('/api/auth/users')
      .then(r => setAllUsers(r.users))
      .catch(() => {});
  }, [open, activeConv?.id]);

  if (!open || !activeConv) return null;

  const BackIcon = lang === 'en' ? ArrowLeft : ArrowRight;

  async function saveConvDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConv || !editConvTitle.trim() || savingConvInfo) return;
    setSavingConvInfo(true);
    try {
      await api(`/api/conversations/${activeConv.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          userId: currentUserId,
          title: editConvTitle.trim(),
          description: editConvDesc.trim(),
        }),
      });
      await onReloadConversations();
      setEditingInfo(false);
      setInfoFeedback(lang === 'en' ? 'Updated successfully' : 'تم حفظ التعديلات');
      setTimeout(() => setInfoFeedback(null), 2500);
    } finally {
      setSavingConvInfo(false);
    }
  }

  async function handleConvAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f || !activeConv) return;
    setUploadingConvAvatar(true);
    try {
      const up = await apiUploadFile(f, 'avatar');
      await api(`/api/conversations/${activeConv.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ userId: currentUserId, avatarUrl: up.url }),
      });
      await onReloadConversations();
    } catch (err) {
      setInfoFeedback(err instanceof Error ? err.message : 'تعذر تحديث الصورة');
      setTimeout(() => setInfoFeedback(null), 3000);
    } finally {
      setUploadingConvAvatar(false);
    }
  }

  async function activatePermanentGroupAi() {
    if (!activeConv || activeConv.type === 'dm' || activeConv.aiEnabled || togglingAiMode) return;
    setTogglingAiMode(true);
    try {
      await apiPost(`/api/conversations/${activeConv.id}/ai-mode`, {
        userId: currentUserId,
        aiEnabled: true,
      });
      onConversationsUpdate(prev => prev.map(c => (c.id === activeConv.id ? { ...c, aiEnabled: true } : c)));
      setInfoFeedback(lang === 'en' ? 'LM AI is now permanently active!' : 'تم تفعيل LM AI كعضو دائم بنجاح');
      setTimeout(() => setInfoFeedback(null), 3000);
    } catch (err) {
      setInfoFeedback(err instanceof Error ? err.message : 'تعذر التفعيل');
      setTimeout(() => setInfoFeedback(null), 3000);
    } finally {
      setTogglingAiMode(false);
    }
  }

  async function clearActiveChatMessages() {
    if (!activeConv) return;
    await api(`/api/conversations/${activeConv.id}/messages`, { method: 'DELETE' });
    onMessagesCleared();
    setConfirmClearChat(false);
    await onReloadConversations();
    setInfoFeedback(lang === 'en' ? 'Chat history cleared' : 'تم مسح جميع رسائل المحادثة');
    setTimeout(() => setInfoFeedback(null), 2600);
  }

  const sharedPhotos = messages
    .filter(m => m.msgType === 'image' && m.mediaUrl)
    .flatMap(m => parseMediaUrls(m.mediaUrl).map((url, i) => ({ id: `${m.id}_${i}`, url })));
  const sharedVideos = messages.filter(m => (m.msgType === 'video' || m.msgType === 'video_note') && m.mediaUrl);
  const sharedAudio = messages.filter(m => m.msgType === 'audio' && m.mediaUrl);
  const sharedLinks = messages
    .map(m => ({ msg: m, embed: extractChatRichEmbed(m) }))
    .filter(x => x.embed !== null);

  return (
    <div className="fixed inset-0 z-[72] bg-[#08080B] text-white flex flex-col overflow-hidden">
      <input
        ref={convAvatarInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={handleConvAvatarUpload}
        className="hidden"
      />

      <div className="pointer-events-none sticky top-3 inset-x-4 px-4 flex items-center justify-between max-w-[660px] w-full mx-auto z-20">
        <button
          type="button"
          onClick={onClose}
          className="pointer-events-auto h-10 ps-2.5 pe-4 rounded-full bg-[#181920]/84 backdrop-blur-xl border border-white/[0.1] text-white inline-flex items-center gap-2 cursor-pointer shadow-lg transition-colors"
        >
          <BackIcon className="w-4 h-4" />
          <span className="text-xs font-bold">
            {activeConv.type === 'community' ? t(lang, 'community_info') : t(lang, 'group_info')}
          </span>
        </button>
        <button
          type="button"
          onClick={() => onTogglePinConversation(activeConv.id)}
          title={activeConv.isPinned ? t(lang, 'unpin_chat') : t(lang, 'pin_chat')}
          className={`pointer-events-auto w-10 h-10 rounded-full backdrop-blur-xl border flex items-center justify-center cursor-pointer shadow-lg transition-colors ${
            activeConv.isPinned
              ? 'bg-[#10B981]/25 border-[#34D399]/40 text-[#34D399]'
              : 'bg-[#181920]/84 border-white/[0.1] text-white'
          }`}
        >
          <Pin2026Icon active={activeConv.isPinned} size={15} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-6 max-w-[660px] w-full mx-auto space-y-6 pb-20">
        {infoFeedback && (
          <div className="px-4 py-2.5 rounded-2xl bg-[#10B981]/15 border border-[#34D399]/35 text-xs text-[#6EE7B7] text-center">
            {infoFeedback}
          </div>
        )}

        <div className="flex flex-col items-center text-center gap-3">
          <div className="relative">
            <UserAvatar initials={activeConv.title.slice(0, 2)} avatarUrl={activeConv.avatarUrl} size={92} />
            {activeConv.creatorId === currentUserId && (
              <button
                type="button"
                disabled={uploadingConvAvatar}
                onClick={() => convAvatarInputRef.current?.click()}
                title={lang === 'en' ? 'Change photo' : 'تغيير الصورة'}
                className="absolute -bottom-1 -end-1 w-9 h-9 rounded-full bg-[#15151C] border border-white/20 text-white hover:bg-white hover:text-black flex items-center justify-center cursor-pointer transition-colors shadow-xl"
              >
                <ImageIcon className="w-4 h-4" />
              </button>
            )}
          </div>

          {editingInfo ? (
            <form onSubmit={saveConvDetails} className="w-full max-w-[420px] space-y-2.5 text-start">
              <input
                value={editConvTitle}
                onChange={e => setEditConvTitle(e.target.value)}
                className="w-full h-11 rounded-2xl bg-[#121218] border border-white/[0.15] px-4 text-sm text-white outline-none"
              />
              <textarea
                rows={2}
                value={editConvDesc}
                onChange={e => setEditConvDesc(e.target.value)}
                placeholder={lang === 'en' ? 'Description...' : 'الوصف...'}
                className="w-full rounded-2xl bg-[#121218] border border-white/[0.15] p-3 text-xs text-white outline-none resize-none"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingInfo(false)}
                  className="px-3.5 py-1.5 rounded-full bg-white/[0.08] text-xs text-[#C4C4CC] cursor-pointer"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingConvInfo || !editConvTitle.trim()}
                  className="px-4 py-1.5 rounded-full bg-white text-black text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {t(lang, 'save')}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-1.5">
              <h2 className="text-xl font-bold text-white">{activeConv.title}</h2>
              {activeConv.description && (
                <p className="text-xs text-[#A1A1AA] max-w-[420px] leading-relaxed">{activeConv.description}</p>
              )}
              <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                <span className="px-3 py-1 rounded-full bg-white/[0.06] border border-white/[0.1] text-[11px] font-mono-num text-[#D4D4D8] flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#34D399]" />
                  <span>
                    {activeConv.memberCount.toLocaleString()} /{' '}
                    {(activeConv.maxMembers || (activeConv.type === 'community' ? 100000 : 1000)).toLocaleString()}{' '}
                    {lang === 'en' ? 'max' : 'عضو'}
                  </span>
                </span>
                {activeConv.creatorId === currentUserId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditConvTitle(activeConv.title);
                      setEditConvDesc(activeConv.description || '');
                      setEditingInfo(true);
                    }}
                    className="px-3 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-[11px] font-medium text-white cursor-pointer transition-colors"
                  >
                    {t(lang, 'edit')}
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onStartVoiceCall();
              }}
              className="h-10 px-5 rounded-full bg-gradient-to-r from-[#10B981] to-[#34D399] text-black text-xs font-bold flex items-center gap-2 cursor-pointer hover:opacity-95"
            >
              <Phone className="w-4 h-4" />
              <span>{lang === 'en' ? 'Start Group Voice Call' : 'بدء مكالمة صوتية جماعية'}</span>
            </button>
          </div>
        </div>

        {/* SHARED MEDIA, VIDEOS, LINKS & AUDIO HUB */}
        <div className="rounded-2xl bg-[#16171D] border border-white/[0.08] overflow-hidden">
          <div className="flex items-center border-b border-white/[0.07] px-2 pt-2 gap-1 overflow-x-auto no-scrollbar">
            {[
              { id: 'photos' as const, label: `الصور (${sharedPhotos.length})` },
              { id: 'videos' as const, label: `الفيديوهات (${sharedVideos.length})` },
              { id: 'links' as const, label: `الروابط (${sharedLinks.length})` },
              { id: 'audio' as const, label: `الصوتيات (${sharedAudio.length})` },
            ].map(tItem => (
              <button
                key={tItem.id}
                type="button"
                onClick={() => setSharedMediaTab(tItem.id)}
                className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer shrink-0 ${
                  sharedMediaTab === tItem.id
                    ? 'border-[#25F4EE] text-white'
                    : 'border-transparent text-[#8E8E93] hover:text-white'
                }`}
              >
                {tItem.label}
              </button>
            ))}
          </div>

          <div className="p-3 max-h-[260px] overflow-y-auto">
            {sharedMediaTab === 'photos' ? (
              sharedPhotos.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#7A7A85]">لا توجد صور مشتركة</div>
              ) : (
                <div className="grid grid-cols-3 gap-1.5">
                  {sharedPhotos.map((ph, idx) => (
                    <button
                      key={ph.id}
                      type="button"
                      onClick={() => onOpenLightbox(sharedPhotos.map(x => x.url), idx)}
                      className="aspect-square rounded-xl overflow-hidden bg-black cursor-pointer"
                    >
                      <img src={ph.url} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )
            ) : sharedMediaTab === 'videos' ? (
              sharedVideos.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#7A7A85]">لا توجد فيديوهات مشتركة</div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {sharedVideos.map(v => (
                    <div key={v.id} className="rounded-xl overflow-hidden bg-black border border-white/[0.08]">
                      <video src={v.mediaUrl!} controls playsInline preload="metadata" className="w-full h-28 object-cover" />
                    </div>
                  ))}
                </div>
              )
            ) : sharedMediaTab === 'links' ? (
              sharedLinks.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#7A7A85]">لا توجد روابط مشتركة</div>
              ) : (
                <div className="space-y-2">
                  {sharedLinks.map(({ msg, embed }) => (
                    <a
                      key={msg.id}
                      href={embed!.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] transition-colors"
                    >
                      <div className="text-xs font-semibold text-[#38BDF8] truncate" dir="ltr">
                        {embed!.url}
                      </div>
                      <div className="text-[10.5px] text-[#8E8E93] mt-0.5">
                        {msg.displayName} · {formatChatListTime(msg.createdAt, lang)}
                      </div>
                    </a>
                  ))}
                </div>
              )
            ) : sharedAudio.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#7A7A85]">لا توجد رسائل صوتية مشتركة</div>
            ) : (
              <div className="space-y-1.5">
                {sharedAudio.map(a => (
                  <div key={a.id} className="py-1.5">
                    <SmartVoicePill url={a.mediaUrl!} transcript={a.transcript} compact />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ONE-TIME PERMANENT LM AI MEMBER ACTIVATION */}
        {activeConv.type !== 'dm' && (
          <div className="p-4 rounded-2xl bg-[#111117] border border-white/[0.1] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#34D399]" />
                <span className="text-xs font-bold text-white">LM AI</span>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold ${
                  activeConv.aiEnabled ? 'bg-[#10B981]/20 text-[#6EE7B7]' : 'bg-white/[0.07] text-[#8E8E93]'
                }`}
              >
                {activeConv.aiEnabled
                  ? lang === 'en'
                    ? 'Active Permanently'
                    : 'مفعّل بشكل دائم'
                  : lang === 'en'
                    ? 'Not Activated'
                    : 'غير مفعّل'}
              </span>
            </div>

            {activeConv.aiEnabled ? (
              <p className="text-xs text-[#A1A1AA] leading-relaxed flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#34D399] shrink-0" />
                <span>{t(lang, 'ai_already_active')}</span>
              </p>
            ) : activeConv.creatorId === currentUserId ? (
              <div className="space-y-2.5">
                <p className="text-xs text-[#9E9EA8] leading-relaxed">
                  {lang === 'en'
                    ? 'Activate LM AI once as a permanent member who understands group context when mentioned. Once activated, it stays active permanently.'
                    : 'فعّل LM AI مرة واحدة كعضو دائم يقرأ سياق المجموعة عند استدعائه. بمجرد التفعيل يبقى نشطًا بشكل دائم.'}
                </p>
                <button
                  type="button"
                  disabled={togglingAiMode}
                  onClick={activatePermanentGroupAi}
                  className="w-full h-10 rounded-full bg-white text-black text-xs font-bold flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {togglingAiMode
                      ? lang === 'en'
                        ? 'Activating...'
                        : 'جارٍ التفعيل...'
                      : t(lang, 'ai_permanent_member')}
                  </span>
                </button>
              </div>
            ) : (
              <p className="text-xs text-[#8E8E93]">
                {lang === 'en'
                  ? 'Only the group creator can activate LM AI as a permanent member.'
                  : 'منشئ المجموعة فقط يمكنه تفعيل LM AI كعضو دائم.'}
              </p>
            )}
          </div>
        )}

        {/* Searchable Members List */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#E4E4E7]">
              {lang === 'en' ? 'Members' : 'الأعضاء'} ({activeConv.memberCount.toLocaleString()})
            </span>
          </div>
          <div className="h-10 rounded-full bg-[#111117] border border-white/[0.1] px-3.5 flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-[#7A7A85]" />
            <input
              value={infoMemberSearch}
              onChange={e => setInfoMemberSearch(e.target.value)}
              placeholder={lang === 'en' ? 'Search members...' : 'ابحث في الأعضاء...'}
              className="flex-1 bg-transparent text-xs text-white placeholder:text-[#63636C] outline-none"
            />
          </div>
          <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] bg-[#0D0D12] overflow-hidden">
            {allUsers
              .filter(
                u =>
                  !infoMemberSearch.trim() ||
                  u.displayName.toLowerCase().includes(infoMemberSearch.toLowerCase()) ||
                  u.username.toLowerCase().includes(infoMemberSearch.toLowerCase())
              )
              .map(member => (
                <div
                  key={member.id}
                  className="w-full px-4 py-3 flex items-center justify-between gap-2 hover:bg-white/[0.03] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenProfile?.(member.id);
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 text-start cursor-pointer"
                  >
                    <UserAvatar initials={member.avatarInitials} avatarUrl={member.avatarUrl} size={38} />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                        <span>{member.displayName}</span>
                        {member.id === activeConv.creatorId && (
                          <span className="px-2 py-0.5 rounded-full bg-[#FBBF24]/18 text-[#FBBF24] text-[9.5px] font-semibold">
                            {lang === 'en' ? 'Owner' : 'المؤسس'}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  {member.id !== currentUserId && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onToggleFollow(member.id)}
                        className={`h-7 px-2.5 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                          followedIds.has(member.id)
                            ? 'bg-white/[0.08] text-[#D4D4D8] hover:bg-[#FE2C55]/18 hover:text-[#FDA4AF]'
                            : 'bg-[#FE2C55] text-white hover:bg-[#E5254B]'
                        }`}
                      >
                        {followedIds.has(member.id) ? 'إلغاء المتابعة' : 'متابعة'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onStartDirectDm(member);
                        }}
                        title="مراسلة خاصة"
                        className="w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.15] text-white flex items-center justify-center cursor-pointer transition-colors"
                      >
                        <CornerUpLeft className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
          </div>
        </div>

        {/* Clear Chat & Leave/Delete Controls */}
        <div className="space-y-2.5 pt-2 border-t border-white/[0.08]">
          {confirmClearChat ? (
            <div className="p-3.5 rounded-2xl bg-[#15151C] border border-white/[0.15] flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs text-white">
                {lang === 'en' ? 'Clear all messages in this chat?' : 'هل تريد مسح جميع الرسائل في هذه المحادثة؟'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClearChat(false)}
                  className="px-3 py-1.5 rounded-full bg-white/[0.08] text-xs text-[#C4C4CC] cursor-pointer"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="button"
                  onClick={clearActiveChatMessages}
                  className="px-3.5 py-1.5 rounded-full bg-white text-black text-xs font-bold cursor-pointer"
                >
                  {lang === 'en' ? 'Confirm Clear' : 'تأكيد المسح'}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClearChat(true)}
              className="w-full px-4 py-3 rounded-2xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-[#E4E4E7] flex items-center gap-2.5 cursor-pointer transition-colors"
            >
              <Eraser className="w-4 h-4 text-[#FBBF24]" />
              <span>{t(lang, 'clear_chat')}</span>
            </button>
          )}

          {activeConv.type !== 'dm' &&
            (activeConv.isJoined === false ? (
              <button
                type="button"
                disabled={membershipLoading}
                onClick={() => onJoinOrSubscribe(activeConv.id, activeConv.type === 'community')}
                className="w-full px-4 py-3 rounded-2xl bg-[#10B981]/18 hover:bg-[#10B981]/28 border border-[#34D399]/35 text-xs font-bold text-[#6EE7B7] flex items-center gap-2.5 cursor-pointer transition-colors disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4" />
                <span>{activeConv.type === 'community' ? 'اشتراك مجددًا في القناة' : 'الانضمام مجددًا للمجموعة'}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={membershipLoading}
                onClick={() => onLeaveOrUnsubscribe(activeConv.id, activeConv.type === 'community')}
                className="w-full px-4 py-3 rounded-2xl bg-[#F59E0B]/12 hover:bg-[#F59E0B]/20 border border-[#FBBF24]/25 text-xs font-semibold text-[#FDE68A] flex items-center gap-2.5 cursor-pointer transition-colors disabled:opacity-50"
              >
                <LogOut className="w-4 h-4" />
                <span>{activeConv.type === 'community' ? 'إلغاء الاشتراك من القناة' : 'مغادرة المجموعة'}</span>
              </button>
            ))}

          {activeConv.type !== 'dm' &&
            activeConv.creatorId === currentUserId &&
            (confirmDeleteConv ? (
              <div className="p-3.5 rounded-2xl bg-[#EF4444]/12 border border-[#FB7185]/35 flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs text-[#FDA4AF] font-medium">
                  {lang === 'en'
                    ? 'Permanently delete this entire group and its messages?'
                    : 'سيتم حذف المجموعة وجميع رسائلها نهائيًا. هل أنت متأكد؟'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteConv(false)}
                    className="px-3 py-1.5 rounded-full bg-white/[0.08] text-xs text-white cursor-pointer"
                  >
                    {t(lang, 'cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteActiveConversation(activeConv.id);
                      setConfirmDeleteConv(false);
                      onClose();
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-[#EF4444] text-white text-xs font-bold cursor-pointer"
                  >
                    {lang === 'en' ? 'Delete Permanently' : 'حذف نهائي'}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteConv(true)}
                className="w-full px-4 py-3 rounded-2xl bg-[#EF4444]/10 hover:bg-[#EF4444]/20 border border-[#FB7185]/25 text-xs font-semibold text-[#FDA4AF] flex items-center gap-2.5 cursor-pointer transition-colors"
              >
                <AlertTriangle className="w-4 h-4" />
                <span>{t(lang, 'delete_group')}</span>
              </button>
            ))}
        </div>
      </div>
    </div>
  );
});
