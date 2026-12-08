// Device Screen Orientation Lock utilities for Mobile & PWA playback
import { detectIsMobileDevice } from './deviceLayout';

export const isMobileDevice = (): boolean => {
  if (typeof window === 'undefined') return false;
  if (!detectIsMobileDevice()) return false;
  const isMobileUA =
    typeof navigator !== 'undefined' &&
    /Android|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  const coarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const minDim = Math.min(window.innerWidth, window.innerHeight);
  // Strictly mobile touch/handheld devices — never desktop/laptop browsers or narrow desktop iframes
  return isMobileUA || (coarsePointer && minDim <= 560);
};

export const isDeviceLandscape = (): boolean => {
  if (typeof window === 'undefined') return false;
  const orientType = (window.screen?.orientation as ScreenOrientation | undefined)?.type;
  if (orientType) {
    return orientType.startsWith('landscape');
  }
  return window.innerWidth > window.innerHeight;
};

const tryNativeOrientationLock = async (
  target: 'landscape' | 'portrait'
): Promise<boolean> => {
  if (typeof window === 'undefined' || !window.screen) return false;
  const orient = window.screen.orientation as
    | (ScreenOrientation & { lock?: (orientation: string) => Promise<void> })
    | undefined;

  if (orient && typeof orient.lock === 'function') {
    try {
      await orient.lock(target);
      return true;
    } catch {
      try {
        await orient.lock(target === 'landscape' ? 'landscape-primary' : 'portrait-primary');
        return true;
      } catch {
        // Fall through to legacy or fullscreen-assisted lock
      }
    }
  }

  const legacyScreen = window.screen as unknown as {
    lockOrientation?: (o: string) => boolean;
    mozLockOrientation?: (o: string) => boolean;
    msLockOrientation?: (o: string) => boolean;
  };
  const legacyLock =
    legacyScreen.lockOrientation ||
    legacyScreen.mozLockOrientation ||
    legacyScreen.msLockOrientation;

  if (typeof legacyLock === 'function') {
    try {
      return Boolean(legacyLock.call(window.screen, target));
    } catch {
      return false;
    }
  }

  return false;
};

export const isStandalonePwa = (): boolean => {
  if (typeof window === 'undefined') return false;
  try {
    if (
      typeof window.matchMedia === 'function' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches)
    ) {
      return true;
    }
    if ((window.navigator as Navigator & { standalone?: boolean }).standalone === true) {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
};

const requestImmersiveFullscreen = (
  fullscreenTarget?: HTMLElement | null,
  forceInPwa = false
): Promise<boolean> => {
  if (typeof document === 'undefined') return Promise.resolve(false);
  // In an installed mobile PWA (standalone/fullscreen display-mode), only skip requestFullscreen()
  // when forceInPwa is false (e.g. non-immersive browsing) so player Full Landscape mode can hide status bar cleanly.
  if (!forceInPwa && isStandalonePwa()) {
    return Promise.resolve(false);
  }
  const doc = document as Document & {
    webkitFullscreenElement?: Element | null;
  };
  if (doc.fullscreenElement || doc.webkitFullscreenElement) {
    return Promise.resolve(true);
  }
  const el = (fullscreenTarget || document.documentElement) as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  if (!el) return Promise.resolve(false);

  try {
    if (typeof el.requestFullscreen === 'function') {
      let req: Promise<void>;
      try {
        req = el.requestFullscreen({ navigationUI: 'hide' });
      } catch {
        req = el.requestFullscreen();
      }
      return req.then(() => true).catch(() => false);
    }
    if (typeof el.webkitRequestFullscreen === 'function') {
      const res = el.webkitRequestFullscreen();
      if (res && typeof (res as Promise<void>).then === 'function') {
        return (res as Promise<void>).then(() => true).catch(() => false);
      }
      return Promise.resolve(true);
    }
  } catch {
    // Ignore fullscreen rejection if browser blocks it
  }
  return Promise.resolve(false);
};

/**
 * Synchronously triggers immersive fullscreen (hiding system status bar & navigation bar)
 * and locks mobile device screen orientation to landscape directly inside a user tap gesture.
 */
export const enterMobileImmersiveLandscape = (
  fullscreenTarget?: HTMLElement | null,
  forceFullscreenInPwa = true
): void => {
  if (typeof window === 'undefined' || !isMobileDevice()) return;
  const fsPromise = requestImmersiveFullscreen(fullscreenTarget || document.documentElement, forceFullscreenInPwa);
  fsPromise
    .then(() => tryNativeOrientationLock('landscape'))
    .catch(() => tryNativeOrientationLock('landscape'));
};

/**
 * Exits mobile immersive fullscreen (restoring status bar) and unlocks orientation.
 */
export const exitMobileImmersiveLandscape = (): void => {
  if (typeof document !== 'undefined') {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    try {
      if (doc.fullscreenElement && typeof document.exitFullscreen === 'function') {
        document.exitFullscreen().catch(() => {});
      } else if (doc.webkitFullscreenElement && typeof doc.webkitExitFullscreen === 'function') {
        doc.webkitExitFullscreen();
      }
    } catch {
      // ignore
    }
  }
  unlockDeviceOrientation();
};

/**
 * Locks the actual device screen orientation to landscape (mobile devices ONLY).
 * When allowFullscreenAssist is true, enters immersive fullscreen (hiding status bar) first.
 * Never runs or requests fullscreen on desktop layouts.
 */
export const lockDeviceLandscape = async (
  fullscreenTarget?: HTMLElement | null,
  allowFullscreenAssist = true
): Promise<boolean> => {
  if (typeof window === 'undefined' || !isMobileDevice()) return false;

  if (allowFullscreenAssist) {
    await requestImmersiveFullscreen(fullscreenTarget || document.documentElement, true);
  }

  return tryNativeOrientationLock('landscape');
};

/**
 * Locks the actual device screen orientation to portrait.
 */
export const lockDevicePortrait = async (): Promise<boolean> => {
  if (typeof window === 'undefined') return false;
  const locked = await tryNativeOrientationLock('portrait');
  if (locked) return true;
  // If browser rejects portrait lock while in fullscreen, exit fullscreen then lock portrait
  try {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    if (doc.fullscreenElement && typeof document.exitFullscreen === 'function') {
      await document.exitFullscreen();
    } else if (doc.webkitFullscreenElement && typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // ignore
  }
  return tryNativeOrientationLock('portrait');
};

/**
 * Releases any active screen orientation lock so the device follows normal auto-rotate / portrait.
 */
export const unlockDeviceOrientation = (): void => {
  if (typeof window === 'undefined' || !window.screen) return;
  try {
    const orient = window.screen.orientation as
      | (ScreenOrientation & { unlock?: () => void })
      | undefined;
    if (orient && typeof orient.unlock === 'function') {
      orient.unlock();
    }
  } catch {
    // ignore
  }
  try {
    const legacyScreen = window.screen as unknown as {
      unlockOrientation?: () => void;
      mozUnlockOrientation?: () => void;
      msUnlockOrientation?: () => void;
    };
    const legacyUnlock =
      legacyScreen.unlockOrientation ||
      legacyScreen.mozUnlockOrientation ||
      legacyScreen.msUnlockOrientation;
    if (typeof legacyUnlock === 'function') {
      legacyUnlock.call(window.screen);
    }
  } catch {
    // ignore
  }
};
