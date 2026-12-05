import React, { useState } from 'react';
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
  registerWithEmailPassword,
  signInWithEmailPassword,
  sendFirebasePasswordReset,
  getFirebaseErrorCode,
  isFirebaseEmailPasswordDisabledError,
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
      const code = getFirebaseErrorCode(err);
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setError(code ? formatFirebaseAuthError(err) : err instanceof Error ? err.message : 'Google sign-in failed.');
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

        // 1. Try Firebase Cloud Email/Password sign-in first for cross-session persistence
        let loggedInViaFirebase = false;
        try {
          const fbUser = await signInWithEmailPassword(targetEmail, targetPass);
          const syncedUser = await syncFirebaseUserToBackend(fbUser, targetPass);
          loggedInViaFirebase = true;
          onSuccess(syncedUser);
        } catch (fbErr: unknown) {
          const code = getFirebaseErrorCode(fbErr);
          const shouldFallbackToLocalDb =
            isFirebaseEmailPasswordDisabledError(fbErr) ||
            code === 'auth/user-not-found' ||
            code === 'auth/invalid-credential' ||
            code === 'auth/wrong-password' ||
            code === 'auth/network-request-failed';
          if (!shouldFallbackToLocalDb) {
            throw fbErr;
          }
        }

        // 2. Fallback to backend SQLite authentication
        if (!loggedInViaFirebase) {
          const res = await ApiClient.login(targetEmail, targetPass);
          saveLastEmail(targetEmail);
          onSuccess(res.user);
        }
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

        // 1. Try registering in Firebase Cloud Auth first so credentials persist permanently
        let registeredViaFirebase = false;
        try {
          const fbUser = await registerWithEmailPassword(targetEmail, password, cleanName);
          const syncedUser = await syncFirebaseUserToBackend(fbUser, password, cleanName);
          registeredViaFirebase = true;
          onSuccess(syncedUser);
        } catch (fbErr: unknown) {
          const code = getFirebaseErrorCode(fbErr);
          if (code === 'auth/email-already-in-use') {
            throw new Error('An account with this email already exists. Please switch to Sign In.');
          }
          if (code === 'auth/weak-password') {
            throw new Error('Password must be at least 6 characters long.');
          }
          if (!isFirebaseEmailPasswordDisabledError(fbErr) && code !== 'auth/network-request-failed') {
            throw fbErr;
          }
        }

        // 2. Graceful fallback to backend SQLite when Email/Password provider is not yet enabled in Firebase Console
        if (!registeredViaFirebase) {
          await ApiClient.register({
            email: targetEmail,
            password,
            full_name: cleanName,
            role: 'patient',
          });
          const res = await ApiClient.login(targetEmail, password);
          saveLastEmail(targetEmail);
          onSuccess(res.user);
        }
      } else if (mode === 'forgot') {
        if (forgotStep === 1) {
          if (!targetEmail) {
            throw new Error('Please enter your registered email address.');
          }
          // Send Firebase reset email if enabled (non-blocking) alongside backend request
          void sendFirebasePasswordReset(targetEmail).catch(() => {});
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
      const code = getFirebaseErrorCode(err);
      const msg = code ? formatFirebaseAuthError(err) : err instanceof Error ? err.message : 'Authentication request failed.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full flex flex-col justify-center items-center overflow-x-hidden bg-[#020712] select-none px-4 py-6">
      {/* Original Cinematic Live Medical Wallpaper (Lock Screen Only) */}
      <DnaMedicalBackground />

      {/* Subtle center focus vignette preserving glowing wallpaper sculptures on both sides */}
      <div className="pointer-events-none fixed inset-0 z-[1] bg-[radial-gradient(ellipse_55%_65%_at_50%_52%,rgba(2,9,20,0.48)_0%,rgba(2,9,20,0.16)_58%,rgba(1,5,12,0.52)_100%)]" />

      {/* Session Resume Chip when locked from an authenticated session */}
      {lockedUser && onUnlockExisting && (
        <div className="fixed top-4 right-4 sm:top-5 sm:right-6 z-20">
          <button
            type="button"
            onClick={onUnlockExisting}
            className="px-4 py-2 rounded-xl bg-[#04111f]/95 hover:bg-[#071f33] border border-cyan-400/40 text-cyan-50 text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer shadow-[0_10px_28px_rgba(0,0,0,0.55)]"
          >
            <ShieldCheck className="w-4 h-4 text-cyan-300" />
            <span>Resume · {lockedUser.full_name}</span>
          </button>
        </div>
      )}

      {/* Centered Brand Crest + Sleek Obsidian Glass Sign-In Card */}
      <main className="relative z-10 w-full max-w-[420px] flex flex-col items-center">
        {/* Circular Medical Crest */}
        <div className="relative mb-3.5">
          <div className="absolute -inset-2.5 rounded-full border border-cyan-300/25 pointer-events-none" />
          <div className="relative w-[84px] h-[84px] rounded-full overflow-hidden flex items-center justify-center border-[2.5px] border-cyan-300/90 bg-gradient-to-br from-white via-[#dafbf8] to-[#98f0ea] shadow-[0_0_38px_rgba(34,211,238,0.55)]">
            <img
              src={logoImg}
              alt="LabLens Crest"
              className="w-full h-full object-cover scale-105"
            />
          </div>
          <div className="absolute -bottom-1 -right-1.5 px-2.5 py-0.5 rounded-full bg-[#04111f] border border-cyan-300/80 shadow-md flex items-center justify-center">
            <span className="text-[10px] font-extrabold tracking-widest text-cyan-200 font-mono">
              AI
            </span>
          </div>
        </div>

        {/* Display Wordmark */}
        <h1 className="text-center text-[2.25rem] sm:text-[2.5rem] font-extrabold tracking-[-0.03em] leading-none text-white drop-shadow-[0_6px_24px_rgba(0,0,0,0.8)]">
          LabLens
          <span className="text-[#38f2e6] ml-1.5 drop-shadow-[0_0_18px_rgba(56,242,230,0.5)]">AI</span>
        </h1>

        <p className="mt-2 mb-6 text-center text-[10.5px] font-mono font-bold uppercase tracking-[0.22em] text-cyan-200/85 drop-shadow-[0_2px_10px_rgba(0,0,0,0.75)]">
          PERSONAL LAB INTELLIGENCE · VERIFIED REPORT VAULT
        </p>

        {/* Sleek Dark Obsidian-Glass Sign-In Card */}
        <div className="relative w-full rounded-2xl bg-[#040f1c]/90 border border-cyan-400/25 shadow-[0_28px_80px_rgba(0,0,0,0.82),0_0_40px_rgba(34,211,238,0.12)] overflow-hidden">
          <div className="absolute top-0 inset-x-0 h-[1.5px] bg-gradient-to-r from-transparent via-cyan-300/85 to-transparent" />

          {/* Clean Mode Tabs */}
          {mode !== 'forgot' && (
            <div className="grid grid-cols-2 border-b border-cyan-400/15 bg-[#051526]/70">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`py-3 text-xs font-bold tracking-wider uppercase transition-all cursor-pointer border-b-2 ${
                  mode === 'login'
                    ? 'text-white border-cyan-300 bg-cyan-400/10'
                    : 'text-slate-400 border-transparent hover:text-cyan-100'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`py-3 text-xs font-bold tracking-wider uppercase transition-all cursor-pointer border-b-2 ${
                  mode === 'register'
                    ? 'text-white border-cyan-300 bg-cyan-400/10'
                    : 'text-slate-400 border-transparent hover:text-cyan-100'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          <div className="p-6 sm:p-7">
            {mode === 'forgot' && (
              <div className="mb-4">
                <h2 className="text-base font-bold text-white">Account Recovery</h2>
                <p className="text-xs text-teal-100/75 mt-0.5">
                  {forgotStep === 1
                    ? 'Enter your registered email to receive recovery instructions (or enter an issued reset token).'
                    : 'Enter your issued recovery token and set your new password.'}
                </p>
                {forgotStep === 1 && (
                  <button
                    type="button"
                    onClick={() => setForgotStep(2)}
                    className="mt-1.5 text-[11px] font-semibold text-[#7bf7ec] hover:underline cursor-pointer"
                  >
                    Already have a recovery token? Enter it here
                  </button>
                )}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mb-4 p-3 rounded-xl bg-rose-500/18 border border-rose-300/40 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
                <span className="text-rose-100 text-xs leading-relaxed">{error}</span>
              </div>
            )}

            {successMessage && (
              <div
                role="status"
                className="mb-4 p-3 rounded-xl bg-emerald-400/18 border border-emerald-300/40 flex items-start gap-2.5"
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
                    className="block text-[11px] font-bold uppercase tracking-[0.12em] text-teal-50 mb-1.5"
                  >
                    FULL NAME
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-teal-200/75 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="full-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Aarav Sharma"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#062d38] border border-[#2a6f7a] text-white text-sm placeholder:text-teal-200/45 focus:outline-none focus:border-[#7bf7ec] focus:ring-1 focus:ring-[#7bf7ec]/40 transition-all"
                    />
                  </div>
                </div>
              )}

              {!(mode === 'forgot' && forgotStep === 2) && (
                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-[11px] font-bold uppercase tracking-[0.12em] text-teal-50 mb-1.5"
                  >
                    EMAIL ADDRESS
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-teal-200/75 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-email"
                      name="email"
                      type="email"
                      autoComplete={mode === 'register' ? 'email' : 'username'}
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#062d38] border border-[#2a6f7a] text-white text-sm placeholder:text-teal-200/45 focus:outline-none focus:border-[#7bf7ec] focus:ring-1 focus:ring-[#7bf7ec]/40 transition-all"
                    />
                  </div>
                </div>
              )}

              {mode !== 'forgot' && (
                <div>
                  <div className="flex justify-between items-center mb-1.5">
                    <label
                      htmlFor="auth-password"
                      className="text-[11px] font-bold uppercase tracking-[0.12em] text-teal-50"
                    >
                      PASSWORD
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-[11px] font-medium text-teal-200 hover:text-white transition-colors cursor-pointer"
                      >
                        Forgot?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-teal-200/75 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                      className="w-full pl-10 pr-11 py-2.5 rounded-xl bg-[#062d38] border border-[#2a6f7a] text-white text-sm placeholder:text-teal-200/45 focus:outline-none focus:border-[#7bf7ec] focus:ring-1 focus:ring-[#7bf7ec]/40 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-teal-200/75 hover:text-white transition-colors cursor-pointer p-1"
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
                      className="block text-[11px] font-bold uppercase tracking-[0.12em] text-teal-50 mb-1.5"
                    >
                      RECOVERY TOKEN
                    </label>
                    <input
                      id="recovery-token"
                      type="text"
                      required
                      value={recoveryToken}
                      onChange={(e) => setRecoveryToken(e.target.value)}
                      placeholder="Enter recovery token"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#062d38] border border-[#2a6f7a] text-white text-sm focus:outline-none focus:border-[#7bf7ec]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="new-password"
                      className="block text-[11px] font-bold uppercase tracking-[0.12em] text-teal-50 mb-1.5"
                    >
                      NEW PASSWORD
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
                      className="w-full px-4 py-2.5 rounded-xl bg-[#062d38] border border-[#2a6f7a] text-white text-sm focus:outline-none focus:border-[#7bf7ec]"
                    />
                  </div>
                </>
              )}

              {/* Primary Aqua-Teal Sign In CTA */}
              <button
                type="submit"
                disabled={loading || googleLoading}
                className="w-full py-3 px-6 rounded-xl font-extrabold text-sm tracking-[0.12em] uppercase text-[#022028] bg-gradient-to-r from-[#4ae2d8] via-[#75f4ea] to-[#34c9c3] hover:brightness-105 hover:-translate-y-[1px] active:translate-y-0 shadow-[0_8px_26px_rgba(74,226,216,0.32)] flex items-center justify-center gap-2 transition-all duration-200 cursor-pointer disabled:opacity-60"
              >
                {loading ? (
                  <span className="inline-block w-4 h-4 border-2 border-[#022028] border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span>
                      {mode === 'login'
                        ? 'SIGN IN'
                        : mode === 'register'
                        ? 'CREATE ACCOUNT'
                        : forgotStep === 1
                        ? 'RECOVER ACCOUNT'
                        : 'UPDATE PASSWORD'}
                    </span>
                    <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                  </>
                )}
              </button>
            </form>

            {mode !== 'forgot' && (
              <div className="mt-4">
                <div className="relative flex items-center justify-center my-3">
                  <div className="w-full border-t border-teal-200/18" />
                  <span className="px-2.5 text-[10px] font-mono uppercase tracking-wider text-teal-200/70 bg-[#042129] shrink-0">
                    or cloud sync
                  </span>
                  <div className="w-full border-t border-teal-200/18" />
                </div>

                <button
                  type="button"
                  data-testid="google-signin-btn"
                  disabled={googleLoading || loading}
                  onClick={handleGoogleSignIn}
                  className="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-teal-50 text-[#07262e] text-xs font-bold flex items-center justify-center gap-2.5 shadow-sm transition-colors cursor-pointer disabled:opacity-60"
                >
                  {googleLoading ? (
                    <span className="inline-block w-4 h-4 border-2 border-[#07262e] border-t-transparent rounded-full animate-spin" />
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
                <p className="mt-2.5 text-center text-[11px] text-teal-100/65 leading-relaxed">
                  Use Continue with Google for instant cloud persistence across sessions, or sign in with your saved email &amp; password.
                </p>
              </div>
            )}

            {/* Bottom Account Link */}
            <div className="mt-5 pt-4 border-t border-teal-200/16 text-center text-xs text-teal-100/75">
              {mode === 'login' ? (
                <p>
                  Need an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="font-bold text-[#7bf7ec] hover:text-white transition-colors cursor-pointer ml-1"
                  >
                    Register here
                  </button>
                </p>
              ) : (
                <p>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="font-bold text-[#7bf7ec] hover:text-white transition-colors cursor-pointer ml-1"
                  >
                    Sign in here
                  </button>
                </p>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
