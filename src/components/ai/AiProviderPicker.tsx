import React from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, KeyRound, RefreshCw, Search } from 'lucide-react';
import type { Lang } from '../../types';
import { AI_COMPANIES, type AiCompanyDef, type AiCompanyModel, shortenModelLabel } from './AiProvidersCatalog';

interface AiProviderPickerProps {
  lang: Lang;
  pickerOpen: boolean;
  activeCompany: AiCompanyDef;
  activeModel: AiCompanyModel;
  browsingCompany: AiCompanyDef | null;
  selectedCompanyId: string;
  selectedModelId: string;
  modelSearch: string;
  liveModelsByCompany: Record<string, AiCompanyModel[]>;
  liveLoadingCompany: string | null;
  providerStatus: Record<string, boolean>;
  onTogglePicker: () => void;
  onSelectBrowsingCompany: (comp: AiCompanyDef | null) => void;
  onModelSearchChange: (q: string) => void;
  onRefreshModels: (companyId: string) => void;
  onOpenSetup: (comp: AiCompanyDef) => void;
  onSelectModel: (companyId: string, modelId: string) => void;
}

export function AiProviderPicker({
  lang,
  pickerOpen,
  activeCompany,
  activeModel,
  browsingCompany,
  selectedCompanyId,
  selectedModelId,
  modelSearch,
  liveModelsByCompany,
  liveLoadingCompany,
  providerStatus,
  onTogglePicker,
  onSelectBrowsingCompany,
  onModelSearchChange,
  onRefreshModels,
  onOpenSetup,
  onSelectModel,
}: AiProviderPickerProps) {
  const browsingListRaw = browsingCompany ? liveModelsByCompany[browsingCompany.id] || browsingCompany.models : [];
  const browsingListFiltered = modelSearch.trim()
    ? browsingListRaw.filter(
        m =>
          m.label.toLowerCase().includes(modelSearch.toLowerCase()) ||
          m.id.toLowerCase().includes(modelSearch.toLowerCase())
      )
    : browsingListRaw;

  return (
    <div className="relative pointer-events-auto">
      <button
        type="button"
        onClick={onTogglePicker}
        className="h-10 px-3.5 rounded-full bg-[#181922]/78 hover:bg-[#222430]/90 backdrop-blur-xl text-xs font-medium text-[#F2F2F5] flex items-center gap-2 cursor-pointer transition-colors"
      >
        <span className="flex items-center justify-center shrink-0">{activeCompany.renderLogo(17)}</span>
        <span className="font-semibold text-white">{shortenModelLabel(activeModel.label)}</span>
        <ChevronDown className="w-3.5 h-3.5 text-[#8E8E93]" />
      </button>

      {pickerOpen && (
        <div className="absolute top-12 start-0 w-[305px] sm:w-[330px] max-h-[68vh] overflow-y-auto rounded-2xl bg-[#131319]/96 backdrop-blur-2xl border border-white/[0.13] p-2 shadow-2xl z-40">
          {!browsingCompany ? (
            <div className="space-y-0.5">
              <div className="px-2.5 py-1.5 text-[11px] text-[#7A7A85] flex items-center justify-between">
                <span>اختر الشركة</span>
                <span className="font-mono-num">{AI_COMPANIES.length}</span>
              </div>

              {AI_COMPANIES.map(comp => {
                const configured = Boolean(providerStatus[comp.id]);
                const isCurrent = comp.id === selectedCompanyId;
                const count = (liveModelsByCompany[comp.id] || comp.models).length;
                return (
                  <div
                    key={comp.id}
                    className={`rounded-xl px-2 py-2 flex items-center justify-between gap-2 transition-colors ${
                      isCurrent ? 'bg-white/[0.09]' : 'hover:bg-white/[0.05]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectBrowsingCompany(comp)}
                      className="flex-1 flex items-center gap-2.5 text-start cursor-pointer min-w-0"
                    >
                      <span className="w-7 h-7 rounded-lg bg-white/[0.05] flex items-center justify-center shrink-0">
                        {comp.renderLogo(17)}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white flex items-center gap-1.5 truncate">
                          <span>{comp.name}</span>
                          {configured && <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] shrink-0" />}
                        </div>
                        <div className="text-[10px] text-[#7A7A85]">{count} نموذج</div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenSetup(comp)}
                        className={`px-2 py-1 rounded-full text-[10.5px] flex items-center gap-1 cursor-pointer transition-colors ${
                          configured
                            ? 'bg-white/[0.07] text-[#C4C4CC] hover:bg-white hover:text-black'
                            : 'bg-white/[0.11] text-white hover:bg-white hover:text-black'
                        }`}
                      >
                        <KeyRound className="w-2.5 h-2.5" />
                        <span>{configured ? 'تعديل' : 'مفتاح'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onSelectBrowsingCompany(comp)}
                        className="w-6 h-6 rounded-full hover:bg-white/[0.08] text-[#7A7A85] hover:text-white flex items-center justify-center cursor-pointer"
                      >
                        {lang === 'ar' ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="px-2 py-1.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectBrowsingCompany(null)}
                  className="text-xs text-[#A1A1AA] hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  {lang === 'ar' ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
                  <span>الشركات</span>
                </button>

                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  {browsingCompany.renderLogo(15)}
                  <span>{browsingCompany.name}</span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onRefreshModels(browsingCompany.id)}
                    title="تحديث النماذج الآن"
                    className="w-6 h-6 rounded-full hover:bg-white/[0.08] text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${liveLoadingCompany === browsingCompany.id ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenSetup(browsingCompany)}
                    className="w-6 h-6 rounded-full hover:bg-white/[0.08] text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <KeyRound className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {browsingListRaw.length > 6 && (
                <div className="px-1.5">
                  <div className="h-8 rounded-xl bg-[#121212] border border-white/[0.08] px-2.5 flex items-center gap-1.5">
                    <Search className="w-3 h-3 text-[#7A7A85]" />
                    <input
                      value={modelSearch}
                      onChange={e => onModelSearchChange(e.target.value)}
                      placeholder="بحث في النماذج..."
                      className="flex-1 bg-transparent text-[11.5px] text-white placeholder:text-[#585860] outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="max-h-[44vh] overflow-y-auto space-y-0.5">
                {browsingListFiltered.map(m => {
                  const active = selectedCompanyId === browsingCompany.id && selectedModelId === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onSelectModel(browsingCompany.id, m.id)}
                      className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                        active ? 'bg-white text-black font-semibold' : 'text-[#E4E4E7] hover:bg-white/[0.06]'
                      }`}
                    >
                      <span className="truncate">{m.label}</span>
                      {m.tag && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-mono-num shrink-0 ${
                            active ? 'bg-black/15 text-black' : 'bg-white/[0.07] text-[#9E9EA8]'
                          }`}
                        >
                          {m.tag}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
