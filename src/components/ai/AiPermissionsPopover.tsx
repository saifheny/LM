import React, { useState } from 'react';
import { Brain, ShieldCheck, Trash2 } from 'lucide-react';

export interface AiPermissionState {
  autoExecuteActions: boolean;
  allowChatSearch: boolean;
  allowSendMessages: boolean;
  allowPostSocial: boolean;
  allowComment: boolean;
  allowAgentControl: boolean;
}

export interface AgentMemoryItem {
  id: string;
  agentId: string;
  agentName: string;
  kind: string;
  memoryText: string;
  importance: number;
  createdAt: string;
}

interface AiPermissionsPopoverProps {
  open: boolean;
  permissions: AiPermissionState;
  memories: AgentMemoryItem[];
  memoriesLoading?: boolean;
  onToggle: (key: keyof AiPermissionState) => void;
  onDeleteMemory: (memoryId: string) => void;
}

const PERMISSION_ITEMS: Array<[keyof AiPermissionState, string]> = [
  ['autoExecuteActions', 'تنفيذ الأوامر فورًا بدون زر تأكيد'],
  ['allowChatSearch', 'البحث داخل دردشاتك الخاصة'],
  ['allowSendMessages', 'إرسال رسائل الدردشة باسمك'],
  ['allowComment', 'التعليق على المنشورات باسمك'],
  ['allowPostSocial', 'نشر منشورات المجتمع باسمك'],
  ['allowAgentControl', 'إدارة وتوليد الوكلاء المستقلين'],
];

export function AiPermissionsPopover({
  open,
  permissions,
  memories,
  memoriesLoading,
  onToggle,
  onDeleteMemory,
}: AiPermissionsPopoverProps) {
  const [tab, setTab] = useState<'perms' | 'memory'>('perms');
  if (!open) return null;

  return (
    <div
      onClick={e => e.stopPropagation()}
      className="absolute top-16 end-4 z-40 w-[305px] rounded-2xl bg-[#131319]/96 backdrop-blur-2xl border border-white/[0.13] p-3 shadow-2xl space-y-2.5"
    >
      <div className="flex items-center justify-between gap-1.5 pb-2 border-b border-white/[0.08]">
        <button
          type="button"
          onClick={() => setTab('perms')}
          className={`flex-1 py-1.5 px-2 rounded-xl text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
            tab === 'perms' ? 'bg-white/[0.12] text-white' : 'text-[#8E8E93] hover:text-white'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5 text-[#25F4EE]" />
          <span>الصلاحيات</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('memory')}
          className={`flex-1 py-1.5 px-2 rounded-xl text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
            tab === 'memory' ? 'bg-white/[0.12] text-white' : 'text-[#8E8E93] hover:text-white'
          }`}
        >
          <Brain className="w-3.5 h-3.5 text-[#C084FC]" />
          <span>الذاكرة ({memories.length})</span>
        </button>
      </div>

      {tab === 'perms' ? (
        <div className="space-y-1">
          {PERMISSION_ITEMS.map(([k, label]) => {
            const on = permissions[k];
            return (
              <button
                key={k}
                type="button"
                onClick={() => onToggle(k)}
                className="w-full flex items-center justify-between gap-2 text-start text-[12px] py-1 px-1.5 rounded-xl hover:bg-white/[0.05] cursor-pointer transition-colors"
              >
                <span className={on ? 'text-white' : 'text-[#8E8E93]'}>{label}</span>
                <span className={`w-8 h-4.5 rounded-full relative transition-colors shrink-0 ${on ? 'bg-[#25F4EE]/85' : 'bg-white/[0.14]'}`}>
                  <span
                    className={`absolute top-0.5 w-3.5 h-3.5 rounded-full bg-[#121216] transition-all ${
                      on ? 'start-4' : 'start-0.5'
                    }`}
                  />
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="max-h-[260px] overflow-y-auto space-y-1.5">
          {memoriesLoading ? (
            <div className="py-6 text-center text-[11.5px] text-[#8E8E93]">جارٍ استرجاع الذاكرة...</div>
          ) : memories.length === 0 ? (
            <div className="py-6 px-2 text-center text-[11.5px] text-[#8E8E93] leading-relaxed">
              لا توجد حقائق أو وعود مسجلة في الذاكرة طويلة المدى بعد؛ تتشكل تلقائيًا أثناء محادثاتك مع الشخصيات.
            </div>
          ) : (
            memories.map(m => (
              <div
                key={m.id}
                className="rounded-xl bg-white/[0.04] border border-white/[0.06] px-2.5 py-2 flex items-start justify-between gap-2 text-start"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[10.5px] font-bold text-[#C084FC] flex items-center gap-1.5">
                    <span className="truncate">{m.agentName}</span>
                    <span className="text-[#7A7A85] font-normal">· {m.kind}</span>
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-[#E4E4E7] leading-snug">{m.memoryText}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteMemory(m.id)}
                  title="مسح هذه المعلومة"
                  className="w-6 h-6 rounded-full hover:bg-[#FE2C55]/20 text-[#7A7A85] hover:text-[#FDA4AF] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
