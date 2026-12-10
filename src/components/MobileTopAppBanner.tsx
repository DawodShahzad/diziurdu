import React, { useState, useRef, useEffect } from 'react';
import { triggerHaptic } from '../utils/haptics';

interface MobileTopAppBannerProps {
  isVisible: boolean;
  isInstalledOnDevice: boolean;
  isInstalling?: boolean;
  platformName?: string;
  platformIconUrl?: string;
  onInstall: () => void;
  onOpenApp: () => void;
  onDismiss: () => void;
}

/**
 * Slim top-of-navbar mobile vertical banner matching the reference:
 * - Renders ONLY in mobile portrait layout above the top navbar
 * - Shows "Install the <Platform> app" + "INSTALL" OR "Open the <Platform> app" + "OPEN"
 * - Supports horizontal swipe left or right to dismiss
 */
export const MobileTopAppBanner: React.FC<MobileTopAppBannerProps> = ({
  isVisible,
  isInstalledOnDevice,
  isInstalling = false,
  platformName = 'Dizi Urdu',
  platformIconUrl,
  onInstall,
  onOpenApp,
  onDismiss
}) => {
  const [swipeX, setSwipeX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const [dismissDir, setDismissDir] = useState<'left' | 'right' | null>(null);
  const [iconSrc, setIconSrc] = useState<string>(platformIconUrl?.trim() || '/pwa-192x192.png');

  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const axisLockRef = useRef<'none' | 'horizontal' | 'vertical'>('none');
  const latestSwipeXRef = useRef<number>(0);
  const dismissTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setIconSrc(platformIconUrl?.trim() || '/pwa-192x192.png');
  }, [platformIconUrl]);

  useEffect(() => {
    if (!isVisible) {
      setSwipeX(0);
      setIsSwiping(false);
      setDismissDir(null);
      startXRef.current = null;
      startYRef.current = null;
      axisLockRef.current = 'none';
      latestSwipeXRef.current = 0;
    }
  }, [isVisible]);

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
      }
    };
  }, []);

  if (!isVisible) return null;

  const commitSwipeEnd = (finalX: number) => {
    if (Math.abs(finalX) >= 68) {
      const dir = finalX >= 0 ? 'right' : 'left';
      setIsSwiping(false);
      setDismissDir(dir);
      triggerHaptic(8);
      dismissTimerRef.current = window.setTimeout(() => {
        dismissTimerRef.current = null;
        onDismiss();
      }, 190);
    } else {
      setIsSwiping(false);
      setSwipeX(0);
      latestSwipeXRef.current = 0;
    }
    startXRef.current = null;
    startYRef.current = null;
    axisLockRef.current = 'none';
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (dismissDir || e.touches.length !== 1) return;
    if ((e.target as HTMLElement)?.closest('button, a')) return;
    startXRef.current = e.touches[0].clientX;
    startYRef.current = e.touches[0].clientY;
    axisLockRef.current = 'none';
    latestSwipeXRef.current = 0;
    setIsSwiping(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (startXRef.current === null || startYRef.current === null || e.touches.length === 0) return;
    const dx = e.touches[0].clientX - startXRef.current;
    const dy = e.touches[0].clientY - startYRef.current;

    if (axisLockRef.current === 'none') {
      if (Math.abs(dx) > 8 && Math.abs(dx) >= Math.abs(dy)) {
        axisLockRef.current = 'horizontal';
      } else if (Math.abs(dy) > 8) {
        axisLockRef.current = 'vertical';
      }
    }

    if (axisLockRef.current === 'horizontal') {
      latestSwipeXRef.current = dx;
      setSwipeX(dx);
    }
  };

  const handleTouchEnd = () => {
    if (startXRef.current === null) return;
    commitSwipeEnd(latestSwipeXRef.current);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (dismissDir || e.button !== 0) return;
    if ((e.target as HTMLElement)?.closest('button, a')) return;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    axisLockRef.current = 'none';
    latestSwipeXRef.current = 0;
    setIsSwiping(true);

    const onMove = (ev: MouseEvent) => {
      if (startXRef.current === null) return;
      const dx = ev.clientX - startXRef.current;
      if (Math.abs(dx) > 6) {
        axisLockRef.current = 'horizontal';
      }
      if (axisLockRef.current === 'horizontal') {
        latestSwipeXRef.current = dx;
        setSwipeX(dx);
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (startXRef.current === null) return;
      commitSwipeEnd(latestSwipeXRef.current);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const translateStyle =
    dismissDir === 'right'
      ? 'translate3d(105%, 0, 0)'
      : dismissDir === 'left'
      ? 'translate3d(-105%, 0, 0)'
      : `translate3d(${swipeX}px, 0, 0)`;

  const opacityStyle = dismissDir
    ? 0
    : Math.max(0.25, 1 - Math.abs(swipeX) / 220);

  return (
    <div
      role="region"
      aria-label={isInstalledOnDevice ? `Open ${platformName} app` : `Install ${platformName} app`}
      className="fixed top-0 inset-x-0 z-[55] pt-[env(safe-area-inset-top)] bg-[#202328] border-b border-white/[0.1] select-none overflow-hidden"
    >
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onMouseDown={handleMouseDown}
        style={{
          transform: translateStyle,
          opacity: opacityStyle,
          transition: isSwiping ? 'none' : 'transform 190ms ease-out, opacity 190ms ease-out'
        }}
        className="h-[46px] px-3.5 flex items-center justify-between gap-3 touch-pan-y cursor-grab active:cursor-grabbing"
      >
        {/* App Icon + Message */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-[6px] overflow-hidden bg-black border border-white/10 shrink-0 shadow-sm flex items-center justify-center">
            <img
              src={iconSrc}
              alt={platformName}
              referrerPolicy="no-referrer"
              onError={() => {
                if (iconSrc !== '/pwa-192x192.png') {
                  setIconSrc('/pwa-192x192.png');
                }
              }}
              className="w-full h-full object-cover"
            />
          </div>
          <span className="text-[13.5px] font-normal text-zinc-100 truncate tracking-[-0.01em]">
            {isInstalledOnDevice ? `Open the ${platformName} app` : `Install the ${platformName} app`}
          </span>
        </div>

        {/* White Pill CTA: OPEN or INSTALL */}
        {isInstalledOnDevice ? (
          <a
            href={
              typeof window !== 'undefined'
                ? `${window.location.origin}${window.location.pathname}${window.location.search}`
                : '/'
            }
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              triggerHaptic(10);
              onOpenApp();
            }}
            className="px-4 py-1.5 rounded-full bg-white hover:bg-zinc-200 active:scale-95 text-[#111317] font-bold text-[12px] tracking-[0.04em] uppercase shrink-0 transition-transform cursor-pointer shadow-sm inline-flex items-center justify-center no-underline"
          >
            OPEN
          </a>
        ) : (
          <button
            type="button"
            disabled={isInstalling}
            onClick={() => {
              triggerHaptic(10);
              onInstall();
            }}
            className="px-4 py-1.5 rounded-full bg-white hover:bg-zinc-200 active:scale-95 disabled:opacity-65 text-[#111317] font-bold text-[12px] tracking-[0.04em] uppercase shrink-0 transition-transform cursor-pointer shadow-sm"
          >
            {isInstalling ? 'INSTALLING' : 'INSTALL'}
          </button>
        )}
      </div>
    </div>
  );
};
