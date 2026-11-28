import React from 'react';

export interface AiCompanyModel {
  id: string;
  label: string;
  tag?: string;
}

export interface AiCompanyDef {
  id: string;
  name: string;
  category: 'cloud' | 'local';
  configField: string;
  statusField: string;
  keyUrl: string;
  consoleLabel: string;
  placeholder: string;
  summaryAr: string;
  freeTierAr: string;
  steps: string[];
  models: AiCompanyModel[];
  renderLogo: (size?: number) => React.ReactNode;
}

/** Compact pill display helper so model names NEVER bloat the UI pill! */
export function shortenModelLabel(label: string): string {
  const clean = label
    .replace(/\s*\(.*?\)\s*/g, '')
    .replace(/^(Meta|Google|OpenAI|Anthropic|DeepSeek|Mistral|Qwen|Cohere)\s+/i, '')
    .replace(/-\d{4}-\d{2}-\d{2}$/, '')
    .replace(/-latest$/i, '')
    .replace(/\s+Preview$/i, '')
    .trim();
  const words = clean.split(/\s+/);
  const compact = words.slice(0, 3).join(' ');
  return compact.length > 18 ? `${compact.slice(0, 17)}…` : compact;
}

/**
 * Unified AI Providers & Local/Open-Source Engines Catalog with accurate geometric brand marks
 */
export const AI_COMPANIES: AiCompanyDef[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    category: 'cloud',
    configField: 'geminiApiKey',
    statusField: 'geminiConfigured',
    keyUrl: 'https://aistudio.google.com/apikey',
    consoleLabel: 'Google AI Studio',
    placeholder: 'AIzaSy...',
    summaryAr: 'يدعم المحادثات السريعة، فهم الصور والملفات الصوتية مباشرة، والبحث اللحظي عبر Google.',
    freeTierAr: 'باقة مجانية سخية جدًا بدون بطاقة بنكية للبدء.',
    steps: [
      'افتح Google AI Studio عبر الرابط الرسمي وسجّل الدخول بحساب Google.',
      'من القائمة الجانبية أو أعلى الصفحة اضغط على Get API Key ثم Create API Key.',
      'اختر مشروعًا جديدًا أو افتراضيًا وانسخ المفتاح الذي يبدأ بـ AIzaSy.',
      'الصق المفتاح بالأسفل واضغط حفظ ثم اختبار الاتصال للتأكد من التفعيل.',
    ],
    models: [
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', tag: 'Fast' },
      { id: 'gemini-3-flash-preview', label: 'Gemini 3 Flash', tag: 'New' },
      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', tag: 'Latest' },
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', tag: 'Lite' },
      { id: 'gemini-4-neon', label: 'Gemini 4 Neon', tag: 'Flagship' },
      { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro', tag: 'Reasoning' },
      { id: 'gemma-4-31b-it', label: 'Gemma 4 31B', tag: 'Open' },
    ],
    renderLogo: (s = 20) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none">
        <path
          d="M12 2C12.9 7.3 16.7 11.1 22 12C16.7 12.9 12.9 16.7 12 22C11.1 16.7 7.3 12.9 2 12C7.3 11.1 11.1 7.3 12 2Z"
          fill="url(#lm_gemini_g)"
        />
        <defs>
          <linearGradient id="lm_gemini_g" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
            <stop stopColor="#4285F4" />
            <stop offset="0.5" stopColor="#9B72CB" />
            <stop offset="1" stopColor="#D96570" />
          </linearGradient>
        </defs>
      </svg>
    ),
  },
  {
    id: 'groq',
    name: 'Groq',
    category: 'cloud',
    configField: 'groqApiKey',
    statusField: 'groqConfigured',
    keyUrl: 'https://console.groq.com/keys',
    consoleLabel: 'Groq Console',
    placeholder: 'gsk_...',
    summaryAr: 'سرعة استجابة فائقة لتشغيل نماذج Llama 4 و Whisper للتفريغ الصوتي الفوري.',
    freeTierAr: 'باقة مجانية مفعّلة للاستخدام اليومي وتفريغ الصوتيات بسرعة البرق.',
    steps: [
      'افتح Groq Console وسجّل الدخول مجانًا.',
      'انتقل إلى قسم API Keys من الشريط الجانبي.',
      'اضغط Create API Key، أطلق اسمًا مثل LM App وانسخ المفتاح (gsk_...).',
      'الصق المفتاح هنا واحفظه لتشغيل الدردشة السريعة وWhisper.',
    ],
    models: [
      { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B', tag: 'Fast' },
      { id: 'meta-llama/llama-4-scout-17b-16e-instruct', label: 'Llama 4 Scout', tag: 'New' },
      { id: 'qwen-qwq-32b', label: 'Qwen QwQ 32B', tag: 'Reasoning' },
      { id: 'deepseek-r1-distill-llama-70b', label: 'DeepSeek R1 70B', tag: 'Reasoning' },
    ],
    renderLogo: (s = 20) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none">
        <path
          d="M12 3.2C7.14 3.2 3.2 7.14 3.2 12s3.94 8.8 8.8 8.8 8.8-3.94 8.8-8.8V11h-8.2v3h4.95c-.75 2.05-2.72 3.5-5.05 3.5-3.04 0-5.5-2.46-5.5-5.5s2.46-5.5 5.5-5.5c1.5 0 2.86.6 3.85 1.58l2.2-2.2A8.74 8.74 0 0 0 12 3.2Z"
          fill="#F55036"
        />
      </svg>
    ),
  },
  {
    id: 'openai',
    name: 'OpenAI',
    category: 'cloud',
    configField: 'openaiApiKey',
    statusField: 'openaiConfigured',
    keyUrl: 'https://platform.openai.com/api-keys',
    consoleLabel: 'OpenAI Platform',
    placeholder: 'sk-...',
    summaryAr: 'نماذج GPT-5 و GPT-4.1 و o3 للاستنتاج العميق، المحادثات، وتحليل النصوص والصور.',
    freeTierAr: 'يعتمد على رصيد حساب المطورين (Pay-as-you-go).',
    steps: [
      'سجّل الدخول إلى OpenAI Platform.',
      'افتح صفحة API Keys من قائمة الحساب.',
      'اضغط Create new secret key، اختر الاسم ثم انسخ المفتاح فور ظهوره.',
      'أدخل المفتاح هنا واحفظ التغييرات.',
    ],
    models: [
      { id: 'gpt-5', label: 'GPT-5', tag: 'New' },
      { id: 'gpt-5-mini', label: 'GPT-5 mini', tag: 'Fast' },
      { id: 'o3', label: 'o3', tag: 'Reasoning' },
      { id: 'o4-mini', label: 'o4-mini', tag: 'Reasoning' },
      { id: 'gpt-4.1', label: 'GPT-4.1', tag: 'Flagship' },
      { id: 'gpt-4o', label: 'GPT-4o', tag: 'Omni' },
    ],
    renderLogo: (s = 20) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="#FFFFFF">
        <path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855l-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023l-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135l-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.795.795 0 0 0-.393.681zm1.097-2.365l2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5z" />
      </svg>
    ),
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    category: 'cloud',
    configField: 'anthropicApiKey',
    statusField: 'anthropicConfigured',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    consoleLabel: 'Anthropic Console',
    placeholder: 'sk-ant-...',
    summaryAr: 'نماذج Claude Opus 4 و Sonnet 4 المتميزة في الأسلوب العربي والكتابة المتزنة.',
    freeTierAr: 'متاح عبر حساب Anthropic للمطورين.',
    steps: [
      'افتح Anthropic Console وسجّل الدخول.',
      'انتقل إلى Settings ثم قسم API Keys.',
      'اضغط Create Key وانسخ المفتاح (sk-ant-...).',
      'الصق المفتاح بالأسفل واحفظه.',
    ],
    models: [
      { id: 'claude-opus-4-20250514', label: 'Claude Opus 4', tag: 'Flagship' },
      { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4', tag: 'New' },
      { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet', tag: 'Reasoning' },
      { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku', tag: 'Fast' },
    ],
    renderLogo: (s = 20) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="#D97757">
        <path d="M13.827 3.52h3.603L24 20.48h-3.603l-6.57-16.96zm-7.258 0h3.767L16.906 20.48h-3.674l-1.343-3.461H5.017l-1.344 3.46H0L6.57 3.522zm4.132 9.959L8.453 7.687 6.205 13.48H10.7z" />
      </svg>
    ),
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    category: 'cloud',
    configField: 'deepseekApiKey',
    statusField: 'deepseekConfigured',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    consoleLabel: 'DeepSeek Platform',
    placeholder: 'sk-...',
    summaryAr: 'نماذج DeepSeek V3 و DeepSeek R1 القوية في التحليل والاستنتاج بتكلفة منخفضة.',
    freeTierAr: 'رصيد ترحيبي مجاني عند تسجيل الحساب.',
    steps: [
      'افتح منصة DeepSeek للمطورين.',
      'من القائمة اليسرى اختر API Keys.',
      'أنشئ مفتاحًا جديدًا وانسخه ثم الصقه هنا.',
    ],
    models: [
      { id: 'deepseek-reasoner', label: 'DeepSeek R1', tag: 'Reasoning' },
      { id: 'deepseek-chat', label: 'DeepSeek V3', tag: 'Flagship' },
    ],
    renderLogo: (s = 20) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none">
        <path
          d="M20.6 9.8c-.7-.3-1.6-.1-2.2.4-.5-2.8-3-4.9-6-4.9-3.4 0-6.2 2.7-6.4 6.1-1.3.4-2.4 1.2-2.9 2.4-.2.5.3 1 .8.8.9-.4 2-.3 2.8.2 1.2 1.4 3.1 2.3 5.2 2.3 4 0 7.2-2.7 7.9-6.2.6-.1 1.1-.3 1.5-.7.3-.3.1-.3-.7-.4Z"
          fill="#4D6BFE"
        />
        <circle cx="14.7" cy="10" r="1.2" fill="#FFFFFF" />
      </svg>
    ),
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    category: 'cloud',
    configField: 'perplexityApiKey',
    statusField: 'perplexityConfigured',
    keyUrl: 'https://www.perplexity.ai/settings/api',
    consoleLabel: 'Perplexity Settings',
    placeholder: 'pplx-...',
    summaryAr: 'محرك بحث واستنتاج فوري عبر الويب مدعوم بنماذج Sonar بالمصادر الموثوقة.',
    freeTierAr: 'يدعم باقة المطورين مع بحث مباشر لحظي.',
    steps: [
      'افتح إعدادات حسابك في Perplexity → تبويب API.',
      'اضغط Generate لإصدار مفتاح يبدأ بـ pplx-.',
      'انسخه والصقه في الحقل بالأسفل ثم اضغط حفظ.',
    ],
    models: [
      { id: 'sonar-reasoning-pro', label: 'Sonar Reasoning Pro', tag: 'New' },
      { id: 'sonar-pro', label: 'Sonar Pro', tag: 'Search' },
      { id: 'sonar', label: 'Sonar', tag: 'Fast' },
    ],
    renderLogo: (s = 20) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none">
        <path d="M12 2.2v19.6" stroke="#22D3EE" strokeWidth="1.75" strokeLinecap="round" />
        <path d="M4.8 7.5H19.2V16.5H4.8V7.5Z" stroke="#22D3EE" strokeWidth="1.65" strokeLinejoin="round" />
        <path d="M6.2 4L12 8.2L17.8 4" stroke="#22D3EE" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M4.8 11.8L12 8.2L19.2 11.8" stroke="#22D3EE" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M6.2 20L12 15.8L17.8 20" stroke="#22D3EE" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: 'xai',
    name: 'xAI Grok',
    category: 'cloud',
    configField: 'xaiApiKey',
    statusField: 'xaiConfigured',
    keyUrl: 'https://console.x.ai/',
    consoleLabel: 'xAI Console',
    placeholder: 'xai-...',
    summaryAr: 'نماذج Grok 3 و Grok 3 Mini من xAI للتفكير السريع وفهم الأحداث الجارية.',
    freeTierAr: 'يتيح رصيد اختبار شهري عند ربط الحساب.',
    steps: [
      'افتح xAI Console وسجّل الدخول.',
      'من القائمة افتح API Keys وأنشئ مفتاحًا جديدًا.',
      'انسخ المفتاح (xai-...) والصقه بالأسفل.',
    ],
    models: [
      { id: 'grok-3', label: 'Grok 3', tag: 'Flagship' },
      { id: 'grok-3-mini', label: 'Grok 3 Mini', tag: 'Reasoning' },
      { id: 'grok-3-fast', label: 'Grok 3 Fast', tag: 'Fast' },
    ],
    renderLogo: (s = 20) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="#FFFFFF">
        <path d="M3.1 21L10.3 11.4L3.6 3H7.4L12.3 9.2L17.1 3H20.8L14.2 11.5L21 21H17.2L12.1 14.2L7 21H3.1Z" />
      </svg>
    ),
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    category: 'cloud',
    configField: 'mistralApiKey',
    statusField: 'mistralConfigured',
    keyUrl: 'https://console.mistral.ai/api-keys',
    consoleLabel: 'La Plateforme Mistral',
    placeholder: '...',
    summaryAr: 'نماذج أوروبية متعددة اللغات سريعة الأداء وخفيفة في التكلفة.',
    freeTierAr: 'باقة تجربة مجانية سريعة للتطوير والاختبار.',
    steps: [
      'افتح Mistral Console (La Plateforme) وسجّل الدخول.',
      'اذهب إلى API Keys واضغط Create new key.',
      'انسخ المفتاح والصقه هنا ثم احفظ.',
    ],
    models: [
      { id: 'mistral-large-latest', label: 'Mistral Large', tag: 'Flagship' },
      { id: 'mistral-medium-latest', label: 'Mistral Medium 3', tag: 'New' },
      { id: 'mistral-small-latest', label: 'Mistral Small', tag: 'Fast' },
    ],
    renderLogo: (s = 20) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none">
        <path d="M3 4H7V8H3V4ZM17 4H21V8H17V4Z" fill="#FACC15" />
        <path d="M3 8H11V12H3V8ZM13 8H21V12H13V8Z" fill="#F59E0B" />
        <path d="M3 12H21V16H3V12Z" fill="#EA580C" />
        <path d="M3 16H7V20H3V16ZM10 16H14V20H10V16ZM17 16H21V20H17V16Z" fill="#DC2626" />
      </svg>
    ),
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    category: 'cloud',
    configField: 'openrouterApiKey',
    statusField: 'openrouterConfigured',
    keyUrl: 'https://openrouter.ai/keys',
    consoleLabel: 'OpenRouter Keys',
    placeholder: 'sk-or-...',
    summaryAr: 'بوابة واحدة موحدة تمنحك عشرات النماذج المجانية والعالمية بمفتاح واحد فقط.',
    freeTierAr: 'يتضمن عشرات النماذج المجانية (:free) بدون رسوم.',
    steps: [
      'افتح OpenRouter وسجّل الدخول.',
      'انتقل إلى Keys واضغط Create Key.',
      'انسخ المفتاح (sk-or-...) والصقه هنا واحفظ.',
    ],
    models: [
      { id: 'deepseek/deepseek-r1', label: 'DeepSeek R1', tag: 'Reasoning' },
      { id: 'meta-llama/llama-4-maverick', label: 'Llama 4 Maverick', tag: 'New' },
      { id: 'qwen/qwen-2.5-72b-instruct', label: 'Qwen 2.5 72B', tag: 'Open' },
    ],
    renderLogo: (s = 20) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none">
        <path d="M3 12h6.5c2 0 3-1.5 4.2-3.3C14.8 7 15.8 6 18 6h2.5" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M9.5 12c2 0 3 1.5 4.2 3.3C14.8 17 15.8 18 18 18h2.5" stroke="#A78BFA" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M18.5 3.8L21 6l-2.5 2.2M18.5 15.8L21 18l-2.5 2.2" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: 'together',
    name: 'Together AI',
    category: 'cloud',
    configField: 'togetherApiKey',
    statusField: 'togetherConfigured',
    keyUrl: 'https://api.together.xyz/settings/api-keys',
    consoleLabel: 'Together Studio',
    placeholder: '...',
    summaryAr: 'تشغيل سحابي سريع للنماذج مفتوحة المصدر مثل Llama 4 و Qwen و DeepSeek.',
    freeTierAr: 'يمنح رصيد تجربة مجاني فور إنشاء الحساب.',
    steps: [
      'سجّل الدخول إلى Together AI.',
      'افتح Settings → API Keys وانسخ المفتاح.',
      'الصقه بالأسفل واضغط حفظ.',
    ],
    models: [
      { id: 'meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8', label: 'Llama 4 Maverick', tag: 'New' },
      { id: 'deepseek-ai/DeepSeek-R1', label: 'DeepSeek R1', tag: 'Reasoning' },
      { id: 'Qwen/Qwen2.5-72B-Instruct-Turbo', label: 'Qwen 2.5 Turbo', tag: 'Turbo' },
    ],
    renderLogo: (s = 20) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none">
        <circle cx="7.5" cy="7.5" r="3" fill="#3B82F6" />
        <circle cx="16.5" cy="7.5" r="3" fill="#60A5FA" />
        <circle cx="7.5" cy="16.5" r="3" fill="#60A5FA" />
        <circle cx="16.5" cy="16.5" r="3" fill="#FFFFFF" />
      </svg>
    ),
  },
  {
    id: 'cohere',
    name: 'Cohere',
    category: 'cloud',
    configField: 'cohereApiKey',
    statusField: 'cohereConfigured',
    keyUrl: 'https://dashboard.cohere.com/api-keys',
    consoleLabel: 'Cohere Dashboard',
    placeholder: '...',
    summaryAr: 'سلسلة Command A & R+ متميزة جدًا في فهم وتوليد النصوص العربية الطويلة.',
    freeTierAr: 'يوجد مفتاح Trial مجاني للتجربة والتطوير.',
    steps: [
      'افتح لوحة تحكم Cohere.',
      'اذهب إلى API Keys وانسخ Trial key.',
      'الصقه هنا واحفظ التغييرات.',
    ],
    models: [
      { id: 'command-a-03-2025', label: 'Command A', tag: 'New' },
      { id: 'command-r-plus', label: 'Command R+', tag: 'Arabic' },
      { id: 'command-r', label: 'Command R', tag: 'Fast' },
    ],
    renderLogo: (s = 20) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none">
        <path d="M5.5 7.5C5.5 5 7.5 3.5 11.2 3.5C15.5 3.5 18.5 5.4 18.5 8.5C18.5 11.5 15.2 12.6 11 12.6H8.5C6.8 12.6 5.5 10.6 5.5 7.5Z" fill="#39D393" />
        <circle cx="8.2" cy="17.2" r="3.2" fill="#D18EE2" />
        <path d="M13 17.2C13 15.4 14.5 14 16.5 14C18.5 14 19.8 15.3 19.8 17.2C19.8 19 18.4 20.4 16.5 20.4C14.5 20.4 13 19 13 17.2Z" fill="#39D393" />
      </svg>
    ),
  },
  {
    id: 'huggingface',
    name: 'Hugging Face (Whisper & Vision)',
    category: 'local',
    configField: 'huggingfaceApiKey',
    statusField: 'huggingfaceConfigured',
    keyUrl: 'https://huggingface.co/settings/tokens',
    consoleLabel: 'Hugging Face Tokens',
    placeholder: 'hf_... (اختياري)',
    summaryAr: 'تشغيل النماذج مفتوحة المصدر لتفريغ الصوت (Whisper) ووصف الصور تلقائيًا مجانًا.',
    freeTierAr: 'مجاني 100% — وضع الحر يعمل تلقائيًا وإضافة Token ترفع حدود الطلبات.',
    steps: [
      'افتح Hugging Face → Settings → Access Tokens.',
      'اضغط Create new token واختر الصلاحية Read فقط.',
      'انسخ التوكن (hf_...) والصقه هنا لسرعة واستقرار أعلى أثناء تفريغ الفويس والصور.',
    ],
    models: [
      { id: 'openai/whisper-large-v3-turbo', label: 'Whisper v3 Turbo', tag: 'Audio' },
      { id: 'Salesforce/blip-image-captioning-large', label: 'BLIP Vision', tag: 'Vision' },
    ],
    renderLogo: (s = 20) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="9" fill="#FFD21E" />
        <circle cx="9.2" cy="10" r="1.35" fill="#1F2937" />
        <circle cx="14.8" cy="10" r="1.35" fill="#1F2937" />
        <path d="M8.5 14.2C9.4 15.8 10.6 16.4 12 16.4C13.4 16.4 14.6 15.8 15.5 14.2" stroke="#1F2937" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'ollama',
    name: 'Ollama (تشغيل محلي)',
    category: 'local',
    configField: 'ollamaUrl',
    statusField: 'ollamaConfigured',
    keyUrl: 'https://ollama.com/download',
    consoleLabel: 'موقع Ollama الرسمي',
    placeholder: 'http://localhost:11434',
    summaryAr: 'تشغيل نماذج الذكاء الاصطناعي بالكامل على جهازك المحلي بدون إنترنت أو أي تكلفة.',
    freeTierAr: 'مجاني ومفتوح المصدر 100% — بدون حدود استخدام أو مفاتيح مدفوعة.',
    steps: [
      'حمّل وثبّت تطبيق Ollama على جهازك من الرابط الرسمي.',
      'افتح موجه الأوامر وشغّل أي نموذج مثل: ollama run gemma3 أو qwen2.5.',
      'تأكد من أن الخادم يعمل محليًا على العنوان http://localhost:11434 ثم اضغط اختبار الاتصال.',
    ],
    models: [
      { id: 'gemma4', label: 'Gemma 4', tag: 'Local' },
      { id: 'deepseek-r1', label: 'DeepSeek R1', tag: 'Local' },
      { id: 'llama3.3', label: 'Llama 3.3', tag: 'Local' },
      { id: 'qwen2.5', label: 'Qwen 2.5', tag: 'Local' },
    ],
    renderLogo: (s = 20) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none">
        <path
          d="M8.6 4.5C7.8 4.5 7.3 5.5 7.6 6.9L8.3 9.4C6.6 10.4 5.7 12.2 5.9 14.4C6.2 17.7 8.7 19.8 12 19.8C15.3 19.8 17.8 17.7 18.1 14.4C18.3 12.2 17.4 10.4 15.7 9.4L16.4 6.9C16.7 5.5 16.2 4.5 15.4 4.5C14.5 4.5 13.8 5.9 13.4 7.7C12.9 7.6 12.5 7.5 12 7.5C11.5 7.5 11.1 7.6 10.6 7.7C10.2 5.9 9.5 4.5 8.6 4.5Z"
          stroke="#FFFFFF"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <circle cx="9.8" cy="13.2" r="1.05" fill="#FFFFFF" />
        <circle cx="14.2" cy="13.2" r="1.05" fill="#FFFFFF" />
      </svg>
    ),
  },
];
