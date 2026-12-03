import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronRight,
  Copy,
  CornerUpLeft,
  Languages,
  Pencil,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ChatMessageItem, ConversationItem, Lang } from '../../types';
import { TelegramReactionStrip } from '../shared/TelegramReactions';
import { formatClockTime } from '../../lib/time';
import { Pin2026Icon, WORLD_LANGUAGES } from './chatHelpers';

interface ChatSpotlightMenuProps {
  contextMsg: ChatMessageItem | null;
  deleteConfirmMsg: ChatMessageItem | null;
  activeConv: ConversationItem | undefined;
  currentUserId: string;
  lang: Lang;
  translations: Record<string, { text: string; langLabel: string; loading?: boolean }>;
  onCloseContext: () => void;
  onCloseDeleteConfirm: () => void;
  onSelectReaction: (msgId: string, reactionKey: string) => void;
  onReply: (msg: ChatMessageItem) => void;
  onCopy: (msg: ChatMessageItem, resolvedText: string) => void;
  onTranslate: (msg: ChatMessageItem, code: string, label: string) => void;
  onClearTranslation: (msgId: string) => void;
  onAskAi: (msg: ChatMessageItem) => void;
  onPinMessage: (convId: string, msgId: string) => void;
  onEditMessage: (msg: ChatMessageItem) => void;
  onRequestDelete: (msg: ChatMessageItem) => void;
  onConfirmDelete: (msgId: string) => void;
}

export const ChatSpotlightMenu = React.memo(function ChatSpotlightMenu({
  contextMsg,
  deleteConfirmMsg,
  activeConv,
  currentUserId,
  lang,
  translations,
  onCloseContext,
  onCloseDeleteConfirm,
  onSelectReaction,
  onReply,
  onCopy,
  onTranslate,
  onClearTranslation,
  onAskAi,
  onPinMessage,
  onEditMessage,
  onRequestDelete,
  onConfirmDelete,
}: ChatSpotlightMenuProps) {
  const [submenu, setSubmenu] = useState<'main' | 'translate'>('main');

  useEffect(() => {
    setSubmenu('main');
  }, [contextMsg?.id]);

  return (
    <>
      {contextMsg &&
        (() => {
          const isMineCtx = contextMsg.senderId === currentUserId;
          const canTranslateCtx =
            contextMsg.msgType !== 'audio' &&
            contextMsg.msgType !== 'video_note' &&
            Boolean(contextMsg.content?.trim());
          const canCopyCtx =
            contextMsg.msgType === 'audio'
              ? Boolean((contextMsg.transcript || '').trim() || contextMsg.mediaUrl)
              : contextMsg.msgType !== 'video_note' &&
                Boolean((translations[contextMsg.id]?.text || contextMsg.content || '').trim());
          const canEditCtx = isMineCtx && contextMsg.msgType === 'text';
          const hasTranslationCtx = Boolean(translations[contextMsg.id]);

          return (
            <div
              onClick={onCloseContext}
              className="fixed inset-0 z-[72] bg-black/74 flex flex-col items-center justify-center p-4 gap-3"
            >
              <div onClick={e => e.stopPropagation()} className="max-w-full">
                <TelegramReactionStrip onSelect={rId => onSelectReaction(contextMsg.id, rId)} lang={lang} />
              </div>

              <div
                onClick={e => e.stopPropagation()}
                className={`max-w-[85vw] sm:max-w-[380px] max-h-[28vh] overflow-y-auto px-4 py-2.5 text-[14.5px] leading-relaxed break-words shadow-2xl ${
                  isMineCtx ? 'rounded-[18px] rounded-ee-[5px] lm-msg-out' : 'rounded-[18px] rounded-es-[5px] lm-msg-in'
                }`}
              >
                {!isMineCtx && (
                  <div className="text-[11.5px] font-semibold text-[#60A5FA] mb-0.5">{contextMsg.displayName}</div>
                )}
                <div className="whitespace-pre-wrap">
                  {contextMsg.msgType === 'audio'
                    ? `🎤 ${contextMsg.transcript || 'رسالة صوتية'}`
                    : contextMsg.msgType === 'video'
                      ? '🎬 فيديو'
                      : contextMsg.msgType === 'video_note'
                        ? '🎥 رسالة فيديو دائرية'
                        : contextMsg.msgType === 'image' && !contextMsg.content.trim()
                          ? '🖼️ صورة'
                          : translations[contextMsg.id]?.text || contextMsg.content}
                </div>
                <div
                  className={`mt-1 text-[10.5px] font-mono-num text-end ${
                    isMineCtx ? 'text-white/80' : 'text-[#8E8E93]'
                  }`}
                >
                  {contextMsg.isEdited && 'معدّلة · '}
                  {formatClockTime(contextMsg.createdAt, lang)}
                </div>
              </div>

              <div
                onClick={e => e.stopPropagation()}
                className="w-full max-w-[268px] rounded-2xl bg-[#1E1F28]/98 border border-white/[0.08] overflow-hidden shadow-2xl"
              >
                {submenu === 'main' ? (
                  <div className="divide-y divide-white/[0.06] text-[14px] font-medium text-[#F1F1F2]">
                    <button
                      type="button"
                      onClick={() => {
                        const target = contextMsg;
                        onCloseContext();
                        onReply(target);
                      }}
                      className="w-full h-12 px-4 flex items-center justify-between hover:bg-white/[0.07] active:bg-white/[0.11] cursor-pointer transition-colors"
                    >
                      <span>{lang === 'en' ? 'Reply' : 'رد'}</span>
                      <CornerUpLeft className="w-[18px] h-[18px] text-[#9EB5CF]" strokeWidth={1.9} />
                    </button>

                    {canCopyCtx && (
                      <button
                        type="button"
                        onClick={() => {
                          const textToCopy =
                            contextMsg.msgType === 'audio'
                              ? (contextMsg.transcript || '').trim()
                              : (translations[contextMsg.id]?.text || contextMsg.content || '').trim();
                          onCopy(contextMsg, textToCopy);
                        }}
                        className="w-full h-12 px-4 flex items-center justify-between hover:bg-white/[0.07] active:bg-white/[0.11] cursor-pointer transition-colors"
                      >
                        <span>
                          {contextMsg.msgType === 'audio'
                            ? lang === 'en'
                              ? 'Copy Spoken Text'
                              : 'نسخ كلام الصوت'
                            : lang === 'en'
                              ? 'Copy'
                              : 'نسخ'}
                        </span>
                        <Copy className="w-[18px] h-[18px] text-[#9EB5CF]" strokeWidth={1.9} />
                      </button>
                    )}

                    {canTranslateCtx && (
                      <button
                        type="button"
                        onClick={() => setSubmenu('translate')}
                        className="w-full h-12 px-4 flex items-center justify-between hover:bg-white/[0.07] active:bg-white/[0.11] cursor-pointer transition-colors"
                      >
                        <span>
                          {hasTranslationCtx
                            ? lang === 'en'
                              ? 'Translation...'
                              : 'الترجمة...'
                            : lang === 'en'
                              ? 'Translate'
                              : 'ترجمة'}
                        </span>
                        <Languages className="w-[18px] h-[18px] text-[#38BDF8]" strokeWidth={1.9} />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        const target = contextMsg;
                        onCloseContext();
                        onAskAi(target);
                      }}
                      className="w-full h-12 px-4 flex items-center justify-between hover:bg-white/[0.07] active:bg-white/[0.11] cursor-pointer transition-colors"
                    >
                      <span className="text-[#C4B5FD]">{lang === 'en' ? 'Ask LM AI' : 'اسأل LM AI'}</span>
                      <Sparkles className="w-[18px] h-[18px] text-[#A78BFA]" strokeWidth={1.9} />
                    </button>

                    {activeConv && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = contextMsg;
                          const convId = activeConv.id;
                          onCloseContext();
                          onPinMessage(convId, target.id);
                        }}
                        className="w-full h-12 px-4 flex items-center justify-between hover:bg-white/[0.07] active:bg-white/[0.11] cursor-pointer transition-colors"
                      >
                        <span>{lang === 'en' ? 'Pin message' : 'تثبيت الرسالة'}</span>
                        <Pin2026Icon active={Boolean(activeConv.pinnedMessage)} size={18} />
                      </button>
                    )}

                    {canEditCtx && (
                      <button
                        type="button"
                        onClick={() => onEditMessage(contextMsg)}
                        className="w-full h-12 px-4 flex items-center justify-between hover:bg-white/[0.07] active:bg-white/[0.11] cursor-pointer transition-colors"
                      >
                        <span>{lang === 'en' ? 'Edit' : 'تعديل'}</span>
                        <Pencil className="w-[18px] h-[18px] text-[#FE2C55]" strokeWidth={1.9} />
                      </button>
                    )}

                    {isMineCtx && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = contextMsg;
                          onCloseContext();
                          onRequestDelete(target);
                        }}
                        className="w-full h-12 px-4 flex items-center justify-between text-[#FF595A] hover:bg-[#FF595A]/12 active:bg-[#FF595A]/18 cursor-pointer transition-colors"
                      >
                        <span>{lang === 'en' ? 'Delete' : 'حذف'}</span>
                        <Trash2 className="w-[18px] h-[18px] text-[#FF595A]" strokeWidth={1.9} />
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col max-h-[300px]">
                    <div className="h-11 px-3 border-b border-white/[0.08] flex items-center justify-between shrink-0">
                      <button
                        type="button"
                        onClick={() => setSubmenu('main')}
                        className="flex items-center gap-1 text-xs font-semibold text-[#38BDF8] hover:text-white cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                        <span>{lang === 'en' ? 'Back' : 'رجوع'}</span>
                      </button>
                      <span className="text-xs font-bold text-white">
                        {lang === 'en' ? 'Translate to' : 'ترجمة إلى'}
                      </span>
                      <span className="w-10" />
                    </div>

                    {hasTranslationCtx && (
                      <button
                        type="button"
                        onClick={() => {
                          onClearTranslation(contextMsg.id);
                          onCloseContext();
                        }}
                        className="w-full h-10 px-4 border-b border-white/[0.08] text-xs font-semibold text-[#FF595A] hover:bg-white/[0.06] text-start cursor-pointer"
                      >
                        {lang === 'en' ? 'Show original text' : 'إظهار النص الأصلي'}
                      </button>
                    )}

                    <div className="overflow-y-auto divide-y divide-white/[0.05]">
                      {WORLD_LANGUAGES.map(l => (
                        <button
                          key={l.code}
                          type="button"
                          onClick={() => onTranslate(contextMsg, l.code, l.label)}
                          className="w-full h-10 px-4 text-start text-[13.5px] text-[#E4E4E7] hover:bg-white/[0.08] hover:text-white flex items-center justify-between cursor-pointer transition-colors"
                        >
                          <span>{l.label}</span>
                          {translations[contextMsg.id]?.langLabel === l.label && (
                            <Check className="w-4 h-4 text-[#25F4EE]" strokeWidth={2.4} />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

      {deleteConfirmMsg && (
        <div
          onClick={onCloseDeleteConfirm}
          className="fixed inset-0 z-[75] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-[320px] rounded-2xl bg-[#1E1F28] border border-white/[0.09] p-5 space-y-4 shadow-2xl"
          >
            <div className="space-y-1.5">
              <h3 className="text-[16px] font-bold text-white">
                {lang === 'en' ? 'Delete message?' : 'حذف الرسالة؟'}
              </h3>
              <p className="text-[13px] text-[#9EB5CF] leading-relaxed">
                {lang === 'en'
                  ? 'Are you sure you want to permanently delete this message?'
                  : 'هل أنت متأكد أنك تريد حذف هذه الرسالة نهائيًا من المحادثة؟'}
              </p>
              {deleteConfirmMsg.content?.trim() && (
                <div className="mt-2 px-3 py-2 rounded-xl bg-black/25 text-xs text-[#D4D4D8] line-clamp-2">
                  {deleteConfirmMsg.content}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onCloseDeleteConfirm}
                className="h-9 px-4 rounded-xl hover:bg-white/[0.08] text-[13px] font-semibold text-[#9EB5CF] hover:text-white cursor-pointer transition-colors"
              >
                {lang === 'en' ? 'Cancel' : 'إلغاء'}
              </button>
              <button
                type="button"
                onClick={() => onConfirmDelete(deleteConfirmMsg.id)}
                className="h-9 px-4 rounded-xl bg-[#FF595A]/15 hover:bg-[#FF595A]/25 text-[13px] font-bold text-[#FF595A] cursor-pointer transition-colors"
              >
                {lang === 'en' ? 'Delete' : 'حذف'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
});
