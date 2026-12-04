import React from 'react';
import { Plus, Search } from 'lucide-react';
import { QuickRemovePill } from '../shared/ActionOrb2026';
import { Pin2026ProIcon } from '../shared/Icons2026Pro';
import { AI_COMPANIES } from './AiProvidersCatalog';

export interface AiSessionRow {
  id: string;
  title: string;
  company_id: string;
  model_id: string;
  updated_at: string;
}

interface AiHistoryDrawerProps {
  open: boolean;
  sessions: AiSessionRow[];
  activeSessionId: string | null;
  historySearch: string;
  pinnedSessionIds: string[];
  onSearchChange: (q: string) => void;
  onNewChat: () => void;
  onSelectSession: (sess: AiSessionRow) => void;
  onTogglePinSession: (id: string, e: React.MouseEvent) => void;
  onDeleteSession: (id: string) => void;
}

export function AiHistoryDrawer({
  open,
  sessions,
  activeSessionId,
  historySearch,
  pinnedSessionIds,
  onSearchChange,
  onNewChat,
  onSelectSession,
  onTogglePinSession,
  onDeleteSession,
}: AiHistoryDrawerProps) {
  if (!open) return null;

  const q = historySearch.trim().toLowerCase();
  const filtered = (q ? sessions.filter(s => s.title.toLowerCase().includes(q)) : sessions)
    .slice()
    .sort((a, b) => {
      const ap = pinnedSessionIds.includes(a.id) ? 1 : 0;
      const bp = pinnedSessionIds.includes(b.id) ? 1 : 0;
      return bp - ap;
    });

  return (
    <div
      onClick={e => e.stopPropagation()}
      className="absolute top-16 end-4 z-40 w-[290px] max-h-[65vh] rounded-2xl bg-[#131319]/96 backdrop-blur-2xl border border-white/[0.13] overflow-hidden shadow-2xl flex flex-col"
    >
      <div className="px-3.5 py-2.5 border-b border-white/[0.08] flex items-center justify-between text-xs">
        <span className="font-semibold text-white">المحادثات السابقة</span>
        <button
          type="button"
          onClick={onNewChat}
          className="text-[11px] text-[#A1A1AA] hover:text-white flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-3 h-3" />
          <span>محادثة جديدة</span>
        </button>
      </div>

      {sessions.length > 0 && (
        <div className="px-2.5 py-2 border-b border-white/[0.06]">
          <div className="h-8 rounded-xl bg-black/40 border border-white/[0.08] px-2.5 flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5 text-[#7A7A85] shrink-0" />
            <input
              value={historySearch}
              onChange={e => onSearchChange(e.target.value)}
              placeholder="بحث في المحادثات..."
              className="flex-1 bg-transparent text-[11.5px] text-white placeholder:text-[#666672] outline-none"
            />
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
        {filtered.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-[#7A7A85]">
            {sessions.length === 0 ? 'لا توجد محادثات محفوظة بعد' : 'لا توجد نتائج مطابقة'}
          </div>
        ) : (
          filtered.map(s => {
            const comp = AI_COMPANIES.find(c => c.id === s.company_id) || AI_COMPANIES[0];
            const active = s.id === activeSessionId;
            const isPinned = pinnedSessionIds.includes(s.id);
            return (
              <div
                key={s.id}
                onClick={() => onSelectSession(s)}
                className={`px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  active ? 'bg-white/[0.09]' : 'hover:bg-white/[0.05]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="shrink-0">{comp.renderLogo(14)}</span>
                  <span className="text-xs text-[#F2F2F5] truncate">{s.title}</span>
                </div>
                <div onClick={e => e.stopPropagation()} className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={e => onTogglePinSession(s.id, e)}
                    title={isPinned ? 'إلغاء التثبيت' : 'تثبيت المحادثة'}
                    className={`w-6 h-6 flex items-center justify-center cursor-pointer transition-opacity ${
                      isPinned
                        ? 'text-[#67FFF9] opacity-100'
                        : 'text-[#7A7A85] hover:text-white opacity-70 hover:opacity-100'
                    }`}
                  >
                    <Pin2026ProIcon active={isPinned} size={15} />
                  </button>
                  <QuickRemovePill iconOnly onRemove={() => onDeleteSession(s.id)} />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
