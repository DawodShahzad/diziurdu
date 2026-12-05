import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Delete, Loader2, RefreshCw, Smartphone, Tv } from 'lucide-react';
import { DiziLogo } from '../DiziLogo';
import {
  signInWithEmail,
  signUpWithEmail,
  sendResetPassword,
  formatFirebaseAuthError,
  setStoredTvSessionToken,
  type User
} from '../../firebase';
import {
  createTvPairCodeSession,
  pollTvPairStatus,
  type HydratedCloudState,
  type TvPairCreateResponse
} from '../../services/backendSync';
import { isTvBackKey, isTvConfirmKey } from './types';

interface TvLoginOverlayProps {
  platformName: string;
  useCustomLogo?: boolean;
  customLogoUrl?: string;
  onTvSessionPaired: (cloudState: HydratedCloudState, tvSessionToken: string) => void;
  onEmailAuthSuccess: (user: User, extra?: { name?: string }) => void;
  onClose: () => void;
}

type SignInMode = 'phone' | 'remote';
type RemoteFormMode = 'login' | 'signup' | 'forgot';
type FocusZone = 'mode_tabs' | 'phone_action' | 'keyboard' | 'form';

interface KeySpec {
  id: string;
  label: string;
  value?: string;
  action?: 'space' | 'backspace' | 'clear' | 'shift' | 'symbols';
  span?: number;
}

const DOMAIN_ROW: KeySpec[] = [
  { id: 'dom-com', label: '.com', value: '.com', span: 2 },
  { id: 'dom-gmail', label: '@gmail.com', value: '@gmail.com', span: 2 },
  { id: 'dom-hotmail', label: '@hotmail.com', value: '@hotmail.com', span: 2 }
];

const LOWER_ROWS: KeySpec[][] = [
  ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => ({ id: k, label: k, value: k })),
  ['g', 'h', 'i', 'j', 'k', 'l'].map((k) => ({ id: k, label: k, value: k })),
  ['m', 'n', 'o', 'p', 'q', 'r'].map((k) => ({ id: k, label: k, value: k })),
  ['s', 't', 'u', 'v', 'w', 'x'].map((k) => ({ id: k, label: k, value: k })),
  ['y', 'z', '1', '2', '3', '4'].map((k) => ({ id: k, label: k, value: k })),
  ['5', '6', '7', '8', '9', '0'].map((k) => ({ id: k, label: k, value: k }))
];

const SYMBOL_ROWS: KeySpec[][] = [
  ['@', '.', '_', '-', '+', '!'].map((k) => ({ id: `sym-${k}`, label: k, value: k })),
  ['#', '$', '%', '&', '*', '?'].map((k) => ({ id: `sym-${k}`, label: k, value: k })),
  ['/', '=', '~', '^', '(', ')'].map((k) => ({ id: `sym-${k}`, label: k, value: k })),
  ['[', ']', '{', '}', ':', ';'].map((k) => ({ id: `sym-${k}`, label: k, value: k })),
  ['1', '2', '3', '4', '5', '6'].map((k) => ({ id: `sym-${k}`, label: k, value: k })),
  ['7', '8', '9', '0', ',', "'"].map((k) => ({ id: `sym-${k}`, label: k, value: k }))
];

const REMEMBER_EMAIL_KEY = 'dizi_tv_remember_email';

export const TvLoginOverlay: React.FC<TvLoginOverlayProps> = ({
  platformName,
  useCustomLogo,
  customLogoUrl,
  onTvSessionPaired,
  onEmailAuthSuccess,
  onClose
}) => {
  const [signInMode, setSignInMode] = useState<SignInMode>('phone');
  const [focusZone, setFocusZone] = useState<FocusZone>('mode_tabs');
  const [modeTabIdx, setModeTabIdx] = useState<number>(0); // 0 = Use Phone, 1 = Use Remote

  // Use Phone state (QR + 8-digit pairing code)
  const [pairSession, setPairSession] = useState<TvPairCreateResponse | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [isLoadingPair, setIsLoadingPair] = useState<boolean>(true);
  const [pairStatusMsg, setPairStatusMsg] = useState<string>(
    'Scan the QR code or enter this code at /mytv'
  );
  const [pairSuccess, setPairSuccess] = useState<boolean>(false);

  // Use Remote state
  const [remoteFormMode, setRemoteFormMode] = useState<RemoteFormMode>('login');
  const [rememberEmail, setRememberEmail] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(REMEMBER_EMAIL_KEY));
    } catch {
      return true;
    }
  });
  const [fullName, setFullName] = useState<string>('');
  const [email, setEmail] = useState<string>(() => {
    try {
      return localStorage.getItem(REMEMBER_EMAIL_KEY) || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState<string>('');
  const [activeInputField, setActiveInputField] = useState<'name' | 'email' | 'password'>('email');

  // Keyboard navigation state
  const [isShift, setIsShift] = useState<boolean>(false);
  const [isSymbols, setIsSymbols] = useState<boolean>(false);
  const [kbRow, setKbRow] = useState<number>(1);
  const [kbCol, setKbCol] = useState<number>(0);

  // Right form focus index
  const [formFocusIdx, setFormFocusIdx] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://diziurdu.com';
  const hostDisplay = typeof window !== 'undefined' ? window.location.host : 'diziurdu.com';

  const startFreshPairSession = useCallback(async () => {
    setIsLoadingPair(true);
    setPairSuccess(false);
    setPairStatusMsg('Waiting for approval from your phone or tablet...');
    const created = await createTvPairCodeSession();
    if (!created) {
      setPairStatusMsg('Could not reach pairing server. Press Refresh to try again.');
      setIsLoadingPair(false);
      return;
    }
    setPairSession(created);
    const pairUrl = `${origin}/mytv?code=${encodeURIComponent(created.formattedCode)}`;
    try {
      const url = await QRCode.toDataURL(pairUrl, {
        width: 240,
        margin: 1,
        color: { dark: '#0a0a0c', light: '#ffffff' }
      });
      setQrDataUrl(url);
    } catch {
      setQrDataUrl('');
    }
    setIsLoadingPair(false);
  }, [origin]);

  useEffect(() => {
    void startFreshPairSession();
  }, [startFreshPairSession]);

  // Poll backend every 2s while on Use Phone tab and auto-refresh cleanly at 10-minute expiration
  useEffect(() => {
    if (!pairSession || pairSuccess) return;
    let cancelled = false;
    const expiresAtMs = pairSession.expiresAt || Date.now() + 10 * 60 * 1000;
    const msUntilExpiry = Math.max(1000, expiresAtMs - Date.now());

    const expiryTimer = window.setTimeout(() => {
      if (!cancelled) {
        void startFreshPairSession();
      }
    }, msUntilExpiry);

    const timer = window.setInterval(async () => {
      if (cancelled) return;
      if (Date.now() >= expiresAtMs) {
        void startFreshPairSession();
        return;
      }
      const status = await pollTvPairStatus(pairSession.code, pairSession.secret);
      if (cancelled || !status) return;
      if (status.status === 'expired') {
        void startFreshPairSession();
      } else if (status.status === 'approved' && status.tvSessionToken && status.cloudState) {
        setPairSuccess(true);
        setPairStatusMsg('Connected! Signing in...');
        setStoredTvSessionToken(status.tvSessionToken);
        const token = status.tvSessionToken;
        const cloud = status.cloudState;
        window.setTimeout(() => {
          onTvSessionPaired(cloud, token);
        }, 450);
      }
    }, 2000);

    return () => {
      cancelled = true;
      window.clearTimeout(expiryTimer);
      window.clearInterval(timer);
    };
  }, [pairSession, pairSuccess, onTvSessionPaired, startFreshPairSession]);

  // Build keyboard rows dynamically based on shift / symbols
  const keyboardRows: KeySpec[][] = useMemo(() => {
    const mainGrid = (isSymbols ? SYMBOL_ROWS : LOWER_ROWS).map((row) =>
      row.map((k) => {
        if (!isSymbols && isShift && k.value && /^[a-z]$/.test(k.value)) {
          const upper = k.value.toUpperCase();
          return { ...k, label: upper, value: upper };
        }
        return k;
      })
    );
    const controlRow: KeySpec[] = [
      { id: 'key-space', label: 'Space', action: 'space', span: 2 },
      { id: 'key-at', label: '@', value: '@' },
      { id: 'key-shift', label: isShift ? 'ABC' : 'a/A', action: 'shift' },
      { id: 'key-sym', label: isSymbols ? 'abc' : '!#$', action: 'symbols' },
      { id: 'key-bksp', label: '⌫', action: 'backspace' }
    ];
    return [DOMAIN_ROW, ...mainGrid, controlRow];
  }, [isShift, isSymbols]);

  const applyKeySpec = (key: KeySpec) => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (key.action === 'shift') {
      setIsShift((s) => !s);
      return;
    }
    if (key.action === 'symbols') {
      setIsSymbols((s) => !s);
      return;
    }

    const updateTarget = (updater: (prev: string) => string) => {
      if (remoteFormMode === 'signup' && activeInputField === 'name') {
        setFullName(updater);
      } else if (activeInputField === 'password' && remoteFormMode !== 'forgot') {
        setPassword(updater);
      } else {
        setEmail(updater);
      }
    };

    if (key.action === 'backspace') {
      updateTarget((prev) => prev.slice(0, -1));
    } else if (key.action === 'clear') {
      updateTarget(() => '');
    } else if (key.action === 'space') {
      updateTarget((prev) => prev + ' ');
    } else if (key.value) {
      updateTarget((prev) => prev + key.value);
    }
  };

  // Determine ordered interactive controls inside right-hand form
  const formItems = useMemo(() => {
    if (remoteFormMode === 'forgot') {
      return ['email', 'submit', 'back'] as const;
    }
    if (remoteFormMode === 'signup') {
      return ['name', 'email', 'password', 'submit', 'back', 'switch_login'] as const;
    }
    return [
      'email',
      'password',
      'remember',
      'submit',
      'back',
      'forgot',
      'switch_signup'
    ] as const;
  }, [remoteFormMode]);

  const handleSubmitForm = async () => {
    if (isSubmitting) return;
    setErrorMsg(null);
    setInfoMsg(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    if (remoteFormMode === 'forgot') {
      setIsSubmitting(true);
      try {
        await sendResetPassword(cleanEmail);
        setInfoMsg(`Password reset email sent to ${cleanEmail}. Check your inbox.`);
      } catch (err) {
        setErrorMsg(formatFirebaseAuthError(err));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }

    if (remoteFormMode === 'signup') {
      if (fullName.trim().length < 2) {
        setErrorMsg('Please enter your full name.');
        return;
      }
      setIsSubmitting(true);
      try {
        const outcome = await signUpWithEmail(cleanEmail, password, fullName.trim());
        if (outcome.user) {
          onEmailAuthSuccess(outcome.user, { name: fullName.trim() });
        } else {
          setErrorMsg('This email already exists with Google. Please use Phone Sign-In.');
        }
      } catch (err) {
        setErrorMsg(formatFirebaseAuthError(err));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    setIsSubmitting(true);
    try {
      if (rememberEmail) {
        try {
          localStorage.setItem(REMEMBER_EMAIL_KEY, cleanEmail);
        } catch {}
      } else {
        try {
          localStorage.removeItem(REMEMBER_EMAIL_KEY);
        } catch {}
      }
      const outcome = await signInWithEmail(cleanEmail, password);
      if (outcome.user) {
        onEmailAuthSuccess(outcome.user);
      } else {
        setErrorMsg('This account uses Google Sign-In. Switch to "Use Phone" above to scan QR.');
      }
    } catch (err) {
      setErrorMsg(formatFirebaseAuthError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Full 6-button remote D-pad handling
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey) return;

      // Allow typing normally if focused directly inside an HTML input
      const isDirectTextTyping =
        e.target instanceof HTMLInputElement &&
        e.key !== 'Escape' &&
        !e.key.startsWith('Arrow') &&
        e.key !== 'Enter';
      if (isDirectTextTyping) return;

      const isArrow =
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown';
      const isBack = isTvBackKey(e);
      const isConfirm = isTvConfirmKey(e);

      if (!isArrow && !isBack && !isConfirm) return;
      e.preventDefault();
      e.stopPropagation();

      if (isBack) {
        onClose();
        return;
      }

      if (focusZone === 'mode_tabs') {
        if (e.key === 'ArrowLeft') {
          setModeTabIdx(0);
          setSignInMode('phone');
        } else if (e.key === 'ArrowRight') {
          setModeTabIdx(1);
          setSignInMode('remote');
        } else if (e.key === 'ArrowDown') {
          if (signInMode === 'phone') {
            setFocusZone('phone_action');
          } else {
            setFocusZone('keyboard');
            setKbRow(1);
            setKbCol(0);
          }
        } else if (isConfirm) {
          setSignInMode(modeTabIdx === 0 ? 'phone' : 'remote');
          if (modeTabIdx === 0) setFocusZone('phone_action');
          else setFocusZone('keyboard');
        }
        return;
      }

      if (signInMode === 'phone' && focusZone === 'phone_action') {
        if (e.key === 'ArrowUp') {
          setFocusZone('mode_tabs');
        } else if (isConfirm) {
          void startFreshPairSession();
        }
        return;
      }

      if (signInMode === 'remote' && focusZone === 'keyboard') {
        const curRow = keyboardRows[kbRow] || [];
        if (e.key === 'ArrowUp') {
          if (kbRow === 0) {
            setFocusZone('mode_tabs');
          } else {
            const nextRow = kbRow - 1;
            const nextLen = keyboardRows[nextRow]?.length || 1;
            setKbRow(nextRow);
            setKbCol(Math.min(kbCol, nextLen - 1));
          }
        } else if (e.key === 'ArrowDown') {
          if (kbRow < keyboardRows.length - 1) {
            const nextRow = kbRow + 1;
            const nextLen = keyboardRows[nextRow]?.length || 1;
            setKbRow(nextRow);
            setKbCol(Math.min(kbCol, nextLen - 1));
          }
        } else if (e.key === 'ArrowLeft') {
          setKbCol((prev) => Math.max(0, prev - 1));
        } else if (e.key === 'ArrowRight') {
          if (kbCol < curRow.length - 1) {
            setKbCol(kbCol + 1);
          } else {
            setFocusZone('form');
            setFormFocusIdx(0);
          }
        } else if (isConfirm) {
          const spec = curRow[kbCol];
          if (spec) applyKeySpec(spec);
        }
        return;
      }

      if (signInMode === 'remote' && focusZone === 'form') {
        const curItem = formItems[formFocusIdx];
        if (e.key === 'ArrowLeft') {
          if (curItem === 'submit') {
            const backIdx = formItems.indexOf('back' as never);
            if (backIdx >= 0) {
              setFormFocusIdx(backIdx);
              return;
            }
          }
          setFocusZone('keyboard');
          setKbCol((keyboardRows[kbRow]?.length || 1) - 1);
        } else if (e.key === 'ArrowRight') {
          if (curItem === 'back') {
            const subIdx = formItems.indexOf('submit' as never);
            if (subIdx >= 0) setFormFocusIdx(subIdx);
          }
        } else if (e.key === 'ArrowUp') {
          if (formFocusIdx === 0) {
            setFocusZone('mode_tabs');
          } else {
            setFormFocusIdx((prev) => Math.max(0, prev - 1));
          }
        } else if (e.key === 'ArrowDown') {
          setFormFocusIdx((prev) => Math.min(formItems.length - 1, prev + 1));
        } else if (isConfirm) {
          if (curItem === 'name') {
            setActiveInputField('name');
            setFocusZone('keyboard');
          } else if (curItem === 'email') {
            setActiveInputField('email');
            setFocusZone('keyboard');
          } else if (curItem === 'password') {
            setActiveInputField('password');
            setFocusZone('keyboard');
          } else if (curItem === 'remember') {
            setRememberEmail((prev) => !prev);
          } else if (curItem === 'submit') {
            void handleSubmitForm();
          } else if (curItem === 'back') {
            onClose();
          } else if (curItem === 'forgot') {
            setErrorMsg(null);
            setInfoMsg(null);
            setRemoteFormMode('forgot');
            setActiveInputField('email');
            setFormFocusIdx(0);
          } else if (curItem === 'switch_signup') {
            setErrorMsg(null);
            setInfoMsg(null);
            setRemoteFormMode('signup');
            setActiveInputField('name');
            setFormFocusIdx(0);
          } else if (curItem === 'switch_login') {
            setErrorMsg(null);
            setInfoMsg(null);
            setRemoteFormMode('login');
            setActiveInputField('email');
            setFormFocusIdx(0);
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  });

  const activeFormKey = focusZone === 'form' ? formItems[formFocusIdx] : null;

  return (
    <div className="fixed inset-0 z-[150] bg-[#0a0a0d] text-white flex flex-col overflow-hidden select-none animate-in fade-in duration-200">
      {/* Subtle Top Radial Backdrop */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse 75% 55% at 50% 0%, rgba(255,255,255,0.06) 0%, rgba(10,10,13,0.95) 65%, #0a0a0d 100%)'
        }}
      />

      {/* Top Header: Platform Brand Left + Mode Toggle Center */}
      <header className="relative z-10 w-full px-12 pt-8 pb-4 flex items-center justify-between">
        <div className="w-[150px] flex items-center">
          {useCustomLogo && customLogoUrl ? (
            <img
              src={customLogoUrl}
              alt={platformName}
              referrerPolicy="no-referrer"
              className="h-7 w-auto max-w-[140px] object-contain"
            />
          ) : (
            <DiziLogo variant="red" size="sm" className="h-7 w-auto" />
          )}
        </div>

        <div className="flex flex-col items-center">
          <h1 className="text-[22px] xl:text-[24px] font-bold text-white tracking-tight mb-3">
            Choose how to sign in
          </h1>

          {/* Segmented Mode Switcher (Use Phone | Use Remote) */}
          <div className="inline-flex items-center p-1 rounded-full bg-white/[0.08] border border-white/10">
            <button
              type="button"
              tabIndex={-1}
              onClick={() => {
                setModeTabIdx(0);
                setSignInMode('phone');
                setFocusZone('mode_tabs');
              }}
              className={`px-6 py-2 rounded-full text-sm font-semibold flex items-center gap-2 transition-all cursor-pointer outline-none ${
                focusZone === 'mode_tabs' && modeTabIdx === 0
                  ? 'bg-white text-black'
                  : signInMode === 'phone'
                  ? 'bg-white/[0.18] text-white'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              <span>Use Phone</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={() => {
                setModeTabIdx(1);
                setSignInMode('remote');
                setFocusZone('mode_tabs');
              }}
              className={`px-6 py-2 rounded-full text-sm font-semibold flex items-center gap-2 transition-all cursor-pointer outline-none ${
                focusZone === 'mode_tabs' && modeTabIdx === 1
                  ? 'bg-white text-black'
                  : signInMode === 'remote'
                  ? 'bg-white/[0.18] text-white'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <Tv className="w-4 h-4" />
              <span>Use Remote</span>
            </button>
          </div>
        </div>

        <div className="w-[150px] flex justify-end">
          <button
            type="button"
            tabIndex={-1}
            onClick={onClose}
            className="px-4 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-xs font-semibold text-zinc-300 cursor-pointer"
          >
            Back (Esc)
          </button>
        </div>
      </header>

      {/* Main Content Stage */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-12 pb-10">
        {signInMode === 'phone' ? (
          <div className="flex flex-col items-center gap-6 animate-in fade-in duration-200">
            <div className="flex items-stretch gap-5">
              {/* Step 1: QR Code & /mytv URL */}
              <div className="w-[330px] xl:w-[360px] rounded-2xl bg-white/[0.06] border border-white/12 p-7 flex flex-col items-center text-center">
                <span className="text-xs font-bold uppercase tracking-widest text-zinc-400 mb-3">
                  Step 1
                </span>

                <div className="w-[176px] h-[176px] rounded-xl bg-white p-2.5 flex items-center justify-center mb-4">
                  {isLoadingPair ? (
                    <Loader2 className="w-8 h-8 text-zinc-800 animate-spin" />
                  ) : qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="Scan QR code to sign in"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-zinc-700 font-semibold px-3">
                      QR unavailable — use URL below
                    </span>
                  )}
                </div>

                <p className="text-[15px] font-semibold text-white leading-snug">
                  Point your phone or tablet camera at the QR code
                </p>

                <div className="w-full flex items-center gap-3 my-3.5 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  <div className="flex-1 h-px bg-white/12" />
                  <span>OR</span>
                  <div className="flex-1 h-px bg-white/12" />
                </div>

                <p className="text-sm text-zinc-300">
                  Go to{' '}
                  <span className="font-bold text-white">{hostDisplay}/mytv</span>
                </p>
              </div>

              {/* Step 2: 8-Digit Code Confirmation */}
              <div className="w-[350px] xl:w-[380px] rounded-2xl bg-white/[0.06] border border-white/12 p-7 flex flex-col items-center justify-center text-center">
                <span className="text-xs font-bold uppercase tracking-widest text-zinc-400 mb-3">
                  Step 2
                </span>
                <p className="text-[16px] font-semibold text-zinc-200 max-w-[260px] leading-snug mb-6">
                  Confirm this code on your phone or tablet
                </p>

                <div className="px-6 py-4 rounded-xl bg-black/45 border border-white/15 mb-5">
                  <span className="text-[40px] xl:text-[44px] font-extrabold tracking-[0.06em] font-mono text-white leading-none">
                    {pairSession?.formattedCode || '••••-••••'}
                  </span>
                </div>

                <div className="flex items-center gap-2 text-xs text-zinc-300 min-h-[24px]">
                  {pairSuccess ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Loader2 className="w-3.5 h-3.5 text-zinc-400 animate-spin" />
                  )}
                  <span>{pairStatusMsg}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              tabIndex={-1}
              onClick={() => void startFreshPairSession()}
              className={`px-5 py-2.5 rounded-full text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer outline-none ${
                focusZone === 'phone_action'
                  ? 'bg-white text-black'
                  : 'bg-white/[0.10] text-zinc-200 hover:bg-white/[0.18]'
              }`}
            >
              <RefreshCw className="w-4 h-4" />
              <span>Generate New Code</span>
            </button>
          </div>
        ) : (
          /* TAB 2: USE REMOTE (Left On-Screen Keyboard + Right Form) */
          <div className="w-full max-w-[880px] flex items-start justify-center gap-12 animate-in fade-in duration-200">
            {/* Left Column: Full Remote Virtual Keyboard */}
            <div className="w-[360px] xl:w-[390px] shrink-0 space-y-2">
              {keyboardRows.map((row, rIdx) => {
                const isDomainRow = rIdx === 0;
                const isControlRow = rIdx === keyboardRows.length - 1;

                if (isDomainRow) {
                  return (
                    <div key={rIdx} className="grid grid-cols-3 gap-1.5 pb-1">
                      {row.map((keySpec, cIdx) => {
                        const isFocused =
                          focusZone === 'keyboard' && kbRow === rIdx && kbCol === cIdx;
                        return (
                          <button
                            key={keySpec.id}
                            type="button"
                            tabIndex={-1}
                            onClick={() => {
                              setFocusZone('keyboard');
                              setKbRow(rIdx);
                              setKbCol(cIdx);
                              applyKeySpec(keySpec);
                            }}
                            className={`h-10 rounded-lg text-xs font-semibold transition-colors cursor-pointer outline-none ${
                              isFocused
                                ? 'bg-white text-black font-bold'
                                : 'bg-white/[0.09] text-zinc-200 hover:bg-white/[0.16]'
                            }`}
                          >
                            {keySpec.label}
                          </button>
                        );
                      })}
                    </div>
                  );
                }

                if (isControlRow) {
                  return (
                    <div key={rIdx} className="grid grid-cols-6 gap-1.5 pt-1">
                      {row.map((keySpec, cIdx) => {
                        const isFocused =
                          focusZone === 'keyboard' && kbRow === rIdx && kbCol === cIdx;
                        return (
                          <button
                            key={keySpec.id}
                            type="button"
                            tabIndex={-1}
                            onClick={() => {
                              setFocusZone('keyboard');
                              setKbRow(rIdx);
                              setKbCol(cIdx);
                              applyKeySpec(keySpec);
                            }}
                            style={{
                              gridColumn: keySpec.span ? `span ${keySpec.span}` : undefined
                            }}
                            className={`h-11 rounded-lg text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer outline-none ${
                              isFocused
                                ? 'bg-white text-black font-bold'
                                : 'bg-white/[0.11] text-zinc-200 hover:bg-white/[0.18]'
                            }`}
                          >
                            {keySpec.action === 'backspace' ? (
                              <Delete className="w-4 h-4" />
                            ) : (
                              keySpec.label
                            )}
                          </button>
                        );
                      })}
                    </div>
                  );
                }

                return (
                  <div key={rIdx} className="grid grid-cols-6 gap-1.5">
                    {row.map((keySpec, cIdx) => {
                      const isFocused =
                        focusZone === 'keyboard' && kbRow === rIdx && kbCol === cIdx;
                      return (
                        <button
                          key={keySpec.id}
                          type="button"
                          tabIndex={-1}
                          onClick={() => {
                            setFocusZone('keyboard');
                            setKbRow(rIdx);
                            setKbCol(cIdx);
                            applyKeySpec(keySpec);
                          }}
                          className={`h-11 rounded-lg text-base font-medium flex items-center justify-center transition-colors cursor-pointer outline-none ${
                            isFocused
                              ? 'bg-white text-black font-bold'
                              : 'bg-white/[0.07] text-white hover:bg-white/[0.14]'
                          }`}
                        >
                          {keySpec.label}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            {/* Right Column: Sign In / Create Account / Reset Password Form */}
            <div className="w-[370px] xl:w-[400px] shrink-0 flex flex-col gap-3.5 pt-1">
              <h2 className="text-xl font-bold text-white">
                {remoteFormMode === 'signup'
                  ? 'Create Account'
                  : remoteFormMode === 'forgot'
                  ? 'Reset Password'
                  : 'Sign In'}
              </h2>

              {remoteFormMode === 'signup' && (
                <div>
                  <label className="block text-xs font-semibold text-zinc-400 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    onFocus={() => {
                      setActiveInputField('name');
                      setFocusZone('form');
                      const idx = formItems.indexOf('name' as never);
                      if (idx >= 0) setFormFocusIdx(idx);
                    }}
                    placeholder="Enter your name"
                    className={`w-full px-4 py-3 rounded-xl bg-white/[0.08] text-white placeholder-zinc-500 text-sm outline-none transition-all ${
                      activeFormKey === 'name' || activeInputField === 'name'
                        ? 'ring-2 ring-white'
                        : 'ring-1 ring-white/15'
                    }`}
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-zinc-400 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onFocus={() => {
                    setActiveInputField('email');
                    setFocusZone('form');
                    const idx = formItems.indexOf('email' as never);
                    if (idx >= 0) setFormFocusIdx(idx);
                  }}
                  placeholder="Email address"
                  className={`w-full px-4 py-3 rounded-xl bg-white/[0.08] text-white placeholder-zinc-500 text-sm outline-none transition-all ${
                    activeFormKey === 'email'
                      ? 'ring-2 ring-white'
                      : activeInputField === 'email'
                      ? 'ring-1 ring-white/60'
                      : 'ring-1 ring-white/15'
                  }`}
                />
              </div>

              {remoteFormMode !== 'forgot' && (
                <div>
                  <label className="block text-xs font-semibold text-zinc-400 mb-1">
                    Password
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onFocus={() => {
                      setActiveInputField('password');
                      setFocusZone('form');
                      const idx = formItems.indexOf('password' as never);
                      if (idx >= 0) setFormFocusIdx(idx);
                    }}
                    placeholder="Password"
                    className={`w-full px-4 py-3 rounded-xl bg-white/[0.08] text-white placeholder-zinc-500 text-sm outline-none transition-all ${
                      activeFormKey === 'password'
                        ? 'ring-2 ring-white'
                        : activeInputField === 'password'
                        ? 'ring-1 ring-white/60'
                        : 'ring-1 ring-white/15'
                    }`}
                  />
                </div>
              )}

              {remoteFormMode === 'login' && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setRememberEmail((prev) => !prev)}
                  className={`flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-sm text-left cursor-pointer outline-none ${
                    activeFormKey === 'remember'
                      ? 'bg-white text-black font-semibold'
                      : 'text-zinc-300'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded border flex items-center justify-center ${
                      rememberEmail
                        ? 'bg-[#e50914] border-[#e50914] text-white'
                        : 'border-zinc-500'
                    }`}
                  >
                    {rememberEmail && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  <span>Remember Email</span>
                </button>
              )}

              {errorMsg && (
                <p className="text-xs font-semibold text-rose-400 bg-rose-500/10 rounded-lg px-3 py-2">
                  {errorMsg}
                </p>
              )}
              {infoMsg && (
                <p className="text-xs font-semibold text-emerald-400 bg-emerald-500/10 rounded-lg px-3 py-2">
                  {infoMsg}
                </p>
              )}

              {/* Primary Action Row: Back + Sign In / Create / Send Reset */}
              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={onClose}
                  className={`flex-1 py-3 rounded-xl text-sm font-bold transition-colors cursor-pointer outline-none ${
                    activeFormKey === 'back'
                      ? 'bg-white text-black'
                      : 'bg-white/[0.12] text-white hover:bg-white/[0.20]'
                  }`}
                >
                  Back
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  disabled={isSubmitting}
                  onClick={() => void handleSubmitForm()}
                  className={`flex-[1.6] py-3 rounded-xl text-sm font-bold transition-colors cursor-pointer outline-none ${
                    activeFormKey === 'submit'
                      ? 'bg-white text-black'
                      : 'bg-[#e50914] hover:bg-[#f41924] text-white'
                  }`}
                >
                  {isSubmitting
                    ? 'Please wait...'
                    : remoteFormMode === 'forgot'
                    ? 'Send Reset Link'
                    : remoteFormMode === 'signup'
                    ? 'Sign Up'
                    : 'Sign In'}
                </button>
              </div>

              {/* Footer Links: Forgot Password & Sign Up Now */}
              <div className="flex items-center justify-between pt-2 text-xs font-semibold">
                {remoteFormMode === 'login' ? (
                  <>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => {
                        setErrorMsg(null);
                        setInfoMsg(null);
                        setRemoteFormMode('forgot');
                      }}
                      className={`px-2.5 py-1.5 rounded-lg cursor-pointer outline-none ${
                        activeFormKey === 'forgot'
                          ? 'bg-white text-black'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Forgot Password?
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => {
                        setErrorMsg(null);
                        setInfoMsg(null);
                        setRemoteFormMode('signup');
                      }}
                      className={`px-2.5 py-1.5 rounded-lg cursor-pointer outline-none ${
                        activeFormKey === 'switch_signup'
                          ? 'bg-white text-black'
                          : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      Sign Up Now
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => {
                      setErrorMsg(null);
                      setInfoMsg(null);
                      setRemoteFormMode('login');
                    }}
                    className={`px-2.5 py-1.5 rounded-lg cursor-pointer outline-none ${
                      activeFormKey === 'switch_login'
                        ? 'bg-white text-black'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    Already have an account? Sign In
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
