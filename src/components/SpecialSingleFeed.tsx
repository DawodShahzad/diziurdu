import React, { useState, useRef, useEffect, useCallback, useMemo, useId } from 'react';
import { Show, DetailsOriginMeta } from '../types';
import { ChevronLeft, ChevronRight, Volume2, VolumeX, Loader2, Play, Plus, Check, Info } from 'lucide-react';
import { MediaImage } from './MediaImage';
import { ShowTitleLogo } from './ShowTitleLogo';
import { detectIsMobileDevice, useDeviceLayout } from '../utils/deviceLayout';
import {
  getSpecialSingleFeedPreviewKey,
  notifyPreviewStarted,
  recordSpecialFeedPreviewTime,
  clearSpecialFeedPreviewTime,
  getResumableSpecialFeedPreviewTime
} from '../utils/previewResumeTracker';
import { useTopmostAutoPreview } from '../utils/autoPreviewCoordinator';
import { formatButtonEpisodeLabel } from '../utils/episodeLabel';
import { getLogoShrunkScale } from '../utils/logoShrink';

interface SpecialSingleFeedProps {
  shows: Show[];
  onPlay: (show: Show) => void;
  onOpenDetails: (show: Show, originMeta?: DetailsOriginMeta) => void;
  watchlist?: string[];
  onToggleWatchlist?: (showId: string) => void;
  isGlobalMuted?: boolean;
  onToggleGlobalMute?: (muted: boolean) => void;
  className?: string;
  isMobile?: boolean;
  isPaused?: boolean;
  isAnyOtherCardHovered?: boolean;
  isSearchSpotlight?: boolean;
  desktopFeedScrollMode?: 'free' | 'fixed';
}

export const SpecialSingleFeed: React.FC<SpecialSingleFeedProps> = ({
  shows,
  onPlay,
  onOpenDetails,
  watchlist = [],
  onToggleWatchlist,
  isGlobalMuted = true,
  onToggleGlobalMute,
  className = '',
  isMobile = false,
  isPaused = false,
  isAnyOtherCardHovered = false,
  isSearchSpotlight = false,
  desktopFeedScrollMode = 'free'
}) => {
  // Keep up to 6 curated available shows in single special feed carousel (memoized for stable effect deps)
  const feedShows = useMemo(
    () => (shows && shows.length > 0 ? shows.slice(0, 6) : []),
    [shows]
  );
  const mobileFeedShows = feedShows;
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [slideDirection, setSlideDirection] = useState<'next' | 'prev'>('next');

  // Device-aware mobile & orientation detection (stays mobile even in phone landscape orientation)
  const { isMobile: hookIsMobile, isLandscape } = useDeviceLayout();
  const isMobileScreen = hookIsMobile || Boolean(isMobile);
  const autoPreviewSlotId = `special-single-feed-${useId()}`;

  const [isVideoLoading, setIsVideoLoading] = useState<boolean>(false);
  const [isVideoPlaying, setIsVideoPlaying] = useState<boolean>(false);
  const [shouldPlayVideo, setShouldPlayVideo] = useState<boolean>(false);
  const [isDesktopPosterFadedForPreview, setIsDesktopPosterFadedForPreview] = useState<boolean>(false);
  const [isDesktopScrollBlackFade, setIsDesktopScrollBlackFade] = useState<boolean>(false);
  const [isDesktopSlowFadeActive, setIsDesktopSlowFadeActive] = useState<boolean>(false);
  const [isMobileScrollFadingOut, setIsMobileScrollFadingOut] = useState<boolean>(false);
  const [desktopNavPhase, setDesktopNavPhase] = useState<'idle' | 'exiting' | 'entering-prepare' | 'entering'>('idle');
  const [isMobileLogoShrunk, setIsMobileLogoShrunk] = useState<boolean>(false);
  const [mobileLogoShrunkScaleMap, setMobileLogoShrunkScaleMap] = useState<Record<string, number>>({});
  const [mobileMetrics, setMobileMetrics] = useState<{ cardWidth: number; viewportWidth: number }>(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const cw = Math.min(vw - 54, 385);
    return { cardWidth: cw, viewportWidth: vw };
  });
  const [hasDesktopNavigatedOnce, setHasDesktopNavigatedOnce] = useState<boolean>(false);
  const isDesktopCyclic = Boolean(
    !isMobileScreen && !isSearchSpotlight && desktopFeedScrollMode === 'fixed' && feedShows.length > 1
  );
  const [localMuted, setLocalMuted] = useState<boolean>(isGlobalMuted);
  const [isInViewport, setIsInViewport] = useState<boolean>(true);
  const [isMobileCardFullyExposed, setIsMobileCardFullyExposed] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return !detectIsMobileDevice();
    }
    return !isMobile;
  });
  const [desktopPosterAspect, setDesktopPosterAspect] = useState<number>(16 / 9);
  const [desktopVideoAspect, setDesktopVideoAspect] = useState<number>(16 / 9);
  const [desktopShowcaseSize, setDesktopShowcaseSize] = useState<{ w: number; h: number }>({ w: 1200, h: 430 });
  const [isDesktop50Visible, setIsDesktop50Visible] = useState<boolean>(true);

  const containerRef = useRef<HTMLDivElement>(null);
  const desktopShowcaseRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const mobileVideoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const mobileScrollRef = useRef<HTMLDivElement>(null);
  const mobileCardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const mobileLogoFrameRefs = useRef<(HTMLDivElement | null)[]>([]);
  const lastWheelTimeRef = useRef<number>(0);
  const desktopPosterAspectRef = useRef<Record<string, number>>({});
  const desktopVideoAspectRef = useRef<Record<string, number>>({});
  const desktopPlayInitiatedRef = useRef<boolean>(false);
  const desktopResumeAppliedRef = useRef<boolean>(false);
  const mobileResumeAppliedRef = useRef<boolean>(false);
  const isDesktop50VisibleRef = useRef<boolean>(true);
  const isMobileCardExposedRef = useRef<boolean>(isMobileCardFullyExposed);
  isMobileCardExposedRef.current = isMobileCardFullyExposed;
  const feedShowsRef = useRef(feedShows);
  feedShowsRef.current = feedShows;
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const activeShowForPreview = feedShows[currentIndex];
  const hasActiveTrailer = Boolean(
    activeShowForPreview?.trailerUrl || (activeShowForPreview as any)?.streamUrl
  );
  const isAutoPreviewEligible = Boolean(
    !isSearchSpotlight &&
      hasActiveTrailer &&
      isInViewport &&
      (isMobileScreen ? isMobileCardFullyExposed : isDesktop50Visible) &&
      !isPaused &&
      (!isAnyOtherCardHovered || isMobileScreen)
  );
  const isTopmostAutoPreview = useTopmostAutoPreview(
    autoPreviewSlotId,
    containerRef,
    isAutoPreviewEligible
  );

  const readinessRef = useRef({
    isInViewport: true,
    isDesktop50Visible: true,
    isPaused: false,
    isAnyOtherCardHovered: false,
    isSearchSpotlight: false,
    isTopmostAutoPreview: true
  });
  readinessRef.current = {
    isInViewport,
    isDesktop50Visible,
    isPaused,
    isAnyOtherCardHovered,
    isSearchSpotlight,
    isTopmostAutoPreview
  };
  const desktopPlaybackStateRef = useRef({
    isVideoPlaying: false,
    shouldPlayVideo: false,
    isVideoLoading: false,
    isPosterFaded: false
  });
  desktopPlaybackStateRef.current = {
    isVideoPlaying,
    shouldPlayVideo,
    isVideoLoading,
    isPosterFaded: isDesktopPosterFadedForPreview
  };
  const mobilePlaybackStateRef = useRef({
    isVideoPlaying: false,
    shouldPlayVideo: false
  });
  mobilePlaybackStateRef.current = {
    isVideoPlaying,
    shouldPlayVideo
  };
  const startPreviewTimerRef = useRef<number | null>(null);
  const desktopPosterFadeTimerRef = useRef<number | null>(null);
  const previewEndedHoldTimerRef = useRef<number | null>(null);
  const previewFadeCleanupTimerRef = useRef<number | null>(null);
  const desktopBlackFadeTimerRef = useRef<number | null>(null);
  const desktopSlowFadeCleanupRef = useRef<number | null>(null);
  const desktopScrollingOutRef = useRef<boolean>(false);
  const mobileFadeOutTimerRef = useRef<number | null>(null);
  const mobileScrollingOutRef = useRef<boolean>(false);
  const slideAnimTimerRef = useRef<number | null>(null);
  const slideRafRef = useRef<number | null>(null);
  const desktopNavTimerRef = useRef<number | null>(null);
  const desktopNavSettleTimerRef = useRef<number | null>(null);
  const desktopNavRafRef = useRef<number | null>(null);
  const desktopSwipeRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    locked: 'h' | 'v' | null;
    active: boolean;
  }>({ startX: 0, startY: 0, lastX: 0, locked: null, active: false });

  const effectiveMuted = onToggleGlobalMute !== undefined ? isGlobalMuted : localMuted;
  const currentShow = mobileFeedShows[currentIndex] || feedShows[0];

  // Keep mute state in sync without bubbling clicks to parent cards
  const handleToggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextMuted = !effectiveMuted;
    if (onToggleGlobalMute) {
      onToggleGlobalMute(nextMuted);
    } else {
      setLocalMuted(nextMuted);
    }
    videoRefs.current.forEach((v) => {
      if (v) v.muted = nextMuted;
    });
    mobileVideoRefs.current.forEach((v) => {
      if (v) v.muted = nextMuted;
    });
  };

  const saveActivePreviewProgress = useCallback(
    (video: HTMLVideoElement | null | undefined, showId?: string) => {
      if (!video || !showId) return;
      const cur = video.currentTime;
      if (
        Number.isFinite(cur) &&
        cur > 0.25 &&
        (!Number.isFinite(video.duration) || cur < video.duration - 0.5)
      ) {
        recordSpecialFeedPreviewTime(showId, cur);
      }
    },
    []
  );

  const applySpecialResumeSeek = useCallback(
    (
      vidEl: HTMLVideoElement | null,
      showId: string,
      appliedRef: React.MutableRefObject<boolean>
    ) => {
      if (!vidEl || !showId || appliedRef.current) return;
      const savedSec = getResumableSpecialFeedPreviewTime(showId);
      if (savedSec > 0.25) {
        const seekTarget =
          Number.isFinite(vidEl.duration) && vidEl.duration > 1
            ? Math.min(savedSec, Math.max(0, vidEl.duration - 0.5))
            : savedSec;
        if (seekTarget > 0.25 && Math.abs(vidEl.currentTime - seekTarget) > 0.35) {
          try {
            vidEl.currentTime = seekTarget;
            appliedRef.current = true;
          } catch {}
        } else {
          appliedRef.current = true;
        }
      } else {
        appliedRef.current = true;
      }
    },
    []
  );

  const clearPreviewEndTimers = useCallback(() => {
    if (desktopPosterFadeTimerRef.current) {
      window.clearTimeout(desktopPosterFadeTimerRef.current);
      desktopPosterFadeTimerRef.current = null;
    }
    if (previewEndedHoldTimerRef.current) {
      window.clearTimeout(previewEndedHoldTimerRef.current);
      previewEndedHoldTimerRef.current = null;
    }
    if (previewFadeCleanupTimerRef.current) {
      window.clearTimeout(previewFadeCleanupTimerRef.current);
      previewFadeCleanupTimerRef.current = null;
    }
    if (desktopBlackFadeTimerRef.current) {
      window.clearTimeout(desktopBlackFadeTimerRef.current);
      desktopBlackFadeTimerRef.current = null;
    }
    if (desktopSlowFadeCleanupRef.current) {
      window.clearTimeout(desktopSlowFadeCleanupRef.current);
      desktopSlowFadeCleanupRef.current = null;
    }
    if (mobileFadeOutTimerRef.current) {
      window.clearTimeout(mobileFadeOutTimerRef.current);
      mobileFadeOutTimerRef.current = null;
    }
    desktopScrollingOutRef.current = false;
    mobileScrollingOutRef.current = false;
  }, []);

  useEffect(() => {
    return () => {
      clearPreviewEndTimers();
      if (slideAnimTimerRef.current) window.clearTimeout(slideAnimTimerRef.current);
      if (slideRafRef.current) cancelAnimationFrame(slideRafRef.current);
      if (desktopNavTimerRef.current) window.clearTimeout(desktopNavTimerRef.current);
      if (desktopNavSettleTimerRef.current) window.clearTimeout(desktopNavSettleTimerRef.current);
      if (desktopNavRafRef.current) cancelAnimationFrame(desktopNavRafRef.current);
    };
  }, [clearPreviewEndTimers]);

  // Measure desktop showcase dimensions so left ambient glow scales down cleanly when poster/video gets more width
  useEffect(() => {
    if (isMobileScreen) return;
    const el = desktopShowcaseRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setDesktopShowcaseSize({ w: r.width, h: r.height });
      }
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener('resize', measure, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [isMobileScreen]);

  const startSlideTransition = useCallback(
    (direction: 'next' | 'prev', targetIdx: number) => {
      if (slideAnimTimerRef.current) window.clearTimeout(slideAnimTimerRef.current);
      if (slideRafRef.current) cancelAnimationFrame(slideRafRef.current);
      if (desktopNavTimerRef.current) window.clearTimeout(desktopNavTimerRef.current);
      if (desktopNavSettleTimerRef.current) window.clearTimeout(desktopNavSettleTimerRef.current);
      if (desktopNavRafRef.current) cancelAnimationFrame(desktopNavRafRef.current);

      desktopPlayInitiatedRef.current = false;
      desktopResumeAppliedRef.current = false;
      mobileResumeAppliedRef.current = false;
      desktopScrollingOutRef.current = false;
      mobileScrollingOutRef.current = false;
      setIsDesktopSlowFadeActive(false);
      setIsMobileScrollFadingOut(false);

      if (!isMobileScreen) {
        // Save current show's preview position before leaving if it was playing
        const curShowId = feedShowsRef.current[currentIndexRef.current]?.id;
        saveActivePreviewProgress(videoRefs.current[currentIndexRef.current], curShowId);
        // Desktop: fade & swipe away current picture/preview first to pure black, then slide in new title
        setSlideDirection(direction);
        setDesktopNavPhase('exiting');
        videoRefs.current.forEach((v) => {
          if (v && !v.paused) v.pause();
        });
        desktopNavTimerRef.current = window.setTimeout(() => {
          setShouldPlayVideo(false);
          setIsVideoPlaying(false);
          setIsVideoLoading(false);
          setIsDesktopPosterFadedForPreview(false);
          setIsDesktopScrollBlackFade(false);
          setCurrentIndex(targetIdx);
          setDesktopNavPhase('entering-prepare');
          desktopNavRafRef.current = requestAnimationFrame(() => {
            desktopNavRafRef.current = requestAnimationFrame(() => {
              setDesktopNavPhase('entering');
            });
          });
          desktopNavSettleTimerRef.current = window.setTimeout(() => {
            setDesktopNavPhase('idle');
            desktopNavSettleTimerRef.current = null;
          }, 380);
          desktopNavTimerRef.current = null;
        }, 270);
        return;
      }

      const curMobileShowId = feedShowsRef.current[currentIndexRef.current]?.id;
      saveActivePreviewProgress(mobileVideoRefs.current[currentIndexRef.current], curMobileShowId);
      setSlideDirection(direction);
      setCurrentIndex(targetIdx);
    },
    [isMobileScreen, saveActivePreviewProgress]
  );

  // Desktop navigation handlers (cyclic when Fixed Scrolling is selected)
  const handlePrev = useCallback(
    (e?: React.MouseEvent) => {
      e?.stopPropagation();
      clearPreviewEndTimers();
      if (feedShows.length <= 1) return;
      if (currentIndex <= 0) {
        if (!isDesktopCyclic) return;
        setHasDesktopNavigatedOnce(true);
        startSlideTransition('prev', feedShows.length - 1);
        return;
      }
      setHasDesktopNavigatedOnce(true);
      startSlideTransition('prev', Math.max(0, currentIndex - 1));
    },
    [currentIndex, feedShows.length, isDesktopCyclic, clearPreviewEndTimers, startSlideTransition]
  );

  const handleNext = useCallback(
    (e?: React.MouseEvent) => {
      e?.stopPropagation();
      clearPreviewEndTimers();
      if (feedShows.length <= 1) return;
      if (currentIndex >= feedShows.length - 1) {
        if (!isDesktopCyclic) return;
        setHasDesktopNavigatedOnce(true);
        startSlideTransition('next', 0);
        return;
      }
      setHasDesktopNavigatedOnce(true);
      startSlideTransition('next', Math.min(feedShows.length - 1, currentIndex + 1));
    },
    [currentIndex, feedShows.length, isDesktopCyclic, clearPreviewEndTimers, startSlideTransition]
  );

  const handlePrevRef = useRef(handlePrev);
  handlePrevRef.current = handlePrev;
  const handleNextRef = useRef(handleNext);
  handleNextRef.current = handleNext;
  const desktopWheelAccumRef = useRef<number>(0);
  const desktopWheelLastTimeRef = useRef<number>(0);

  // Non-passive horizontal wheel listener on desktop: prevents browser Back/Forward swipe gesture on right/left swipes
  useEffect(() => {
    if (isMobileScreen) return;
    const el = containerRef.current;
    if (!el) return;

    let desktopWheelLocked = false;
    let desktopWheelLockedDir = 0;
    let desktopWheelLastEventTs = 0;
    let desktopWheelMinDecayAbs = Infinity;

    const handleNativeWheel = (e: WheelEvent) => {
      // Only intercept horizontal swipe intent; never block vertical up/down page scrolling
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();

      const now = Date.now();
      const absDelta = Math.abs(e.deltaX);
      const signDelta = Math.sign(e.deltaX);
      const gap = now - desktopWheelLastEventTs;
      desktopWheelLastEventTs = now;

      if (desktopWheelLocked) {
        const pausedEnough = gap > 160;
        const reversed = signDelta !== 0 && signDelta !== desktopWheelLockedDir && absDelta >= 12;
        const freshPush =
          now - lastWheelTimeRef.current >= 420 &&
          absDelta >= Math.max(20, desktopWheelMinDecayAbs * 2.5 + 10);

        if (pausedEnough || reversed || freshPush) {
          desktopWheelLocked = false;
          desktopWheelAccumRef.current = 0;
        } else {
          if (absDelta < desktopWheelMinDecayAbs) {
            desktopWheelMinDecayAbs = absDelta;
          }
          desktopWheelAccumRef.current = 0;
          return;
        }
      }

      if (
        now - desktopWheelLastTimeRef.current > 180 ||
        (desktopWheelAccumRef.current !== 0 &&
          Math.sign(desktopWheelAccumRef.current) !== signDelta)
      ) {
        desktopWheelAccumRef.current = 0;
      }
      desktopWheelLastTimeRef.current = now;
      desktopWheelAccumRef.current += e.deltaX;

      if (Math.abs(desktopWheelAccumRef.current) >= 48) {
        const dir = desktopWheelAccumRef.current > 0 ? 'next' : 'prev';
        desktopWheelLocked = true;
        desktopWheelLockedDir = Math.sign(desktopWheelAccumRef.current);
        desktopWheelMinDecayAbs = absDelta;
        desktopWheelAccumRef.current = 0;
        lastWheelTimeRef.current = now;
        if (dir === 'next') {
          handleNextRef.current();
        } else {
          handlePrevRef.current();
        }
      }
    };

    el.addEventListener('wheel', handleNativeWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleNativeWheel);
    };
  }, [isMobileScreen]);

  // Restore cached poster & video aspect ratios when active show changes (poster NEVER adopts video width)
  useEffect(() => {
    const activeId = feedShows[currentIndex]?.id;
    setDesktopPosterAspect((activeId && desktopPosterAspectRef.current[activeId]) || 16 / 9);
    setDesktopVideoAspect((activeId && desktopVideoAspectRef.current[activeId]) || 16 / 9);
  }, [currentIndex, feedShows]);

  // Strict check: full mobile card must sit cleanly between top and bottom navbars (and ignore left landscape sidebar for vertical bounds)
  const evaluateMobileCardExposure = useCallback(() => {
    if (!isMobileScreen) {
      setIsMobileCardFullyExposed(true);
      return;
    }
    if (isSearchSpotlight) {
      setIsMobileCardFullyExposed(false);
      return;
    }
    const cardWrapper = mobileCardRefs.current[currentIndex];
    const visualCard =
      (cardWrapper?.querySelector('[data-special-card-inner="true"]') as HTMLElement | null) ||
      cardWrapper;
    if (!visualCard) {
      setIsMobileCardFullyExposed(false);
      return;
    }
    const rect = visualCard.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth;
    const vh = window.innerHeight || document.documentElement.clientHeight;

    let topLimit = 0;
    document.querySelectorAll<HTMLElement>('[data-mobile-top-navbar="true"]').forEach((navEl) => {
      const nr = navEl.getBoundingClientRect();
      if (nr.width > 0 && nr.height > 0 && nr.bottom > 0 && nr.top < vh / 2) {
        topLimit = Math.max(topLimit, nr.bottom);
      }
    });

    let bottomLimit = vh;
    let leftLimit = 0;
    document.querySelectorAll<HTMLElement>('[data-mobile-bottom-navbar="true"]').forEach((navEl) => {
      if (navEl.hasAttribute('data-mobile-landscape-sidebar')) {
        const sr = navEl.getBoundingClientRect();
        if (sr.width > 0 && sr.right > 0) {
          leftLimit = Math.max(leftLimit, sr.right);
        }
        return;
      }
      const nr = navEl.getBoundingClientRect();
      if (nr.width > 0 && nr.height > 0 && nr.top < vh && nr.bottom > vh / 2) {
        bottomLimit = Math.min(bottomLimit, nr.top);
      }
    });

    let fullyExposed = false;
    if (isLandscape) {
      // In short mobile landscape viewports, allow playback whenever >50% of the card is visibly on screen
      const visibleTop = Math.max(rect.top, 0);
      const visibleBottom = Math.min(rect.bottom, vh);
      const visibleH = Math.max(0, visibleBottom - visibleTop);
      const visibleLeft = Math.max(rect.left, leftLimit);
      const visibleRight = Math.min(rect.right, vw);
      const visibleW = Math.max(0, visibleRight - visibleLeft);
      fullyExposed =
        rect.width > 0 &&
        rect.height > 0 &&
        visibleH / rect.height >= 0.5 &&
        visibleW / rect.width >= 0.5;
    } else {
      const clearance = 2;
      fullyExposed =
        rect.width > 0 &&
        rect.height > 0 &&
        rect.left >= leftLimit &&
        rect.right <= vw &&
        rect.top > topLimit + clearance &&
        rect.bottom < bottomLimit - clearance;
    }

    isMobileCardExposedRef.current = fullyExposed;
    setIsMobileCardFullyExposed(fullyExposed);
    if (!fullyExposed) {
      if (startPreviewTimerRef.current) {
        window.clearTimeout(startPreviewTimerRef.current);
        startPreviewTimerRef.current = null;
      }
      if (previewEndedHoldTimerRef.current) {
        window.clearTimeout(previewEndedHoldTimerRef.current);
        previewEndedHoldTimerRef.current = null;
      }
      if (previewFadeCleanupTimerRef.current) {
        window.clearTimeout(previewFadeCleanupTimerRef.current);
        previewFadeCleanupTimerRef.current = null;
      }

      const activeVid = mobileVideoRefs.current[currentIndex];
      const activeShowId = feedShowsRef.current[currentIndex]?.id;
      saveActivePreviewProgress(activeVid, activeShowId);
      mobileVideoRefs.current.forEach((v) => {
        if (v && !v.paused) v.pause();
      });

      const hadActiveMobilePreview =
        mobilePlaybackStateRef.current.shouldPlayVideo ||
        mobilePlaybackStateRef.current.isVideoPlaying;

      if (hadActiveMobilePreview) {
        if (!mobileScrollingOutRef.current) {
          mobileScrollingOutRef.current = true;
          setIsMobileScrollFadingOut(true);
          setIsVideoPlaying(false);
          setIsVideoLoading(false);
          if (mobileFadeOutTimerRef.current) {
            window.clearTimeout(mobileFadeOutTimerRef.current);
          }
          mobileFadeOutTimerRef.current = window.setTimeout(() => {
            mobileScrollingOutRef.current = false;
            setIsMobileScrollFadingOut(false);
            setShouldPlayVideo(false);
            mobileFadeOutTimerRef.current = null;
          }, 880);
        }
      } else {
        mobileScrollingOutRef.current = false;
        setIsMobileScrollFadingOut(false);
        setShouldPlayVideo(false);
        setIsVideoPlaying(false);
        setIsVideoLoading(false);
      }
    } else if (mobileScrollingOutRef.current || mobileFadeOutTimerRef.current) {
      if (mobileFadeOutTimerRef.current) {
        window.clearTimeout(mobileFadeOutTimerRef.current);
        mobileFadeOutTimerRef.current = null;
      }
      mobileScrollingOutRef.current = false;
      setIsMobileScrollFadingOut(false);
      setShouldPlayVideo(false);
    }
  }, [currentIndex, isMobileScreen, isLandscape, isSearchSpotlight, saveActivePreviewProgress]);

  const scheduleDesktopPreviewStart = useCallback(() => {
    if (isSearchSpotlight) return;
    if (startPreviewTimerRef.current) {
      window.clearTimeout(startPreviewTimerRef.current);
      startPreviewTimerRef.current = null;
    }
    if (desktopPosterFadeTimerRef.current) {
      window.clearTimeout(desktopPosterFadeTimerRef.current);
      desktopPosterFadeTimerRef.current = null;
    }

    const r = readinessRef.current;
    const activeTrailer =
      feedShowsRef.current[currentIndexRef.current]?.trailerUrl ||
      (feedShowsRef.current[currentIndexRef.current] as any)?.streamUrl;
    const isReady =
      !r.isSearchSpotlight &&
      Boolean(activeTrailer) &&
      r.isInViewport &&
      isDesktop50VisibleRef.current &&
      r.isTopmostAutoPreview &&
      !document.hidden &&
      !r.isPaused &&
      !r.isAnyOtherCardHovered;
    if (!isReady) return;

    startPreviewTimerRef.current = window.setTimeout(() => {
      startPreviewTimerRef.current = null;
      const latest = readinessRef.current;
      if (latest.isPaused || latest.isSearchSpotlight || document.hidden || !latest.isInViewport || !isDesktop50VisibleRef.current || !latest.isTopmostAutoPreview) {
        return;
      }
      // Mount and buffer <video> silently BEFORE fading poster out, so poster NEVER turns into a black void if video is slow/failing
      desktopPlayInitiatedRef.current = false;
      desktopResumeAppliedRef.current = false;
      setIsVideoLoading(true);
      setShouldPlayVideo(true);
    }, 1500);
  }, [isSearchSpotlight]);

  // Hard-reset preview state ONLY when active show, feed list, layout mode, or search spotlight mode changes
  useEffect(() => {
    clearPreviewEndTimers();
    desktopPlayInitiatedRef.current = false;
    desktopResumeAppliedRef.current = false;
    mobileResumeAppliedRef.current = false;
    setIsVideoLoading(false);
    setIsVideoPlaying(false);
    setShouldPlayVideo(false);
    setIsDesktopPosterFadedForPreview(false);
    setIsDesktopScrollBlackFade(false);
    setIsDesktopSlowFadeActive(false);
    setIsMobileScrollFadingOut(false);
    setIsMobileLogoShrunk(false);

    if (startPreviewTimerRef.current) {
      window.clearTimeout(startPreviewTimerRef.current);
      startPreviewTimerRef.current = null;
    }
  }, [currentIndex, feedShows, isMobileScreen, isSearchSpotlight, clearPreviewEndTimers]);

  // Schedule preview playback whenever card becomes clearly eligible & topmost (never aborts an in-flight smooth edge fade-out)
  useEffect(() => {
    if (isSearchSpotlight || isPaused) return;

    const activeShowItem = feedShows[currentIndex];
    const activeTrailer = activeShowItem?.trailerUrl || (activeShowItem as any)?.streamUrl;
    if (!activeTrailer) return;

    const isReadyForPreview =
      isInViewport &&
      (isMobileScreen ? isMobileCardExposedRef.current : isDesktop50VisibleRef.current) &&
      isTopmostAutoPreview &&
      !document.hidden &&
      !isPaused &&
      (!isAnyOtherCardHovered || isMobileScreen);

    if (!isReadyForPreview) return;

    if (!isMobileScreen) {
      if (
        !desktopPlaybackStateRef.current.shouldPlayVideo &&
        !desktopPlaybackStateRef.current.isVideoPlaying &&
        !desktopScrollingOutRef.current &&
        !startPreviewTimerRef.current
      ) {
        scheduleDesktopPreviewStart();
      }
      return;
    }

    if (
      !mobilePlaybackStateRef.current.shouldPlayVideo &&
      !mobilePlaybackStateRef.current.isVideoPlaying &&
      !mobileScrollingOutRef.current &&
      !startPreviewTimerRef.current
    ) {
      mobileResumeAppliedRef.current = false;
      startPreviewTimerRef.current = window.setTimeout(() => {
        startPreviewTimerRef.current = null;
        const latest = readinessRef.current;
        if (
          latest.isPaused ||
          latest.isSearchSpotlight ||
          document.hidden ||
          !latest.isInViewport ||
          !isMobileCardExposedRef.current ||
          !latest.isTopmostAutoPreview
        ) {
          return;
        }
        setIsVideoLoading(true);
        setShouldPlayVideo(true);
      }, 1500);
    }

    return () => {
      if (startPreviewTimerRef.current) {
        window.clearTimeout(startPreviewTimerRef.current);
        startPreviewTimerRef.current = null;
      }
    };
  }, [
    currentIndex,
    feedShows,
    isInViewport,
    isMobileScreen,
    isDesktop50Visible,
    isMobileCardFullyExposed,
    isTopmostAutoPreview,
    isPaused,
    isAnyOtherCardHovered,
    isSearchSpotlight,
    scheduleDesktopPreviewStart
  ]);

  // Desktop page scroll visibility rule:
  // Whenever the container hits the top navbar or bottom screen edge, pause preview, fade smoothly through black,
  // and restore the poster at its exact original position and natural poster width (never stretched to video width).
  const evaluateDesktopExposure = useCallback(() => {
    if (isMobileScreen || isSearchSpotlight) return;
    const cardEl = desktopShowcaseRef.current;
    if (!cardEl) return;

    const rect = cardEl.getBoundingClientRect();
    const vh = window.innerHeight || document.documentElement.clientHeight;

    let navBottom = 0;
    const primaryNavBar = document.querySelector<HTMLElement>('[data-desktop-navbar-bar="true"]');
    if (primaryNavBar) {
      const nr = primaryNavBar.getBoundingClientRect();
      if (nr.width > 0 && nr.height > 0 && nr.bottom > 0 && nr.top < vh / 2) {
        navBottom = Math.max(navBottom, nr.bottom);
      }
    } else {
      const headerEl = document.querySelector<HTMLElement>('header');
      if (headerEl) {
        const hr = headerEl.getBoundingClientRect();
        if (hr.width > 0 && hr.height > 0 && hr.bottom > 0 && hr.top < vh / 2) {
          navBottom = Math.max(navBottom, Math.min(hr.bottom, 76));
        }
      }
    }

    const visibleTop = Math.max(rect.top, navBottom, 0);
    const visibleBottom = Math.min(rect.bottom, vh);
    const visibleHeight = Math.max(0, visibleBottom - visibleTop);
    const visibleRatio = rect.height > 0 ? visibleHeight / rect.height : 0;

    // Pause preview ONLY when 20% or more of container height gets under the top navbar or below the bottom screen edge
    const amountUnderNav = Math.max(0, navBottom - rect.top);
    const amountPastBottom = Math.max(0, rect.bottom - vh);
    const is20PercentUnderNav = rect.height > 0 && amountUnderNav >= rect.height * 0.2;
    const is20PercentPastBottom = rect.height > 0 && amountPastBottom >= rect.height * 0.2;
    const isClearOfEdges =
      rect.height > 0 &&
      visibleHeight > 0 &&
      !is20PercentUnderNav &&
      !is20PercentPastBottom &&
      visibleRatio >= 0.8;

    if (isClearOfEdges === isDesktop50VisibleRef.current) {
      return;
    }

    isDesktop50VisibleRef.current = isClearOfEdges;
    setIsDesktop50Visible(isClearOfEdges);

    if (!isClearOfEdges) {
      if (startPreviewTimerRef.current) {
        window.clearTimeout(startPreviewTimerRef.current);
        startPreviewTimerRef.current = null;
      }
      if (desktopPosterFadeTimerRef.current) {
        window.clearTimeout(desktopPosterFadeTimerRef.current);
        desktopPosterFadeTimerRef.current = null;
      }
      if (desktopSlowFadeCleanupRef.current) {
        window.clearTimeout(desktopSlowFadeCleanupRef.current);
        desktopSlowFadeCleanupRef.current = null;
      }
      desktopPlayInitiatedRef.current = false;

      const curState = desktopPlaybackStateRef.current;
      const hadActivePreview =
        curState.isVideoPlaying || curState.shouldPlayVideo || curState.isPosterFaded;

      const activeVid = videoRefs.current[currentIndexRef.current];
      const activeShowId = feedShowsRef.current[currentIndexRef.current]?.id;
      saveActivePreviewProgress(activeVid, activeShowId);
      videoRefs.current.forEach((v) => {
        if (v && !v.paused) v.pause();
      });

      if (hadActivePreview) {
        desktopScrollingOutRef.current = true;
        setIsDesktopSlowFadeActive(true);
        setIsDesktopScrollBlackFade(true);
        setIsDesktopPosterFadedForPreview(true);
        setIsVideoPlaying(false);
        setIsVideoLoading(false);
        if (desktopBlackFadeTimerRef.current) {
          window.clearTimeout(desktopBlackFadeTimerRef.current);
        }
        desktopBlackFadeTimerRef.current = window.setTimeout(() => {
          desktopScrollingOutRef.current = false;
          setShouldPlayVideo(false);
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              setIsDesktopScrollBlackFade(false);
              setIsDesktopPosterFadedForPreview(false);
              desktopSlowFadeCleanupRef.current = window.setTimeout(() => {
                setIsDesktopSlowFadeActive(false);
                desktopSlowFadeCleanupRef.current = null;
              }, 920);
            });
          });
          desktopBlackFadeTimerRef.current = null;
        }, 850);
      }
    } else if (desktopScrollingOutRef.current || desktopBlackFadeTimerRef.current || desktopSlowFadeCleanupRef.current) {
      if (desktopBlackFadeTimerRef.current) {
        window.clearTimeout(desktopBlackFadeTimerRef.current);
        desktopBlackFadeTimerRef.current = null;
      }
      if (desktopSlowFadeCleanupRef.current) {
        window.clearTimeout(desktopSlowFadeCleanupRef.current);
        desktopSlowFadeCleanupRef.current = null;
      }
      desktopScrollingOutRef.current = false;
      setIsDesktopSlowFadeActive(false);
      setIsDesktopScrollBlackFade(false);
      setIsDesktopPosterFadedForPreview(false);
      setShouldPlayVideo(false);
    }
  }, [isMobileScreen, isSearchSpotlight, saveActivePreviewProgress]);

  useEffect(() => {
    if (isMobileScreen || isSearchSpotlight) return;
    evaluateDesktopExposure();
    window.addEventListener('scroll', evaluateDesktopExposure, { passive: true });
    window.addEventListener('resize', evaluateDesktopExposure, { passive: true });
    return () => {
      window.removeEventListener('scroll', evaluateDesktopExposure);
      window.removeEventListener('resize', evaluateDesktopExposure);
    };
  }, [isMobileScreen, isSearchSpotlight, evaluateDesktopExposure]);

  // Mobile layout: PNG logo shrinks immediately and smoothly right when preview starts
  useEffect(() => {
    if (!isMobileScreen || !isVideoPlaying) {
      setIsMobileLogoShrunk(false);
      return;
    }
    setIsMobileLogoShrunk(true);
  }, [isMobileScreen, isVideoPlaying, currentIndex]);

  // Pause all preview videos immediately when isPaused is true, another card is hovered, or another auto-preview row is topmost
  useEffect(() => {
    const isHardInterrupt = isPaused || isAnyOtherCardHovered || isSearchSpotlight;
    if (isHardInterrupt || !isTopmostAutoPreview) {
      const activeShowId = feedShowsRef.current[currentIndexRef.current]?.id;
      const activeVid = isMobileScreen
        ? mobileVideoRefs.current[currentIndexRef.current]
        : videoRefs.current[currentIndexRef.current];
      saveActivePreviewProgress(activeVid, activeShowId);

      // Do NOT abort an active smooth scroll-edge fade back to image when !isTopmostAutoPreview triggers as the edge is crossed
      if (
        !isHardInterrupt &&
        ((!isMobileScreen && (desktopScrollingOutRef.current || desktopBlackFadeTimerRef.current !== null)) ||
          (isMobileScreen && (mobileScrollingOutRef.current || mobileFadeOutTimerRef.current !== null)))
      ) {
        return;
      }

      if (startPreviewTimerRef.current) {
        window.clearTimeout(startPreviewTimerRef.current);
        startPreviewTimerRef.current = null;
      }
      if (desktopPosterFadeTimerRef.current) {
        window.clearTimeout(desktopPosterFadeTimerRef.current);
        desktopPosterFadeTimerRef.current = null;
      }
      if (desktopBlackFadeTimerRef.current) {
        window.clearTimeout(desktopBlackFadeTimerRef.current);
        desktopBlackFadeTimerRef.current = null;
      }
      if (desktopSlowFadeCleanupRef.current) {
        window.clearTimeout(desktopSlowFadeCleanupRef.current);
        desktopSlowFadeCleanupRef.current = null;
      }
      if (mobileFadeOutTimerRef.current) {
        window.clearTimeout(mobileFadeOutTimerRef.current);
        mobileFadeOutTimerRef.current = null;
      }
      desktopScrollingOutRef.current = false;
      mobileScrollingOutRef.current = false;
      desktopPlayInitiatedRef.current = false;
      setShouldPlayVideo(false);
      setIsVideoPlaying(false);
      setIsVideoLoading(false);
      setIsDesktopPosterFadedForPreview(false);
      setIsDesktopScrollBlackFade(false);
      setIsDesktopSlowFadeActive(false);
      setIsMobileScrollFadingOut(false);
      videoRefs.current.forEach((v) => {
        if (v && !v.paused) v.pause();
      });
      mobileVideoRefs.current.forEach((v) => {
        if (v && !v.paused) v.pause();
      });
    }
  }, [isPaused, isAnyOtherCardHovered, isSearchSpotlight, isTopmostAutoPreview, isMobileScreen, saveActivePreviewProgress]);

  // Mark video as playing once frames start rolling
  const handleVideoPlaying = () => {
    const activeShowId = feedShows[currentIndex]?.id;
    if (activeShowId) {
      notifyPreviewStarted(getSpecialSingleFeedPreviewKey(activeShowId));
    }
    setIsVideoLoading(false);
    setIsVideoPlaying(true);
  };

  // Called on desktop <video onCanPlay>: only now that preview is buffered & ready do we fade poster out to black and start playback!
  const handleDesktopVideoReady = (vidEl: HTMLVideoElement, showId: string) => {
    setIsVideoLoading(false);
    const latest = readinessRef.current;
    if (
      desktopPlayInitiatedRef.current ||
      !isDesktop50VisibleRef.current ||
      latest.isPaused ||
      latest.isSearchSpotlight ||
      latest.isAnyOtherCardHovered ||
      !latest.isTopmostAutoPreview ||
      document.hidden
    ) {
      return;
    }
    if (vidEl.videoWidth > 0 && vidEl.videoHeight > 0) {
      desktopVideoAspectRef.current[showId] = vidEl.videoWidth / vidEl.videoHeight;
    }
    applySpecialResumeSeek(vidEl, showId, desktopResumeAppliedRef);
    desktopPlayInitiatedRef.current = true;
    setIsDesktopPosterFadedForPreview(true);

    if (desktopPosterFadeTimerRef.current) {
      window.clearTimeout(desktopPosterFadeTimerRef.current);
    }
    desktopPosterFadeTimerRef.current = window.setTimeout(() => {
      desktopPosterFadeTimerRef.current = null;
      const curReadiness = readinessRef.current;
      if (
        curReadiness.isPaused ||
        curReadiness.isSearchSpotlight ||
        !isDesktop50VisibleRef.current ||
        !curReadiness.isTopmostAutoPreview ||
        document.hidden
      ) {
        desktopPlayInitiatedRef.current = false;
        setShouldPlayVideo(false);
        setIsVideoPlaying(false);
        setIsDesktopPosterFadedForPreview(false);
        return;
      }
      const vidRatio = desktopVideoAspectRef.current[showId];
      if (vidRatio) {
        setDesktopVideoAspect(vidRatio);
      }
      applySpecialResumeSeek(vidEl, showId, desktopResumeAppliedRef);
      vidEl.muted = effectiveMuted;
      vidEl.play().catch(() => {
        vidEl.muted = true;
        vidEl.play().catch(() => {
          // Playback rejected; restore poster safely so screen never stays black
          desktopPlayInitiatedRef.current = false;
          setShouldPlayVideo(false);
          setIsVideoPlaying(false);
          setIsDesktopPosterFadedForPreview(false);
        });
      });
    }, 400);
  };

  // IntersectionObserver & scroll listeners for desktop visibility and strict full mobile card exposure
  useEffect(() => {
    if (isSearchSpotlight) return;
    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        const isVisible = Boolean(entry && entry.isIntersecting);
        setIsInViewport(isVisible);
        if (isMobileScreen) {
          evaluateMobileCardExposure();
        }
        if (!isVisible) {
          const activeShowId = feedShowsRef.current[currentIndexRef.current]?.id;
          const activeVid = isMobileScreen
            ? mobileVideoRefs.current[currentIndexRef.current]
            : videoRefs.current[currentIndexRef.current];
          saveActivePreviewProgress(activeVid, activeShowId);
          videoRefs.current.forEach((v) => {
            if (v && !v.paused) v.pause();
          });
          mobileVideoRefs.current.forEach((v) => {
            if (v && !v.paused) v.pause();
          });
        }
      },
      { threshold: [0, 0.2, 0.5, 0.85, 1] }
    );

    observer.observe(el);

    if (isMobileScreen) {
      evaluateMobileCardExposure();
      window.addEventListener('scroll', evaluateMobileCardExposure, { passive: true, capture: true });
      window.addEventListener('resize', evaluateMobileCardExposure, { passive: true });
    }

    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', evaluateMobileCardExposure, { capture: true } as EventListenerOptions);
      window.removeEventListener('resize', evaluateMobileCardExposure);
    };
  }, [isMobileScreen, isSearchSpotlight, evaluateMobileCardExposure, saveActivePreviewProgress]);

  // Pause preview when user leaves page / switches tab
  useEffect(() => {
    if (isSearchSpotlight) return;
    const handleVisibilityChange = () => {
      if (document.hidden) {
        const activeShowId = feedShowsRef.current[currentIndexRef.current]?.id;
        const activeVid = isMobileScreen
          ? mobileVideoRefs.current[currentIndexRef.current]
          : videoRefs.current[currentIndexRef.current];
        saveActivePreviewProgress(activeVid, activeShowId);
        videoRefs.current.forEach((v) => {
          if (v && !v.paused) v.pause();
        });
        mobileVideoRefs.current.forEach((v) => {
          if (v && !v.paused) v.pause();
        });
      } else if (
        isInViewport &&
        (!isMobileScreen || isMobileCardFullyExposed) &&
        shouldPlayVideo &&
        !isPaused
      ) {
        if (!isMobileScreen && desktopPlayInitiatedRef.current) {
          const activeDesktopVideo = videoRefs.current[currentIndex];
          if (activeDesktopVideo) activeDesktopVideo.play().catch(() => {});
        } else if (isMobileScreen) {
          const activeMobileVideo = mobileVideoRefs.current[currentIndex];
          if (activeMobileVideo) activeMobileVideo.play().catch(() => {});
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [isInViewport, isMobileCardFullyExposed, shouldPlayVideo, currentIndex, isMobileScreen, isPaused, isSearchSpotlight, saveActivePreviewProgress]);

  // Helper to convert any hex color to atmospheric rgba for deep background glow
  const getAtmosphericBg = (hex: string, alpha = 0.22) => {
    let cleanHex = (hex || '#0d9488').replace('#', '');
    if (cleanHex.length === 3) {
      cleanHex = cleanHex.split('').map((c) => c + c).join('');
    }
    const num = parseInt(cleanHex, 16);
    if (isNaN(num)) return `rgba(13, 20, 24, ${alpha})`;
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  // When preview video finishes playing:
  // Desktop: fade video out completely to pure black (#000000) first, restore original poster size while black, then fade poster back in for 2s before advancing.
  const handleVideoEnded = () => {
    clearPreviewEndTimers();
    clearSpecialFeedPreviewTime(feedShows[currentIndex]?.id);
    desktopPlayInitiatedRef.current = false;
    desktopResumeAppliedRef.current = false;
    mobileResumeAppliedRef.current = false;
    setIsVideoPlaying(false);
    setIsVideoLoading(false);

    if (!isMobileScreen) {
      setIsDesktopPosterFadedForPreview(true);
      previewFadeCleanupTimerRef.current = window.setTimeout(() => {
        setShouldPlayVideo(false);
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            setIsDesktopPosterFadedForPreview(false);
          });
        });
        previewFadeCleanupTimerRef.current = null;

        if (currentIndex < feedShows.length - 1 || isDesktopCyclic) {
          previewEndedHoldTimerRef.current = window.setTimeout(() => {
            previewEndedHoldTimerRef.current = null;
            handleNext();
          }, 2000);
        }
      }, 540);
      return;
    }

    setIsDesktopPosterFadedForPreview(false);
    previewFadeCleanupTimerRef.current = window.setTimeout(() => {
      setShouldPlayVideo(false);
      previewFadeCleanupTimerRef.current = null;
    }, 450);

    if (currentIndex < feedShows.length - 1) {
      previewEndedHoldTimerRef.current = window.setTimeout(() => {
        previewEndedHoldTimerRef.current = null;
        handleNext();
      }, 2000);
    }
  };

  // Mobile strict 1-card gentle trigger swipe (velocity-independent: soft/hard, fast/slow always advances 1 card gently)
  const touchSwipeRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    axis: 'x' | 'y' | null;
    triggered: boolean;
  } | null>(null);
  const mobileWheelAccumRef = useRef<number>(0);
  const mobileWheelLastTimeRef = useRef<number>(0);
  const mobileLastStepTimeRef = useRef<number>(0);
  const suppressMobileClickUntilRef = useRef<number>(0);
  const mobileExposureAfterSlideTimerRef = useRef<number | null>(null);

  // Measure exact mobile card width & viewport width so the last card aligns flush with right margin (zero trailing space)
  useEffect(() => {
    if (!isMobileScreen) return;
    const measureStep = () => {
      const containerEl = mobileScrollRef.current;
      const firstCard = mobileCardRefs.current[0];
      const vw =
        (containerEl && containerEl.clientWidth > 0 ? containerEl.clientWidth : 0) ||
        (typeof window !== 'undefined' ? window.innerWidth : 390);
      const cw =
        firstCard && firstCard.offsetWidth > 0
          ? firstCard.offsetWidth
          : Math.min(vw - 54, 385);
      setMobileMetrics((prev) =>
        prev.cardWidth === cw && prev.viewportWidth === vw
          ? prev
          : { cardWidth: cw, viewportWidth: vw }
      );
    };
    measureStep();
    const firstCard = mobileCardRefs.current[0];
    const containerEl = mobileScrollRef.current;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureStep) : null;
    if (firstCard && ro) ro.observe(firstCard);
    if (containerEl && ro) ro.observe(containerEl);
    window.addEventListener('resize', measureStep, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measureStep);
    };
  }, [isMobileScreen, mobileFeedShows.length, Boolean(currentShow)]);

  // Re-check mobile card exposure cleanly after each gentle 1-card transition finishes
  useEffect(() => {
    if (!isMobileScreen) return;
    if (mobileExposureAfterSlideTimerRef.current) {
      window.clearTimeout(mobileExposureAfterSlideTimerRef.current);
    }
    mobileExposureAfterSlideTimerRef.current = window.setTimeout(() => {
      evaluateMobileCardExposure();
      mobileExposureAfterSlideTimerRef.current = null;
    }, 580);
    return () => {
      if (mobileExposureAfterSlideTimerRef.current) {
        window.clearTimeout(mobileExposureAfterSlideTimerRef.current);
      }
    };
  }, [currentIndex, isMobileScreen, evaluateMobileCardExposure]);

  // Non-passive mobile swipe listeners (touch, mouse pointer drag, and horizontal trackpad wheel):
  // strictly 1-card gentle trigger swipe + prevents browser edge back gesture on right-swipe
  useEffect(() => {
    if (!isMobileScreen) return;
    const el = mobileScrollRef.current;
    if (!el) return;

    const triggerMobileStep = (direction: 'next' | 'prev') => {
      const targetIdx =
        direction === 'next'
          ? Math.min(mobileFeedShows.length - 1, currentIndexRef.current + 1)
          : Math.max(0, currentIndexRef.current - 1);
      if (targetIdx === currentIndexRef.current) return;
      mobileLastStepTimeRef.current = Date.now();
      suppressMobileClickUntilRef.current = Date.now() + 340;
      const curShowId = feedShowsRef.current[currentIndexRef.current]?.id;
      saveActivePreviewProgress(mobileVideoRefs.current[currentIndexRef.current], curShowId);
      clearPreviewEndTimers();
      if (startPreviewTimerRef.current) {
        window.clearTimeout(startPreviewTimerRef.current);
        startPreviewTimerRef.current = null;
      }
      mobileResumeAppliedRef.current = false;
      setIsMobileScrollFadingOut(false);
      setIsVideoPlaying(false);
      setShouldPlayVideo(false);
      setIsVideoLoading(false);
      setSlideDirection(direction);
      setCurrentIndex(targetIdx);
    };

    const onTouchStartNative = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      touchSwipeRef.current = {
        startX: t.clientX,
        startY: t.clientY,
        lastX: t.clientX,
        lastY: t.clientY,
        axis: null,
        triggered: false
      };
    };

    const onTouchMoveNative = (e: TouchEvent) => {
      const state = touchSwipeRef.current;
      if (!state || e.touches.length !== 1) return;
      const t = e.touches[0];
      state.lastX = t.clientX;
      state.lastY = t.clientY;
      const dx = t.clientX - state.startX;
      const dy = t.clientY - state.startY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      if (!state.axis && (absX > 5 || absY > 5)) {
        state.axis = absX >= absY * 0.85 ? 'x' : 'y';
      }
      if (state.axis !== 'x') return;

      // Prevent browser back/forward swipe navigation while swiping horizontally on Single Special Feed
      if (e.cancelable) {
        e.preventDefault();
      }

      if (!state.triggered && absX >= 18) {
        state.triggered = true;
        triggerMobileStep(dx < 0 ? 'next' : 'prev');
      }
    };

    const onTouchEndNative = () => {
      const state = touchSwipeRef.current;
      if (state && !state.triggered && state.axis === 'x') {
        const dx = state.lastX - state.startX;
        if (Math.abs(dx) >= 12) {
          triggerMobileStep(dx < 0 ? 'next' : 'prev');
        }
      }
      touchSwipeRef.current = null;
    };

    // Mouse drag support for mobile preview / desktop touch-emulation viewports
    let mouseDrag: {
      startX: number;
      startY: number;
      axis: 'x' | 'y' | null;
      triggered: boolean;
    } | null = null;

    const onPointerDownNative = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      mouseDrag = {
        startX: e.clientX,
        startY: e.clientY,
        axis: null,
        triggered: false
      };
    };

    const onPointerMoveNative = (e: PointerEvent) => {
      if (!mouseDrag || e.pointerType !== 'mouse') return;
      const dx = e.clientX - mouseDrag.startX;
      const dy = e.clientY - mouseDrag.startY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      if (!mouseDrag.axis && (absX > 5 || absY > 5)) {
        mouseDrag.axis = absX >= absY ? 'x' : 'y';
      }
      if (mouseDrag.axis !== 'x') return;
      if (!mouseDrag.triggered && absX >= 22) {
        mouseDrag.triggered = true;
        triggerMobileStep(dx < 0 ? 'next' : 'prev');
      }
    };

    const onPointerUpNative = () => {
      mouseDrag = null;
    };

    // Horizontal trackpad/wheel support in mobile layout (blocks browser Back swipe + strictly 1 card per swipe gesture)
    let wheelGestureLocked = false;
    let wheelLockedDir = 0;
    let wheelLastEventTs = 0;
    let wheelMinDecayAbs = Infinity;

    const onWheelNative = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      const now = Date.now();
      const absDelta = Math.abs(e.deltaX);
      const signDelta = Math.sign(e.deltaX);
      const gap = now - wheelLastEventTs;
      wheelLastEventTs = now;

      if (wheelGestureLocked) {
        // Stay locked for the entire OS momentum/inertia tail so a hard swipe NEVER chains multiple cards.
        // Only unlock after inertia pauses (>160ms gap), direction reverses, or a clear new physical swipe push occurs.
        const pausedEnough = gap > 160;
        const reversed = signDelta !== 0 && signDelta !== wheelLockedDir && absDelta >= 12;
        const freshPush =
          now - mobileLastStepTimeRef.current >= 420 &&
          absDelta >= Math.max(20, wheelMinDecayAbs * 2.5 + 10);

        if (pausedEnough || reversed || freshPush) {
          wheelGestureLocked = false;
          mobileWheelAccumRef.current = 0;
        } else {
          if (absDelta < wheelMinDecayAbs) {
            wheelMinDecayAbs = absDelta;
          }
          mobileWheelAccumRef.current = 0;
          return;
        }
      }

      if (
        now - mobileWheelLastTimeRef.current > 180 ||
        (mobileWheelAccumRef.current !== 0 &&
          Math.sign(mobileWheelAccumRef.current) !== signDelta)
      ) {
        mobileWheelAccumRef.current = 0;
      }
      mobileWheelLastTimeRef.current = now;
      mobileWheelAccumRef.current += e.deltaX;
      if (Math.abs(mobileWheelAccumRef.current) >= 34) {
        const dir = mobileWheelAccumRef.current > 0 ? 'next' : 'prev';
        wheelGestureLocked = true;
        wheelLockedDir = Math.sign(mobileWheelAccumRef.current);
        wheelMinDecayAbs = absDelta;
        mobileWheelAccumRef.current = 0;
        triggerMobileStep(dir);
      }
    };

    el.addEventListener('touchstart', onTouchStartNative, { passive: true });
    el.addEventListener('touchmove', onTouchMoveNative, { passive: false });
    el.addEventListener('touchend', onTouchEndNative, { passive: true });
    el.addEventListener('touchcancel', onTouchEndNative, { passive: true });
    el.addEventListener('pointerdown', onPointerDownNative, { passive: true });
    window.addEventListener('pointermove', onPointerMoveNative, { passive: true });
    window.addEventListener('pointerup', onPointerUpNative, { passive: true });
    window.addEventListener('pointercancel', onPointerUpNative, { passive: true });
    el.addEventListener('wheel', onWheelNative, { passive: false });
    return () => {
      el.removeEventListener('touchstart', onTouchStartNative);
      el.removeEventListener('touchmove', onTouchMoveNative);
      el.removeEventListener('touchend', onTouchEndNative);
      el.removeEventListener('touchcancel', onTouchEndNative);
      el.removeEventListener('pointerdown', onPointerDownNative);
      window.removeEventListener('pointermove', onPointerMoveNative);
      window.removeEventListener('pointerup', onPointerUpNative);
      window.removeEventListener('pointercancel', onPointerUpNative);
      el.removeEventListener('wheel', onWheelNative);
    };
  }, [isMobileScreen, mobileFeedShows.length, Boolean(currentShow), clearPreviewEndTimers]);

  if (!feedShows || feedShows.length === 0 || !currentShow) return null;

  // Use feedShows list for single-show carousel on desktop
  const desktopShow = feedShows[currentIndex] || feedShows[0];
  const desktopBackdrop =
    desktopShow.desktopSpecialSingleFeedUrl ||
    desktopShow.backdropUrl2 ||
    desktopShow.backdropUrl ||
    desktopShow.posterLandscapeUrl;
  const desktopAmbient =
    desktopShow.desktopSpecialSingleFeedAmbiance ||
    desktopShow.ambientColor ||
    '#0d9488';
  const desktopAnnouncement =
    desktopShow.announcementPill ||
    desktopShow.shortDescription ||
    desktopShow.synopsis;
  const desktopIsInWatchlist = watchlist.includes(desktopShow.id);
  const desktopTrailer = desktopShow.trailerUrl || (desktopShow as any).streamUrl;

  const runtimeLabel =
    desktopShow.type === 'series'
      ? `${desktopShow.seasons?.length || 1} ${(desktopShow.seasons?.length || 1) === 1 ? 'Season' : 'Seasons'}`
      : desktopShow.durationOrSeasons || 'Movie';

  const watchLabel =
    desktopShow.isAvailable === false
      ? 'Trailer'
      : desktopShow.type === 'series'
      ? `Watch ${formatButtonEpisodeLabel(desktopShow, 1, 1)}`
      : 'Watch Now';

  const isMobileLandscapeMode = Boolean(isMobileScreen && isLandscape);

  // Mobile track translate offset: cards 0..last-1 align to left padding, while last card aligns flush to right padding with previous card peeking on left
  const mobileEdgePad = mobileMetrics.viewportWidth >= 640 ? 16 : 14;
  const mobileCardGap = 10;
  const mobileStepPx = mobileMetrics.cardWidth + mobileCardGap;
  const mobileTotalTrackWidth =
    mobileEdgePad * 2 +
    mobileFeedShows.length * mobileMetrics.cardWidth +
    Math.max(0, mobileFeedShows.length - 1) * mobileCardGap;
  const mobileMaxTranslateX = Math.max(0, mobileTotalTrackWidth - mobileMetrics.viewportWidth);
  const mobileTranslateX = Math.min(currentIndex * mobileStepPx, mobileMaxTranslateX);

  return (
    <section
      ref={containerRef}
      style={{ overscrollBehaviorX: 'contain' }}
      className={`relative w-full ${isMobileLandscapeMode ? 'my-1' : 'my-2 sm:my-3'} select-none overflow-visible overscroll-x-contain ${className}`}
    >
      {/* Mobile Ambient Glare */}
      {isMobileScreen && (
        <div
          className="absolute inset-x-0 -top-6 -bottom-6 pointer-events-none z-0 opacity-30 transition-colors duration-700"
          style={{
            background: `radial-gradient(ellipse 95% 75% at 50% 50%, ${getAtmosphericBg(currentShow.ambientColor || '#0d9488', 0.45)} 0%, transparent 75%)`
          }}
        />
      )}

      {/* Feed Section Title - omitted in Search Spotlight mode */}
      {!isSearchSpotlight && (
        <div className="px-3.5 sm:px-4 md:px-8 xl:px-12 mb-1 sm:mb-1.5 relative z-10">
          <h2
            className={`text-white/95 tracking-tight ${
              isMobileLandscapeMode
                ? 'font-normal text-[13.5px]'
                : 'font-semibold text-[15px] sm:text-base md:text-[17px]'
            }`}
          >
            Previews for you
          </h2>
        </div>
      )}

      {/* ========================================================================= */}
      {/* DESKTOP LAYOUT: Original Prime Video Single-Show Horizontal Showcase       */}
      {/* ========================================================================= */}
      {!isMobileScreen && (() => {
        const activeDisplayAspect =
          isVideoPlaying && !isDesktopScrollBlackFade ? desktopVideoAspect : desktopPosterAspect;
        const estimatedMediaW = Math.min(desktopShowcaseSize.w * 0.8, desktopShowcaseSize.h * activeDisplayAspect);
        const leftBlackPx = Math.max(0, desktopShowcaseSize.w - estimatedMediaW);
        const leftBlackRatio = leftBlackPx / Math.max(1, desktopShowcaseSize.w);
        const ambientWidthPx = Math.max(115, Math.round(leftBlackPx * 0.84));
        const ambientOpacity = Math.min(0.22, Math.max(0.08, leftBlackRatio * 0.42));

        const stageTransformStyle: React.CSSProperties = {
          opacity:
            desktopNavPhase === 'exiting' || desktopNavPhase === 'entering-prepare' ? 0 : 1,
          transform:
            desktopNavPhase === 'exiting'
              ? slideDirection === 'next'
                ? 'translate3d(-32px, 0, 0)'
                : 'translate3d(32px, 0, 0)'
              : desktopNavPhase === 'entering-prepare'
              ? slideDirection === 'next'
                ? 'translate3d(42px, 0, 0)'
                : 'translate3d(-42px, 0, 0)'
              : 'translate3d(0, 0, 0)',
          transition:
            desktopNavPhase === 'entering-prepare'
              ? 'none'
              : desktopNavPhase === 'exiting'
              ? 'opacity 230ms ease-out, transform 230ms cubic-bezier(0.22, 1, 0.36, 1)'
              : 'opacity 360ms ease-out, transform 360ms cubic-bezier(0.22, 1, 0.36, 1)'
        };

        return (
          <div className={`relative w-full group/specialsingle ${isSearchSpotlight ? 'px-4 md:px-8 xl:px-12' : 'max-w-[1850px] mx-auto px-8 md:px-12 xl:px-16'}`}>
            <div
              ref={desktopShowcaseRef}
              style={{ touchAction: 'pan-y' }}
              onTouchStart={(e) => {
                if (feedShows.length <= 1 || e.touches.length !== 1) return;
                const target = e.target as HTMLElement | null;
                if (target?.closest('button, a, input, select, textarea')) return;
                const touch = e.touches[0];
                desktopSwipeRef.current = {
                  startX: touch.clientX,
                  startY: touch.clientY,
                  lastX: touch.clientX,
                  locked: null,
                  active: true
                };
              }}
              onTouchMove={(e) => {
                const st = desktopSwipeRef.current;
                if (!st.active || e.touches.length !== 1) return;
                const touch = e.touches[0];
                const dx = touch.clientX - st.startX;
                const dy = touch.clientY - st.startY;
                if (st.locked === null) {
                  if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                    st.locked = 'h';
                  } else if (Math.abs(dy) > 12) {
                    st.locked = 'v';
                    st.active = false;
                    return;
                  }
                }
                if (st.locked === 'h') {
                  st.lastX = touch.clientX;
                }
              }}
              onTouchEnd={() => {
                const st = desktopSwipeRef.current;
                if (!st.active) return;
                const dx = st.lastX - st.startX;
                const locked = st.locked;
                st.active = false;
                st.locked = null;
                if (locked === 'h' && Math.abs(dx) >= 42) {
                  if (dx < 0) {
                    handleNext();
                  } else {
                    handlePrev();
                  }
                }
              }}
              onTouchCancel={() => {
                desktopSwipeRef.current.active = false;
                desktopSwipeRef.current.locked = null;
              }}
              className="relative w-full rounded-2xl overflow-hidden bg-black shadow-2xl h-[340px] lg:h-[395px] xl:h-[430px] flex items-center"
            >
              {/* Far-Left Atmospheric Glow */}
              <div
                className="absolute inset-y-0 left-0 pointer-events-none z-10 transition-all duration-700"
                style={{
                  width: `${ambientWidthPx}px`,
                  opacity: ambientOpacity,
                  background: `radial-gradient(ellipse 68% 78% at 0% 50%, ${desktopAmbient} 0%, transparent 74%)`
                }}
              />

              {/* Layer A: Independent Poster Container — ALWAYS locked to original poster position & natural poster aspect width (NEVER expands to video max width) */}
              <div
                className="absolute top-0 bottom-0 right-0 h-full max-w-[80%] overflow-hidden bg-black pointer-events-none rounded-r-2xl z-[2]"
                style={{
                  aspectRatio: String(desktopPosterAspect),
                  width: 'auto'
                }}
              >
                <div
                  key={`desktop-poster-stage-${desktopShow.id}`}
                  style={stageTransformStyle}
                  className="absolute inset-0 w-full h-full bg-black will-change-transform"
                >
                  <div
                    className={`absolute inset-0 w-full h-full bg-black transition-opacity ${
                      isDesktopSlowFadeActive || isDesktopScrollBlackFade
                        ? 'duration-[900ms] ease-in-out'
                        : 'duration-[540ms] ease-out'
                    } ${
                      isVideoPlaying || isDesktopPosterFadedForPreview || isDesktopScrollBlackFade
                        ? 'opacity-0'
                        : 'opacity-100'
                    }`}
                  >
                    <MediaImage
                      key={`desktop-backdrop-${desktopShow.id}`}
                      src={desktopBackdrop}
                      fallbackTitle={desktopShow.title}
                      hideFallback={true}
                      onLoad={(e) => {
                        const img = e.currentTarget;
                        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                          const ratio = img.naturalWidth / img.naturalHeight;
                          desktopPosterAspectRef.current[desktopShow.id] = ratio;
                          setDesktopPosterAspect(ratio);
                        }
                      }}
                      className="w-full h-full object-cover object-center"
                    />
                  </div>
                </div>

                {/* Smooth Left-to-Right Seamless Dissolve over Poster */}
                <div
                  className="absolute inset-y-0 left-0 w-36 lg:w-44 pointer-events-none z-10"
                  style={{
                    background:
                      'linear-gradient(to right, #000000 0%, rgba(0,0,0,0.92) 24%, rgba(0,0,0,0.54) 54%, rgba(0,0,0,0.16) 80%, transparent 100%)'
                  }}
                />
              </div>

              {/* Layer B: Independent Video Preview Container — uses its own video aspect width without ever widening the poster layer */}
              {!isSearchSpotlight && desktopTrailer && shouldPlayVideo && isInViewport && !isPaused && (
                <div
                  className="absolute top-0 bottom-0 right-0 h-full max-w-[80%] overflow-hidden bg-black pointer-events-none rounded-r-2xl z-[3]"
                  style={{
                    aspectRatio: String(desktopVideoAspect),
                    width: 'auto'
                  }}
                >
                  <div
                    key={`desktop-video-stage-${desktopShow.id}`}
                    style={stageTransformStyle}
                    className="absolute inset-0 w-full h-full bg-black will-change-transform"
                  >
                    <video
                      ref={(el) => {
                        videoRefs.current[currentIndex] = el;
                      }}
                      key={`desktop-video-${desktopShow.id}-${desktopTrailer}`}
                      src={desktopTrailer}
                      preload="auto"
                      muted={effectiveMuted}
                      playsInline
                      onLoadedMetadata={(e) => {
                        const vid = e.currentTarget;
                        if (vid.videoWidth > 0 && vid.videoHeight > 0) {
                          const ratio = vid.videoWidth / vid.videoHeight;
                          desktopVideoAspectRef.current[desktopShow.id] = ratio;
                          setDesktopVideoAspect(ratio);
                        }
                        applySpecialResumeSeek(vid, desktopShow.id, desktopResumeAppliedRef);
                      }}
                      onLoadedData={(e) => {
                        applySpecialResumeSeek(e.currentTarget, desktopShow.id, desktopResumeAppliedRef);
                      }}
                      onWaiting={() => setIsVideoLoading(true)}
                      onPlaying={handleVideoPlaying}
                      onCanPlay={(e) => {
                        handleDesktopVideoReady(e.currentTarget, desktopShow.id);
                      }}
                      onCanPlayThrough={(e) => {
                        handleDesktopVideoReady(e.currentTarget, desktopShow.id);
                      }}
                      onTimeUpdate={(e) => {
                        const vid = e.currentTarget;
                        if (!vid.paused && desktopResumeAppliedRef.current && vid.currentTime > 0.25) {
                          recordSpecialFeedPreviewTime(desktopShow.id, vid.currentTime);
                        }
                      }}
                      onError={() => {
                        desktopPlayInitiatedRef.current = false;
                        setIsVideoLoading(false);
                        setIsVideoPlaying(false);
                        setShouldPlayVideo(false);
                        setIsDesktopPosterFadedForPreview(false);
                      }}
                      onEnded={handleVideoEnded}
                      className={`absolute inset-0 w-full h-full object-cover z-[3] transition-opacity ${
                        isDesktopSlowFadeActive || isDesktopScrollBlackFade
                          ? 'duration-[850ms] ease-in-out'
                          : 'duration-[540ms] ease-out'
                      } ${
                        isVideoPlaying && !isDesktopScrollBlackFade ? 'opacity-100' : 'opacity-0'
                      }`}
                    />
                  </div>

                  {/* Full Black Fade Layer when container crosses 20% navbar/bottom edge */}
                  <div
                    className={`absolute inset-0 bg-black pointer-events-none z-[4] transition-opacity duration-[850ms] ease-in-out ${
                      isDesktopScrollBlackFade ? 'opacity-100' : 'opacity-0'
                    }`}
                  />

                  {/* Smooth Left-to-Right Seamless Dissolve over Video */}
                  <div
                    className="absolute inset-y-0 left-0 w-36 lg:w-44 pointer-events-none z-10"
                    style={{
                      background:
                        'linear-gradient(to right, #000000 0%, rgba(0,0,0,0.92) 24%, rgba(0,0,0,0.54) 54%, rgba(0,0,0,0.16) 80%, transparent 100%)'
                    }}
                  />
                </div>
              )}

              {/* Left Column Content without zoom animation */}
              <div
                key={`desktop-info-${desktopShow.id}`}
                style={{
                  opacity: desktopNavPhase === 'exiting' || desktopNavPhase === 'entering-prepare' ? 0 : 1,
                  transition: 'opacity 220ms ease-out'
                }}
                className="relative z-20 w-[44%] lg:w-[42%] p-8 lg:p-12 flex flex-col items-start gap-3"
              >
                <div className="relative origin-left w-[225px] lg:w-[270px] max-w-full aspect-[2.5/1] overflow-hidden shrink-0 flex items-end">
                  <ShowTitleLogo show={desktopShow} fillContainer={true} align="left" noShadow={true} fallbackSize="md" />
                </div>

                <div className="flex items-center gap-2 text-xs lg:text-sm text-zinc-300 font-semibold flex-wrap">
                  {desktopShow.maturityRating && (
                    <span className="px-1.5 py-0.5 rounded bg-white/10 text-white font-bold text-[11px]">
                      {desktopShow.maturityRating}
                    </span>
                  )}
                  <span>{runtimeLabel}</span>
                  {desktopShow.genres && desktopShow.genres.length > 0 && (
                    <>
                      <span>•</span>
                      <span className="text-zinc-300">{desktopShow.genres.slice(0, 2).join(', ')}</span>
                    </>
                  )}
                </div>

                {desktopAnnouncement && (
                  <p className="text-xs lg:text-sm text-zinc-200 line-clamp-2 max-w-[380px] leading-relaxed font-medium">
                    {desktopAnnouncement}
                  </p>
                )}

                <div className="mt-1 flex items-center gap-2.5">
                  <button
                    onClick={() => onPlay(desktopShow)}
                    className="px-5 py-2 rounded-full bg-white hover:bg-white/90 text-black font-bold text-xs lg:text-sm flex items-center gap-0.5 shadow-lg cursor-pointer transition-transform active:scale-95"
                  >
                    <svg className="w-4 h-4 fill-current shrink-0" viewBox="0 0 24 24">
                      <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
                    </svg>
                    <span>{watchLabel}</span>
                  </button>

                  {onToggleWatchlist && (
                    <button
                      onClick={() => onToggleWatchlist(desktopShow.id)}
                      className="w-9 h-9 lg:w-10 lg:h-10 rounded-full bg-zinc-800/35 hover:bg-zinc-700/50 text-white border border-white/15 flex items-center justify-center cursor-pointer transition-colors"
                      aria-label={desktopIsInWatchlist ? 'Remove from Watchlist' : 'Add to Watchlist'}
                      title={desktopIsInWatchlist ? 'In My List' : 'Add to My List'}
                    >
                      {desktopIsInWatchlist ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                    </button>
                  )}

                  <button
                    onClick={(e) => onOpenDetails(desktopShow, { element: e.currentTarget, sourceFeedType: 'other', posterUrl: desktopBackdrop })}
                    className="w-9 h-9 lg:w-10 lg:h-10 rounded-full bg-zinc-800/35 hover:bg-zinc-700/50 text-white border border-white/15 flex items-center justify-center cursor-pointer transition-colors"
                    aria-label="More Info"
                    title="More Info"
                  >
                    <Info className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Mute / Loading Indicator ONLY once actually ready/playing, NEVER in Search Spotlight */}
              {!isSearchSpotlight && shouldPlayVideo && isVideoPlaying && desktopTrailer && (
                <div
                  className="absolute top-4 right-4 z-30"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                >
                  <button
                    onClick={handleToggleMute}
                    onPointerDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                    className="relative before:content-[''] before:absolute before:-inset-3 w-8 h-8 rounded-full bg-black/25 hover:bg-black/40 text-white border-0 flex items-center justify-center cursor-pointer transition-colors shadow-md"
                    aria-label={effectiveMuted ? 'Unmute preview' : 'Mute preview'}
                  >
                    {effectiveMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                </div>
              )}
            </div>

            {(currentIndex > 0 || (isDesktopCyclic && hasDesktopNavigatedOnce)) && (
              <button
                onClick={handlePrev}
                aria-label="Previous show"
                className="group/nav absolute left-0.5 md:left-2 xl:left-3 top-1/2 -translate-y-1/2 z-30 w-10 h-16 bg-transparent border-0 text-white/75 hover:text-white flex items-center justify-center cursor-pointer opacity-0 group-hover/specialsingle:opacity-100 focus-visible:opacity-100 transition-opacity duration-200 select-none"
              >
                <ChevronLeft className="w-8 h-8 md:w-9 md:h-9 stroke-[2.2] drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)] group-active/nav:scale-75 transition-transform duration-100" />
              </button>
            )}

            {(currentIndex < feedShows.length - 1 || isDesktopCyclic) && (
              <button
                onClick={handleNext}
                aria-label="Next show"
                className="group/nav absolute right-0.5 md:right-2 xl:right-3 top-1/2 -translate-y-1/2 z-30 w-10 h-16 bg-transparent border-0 text-white/75 hover:text-white flex items-center justify-center cursor-pointer opacity-0 group-hover/specialsingle:opacity-100 focus-visible:opacity-100 transition-opacity duration-200 select-none"
              >
                <ChevronRight className="w-8 h-8 md:w-9 md:h-9 stroke-[2.2] drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)] group-active/nav:scale-75 transition-transform duration-100" />
              </button>
            )}
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* MOBILE LAYOUT (Portrait & Landscape Mobile)                               */}
      {/* ========================================================================= */}
      {isMobileScreen && (
      <div
        ref={mobileScrollRef}
        onDragStart={(e) => e.preventDefault()}
        style={{ touchAction: 'pan-y', overscrollBehaviorX: 'contain' }}
        className="relative w-full overflow-hidden overscroll-x-contain z-10 select-none"
      >
        <div
          style={{
            transform: `translate3d(-${mobileTranslateX}px, 0, 0)`,
            transition: 'transform 560ms cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: 'transform'
          }}
          className="flex items-center pl-3.5 sm:pl-4 pr-3.5 sm:pr-4 py-1.5 select-none relative z-10 w-max"
        >
          {mobileFeedShows.map((showItem, idx) => {
            const isActive = idx === currentIndex;
            const isLastMobileCard = idx === mobileFeedShows.length - 1;
            const itemBackdrop = showItem.mobileSpecialSingleFeedUrl || showItem.backdropUrl2 || showItem.backdropUrl || showItem.posterLandscapeUrl;
            const itemTrailer = showItem.trailerUrl || (showItem as any).streamUrl;

            return (
              <div
                key={showItem.id}
                data-show-id={showItem.id}
                ref={(el) => {
                  mobileCardRefs.current[idx] = el;
                }}
                data-special-card="true"
                className={`relative shrink-0 ${isLastMobileCard ? '' : 'mr-2.5'} w-[calc(100vw-54px)] sm:w-[calc(100vw-3rem)] max-w-[385px]`}
              >
                {/* The Card: Pure black base, zero bottom background seam beneath preview */}
                <div
                  data-special-card-inner="true"
                  onClick={(e) => {
                    if (Date.now() < suppressMobileClickUntilRef.current) return;
                    onOpenDetails(showItem, { element: e.currentTarget, sourceFeedType: 'other', posterUrl: itemBackdrop });
                  }}
                  className="relative aspect-video w-full rounded-2xl overflow-hidden bg-black shadow-xl cursor-pointer"
                >
                  {/* Base Backdrop Artwork (fades out once video frames roll) */}
                  <MediaImage
                    src={itemBackdrop}
                    fallbackTitle={showItem.title}
                    hideFallback={true}
                    className={`absolute inset-0 w-full h-full object-cover scale-[1.01] transition-opacity duration-[850ms] ease-in-out ${
                      isActive && isVideoPlaying ? 'opacity-0' : 'opacity-100'
                    }`}
                  />

                  {/* Video Preview: Rendered ONLY when NOT Search Spotlight */}
                  {!isSearchSpotlight && isMobileScreen && isActive && itemTrailer && shouldPlayVideo && isInViewport && (isMobileCardFullyExposed || isMobileScrollFadingOut) && !isPaused && (
                    <video
                      ref={(el) => {
                        mobileVideoRefs.current[idx] = el;
                      }}
                      key={`mobile-${showItem.id}-${itemTrailer}`}
                      src={itemTrailer}
                      poster={itemBackdrop}
                      autoPlay
                      muted={effectiveMuted}
                      playsInline
                      onLoadedMetadata={(e) => {
                        applySpecialResumeSeek(e.currentTarget, showItem.id, mobileResumeAppliedRef);
                      }}
                      onLoadedData={(e) => {
                        applySpecialResumeSeek(e.currentTarget, showItem.id, mobileResumeAppliedRef);
                      }}
                      onCanPlay={(e) => {
                        applySpecialResumeSeek(e.currentTarget, showItem.id, mobileResumeAppliedRef);
                      }}
                      onWaiting={() => setIsVideoLoading(true)}
                      onPlaying={(e) => {
                        applySpecialResumeSeek(e.currentTarget, showItem.id, mobileResumeAppliedRef);
                        handleVideoPlaying();
                      }}
                      onTimeUpdate={(e) => {
                        const vid = e.currentTarget;
                        if (!vid.paused && mobileResumeAppliedRef.current && vid.currentTime > 0.25) {
                          recordSpecialFeedPreviewTime(showItem.id, vid.currentTime);
                        }
                      }}
                      onError={() => {
                        setIsVideoLoading(false);
                        setIsVideoPlaying(false);
                        setShouldPlayVideo(false);
                      }}
                      onEnded={handleVideoEnded}
                      className={`absolute inset-0 w-full h-full object-cover scale-[1.02] transition-opacity duration-[850ms] ease-in-out ${
                        isVideoPlaying ? 'opacity-100' : 'opacity-0'
                      }`}
                    />
                  )}

                  {/* Top-Right Loading Spinner -> Mute button: stops ALL touch/click propagation & expands hit area */}
                  {!isSearchSpotlight && isActive && shouldPlayVideo && itemTrailer && (
                    <div
                      className="absolute top-3 right-3 z-30 pointer-events-auto"
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                    >
                      {isVideoLoading || !isVideoPlaying ? (
                        <div className="w-8 h-8 rounded-full bg-black/20 text-white flex items-center justify-center border border-white/10">
                          <Loader2 className="w-4 h-4 animate-spin text-white" />
                        </div>
                      ) : (
                        <button
                          onClick={handleToggleMute}
                          onPointerDown={(e) => e.stopPropagation()}
                          onTouchStart={(e) => e.stopPropagation()}
                          className="relative before:content-[''] before:absolute before:-inset-3 w-8 h-8 rounded-full bg-black/20 hover:bg-black/40 text-white flex items-center justify-center cursor-pointer active:scale-90 transition-all border border-white/10"
                          aria-label={effectiveMuted ? 'Unmute' : 'Mute'}
                        >
                          {effectiveMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Split-popout style bottom-left glare behind logo (no logo drop-shadow) */}
                  <div
                    className="absolute inset-0 pointer-events-none z-10"
                    style={{
                      background:
                        'radial-gradient(ellipse 65% 55% at 0% 100%, rgba(0,0,0,0.5) 0%, rgba(0,0,0,0.18) 35%, rgba(0,0,0,0.02) 65%, transparent 80%)'
                    }}
                  />

                  {/* PNG Logo Inside Card (reduced equal left and bottom inset matching Mobile 16:9 wide hero, tiered right-side empty-space shrink) */}
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 z-20 flex items-end justify-between gap-2.5 pointer-events-none">
                    <div
                      ref={(el) => {
                        mobileLogoFrameRefs.current[idx] = el;
                      }}
                      className="relative origin-bottom-left w-[68%] max-w-[calc(100%-52px)] h-[82px] sm:h-[92px] overflow-hidden shrink-0 flex items-end"
                      style={{
                        transform:
                          isActive && isMobileLogoShrunk
                            ? `scale(${mobileLogoShrunkScaleMap[showItem.id] ?? 0.68})`
                            : 'scale(1)',
                        transition: 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
                        willChange: 'transform'
                      }}
                    >
                      <ShowTitleLogo
                        show={showItem}
                        fillContainer={true}
                        align="left"
                        noShadow={true}
                        fallbackSize="sm"
                        onImageLoad={(e) => {
                          const img = e.currentTarget;
                          const frameEl = mobileLogoFrameRefs.current[idx];
                          if (frameEl && img.naturalWidth > 0 && img.naturalHeight > 0) {
                            const rect = frameEl.getBoundingClientRect();
                            if (rect.width > 0 && rect.height > 0) {
                              const targetScale = getLogoShrunkScale(
                                img.naturalWidth,
                                img.naturalHeight,
                                rect.width,
                                rect.height,
                                0.68
                              );
                              setMobileLogoShrunkScaleMap((prev) =>
                                prev[showItem.id] === targetScale
                                  ? prev
                                  : { ...prev, [showItem.id]: targetScale }
                              );
                            }
                          }
                        }}
                      />
                    </div>

                    {/* Play Action Button */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onPlay(showItem);
                      }}
                      className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center cursor-pointer shadow-lg active:scale-90 transition-transform pointer-events-auto shrink-0"
                      aria-label={`Play ${showItem.title}`}
                    >
                      <svg className="w-4 h-4 fill-current ml-0.5" viewBox="0 0 24 24">
                        <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      )}
    </section>
  );
};
