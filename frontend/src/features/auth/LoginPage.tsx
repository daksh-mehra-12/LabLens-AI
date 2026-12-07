import React, { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Mail,
  Lock,
  User,
} from 'lucide-react';
import { ApiClient } from '../../lib/api';
import {
  signInWithGoogle,
  formatFirebaseAuthError,
} from '../../lib/firebase';
import {
  getSavedLastEmail,
  saveLastEmail,
  syncFirebaseUserToBackend,
} from '../../lib/authSync';
import { normalizeAuthEmail } from '../../utils/firebasePayloads';
import { User as UserType } from '../../types';
import { DnaMedicalBackground } from '../../components/DnaMedicalBackground';
import logoImg from '../../assets/lablens_logo.png';

interface LoginPageProps {
  onSuccess: (user: UserType) => void;
  lockedUser?: UserType | null;
  onUnlockExisting?: () => void;
}

function formatAmbientClock(now: Date): { time: string; date: string } {
  const time = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const date = now.toLocaleDateString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  return { time, date };
}

export const LoginPage: React.FC<LoginPageProps> = ({
  onSuccess,
  lockedUser,
  onUnlockExisting,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [email, setEmail] = useState(() => lockedUser?.email || getSavedLastEmail());
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [clock, setClock] = useState(() => formatAmbientClock(new Date()));

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(formatAmbientClock(new Date()));
    }, 15000);
    return () => window.clearInterval(id);
  }, []);

  // Forgot / Reset state
  const [forgotStep, setForgotStep] = useState<1 | 2>(1);
  const [recoveryToken, setRecoveryToken] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const switchMode = (nextMode: 'login' | 'register' | 'forgot') => {
    setMode(nextMode);
    setError(null);
    setSuccessMessage(null);
    if (nextMode !== 'forgot') {
      setForgotStep(1);
    }
  };

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const fbUser = await signInWithGoogle();
      const syncedUser = await syncFirebaseUserToBackend(fbUser);
      onSuccess(syncedUser);
    } catch (err: unknown) {
      const friendly = formatFirebaseAuthError(err);
      if (friendly) {
        setError(friendly);
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const targetEmail = normalizeAuthEmail(email);

      if (mode === 'login') {
        if (
          lockedUser &&
          onUnlockExisting &&
          !password.trim() &&
          (!targetEmail || targetEmail === normalizeAuthEmail(lockedUser.email))
        ) {
          onUnlockExisting();
          return;
        }
        const targetPass = password;
        if (!targetEmail || !targetPass) {
          throw new Error('Please enter your registered email address and password.');
        }

        const res = await ApiClient.login(targetEmail, targetPass);
        saveLastEmail(targetEmail);
        onSuccess(res.user);
      } else if (mode === 'register') {
        const cleanName = fullName.trim();
        if (!cleanName) {
          throw new Error('Please enter your full name.');
        }
        if (!targetEmail || !password) {
          throw new Error('Please provide a valid email address and password.');
        }
        if (password.length < 6) {
          throw new Error('Password must be at least 6 characters long.');
        }

        await ApiClient.register({
          email: targetEmail,
          password,
          full_name: cleanName,
          role: 'patient',
        });
        const res = await ApiClient.login(targetEmail, password);
        saveLastEmail(targetEmail);
        onSuccess(res.user);
      } else if (mode === 'forgot') {
        if (forgotStep === 1) {
          if (!targetEmail) {
            throw new Error('Please enter your registered email address.');
          }
          const res = await ApiClient.forgotPassword(targetEmail);
          setSuccessMessage(res.message);
          if (res.recovery_token) {
            setRecoveryToken(res.recovery_token);
            setForgotStep(2);
          }
        } else {
          if (newPassword.length < 6) {
            throw new Error('New password must be at least 6 characters long.');
          }
          const res = await ApiClient.resetPassword(targetEmail, newPassword, recoveryToken);
          setSuccessMessage(res.message);
          setTimeout(() => {
            setMode('login');
            setPassword(newPassword);
            setForgotStep(1);
          }, 1500);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Authentication request failed.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0A0A0B] text-white select-none flex items-center justify-center">
      {/* Single Signature Studio-Lit Live Lock Screen Wallpaper */}
      <DnaMedicalBackground />

      {/* Session Resume Control when locked from an authenticated session */}
      {lockedUser && onUnlockExisting && (
        <div className="fixed top-6 right-6 z-30">
          <button
            type="button"
            onClick={onUnlockExisting}
            className="px-4 py-2 rounded-full bg-[#141417]/92 hover:bg-[#1C1C21] border border-white/15 text-zinc-100 text-xs font-medium flex items-center gap-2 transition-all cursor-pointer shadow-[0_14px_36px_rgba(0,0,0,0.55)]"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span className="whitespace-nowrap">Resume · {lockedUser.full_name}</span>
          </button>
        </div>
      )}

      {/* Asymmetric Architectural Lock Screen Stage */}
      <div className="relative z-10 w-full max-w-[1260px] mx-auto px-5 sm:px-8 lg:px-12 py-8 lg:py-10 min-h-screen flex flex-col lg:grid lg:grid-cols-12 lg:gap-10 items-center">
        {/* Left Editorial Lock Showcase (Desktop) */}
        <section
          aria-label="LabLens Lock Screen"
          className="hidden lg:flex lg:col-span-7 flex-col justify-between self-stretch py-6 pr-8 pointer-events-none"
        >
          {/* Minimalist Brand Header */}
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-full overflow-hidden border border-white/20 bg-white/95 shadow-[0_8px_24px_rgba(0,0,0,0.45)] shrink-0">
              <img
                src={logoImg}
                alt="LabLens Crest"
                className="w-full h-full object-cover scale-105"
              />
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className="text-lg font-semibold tracking-[-0.02em] text-white">
                  LabLens
                </span>
                <span className="text-xs font-medium text-zinc-400">
                  Clinical
                </span>
              </div>
              <span
                aria-hidden="true"
                className="w-4 h-4 rounded bg-emerald-500/12 border border-emerald-400/25 flex items-center justify-center"
              >
                <svg className="w-2.5 h-2.5 text-emerald-400" viewBox="0 0 12 12" fill="currentColor">
                  <rect x="4.75" y="1.5" width="2.5" height="9" rx="0.6" />
                  <rect x="1.5" y="4.75" width="9" height="2.5" rx="0.6" />
                </svg>
              </span>
            </div>
          </div>

          {/* Lower Editorial Lock Clock & Statement (Leaves Sculpture Open Above) */}
          <div className="max-w-lg space-y-6 pb-2">
            <div>
              <div
                data-testid="lockscreen-clock"
                className="text-[5rem] font-light tracking-[-0.045em] leading-none text-white/95 tabular-nums drop-shadow-[0_8px_28px_rgba(0,0,0,0.45)]"
              >
                {clock.time}
              </div>
              <div className="mt-2.5 text-sm font-medium text-zinc-300/85 tracking-[0.015em]">
                {clock.date}
              </div>
            </div>

            {/* Subtle clinical ECG pulse hairline divider */}
            <div className="flex items-center gap-2" aria-hidden="true">
              <svg
                className="w-28 h-5 text-emerald-400/75"
                viewBox="0 0 112 20"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <defs>
                  <linearGradient id="lockEcgFade" x1="0" y1="0" x2="112" y2="0" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="rgba(52,211,153,0.75)" />
                    <stop offset="60%" stopColor="rgba(52,211,153,0.45)" />
                    <stop offset="100%" stopColor="rgba(255,255,255,0)" />
                  </linearGradient>
                </defs>
                <path
                  d="M0 11 H24 L29 11 L33 4 L38 17 L43 8 L47 11 H112"
                  stroke="url(#lockEcgFade)"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            <div>
              <h1 className="text-[2.1rem] xl:text-[2.35rem] font-semibold tracking-[-0.03em] leading-[1.15] text-white">
                Your laboratory data,
                <span className="block text-zinc-300/85 font-normal">
                  rendered with clarity.
                </span>
              </h1>
              <p className="mt-4 text-xs font-medium text-zinc-400 tracking-[0.01em] flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span>Verified Reference Intervals</span>
                <span className="text-zinc-600" aria-hidden="true">·</span>
                <span>Longitudinal Biomarker Trends</span>
                <span className="text-zinc-600" aria-hidden="true">·</span>
                <span>Private Cloud Vault</span>
              </p>
            </div>
          </div>
        </section>

        {/* Right Architectural Carbon Access Surface */}
        <main className="w-full max-w-[424px] lg:col-span-5 lg:ml-auto my-auto flex flex-col items-center lg:items-stretch">
          {/* Compact Mobile/Tablet Brand & Clock Lockup */}
          <div className="flex lg:hidden flex-col items-center text-center mb-6">
            <div className="text-4xl font-light tracking-[-0.04em] text-white/95 tabular-nums">
              {clock.time}
            </div>
            <div className="text-[11px] font-medium text-zinc-400 mt-0.5 mb-4">
              {clock.date}
            </div>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-full overflow-hidden border border-white/20 bg-white/95 shadow-lg">
                <img
                  src={logoImg}
                  alt="LabLens Crest"
                  className="w-full h-full object-cover scale-105"
                />
              </div>
              <span className="text-xl font-semibold tracking-[-0.02em] text-white">
                LabLens
              </span>
            </div>
          </div>

          {/* Sculpted Matte Carbon Access Card */}
          <div className="relative w-full rounded-[24px] bg-[#121215]/[0.92] backdrop-blur-xl border border-white/[0.10] shadow-[0_32px_90px_rgba(0,0,0,0.82),inset_0_1px_0_rgba(255,255,255,0.08)] overflow-hidden">
            {/* Subtle monochrome top rim highlight */}
            <div className="absolute top-0 inset-x-10 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent pointer-events-none" />

            <div className="p-6 sm:p-8">
              {/* Calm Editorial Access Heading */}
              <div className="mb-6">
                <h2 className="text-xl font-semibold tracking-[-0.02em] text-white">
                  {mode === 'login'
                    ? 'Unlock your vault'
                    : mode === 'register'
                    ? 'Create your account'
                    : 'Account recovery'}
                </h2>
                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                  {mode === 'login'
                    ? 'Sign in to access your verified laboratory reports and trends.'
                    : mode === 'register'
                    ? 'Set up your private clinical archive and health tracking workspace.'
                    : forgotStep === 1
                    ? 'Enter your registered email to generate a recovery token.'
                    : 'Enter your recovery token and choose a new password.'}
                </p>
              </div>

              {/* Clean Segmented Mode Switcher */}
              {mode !== 'forgot' && (
                <div
                  role="tablist"
                  aria-label="Account access mode"
                  className="grid grid-cols-2 gap-1 p-1 mb-6 rounded-xl bg-white/[0.04] border border-white/[0.07]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'login'}
                    onClick={() => switchMode('login')}
                    className={`py-2 text-xs font-medium rounded-lg transition-all duration-150 cursor-pointer whitespace-nowrap ${
                      mode === 'login'
                        ? 'bg-white/[0.12] text-white shadow-[0_2px_10px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.12)]'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'register'}
                    onClick={() => switchMode('register')}
                    className={`py-2 text-xs font-medium rounded-lg transition-all duration-150 cursor-pointer whitespace-nowrap ${
                      mode === 'register'
                        ? 'bg-white/[0.12] text-white shadow-[0_2px_10px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.12)]'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Create Account
                  </button>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="mb-4 p-3 rounded-xl bg-rose-500/12 border border-rose-400/30 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
                  <span className="text-rose-100 text-xs leading-relaxed">{error}</span>
                </div>
              )}

              {successMessage && (
                <div
                  role="status"
                  className="mb-4 p-3 rounded-xl bg-emerald-500/12 border border-emerald-400/30 flex items-start gap-2.5"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-300" />
                  <span className="text-emerald-100 text-xs leading-relaxed">{successMessage}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} autoComplete="on" className="space-y-4">
                {mode === 'register' && (
                  <div>
                    <label
                      htmlFor="full-name"
                      className="block text-xs font-medium text-zinc-300 mb-1.5"
                    >
                      Full name
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="full-name"
                        name="name"
                        type="text"
                        autoComplete="name"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Aarav Sharma"
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.06] border border-white/[0.10] text-white text-sm placeholder:text-zinc-500 focus:outline-none focus:bg-white/[0.07] focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/15 transition-all"
                      />
                    </div>
                  </div>
                )}

                {!(mode === 'forgot' && forgotStep === 2) && (
                  <div>
                    <label
                      htmlFor="auth-email"
                      className="block text-xs font-medium text-zinc-300 mb-1.5"
                    >
                      Email address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-email"
                        name="email"
                        type="email"
                        autoComplete={mode === 'register' ? 'email' : 'username'}
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.06] border border-white/[0.10] text-white text-sm placeholder:text-zinc-500 focus:outline-none focus:bg-white/[0.07] focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/15 transition-all"
                      />
                    </div>
                  </div>
                )}

                {mode !== 'forgot' && (
                  <div>
                    <div className="flex justify-between items-center mb-1.5">
                      <label
                        htmlFor="auth-password"
                        className="text-xs font-medium text-zinc-300"
                      >
                        Password
                      </label>
                      {mode === 'login' && (
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          className="text-xs font-medium text-zinc-200/85 hover:text-white transition-colors cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                        required={!(lockedUser && onUnlockExisting)}
                        minLength={mode === 'register' ? 6 : undefined}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-10 pr-11 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.06] border border-white/[0.10] text-white text-sm placeholder:text-zinc-500 focus:outline-none focus:bg-white/[0.07] focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/15 transition-all"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white transition-colors cursor-pointer p-1"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                {mode === 'forgot' && forgotStep === 2 && (
                  <>
                    <div>
                      <label
                        htmlFor="recovery-token"
                        className="block text-xs font-medium text-zinc-300 mb-1.5"
                      >
                        Recovery token
                      </label>
                      <input
                        id="recovery-token"
                        type="text"
                        required
                        value={recoveryToken}
                        onChange={(e) => setRecoveryToken(e.target.value)}
                        placeholder="Enter recovery token"
                        className="w-full px-4 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.10] text-white text-sm focus:outline-none focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/15"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="new-password"
                        className="block text-xs font-medium text-zinc-300 mb-1.5"
                      >
                        New password
                      </label>
                      <input
                        id="new-password"
                        name="new-password"
                        type="password"
                        autoComplete="new-password"
                        required
                        minLength={6}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="New password (min 6 characters)"
                        className="w-full px-4 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.10] text-white text-sm focus:outline-none focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/15"
                      />
                    </div>
                  </>
                )}

                {/* Primary Executive White-on-Obsidian CTA */}
                <button
                  type="submit"
                  disabled={loading || googleLoading}
                  className="w-full mt-1 py-2.5 px-5 rounded-xl font-semibold text-sm text-zinc-950 bg-white hover:bg-white active:scale-[0.99] shadow-[0_10px_28px_rgba(0,0,0,0.4)] flex items-center justify-center gap-2 transition-all duration-150 cursor-pointer disabled:opacity-60"
                >
                  {loading ? (
                    <span className="inline-block w-4 h-4 border-2 border-slate-900 border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <>
                      <span>
                        {mode === 'login'
                          ? 'Sign In'
                          : mode === 'register'
                          ? 'Create Account'
                          : forgotStep === 1
                          ? 'Generate Recovery Token'
                          : 'Update Password'}
                      </span>
                      <ArrowRight className="w-4 h-4 stroke-[2]" />
                    </>
                  )}
                </button>
              </form>

              {mode !== 'forgot' && (
                <div className="mt-5">
                  <div className="flex items-center gap-3 my-4">
                    <div className="h-px flex-1 bg-white/[0.08]" />
                    <span className="text-[11px] font-medium text-zinc-500 whitespace-nowrap">
                      or continue with
                    </span>
                    <div className="h-px flex-1 bg-white/[0.08]" />
                  </div>

                  <button
                    type="button"
                    data-testid="google-signin-btn"
                    disabled={googleLoading || loading}
                    onClick={handleGoogleSignIn}
                    className="w-full py-2.5 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.10] border border-white/[0.11] text-white text-xs font-medium flex items-center justify-center gap-2.5 transition-all cursor-pointer disabled:opacity-60"
                  >
                    {googleLoading ? (
                      <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                        />
                      </svg>
                    )}
                    <span>{googleLoading ? 'Connecting Google Account…' : 'Continue with Google'}</span>
                  </button>
                </div>
              )}

              {/* Bottom Account Toggle */}
              <div className="mt-6 pt-4 border-t border-white/[0.07] text-center text-xs text-zinc-400">
                {mode === 'login' ? (
                  <p>
                    New to LabLens?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('register')}
                      className="font-medium text-white hover:text-white transition-colors cursor-pointer ml-1"
                    >
                      Create an account
                    </button>
                  </p>
                ) : (
                  <p>
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-medium text-white hover:text-white transition-colors cursor-pointer ml-1"
                    >
                      Sign in
                    </button>
                  </p>
                )}
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};
