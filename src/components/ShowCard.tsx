import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Show, DetailsOriginMeta } from '../types';
import { Play, Plus, Check, ThumbsUp, ChevronDown, Volume2, VolumeX, Info, MoreVertical, MoreHorizontal, Star } from 'lucide-react';
import { ShowTitleLogo } from './ShowTitleLogo';
import { getActiveArtwork } from '../utils/artworkRotator';
import { attachHlsVideo, isHlsSource } from '../utils/hlsHelper';
import { WatchProgressItem, formatProgressTime } from '../utils/watchProgress';
import { MediaImage } from './MediaImage';
import { ModernRankNumber } from './ModernRankNumber';
import {
  recordCardPreviewTime,
  notifyPreviewStarted,
  clearCardPreviewTime,
  getResumableCardPreviewTime,
  recordMoreInfoPreviewTime,
  getMoreInfoPreviewKey
} from '../utils/previewResumeTracker';
import { useDeviceLayout } from '../utils/deviceLayout';
import { resolveShowPlaybackState } from '../utils/episodeLabel';

interface ShowCardProps {
  show: Show;
  rankNumber?: number;
  isInWatchlist: boolean;
  onToggleWatchlist: (showId: string) => void;
  onOpenDetails: (show: Show, originMeta?: DetailsOriginMeta) => void;
  onPlay: (show: Show) => void;
  onIncrementPoints: (showId: string) => void;
  isFirst?: boolean;
  isLast?: boolean;
  showTop10Badge?: boolean;
  isGlobalMuted?: boolean;
  onToggleGlobalMute?: (forcedValue?: boolean) => void;
  onHoverPreviewStart?: () => void;
  onHoverPreviewEnd?: () => void;
  onPopoutViewOpen?: () => void;
  onPopoutViewClose?: () => void;
  cardSize?: 'default' | 'small' | 'full' | 'special';
  aspectRatio?: '2:3' | '16:9' | '9:16';
  isContinueWatching?: boolean;
  isWatchlistLandscape?: boolean;
  watchProgress?: WatchProgressItem;
  disablePopout?: boolean;
  disableVideoPreview?: boolean;
  popoutStyle?: 'classic' | 'overlay_red' | 'immersive_fade';
  isStretchable?: boolean;
  onLongPress?: (show: Show) => void;
  biggerCards?: boolean;
  isLiked?: boolean;
  onToggleLike?: (showId: string) => void;
  deferImageLoad?: boolean;
  skeletonDelayMs?: number;
  customPosterUrl?: string;
  durationChip?: string;
  episodeTitle?: string;
  episodeSublabel?: string;
  showOverlayLogoOnCard?: boolean;
  directPlayOnClick?: boolean;
  customPopoutPreviewUrl?: string;
  onPrimaryImageLoad?: () => void;
  desktopTallCardShowLogo?: boolean;
  desktopTallCardLogoPosition?: 'top' | 'top_center' | 'center' | 'bottom_center' | 'bottom';
  mobileTallCardShowLogo?: boolean;
  mobileTallCardLogoPosition?: 'top' | 'top_center' | 'center' | 'bottom_center' | 'bottom';
}

// Track scrolling state so pointer changes to arrow cursor and cards don't pop out when scrolling
let isGlobalPageScrolling = false;
let globalScrollCooldownTimer: number | null = null;
const globalScrollSubscribers = new Set<(isScrolling: boolean) => void>();

// Global map of callbacks to collapse other stretched cards keyed by unique instance ID
const globalStretchCollapseMap = new Map<
  string,
  (immediate?: boolean, isSwitchingToAnother?: boolean, keepRightEdgeFixed?: boolean, deltaW?: number) => void
>();

// Global map of callbacks to cancel pending stretch hover timers keyed by unique instance ID
const globalCancelStretchHoverMap = new Map<string, () => void>();

// Track currently active stretched card instance ID, feed strip, and index in stretchable feed
let globalActiveStretchedCardId: string | null = null;
let globalActiveStretchedIndex: number | null = null;
let globalActiveStretchedFeedEl: Element | null = null;
let globalLastStretchedSide: 'left' | 'right' | null = null;

// Track previous hovered card index in stretchable feed to detect movement from left-side titles
let globalLastHoveredStretchIndex: number | null = null;
let globalLastHoveredStretchTime = 0;

let globalMouseX = -1000;
let globalMouseY = -1000;

export const getGlobalMousePos = () => ({ x: globalMouseX, y: globalMouseY });

// Global preview-block state (true when PIN lock, login, modals, or other foreground pages cover feed cards)
let isGlobalPreviewBlocked = false;
const globalPreviewBlockedSubscribers = new Set<(blocked: boolean) => void>();

export const setGlobalPreviewBlocked = (blocked: boolean) => {
  if (isGlobalPreviewBlocked === blocked) return;
  isGlobalPreviewBlocked = blocked;
  globalPreviewBlockedSubscribers.forEach((cb) => cb(blocked));
};

export const triggerGlobalScroll = () => {
  if (!isGlobalPageScrolling) {
    isGlobalPageScrolling = true;
    globalScrollSubscribers.forEach((cb) => cb(true));
  }
  if (globalScrollCooldownTimer) {
    window.clearTimeout(globalScrollCooldownTimer);
  }
  globalScrollCooldownTimer = window.setTimeout(() => {
    isGlobalPageScrolling = false;
    globalScrollSubscribers.forEach((cb) => cb(false));
  }, 220);
};

if (typeof window !== 'undefined') {
  window.addEventListener(
    'mousemove',
    (e) => {
      globalMouseX = e.clientX;
      globalMouseY = e.clientY;
    },
    { passive: true }
  );

  const handleAnyScroll = () => {
    triggerGlobalScroll();
  };

  // Capture all scroll events across window, document, and horizontal feed strip scroll containers
  window.addEventListener('scroll', handleAnyScroll, { passive: true, capture: true });

  // Trackpad / wheel horizontal and vertical gestures immediately switch cursor to default
  window.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaX) > 1 || Math.abs(e.deltaY) > 1) {
        triggerGlobalScroll();
      }
    },
    { passive: true, capture: true }
  );
}

// Exact solver for CSS cubic-bezier(0.25, 1, 0.5, 1):
// x(u) = 0.25*u^3 + 0.75*u, y(u) = 1 - (1 - u)^3
// Guarantees 1:1 timing & speed lockstep between scrollLeft animations and CSS width/margin transitions.
const cubicBezierStretch = (t: number): number => {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  let u = t;
  for (let i = 0; i < 6; i++) {
    const x = 0.25 * u * u * u + 0.75 * u;
    const dx = 0.75 * u * u + 0.75;
    u = Math.min(1, Math.max(0, u - (x - t) / dx));
  }
  return 1 - Math.pow(1 - u, 3);
};

const animateStretchScroll = (
  container: HTMLElement,
  targetScrollLeft: number,
  duration = 500,
  onComplete?: () => void
) => {
  const customContainer = container as any;

  if (customContainer.__stretchScrollAnimId) {
    cancelAnimationFrame(customContainer.__stretchScrollAnimId);
    customContainer.__stretchScrollAnimId = null;
  }

  const startScrollLeft = container.scrollLeft;
  const distance = targetScrollLeft - startScrollLeft;

  if (Math.abs(distance) < 1.5) {
    container.scrollLeft = targetScrollLeft;
    if (onComplete) onComplete();
    return;
  }

  const startTime = performance.now();

  const step = (now: number) => {
    const elapsed = now - startTime;
    const progress = Math.min(1, elapsed / duration);
    const ease = cubicBezierStretch(progress);
    container.scrollLeft = startScrollLeft + distance * ease;

    if (progress < 1) {
      customContainer.__stretchScrollAnimId = requestAnimationFrame(step);
    } else {
      customContainer.__stretchScrollAnimId = null;
      container.scrollLeft = targetScrollLeft;
      if (onComplete) onComplete();
    }
  };

  customContainer.__stretchScrollAnimId = requestAnimationFrame(step);
};

export const ShowCard: React.FC<ShowCardProps> = ({
  show,
  rankNumber,
  isInWatchlist,
  onToggleWatchlist,
  onOpenDetails,
  onPlay,
  onIncrementPoints,
  isFirst = false,
  isLast = false,
  showTop10Badge = false,
  isGlobalMuted = false,
  onToggleGlobalMute,
  onHoverPreviewStart,
  onHoverPreviewEnd,
  onPopoutViewOpen,
  onPopoutViewClose,
  cardSize = 'default',
  aspectRatio,
  isContinueWatching = false,
  isWatchlistLandscape = false,
  watchProgress,
  disablePopout = false,
  disableVideoPreview = false,
  popoutStyle = 'classic',
  isStretchable = false,
  onLongPress,
  biggerCards = false,
  isLiked: isLikedProp,
  onToggleLike,
  deferImageLoad = false,
  skeletonDelayMs = 0,
  customPosterUrl,
  durationChip,
  episodeTitle,
  episodeSublabel,
  showOverlayLogoOnCard = false,
  directPlayOnClick = false,
  customPopoutPreviewUrl,
  onPrimaryImageLoad,
  desktopTallCardShowLogo = false,
  desktopTallCardLogoPosition = 'bottom',
  mobileTallCardShowLogo = false,
  mobileTallCardLogoPosition = 'bottom'
}) => {
  const reportedPrimaryLoadRef = useRef<boolean>(false);
  const handlePrimaryMediaReady = useCallback(() => {
    if (!reportedPrimaryLoadRef.current) {
      reportedPrimaryLoadRef.current = true;
      onPrimaryImageLoad?.();
    }
  }, [onPrimaryImageLoad]);
  const { isMobile: isMobileDevice, isLandscape: isMobileLandscape, height: viewportHeight } = useDeviceLayout();
  const effectiveBiggerCards = Boolean(biggerCards && isMobileDevice && !isMobileLandscape);
  const isCompactLandscapeMobile = Boolean(isMobileDevice && isMobileLandscape);
  const isShortLandscapeMobile = Boolean(isMobileDevice && isMobileLandscape && viewportHeight <= 560);
  const [isHovered, setIsHovered] = useState<boolean>(false);
  const [shouldLoadVideo, setShouldLoadVideo] = useState<boolean>(false);
  const [isVideoPlaying, setIsVideoPlaying] = useState<boolean>(false);
  const [localMuted, setLocalMuted] = useState<boolean>(false);
  const isMuted = onToggleGlobalMute ? isGlobalMuted : localMuted;
  const [localLiked, setLocalLiked] = useState<boolean>(() => {
    try {
      return localStorage.getItem(`dizi_liked_${show.id}`) === 'true';
    } catch {
      return false;
    }
  });
  const isLiked = isLikedProp !== undefined ? isLikedProp : localLiked;
  const [arePreviewOverlaysHidden, setArePreviewOverlaysHidden] = useState<boolean>(false);
  const [isImmersiveCursorHidden, setIsImmersiveCursorHidden] = useState<boolean>(false);
  const [imageError, setImageError] = useState<boolean>(false);
  const [isPageScrolling, setIsPageScrolling] = useState<boolean>(isGlobalPageScrolling);
  const [isPopoutPosterPhase, setIsPopoutPosterPhase] = useState<boolean>(true);
  const [isRightEdgeCard, setIsRightEdgeCard] = useState<boolean>(false);
  const [rightEdgeExpansionShift, setRightEdgeExpansionShift] = useState<number>(0);
  const [expandedWidth, setExpandedWidth] = useState<number | null>(null);
  const [isStretchContentVisible, setIsStretchContentVisible] = useState<boolean>(false);

  // Popout positioning and sizing states
  const [popoutWidth, setPopoutWidth] = useState<number>(454);
  const [popoutTop, setPopoutTop] = useState<number>(-35);
  const [popoutAlign, setPopoutAlign] = useState<'left' | 'center' | 'right'>('center');
  const [popoutLeftOffset, setPopoutLeftOffset] = useState<number>(0);
  const [popoutFixedPos, setPopoutFixedPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const popoutFixedPosRef = useRef<{ top: number; left: number }>({ top: 0, left: 0 });
  const popoutAnchorTopRef = useRef<number>(0);
  const popoutTopOffsetRef = useRef<number>(0);
  const popoutLeftOffsetRef = useRef<number>(0);
  const popoutEmergeRafRef = useRef<{ outer: number | null; inner: number | null }>({ outer: null, inner: null });
  const [popoutMotionStyle, setPopoutMotionStyle] = useState<{
    transform: string;
    opacity: number;
    borderRadius: string;
    transition: string;
  }>({
    transform: 'translate3d(0px, 0px, 0) scale(1)',
    opacity: 1,
    borderRadius: '12px',
    transition: 'none'
  });
  const [isEmergingPopout, setIsEmergingPopout] = useState<boolean>(false);
  const [isClosingPopout, setIsClosingPopout] = useState<boolean>(false);
  const [isCollapsingStretch, setIsCollapsingStretch] = useState<boolean>(false);
  const [isStretchPointerActive, setIsStretchPointerActive] = useState<boolean>(false);
  const stretchNormalWidthRef = useRef<number>(0);
  const stretchAnchorSideRef = useRef<'left' | 'right'>('left');
  const stretchPreSlotRef = useRef<number>(0);
  const stretchFromRightSwitchRef = useRef<boolean>(false);

  const activeArtwork = getActiveArtwork(show);
  const posterLandscapeUrl = customPosterUrl || activeArtwork.posterLandscapeUrl || show.posterLandscapeUrl;
  const popoutVideoSrc = useMemo(() => {
    const isDirect = (url?: string) =>
      Boolean(
        url &&
        !url.includes('youtube.com') &&
        !url.includes('youtu.be') &&
        !url.includes('dailymotion.com') &&
        !url.includes('dai.ly')
      );
    if (isDirect(customPopoutPreviewUrl)) return customPopoutPreviewUrl!;
    if (isDirect(show.popoutPreviewUrl)) return show.popoutPreviewUrl!;
    if (isDirect(show.hoverPreviewUrl)) return show.hoverPreviewUrl!;
    if (isDirect(show.trailerUrl)) return show.trailerUrl!;
    return 'https://vjs.zencdn.net/v/oceans.mp4';
  }, [customPopoutPreviewUrl, show.popoutPreviewUrl, show.hoverPreviewUrl, show.trailerUrl]);

  const isPreviewActivelyPlaying = !disableVideoPreview && isVideoPlaying && shouldLoadVideo && Boolean(popoutVideoSrc) && !isPopoutPosterPhase;

  const baseCardRef = useRef<HTMLDivElement>(null);
  const stretchCardInnerRef = useRef<HTMLDivElement>(null);
  const popoutRef = useRef<HTMLDivElement>(null);
  const popoutVideoRef = useRef<HTMLVideoElement>(null);
  const stretchVideoRef = useRef<HTMLVideoElement>(null);
  const shiftedCardsRef = useRef<HTMLElement[]>([]);
  const mousePosRef = useRef<{ x: number; y: number } | null>(null);
  const inactivityTimer = useRef<number | null>(null);
  const immersiveCursorTimerRef = useRef<number | null>(null);
  const immersiveLastPointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const hoverTimer = useRef<number | null>(null);
  const videoTimer = useRef<number | null>(null);
  const popoutPosterTimerRef = useRef<number | null>(null);
  const popoutEmergeTimerRef = useRef<number | null>(null);
  const stretchVideoTimerRef = useRef<number | null>(null);
  const stretchContentTimerRef = useRef<number | null>(null);
  const popoutCloseTimerRef = useRef<number | null>(null);
  const stretchCollapseTimerRef = useRef<number | null>(null);
  const stretchPointerTimerRef = useRef<number | null>(null);
  const stretchHoverTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const isLongPressActiveRef = useRef<boolean>(false);
  const cardInstanceId = useRef<string>(`card-${Math.random().toString(36).slice(2, 9)}`).current;
  const previewCardKey = useMemo(
    () => `${cardInstanceId}::${show.id}::${popoutVideoSrc}`,
    [cardInstanceId, show.id, popoutVideoSrc]
  );
  const hasAppliedResumeSeekRef = useRef<boolean>(false);
  const isHoveredRef = useRef<boolean>(false);
  const isCollapsingStretchRef = useRef<boolean>(false);

  const applyResumeSeekIfAvailable = useCallback(
    (video: HTMLVideoElement | null) => {
      if (!video || hasAppliedResumeSeekRef.current) return;
      const resumeSec = getResumableCardPreviewTime(previewCardKey);
      if (resumeSec > 0.25) {
        if (video.readyState >= 1) {
          const maxTarget =
            Number.isFinite(video.duration) && video.duration > 1
              ? Math.max(0, video.duration - 0.5)
              : resumeSec;
          const target = Math.min(resumeSec, maxTarget);
          if (target > 0.25) {
            try {
              video.currentTime = target;
            } catch {}
          }
          hasAppliedResumeSeekRef.current = true;
        }
      } else {
        hasAppliedResumeSeekRef.current = true;
      }
    },
    [previewCardKey]
  );

  const saveCurrentPreviewTime = useCallback(
    (video: HTMLVideoElement | null) => {
      if (!video) return;
      const cur = video.currentTime;
      if (
        Number.isFinite(cur) &&
        cur > 0.25 &&
        (!Number.isFinite(video.duration) || cur < video.duration - 0.5)
      ) {
        recordCardPreviewTime(previewCardKey, cur);
      }
    },
    [previewCardKey]
  );

  const bridgePreviewTimeToMoreInfo = useCallback(() => {
    const activeVideo = isStretchable ? stretchVideoRef.current : popoutVideoRef.current;
    const liveTime =
      activeVideo && Number.isFinite(activeVideo.currentTime) ? activeVideo.currentTime : 0;
    const savedCardTime = getResumableCardPreviewTime(previewCardKey);
    const candidateTime = liveTime > 0.25 ? liveTime : savedCardTime;
    const hasEnded = Boolean(
      activeVideo &&
        Number.isFinite(activeVideo.duration) &&
        activeVideo.duration > 1 &&
        candidateTime >= activeVideo.duration - 0.5
    );
    if (!hasEnded && candidateTime >= 12) {
      recordMoreInfoPreviewTime(show.id, candidateTime);
      notifyPreviewStarted(getMoreInfoPreviewKey(show.id));
    }
  }, [isStretchable, previewCardKey, show.id]);

  const cancelStretchHover = useCallback(() => {
    if (stretchHoverTimerRef.current) {
      window.clearTimeout(stretchHoverTimerRef.current);
      stretchHoverTimerRef.current = null;
    }
  }, []);

  // Continuously track mouse coordinates for stationary pointer detection on scroll
  useEffect(() => {
    const handleGlobalMouseMove = (e: MouseEvent) => {
      mousePosRef.current = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener('mousemove', handleGlobalMouseMove, { passive: true });
    return () => {
      window.removeEventListener('mousemove', handleGlobalMouseMove);
    };
  }, []);

  useEffect(() => {
    const handleScrollStatus = (scrolling: boolean) => {
      setIsPageScrolling(scrolling);
      if (scrolling && hoverTimer.current) {
        window.clearTimeout(hoverTimer.current);
        hoverTimer.current = null;
      }
    };
    globalScrollSubscribers.add(handleScrollStatus);
    return () => {
      globalScrollSubscribers.delete(handleScrollStatus);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (popoutCloseTimerRef.current) {
        window.clearTimeout(popoutCloseTimerRef.current);
      }
      if (stretchCollapseTimerRef.current) {
        window.clearTimeout(stretchCollapseTimerRef.current);
      }
      if (stretchPointerTimerRef.current) {
        window.clearTimeout(stretchPointerTimerRef.current);
      }
      if (hoverTimer.current) {
        window.clearTimeout(hoverTimer.current);
      }
      if (popoutPosterTimerRef.current) {
        window.clearTimeout(popoutPosterTimerRef.current);
      }
      if (stretchVideoTimerRef.current) {
        window.clearTimeout(stretchVideoTimerRef.current);
      }
      if (stretchContentTimerRef.current) {
        window.clearTimeout(stretchContentTimerRef.current);
      }
      if (shiftedCardsRef.current.length > 0) {
        shiftedCardsRef.current.forEach((card) => {
          card.style.transform = '';
          card.style.transition = '';
        });
        shiftedCardsRef.current = [];
      }
      if (stretchCardInnerRef.current) {
        stretchCardInnerRef.current.style.marginLeft = '';
        stretchCardInnerRef.current.style.width = '';
        stretchCardInnerRef.current.style.transition = '';
        stretchCardInnerRef.current.style.transform = '';
      }
      if (baseCardRef.current) {
        baseCardRef.current.style.marginLeft = '';
        baseCardRef.current.style.transition = '';
        baseCardRef.current.style.transform = '';
      }
    };
  }, []);

  // Video attachment effect supporting .m3u8 HLS and direct video playback
  useEffect(() => {
    if (disableVideoPreview || !shouldLoadVideo || (!isHovered && !isClosingPopout) || !popoutVideoSrc) {
      setIsVideoPlaying(false);
      return;
    }
    const video = popoutVideoRef.current || stretchVideoRef.current;
    if (!video) return;

    hasAppliedResumeSeekRef.current = false;

    if (isHlsSource(popoutVideoSrc)) {
      const cleanup = attachHlsVideo(video, popoutVideoSrc, {
        autoPlay: true,
        muted: isMuted,
        onLoaded: () => {
          applyResumeSeekIfAvailable(video);
          setIsVideoPlaying(true);
        }
      });

      return () => {
        saveCurrentPreviewTime(video);
        setIsVideoPlaying(false);
        if (cleanup) cleanup();
      };
    } else {
      video.muted = isMuted;
      applyResumeSeekIfAvailable(video);
      const playPromise = video.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            applyResumeSeekIfAvailable(video);
            setIsVideoPlaying(true);
          })
          .catch(() => {
            video.muted = true;
            video.play()
              .then(() => {
                applyResumeSeekIfAvailable(video);
                setIsVideoPlaying(true);
              })
              .catch(() => {});
          });
      }
      return () => {
        saveCurrentPreviewTime(video);
        setIsVideoPlaying(false);
      };
    }
  }, [isHovered, shouldLoadVideo, popoutVideoSrc, disableVideoPreview, applyResumeSeekIfAvailable, saveCurrentPreviewTime]);

  // Sync mute state on popout/stretch preview without restarting video playback
  useEffect(() => {
    const video = popoutVideoRef.current || stretchVideoRef.current;
    if (video) {
      video.muted = isMuted;
      if (!isMuted) {
        video.volume = 1.0;
      }
    }
  }, [isMuted]);

  const startLongPress = () => {
    isLongPressActiveRef.current = false;
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      isLongPressActiveRef.current = true;
      if (onLongPress) {
        onLongPress(show);
      }
    }, 450);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  // 5-second inactivity timer over popout view card while video is playing
  const resetInactivityTimer = useCallback(() => {
    setArePreviewOverlaysHidden(false);
    if (inactivityTimer.current) {
      window.clearTimeout(inactivityTimer.current);
      inactivityTimer.current = null;
    }
    if (isVideoPlaying) {
      inactivityTimer.current = window.setTimeout(() => {
        setArePreviewOverlaysHidden(true);
      }, 5000);
    }
  }, [isVideoPlaying]);

  useEffect(() => {
    if (isVideoPlaying) {
      resetInactivityTimer();
    } else {
      setArePreviewOverlaysHidden(false);
      if (inactivityTimer.current) {
        window.clearTimeout(inactivityTimer.current);
        inactivityTimer.current = null;
      }
    }
    return () => {
      if (inactivityTimer.current) {
        window.clearTimeout(inactivityTimer.current);
      }
    };
  }, [isVideoPlaying, resetInactivityTimer]);

  // Immersive hover popout: hide pointer 2 seconds after the action button line disappears.
  // Once hidden, pointer stays hidden even when the preview ends, and only reappears when the pointer moves.
  useEffect(() => {
    if (immersiveCursorTimerRef.current) {
      window.clearTimeout(immersiveCursorTimerRef.current);
      immersiveCursorTimerRef.current = null;
    }
    if (
      popoutStyle === 'immersive_fade' &&
      isHovered &&
      !isClosingPopout &&
      arePreviewOverlaysHidden &&
      isVideoPlaying
    ) {
      immersiveCursorTimerRef.current = window.setTimeout(() => {
        immersiveCursorTimerRef.current = null;
        setIsImmersiveCursorHidden(true);
      }, 2000);
    }
    return () => {
      if (immersiveCursorTimerRef.current) {
        window.clearTimeout(immersiveCursorTimerRef.current);
        immersiveCursorTimerRef.current = null;
      }
    };
  }, [popoutStyle, isHovered, isClosingPopout, arePreviewOverlaysHidden, isVideoPlaying]);

  useEffect(() => {
    if (popoutVideoRef.current) {
      popoutVideoRef.current.muted = isMuted;
    }
    if (stretchVideoRef.current) {
      stretchVideoRef.current.muted = isMuted;
    }
  }, [isMuted]);

  // Popout view sizing: reduces proportionally as screen width reduces, but cannot go below 80% of original size (454px * 0.8 = 363px)
  const getPopoutDimensions = () => {
    const originalWidth = 454;
    const minWidth = Math.round(originalWidth * 0.8); // 363px (strictly min 80%)
    const screenWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const scale = Math.max(0.8, Math.min(1.0, screenWidth / 1366));
    const targetWidth = Math.max(minWidth, Math.round(originalWidth * scale));
    const targetHeight =
      popoutStyle === 'immersive_fade'
        ? Math.round(targetWidth * (9 / 16))
        : Math.round((targetWidth / originalWidth) * 390);
    return { targetWidth, targetHeight };
  };

  const getUnexpWidth = () => {
    const screenWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    if (screenWidth >= 1024) {
      return Math.min(340, Math.round((screenWidth - 112) / 4.05));
    } else if (screenWidth >= 768) {
      return 290;
    } else if (screenWidth >= 640) {
      return 265;
    }
    return 235;
  };

  const isOnlyEdgeUnderNavigation = useCallback(() => {
    if (!baseCardRef.current) return false;
    const rect = baseCardRef.current.getBoundingClientRect();
    const screenWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;

    const feedStrip = baseCardRef.current.closest('[data-feed-strip="true"]');
    const scrollContainer = feedStrip?.querySelector('.overflow-x-auto');
    const containerRect = scrollContainer ? scrollContainer.getBoundingClientRect() : null;

    const leftBoundary = containerRect ? Math.max(0, containerRect.left) : 0;
    const rightBoundary = containerRect ? Math.min(screenWidth, containerRect.right) : screenWidth;

    const visibleLeft = Math.max(leftBoundary, rect.left);
    const visibleRight = Math.min(rightBoundary, rect.right);
    const visibleWidth = Math.max(0, visibleRight - visibleLeft);

    // In stretchable feed: only titles that are mostly hidden/scrolled past edge
    // (less than 65% visible) are blocked from stretching
    if (isStretchable) {
      if (visibleWidth < rect.width * 0.65) {
        return true;
      }
      return false;
    }

    // Only disabled when the card is substantially cut off (past boundary)
    // AND only a small edge/sliver is showing under the navigation badge!
    const isCutOffAtLeft = rect.left < leftBoundary - 4;
    const isCutOffAtRight = rect.right > rightBoundary + 4;

    if (isCutOffAtLeft && (visibleWidth < 120 || visibleWidth < rect.width * 0.7)) {
      return true;
    }
    if (isCutOffAtRight && (visibleWidth < 120 || visibleWidth < rect.width * 0.7)) {
      return true;
    }

    return false;
  }, [isStretchable]);

  const isFarRightVisibleCard = useCallback((): boolean => {
    if (!baseCardRef.current) return false;
    const feedStrip = baseCardRef.current.closest('[data-feed-strip="true"]');
    if (!feedStrip) return false;

    const allCards = Array.from(feedStrip.querySelectorAll('[data-show-card="true"]')) as HTMLElement[];
    const myIndex = allCards.indexOf(baseCardRef.current);
    if (myIndex === -1) return false;

    const screenWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const rect = baseCardRef.current.getBoundingClientRect();

    if (rect.right < 0 || rect.left > screenWidth) return false;

    // If this is the absolute last card in the feed:
    if (myIndex === allCards.length - 1) return true;

    // Check the next card to the right:
    const nextCard = allCards[myIndex + 1];
    if (!nextCard) return true;

    const nextRect = nextCard.getBoundingClientRect();
    const nextVisibleWidth = Math.max(0, Math.min(screenWidth, nextRect.right) - Math.max(0, nextRect.left));

    // If nextCard is past the right edge or peeking as an edge under the right navigation badge:
    // THIS card is the far-right visible title in the row!
    // For Card 3, Card 4 is fully on screen (nextRect.left ~ 1000px < screenWidth - 100 and nextVisibleWidth > 200), so Card 3 returns false!
    const isNextCardOffscreenOrEdge =
      nextRect.left >= screenWidth - 100 ||
      nextVisibleWidth < 120 ||
      (nextRect.right > screenWidth && screenWidth - nextRect.left < 100);

    return isNextCardOffscreenOrEdge;
  }, []);

  const openPopout = () => {
    if (disablePopout) return;
    if (isGlobalPageScrolling || isGlobalPreviewBlocked) return;
    if (!baseCardRef.current) return;
    if (isOnlyEdgeUnderNavigation()) return;
    // Never replay emergence animation if this card's popout is already open
    if (isHoveredRef.current && !isClosingPopout) return;

    if (popoutCloseTimerRef.current) {
      window.clearTimeout(popoutCloseTimerRef.current);
      popoutCloseTimerRef.current = null;
    }
    if (popoutEmergeTimerRef.current) {
      window.clearTimeout(popoutEmergeTimerRef.current);
      popoutEmergeTimerRef.current = null;
    }
    if (popoutEmergeRafRef.current.outer) cancelAnimationFrame(popoutEmergeRafRef.current.outer);
    if (popoutEmergeRafRef.current.inner) cancelAnimationFrame(popoutEmergeRafRef.current.inner);

    setIsClosingPopout(false);
    setIsEmergingPopout(true);
    popoutEmergeTimerRef.current = window.setTimeout(() => {
      setIsEmergingPopout(false);
      popoutEmergeTimerRef.current = null;
    }, 265);

    const baseDimensions = getPopoutDimensions();
    const targetWidth = cardSize === 'special' ? Math.round(baseDimensions.targetWidth * 0.78) : baseDimensions.targetWidth;
    const targetHeight =
      popoutStyle === 'immersive_fade'
        ? Math.round(targetWidth * (9 / 16))
        : Math.round((targetWidth / 454) * 390);
    setPopoutWidth(targetWidth);

    // Measure card thumbnail rect in viewport coordinates, then convert to document coordinates
    // so the portaled absolute popout moves in 100% GPU-compositor lockstep during vertical scroll (0ms lag).
    const rect = baseCardRef.current.getBoundingClientRect();
    const screenWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const scrollX = typeof window !== 'undefined' ? window.scrollX || window.pageXOffset || 0 : 0;
    const scrollY = typeof window !== 'undefined' ? window.scrollY || window.pageYOffset || 0 : 0;
    const thumbEl =
      (baseCardRef.current.querySelector('[data-card-thumb="true"]') as HTMLElement) ||
      (baseCardRef.current.querySelector('.aspect-video') as HTMLElement) ||
      baseCardRef.current;
    const thumbRect = thumbEl.getBoundingClientRect();
    popoutAnchorTopRef.current = thumbRect.top;

    // Center popout vertically over the base thumbnail without shifting up or down at screen top/bottom
    const rawViewportTop = Math.round(thumbRect.top + (thumbRect.height - targetHeight) / 2);
    const viewportTop = rawViewportTop;
    popoutTopOffsetRef.current = viewportTop - thumbRect.top;
    const topOffset = Math.round(viewportTop - rect.top);
    setPopoutTop(topOffset);

    // Calculate alignment relative to the scroll container's visible bounds
    const feedStrip = baseCardRef.current.closest('[data-feed-strip="true"]');
    const scrollContainer = feedStrip?.querySelector('.overflow-x-auto');
    const containerRect = scrollContainer ? scrollContainer.getBoundingClientRect() : null;
    const leftBoundary = containerRect ? Math.max(0, containerRect.left) : 0;
    const rightBoundary = containerRect ? Math.min(screenWidth, containerRect.right) : screenWidth;

    const halfWidth = targetWidth / 2;
    const cardCenter = thumbRect.left + thumbRect.width / 2;

    const leftLimit = leftBoundary + 16;
    const rightLimit = rightBoundary - 16;

    let viewportLeft = 0;
    if (isFirst || cardCenter - halfWidth < leftLimit || thumbRect.left < leftLimit) {
      setPopoutAlign('left');
      viewportLeft = Math.max(12, Math.round(Math.max(leftBoundary, thumbRect.left)));
      setPopoutLeftOffset(Math.max(0, Math.round(viewportLeft - rect.left)));
    } else if (isLast || cardCenter + halfWidth > rightLimit || thumbRect.right > rightLimit) {
      setPopoutAlign('right');
      const clampedRight = Math.max(12, Math.round(screenWidth - Math.min(rightBoundary, thumbRect.right)));
      viewportLeft = Math.max(12, Math.round(screenWidth - clampedRight - targetWidth));
      setPopoutLeftOffset(0);
    } else {
      setPopoutAlign('center');
      viewportLeft = Math.max(12, Math.round(cardCenter - halfWidth));
      setPopoutLeftOffset(Math.max(0, Math.round(thumbRect.left - rect.left)));
    }

    popoutLeftOffsetRef.current = viewportLeft - thumbRect.left;
    const docTop = viewportTop + scrollY;
    const docLeft = viewportLeft + scrollX;
    popoutFixedPosRef.current = { top: docTop, left: docLeft };
    setPopoutFixedPos({ top: docTop, left: docLeft });

    // Start FLIP emergence from the exact underlying card thumbnail rectangle (top-left origin = zero offset drift)
    const initScale = Math.max(0.35, Math.min(0.96, thumbRect.width / Math.max(1, targetWidth)));
    const initDx = Math.round(thumbRect.left - viewportLeft);
    const initDy = Math.round(thumbRect.top - viewportTop);
    setPopoutMotionStyle({
      transform: `translate3d(${initDx}px, ${initDy}px, 0) scale(${initScale.toFixed(4)})`,
      opacity: 1,
      borderRadius: '10px',
      transition: 'none'
    });

    popoutEmergeRafRef.current.outer = requestAnimationFrame(() => {
      popoutEmergeRafRef.current.inner = requestAnimationFrame(() => {
        setPopoutMotionStyle({
          transform: 'translate3d(0px, 0px, 0) scale(1)',
          opacity: 1,
          borderRadius: '12px',
          transition:
            'transform 430ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 380ms ease'
        });
      });
    });

    isHoveredRef.current = true;
    hasAppliedResumeSeekRef.current = false;
    setIsHovered(true);
    setIsPopoutPosterPhase(true);
    setShouldLoadVideo(false);
    setIsVideoPlaying(false);
    setArePreviewOverlaysHidden(false);
    if (immersiveCursorTimerRef.current) {
      window.clearTimeout(immersiveCursorTimerRef.current);
      immersiveCursorTimerRef.current = null;
    }
    immersiveLastPointerPosRef.current = null;
    setIsImmersiveCursorHidden(false);

    // When popout view opens, remain showing the poster briefly then start the preview (unless disabled)
    if (popoutPosterTimerRef.current) window.clearTimeout(popoutPosterTimerRef.current);
    if (!disableVideoPreview) {
      popoutPosterTimerRef.current = window.setTimeout(() => {
        setIsPopoutPosterPhase(false);
        setShouldLoadVideo(true);
      }, 600);
    }

    onHoverPreviewStart?.();
    onPopoutViewOpen?.();
  };

  // Collapse handler for stretchable cards: smoothly transitions back with same speed as expanding
  const triggerStretchCollapse = useCallback(
    (
      immediate = false,
      isSwitchingToAnother = false,
      keepRightEdgeFixed = false,
      prevDeltaW = 0
    ) => {
      cancelStretchHover();
      if (stretchPointerTimerRef.current) {
        window.clearTimeout(stretchPointerTimerRef.current);
        stretchPointerTimerRef.current = null;
      }
      setIsStretchPointerActive(false);

      if (stretchVideoTimerRef.current) {
        window.clearTimeout(stretchVideoTimerRef.current);
        stretchVideoTimerRef.current = null;
      }
      if (stretchContentTimerRef.current) {
        window.clearTimeout(stretchContentTimerRef.current);
        stretchContentTimerRef.current = null;
      }
      setIsStretchContentVisible(false);
      if (stretchCollapseTimerRef.current) {
        window.clearTimeout(stretchCollapseTimerRef.current);
        stretchCollapseTimerRef.current = null;
      }

      // Save playback position before pausing so immediate re-hover resumes where left off
      saveCurrentPreviewTime(stretchVideoRef.current);
      setShouldLoadVideo(false);
      setIsVideoPlaying(false);
      if (stretchVideoRef.current) {
        try {
          stretchVideoRef.current.pause();
        } catch {}
      }

      if (globalActiveStretchedCardId === cardInstanceId) {
        globalActiveStretchedCardId = null;
        globalActiveStretchedIndex = null;
        globalActiveStretchedFeedEl = null;
      }

      // If this card is not actually hovered/stretched or collapsing, do nothing
      if (!isHoveredRef.current && !isCollapsingStretchRef.current) {
        return;
      }

      // Measure the card's live extra width BEFORE clearing stretchCardInnerRef width
      const feedStrip = baseCardRef.current?.closest('[data-feed-strip="true"]');
      const scrollContainer = feedStrip?.querySelector('.overflow-x-auto') as HTMLElement | null;
      let liveDeltaW = 0;
      if (stretchCardInnerRef.current) {
        const innerRect = stretchCardInnerRef.current.getBoundingClientRect();
        const baseNormalW =
          stretchNormalWidthRef.current > 10
            ? stretchNormalWidthRef.current
            : (innerRect.height || 435) * (2 / 3);
        liveDeltaW = Math.max(0, innerRect.width - baseNormalW);
      }

      // Collapsing title immediately turns into its original poster width (no poster distortion)
      // Strictly clear any transform so cards NEVER overlap or clutter!
      if (stretchCardInnerRef.current) {
        stretchCardInnerRef.current.style.transition = 'none';
        stretchCardInnerRef.current.style.transform = 'none';
        stretchCardInnerRef.current.style.marginLeft = '0px';
        stretchCardInnerRef.current.style.width = '';
      }

      // Compute target 4-card aligned scroll position WITHOUT moving the collapsing card
      // into the direction it stretched; instead keep its held edge and slide displaced neighbors back.
      let targetScrollLeft = scrollContainer ? scrollContainer.scrollLeft : 0;
      let heldMarginLeft = 0;
      let heldMarginRight = liveDeltaW;

      if (scrollContainer && !isSwitchingToAnother) {
        const customContainer = scrollContainer as any;
        delete customContainer.__stretchBaseScrollLeft;
        if (typeof customContainer.__cancelStretchCollapse === 'function') {
          customContainer.__cancelStretchCollapse(false);
        }
        const cs = window.getComputedStyle(scrollContainer);
        const gap = parseFloat(cs.columnGap || cs.gap || '16') || 16;
        const padLeft = parseFloat(cs.paddingLeft) || 0;
        const baseNormalW =
          stretchNormalWidthRef.current > 10
            ? stretchNormalWidthRef.current
            : (stretchCardInnerRef.current?.getBoundingClientRect().height || 435) * (2 / 3);
        const cardStride = Math.max(40, baseNormalW + gap);
        const allCards = Array.from(scrollContainer.querySelectorAll('[data-show-card="true"]')) as HTMLElement[];
        const visibleCardsFit = Math.max(1, Math.floor((scrollContainer.clientWidth - padLeft + gap + 8) / cardStride));
        const maxAlignedIdx = Math.max(0, allCards.length - visibleCardsFit);
        const curScroll = scrollContainer.scrollLeft;
        const maxPostCollapseScroll = Math.max(0, scrollContainer.scrollWidth - liveDeltaW - scrollContainer.clientWidth);

        // Target 4-card aligned scroll position that keeps this card in its exact visible slot
        // (e.g. 3rd card stays 3rd anywhere on the feed) without jumping past its slot or creating gaps.
        let alignedIdx: number;
        if (stretchFromRightSwitchRef.current) {
          const kLowRaw = Math.ceil((curScroll - liveDeltaW - 24) / cardStride);
          const kHighRaw = Math.floor(curScroll / cardStride);
          const kLow = Math.max(0, Math.min(maxAlignedIdx, kLowRaw));
          const kHigh = Math.max(0, Math.min(maxAlignedIdx, Math.max(kLow, kHighRaw)));
          alignedIdx = stretchAnchorSideRef.current === 'right' ? kLow : kHigh;
        } else {
          const myIndex = allCards.indexOf(baseCardRef.current!);
          const desiredSlot = Math.max(0, Math.min(visibleCardsFit - 1, stretchPreSlotRef.current));
          const desiredIdx = myIndex >= 0 ? myIndex - desiredSlot : Math.floor(curScroll / cardStride);
          alignedIdx = Math.max(0, Math.min(maxAlignedIdx, desiredIdx));
        }

        targetScrollLeft = Math.max(
          0,
          Math.min(maxPostCollapseScroll, Math.round(alignedIdx * cardStride))
        );

        // Strictly hold the side opposite to the stretch direction with ZERO gap:
        // - Left-held (1st, 2nd, 3rd card stretched rightward): marginLeft = 0 always, marginRight closes liveDeltaW -> 0.
        // - Right-held (4th card stretched leftward): marginRight = 0 always, marginLeft closes liveDeltaW -> 0.
        if (stretchAnchorSideRef.current === 'right') {
          heldMarginLeft = liveDeltaW;
          heldMarginRight = 0;
        } else {
          heldMarginLeft = 0;
          heldMarginRight = liveDeltaW;
        }
      }

      const baseEl = baseCardRef.current;
      if (baseEl) {
        baseEl.style.transform = 'none';
        if (keepRightEdgeFixed && prevDeltaW > 0) {
          // Keep right edge fixed when switching right-to-left:
          // Collapse card instantly, hold the position via marginLeft, and transition marginLeft to 0 over 500ms
          baseEl.style.transition = 'none';
          baseEl.style.marginRight = '0px';
          baseEl.style.marginLeft = `${prevDeltaW}px`;
          void baseEl.offsetHeight;
          baseEl.style.transition = 'margin-left 500ms cubic-bezier(0.25, 1, 0.5, 1)';
          baseEl.style.marginLeft = '0px';
        } else if (!isSwitchingToAnother && scrollContainer && (liveDeltaW > 1 || Math.abs(scrollContainer.scrollLeft - targetScrollLeft) >= 1.5)) {
          // Drive scrollLeft, marginLeft, and marginRight together in ONE unified RAF loop
          // using exact cubic-bezier(0.25, 1, 0.5, 1) easing so Card 3 & Card 4 stay locked
          // on their held edge (0px gap) while neighbors return at the exact same speed as Card 1.
          const customContainer = scrollContainer as any;
          if (customContainer.__stretchScrollAnimId) {
            cancelAnimationFrame(customContainer.__stretchScrollAnimId);
            customContainer.__stretchScrollAnimId = null;
          }

          const startScrollLeft = scrollContainer.scrollLeft;
          const scrollDist = targetScrollLeft - startScrollLeft;

          baseEl.style.transition = 'none';
          baseEl.style.marginLeft = `${heldMarginLeft}px`;
          baseEl.style.marginRight = `${heldMarginRight}px`;

          const finalizeCollapse = (snapToEnd = true) => {
            if (customContainer.__stretchScrollAnimId) {
              cancelAnimationFrame(customContainer.__stretchScrollAnimId);
              customContainer.__stretchScrollAnimId = null;
            }
            delete customContainer.__cancelStretchCollapse;
            if (!snapToEnd) {
              const remLeft = parseFloat(baseEl.style.marginLeft) || 0;
              baseEl.style.transition = 'none';
              baseEl.style.marginLeft = '0px';
              baseEl.style.marginRight = '0px';
              if (remLeft > 0) {
                scrollContainer.scrollLeft = Math.max(0, scrollContainer.scrollLeft - remLeft);
              }
            } else {
              scrollContainer.scrollLeft = targetScrollLeft;
              baseEl.style.transition = 'none';
              baseEl.style.marginLeft = '0px';
              baseEl.style.marginRight = '0px';
            }
          };

          customContainer.__cancelStretchCollapse = finalizeCollapse;

          const startTime = performance.now();
          const duration = 500;

          const step = (now: number) => {
            const elapsed = now - startTime;
            const progress = Math.min(1, elapsed / duration);
            const ease = cubicBezierStretch(progress);

            if (Math.abs(scrollDist) >= 0.5) {
              scrollContainer.scrollLeft = startScrollLeft + scrollDist * ease;
            }
            const nextMarginLeft = Math.max(0, heldMarginLeft * (1 - ease));
            const nextMarginRight = Math.max(0, heldMarginRight * (1 - ease));

            baseEl.style.marginLeft = `${nextMarginLeft}px`;
            baseEl.style.marginRight = `${nextMarginRight}px`;

            if (progress < 1) {
              customContainer.__stretchScrollAnimId = requestAnimationFrame(step);
            } else {
              finalizeCollapse(true);
            }
          };

          customContainer.__stretchScrollAnimId = requestAnimationFrame(step);
        } else {
          baseEl.style.transition = 'none';
          baseEl.style.marginLeft = '0px';
          baseEl.style.marginRight = '0px';
        }
      }

      isHoveredRef.current = false;
      setIsHovered(false);
      setIsCollapsingStretch(false);
      setIsRightEdgeCard(false);
      setRightEdgeExpansionShift(0);
      setExpandedWidth(null);
      if (!isSwitchingToAnother) {
        onHoverPreviewEnd?.();
        onPopoutViewClose?.();
      }
    },
    [cancelStretchHover, cardInstanceId, onHoverPreviewEnd, onPopoutViewClose, saveCurrentPreviewTime]
  );

  useEffect(() => {
    if (isStretchable) {
      globalStretchCollapseMap.set(cardInstanceId, triggerStretchCollapse);
      globalCancelStretchHoverMap.set(cardInstanceId, cancelStretchHover);
      return () => {
        globalStretchCollapseMap.delete(cardInstanceId);
        globalCancelStretchHoverMap.delete(cardInstanceId);
      };
    }
  }, [isStretchable, cardInstanceId, triggerStretchCollapse, cancelStretchHover]);

  // Execute stretching after hover delay, smoothly collapsing any other active stretch in sync
  const executeStretch = useCallback(() => {
    if (!baseCardRef.current || isGlobalPreviewBlocked) return;

    const feedStrip = baseCardRef.current.closest('[data-feed-strip="true"]');
    const scrollContainer = feedStrip?.querySelector('.overflow-x-auto') as HTMLElement | null;
    if (scrollContainer && typeof (scrollContainer as any).__cancelStretchCollapse === 'function') {
      (scrollContainer as any).__cancelStretchCollapse(false);
    }
    const allCards = Array.from(feedStrip?.querySelectorAll('[data-show-card="true"]') || []) as HTMLElement[];
    const myIndex = allCards.indexOf(baseCardRef.current);
    const prevStretchedIndex = globalActiveStretchedIndex;
    const isSameFeedSwitch = Boolean(
      feedStrip &&
        globalActiveStretchedFeedEl === feedStrip &&
        prevStretchedIndex !== null &&
        prevStretchedIndex !== myIndex
    );

    // Moving from left-side stretched title to this right-side title in the same row?
    const isMovingLeftToRight = isSameFeedSwitch && myIndex > (prevStretchedIndex as number);
    // Moving from right-side stretched title to this left-side title in the same row?
    const isMovingRightToLeft = isSameFeedSwitch && myIndex < (prevStretchedIndex as number);

    // Clear any in-flight vertical-exit margins on this card before measuring
    baseCardRef.current.style.transition = 'none';
    baseCardRef.current.style.marginLeft = '0px';
    baseCardRef.current.style.marginRight = '0px';

    const screenWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const cardEl = stretchCardInnerRef.current || baseCardRef.current;
    const cardRect = cardEl ? cardEl.getBoundingClientRect() : null;
    const cardH = cardRect ? cardRect.height : 435;
    const normalW = cardRect ? cardRect.width : 290;
    stretchNormalWidthRef.current = normalW;
    // Exactly 16:9 aspect ratio width based on rendered height:
    const expW = Math.round(cardH * (16 / 9));
    const deltaW = Math.max(0, expW - normalW);
    setExpandedWidth(expW);

    // Measure actual live extra width of the previously stretched card in this same row (accurate even mid-animation)
    let actualPrevDeltaW = deltaW;
    if (isSameFeedSwitch && prevStretchedIndex !== null) {
      const prevCardEl = allCards[prevStretchedIndex];
      const prevInner = (prevCardEl?.querySelector('[data-card-thumb="true"]') as HTMLElement | null) || prevCardEl;
      if (prevInner) {
        const measured = Math.round(prevInner.getBoundingClientRect().width - normalW);
        if (measured > 2) {
          actualPrevDeltaW = measured;
        }
      }
    }

    // Pause any other stretch preview video element immediately so 2 previews can NEVER play at once
    if (typeof document !== 'undefined') {
      document.querySelectorAll<HTMLVideoElement>('video[data-stretch-preview="true"]').forEach((vid) => {
        if (vid !== stretchVideoRef.current && !vid.paused) {
          try {
            vid.pause();
          } catch {}
        }
      });
    }

    // Smoothly collapse any previously stretched card in sync (immediately turns into original space & poster)
    globalStretchCollapseMap.forEach((collapseFn, id) => {
      if (id !== cardInstanceId) {
        collapseFn(false, true, isMovingRightToLeft, actualPrevDeltaW);
      }
    });

    globalActiveStretchedCardId = cardInstanceId;
    globalActiveStretchedIndex = myIndex;
    globalActiveStretchedFeedEl = feedStrip;
    onHoverPreviewStart?.();
    onPopoutViewOpen?.();
    isHoveredRef.current = true;
    isCollapsingStretchRef.current = false;
    setIsHovered(true);
    setIsCollapsingStretch(false);
    setShouldLoadVideo(false);
    setIsVideoPlaying(false);
    setIsStretchPointerActive(true);
    setIsStretchContentVisible(false);

    // Slide up Title Logo, Action strip, and Info strip individually right when ~90% of card has stretched
    if (stretchContentTimerRef.current) window.clearTimeout(stretchContentTimerRef.current);
    stretchContentTimerRef.current = window.setTimeout(() => {
      stretchContentTimerRef.current = null;
      if (globalActiveStretchedCardId !== cardInstanceId || !isHoveredRef.current) return;
      setIsStretchContentVisible(true);
    }, 270);

    // Show backdrop directly for 1.5 seconds, then show preview ONLY if this card is still the single active stretched card
    if (stretchVideoTimerRef.current) window.clearTimeout(stretchVideoTimerRef.current);
    stretchVideoTimerRef.current = window.setTimeout(() => {
      stretchVideoTimerRef.current = null;
      if (globalActiveStretchedCardId !== cardInstanceId || !isHoveredRef.current) return;
      setShouldLoadVideo(true);
    }, 1500);

    const baseEl = baseCardRef.current;
    const innerEl = stretchCardInnerRef.current;

    if (innerEl && baseEl) {
      // Clear all transforms and any residual marginRight to ensure cards NEVER overlap or clash
      innerEl.style.transform = 'none';
      baseEl.style.transform = 'none';
      baseEl.style.marginRight = '0px';

      if (isMovingLeftToRight) {
        // Moving from left to right title:
        // Hold this card's RIGHT edge firmly fixed while the left card collapses and this card stretches leftward.
        baseEl.style.transition = 'none';
        baseEl.style.marginLeft = `${actualPrevDeltaW}px`;
        innerEl.style.transition = 'none';
        innerEl.style.width = `${normalW}px`;

        void baseEl.offsetHeight;

        baseEl.style.transition = 'margin-left 500ms cubic-bezier(0.25, 1, 0.5, 1)';
        baseEl.style.marginLeft = '0px';

        innerEl.style.transition = 'width 500ms cubic-bezier(0.25, 1, 0.5, 1)';
        innerEl.style.width = `${expW}px`;
      } else {
        // Moving right to left title or first hover:
        // Hold this card's LEFT edge firmly fixed while expanding rightward (and prev right card holds its RIGHT edge fixed!).
        baseEl.style.transition = 'none';
        baseEl.style.marginLeft = '0px';
        innerEl.style.transition = 'none';
        innerEl.style.width = `${normalW}px`;

        void baseEl.offsetHeight;

        innerEl.style.transition = 'width 500ms cubic-bezier(0.25, 1, 0.5, 1)';
        innerEl.style.width = `${expW}px`;
      }
    }

    // Minimal viewport-fit scroll coordination:
    // If the newly stretched card already fits cleanly inside the visible row at the current scrollLeft
    // (e.g. switching 4th->3rd, 3rd->2nd, 2nd->1st, 1st->2nd, 3rd->4th after 4th->3rd), DO NOT scroll at all,
    // so BOTH the hovered card and the previously stretched adjacent card firmly hold their anchored edges with 0px shift!
    if (scrollContainer && cardRect) {
      const customContainer = scrollContainer as any;
      const curScroll = scrollContainer.scrollLeft;
      const containerRect = scrollContainer.getBoundingClientRect();
      const leftLimit = Math.max(0, containerRect.left) + 28;
      const baseRightLimit = Math.min(screenWidth, containerRect.right) - 36;
      // Preserve a clean resting card's exact right-edge distance when it was already unobstructed
      const stretchRightLimit =
        cardRect.right > baseRightLimit && cardRect.right <= Math.min(screenWidth, containerRect.right) - 20
          ? cardRect.right
          : baseRightLimit;

      const cs = window.getComputedStyle(scrollContainer);
      const gap = parseFloat(cs.columnGap || cs.gap || '16') || 16;
      const padLeft = parseFloat(cs.paddingLeft) || 0;
      const cardStride = Math.max(40, normalW + gap);
      const visibleCardsFit = Math.max(1, Math.floor((scrollContainer.clientWidth - padLeft + gap + 8) / cardStride));

      // True post-collapse viewport bounds of this card if scrollLeft stays at curScroll
      const expectedViewportLeft = isMovingLeftToRight
        ? cardRect.left - actualPrevDeltaW
        : cardRect.left;
      const expectedViewportRight = expectedViewportLeft + expW;

      stretchFromRightSwitchRef.current = isMovingRightToLeft;
      const rawSlot = (expectedViewportLeft - (containerRect.left + padLeft)) / cardStride;
      stretchPreSlotRef.current = Math.max(0, Math.min(visibleCardsFit - 1, Math.round(rawSlot)));

      let targetScrollLeft = curScroll;
      if (expectedViewportRight > stretchRightLimit) {
        const addedRightScroll = expectedViewportRight - stretchRightLimit;
        targetScrollLeft = curScroll + Math.round(addedRightScroll);
        stretchAnchorSideRef.current = addedRightScroll >= deltaW * 0.5 ? 'right' : 'left';
      } else if (expectedViewportLeft < leftLimit) {
        targetScrollLeft = Math.max(0, curScroll - Math.round(leftLimit - expectedViewportLeft));
        stretchAnchorSideRef.current = 'left';
      } else {
        stretchAnchorSideRef.current = 'left';
      }

      if (Math.abs(targetScrollLeft - curScroll) >= 1.5) {
        animateStretchScroll(scrollContainer, targetScrollLeft, 500);
      } else if (customContainer.__stretchScrollAnimId) {
        cancelAnimationFrame(customContainer.__stretchScrollAnimId);
        customContainer.__stretchScrollAnimId = null;
      }
    }

    globalActiveStretchedIndex = myIndex;
  }, [cardInstanceId, onHoverPreviewStart]);

  const closePopout = (immediate = false) => {
    if (isStretchable) return;
    // Do not restart an in-flight collapse animation on duplicate mousemove/mouseleave events
    if (!immediate && popoutCloseTimerRef.current) return;

    if (hoverTimer.current) {
      window.clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
    if (popoutPosterTimerRef.current) {
      window.clearTimeout(popoutPosterTimerRef.current);
      popoutPosterTimerRef.current = null;
    }
    if (inactivityTimer.current) {
      window.clearTimeout(inactivityTimer.current);
      inactivityTimer.current = null;
    }
    if (immersiveCursorTimerRef.current) {
      window.clearTimeout(immersiveCursorTimerRef.current);
      immersiveCursorTimerRef.current = null;
    }
    immersiveLastPointerPosRef.current = null;
    setIsImmersiveCursorHidden(false);
    if (popoutCloseTimerRef.current) {
      window.clearTimeout(popoutCloseTimerRef.current);
      popoutCloseTimerRef.current = null;
    }
    if (popoutEmergeTimerRef.current) {
      window.clearTimeout(popoutEmergeTimerRef.current);
      popoutEmergeTimerRef.current = null;
    }
    if (popoutEmergeRafRef.current.outer) cancelAnimationFrame(popoutEmergeRafRef.current.outer);
    if (popoutEmergeRafRef.current.inner) cancelAnimationFrame(popoutEmergeRafRef.current.inner);
    setIsEmergingPopout(false);

    // Save playback progress before pausing so re-hovering this same card resumes where it left off
    saveCurrentPreviewTime(popoutVideoRef.current);
    setShouldLoadVideo(false);
    setIsVideoPlaying(false);
    setIsPopoutPosterPhase(true);
    if (popoutVideoRef.current) {
      try {
        popoutVideoRef.current.pause();
      } catch {}
    }

    onPopoutViewClose?.();

    if (immediate || !isHovered) {
      isHoveredRef.current = false;
      setIsHovered(false);
      setIsClosingPopout(false);
      setIsEmergingPopout(false);
      setArePreviewOverlaysHidden(false);
      onHoverPreviewEnd?.();
      return;
    }

    // Measure exact live base card coordinates relative to current document-anchored popout position
    let endScale = 0.68;
    let endDx = 0;
    let endDy = 36;
    if (baseCardRef.current) {
      const thumbEl =
        (baseCardRef.current.querySelector('[data-card-thumb="true"]') as HTMLElement) ||
        (baseCardRef.current.querySelector('.aspect-video') as HTMLElement) ||
        baseCardRef.current;
      const thumbRect = thumbEl.getBoundingClientRect();
      const scrollX = typeof window !== 'undefined' ? window.scrollX || window.pageXOffset || 0 : 0;
      const scrollY = typeof window !== 'undefined' ? window.scrollY || window.pageYOffset || 0 : 0;
      const curViewportLeft = popoutFixedPosRef.current.left - scrollX;
      const curViewportTop = popoutFixedPosRef.current.top - scrollY;
      if (thumbRect.width > 10) {
        endScale = Math.max(0.35, Math.min(0.98, thumbRect.width / Math.max(1, popoutWidth)));
        endDx = Math.round(thumbRect.left - curViewportLeft);
        endDy = Math.round(thumbRect.top - curViewportTop);
      }
    }

    // Continuous smooth GPU collapse straight back onto exact base card rectangle (no upward jump, no height snap)
    setIsClosingPopout(true);
    setPopoutMotionStyle({
      transform: `translate3d(${endDx}px, ${endDy}px, 0) scale(${endScale.toFixed(4)})`,
      opacity: 0,
      borderRadius: '10px',
      transition: 'transform 210ms cubic-bezier(0.22, 1, 0.36, 1), opacity 130ms ease-in 75ms, border-radius 180ms ease'
    });

    popoutCloseTimerRef.current = window.setTimeout(() => {
      isHoveredRef.current = false;
      setIsHovered(false);
      setIsClosingPopout(false);
      setIsEmergingPopout(false);
      setIsPopoutPosterPhase(true);
      setShouldLoadVideo(false);
      setIsVideoPlaying(false);
      setArePreviewOverlaysHidden(false);
      onHoverPreviewEnd?.();
      popoutCloseTimerRef.current = null;
    }, 215);
  };

  // When cursor or pointer goes away from base card or popout view, collapse immediately
  useEffect(() => {
    if (!isHovered && !isClosingPopout) return;

    const handleCheckPointerAway = (e: MouseEvent) => {
      if (!isHovered || isClosingPopout) return;

      if (isStretchable) {
        const feedStrip = baseCardRef.current?.closest('[data-feed-strip="true"]');
        const scrollContainer = feedStrip?.querySelector('.overflow-x-auto');
        const containerRect = scrollContainer ? scrollContainer.getBoundingClientRect() : null;
        const el = stretchCardInnerRef.current || baseCardRef.current;
        if (!el) return;
        const cardRect = el.getBoundingClientRect();

        const rowTop = cardRect.top;
        const rowBottom = cardRect.bottom;
        const leftBoundary = containerRect ? containerRect.left : 0;
        const rightBoundary = containerRect ? containerRect.right : window.innerWidth;

        // When user cursor leaves from top of title card, bottom, left side of first, or right side of last title: collapse
        if (
          e.clientY < rowTop ||
          e.clientY > rowBottom ||
          e.clientX < leftBoundary ||
          e.clientX > rightBoundary
        ) {
          cancelStretchHover();
          triggerStretchCollapse(true);
        }
        return;
      }

      const baseEl = baseCardRef.current;
      const popoutEl = popoutRef.current;
      if (!baseEl && !popoutEl) return;

      const baseRect = baseEl?.getBoundingClientRect();
      const popoutRect = popoutEl?.getBoundingClientRect();

      const inBase =
        baseRect &&
        e.clientX >= baseRect.left &&
        e.clientX <= baseRect.right &&
        e.clientY >= baseRect.top &&
        e.clientY <= baseRect.bottom;

      const inPopout =
        popoutRect &&
        e.clientX >= popoutRect.left &&
        e.clientX <= popoutRect.right &&
        e.clientY >= popoutRect.top &&
        e.clientY <= popoutRect.bottom;

      if (!inBase && !inPopout) {
        closePopout();
      }
    };

    window.addEventListener('mousemove', handleCheckPointerAway, { passive: true });
    return () => {
      window.removeEventListener('mousemove', handleCheckPointerAway);
    };
  }, [isHovered, isClosingPopout, isStretchable, cancelStretchHover, triggerStretchCollapse]);

  // Track any scroll direction (vertical + horizontal) instantaneously with zero React-render lag.
  // Popout moves 1:1 with its base card and collapses cleanly when >= 50% crosses left/right/vertical screen edges
  // or when the card scrolls away from the stationary cursor pointer.
  useEffect(() => {
    if (!isHovered && !isClosingPopout && !isCollapsingStretch) return;

    const getScrollContainer = (): HTMLElement | null => {
      if (!baseCardRef.current) return null;
      const direct = baseCardRef.current.closest('.overflow-x-auto') as HTMLElement | null;
      if (direct) return direct;
      const feedStrip = baseCardRef.current.closest('[data-feed-strip="true"]');
      return (feedStrip?.querySelector('.overflow-x-auto') as HTMLElement | null) || null;
    };

    const syncPositionAndCheckCollapse = (checkCollapse: boolean) => {
      if (!baseCardRef.current) return;
      const screenWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const screenHeight = typeof window !== 'undefined' ? window.innerHeight : 720;

      const scrollContainer = getScrollContainer();
      const containerRect = scrollContainer ? scrollContainer.getBoundingClientRect() : null;
      const leftBound = containerRect ? Math.max(0, containerRect.left) : 0;
      const rightBound = containerRect ? Math.min(screenWidth, containerRect.right) : screenWidth;

      if (isStretchable) {
        if (checkCollapse && isHovered && mousePosRef.current && mousePosRef.current.x >= 0 && mousePosRef.current.y >= 0) {
          const { x, y } = mousePosRef.current;
          const cardEl = stretchCardInnerRef.current || baseCardRef.current;
          const sRect = cardEl.getBoundingClientRect();
          if (y < sRect.top || y > sRect.bottom || x < leftBound || x > rightBound) {
            cancelStretchHover();
            triggerStretchCollapse(true);
          }
        }
        return;
      }

      const thumbEl =
        (baseCardRef.current.querySelector('[data-card-thumb="true"]') as HTMLElement) ||
        (baseCardRef.current.querySelector('.aspect-video') as HTMLElement) ||
        baseCardRef.current;
      const thumbRect = thumbEl.getBoundingClientRect();
      const scrollX = typeof window !== 'undefined' ? window.scrollX || window.pageXOffset || 0 : 0;
      const scrollY = typeof window !== 'undefined' ? window.scrollY || window.pageYOffset || 0 : 0;

      // Live viewport coordinates for edge/pointer checks, and document coordinates for 0ms GPU-locked absolute positioning
      const nextViewportTop = thumbRect.top + popoutTopOffsetRef.current;
      const nextViewportLeft = thumbRect.left + popoutLeftOffsetRef.current;
      const nextDocTop = nextViewportTop + scrollY;
      const nextDocLeft = nextViewportLeft + scrollX;

      if (
        Math.abs(popoutFixedPosRef.current.top - nextDocTop) > 0.25 ||
        Math.abs(popoutFixedPosRef.current.left - nextDocLeft) > 0.25
      ) {
        popoutFixedPosRef.current = { top: nextDocTop, left: nextDocLeft };
        if (popoutRef.current) {
          popoutRef.current.style.top = `${nextDocTop}px`;
          popoutRef.current.style.left = `${nextDocLeft}px`;
        }
      }

      if (!checkCollapse || !isHovered || isClosingPopout) return;

      const baseRect = baseCardRef.current.getBoundingClientRect();
      const popRect = popoutRef.current?.getBoundingClientRect();
      const popH =
        popRect?.height ||
        (popoutStyle === 'immersive_fade'
          ? Math.round(popoutWidth * (9 / 16))
          : Math.round((popoutWidth / 454) * 390));

      // 1. 50% Horizontal Edge Collapse & Full Vertical Offscreen Collapse:
      // Keep top/bottom partially visible cards open even when only a small vertical part is showing on screen.
      const screenVisLeft = Math.max(0, nextViewportLeft);
      const screenVisRight = Math.min(screenWidth, nextViewportLeft + popoutWidth);
      const screenVisWidth = Math.max(0, screenVisRight - screenVisLeft);

      const containerVisLeft = Math.max(leftBound, nextViewportLeft);
      const containerVisRight = Math.min(rightBound, nextViewportLeft + popoutWidth);
      const containerVisWidth = Math.max(0, containerVisRight - containerVisLeft);

      const isCompletelyOffscreenVertically = thumbRect.bottom <= 0 || thumbRect.top >= screenHeight;

      if (
        screenVisWidth < popoutWidth * 0.5 ||
        containerVisWidth < popoutWidth * 0.5 ||
        isCompletelyOffscreenVertically
      ) {
        closePopout();
        return;
      }

      // 2. Stationary pointer check on scroll: collapse if popout moves completely off stationary cursor
      if (mousePosRef.current && mousePosRef.current.x >= 0 && mousePosRef.current.y >= 0) {
        const { x, y } = mousePosRef.current;
        const inBase = x >= baseRect.left && x <= baseRect.right && y >= baseRect.top && y <= baseRect.bottom;
        const inProjectedPopout =
          x >= nextViewportLeft &&
          x <= nextViewportLeft + popoutWidth &&
          y >= nextViewportTop &&
          y <= nextViewportTop + popH;
        const inPopout =
          popRect &&
          x >= popRect.left &&
          x <= popRect.right &&
          y >= popRect.top &&
          y <= popRect.bottom;

        if (!inBase && !inProjectedPopout && !inPopout) {
          closePopout();
        }
      }
    };

    const handleScrollEvent = () => {
      syncPositionAndCheckCollapse(true);
    };

    const scrollContainer = getScrollContainer();

    // Forward horizontal wheel/trackpad scroll through the fixed portaled popout to the row beneath it
    let popoutWheelAccum = 0;
    let popoutWheelLastTs = 0;
    let popoutWheelCooldownUntil = 0;
    const handlePopoutWheel = (e: WheelEvent) => {
      if (!scrollContainer || isStretchable || (!isHovered && !isClosingPopout)) return;
      const absX = Math.abs(e.deltaX);
      const absY = Math.abs(e.deltaY);
      const isNaturalHoriz = absX > 0.4 && absX >= absY * 0.75;
      const isShiftHoriz = e.shiftKey && absY > 0.4;
      const horizDelta = isNaturalHoriz
        ? e.deltaX
        : isShiftHoriz
        ? e.deltaY
        : 0;
      if (Math.abs(horizDelta) <= 0.4) return;

      e.preventDefault();
      e.stopPropagation();
      const isFixedMode = scrollContainer.dataset.fixedScrollMode === 'fixed';

      if (isFixedMode) {
        const now = Date.now();
        if (now < popoutWheelCooldownUntil) {
          popoutWheelAccum = 0;
          return;
        }
        if (
          now - popoutWheelLastTs > 260 ||
          (popoutWheelAccum !== 0 && Math.sign(popoutWheelAccum) !== Math.sign(horizDelta))
        ) {
          popoutWheelAccum = 0;
        }
        popoutWheelLastTs = now;
        popoutWheelAccum += horizDelta;

        if (Math.abs(popoutWheelAccum) >= 22) {
          const dir: 'left' | 'right' = popoutWheelAccum > 0 ? 'right' : 'left';
          popoutWheelAccum = 0;
          popoutWheelCooldownUntil = now + 900;
          closePopout();
          scrollContainer.dispatchEvent(
            new CustomEvent('dizi-fixed-feed-step', { detail: { direction: dir } })
          );
        }
        return;
      }

      scrollContainer.dispatchEvent(
        new CustomEvent('dizi-popout-wheel-scroll', { detail: { delta: horizDelta } })
      );

      const maxScroll = Math.max(0, scrollContainer.scrollWidth - scrollContainer.clientWidth);
      if (maxScroll > 0) {
        scrollContainer.scrollLeft = Math.max(
          0,
          Math.min(maxScroll, scrollContainer.scrollLeft + horizDelta)
        );
        syncPositionAndCheckCollapse(true);
        triggerGlobalScroll();
      }
    };

    // Continuous per-frame DOM sync while hovered/closing so smooth scroll, wheel inertia, and row arrows have 0ms lag
    let rafId = 0;
    const rafTick = () => {
      syncPositionAndCheckCollapse(true);
      rafId = window.requestAnimationFrame(rafTick);
    };
    if (!isStretchable) {
      rafId = window.requestAnimationFrame(rafTick);
    }

    const popoutEl = popoutRef.current;
    window.addEventListener('scroll', handleScrollEvent, { passive: true, capture: true });
    if (scrollContainer) {
      scrollContainer.addEventListener('scroll', handleScrollEvent, { passive: true });
    }
    if (popoutEl && !isStretchable) {
      popoutEl.addEventListener('wheel', handlePopoutWheel, { passive: false });
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', handleScrollEvent, { capture: true });
      if (scrollContainer) {
        scrollContainer.removeEventListener('scroll', handleScrollEvent);
      }
      if (popoutEl) {
        popoutEl.removeEventListener('wheel', handlePopoutWheel);
      }
    };
  }, [isHovered, isClosingPopout, isCollapsingStretch, isStretchable, popoutWidth, popoutStyle, triggerStretchCollapse]);

  const handleMouseEnter = (e: React.MouseEvent) => {
    if (isGlobalPageScrolling || isGlobalPreviewBlocked) return;
    mousePosRef.current = { x: e.clientX, y: e.clientY };

    if (!baseCardRef.current) return;

    // Only titles that are ONLY just showing as edges under the left/right navigation badges don't pop out
    if (isOnlyEdgeUnderNavigation()) {
      return;
    }

    if (popoutCloseTimerRef.current) {
      window.clearTimeout(popoutCloseTimerRef.current);
      popoutCloseTimerRef.current = null;
      if (hoverTimer.current) {
        window.clearTimeout(hoverTimer.current);
        hoverTimer.current = null;
      }
      isHoveredRef.current = true;
      setIsClosingPopout(false);
      setIsHovered(true);
      setPopoutMotionStyle({
        transform: 'translate3d(0px, 0px, 0) scale(1)',
        opacity: 1,
        borderRadius: '12px',
        transition: 'transform 310ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease-out'
      });

      // Re-arm preview timer cleanly without scheduling a duplicate popout emergence
      if (popoutPosterTimerRef.current) window.clearTimeout(popoutPosterTimerRef.current);
      if (!disableVideoPreview) {
        setIsPopoutPosterPhase(true);
        setShouldLoadVideo(false);
        setIsVideoPlaying(false);
        popoutPosterTimerRef.current = window.setTimeout(() => {
          setIsPopoutPosterPhase(false);
          setShouldLoadVideo(true);
        }, 600);
      }

      onHoverPreviewStart?.();
      onPopoutViewOpen?.();
      return;
    }

    if (stretchCollapseTimerRef.current) {
      window.clearTimeout(stretchCollapseTimerRef.current);
      stretchCollapseTimerRef.current = null;
      setIsCollapsingStretch(false);
    }

    if (isStretchable) {
      onHoverPreviewStart?.();
      // If this card is already hovered and stretched, keep it as-is
      if (isHovered && !isCollapsingStretch) {
        return;
      }

      // Cancel any other card's pending stretch hover timer
      globalCancelStretchHoverMap.forEach((cancelFn, id) => {
        if (id !== cardInstanceId) {
          cancelFn();
        }
      });

      cancelStretchHover();

      const isSwitchingFromStretched = Boolean(
        globalActiveStretchedCardId && globalActiveStretchedCardId !== cardInstanceId
      );
      const stretchDelay = isSwitchingFromStretched ? 240 : 350;

      stretchHoverTimerRef.current = window.setTimeout(() => {
        stretchHoverTimerRef.current = null;
        executeStretch();
      }, stretchDelay);

      return;
    }

    // If popout is already open for this card, never trigger a second popout animation
    if (isHoveredRef.current && !isClosingPopout) {
      return;
    }

    // Normal feed card: reset to poster phase before opening popout (saved resume time is kept in previewResumeTracker)
    setIsPopoutPosterPhase(true);
    setShouldLoadVideo(false);
    setIsVideoPlaying(false);
    if (popoutVideoRef.current) {
      try {
        popoutVideoRef.current.pause();
      } catch {}
    }

    // Normal feed card: responsive ~320ms hover delay before opening popout view
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => {
      hoverTimer.current = null;
      openPopout();
    }, 320);
  };

  const handleMouseLeave = (e: React.MouseEvent) => {
    if (hoverTimer.current) {
      window.clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }

    if (isStretchable) {
      if (!isHovered) {
        cancelStretchHover();
      }
      const feedStrip = baseCardRef.current?.closest('[data-feed-strip="true"]');
      const scrollContainer = feedStrip?.querySelector('.overflow-x-auto');
      const containerRect = scrollContainer ? scrollContainer.getBoundingClientRect() : null;
      const el = stretchCardInnerRef.current || baseCardRef.current;
      if (el) {
        const cardRect = el.getBoundingClientRect();
        const y = e.clientY;
        const x = e.clientX;
        const leftBoundary = containerRect ? containerRect.left : 0;
        const rightBoundary = containerRect ? containerRect.right : window.innerWidth;

        // When user cursor leaves top, bottom, left side of first, or right side of last title: collapse
        if (
          y < cardRect.top - 4 ||
          y > cardRect.bottom + 4 ||
          x < leftBoundary - 4 ||
          x > rightBoundary + 4
        ) {
          cancelStretchHover();
          triggerStretchCollapse(true);
          return;
        }
        // If moving left or right (into spaces between titles within the row), DO NOT collapse!
        return;
      }
    }

    // Do not close if pointer moved directly onto the portaled popout card
    const related = e.relatedTarget as Node | null;
    if (related && popoutRef.current && popoutRef.current.contains(related)) {
      return;
    }

    closePopout();
  };

  // When user switches tab in browser OR a foreground overlay/PIN/login screen covers cards, stop & collapse immediately
  useEffect(() => {
    const collapseNow = () => {
      if (hoverTimer.current) {
        window.clearTimeout(hoverTimer.current);
        hoverTimer.current = null;
      }
      if (popoutPosterTimerRef.current) {
        window.clearTimeout(popoutPosterTimerRef.current);
        popoutPosterTimerRef.current = null;
      }
      cancelStretchHover();
      if (isStretchable) {
        triggerStretchCollapse(true);
      } else {
        closePopout(true);
      }
    };

    const handleTabSwitch = () => {
      if (document.hidden) {
        collapseNow();
      }
    };
    const handleBlockChange = (blocked: boolean) => {
      if (blocked) {
        collapseNow();
      }
    };
    document.addEventListener('visibilitychange', handleTabSwitch);
    globalPreviewBlockedSubscribers.add(handleBlockChange);
    return () => {
      document.removeEventListener('visibilitychange', handleTabSwitch);
      globalPreviewBlockedSubscribers.delete(handleBlockChange);
    };
  }, [isStretchable, triggerStretchCollapse, cancelStretchHover]);

  const playbackState = useMemo(
    () => resolveShowPlaybackState(show, watchProgress),
    [show, watchProgress]
  );

  const verticalPosterSrc = isMobileDevice
    ? isStretchable || aspectRatio === '9:16'
      ? customPosterUrl ||
        show.mobile1x2PosterUrl ||
        show.mobileTallStretchPosterUrl ||
        show.poster1x2Url ||
        show.poster1x2Urls?.[0] ||
        show.poster9x16Url ||
        show.poster9x16Urls?.[0] ||
        show.posterVerticalUrl ||
        show.posterLandscapeUrl ||
        show.backdropUrl
      : customPosterUrl ||
        show.mobileNormalFeed2x3Url ||
        show.posterVerticalUrl ||
        show.posterUrl ||
        show.posterLandscapeUrl ||
        show.backdropUrl
    : isStretchable || aspectRatio === '9:16'
    ? customPosterUrl ||
      show.stretchableFeedPoster9x16Url ||
      show.poster9x16Url ||
      show.poster9x16Urls?.[0] ||
      show.poster1x2Url ||
      show.posterVerticalUrl ||
      show.posterLandscapeUrl ||
      show.backdropUrl
    : customPosterUrl || show.posterVerticalUrl || show.posterLandscapeUrl || show.backdropUrl;

  const showTallCardPngLogo = isMobileDevice ? Boolean(mobileTallCardShowLogo) : Boolean(desktopTallCardShowLogo);
  const tallCardPngLogoPos = isMobileDevice
    ? mobileTallCardLogoPosition || 'bottom'
    : desktopTallCardLogoPosition || 'bottom';
  const tallCardLogoPosClass =
    tallCardPngLogoPos === 'top'
      ? 'top-3'
      : tallCardPngLogoPos === 'top_center'
      ? 'top-[22%]'
      : tallCardPngLogoPos === 'center'
      ? 'top-1/2 -translate-y-1/2'
      : tallCardPngLogoPos === 'bottom_center'
      ? 'bottom-[22%]'
      : 'bottom-3.5';

  const renderTallCardPngLogoOverlay = () => {
    if (!showTallCardPngLogo) return null;
    return (
      <div
        className={`absolute inset-x-4 sm:inset-x-5 ${tallCardLogoPosClass} z-20 flex justify-center pointer-events-none select-none`}
      >
        <div className="relative w-full aspect-[2.5/1] overflow-visible">
          <ShowTitleLogo
            show={show}
            fillContainer={true}
            align="center"
            isSmall={true}
            fallbackSize="xs"
            noShadow={true}
            className="drop-shadow-[0_2px_10px_rgba(0,0,0,0.48)]"
          />
        </div>
      </div>
    );
  };

  const renderCollapsedStretchableLogoOverlay = () => {
    if (show.stretchCollapsedShowLogo) {
      const sideSpacing = Math.max(0, Number(show.stretchCollapsedLogoSideSpacing ?? 16));
      const anchor = show.stretchCollapsedLogoAnchor || 'bottom';
      const vertSpacing = Number(
        show.stretchCollapsedLogoVerticalSpacing ?? (anchor === 'center' ? 0 : 16)
      );
      const posStyle: React.CSSProperties = {
        left: `${sideSpacing}px`,
        right: `${sideSpacing}px`,
        ...(anchor === 'top'
          ? { top: `${vertSpacing}px` }
          : anchor === 'center'
          ? { top: '50%', transform: `translateY(calc(-50% + ${vertSpacing}px))` }
          : { bottom: `${vertSpacing}px` })
      };
      return (
        <div
          style={posStyle}
          className="absolute z-20 flex justify-center pointer-events-none select-none overflow-visible"
        >
          <div className="relative w-full aspect-[2.5/1] overflow-visible">
            <ShowTitleLogo
              show={show}
              fillContainer={true}
              align="center"
              isSmall={true}
              fallbackSize="xs"
              noShadow={true}
              className={
                show.stretchCollapsedLogoShowShadow
                  ? 'drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)]'
                  : ''
              }
            />
          </div>
        </div>
      );
    }
    return renderTallCardPngLogoOverlay();
  };

  const buildOriginMeta = useCallback((): DetailsOriginMeta => {
    const thumbEl =
      (baseCardRef.current?.querySelector('[data-card-thumb="true"]') as HTMLElement | null) ||
      baseCardRef.current;
    const isPortraitCard = aspectRatio === '2:3' || aspectRatio === '9:16' || isStretchable;
    const isNonNormalCard =
      isStretchable ||
      cardSize === 'special' ||
      aspectRatio === '9:16' ||
      (!isMobileDevice && aspectRatio === '2:3');
    return {
      element: thumbEl,
      sourceFeedType: isNonNormalCard ? 'other' : 'normal',
      posterUrl: isPortraitCard ? verticalPosterSrc : posterLandscapeUrl
    };
  }, [aspectRatio, isStretchable, cardSize, isMobileDevice, verticalPosterSrc, posterLandscapeUrl]);

  const handleCardClick = (e?: React.MouseEvent) => {
    if (isLongPressActiveRef.current) {
      isLongPressActiveRef.current = false;
      return;
    }
    if (e) {
      const target = e.target as HTMLElement;
      if (target.closest('button')) return;
    }
    if (isOnlyEdgeUnderNavigation()) {
      return;
    }
    if (hoverTimer.current) {
      window.clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
    cancelStretchHover();
    onIncrementPoints(show.id);
    const meta = buildOriginMeta();
    const shouldBridgeToMoreInfo = !(isContinueWatching || directPlayOnClick);
    if (shouldBridgeToMoreInfo) {
      bridgePreviewTimeToMoreInfo();
    }
    closePopout(true);
    // Keep Watching & Start from 1st Episode cards directly play on click
    if (isContinueWatching || directPlayOnClick) {
      onPlay(show);
      return;
    }
    // When the user clicks on the feed card or popout view, open More Info (resuming active preview time if any)
    onOpenDetails(show, meta);
  };

  const handlePlayClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onIncrementPoints(show.id);
    closePopout(true);
    onPlay(show);
  };

  const handleWatchlistClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onToggleWatchlist(show.id);
  };

  const handleLikeClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = !isLiked;
    setLocalLiked(next);
    try {
      localStorage.setItem(`dizi_liked_${show.id}`, String(next));
    } catch {}
    onToggleLike?.(show.id);
  };

  const handleInfoClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onIncrementPoints(show.id);
    const meta = buildOriginMeta();
    bridgePreviewTimeToMoreInfo();
    closePopout(true);
    onOpenDetails(show, meta);
  };

  const toggleSound = (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextMuted = !isMuted;
    if (popoutVideoRef.current) {
      popoutVideoRef.current.muted = nextMuted;
    }
    if (stretchVideoRef.current) {
      stretchVideoRef.current.muted = nextMuted;
    }
    if (onToggleGlobalMute) {
      onToggleGlobalMute();
    } else {
      setLocalMuted(nextMuted);
    }
  };

  return (
    /* Base Card in the horizontal list: direct click opens details, long-press opens bottom sheet options on mobile */
    <div
      ref={baseCardRef}
      data-show-card="true"
      tabIndex={0}
      role="button"
      aria-label={`View ${show.title}`}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          sessionStorage.setItem('dizi_focus_play_on_next_tab', 'true');
          onIncrementPoints(show.id);
          if (isContinueWatching || directPlayOnClick) {
            onPlay(show);
          } else {
            bridgePreviewTimeToMoreInfo();
            closePopout(true);
            onOpenDetails(show, buildOriginMeta());
          }
        } else if (e.key === ' ') {
          e.preventDefault();
          if (!disablePopout) openPopout();
        }
      }}
      data-show-id={show.id}
      className={`card-item relative ${cardSize === 'full' ? 'w-full' : 'shrink-0'} select-none py-1 group/item ${
        isStretchable && isHovered ? 'z-[30]' : 'z-[1]'
      } ${
        isPageScrolling
          ? 'cursor-default'
          : isStretchable
          ? isStretchPointerActive
            ? 'cursor-pointer'
            : 'cursor-default'
          : 'cursor-pointer'
      } focus:outline-none focus-visible:outline-none`}
      style={{
        zIndex: isStretchable && isHovered ? 30 : 1
      }}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onClick={handleCardClick}
        onTouchStart={startLongPress}
        onTouchEnd={cancelLongPress}
        onTouchMove={cancelLongPress}
        onContextMenu={(e) => {
          if (onLongPress) {
            e.preventDefault();
            onLongPress(show);
          }
        }}
      >
        <div className={`flex items-center ${cardSize === 'full' ? 'w-full' : ''}`}>
          {/* Top 10 Rank Number if configured (exact silver-gray outline, dark fill, smooth right fade behind card) */}
          {rankNumber !== undefined && (
            <div className="relative -mr-3 sm:-mr-4 md:-mr-5 z-0 pointer-events-none select-none flex items-center">
              <ModernRankNumber
                rank={rankNumber}
                fillColor="#111111"
                strokeColor="#8c8c8c"
                strokeWidth={3.8}
                strokeLinejoin="miter"
                fadeRight={true}
                className={`${
                  rankNumber >= 10
                    ? 'w-[80px] sm:w-[98px] md:w-[122px]'
                    : 'w-[56px] sm:w-[70px] md:w-[88px]'
                } h-[88px] sm:h-[112px] md:h-[138px]`}
              />
            </div>
          )}

          {/* 1. Stretchable Feed Card on Desktop: 4 cards at 100% zoom with edges under navigation badges */}
          {isStretchable ? (
            <div
              ref={stretchCardInnerRef}
              style={{
                marginLeft: '0px',
                width:
                  isHovered
                    ? expandedWidth
                      ? `${expandedWidth}px`
                      : undefined
                    : undefined,
                transition:
                  isHovered
                    ? 'width 500ms cubic-bezier(0.25, 1, 0.5, 1)'
                    : 'none'
              }}
              className={`relative ${
                isPageScrolling
                  ? 'cursor-default'
                  : isStretchPointerActive
                  ? 'cursor-pointer'
                  : 'cursor-default'
              } ${
                isHovered
                  ? 'w-[622px] sm:w-[702px] md:w-[773px] lg:w-[calc(((100vw-112px)/4.05)*2.6667)] max-w-[907px] z-30 shadow-none'
                  : 'w-[235px] sm:w-[265px] md:w-[290px] lg:w-[calc((100vw-112px)/4.05)] max-w-[340px] z-10 shadow-none'
              } h-[350px] sm:h-[395px] md:h-[435px] lg:h-[calc(((100vw-112px)/4.05)*1.5)] max-h-[510px] origin-left rounded-[6px] md:rounded-[10px] overflow-hidden bg-[#181818] border-0 shrink-0`}
              data-card-thumb="true"
            >
              {/* Layer 1: Vertical Poster (strictly unexpanded width, direct hide with NO stretch or zoom-out) */}
              <div className={isHovered ? 'hidden' : 'absolute inset-0'}>
                <MediaImage
                  src={verticalPosterSrc}
                  fallbackTitle={show.title}
                  deferLoad={deferImageLoad}
                  skeletonDelayMs={skeletonDelayMs}
                  onLoad={handlePrimaryMediaReady}
                  onError={() => {
                    setImageError(true);
                    handlePrimaryMediaReady();
                  }}
                  className="w-full h-full object-cover select-none"
                />
                {renderCollapsedStretchableLogoOverlay()}
              </div>

              {/* Layer 2: 16:9 Backdrop media container left-pinned at full expanded dimensions (reveals without moving/zooming) */}
              <div
                className={`absolute inset-0 overflow-hidden bg-black isolate [transform:translateZ(0)] ${
                  isHovered ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
                style={{
                  display: isHovered ? 'block' : 'none'
                }}
              >
                <div
                  style={{
                    width: expandedWidth ? `${expandedWidth}px` : undefined
                  }}
                  className={`absolute left-0 top-0 bottom-0 h-full overflow-hidden ${
                    expandedWidth
                      ? ''
                      : 'w-[622px] sm:w-[702px] md:w-[773px] lg:w-[calc(((100vw-112px)/4.05)*2.6667)] max-w-[907px]'
                  }`}
                >
                  <MediaImage
                    src={show.stretchableFeedBackdropUrl || show.backdropUrl || posterLandscapeUrl}
                    fallbackTitle={show.title}
                    hideFallback={true}
                    deferLoad={!isHovered && deferImageLoad}
                    className={`w-full h-full object-cover object-left transition-opacity duration-200 ${
                      isVideoPlaying ? 'opacity-0 invisible' : 'opacity-100 visible'
                    }`}
                  />
                </div>

                {/* Video preview for stretchable feed: strictly single active preview + overscanned to cover 100% of all edges with zero image bleed */}
                {isStretchable && isHovered && shouldLoadVideo && popoutVideoSrc && (
                  <video
                    ref={stretchVideoRef}
                    data-stretch-preview="true"
                    src={popoutVideoSrc}
                    autoPlay
                    playsInline
                    muted={isMuted}
                    controlsList="nodownload nofullscreen noremoteplayback"
                    disablePictureInPicture
                    onContextMenu={(e) => e.preventDefault()}
                    onLoadedMetadata={() => {
                      applyResumeSeekIfAvailable(stretchVideoRef.current);
                    }}
                    onCanPlay={() => {
                      if (globalActiveStretchedCardId !== cardInstanceId || !isHoveredRef.current) return;
                      const v = stretchVideoRef.current;
                      if (v) {
                        document.querySelectorAll<HTMLVideoElement>('video[data-stretch-preview="true"]').forEach((other) => {
                          if (other !== v && !other.paused) {
                            try { other.pause(); } catch {}
                          }
                        });
                        applyResumeSeekIfAvailable(v);
                        v.muted = isMuted;
                        const p = v.play();
                        if (p !== undefined) {
                          p.catch(() => {
                            v.muted = true;
                            v.play().catch(() => {});
                          });
                        }
                      }
                      setIsVideoPlaying(true);
                    }}
                    onLoadedData={() => {
                      if (globalActiveStretchedCardId !== cardInstanceId || !isHoveredRef.current) return;
                      const v = stretchVideoRef.current;
                      if (v) {
                        applyResumeSeekIfAvailable(v);
                        v.muted = isMuted;
                        const p = v.play();
                        if (p !== undefined) {
                          p.catch(() => {
                            v.muted = true;
                            v.play().catch(() => {});
                          });
                        }
                      }
                      setIsVideoPlaying(true);
                    }}
                    onPlaying={() => {
                      if (globalActiveStretchedCardId !== cardInstanceId || !isHoveredRef.current) {
                        try { stretchVideoRef.current?.pause(); } catch {}
                        return;
                      }
                      notifyPreviewStarted(previewCardKey);
                      setIsVideoPlaying(true);
                    }}
                    onTimeUpdate={() => {
                      const v = stretchVideoRef.current;
                      if (v && !v.paused && v.currentTime > 0.25) {
                        recordCardPreviewTime(previewCardKey, v.currentTime);
                      }
                    }}
                    onEnded={() => {
                      clearCardPreviewTime(previewCardKey);
                      setIsVideoPlaying(false);
                      setShouldLoadVideo(false);
                    }}
                    onError={() => setIsVideoPlaying(false)}
                    className={`absolute -inset-[2px] w-[calc(100%+4px)] h-[calc(100%+4px)] max-w-none max-h-none object-cover object-center scale-[1.02] z-10 transition-opacity duration-300 ${
                      isVideoPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
                    }`}
                  />
                )}

                {/* Subtle, smaller & lighter glare from bottom-left side */}
                <div
                  className="absolute inset-0 pointer-events-none z-10 transition-opacity duration-350 ease-out"
                  style={{
                    opacity: isStretchContentVisible ? 1 : 0,
                    background:
                      'radial-gradient(ellipse 52% 45% at 0% 100%, rgba(0,0,0,0.52) 0%, rgba(0,0,0,0.22) 40%, rgba(0,0,0,0.04) 70%, transparent 90%)'
                  }}
                />

                {/* Bottom-left Content: 3 individual staggered rows sliding up smoothly when ~90% stretched */}
                <div className="absolute left-3.5 bottom-3.5 right-14 z-20 flex flex-col items-start select-none">
                  {/* 1. Fixed Netflix 2.5:1 Title Logo overlay (reduced 10%) */}
                  <div
                    style={{
                      width: expandedWidth
                        ? `${Math.max(72, Math.round((expandedWidth * 0.4 - 10) * 0.9))}px`
                        : 'calc(36% - 9px)',
                      opacity: isStretchContentVisible ? 1 : 0,
                      transform: isStretchContentVisible ? 'translate3d(0, 0px, 0)' : 'translate3d(0, 10px, 0)',
                      transition: 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1) 0ms, opacity 280ms ease-out 0ms'
                    }}
                    className="relative aspect-[2.5/1] overflow-hidden shrink-0 mb-2 pointer-events-none"
                  >
                    <ShowTitleLogo show={show} fillContainer={true} align="left" className="drop-shadow-md" />
                  </div>

                  {/* 2. Action Buttons: Play / Resume / Next Episode + Add to List */}
                  <div
                    style={{
                      opacity: isStretchContentVisible ? 1 : 0,
                      transform: isStretchContentVisible ? 'translate3d(0, 0px, 0)' : 'translate3d(0, 10px, 0)',
                      transition: isStretchContentVisible
                        ? 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1) 65ms, opacity 280ms ease-out 65ms'
                        : 'transform 160ms ease-out 0ms, opacity 140ms ease-out 0ms'
                    }}
                    className={`flex items-center gap-2 ${isStretchContentVisible ? 'pointer-events-auto' : 'pointer-events-none'}`}
                  >
                    <button
                      onClick={handlePlayClick}
                      className="relative px-4 py-1.5 sm:px-5 sm:py-2 rounded-full bg-white hover:bg-white/90 text-black font-bold text-xs sm:text-sm flex items-center gap-0.5 shadow-md cursor-pointer tracking-wide transition-colors overflow-hidden select-none"
                      aria-label={playbackState.fullButtonText}
                    >
                      <svg className="w-4 h-4 sm:w-4.5 sm:h-4.5 shrink-0 fill-current" viewBox="0 0 24 24">
                        <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
                      </svg>
                      <span className="whitespace-nowrap">{playbackState.fullButtonText}</span>

                      {/* Edge-to-edge bottom progress bar clipped cleanly by pill corners, with visible-span progress mapping */}
                      {playbackState.mode === 'resume' && playbackState.progressPercent > 0 && (
                        <div className="absolute bottom-0 inset-x-0 h-[3px] bg-black/20 overflow-hidden pointer-events-none">
                          <div
                            className="h-full bg-[#e50914] rounded-r-full"
                            style={{
                              width:
                                playbackState.progressPercent >= 100
                                  ? '100%'
                                  : `calc(12px + (100% - 24px) * ${(Math.min(100, Math.max(0, playbackState.progressPercent)) / 100).toFixed(4)})`
                            }}
                          />
                        </div>
                      )}
                    </button>
                    <button
                      onClick={handleWatchlistClick}
                      className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-black/30 hover:bg-black/45 text-white border border-white/25 flex items-center justify-center shadow-md cursor-pointer transition-colors"
                      aria-label="Watchlist"
                    >
                      {isInWatchlist ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : <Plus className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {/* 3. Info Row: maturity rating, genre, duration/seasons, year */}
                  <div
                    style={{
                      opacity: isStretchContentVisible ? 1 : 0,
                      transform: isStretchContentVisible ? 'translate3d(0, 0px, 0)' : 'translate3d(0, 10px, 0)',
                      transition: isStretchContentVisible
                        ? 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1) 130ms, opacity 280ms ease-out 130ms'
                        : 'transform 160ms ease-out 0ms, opacity 140ms ease-out 0ms'
                    }}
                    className="flex flex-wrap items-center gap-1.5 text-[10px] sm:text-[11px] font-semibold text-white/90 mt-2"
                  >
                    <span className="px-1 py-0.5 rounded border border-white/40 text-[9px] font-bold text-white uppercase leading-none">
                      {show.maturityRating}
                    </span>
                    <span>{show.genres[0] || 'Drama'}</span>
                    <span className="text-white/60 font-bold">•</span>
                    <span>{show.durationOrSeasons}</span>
                    <span className="text-white/60 font-bold">•</span>
                    <span className="text-zinc-400">{show.releaseYear.split('-')[0]}</span>
                  </div>
                </div>

                {/* Bottom right mute button in stretchable feed (low opacity background) */}
                {isStretchable && isHovered && isVideoPlaying && shouldLoadVideo && (
                  <button
                    onClick={toggleSound}
                    onPointerDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                    className="absolute bottom-3.5 right-3.5 z-30 before:content-[''] before:absolute before:-inset-3 w-8 h-8 rounded-full bg-black/25 hover:bg-black/40 text-white border-0 flex items-center justify-center cursor-pointer transition-colors shadow-md"
                    aria-label="Toggle mute"
                  >
                    {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                )}
              </div>

              {/* Top 10 badge */}
              {showTop10Badge && (
                <div
                  className={`absolute top-0 left-0 z-30 pointer-events-none transition-opacity duration-300 ${
                    isHovered ? 'opacity-0' : 'opacity-100'
                  }`}
                >
                  <div className="bg-[#e50914] text-white w-6 pt-0.5 pb-0.5 rounded-br-[4px] shadow-md flex flex-col items-center justify-center leading-none select-none">
                    <span className="text-[7.5px] font-black uppercase tracking-tight font-sans">TOP</span>
                    <span className="text-[12px] font-black leading-none font-sans mt-0.5">10</span>
                  </div>
                </div>
              )}
            </div>
          ) : aspectRatio === '9:16' ? (
            /* Feed Card in 1:2 aspect ratio (turns into 16:9 on short mobile landscape screens) */
            <div
              data-card-thumb="true"
              className={`relative z-10 ${
                isShortLandscapeMobile
                  ? 'w-[210px] aspect-video'
                  : 'w-[calc((100vw_-_24px)_*_1.5_/_3.22_+_4px)] sm:w-[185px] md:w-[218px] aspect-[1/2]'
              } rounded-[6px] overflow-hidden bg-[#181818] border-0 shadow-none transition-all duration-300`}
            >
              <MediaImage
                src={isShortLandscapeMobile ? (posterLandscapeUrl || verticalPosterSrc) : verticalPosterSrc}
                fallbackTitle={show.title}
                deferLoad={deferImageLoad}
                skeletonDelayMs={skeletonDelayMs}
                onLoad={handlePrimaryMediaReady}
                onError={() => {
                  setImageError(true);
                  handlePrimaryMediaReady();
                }}
                className="w-full h-full object-cover"
              />
              {!isShortLandscapeMobile && renderTallCardPngLogoOverlay()}
              {showTop10Badge && (
                <div className="absolute top-0 left-0 z-10 pointer-events-none">
                  <div className="bg-[#e50914] text-white w-6 pt-0.5 pb-0.5 rounded-br-[4px] shadow-md flex flex-col items-center justify-center leading-none select-none">
                    <span className="text-[7.5px] font-black uppercase tracking-tight font-sans">TOP</span>
                    <span className="text-[12px] font-black leading-none font-sans mt-0.5">10</span>
                  </div>
                </div>
              )}
            </div>
          ) : aspectRatio === '2:3' ? (
            /* 2. Feed Card in 2:3 aspect ratio:
               - Mobile Portrait + Bigger Cards: 2 full cards + edge of 3rd
               - Mobile Landscape: ALWAYS compact/smaller regardless of Bigger Cards
               - Default Mobile Portrait: 3 full cards + edge of 4th
            */
            <div data-card-thumb="true" className={`relative z-10 ${
              isCompactLandscapeMobile
                ? 'w-[126px]'
                : effectiveBiggerCards
                ? 'w-[calc((100vw-24px)/2.18)]'
                : 'w-[calc((100vw-24px)/3.22)] sm:w-[155px] md:w-[185px]'
            } aspect-[2/3] rounded-[6px] overflow-hidden bg-[#181818] border-0 ${
              rankNumber !== undefined ? 'shadow-[-14px_0_26px_rgba(0,0,0,0.9)]' : 'shadow-none'
            } transition-all duration-300`}>
              <MediaImage
                src={verticalPosterSrc}
                fallbackTitle={show.title}
                deferLoad={deferImageLoad}
                skeletonDelayMs={skeletonDelayMs}
                onLoad={handlePrimaryMediaReady}
                onError={() => {
                  setImageError(true);
                  handlePrimaryMediaReady();
                }}
                className="w-full h-full object-cover"
              />
              {/* No text over feed posters as specified */}
              {showTop10Badge && (
                <div className="absolute top-0 left-0 z-10 pointer-events-none">
                  <div className="bg-[#e50914] text-white w-6 pt-0.5 pb-0.5 rounded-br-[4px] shadow-md flex flex-col items-center justify-center leading-none select-none">
                    <span className="text-[7.5px] font-black uppercase tracking-tight font-sans">TOP</span>
                    <span className="text-[12px] font-black leading-none font-sans mt-0.5">10</span>
                  </div>
                </div>
              )}
            </div>
          ) : isWatchlistLandscape ? (
            /* My List in Mobile layout (fallback landscape if explicitly requested) */
            <div className={`relative ${isCompactLandscapeMobile ? 'w-[210px]' : 'w-[calc((100vw-24px)/2.18)] sm:w-[260px] md:w-[290px]'} flex flex-col shrink-0`}>
              <div data-card-thumb="true" className="relative w-full aspect-video rounded-[7px] sm:rounded-[6px] md:rounded-[10px] overflow-hidden bg-[#111] sm:bg-[#181818] border-0 shadow-none transition-all duration-300">
                <MediaImage
                  src={posterLandscapeUrl}
                  fallbackTitle={show.title}
                  deferLoad={deferImageLoad}
                  skeletonDelayMs={skeletonDelayMs}
                  onLoad={handlePrimaryMediaReady}
                  onError={() => {
                    setImageError(true);
                    handlePrimaryMediaReady();
                  }}
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          ) : isContinueWatching ? (
            /* 3. Keep Watching:
               - On Mobile Portrait: 2 full cards + edge of 3rd
               - On Mobile Landscape: compact smaller cards
               - On Desktop & Tablet: standard 16:9 width
            */
            <div className={`relative ${
              isCompactLandscapeMobile
                ? 'w-[210px]'
                : 'w-[calc((100vw_-_24px)_*_1.5_/_3.22_+_4px)] sm:w-[265px] md:w-[290px] lg:w-[calc((100vw-112px)/4.05)] max-w-[340px]'
            } flex flex-col shrink-0`}>
              <div data-card-thumb="true" className="relative w-full aspect-video rounded-[7px] sm:rounded-[6px] md:rounded-[10px] overflow-hidden bg-[#111] sm:bg-[#181818] border-0 shadow-none transition-all duration-300">
                <MediaImage
                  src={posterLandscapeUrl}
                  fallbackTitle={show.title}
                  deferLoad={deferImageLoad}
                  skeletonDelayMs={skeletonDelayMs}
                  onLoad={handlePrimaryMediaReady}
                  onError={() => {
                    setImageError(true);
                    handlePrimaryMediaReady();
                  }}
                  className="w-full h-full object-cover"
                />
                {/* Progress bar inside card at bottom (0% empty track for Start now / next episode) */}
                {watchProgress && (watchProgress.progressPercent > 0 || playbackState.mode === 'next_episode') && (
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-zinc-600/70 overflow-hidden z-20 pointer-events-none">
                    <div
                      className="h-full bg-white transition-all duration-300"
                      style={{
                        width: `${
                          playbackState.mode === 'next_episode'
                            ? 0
                            : Math.min(100, Math.max(0, watchProgress.progressPercent))
                        }%`
                      }}
                    />
                  </div>
                )}
              </div>

              {/* Mobile layout beneath card: S1 E1 / E1 + time left (or "Start now" when >=90% watched of previous episode) */}
              <div className="sm:hidden flex items-center justify-between pt-1.5 px-0.5 select-none">
                <div className="flex items-center gap-2 min-w-0">
                  {(show.type === 'series' || (show.seasons && show.seasons.length > 0)) && (
                    <span className="font-bold text-white text-[13px] tracking-tight shrink-0">
                      {playbackState.compactTag}
                    </span>
                  )}
                  {playbackState.mode === 'next_episode' ? (
                    <span className="text-zinc-300 font-normal text-[13px] truncate">
                      Start now
                    </span>
                  ) : (
                    <span className="text-zinc-400 font-normal text-[13px] truncate">
                      {watchProgress?.duration && watchProgress?.currentTime !== undefined && watchProgress.duration > watchProgress.currentTime
                        ? formatProgressTime(watchProgress.currentTime, watchProgress.duration)
                        : '24m left'}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onLongPress) {
                      onLongPress(show);
                    }
                  }}
                  className="p-1 -mr-1 text-zinc-400 hover:text-white transition-colors cursor-pointer shrink-0"
                  aria-label="More options"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            /* 4. Default Desktop Card: 16:9 aspect ratio */
            <div className={`relative z-10 flex flex-col ${
              cardSize === 'full' || cardSize === 'special'
                ? 'w-full'
                : isCompactLandscapeMobile
                ? 'w-[210px]'
                : cardSize === 'small'
                ? 'w-[calc((100vw-20px)/2.12)] sm:w-[245px] md:w-[270px] lg:w-[calc((100vw-112px)/4.05)] max-w-[340px]'
                : 'w-[calc((100vw-20px)/2.12)] sm:w-[265px] md:w-[290px] lg:w-[calc((100vw-112px)/4.05)] max-w-[340px]'
            }`}>
              <div data-card-thumb="true" className="relative w-full aspect-video rounded-[6px] md:rounded-[10px] overflow-hidden bg-[#181818] border-0 shadow-none group-focus-visible/item:ring-2 group-focus-visible/item:ring-red-600 group-focus-visible/item:ring-offset-2 group-focus-visible/item:ring-offset-[#141414] transition-all duration-300">
                <MediaImage
                  src={posterLandscapeUrl}
                  fallbackTitle={episodeTitle || show.title}
                  hideFallback={showOverlayLogoOnCard}
                  deferLoad={deferImageLoad}
                  skeletonDelayMs={skeletonDelayMs}
                  onLoad={handlePrimaryMediaReady}
                  onError={() => {
                    setImageError(true);
                    handlePrimaryMediaReady();
                  }}
                  className="w-full h-full object-cover"
                />

                {/* Optional Episode 1 Card Overlay (Logo + Duration chip) */}
                {showOverlayLogoOnCard && (
                  <>
                    <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 via-black/30 to-transparent pointer-events-none z-10" />
                    <div className="absolute bottom-1.5 left-2 z-20 pointer-events-none w-[40%] aspect-[2.5/1] overflow-hidden flex items-end">
                      <ShowTitleLogo show={show} isSmall={true} fillContainer={true} align="left" fallbackSize="xs" />
                    </div>
                    {durationChip && (
                      <div className="absolute bottom-2 right-2 z-20 text-white text-[13px] font-semibold tracking-tight leading-none pointer-events-none drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
                        {durationChip}
                      </div>
                    )}
                  </>
                )}

                {/* Red TOP 10 Badge on poster (Left side, Netflix red, stacked TOP 10) */}
                {showTop10Badge && (
                  <div className="absolute top-0 left-0 z-10 pointer-events-none">
                    <div className="bg-[#e50914] text-white w-7 pt-1 pb-1 rounded-br-[4px] shadow-md flex flex-col items-center justify-center leading-none select-none">
                      <span className="text-[8.5px] font-black uppercase tracking-tight font-sans">TOP</span>
                      <span className="text-[14px] font-black leading-none font-sans mt-0.5">10</span>
                    </div>
                  </div>
                )}
              </div>

              {episodeTitle && (
                <div className="mt-2 px-0.5">
                  <h4 className="text-white font-bold text-sm leading-snug truncate group-hover/item:text-white/90">
                    {episodeTitle}
                  </h4>
                  {episodeSublabel && (
                    <p className="text-zinc-400 text-xs font-medium mt-0.5 truncate">
                      {episodeSublabel}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 
          EXPANDED PREVIEW CARD (Portaled to document.body at position: absolute z-[120]):
          Moves in 100% GPU-composited lockstep with vertical scroll (zero vertical lag) and floats cleanly over Top Navbar.
          Supports 'classic', 'overlay_red', and 'immersive_fade' styles.
        */}
        {!disablePopout && (isHovered || isClosingPopout) && typeof document !== 'undefined' && createPortal(
          <div
            ref={popoutRef}
            onMouseMove={(e) => {
              const prev = immersiveLastPointerPosRef.current;
              const moved =
                !prev ||
                Math.abs(e.clientX - prev.x) > 1 ||
                Math.abs(e.clientY - prev.y) > 1;
              immersiveLastPointerPosRef.current = { x: e.clientX, y: e.clientY };
              if (moved) {
                if (immersiveCursorTimerRef.current) {
                  window.clearTimeout(immersiveCursorTimerRef.current);
                  immersiveCursorTimerRef.current = null;
                }
                if (isImmersiveCursorHidden) {
                  setIsImmersiveCursorHidden(false);
                }
                resetInactivityTimer();
              }
            }}
            onClick={handleCardClick}
            className={`preview-popup absolute z-[120] overflow-hidden outline-none select-none origin-top-left isolate ${
              popoutStyle === 'immersive_fade' && isImmersiveCursorHidden
                ? 'cursor-none [&_*]:!cursor-none'
                : 'cursor-pointer'
            } ${
              isClosingPopout ? 'pointer-events-none' : 'pointer-events-auto'
            } ${
              popoutStyle === 'overlay_red'
                ? 'bg-[#0b0b0d] border-0 shadow-[0_14px_38px_rgba(0,0,0,0.82)]'
                : popoutStyle === 'immersive_fade'
                ? 'bg-black border-0 shadow-[0_14px_38px_rgba(0,0,0,0.82)]'
                : 'bg-[#181818] border-0 shadow-[0_8px_20px_rgba(0,0,0,0.32),0_2px_6px_rgba(0,0,0,0.2)]'
            }`}
            style={{
              zIndex: 120,
              top: `${popoutFixedPosRef.current.top}px`,
              left: `${popoutFixedPosRef.current.left}px`,
              width: `${popoutWidth}px`,
              transformOrigin: '0 0',
              transform: popoutMotionStyle.transform,
              opacity: popoutMotionStyle.opacity,
              borderRadius: popoutMotionStyle.borderRadius,
              transition: popoutMotionStyle.transition,
              willChange: 'transform, opacity'
            }}
          >
            {/* Top Preview: Edge-to-edge fill with slight overscan so poster never peeks around rounded corners */}
            <div
              className={`relative aspect-video w-full bg-black overflow-hidden border-0 isolate [transform:translateZ(0)] ${
                isEmergingPopout || isClosingPopout || popoutStyle === 'immersive_fade'
                  ? 'rounded-xl'
                  : 'rounded-t-xl rounded-b-none'
              }`}
            >
              <MediaImage
                src={posterLandscapeUrl}
                fallbackTitle={episodeTitle || show.title}
                hideFallback={popoutStyle !== 'classic' || (!isPopoutPosterPhase && isVideoPlaying)}
                onError={() => setImageError(true)}
                className={`w-full h-full object-cover scale-[1.01] border-0 transition-opacity duration-300 ${
                  !isPopoutPosterPhase && isVideoPlaying ? 'opacity-0 invisible' : 'opacity-100 visible'
                }`}
              />

              {/* Video preview (skipped when disableVideoPreview is enabled) */}
              {!disableVideoPreview && shouldLoadVideo && popoutVideoSrc && (
                <video
                  ref={popoutVideoRef}
                  src={popoutVideoSrc}
                  autoPlay
                  muted={isMuted}
                  playsInline
                  controlsList="nodownload nofullscreen noremoteplayback"
                  disablePictureInPicture
                  onContextMenu={(e) => e.preventDefault()}
                  onLoadedMetadata={() => {
                    applyResumeSeekIfAvailable(popoutVideoRef.current);
                  }}
                  onCanPlay={() => {
                    const v = popoutVideoRef.current;
                    if (v) {
                      applyResumeSeekIfAvailable(v);
                      v.muted = isMuted;
                      const p = v.play();
                      if (p !== undefined) {
                        p.catch(() => {
                          v.muted = true;
                          v.play().catch(() => {});
                        });
                      }
                    }
                    setIsVideoPlaying(true);
                  }}
                  onLoadedData={() => {
                    const v = popoutVideoRef.current;
                    if (v) {
                      applyResumeSeekIfAvailable(v);
                      v.muted = isMuted;
                      const p = v.play();
                      if (p !== undefined) {
                        p.catch(() => {
                          v.muted = true;
                          v.play().catch(() => {});
                        });
                      }
                    }
                    setIsVideoPlaying(true);
                  }}
                  onPlaying={() => {
                    notifyPreviewStarted(previewCardKey);
                    setIsVideoPlaying(true);
                  }}
                  onTimeUpdate={() => {
                    const v = popoutVideoRef.current;
                    if (v && !v.paused && v.currentTime > 0.25) {
                      recordCardPreviewTime(previewCardKey, v.currentTime);
                    }
                  }}
                  onEnded={() => {
                    clearCardPreviewTime(previewCardKey);
                    setIsVideoPlaying(false);
                    setShouldLoadVideo(false);
                    setIsPopoutPosterPhase(true);
                  }}
                  onError={() => setIsVideoPlaying(false)}
                  className={`absolute inset-0 w-full h-full max-w-none max-h-none object-cover object-center scale-[1.03] border-0 z-10 transition-opacity duration-300 ${
                    !isPopoutPosterPhase && isVideoPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
                  }`}
                />
              )}

              {/* Classic Style Top-10 Badge & Classic Video Overlays */}
              {popoutStyle === 'classic' && (
                <>
                  {!isPreviewActivelyPlaying && showTop10Badge && (
                    <div className="absolute top-0 left-0 z-10 pointer-events-none">
                      <div className="bg-[#e50914] text-white w-7.5 pt-1.5 pb-1 rounded-br-[4px] shadow-md flex flex-col items-center justify-center leading-none select-none">
                        <span className="text-[9px] font-black uppercase tracking-tight font-sans">TOP</span>
                        <span className="text-[15px] font-black leading-none font-sans mt-0.5">10</span>
                      </div>
                    </div>
                  )}

                  {(isPreviewActivelyPlaying || showOverlayLogoOnCard) && !isClosingPopout && (
                    <div
                      className={`absolute inset-0 pointer-events-none z-10 transition-opacity duration-300 ${
                        isPreviewActivelyPlaying && arePreviewOverlaysHidden ? 'opacity-0' : 'opacity-100'
                      }`}
                      style={{
                        background: 'radial-gradient(ellipse 65% 55% at 0% 100%, rgba(0,0,0,0.5) 0%, rgba(0,0,0,0.18) 35%, rgba(0,0,0,0.02) 65%, transparent 80%)'
                      }}
                    />
                  )}

                  {isPreviewActivelyPlaying && show.sourceWatermarkUrl && !isClosingPopout && (
                    <div
                      className={`absolute top-2.5 right-3 z-20 pointer-events-none transition-opacity duration-300 ${
                        arePreviewOverlaysHidden ? 'opacity-0' : 'opacity-100'
                      }`}
                    >
                      <img
                        src={show.sourceWatermarkUrl}
                        alt="Source Watermark"
                        referrerPolicy="no-referrer"
                        className="max-h-6 sm:max-h-7.5 w-auto object-contain opacity-85 drop-shadow select-none"
                      />
                    </div>
                  )}

                  {(isPreviewActivelyPlaying || showOverlayLogoOnCard) && !isClosingPopout && (
                    <div
                      style={{ width: `${Math.round(popoutWidth * 0.4)}px` }}
                      className={`absolute bottom-2.5 left-3 z-20 pointer-events-none transition-opacity duration-300 aspect-[2.5/1] overflow-hidden flex items-end ${
                        isPreviewActivelyPlaying && arePreviewOverlaysHidden ? 'opacity-0' : 'opacity-100'
                      }`}
                    >
                      <ShowTitleLogo show={show} isSmall={true} fillContainer={true} align="left" noShadow={true} fallbackSize="xs" />
                    </div>
                  )}

                  {isPreviewActivelyPlaying && (
                    <button
                      onClick={toggleSound}
                      onPointerDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      className={`absolute bottom-2.5 right-2.5 before:content-[''] before:absolute before:-inset-3 w-7.5 h-7.5 rounded-full bg-black/25 hover:bg-black/40 text-white border-0 flex items-center justify-center transition-all duration-300 cursor-pointer z-20 shadow-md ${
                        arePreviewOverlaysHidden ? 'opacity-0 pointer-events-none' : 'opacity-100 pointer-events-auto'
                      }`}
                      aria-label="Toggle sound"
                    >
                      {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </>
              )}

              {/* Style 1: Modern Style ('overlay_red') — borderless, no top-left badge, mute ONLY when preview plays */}
              {popoutStyle === 'overlay_red' && !isClosingPopout && (
                <>
                  {/* Top-Right Source Watermark + Mute Toggle ONLY while preview video is actively playing */}
                  <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
                    {show.sourceWatermarkUrl && (
                      <img
                        src={show.sourceWatermarkUrl}
                        alt="Source"
                        referrerPolicy="no-referrer"
                        className="max-h-7 w-auto object-contain drop-shadow pointer-events-none"
                      />
                    )}
                    {isPreviewActivelyPlaying && (
                      <button
                        onClick={toggleSound}
                        onPointerDown={(e) => e.stopPropagation()}
                        onTouchStart={(e) => e.stopPropagation()}
                        className="relative before:content-[''] before:absolute before:-inset-3 w-7.5 h-7.5 rounded-full bg-black/25 hover:bg-black/40 text-white border-0 flex items-center justify-center cursor-pointer transition-colors shadow-md"
                        aria-label="Toggle sound"
                      >
                        {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>

                  {/* Smooth bottom dark merge into #0b0b0d card body */}
                  <div
                    className="absolute inset-x-0 bottom-0 h-24 pointer-events-none z-10"
                    style={{
                      background: 'linear-gradient(to top, #0b0b0d 0%, rgba(11,11,13,0.75) 45%, transparent 100%)'
                    }}
                  />
                </>
              )}

              {/* Style 2: Immersive Fade ('immersive_fade') — Pure 16:9 container ONLY, 3 dot-separated info items (or S/E + time left for Keep Watching), sharp Play, hover button scale */}
              {popoutStyle === 'immersive_fade' && !isClosingPopout && (() => {
                const isImmersiveStarted = disableVideoPreview || !popoutVideoSrc ? true : isPreviewActivelyPlaying;
                const isImmersiveIdle = arePreviewOverlaysHidden && isPreviewActivelyPlaying;
                const hasCommonGlare = isImmersiveStarted && !isImmersiveIdle;
                const hasLogoOnlyGlare = isImmersiveStarted && isImmersiveIdle;
                const showButtonShadow = !hasCommonGlare;

                const isKeepWatchingCard = isContinueWatching && Boolean(watchProgress);
                let keepWatchingTimeLeft = '';
                if (isKeepWatchingCard && watchProgress) {
                  if (watchProgress.duration && watchProgress.duration > (watchProgress.currentTime || 0)) {
                    const remSec = Math.max(0, Math.floor(watchProgress.duration - (watchProgress.currentTime || 0)));
                    const remTotalMins = Math.max(1, Math.round(remSec / 60));
                    const remH = Math.floor(remTotalMins / 60);
                    const remM = remTotalMins % 60;
                    keepWatchingTimeLeft = remH > 0 ? (remM > 0 ? `${remH}h ${remM}m left` : `${remH}h left`) : `${remM}m left`;
                  } else {
                    keepWatchingTimeLeft = '24m left';
                  }
                }
                const isSeriesShow = show.type === 'series' || Boolean(show.seasons && show.seasons.length > 0);

                return (
                  <>
                    {/* Taller Smooth Common Bottom Glare: seamlessly feathers upward without any heavy divider line; slides down on 5s idle */}
                    <div
                      className="absolute inset-x-0 bottom-0 h-[40%] pointer-events-none z-10 transition-all duration-500 ease-out"
                      style={{
                        background:
                          'linear-gradient(to top, rgba(0,0,0,0.56) 0%, rgba(0,0,0,0.36) 26%, rgba(0,0,0,0.16) 52%, rgba(0,0,0,0.04) 78%, transparent 100%)',
                        opacity: hasCommonGlare ? 1 : 0,
                        transform: isImmersiveIdle ? 'translate3d(0, 100%, 0)' : 'translate3d(0, 0, 0)'
                      }}
                    />

                    {/* Individual PNG Logo Glare during 5s inactivity: matches split (classic) popout model glare */}
                    <div
                      className="absolute inset-0 pointer-events-none z-10 transition-opacity duration-500 ease-out"
                      style={{
                        background:
                          'radial-gradient(ellipse 65% 55% at 0% 100%, rgba(0,0,0,0.5) 0%, rgba(0,0,0,0.18) 35%, rgba(0,0,0,0.02) 65%, transparent 80%)',
                        opacity: hasLogoOnlyGlare ? 1 : 0
                      }}
                    />

                    {/* Top-Right Low-Opacity Mute Button (hides after 5s inactivity during playback) */}
                    {isPreviewActivelyPlaying && (
                      <button
                        onClick={toggleSound}
                        onPointerDown={(e) => e.stopPropagation()}
                        onTouchStart={(e) => e.stopPropagation()}
                        className={`absolute top-3 right-3 z-20 before:content-[''] before:absolute before:-inset-3 w-8 h-8 rounded-full bg-black/25 hover:bg-black/40 text-white border-0 flex items-center justify-center cursor-pointer transition-all duration-300 shadow-md ${
                          isImmersiveIdle ? 'opacity-0 pointer-events-none' : 'opacity-100 pointer-events-auto'
                        }`}
                        aria-label="Toggle sound"
                      >
                        {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                    )}

                    {/* Bottom overlay: Left Logo + Keep Watching S/E & time left OR 3 compact dot-separated items; logo stays visible when idle while info/buttons slide down */}
                    <div className="absolute inset-x-0 bottom-2.5 px-3.5 z-20 flex items-end justify-between gap-2">
                      <div className="flex flex-col items-start min-w-0 pointer-events-none">
                        <div
                          className="relative aspect-[2.5/1] overflow-hidden shrink-0 flex items-end transition-all duration-400 ease-out"
                          style={{
                            width: `${Math.round(popoutWidth * 0.4)}px`,
                            opacity: isImmersiveStarted ? 1 : 0,
                            transform: isImmersiveIdle ? 'translate3d(0, 16px, 0)' : 'translate3d(0, 0, 0)'
                          }}
                        >
                          <ShowTitleLogo show={show} isSmall={true} fillContainer={true} align="left" noShadow={true} fallbackSize="xs" />
                        </div>

                        {isKeepWatchingCard ? (
                          <div
                            className="flex items-center gap-2 text-[11.5px] text-white/95 font-medium mt-1 transition-all duration-300 ease-out"
                            style={{
                              opacity: hasCommonGlare ? 1 : 0,
                              transform: isImmersiveIdle ? 'translate3d(0, 18px, 0)' : 'translate3d(0, 0, 0)'
                            }}
                          >
                            {isSeriesShow && (
                              <span className="font-bold text-white shrink-0">
                                {playbackState.compactTag}
                              </span>
                            )}
                            {playbackState.mode === 'next_episode' ? (
                              playbackState.episodeTitle ? (
                                <span className="text-white/90 truncate">{playbackState.episodeTitle}</span>
                              ) : null
                            ) : (
                              <span className="text-white/90">{keepWatchingTimeLeft}</span>
                            )}
                          </div>
                        ) : (
                          /* Strictly 3 items (1. Genre • 2. Year • 3. Season/Episode) separated by smaller divider dots */
                          <div
                            className="flex items-center gap-1.5 text-[11.5px] text-white/95 font-medium mt-1 transition-all duration-300 ease-out"
                            style={{
                              opacity: hasCommonGlare ? 1 : 0,
                              transform: isImmersiveIdle ? 'translate3d(0, 18px, 0)' : 'translate3d(0, 0, 0)'
                            }}
                          >
                            <span>{show.genres?.[0] || 'Drama'}</span>
                            <span className="inline-block w-1 h-1 rounded-full bg-white/55 shrink-0" />
                            <span>{(show.releaseYear || '').split('-')[0] || '2025'}</span>
                            {(durationChip || show.durationOrSeasons) && (
                              <>
                                <span className="inline-block w-1 h-1 rounded-full bg-white/55 shrink-0" />
                                <span>{durationChip || show.durationOrSeasons}</span>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Transparent icon-only Play (sharp edges), Add to List, Like buttons in bottom-right:
                          slight shadow when poster shows (hover start or preview ended), NO shadow when common glare is shown */}
                      <div
                        className={`flex items-center gap-1.5 shrink-0 transition-all duration-500 ease-out ${
                          isImmersiveIdle ? 'pointer-events-none' : 'pointer-events-auto'
                        } ${showButtonShadow ? 'drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]' : ''}`}
                        style={{
                          opacity: isImmersiveIdle ? 0 : 1,
                          transform: isImmersiveIdle ? 'translate3d(0, 18px, 0)' : 'translate3d(0, 0, 0)'
                        }}
                      >
                        <button
                          onClick={handlePlayClick}
                          className="p-1.5 bg-transparent border-0 text-white hover:scale-125 active:scale-95 transition-transform duration-150 ease-out cursor-pointer"
                          aria-label={`Play ${show.title}`}
                        >
                          <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current shrink-0" aria-hidden="true">
                            <polygon points="5,3 20,12 5,21" />
                          </svg>
                        </button>
                        <button
                          onClick={handleWatchlistClick}
                          className="p-1.5 bg-transparent border-0 text-white hover:scale-125 active:scale-95 transition-transform duration-150 ease-out cursor-pointer"
                          aria-label="Watchlist"
                        >
                          {isInWatchlist ? <Check className="w-5 h-5 stroke-[2.5]" /> : <Plus className="w-5 h-5" />}
                        </button>
                        <button
                          onClick={handleLikeClick}
                          className="p-1.5 bg-transparent border-0 text-white hover:scale-125 active:scale-95 transition-transform duration-150 ease-out cursor-pointer"
                          aria-label="Like"
                        >
                          <ThumbsUp className={`w-4.5 h-4.5 ${isLiked ? 'fill-white' : ''}`} />
                        </button>
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Progress bar between poster and below section on hover (skipped in immersive_fade pure 16:9 card; hidden immediately on classic collapse) */}
            {popoutStyle !== 'immersive_fade' && !(popoutStyle === 'classic' && isClosingPopout) && isContinueWatching && watchProgress && watchProgress.progressPercent > 0 && (
              <div
                className="w-full h-1 bg-zinc-600/70 overflow-hidden z-30 transition-opacity duration-100"
                style={{ opacity: isClosingPopout ? 0 : 1 }}
              >
                <div
                  className="h-full bg-white transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(0, watchProgress.progressPercent))}%` }}
                />
              </div>
            )}

            {/* Lower Card Body for Modern Style ('overlay_red'): PNG Logo & circular buttons sit right on the seam */}
            {popoutStyle === 'overlay_red' && (
              <div
                className="px-4 pb-4 pt-0 bg-[#0b0b0d] space-y-2 border-0 transition-opacity duration-100"
                style={{ opacity: isClosingPopout ? 0 : 1 }}
              >
                {/* Seam Row: Left PNG Logo + Right Circular Play, Like, Add to List */}
                <div className="-mt-7 relative z-30 flex items-center justify-between gap-2 pb-1">
                  <div
                    style={{ width: `${Math.round(popoutWidth * 0.4)}px` }}
                    className="relative aspect-[2.5/1] overflow-hidden shrink-0 flex items-end"
                  >
                    <ShowTitleLogo show={show} isSmall={true} fillContainer={true} align="left" fallbackSize="xs" />
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={handlePlayClick}
                      tabIndex={0}
                      className="w-8.5 h-8.5 rounded-full bg-white hover:bg-zinc-200 text-black flex items-center justify-center transition-colors shadow-md cursor-pointer border-0"
                      aria-label={`Play ${show.title}`}
                    >
                      <svg className="w-4 h-4 ml-0.5 fill-current" viewBox="0 0 24 24">
                        <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
                      </svg>
                    </button>

                    <button
                      onClick={handleLikeClick}
                      className="w-8.5 h-8.5 rounded-full border border-white/40 bg-black/55 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
                      aria-label="Like"
                    >
                      <ThumbsUp className={`w-3.5 h-3.5 ${isLiked ? 'fill-white' : ''}`} />
                    </button>

                    <button
                      onClick={handleWatchlistClick}
                      className="w-8.5 h-8.5 rounded-full border border-white/40 bg-black/55 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
                      aria-label="Watchlist"
                    >
                      {isInWatchlist ? <Check className="w-4 h-4 stroke-[2.5]" /> : <Plus className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Metadata Line: Film | 13+ | 2h 27m | HD */}
                <div className="flex items-center gap-2 text-[12px] text-zinc-200 font-medium">
                  <span>{show.type === 'series' ? 'Series' : 'Film'}</span>
                  <span className="text-zinc-600">|</span>
                  <span className="px-1.5 py-0.5 rounded border border-zinc-600 text-[10.5px] font-bold leading-none text-zinc-100">
                    {show.maturityRating || '13+'}
                  </span>
                  <span className="text-zinc-600">|</span>
                  <span>{durationChip || show.durationOrSeasons}</span>
                  <span className="px-1.5 py-0.5 rounded border border-zinc-600 text-[10px] font-bold leading-none text-zinc-200">
                    HD
                  </span>
                </div>

                {/* Short 2-line Description */}
                {(show.shortDescription || show.synopsis) && (
                  <p className="text-[12px] text-zinc-400 leading-snug line-clamp-2">
                    {show.shortDescription || show.synopsis}
                  </p>
                )}
              </div>
            )}

            {popoutStyle === 'classic' && !isClosingPopout && (
              <div
                className="p-3.5 bg-[#181818] space-y-2.5 border-0"
              >
                {/* Action Row */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {playbackState.mode === 'next_episode' || playbackState.mode === 'resume' ? (
                      <button
                        onClick={handlePlayClick}
                        tabIndex={0}
                        className="h-8.5 px-3.5 rounded-full bg-white hover:bg-zinc-200 text-black flex items-center gap-0.5 transition-colors shadow cursor-pointer border-0 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none"
                        aria-label={`${playbackState.fullButtonText} ${show.title}`}
                      >
                        <svg className="w-3.5 h-3.5 fill-current shrink-0" viewBox="0 0 24 24">
                          <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
                        </svg>
                        <span className="text-xs font-bold whitespace-nowrap">
                          {playbackState.mode === 'next_episode'
                            ? 'Next Episode'
                            : playbackState.fullButtonText}
                        </span>
                      </button>
                    ) : (
                      <button
                        onClick={handlePlayClick}
                        tabIndex={0}
                        className="w-8.5 h-8.5 rounded-full bg-white hover:bg-zinc-200 text-black flex items-center justify-center transition-colors shadow cursor-pointer border-0 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none"
                        aria-label={`Play ${show.title}`}
                      >
                        <svg className="w-4 h-4 ml-0.5 fill-current shrink-0" viewBox="0 0 24 24">
                          <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
                        </svg>
                      </button>
                    )}

                    <button
                      onClick={handleWatchlistClick}
                      tabIndex={0}
                      className="w-8.5 h-8.5 rounded-full flex items-center justify-center transition-colors cursor-pointer border border-white/40 bg-zinc-800/80 hover:bg-zinc-700 hover:border-white text-white focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none"
                      data-tooltip={isInWatchlist ? 'Remove from list' : 'Add to list'}
                      aria-label="Watchlist"
                    >
                      {isInWatchlist ? <Check className="w-4 h-4 text-white stroke-[2.5]" /> : <Plus className="w-4 h-4 text-white" />}
                    </button>

                    <button
                      onClick={handleLikeClick}
                      tabIndex={0}
                      className="w-8.5 h-8.5 rounded-full flex items-center justify-center transition-colors cursor-pointer border border-white/40 bg-zinc-800/80 hover:bg-zinc-700 hover:border-white text-white focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none"
                      data-tooltip="Like"
                      aria-label="Like"
                    >
                      <ThumbsUp className={`w-4 h-4 text-white ${isLiked ? 'fill-white' : ''}`} />
                    </button>
                  </div>

                  <button
                    onClick={handleInfoClick}
                    tabIndex={0}
                    className="w-8.5 h-8.5 rounded-full bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer border-0 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none"
                    data-tooltip="More info"
                    aria-label="More Info"
                  >
                    <ChevronDown className="w-4.5 h-4.5" />
                  </button>
                </div>

                {/* Standard Metadata Line */}
                <div className="flex items-center gap-2.5 text-[14px] sm:text-[14.5px] font-semibold">
                  <span className="text-[#46d369] font-bold">{show.imdbRating ? `${show.imdbRating}` : `${show.matchScore}% Match`}</span>
                  <span className="text-zinc-200 px-1.5 py-0.5 rounded border border-zinc-700 text-[12px] leading-none">
                    {show.maturityRating || '16+'}
                  </span>
                  <span className="text-zinc-200 font-bold">{durationChip || show.durationOrSeasons}</span>
                  <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 text-[11px] font-bold leading-none">HD</span>
                </div>

                {/* Short Genres */}
                <div className="flex flex-wrap gap-1.5 text-[13px] sm:text-[13.5px] text-zinc-300 font-medium">
                  {show.genres.slice(0, 3).map((g, i) => (
                    <span key={g} className="flex items-center gap-1.5">
                      <span>{g}</span>
                      {i < Math.min(show.genres.length - 1, 2) && (
                        <span className="text-zinc-600 font-bold">•</span>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
