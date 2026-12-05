import React, { useState, useEffect, useCallback } from 'react';
import { useDeviceLayout } from '../utils/deviceLayout';

const OFFLINE_EVENT_NAME = 'dizi-connectivity-sync';

export function useOfflineStatus(): boolean {
  const [isOffline, setIsOffline] = useState<boolean>(() => {
    if (typeof navigator !== 'undefined') {
      return !navigator.onLine;
    }
    return false;
  });

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    const handleCustomSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{ offline?: boolean }>).detail;
      if (typeof detail?.offline === 'boolean') {
        setIsOffline(detail.offline);
      } else if (typeof navigator !== 'undefined') {
        setIsOffline(!navigator.onLine);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener(OFFLINE_EVENT_NAME, handleCustomSync as EventListener);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener(OFFLINE_EVENT_NAME, handleCustomSync as EventListener);
    };
  }, []);

  return isOffline;
}

export function dispatchConnectivityState(offline: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OFFLINE_EVENT_NAME, { detail: { offline } }));
}

interface OfflineBannerProps {
  isOffline?: boolean;
}

/**
 * Desktop Offline Top Banner (normal document flow so it sits above the navbar and scrolls naturally out of view)
 */
export const DesktopOfflineBanner: React.FC<OfflineBannerProps> = ({ isOffline: propIsOffline }) => {
  const detectedOffline = useOfflineStatus();
  const isOffline = propIsOffline !== undefined ? propIsOffline : detectedOffline;

  if (!isOffline) return null;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="hidden md:flex w-full h-[72px] bg-[#FF1A24] text-[#111111] px-8 xl:px-12 items-center shrink-0 select-none z-[180]"
    >
      <div className="flex flex-col justify-center leading-tight">
        <div className="font-bold text-[15px] text-[#111111]">Offline</div>
        <div className="text-[14px] font-normal text-[#111111] mt-1">
          You are offline. Please check your internet connection and try again.
        </div>
      </div>
    </div>
  );
};

/**
 * Mobile Offline Bottom Bar (full-width solid bright red bar anchored at bottom edge with Retry action)
 */
export const OfflineAlertBar: React.FC<OfflineBannerProps> = ({ isOffline: propIsOffline }) => {
  const detectedOffline = useOfflineStatus();
  const isOffline = propIsOffline !== undefined ? propIsOffline : detectedOffline;
  const { isMobile, isLandscape } = useDeviceLayout();
  const [isRetrying, setIsRetrying] = useState(false);

  const handleRetry = useCallback(async () => {
    if (isRetrying) return;
    setIsRetrying(true);
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        try {
          const controller = new AbortController();
          const timeoutId = window.setTimeout(() => controller.abort(), 3500);
          const res = await fetch(`/api/health?_t=${Date.now()}`, {
            method: 'GET',
            cache: 'no-store',
            signal: controller.signal
          });
          window.clearTimeout(timeoutId);
          if (res.ok) {
            dispatchConnectivityState(false);
            return;
          }
        } catch {
          // Remain offline if network request fails
        }
      }
      dispatchConnectivityState(typeof navigator !== 'undefined' ? !navigator.onLine : true);
    } finally {
      window.setTimeout(() => setIsRetrying(false), 350);
    }
  }, [isRetrying]);

  if (!isOffline) return null;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`md:hidden fixed bottom-0 ${
        isMobile && isLandscape ? 'left-14 right-0' : 'left-0 right-0'
      } z-[170] bg-[#FF0000] text-white min-h-[50px] pb-[env(safe-area-inset-bottom)] px-4 flex items-center justify-between select-none`}
    >
      <span className="text-[15px] font-normal text-white tracking-[-0.01em] truncate pr-3">
        No Internet Connection
      </span>
      <button
        type="button"
        onClick={() => void handleRetry()}
        disabled={isRetrying}
        className="min-h-[44px] px-2 -mr-2 flex items-center justify-center text-[15px] font-medium text-white hover:text-white/85 active:scale-95 transition-all cursor-pointer disabled:opacity-70 shrink-0"
      >
        {isRetrying ? 'Checking...' : 'Retry'}
      </button>
    </div>
  );
};
