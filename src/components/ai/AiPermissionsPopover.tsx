import React from 'react';
import { ShieldCheck } from 'lucide-react';

export interface AiPermissionState {
  autoExecuteActions: boolean;
  allowChatSearch: boolean;
  allowSendMessages: boolean;
  allowPostSocial: boolean;
  allowComment: boolean;
  allowAgentControl: boolean;
}

interface AiPermissionsPopoverProps {
  open: boolean;
  permissions: AiPermissionState;
  onToggle: (key: keyof AiPermissionState) => void;
}

const PERMISSION_ITEMS: Array<[keyof AiPermissionState, string]> = [
  ['autoExecuteActions', 'تنفيذ الأوامر فورًا بدون زر تأكيد'],
  ['allowChatSearch', 'البحث داخل دردشاتك الخاصة'],
  ['allowSendMessages', 'إرسال رسائل الدردشة باسمك'],
  ['allowComment', 'التعليق على المنشورات باسمك'],
  ['allowPostSocial', 'نشر منشورات المجتمع باسمك'],
  ['allowAgentControl', 'إدارة وتوليد الوكلاء المستقلين'],
];

export function AiPermissionsPopover({ open, permissions, onToggle }: AiPermissionsPopoverProps) {
  if (!open) return null;
  return (
    <div
      onClick={e => e.stopPropagation()}
      className="absolute top-16 end-4 z-40 w-[290px] rounded-2xl bg-[#131319]/96 backdrop-blur-2xl border border-white/[0.13] p-3 shadow-2xl space-y-2.5"
    >
      <div className="flex items-center justify-between text-xs pb-1.5 border-b border-white/[0.08]">
        <span className="font-semibold text-white flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#25F4EE]" />
          <span>صلاحيات LM AI</span>
        </span>
        <span className="text-[10.5px] text-[#8E8E93]">بحسابك فقط</span>
      </div>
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
  );
}
