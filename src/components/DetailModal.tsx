import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import { Show, Episode, AdminSettings, CastMember, TrailerItem, DetailsOriginMeta, AdDeviceLayout, MoreInfoAdSection } from '../types';
import { ShowTitleLogo } from './ShowTitleLogo';
import { ShareModal } from './ShareModal';
import { ShareArrowIcon } from './ShareArrowIcon';
import { MobileReactionButton } from './MobileReactionButton';
import { normalizeActorKey } from '../utils/actorIndex';
import { attachHlsVideo } from '../utils/hlsHelper';
import { MediaImage } from './MediaImage';
import { getRelatedMoreLikeThisShows } from '../utils/feedEngine';
import { AdTileBanner } from './AdTileBanner';
import { detectIsMobileDevice, useDeviceLayout } from '../utils/deviceLayout';
import {
  notifyPreviewStarted,
  getMoreInfoPreviewKey,
  recordMoreInfoPreviewTime,
  getResumableMoreInfoPreviewTime,
  clearMoreInfoPreviewTime
} from '../utils/previewResumeTracker';
import { shareShowNative } from '../utils/haptics';
import {
  X,
  Plus,
  Check,
  ThumbsUp,
  Volume2,
  VolumeX,
  ChevronDown,
  Tv,
  Film,
  Sparkles,
  ExternalLink,
  Clock,
  Calendar,
  Subtitles,
  Filter,
  Bookmark,
  ChevronLeft,
  RotateCcw,
  Download,
  Info
} from 'lucide-react';

import {
  WatchProgressItem,
  formatProgressTime,
  isWatchedToCompletion,
  getEpisodeNextAppearOffsetSec
} from '../utils/watchProgress';
import { parseTimeToSeconds } from './EmbedPlayerModal';
import { resolveShowPlaybackState } from '../utils/episodeLabel';
import { getLogoShrunkScale } from '../utils/logoShrink';
import { acquireScrollLock, releaseScrollLock } from '../utils/scrollLock';

interface DetailModalProps {
  show: Show | null;
  allShows?: Show[];
  adminSettings: AdminSettings;
  isInWatchlist: boolean;
  watchlist?: string[];
  watchProgress?: WatchProgressItem;
  onToggleWatchlist: (showId: string) => void;
  onClose: (skipHistoryPush?: boolean) => void;
  onSelectShow?: (show: Show) => void;
  onSelectActor?: (actor: CastMember) => void;
  onSelectGenre?: (genre: string) => void;
  onUpdateShowBlog?: (showId: string, updatedBlog: Show['blog']) => void;
  onWatchInFullPlayer?: (show: Show, episode?: Episode | null, trailer?: TrailerItem | null, initialSeekTime?: number) => void;
  onPlayShow?: (show: Show) => void;
  initialVideoMode?: 'trailer' | 'episode';
  initialEpisodeId?: string | null;
  initialTrailerId?: string | null;
  initialSubView?: 'main' | 'cast' | 'blog';
  onSubViewChange?: (view: 'main' | 'cast' | 'blog', meta?: { episode?: Episode | null; trailer?: TrailerItem | null }) => void;
  top10ShowIds?: string[];
  isGlobalMuted?: boolean;
  onToggleGlobalMute?: () => void;
  isFullPlayerOpen?: boolean;
  isPaused?: boolean;
  onMobileSeasonSheetChange?: (isOpen: boolean) => void;
  onMobileInfoSheetChange?: (isOpen: boolean) => void;
  likedShowIds?: string[];
  onToggleLike?: (showId: string) => void;
  originMeta?: DetailsOriginMeta | null;
  currentAdLayout?: AdDeviceLayout;
  onNavigateInternal?: (path: string) => void;
}

const EMPTY_DETAIL_SHOWS: Show[] = [];
const EMPTY_DETAIL_STRINGS: string[] = [];

export const DetailModal: React.FC<DetailModalProps> = ({
  show,
  allShows = EMPTY_DETAIL_SHOWS,
  adminSettings,
  isInWatchlist,
  watchlist = EMPTY_DETAIL_STRINGS,
  watchProgress,
  onToggleWatchlist,
  onClose,
  onSelectShow,
  onSelectActor,
  onSelectGenre,
  onUpdateShowBlog,
  onWatchInFullPlayer,
  onPlayShow,
  initialVideoMode = 'trailer',
  initialEpisodeId = null,
  initialTrailerId = null,
  initialSubView = 'main',
  onSubViewChange,
  top10ShowIds = EMPTY_DETAIL_STRINGS,
  isGlobalMuted = false,
  onToggleGlobalMute,
  isFullPlayerOpen = false,
  isPaused = false,
  onMobileSeasonSheetChange,
  onMobileInfoSheetChange,
  likedShowIds,
  onToggleLike,
  originMeta,
  currentAdLayout,
  onNavigateInternal
}) => {
  if (!show) return null;

  const isExternalPausedRef = useRef<boolean>(isPaused);
  isExternalPausedRef.current = isPaused;
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const renderMoreInfoAdForSection = (section: MoreInfoAdSection) => {
    const resolvedLayout: AdDeviceLayout =
      currentAdLayout || (detectIsMobileDevice() ? 'mobile' : 'desktop');
    const enabled =
      Boolean(adminSettings.moreInfoAdEnabled) &&
      (adminSettings.moreInfoAdLayouts || ['desktop', 'laptop', 'tablet', 'mobile']).includes(resolvedLayout);
    const targetPlacement: MoreInfoAdSection = adminSettings.moreInfoAdPlacement || 'episodes';
    if (!enabled || targetPlacement !== section) return null;

    const useCustom = Boolean(adminSettings.moreInfoAdUseCustomCreative);
    const useMobileBase = resolvedLayout === 'mobile' && Boolean(adminSettings.adTileSeparateMobile);

    return (
      <div className={resolvedLayout === 'mobile' ? 'bg-black py-2' : 'bg-[#181818] py-3 px-6 md:px-10'}>
        <AdTileBanner
          title={useCustom ? adminSettings.moreInfoAdTitle : useMobileBase ? adminSettings.adTileMobileTitle : adminSettings.adTileTitle}
          subtitle={useCustom ? adminSettings.moreInfoAdSubtitle : useMobileBase ? adminSettings.adTileMobileSubtitle : adminSettings.adTileSubtitle}
          buttonText={useCustom ? adminSettings.moreInfoAdButtonText : useMobileBase ? adminSettings.adTileMobileButtonText : adminSettings.adTileButtonText}
          buttonUrl={useCustom ? adminSettings.moreInfoAdButtonUrl : useMobileBase ? adminSettings.adTileMobileButtonUrl : adminSettings.adTileButtonUrl}
          imageUrl={useCustom ? adminSettings.moreInfoAdImageUrl : useMobileBase ? adminSettings.adTileMobileImageUrl : adminSettings.adTileImageUrl}
          logoImageUrl={useCustom ? adminSettings.moreInfoAdLogoImageUrl : useMobileBase ? adminSettings.adTileMobileLogoImageUrl : adminSettings.adTileLogoImageUrl}
          containerMode={useCustom ? (adminSettings.moreInfoAdContainerMode || 'contained') : useMobileBase ? (adminSettings.adTileMobileContainerMode || 'contained') : (adminSettings.adTileContainerMode || 'contained')}
          aspectHeight={useCustom ? (adminSettings.moreInfoAdAspectHeight || 'default') : useMobileBase ? (adminSettings.adTileMobileAspectHeight || 'default') : (adminSettings.adTileAspectHeight || 'default')}
          imageGlare={useCustom ? (adminSettings.moreInfoAdImageGlare !== false) : useMobileBase ? (adminSettings.adTileMobileImageGlare !== false) : (adminSettings.adTileImageGlare !== false)}
          badgePosition={useCustom ? (adminSettings.moreInfoAdBadgePosition || 'bottom_left') : useMobileBase ? (adminSettings.adTileMobileBadgePosition || adminSettings.adTileBadgePosition || 'bottom_left') : (adminSettings.adTileBadgePosition || 'bottom_left')}
          textPosition={useCustom ? (adminSettings.moreInfoAdTextPosition || 'center') : useMobileBase ? (adminSettings.adTileMobileTextPosition || adminSettings.adTileTextPosition || 'center') : (adminSettings.adTileTextPosition || 'center')}
          buttonPosition={useCustom ? (adminSettings.moreInfoAdButtonPosition || 'center') : useMobileBase ? (adminSettings.adTileMobileButtonPosition || adminSettings.adTileButtonPosition || 'center') : (adminSettings.adTileButtonPosition || 'center')}
          showCloseButton={useCustom ? Boolean(adminSettings.moreInfoAdShowCloseButton) : useMobileBase ? Boolean(adminSettings.adTileMobileShowCloseButton ?? adminSettings.adTileShowCloseButton) : Boolean(adminSettings.adTileShowCloseButton)}
          onNavigateInternal={(path) => {
            onClose(true);
            onNavigateInternal?.(path);
          }}
        />
      </div>
    );
  };

  const { isMobile: detectedMobileForLandscape, isLandscape: isDetailLandscape } = useDeviceLayout();
  const isDetailMobileLandscape = detectedMobileForLandscape && isDetailLandscape;

  // Local watchlist state synced with watchlist prop for instantaneous responsive UI feedback
  const [localWatchlist, setLocalWatchlist] = useState<string[]>(watchlist || []);
  const [watchlistToast, setWatchlistToast] = useState<{ id: string; message: string } | null>(null);

  const watchlistResetKey = (watchlist || EMPTY_DETAIL_STRINGS).join('|');
  useEffect(() => {
    const next = watchlist || EMPTY_DETAIL_STRINGS;
    setLocalWatchlist((prev) =>
      prev.length === next.length && prev.every((id, idx) => id === next[idx]) ? prev : next
    );
  }, [watchlistResetKey, watchlist]);

  // Find initial episode if provided in deep link
  const initialFoundEpisode = useMemo(() => {
    if (initialEpisodeId && show.seasons) {
      for (const sea of show.seasons) {
        const found = sea.episodes.find((e) => e.id === initialEpisodeId);
        if (found) return found;
      }
    }
    return show.seasons && show.seasons[0]?.episodes[0] ? show.seasons[0].episodes[0] : null;
  }, [show, initialEpisodeId]);

  const defaultSeasonNumber = useMemo(() => {
    const validSeasons = show.seasons || [];
    if (initialEpisodeId && initialFoundEpisode?.seasonNumber) {
      return initialFoundEpisode.seasonNumber;
    }
    if (watchProgress && validSeasons.length > 0) {
      const resolved = resolveShowPlaybackState(show, watchProgress);
      if (resolved.seasonNumber && validSeasons.some((s) => s.seasonNumber === resolved.seasonNumber)) {
        return resolved.seasonNumber;
      }
      if (watchProgress.seasonNumber && validSeasons.some((s) => s.seasonNumber === watchProgress.seasonNumber)) {
        return watchProgress.seasonNumber;
      }
    }
    return initialFoundEpisode?.seasonNumber || validSeasons[0]?.seasonNumber || 1;
  }, [show, initialEpisodeId, initialFoundEpisode, watchProgress]);

  const [selectedSeasonNumber, setSelectedSeasonNumber] = useState<number>(defaultSeasonNumber);
  const [selectedEpisode, setSelectedEpisode] = useState<Episode | null>(initialFoundEpisode);

  const lastInitSeasonKeyRef = useRef<string>('');
  useEffect(() => {
    const key = `${show.id}:${initialEpisodeId || ''}`;
    if (lastInitSeasonKeyRef.current !== key) {
      lastInitSeasonKeyRef.current = key;
      setSelectedSeasonNumber(defaultSeasonNumber);
    }
  }, [show.id, initialEpisodeId, defaultSeasonNumber]);
  const [activePlaybackSource, setActivePlaybackSource] = useState<'trailer' | 'episode' | 'clip'>(
    initialVideoMode === 'episode' && initialFoundEpisode ? 'episode' : 'trailer'
  );

  // Mobile layout detection: preserves Mobile Layout in portrait AND landscape on phones
  const [isMobileLayout, setIsMobileLayout] = useState<boolean>(() => detectIsMobileDevice());
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720
  }));

  useEffect(() => {
    const handleResize = () => {
      setIsMobileLayout(detectIsMobileDevice());
      setViewportSize({
        w: window.innerWidth,
        h: window.innerHeight
      });
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  // Find initial trailer if provided in deep link
  const initialFoundTrailer = useMemo(() => {
    if (initialTrailerId && show.trailersAndMore) {
      return show.trailersAndMore.find((t) => t.id === initialTrailerId) || null;
    }
    return null;
  }, [show, initialTrailerId]);

  const [customVideoUrl, setCustomVideoUrl] = useState<string | null>(
    initialFoundTrailer ? initialFoundTrailer.videoUrl : null
  );

  // Video URL to play in top hero preview:
  // Previews MUST NEVER play an episode stream; always play official trailer / preview video only.
  const currentVideoSrc = useMemo(() => {
    if (customVideoUrl) return customVideoUrl;

    const isValidDirectVideo = (url?: string) =>
      Boolean(
        url &&
        !url.includes('youtube.com') &&
        !url.includes('youtu.be') &&
        !url.includes('dailymotion.com') &&
        !url.includes('dai.ly')
      );

    if (isValidDirectVideo(show.detailPreviewUrl)) {
      return show.detailPreviewUrl;
    }
    if (isValidDirectVideo(show.popoutPreviewUrl)) {
      return show.popoutPreviewUrl;
    }
    if (isValidDirectVideo(show.trailerUrl)) {
      return show.trailerUrl;
    }
    if (isValidDirectVideo(show.hoverPreviewUrl)) {
      return show.hoverPreviewUrl;
    }
    return '';
  }, [customVideoUrl, show.detailPreviewUrl, show.popoutPreviewUrl, show.trailerUrl, show.hoverPreviewUrl]);

  // Audio & Like states
  const [localMuted, setLocalMuted] = useState<boolean>(false);
  const isMuted = onToggleGlobalMute ? isGlobalMuted : localMuted;
  const [localLiked, setLocalLiked] = useState<boolean>(false);
  const isLiked = likedShowIds ? likedShowIds.includes(show.id) : localLiked;
  const handleLikeAction = () => {
    if (onToggleLike) {
      onToggleLike(show.id);
    } else {
      setLocalLiked((prev) => !prev);
    }
  };
  const [copyFeedback, setCopyFeedback] = useState<boolean>(false);
  const [isSeasonDropdownOpen, setIsSeasonDropdownOpen] = useState<boolean>(false);
  const [isTitleShrunk, setIsTitleShrunk] = useState<boolean>(false);
  const [desktopLogoShrunkScale, setDesktopLogoShrunkScale] = useState<number>(0.88);
  const desktopLogoNaturalSizeRef = useRef<{ w: number; h: number } | null>(null);
  const desktopBackdrop = show.moreInfoBackdropUrl || show.backdropUrl || show.posterLandscapeUrl || '';
  const mobileBackdrop = show.mobileMoreInfoBackdropUrl || show.moreInfoBackdropUrl || show.backdropUrl || show.posterLandscapeUrl || '';
  const [modalBackdropSrc, setModalBackdropSrc] = useState<string>(
    isMobileLayout ? mobileBackdrop : desktopBackdrop
  );
  const [backdropImgError, setBackdropImgError] = useState<boolean>(false);

  useEffect(() => {
    setModalBackdropSrc(isMobileLayout ? mobileBackdrop : desktopBackdrop);
    setBackdropImgError(false);
  }, [isMobileLayout, mobileBackdrop, desktopBackdrop]);

  const [shouldLoadPreview, setShouldLoadPreview] = useState<boolean>(false);
  const [isVideoPlaying, setIsVideoPlaying] = useState<boolean>(false);
  const [videoError, setVideoError] = useState<boolean>(false);
  const [isPreviewEnded, setIsPreviewEnded] = useState<boolean>(false);
  const [isPausedByScroll, setIsPausedByScroll] = useState<boolean>(false);
  const isPausedByScrollRef = useRef<boolean>(false);
  const isPreviewEndedRef = useRef<boolean>(false);

  // Unified playback state (handles Play / Resume / >=90% Next Episode and single-season E1 rule)
  const playbackState = useMemo(
    () => resolveShowPlaybackState(show, watchProgress),
    [show, watchProgress]
  );

  // Mobile scroll-linked back button visibility (hides smoothly upward on downward scroll, slides back down on upward scroll)
  const [isMobileBackBtnHidden, setIsMobileBackBtnHidden] = useState<boolean>(false);
  const mobileLastScrollTopRef = useRef<number>(0);
  const [mobileTrailerAspect, setMobileTrailerAspect] = useState<number>(16 / 9);

  useEffect(() => {
    setIsMobileBackBtnHidden(false);
    mobileLastScrollTopRef.current = 0;
    setMobileTrailerAspect(16 / 9);
  }, [show.id, isMobileLayout]);

  useEffect(() => {
    if (!isMobileLayout) return;
    const sc = scrollContainerRef.current;
    if (!sc) return;

    mobileLastScrollTopRef.current = sc.scrollTop;

    const handleMobileScroll = () => {
      const currentTop = sc.scrollTop;
      const delta = currentTop - mobileLastScrollTopRef.current;
      mobileLastScrollTopRef.current = currentTop;

      if (currentTop <= 8) {
        setIsMobileBackBtnHidden(false);
        return;
      }

      if (delta > 3 && currentTop > 12) {
        setIsMobileBackBtnHidden(true);
      } else if (delta < -3) {
        setIsMobileBackBtnHidden(false);
      }
    };

    sc.addEventListener('scroll', handleMobileScroll, { passive: true });
    return () => {
      sc.removeEventListener('scroll', handleMobileScroll);
    };
  }, [isMobileLayout, show.id]);

  // More Like This expanded state (matches Netflix circular dropdown button in screenshot)
  const [isMoreLikeThisExpanded, setIsMoreLikeThisExpanded] = useState<boolean>(false);
  // Cast view expanded state for multiple appearances actors
  const [isCastExpanded, setIsCastExpanded] = useState<boolean>(false);
  // Synopsis clamped/expanded state
  const [isSynopsisExpanded, setIsSynopsisExpanded] = useState<boolean>(false);

  // Secondary sub-views (Cast Pool & Blog) initialized from deep link if tab is specified
  const [isCastViewOpen, setIsCastViewOpen] = useState<boolean>(initialSubView === 'cast');
  const [isBlogViewOpen, setIsBlogViewOpen] = useState<boolean>(initialSubView === 'blog');
  const [selectedActorForBio, setSelectedActorForBio] = useState<CastMember | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const heroBannerRef = useRef<HTMLDivElement>(null);
  const blogContainerRef = useRef<HTMLDivElement>(null);
  const castContainerRef = useRef<HTMLDivElement>(null);
  const heroLogoRef = useRef<HTMLDivElement>(null);
  const playButtonRef = useRef<HTMLButtonElement>(null);

  // Seasons info
  const seasons = show.seasons || [];
  const currentSeason =
    seasons.find((s) => s.seasonNumber === selectedSeasonNumber) || seasons[0] || {
      seasonNumber: 1,
      title: 'Season 1',
      episodes: []
    };

  const shrinkTimerRef = useRef<number | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  const hasTriggeredShrinkRef = useRef<boolean>(false);

  // Mobile layout state & controls
  const hasEpisodes =
    show.type === 'series' &&
    show.isAvailable !== false &&
    seasons.some((s) => s.episodes && s.episodes.length > 0);
  const isAvailableMovie = show.type === 'movie' && show.isAvailable !== false;

  const getDefaultMobileTab = (targetShow: Show): 'episodes' | 'trailers' | 'moreLikeThis' => {
    const hasAvailEpisodes =
      targetShow.type === 'series' &&
      targetShow.isAvailable !== false &&
      Boolean(targetShow.seasons?.some((s) => s.episodes && s.episodes.length > 0));
    if (hasAvailEpisodes) return 'episodes';
    if (targetShow.type === 'movie' && targetShow.isAvailable !== false) {
      return 'moreLikeThis';
    }
    return 'trailers';
  };

  const hasWhereToWatch = Boolean(
    adminSettings.enableWhereToWatch &&
      show.whereToWatchEnabled !== false &&
      show.whereToWatch &&
      show.whereToWatch.length > 0
  );

  const [mobileActiveTab, setMobileActiveTab] = useState<'episodes' | 'trailers' | 'moreLikeThis'>(
    () => getDefaultMobileTab(show)
  );
  const [isMobileInfoPageOpen, setIsMobileInfoPageOpen] = useState<boolean>(false);
  const [isMobileSeasonDropdownOpen, setIsMobileSeasonDropdownOpen] = useState<boolean>(false);
  const [seasonSheetDragY, setSeasonSheetDragY] = useState<number>(0);
  const [isSeasonSheetDragging, setIsSeasonSheetDragging] = useState<boolean>(false);
  const seasonTouchStartYRef = useRef<number>(0);

  const handleSeasonTouchStart = (e: React.TouchEvent) => {
    seasonTouchStartYRef.current = e.touches[0].clientY;
    setIsSeasonSheetDragging(true);
  };
  const handleSeasonTouchMove = (e: React.TouchEvent) => {
    if (!isSeasonSheetDragging) return;
    const delta = e.touches[0].clientY - seasonTouchStartYRef.current;
    if (delta > 0) {
      setSeasonSheetDragY(delta);
    } else {
      setSeasonSheetDragY(0);
    }
  };
  const handleSeasonTouchEnd = () => {
    setIsSeasonSheetDragging(false);
    if (seasonSheetDragY > 60) {
      setIsMobileSeasonDropdownOpen(false);
    }
    setSeasonSheetDragY(0);
  };
  const handleSeasonMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    seasonTouchStartYRef.current = e.clientY;
    setIsSeasonSheetDragging(true);
    const onMove = (ev: MouseEvent) => {
      const delta = ev.clientY - seasonTouchStartYRef.current;
      setSeasonSheetDragY(delta > 0 ? delta : 0);
    };
    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setIsSeasonSheetDragging(false);
      if (ev.clientY - seasonTouchStartYRef.current > 60) {
        setIsMobileSeasonDropdownOpen(false);
      }
      setSeasonSheetDragY(0);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const [isShareModalOpen, setIsShareModalOpen] = useState<boolean>(false);

  useEffect(() => {
    onMobileSeasonSheetChange?.(isMobileSeasonDropdownOpen);
    return () => {
      onMobileSeasonSheetChange?.(false);
    };
  }, [isMobileSeasonDropdownOpen, onMobileSeasonSheetChange]);

  useEffect(() => {
    onMobileInfoSheetChange?.(isMobileInfoPageOpen);
    return () => {
      onMobileInfoSheetChange?.(false);
    };
  }, [isMobileInfoPageOpen, onMobileInfoSheetChange]);

  // Mobile trailer player state: preloads immediately; autoplays at 2s if loaded, otherwise at 5s; shows loading spinner in play button while loading
  const [hasStartedTrailer, setHasStartedTrailer] = useState<boolean>(false);
  const [isMobileTrailerPlaying, setIsMobileTrailerPlaying] = useState<boolean>(false);
  const [isMobileTrailerLoading, setIsMobileTrailerLoading] = useState<boolean>(false);
  const [isMobileTrailerEnded, setIsMobileTrailerEnded] = useState<boolean>(false);
  const [isMobileTrailerControlsVisible, setIsMobileTrailerControlsVisible] = useState<boolean>(true);
  const [mobileTrailerCurrentTime, setMobileTrailerCurrentTime] = useState<number>(0);
  const [mobileTrailerDuration, setMobileTrailerDuration] = useState<number>(0);
  const [isMobileTrailerMuted, setIsMobileTrailerMuted] = useState<boolean>(isMuted);
  const [showPosterAfterPause, setShowPosterAfterPause] = useState<boolean>(false);
  const [hasMobileVideoFrame, setHasMobileVideoFrame] = useState<boolean>(false);
  const [mobileTapFlash, setMobileTapFlash] = useState<'play' | 'pause' | null>(null);
  const mobileVideoRef = useRef<HTMLVideoElement>(null);
  const mobileSavedTimeRef = useRef<number>(getResumableMoreInfoPreviewTime(show.id));
  const pendingDesktopResumeTimeRef = useRef<number>(getResumableMoreInfoPreviewTime(show.id));
  const mobilePausedByFullPlayerRef = useRef<boolean>(false);
  const mobileShouldResumeOnReturnRef = useRef<boolean>(false);
  const mobilePendingReturnPlayRef = useRef<boolean>(false);
  const mobileReturnWindowUntilRef = useRef<number>(0);
  const mobileReturnResumeTimerRef = useRef<number | null>(null);
  const mobilePreviewReadyRef = useRef<boolean>(false);
  const mobileAutoplayCanceledRef = useRef<boolean>(false);
  const mobileAutoplay2sTimerRef = useRef<number | null>(null);
  const mobileAutoplay5sTimerRef = useRef<number | null>(null);
  const mobileTapFlashTimerRef = useRef<number | null>(null);

  const mobileControlsTimerRef = useRef<number | null>(null);
  const mobilePausePosterTimerRef = useRef<number | null>(null);

  const triggerMobileTapFlash = (mode: 'play' | 'pause') => {
    setMobileTapFlash(mode);
    if (mobileTapFlashTimerRef.current) {
      window.clearTimeout(mobileTapFlashTimerRef.current);
    }
    mobileTapFlashTimerRef.current = window.setTimeout(() => {
      setMobileTapFlash(null);
      mobileTapFlashTimerRef.current = null;
    }, 450);
  };

  const clearMobileAutoplayTimers = () => {
    if (mobileAutoplay2sTimerRef.current) {
      window.clearTimeout(mobileAutoplay2sTimerRef.current);
      mobileAutoplay2sTimerRef.current = null;
    }
    if (mobileAutoplay5sTimerRef.current) {
      window.clearTimeout(mobileAutoplay5sTimerRef.current);
      mobileAutoplay5sTimerRef.current = null;
    }
  };

  const clearMobileControlsTimer = () => {
    if (mobileControlsTimerRef.current) {
      window.clearTimeout(mobileControlsTimerRef.current);
      mobileControlsTimerRef.current = null;
    }
  };

  const clearMobilePausePosterTimer = () => {
    if (mobilePausePosterTimerRef.current) {
      window.clearTimeout(mobilePausePosterTimerRef.current);
      mobilePausePosterTimerRef.current = null;
    }
  };

  const clearMobileReturnResumeTimer = () => {
    if (mobileReturnResumeTimerRef.current) {
      window.clearTimeout(mobileReturnResumeTimerRef.current);
      mobileReturnResumeTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearMobileAutoplayTimers();
      clearMobileReturnResumeTimer();
      clearMobileControlsTimer();
      clearMobilePausePosterTimer();
      if (mobileTapFlashTimerRef.current) {
        window.clearTimeout(mobileTapFlashTimerRef.current);
      }
    };
  }, []);

  // Mobile Swipe/Drag-to-Dismiss & Collapse-to-Card Animation Handler
  const [mobileDragY, setMobileDragY] = useState<number>(0);
  const [isMobileDragging, setIsMobileDragging] = useState<boolean>(false);
  const [mobileCollapseTransform, setMobileCollapseTransform] = useState<{
    dx: number;
    dy: number;
    scale: number;
    opacity: number;
    animType?: 'slide_down' | 'slide_right' | 'fade_fast';
  } | null>(null);
  const [flyingPosterState, setFlyingPosterState] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    opacity: number;
    borderRadius: string;
    cardPosterUrl: string;
    fallbackBaseUrl?: string;
    bannerPosterUrl: string;
    showBannerLayer: boolean;
    transitionMs: number;
    glareMode?: 'mobile' | 'desktop' | 'none';
    gpuTransform?: {
      transform: string;
      clipPath: string;
    };
  } | null>(null);
  const [isMobileOpeningHidingContent, setIsMobileOpeningHidingContent] = useState<boolean>(() => {
    const isPortraitNow =
      typeof window === 'undefined' ? true : window.innerHeight >= window.innerWidth;
    return Boolean(
      detectIsMobileDevice() &&
        isPortraitNow &&
        originMeta?.sourceFeedType === 'normal' &&
        originMeta.element?.isConnected
    );
  });
  const [mobileLowerContentStyle, setMobileLowerContentStyle] = useState<{
    opacity: number;
    transform: string;
    transition: string;
  } | null>(null);
  const [desktopModalTransform, setDesktopModalTransform] = useState<{
    transform: string;
    opacity: number;
    transition: string;
    borderRadius?: string;
    transformOrigin?: string;
  } | null>(null);
  const [isClosingDesktop, setIsClosingDesktop] = useState<boolean>(false);
  const [isDesktopScrimVisible, setIsDesktopScrimVisible] = useState<boolean>(false);
  const desktopCardRef = useRef<HTMLDivElement>(null);
  const mobileTouchStartPosRef = useRef<{ x: number; y: number; locked: 'x' | 'y' | null } | null>(null);
  const mobileTouchSamplesRef = useRef<Array<{ y: number; t: number }>>([]);
  const mobileModalContainerRef = useRef<HTMLDivElement>(null);
  const mobileHeroBannerRef = useRef<HTMLDivElement>(null);
  const isClosingMobileRef = useRef<boolean>(false);
  const mobileDragYRef = useRef<number>(0);
  const mobilePeakDragYRef = useRef<number>(0);
  const [collapseBackdropBlurPx, setCollapseBackdropBlurPx] = useState<number>(0);
  const isNormalFeedOrigin = originMeta?.sourceFeedType === 'normal' && Boolean(originMeta.element?.isConnected);

  const originRestoreMetaRef = useRef<{
    el: HTMLElement;
    prevOpacity: string;
    prevPointerEvents: string;
    prevTransition: string;
    restored: boolean;
  } | null>(null);

  const restoreOriginElementBeforeClose = useCallback(() => {
    const meta = originRestoreMetaRef.current;
    if (!meta || meta.restored) return;
    meta.restored = true;
    try {
      if (meta.el.isConnected) {
        meta.el.style.transition = 'none';
        meta.el.style.opacity = meta.prevOpacity;
        meta.el.style.pointerEvents = meta.prevPointerEvents;
        void meta.el.offsetWidth;
        const capturedEl = meta.el;
        const capturedTransition = meta.prevTransition;
        window.setTimeout(() => {
          try {
            if (capturedEl.isConnected) {
              capturedEl.style.transition = capturedTransition;
            }
          } catch {}
        }, 75);
      }
    } catch {}
  }, []);

  // Keep the clicked normal feed card slot visually empty in its row while More Info is open,
  // dragging down, or collapsing back — restoring it synchronously without CSS opacity fade before overlay unmount so it never flickers.
  useLayoutEffect(() => {
    if (originMeta?.sourceFeedType !== 'normal' || !originMeta.element) {
      originRestoreMetaRef.current = null;
      return;
    }
    const el = originMeta.element;
    const prevOpacity = el.style.opacity;
    const prevPointerEvents = el.style.pointerEvents;
    const prevTransition = el.style.transition;
    originRestoreMetaRef.current = {
      el,
      prevOpacity,
      prevPointerEvents,
      prevTransition,
      restored: false
    };
    el.style.transition = 'none';
    el.style.opacity = '0';
    el.style.pointerEvents = 'none';
    void el.offsetWidth;
    return () => {
      if (originRestoreMetaRef.current && !originRestoreMetaRef.current.restored) {
        try {
          if (el.isConnected) {
            el.style.transition = 'none';
            el.style.opacity = prevOpacity;
            el.style.pointerEvents = prevPointerEvents;
            void el.offsetWidth;
            window.setTimeout(() => {
              try {
                if (el.isConnected) {
                  el.style.transition = prevTransition;
                }
              } catch {}
            }, 75);
          }
        } catch {}
      }
      originRestoreMetaRef.current = null;
    };
  }, [originMeta?.element, originMeta?.sourceFeedType, show.id]);

  // Compute GPU-composited transform + clip-path mapping a card rect onto a fixed hero box (zero layout reflow & zero aspect distortion)
  const computeCardClipTransform = (
    cardRect: { left: number; top: number; width: number; height: number },
    heroBox: { left: number; top: number; width: number; height: number },
    cardRadius = 8
  ) => {
    const safeHeroW = Math.max(1, heroBox.width);
    const safeHeroH = Math.max(1, heroBox.height);
    const s = Math.max(cardRect.width / safeHeroW, cardRect.height / safeHeroH);
    const scaledW = safeHeroW * s;
    const scaledH = safeHeroH * s;
    const tx = cardRect.left - (scaledW - cardRect.width) / 2 - heroBox.left;
    const ty = cardRect.top - (scaledH - cardRect.height) / 2 - heroBox.top;
    const cropX = Math.max(0, (scaledW - cardRect.width) / (2 * Math.max(s, 0.001)));
    const cropY = Math.max(0, (scaledH - cardRect.height) / (2 * Math.max(s, 0.001)));
    const r = Math.min(28, cardRadius / Math.max(s, 0.05));
    return {
      transform: `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${s.toFixed(5)})`,
      clipPath: `inset(${cropY.toFixed(2)}px ${cropX.toFixed(2)}px ${cropY.toFixed(2)}px ${cropX.toFixed(2)}px round ${r.toFixed(2)}px)`
    };
  };

  // Mobile Opening Animation:
  // Normal feed: card leaves exact slot -> glides to top 16:9 hero banner via pure GPU transform + clip-path -> lower content enters seamlessly.
  // Non-normal feed: clean slide/rise over transparent background.
  useLayoutEffect(() => {
    isClosingMobileRef.current = false;
    setMobileCollapseTransform(null);
    setFlyingPosterState(null);
    setMobileDragY(0);
    mobileDragYRef.current = 0;
    mobilePeakDragYRef.current = 0;
    setCollapseBackdropBlurPx(0);

    if (!isMobileLayout) {
      setIsMobileOpeningHidingContent(false);
      setMobileLowerContentStyle(null);
      return;
    }

    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
    const isLandscapeNow = vw > vh;
    const targetH = Math.round(vw * (9 / 16));
    const bannerSrc = mobileBackdrop || desktopBackdrop;

    // In mobile landscape, never run portrait full-width fly-in so left black space & glare are visible from frame 0
    if (!isLandscapeNow && isNormalFeedOrigin && originMeta?.element) {
      const originRect = originMeta.element.getBoundingClientRect();
      if (originRect.width > 12 && originRect.height > 12) {
        const heroBox = { left: 0, top: 0, width: vw, height: targetH };
        const startGpu = computeCardClipTransform(originRect, heroBox, 7);
        setIsMobileOpeningHidingContent(true);
        setMobileLowerContentStyle({
          opacity: 0,
          transform: 'translate3d(0, 26px, 0)',
          transition: 'none'
        });
        setFlyingPosterState({
          left: 0,
          top: 0,
          width: vw,
          height: targetH,
          opacity: 1,
          borderRadius: '0px',
          cardPosterUrl: bannerSrc,
          fallbackBaseUrl: originMeta?.posterUrl || show.posterLandscapeUrl || '',
          bannerPosterUrl: '',
          showBannerLayer: false,
          transitionMs: 0,
          glareMode: 'mobile',
          gpuTransform: startGpu
        });

        let innerRaf = 0;
        let revealTimer: number | null = null;
        let midTimer: number | null = null;
        let doneTimer: number | null = null;

        const outerRaf = requestAnimationFrame(() => {
          innerRaf = requestAnimationFrame(() => {
            setFlyingPosterState((prev) =>
              prev
                ? {
                    ...prev,
                    transitionMs: 280,
                    gpuTransform: {
                      transform: 'translate3d(0px, 0px, 0) scale(1)',
                      clipPath: 'inset(0px 0px 0px 0px round 20px 20px 0px 0px)'
                    }
                  }
                : null
            );
            setMobileLowerContentStyle({
              opacity: 1,
              transform: 'translate3d(0, 0, 0)',
              transition: 'opacity 180ms ease-out 110ms, transform 240ms cubic-bezier(0.22, 1, 0.36, 1) 95ms'
            });
          });
        });

        // Paint real hero backdrop underneath BEFORE flying overlay dissolves so it never disappears for even a frame
        revealTimer = window.setTimeout(() => {
          setIsMobileOpeningHidingContent(false);
        }, 230);

        midTimer = window.setTimeout(() => {
          setFlyingPosterState((prev) =>
            prev ? { ...prev, opacity: 0, transitionMs: 65 } : null
          );
          doneTimer = window.setTimeout(() => {
            setFlyingPosterState(null);
            setMobileLowerContentStyle(null);
          }, 70);
        }, 295);

        return () => {
          cancelAnimationFrame(outerRaf);
          cancelAnimationFrame(innerRaf);
          if (revealTimer) window.clearTimeout(revealTimer);
          if (midTimer) window.clearTimeout(midTimer);
          if (doneTimer) window.clearTimeout(doneTimer);
        };
      }
    }

    // Non-normal feed on mobile: clean subtle rise-up over transparent background
    setIsMobileOpeningHidingContent(false);
    setMobileLowerContentStyle({
      opacity: 0,
      transform: 'translate3d(0, 26px, 0)',
      transition: 'none'
    });
    let innerRaf = 0;
    const outerRaf = requestAnimationFrame(() => {
      innerRaf = requestAnimationFrame(() => {
        setMobileLowerContentStyle({
          opacity: 1,
          transform: 'translate3d(0, 0, 0)',
          transition: 'opacity 200ms ease-out, transform 240ms cubic-bezier(0.22, 1, 0.36, 1)'
        });
      });
    });
    const clearTimer = window.setTimeout(() => {
      setMobileLowerContentStyle(null);
    }, 260);
    return () => {
      cancelAnimationFrame(outerRaf);
      cancelAnimationFrame(innerRaf);
      window.clearTimeout(clearTimer);
    };
  }, [show.id, isMobileLayout, isNormalFeedOrigin]);

  // Desktop Normal Modal More Info:
  // Opens from clicked 16:9 normal feed card using pure GPU transform + clip-path with the top hero banner image (zero jitter/reflow).
  useLayoutEffect(() => {
    if (isMobileLayout) return;
    setIsClosingDesktop(false);
    setIsDesktopScrimVisible(false);
    setFlyingPosterState(null);
    const cardEl = desktopCardRef.current;
    if (!cardEl) return;

    const clickedEl = originMeta?.element;
    const originRect =
      clickedEl && clickedEl.isConnected ? clickedEl.getBoundingClientRect() : null;
    const isLandscapeCardRect = Boolean(
      originRect &&
        originRect.width > 12 &&
        originRect.height > 12 &&
        originRect.width / originRect.height >= 1.35
    );
    const canAnimateFromOrigin = Boolean(
      originMeta?.sourceFeedType === 'normal' &&
        isLandscapeCardRect &&
        !isCastViewOpen &&
        !isBlogViewOpen
    );

    if (canAnimateFromOrigin && originRect) {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      // Measure un-transformed heroBannerRef rect synchronously before hiding desktopCardRef
      const heroRect = heroBannerRef.current?.getBoundingClientRect();
      const fallbackModalW = Math.min(780, Math.max(320, vw - 32));
      const heroBox = {
        left: heroRect && heroRect.width > 20 ? heroRect.left : Math.round((vw - fallbackModalW) / 2),
        top: heroRect && heroRect.height > 20 ? heroRect.top : 32,
        width: heroRect && heroRect.width > 20 ? heroRect.width : fallbackModalW,
        height: heroRect && heroRect.height > 20 ? heroRect.height : Math.round(fallbackModalW * (9 / 16))
      };
      const topBannerSrc = desktopBackdrop;
      const startGpu = computeCardClipTransform(originRect, heroBox, 8);

      // Keep desktop card at exact final position (no translate/scale shift) and only fade opacity underneath
      setDesktopModalTransform({
        transform: 'none',
        opacity: 0,
        transition: 'none'
      });
      setFlyingPosterState({
        left: heroBox.left,
        top: heroBox.top,
        width: heroBox.width,
        height: heroBox.height,
        opacity: 1,
        borderRadius: '0px',
        cardPosterUrl: topBannerSrc,
        fallbackBaseUrl: originMeta?.posterUrl || show.posterLandscapeUrl || '',
        bannerPosterUrl: '',
        showBannerLayer: false,
        transitionMs: 0,
        glareMode: 'desktop',
        gpuTransform: startGpu
      });

      let innerRaf = 0;
      let fadeOutTimer: number | null = null;
      let finishTimer: number | null = null;

      const outerRaf = requestAnimationFrame(() => {
        innerRaf = requestAnimationFrame(() => {
          setIsDesktopScrimVisible(true);
          setFlyingPosterState((prev) =>
            prev
              ? {
                  ...prev,
                  transitionMs: 280,
                  gpuTransform: {
                    transform: 'translate3d(0px, 0px, 0) scale(1)',
                    clipPath: 'inset(0px 0px 0px 0px round 16px 16px 0px 0px)'
                  }
                }
              : null
          );
          // Bring desktopCardRef to full 100% solid opacity early (done by ~200ms) well before the flying overlay dissolves
          setDesktopModalTransform({
            transform: 'none',
            opacity: 1,
            transition: 'opacity 145ms ease-out 55ms'
          });
        });
      });

      // Keep flying overlay at full opacity until flight finishes AND desktopCardRef is 100% solid, then reveal controls seamlessly
      fadeOutTimer = window.setTimeout(() => {
        setFlyingPosterState((prev) =>
          prev ? { ...prev, opacity: 0, transitionMs: 60 } : null
        );
      }, 300);

      finishTimer = window.setTimeout(() => {
        setFlyingPosterState(null);
        setDesktopModalTransform(null);
      }, 370);

      return () => {
        cancelAnimationFrame(outerRaf);
        cancelAnimationFrame(innerRaf);
        if (fadeOutTimer) window.clearTimeout(fadeOutTimer);
        if (finishTimer) window.clearTimeout(finishTimer);
      };
    }

    // Fallback when opened from non-16:9 / non-normal feeds (Stretchable, Special, Single Special, Hero, direct link, etc.)
    setDesktopModalTransform({
      transform: 'translate3d(0, 18px, 0) scale(0.92)',
      opacity: 0,
      transformOrigin: '50% 35%',
      transition: 'none'
    });
    let innerRaf = 0;
    let settleTimer: number | null = null;
    const outerRaf = requestAnimationFrame(() => {
      innerRaf = requestAnimationFrame(() => {
        setIsDesktopScrimVisible(true);
        setDesktopModalTransform({
          transform: 'translate3d(0, 0, 0) scale(1)',
          opacity: 1,
          transformOrigin: '50% 35%',
          transition: 'transform 300ms cubic-bezier(0.16, 1, 0.3, 1), opacity 220ms ease-out'
        });
        settleTimer = window.setTimeout(() => {
          setDesktopModalTransform(null);
        }, 320);
      });
    });
    return () => {
      cancelAnimationFrame(outerRaf);
      cancelAnimationFrame(innerRaf);
      if (settleTimer) window.clearTimeout(settleTimer);
    };
  }, [show.id, isMobileLayout]);

  const triggerMobileClose = (
    mode: 'back_button' | 'swipe_off_bottom' | 'fast_swipe' | 'slow_swipe',
    skipHistoryPush = false,
    vy = 0
  ) => {
    if (isClosingMobileRef.current) return;
    isClosingMobileRef.current = true;
    setIsMobileDragging(false);

    if (mobileVideoRef.current && !mobileVideoRef.current.paused) {
      mobileVideoRef.current.pause();
    }

    if (!isMobileLayout) {
      isClosingMobileRef.current = false;
      triggerDesktopClose(skipHistoryPush);
      return;
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const clickedEl = originMeta?.element;
    const isClickedValid = Boolean(originMeta?.sourceFeedType === 'normal' && clickedEl && clickedEl.isConnected);

    // Non-normal feed OR dragged >= 75% down screen: slide out cleanly over transparent background
    if (!isClickedValid || !clickedEl || mode === 'swipe_off_bottom') {
      if (mode === 'back_button' && !isClickedValid) {
        // Non-normal feed Back button or System Back -> swipe/slide right
        setMobileCollapseTransform({
          dx: vw,
          dy: mobileDragYRef.current,
          scale: 1,
          opacity: 0.96,
          animType: 'slide_right'
        });
        window.setTimeout(() => onClose(skipHistoryPush), 245);
      } else {
        // Swipe down or non-normal swipe -> continue straight down off bottom
        setMobileCollapseTransform({
          dx: 0,
          dy: vh,
          scale: 1,
          opacity: 1,
          animType: 'slide_down'
        });
        window.setTimeout(() => onClose(skipHistoryPush), 235);
      }
      return;
    }

    // Normal feed: direct hero-to-card morph back to exact origin card (NO center stop!)
    const targetRect = clickedEl.getBoundingClientRect();
    const heroRect = mobileHeroBannerRef.current?.getBoundingClientRect();
    const startLeft = heroRect ? heroRect.left : 0;
    const startTop = heroRect ? heroRect.top : mobileDragYRef.current;
    const startW = heroRect && heroRect.width > 20 ? heroRect.width : vw;
    const startH = heroRect && heroRect.height > 20 ? heroRect.height : Math.round(vw * (9 / 16));
    const bannerSrc = mobileBackdrop || desktopBackdrop;
    const posterUrl =
      originMeta?.posterUrl ||
      show.posterVerticalUrl ||
      show.posterUrl ||
      show.posterLandscapeUrl ||
      bannerSrc;

    setMobileCollapseTransform({
      dx: 0,
      dy: startTop,
      scale: 1,
      opacity: 0,
      animType: 'fade_fast'
    });

    if (mode === 'back_button') {
      setCollapseBackdropBlurPx(7);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setCollapseBackdropBlurPx(0);
        });
      });
    }

    const isFastSwipe = mode === 'fast_swipe' && vy > 0.65;
    const inertialDip = isFastSwipe ? Math.min(72, Math.max(24, Math.round(vy * 36))) : 0;

    setFlyingPosterState({
      left: startLeft,
      top: startTop,
      width: startW,
      height: startH,
      opacity: 1,
      borderRadius: mobileDragYRef.current > 8 ? '12px' : '0px',
      cardPosterUrl: posterUrl,
      bannerPosterUrl: bannerSrc,
      showBannerLayer: true,
      glareMode: 'none',
      transitionMs: isFastSwipe ? 85 : 270
    });

    const flyToCard = () => {
      const liveRect = clickedEl.isConnected ? clickedEl.getBoundingClientRect() : targetRect;
      setFlyingPosterState((prev) =>
        prev
          ? {
              ...prev,
              left: liveRect.left,
              top: liveRect.top,
              width: liveRect.width,
              height: liveRect.height,
              opacity: 1,
              borderRadius: '7px',
              showBannerLayer: false,
              transitionMs: 265
            }
          : null
      );
      window.setTimeout(() => {
        restoreOriginElementBeforeClose();
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            onClose(skipHistoryPush);
          });
        });
      }, 295);
    };

    if (isFastSwipe) {
      requestAnimationFrame(() => {
        setFlyingPosterState((prev) =>
          prev
            ? {
                ...prev,
                top: startTop + inertialDip,
                borderRadius: '14px',
                transitionMs: 85
              }
            : null
        );
      });
      window.setTimeout(flyToCard, 85);
    } else {
      // Back button, system back, or slow drag -> NO downward dip, fly straight to clicked card
      requestAnimationFrame(() => {
        requestAnimationFrame(flyToCard);
      });
    }
  };

  const triggerDesktopClose = (skipHistoryPush = false) => {
    if (isClosingDesktop) return;
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
    if (isMobileLayout) {
      triggerMobileClose('back_button', skipHistoryPush);
      return;
    }
    setIsClosingDesktop(true);

    const clickedEl = originMeta?.element;
    const targetRect =
      clickedEl && clickedEl.isConnected ? clickedEl.getBoundingClientRect() : null;
    const canCollapseToNormal16x9Origin = Boolean(
      originMeta?.sourceFeedType === 'normal' &&
        clickedEl &&
        targetRect &&
        targetRect.width > 12 &&
        targetRect.height > 12 &&
        targetRect.width / targetRect.height >= 1.35
    );

    if (canCollapseToNormal16x9Origin && clickedEl && targetRect) {
      const heroRect = heroBannerRef.current?.getBoundingClientRect();
      const cardRect = desktopCardRef.current?.getBoundingClientRect();
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const fallbackW = Math.min(780, Math.max(320, vw - 32));
      const useHeroRect = Boolean(heroRect && heroRect.width > 20 && heroRect.height > 20 && heroRect.bottom > 24);
      const startLeft = useHeroRect
        ? heroRect!.left
        : cardRect && cardRect.width > 20
        ? cardRect.left
        : Math.round((vw - fallbackW) / 2);
      const startTop = useHeroRect
        ? heroRect!.top
        : cardRect && cardRect.width > 20
        ? Math.max(24, cardRect.top)
        : 32;
      const startW = useHeroRect
        ? heroRect!.width
        : cardRect && cardRect.width > 20
        ? cardRect.width
        : fallbackW;
      const startH = useHeroRect ? heroRect!.height : Math.round(startW * (9 / 16));

      const heroBox = {
        left: startLeft,
        top: startTop,
        width: startW,
        height: startH
      };

      // Collapse back into origin card using pure GPU transform + clip-path with the exact clicked card image
      const clickedCardSrc =
        originMeta?.posterUrl ||
        show.posterLandscapeUrl ||
        show.posterVerticalUrl ||
        show.posterUrl ||
        modalBackdropSrc ||
        desktopBackdrop;

      setFlyingPosterState({
        left: heroBox.left,
        top: heroBox.top,
        width: heroBox.width,
        height: heroBox.height,
        opacity: 1,
        borderRadius: '0px',
        cardPosterUrl: clickedCardSrc,
        bannerPosterUrl: '',
        showBannerLayer: false,
        transitionMs: 0,
        glareMode: 'none',
        gpuTransform: {
          transform: 'translate3d(0px, 0px, 0) scale(1)',
          clipPath: 'inset(0px 0px 0px 0px round 16px 16px 0px 0px)'
        }
      });

      setCollapseBackdropBlurPx(7);
      setDesktopModalTransform({
        transform: 'none',
        opacity: 0,
        transition: 'opacity 120ms ease-out'
      });

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setCollapseBackdropBlurPx(0);
          const liveRect = clickedEl.isConnected ? clickedEl.getBoundingClientRect() : targetRect;
          const endGpu = computeCardClipTransform(liveRect, heroBox, 8);
          setFlyingPosterState((prev) =>
            prev
              ? {
                  ...prev,
                  opacity: 1,
                  transitionMs: 285,
                  gpuTransform: endGpu
                }
              : null
          );
          window.setTimeout(() => {
            restoreOriginElementBeforeClose();
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                onClose(skipHistoryPush);
              });
            });
          }, 305);
        });
      });
      return;
    }

    setFlyingPosterState(null);
    setDesktopModalTransform({
      transform: 'translate3d(0, 0, 0) scale(1)',
      opacity: 1,
      transformOrigin: '50% 35%',
      transition: 'none'
    });

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setDesktopModalTransform({
          transform: 'translate3d(0, 16px, 0) scale(0.88)',
          opacity: 0,
          transformOrigin: '50% 35%',
          transition: 'transform 240ms cubic-bezier(0.32, 0, 0.24, 1), opacity 200ms ease-in'
        });
      });
    });

    window.setTimeout(() => onClose(skipHistoryPush), 245);
  };

  // Keyboard Escape and System Back (popstate) trigger exact animated collapse instead of instant unmount
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isFullPlayerOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        triggerDesktopClose(false);
      }
    };
    const onSystemBack = (e: Event) => {
      if (isFullPlayerOpen) return;
      e.preventDefault();
      if (isMobileLayout) {
        triggerMobileClose('back_button', true);
      } else {
        triggerDesktopClose(true);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('dizi-detail-system-back', onSystemBack);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('dizi-detail-system-back', onSystemBack);
    };
  });

  const handleMobilePageTouchStart = (e: React.TouchEvent) => {
    if (!isMobileLayout || e.touches.length !== 1 || mobileCollapseTransform || isClosingMobileRef.current) return;
    if (isMobileInfoPageOpen || isMobileSeasonDropdownOpen) return;
    const sc = scrollContainerRef.current;
    if (!sc || sc.scrollTop > 2) {
      mobileTouchStartPosRef.current = null;
      return;
    }
    const y = e.touches[0].clientY;
    mobilePeakDragYRef.current = 0;
    mobileTouchStartPosRef.current = {
      x: e.touches[0].clientX,
      y,
      locked: null
    };
    mobileTouchSamplesRef.current = [{ y, t: performance.now() }];
  };

  const handleMobilePageTouchMove = (e: React.TouchEvent) => {
    const start = mobileTouchStartPosRef.current;
    if (!start || e.touches.length !== 1 || mobileCollapseTransform || isClosingMobileRef.current) return;
    const y = e.touches[0].clientY;
    const dx = e.touches[0].clientX - start.x;
    const dy = y - start.y;

    if (start.locked === null) {
      if (Math.hypot(dx, dy) < 10) return;
      if (dy > 0 && Math.abs(dy) > Math.abs(dx) * 1.15 && (scrollContainerRef.current?.scrollTop || 0) <= 2) {
        start.locked = 'y';
        setIsMobileDragging(true);
      } else {
        start.locked = 'x';
        return;
      }
    }

    if (start.locked === 'y') {
      if (scrollContainerRef.current && scrollContainerRef.current.scrollTop !== 0) {
        scrollContainerRef.current.scrollTop = 0;
      }
      const nextDrag = dy > 0 ? dy * 0.94 : 0;
      mobileDragYRef.current = nextDrag;
      mobilePeakDragYRef.current = Math.max(mobilePeakDragYRef.current, nextDrag);
      setMobileDragY(nextDrag);
      mobileTouchSamplesRef.current.push({ y, t: performance.now() });
      if (mobileTouchSamplesRef.current.length > 8) {
        mobileTouchSamplesRef.current.shift();
      }
    }
  };

  const handleMobilePageTouchEnd = () => {
    const start = mobileTouchStartPosRef.current;
    if (!start) return;
    if (start.locked === 'y') {
      const samples = mobileTouchSamplesRef.current;
      let signedVy = 0;
      if (samples.length >= 2) {
        const last = samples[samples.length - 1];
        const recent = samples.find((s) => last.t - s.t <= 115) || samples[0];
        const dt = Math.max(1, last.t - recent.t);
        signedVy = (last.y - recent.y) / dt;
      }
      const vy = Math.max(0, signedVy);
      const dragY = mobileDragYRef.current;
      const peakY = mobilePeakDragYRef.current;
      const vh = window.innerHeight || 800;
      mobileTouchStartPosRef.current = null;
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }

      // If the user dragged down and then intentionally dragged/flicked back up, cancel dismiss and snap smoothly to top
      const canceledByDraggingUp = signedVy < -0.14 || (peakY - dragY > 20 && signedVy <= 0.08);
      if (!canceledByDraggingUp) {
        if (dragY >= vh * 0.75) {
          triggerMobileClose('swipe_off_bottom', false, vy);
          return;
        }
        if (dragY > 96 || (vy > 0.55 && dragY > 40)) {
          triggerMobileClose(vy > 0.65 ? 'fast_swipe' : 'slow_swipe', false, vy);
          return;
        }
      }
    }
    mobileDragYRef.current = 0;
    mobilePeakDragYRef.current = 0;
    setMobileDragY(0);
    setIsMobileDragging(false);
    mobileTouchStartPosRef.current = null;
  };

  // Info Page Drag-to-Dismiss Handler
  const [infoPageDragY, setInfoPageDragY] = useState<number>(0);
  const [isInfoPageDragging, setIsInfoPageDragging] = useState<boolean>(false);
  const infoPageTouchStartYRef = useRef<number | null>(null);
  const infoPageContainerRef = useRef<HTMLDivElement>(null);

  const handleInfoPageTouchStart = (e: React.TouchEvent) => {
    infoPageTouchStartYRef.current = e.touches[0].clientY;
    setIsInfoPageDragging(true);
  };

  const handleInfoPageTouchMove = (e: React.TouchEvent) => {
    if (infoPageTouchStartYRef.current === null) return;
    const currentY = e.touches[0].clientY;
    const deltaY = currentY - infoPageTouchStartYRef.current;
    if (deltaY > 0) {
      setInfoPageDragY(deltaY);
    } else {
      setInfoPageDragY(0);
    }
  };

  const handleInfoPageTouchEnd = () => {
    if (infoPageTouchStartYRef.current === null) return;
    const sheetHeight = infoPageContainerRef.current?.offsetHeight || 400;
    if (infoPageDragY > sheetHeight * 0.3) {
      setIsMobileInfoPageOpen(false);
    }
    setInfoPageDragY(0);
    setIsInfoPageDragging(false);
    infoPageTouchStartYRef.current = null;
  };

  const handleInfoPageMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startY = e.clientY;
    infoPageTouchStartYRef.current = startY;
    setIsInfoPageDragging(true);
    const onMove = (ev: MouseEvent) => {
      const deltaY = ev.clientY - startY;
      setInfoPageDragY(deltaY > 0 ? deltaY : 0);
    };
    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const sheetHeight = infoPageContainerRef.current?.offsetHeight || 400;
      if (ev.clientY - startY > sheetHeight * 0.3) {
        setIsMobileInfoPageOpen(false);
      }
      setInfoPageDragY(0);
      setIsInfoPageDragging(false);
      infoPageTouchStartYRef.current = null;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleStartMobileTrailer = (e?: React.MouseEvent, isAutoTriggered = false) => {
    e?.stopPropagation();
    if (!currentVideoSrc) return;
    if (!isAutoTriggered) {
      mobileAutoplayCanceledRef.current = true;
      clearMobileAutoplayTimers();
      triggerMobileTapFlash('play');
    }
    clearMobilePausePosterTimer();
    setShowPosterAfterPause(false);
    setHasStartedTrailer(true);
    setIsMobileTrailerEnded(false);
    setIsMobileTrailerControlsVisible(true);
    const v = mobileVideoRef.current;
    if (v) {
      if (hasMobileVideoFrame && v.readyState < 3) {
        setIsMobileTrailerLoading(true);
      } else if (v.readyState < 2) {
        setIsMobileTrailerLoading(true);
      } else {
        setIsMobileTrailerLoading(false);
      }
      if (v.readyState >= 1 && mobileSavedTimeRef.current > 0.25 && Math.abs(v.currentTime - mobileSavedTimeRef.current) > 0.25) {
        try {
          const dur = v.duration;
          v.currentTime =
            Number.isFinite(dur) && dur > 1
              ? Math.min(mobileSavedTimeRef.current, Math.max(0, dur - 0.5))
              : mobileSavedTimeRef.current;
        } catch {}
      }
      const syncPendingReturnFlag = () => {
        if (Date.now() >= mobileReturnWindowUntilRef.current) {
          mobilePendingReturnPlayRef.current = false;
        }
      };
      v.muted = isMobileTrailerMuted;
      v.play().then(() => {
        syncPendingReturnFlag();
        setIsMobileTrailerLoading(false);
        setIsMobileTrailerPlaying(true);
      }).catch(() => {
        v.muted = true;
        setIsMobileTrailerMuted(true);
        v.play().then(() => {
          syncPendingReturnFlag();
          setIsMobileTrailerLoading(false);
          setIsMobileTrailerPlaying(true);
        }).catch(() => {
          setIsMobileTrailerLoading(v.readyState < 2);
          setIsMobileTrailerPlaying(false);
        });
      });
    }
  };

  const handleToggleMobileTrailerPlay = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!currentVideoSrc) return;
    mobileAutoplayCanceledRef.current = true;
    clearMobileAutoplayTimers();
    const v = mobileVideoRef.current;
    if (!v) return;
    if (!hasStartedTrailer || isMobileTrailerEnded) {
      if (isMobileTrailerEnded) {
        handleMobileTrailerReplay(e);
      } else {
        handleStartMobileTrailer(e);
      }
      return;
    }
    if (v.paused) {
      clearMobilePausePosterTimer();
      setShowPosterAfterPause(false);
      triggerMobileTapFlash('play');
      if (hasMobileVideoFrame && v.readyState < 3) {
        setIsMobileTrailerLoading(true);
      } else {
        setIsMobileTrailerLoading(false);
      }
      if (mobileSavedTimeRef.current > 0 && Math.abs(v.currentTime - mobileSavedTimeRef.current) > 0.25) {
        try {
          v.currentTime = mobileSavedTimeRef.current;
        } catch {}
      }
      v.play().then(() => {
        setIsMobileTrailerLoading(false);
        setIsMobileTrailerPlaying(true);
        setIsMobileTrailerControlsVisible(true);
      }).catch(() => {
        setIsMobileTrailerLoading(false);
        setIsMobileTrailerPlaying(false);
      });
    } else {
      mobilePendingReturnPlayRef.current = false;
      mobileReturnWindowUntilRef.current = 0;
      clearMobileReturnResumeTimer();
      clearMobilePausePosterTimer();
      setShowPosterAfterPause(false);
      if (v.currentTime > 0.25) {
        mobileSavedTimeRef.current = v.currentTime;
      }
      v.pause();
      setIsMobileTrailerPlaying(false);
      setIsMobileTrailerLoading(false);
      setIsMobileTrailerControlsVisible(true);
      triggerMobileTapFlash('pause');
      mobilePausePosterTimerRef.current = window.setTimeout(() => {
        setShowPosterAfterPause(true);
        mobilePausePosterTimerRef.current = null;
      }, 2000);
    }
  };

  const handleMobileTrailerReplay = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!currentVideoSrc) return;
    mobileAutoplayCanceledRef.current = true;
    clearMobileAutoplayTimers();
    clearMobilePausePosterTimer();
    setShowPosterAfterPause(false);
    setHasMobileVideoFrame(false);
    mobileSavedTimeRef.current = 0;
    setIsMobileTrailerEnded(false);
    setHasStartedTrailer(true);
    setIsMobileTrailerLoading(false);
    setIsMobileTrailerControlsVisible(true);
    triggerMobileTapFlash('play');
    const v = mobileVideoRef.current;
    if (v) {
      v.currentTime = 0;
      v.muted = isMobileTrailerMuted;
      v.play().then(() => {
        setIsMobileTrailerLoading(false);
        setIsMobileTrailerPlaying(true);
      }).catch(() => {
        v.muted = true;
        setIsMobileTrailerMuted(true);
        v.play().then(() => {
          setIsMobileTrailerLoading(false);
          setIsMobileTrailerPlaying(true);
        }).catch(() => {
          setIsMobileTrailerLoading(false);
          setIsMobileTrailerPlaying(false);
        });
      });
    }
  };

  const handleMobilePlayerTap = (e: React.MouseEvent) => {
    e.stopPropagation();
    // Only play/toggle preview when user clicks
    handleToggleMobileTrailerPlay(e);
  };

  const handleToggleMobileMute = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const nextMuted = !isMobileTrailerMuted;
    setIsMobileTrailerMuted(nextMuted);
    if (mobileVideoRef.current) {
      mobileVideoRef.current.muted = nextMuted;
    }
    if (onToggleGlobalMute) {
      onToggleGlobalMute();
    }
  };

  const mobileTabs = useMemo(() => {
    if (hasEpisodes) {
      return [
        { id: 'episodes' as const, label: 'Episodes' },
        { id: 'trailers' as const, label: 'Trailers' },
        { id: 'moreLikeThis' as const, label: 'More Like This' },
      ];
    } else if (isAvailableMovie) {
      return [
        { id: 'moreLikeThis' as const, label: 'More Like This' },
        { id: 'trailers' as const, label: 'Trailers' },
      ];
    } else {
      return [
        { id: 'trailers' as const, label: 'Trailers' },
        { id: 'moreLikeThis' as const, label: 'More Like This' },
      ];
    }
  }, [hasEpisodes, isAvailableMovie]);

  // Smooth horizontal touch-swipe switching across mobile tabs (Episodes <-> Trailers <-> More Like This)
  const [mobileTabSwipeOffset, setMobileTabSwipeOffset] = useState<number>(0);
  const [isSwipingMobileTab, setIsSwipingMobileTab] = useState<boolean>(false);
  const tabSwipeStartRef = useRef<{ x: number; y: number; locked: 'x' | 'y' | null } | null>(null);

  const activeMobileTabIdx = useMemo(() => {
    const idx = mobileTabs.findIndex((t) => t.id === mobileActiveTab);
    return idx >= 0 ? idx : 0;
  }, [mobileTabs, mobileActiveTab]);

  const handleMobileTabTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target) {
      const hScroll = target.closest('.overflow-x-auto') as HTMLElement | null;
      if (hScroll && hScroll.scrollWidth > hScroll.clientWidth + 4) {
        return;
      }
    }
    tabSwipeStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      locked: null
    };
  };

  const handleMobileTabTouchMove = (e: React.TouchEvent) => {
    const start = tabSwipeStartRef.current;
    if (!start || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;

    if (start.locked === null) {
      if (Math.hypot(dx, dy) < 10) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.15) {
        start.locked = 'x';
        setIsSwipingMobileTab(true);
      } else {
        start.locked = 'y';
        return;
      }
    }

    if (start.locked === 'x') {
      const atStartEdge = activeMobileTabIdx === 0 && dx > 0;
      const atEndEdge = activeMobileTabIdx === mobileTabs.length - 1 && dx < 0;
      setMobileTabSwipeOffset(atStartEdge || atEndEdge ? dx * 0.22 : dx);
    }
  };

  const handleMobileTabTouchEnd = () => {
    const start = tabSwipeStartRef.current;
    if (start && start.locked === 'x') {
      const threshold = 48;
      if (mobileTabSwipeOffset < -threshold && activeMobileTabIdx < mobileTabs.length - 1) {
        setMobileActiveTab(mobileTabs[activeMobileTabIdx + 1].id as any);
      } else if (mobileTabSwipeOffset > threshold && activeMobileTabIdx > 0) {
        setMobileActiveTab(mobileTabs[activeMobileTabIdx - 1].id as any);
      }
    }
    tabSwipeStartRef.current = null;
    setIsSwipingMobileTab(false);
    setMobileTabSwipeOffset(0);
  };

  const ratingScore = show.imdbRating || (show.points ? Math.min(9.8, Math.max(6.5, show.points / 10)).toFixed(1) : '7.8');
  const reviewVotesText = show.imdbVotes ? `${show.imdbVotes} ratings` : `${Math.floor((show.points || 85) * 3500).toLocaleString()} ratings`;
  const directorName = show.director || 'Serdar Akar';
  const directorProfileUrl = show.directorProfileUrl || (show.cast && show.cast[0] ? show.cast[0].profileUrl : 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80');
  const top10Rank = top10ShowIds.includes(show.id) ? top10ShowIds.indexOf(show.id) + 1 : null;

  // Strictly lock background body scroll synchronously before paint so background page never shifts on open/close
  useLayoutEffect(() => {
    acquireScrollLock();
    document.body.setAttribute('data-modal-open', 'true');
    return () => {
      releaseScrollLock();
      document.body.removeAttribute('data-modal-open');
    };
  }, []);

  // When cast view or blog view opens: ensure it opens from the very top and NO preview or video plays in the background
  useEffect(() => {
    if (isCastViewOpen || isBlogViewOpen) {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTo({ top: 0, behavior: 'instant' });
      }
      if (castContainerRef.current) {
        castContainerRef.current.scrollTop = 0;
      }
      if (blogContainerRef.current) {
        blogContainerRef.current.scrollTop = 0;
      }
      // Strictly stop preview and video playback
      if (videoRef.current) {
        videoRef.current.pause();
      }
      setIsVideoPlaying(false);
      setShouldLoadPreview(false);
      if (previewTimerRef.current) {
        window.clearTimeout(previewTimerRef.current);
        previewTimerRef.current = null;
      }
    }
  }, [isCastViewOpen, isBlogViewOpen]);

  const handleOpenCastView = () => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
    if (videoRef.current) {
      videoRef.current.pause();
    }
    setIsVideoPlaying(false);
    setShouldLoadPreview(false);
    if (previewTimerRef.current) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    setIsCastViewOpen(true);
    onSubViewChange?.('cast');
  };

  const handleOpenBlogView = () => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
    if (videoRef.current) {
      videoRef.current.pause();
    }
    setIsVideoPlaying(false);
    setShouldLoadPreview(false);
    if (previewTimerRef.current) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    setIsBlogViewOpen(true);
    onSubViewChange?.('blog');
  };

  // When scrolling down the more info page: pause preview when 40% of poster/video is under navigation bar
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const handleContainerScroll = () => {
      // Mobile: pause preview playback when user scrolls down, saving currentTime for manual resume
      if (detectIsMobileDevice()) {
        if (container.scrollTop > 40 && mobileVideoRef.current && !mobileVideoRef.current.paused) {
          clearMobilePausePosterTimer();
          setShowPosterAfterPause(false);
          mobileSavedTimeRef.current = mobileVideoRef.current.currentTime;
          mobileVideoRef.current.pause();
          setIsMobileTrailerPlaying(false);
          setIsMobileTrailerLoading(false);
          mobilePausePosterTimerRef.current = window.setTimeout(() => {
            setShowPosterAfterPause(true);
            mobilePausePosterTimerRef.current = null;
          }, 2000);
        }
        return;
      }

      const banner = heroBannerRef.current;
      if (!banner) return;

      const rect = banner.getBoundingClientRect();
      const navEl = document.querySelector('header') || document.querySelector('nav');
      const navBottom = navEl ? navEl.getBoundingClientRect().bottom : 68;

      // Amount of the hero banner that has scrolled under the navigation bar
      const amountUnderNav = Math.max(0, navBottom - rect.top);
      const isFortyPercentUnderNav = rect.height > 0 && amountUnderNav >= rect.height * 0.40;
      const isCompletelyOutOfView = rect.bottom <= 0;
      const shouldPause = isFortyPercentUnderNav || isCompletelyOutOfView;

      if (shouldPause) {
        if (videoRef.current && !videoRef.current.paused) {
          videoRef.current.pause();
          isPausedByScrollRef.current = true;
          setIsPausedByScroll(true);
        }
      } else {
        // Scrolled back up (less than 40% under nav): instantly resume preview
        if (isPausedByScrollRef.current && videoRef.current && !isPreviewEndedRef.current) {
          isPausedByScrollRef.current = false;
          setIsPausedByScroll(false);
          videoRef.current.play().then(() => {
            setIsVideoPlaying(true);
          }).catch(() => {});
        }
      }
    };

    container.addEventListener('scroll', handleContainerScroll, { passive: true });
    window.addEventListener('resize', handleContainerScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', handleContainerScroll);
      window.removeEventListener('resize', handleContainerScroll);
    };
  }, []);

  const prevFullPlayerOpenRef = useRef(isFullPlayerOpen);
  const isPausedByTabRef = useRef<boolean>(false);
  const hasReturnedFromPlayerRef = useRef<boolean>(false);

  // Save current More Info preview timestamp on unmount (e.g., closing modal or navigating back)
  useEffect(() => {
    const currentShowId = show.id;
    return () => {
      const desktopV = videoRef.current;
      if (desktopV && desktopV.currentTime > 0.25 && !desktopV.ended && !isPreviewEndedRef.current) {
        recordMoreInfoPreviewTime(currentShowId, desktopV.currentTime);
      }
      const mobileV = mobileVideoRef.current;
      if (mobileV && mobileV.currentTime > 0.25 && !mobileV.ended) {
        recordMoreInfoPreviewTime(currentShowId, mobileV.currentTime);
      } else if (mobileSavedTimeRef.current > 0.25) {
        recordMoreInfoPreviewTime(currentShowId, mobileSavedTimeRef.current);
      }
    };
  }, [show.id]);

  // Reset Normal Modal scroll to top as soon as full player opens (behind player) AND right before paint on return
  // so sliding down the player NEVER reveals a glimpse of lower scrolled sections
  useLayoutEffect(() => {
    if (isFullPlayerOpen || (prevFullPlayerOpenRef.current && !isFullPlayerOpen)) {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
        try {
          scrollContainerRef.current.scrollTo({ top: 0, behavior: 'instant' });
        } catch {}
      }
      isPausedByScrollRef.current = false;
      setIsPausedByScroll(false);
      mobileLastScrollTopRef.current = 0;
      setIsMobileBackBtnHidden(false);
    }
  }, [isFullPlayerOpen]);

  // When fullscreen player opens, stop video preview; when returning from episode/player to More Info, keep ONLY top image (no preview play or resume).
  useEffect(() => {
    if (isFullPlayerOpen) {
      clearMobileAutoplayTimers();
      clearMobileReturnResumeTimer();
      clearMobilePausePosterTimer();
      pausedByExternalOverlayRef.current = false;
      mobilePausedByFullPlayerRef.current = false;
      mobileShouldResumeOnReturnRef.current = false;
      mobilePendingReturnPlayRef.current = false;
      mobileReturnWindowUntilRef.current = 0;
      mobileAutoplayCanceledRef.current = true;
      pendingDesktopResumeTimeRef.current = 0;
      mobileSavedTimeRef.current = 0;
      clearMoreInfoPreviewTime(show.id);
      if (videoRef.current) {
        try {
          videoRef.current.pause();
        } catch {}
      }
      setShouldLoadPreview(false);
      setIsVideoPlaying(false);
      if (mobileVideoRef.current) {
        try {
          mobileVideoRef.current.pause();
        } catch {}
      }
      setHasStartedTrailer(false);
      setHasMobileVideoFrame(false);
      setIsMobileTrailerPlaying(false);
      setIsMobileTrailerLoading(false);
      setShowPosterAfterPause(false);
    } else if (prevFullPlayerOpenRef.current && !isFullPlayerOpen) {
      hasReturnedFromPlayerRef.current = true;
      pausedByExternalOverlayRef.current = false;
      mobilePausedByFullPlayerRef.current = false;
      mobileShouldResumeOnReturnRef.current = false;
      mobilePendingReturnPlayRef.current = false;
      mobileReturnWindowUntilRef.current = 0;
      mobileAutoplayCanceledRef.current = true;
      pendingDesktopResumeTimeRef.current = 0;
      mobileSavedTimeRef.current = 0;
      clearMoreInfoPreviewTime(show.id);
      clearMobileAutoplayTimers();
      clearMobileReturnResumeTimer();
      clearMobilePausePosterTimer();
      setShouldLoadPreview(false);
      setIsVideoPlaying(false);
      setHasStartedTrailer(false);
      setHasMobileVideoFrame(false);
      setIsMobileTrailerPlaying(false);
      setIsMobileTrailerLoading(false);
      setShowPosterAfterPause(false);
      if (videoRef.current) {
        try {
          videoRef.current.pause();
          videoRef.current.currentTime = 0;
        } catch {}
      }
      if (mobileVideoRef.current) {
        try {
          mobileVideoRef.current.pause();
          mobileVideoRef.current.currentTime = 0;
        } catch {}
      }
    }
    prevFullPlayerOpenRef.current = isFullPlayerOpen;
  }, [isFullPlayerOpen, show.id]);

  // Sync mute state to video element
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = isMuted;
    }
  }, [isMuted]);

  // Pause preview immediately whenever a foreground overlay (PIN lock, login, drawers, notifications, etc.) covers DetailModal
  const pausedByExternalOverlayRef = useRef<boolean>(false);
  useEffect(() => {
    if (isPaused) {
      if (previewTimerRef.current) {
        window.clearTimeout(previewTimerRef.current);
        previewTimerRef.current = null;
      }
      if (videoRef.current && !videoRef.current.paused) {
        if (!isFullPlayerOpen) {
          pausedByExternalOverlayRef.current = true;
        }
        if (videoRef.current.currentTime > 0.25 && !videoRef.current.ended) {
          recordMoreInfoPreviewTime(show.id, videoRef.current.currentTime);
          pendingDesktopResumeTimeRef.current = videoRef.current.currentTime;
        }
        videoRef.current.pause();
      }
      setIsVideoPlaying(false);
      if (mobileVideoRef.current && !mobileVideoRef.current.paused) {
        if (!isFullPlayerOpen) {
          pausedByExternalOverlayRef.current = true;
        }
        if (mobileVideoRef.current.currentTime > 0.25 && !mobileVideoRef.current.ended) {
          mobileSavedTimeRef.current = mobileVideoRef.current.currentTime;
          recordMoreInfoPreviewTime(show.id, mobileVideoRef.current.currentTime);
        }
        mobileVideoRef.current.pause();
        setIsMobileTrailerPlaying(false);
      }
    } else if (pausedByExternalOverlayRef.current && !isFullPlayerOpen && !document.hidden) {
      pausedByExternalOverlayRef.current = false;
      if (hasReturnedFromPlayerRef.current) return;
      if (isMobileLayout) {
        if (!isMobileTrailerEnded && !isMobileInfoPageOpen && currentVideoSrc) {
          handleStartMobileTrailer(undefined, true);
        }
      } else if (!isPreviewEndedRef.current && !isPausedByScrollRef.current && !isCastViewOpen && !isBlogViewOpen) {
        setShouldLoadPreview(true);
        videoRef.current?.play().then(() => setIsVideoPlaying(true)).catch(() => {});
      }
    }
  }, [isPaused, isFullPlayerOpen, isMobileLayout, isMobileInfoPageOpen, isMobileTrailerEnded, isCastViewOpen, isBlogViewOpen, show.id]);

  // When user switches tab in browser, pause more info preview video; when tab is reopened, resume where left off!
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (videoRef.current && !videoRef.current.paused) {
          videoRef.current.pause();
          isPausedByTabRef.current = true;
          setIsVideoPlaying(false);
        }
      } else {
        if (
          !hasReturnedFromPlayerRef.current &&
          isPausedByTabRef.current &&
          videoRef.current &&
          !isPreviewEndedRef.current &&
          !isFullPlayerOpen &&
          !isExternalPausedRef.current &&
          !isPausedByScrollRef.current
        ) {
          isPausedByTabRef.current = false;
          videoRef.current.play().then(() => {
            setIsVideoPlaying(true);
          }).catch(() => {});
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isFullPlayerOpen]);

  // When modal is opened via Tab navigation from feed card, focus modal wrapper initially
  // and pressing the next Tab key moves focus directly to the Play button!
  useEffect(() => {
    const isOpenedViaTab = sessionStorage.getItem('dizi_focus_play_on_next_tab');
    if (isOpenedViaTab) {
      sessionStorage.removeItem('dizi_focus_play_on_next_tab');
      if (scrollContainerRef.current) {
        scrollContainerRef.current.focus();
      }

      const handleNextTab = (e: KeyboardEvent) => {
        if (e.key === 'Tab' && !e.shiftKey) {
          e.preventDefault();
          const playBtn = document.getElementById('modal-main-play-button');
          if (playBtn) {
            playBtn.focus();
          }
          window.removeEventListener('keydown', handleNextTab, true);
        }
      };

      window.addEventListener('keydown', handleNextTab, true);
      return () => window.removeEventListener('keydown', handleNextTab, true);
    }
  }, [show.id]);

  // Sync state when show changes & ensure container scrolls immediately to top
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
    const fallbackEp =
      initialFoundEpisode ||
      show.seasons?.find((s) => s.episodes && s.episodes.length > 0)?.episodes[0] ||
      null;
    setSelectedEpisode(fallbackEp);
    setActivePlaybackSource(initialVideoMode === 'episode' && fallbackEp ? 'episode' : 'trailer');
    setCustomVideoUrl(null);
    setIsCastViewOpen(false);
    setIsBlogViewOpen(false);
    setIsTitleShrunk(false);
    desktopLogoNaturalSizeRef.current = null;
    setDesktopLogoShrunkScale(0.88);
    hasTriggeredShrinkRef.current = false;
    setIsMoreLikeThisExpanded(false);
    setModalBackdropSrc(isMobileLayout ? mobileBackdrop : desktopBackdrop);
    setIsVideoPlaying(false);
    setVideoError(false);
    setShouldLoadPreview(false);
    setIsPreviewEnded(false);
    isPreviewEndedRef.current = false;
    setIsPausedByScroll(false);
    isPausedByScrollRef.current = false;
    clearMobilePausePosterTimer();
    clearMobileReturnResumeTimer();
    mobilePausedByFullPlayerRef.current = false;
    mobileShouldResumeOnReturnRef.current = false;
    hasReturnedFromPlayerRef.current = false;
    setShowPosterAfterPause(false);
    setHasMobileVideoFrame(false);
    const resumableTime = getResumableMoreInfoPreviewTime(show.id);
    mobileSavedTimeRef.current = resumableTime;
    pendingDesktopResumeTimeRef.current = resumableTime;
    setHasStartedTrailer(false);
    setIsMobileTrailerPlaying(false);
    setIsMobileTrailerEnded(false);
    setIsMobileTrailerLoading(false);

    if (shrinkTimerRef.current) {
      window.clearTimeout(shrinkTimerRef.current);
      shrinkTimerRef.current = null;
    }
    if (previewTimerRef.current) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
  }, [show.id, initialEpisodeId, initialVideoMode]);

  // Schedule desktop hero preview independently so toggling foreground overlays (isPaused) never wipes season or trailer state
  useEffect(() => {
    if (isMobileLayout) {
      setShouldLoadPreview(false);
      setIsVideoPlaying(false);
      return;
    }
    if (
      hasReturnedFromPlayerRef.current ||
      shouldLoadPreview ||
      isPreviewEndedRef.current ||
      isPaused ||
      isFullPlayerOpen ||
      isCastViewOpen ||
      isBlogViewOpen
    ) {
      return;
    }

    const resumableTime = Math.max(
      pendingDesktopResumeTimeRef.current,
      getResumableMoreInfoPreviewTime(show.id)
    );
    previewTimerRef.current = window.setTimeout(() => {
      previewTimerRef.current = null;
      if (!hasReturnedFromPlayerRef.current && !isExternalPausedRef.current && !document.hidden) {
        setShouldLoadPreview(true);
      }
    }, resumableTime > 0.25 ? 500 : 2000);

    return () => {
      if (previewTimerRef.current) {
        window.clearTimeout(previewTimerRef.current);
        previewTimerRef.current = null;
      }
    };
  }, [show.id, isMobileLayout, isPaused, isFullPlayerOpen, shouldLoadPreview, isCastViewOpen, isBlogViewOpen]);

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
    if (onToggleGlobalMute) {
      onToggleGlobalMute();
    } else {
      if (!videoRef.current) return;
      const nextMuted = !localMuted;
      videoRef.current.muted = nextMuted;
      setLocalMuted(nextMuted);
    }
  };

  const handleShare = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const isMinimalShare = (adminSettings?.shareStyle || 'classic') === 'minimal';
    const isMobileNow = detectIsMobileDevice();

    // In 2nd desktop share style, keep the background preview playing continuously
    if (!isMinimalShare && videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
      setIsVideoPlaying(false);
    }
    if (mobileVideoRef.current && !mobileVideoRef.current.paused) {
      clearMobilePausePosterTimer();
      mobileSavedTimeRef.current = mobileVideoRef.current.currentTime;
      mobileVideoRef.current.pause();
      setIsMobileTrailerPlaying(false);
    }

    if (isMinimalShare && isMobileNow) {
      setIsShareModalOpen(true);
      return;
    }

    const handledNatively = await shareShowNative(
      show,
      adminSettings?.platformName || 'Dizi Urdu',
      isMobileNow
    );
    if (!handledNatively) {
      setIsShareModalOpen(true);
    }
  };

  // Core play execution logic
  const executePlayShow = () => {
    if (videoRef.current) {
      videoRef.current.pause();
    }
    mobileShouldResumeOnReturnRef.current = false;
    mobilePendingReturnPlayRef.current = false;
    mobileReturnWindowUntilRef.current = 0;
    mobileSavedTimeRef.current = 0;
    pendingDesktopResumeTimeRef.current = 0;
    clearMoreInfoPreviewTime(show.id);
    if (mobileVideoRef.current) {
      mobilePausedByFullPlayerRef.current = false;
      mobileVideoRef.current.pause();
    }
    mobileAutoplayCanceledRef.current = true;
    clearMobileAutoplayTimers();
    clearMobileReturnResumeTimer();
    setIsVideoPlaying(false);
    setIsMobileTrailerPlaying(false);

    // If title is marked Not Available in Admin Panel, always open official trailer playback
    if (show.isAvailable === false) {
      if (onPlayShow) {
        onPlayShow(show);
        return;
      }
    }

    // Next Episode prompt (>=90% watched): directly play the next episode from its beginning
    if (playbackState.mode === 'next_episode' && playbackState.targetEpisode && onWatchInFullPlayer) {
      const startSec = parseTimeToSeconds(playbackState.targetEpisode.startTime) || 0;
      onWatchInFullPlayer(show, playbackState.targetEpisode, null, startSec);
      return;
    }

    // If active watch progress exists, resume that episode or movie (or restart from beginning if within 1 min of Play Next / end)
    if (playbackState.mode === 'resume' && watchProgress && onWatchInFullPlayer) {
      const resumeEp = playbackState.targetEpisode;
      const startSec = parseTimeToSeconds(resumeEp?.startTime) || 0;
      const epKey = resumeEp?.id || (resumeEp?.episodeNumber !== undefined ? `s${resumeEp?.seasonNumber || 1}e${resumeEp?.episodeNumber}` : 'movie');
      const epProg = watchProgress.episodesProgress?.[epKey];
      const nextAppearOffset = getEpisodeNextAppearOffsetSec(resumeEp?.nextEpisodeAppearTime, resumeEp?.startTime);
      const isResumeEpCompleted = Boolean(
        epProg?.completed ||
          (epProg && isWatchedToCompletion(epProg.currentTime, epProg.duration, nextAppearOffset)) ||
          (!resumeEp && (watchProgress.completed || isWatchedToCompletion(watchProgress.currentTime, watchProgress.duration)))
      );
      const seekPos = isResumeEpCompleted
        ? startSec
        : epProg?.rawVideoTime !== undefined && epProg.rawVideoTime > 0
        ? epProg.rawVideoTime
        : watchProgress.rawVideoTime !== undefined && watchProgress.rawVideoTime > 0
        ? watchProgress.rawVideoTime
        : epProg?.currentTime !== undefined
        ? startSec + epProg.currentTime
        : startSec + (watchProgress.currentTime || 0);

      onWatchInFullPlayer(show, resumeEp, null, seekPos);
      return;
    }

    // If an episode other than episode 1 is explicitly selected, play that episode (from beginning if completed)
    if (selectedEpisode && selectedEpisode.episodeNumber > 1 && onWatchInFullPlayer) {
      const epKey = selectedEpisode.id || `s${selectedEpisode.seasonNumber || 1}e${selectedEpisode.episodeNumber}`;
      const epProg = watchProgress?.episodesProgress?.[epKey];
      const startSec = parseTimeToSeconds(selectedEpisode.startTime) || 0;
      const nextAppearOffset = getEpisodeNextAppearOffsetSec(
        selectedEpisode.nextEpisodeAppearTime,
        selectedEpisode.startTime
      );
      const isSelectedEpCompleted = Boolean(
        epProg?.completed ||
          (epProg && isWatchedToCompletion(epProg.currentTime, epProg.duration, nextAppearOffset))
      );
      const seek = isSelectedEpCompleted
        ? startSec
        : epProg?.rawVideoTime !== undefined && epProg.rawVideoTime > 0
        ? epProg.rawVideoTime
        : epProg?.currentTime !== undefined && epProg.currentTime > 0
        ? startSec + epProg.currentTime
        : startSec;
      onWatchInFullPlayer(show, selectedEpisode, null, seek);
      return;
    }

    // Direct invocation of onPlayShow guarantees seamless fullscreen playback
    if (onPlayShow) {
      onPlayShow(show);
      return;
    }

    const firstNonEmptySeason = show.seasons?.find((s) => s.episodes && s.episodes.length > 0);
    const hasEpisodesNow =
      show.type === 'series' &&
      show.isAvailable !== false &&
      Boolean(firstNonEmptySeason);
    const epToPlay = hasEpisodesNow ? (selectedEpisode || firstNonEmptySeason!.episodes[0]) : null;

    if (onWatchInFullPlayer) {
      onWatchInFullPlayer(show, epToPlay);
    } else if (videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.play().catch(() => {});
    }
  };

  const handlePlayButton = (e: React.MouseEvent) => {
    e.stopPropagation();
    executePlayShow();
  };

  // Main backdrop play handler (clicking anywhere on the top backdrop plays the movie/episode)
  const handlePlayMain = (e?: React.MouseEvent) => {
    if (e) {
      const target = e.target as HTMLElement;
      if (target.closest('button')) return;
    }
    executePlayShow();
  };

  const handlePlayEpisode = (ep: Episode) => {
    if (ep.videoSourceType === 'external') {
      onSubViewChange?.('main', { episode: ep });
      window.open(ep.videoUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    setSelectedEpisode(ep);
    // Stop background preview immediately; returning to More Info shows only top image
    if (videoRef.current) {
      videoRef.current.pause();
    }
    mobileShouldResumeOnReturnRef.current = false;
    mobilePendingReturnPlayRef.current = false;
    mobileReturnWindowUntilRef.current = 0;
    mobileSavedTimeRef.current = 0;
    pendingDesktopResumeTimeRef.current = 0;
    clearMoreInfoPreviewTime(show.id);
    if (mobileVideoRef.current) {
      mobilePausedByFullPlayerRef.current = false;
      mobileVideoRef.current.pause();
    }
    mobileAutoplayCanceledRef.current = true;
    clearMobileAutoplayTimers();
    clearMobileReturnResumeTimer();
    setIsVideoPlaying(false);
    setIsMobileTrailerPlaying(false);

    if (onWatchInFullPlayer) {
      const epKey = ep.id || `s${ep.seasonNumber || 1}e${ep.episodeNumber}`;
      const epProg = watchProgress?.episodesProgress?.[epKey];
      const startSec = parseTimeToSeconds(ep.startTime) || 0;
      const nextAppearOffset = getEpisodeNextAppearOffsetSec(ep.nextEpisodeAppearTime, ep.startTime);
      const isEpCompleted = Boolean(
        epProg?.completed ||
          (epProg && isWatchedToCompletion(epProg.currentTime, epProg.duration, nextAppearOffset))
      );
      const seek = isEpCompleted
        ? startSec
        : epProg?.rawVideoTime !== undefined && epProg.rawVideoTime > 0
        ? epProg.rawVideoTime
        : epProg?.currentTime !== undefined && epProg.currentTime > 0
        ? startSec + epProg.currentTime
        : startSec;
      onWatchInFullPlayer(show, ep, null, seek);
    }
  };

  // When clicking on a trailer in "Trailers & More": open directly in full player or popup!
  const handlePlayClip = (trailer: TrailerItem) => {
    if (trailer.videoSourceType === 'external') {
      onSubViewChange?.('main', { trailer });
      window.open(trailer.videoUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    // Stop background preview immediately; returning to More Info shows only top image
    if (videoRef.current) {
      videoRef.current.pause();
    }
    mobileShouldResumeOnReturnRef.current = false;
    mobilePendingReturnPlayRef.current = false;
    mobileReturnWindowUntilRef.current = 0;
    mobileSavedTimeRef.current = 0;
    pendingDesktopResumeTimeRef.current = 0;
    clearMoreInfoPreviewTime(show.id);
    if (mobileVideoRef.current) {
      mobilePausedByFullPlayerRef.current = false;
      mobileVideoRef.current.pause();
    }
    mobileAutoplayCanceledRef.current = true;
    clearMobileAutoplayTimers();
    clearMobileReturnResumeTimer();
    setIsVideoPlaying(false);
    setIsMobileTrailerPlaying(false);

    if (onWatchInFullPlayer) {
      onWatchInFullPlayer(show, null, trailer);
    } else {
      setActivePlaybackSource('clip');
      setCustomVideoUrl(trailer.videoUrl);
      setShouldLoadPreview(true);
      if (videoRef.current) {
        videoRef.current.currentTime = 0;
        videoRef.current.play().catch(() => {});
      }
    }
  };

  // Watchlist toggle on cards in "More Like This" with instant feedback
  const handleToggleCardWatchlist = (e: React.MouseEvent, targetShowId: string) => {
    e.stopPropagation();
    setLocalWatchlist((prev) =>
      prev.includes(targetShowId) ? prev.filter((id) => id !== targetShowId) : [...prev, targetShowId]
    );
    onToggleWatchlist(targetShowId);
  };

  // When clicking on a card in "More Like This": scroll to top and open with first available section
  const handleSelectRelatedShow = (relShow: Show) => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
    setMobileActiveTab(getDefaultMobileTab(relShow));
    setHasStartedTrailer(false);
    setHasMobileVideoFrame(false);
    setIsMobileTrailerPlaying(false);
    setIsMobileTrailerLoading(false);
    setIsMobileTrailerEnded(false);
    setMobileTrailerCurrentTime(0);
    setIsMobileInfoPageOpen(false);

    if (onSelectShow) {
      onSelectShow(relShow);
    }
  };

  // Always reset mobile active tab to first available section when show changes
  useEffect(() => {
    setMobileActiveTab(getDefaultMobileTab(show));
    clearMobileAutoplayTimers();
    clearMobileReturnResumeTimer();
    mobileAutoplayCanceledRef.current = false;
    mobilePreviewReadyRef.current = false;
    mobileSavedTimeRef.current = getResumableMoreInfoPreviewTime(show.id);
    setHasStartedTrailer(false);
    setHasMobileVideoFrame(false);
    setIsMobileTrailerPlaying(false);
    setIsMobileTrailerLoading(false);
    setIsMobileTrailerEnded(false);
    setMobileTrailerCurrentTime(mobileSavedTimeRef.current);
    setIsMobileInfoPageOpen(false);
  }, [show.id]);

  // Attach video stream (handles MP4, WebM, and .m3u8 HLS preview seamlessly)
  useEffect(() => {
    if (!shouldLoadPreview || !currentVideoSrc || isPreviewEnded || isPaused || isFullPlayerOpen) {
      setIsVideoPlaying(false);
      return;
    }
    const video = videoRef.current;
    if (!video) return;

    const cleanup = attachHlsVideo(video, currentVideoSrc, {
      autoPlay: !isExternalPausedRef.current,
      muted: isMuted,
      onLoaded: () => {
        if (pendingDesktopResumeTimeRef.current > 0.25) {
          try {
            const dur = video.duration;
            video.currentTime =
              Number.isFinite(dur) && dur > 1
                ? Math.min(pendingDesktopResumeTimeRef.current, Math.max(0, dur - 0.5))
                : pendingDesktopResumeTimeRef.current;
          } catch {}
          pendingDesktopResumeTimeRef.current = 0;
        }
        if (!isExternalPausedRef.current && !isPausedByScrollRef.current) {
          video.muted = isMuted;
          video
            .play()
            .then(() => {
              setIsVideoPlaying(true);
              handleAutoplayStarted();
            })
            .catch(() => {
              video.muted = true;
              video
                .play()
                .then(() => {
                  setIsVideoPlaying(true);
                  handleAutoplayStarted();
                })
                .catch(() => {});
            });
        }
      }
    });

    return () => {
      setIsVideoPlaying(false);
      if (cleanup) cleanup();
    };
  }, [shouldLoadPreview, currentVideoSrc, isPreviewEnded, isPaused, isFullPlayerOpen]);

  // Mobile More Info Preview Stream Attachment:
  // Keeps stream attached & warm across full-player open/close transitions so return playback is instant.
  useEffect(() => {
    if (!isMobileLayout || !currentVideoSrc) {
      return;
    }
    const video = mobileVideoRef.current;
    if (!video) return;

    let cancelledAttach = false;
    const initiallyReady = video.readyState >= 3;
    mobilePreviewReadyRef.current = initiallyReady;
    setIsMobileTrailerLoading(false);

    const markReady = () => {
      if (cancelledAttach) return;
      mobilePreviewReadyRef.current = true;
      setIsMobileTrailerLoading(false);
      const withinReturnWindow = Date.now() < mobileReturnWindowUntilRef.current;
      if (
        !hasReturnedFromPlayerRef.current &&
        (mobilePendingReturnPlayRef.current || withinReturnWindow) &&
        !isExternalPausedRef.current &&
        !isFullPlayerOpen &&
        !isMobileInfoPageOpen &&
        !isClosingMobileRef.current &&
        !document.hidden &&
        !isMobileTrailerEnded &&
        video.paused
      ) {
        window.setTimeout(() => {
          if (
            !cancelledAttach &&
            !hasReturnedFromPlayerRef.current &&
            !isExternalPausedRef.current &&
            !isFullPlayerOpen &&
            !isMobileInfoPageOpen &&
            !isClosingMobileRef.current &&
            !document.hidden &&
            !isMobileTrailerEnded &&
            mobileVideoRef.current?.paused
          ) {
            handleStartMobileTrailer(undefined, true);
          }
        }, 40);
      }
    };

    const handleCanPlay = () => {
      markReady();
    };

    video.preload = 'auto';
    video.addEventListener('canplay', handleCanPlay);
    video.addEventListener('canplaythrough', handleCanPlay);
    video.addEventListener('loadeddata', handleCanPlay);

    const cleanupHls = attachHlsVideo(video, currentVideoSrc, {
      autoPlay: false,
      muted: isMobileTrailerMuted,
      onLoaded: () => {
        if (video.readyState >= 2) {
          markReady();
        }
      },
      onError: () => {
        setIsMobileTrailerLoading(false);
      }
    });

    if (initiallyReady) {
      markReady();
    }

    // Re-trigger playback cleanly when mobile orientation flips back to portrait after returning from player
    let orientationRetryTimer: number | null = null;
    if (
      !hasReturnedFromPlayerRef.current &&
      (mobilePendingReturnPlayRef.current || Date.now() < mobileReturnWindowUntilRef.current) &&
      !isFullPlayerOpen &&
      !isExternalPausedRef.current &&
      !isMobileInfoPageOpen &&
      !isClosingMobileRef.current &&
      !document.hidden &&
      !isMobileTrailerEnded &&
      video.paused
    ) {
      orientationRetryTimer = window.setTimeout(() => {
        if (
          !cancelledAttach &&
          !hasReturnedFromPlayerRef.current &&
          !isFullPlayerOpen &&
          !isExternalPausedRef.current &&
          !isMobileInfoPageOpen &&
          !isClosingMobileRef.current &&
          !document.hidden &&
          !isMobileTrailerEnded &&
          mobileVideoRef.current?.paused
        ) {
          handleStartMobileTrailer(undefined, true);
        }
      }, 90);
    }

    return () => {
      cancelledAttach = true;
      if (orientationRetryTimer) window.clearTimeout(orientationRetryTimer);
      video.removeEventListener('canplay', handleCanPlay);
      video.removeEventListener('canplaythrough', handleCanPlay);
      video.removeEventListener('loadeddata', handleCanPlay);
      if (cleanupHls) cleanupHls();
    };
  }, [isMobileLayout, isDetailMobileLandscape, currentVideoSrc, show.id]);

  // Mobile More Info Autoplay Scheduler: triggers cleanly once overlays & full player are closed.
  useEffect(() => {
    if (
      !isMobileLayout ||
      hasReturnedFromPlayerRef.current ||
      !currentVideoSrc ||
      isPaused ||
      isFullPlayerOpen ||
      hasStartedTrailer ||
      isMobileTrailerEnded ||
      isMobileInfoPageOpen
    ) {
      clearMobileAutoplayTimers();
      return;
    }
    if (mobileAutoplayCanceledRef.current || mobileAutoplay5sTimerRef.current) {
      return;
    }
    const mobileAutoplayDelayMs = mobileSavedTimeRef.current > 0.25 ? 500 : 5000;
    mobileAutoplay5sTimerRef.current = window.setTimeout(() => {
      mobileAutoplay5sTimerRef.current = null;
      if (hasReturnedFromPlayerRef.current || mobileAutoplayCanceledRef.current || isClosingMobileRef.current) return;
      if (isFullPlayerOpen || isExternalPausedRef.current || isMobileInfoPageOpen || document.hidden) return;
      if (!mobileVideoRef.current) return;
      handleStartMobileTrailer(undefined, true);
    }, mobileAutoplayDelayMs);

    return () => {
      clearMobileAutoplayTimers();
    };
  }, [
    isMobileLayout,
    isDetailMobileLandscape,
    currentVideoSrc,
    show.id,
    isPaused,
    isFullPlayerOpen,
    hasStartedTrailer,
    isMobileTrailerEnded,
    isMobileInfoPageOpen
  ]);

  // Is this show in top 10? (Only shows or movies that are ranking in top 10 have top 10 badge)
  const isTop10 = (adminSettings.showTop10Badges !== false) && top10ShowIds.includes(show.id);

  // Duration or season text: strictly what the admin writes in the form (e.g. "2 Season", "2 Seasons", "2h 10m")
  const seasonsCount = show.seasons ? show.seasons.length : 1;
  const durationOrSeasonText =
    show.durationOrSeasons ||
    (show.type === 'movie'
      ? '2h 10m'
      : seasonsCount > 1
      ? `${seasonsCount} Seasons`
      : '1 Season');

  // Catalogue database actor analysis:
  // Find all actors across allShows and identify those with more than 1 appearance
  const { multiAppearanceActors, currentShowCastWithStats } = useMemo(() => {
    const actorAppearanceMap = new Map<string, { count: number; shows: Show[]; actor: CastMember }>();

    // Count appearances across the entire catalogue database
    (allShows || []).forEach((s) => {
      (s.cast || []).forEach((c) => {
        const key = c.name.trim().toLowerCase();
        if (!actorAppearanceMap.has(key)) {
          actorAppearanceMap.set(key, { count: 0, shows: [], actor: c });
        }
        const record = actorAppearanceMap.get(key)!;
        record.count += 1;
        if (!record.shows.some((sh) => sh.id === s.id)) {
          record.shows.push(s);
        }
      });
    });

    // Notable actors in the catalogue who have more than 1 appearance
    const multiActors: Array<{ actor: CastMember; count: number; otherShows: Show[] }> = [];
    actorAppearanceMap.forEach((rec) => {
      if (rec.count > 1) {
        multiActors.push({
          actor: rec.actor,
          count: rec.count,
          otherShows: rec.shows.filter((s) => s.id !== show.id)
        });
      }
    });

    // Current show cast with their appearance stats in the catalogue
    const castWithStats = (show.cast || []).map((c) => {
      const key = c.name.trim().toLowerCase();
      const rec = actorAppearanceMap.get(key);
      const appearances = rec ? rec.count : 1;
      const otherShows = rec ? rec.shows.filter((s) => s.id !== show.id) : [];
      return {
        ...c,
        totalAppearances: appearances,
        otherShows
      };
    });

    return {
      multiAppearanceActors: multiActors,
      currentShowCastWithStats: castWithStats
    };
  }, [allShows, show]);

  // Filter & rank shows strictly matching same genres or categories, maximum 9 titles
  const matchingRelatedShows = useMemo(() => {
    return getRelatedMoreLikeThisShows(show, allShows, 12);
  }, [allShows, show]);

  // Fallback trailers if show doesn't have custom trailers
  const trailersList =
    show.trailersAndMore && show.trailersAndMore.length > 0
      ? show.trailersAndMore
      : [
          {
            id: `${show.id}-trailer-1`,
            title: `Official 4K Trailer: ${show.title}`,
            thumbnailUrl: show.posterLandscapeUrl,
            videoUrl: show.trailerUrl,
            duration: '2m 15s'
          },
          {
            id: `${show.id}-trailer-2`,
            title: `Behind the Scenes & Teaser: ${show.title}`,
            thumbnailUrl: show.backdropUrl,
            videoUrl: show.trailerUrl,
            duration: '3m 10s'
          }
        ];

  return (
    <>
      <div
        data-modal-open="true"
        ref={scrollContainerRef}
        tabIndex={-1}
        style={
          isMobileLayout
            ? {
                backgroundColor:
                  mobileCollapseTransform?.animType === 'slide_down'
                    ? 'rgba(0, 0, 0, 0)'
                    : mobileCollapseTransform || flyingPosterState
                    ? 'rgba(0, 0, 0, 0)'
                    : mobileDragY > 0
                    ? `rgba(0, 0, 0, ${Math.max(0.08, 0.32 * (1 - mobileDragY / Math.max(1, window.innerHeight || 800)))})`
                    : 'rgba(0, 0, 0, 0.32)',
                backdropFilter: `blur(${collapseBackdropBlurPx}px)`,
                WebkitBackdropFilter: `blur(${collapseBackdropBlurPx}px)`,
                transition: isMobileDragging
                  ? 'none'
                  : 'background-color 230ms cubic-bezier(0.22, 1, 0.36, 1), backdrop-filter 140ms ease-out, -webkit-backdrop-filter 140ms ease-out'
              }
            : {
                backgroundColor:
                  isClosingDesktop || !isDesktopScrimVisible
                    ? 'rgba(0, 0, 0, 0)'
                    : 'rgba(0, 0, 0, 0.35)',
                backdropFilter: `blur(${collapseBackdropBlurPx}px)`,
                WebkitBackdropFilter: `blur(${collapseBackdropBlurPx}px)`,
                transition:
                  'background-color 240ms ease-out, backdrop-filter 145ms ease-out, -webkit-backdrop-filter 145ms ease-out'
              }
        }
        className={`fixed top-0 right-0 bottom-0 ${isDetailMobileLandscape ? 'left-14' : 'left-0'} z-50 ${
          isMobileDragging ? 'overflow-hidden touch-none' : 'overflow-y-auto overflow-x-hidden'
        } no-scrollbar outline-none ${
          isFullPlayerOpen ? 'pointer-events-none' : ''
        }`}
        onClick={(e) => {
          if (e.target === e.currentTarget) triggerDesktopClose(false);
        }}
      >
      <div
        className={`min-h-full flex items-start justify-center pointer-events-none ${
          isMobileLayout ? 'py-0 px-0' : 'py-0 md:py-8 px-0 md:px-4'
        }`}
      >
        <div
          ref={desktopCardRef}
          className={`relative w-full ${
            isMobileLayout
              ? 'bg-transparent rounded-none min-h-screen'
              : 'md:max-w-[780px] bg-[#181818] rounded-none md:rounded-2xl min-h-screen md:min-h-0'
          } border-0 overflow-hidden shadow-2xl select-none pointer-events-auto pb-0 flex flex-col will-change-transform`}
          style={{
            boxShadow: isMobileLayout ? 'none' : '0 25px 60px -15px rgba(0,0,0,0.95)',
            ...(!isMobileLayout && desktopModalTransform
              ? {
                  transform: desktopModalTransform.transform,
                  opacity: desktopModalTransform.opacity,
                  transition: desktopModalTransform.transition,
                  ...(desktopModalTransform.transformOrigin
                    ? { transformOrigin: desktopModalTransform.transformOrigin }
                    : {})
                }
              : {})
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* ===================== DESKTOP & TABLET LAYOUT ===================== */}
          {!isMobileLayout ? (
          <div>
            {/* Floating Top-Right Controls (Close X Button) - Hidden when Cast or Blog view is active so no collision with their close buttons */}
            {!isCastViewOpen && !isBlogViewOpen && (
              <div className="absolute top-4 right-4 z-40 flex items-center gap-2">
                <button
                  onClick={() => triggerDesktopClose(false)}
                  className="w-9 h-9 rounded-full bg-[#181818]/80 hover:bg-[#282828] text-white flex items-center justify-center border border-white/20 transition-colors cursor-pointer shadow-lg"
                  aria-label="Close modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            )}

          {/* Modal Content - When Cast View is open, render Cast directly so container ends where actors list ends with NO empty space */}
          <div className="bg-[#181818]">
            {isCastViewOpen ? (
              <div
                ref={castContainerRef}
                className="p-6 md:p-10 animate-modal-content"
              >
                <div className="flex items-center justify-between pb-6 border-b border-white/10">
                  <div>
                    {/* Title is just "Cast" with exact font, look, and size of Episodes heading */}
                    <h3 className="text-2xl md:text-3xl font-bold text-white tracking-tight font-display">
                      Cast
                    </h3>
                  </div>
                  <button
                    onClick={() => {
                      setIsCastViewOpen(false);
                      onSubViewChange?.('main');
                    }}
                    className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Cast Grid: profile picture on top, full actor name and character below with no truncation */}
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5 mt-6">
                  {((isCastExpanded ? show.cast : show.cast?.slice(0, 5)) || []).map((actor) => {
                    return (
                      <div
                        key={actor.id}
                        onClick={() => {
                          setIsCastViewOpen(false);
                          if (onSelectActor) {
                            onSelectActor(actor);
                          }
                        }}
                        className="bg-[#202020] hover:bg-[#282828] rounded-xl overflow-hidden border border-white/10 hover:border-white/25 p-3.5 sm:p-4 flex flex-col items-center text-center transition-all duration-200 cursor-pointer group shadow-md"
                        aria-label={actor.name}
                      >
                        {/* Profile icon has corner radius matching user profile icon */}
                        <img
                          src={actor.profileUrl}
                          alt={actor.name}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 sm:w-20 sm:h-20 rounded-[6px] object-cover ring-1 ring-white/10 group-hover:scale-105 transition-transform shrink-0"
                        />
                        {/* Name moved below profile picture so it shows fully on screen without truncation */}
                        <div className="mt-3 w-full">
                          <h4 className="text-sm md:text-base font-bold text-white group-hover:text-white transition-colors leading-snug break-words">
                            {actor.name}
                          </h4>
                          {/* Small character name */}
                          <p className="text-xs text-zinc-400 font-medium mt-1 leading-snug break-words">
                            {actor.character}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Same style circular dropdown button centered on divider to toggle other cast from TMDB */}
                {show.cast && show.cast.length > 5 && (
                  <div className="relative my-8 flex items-center justify-center">
                    <div className="w-full h-px bg-white/20" />
                    <button
                      onClick={() => setIsCastExpanded((prev) => !prev)}
                      className="absolute left-1/2 -translate-x-1/2 w-10 h-10 rounded-full border-2 border-white/40 hover:border-white bg-[#181818] text-white flex items-center justify-center cursor-pointer shadow-lg hover:scale-110 active:scale-95 transition-all z-10"
                      aria-label={isCastExpanded ? "Show less" : "Show more actors"}
                    >
                      <ChevronDown
                        className={`w-5 h-5 text-white transition-transform duration-300 ${
                          isCastExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>
                )}
              </div>
            ) : isBlogViewOpen ? (
              <div
                ref={blogContainerRef}
                className="p-6 md:p-10 animate-modal-content"
              >
                <div className="flex items-center justify-between pb-6 border-b border-white/10">
                  <div>
                    <span className="text-xs text-red-500 font-bold uppercase tracking-widest font-display">
                      {adminSettings?.platformName || 'Dizi Urdu'} Deep-Dive & Editorial
                    </span>
                    <h3 className="text-2xl md:text-3xl font-bold text-white font-display mt-0.5 tracking-tight">
                      {show.blog.heading}
                    </h3>
                    <p className="text-xs text-zinc-400 mt-1">
                      By {show.blog.author} • {show.blog.publishedDate} • {show.blog.readTime}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setIsBlogViewOpen(false);
                        onSubViewChange?.('main');
                      }}
                      className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
                      aria-label="Close article"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                {/* Editorial Content - natural document flow so container ends when writings end */}
                <div className="max-w-3xl mx-auto py-8 space-y-6">
                  {/* Hero Editorial Image */}
                  <div className="aspect-[21/9] w-full rounded-2xl overflow-hidden bg-black border border-white/10 shadow-2xl">
                    <MediaImage
                      src={show.blog.heroImage}
                      fallbackTitle={show.title}
                      fallbackClassName="w-full h-full bg-[#181818] flex items-center justify-center p-4 text-center select-none"
                      className="w-full h-full object-cover"
                    />
                  </div>

                  {/* Static Editorial Blog Content (Configured and managed via Admin Panel) */}
                  <div className="space-y-6">
                    {show.blog.sections.map((section, idx) => (
                      <div key={idx} className="space-y-3">
                        <h4 className="text-xl font-bold text-white">{section.title}</h4>
                        <p className="text-sm md:text-base text-zinc-300 leading-relaxed">
                          {section.content}
                        </p>
                        {section.quote && (
                          <blockquote className="p-4 rounded-xl bg-white/5 border-l-4 border-red-500 italic text-sm md:text-base text-white/90">
                            {section.quote}
                          </blockquote>
                        )}
                      </div>
                    ))}

                    {/* Trivia Highlights */}
                    {show.blog.trivia && show.blog.trivia.length > 0 && (
                      <div className="mt-8 p-6 rounded-2xl bg-[#202020] border border-white/10">
                        <h5 className="text-base font-bold text-white mb-3 flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-amber-400" />
                          <span>Behind-the-Scenes Trivia & Production Secrets</span>
                        </h5>
                        <ul className="space-y-2 text-xs md:text-sm text-zinc-300 list-disc list-inside">
                          {show.blog.trivia.map((t, tidx) => (
                            <li key={tidx}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <>
            {/* 1. TOP VIDEO HERO BANNER (Shorted to match Netflix exact content height and placement) */}
            <div
              ref={heroBannerRef}
              onClick={handlePlayMain}
              className="relative w-full aspect-[16/9] bg-[#181818] md:rounded-t-2xl overflow-hidden isolate [transform:translateZ(0)] cursor-pointer select-none"
              data-no-tooltip="true"
            >
            {/* Instant already-cached card image behind hero backdrop (prevents blank dark frame if backdrop is still fetching on cold cache) */}
            {(originMeta?.posterUrl || show.posterLandscapeUrl) &&
              (originMeta?.posterUrl || show.posterLandscapeUrl) !== modalBackdropSrc &&
              !backdropImgError && (
                <img
                  src={originMeta?.posterUrl || show.posterLandscapeUrl}
                  alt=""
                  aria-hidden="true"
                  decoding="sync"
                  referrerPolicy="no-referrer"
                  data-no-tooltip="true"
                  className="absolute inset-0 w-full h-full object-cover md:rounded-t-2xl pointer-events-none"
                />
              )}

            {/* Primary Base Layer: Backdrop Image (Direct eager img with zero opacity-0 skeleton gate for seamless opening handoff) */}
            {modalBackdropSrc && !backdropImgError ? (
              <img
                src={modalBackdropSrc}
                alt={show.title}
                decoding="sync"
                referrerPolicy="no-referrer"
                data-no-tooltip="true"
                onError={() => {
                  if (show.posterLandscapeUrl && modalBackdropSrc !== show.posterLandscapeUrl) {
                    setModalBackdropSrc(show.posterLandscapeUrl);
                  } else {
                    setBackdropImgError(true);
                  }
                }}
                className="absolute inset-0 w-full h-full object-cover md:rounded-t-2xl"
              />
            ) : !(isVideoPlaying && !isPausedByScroll && !isPreviewEnded) ? (
              <div className="absolute inset-0 w-full h-full bg-[#181818] select-none" />
            ) : null}

            {/* Optional Background Video Overlay (loads after backdrop display, desktop/tablet only) */}
            {!isMobileLayout && shouldLoadPreview && !videoError && !isPreviewEnded && currentVideoSrc && (
              <video
                ref={videoRef}
                src={currentVideoSrc}
                poster={modalBackdropSrc}
                autoPlay
                muted={isMuted}
                playsInline
                controlsList="nodownload nofullscreen noremoteplayback"
                disablePictureInPicture
                onContextMenu={(e) => e.preventDefault()}
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  const resumeAt = pendingDesktopResumeTimeRef.current;
                  if (resumeAt > 0.25) {
                    try {
                      const dur = v.duration;
                      v.currentTime =
                        Number.isFinite(dur) && dur > 1
                          ? Math.min(resumeAt, Math.max(0, dur - 0.5))
                          : resumeAt;
                    } catch {}
                    pendingDesktopResumeTimeRef.current = 0;
                  }
                }}
                onTimeUpdate={(e) => {
                  const v = e.currentTarget;
                  if (v.currentTime > 0.25 && !v.ended) {
                    recordMoreInfoPreviewTime(show.id, v.currentTime);
                  }
                }}
                onCanPlay={(e) => {
                  try {
                    const v = e.target as HTMLVideoElement;
                    if (pendingDesktopResumeTimeRef.current > 0.25) {
                      const dur = v.duration;
                      v.currentTime =
                        Number.isFinite(dur) && dur > 1
                          ? Math.min(pendingDesktopResumeTimeRef.current, Math.max(0, dur - 0.5))
                          : pendingDesktopResumeTimeRef.current;
                      pendingDesktopResumeTimeRef.current = 0;
                    }
                    v.muted = isMuted;
                    const p = v.play();
                    if (p !== undefined) {
                      p.catch(() => {
                        v.muted = true;
                        v.play().catch(() => {});
                      });
                    }
                  } catch {}
                }}
                onPlaying={() => {
                  notifyPreviewStarted(getMoreInfoPreviewKey(show.id));
                  setIsVideoPlaying(true);
                  handleAutoplayStarted();
                }}
                onPause={(e) => {
                  const v = e.currentTarget;
                  if (v.currentTime > 0.25 && !v.ended) {
                    recordMoreInfoPreviewTime(show.id, v.currentTime);
                  }
                  if (!isPausedByTabRef.current && !isPausedByScrollRef.current) {
                    setIsVideoPlaying(false);
                  }
                }}
                onEnded={() => {
                  clearMoreInfoPreviewTime(show.id);
                  pendingDesktopResumeTimeRef.current = 0;
                  isPreviewEndedRef.current = true;
                  setIsPreviewEnded(true);
                  setIsVideoPlaying(false);
                  setShouldLoadPreview(false);
                  setIsTitleShrunk(false);
                }}
                onError={(e) => {
                  console.warn('DetailModal preview playback error:', e);
                }}
                className={`absolute inset-0 w-full h-full object-cover md:rounded-t-2xl scale-[1.03] z-10 transition-opacity duration-500 ${
                  isVideoPlaying && !isPausedByScroll ? 'opacity-100' : 'opacity-0'
                }`}
              />
            )}

            {/* Uniform smooth bottom glare matching Netflix - zero visible divider between hero preview and content */}
            <div className="absolute inset-x-0 bottom-0 h-40 sm:h-48 md:h-56 bg-gradient-to-t from-[#181818] via-[#181818]/80 via-35% via-[#181818]/20 to-transparent pointer-events-none z-[12]" />
            <div className="absolute inset-0 bg-gradient-to-tr from-black/40 via-transparent to-transparent pointer-events-none z-[12] md:rounded-t-2xl" />

            {/* Top-Left Source Watermark (visible ONLY with video preview, hides when video pauses or ends) */}
            {shouldLoadPreview && !videoError && isVideoPlaying && !isPreviewEnded && !isPausedByScroll && show.sourceWatermarkUrl && (
              <div className="absolute top-4 left-5 sm:top-5 sm:left-6 md:top-6 md:left-8 z-30 pointer-events-none transition-opacity duration-300">
                <img
                  src={show.sourceWatermarkUrl}
                  alt="Source Watermark"
                  referrerPolicy="no-referrer"
                  className="max-h-7 sm:max-h-9 md:max-h-10 w-auto object-contain opacity-85 drop-shadow-md select-none"
                />
              </div>
            )}

            {/* Bottom-Right Audio Mute/Unmute Circular Button (Clean outline matching recommendation, removed when preview ends) */}
            {shouldLoadPreview && !videoError && !isPreviewEnded && isVideoPlaying && !isPausedByScroll && (
              <div className="absolute bottom-6 right-6 md:bottom-8 md:right-8 z-30">
                <button
                  onClick={toggleSound}
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  className="relative before:content-[''] before:absolute before:-inset-3 w-8 h-8 md:w-9 md:h-9 rounded-full bg-black/25 hover:bg-black/40 text-white border-0 flex items-center justify-center transition-colors cursor-pointer backdrop-blur-none shadow-md"
                  aria-label="Toggle audio"
                >
                  {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </div>
            )}

            {/* Bottom-Left: Title PNG Logo + Action Buttons (Play, Add to List, Like) */}
            <div className="absolute bottom-5 left-6 right-6 md:bottom-7 md:left-10 md:right-10 z-30 flex flex-col items-start origin-bottom-left pointer-events-none">
              {/* Show Title PNG Logo: Fixed Netflix 2.5:1 proportion (40% of modal hero width, max 370px) with tiered shrink logic */}
              <div
                ref={heroLogoRef}
                style={{
                  transform: isTitleShrunk ? `scale(${desktopLogoShrunkScale})` : 'scale(1)',
                  transformOrigin: 'bottom left',
                  transition: isTitleShrunk && desktopLogoShrunkScale < 0.999 ? 'transform 1500ms linear' : 'none',
                  willChange: 'transform'
                }}
                className="relative mb-3.5 w-[40%] max-w-[370px] aspect-[2.5/1] overflow-hidden shrink-0 self-start origin-bottom-left"
              >
                <ShowTitleLogo
                  show={show}
                  fillContainer={true}
                  align="left"
                  noShadow={true}
                  onImageLoad={(e) => {
                    const img = e.currentTarget;
                    const frameEl = heroLogoRef.current;
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      desktopLogoNaturalSizeRef.current = { w: img.naturalWidth, h: img.naturalHeight };
                      if (frameEl) {
                        const rect = frameEl.getBoundingClientRect();
                        if (rect.width > 0 && rect.height > 0) {
                          setDesktopLogoShrunkScale(
                            getLogoShrunkScale(img.naturalWidth, img.naturalHeight, rect.width, rect.height, 0.88)
                          );
                        }
                      }
                    }
                  }}
                />
              </div>

              {/* Watch Progress / Next Episode Indicator above Play Button */}
              {playbackState.mode === 'next_episode' ? (
                playbackState.nextEpisodeDisplay && (
                  <div className="w-full max-w-sm mb-3 select-none">
                    <div className="text-white/95 text-xs sm:text-sm font-semibold truncate">
                      {playbackState.nextEpisodeDisplay}
                    </div>
                  </div>
                )
              ) : playbackState.mode === 'resume' && watchProgress ? (
                <div className="w-full max-w-[230px] sm:max-w-[250px] mb-3 select-none">
                  {playbackState.isSeries && (
                    <div className="text-white/90 text-xs sm:text-sm font-semibold mb-1 truncate">
                      {playbackState.compactTag} {playbackState.episodeTitle ? `"${playbackState.episodeTitle}"` : ''}
                    </div>
                  )}
                  <div className="flex items-center gap-2.5">
                    <div className="flex-1 h-[2.5px] sm:h-[3px] bg-white/25 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#e50914] rounded-full"
                        style={{ width: `${Math.min(100, Math.max(0, playbackState.progressPercent))}%` }}
                      />
                    </div>
                    <span className="text-zinc-300 font-medium text-xs sm:text-[13px] whitespace-nowrap leading-none">
                      {formatProgressTime(watchProgress.currentTime, watchProgress.duration)}
                    </span>
                  </div>
                </div>
              ) : null}

              {/* Action Buttons Row */}
              <div className="flex items-center gap-3 pointer-events-auto">
                {/* Big White Play / Resume / Next Episode Button: Immediately stops preview trailer in background */}
                <button
                  id="modal-main-play-button"
                  ref={playButtonRef}
                  onClick={handlePlayButton}
                  className="pl-4.5 pr-5.5 sm:pl-5.5 sm:pr-6.5 py-2.5 sm:py-2.5 xl:py-3 rounded-full bg-white hover:bg-white/90 text-black font-bold text-sm sm:text-base flex items-center gap-0.5 shadow-xl cursor-pointer tracking-wide transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black"
                >
                  <svg className="w-6 h-6 -my-1 -mr-0.5 shrink-0 fill-current" viewBox="0 0 24 24">
                    <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
                  </svg>
                  <span className="whitespace-nowrap">{playbackState.shortButtonText}</span>
                </button>

                {/* Add to List Circular Button: reduced opacity, non-blur */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleWatchlist(show.id);
                  }}
                  className="w-9 h-9 md:w-10 md:h-10 rounded-full border-2 border-white/40 hover:border-white bg-black/25 hover:bg-black/45 backdrop-blur-none text-white flex items-center justify-center transition-colors cursor-pointer"
                  data-tooltip={isInWatchlist ? 'Remove from List' : 'Add to List'}
                  aria-label="Add to List"
                >
                  {isInWatchlist ? <Check className="w-4.5 h-4.5 text-white stroke-[2.5]" /> : <Plus className="w-4.5 h-4.5 text-white" />}
                </button>

                {/* Like Button: reduced opacity, non-blur */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleLikeAction();
                  }}
                  className="w-9 h-9 md:w-10 md:h-10 rounded-full border-2 border-white/40 hover:border-white bg-black/25 hover:bg-black/45 backdrop-blur-none text-white flex items-center justify-center transition-colors cursor-pointer"
                  data-tooltip="Like"
                  aria-label="Like"
                >
                  <ThumbsUp className={`w-4.5 h-4.5 text-white ${isLiked ? 'fill-white' : ''}`} />
                </button>

                {/* Share Button: opens Share Page modal */}
                <button
                  onClick={handleShare}
                  className="w-9 h-9 md:w-10 md:h-10 rounded-full border-2 border-white/40 hover:border-white bg-black/25 hover:bg-black/45 backdrop-blur-none text-white flex items-center justify-center transition-colors cursor-pointer"
                  data-tooltip="Share"
                  aria-label="Share"
                >
                  <ShareArrowIcon className="w-4.5 h-4.5 text-white" />
                </button>
              </div>
            </div>
          </div>

          {/* 2. FULL-WIDTH METADATA & DETAILS AREA */}
          <div className="px-6 md:px-10 pt-4 pb-8 bg-[#181818] relative z-20 space-y-4">
            {/* Line 1: Year, Duration, HD, Maturity Rating, Top 10 Badge, Single Genre, Cast, Blog */}
            <div className="flex flex-wrap items-center gap-2.5 text-sm md:text-base font-semibold text-white/90">
              <span>{show.releaseYear.split('-')[0].trim()}</span>
              <span>{durationOrSeasonText}</span>

              {/* HD border badge */}
              <span className="px-1.5 py-0.5 rounded border border-white/40 text-[10px] font-bold text-zinc-300 uppercase leading-none">
                HD
              </span>

              {/* Age rating border pill */}
              <span className="h-5 px-1.5 rounded border border-white/40 font-bold text-white text-xs inline-flex items-center justify-center leading-none">
                {show.maturityRating}
              </span>

              {/* Red Top 10 badge on info line matching height and corner radius */}
              {isTop10 && (
                <span className="h-5 bg-[#b81d24] text-white text-[11px] font-black px-2 rounded uppercase font-display leading-none tracking-tight shadow-sm inline-flex items-center justify-center">
                  TOP 10
                </span>
              )}

              {/* Single genre on top line (no violence, historical warfare, tense sequences) */}
              <span className="text-zinc-300 font-medium text-xs md:text-sm ml-0.5 mr-1">
                {show.genres[0] || 'Drama'}
              </span>

              {/* Cast button on first line - subtle and clean, no tooltip */}
              {show.cast && show.cast.length > 0 && (
                <button
                  onClick={handleOpenCastView}
                  className="h-5 px-2 rounded border border-white/20 hover:border-white/50 bg-white/5 hover:bg-white/10 text-xs font-normal text-zinc-300 hover:text-white inline-flex items-center gap-1 transition-colors cursor-pointer select-none"
                  aria-label="Cast"
                >
                  <span>Cast</span>
                  <span className="text-zinc-500 text-[10px]">&gt;</span>
                </button>
              )}

              {/* Blog button on first line - subtle and clean, no tooltip */}
              {show.blog && show.blog.heading && (
                <button
                  onClick={handleOpenBlogView}
                  className="h-5 px-2 rounded border border-white/20 hover:border-white/50 bg-white/5 hover:bg-white/10 text-xs font-normal text-zinc-300 hover:text-white inline-flex items-center gap-1 transition-colors cursor-pointer select-none"
                  aria-label="Blog"
                >
                  <span>Blog</span>
                  <span className="text-zinc-500 text-[10px]">&gt;</span>
                </button>
              )}
            </div>

            {show.moreInfoAnnouncement?.trim() && (
              <div className="text-[13.5px] font-semibold text-white/95 pt-0.5 tracking-tight">
                {show.moreInfoAnnouncement.trim()}
              </div>
            )}

            {/* Line 2: Full-width stretched synopsis clamped to 2 lines, trailing words dull, click to expand, NO tooltip */}
            <div
              onClick={() => setIsSynopsisExpanded(!isSynopsisExpanded)}
              className="w-full cursor-pointer group/synopsis pt-1 select-none"
            >
              <p
                className={`w-full text-sm md:text-base leading-relaxed font-normal transition-all ${
                  isSynopsisExpanded ? 'text-zinc-200' : 'line-clamp-2 text-zinc-200'
                } group-hover/synopsis:text-white`}
                style={
                  !isSynopsisExpanded
                    ? {
                        maskImage: 'linear-gradient(to right, #fff 0%, #fff 88%, rgba(255,255,255,0.45) 96%, rgba(255,255,255,0.2) 100%)',
                        WebkitMaskImage: 'linear-gradient(to right, #fff 0%, #fff 88%, rgba(255,255,255,0.45) 96%, rgba(255,255,255,0.2) 100%)'
                      }
                    : undefined
                }
              >
                {show.synopsis || show.shortDescription}
              </p>
            </div>
          </div>

          {renderMoreInfoAdForSection('hero')}

          {/* WHERE TO WATCH SECTION (Visible before episode section when enabled) */}
          {adminSettings.enableWhereToWatch && (show.whereToWatchEnabled !== false) && show.whereToWatch && show.whereToWatch.length > 0 && (
            <div className="px-6 md:px-10 py-6 bg-[#181818] border-b border-white/10">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                {/* Heading same looking and size as Episodes heading (no official sources or providers label) */}
                <h3 className="text-2xl md:text-3xl font-bold text-white tracking-tight font-display">
                  Where to Watch
                </h3>

                {/* Where to Watch buttons: text before + logo image only (no text after image in normal modal) */}
                <div className="flex flex-wrap items-center gap-2.5">
                  {show.whereToWatch.map((item, idx) => {
                    const customBg = item.bgColor || 'rgba(255, 255, 255, 0.12)';
                    const customText = item.textColor || '#ffffff';
                    const prefix = item.textBefore !== undefined ? item.textBefore : 'Watch on';

                    return (
                      <a
                        key={idx}
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          backgroundColor: customBg,
                          color: customText
                        }}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[6px] text-sm md:text-base font-bold tracking-normal transition-all duration-200 hover:scale-105 hover:brightness-110 shadow-lg cursor-pointer border-0"
                      >
                        {/* Text before image */}
                        {prefix && (
                          <span className="whitespace-nowrap font-bold tracking-tight">
                            {prefix}
                          </span>
                        )}

                        {/* Image link: fixed height matching text (h-5), auto width matching aspect ratio, no cutting */}
                        {item.logoUrl ? (
                          <img
                            src={item.logoUrl}
                            alt={item.name || item.provider || ''}
                            referrerPolicy="no-referrer"
                            className="h-5 w-auto max-w-[88px] object-contain shrink-0"
                          />
                        ) : item.provider === 'youtube' ? (
                          <span className="w-3.5 h-3.5 rounded-full bg-red-500 shrink-0" />
                        ) : item.provider === 'netflix' ? (
                          <span className="w-3.5 h-3.5 rounded-full bg-red-600 shrink-0" />
                        ) : item.provider === 'prime' ? (
                          <span className="w-3.5 h-3.5 rounded-full bg-blue-500 shrink-0" />
                        ) : item.provider === 'tabii' ? (
                          <span className="w-3.5 h-3.5 rounded-full bg-emerald-500 shrink-0" />
                        ) : null}
                      </a>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {renderMoreInfoAdForSection('where_to_watch')}

          {/* 3. EPISODES SECTION (Hidden when title is unavailable) */}
          {show.type === 'series' && show.isAvailable !== false && seasons.length > 0 && (
            <div className="px-6 md:px-10 py-8 bg-[#181818] border-b border-white/10">
              {/* Header: "Episodes" on left + Season Selector Dropdown on right */}
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-2xl md:text-3xl font-bold text-white tracking-tight font-display">
                  Episodes
                </h3>

                {/* Season Dropdown */}
                {seasons.length > 1 ? (
                  <div className="relative">
                    <button
                      onClick={() => setIsSeasonDropdownOpen(!isSeasonDropdownOpen)}
                      className="bg-[#242424] hover:bg-[#2e2e2e] border border-white/20 text-white font-semibold text-sm px-4 py-2 rounded-md flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <span>Season {selectedSeasonNumber}</span>
                      <ChevronDown className="w-4 h-4" />
                    </button>

                    {isSeasonDropdownOpen && (
                      <div className="absolute right-0 mt-1 w-44 bg-[#242424] border border-white/20 rounded-md shadow-2xl py-1 z-50">
                        {seasons.map((s) => (
                          <button
                            key={s.seasonNumber}
                            onClick={() => {
                              setSelectedSeasonNumber(s.seasonNumber);
                              setIsSeasonDropdownOpen(false);
                            }}
                            className={`w-full text-left px-4 py-2 text-sm transition-colors cursor-pointer flex items-center justify-between ${
                              s.seasonNumber === selectedSeasonNumber
                                ? 'bg-white/10 text-white font-bold'
                                : 'text-zinc-300 hover:bg-white/5 hover:text-white'
                            }`}
                          >
                            <span>Season {s.seasonNumber}</span>
                            <span className="text-xs text-zinc-500">
                              ({s.episodes.length} Ep)
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="bg-[#242424] border border-white/15 text-white font-semibold text-sm px-4 py-2 rounded-md">
                    <span>Season 1</span>
                  </div>
                )}
              </div>

              {/* Episodes List Rows (Exact Copy of Screenshot 2) */}
              <div className="space-y-3">
                {currentSeason.episodes.map((ep) => {
                  const isCurrent =
                    activePlaybackSource === 'episode' &&
                    selectedEpisode?.id === ep.id;

                  return (
                    <div
                      key={ep.id}
                      onClick={() => handlePlayEpisode(ep)}
                      className={`p-3.5 sm:p-4 rounded-xl flex items-center gap-4 cursor-pointer transition-colors border ${
                        isCurrent
                          ? 'bg-[#2a2a2a] border-white/25 shadow-lg'
                          : 'bg-transparent border-transparent hover:bg-[#222222] hover:border-white/10'
                      }`}
                    >
                      {/* Large Episode Number on Left */}
                      <span className="text-xl md:text-2xl font-bold text-zinc-400 w-6 text-center shrink-0">
                        {ep.episodeNumber}
                      </span>

                      {/* Episode Thumbnail */}
                      <div className="w-28 sm:w-36 md:w-44 aspect-video rounded-md overflow-hidden relative shrink-0 bg-black shadow-md group/thumb isolate [transform:translateZ(0)]">
                        <MediaImage
                          src={ep.thumbnailUrl}
                          fallbackTitle={ep.title || `Episode ${ep.episodeNumber}`}
                          fallbackClassName="w-full h-full bg-[#181818] flex items-center justify-center p-2 text-center select-none"
                          fallbackTextClassName="text-white/95 font-semibold text-xs leading-tight line-clamp-2 break-words font-sans"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/25 flex items-center justify-center opacity-0 group-hover/thumb:opacity-100 transition-opacity duration-200 pointer-events-none">
                          <div className="w-11 h-11 rounded-full border-2 border-white bg-black/60 flex items-center justify-center shadow-lg">
                            <svg className="w-4.5 h-4.5 fill-white text-white ml-0.5" viewBox="0 0 24 24">
                              <polygon points="6,4 20,12 6,20" />
                            </svg>
                          </div>
                        </div>

                        {/* Red progress line under watched episode thumbnail (Matching Image 4) */}
                        {(() => {
                          const epKey = ep.id || `s${ep.seasonNumber || 1}e${ep.episodeNumber}`;
                          const epProg = watchProgress?.episodesProgress?.[epKey];
                          const percent = epProg?.progressPercent || (watchProgress?.episodeNumber === ep.episodeNumber && watchProgress?.seasonNumber === (ep.seasonNumber || 1) ? watchProgress.progressPercent : 0);
                          if (percent > 0) {
                            return (
                              <div className="absolute bottom-0 left-0 right-0 h-1 bg-[#404040]/80 z-20">
                                <div
                                  className="h-full bg-[#e50914]"
                                  style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
                                />
                              </div>
                            );
                          }
                          return null;
                        })()}
                      </div>

                      {/* Title, Duration on right, and Synopsis */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className="text-sm md:text-base font-bold text-white truncate">
                              {ep.title}
                            </h4>
                            {ep.subheading && (
                              <p className="text-xs text-zinc-400 font-medium truncate mt-0.5">
                                {ep.subheading}
                              </p>
                            )}
                          </div>
                          <span className="text-xs md:text-sm font-semibold text-zinc-400 shrink-0">
                            {ep.duration}
                          </span>
                        </div>
                        {ep.synopsis && (
                          <p className="text-xs md:text-sm text-zinc-400 line-clamp-2 mt-1 leading-relaxed">
                            {ep.synopsis}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {renderMoreInfoAdForSection('episodes')}

          {/* 4. TRAILERS & MORE SECTION (Placed BEFORE More Like This as requested) */}
          <div className="px-6 md:px-10 py-6 bg-[#181818] border-b border-white/10">
            <h3 className="text-xl md:text-2xl font-bold text-white mb-4 tracking-tight font-display">
              Trailers & More
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 md:gap-5">
              {trailersList.map((trailer) => (
                <div
                  key={trailer.id}
                  onClick={() => handlePlayClip(trailer)}
                  className="cursor-pointer group space-y-2"
                >
                  <div className="aspect-video w-full rounded-md overflow-hidden bg-black relative shadow-md">
                    {/* Poster thumbnail without zoom */}
                    <MediaImage
                      src={trailer.thumbnailUrl}
                      fallbackTitle={trailer.title}
                      fallbackClassName="w-full h-full bg-[#181818] flex items-center justify-center p-3 text-center select-none"
                      className="w-full h-full object-cover"
                    />
                    {/* Centered Circular White Ring Play Button (hover only) */}
                    <div className="absolute inset-0 bg-black/25 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none">
                      <div className="w-12 h-12 rounded-full border-2 border-white bg-black/60 flex items-center justify-center shadow-lg">
                        <svg className="w-5 h-5 fill-white text-white ml-0.5" viewBox="0 0 24 24">
                          <polygon points="6,4 20,12 6,20" />
                        </svg>
                      </div>
                    </div>
                    {/* Time duration badge: reduced dark background, 75% transparency (25% opacity), zero blur */}
                    {trailer.duration && (
                      <span className="absolute bottom-2 right-2 bg-black/25 px-2 py-0.5 rounded text-[11px] font-semibold text-white shadow-sm border border-white/10">
                        {trailer.duration}
                      </span>
                    )}
                  </div>
                  {/* Clean white title - never red on hover */}
                  <h5 className="text-sm md:text-base font-bold text-white group-hover:text-white leading-snug">
                    {trailer.title}
                  </h5>
                </div>
              ))}
            </div>
          </div>

          {renderMoreInfoAdForSection('trailers')}

          {/* 5. MORE LIKE THIS SECTION (Exact UI matching screenshot, after Trailers & More) */}
          {matchingRelatedShows.length > 0 && (
            <div className="px-6 md:px-10 pt-8 pb-4 bg-[#181818]">
              <h3 className="text-xl md:text-2xl font-bold text-white mb-4 tracking-tight font-display">
                More Like This
              </h3>

              {/* Cards Grid: 3 columns matching screenshot (1 on mobile, 2 on tablet, 3 on desktop) - max 9 titles when expanded */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                {(isMoreLikeThisExpanded ? matchingRelatedShows.slice(0, 9) : matchingRelatedShows.slice(0, 3)).map((relShow) => {
                  const isSaved = localWatchlist.includes(relShow.id);

                  return (
                    <div
                      key={relShow.id}
                      onClick={() => handleSelectRelatedShow(relShow)}
                      className="bg-[#2f2f2f] hover:bg-[#383838] rounded-md overflow-hidden flex flex-col shadow-lg border border-transparent hover:border-white/20 transition-colors cursor-pointer group/card"
                    >
                      {/* Card Thumbnail - No hover zoom, no title PNG/text overlaid */}
                      <div className="aspect-video w-full bg-black relative overflow-hidden">
                        <MediaImage
                          src={relShow.posterLandscapeUrl || relShow.backdropUrl}
                          fallbackTitle={relShow.title}
                          fallbackClassName="w-full h-full bg-[#181818] flex items-center justify-center p-3 text-center select-none"
                          className="w-full h-full object-cover"
                        />
                        {/* Season / episode / duration badge: increased font size, reduced boldness, zero blur */}
                        <span className="absolute top-2.5 right-2.5 text-sm sm:text-[14.5px] font-medium text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
                          {relShow.durationOrSeasons}
                        </span>
                      </div>

                      {/* Card Body & Metadata row (Exact matching screenshot) */}
                      <div className="p-4 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5 text-xs text-zinc-300">
                              <span className="border border-white/40 px-1 py-0.2 rounded text-[11px] font-bold text-white">
                                {relShow.maturityRating}
                              </span>
                              <span className="border border-white/40 px-1 py-0.2 rounded text-[10px] font-bold text-white">
                                HD
                              </span>
                              <span className="text-xs text-zinc-300 ml-0.5">
                                {relShow.releaseYear.split('-')[0].trim()}
                              </span>
                            </div>

                            {/* Circular Watchlist Save button (+) / (✓) - No animation */}
                            <button
                              onClick={(e) => handleToggleCardWatchlist(e, relShow.id)}
                              className="w-9 h-9 rounded-full border-2 border-white/40 hover:border-white bg-[#181818]/60 text-white flex items-center justify-center cursor-pointer"
                              aria-label={isSaved ? "Remove from Watchlist" : "Add to Watchlist"}
                            >
                              {isSaved ? (
                                <Check className="w-5 h-5 text-white stroke-[2.5]" />
                              ) : (
                                <Plus className="w-5 h-5 text-white" />
                              )}
                            </button>
                          </div>

                          {/* Synopsis text (3 lines truncated, gray) */}
                          <p className="text-xs md:text-sm text-zinc-300 line-clamp-3 leading-snug mt-2">
                            {relShow.synopsis || relShow.shortDescription}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Centered Divider with Circular Dropdown Button (Exact matching screenshot) */}
              {matchingRelatedShows.length > 3 && (
                <div className="relative mt-8 mb-2 flex items-center justify-center">
                  {/* Subtle horizontal line */}
                  <div className="w-full h-px bg-white/20" />

                  {/* Circular chevron button centered on the line */}
                  <button
                    onClick={() => setIsMoreLikeThisExpanded((prev) => !prev)}
                    className="absolute left-1/2 -translate-x-1/2 w-10 h-10 rounded-full border-2 border-white/40 hover:border-white bg-[#181818] text-white flex items-center justify-center cursor-pointer shadow-lg hover:scale-110 active:scale-95 transition-all z-10"
                    aria-label={isMoreLikeThisExpanded ? "Show less" : "Show more"}
                  >
                    <ChevronDown
                      className={`w-5 h-5 text-white transition-transform duration-300 ${
                        isMoreLikeThisExpanded ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                </div>
              )}
            </div>
          )}

          {renderMoreInfoAdForSection('more_like_this')}
          {renderMoreInfoAdForSection('cast')}
          {renderMoreInfoAdForSection('about')}
              </>
            )}
            {/* End desktop/tablet block */}
          </div>
          </div>
          ) : (
          /* ===================== MOBILE LAYOUT (PORTRAIT & LANDSCAPE) ===================== */
          <div
            ref={mobileModalContainerRef}
            onTouchStart={handleMobilePageTouchStart}
            onTouchMove={handleMobilePageTouchMove}
            onTouchEnd={handleMobilePageTouchEnd}
            onTouchCancel={handleMobilePageTouchEnd}
            style={{
              transform: mobileCollapseTransform
                ? `translate3d(${mobileCollapseTransform.dx}px, ${mobileCollapseTransform.dy}px, 0) scale(${mobileCollapseTransform.scale})`
                : mobileDragY > 0
                ? `translate3d(0, ${mobileDragY}px, 0)`
                : undefined,
              opacity: mobileCollapseTransform
                ? mobileCollapseTransform.opacity
                : 1,
              borderRadius: mobileCollapseTransform
                ? mobileCollapseTransform.animType === 'slide_right'
                  ? '0px'
                  : '14px'
                : mobileDragY > 0
                ? `${Math.min(20, mobileDragY / 6)}px`
                : '0px',
              overflow: mobileCollapseTransform || mobileDragY > 0 ? 'hidden' : undefined,
              transformOrigin: 'center top',
              transition: isMobileDragging
                ? 'none'
                : mobileCollapseTransform?.animType === 'slide_right'
                ? 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease-out'
                : mobileCollapseTransform?.animType === 'slide_down'
                ? 'transform 230ms cubic-bezier(0.22, 1, 0.36, 1)'
                : mobileCollapseTransform?.animType === 'fade_fast'
                ? 'opacity 90ms ease-out'
                : 'transform 240ms cubic-bezier(0.16, 1, 0.3, 1), border-radius 200ms ease, opacity 140ms ease-out'
            }}
            className="bg-black min-h-[100dvh] pb-14 relative flex flex-col flex-1"
          >
            {/* Mobile Scroll-Linked Thin Shadowless Back Button:
                Hidden immediately while dragging down or collapsing so no corner backbar floats while swiping */}
            {!isMobileOpeningHidingContent && !isMobileInfoPageOpen && !isMobileSeasonDropdownOpen && !isMobileDragging && mobileDragY <= 1 && !mobileCollapseTransform && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  triggerMobileClose('back_button', false);
                }}
                style={{
                  transform: isMobileBackBtnHidden
                    ? 'translate3d(0, calc(-100% - env(safe-area-inset-top) - 24px), 0)'
                    : 'translate3d(0, 0, 0)',
                  opacity: isMobileBackBtnHidden ? 0 : 1,
                  pointerEvents: isMobileBackBtnHidden ? 'none' : 'auto',
                  transition: 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease'
                }}
                className="fixed top-[max(calc(env(safe-area-inset-top)+8px),12px)] left-2.5 z-[70] min-w-[44px] min-h-[44px] p-1.5 bg-transparent hover:bg-transparent shadow-none text-white flex items-center justify-center cursor-pointer active:scale-90"
                aria-label="Back"
              >
                <ChevronLeft className="w-7 h-7 stroke-[1.75] text-white" />
              </button>
            )}

            {(() => {
              const isMobilePreviewVisible =
                hasStartedTrailer && hasMobileVideoFrame && !isMobileTrailerEnded && !showPosterAfterPause;
              const hideActionLabels = Boolean(adminSettings.hideMobileDetailActionLabels);

              const mobileMediaElements = (
                <>
                  <video
                    ref={mobileVideoRef}
                    src={currentVideoSrc}
                    poster={modalBackdropSrc}
                    preload="auto"
                    playsInline
                    muted={isMobileTrailerMuted}
                    onCanPlay={() => {
                      mobilePreviewReadyRef.current = true;
                      setIsMobileTrailerLoading(false);
                      const v = mobileVideoRef.current;
                      if (
                        v &&
                        (mobilePendingReturnPlayRef.current || Date.now() < mobileReturnWindowUntilRef.current) &&
                        !isFullPlayerOpen &&
                        !isExternalPausedRef.current &&
                        !isMobileInfoPageOpen &&
                        !isClosingMobileRef.current &&
                        !document.hidden &&
                        !isMobileTrailerEnded &&
                        v.paused
                      ) {
                        handleStartMobileTrailer(undefined, true);
                      }
                    }}
                    onWaiting={() => {
                      if (hasStartedTrailer && hasMobileVideoFrame) {
                        setIsMobileTrailerLoading(true);
                      }
                    }}
                    onPlaying={() => {
                      notifyPreviewStarted(getMoreInfoPreviewKey(show.id));
                      mobilePreviewReadyRef.current = true;
                      setHasMobileVideoFrame(true);
                      setIsMobileTrailerLoading(false);
                      setIsMobileTrailerPlaying(true);
                    }}
                    onSeeking={() => {
                      if (hasStartedTrailer && hasMobileVideoFrame) {
                        setIsMobileTrailerLoading(true);
                      }
                    }}
                    onSeeked={() => setIsMobileTrailerLoading(false)}
                    onTimeUpdate={() => {
                      if (mobileVideoRef.current) {
                        if (mobileVideoRef.current.currentTime > 0.25 && !mobileVideoRef.current.ended) {
                          mobileSavedTimeRef.current = mobileVideoRef.current.currentTime;
                          recordMoreInfoPreviewTime(show.id, mobileVideoRef.current.currentTime);
                        }
                        setMobileTrailerCurrentTime(mobileVideoRef.current.currentTime);
                        if (!mobileTrailerDuration && mobileVideoRef.current.duration) {
                          setMobileTrailerDuration(mobileVideoRef.current.duration);
                        }
                      }
                    }}
                    onLoadedMetadata={() => {
                      const v = mobileVideoRef.current;
                      if (v) {
                        setMobileTrailerDuration(v.duration);
                        if (v.videoWidth > 0 && v.videoHeight > 0) {
                          setMobileTrailerAspect(v.videoWidth / v.videoHeight);
                        }
                        if (mobileSavedTimeRef.current > 0.25 && Math.abs(v.currentTime - mobileSavedTimeRef.current) > 0.5) {
                          try {
                            const dur = v.duration;
                            v.currentTime =
                              Number.isFinite(dur) && dur > 1
                                ? Math.min(mobileSavedTimeRef.current, Math.max(0, dur - 0.5))
                                : mobileSavedTimeRef.current;
                          } catch {}
                        }
                      }
                    }}
                    onEnded={() => {
                      clearMoreInfoPreviewTime(show.id);
                      clearMobileControlsTimer();
                      clearMobilePausePosterTimer();
                      setShowPosterAfterPause(false);
                      setHasMobileVideoFrame(false);
                      mobileSavedTimeRef.current = 0;
                      setIsMobileTrailerEnded(true);
                      setIsMobileTrailerPlaying(false);
                      setIsMobileTrailerControlsVisible(true);
                      setIsMobileTrailerLoading(false);
                    }}
                    className={`w-full h-full object-cover transition-opacity duration-500 ease-in-out ${
                      isMobilePreviewVisible ? 'opacity-100' : 'opacity-0'
                    }`}
                  />

                  <div
                    className={`absolute inset-0 w-full h-full z-10 pointer-events-none transition-opacity duration-500 ease-in-out ${
                      isMobilePreviewVisible ? 'opacity-0' : 'opacity-100'
                    }`}
                  >
                    {modalBackdropSrc && !backdropImgError ? (
                      <img
                        src={modalBackdropSrc}
                        alt={show.title}
                        decoding="sync"
                        referrerPolicy="no-referrer"
                        onError={() => {
                          if (show.posterLandscapeUrl && modalBackdropSrc !== show.posterLandscapeUrl) {
                            setModalBackdropSrc(show.posterLandscapeUrl);
                          } else {
                            setBackdropImgError(true);
                          }
                        }}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-black select-none" />
                    )}
                  </div>
                </>
              );

              const mobileMetadataBlock = (
                <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold text-white/90">
                  <span>{show.releaseYear.split('-')[0].trim()}</span>
                  <span className="px-1.5 py-0.5 rounded border border-white/40 text-[10px] font-bold text-white leading-none">
                    {show.maturityRating}
                  </span>
                  <span>{durationOrSeasonText}</span>
                  {isTop10 && (
                    <div className="inline-flex items-center gap-1.5">
                      <div className="bg-[#e50914] text-white text-[8px] font-black px-1 py-0.5 rounded-xs leading-none flex flex-col items-center justify-center font-display">
                        <span>TOP</span>
                        <span>10</span>
                      </div>
                      <span className="text-white text-xs font-bold font-display">
                        {top10Rank
                          ? `No. ${top10Rank} in ${show.type === 'movie' ? 'Movies' : 'Series'} Today`
                          : `Top 10 in ${show.type === 'movie' ? 'Movies' : 'Series'} Today`}
                      </span>
                    </div>
                  )}
                </div>
              );

              const mobilePortraitPlayLabel =
                playbackState.mode === 'next_episode' ? 'Play' : playbackState.shortButtonText;

              const mobileActionButtonsRow = isDetailMobileLandscape ? (
                <div className={`flex ${hideActionLabels ? 'items-center gap-3.5' : 'items-end gap-4 sm:gap-5'}`}>
                  <button
                    onClick={handlePlayButton}
                    className={`flex flex-col items-center justify-center gap-1 text-white hover:text-white/90 active:scale-95 cursor-pointer shrink-0 py-1 ${
                      hideActionLabels ? 'w-9' : 'w-11'
                    }`}
                    aria-label={`${mobilePortraitPlayLabel} ${show.title}`}
                  >
                    <span
                      className={`${
                        hideActionLabels ? 'w-8 h-8' : 'w-7 h-7'
                      } rounded-full bg-white hover:bg-white/90 text-black flex items-center justify-center shadow-md`}
                    >
                      <svg className="w-4.5 h-4.5 fill-current ml-0.5" viewBox="0 0 24 24">
                        <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
                      </svg>
                    </span>
                    {!hideActionLabels && (
                      <span className="text-[10px] font-semibold text-white whitespace-nowrap leading-tight">
                        {mobilePortraitPlayLabel}
                      </span>
                    )}
                  </button>

                  <MobileReactionButton
                    showId={show.id}
                    styleMode={adminSettings.mobileLikeButtonStyle || 'thumbs'}
                    isLiked={isLiked}
                    onToggleLike={handleLikeAction}
                    hideLabel={hideActionLabels}
                  />

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleWatchlist(show.id);
                    }}
                    className={`flex flex-col items-center justify-center gap-1 text-white hover:text-white/80 active:scale-95 cursor-pointer shrink-0 py-1 ${
                      hideActionLabels ? 'w-9' : 'w-11'
                    }`}
                    aria-label="My List"
                  >
                    {isInWatchlist ? (
                      <Check className={`${hideActionLabels ? 'w-6 h-6' : 'w-5 h-5'} text-emerald-400 stroke-[2.5]`} />
                    ) : (
                      <Plus className={`${hideActionLabels ? 'w-6 h-6' : 'w-5 h-5'} text-white stroke-[2]`} />
                    )}
                    {!hideActionLabels && <span className="text-[10px] font-medium text-zinc-300">My List</span>}
                  </button>

                  <button
                    onClick={handleShare}
                    className={`flex flex-col items-center justify-center gap-1 text-white hover:text-white/80 active:scale-95 cursor-pointer shrink-0 py-1 ${
                      hideActionLabels ? 'w-9' : 'w-11'
                    }`}
                    aria-label="Share"
                  >
                    {copyFeedback ? (
                      <Check className={`${hideActionLabels ? 'w-6 h-6' : 'w-5 h-5'} text-emerald-400 stroke-[2.5]`} />
                    ) : (
                      <ShareArrowIcon className={`${hideActionLabels ? 'w-6 h-6' : 'w-5 h-5'} text-white`} />
                    )}
                    {!hideActionLabels && <span className="text-[10px] font-medium text-zinc-300">Share</span>}
                  </button>

                  <button
                    onClick={() => {
                      if (mobileVideoRef.current && !mobileVideoRef.current.paused) {
                        clearMobilePausePosterTimer();
                        setShowPosterAfterPause(false);
                        mobileSavedTimeRef.current = mobileVideoRef.current.currentTime;
                        mobileVideoRef.current.pause();
                        setIsMobileTrailerPlaying(false);
                        mobilePausePosterTimerRef.current = window.setTimeout(() => {
                          setShowPosterAfterPause(true);
                          mobilePausePosterTimerRef.current = null;
                        }, 2000);
                      }
                      setIsMobileInfoPageOpen(true);
                    }}
                    className={`flex flex-col items-center justify-center gap-1 text-white hover:text-white/80 active:scale-95 cursor-pointer shrink-0 py-1 ${
                      hideActionLabels ? 'w-9' : 'w-11'
                    }`}
                    aria-label="More Info"
                  >
                    <Info className={`${hideActionLabels ? 'w-6 h-6' : 'w-5 h-5'} text-white stroke-[2]`} />
                    {!hideActionLabels && <span className="text-[10px] font-medium text-zinc-300">Info</span>}
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-4 w-max min-w-full">
                  <button
                    onClick={handlePlayButton}
                    className="pl-4.5 pr-5.5 sm:pl-5.5 sm:pr-6.5 py-2.5 sm:py-2.5 rounded-full bg-white hover:bg-white/90 active:scale-95 text-black font-bold text-sm sm:text-base flex items-center gap-0.5 shadow-xl cursor-pointer tracking-wide transition-transform shrink-0"
                    aria-label={`${mobilePortraitPlayLabel} ${show.title}`}
                  >
                    <svg className="w-6 h-6 -my-1 -mr-0.5 shrink-0 fill-current" viewBox="0 0 24 24">
                      <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
                    </svg>
                    <span className="whitespace-nowrap">
                      {mobilePortraitPlayLabel}
                    </span>
                  </button>

                  <div className={`flex items-center shrink-0 ${hideActionLabels ? 'gap-2.5 sm:gap-3.5' : 'gap-4 sm:gap-5'}`}>
                    <MobileReactionButton
                      showId={show.id}
                      styleMode={adminSettings.mobileLikeButtonStyle || 'thumbs'}
                      isLiked={isLiked}
                      onToggleLike={handleLikeAction}
                      hideLabel={hideActionLabels}
                    />

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleWatchlist(show.id);
                      }}
                      className={`flex flex-col items-center justify-center gap-1 text-white hover:text-white/80 active:scale-95 cursor-pointer shrink-0 py-1 ${
                        hideActionLabels ? 'w-9' : 'w-11'
                      }`}
                      aria-label="My List"
                    >
                      {isInWatchlist ? (
                        <Check className={`${hideActionLabels ? 'w-6 h-6' : 'w-5 h-5'} text-emerald-400 stroke-[2.5]`} />
                      ) : (
                        <Plus className={`${hideActionLabels ? 'w-6 h-6' : 'w-5 h-5'} text-white stroke-[2]`} />
                      )}
                      {!hideActionLabels && <span className="text-[10px] font-medium text-zinc-300">My List</span>}
                    </button>

                    <button
                      onClick={handleShare}
                      className={`flex flex-col items-center justify-center gap-1 text-white hover:text-white/80 active:scale-95 cursor-pointer shrink-0 py-1 ${
                        hideActionLabels ? 'w-9' : 'w-11'
                      }`}
                      aria-label="Share"
                    >
                      {copyFeedback ? (
                        <Check className={`${hideActionLabels ? 'w-6 h-6' : 'w-5 h-5'} text-emerald-400 stroke-[2.5]`} />
                      ) : (
                        <ShareArrowIcon className={`${hideActionLabels ? 'w-6 h-6' : 'w-5 h-5'} text-white`} />
                      )}
                      {!hideActionLabels && <span className="text-[10px] font-medium text-zinc-300">Share</span>}
                    </button>

                    <button
                      onClick={() => {
                        if (mobileVideoRef.current && !mobileVideoRef.current.paused) {
                          clearMobilePausePosterTimer();
                          setShowPosterAfterPause(false);
                          mobileSavedTimeRef.current = mobileVideoRef.current.currentTime;
                          mobileVideoRef.current.pause();
                          setIsMobileTrailerPlaying(false);
                          mobilePausePosterTimerRef.current = window.setTimeout(() => {
                            setShowPosterAfterPause(true);
                            mobilePausePosterTimerRef.current = null;
                          }, 2000);
                        }
                        setIsMobileInfoPageOpen(true);
                      }}
                      className={`flex flex-col items-center justify-center gap-1 text-white hover:text-white/80 active:scale-95 cursor-pointer shrink-0 py-1 ${
                        hideActionLabels ? 'w-9' : 'w-11'
                      }`}
                      aria-label="More Info"
                    >
                      <Info className={`${hideActionLabels ? 'w-6 h-6' : 'w-5 h-5'} text-white stroke-[2]`} />
                      {!hideActionLabels && <span className="text-[10px] font-medium text-zinc-300">Info</span>}
                    </button>
                  </div>
                </div>
              );

              const mobileProgressBlock = isDetailMobileLandscape
                ? null
                : playbackState.mode === 'next_episode' ? (
                  <div className="w-full px-4 pt-0.5 pb-2 flex flex-col gap-1 select-none">
                    {playbackState.nextEpisodeDisplay && (
                      <div className="text-white/95 text-xs font-semibold truncate">
                        {playbackState.nextEpisodeDisplay}
                      </div>
                    )}
                    <div className="flex items-center gap-2.5">
                      <div className="flex-1 h-[2.5px] bg-white/25 rounded-full overflow-hidden">
                        <div className="h-full bg-[#e50914] rounded-full" style={{ width: '0%' }} />
                      </div>
                      <span className="text-zinc-300 font-medium text-xs whitespace-nowrap leading-none">
                        Start now
                      </span>
                    </div>
                  </div>
                ) : playbackState.mode === 'resume' && watchProgress ? (
                  <div className="w-full px-4 pt-0.5 pb-2 flex flex-col gap-1 select-none">
                    {playbackState.isSeries && (
                      <div className="text-white/90 text-xs font-semibold truncate">
                        {playbackState.compactTag} {playbackState.episodeTitle ? `"${playbackState.episodeTitle}"` : ''}
                      </div>
                    )}
                    <div className="flex items-center gap-2.5">
                      <div className="flex-1 h-[2.5px] bg-white/25 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#e50914] rounded-full"
                          style={{ width: `${Math.min(100, Math.max(0, playbackState.progressPercent))}%` }}
                        />
                      </div>
                      <span className="text-zinc-300 font-medium text-xs whitespace-nowrap leading-none">
                        {formatProgressTime(watchProgress.currentTime, watchProgress.duration)}
                      </span>
                    </div>
                  </div>
                ) : null;

              const mobilePreviewControlButtons = (
                <>
                  {/* Centered BG-less buffering spinner (only during mid-play buffering once video frame exists) OR centered tap-flash play/pause indicator */}
                  {currentVideoSrc &&
                  hasStartedTrailer &&
                  hasMobileVideoFrame &&
                  isMobileTrailerLoading &&
                  !isMobileTrailerEnded ? (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-30">
                      <div className="w-11 h-11 border-[3px] border-white/25 border-t-white rounded-full animate-spin drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)]" />
                    </div>
                  ) : mobileTapFlash ? (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-30">
                      <div className="bg-transparent border-0 text-white/95 drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)] flex items-center justify-center animate-in fade-in zoom-in-75 duration-200">
                        {mobileTapFlash === 'pause' ? (
                          <svg className="w-12 h-12 fill-current" viewBox="0 0 24 24">
                            <rect x="5" y="4" width="4.8" height="16" rx="1" />
                            <rect x="14.2" y="4" width="4.8" height="16" rx="1" />
                          </svg>
                        ) : (
                          <svg className="w-12 h-12 fill-current ml-1" viewBox="0 0 24 24">
                            <polygon points="6,4 20,12 6,20" />
                          </svg>
                        )}
                      </div>
                    </div>
                  ) : null}

                  {/* Bottom-Right BG-less Mute/Unmute Toggle (visible ONLY while actively playing or mid-play buffering) */}
                  {currentVideoSrc &&
                    (isMobileTrailerPlaying ||
                      (hasStartedTrailer && hasMobileVideoFrame && isMobileTrailerLoading)) &&
                    !isMobileTrailerEnded && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleMobileMute(e);
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onTouchStart={(e) => e.stopPropagation()}
                        className={`absolute ${
                          isDetailMobileLandscape ? 'bottom-[18px]' : 'bottom-[7px]'
                        } right-3 z-30 before:content-[''] before:absolute before:-inset-3 w-8 h-8 rounded-full bg-transparent hover:bg-black/25 border-0 text-white flex items-center justify-center cursor-pointer active:scale-95 transition-all`}
                        aria-label="Toggle mute"
                      >
                        {isMobileTrailerMuted ? (
                          <VolumeX className="w-4 h-4 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]" />
                        ) : (
                          <Volume2 className="w-4 h-4 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]" />
                        )}
                      </button>
                    )}
                </>
              );

              if (isDetailMobileLandscape) {
                // Available width excluding left-14 (56px) mobile landscape side navbar
                const landscapeAvailW = Math.max(1, viewportSize.w - 56);
                const landscapeAvailH = Math.max(280, viewportSize.h);
                const landscapeContainerAspect = landscapeAvailW / landscapeAvailH;
                const isContainer16x9OrLess = landscapeContainerAspect <= 16 / 9 + 0.01;
                const backdropHasLeftSpace = !isContainer16x9OrLess;

                const rawPreviewAspect = Math.max(0.4, mobileTrailerAspect || 16 / 9);
                const clampedPreviewAspect = Math.min(2, rawPreviewAspect);
                const isPreviewNarrowerThan16x9 = rawPreviewAspect < 16 / 9 - 0.01;
                // If preview is narrower than 16:9, it fits full height and shows left black space whenever space remains on left.
                // Otherwise (16:9 or wider preview), only show left black space if container excluding navbar is wider than 16:9 AND wider than preview.
                const previewHasLeftSpace = isPreviewNarrowerThan16x9
                  ? rawPreviewAspect < landscapeContainerAspect - 0.02
                  : backdropHasLeftSpace && clampedPreviewAspect < landscapeContainerAspect - 0.02;

                const activeMediaHasLeftSpace = isMobilePreviewVisible
                  ? previewHasLeftSpace
                  : backdropHasLeftSpace;

                return (
                  /* MOBILE LANDSCAPE MORE INFO HERO:
                     - Width excluding left navbar <= 16:9: full-bleed backdrop & >=16:9 preview (NO left black space).
                     - Preview narrower than 16:9: fits full height right-aligned and shows black space on left if space remains.
                     - Width excluding left navbar > 16:9: 16:9 backdrop / clamped preview right-aligned with left black space & smooth blend. */
                  <div
                    ref={mobileHeroBannerRef}
                    className="relative w-full h-[100dvh] min-h-[280px] bg-black overflow-hidden flex items-end select-none shrink-0"
                  >
                    {/* Left Black Side + Left Glare Overlay (ONLY when active backdrop/preview actually leaves space on the left) */}
                    {activeMediaHasLeftSpace && (
                      <div
                        className="absolute inset-0 pointer-events-none z-[15]"
                        style={{
                          background:
                            'linear-gradient(to right, #000000 0%, #000000 16%, rgba(0,0,0,0.88) 26%, rgba(0,0,0,0.48) 38%, rgba(0,0,0,0.14) 50%, transparent 62%)'
                        }}
                      />
                    )}

                    {/* Permanent Bottom Glare Overlay (always present from frame 0) */}
                    <div
                      className="absolute inset-0 pointer-events-none z-[15]"
                      style={{
                        background:
                          'linear-gradient(to top, #000000 0%, rgba(0,0,0,0.72) 8%, rgba(0,0,0,0.4) 20%, rgba(0,0,0,0.16) 34%, rgba(0,0,0,0.04) 46%, transparent 58%)'
                      }}
                    />

                    {/* Layer A: Backdrop Container (full-bleed when avail width <= 16:9; right-aligned 16:9 when wider) */}
                    <div
                      onClick={handleMobilePlayerTap}
                      style={
                        backdropHasLeftSpace
                          ? {
                              aspectRatio: '16 / 9',
                              width: 'auto',
                              maxWidth: '100%'
                            }
                          : {
                              width: '100%'
                            }
                      }
                      className={`absolute top-0 bottom-0 right-0 h-full overflow-hidden bg-black cursor-pointer z-[10] transition-opacity duration-500 ease-in-out ${
                        isMobilePreviewVisible ? 'opacity-0 pointer-events-none' : 'opacity-100'
                      }`}
                    >
                      {modalBackdropSrc && !backdropImgError ? (
                        <img
                          src={modalBackdropSrc}
                          alt={show.title}
                          decoding="sync"
                          referrerPolicy="no-referrer"
                          onError={() => {
                            if (show.posterLandscapeUrl && modalBackdropSrc !== show.posterLandscapeUrl) {
                              setModalBackdropSrc(show.posterLandscapeUrl);
                            } else {
                              setBackdropImgError(true);
                            }
                          }}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full bg-black select-none" />
                      )}

                      {/* Tight Left-edge Seam Feather ONLY when left black space is active */}
                      {backdropHasLeftSpace && (
                        <div
                          className="absolute inset-0 pointer-events-none z-20"
                          style={{
                            background:
                              'linear-gradient(to right, #000000 0%, rgba(0,0,0,0.75) 8%, rgba(0,0,0,0.28) 18%, transparent 32%)'
                          }}
                        />
                      )}
                    </div>

                    {/* Layer B: Preview Video Container (fits height with left black space if narrower than 16:9 and space left, else full-bleed on <=16:9 screens) */}
                    <div
                      onClick={handleMobilePlayerTap}
                      style={
                        previewHasLeftSpace
                          ? {
                              aspectRatio: String(
                                isPreviewNarrowerThan16x9 ? rawPreviewAspect : clampedPreviewAspect
                              ),
                              width: 'auto',
                              maxWidth: '100%'
                            }
                          : {
                              width: '100%'
                            }
                      }
                      className={`absolute top-0 bottom-0 right-0 h-full overflow-hidden bg-black cursor-pointer z-[12] transition-opacity duration-500 ease-in-out ${
                        isMobilePreviewVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
                      }`}
                    >
                      <video
                        ref={mobileVideoRef}
                        key={currentVideoSrc}
                        src={currentVideoSrc || undefined}
                        preload="auto"
                        playsInline
                        muted={isMobileTrailerMuted}
                        onCanPlay={() => {
                          mobilePreviewReadyRef.current = true;
                          setIsMobileTrailerLoading(false);
                          const v = mobileVideoRef.current;
                          if (
                            v &&
                            !hasReturnedFromPlayerRef.current &&
                            (mobilePendingReturnPlayRef.current || Date.now() < mobileReturnWindowUntilRef.current) &&
                            !isFullPlayerOpen &&
                            !isExternalPausedRef.current &&
                            !isMobileInfoPageOpen &&
                            !isClosingMobileRef.current &&
                            !document.hidden &&
                            !isMobileTrailerEnded &&
                            v.paused
                          ) {
                            handleStartMobileTrailer(undefined, true);
                          }
                        }}
                        onWaiting={() => {
                          if (hasStartedTrailer && hasMobileVideoFrame) {
                            setIsMobileTrailerLoading(true);
                          }
                        }}
                        onPlaying={() => {
                          notifyPreviewStarted(getMoreInfoPreviewKey(show.id));
                          mobilePreviewReadyRef.current = true;
                          setHasMobileVideoFrame(true);
                          setIsMobileTrailerLoading(false);
                          setIsMobileTrailerPlaying(true);
                        }}
                        onSeeking={() => {
                          if (hasStartedTrailer && hasMobileVideoFrame) {
                            setIsMobileTrailerLoading(true);
                          }
                        }}
                        onSeeked={() => setIsMobileTrailerLoading(false)}
                        onTimeUpdate={() => {
                          if (mobileVideoRef.current) {
                            if (mobileVideoRef.current.currentTime > 0.25 && !mobileVideoRef.current.ended) {
                              mobileSavedTimeRef.current = mobileVideoRef.current.currentTime;
                              recordMoreInfoPreviewTime(show.id, mobileVideoRef.current.currentTime);
                            }
                            setMobileTrailerCurrentTime(mobileVideoRef.current.currentTime);
                            if (!mobileTrailerDuration && mobileVideoRef.current.duration) {
                              setMobileTrailerDuration(mobileVideoRef.current.duration);
                            }
                          }
                        }}
                        onLoadedMetadata={() => {
                          const v = mobileVideoRef.current;
                          if (v) {
                            setMobileTrailerDuration(v.duration);
                            if (v.videoWidth > 0 && v.videoHeight > 0) {
                              setMobileTrailerAspect(v.videoWidth / v.videoHeight);
                            }
                            if (mobileSavedTimeRef.current > 0.25 && Math.abs(v.currentTime - mobileSavedTimeRef.current) > 0.5) {
                              try {
                                const dur = v.duration;
                                v.currentTime =
                                  Number.isFinite(dur) && dur > 1
                                    ? Math.min(mobileSavedTimeRef.current, Math.max(0, dur - 0.5))
                                    : mobileSavedTimeRef.current;
                              } catch {}
                            }
                          }
                        }}
                        onEnded={() => {
                          clearMoreInfoPreviewTime(show.id);
                          clearMobileControlsTimer();
                          clearMobilePausePosterTimer();
                          setShowPosterAfterPause(false);
                          setHasMobileVideoFrame(false);
                          mobileSavedTimeRef.current = 0;
                          setIsMobileTrailerEnded(true);
                          setIsMobileTrailerPlaying(false);
                          setIsMobileTrailerControlsVisible(true);
                          setIsMobileTrailerLoading(false);
                        }}
                        className="w-full h-full object-cover"
                      />

                      {/* Tight Left-edge Seam Feather ONLY when preview leaves black space on the left */}
                      {previewHasLeftSpace && (
                        <div
                          className="absolute inset-0 pointer-events-none z-20"
                          style={{
                            background:
                              'linear-gradient(to right, #000000 0%, rgba(0,0,0,0.75) 8%, rgba(0,0,0,0.28) 18%, transparent 32%)'
                          }}
                        />
                      )}
                    </div>

                    {mobilePreviewControlButtons}

                    {/* Left Column: Logo, metadata, Play button & action strip aligned parallel to bottom-right play-trailer button */}
                    <div className="relative z-30 w-[56%] max-w-[440px] pl-5 pr-3 pt-12 pb-[16px] flex flex-col items-start justify-end gap-2.5 pointer-events-auto">
                      {/* Title Logo matching landscape hero recommendation sizing */}
                      <div className="relative origin-left w-[158px] sm:w-[194px] max-w-full aspect-[2.5/1] overflow-hidden shrink-0 flex items-end">
                        <ShowTitleLogo show={show} fillContainer={true} align="left" noShadow={true} />
                      </div>

                      {mobileMetadataBlock}

                      <div className="w-full pt-0.5">
                        {mobileActionButtonsRow}
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <>
                  {/* 1. Mobile Portrait Trailer Video Player Container (Rounded top edges matching reference) */}
                  <div
                    ref={mobileHeroBannerRef}
                    onClick={handleMobilePlayerTap}
                    style={{
                      opacity: isMobileOpeningHidingContent ? 0 : 1,
                      transition: 'none'
                    }}
                    className="relative aspect-video w-full bg-black rounded-t-[20px] overflow-hidden select-none cursor-pointer shrink-0"
                  >
                    {mobilePreviewControlButtons}
                    {mobileMediaElements}

                    {/* Unified Seamless Bottom Merge Glare (full-bleed so it never clips with a divider edge) */}
                    <div
                      className="absolute inset-0 pointer-events-none z-20"
                      style={{
                        background:
                          'linear-gradient(to top, #000000 0%, rgba(0,0,0,0.72) 6%, rgba(0,0,0,0.44) 16%, rgba(0,0,0,0.20) 28%, rgba(0,0,0,0.06) 40%, transparent 52%)'
                      }}
                    />

                    {/* Subtle Logo Continuity Glare: very light feather behind bottom-left logo, masked out at bottom edge */}
                    <div
                      className="absolute inset-0 pointer-events-none z-20"
                      style={{
                        background:
                          'radial-gradient(ellipse 52% 42% at 20% 80%, rgba(0,0,0,0.24) 0%, rgba(0,0,0,0.11) 46%, rgba(0,0,0,0.03) 72%, transparent 100%)',
                        maskImage: 'linear-gradient(to top, transparent 0%, rgba(0,0,0,0.22) 15%, black 38%, black 100%)',
                        WebkitMaskImage: 'linear-gradient(to top, transparent 0%, rgba(0,0,0,0.22) 15%, black 38%, black 100%)'
                      }}
                    />

                    {/* Bottom-Left Title Logo: Compact width & height frame, no drop-shadow */}
                    <div className="absolute bottom-[5px] left-4 z-30 pointer-events-none w-[46%] h-[60px] sm:h-[68px] overflow-hidden flex items-end">
                      <ShowTitleLogo
                        show={show}
                        fillContainer={true}
                        align="left"
                        noShadow={true}
                        fallbackSize="sm"
                      />
                    </div>
                  </div>
                </>
              );
            })()}

            {/* 2. Metadata & Badges + Mobile Lower Sections (animate smoothly below flying top image during opening) */}
            <div
              style={
                mobileLowerContentStyle
                  ? {
                      opacity: mobileLowerContentStyle.opacity,
                      transform: mobileLowerContentStyle.transform,
                      transition: mobileLowerContentStyle.transition
                    }
                  : undefined
              }
              className="flex flex-col flex-1 bg-black"
            >
            {!isDetailMobileLandscape && (
              <>
                <div className="px-4 pt-1.5 pb-1">
                  <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold text-white/90 mt-2 mb-2">
                    <span>{show.releaseYear.split('-')[0].trim()}</span>
                    <span className="px-1.5 py-0.5 rounded border border-white/40 text-[10px] font-bold text-white leading-none">
                      {show.maturityRating}
                    </span>
                    <span>{durationOrSeasonText}</span>
                    {isTop10 && (
                      <div className="inline-flex items-center gap-1.5">
                        <div className="bg-[#e50914] text-white text-[8px] font-black px-1 py-0.5 rounded-xs leading-none flex flex-col items-center justify-center font-display">
                          <span>TOP</span>
                          <span>10</span>
                        </div>
                        <span className="text-white text-xs font-bold font-display">
                          {top10Rank
                            ? `No. ${top10Rank} in ${show.type === 'movie' ? 'Movies' : 'Series'} Today`
                            : `Top 10 in ${show.type === 'movie' ? 'Movies' : 'Series'} Today`}
                        </span>
                      </div>
                    )}
                  </div>
                  {show.moreInfoAnnouncement?.trim() && (
                    <p className="text-xs font-semibold text-white/95 mb-1">
                      {show.moreInfoAnnouncement.trim()}
                    </p>
                  )}
                </div>

                {/* 3. Action Buttons Row: Fixed gap & icon spacing so "Resume" / "Next Episode" never squeezes Like, My List, Share, Info */}
                <div className="w-full px-4 py-2.5 overflow-x-auto no-scrollbar touch-pan-x">
                  <div className="flex items-center justify-between gap-4 w-max min-w-full">
                    <button
                      onClick={handlePlayButton}
                      className="pl-4.5 pr-5.5 sm:pl-5.5 sm:pr-6.5 py-2.5 sm:py-2.5 rounded-full bg-white hover:bg-white/90 active:scale-95 text-black font-bold text-sm sm:text-base flex items-center gap-0.5 shadow-xl cursor-pointer tracking-wide transition-transform shrink-0"
                      aria-label={`${playbackState.mode === 'next_episode' ? 'Play' : playbackState.shortButtonText} ${show.title}`}
                    >
                      <svg className="w-6 h-6 -my-1 -mr-0.5 shrink-0 fill-current" viewBox="0 0 24 24">
                        <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
                      </svg>
                      <span className="whitespace-nowrap">
                        {playbackState.mode === 'next_episode' ? 'Play' : playbackState.shortButtonText}
                      </span>
                    </button>

                    {(() => {
                      const hideActionLabels = Boolean(adminSettings.hideMobileDetailActionLabels);
                      return (
                        <div className={`flex items-center shrink-0 ${hideActionLabels ? 'gap-2.5 sm:gap-3.5' : 'gap-4 sm:gap-5'}`}>
                          <MobileReactionButton
                            showId={show.id}
                            styleMode={adminSettings.mobileLikeButtonStyle || 'thumbs'}
                            isLiked={isLiked}
                            onToggleLike={handleLikeAction}
                            hideLabel={hideActionLabels}
                          />

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleWatchlist(show.id);
                            }}
                            className={`flex flex-col items-center justify-center gap-1 text-white hover:text-white/80 active:scale-95 cursor-pointer shrink-0 py-1 ${
                              hideActionLabels ? 'w-9' : 'w-11'
                            }`}
                            aria-label="My List"
                          >
                            {isInWatchlist ? (
                              <Check className={`${hideActionLabels ? 'w-6 h-6' : 'w-5 h-5'} text-emerald-400 stroke-[2.5]`} />
                            ) : (
                              <Plus className={`${hideActionLabels ? 'w-6 h-6' : 'w-5 h-5'} text-white stroke-[2]`} />
                            )}
                            {!hideActionLabels && <span className="text-[10px] font-medium text-zinc-300">My List</span>}
                          </button>

                          <button
                            onClick={handleShare}
                            className={`flex flex-col items-center justify-center gap-1 text-white hover:text-white/80 active:scale-95 cursor-pointer shrink-0 py-1 ${
                              hideActionLabels ? 'w-9' : 'w-11'
                            }`}
                            aria-label="Share"
                          >
                            {copyFeedback ? (
                              <Check className={`${hideActionLabels ? 'w-6 h-6' : 'w-5 h-5'} text-emerald-400 stroke-[2.5]`} />
                            ) : (
                              <ShareArrowIcon className={`${hideActionLabels ? 'w-6 h-6' : 'w-5 h-5'} text-white`} />
                            )}
                            {!hideActionLabels && <span className="text-[10px] font-medium text-zinc-300">Share</span>}
                          </button>

                          <button
                            onClick={() => {
                              if (mobileVideoRef.current && !mobileVideoRef.current.paused) {
                                clearMobilePausePosterTimer();
                                setShowPosterAfterPause(false);
                                mobileSavedTimeRef.current = mobileVideoRef.current.currentTime;
                                mobileVideoRef.current.pause();
                                setIsMobileTrailerPlaying(false);
                                mobilePausePosterTimerRef.current = window.setTimeout(() => {
                                  setShowPosterAfterPause(true);
                                  mobilePausePosterTimerRef.current = null;
                                }, 2000);
                              }
                              setIsMobileInfoPageOpen(true);
                            }}
                            className={`flex flex-col items-center justify-center gap-1 text-white hover:text-white/80 active:scale-95 cursor-pointer shrink-0 py-1 ${
                              hideActionLabels ? 'w-9' : 'w-11'
                            }`}
                            aria-label="More Info"
                          >
                            <Info className={`${hideActionLabels ? 'w-6 h-6' : 'w-5 h-5'} text-white stroke-[2]`} />
                            {!hideActionLabels && <span className="text-[10px] font-medium text-zinc-300">Info</span>}
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Watch Progress / Next Episode Indicator below Action Button Strip on Mobile Portrait */}
                {playbackState.mode === 'next_episode' ? (
                  playbackState.nextEpisodeDisplay && (
                    <div className="w-full px-4 pt-0.5 pb-2 flex flex-col gap-1 select-none">
                      <div className="text-white/95 text-xs font-semibold truncate">
                        {playbackState.nextEpisodeDisplay}
                      </div>
                      <div className="flex items-center gap-2.5">
                        <div className="flex-1 h-[2.5px] bg-white/25 rounded-full overflow-hidden">
                          <div className="h-full bg-[#e50914] rounded-full" style={{ width: '0%' }} />
                        </div>
                        <span className="text-zinc-300 font-medium text-xs whitespace-nowrap leading-none">
                          Start now
                        </span>
                      </div>
                    </div>
                  )
                ) : playbackState.mode === 'resume' && watchProgress ? (
                  <div className="w-full px-4 pt-0.5 pb-2 flex flex-col gap-1 select-none">
                    {playbackState.isSeries && (
                      <div className="text-white/90 text-xs font-semibold truncate">
                        {playbackState.compactTag} {playbackState.episodeTitle ? `"${playbackState.episodeTitle}"` : ''}
                      </div>
                    )}
                    <div className="flex items-center gap-2.5">
                      <div className="flex-1 h-[2.5px] bg-white/25 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#e50914] rounded-full"
                          style={{ width: `${Math.min(100, Math.max(0, playbackState.progressPercent))}%` }}
                        />
                      </div>
                      <span className="text-zinc-300 font-medium text-xs whitespace-nowrap leading-none">
                        {formatProgressTime(watchProgress.currentTime, watchProgress.duration)}
                      </span>
                    </div>
                  </div>
                ) : null}
              </>
            )}

            {/* Where to Watch below Action Buttons Row for unavailable titles or series without episodes */}
            {hasWhereToWatch && (show.isAvailable === false || (show.type === 'series' && !hasEpisodes)) && show.whereToWatch && (
              <div className="px-4 pt-1.5 pb-2.5 space-y-2.5">
                <p className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Where to Watch</p>
                <div className="flex flex-wrap items-center gap-2.5">
                  {show.whereToWatch.map((item, idx) => {
                    const customBg = item.bgColor || 'rgba(255, 255, 255, 0.12)';
                    const customText = item.textColor || '#ffffff';
                    const prefix = item.textBefore !== undefined ? item.textBefore : 'Watch on';
                    return (
                      <a
                        key={idx}
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ backgroundColor: customBg, color: customText }}
                        className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm sm:text-[15px] font-bold shadow-md cursor-pointer active:scale-95 transition-transform"
                      >
                        {prefix && <span className="whitespace-nowrap font-bold">{prefix}</span>}
                        {item.logoUrl ? (
                          <img src={item.logoUrl} alt={item.name || item.provider || ''} referrerPolicy="no-referrer" className="h-5 sm:h-6 w-auto max-w-[96px] object-contain shrink-0" />
                        ) : item.provider === 'youtube' ? (
                          <span className="w-3.5 h-3.5 rounded-full bg-red-500 shrink-0" />
                        ) : item.provider === 'netflix' ? (
                          <span className="w-3.5 h-3.5 rounded-full bg-red-600 shrink-0" />
                        ) : item.provider === 'prime' ? (
                          <span className="w-3.5 h-3.5 rounded-full bg-blue-500 shrink-0" />
                        ) : item.provider === 'tabii' ? (
                          <span className="w-3.5 h-3.5 rounded-full bg-emerald-500 shrink-0" />
                        ) : null}
                      </a>
                    );
                  })}
                </div>
              </div>
            )}

            {renderMoreInfoAdForSection('hero')}
            {renderMoreInfoAdForSection('where_to_watch')}

            {/* 4. Page Navigator / Tabs Strip */}
            <div className="px-4 flex items-center border-b border-white/10 mt-2">
              {mobileTabs.map((tab) => {
                const isActive = mobileActiveTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setMobileActiveTab(tab.id as any)}
                    className={`relative py-3 px-3 text-xs sm:text-sm font-bold tracking-tight transition-colors cursor-pointer mr-2 ${
                      isActive ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {isActive && (
                      <div className="absolute inset-x-0 bottom-0 h-0.75 bg-red-600 rounded-full" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* 5. Horizontal Swipeable Tab Content Track */}
            <div
              className="w-full overflow-hidden touch-pan-y"
              onTouchStart={handleMobileTabTouchStart}
              onTouchMove={handleMobileTabTouchMove}
              onTouchEnd={handleMobileTabTouchEnd}
              onTouchCancel={handleMobileTabTouchEnd}
            >
              <div
                className="flex items-start w-full will-change-transform"
                style={{
                  transform: `translate3d(calc(-${activeMobileTabIdx * 100}% + ${mobileTabSwipeOffset}px), 0, 0)`,
                  transition: isSwipingMobileTab ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)'
                }}
              >
                {mobileTabs.map((tab) => {
                  const isActivePanel = tab.id === mobileActiveTab;
                  const isPanelCollapsed = !isActivePanel && !isSwipingMobileTab;
                  const slideClass = isPanelCollapsed
                    ? 'w-full shrink-0 h-0 overflow-hidden pointer-events-none'
                    : !isActivePanel && isSwipingMobileTab
                    ? 'w-full shrink-0 max-h-[75vh] overflow-hidden'
                    : 'w-full shrink-0';

                  if (tab.id === 'episodes' && hasEpisodes) {
                    return (
                      <div key="panel-episodes" className={`${slideClass} px-4 py-4 space-y-4`}>
                        {/* Season selector on left (matte solid rounded box matching reference; no arrow for 1 season), episode count on right */}
                        <div className="flex items-center justify-between">
                          {seasons.length > 1 ? (
                            <button
                              onClick={() => setIsMobileSeasonDropdownOpen(true)}
                              className="bg-[#2a2a2c] hover:bg-[#343437] active:bg-[#3a3a3d] border-0 text-white font-bold text-[14px] tracking-tight leading-none px-3.5 py-2 rounded-[5px] inline-flex items-center gap-2.5 cursor-pointer transition-colors active:scale-95"
                            >
                              <span>Season {selectedSeasonNumber}</span>
                              <svg className="w-2.5 h-2.5 fill-white text-white shrink-0" viewBox="0 0 12 8" aria-hidden="true">
                                <path d="M1 1.5L6 6.5L11 1.5H1Z" />
                              </svg>
                            </button>
                          ) : (
                            <div className="bg-[#2a2a2c] border-0 text-white font-bold text-[14px] tracking-tight leading-none px-3.5 py-2 rounded-[5px] inline-flex items-center">
                              <span>Season {currentSeason.seasonNumber || 1}</span>
                            </div>
                          )}

                          <span className="text-xs font-semibold text-zinc-400">
                            {currentSeason.episodes.length} Episodes
                          </span>
                        </div>

                        <div className="space-y-3">
                          {currentSeason.episodes.map((ep) => {
                            const isCurrent = activePlaybackSource === 'episode' && selectedEpisode?.id === ep.id;
                            return (
                              <div
                                key={ep.id}
                                onClick={() => handlePlayEpisode(ep)}
                                className={`p-2.5 rounded-xl flex items-center gap-3 cursor-pointer transition-colors border ${
                                  isCurrent
                                    ? 'bg-[#252525] border-white/20 shadow-md'
                                    : 'bg-transparent border-transparent hover:bg-white/5'
                                }`}
                              >
                                <span className="text-lg font-bold text-zinc-400 w-5 text-center shrink-0">
                                  {ep.episodeNumber}
                                </span>

                                <div className="w-[162px] sm:w-[182px] aspect-video rounded-md overflow-hidden relative shrink-0 bg-black shadow-md isolate [transform:translateZ(0)]">
                                  <MediaImage
                                    src={ep.thumbnailUrl}
                                    fallbackTitle={ep.title || `Episode ${ep.episodeNumber}`}
                                    fallbackClassName="w-full h-full bg-[#111] flex items-center justify-center p-2 text-center select-none"
                                    fallbackTextClassName="text-white/95 font-semibold text-xs leading-tight line-clamp-2 break-words font-sans"
                                    className="w-full h-full object-cover"
                                  />
                                  {(() => {
                                    const epKey = ep.id || `s${ep.seasonNumber || 1}e${ep.episodeNumber}`;
                                    const epProg = watchProgress?.episodesProgress?.[epKey];
                                    const percent = epProg?.progressPercent || (watchProgress?.episodeNumber === ep.episodeNumber && watchProgress?.seasonNumber === (ep.seasonNumber || 1) ? watchProgress.progressPercent : 0);
                                    if (percent > 0) {
                                      return (
                                        <div className="absolute bottom-0 left-0 right-0 h-1 bg-[#404040]/80 z-20">
                                          <div
                                            className="h-full bg-[#e50914]"
                                            style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
                                          />
                                        </div>
                                      );
                                    }
                                    return null;
                                  })()}
                                </div>

                                <div className="flex-1 min-w-0 pr-1">
                                  <h4 className="text-sm font-bold text-white leading-snug break-words">
                                    {ep.title}
                                  </h4>
                                  <p className="text-xs text-zinc-400 font-medium mt-1">
                                    {ep.duration}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  }

                  if (tab.id === 'trailers') {
                    return (
                      <div key="panel-trailers" className={`${slideClass} px-4 py-4 space-y-4`}>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {trailersList.map((trailer) => (
                            <div
                              key={trailer.id}
                              onClick={() => handlePlayClip(trailer)}
                              className="cursor-pointer space-y-2 group"
                            >
                              <div className="aspect-video w-full rounded-md overflow-hidden bg-black relative shadow-md">
                                <MediaImage
                                  src={trailer.thumbnailUrl}
                                  fallbackTitle={trailer.title}
                                  fallbackClassName="w-full h-full bg-[#111] flex items-center justify-center p-3 text-center select-none"
                                  className="w-full h-full object-cover"
                                />
                                <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                                  <div className="w-10 h-10 rounded-full border-2 border-white bg-black/60 flex items-center justify-center shadow-lg">
                                    <svg className="w-4 h-4 fill-white text-white ml-0.5" viewBox="0 0 24 24">
                                      <polygon points="6,4 20,12 6,20" />
                                    </svg>
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center justify-between text-xs">
                                <h4 className="font-bold text-white truncate max-w-[220px]">{trailer.title}</h4>
                                <span className="text-zinc-400 font-medium">{trailer.duration}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key="panel-more" className={`${slideClass} px-2.5 sm:px-4 py-4`}>
                      <h3 className="text-lg font-bold text-white font-display mb-3">More Like This</h3>
                      <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
                        {matchingRelatedShows.map((relShow) => (
                          <div
                            key={relShow.id}
                            data-show-id={relShow.id}
                            onClick={() => handleSelectRelatedShow(relShow)}
                            className="aspect-[2/3] rounded-md overflow-hidden bg-black shadow cursor-pointer group active:scale-95 transition-transform"
                          >
                            <MediaImage
                              src={relShow.mobileNormalFeed2x3Url || relShow.posterVerticalUrl || relShow.posterUrl || relShow.posterLandscapeUrl}
                              fallbackSrcs={[relShow.posterVerticalUrl, relShow.posterUrl, relShow.posterLandscapeUrl, relShow.backdropUrl]}
                              fallbackTitle={relShow.title}
                              fallbackClassName="w-full h-full bg-[#111] flex items-center justify-center p-2.5 text-center select-none"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            </div>

            {renderMoreInfoAdForSection('episodes')}
            {renderMoreInfoAdForSection('trailers')}
            {renderMoreInfoAdForSection('more_like_this')}
            {renderMoreInfoAdForSection('cast')}
            {renderMoreInfoAdForSection('about')}

          </div>
          )}
        </div>
      </div>
    </div>

    {/* 6. Info Page Modal / Sheet at Root Level (Triggered by (i) button, covers 75% of screen with slick dark overlay without needing to scroll) */}
    {isMobileInfoPageOpen && (
      <div
        className="fixed inset-0 z-50 bg-black/40 flex flex-col justify-end p-0 animate-in fade-in duration-200"
        onClick={() => setIsMobileInfoPageOpen(false)}
      >
        <div
          ref={infoPageContainerRef}
          style={{
            transform: infoPageDragY > 0 ? `translateY(${infoPageDragY}px)` : undefined,
            transition: isInfoPageDragging ? 'none' : 'transform 0.25s cubic-bezier(0.16, 1, 0.3, 1)'
          }}
          className="bg-[#181818] border-t border-white/15 rounded-t-2xl px-5 pt-1.5 h-[75vh] max-h-[75vh] overflow-y-auto space-y-3.5 shadow-2xl animate-in slide-in-from-bottom duration-300 pb-14 no-scrollbar relative"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Swiping bar does NOT stick (moves naturally with content when user scrolls down) */}
          <div
            className="pt-1 pb-2 flex justify-center cursor-grab active:cursor-grabbing touch-none select-none"
            onTouchStart={handleInfoPageTouchStart}
            onTouchMove={handleInfoPageTouchMove}
            onTouchEnd={handleInfoPageTouchEnd}
            onTouchCancel={handleInfoPageTouchEnd}
            onMouseDown={handleInfoPageMouseDown}
          >
            <div className="w-10 h-1 bg-white/70 hover:bg-white/90 rounded-full shadow-sm" />
          </div>

          {/* ONLY cross button sticks to top right with NO background strip */}
          <div className="sticky top-2 z-40 pointer-events-none flex justify-end -mb-8">
            <button
              onClick={() => setIsMobileInfoPageOpen(false)}
              className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 active:bg-white/30 text-white flex items-center justify-center cursor-pointer transition-colors pointer-events-auto shadow-md"
              aria-label="Close"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Title */}
          <div className="pt-2 pb-1 border-b border-white/10 pr-8">
            <h3 className="text-base font-bold text-white font-display">About {show.title}</h3>
          </div>

          {/* Review Ratings (exact match to image_3157a629.png) */}
          <div className="space-y-1">
            <p className="text-xs text-zinc-400 font-semibold uppercase tracking-wider">Review ratings</p>
            <div className="flex items-baseline gap-1.5">
              <span className="text-3xl font-black text-white font-display">{ratingScore}</span>
              <span className="text-sm text-zinc-400 font-medium">out of</span>
              <span className="text-2xl font-black text-white font-display">10</span>
            </div>
            <div className="text-xs font-black text-amber-400 tracking-wider">IMDb</div>
            <div className="text-xs text-zinc-400">{reviewVotesText}</div>
          </div>

          {/* Where to Watch inside Info sheet ABOVE Cast row for available episodic series or available movies */}
          {hasWhereToWatch && show.isAvailable !== false && (hasEpisodes || show.type === 'movie') && show.whereToWatch && (
            <div className="space-y-2.5 pt-1 border-t border-white/10">
              <p className="text-xs text-zinc-400 font-semibold uppercase tracking-wider">Where to Watch</p>
              <div className="flex flex-wrap items-center gap-2.5">
                {show.whereToWatch.map((item, idx) => {
                  const customBg = item.bgColor || 'rgba(255, 255, 255, 0.12)';
                  const customText = item.textColor || '#ffffff';
                  const prefix = item.textBefore !== undefined ? item.textBefore : 'Watch on';
                  return (
                    <a
                      key={idx}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ backgroundColor: customBg, color: customText }}
                      className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm sm:text-[15px] font-bold shadow-md cursor-pointer active:scale-95 transition-transform"
                    >
                      {prefix && <span className="whitespace-nowrap font-bold">{prefix}</span>}
                      {item.logoUrl ? (
                        <img src={item.logoUrl} alt={item.name || item.provider || ''} referrerPolicy="no-referrer" className="h-5 sm:h-6 w-auto max-w-[96px] object-contain shrink-0" />
                      ) : item.provider === 'youtube' ? (
                        <span className="w-3.5 h-3.5 rounded-full bg-red-500 shrink-0" />
                      ) : item.provider === 'netflix' ? (
                        <span className="w-3.5 h-3.5 rounded-full bg-red-600 shrink-0" />
                      ) : item.provider === 'prime' ? (
                        <span className="w-3.5 h-3.5 rounded-full bg-blue-500 shrink-0" />
                      ) : item.provider === 'tabii' ? (
                        <span className="w-3.5 h-3.5 rounded-full bg-emerald-500 shrink-0" />
                      ) : null}
                    </a>
                  );
                })}
              </div>
            </div>
          )}

          {/* Cast (circular avatars matching image_3157a629.png) */}
          {show.cast && show.cast.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-zinc-400 font-semibold uppercase tracking-wider">Cast</p>
              <div className="flex items-start gap-3 overflow-x-auto no-scrollbar py-1">
                {show.cast.map((actor) => (
                  <div
                    key={actor.id}
                    onClick={() => {
                      setIsMobileInfoPageOpen(false);
                      onSelectActor?.(actor);
                    }}
                    className="flex flex-col items-center text-center w-[calc((100vw-3rem)/3.42)] max-w-[105px] shrink-0 cursor-pointer group"
                  >
                    <img
                      src={actor.profileUrl}
                      alt={actor.name}
                      referrerPolicy="no-referrer"
                      className="w-20 h-20 rounded-full object-cover shadow-md active:scale-95 transition-transform"
                    />
                    <span className="text-xs font-bold text-white mt-1.5 leading-tight line-clamp-2 px-1">
                      {actor.name}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Categories (Clean editorial text style matching reference, no button pills) */}
          {show.categories && show.categories.length > 0 && (
            <div className="space-y-1 pt-2 border-t border-white/10">
              <p className="text-[15px] text-white font-bold tracking-tight">Categories</p>
              <p className="text-[14px] text-zinc-400 leading-relaxed font-normal">
                {show.categories.join(', ')}
              </p>
            </div>
          )}

          {/* Genres (Clean editorial text style matching reference, no button pills) */}
          {show.genres && show.genres.length > 0 && (
            <div className="space-y-1">
              <p className="text-[15px] text-white font-bold tracking-tight">Genres</p>
              <p className="text-[14px] text-zinc-400 leading-relaxed font-normal">
                {show.genres.join(', ')}
              </p>
            </div>
          )}

          {/* This Series Is / This Movie Is (Clean editorial text style, no button pills) */}
          {show.thisSeriesIs && show.thisSeriesIs.length > 0 && (
            <div className="space-y-1">
              <p className="text-[15px] text-white font-bold tracking-tight">
                {show.type === 'movie' ? 'This Movie Is' : 'This Series Is'}
              </p>
              <p className="text-[14px] text-zinc-400 leading-relaxed font-normal">
                {show.thisSeriesIs.join(', ')}
              </p>
            </div>
          )}

          {/* About (replaces Synopsis heading) */}
          <div className="space-y-1 pt-2 border-t border-white/10">
            <p className="text-[15px] text-white font-bold tracking-tight">About</p>
            <p className="text-[14px] text-zinc-400 leading-relaxed font-normal">
              {show.synopsis || show.description || show.shortDescription}
            </p>
          </div>
        </div>
      </div>
    )}

    {/* Mobile Season Selector Bottom Sheet Popup (Matching Image 4) */}
    {isMobileSeasonDropdownOpen && (
      <div
        className="fixed inset-0 z-[200] bg-black/40 flex flex-col justify-end animate-in fade-in duration-200"
        onClick={() => setIsMobileSeasonDropdownOpen(false)}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            transform: seasonSheetDragY > 0 ? `translateY(${seasonSheetDragY}px)` : undefined,
            transition: isSeasonSheetDragging ? 'none' : 'transform 0.25s cubic-bezier(0.16, 1, 0.3, 1)'
          }}
          className="w-full bg-[#181818] border-t border-white/10 rounded-t-3xl px-6 pt-2 pb-[max(env(safe-area-inset-bottom),28px)] shadow-2xl animate-in slide-in-from-bottom duration-250 select-none max-h-[75vh] flex flex-col"
        >
          {/* Top swipeable pill handle */}
          <div
            className="w-full py-2 flex justify-center cursor-grab active:cursor-grabbing touch-none select-none"
            onTouchStart={handleSeasonTouchStart}
            onTouchMove={handleSeasonTouchMove}
            onTouchEnd={handleSeasonTouchEnd}
            onTouchCancel={handleSeasonTouchEnd}
            onMouseDown={handleSeasonMouseDown}
          >
            <div className="w-10 h-1 bg-zinc-500 hover:bg-zinc-400 rounded-full shrink-0" />
          </div>

          {/* Header: Title + Circular X Close button */}
          <div className="flex items-center justify-between pb-3 shrink-0">
            <h3 className="text-xl font-bold text-white tracking-tight">Select season</h3>
            <button
              onClick={() => setIsMobileSeasonDropdownOpen(false)}
              className="w-8 h-8 rounded-full bg-[#2c2c2c] hover:bg-[#383838] text-zinc-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Season List */}
          <div className="divide-y divide-white/[0.08] overflow-y-auto no-scrollbar -mx-2 px-2">
            {seasons.map((s) => {
              const isSelected = s.seasonNumber === selectedSeasonNumber;
              return (
                <button
                  key={s.seasonNumber}
                  onClick={() => {
                    setSelectedSeasonNumber(s.seasonNumber);
                    setIsMobileSeasonDropdownOpen(false);
                  }}
                  className="w-full py-4 flex items-center justify-between text-left cursor-pointer group transition-colors"
                >
                  <div>
                    <p className="text-base font-semibold text-white group-hover:text-red-400 transition-colors">
                      Season {s.seasonNumber}
                    </p>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      {s.episodes?.length || 0} episodes
                    </p>
                  </div>
                  {isSelected && (
                    <Check className="w-5 h-5 text-white stroke-[2.5] shrink-0 ml-4" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    )}

    {/* Dedicated Share Page / Modal */}
    <ShareModal
      isOpen={isShareModalOpen}
      onClose={() => setIsShareModalOpen(false)}
      show={show}
      platformName={adminSettings?.platformName}
      shareStyle={adminSettings?.shareStyle || 'classic'}
    />

    {/* Origin-Card Flying Poster Overlay (Mobile & Desktop Opening & Direct-to-Card Collapse) */}
    {flyingPosterState && (
      <div
        className={`fixed z-[95] overflow-hidden pointer-events-none bg-[#181818] ${
          flyingPosterState.gpuTransform ? '' : 'shadow-2xl'
        }`}
        style={
          flyingPosterState.gpuTransform
            ? {
                left: `${flyingPosterState.left}px`,
                top: `${flyingPosterState.top}px`,
                width: `${flyingPosterState.width}px`,
                height: `${flyingPosterState.height}px`,
                opacity: flyingPosterState.opacity,
                transformOrigin: '0 0',
                transform: flyingPosterState.gpuTransform.transform,
                clipPath: flyingPosterState.gpuTransform.clipPath,
                WebkitClipPath: flyingPosterState.gpuTransform.clipPath,
                willChange: 'transform, clip-path, opacity',
                transition:
                  flyingPosterState.transitionMs > 0
                    ? `transform ${flyingPosterState.transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1), clip-path ${flyingPosterState.transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1), -webkit-clip-path ${flyingPosterState.transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${flyingPosterState.transitionMs}ms ease`
                    : 'none'
              }
            : {
                left: `${flyingPosterState.left}px`,
                top: `${flyingPosterState.top}px`,
                width: `${flyingPosterState.width}px`,
                height: `${flyingPosterState.height}px`,
                opacity: flyingPosterState.opacity,
                borderRadius: flyingPosterState.borderRadius,
                transition:
                  flyingPosterState.transitionMs > 0
                    ? `left ${flyingPosterState.transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1), top ${flyingPosterState.transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1), width ${flyingPosterState.transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1), height ${flyingPosterState.transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1), border-radius ${flyingPosterState.transitionMs}ms ease, opacity ${flyingPosterState.transitionMs}ms ease`
                    : 'none'
              }
        }
      >
        {flyingPosterState.fallbackBaseUrl &&
          flyingPosterState.fallbackBaseUrl !== flyingPosterState.cardPosterUrl && (
            <img
              src={flyingPosterState.fallbackBaseUrl}
              alt=""
              aria-hidden="true"
              decoding="sync"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover"
            />
          )}
        {flyingPosterState.cardPosterUrl && (
          <img
            src={flyingPosterState.cardPosterUrl}
            alt={show.title}
            decoding="sync"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}
        {flyingPosterState.bannerPosterUrl && (
          <img
            src={flyingPosterState.bannerPosterUrl}
            alt={show.title}
            referrerPolicy="no-referrer"
            style={{
              opacity: flyingPosterState.showBannerLayer ? 1 : 0,
              transition: `opacity ${Math.round(flyingPosterState.transitionMs * 0.55)}ms ease ${flyingPosterState.showBannerLayer ? Math.round(flyingPosterState.transitionMs * 0.32) : 0}ms`
            }}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}
        {/* Matching bottom glare for seamless handoff (omitted when collapsing back to a card) */}
        {flyingPosterState.glareMode !== 'none' && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                flyingPosterState.glareMode === 'desktop'
                  ? 'linear-gradient(to top, #181818 0%, rgba(24,24,24,0.68) 12%, rgba(24,24,24,0.22) 28%, transparent 48%)'
                  : 'linear-gradient(to top, #000000 0%, rgba(0,0,0,0.72) 6%, rgba(0,0,0,0.44) 16%, rgba(0,0,0,0.20) 28%, rgba(0,0,0,0.06) 40%, transparent 52%)'
            }}
          />
        )}
      </div>
    )}
  </>
);
};
