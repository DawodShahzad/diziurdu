import { useState, useEffect, useCallback } from 'react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

const DISMISS_STORAGE_KEY = 'diziurdu_pwa_popout_dismissed_at';
const TOP_BANNER_DISMISS_STORAGE_KEY = 'diziurdu_pwa_top_banner_dismissed_at';
const INSTALLED_STORAGE_KEY = 'dizi_pwa_installed';
const DISMISS_COOLDOWN_MS = 1000 * 60 * 60 * 24 * 5; // 5 days cooldown after dismiss

export function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mqStandalone = window.matchMedia?.('(display-mode: standalone)')?.matches;
  const mqFullscreen = window.matchMedia?.('(display-mode: fullscreen)')?.matches;
  const mqMinimalUi = window.matchMedia?.('(display-mode: minimal-ui)')?.matches;
  const mqWco = window.matchMedia?.('(display-mode: window-controls-overlay)')?.matches;
  const iosStandalone = Boolean((window.navigator as any)?.standalone);
  return Boolean(mqStandalone || mqFullscreen || mqMinimalUi || mqWco || iosStandalone);
}

export function detectIsIOSSafari(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isWebKit = /WebKit/i.test(ua);
  const isNotCriOS = !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  return Boolean(isIOS && isWebKit && isNotCriOS);
}

function isWithinCooldown(storageKey: string): boolean {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const ts = Number(raw);
      if (Number.isFinite(ts) && Date.now() - ts < DISMISS_COOLDOWN_MS) {
        return true;
      }
    }
  } catch {}
  return false;
}

export interface PWAInstallState {
  isInstalled: boolean;
  isInstalledOnDevice: boolean;
  canPromptInstall: boolean;
  isIOS: boolean;
  isPopoutOpen: boolean;
  isInstalling: boolean;
  isVerticalBannerDismissed: boolean;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'ios_guide' | 'unavailable'>;
  openPopout: () => void;
  closePopout: (rememberDismiss?: boolean) => void;
  dismissVerticalBanner: (rememberDismiss?: boolean) => void;
}

export function usePWAInstall(options?: { suppressAutoPopout?: boolean }): PWAInstallState {
  const suppressAutoPopout = Boolean(options?.suppressAutoPopout);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isRunningStandalone());
  const [isInstalledOnDevice, setIsInstalledOnDevice] = useState<boolean>(() => {
    if (isRunningStandalone()) return true;
    try {
      return localStorage.getItem(INSTALLED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [isIOS] = useState<boolean>(() => detectIsIOSSafari());
  const [isPopoutOpen, setIsPopoutOpen] = useState<boolean>(false);
  const [isInstalling, setIsInstalling] = useState<boolean>(false);
  const [isVerticalBannerDismissed, setIsVerticalBannerDismissed] = useState<boolean>(() =>
    isWithinCooldown(TOP_BANNER_DISMISS_STORAGE_KEY)
  );

  // Detect already-installed related web app on supported browsers (e.g. Chrome Android)
  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    let cancelled = false;
    const getRelated = (navigator as any).getInstalledRelatedApps;
    if (typeof getRelated === 'function') {
      Promise.resolve(getRelated.call(navigator))
        .then((apps: unknown[]) => {
          if (cancelled) return;
          if (Array.isArray(apps) && apps.length > 0) {
            setIsInstalledOnDevice(true);
            try {
              localStorage.setItem(INSTALLED_STORAGE_KEY, 'true');
            } catch {}
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, []);

  // Listen for beforeinstallprompt, appinstalled, and display-mode changes
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      // beforeinstallprompt only fires if the PWA is not currently installed
      setIsInstalledOnDevice(false);
      try {
        localStorage.removeItem(INSTALLED_STORAGE_KEY);
      } catch {}
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setIsInstalledOnDevice(true);
      setDeferredPrompt(null);
      setIsPopoutOpen(false);
      try {
        localStorage.setItem(INSTALLED_STORAGE_KEY, 'true');
      } catch {}
    };

    const mq = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsInstalled(true);
        setIsInstalledOnDevice(true);
        setIsPopoutOpen(false);
        try {
          localStorage.setItem(INSTALLED_STORAGE_KEY, 'true');
        } catch {}
      }
    };

    const syncStandaloneState = () => {
      if (isRunningStandalone()) {
        setIsInstalled(true);
        setIsInstalledOnDevice(true);
        setIsPopoutOpen(false);
        try {
          localStorage.setItem(INSTALLED_STORAGE_KEY, 'true');
        } catch {}
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncStandaloneState();
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('pageshow', syncStandaloneState);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    mq?.addEventListener?.('change', handleDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('pageshow', syncStandaloneState);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      mq?.removeEventListener?.('change', handleDisplayModeChange);
    };
  }, []);

  // Non-intrusive dwell timer: disabled when suppressAutoPopout is true
  useEffect(() => {
    if (isInstalled || suppressAutoPopout) return;
    if (!deferredPrompt && !isIOS) return;
    if (isWithinCooldown(DISMISS_STORAGE_KEY)) return;

    const timer = window.setTimeout(() => {
      if (!isRunningStandalone()) {
        setIsPopoutOpen(true);
      }
    }, 6500);

    return () => window.clearTimeout(timer);
  }, [deferredPrompt, isIOS, isInstalled, suppressAutoPopout]);

  const closePopout = useCallback((rememberDismiss = true) => {
    setIsPopoutOpen(false);
    if (rememberDismiss) {
      try {
        localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
      } catch {}
    }
  }, []);

  const dismissVerticalBanner = useCallback((rememberDismiss = true) => {
    setIsVerticalBannerDismissed(true);
    if (rememberDismiss) {
      try {
        localStorage.setItem(TOP_BANNER_DISMISS_STORAGE_KEY, String(Date.now()));
      } catch {}
    }
  }, []);

  const openPopout = useCallback(() => {
    if (isInstalled) return;
    setIsPopoutOpen(true);
  }, [isInstalled]);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'ios_guide' | 'unavailable'> => {
    if (isInstalled) return 'unavailable';

    if (deferredPrompt) {
      setIsInstalling(true);
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setIsInstalled(true);
          setIsInstalledOnDevice(true);
          setDeferredPrompt(null);
          setIsPopoutOpen(false);
          try {
            localStorage.setItem(INSTALLED_STORAGE_KEY, 'true');
          } catch {}
          return 'accepted';
        }
        closePopout(true);
        return 'dismissed';
      } catch {
        return 'unavailable';
      } finally {
        setIsInstalling(false);
      }
    }

    if (isIOS) {
      setIsPopoutOpen(true);
      return 'ios_guide';
    }

    // Fallback: open popout with manual browser install instructions
    setIsPopoutOpen(true);
    return 'unavailable';
  }, [deferredPrompt, isIOS, isInstalled, closePopout]);

  return {
    isInstalled,
    isInstalledOnDevice,
    canPromptInstall: Boolean(deferredPrompt),
    isIOS,
    isPopoutOpen: isPopoutOpen && !isInstalled,
    isInstalling,
    isVerticalBannerDismissed,
    promptInstall,
    openPopout,
    closePopout,
    dismissVerticalBanner
  };
}
