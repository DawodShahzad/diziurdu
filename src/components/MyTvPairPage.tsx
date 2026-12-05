import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, LogOut, Tv } from 'lucide-react';
import { DiziLogo } from './DiziLogo';
import { approveTvPairCodeFromBrowser } from '../services/backendSync';
import { FallbackAvatarImg } from './FallbackAvatarImg';

interface MyTvPairPageProps {
  platformName: string;
  useCustomLogo?: boolean;
  customLogoUrl?: string;
  isLoggedIn: boolean;
  userName: string;
  userEmail: string;
  userAvatar: string;
  initialCode?: string;
  onOpenLogin: () => void;
  onOpenSignup: () => void;
  onSignOut: () => void;
  onGoHome: () => void;
}

export const MyTvPairPage: React.FC<MyTvPairPageProps> = ({
  platformName,
  useCustomLogo,
  customLogoUrl,
  isLoggedIn,
  userName,
  userEmail,
  userAvatar,
  initialCode = '',
  onOpenLogin,
  onOpenSignup,
  onSignOut,
  onGoHome
}) => {
  const normalizedInit = initialCode.replace(/\D/g, '').slice(0, 8);
  const [digits, setDigits] = useState<string[]>(() =>
    Array.from({ length: 8 }, (_, idx) => normalizedInit[idx] || '')
  );
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successCode, setSuccessCode] = useState<string | null>(null);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    const clean = initialCode.replace(/\D/g, '').slice(0, 8);
    if (clean.length > 0) {
      setDigits(Array.from({ length: 8 }, (_, idx) => clean[idx] || ''));
    }
  }, [initialCode]);

  const combinedCode = digits.join('');

  const handleDigitChange = (idx: number, rawVal: string) => {
    setErrorMsg(null);
    const cleaned = rawVal.replace(/\D/g, '');
    if (cleaned.length > 1) {
      // Handle pasted 8-digit string cleanly
      const next = [...digits];
      for (let i = 0; i < 8; i++) {
        if (i - idx >= 0 && cleaned[i - idx]) {
          next[i] = cleaned[i - idx];
        }
      }
      setDigits(next);
      const nextEmpty = Math.min(7, idx + cleaned.length);
      inputRefs.current[nextEmpty]?.focus();
      return;
    }

    const next = [...digits];
    next[idx] = cleaned;
    setDigits(next);
    if (cleaned && idx < 7) {
      inputRefs.current[idx + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[idx] && idx > 0) {
      inputRefs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      inputRefs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < 7) {
      inputRefs.current[idx + 1]?.focus();
    } else if (e.key === 'Enter') {
      void handleSubmit(e);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 8);
    if (!pasted) return;
    e.preventDefault();
    setDigits(Array.from({ length: 8 }, (_, idx) => pasted[idx] || ''));
    inputRefs.current[Math.min(7, pasted.length)]?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isLoggedIn) {
      onOpenLogin();
      return;
    }

    if (combinedCode.length !== 8) {
      setErrorMsg('Please enter all 8 digits shown on your TV.');
      return;
    }

    setIsSubmitting(true);
    const result = await approveTvPairCodeFromBrowser(combinedCode);
    setIsSubmitting(false);
    if (!result.ok) {
      setErrorMsg(result.error || 'Could not link your TV. Please verify the code.');
      return;
    }
    setSuccessCode(result.formattedCode || `${combinedCode.slice(0, 4)}-${combinedCode.slice(4)}`);
  };

  return (
    <div className="min-h-[100dvh] w-full bg-white text-[#18181b] flex flex-col justify-between font-sans">
      {/* Top Navbar */}
      <header className="w-full border-b border-zinc-200 px-5 sm:px-10 h-[72px] flex items-center justify-between">
        <button
          type="button"
          onClick={onGoHome}
          aria-label={platformName}
          className="flex items-center cursor-pointer"
        >
          {useCustomLogo && customLogoUrl ? (
            <img
              src={customLogoUrl}
              alt={platformName}
              referrerPolicy="no-referrer"
              className="h-8 w-auto max-w-[150px] object-contain"
            />
          ) : (
            <DiziLogo variant="red" size="md" className="h-8 w-auto" />
          )}
        </button>

        {isLoggedIn ? (
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <FallbackAvatarImg
                src={userAvatar}
                isLoggedIn={isLoggedIn}
                alt={userName || 'Account'}
                className="w-8 h-8 rounded-full object-cover border border-zinc-200"
              />
              <span className="hidden sm:inline text-sm font-semibold text-zinc-700 truncate max-w-[160px]">
                {userName || userEmail}
              </span>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-700 hover:text-black cursor-pointer px-2.5 py-1.5 rounded-lg hover:bg-zinc-100 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenLogin}
            className="text-sm sm:text-base font-bold text-[#18181b] hover:underline cursor-pointer"
          >
            Sign In
          </button>
        )}
      </header>

      {/* Center Code Card */}
      <main className="flex-1 flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-[440px]">
          {successCode ? (
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-8 text-center space-y-4 animate-in fade-in duration-200">
              <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h1 className="text-2xl font-bold text-zinc-900">Your TV is Connected</h1>
              <p className="text-sm text-zinc-600 leading-relaxed">
                Code <span className="font-mono font-bold text-zinc-900">{successCode}</span> has been verified for{' '}
                <span className="font-semibold text-zinc-900">{userName || userEmail}</span>. Your TV screen will sign in automatically.
              </p>
              <button
                type="button"
                onClick={onGoHome}
                className="w-full py-3 rounded-lg bg-[#e50914] hover:bg-[#d30812] text-white font-bold text-sm transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              <div>
                {isLoggedIn && (userName || userEmail) && (
                  <p className="text-lg font-medium text-zinc-700 mb-2">
                    Hi, <span className="font-bold text-zinc-900">{userName || userEmail}</span>!
                  </p>
                )}
                <h1 className="text-[28px] sm:text-[32px] font-bold text-zinc-900 leading-tight">
                  Enter the code displayed on your TV
                </h1>
              </div>

              {!isLoggedIn && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 font-medium">
                    <Tv className="w-4 h-4 shrink-0 text-amber-700" />
                    Sign in to link your account to your TV.
                  </span>
                  <button
                    type="button"
                    onClick={onOpenLogin}
                    className="shrink-0 font-bold text-[#e50914] hover:underline cursor-pointer"
                  >
                    Sign In
                  </button>
                </div>
              )}

              {/* 8-Slot Code Input (4 digits - 4 digits matching Netflix reference) */}
              <div
                onPaste={handlePaste}
                className="flex items-center justify-between gap-1.5 sm:gap-2"
              >
                <div className="flex items-center gap-1.5 sm:gap-2">
                  {[0, 1, 2, 3].map((idx) => (
                    <input
                      key={idx}
                      ref={(el) => {
                        inputRefs.current[idx] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      maxLength={8}
                      value={digits[idx]}
                      onChange={(e) => handleDigitChange(idx, e.target.value)}
                      onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                      aria-label={`Code digit ${idx + 1}`}
                      className="w-9 h-12 sm:w-11 sm:h-14 rounded-md border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black text-center text-xl sm:text-2xl font-bold text-zinc-900 outline-none transition-colors"
                    />
                  ))}
                </div>

                <span className="text-xl font-bold text-zinc-400 select-none px-0.5">-</span>

                <div className="flex items-center gap-1.5 sm:gap-2">
                  {[4, 5, 6, 7].map((idx) => (
                    <input
                      key={idx}
                      ref={(el) => {
                        inputRefs.current[idx] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      maxLength={8}
                      value={digits[idx]}
                      onChange={(e) => handleDigitChange(idx, e.target.value)}
                      onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                      aria-label={`Code digit ${idx + 1}`}
                      className="w-9 h-12 sm:w-11 sm:h-14 rounded-md border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black text-center text-xl sm:text-2xl font-bold text-zinc-900 outline-none transition-colors"
                    />
                  ))}
                </div>
              </div>

              {errorMsg && (
                <p className="text-sm font-semibold text-[#e50914] bg-rose-50 border border-rose-200 rounded-lg px-3.5 py-2.5">
                  {errorMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-3.5 rounded-md bg-[#e50914] hover:bg-[#d30812] disabled:opacity-60 text-white font-bold text-base transition-colors cursor-pointer flex items-center justify-center gap-2"
              >
                {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isLoggedIn ? 'Enter Code to Continue' : 'Sign In & Continue'}</span>
              </button>

              {!isLoggedIn && (
                <p className="text-sm text-zinc-600 text-center">
                  New to {platformName}?{' '}
                  <button
                    type="button"
                    onClick={onOpenSignup}
                    className="font-bold text-zinc-900 hover:underline cursor-pointer"
                  >
                    Sign up now
                  </button>
                  .
                </p>
              )}
            </form>
          )}
        </div>
      </main>

      {/* Clean Minimal Footer */}
      <footer className="w-full bg-zinc-100 border-t border-zinc-200 px-5 sm:px-10 py-5 text-xs text-zinc-500">
        <div className="max-w-[900px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <span>Questions? Connect your TV using {platformName} mobile or desktop.</span>
          <span>{platformName} TV Pairing</span>
        </div>
      </footer>
    </div>
  );
};
