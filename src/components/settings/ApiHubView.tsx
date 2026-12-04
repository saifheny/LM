import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  Radio,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Lang } from '../../types';
import { AI_COMPANIES, AiCompanyDef } from '../ai/AiProvidersCatalog';
import { apiGet, apiPost } from '../../lib/api';

interface ApiHubViewProps {
  lang: Lang;
}

export function ApiHubView({ lang }: ApiHubViewProps) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [statusMap, setStatusMap] = useState<Record<string, boolean>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showKeyInput, setShowKeyInput] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<Record<string, { ok: boolean; detail: string; latencyMs?: number }>>({});

  async function refreshProviders() {
    try {
      const res = await apiGet<{ ok: boolean; providers: Record<string, string | boolean> }>('/api/providers');
      const p = res.providers || {};
      const init: Record<string, string> = {};
      const nextStatus: Record<string, boolean> = {};
      for (const comp of AI_COMPANIES) {
        nextStatus[comp.id] = Boolean(p[comp.statusField]);
        if (comp.id === 'ollama') {
          init[comp.configField] = String(p.ollamaUrl || 'http://localhost:11434');
        } else {
          const maskedKey = `${comp.id}Masked`;
          if (p[maskedKey]) init[comp.configField] = String(p[maskedKey]);
        }
      }
      setValues(init);
      setStatusMap(nextStatus);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    refreshProviders();
  }, []);

  async function handleSave(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await apiPost('/api/providers', values);
      await refreshProviders();
      setSavedBanner(true);
      setTimeout(() => setSavedBanner(false), 2600);
    } finally {
      setSaving(false);
    }
  }

  async function handleTestProvider(comp: AiCompanyDef) {
    setTestingId(comp.id);
    try {
      // Persist current non-masked edits before testing so test checks the live value immediately
      const currentVal = values[comp.configField] || '';
      if (currentVal && !currentVal.includes('••••')) {
        await apiPost('/api/providers', { [comp.configField]: currentVal });
        await refreshProviders();
      }
      const res = await apiPost<{ ok: boolean; detail: string; latencyMs?: number }>('/api/providers/test', {
        target: comp.id,
      });
      setTestResult(prev => ({ ...prev, [comp.id]: res }));
    } catch (err) {
      setTestResult(prev => ({
        ...prev,
        [comp.id]: { ok: false, detail: err instanceof Error ? err.message : 'تعذر اختبار الاتصال' },
      }));
    } finally {
      setTestingId(null);
    }
  }

  const activeCompany = selectedId ? AI_COMPANIES.find(c => c.id === selectedId) || null : null;

  // =========================================================================
  // FULL DEDICATED PROVIDER SETUP PAGE (No Boxes — Clean Step-by-Step Guide!)
  // =========================================================================
  if (activeCompany) {
    const isConnected = statusMap[activeCompany.id];
    const isReveal = Boolean(showKeyInput[activeCompany.id]) || activeCompany.id === 'ollama';
    const currentTest = testResult[activeCompany.id];
    const val = values[activeCompany.configField] || '';

    return (
      <div className="min-h-full w-full lm-surface-canvas text-[#F2F2F5] transition-colors duration-300">
        <div className="max-w-[740px] mx-auto px-5 pb-24">
          <header
            style={{ paddingTop: 'max(14px, calc(env(safe-area-inset-top) + 6px))' }}
            className="pointer-events-none pb-5 flex items-center justify-between gap-3 sticky top-0 bg-gradient-to-b from-[var(--lm-bg)] via-[color-mix(in_srgb,var(--lm-bg)_78%,transparent)] to-transparent z-20"
          >
            <div className="pointer-events-auto flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                title={lang === 'en' ? 'Back' : 'رجوع'}
                className="lm-blend-nav-btn w-9 h-9 flex items-center justify-center cursor-pointer shrink-0"
              >
                {lang === 'ar' ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />}
              </button>
              <div className="flex items-center gap-2.5 min-w-0 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
                <span className="shrink-0">{activeCompany.renderLogo(24)}</span>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-white truncate">{activeCompany.name}</h2>
                  <div className="text-[11px] text-[#8E8E93] flex items-center gap-1.5">
                    {isConnected ? (
                      <span className="text-[#34D399] font-medium">متصل ومحفوظ مشفّرًا (AES-256)</span>
                    ) : (
                      <span>{activeCompany.category === 'local' ? 'تشغيل محلي / مفتوح المصدر' : 'مزود سحابي'}</span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave()}
              className="pointer-events-auto h-9 px-4 rounded-full bg-[#25F4EE] hover:bg-[#1ee4de] text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors shrink-0 shadow-lg"
            >
              <Check className="w-4 h-4" strokeWidth={2.5} />
              <span>{saving ? 'جارٍ الحفظ...' : 'حفظ'}</span>
            </button>
          </header>

          <div className="py-6 space-y-7">
            {savedBanner && (
              <div className="flex items-center gap-2 text-xs font-semibold text-[#34D399]">
                <ShieldCheck className="w-4 h-4" />
                <span>تم حفظ وتشفير المفتاح بنجاح على الخادم المحلي.</span>
              </div>
            )}

            {/* Open Typographic Overview */}
            <section className="space-y-2 border-b border-white/[0.07] pb-5">
              <p className="text-sm text-[#E4E4E7] leading-relaxed">{activeCompany.summaryAr}</p>
              <div className="inline-flex items-center gap-1.5 text-xs text-[#25F4EE] font-medium">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{activeCompany.freeTierAr}</span>
              </div>
            </section>

            {/* Step-by-step Instructions (Frameless Open Numbered List) */}
            <section className="space-y-3 border-b border-white/[0.07] pb-6">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
                  خطوات الحصول على المفتاح والتفعيل
                </h3>
                <a
                  href={activeCompany.keyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#38BDF8] hover:underline"
                >
                  <span>فتح {activeCompany.consoleLabel}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <ol className="space-y-2.5">
                {activeCompany.steps.map((step, i) => (
                  <li key={i} className="flex items-start gap-3 text-[13px] text-[#D4D4D8] leading-relaxed">
                    <span className="w-5 h-5 rounded-full bg-white/[0.08] text-white text-[11px] font-mono-num font-bold flex items-center justify-center shrink-0 mt-0.5">
                      {i + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </section>

            {/* Open Encrypted Key Entry + Live Test */}
            <section className="space-y-3 border-b border-white/[0.07] pb-6">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#D4D4D8] flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#34D399]" />
                  <span>{activeCompany.id === 'ollama' ? 'رابط الخادم المحلي' : 'مفتاح الـ API (يُشفّر AES-256-GCM)'}</span>
                </label>
              </div>

              <div className="flex items-center gap-2 border-b border-white/[0.2] focus-within:border-[#25F4EE] pb-2 transition-colors">
                <input
                  type={isReveal ? 'text' : 'password'}
                  dir="ltr"
                  value={val}
                  onChange={e =>
                    setValues(prev => ({
                      ...prev,
                      [activeCompany.configField]: e.target.value,
                    }))
                  }
                  placeholder={activeCompany.placeholder}
                  className="flex-1 bg-transparent text-sm font-mono-num text-white placeholder:text-[#585860] outline-none"
                />
                {activeCompany.id !== 'ollama' && (
                  <button
                    type="button"
                    onClick={() => setShowKeyInput(prev => ({ ...prev, [activeCompany.id]: !isReveal }))}
                    className="w-8 h-8 rounded-full hover:bg-white/[0.08] text-[#8E8E93] hover:text-white flex items-center justify-center cursor-pointer"
                    title={isReveal ? 'إخفاء' : 'إظهار'}
                  >
                    {isReveal ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2.5 flex-wrap pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave()}
                  className="h-9 px-5 rounded-full bg-white hover:bg-[#E4E4E7] text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>حفظ وتشفير</span>
                </button>

                <button
                  type="button"
                  disabled={testingId === activeCompany.id}
                  onClick={() => handleTestProvider(activeCompany)}
                  className="h-9 px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Radio className={`w-3.5 h-3.5 ${testingId === activeCompany.id ? 'animate-pulse text-[#25F4EE]' : 'text-[#25F4EE]'}`} />
                  <span>{testingId === activeCompany.id ? 'جارٍ الاختبار...' : 'اختبار الاتصال'}</span>
                </button>
              </div>

              {currentTest && (
                <div className={`text-xs font-medium pt-1 ${currentTest.ok ? 'text-[#34D399]' : 'text-[#FB7185]'}`}>
                  {currentTest.ok ? '✓ ' : '✕ '}
                  {currentTest.detail}
                  {typeof currentTest.latencyMs === 'number' ? ` (${currentTest.latencyMs}ms)` : ''}
                </div>
              )}
            </section>

            {/* Supported Models Preview */}
            <section className="space-y-2.5">
              <div className="text-xs font-semibold text-[#8E8E93]">النماذج المتاحة عبر هذا المزود</div>
              <div className="flex items-center gap-2 flex-wrap">
                {activeCompany.models.map(m => (
                  <span
                    key={m.id}
                    className="px-3 py-1 rounded-full bg-white/[0.05] text-xs text-[#E4E4E7] inline-flex items-center gap-1.5"
                  >
                    <span>{m.label}</span>
                    {m.tag && <span className="text-[10px] text-[#25F4EE] font-mono-num">{m.tag}</span>}
                  </span>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // OPEN FRAMELESS API HUB DIRECTORY (Zero Heavy Containers, Clear Save Button)
  // =========================================================================
  const cloudProviders = AI_COMPANIES.filter(c => c.category === 'cloud');
  const localProviders = AI_COMPANIES.filter(c => c.category === 'local');

  const renderProviderRow = (comp: AiCompanyDef) => {
    const isConnected = statusMap[comp.id];
    const hasDraftInput = Boolean(values[comp.configField]?.trim());

    return (
      <div
        key={comp.id}
        className="py-4 flex items-center justify-between gap-3 group"
      >
        <div
          onClick={() => setSelectedId(comp.id)}
          className="flex items-center gap-3.5 min-w-0 flex-1 cursor-pointer"
        >
          <span className="w-9 h-9 rounded-full bg-white/[0.04] flex items-center justify-center shrink-0">
            {comp.renderLogo(20)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold text-white group-hover:text-[#25F4EE] transition-colors truncate">
                {comp.name}
              </span>
              {isConnected ? (
                <span className="text-[10.5px] font-semibold text-[#34D399]">● متصل ومشفّر</span>
              ) : hasDraftInput ? (
                <span className="text-[10.5px] font-medium text-[#FBBF24]">● مسودة غير محفوظة</span>
              ) : null}
            </div>
            <p className="text-[12px] text-[#8E8E93] line-clamp-1 mt-0.5">{comp.summaryAr}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSelectedId(comp.id)}
          className="px-3.5 py-1.5 rounded-full bg-white/[0.07] hover:bg-white hover:text-black text-[11.5px] font-semibold text-white shrink-0 inline-flex items-center gap-1 cursor-pointer transition-colors"
        >
          <span>{isConnected ? 'تعديل / فحص' : 'إعداد المفتاح'}</span>
          {lang === 'ar' ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>
      </div>
    );
  };

  return (
    <div className="min-h-full w-full lm-surface-canvas text-[#F2F2F5] transition-colors duration-300">
      <form onSubmit={handleSave} className="max-w-[740px] mx-auto px-5 pb-24">
        <header
          style={{ paddingTop: 'max(14px, calc(env(safe-area-inset-top) + 6px))' }}
          className="pointer-events-none pb-6 flex items-center justify-between gap-4 sticky top-0 bg-gradient-to-b from-[var(--lm-bg)] via-[color-mix(in_srgb,var(--lm-bg)_78%,transparent)] to-transparent z-20"
        >
          <div className="pointer-events-auto drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
            <h1 className="text-lg font-bold text-white flex items-center gap-2">
              <span>API Hub</span>
              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#34D399]">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>تشفير AES-256</span>
              </span>
            </h1>
            <p className="text-xs text-[#8E8E93] mt-0.5">
              {lang === 'ar'
                ? 'اربط مفاتيح الذكاء الاصطناعي أو الأدوات المحلية المجانية واضغط على أي مزود لشرح الإعداد كاملًا.'
                : 'Connect global cloud AI keys or local open-source engines safely.'}
            </p>
          </div>

          <div className="pointer-events-auto flex items-center gap-2.5 shrink-0">
            {savedBanner && (
              <span className="text-xs text-[#34D399] font-semibold flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                <span>تم الحفظ</span>
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              title="حفظ الإعدادات"
              className="h-9 px-4 rounded-full bg-[#25F4EE] hover:bg-[#1ee4de] text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors shadow-lg"
            >
              <Check className="w-4 h-4" strokeWidth={2.5} />
              <span>{saving ? 'جارٍ الحفظ...' : 'حفظ'}</span>
            </button>
          </div>
        </header>

        <div className="pt-5 space-y-6">
          <section>
            <div className="text-[11px] font-bold tracking-wider uppercase text-[#7A7A85] pb-1">
              الأدوات المحلية والمجانية مفتوحة المصدر
            </div>
            <div className="divide-y divide-white/[0.06]">{localProviders.map(renderProviderRow)}</div>
          </section>

          <section>
            <div className="text-[11px] font-bold tracking-wider uppercase text-[#7A7A85] pb-1">
              الشركات السحابية العالمية
            </div>
            <div className="divide-y divide-white/[0.06]">{cloudProviders.map(renderProviderRow)}</div>
          </section>
        </div>
      </form>
    </div>
  );
}
