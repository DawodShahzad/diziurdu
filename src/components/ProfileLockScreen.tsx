import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Delete,
  Check,
  AlertCircle,
  MoreVertical,
  Fingerprint,
  KeyRound,
  ShieldCheck,
  Eye,
  EyeOff,
  X,
  LockOpen
} from 'lucide-react';
import { DiziLogo } from './DiziLogo';
import { authenticateNativeFingerprint, isFingerprintUnlockEnabled } from '../utils/biometricUnlock';
import { useDeviceLayout } from '../utils/deviceLayout';
import { FallbackAvatarImg } from './FallbackAvatarImg';
import {
  auth,
  hasPasswordProvider,
  hasGoogleProvider,
  reauthenticateCurrentUserWithPassword,
  reauthenticateCurrentUserWithGoogle,
  formatFirebaseAuthError,
  getStoredTvSessionToken,
} from '../firebase';
import {
  setCloudProfilePin,
  verifyCloudProfilePin,
  resetCloudProfilePin,
} from '../services/backendSync';

interface ProfileLockScreenProps {
  userAvatar: string;
  userName: string;
  userEmail?: string;
  platformName?: string;
  customLogoUrl?: string;
  expectedPin?: string;
  skipGlobalStorageWrite?: boolean;
  postAuthMode?: 'loading' | 'pin' | 'glide_home';
  isAvatarReady?: boolean;
  onUnlockGlideStart?: () => void;
  onPostAuthGlideComplete?: () => void;
  onUnlockSuccess: () => void;
  onResetLock?: () => void;
  isSettingUp?: boolean;
  onPinConfigured?: (newPin: string) => void;
  onCancelSetup?: () => void;
  onSignOut?: () => void;
}

export const ProfileLockScreen: React.FC<ProfileLockScreenProps> = ({
  userAvatar,
  userName,
  userEmail,
  platformName = 'Dizi Urdu',
  customLogoUrl,
  expectedPin,
  skipGlobalStorageWrite = false,
  postAuthMode,
  isAvatarReady = true,
  onUnlockGlideStart,
  onPostAuthGlideComplete,
  onUnlockSuccess,
  onResetLock,
  isSettingUp = false,
  onPinConfigured,
  onCancelSetup,
  onSignOut
}) => {
  const { isMobile: isMobileDeviceLayout, height: viewportHeight } = useDeviceLayout();
  const isCompactLandscape = isMobileDeviceLayout && viewportHeight <= 520;

  const isPostAuthLoading = postAuthMode === 'loading';
  const isPostAuthGlideHome = postAuthMode === 'glide_home';
  const isSplashCentered = isPostAuthLoading || isPostAuthGlideHome;

  const [pin, setPin] = useState<string>('');
  const [confirmPin, setConfirmPin] = useState<string>('');
  const [setupStep, setSetupStep] = useState<'create' | 'confirm'>('create');
  const pinRef = useRef<string>('');
  const confirmPinRef = useRef<string>('');
  const setupStepRef = useRef<'create' | 'confirm'>('create');
  const isVerifyingPinRef = useRef<boolean>(false);

  const [isError, setIsError] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isSuccess, setIsSuccess] = useState<boolean>(false);
  const isSuccessRef = useRef<boolean>(false);
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);
  const [resetPasswordInput, setResetPasswordInput] = useState<string>('');
  const [showResetPassword, setShowResetPassword] = useState<boolean>(false);
  const [resetNewPin, setResetNewPin] = useState<string>('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [isResetBusy, setIsResetBusy] = useState<boolean>(false);
  const [showOptionsMenu, setShowOptionsMenu] = useState<boolean>(false);
  const [showDesktopKeypad, setShowDesktopKeypad] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dizi_pin_desktop_keypad_pref') === 'true';
    } catch {
      return false;
    }
  });
  const usedOnScreenKeypadRef = useRef<boolean>(false);
  const [isUnlockGliding, setIsUnlockGliding] = useState<boolean>(false);
  const [glideMetrics, setGlideMetrics] = useState<{
    startLeft: number;
    startTop: number;
    startWidth: number;
    startHeight: number;
    dx: number;
    dy: number;
    targetScale: number;
  } | null>(null);
  const avatarBoxRef = useRef<HTMLDivElement>(null);
  const glideOverlayRef = useRef<HTMLDivElement>(null);
  const glideFinishCbRef = useRef<(() => void) | null>(null);
  const glideSilentRef = useRef<boolean>(false);
  const profileBlockRef = useRef<HTMLDivElement>(null);
  const prevPostAuthModeRef = useRef<typeof postAuthMode>(postAuthMode);
  const lastCenteredAvatarRectRef = useRef<DOMRect | null>(null);
  const hasTriggeredGlideHomeRef = useRef<boolean>(false);

  // FLIP animation state when transitioning from centered post-auth loading splash -> PIN pad position
  const [avatarFlipStyle, setAvatarFlipStyle] = useState<React.CSSProperties | undefined>(undefined);
  const [pinControlsRevealed, setPinControlsRevealed] = useState<boolean>(() => !isSplashCentered);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const [isFingerprintEnabled, setIsFingerprintEnabled] = useState<boolean>(() => isFingerprintUnlockEnabled());
  const [isBiometricBusy, setIsBiometricBusy] = useState<boolean>(false);

  useEffect(() => {
    setIsFingerprintEnabled(isFingerprintUnlockEnabled());
  }, [isSettingUp]);

  // Continuously record the centered avatar box rect while in post-auth loading splash
  useLayoutEffect(() => {
    if (isPostAuthLoading && avatarBoxRef.current) {
      lastCenteredAvatarRectRef.current = avatarBoxRef.current.getBoundingClientRect();
      setPinControlsRevealed(false);
      setAvatarFlipStyle(undefined);
    }
  }, [isPostAuthLoading, userAvatar, userName]);

  // Smooth FLIP transition: centered avatar glides to its PIN-page position while PIN dots & keypad rise up
  useLayoutEffect(() => {
    const prevMode = prevPostAuthModeRef.current;
    prevPostAuthModeRef.current = postAuthMode;

    if (prevMode === 'loading' && postAuthMode === 'pin') {
      const startRect = lastCenteredAvatarRectRef.current;
      const endEl = avatarBoxRef.current;
      setPinControlsRevealed(false);

      if (startRect && endEl) {
        const endRect = endEl.getBoundingClientRect();
        const dx = startRect.left + startRect.width / 2 - (endRect.left + endRect.width / 2);
        const dy = startRect.top + startRect.height / 2 - (endRect.top + endRect.height / 2);

        setAvatarFlipStyle({
          transform: `translate3d(${dx}px, ${dy}px, 0)`,
          transition: 'none',
        });

        let raf2 = 0;
        const raf1 = requestAnimationFrame(() => {
          raf2 = requestAnimationFrame(() => {
            setAvatarFlipStyle({
              transform: 'translate3d(0, 0, 0)',
              transition: 'transform 780ms cubic-bezier(0.22, 1, 0.36, 1)',
            });
            setPinControlsRevealed(true);
          });
        });

        const clearTimer = window.setTimeout(() => {
          setAvatarFlipStyle(undefined);
        }, 840);

        return () => {
          cancelAnimationFrame(raf1);
          if (raf2) cancelAnimationFrame(raf2);
          window.clearTimeout(clearTimer);
        };
      } else {
        const raf = requestAnimationFrame(() => setPinControlsRevealed(true));
        return () => cancelAnimationFrame(raf);
      }
    }

    if (!isSplashCentered && postAuthMode !== 'pin') {
      setPinControlsRevealed(true);
    }
  }, [postAuthMode, isSplashCentered]);

  const playKeyTapSound = useCallback(() => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.018);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.02);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.022);
    } catch {
      // Ignore audio errors on restricted devices
    }
  }, []);

  // Retrieve stored PIN (per-profile expectedPin takes precedence)
  const getStoredPin = useCallback((): string => {
    if (expectedPin && expectedPin.length === 4) return expectedPin;
    try {
      return localStorage.getItem('dizi_profile_lock_pin') || '';
    } catch {
      return '';
    }
  }, [expectedPin]);

  // Shared Unlock / Post-Auth Glide Sequence: single GPU-composited straight flight into navbar avatar slot
  const triggerUnlockSuccessSequence = useCallback(
    (options?: { silent?: boolean; onDone?: () => void }) => {
      const silent = Boolean(options?.silent);
      const finishCallback = options?.onDone || onUnlockSuccess;

      if (!silent && !isMobileDeviceLayout) {
        try {
          localStorage.setItem(
            'dizi_pin_desktop_keypad_pref',
            String(usedOnScreenKeypadRef.current || showDesktopKeypad)
          );
        } catch {}
      }
      setIsError(false);
      setErrorMessage('');
      isSuccessRef.current = true;
      if (!silent) {
        setIsSuccess(true);
      }

      if (typeof document !== 'undefined') {
        const active = document.activeElement as HTMLElement | null;
        if (active && typeof active.blur === 'function') {
          active.blur();
        }
      }

      onUnlockGlideStart?.();

      const measureAndLaunchGlide = () => {
        const avatarEl = avatarBoxRef.current;
        const selector = isMobileDeviceLayout
          ? '[data-mobile-nav-avatar="true"]'
          : '[data-desktop-nav-avatar="true"]';
        const candidates = Array.from(document.querySelectorAll<HTMLElement>(selector));
        const targetEl =
          candidates.find((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          }) || null;

        if (avatarEl && targetEl) {
          const startRect = avatarEl.getBoundingClientRect();
          const targetRect = targetEl.getBoundingClientRect();
          const dx = targetRect.left + targetRect.width / 2 - (startRect.left + startRect.width / 2);
          const dy = targetRect.top + targetRect.height / 2 - (startRect.top + startRect.height / 2);
          const targetScale = startRect.width > 0 ? targetRect.width / startRect.width : 0.36;

          glideFinishCbRef.current = finishCallback;
          glideSilentRef.current = silent;
          setGlideMetrics({
            startLeft: startRect.left,
            startTop: startRect.top,
            startWidth: startRect.width,
            startHeight: startRect.height,
            dx,
            dy,
            targetScale
          });
          setIsUnlockGliding(true);
        } else {
          setIsUnlockGliding(true);
          setTimeout(() => {
            if (!silent) {
              try {
                sessionStorage.setItem('dizi_profile_unlocked', 'true');
              } catch {}
            }
            const blockClick = (ev: MouseEvent) => {
              ev.preventDefault();
              ev.stopPropagation();
            };
            window.addEventListener('click', blockClick, true);
            window.setTimeout(() => {
              window.removeEventListener('click', blockClick, true);
            }, 280);
            finishCallback();
          }, 420);
        }
      };

      const isMobileKeyboardLikelyOpen =
        isMobileDeviceLayout &&
        typeof window !== 'undefined' &&
        Boolean(window.visualViewport) &&
        window.innerHeight - (window.visualViewport?.height || window.innerHeight) > 90;

      if (isMobileKeyboardLikelyOpen) {
        window.setTimeout(measureAndLaunchGlide, 180);
      } else {
        measureAndLaunchGlide();
      }
    },
    [isMobileDeviceLayout, onUnlockGlideStart, onUnlockSuccess, showDesktopKeypad]
  );

  // Smooth GPU-composited arc glide into the navbar avatar slot:
  // Mobile nudges very slightly upper-right first then glides down-right; Desktop dips very slightly lower-right first then glides up-right.
  useLayoutEffect(() => {
    if (!glideMetrics) return;
    const el = glideOverlayRef.current;
    if (!el) return;

    const { dx, dy, targetScale } = glideMetrics;
    const oppositeMag = Math.min(82, Math.max(52, Math.abs(dy) * 0.25));
    const cy = dy >= 0 ? -oppositeMag : oppositeMag;
    const cx = dx * 0.45;

    // Exact cubic-bezier(0.22, 1, 0.36, 1) time-eased sampling so speed & settling match identically
    const solveBezierY = (t: number): number => {
      const p1x = 0.22, p1y = 1.0, p2x = 0.36, p2y = 1.0;
      let u = t;
      for (let i = 0; i < 6; i++) {
        const inv = 1 - u;
        const x = 3 * inv * inv * u * p1x + 3 * inv * u * u * p2x + u * u * u;
        const dxdu = 3 * inv * inv * p1x + 6 * inv * u * (p2x - p1x) + 3 * u * u * (1 - p2x);
        if (Math.abs(dxdu) < 1e-5) break;
        u = Math.min(1, Math.max(0, u - (x - t) / dxdu));
      }
      const inv = 1 - u;
      return 3 * inv * inv * u * p1y + 3 * inv * u * u * p2y + u * u * u;
    };

    const STEPS = 20;
    const keyframes: Keyframe[] = [];
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS;
      const e = i === 0 ? 0 : i === STEPS ? 1 : solveBezierY(t);
      const invE = 1 - e;
      const x = 2 * invE * e * cx + e * e * dx;
      const y = 2 * invE * e * cy + e * e * dy;
      const scale = 1 + (targetScale - 1) * e;
      const shadowAlpha = Math.max(0, 0.7 * (1 - e));
      keyframes.push({
        offset: t,
        transform: `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`,
        boxShadow: `0 12px 32px rgba(0, 0, 0, ${shadowAlpha.toFixed(3)})`,
        easing: 'linear'
      });
    }

    const anim = el.animate(keyframes, {
      duration: 920,
      fill: 'forwards'
    });

    let cancelled = false;
    anim.onfinish = () => {
      if (cancelled) return;
      if (!glideSilentRef.current) {
        try {
          sessionStorage.setItem('dizi_profile_unlocked', 'true');
        } catch {}
      }
      const blockClick = (ev: MouseEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
      };
      window.addEventListener('click', blockClick, true);
      window.setTimeout(() => {
        window.removeEventListener('click', blockClick, true);
      }, 280);
      glideFinishCbRef.current?.();
    };

    return () => {
      cancelled = true;
      anim.cancel();
    };
  }, [glideMetrics]);

  // When post-auth hydration finishes with NO active Profile PIN, glide the centered avatar straight into the navbar slot
  useEffect(() => {
    if (postAuthMode === 'glide_home' && !hasTriggeredGlideHomeRef.current) {
      hasTriggeredGlideHomeRef.current = true;
      const timer = window.setTimeout(() => {
        triggerUnlockSuccessSequence({
          silent: true,
          onDone: onPostAuthGlideComplete || onUnlockSuccess,
        });
      }, 60);
      return () => window.clearTimeout(timer);
    }
    if (postAuthMode !== 'glide_home') {
      hasTriggeredGlideHomeRef.current = false;
    }
  }, [postAuthMode, triggerUnlockSuccessSequence, onPostAuthGlideComplete, onUnlockSuccess]);

  const handleFingerprintUnlock = async () => {
    if (isSettingUp || isSuccessRef.current || isBiometricBusy) return;
    setIsError(false);
    setErrorMessage('');
    setIsBiometricBusy(true);
    try {
      const result = await authenticateNativeFingerprint();
      if (result.ok) {
        triggerUnlockSuccessSequence();
      } else if (result.message) {
        setIsError(true);
        setErrorMessage(result.message);
      }
    } finally {
      setIsBiometricBusy(false);
    }
  };

  const handleDigitPress = useCallback(
    (digit: string) => {
      if (isSuccessRef.current || isVerifyingPinRef.current) return;
      if (pinRef.current.length >= 4) return;
      setIsError(false);
      setErrorMessage('');
      const nextPin = pinRef.current + digit;
      pinRef.current = nextPin;
      setPin(nextPin);

      if (nextPin.length === 4) {
        if (isSettingUp) {
          if (setupStepRef.current === 'create') {
            setTimeout(() => {
              confirmPinRef.current = nextPin;
              setConfirmPin(nextPin);
              pinRef.current = '';
              setPin('');
              setupStepRef.current = 'confirm';
              setSetupStep('confirm');
            }, 180);
          } else {
            if (nextPin === confirmPinRef.current) {
              isVerifyingPinRef.current = true;
              void (async () => {
                if (auth.currentUser && !skipGlobalStorageWrite) {
                  const saved = await setCloudProfilePin(nextPin);
                  if (!saved.ok) {
                    isVerifyingPinRef.current = false;
                    setIsError(true);
                    setErrorMessage(saved.error || 'Could not save PIN to backend.');
                    setTimeout(() => {
                      pinRef.current = '';
                      confirmPinRef.current = '';
                      setupStepRef.current = 'create';
                      setPin('');
                      setConfirmPin('');
                      setSetupStep('create');
                      setIsError(false);
                      setErrorMessage('');
                    }, 1000);
                    return;
                  }
                }
                isVerifyingPinRef.current = false;
                isSuccessRef.current = true;
                setIsSuccess(true);
                setTimeout(() => {
                  if (!skipGlobalStorageWrite) {
                    try {
                      if (auth.currentUser) {
                        localStorage.removeItem('dizi_profile_lock_pin');
                      } else {
                        localStorage.setItem('dizi_profile_lock_pin', nextPin);
                      }
                      localStorage.setItem('dizi_profile_lock_enabled', 'true');
                      sessionStorage.setItem('dizi_profile_unlocked', 'true');
                    } catch {}
                  }
                  onPinConfigured?.(nextPin);
                }, 350);
              })();
            } else {
              setIsError(true);
              setErrorMessage('PINs do not match. Try again.');
              setTimeout(() => {
                pinRef.current = '';
                confirmPinRef.current = '';
                setupStepRef.current = 'create';
                setPin('');
                setConfirmPin('');
                setSetupStep('create');
                setIsError(false);
                setErrorMessage('');
              }, 900);
            }
          }
        } else {
          // Verify against Cloudflare D1 backend when logged in (unless a local expectedPin override is passed)
          if (!expectedPin && (auth.currentUser || getStoredTvSessionToken())) {
            isVerifyingPinRef.current = true;
            void (async () => {
              const cloudCheck = await verifyCloudProfilePin(nextPin);
              isVerifyingPinRef.current = false;
              if (cloudCheck.valid) {
                triggerUnlockSuccessSequence();
                return;
              }
              if (cloudCheck.offlineFallback) {
                const localStored = getStoredPin();
                if (localStored && nextPin === localStored) {
                  triggerUnlockSuccessSequence();
                  return;
                }
              }
              setIsError(true);
              setErrorMessage('Incorrect PIN. Please try again.');
              setTimeout(() => {
                pinRef.current = '';
                setPin('');
                setIsError(false);
              }, 700);
            })();
            return;
          }

          const resolvedPin = getStoredPin();
          const validPin = resolvedPin || '';
          if (nextPin === validPin) {
            triggerUnlockSuccessSequence();
          } else {
            setIsError(true);
            setErrorMessage('Incorrect PIN. Please try again.');
            setTimeout(() => {
              pinRef.current = '';
              setPin('');
              setIsError(false);
            }, 700);
          }
        }
      }
    },
    [isSettingUp, onPinConfigured, triggerUnlockSuccessSequence, getStoredPin, skipGlobalStorageWrite, expectedPin]
  );

  const handleDelete = useCallback(() => {
    if (isSuccessRef.current || isVerifyingPinRef.current) return;
    setIsError(false);
    setErrorMessage('');
    const nextPin = pinRef.current.slice(0, -1);
    pinRef.current = nextPin;
    setPin(nextPin);
  }, []);

  // Physical keyboard listener for desktop (paused while Forgot PIN modal or post-auth loading splash is open)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (showResetConfirm || isSplashCentered) return;
      if (e.key >= '0' && e.key <= '9') {
        usedOnScreenKeypadRef.current = false;
        playKeyTapSound();
        handleDigitPress(e.key);
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        playKeyTapSound();
        handleDelete();
      } else if (e.key === 'Escape') {
        pinRef.current = '';
        setPin('');
        setIsError(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleDigitPress, handleDelete, playKeyTapSound, showResetConfirm, isSplashCentered]);

  const effectiveAccountEmail = auth.currentUser?.email || userEmail || '';
  const accountHasPassword = hasPasswordProvider();
  const accountHasGoogle = hasGoogleProvider();

  const openForgotPinModal = () => {
    setResetError(null);
    setResetPasswordInput('');
    setShowResetPassword(false);
    setResetNewPin('');
    setShowResetConfirm(true);
  };

  const handleConfirmVerifiedPinReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isResetBusy) return;
    setResetError(null);

    const trimmedNewPin = resetNewPin.trim();
    if (trimmedNewPin && !/^\d{4}$/.test(trimmedNewPin)) {
      setResetError('New PIN must be exactly 4 digits (or leave empty to turn off lock).');
      return;
    }

    // Guest (unauthenticated) local fallback
    if (!auth.currentUser) {
      try {
        if (trimmedNewPin) {
          localStorage.setItem('dizi_profile_lock_pin', trimmedNewPin);
          localStorage.setItem('dizi_profile_lock_enabled', 'true');
        } else {
          localStorage.removeItem('dizi_profile_lock_pin');
          localStorage.setItem('dizi_profile_lock_enabled', 'false');
        }
        sessionStorage.setItem('dizi_profile_unlocked', 'true');
      } catch {}
      setShowResetConfirm(false);
      if (!trimmedNewPin) onResetLock?.();
      onUnlockSuccess();
      return;
    }

    setIsResetBusy(true);
    try {
      let method: 'password' | 'google' = 'password';
      if (accountHasPassword) {
        if (!resetPasswordInput) {
          setResetError('Please enter your account password to verify.');
          return;
        }
        try {
          await reauthenticateCurrentUserWithPassword(resetPasswordInput);
        } catch (err) {
          setResetError(formatFirebaseAuthError(err));
          return;
        }
        method = 'password';
      } else if (accountHasGoogle) {
        try {
          await reauthenticateCurrentUserWithGoogle();
        } catch (err) {
          setResetError(formatFirebaseAuthError(err));
          return;
        }
        method = 'google';
      } else {
        setResetError('Could not verify this account. Please sign out and sign in again.');
        return;
      }

      const res = await resetCloudProfilePin({
        method,
        newPin: trimmedNewPin || undefined,
      });
      if (!res.ok) {
        setResetError(res.error || 'Could not reset profile PIN.');
        return;
      }

      try {
        localStorage.removeItem('dizi_profile_lock_pin');
        localStorage.setItem('dizi_profile_lock_enabled', trimmedNewPin ? 'true' : 'false');
        sessionStorage.setItem('dizi_profile_unlocked', 'true');
      } catch {}
      setShowResetConfirm(false);
      if (!trimmedNewPin) onResetLock?.();
      onUnlockSuccess();
    } finally {
      setIsResetBusy(false);
    }
  };

  return (
    <>
      <div
        onClick={(e) => {
          e.stopPropagation();
        }}
        style={{
          WebkitOverflowScrolling: 'touch',
          touchAction: 'pan-y'
        }}
        className={`fixed inset-0 z-[250] ${
          isMobileDeviceLayout ? 'bg-black' : 'bg-[#0c0d12]'
        } text-white select-none overflow-y-auto overflow-x-hidden no-scrollbar overscroll-contain font-sans transition-opacity duration-[440ms] ease-out pointer-events-auto ${
          isUnlockGliding ? 'opacity-0' : 'opacity-100'
        }`}
      >
        {/* Ambient background glow (fixed so scrolling never clips the backdrop) */}
        <div className="fixed inset-0 pointer-events-none overflow-hidden">
          <div
            className="absolute -top-36 left-1/2 -translate-x-1/2 w-[500px] h-[500px] rounded-full blur-[130px] md:blur-[140px] opacity-25 md:opacity-20"
            style={{ background: 'radial-gradient(circle, #e11d48 0%, #b45309 50%, transparent 80%)' }}
          />
        </div>

        <div className="relative z-10 min-h-[100dvh] w-full flex flex-col justify-between gap-4 pt-3.5 sm:pt-6 pb-[max(env(safe-area-inset-bottom),28px)] sm:pb-8 px-4 sm:px-8">
        {/* Top Header: Actual App Logo on top left and Three Dots on top right in parallel */}
        <header
          className={`relative z-20 w-full max-w-3xl mx-auto flex items-center justify-between pt-1 shrink-0 transition-opacity duration-300 ${
            isUnlockGliding ? 'opacity-0' : 'opacity-100'
          }`}
        >
          <div className="flex items-center gap-2">
            <DiziLogo
              variant="red"
              size="sm"
              customLogoUrl={customLogoUrl}
              className="h-6 w-auto object-contain cursor-default"
            />
          </div>

          {/* Right controls: hidden during centered post-auth loading splash, fade in smoothly on PIN mode */}
          <div
            className={`flex items-center gap-1.5 transition-opacity duration-400 ${
              isSplashCentered || !pinControlsRevealed ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            {!isMobileDeviceLayout && (
              <button
                type="button"
                onClick={() => {
                  setShowOptionsMenu(false);
                  setShowDesktopKeypad((prev) => {
                    const next = !prev;
                    try {
                      localStorage.setItem('dizi_pin_desktop_keypad_pref', String(next));
                    } catch {}
                    return next;
                  });
                }}
                title={showDesktopKeypad ? 'Hide On-Screen Keyboard' : 'Show On-Screen Keyboard'}
                aria-label={showDesktopKeypad ? 'Hide On-Screen Keyboard' : 'Show On-Screen Keyboard'}
                className={`p-2 rounded-full transition-all active:scale-95 cursor-pointer ${
                  showDesktopKeypad
                    ? 'bg-white/15 text-white'
                    : 'text-zinc-400 hover:text-white hover:bg-white/10'
                }`}
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <rect
                    x="2.25"
                    y="3.5"
                    width="19.5"
                    height="12.5"
                    rx="2.6"
                    stroke="currentColor"
                    strokeWidth="2"
                  />
                  {/* Row 1 keys */}
                  <rect x="5" y="6.2" width="1.6" height="1.6" rx="0.35" fill="currentColor" />
                  <rect x="7.6" y="6.2" width="1.6" height="1.6" rx="0.35" fill="currentColor" />
                  <rect x="10.2" y="6.2" width="1.6" height="1.6" rx="0.35" fill="currentColor" />
                  <rect x="12.8" y="6.2" width="1.6" height="1.6" rx="0.35" fill="currentColor" />
                  <rect x="15.4" y="6.2" width="1.6" height="1.6" rx="0.35" fill="currentColor" />
                  <rect x="17.8" y="6.2" width="1.4" height="1.6" rx="0.35" fill="currentColor" />
                  {/* Row 2 keys */}
                  <rect x="5" y="9" width="1.6" height="1.6" rx="0.35" fill="currentColor" />
                  <rect x="7.6" y="9" width="1.6" height="1.6" rx="0.35" fill="currentColor" />
                  <rect x="10.2" y="9" width="1.6" height="1.6" rx="0.35" fill="currentColor" />
                  <rect x="12.8" y="9" width="1.6" height="1.6" rx="0.35" fill="currentColor" />
                  <rect x="15.4" y="9" width="1.6" height="1.6" rx="0.35" fill="currentColor" />
                  <rect x="17.8" y="9" width="1.4" height="1.6" rx="0.35" fill="currentColor" />
                  {/* Row 3 keys + spacebar */}
                  <rect x="5" y="11.8" width="1.6" height="1.6" rx="0.35" fill="currentColor" />
                  <rect x="7.6" y="11.8" width="9" height="1.6" rx="0.4" fill="currentColor" />
                  <rect x="17.6" y="11.8" width="1.6" height="1.6" rx="0.35" fill="currentColor" />
                  {/* Downward pointer triangle below keyboard */}
                  <path
                    d="M8.6 18.2H15.4L12 21.6L8.6 18.2Z"
                    fill="currentColor"
                  />
                </svg>
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowOptionsMenu(!showOptionsMenu)}
                className="p-1.5 -mr-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
                aria-label="Options"
              >
                <MoreVertical className="w-5 h-5" />
              </button>

              {/* Three dots dropdown */}
              {showOptionsMenu && (
                <div
                  className="absolute right-0 top-full mt-1.5 w-52 rounded-xl bg-[#1c1e24] border border-white/15 p-1.5 shadow-2xl z-30 text-left animate-in fade-in zoom-in-95 duration-150"
                  onClick={(e) => e.stopPropagation()}
                >
                  {!isSettingUp && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowOptionsMenu(false);
                        openForgotPinModal();
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      Forgot PIN / Reset
                    </button>
                  )}
                  {!isSettingUp && onSignOut && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowOptionsMenu(false);
                        onSignOut();
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg text-xs font-medium text-red-400 hover:text-red-300 hover:bg-red-500/10 transition-colors cursor-pointer"
                    >
                      Sign Out
                    </button>
                  )}
                  {isSettingUp && onCancelSetup && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowOptionsMenu(false);
                        onCancelSetup();
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      Cancel Setup
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Center Body + Optional Desktop Side-by-Side Keypad / Mobile Bottom Keypad */}
        <div
          className={`relative z-10 w-full mx-auto flex ${
            isSplashCentered
              ? 'flex-col max-w-md items-center justify-center my-auto py-3 shrink-0'
              : isCompactLandscape
              ? 'flex-row gap-6 max-w-xl items-center justify-center my-auto py-3 shrink-0'
              : !isMobileDeviceLayout && showDesktopKeypad
              ? 'flex-row max-w-3xl gap-12 items-center justify-center my-auto py-3 shrink-0'
              : isMobileDeviceLayout
              ? 'flex-1 flex-col max-w-md items-center justify-between pt-3 pb-4'
              : 'flex-col max-w-md items-center justify-center my-auto py-3 shrink-0'
          }`}
        >
          <div
            ref={profileBlockRef}
            className={`w-full max-w-xs flex flex-col items-center text-center my-auto px-2 ${
              !isSplashCentered && isMobileDeviceLayout && !isCompactLandscape ? 'py-4' : ''
            }`}
          >
            {/* Avatar + Name block smoothly FLIP-animated from center into PIN position when PIN is active */}
            <div style={avatarFlipStyle} className="flex flex-col items-center">
              {/* Profile Avatar with animated loading ring during post-auth splash */}
              <div className={`relative flex items-center justify-center ${isCompactLandscape && !isSplashCentered ? 'mb-1.5' : 'mb-3 sm:mb-3.5'}`}>
                {/* Animated Circular Loading Ring around Avatar during post-auth loading */}
                {isPostAuthLoading && !glideMetrics && (
                  <svg
                    className="absolute -inset-2.5 w-[calc(100%+20px)] h-[calc(100%+20px)] animate-spin pointer-events-none"
                    style={{ animationDuration: '1.1s' }}
                    viewBox="0 0 120 120"
                    fill="none"
                    aria-hidden="true"
                  >
                    <circle
                      cx="60"
                      cy="60"
                      r="56"
                      stroke="rgba(255,255,255,0.12)"
                      strokeWidth="3"
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r="56"
                      stroke="url(#postAuthAvatarRingGrad)"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeDasharray="115 240"
                    />
                    <defs>
                      <linearGradient id="postAuthAvatarRingGrad" x1="0" y1="0" x2="120" y2="120">
                        <stop offset="0%" stopColor="#e50914" />
                        <stop offset="55%" stopColor="#ff4d6d" />
                        <stop offset="100%" stopColor="#ffffff" />
                      </linearGradient>
                    </defs>
                  </svg>
                )}

                <div
                  ref={avatarBoxRef}
                  className={`${
                    isSplashCentered
                      ? 'w-24 h-24 sm:w-28 sm:h-28'
                      : isCompactLandscape
                      ? 'w-14 h-14'
                      : 'w-20 h-20 sm:w-24 sm:h-24 md:w-28 md:h-28'
                  } rounded-full overflow-hidden shadow-2xl bg-[#16171d] ${
                    glideMetrics ? 'opacity-0 transition-none' : 'opacity-100 transition-opacity duration-150'
                  }`}
                >
                  {isPostAuthLoading && !isAvatarReady ? (
                    <div className="w-full h-full rounded-full skeleton-wave border border-white/[0.06]" />
                  ) : (
                    <FallbackAvatarImg
                      src={userAvatar}
                      isLoggedIn={true}
                      alt={userName}
                      className="w-full h-full object-cover animate-in fade-in duration-200"
                    />
                  )}
                </div>
              </div>

              {/* Profile Name & Heading */}
              <h2
                className={`text-base sm:text-xl font-bold text-white tracking-tight transition-opacity duration-300 min-h-[1.75rem] ${
                  isUnlockGliding || (isPostAuthLoading && !isAvatarReady) ? 'opacity-0' : 'opacity-100'
                }`}
              >
                {isSettingUp
                  ? setupStep === 'create'
                    ? 'Choose 4-Digit PIN'
                    : 'Confirm 4-Digit PIN'
                  : userName || (isSplashCentered ? 'Welcome' : 'Profile Locked')}
              </h2>
            </div>

            {/* 4 Input Dots (hidden during centered splash, smoothly rise up when PIN screen reveals) */}
            {!isSplashCentered && (
              <div
                className={`flex items-center gap-3.5 sm:gap-4 ${
                  isCompactLandscape ? 'my-2.5' : 'my-3 sm:my-5'
                } transition-all duration-500 ease-out ${
                  isUnlockGliding
                    ? 'opacity-0'
                    : pinControlsRevealed
                    ? 'opacity-100 translate-y-0'
                    : 'opacity-0 translate-y-6'
                }`}
              >
                {[0, 1, 2, 3].map((idx) => {
                  const isFilled = idx < pin.length;
                  return (
                    <div
                      key={idx}
                      className={`w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full transition-all duration-150 ${
                        isError
                          ? 'bg-red-500 shadow-[0_0_14px_rgba(239,68,68,0.9)] scale-110'
                          : isSuccess
                          ? 'bg-emerald-400 shadow-[0_0_14px_rgba(52,211,153,0.9)] scale-110'
                          : isFilled
                          ? 'bg-white shadow-[0_0_12px_rgba(255,255,255,0.85)] scale-110'
                          : 'bg-zinc-800 border-2 border-zinc-600'
                      }`}
                    />
                  );
                })}
              </div>
            )}

            {/* Status / Error Message (constant min-height so avatar position never shifts synchronously on unlock) */}
            {!isSplashCentered && (
              <div className="min-h-[20px] flex items-center justify-center">
                {errorMessage ? (
                  <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-red-400 font-semibold animate-in fade-in">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{errorMessage}</span>
                  </div>
                ) : isSuccess ? (
                  <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-emerald-400 font-semibold animate-in fade-in">
                    <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" />
                    <span>{isSettingUp ? 'PIN Set!' : 'Unlocked!'}</span>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          {/* Custom On-Screen Keypad: hidden during splash; rises up smoothly when PIN pad reveals */}
          {!isSplashCentered && (isMobileDeviceLayout || showDesktopKeypad) && (
            <div
              className={`relative z-10 w-full max-w-[272px] px-2 mx-auto shrink-0 transition-all duration-500 ease-out ${
                isMobileDeviceLayout && !isCompactLandscape ? 'mt-auto pt-3 pb-3' : ''
              } ${
                isUnlockGliding
                  ? 'opacity-0 translate-y-4 pointer-events-none'
                  : pinControlsRevealed
                  ? 'opacity-100 translate-y-0'
                  : 'opacity-0 translate-y-12 pointer-events-none'
              }`}
            >
              <div
                className={`grid grid-cols-3 ${
                  isCompactLandscape ? 'gap-2.5' : 'gap-3.5 sm:gap-5'
                } justify-items-center`}
              >
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      usedOnScreenKeypadRef.current = true;
                      playKeyTapSound();
                      handleDigitPress(digit);
                    }}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        usedOnScreenKeypadRef.current = true;
                        playKeyTapSound();
                        handleDigitPress(digit);
                      }
                    }}
                    className={`${
                      isCompactLandscape ? 'w-[52px] h-[52px] text-xl' : 'w-[62px] h-[62px] sm:w-[70px] sm:h-[70px] text-2xl sm:text-[26px]'
                    } rounded-full bg-white/[0.06] hover:bg-white/[0.12] active:bg-white/20 active:scale-95 text-white font-bold flex items-center justify-center transition-transform duration-75 cursor-pointer border border-white/5 shadow-sm touch-manipulation`}
                    aria-label={`Digit ${digit}`}
                  >
                    {digit}
                  </button>
                ))}

                {/* Row 4: Fingerprint Unlock (bottom-left on mobile when enabled, Lucide icon), 0, Backspace */}
                {isMobileDeviceLayout ? (
                  !isSettingUp && isFingerprintEnabled ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleFingerprintUnlock();
                      }}
                      disabled={isBiometricBusy}
                      className={`${
                        isCompactLandscape ? 'w-[52px] h-[52px]' : 'w-[62px] h-[62px] sm:w-[70px] sm:h-[70px]'
                      } bg-transparent border-0 shadow-none rounded-full flex items-center justify-center active:scale-90 transition-transform cursor-pointer focus:outline-none disabled:opacity-60 touch-manipulation`}
                      aria-label="Unlock with Fingerprint"
                    >
                      <Fingerprint className="w-8 h-8 text-[#ff2e55] stroke-[1.75]" />
                    </button>
                  ) : (
                    <div className={isCompactLandscape ? 'w-[52px] h-[52px]' : 'w-[62px] h-[62px] sm:w-[70px] sm:h-[70px]'} />
                  )
                ) : (
                  <div className={isCompactLandscape ? 'w-[52px] h-[52px]' : 'w-[62px] h-[62px] sm:w-[70px] sm:h-[70px]'} />
                )}

                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    usedOnScreenKeypadRef.current = true;
                    playKeyTapSound();
                    handleDigitPress('0');
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      usedOnScreenKeypadRef.current = true;
                      playKeyTapSound();
                      handleDigitPress('0');
                    }
                  }}
                  className={`${
                    isCompactLandscape ? 'w-[52px] h-[52px] text-xl' : 'w-[62px] h-[62px] sm:w-[70px] sm:h-[70px] text-2xl sm:text-[26px]'
                  } rounded-full bg-white/[0.06] hover:bg-white/[0.12] active:bg-white/20 active:scale-95 text-white font-bold flex items-center justify-center transition-transform duration-75 cursor-pointer border border-white/5 shadow-sm touch-manipulation`}
                  aria-label="Digit 0"
                >
                  0
                </button>

                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    playKeyTapSound();
                    handleDelete();
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      playKeyTapSound();
                      handleDelete();
                    }
                  }}
                  className={`${
                    isCompactLandscape ? 'w-[52px] h-[52px]' : 'w-[62px] h-[62px] sm:w-[70px] sm:h-[70px]'
                  } rounded-full hover:bg-white/[0.08] active:bg-white/20 active:scale-90 text-zinc-300 hover:text-white flex items-center justify-center transition-transform duration-75 cursor-pointer text-xl font-bold touch-manipulation`}
                  aria-label="Delete last digit"
                >
                  <Delete className="w-6 h-6 sm:w-6.5 sm:h-6.5 stroke-[2]" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Bottom spacer on desktop so header+center align cleanly */}
        {!isMobileDeviceLayout && <div className="h-2 shrink-0" />}
        </div>

      {/* Premium Forgot PIN / Reset Profile PIN Overlay (Account Password or Google Re-Auth — NO Email OTP) */}
      {showResetConfirm && (
        <div
          className="fixed inset-0 z-[260] bg-black/82 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto no-scrollbar overscroll-contain animate-in fade-in duration-200"
          onClick={(e) => e.stopPropagation()}
        >
          <form
            onSubmit={handleConfirmVerifiedPinReset}
            className="relative my-auto w-full max-w-[420px] rounded-2xl bg-[#111319]/95 border border-white/[0.1] shadow-[0_28px_90px_rgba(0,0,0,0.85)] overflow-hidden text-left animate-in zoom-in-95 duration-200"
          >
            {/* Subtle top crimson studio glow */}
            <div
              className="absolute -top-24 left-1/2 -translate-x-1/2 w-[340px] h-[180px] rounded-full blur-[70px] opacity-30 pointer-events-none"
              style={{ background: 'radial-gradient(circle, #e50914 0%, #b45309 60%, transparent 100%)' }}
            />

            {/* Header */}
            <div className="relative z-10 px-6 pt-6 pb-4 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#e50914]/25 to-rose-500/10 border border-rose-500/30 flex items-center justify-center shrink-0 shadow-[0_0_24px_rgba(229,9,20,0.22)]">
                  <ShieldCheck className="w-5.5 h-5.5 text-rose-400" />
                </div>
                <div>
                  <h4 className="text-[17px] font-extrabold text-white tracking-tight leading-snug">
                    Reset Profile PIN
                  </h4>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Verify your identity to update or remove lock
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                aria-label="Close Reset PIN"
                className="p-1.5 -mr-1.5 -mt-1 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>

            <div className="relative z-10 px-6 pb-6 space-y-5">
              {/* Authenticated Account Identity Strip */}
              <div className="flex items-center gap-3 rounded-xl bg-white/[0.04] border border-white/[0.07] px-3.5 py-2.5">
                <div className="w-9 h-9 rounded-full overflow-hidden bg-zinc-800 shrink-0 ring-1 ring-white/15">
                  <FallbackAvatarImg
                    src={userAvatar}
                    isLoggedIn={true}
                    alt={userName}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-white truncate">
                    {userName || 'Profile'}
                  </p>
                  {effectiveAccountEmail && (
                    <p className="text-[11px] text-zinc-400 truncate">
                      {effectiveAccountEmail}
                    </p>
                  )}
                </div>
              </div>

              {auth.currentUser ? (
                <>
                  {/* Identity Verification Input */}
                  {accountHasPassword ? (
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-zinc-300 block">
                        Account Password
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type={showResetPassword ? 'text' : 'password'}
                          value={resetPasswordInput}
                          onChange={(e) => setResetPasswordInput(e.target.value)}
                          placeholder="Enter your account password"
                          autoFocus
                          autoComplete="current-password"
                          className="w-full rounded-xl bg-black/50 border border-white/[0.1] focus:border-white/35 pl-10 pr-10 py-3 text-sm text-white placeholder-zinc-500 outline-none transition-colors"
                        />
                        <button
                          type="button"
                          onClick={() => setShowResetPassword((prev) => !prev)}
                          aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white p-1 cursor-pointer"
                        >
                          {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-3.5 flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-white flex items-center justify-center shrink-0 shadow-sm">
                        <svg viewBox="0 0 24 24" className="w-4.5 h-4.5" aria-hidden="true">
                          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                        </svg>
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white">Google Account Verification</p>
                        <p className="text-[11px] text-zinc-400 leading-snug mt-0.5">
                          Confirm with your Google account when you submit below.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Optional New 4-Digit PIN Visual Boxes */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-zinc-300">
                        New 4-Digit PIN
                      </label>
                      <span className="text-[11px] text-zinc-500">
                        Optional · blank turns off lock
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={4}
                        value={resetNewPin}
                        onChange={(e) => setResetNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        aria-label="New 4-Digit PIN"
                        className="absolute inset-0 w-full h-full opacity-0 cursor-text z-10"
                      />
                      <div className="grid grid-cols-4 gap-2.5">
                        {[0, 1, 2, 3].map((slot) => {
                          const isFilled = slot < resetNewPin.length;
                          const isCurrent = slot === resetNewPin.length;
                          return (
                            <div
                              key={slot}
                              className={`h-12 rounded-xl flex items-center justify-center border transition-all ${
                                isFilled
                                  ? 'bg-white/[0.09] border-white/35 shadow-[0_0_16px_rgba(255,255,255,0.08)]'
                                  : isCurrent
                                  ? 'bg-black/55 border-rose-500/60'
                                  : 'bg-black/45 border-white/[0.08]'
                              }`}
                            >
                              {isFilled ? (
                                <span className="w-2.5 h-2.5 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)]" />
                              ) : (
                                <span className="w-1.5 h-1.5 rounded-full bg-zinc-700" />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-3.5 flex items-start gap-3">
                  <LockOpen className="w-4.5 h-4.5 text-rose-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Resetting will turn off the local 4-digit profile lock so you can access your profile immediately.
                  </p>
                </div>
              )}

              {resetError && (
                <div className="flex items-center gap-2 text-xs text-rose-300 font-semibold bg-rose-500/12 border border-rose-500/25 rounded-xl py-2.5 px-3.5">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{resetError}</span>
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="submit"
                  disabled={isResetBusy}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-[#e50914] to-[#f41924] hover:brightness-110 active:scale-[0.99] disabled:opacity-55 text-white text-sm font-bold tracking-tight transition-all cursor-pointer shadow-[0_10px_28px_rgba(229,9,20,0.38)]"
                >
                  {isResetBusy
                    ? 'Verifying...'
                    : auth.currentUser && !accountHasPassword
                    ? resetNewPin.length === 4
                      ? 'Verify with Google & Save PIN'
                      : 'Verify with Google & Unlock'
                    : resetNewPin.length === 4
                    ? 'Save New PIN & Unlock'
                    : 'Reset PIN & Unlock'}
                </button>
                <button
                  type="button"
                  disabled={isResetBusy}
                  onClick={() => setShowResetConfirm(false)}
                  className="w-full py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-zinc-300 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
      </div>

      {/* Gliding Avatar Overlay Portal: Unified GPU WAAPI straight flight straight into navbar avatar slot */}
      {glideMetrics &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={glideOverlayRef}
            style={{
              position: 'fixed',
              left: glideMetrics.startLeft,
              top: glideMetrics.startTop,
              width: glideMetrics.startWidth,
              height: glideMetrics.startHeight,
              zIndex: 320,
              pointerEvents: 'none',
              borderRadius: '9999px',
              overflow: 'hidden',
              transformOrigin: 'center center',
              willChange: 'transform, box-shadow'
            }}
          >
            <FallbackAvatarImg
              src={userAvatar}
              isLoggedIn={true}
              alt={userName}
              className="w-full h-full object-cover"
            />
          </div>,
          document.body
        )}
    </>
  );
};
