import React from 'react';
import { ExternalLink } from 'lucide-react';
import { ChromeArrowButton } from '../shared/HardwareUI';
import { CloseOrbButton, StudioModalOverlay } from '../shared/ModalChrome2026';
import type { AiCompanyDef } from './AiProvidersCatalog';

interface AiSetupModalProps {
  setupCompany: AiCompanyDef | null;
  apiKeyDraft: string;
  setupFeedback: string;
  onApiKeyDraftChange: (v: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export function AiSetupModal({
  setupCompany,
  apiKeyDraft,
  setupFeedback,
  onApiKeyDraftChange,
  onSubmit,
  onClose,
}: AiSetupModalProps) {
  if (!setupCompany) return null;

  return (
    <StudioModalOverlay onClose={onClose}>
      <form onSubmit={onSubmit} className="p-5 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
            {setupCompany.renderLogo(20)}
            <span>ربط {setupCompany.name}</span>
          </div>
          <CloseOrbButton onClick={onClose} />
        </div>

        <ol className="space-y-2 text-xs text-[#D4D4D8] list-decimal list-inside leading-relaxed">
          {setupCompany.steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>

        <a
          href={setupCompany.keyUrl}
          target="_blank"
          rel="noreferrer"
          className="w-full py-2.5 px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs text-white flex items-center justify-between transition-colors"
        >
          <span dir="ltr" className="font-mono-num truncate">{setupCompany.keyUrl}</span>
          <ExternalLink className="w-3.5 h-3.5 shrink-0 ms-2" />
        </a>

        <div className="flex items-center gap-2">
          <input
            type={setupCompany.id === 'ollama' ? 'text' : 'password'}
            dir="ltr"
            value={apiKeyDraft}
            onChange={e => onApiKeyDraftChange(e.target.value)}
            placeholder={setupCompany.placeholder}
            className="flex-1 h-11 rounded-full bg-[#121212] border border-white/[0.12] px-4 text-xs font-mono-num text-white placeholder:text-[#585860] outline-none focus:border-white/30"
          />
          <ChromeArrowButton type="submit" disabled={!apiKeyDraft.trim()} size={42} />
        </div>

        {setupFeedback && <div className="text-xs text-[#22C55E] px-2">{setupFeedback}</div>}
      </form>
    </StudioModalOverlay>
  );
}
