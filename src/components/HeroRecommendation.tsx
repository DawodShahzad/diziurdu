import React, { useState, useRef, useEffect } from 'react';
import { Show, DetailsOriginMeta } from '../types';
import { Play, Volume2, VolumeX, RotateCcw, Plus, Check, Info } from 'lucide-react';
import { ShowTitleLogo } from './ShowTitleLogo';
import { getActiveArtwork } from '../utils/artworkRotator';
import { attachHlsVideo } from '../utils/hlsHelper';
import { MediaImage } from './MediaImage';
import { detectIsMobileDevice, useDeviceLayout } from '../utils/deviceLayout';
import { notifyPreviewStarted } from '../utils/previewResumeTracker';
import { useTopmostAutoPreview } from '../utils/autoPreviewCoordinator';
import { formatButtonEpisodeLabel } from '../utils/episodeLabel';
import { getLogoShrunkScale } from '../utils/logoShrink';

interface HeroRecommendationProps {
  show: Show;
  allShows?: Show[];
  isInWatchlist: boolean;
  onToggleWatchlist: (showId: string) => void;
  onOpenDetails: (show: Show, originMeta?: DetailsOriginMeta) => void;
  onPlay: (show: Show) => void;
  onSelectHeroShow?: (show: Show) => void;
  isPausedByFeedHover?: boolean;
  isPausedByModal?: boolean;
  isPaused?: boolean;
  isGlobalMuted?: boolean;
  onToggleGlobalMute?: (forcedValue?: boolean) => void;
  isMobile?: boolean;
  mobileRecommendationStyle?: 'portrait' | 'landscape' | 'poster_no_preview';
  useNoPreviewButtonsFor2x3Recommendation?: boolean;
  onBackdropReady?: () => void;
}

export const HeroRecommendation: React.FC<HeroRecommendationProps> = ({
  show,
  isInWatchlist = false,
  onToggleWatchlist,
  onOpenDetails,
  onPlay,
  isPausedByFeedHover = false,
  isPausedByModal = false,
  isPaused = false,
  isGlobalMuted = false,
  onToggleGlobalMute,
  isMobile,
  mobileRecommendationStyle = 'portrait',
  useNoPreviewButtonsFor2x3Recommendation = false,
  onBackdropReady
}) => {
  const isEffectivelyPaused = isPaused || isPausedByModal || isPausedByFeedHover;
  const [shouldLoadPreview, setShouldLoadPreview] = useState<boolean>(false);
  const [localMuted, setLocalMuted] = useState<boolean>(false);
  const isMuted = onToggleGlobalMute ? isGlobalMuted : localMuted;

  const activeArtwork = show ? getActiveArtwork(show) : ({} as any);
  const activeBackdrop = activeArtwork?.backdropUrl || show?.backdropUrl || show?.posterLandscapeUrl || '';

  const [isTitleShrunk, setIsTitleShrunk] = useState<boolean>(false);
  const [shrunkLogoScale, setShrunkLogoScale] = useState<number>(0.88);
  const [backdropSrc, setBackdropSrc] = useState<string>(activeBackdrop);
  const [isVideoPlaying, setIsVideoPlaying] = useState<boolean>(false);
  const [videoError, setVideoError] = useState<boolean>(false);
  const [isPreviewEnded, setIsPreviewEnded] = useState<boolean>(false);
  const [isIntersecting, setIsIntersecting] = useState<boolean>(false);

  // Mobile layout & orientation detection (handles portrait & rotated landscape phones):
  const { isMobile: hookIsMobile, isLandscape } = useDeviceLayout();
  const isMobileLayout = isMobile !== undefined ? isMobile : hookIsMobile;
  const isMobileLandscapeOrientation = Boolean(isMobileLayout && isLandscape);
  const isPosterNoPreviewMobile =
    isMobileLayout && !isMobileLandscapeOrientation && mobileRecommendationStyle === 'poster_no_preview';
  const isLandscapeMobile =
    isMobileLayout && !isMobileLandscapeOrientation && mobileRecommendationStyle === 'landscape';
  const isPortraitMobile =
    isMobileLayout &&
    !isMobileLandscapeOrientation &&
    (mobileRecommendationStyle === 'portrait' || !mobileRecommendationStyle);

  // Desktop zoom >= 150% detection (narrow desktop viewport <= 480px, excluding mobile phones)
  const checkIsZoomed = () => {
    if (typeof window === 'undefined') return false;
    return !detectIsMobileDevice() && window.innerWidth <= 480;
  };

  const [isZoomedMode, setIsZoomedMode] = useState<boolean>(checkIsZoomed);

  useEffect(() => {
    const handleZoomCheck = () => {
      setIsZoomedMode(checkIsZoomed());
    };

    window.addEventListener('resize', handleZoomCheck);
    window.addEventListener('orientationchange', handleZoomCheck);
    return () => {
      window.removeEventListener('resize', handleZoomCheck);
      window.removeEventListener('orientationchange', handleZoomCheck);
    };
  }, []);

  const wasPlayingBeforeTabSwitchRef = useRef<boolean>(false);
  const tabResumeTimerRef = useRef<number | null>(null);
  const isHoldingBackdropForTabReturnRef = useRef<boolean>(false);
  const previewEligibilityRef = useRef<{
    supported: boolean;
    intersecting: boolean;
    paused: boolean;
    topmost: boolean;
    ended: boolean;
  }>({
    supported: false,
    intersecting: false,
    paused: false,
    topmost: false,
    ended: false
  });

  const cardRef = useRef<HTMLDivElement>(null);
  const logoRef = useRef<HTMLDivElement>(null);
  const logoNaturalSizeRef = useRef<{ w: number; h: number } | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const shrinkTimerRef = useRef<number | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  const hasTriggeredShrinkRef = useRef<boolean>(false);

  const recomputeShrunkLogoScale = () => {
    const normalScale = isLandscapeMobile ? 0.68 : 0.88;
    const frameEl = logoRef.current;
    const nat = logoNaturalSizeRef.current;
    if (!frameEl || !nat) {
      setShrunkLogoScale(normalScale);
      return;
    }
    const rect = frameEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    setShrunkLogoScale(getLogoShrunkScale(nat.w, nat.h, rect.width, rect.height, normalScale));
  };

  useEffect(() => {
    recomputeShrunkLogoScale();
    const frameEl = logoRef.current;
    if (!frameEl || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      recomputeShrunkLogoScale();
    });
    ro.observe(frameEl);
    return () => ro.disconnect();
  }, [show.id, isLandscapeMobile, isMobileLayout]);

  const recommendationVideoUrl = show.recommendationPreviewUrl?.trim() || show.trailerUrl;
  const isHeroPreviewSupported =
    !isPortraitMobile && !isPosterNoPreviewMobile && Boolean(recommendationVideoUrl);
  const isHeroPreviewEligible = Boolean(
    isHeroPreviewSupported && isIntersecting && !isEffectivelyPaused && !isPreviewEnded
  );
  const isTopmostAutoPreview = useTopmostAutoPreview(
    'hero-recommendation',
    cardRef,
    isHeroPreviewEligible
  );

  previewEligibilityRef.current = {
    supported: isHeroPreviewSupported,
    intersecting: isIntersecting,
    paused: isEffectivelyPaused,
    topmost: isTopmostAutoPreview,
    ended: isPreviewEnded
  };

  // Helper to check live DOM visibility relative to navbar and viewport
  const isCardVisibleInViewport = (): boolean => {
    const card = cardRef.current;
    if (!card || typeof window === 'undefined') return false;
    const rect = card.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const vh = window.innerHeight || document.documentElement.clientHeight;

    let navBottom = 0;
    const primaryNavBar = document.querySelector<HTMLElement>('[data-desktop-navbar-bar="true"]');
    if (primaryNavBar) {
      const nr = primaryNavBar.getBoundingClientRect();
      if (nr.width > 0 && nr.height > 0 && nr.bottom > 0 && nr.top < vh / 2) {
        navBottom = Math.max(navBottom, Math.min(nr.bottom, 84));
      }
    } else {
      const headerEl = document.querySelector<HTMLElement>('header') || document.querySelector<HTMLElement>('nav');
      if (headerEl) {
        const hr = headerEl.getBoundingClientRect();
        if (hr.width > 0 && hr.height > 0 && hr.bottom > 0 && hr.top < vh / 2) {
          navBottom = Math.max(navBottom, Math.min(hr.bottom, 76));
        }
      }
    }

    const amountUnderNav = Math.max(0, navBottom - rect.top);
    const isFortyPercentUnderNav = rect.height > 0 && amountUnderNav >= rect.height * 0.40;
    const isCompletelyOutOfView = rect.bottom <= navBottom || rect.top >= vh;
    return !(isFortyPercentUnderNav || isCompletelyOutOfView);
  };

  const canPlayHeroPreviewNow = (): boolean => {
    const elig = previewEligibilityRef.current;
    return Boolean(
      elig.supported &&
        elig.intersecting &&
        !elig.paused &&
        elig.topmost &&
        !elig.ended &&
        !document.hidden &&
        !isHoldingBackdropForTabReturnRef.current &&
        isCardVisibleInViewport()
    );
  };

  // Monitor visibility of recommendation card relative to navigation bar:
  // Preview pauses when 40% of the poster/video gets under the navigation bar
  useEffect(() => {
    const handleScrollCheck = () => {
      const visible = isCardVisibleInViewport();
      setIsIntersecting(visible);
      if (!visible && videoRef.current && !videoRef.current.paused) {
        try {
          videoRef.current.pause();
        } catch {}
        setIsVideoPlaying(false);
      }
    };

    window.addEventListener('scroll', handleScrollCheck, { passive: true, capture: true });
    window.addEventListener('resize', handleScrollCheck, { passive: true });
    handleScrollCheck();
    return () => {
      window.removeEventListener('scroll', handleScrollCheck, { capture: true });
      window.removeEventListener('resize', handleScrollCheck);
    };
  }, [show.id, isMobileLandscapeOrientation]);

  const [isBackdropLoaded, setIsBackdropLoaded] = useState<boolean>(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const reportedBackdropReadyRef = useRef<boolean>(false);

  useEffect(() => {
    if (isBackdropLoaded && !reportedBackdropReadyRef.current) {
      reportedBackdropReadyRef.current = true;
      onBackdropReady?.();
    }
  }, [isBackdropLoaded, onBackdropReady]);

  useEffect(() => {
    // Reset state when show changes
    setIsTitleShrunk(false);
    logoNaturalSizeRef.current = null;
    setShrunkLogoScale(isLandscapeMobile ? 0.68 : 0.88);
    hasTriggeredShrinkRef.current = false;
    setBackdropSrc(activeBackdrop);
    setIsVideoPlaying(false);
    setVideoError(false);
    setShouldLoadPreview(false);
    setIsPreviewEnded(false);
    setIsBackdropLoaded(false);

    if (shrinkTimerRef.current) {
      window.clearTimeout(shrinkTimerRef.current);
      shrinkTimerRef.current = null;
    }
    if (previewTimerRef.current) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }

    return () => {
      if (shrinkTimerRef.current) window.clearTimeout(shrinkTimerRef.current);
      if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current);
    };
  }, [show.id, activeBackdrop]);

  // Check if image was instantly loaded from cache or missing
  useEffect(() => {
    if (!backdropSrc || !backdropSrc.trim()) {
      setIsBackdropLoaded(true);
      return;
    }
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0 && !isBackdropLoaded) {
      setIsBackdropLoaded(true);
    }
  }, [backdropSrc]);

  // The preview on recommendation:
  // 1. Mobile Portrait (2:3 card / poster_no_preview): NEVER autoplay trailer in background
  // 2. Mobile Landscape orientation (Single Special style): 1.5s backdrop then play preview
  // 3. Mobile 16:9 recommendation (portrait): Show backdrop for 3 seconds then play preview
  // 4. Desktop / Tablet: Show backdrop for 2 seconds + loading time
  useEffect(() => {
    if (previewTimerRef.current) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }

    if (isPortraitMobile || isPosterNoPreviewMobile || isEffectivelyPaused || !isIntersecting) {
      if (isPortraitMobile || isPosterNoPreviewMobile || isEffectivelyPaused) {
        setShouldLoadPreview(false);
      }
      return;
    }

    if (!isBackdropLoaded || shouldLoadPreview) return;

    const previewDelay = isMobileLandscapeOrientation ? 1500 : isLandscapeMobile ? 3000 : 2000;

    previewTimerRef.current = window.setTimeout(() => {
      previewTimerRef.current = null;
      if (
        !previewEligibilityRef.current.paused &&
        previewEligibilityRef.current.intersecting &&
        previewEligibilityRef.current.topmost &&
        !document.hidden &&
        isCardVisibleInViewport()
      ) {
        setShouldLoadPreview(true);
      }
    }, previewDelay);

    return () => {
      if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current);
    };
  }, [
    isBackdropLoaded,
    show.id,
    isPortraitMobile,
    isPosterNoPreviewMobile,
    isLandscapeMobile,
    isMobileLandscapeOrientation,
    isEffectivelyPaused,
    isIntersecting,
    shouldLoadPreview
  ]);

  // Video attachment effect supporting .m3u8 HLS and direct video
  useEffect(() => {
    if (
      isPortraitMobile ||
      isPosterNoPreviewMobile ||
      isEffectivelyPaused ||
      !shouldLoadPreview ||
      isPreviewEnded ||
      !recommendationVideoUrl
    ) {
      setIsVideoPlaying(false);
      return;
    }
    const video = videoRef.current;
    if (!video) return;

    const cleanup = attachHlsVideo(video, recommendationVideoUrl, {
      autoPlay: false,
      muted: isMuted,
      onLoaded: () => {
        if (!canPlayHeroPreviewNow()) {
          if (!video.paused) {
            try {
              video.pause();
            } catch {}
          }
          setIsVideoPlaying(false);
          return;
        }
        if (video.paused) {
          video.muted = isMuted;
          if (!isMuted) video.volume = 1.0;
          video.play().then(() => {
            if (!canPlayHeroPreviewNow()) {
              try {
                video.pause();
              } catch {}
              setIsVideoPlaying(false);
              return;
            }
            setIsVideoPlaying(true);
          }).catch(() => {});
        }
      }
    });

    return () => {
      setIsVideoPlaying(false);
      if (cleanup) cleanup();
    };
  }, [shouldLoadPreview, isPreviewEnded, recommendationVideoUrl, isPortraitMobile, isPosterNoPreviewMobile, isMobileLandscapeOrientation, isEffectivelyPaused]);

  // Sync mute state directly without restarting video playback
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = isMuted;
      if (!isMuted) {
        videoRef.current.volume = 1.0;
      }
    }
  }, [isMuted]);

  // Viewport & hover playback coordinator (respects topmost auto-preview priority across all layouts)
  useEffect(() => {
    if (!shouldLoadPreview || isPreviewEnded) return;

    const shouldBePlaying = isIntersecting && !isEffectivelyPaused && isTopmostAutoPreview && isCardVisibleInViewport();

    if (shouldBePlaying) {
      if (
        videoRef.current &&
        videoRef.current.paused &&
        !document.hidden &&
        !isHoldingBackdropForTabReturnRef.current
      ) {
        videoRef.current.play().then(() => {
          if (!canPlayHeroPreviewNow()) {
            try {
              videoRef.current?.pause();
            } catch {}
            setIsVideoPlaying(false);
            return;
          }
          setIsVideoPlaying(true);
        }).catch(() => {});
      }
    } else {
      if (tabResumeTimerRef.current) {
        window.clearTimeout(tabResumeTimerRef.current);
        tabResumeTimerRef.current = null;
      }
      isHoldingBackdropForTabReturnRef.current = false;
      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
      }
      setIsVideoPlaying(false);
    }
  }, [shouldLoadPreview, isPreviewEnded, isIntersecting, isEffectivelyPaused, isTopmostAutoPreview]);

  // Tab switch / window blur handler:
  // When tab hides, pause preview and return cleanly to backdrop image.
  // When user returns, keep backdrop visible briefly then resume ONLY if card is currently on-screen, unpaused, and topmost!
  useEffect(() => {
    const pauseForLeave = () => {
      if (tabResumeTimerRef.current) {
        window.clearTimeout(tabResumeTimerRef.current);
        tabResumeTimerRef.current = null;
      }
      isHoldingBackdropForTabReturnRef.current = false;
      const vid = videoRef.current;
      if (vid && !vid.paused) {
        wasPlayingBeforeTabSwitchRef.current = true;
        vid.pause();
      }
      setIsVideoPlaying(false);
    };

    const resumeOnReturn = () => {
      if (document.hidden) return;
      const elig = previewEligibilityRef.current;
      const canPlayNow =
        elig.supported &&
        elig.intersecting &&
        !elig.paused &&
        elig.topmost &&
        !elig.ended;

      if (!canPlayNow) {
        wasPlayingBeforeTabSwitchRef.current = false;
        isHoldingBackdropForTabReturnRef.current = false;
        if (videoRef.current && !videoRef.current.paused) {
          videoRef.current.pause();
        }
        setIsVideoPlaying(false);
        return;
      }

      if (!wasPlayingBeforeTabSwitchRef.current) return;
      wasPlayingBeforeTabSwitchRef.current = false;
      isHoldingBackdropForTabReturnRef.current = true;
      setIsVideoPlaying(false);

      if (tabResumeTimerRef.current) {
        window.clearTimeout(tabResumeTimerRef.current);
      }
      tabResumeTimerRef.current = window.setTimeout(() => {
        tabResumeTimerRef.current = null;
        isHoldingBackdropForTabReturnRef.current = false;
        if (canPlayHeroPreviewNow() && videoRef.current) {
          videoRef.current.play().then(() => {
            if (!canPlayHeroPreviewNow()) {
              try {
                videoRef.current?.pause();
              } catch {}
              setIsVideoPlaying(false);
              return;
            }
            setIsVideoPlaying(true);
          }).catch(() => {});
        }
      }, 950);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        pauseForLeave();
      } else {
        resumeOnReturn();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (tabResumeTimerRef.current) {
        window.clearTimeout(tabResumeTimerRef.current);
        tabResumeTimerRef.current = null;
      }
    };
  }, [show.id]);

  // Attempt audio playback when preview mounts
  useEffect(() => {
    if (!shouldLoadPreview || isPreviewEnded) return;
    const video = videoRef.current;
    if (!video) return;

    const canAutoPlayNow =
      isIntersecting &&
      !isEffectivelyPaused &&
      isTopmostAutoPreview &&
      !document.hidden &&
      !isHoldingBackdropForTabReturnRef.current &&
      isCardVisibleInViewport();

    // If user has intentionally muted, respect their preference
    if (isMuted) {
      video.muted = true;
      if (canAutoPlayNow) {
        video.play().then(() => {
          if (!canPlayHeroPreviewNow()) {
            try {
              video.pause();
            } catch {}
            setIsVideoPlaying(false);
            return;
          }
          setIsVideoPlaying(true);
        }).catch(() => {});
      }
      return;
    }

    // User wants sound: try unmuted playback with full volume
    video.muted = false;
    video.volume = 1.0;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
      }
    } catch {}

    if (canAutoPlayNow) {
      video
        .play()
        .then(() => {
          if (!canPlayHeroPreviewNow()) {
            try {
              video.pause();
            } catch {}
            setIsVideoPlaying(false);
            return;
          }
          setIsVideoPlaying(true);
        })
        .catch((err) => {
          if (err?.name === 'AbortError') return;
          if (!canPlayHeroPreviewNow()) return;
          if (videoRef.current) {
            videoRef.current.muted = true;
            videoRef.current
              .play()
              .then(() => {
                if (!canPlayHeroPreviewNow()) {
                  try {
                    videoRef.current?.pause();
                  } catch {}
                  setIsVideoPlaying(false);
                  return;
                }
                setIsVideoPlaying(true);
                if (!isMuted) {
                  const unlockAudio = () => {
                    if (videoRef.current && !isMuted) {
                      try {
                        videoRef.current.muted = false;
                        videoRef.current.volume = 1.0;
                      } catch {}
                    }
                    events.forEach((ev) => window.removeEventListener(ev, unlockAudio, { capture: true }));
                  };
                  const events = ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown'];
                  events.forEach((ev) => window.addEventListener(ev, unlockAudio, { capture: true, once: true, passive: true }));
                }
              })
              .catch(() => {});
          }
        });
    }
  }, [shouldLoadPreview, isMuted, isPreviewEnded, isIntersecting, isEffectivelyPaused, isTopmostAutoPreview]);

  // Sync mute state dynamically when user intentionally toggles
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = isMuted;
      if (!isMuted) {
        videoRef.current.volume = 1.0;
      }
    }
  }, [isMuted]);

  // When preview video autoplays: delay 2200ms, then shrink takes 300ms ease in out (only once!)
  const handleAutoplayStarted = () => {
    if (!hasTriggeredShrinkRef.current) {
      hasTriggeredShrinkRef.current = true;
      if (shrinkTimerRef.current) window.clearTimeout(shrinkTimerRef.current);
      shrinkTimerRef.current = window.setTimeout(() => {
        setIsTitleShrunk(true);
      }, 2200);
    }
  };

  const toggleSound = () => {
    const nextMuted = !isMuted;
    if (videoRef.current) {
      videoRef.current.muted = nextMuted;
      if (!nextMuted) {
        videoRef.current.volume = 1.0;
      }
    }
    if (onToggleGlobalMute) {
      onToggleGlobalMute(nextMuted);
    } else {
      setLocalMuted(nextMuted);
    }
  };

  const handlePreviewEnded = () => {
    setIsPreviewEnded(true);
    setIsVideoPlaying(false);
  };

  const handleReplayPreview = () => {
    setIsPreviewEnded(false);
    setShouldLoadPreview(true);
    setIsVideoPlaying(true);
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.play().catch(() => {});
    }
  };

  const getTagline = (s: Show) => {
    if (!s) return '';
    if (s.recommendationAnnouncement && s.recommendationAnnouncement.trim()) {
      return s.recommendationAnnouncement.trim();
    }
    if (s.announcementPill && s.announcementPill.trim()) return s.announcementPill.trim();
    return s.shortDescription || 'Watch Now';
  };

  if (!show) return null;

  const ambientColor = isMobileLayout
    ? (isPosterNoPreviewMobile
        ? (show.mobileNoPreviewPosterHeroAmbiance || show.ambientColor || '#b45309')
        : isPortraitMobile
        ? (show.mobileNoPreviewCard2x3Ambiance || show.mobileRecommendation9x16BackdropAmbiance || show.ambientColor || '#b45309')
        : (show.mobileRecommendation16x9BackdropAmbiance || show.ambientColor || '#b45309'))
    : (show.desktopRecommendationBackdropAmbiance || show.recommendationBackdropColor || show.ambientColor || '#b45309');

  return (
    <div
      className={`relative w-full ${
        isMobileLandscapeOrientation ? 'pt-0 pb-2' : 'pt-0 pb-3 md:pt-20 md:pb-6'
      } select-none overflow-visible`}
    >
      {/* 
      {/* 
        Rich, seamless ambient glow radiating behind the recommendation card
        Contained on mobile so it does not bleed into the top filter strip
        (Disabled when isPosterNoPreviewMobile is selected: no ambiance)
      */}
      {!isPosterNoPreviewMobile && (
        <div className="absolute -top-40 sm:-top-44 md:-top-32 inset-x-0 -bottom-8 pointer-events-none z-0 flex items-center justify-center overflow-visible">
          {/* Soft diffused wide aura extending smoothly to the top edge of viewport */}
          <div
            className="w-full max-w-[1680px] h-[125%] rounded-full blur-[120px] md:blur-[180px] transition-colors duration-1000 ease-out"
            style={{
              background: `radial-gradient(ellipse 85% 75% at 50% 35%, ${ambientColor} 0%, ${ambientColor}70 38%, ${ambientColor}25 68%, transparent 100%)`,
              opacity: 0.78
            }}
          />
        </div>
      )}

      {/* Floating Hero Card with ambient shadow reflection matching show theme */}
      <div
        className={`w-full ${
          isMobileLandscapeOrientation
            ? 'px-3 sm:px-4'
            : isPosterNoPreviewMobile
            ? 'px-0 sm:px-4 md:px-8 xl:px-12'
            : isPortraitMobile
            ? 'px-8 sm:px-10 md:px-8 xl:px-12'
            : 'px-2.5 sm:px-4 md:px-8 xl:px-12'
        } relative z-10`}
      >
        {isMobileLandscapeOrientation ? (() => {
          /* ========================================================================= */
          /* MOBILE LANDSCAPE ORIENTATION HERO:                                        */
          /* Desktop Single Special Feed design (no arrows, no action buttons,         */
          /* exact 2:3 recommendation card border container, live video preview)       */
          /* ========================================================================= */
          const landscapeSpecialBackdrop =
            show.desktopSpecialSingleFeedUrl ||
            show.backdropUrl2 ||
            backdropSrc ||
            show.posterLandscapeUrl ||
            '';
          const landscapeRuntimeLabel =
            show.type === 'series'
              ? `${show.seasons?.length || 1} ${(show.seasons?.length || 1) === 1 ? 'Season' : 'Seasons'}`
              : show.durationOrSeasons || 'Movie';
          const landscapeAnnouncement =
            show.recommendationAnnouncement?.trim() || show.announcementPill || show.shortDescription || show.synopsis;

          return (
            <div
              ref={cardRef}
              onClick={() => onOpenDetails(show, { sourceFeedType: 'other' })}
              className="relative w-full rounded-[14px] sm:rounded-[18px] overflow-hidden bg-black h-[220px] sm:h-[260px] flex items-end cursor-pointer select-none shadow-[0_24px_60px_-15px_rgba(0,0,0,0.95)]"
            >
              {/* Exact same subtle inner overlay border as 2:3 recommendation card */}
              <div className="absolute inset-0 rounded-[inherit] pointer-events-none z-30 border-[1.8px] border-zinc-400/[0.09]" />

              {/* Right Side Backdrop + Auto-Playing Video Preview Container */}
              <div className="absolute top-0 bottom-0 right-0 h-full max-w-[78%] aspect-video overflow-hidden bg-black pointer-events-none">
                <MediaImage
                  imageRef={imgRef}
                  src={landscapeSpecialBackdrop}
                  fallbackTitle={show.title}
                  hideFallback={true}
                  loading="eager"
                  decoding="async"
                  onLoad={() => setIsBackdropLoaded(true)}
                  onError={() => setIsBackdropLoaded(true)}
                  className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-500 ${
                    isVideoPlaying ? 'opacity-0' : 'opacity-100'
                  }`}
                />

                {shouldLoadPreview && !videoError && !isPreviewEnded && recommendationVideoUrl && (
                  <video
                    ref={videoRef}
                    poster={landscapeSpecialBackdrop}
                    muted={isMuted}
                    playsInline
                    controlsList="nodownload nofullscreen noremoteplayback"
                    disablePictureInPicture
                    onContextMenu={(e) => e.preventDefault()}
                    onPlay={(e) => {
                      if (!canPlayHeroPreviewNow()) {
                        try {
                          e.currentTarget.pause();
                        } catch {}
                        setIsVideoPlaying(false);
                      }
                    }}
                    onPlaying={(e) => {
                      if (!canPlayHeroPreviewNow()) {
                        try {
                          e.currentTarget.pause();
                        } catch {}
                        setIsVideoPlaying(false);
                        return;
                      }
                      notifyPreviewStarted(`hero-rec::${show.id}`);
                      setIsVideoPlaying(true);
                      handleAutoplayStarted();
                    }}
                    onEnded={handlePreviewEnded}
                    onError={() => {
                      setVideoError(true);
                      setShouldLoadPreview(false);
                      setIsVideoPlaying(false);
                    }}
                    className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-500 ${
                      isVideoPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
                    }`}
                  />
                )}

                {/* Smooth Left-to-Right Seamless Dissolve into Pure Black */}
                <div
                  className="absolute inset-y-0 left-0 w-28 sm:w-36 pointer-events-none z-10"
                  style={{
                    background:
                      'linear-gradient(to right, #000000 0%, rgba(0,0,0,0.92) 24%, rgba(0,0,0,0.54) 54%, rgba(0,0,0,0.16) 80%, transparent 100%)'
                  }}
                />
              </div>

              {/* Left Column Content: equal top padding above PNG logo and bottom padding below info/announcement lines, ZERO action buttons */}
              <div className="relative z-20 w-[48%] h-full px-5 sm:px-7 py-4 flex flex-col items-start justify-center gap-1.5 pointer-events-none">
                <div className="relative origin-left w-[158px] sm:w-[194px] max-w-full aspect-[2.5/1] overflow-hidden shrink-0 flex items-center">
                  <ShowTitleLogo show={show} fillContainer={true} align="left" />
                </div>

                <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-zinc-300 font-semibold flex-wrap">
                  {show.maturityRating && (
                    <span className="px-1.5 py-0.5 rounded bg-white/10 text-white font-bold text-[10px]">
                      {show.maturityRating}
                    </span>
                  )}
                  <span>{landscapeRuntimeLabel}</span>
                  {show.genres && show.genres.length > 0 && (
                    <>
                      <span>•</span>
                      <span className="text-zinc-300">{show.genres.slice(0, 2).join(', ')}</span>
                    </>
                  )}
                </div>

                {landscapeAnnouncement && (
                  <p className="text-[11px] sm:text-xs text-zinc-200 line-clamp-2 max-w-[300px] leading-snug font-medium">
                    {landscapeAnnouncement}
                  </p>
                )}
              </div>

              {/* Top-Right Mute / Replay Control */}
              {isPreviewEnded ? (
                <div className="absolute top-3 right-3 z-30">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleReplayPreview();
                    }}
                    className="w-8 h-8 rounded-full bg-black/40 hover:bg-black/60 text-white border-0 flex items-center justify-center cursor-pointer shadow-md"
                    aria-label="Replay preview"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-white" />
                  </button>
                </div>
              ) : shouldLoadPreview && !videoError && isVideoPlaying && !isPreviewEnded ? (
                <div
                  className="absolute top-3 right-3 z-30"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                >
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSound();
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                    className="relative before:content-[''] before:absolute before:-inset-3 w-8 h-8 rounded-full bg-black/25 hover:bg-black/40 text-white border-0 flex items-center justify-center cursor-pointer shadow-md"
                    aria-label="Toggle sound"
                  >
                    {isMuted ? (
                      <VolumeX className="w-3.5 h-3.5 text-white" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-white" />
                    )}
                  </button>
                </div>
              ) : null}
            </div>
          );
        })() : isPosterNoPreviewMobile ? (
          /* ========================================================================= */
          /* POSTER RECOMMENDATION WITHOUT PREVIEW (Edge-to-edge, no ambiance, larger logo) */
          /* ========================================================================= */
          <div
            ref={cardRef}
            onClick={() => onOpenDetails(show, { sourceFeedType: 'other' })}
            className="relative w-full max-w-none sm:max-w-[480px] mx-auto aspect-[9/14] sm:aspect-[2/3] rounded-none sm:rounded-2xl overflow-hidden bg-black md:bg-[#121319] border-0 select-none shadow-[0_25px_60px_-15px_rgba(0,0,0,0.95)] cursor-pointer"
          >
            {/* Base Vertical Poster Image - Style 1 (Full-Bleed No-Preview Hero) */}
            <MediaImage
              src={show.mobileNoPreviewPosterHeroUrl || show.posterVerticalUrl || show.posterUrl || show.posterLandscapeUrl || backdropSrc}
              fallbackTitle={show.title}
              hideFallback={true}
              onLoad={() => setIsBackdropLoaded(true)}
              onError={() => setIsBackdropLoaded(true)}
              className="absolute inset-0 w-full h-full object-cover object-top"
            />

            {/* Soft, diffused top glare for icon legibility without concentrating darkness at top */}
            <div
              className="absolute inset-x-0 top-0 h-44 sm:h-48 pointer-events-none z-10"
              style={{
                background:
                  'linear-gradient(to bottom, rgba(0,0,0,0.36) 0%, rgba(0,0,0,0.24) 28%, rgba(0,0,0,0.12) 58%, rgba(0,0,0,0.04) 82%, transparent 100%)'
              }}
            />

            {/* Seamless Bottom Vignette Gradient */}
            <div className="absolute inset-0 bg-gradient-to-t from-black via-black/55 to-transparent pointer-events-none" />

            {/* Overlay Content: No original/featured, no top 10, increased PNG logo size, 2-line synopsis */}
            <div className="absolute bottom-5 left-4 right-4 z-20 flex flex-col items-start text-left gap-1.5 pointer-events-auto">
              {/* Show Title PNG Logo (Standard 2.5:1 logo using same 68% width proportion as 2:3 recommendation) */}
              <div className="relative my-1 w-[68%] aspect-[2.5/1] overflow-hidden shrink-0 flex items-end">
                <ShowTitleLogo show={show} fillContainer={true} align="left" fallbackSize="md" />
              </div>

              {/* Metadata Badges (No TOP 10 badge) */}
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-300 mt-0.5 flex-wrap">
                {show.maturityRating && (
                  <span className="px-1.5 py-0.5 rounded bg-white/10 text-white font-bold text-[11px] border border-white/20">
                    {show.maturityRating}
                  </span>
                )}
                {show.durationOrSeasons && (
                  <span>{show.durationOrSeasons}</span>
                )}
                {show.genres?.[0] && (
                  <>
                    <span className="text-zinc-500">•</span>
                    <span>{show.genres[0]}</span>
                  </>
                )}
              </div>

              {/* Action Buttons: Round white "▶ Watch S1 E1" and round "+" button */}
              <div className="flex items-center justify-between w-full mt-3">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onPlay(show);
                  }}
                  className="px-6 py-2.5 rounded-full bg-white hover:bg-white/90 text-black font-bold text-sm flex items-center gap-0.5 shadow-xl cursor-pointer active:scale-95 transition-transform"
                  aria-label={`Watch ${show.title}`}
                >
                  <svg className="w-6 h-6 -my-1 -mr-0.5 fill-current shrink-0" viewBox="0 0 24 24">
                    <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
                  </svg>
                  <span>{show.type === 'series' ? `Watch ${formatButtonEpisodeLabel(show, 1, 1)}` : 'Watch Movie'}</span>
                </button>

                {/* + (Add to list) button */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleWatchlist(show.id);
                  }}
                  className="w-10 h-10 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center cursor-pointer active:scale-90 transition-transform shadow-lg"
                  aria-label="Add to Watchlist"
                >
                  {isInWatchlist ? <Check className="w-6 h-6 -my-0.5 text-emerald-400 stroke-[2.5]" /> : <Plus className="w-6.5 h-6.5 -my-0.5 text-white" />}
                </button>
              </div>
            </div>
          </div>
        ) : isPortraitMobile || (!isMobileLayout && isZoomedMode) ? (
          /* ========================================================================= */
          /* VERTICAL RECOMMENDATION (When screen zoom > 125%): NO preview, vertical backdrop, */
          /* PNG title, maturity rating, genre, and side-by-side Play & More Info buttons */
          /* ========================================================================= */
          <div
            ref={cardRef}
            onClick={() => onOpenDetails(show, { sourceFeedType: 'other' })}
            className="relative w-full max-w-[480px] mx-auto aspect-[2/3] rounded-[14px] sm:rounded-[18px] overflow-hidden bg-black md:bg-[#121319] border-0 transition-shadow duration-1000 select-none shadow-[0_25px_60px_-15px_rgba(0,0,0,0.95)] cursor-pointer"
            style={{
              boxShadow: `0 30px 80px -15px rgba(0,0,0,0.98), 0 10px 40px rgba(0,0,0,0.85), 0 0 50px ${ambientColor}55`
            }}
          >
            {/* Subtle inner overlay border with grey color, reduced to 1.8px width and 9% opacity */}
            <div className="absolute inset-0 rounded-[inherit] pointer-events-none z-30 border-[1.8px] border-zinc-400/[0.09]" />

            {/* Base Vertical Backdrop Image - Style 2 (Centered 2:3 Floating Card Hero) */}
            <MediaImage
              src={show.mobileNoPreviewCard2x3Url || show.mobileRecommendation9x16BackdropUrl || show.posterVerticalUrl || show.posterLandscapeUrl || backdropSrc}
              fallbackTitle={show.title}
              hideFallback={true}
              onLoad={() => setIsBackdropLoaded(true)}
              onError={() => setIsBackdropLoaded(true)}
              className="absolute inset-0 w-full h-full object-cover object-center"
            />

            {/* Seamless Vignette & Bottom Shadow */}
            <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-transparent pointer-events-none" />
            <div className="absolute inset-0 bg-gradient-to-tr from-black/60 via-transparent to-transparent pointer-events-none" />

            {/* Subtle bottom glare matching popout view for enhanced contrast and depth */}
            <div
              className="absolute inset-0 pointer-events-none z-10"
              style={{
                background: 'radial-gradient(ellipse 75% 65% at 50% 100%, rgba(0,0,0,0.65) 0%, rgba(0,0,0,0.25) 35%, rgba(0,0,0,0.04) 60%, transparent 80%)'
              }}
            />

            {/* Vertical Layout Content: Centered with PNG logo, metadata, and Play & My List pill buttons */}
            <div className="absolute bottom-4 left-4 right-4 sm:bottom-6 sm:left-6 sm:right-6 z-20 flex flex-col items-center text-center">
              {/* Show Title PNG Logo: uses Central Logo (or Standard Logo fallback) at fixed 68% width matching Netflix 2:3 recommendation */}
              <div ref={logoRef} className="relative mb-2 sm:mb-3 w-[68%] aspect-[2.5/1] overflow-hidden shrink-0 mx-auto">
                <ShowTitleLogo show={show} useCentralLogo={true} fillContainer={true} align="center" />
              </div>

              {/* Metadata Line */}
              <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-semibold text-white/90 mb-3 sm:mb-4 drop-shadow">
                <span>{show.releaseYear.split('-')[0].trim()}</span>
                <span className="text-white/60 font-bold">•</span>
                <span>{show.maturityRating}</span>
                <span className="text-white/60 font-bold">•</span>
                <span>{show.genres[0] || 'Drama'}</span>
                {show.durationOrSeasons && (
                  <>
                    <span className="text-white/60 font-bold">•</span>
                    <span>{show.durationOrSeasons}</span>
                  </>
                )}
              </div>

              {/* Action Buttons: Either No-Preview Poster style (Watch + circular +) or Play + My List pills */}
              {!isLandscapeMobile && (
                useNoPreviewButtonsFor2x3Recommendation ? (
                  <div className="flex items-center justify-between w-full mt-1">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onPlay(show);
                      }}
                      className="px-6 py-2.5 rounded-full bg-white hover:bg-white/90 text-black font-bold text-sm flex items-center gap-0.5 shadow-xl cursor-pointer active:scale-95 transition-transform"
                      aria-label={`Watch ${show.title}`}
                    >
                      <svg className="w-6 h-6 -my-1 -mr-0.5 fill-current shrink-0" viewBox="0 0 24 24">
                        <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
                      </svg>
                      <span>{show.type === 'series' ? `Watch ${formatButtonEpisodeLabel(show, 1, 1)}` : 'Watch Movie'}</span>
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleWatchlist(show.id);
                      }}
                      className="w-10 h-10 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center cursor-pointer active:scale-90 transition-transform shadow-lg"
                      aria-label="Add to Watchlist"
                    >
                      {isInWatchlist ? (
                        <Check className="w-6 h-6 -my-0.5 text-emerald-400 stroke-[2.5]" />
                      ) : (
                        <Plus className="w-6.5 h-6.5 -my-0.5 text-white" />
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 sm:gap-3.5 w-full max-w-[360px] sm:max-w-[420px]">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onPlay(show);
                      }}
                      className="flex-1 py-2.5 sm:py-3 px-3.5 sm:px-5 rounded-full bg-white hover:bg-white/90 text-black font-bold text-sm sm:text-base flex items-center justify-center gap-0.5 shadow-xl cursor-pointer active:scale-95 transition-transform"
                      aria-label={`${show.isAvailable === false ? 'Trailer' : show.type === 'movie' ? 'Play Movie' : 'Play Series'} ${show.title}`}
                    >
                      <svg className="w-6 h-6 sm:w-6.5 sm:h-6.5 -my-1 -mr-0.5 fill-current shrink-0" viewBox="0 0 24 24">
                        <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
                      </svg>
                      <span className="whitespace-nowrap">{show.isAvailable === false ? 'Trailer' : show.type === 'movie' ? 'Play Movie' : 'Play Series'}</span>
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleWatchlist(show.id);
                      }}
                      className="flex-1 py-2.5 sm:py-3 px-4.5 sm:px-5 rounded-full bg-white/20 hover:bg-white/30 text-white font-semibold text-sm sm:text-base flex items-center justify-center gap-2 shadow-xl cursor-pointer active:scale-95 transition-transform"
                      aria-label="My List"
                    >
                      {isInWatchlist ? (
                        <Check className="w-6 h-6 -my-1 text-white stroke-[2.5] shrink-0" />
                      ) : (
                        <Plus className="w-6 h-6 -my-1 text-white shrink-0" />
                      )}
                      <span className="whitespace-nowrap">My List</span>
                    </button>
                  </div>
                )
              )}
            </div>
          </div>
        ) : (
          /* ========================================================================= */
          /* STANDARD LANDSCAPE RECOMMENDATION (Matching Netflix UI in image) */
          /* Exact Netflix horizontal aspect ratio (2.22:1) from 25% to 125% screen size */
          /* ========================================================================= */
          <div
            ref={cardRef}
            onClick={() => {
              if (isLandscapeMobile || isMobileLayout) {
                onOpenDetails(show, { sourceFeedType: 'other' });
              }
            }}
            className={`relative w-full ${
              isLandscapeMobile ? 'aspect-[16/9] max-w-full' : 'aspect-[2.22/1]'
            } rounded-[14px] sm:rounded-[18px] md:rounded-[22px] overflow-hidden bg-black md:bg-[#121319] border-0 transition-shadow duration-1000 shadow-[0_30px_90px_-15px_rgba(0,0,0,0.98)] ${isMobileLayout ? 'cursor-pointer' : 'cursor-default'}`}
            style={{
              boxShadow: `0 35px 95px -15px rgba(0,0,0,0.98), 0 15px 45px rgba(0,0,0,0.8), 0 0 60px ${ambientColor}65, 0 0 110px ${ambientColor}25`
            }}
          >
            {/* Subtle inner overlay border with grey color, reduced to 2.5px width and 9% opacity */}
            <div className="absolute inset-0 rounded-[inherit] pointer-events-none z-30 border-[2.5px] border-zinc-400/[0.09]" />
            {/* Media: Cinematic Backdrop Image + Optional Video Preview Overlay (zero black screen) */}
            <div className="absolute inset-0 z-0 bg-black md:bg-[#0d0e12]">
              {/* Primary Base Layer: Backdrop Image (Always visible underneath - stays visible if video loading or error) */}
              <MediaImage
                imageRef={imgRef}
                src={backdropSrc}
                fallbackTitle={show.title}
                hideFallback={true}
                loading="eager"
                decoding="async"
                {...({ fetchPriority: 'high' } as any)}
                onLoad={() => setIsBackdropLoaded(true)}
                onError={() => {
                  setIsBackdropLoaded(true);
                  if (show.posterLandscapeUrl && backdropSrc !== show.posterLandscapeUrl) {
                    setBackdropSrc(show.posterLandscapeUrl);
                  }
                }}
                className="absolute inset-0 w-full h-full object-cover object-center"
              />

              {/* Optional Video Preview Overlay */}
              {shouldLoadPreview && !videoError && !isPreviewEnded && recommendationVideoUrl && (
                <video
                  ref={videoRef}
                  poster={backdropSrc}
                  muted={isMuted}
                  playsInline
                  controlsList="nodownload nofullscreen noremoteplayback"
                  disablePictureInPicture
                  onContextMenu={(e) => e.preventDefault()}
                  onPlay={(e) => {
                    if (!canPlayHeroPreviewNow()) {
                      try {
                        e.currentTarget.pause();
                      } catch {}
                      setIsVideoPlaying(false);
                    }
                  }}
                  onPlaying={(e) => {
                    if (!canPlayHeroPreviewNow()) {
                      try {
                        e.currentTarget.pause();
                      } catch {}
                      setIsVideoPlaying(false);
                      return;
                    }
                    notifyPreviewStarted(`hero-rec::${show.id}`);
                    setIsVideoPlaying(true);
                    handleAutoplayStarted();
                  }}
                  onEnded={handlePreviewEnded}
                  onError={() => {
                    setVideoError(true);
                    setShouldLoadPreview(false);
                    setIsVideoPlaying(false);
                  }}
                  className={`absolute inset-0 w-full h-full object-cover object-center scale-102 transition-opacity duration-700 ${
                    isVideoPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
                  }`}
                />
              )}
            </div>

            {/* Very light, clean bottom-left readability scrim (never muddy or grainy) */}
            <div
              className="absolute inset-0 pointer-events-none z-10"
              style={{
                backgroundImage: !isLandscapeMobile
                  ? [
                      'linear-gradient(24deg, rgba(0,0,0,0.34) 0%, rgba(0,0,0,0.12) 28%, rgba(0,0,0,0) 54%)',
                      'linear-gradient(to top, rgba(0,0,0,0.28) 0%, rgba(0,0,0,0.08) 18%, rgba(0,0,0,0) 36%)'
                    ].join(', ')
                  : 'radial-gradient(ellipse 65% 55% at 0% 100%, rgba(0,0,0,0.5) 0%, rgba(0,0,0,0.18) 35%, rgba(0,0,0,0.02) 65%, transparent 80%)'
              }}
            />

            {/* Top-Left Source Watermark (visible ONLY with video preview, NOT on poster or backdrop) */}
            {shouldLoadPreview && !videoError && isVideoPlaying && !isPreviewEnded && show.sourceWatermarkUrl && (
              <div className="absolute top-3 left-3.5 sm:top-4 sm:left-4 md:top-4.5 md:left-5 xl:top-5 xl:left-6 z-20 pointer-events-none transition-opacity duration-300">
                <img
                  src={show.sourceWatermarkUrl}
                  alt="Source Watermark"
                  referrerPolicy="no-referrer"
                  className="max-h-7 sm:max-h-9 md:max-h-10 w-auto object-contain opacity-85 drop-shadow-md select-none"
                />
              </div>
            )}

            {/* Top-Right Circular Button: Mute/Unmute while playing, or Reload when preview ends */}
            {isPreviewEnded ? (
              <div className="absolute top-3 right-3.5 sm:top-4 sm:right-4 md:top-4.5 md:right-5 xl:top-5 xl:right-6 z-20">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleReplayPreview();
                  }}
                  className="w-8 h-8 sm:w-8.5 sm:h-8.5 md:w-9 md:h-9 xl:w-9.5 xl:h-9.5 rounded-full bg-black/40 hover:bg-black/60 text-white border-0 flex items-center justify-center cursor-pointer shadow-md"
                  aria-label="Replay preview"
                >
                  <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" />
                </button>
              </div>
            ) : shouldLoadPreview && !videoError && isVideoPlaying && !isPreviewEnded ? (
              <div
                className="absolute top-3 right-3.5 sm:top-4 sm:right-4 md:top-4.5 md:right-5 xl:top-5 xl:right-6 z-20"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
              >
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleSound();
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  className="relative before:content-[''] before:absolute before:-inset-3 w-8 h-8 sm:w-8.5 sm:h-8.5 md:w-9 md:h-9 xl:w-9.5 xl:h-9.5 rounded-full bg-black/25 hover:bg-black/40 text-white border-0 flex items-center justify-center cursor-pointer shadow-md"
                  aria-label="Toggle sound"
                >
                  {isMuted ? (
                    <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" />
                  )}
                </button>
              </div>
            ) : null}

            {/* Bottom-Right Tagline Pill (hidden on 16:9 mobile recommendation) */}
            {!isLandscapeMobile && (
              <div className="absolute bottom-3.5 right-3.5 sm:bottom-4.5 sm:right-4.5 md:bottom-5 md:right-5 xl:bottom-6 xl:right-6 z-20 hidden sm:flex items-center">
                <div className="bg-black/35 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl flex items-center gap-1.5 sm:gap-2 text-xs md:text-sm font-bold text-white shadow-md border-0 select-none">
                  <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none">
                    <defs>
                      <linearGradient id="megaphoneGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#ec4899" />
                        <stop offset="40%" stopColor="#ef4444" />
                        <stop offset="100%" stopColor="#dc2626" />
                      </linearGradient>
                    </defs>
                    <path
                      d="M11 5L6 9H2V15H6L11 19V5Z"
                      fill="url(#megaphoneGrad)"
                    />
                    <path
                      d="M15.54 8.46C16.48 9.4 17 10.66 17 12C17 13.34 16.48 14.6 15.54 15.54M19.07 4.93C20.94 6.8 22 9.33 22 12C22 14.67 20.94 17.2 19.07 19.07"
                      stroke="url(#megaphoneGrad)"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                  </svg>
                  <span className="tracking-wide text-xs md:text-[13px] xl:text-[13.5px] font-semibold text-white/95">{getTagline(show)}</span>
                </div>
              </div>
            )}

            {/* Bottom-Left Hero Content (Title PNG Logo without shadow, Metadata on desktop, and Play/More Info buttons) */}
            <div
              className={`absolute ${
                isLandscapeMobile
                  ? 'bottom-2.5 left-2.5 right-2.5'
                  : 'bottom-3.5 left-3.5 right-3.5 sm:bottom-4.5 sm:left-4.5 sm:right-4.5 md:bottom-5 md:left-5 md:right-5 xl:bottom-6 xl:left-6 xl:right-6'
              } z-20 origin-bottom-left flex flex-col items-start pointer-events-none`}
            >
              {/* Show Title PNG Logo with tiered right-side empty-space shrink logic */}
              <div
                ref={logoRef}
                style={
                  isLandscapeMobile
                    ? {
                        transform: isVideoPlaying ? `scale(${shrunkLogoScale})` : 'scale(1)',
                        transformOrigin: 'bottom left',
                        transition: 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
                        willChange: 'transform'
                      }
                    : {
                        transform: isTitleShrunk ? `scale(${shrunkLogoScale})` : 'scale(1)',
                        transformOrigin: 'bottom left',
                        transition: isTitleShrunk && shrunkLogoScale < 0.999 ? 'transform 1500ms linear' : 'none',
                        willChange: 'transform'
                      }
                }
                className={`relative self-start origin-bottom-left overflow-hidden shrink-0 ${
                  isLandscapeMobile
                    ? 'mb-0 w-[68%] h-[82px] sm:h-[92px]'
                    : 'mb-2 sm:mb-2.5 md:mb-3 w-[32%] min-w-[240px] max-w-[440px] aspect-[2.5/1]'
                }`}
              >
                <ShowTitleLogo
                  show={show}
                  fillContainer={true}
                  align="left"
                  noShadow={true}
                  onImageLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      logoNaturalSizeRef.current = { w: img.naturalWidth, h: img.naturalHeight };
                      recomputeShrunkLogoScale();
                    }
                  }}
                />
              </div>

              {/* Metadata Line: Hidden on Mobile 16:9 Wide Hero recommendation */}
              {!isLandscapeMobile && (
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs md:text-sm xl:text-[14.5px] font-semibold text-white/90 mb-2 sm:mb-3.5">
                  {!isMobileLayout && (
                    <>
                      <span>{show.type === 'movie' ? 'Film' : 'Series'}</span>
                      <span className="text-white/60 font-bold">•</span>
                    </>
                  )}
                  <span>{show.genres[0] || 'Drama'}</span>
                  {!isMobileLayout && (
                    <>
                      <span className="text-white/60 font-bold">•</span>
                      <span>{show.releaseYear.split('-')[0].trim()}</span>
                    </>
                  )}
                  <span className="text-white/60 font-bold">•</span>
                  <span>{show.durationOrSeasons}</span>
                  <span className="text-white/60 font-bold">•</span>
                  <span>{show.maturityRating}</span>
                </div>
              )}

              {/* Two Pill Buttons: Play & More Info (identical heights) */}
              {!isLandscapeMobile && (
                <div className="flex items-center gap-3 sm:gap-4 pointer-events-auto">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlay(show);
                    }}
                    className="h-[38px] sm:h-[44px] xl:h-[48px] pl-4 pr-5.5 sm:pl-5 sm:pr-6.5 xl:pl-5.5 xl:pr-7 py-0 rounded-full bg-white hover:bg-white/90 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none text-black font-bold text-sm sm:text-base xl:text-[17px] tracking-wide leading-none flex items-center justify-center gap-0.5 shadow-xl cursor-pointer transition-colors"
                    aria-label={`${show.isAvailable === false ? 'Trailer' : isMobileLayout ? (show.type === 'movie' ? 'Play Movie' : 'Play Series') : 'Play'} ${show.title}`}
                  >
                    <svg className="w-6 h-6 sm:w-6 sm:h-6 xl:w-6.5 xl:h-6.5 -mr-0.5 shrink-0 fill-current" viewBox="0 0 24 24">
                      <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
                    </svg>
                    <span className="leading-none whitespace-nowrap">
                      {show.isAvailable === false
                        ? 'Trailer'
                        : isMobileLayout
                        ? show.type === 'movie'
                          ? 'Play Movie'
                          : 'Play Series'
                        : 'Play'}
                    </span>
                  </button>

                  {/* More Info button across all views (mobile, tablet, desktop) */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDetails(show, { sourceFeedType: 'other' });
                    }}
                    className="h-[38px] sm:h-[44px] xl:h-[48px] px-4.5 sm:px-5.5 xl:px-6 py-0 rounded-full bg-white/20 hover:bg-white/30 backdrop-blur-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none text-white font-semibold text-sm sm:text-base xl:text-[17px] leading-none flex items-center justify-center transition-colors cursor-pointer shadow-md"
                    aria-label={`More info about ${show.title}`}
                  >
                    <span className="leading-none">More Info</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
