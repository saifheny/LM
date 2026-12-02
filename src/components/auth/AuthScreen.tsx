import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, X } from 'lucide-react';
import { Lang, UserProfile } from '../../types';
import { UserAvatar, VerifiedIcon } from '../shared/LmBrandMark';
import { apiGet, apiPost, setAuthToken } from '../../lib/api';

const CosmicPlanetCanvas = React.lazy(() =>
  import('./CosmicPlanetCanvas').then(m => ({ default: m.CosmicPlanetCanvas }))
);

interface AuthScreenProps {
  users?: UserProfile[];
  lang?: Lang;
  onToggleLang?: () => void;
  onAuthenticated: (u: UserProfile) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [registerInlineOpen, setRegisterInlineOpen] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [aiConsentAccepted, setAiConsentAccepted] = useState(true);
  const [mediaReuseConsent, setMediaReuseConsent] = useState(true);
  const [submittingName, setSubmittingName] = useState(false);
  const [enteringGuest, setEnteringGuest] = useState(false);
  const [inlineErr, setInlineErr] = useState('');

  // Optional Login Modal for returning users (ZERO public list of strangers' accounts!)
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginErr, setLoginErr] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  // Strictly accounts previously bound to THIS exact physical device only!
  const [thisDeviceAccounts, setThisDeviceAccounts] = useState<UserProfile[]>([]);

  // Enforce pure crisp English tab title & LTR framing on the outer landing page
  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'LM';
    apiGet<{ ok: boolean; accounts: UserProfile[] }>('/api/auth/device-accounts')
      .then(r => setThisDeviceAccounts(r.accounts || []))
      .catch(() => {});
    return () => {
      document.title = prevTitle;
    };
  }, []);

  const normalizedWords = nameInput.trim().split(/\s+/).filter(Boolean);
  const wordCount = normalizedWords.length;
  const tooManyWords = wordCount > 3;

  async function handleQuickNameRegister(e: React.FormEvent) {
    e.preventDefault();
    setInlineErr('');
    if (!mediaReuseConsent) {
      setInlineErr('Please accept the platform media & content sharing policy to continue.');
      return;
    }
    const clean = nameInput.trim().replace(/\s+/g, ' ');
    if (clean.length < 2) {
      setInlineErr('Please enter your name.');
      return;
    }
    if (clean.split(' ').filter(Boolean).length > 3) {
      setInlineErr('Maximum 3 words allowed.');
      return;
    }
    setSubmittingName(true);
    try {
      const res = await apiPost<{ ok: boolean; user: UserProfile; token?: string }>('/api/auth/quick-register', {
        displayName: clean,
        aiConsentAccepted,
        mediaReuseConsent,
      });
      if (res.token) setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setInlineErr(err instanceof Error ? err.message : 'Unable to continue right now.');
    } finally {
      setSubmittingName(false);
    }
  }

  async function handleEnterAsGuest() {
    if (enteringGuest) return;
    if (!mediaReuseConsent) {
      setInlineErr('يجب الموافقة على شرط مشاركة الصور والمحتوى أولًا للدخول.');
      return;
    }
    setEnteringGuest(true);
    setInlineErr('');
    try {
      const res = await apiPost<{ ok: boolean; user: UserProfile; token?: string }>('/api/auth/guest', {
        aiConsentAccepted,
        mediaReuseConsent,
      });
      if (res.token) setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setInlineErr(err instanceof Error ? err.message : 'Connection error. Try again.');
    } finally {
      setEnteringGuest(false);
    }
  }

  async function handleReturningLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!loginUsername.trim() || !loginPassword || loggingIn) return;
    setLoginErr('');
    setLoggingIn(true);
    try {
      const res = await apiPost<{ ok: boolean; user: UserProfile; token?: string }>('/api/auth/login', {
        username: loginUsername.trim(),
        password: loginPassword,
      });
      if (res.token) setAuthToken(res.token);
      setLoginModalOpen(false);
      onAuthenticated(res.user);
    } catch (err) {
      setLoginErr(err instanceof Error ? err.message : 'Invalid username or password.');
    } finally {
      setLoggingIn(false);
    }
  }

  async function handleResumeOwnDeviceAccount(u: UserProfile) {
    setLoginErr('');
    setLoggingIn(true);
    try {
      const res = await apiPost<{ ok: boolean; user: UserProfile; token?: string }>('/api/auth/device-resume', {
        userId: u.id,
      });
      if (res.token) setAuthToken(res.token);
      setLoginModalOpen(false);
      onAuthenticated(res.user);
    } catch (err) {
      setLoginErr(err instanceof Error ? err.message : 'Unable to resume account.');
    } finally {
      setLoggingIn(false);
    }
  }

  return (
    <div
      dir="ltr"
      lang="en"
      style={{
        fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      }}
      className="relative h-[100dvh] min-h-[100dvh] w-full max-w-[100vw] overflow-hidden bg-[#070914] text-white flex flex-col select-none"
    >
      {/* 1:1 Interactive Three.js WebGL Dotted Cosmic Earth Planet with Moving Orbital Comets */}
      <React.Suspense fallback={<div className="pointer-events-none absolute inset-0 bg-[#070914]" />}>
        <CosmicPlanetCanvas />
      </React.Suspense>

      {/* Minimal Top Bar — ONLY crisp LM wordmark on left + Login & Get Started on right */}
      <header
        style={{ paddingTop: 'max(18px, calc(env(safe-area-inset-top) + 10px))' }}
        className="relative z-20 w-full max-w-[1260px] mx-auto px-5 sm:px-10 flex items-center justify-between pointer-events-none"
      >
        <a
          href="/"
          onClick={e => {
            e.preventDefault();
            setRegisterInlineOpen(false);
            setInlineErr('');
          }}
          className="pointer-events-auto text-[19px] sm:text-[22px] font-bold tracking-[-0.04em] text-white hover:opacity-90 transition-opacity"
        >
          LM
        </a>

        <div className="pointer-events-auto flex items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={() => {
              setLoginErr('');
              setLoginModalOpen(true);
            }}
            className="h-8 sm:h-9 px-3.5 sm:px-4 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] backdrop-blur-md text-[11.5px] sm:text-[12px] font-medium text-white/90 hover:text-white cursor-pointer transition-colors"
          >
            Login
          </button>

          <button
            type="button"
            onClick={() => {
              setRegisterInlineOpen(true);
              setInlineErr('');
            }}
            className="h-8 sm:h-9 px-3.5 sm:px-4 rounded-full bg-white hover:bg-[#ECECF2] text-[#07060B] text-[11.5px] sm:text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-[0_6px_22px_rgba(255,255,255,0.18)]"
          >
            <span>Get Started</span>
            <ArrowRight className="w-3.5 h-3.5" strokeWidth={2.4} />
          </button>
        </div>
      </header>

      {/* Hero Typography & Morphing CTAs: Cleanly framed in starry sky right above the planet dome! */}
      <main className="relative z-20 flex-1 flex flex-col items-center justify-start pt-10 sm:justify-center sm:pt-0 sm:-mt-32 px-5 text-center pointer-events-none">
        <div className="max-w-[680px] mx-auto pointer-events-auto">
          <motion.h1
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            className="text-[32px] sm:text-[60px] md:text-[72px] font-semibold tracking-[-0.04em] leading-[1.05] text-white drop-shadow-[0_10px_40px_rgba(5,4,9,0.55)]"
          >
            Connect without
            <br />
            boundaries
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="mt-3 sm:mt-5 text-[12px] sm:text-[14.5px] text-white/65 max-w-[300px] sm:max-w-[440px] mx-auto leading-[1.55] font-normal drop-shadow-[0_4px_20px_rgba(5,4,9,0.75)]"
          >
            Share posts, stream live, chat in real time, watch short videos, and create with LM AI — all unified inside one seamless platform.
          </motion.p>

          {/* Morphing CTA Row: "Get Started ->" & "Explore Site ->" <-> Inline 3-Word Name Input + Next Arrow */}
          <div className="mt-5 sm:mt-7 min-h-[72px] flex flex-col items-center justify-start">
            <AnimatePresence mode="wait">
              {!registerInlineOpen ? (
                <motion.div
                  key="cta_buttons"
                  initial={{ opacity: 0, y: 6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.96 }}
                  transition={{ duration: 0.2 }}
                  className="flex flex-col items-center gap-3"
                >
                  <div className="flex items-center justify-center gap-2 sm:gap-3 flex-wrap">
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.025 }}
                      whileTap={{ scale: 0.97 }}
                      onClick={() => {
                        setRegisterInlineOpen(true);
                        setInlineErr('');
                      }}
                      className="h-9 sm:h-11 px-4 sm:px-6 rounded-full bg-white hover:bg-[#ECECF2] text-[#07060B] text-[12px] sm:text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-[0_10px_30px_rgba(255,255,255,0.18)] transition-colors"
                    >
                      <span>Get Started</span>
                      <ArrowRight className="w-3.5 h-3.5" strokeWidth={2.4} />
                    </motion.button>

                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.025 }}
                      whileTap={{ scale: 0.97 }}
                      disabled={enteringGuest}
                      onClick={handleEnterAsGuest}
                      className="h-9 sm:h-11 px-4 sm:px-6 rounded-full bg-[#110E1E]/75 hover:bg-[#19142C]/90 backdrop-blur-xl border border-white/[0.14] text-white/95 text-[12px] sm:text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer shadow-[0_10px_30px_rgba(0,0,0,0.45)] transition-colors disabled:opacity-60"
                    >
                      <span>{enteringGuest ? 'Entering...' : 'Explore Site'}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-white/75" strokeWidth={2.2} />
                    </motion.button>
                  </div>

                  <div dir="rtl" className="max-w-[360px] text-[10.5px] text-white/65 leading-relaxed space-y-1 text-center">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer hover:text-white transition-colors">
                      <input
                        type="checkbox"
                        checked={mediaReuseConsent}
                        onChange={e => setMediaReuseConsent(e.target.checked)}
                        className="accent-[#25F4EE] w-3 h-3 rounded"
                      />
                      <span>الموافقة على إعادة استخدام الصور والمحتوى داخل المنصة (إلزامي)</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer hover:text-white transition-colors">
                      <input
                        type="checkbox"
                        checked={aiConsentAccepted}
                        onChange={e => setAiConsentAccepted(e.target.checked)}
                        className="accent-[#25F4EE] w-3 h-3 rounded"
                      />
                      <span>تفعيل شخصية ذكاء اصطناعي (AI) منفصلة تتابع اهتماماتك (اختياري)</span>
                    </label>
                    {inlineErr && !registerInlineOpen && (
                      <div className="text-[11px] text-[#FDA4AF] font-medium pt-0.5">{inlineErr}</div>
                    )}
                  </div>
                </motion.div>
              ) : (
                <motion.form
                  key="name_input_box"
                  initial={{ opacity: 0, y: 8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  onSubmit={handleQuickNameRegister}
                  className="w-full max-w-[330px] sm:max-w-[390px] mx-auto space-y-2.5"
                >
                  <div className="flex items-center gap-2">
                    <div
                      className={`flex-1 h-10 sm:h-11 rounded-full bg-[#0C0A16]/90 backdrop-blur-2xl border px-3.5 sm:px-4 flex items-center gap-2 shadow-[0_14px_38px_rgba(0,0,0,0.65)] transition-colors ${
                        tooManyWords
                          ? 'border-[#FB7185]/75'
                          : 'border-white/[0.18] focus-within:border-[#C084FC]/75'
                      }`}
                    >
                      <input
                        autoFocus
                        value={nameInput}
                        onChange={e => {
                          setNameInput(e.target.value);
                          setInlineErr('');
                        }}
                        placeholder="Enter your name (max 3 words)"
                        className="flex-1 bg-transparent text-[12.5px] sm:text-[13px] text-white placeholder:text-white/45 outline-none min-w-0"
                      />
                      <span
                        className={`text-[10.5px] font-mono-num shrink-0 ${
                          tooManyWords ? 'text-[#FB7185] font-bold' : 'text-white/45'
                        }`}
                      >
                        {wordCount}/3
                      </span>
                    </div>

                    <motion.button
                      type="submit"
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.94 }}
                      disabled={submittingName || tooManyWords || nameInput.trim().length < 2}
                      title="Continue"
                      className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white hover:bg-[#ECECF2] text-[#07060B] flex items-center justify-center shrink-0 cursor-pointer shadow-[0_10px_28px_rgba(255,255,255,0.22)] disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
                    >
                      {submittingName ? (
                        <span className="w-4 h-4 rounded-full border-2 border-[#07060B] border-t-transparent animate-spin" />
                      ) : (
                        <ArrowRight className="w-4 h-4" strokeWidth={2.5} />
                      )}
                    </motion.button>
                  </div>

                  <div dir="rtl" className="text-[10.5px] text-white/75 space-y-1.5 text-start px-2 pt-0.5">
                    <label className="flex items-start gap-2 cursor-pointer hover:text-white">
                      <input
                        type="checkbox"
                        checked={mediaReuseConsent}
                        onChange={e => setMediaReuseConsent(e.target.checked)}
                        className="accent-[#25F4EE] w-3.5 h-3.5 mt-0.5 rounded shrink-0"
                      />
                      <span>الموافقة على إعادة استخدام الصور والصوتيات داخل المنصة <span className="text-[#FE2C55] font-bold">(إلزامي)</span>.</span>
                    </label>
                    <label className="flex items-start gap-2 cursor-pointer hover:text-white">
                      <input
                        type="checkbox"
                        checked={aiConsentAccepted}
                        onChange={e => setAiConsentAccepted(e.target.checked)}
                        className="accent-[#25F4EE] w-3.5 h-3.5 mt-0.5 rounded shrink-0"
                      />
                      <span>إنشاء حساب شخصية ذكاء اصطناعي (AI) مستقلة ومنفصلة عن حسابي (اختياري).</span>
                    </label>
                  </div>

                  {tooManyWords ? (
                    <div className="text-[11.5px] text-[#FDA4AF] font-medium">Maximum 3 words allowed.</div>
                  ) : inlineErr ? (
                    <div className="text-[11.5px] text-[#FDA4AF] font-medium">{inlineErr}</div>
                  ) : (
                    <div className="flex items-center justify-center gap-3 text-[11px] text-white/55">
                      <button
                        type="button"
                        onClick={() => {
                          setRegisterInlineOpen(false);
                          setInlineErr('');
                        }}
                        className="hover:text-white cursor-pointer transition-colors"
                      >
                        Back
                      </button>
                      <span>·</span>
                      <button
                        type="button"
                        disabled={enteringGuest}
                        onClick={handleEnterAsGuest}
                        className="hover:text-white cursor-pointer transition-colors"
                      >
                        Continue as guest
                      </button>
                    </div>
                  )}
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </div>
      </main>

      {/* Returning Member Sign-In Modal — Password Required + Strictly THIS Device's Own Accounts ONLY! */}
      <AnimatePresence>
        {loginModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLoginModalOpen(false)}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.97 }}
              onClick={e => e.stopPropagation()}
              style={{ paddingBottom: 'max(20px, calc(env(safe-area-inset-bottom) + 12px))' }}
              className="w-full sm:max-w-[400px] rounded-t-[24px] sm:rounded-[24px] bg-[#0D0B16]/96 border-t sm:border border-white/[0.12] p-5 space-y-4 shadow-2xl text-left"
            >
              <div className="flex items-center justify-between pb-2.5 border-b border-white/[0.08]">
                <span className="text-[14px] font-semibold tracking-tight text-white">Sign in to LM</span>
                <button
                  type="button"
                  onClick={() => setLoginModalOpen(false)}
                  className="w-7 h-7 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-white/80 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <form onSubmit={handleReturningLogin} className="space-y-2.5">
                <input
                  value={loginUsername}
                  onChange={e => setLoginUsername(e.target.value)}
                  placeholder="Username"
                  className="w-full h-10 rounded-xl bg-[#07060D] border border-white/[0.1] px-3.5 text-[13px] text-white placeholder:text-white/40 outline-none focus:border-[#C084FC]/65"
                />
                <input
                  type="password"
                  value={loginPassword}
                  onChange={e => setLoginPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full h-10 rounded-xl bg-[#07060D] border border-white/[0.1] px-3.5 text-[13px] text-white placeholder:text-white/40 outline-none focus:border-[#C084FC]/65"
                />
                {loginErr && <div className="text-[12px] text-[#FDA4AF] px-1">{loginErr}</div>}
                <button
                  type="submit"
                  disabled={loggingIn || !loginUsername.trim() || !loginPassword}
                  className="w-full h-10 rounded-full bg-white hover:bg-[#ECECF2] text-[#07060B] text-[13px] font-semibold cursor-pointer disabled:opacity-45 transition-colors"
                >
                  {loggingIn ? 'Signing in...' : 'Sign In'}
                </button>
              </form>

              {thisDeviceAccounts.length > 0 && (
                <div className="pt-2.5 border-t border-white/[0.08] space-y-2">
                  <div className="text-[11px] text-white/45">Your account on this device</div>
                  <div className="max-h-[156px] overflow-y-auto divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-[#08070F]">
                    {thisDeviceAccounts.map(u => (
                      <button
                        key={u.id}
                        type="button"
                        disabled={loggingIn}
                        onClick={() => handleResumeOwnDeviceAccount(u)}
                        className="w-full px-3 py-2 flex items-center gap-2.5 hover:bg-white/[0.05] text-left cursor-pointer transition-colors"
                      >
                        <UserAvatar initials={u.avatarInitials} avatarUrl={u.avatarUrl} size={30} />
                        <div className="min-w-0 flex-1">
                          <div className="text-[12.5px] font-medium text-white truncate flex items-center gap-1">
                            <span>{u.displayName}</span>
                            {u.verified && <VerifiedIcon />}
                          </div>
                          <div className="text-[10.5px] text-white/45 font-mono-num truncate">@{u.username}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
