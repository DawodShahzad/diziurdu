import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Volume2,
  Volume1,
  VolumeX,
  Check,
  ChevronLeft,
  ChevronDown,
  PictureInPicture2,
  Settings,
  X
} from 'lucide-react';
import {
  attachHlsVideo,
  setHlsQuality,
  setHlsAudioTrack,
  setHlsSubtitleTrack,
  collectVideoSubtitleTracks,
  BackendQualityOption,
  BackendAudioTrack,
  BackendSubtitleTrack
} from '../utils/hlsHelper';
import { triggerHaptic } from '../utils/haptics';
import {
  isMobileDevice,
  enterMobileImmersiveLandscape,
  exitMobileImmersiveLandscape,
  lockDeviceLandscape,
  unlockDeviceOrientation
} from '../utils/orientationLock';
import { useDeviceLayout } from '../utils/deviceLayout';
import { acquireScrollLock, releaseScrollLock } from '../utils/scrollLock';
import { TitleLogoOrText } from './ShowTitleLogo';
import {
  SubtitleAppearanceSettings,
  loadSubtitleAppearance,
  SUBTITLE_APPEARANCE_EVENT,
  buildVideoCueCss,
  resolvePlayerSubtitleStyles
} from '../utils/subtitleAppearance';
import type { Season, Episode, SubtitleTrackItem } from '../types';
import type { WatchProgressItem } from '../utils/watchProgress';

export interface CustomPlayerProps {
  videoUrl: string;
  title: string;
  subtitle?: string;
  episodeSubtitle?: string;
  titleLogoUrl?: string;
  previewThumbnailUrl?: string;
  moreInfoBackdropUrl?: string;
  skipLabel?: string;
  skipStartTime?: string;
  skipEndTime?: string;
  skipToTime?: string;
  nextEpisodeAppearTime?: string;
  subtitleTracks?: SubtitleTrackItem[];
  autoPlay?: boolean;
  initialCurrentTime?: number;
  onProgressUpdate?: (currentTime: number, duration: number) => void;
  onClose?: (skipHistoryBack?: boolean) => void;
  onEnded?: () => void;
  isFullscreenDesign?: boolean;
  isSeries?: boolean;
  seasons?: Season[];
  currentSeasonNumber?: number;
  currentEpisodeNumber?: number;
  currentEpisodeId?: string;
  watchProgress?: WatchProgressItem;
  onSelectEpisode?: (seasonNumber: number, episode: Episode) => void;
}

type CenterIconType = 'play' | 'pause' | 'volume' | 'volume-low' | 'volume-mute';
type SideSkipIconType = 'rewind' | 'forward';
type HoverMenuType = 'audio' | 'quality' | 'speed' | 'settings' | 'episodes' | 'next' | null;

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const MAX_PLAYBACK_SPEED = SPEED_OPTIONS[SPEED_OPTIONS.length - 1];
const UP_NEXT_COUNTDOWN_MS = 7000;

const formatSpeedLabel = (s: number): string => {
  if (s === 1) return '1.0';
  if (s === 2) return '2.0';
  return String(s);
};

const parseTimeInputToSeconds = (val?: string | number | null): number | null => {
  if (val === undefined || val === null) return null;
  if (typeof val === 'number') return isFinite(val) && val >= 0 ? val : null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const n = parseFloat(trimmed);
    return isFinite(n) && n >= 0 ? n : null;
  }
  const parts = trimmed.split(':').map((p) => Number(p.trim()));
  if (parts.some((n) => isNaN(n) || n < 0)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
};

// Crisp Quality Sliders Icon
const QualitySlidersIcon: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <line x1="3" y1="8" x2="6.5" y2="8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    <circle cx="9.5" cy="8" r="2.8" stroke="currentColor" strokeWidth="1.75" />
    <line x1="12.3" y1="8" x2="21" y2="8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    <line x1="3" y1="16" x2="11.7" y2="16" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    <circle cx="14.5" cy="16" r="2.8" stroke="currentColor" strokeWidth="1.75" />
    <line x1="17.3" y1="16" x2="21" y2="16" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
  </svg>
);

// Audio & Subtitles Icon
const SubtitlesBoxIcon: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="2.5" y="4.5" width="19" height="15" rx="2.6" stroke="currentColor" strokeWidth="1.7" />
    <line x1="6.5" y1="12" x2="9.2" y2="12" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    <line x1="12.2" y1="12" x2="17.5" y2="12" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    <line x1="6.5" y1="15.6" x2="12.2" y2="15.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    <line x1="15.2" y1="15.6" x2="17.5" y2="15.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
);

// Playback Speed Icon (dashed left / solid right ring + play triangle)
const PlaybackSpeedIcon: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 3a9 9 0 0 1 0 18" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    <path d="M8.8 3.6A9 9 0 0 0 5.4 5.9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    <path d="M3.5 9.2A9 9 0 0 0 3.5 14.8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    <path d="M5.4 18.1A9 9 0 0 0 8.8 20.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    <polygon points="10.2,8.5 16.2,12 10.2,15.5" fill="currentColor" />
  </svg>
);

// Next Episode Icon (outline play triangle + vertical bar)
const NextEpisodeIcon: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M5.5 5.2L15.2 12L5.5 18.8V5.2Z"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
    <line x1="18.5" y1="5" x2="18.5" y2="19" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
);

// Episodes Stacked Cards Icon
const EpisodesStackIcon: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="2.8" y="10.2" width="12.4" height="8.6" rx="1.6" stroke="currentColor" strokeWidth="1.7" />
    <path
      d="M6.2 7.2H17.2C18.05 7.2 18.7 7.85 18.7 8.7V15.4"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M9.6 4.2H20.2C21.05 4.2 21.7 4.85 21.7 5.7V12.2"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

// Forward 10s Symbol matching reference (circular arc + double arrowhead >> + centered "10")
const Forward10OverlayIcon: React.FC<{ className?: string }> = ({ className = 'w-14 h-14' }) => (
  <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
    {/* Open clockwise circular arc ending at top-right */}
    <path
      d="M39.2 26.2A15.4 15.4 0 1 1 32.8 11.4"
      stroke="currentColor"
      strokeWidth="2.9"
      strokeLinecap="round"
    />
    {/* Primary arrowhead on arc tip */}
    <path
      d="M27.6 12.6L34.3 12.2L33.5 5.6"
      stroke="currentColor"
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Second nested chevron arrowhead matching reference */}
    <path
      d="M32.4 17.2L38.6 16.8L37.9 10.7"
      stroke="currentColor"
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Centered 10 */}
    <text
      x="23.5"
      y="29"
      textAnchor="middle"
      fill="currentColor"
      fontSize="13.5"
      fontWeight="700"
      fontFamily="Inter, system-ui, sans-serif"
    >
      10
    </text>
  </svg>
);

// Rewind 10s Symbol (mirrored counter-clockwise arc + double arrowhead << + centered "10")
const Rewind10OverlayIcon: React.FC<{ className?: string }> = ({ className = 'w-14 h-14' }) => (
  <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <g transform="translate(48 0) scale(-1 1)">
      <path
        d="M39.2 26.2A15.4 15.4 0 1 1 32.8 11.4"
        stroke="currentColor"
        strokeWidth="2.9"
        strokeLinecap="round"
      />
      <path
        d="M27.6 12.6L34.3 12.2L33.5 5.6"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M32.4 17.2L38.6 16.8L37.9 10.7"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
    <text
      x="24.5"
      y="29"
      textAnchor="middle"
      fill="currentColor"
      fontSize="13.5"
      fontWeight="700"
      fontFamily="Inter, system-ui, sans-serif"
    >
      10
    </text>
  </svg>
);

// Fast-Forward 2x Hold Top Pill Icon
const FastForwardDoubleIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <polygon points="3,6 12,12 3,18" />
    <polygon points="12,6 21,12 12,18" />
  </svg>
);

export const CustomPlayer: React.FC<CustomPlayerProps> = ({
  videoUrl,
  title,
  subtitle,
  episodeSubtitle,
  titleLogoUrl,
  previewThumbnailUrl,
  moreInfoBackdropUrl,
  skipLabel,
  skipStartTime,
  skipEndTime,
  skipToTime,
  nextEpisodeAppearTime,
  subtitleTracks: externalSubtitleTracks,
  autoPlay = true,
  initialCurrentTime = 0,
  onProgressUpdate,
  onClose,
  onEnded,
  isFullscreenDesign = false,
  isSeries = false,
  seasons,
  currentSeasonNumber,
  currentEpisodeNumber,
  currentEpisodeId,
  watchProgress,
  onSelectEpisode
}) => {
  const { isMobile: isMobileViewport } = useDeviceLayout();
  const isMobilePlayer = isMobileViewport || isMobileDevice();

  const onCloseRef = useRef(onClose);
  const onProgressUpdateRef = useRef(onProgressUpdate);
  const onEndedRef = useRef(onEnded);
  const onSelectEpisodeRef = useRef(onSelectEpisode);
  const initialCurrentTimeRef = useRef(initialCurrentTime);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    onProgressUpdateRef.current = onProgressUpdate;
  }, [onProgressUpdate]);
  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);
  useEffect(() => {
    onSelectEpisodeRef.current = onSelectEpisode;
  }, [onSelectEpisode]);
  useEffect(() => {
    initialCurrentTimeRef.current = initialCurrentTime;
  }, [initialCurrentTime]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const episodesListRef = useRef<HTMLDivElement>(null);

  const [playerWidth, setPlayerWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const [viewportDims, setViewportDims] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined' ? { w: window.innerWidth, h: window.innerHeight } : { w: 1280, h: 720 }
  );
  const isCssRotatedLandscape = Boolean(isMobilePlayer && viewportDims.h > viewportDims.w);
  const hadNativeFullscreenRef = useRef<boolean>(false);
  const isVeryNarrowDesktop = !isMobilePlayer && playerWidth > 0 && playerWidth < 580;

  const [isPlaying, setIsPlaying] = useState<boolean>(autoPlay);
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [loadingThumbError, setLoadingThumbError] = useState<boolean>(false);
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});
  const [mobileVideoFill, setMobileVideoFill] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [videoAspectRatio, setVideoAspectRatio] = useState<number>(16 / 9);
  const [volume, setVolume] = useState<number>(0.85);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isPiPSupported, setIsPiPSupported] = useState<boolean>(false);
  const [isInPiP, setIsInPiP] = useState<boolean>(false);
  const [enableMiniScreen, setEnableMiniScreen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dizi_enable_mini_screen') === 'true';
    } catch {
      return false;
    }
  });
  const [showControls, setShowControls] = useState<boolean>(true);
  const showControlsRef = useRef<boolean>(showControls);
  useEffect(() => {
    showControlsRef.current = showControls;
  }, [showControls]);

  const wakeLockRef = useRef<any>(null);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [bufferedProgress, setBufferedProgress] = useState<number>(0);

  // Backend-only Quality, Audio, Subtitles & Speed controls
  const [availableQualities, setAvailableQualities] = useState<BackendQualityOption[]>([]);
  const [selectedLevelIndex, setSelectedLevelIndex] = useState<number>(-1);
  const [audioTracks, setAudioTracks] = useState<BackendAudioTrack[]>([]);
  const [selectedAudioTrackId, setSelectedAudioTrackId] = useState<number>(0);
  const [availableSubtitleTracks, setAvailableSubtitleTracks] = useState<BackendSubtitleTrack[]>([]);
  const [selectedSubtitleTrackId, setSelectedSubtitleTrackId] = useState<string | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [speedFeedbackLabel, setSpeedFeedbackLabel] = useState<string | null>(null);
  const speedFeedbackTimerRef = useRef<number | null>(null);
  const lastNonZeroVolumeRef = useRef<number>(0.85);
  const [openMenu, setOpenMenu] = useState<HoverMenuType>(null);
  const [settingsSubTab, setSettingsSubTab] = useState<'quality' | 'speed' | 'audio'>('speed');
  const menuCloseTimerRef = useRef<number | null>(null);
  const [subtitleAppearance, setSubtitleAppearance] = useState<SubtitleAppearanceSettings>(() =>
    loadSubtitleAppearance()
  );
  const [activeSubtitleCues, setActiveSubtitleCues] = useState<string[]>([]);
  const activeSubtitleCueKeyRef = useRef<string>('');
  const bottomControlsBarRef = useRef<HTMLDivElement>(null);
  const [bottomControlsHeight, setBottomControlsHeight] = useState<number>(92);
  const syncCuesFromVideoRef = useRef<() => void>(() => {});

  // Series Episode Drawer state
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number>(
    currentSeasonNumber || seasons?.[0]?.seasonNumber || 1
  );
  const [showSeasonDropdown, setShowSeasonDropdown] = useState<boolean>(false);

  useEffect(() => {
    setLoadingThumbError(false);
  }, [previewThumbnailUrl, videoUrl]);

  useEffect(() => {
    if (currentSeasonNumber) {
      setSelectedSeasonNum(currentSeasonNumber);
    } else if (seasons && seasons.length > 0) {
      setSelectedSeasonNum(seasons[0].seasonNumber);
    }
  }, [currentSeasonNumber, seasons]);

  // Content Preview on Scrubber Hover & Deferred Drag Seek
  const [hoverProgress, setHoverProgress] = useState<number | null>(null);
  const [hoverTime, setHoverTime] = useState<number>(0);
  const [isDraggingSeek, setIsDraggingSeek] = useState<boolean>(false);
  const [dragProgress, setDragProgress] = useState<number>(0);
  const isDraggingRef = useRef<boolean>(false);
  const dragTimeRef = useRef<number>(0);
  const [hasPreviewFrame, setHasPreviewFrame] = useState<boolean>(false);
  const [isPreviewSeeking, setIsPreviewSeeking] = useState<boolean>(false);
  const lastPreviewTargetRef = useRef<number>(-1);

  // Short-lived center indicator (play/pause/volume) & side rewind/forward indicators with smooth fade-in/out
  const [centerIcon, setCenterIcon] = useState<CenterIconType | null>(null);
  const [isCenterIconVisible, setIsCenterIconVisible] = useState<boolean>(false);
  const centerIconTimerRef = useRef<number | null>(null);
  const centerIconFadeTimerRef = useRef<number | null>(null);
  const [sideSkipIcon, setSideSkipIcon] = useState<SideSkipIconType | null>(null);
  const [isSideSkipVisible, setIsSideSkipVisible] = useState<boolean>(false);
  const sideSkipTimerRef = useRef<number | null>(null);
  const sideSkipFadeTimerRef = useRef<number | null>(null);

  // 1-tap & hold 2x speed + double-tap gestures + spacebar hold 2x
  const [isHoldFastForward, setIsHoldFastForward] = useState<boolean>(false);
  const isHoldFastForwardRef = useRef<boolean>(false);
  const preHoldSpeedRef = useRef<number>(1);
  const holdSpeedTimerRef = useRef<number | null>(null);
  const spaceHoldTimerRef = useRef<number | null>(null);
  const isSpaceDownRef = useRef<boolean>(false);
  const isSpaceHoldTriggeredRef = useRef<boolean>(false);
  const pointerStartRef = useRef<{ x: number; y: number; side: 'left' | 'right' | 'center' }>({
    x: 0,
    y: 0,
    side: 'center'
  });
  const lastSurfaceTapRef = useRef<{ time: number; side: 'left' | 'right' | 'center' }>({
    time: 0,
    side: 'center'
  });
  const lastSkipStreakRef = useRef<{ time: number; side: 'left' | 'right' | null }>({
    time: 0,
    side: null
  });
  const singleTapTimerRef = useRef<number | null>(null);
  const activePointerDownRef = useRef<boolean>(false);

  // Mobile pinch-to-fill state
  const pinchStateRef = useRef<{ active: boolean; startDist: number; handled: boolean }>({
    active: false,
    startDist: 0,
    handled: false
  });

  // Skip Intro/Recap & Episode End / Up Next state
  const [skipDismissed, setSkipDismissed] = useState<boolean>(false);
  const [renderSkipButton, setRenderSkipButton] = useState<boolean>(false);
  const [skipEntered, setSkipEntered] = useState<boolean>(false);
  const [isUpNextActive, setIsUpNextActive] = useState<boolean>(false);
  const [upNextCancelledByCross, setUpNextCancelledByCross] = useState<boolean>(false);
  const [mobileEndOverlayDismissed, setMobileEndOverlayDismissed] = useState<boolean>(false);
  const [upNextFillProgress, setUpNextFillProgress] = useState<number>(0);
  const [hasVideoEnded, setHasVideoEnded] = useState<boolean>(false);
  const [moreInfoBackdropError, setMoreInfoBackdropError] = useState<boolean>(false);
  const suppressControlsOnStartRef = useRef<boolean>(false);
  const upNextRafRef = useRef<number | null>(null);
  const isUpNextActiveRef = useRef<boolean>(false);
  const hasVideoEndedRef = useRef<boolean>(false);
  useEffect(() => {
    isUpNextActiveRef.current = isUpNextActive;
  }, [isUpNextActive]);
  useEffect(() => {
    hasVideoEndedRef.current = hasVideoEnded;
  }, [hasVideoEnded]);

  // 7-Second Paused Overlay
  const [showPausedOverlay, setShowPausedOverlay] = useState<boolean>(false);
  const pauseStayTimerRef = useRef<number | null>(null);

  // Controls auto-hide timer
  const hideControlsTimer = useRef<number | null>(null);
  const isPointerOverControlsRef = useRef<boolean>(false);
  const [isClosing, setIsClosing] = useState<boolean>(false);
  const isClosingRef = useRef<boolean>(false);
  const closeTimerRef = useRef<number | null>(null);

  // Observe container width & window viewport dims for narrow desktop collapsing and locked-orientation mobile landscape fallback
  useEffect(() => {
    const el = containerRef.current;
    const measure = () => {
      setViewportDims({ w: window.innerWidth, h: window.innerHeight });
      if (el) {
        const w = el.getBoundingClientRect().width;
        if (w > 0) setPlayerWidth(w);
      }
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(measure) : null;
    if (el && ro) ro.observe(el);
    window.addEventListener('resize', measure, { passive: true });
    window.addEventListener('orientationchange', measure, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  }, [isCssRotatedLandscape]);

  // Measure bottom controls bar height dynamically so subtitles always lift clear above it when controls show
  useEffect(() => {
    const bar = bottomControlsBarRef.current;
    if (!bar) return;
    const measureBar = () => {
      const h = bar.offsetHeight || Math.round(bar.getBoundingClientRect().height);
      if (h > 0) {
        setBottomControlsHeight((prev) => (prev !== h ? h : prev));
      }
    };
    measureBar();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureBar) : null;
    ro?.observe(bar);
    window.addEventListener('resize', measureBar, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measureBar);
    };
  }, [isMobilePlayer, isFullscreen, playerWidth, showControls, isInitialLoading]);

  // Listen for Mini Screen setting toggle & Subtitle Appearance updates
  useEffect(() => {
    const syncSubtitleAppearance = () => {
      setSubtitleAppearance(loadSubtitleAppearance());
    };
    const syncMiniScreenSetting = () => {
      try {
        setEnableMiniScreen(localStorage.getItem('dizi_enable_mini_screen') === 'true');
      } catch {}
    };
    window.addEventListener(SUBTITLE_APPEARANCE_EVENT, syncSubtitleAppearance);
    window.addEventListener('dizi-mini-screen-setting-change', syncMiniScreenSetting);
    window.addEventListener('storage', syncSubtitleAppearance);
    window.addEventListener('storage', syncMiniScreenSetting);
    return () => {
      window.removeEventListener(SUBTITLE_APPEARANCE_EVENT, syncSubtitleAppearance);
      window.removeEventListener('dizi-mini-screen-setting-change', syncMiniScreenSetting);
      window.removeEventListener('storage', syncSubtitleAppearance);
      window.removeEventListener('storage', syncMiniScreenSetting);
      if (menuCloseTimerRef.current) window.clearTimeout(menuCloseTimerRef.current);
    };
  }, []);

  const openHoverMenu = useCallback((menu: Exclude<HoverMenuType, null>) => {
    if (menuCloseTimerRef.current) {
      window.clearTimeout(menuCloseTimerRef.current);
      menuCloseTimerRef.current = null;
    }
    setOpenMenu(menu);
  }, []);

  const scheduleCloseHoverMenu = useCallback(() => {
    if (menuCloseTimerRef.current) window.clearTimeout(menuCloseTimerRef.current);
    menuCloseTimerRef.current = window.setTimeout(() => {
      setOpenMenu(null);
      setShowSeasonDropdown(false);
      menuCloseTimerRef.current = null;
    }, 170);
  }, []);

  const hasMultipleSeasons = Boolean(seasons && seasons.length > 1);

  // Compute Next Episode from seasons array
  const nextEpisodeData = useMemo(() => {
    if (!isSeries || !seasons || seasons.length === 0) return null;
    const sNum = currentSeasonNumber || seasons[0].seasonNumber || 1;
    const sIdx = seasons.findIndex((s) => s.seasonNumber === sNum);
    const activeSeason = sIdx >= 0 ? seasons[sIdx] : seasons[0];
    if (!activeSeason || !activeSeason.episodes.length) return null;

    const epIdx = activeSeason.episodes.findIndex(
      (e) =>
        (currentEpisodeId && e.id === currentEpisodeId) ||
        (currentEpisodeNumber !== undefined && e.episodeNumber === currentEpisodeNumber)
    );
    if (epIdx >= 0 && epIdx < activeSeason.episodes.length - 1) {
      return {
        seasonNumber: activeSeason.seasonNumber,
        episode: activeSeason.episodes[epIdx + 1]
      };
    }
    const nextSeasonIdx = sIdx >= 0 ? sIdx + 1 : 1;
    if (nextSeasonIdx < seasons.length && seasons[nextSeasonIdx].episodes.length > 0) {
      return {
        seasonNumber: seasons[nextSeasonIdx].seasonNumber,
        episode: seasons[nextSeasonIdx].episodes[0]
      };
    }
    return null;
  }, [isSeries, seasons, currentSeasonNumber, currentEpisodeNumber, currentEpisodeId]);

  // Season/Episode tag for header/loading/bottom-center: if ONLY 1 season, show ONLY "E1"; if >1 seasons, show "S1 E1"
  const seasonEpisodeTag = useMemo(() => {
    if (currentEpisodeNumber !== undefined) {
      if (hasMultipleSeasons && currentSeasonNumber !== undefined) {
        return `S${currentSeasonNumber} E${currentEpisodeNumber}`;
      }
      return `E${currentEpisodeNumber}`;
    }
    const raw = episodeSubtitle || subtitle || '';
    const match = raw.match(/S(\d+)\s*[:·-]?\s*E(\d+)/i);
    if (match) {
      return hasMultipleSeasons ? `S${match[1]} E${match[2]}` : `E${match[2]}`;
    }
    const epOnly = raw.match(/\bE(\d+)\b/i);
    if (epOnly) return `E${epOnly[1]}`;
    return '';
  }, [currentSeasonNumber, currentEpisodeNumber, episodeSubtitle, subtitle, hasMultipleSeasons]);

  // Auto-scroll Episodes drawer so 1 full card above (desktop) or 1 full card before (mobile) Now Playing is shown cleanly without clipped edges
  useEffect(() => {
    if (openMenu !== 'episodes') return;
    if (currentSeasonNumber && selectedSeasonNum !== currentSeasonNumber) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        const container = episodesListRef.current;
        if (!container) return;
        const activeEl = container.querySelector('[data-playing-episode="true"]') as HTMLElement | null;
        if (activeEl) {
          const targetEl = (activeEl.previousElementSibling as HTMLElement | null) || activeEl;
          const containerRect = container.getBoundingClientRect();
          const targetRect = targetEl.getBoundingClientRect();
          if (isMobilePlayer) {
            const deltaX = targetRect.left - containerRect.left;
            container.scrollLeft = Math.max(0, container.scrollLeft + deltaX);
          } else {
            const deltaY = targetRect.top - containerRect.top;
            container.scrollTop = Math.max(0, container.scrollTop + deltaY);
          }
        }
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [openMenu, selectedSeasonNum, currentSeasonNumber, currentEpisodeNumber, currentEpisodeId, isMobilePlayer]);

  const triggerAnimatedClose = useCallback(
    (skipHistoryBack = false) => {
      if (isClosingRef.current) return;
      isClosingRef.current = true;
      setIsClosing(true);
      try {
        if (document.pictureInPictureElement) {
          document.exitPictureInPicture?.().catch(() => {});
        }
      } catch {}
      try {
        if (videoRef.current && !videoRef.current.paused) {
          videoRef.current.pause();
        }
      } catch {}
      closeTimerRef.current = window.setTimeout(() => {
        if (isMobilePlayer) {
          exitMobileImmersiveLandscape();
        } else {
          if (document.fullscreenElement) {
            document.exitFullscreen?.().catch(() => {});
            setIsFullscreen(false);
          }
          unlockDeviceOrientation();
        }
        onCloseRef.current?.(skipHistoryBack);
      }, 265);
    },
    [isMobilePlayer]
  );

  const triggerAnimatedCloseRef = useRef(triggerAnimatedClose);
  useEffect(() => {
    triggerAnimatedCloseRef.current = triggerAnimatedClose;
  }, [triggerAnimatedClose]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
      if (holdSpeedTimerRef.current) window.clearTimeout(holdSpeedTimerRef.current);
      if (spaceHoldTimerRef.current) window.clearTimeout(spaceHoldTimerRef.current);
      if (speedFeedbackTimerRef.current) window.clearTimeout(speedFeedbackTimerRef.current);
      if (sideSkipTimerRef.current) window.clearTimeout(sideSkipTimerRef.current);
      if (sideSkipFadeTimerRef.current) window.clearTimeout(sideSkipFadeTimerRef.current);
      if (centerIconTimerRef.current) window.clearTimeout(centerIconTimerRef.current);
      if (centerIconFadeTimerRef.current) window.clearTimeout(centerIconFadeTimerRef.current);
      if (pauseStayTimerRef.current) window.clearTimeout(pauseStayTimerRef.current);
      if (hideControlsTimer.current) window.clearTimeout(hideControlsTimer.current);
      if (upNextRafRef.current) cancelAnimationFrame(upNextRafRef.current);
    };
  }, []);

  useEffect(() => {
    const onSystemBack = (e: Event) => {
      e.preventDefault();
      triggerAnimatedCloseRef.current(true);
    };
    window.addEventListener('dizi-player-system-back', onSystemBack);
    return () => window.removeEventListener('dizi-player-system-back', onSystemBack);
  }, []);

  // Parsed Admin Skip Timer & Next Episode Appear Time
  const skipStartSec = useMemo(() => parseTimeInputToSeconds(skipStartTime), [skipStartTime]);
  const skipEndSec = useMemo(() => parseTimeInputToSeconds(skipEndTime), [skipEndTime]);
  const skipToSec = useMemo(() => {
    const explicit = parseTimeInputToSeconds(skipToTime);
    if (explicit !== null) return explicit;
    return skipEndSec;
  }, [skipToTime, skipEndSec]);
  const nextEpAppearSec = useMemo(
    () => parseTimeInputToSeconds(nextEpisodeAppearTime),
    [nextEpisodeAppearTime]
  );
  const nextEpAppearSecRef = useRef<number | null>(nextEpAppearSec);
  useEffect(() => {
    nextEpAppearSecRef.current = nextEpAppearSec;
  }, [nextEpAppearSec]);
  const hasNextEpisodeRef = useRef<boolean>(Boolean(nextEpisodeData));
  useEffect(() => {
    hasNextEpisodeRef.current = Boolean(nextEpisodeData);
  }, [nextEpisodeData]);

  // Reset episode-end / skip / backdrop states when switching video
  useEffect(() => {
    setSkipDismissed(false);
    setRenderSkipButton(false);
    setSkipEntered(false);
    isUpNextActiveRef.current = false;
    setIsUpNextActive(false);
    setUpNextCancelledByCross(false);
    setMobileEndOverlayDismissed(false);
    setUpNextFillProgress(0);
    hasVideoEndedRef.current = false;
    setHasVideoEnded(false);
    setMoreInfoBackdropError(false);
    setShowPausedOverlay(false);
    setOpenMenu(null);
    setShowSeasonDropdown(false);
    if (suppressControlsOnStartRef.current) {
      setShowControls(false);
    }
  }, [videoUrl]);

  const showCenterIcon = useCallback((type: CenterIconType) => {
    if (centerIconTimerRef.current) window.clearTimeout(centerIconTimerRef.current);
    if (centerIconFadeTimerRef.current) window.clearTimeout(centerIconFadeTimerRef.current);
    setCenterIcon(type);
    setIsCenterIconVisible(false);
    requestAnimationFrame(() => {
      setIsCenterIconVisible(true);
    });
    centerIconFadeTimerRef.current = window.setTimeout(() => {
      setIsCenterIconVisible(false);
      centerIconFadeTimerRef.current = null;
    }, 340);
    centerIconTimerRef.current = window.setTimeout(() => {
      setCenterIcon(null);
      centerIconTimerRef.current = null;
    }, 560);
  }, []);

  const showSideSkipIcon = useCallback((type: SideSkipIconType) => {
    if (sideSkipTimerRef.current) window.clearTimeout(sideSkipTimerRef.current);
    if (sideSkipFadeTimerRef.current) window.clearTimeout(sideSkipFadeTimerRef.current);
    setSideSkipIcon(type);
    setIsSideSkipVisible(false);
    requestAnimationFrame(() => {
      setIsSideSkipVisible(true);
    });
    sideSkipFadeTimerRef.current = window.setTimeout(() => {
      setIsSideSkipVisible(false);
      sideSkipFadeTimerRef.current = null;
    }, 360);
    sideSkipTimerRef.current = window.setTimeout(() => {
      setSideSkipIcon(null);
      sideSkipTimerRef.current = null;
    }, 580);
  }, []);

  // Controls auto-hide logic (reliable across desktop & mobile!)
  const scheduleAutoHideControls = useCallback(
    (overrideDelayMs?: number) => {
      if (hideControlsTimer.current) {
        window.clearTimeout(hideControlsTimer.current);
        hideControlsTimer.current = null;
      }
      if (isDraggingRef.current || openMenu !== null) return;
      if (!isMobilePlayer && isPointerOverControlsRef.current) return;
      const delayMs = overrideDelayMs ?? (isMobilePlayer ? 2400 : isFullscreen ? 2600 : 2000);
      hideControlsTimer.current = window.setTimeout(() => {
        if (
          !isDraggingRef.current &&
          (isMobilePlayer || !isPointerOverControlsRef.current)
        ) {
          setShowControls(false);
          setOpenMenu(null);
          setShowSeasonDropdown(false);
        }
        hideControlsTimer.current = null;
      }, delayMs);
    },
    [isMobilePlayer, isFullscreen, openMenu]
  );

  // Automatically start hiding controls whenever playback starts, loading finishes, or menus close
  useEffect(() => {
    if (isInitialLoading || isUpNextActive || hasVideoEnded) return;
    if (isPlaying && openMenu === null && !isDraggingSeek) {
      scheduleAutoHideControls();
    } else if (openMenu !== null) {
      if (hideControlsTimer.current) {
        window.clearTimeout(hideControlsTimer.current);
        hideControlsTimer.current = null;
      }
    }
  }, [isPlaying, isInitialLoading, openMenu, isDraggingSeek, isUpNextActive, hasVideoEnded, scheduleAutoHideControls]);

  // Paint latest decoded preview video frame onto backing canvas so old frame stays visible (dimmed) during scrub seeks
  const drawPreviewFrameToCanvas = useCallback(() => {
    const pv = previewVideoRef.current;
    const canvas = previewCanvasRef.current;
    if (!pv || !canvas || pv.videoWidth <= 0 || pv.videoHeight <= 0) return;
    if (canvas.width !== pv.videoWidth || canvas.height !== pv.videoHeight) {
      canvas.width = pv.videoWidth;
      canvas.height = pv.videoHeight;
    }
    const ctx = canvas.getContext('2d');
    if (ctx) {
      try {
        ctx.drawImage(pv, 0, 0, canvas.width, canvas.height);
        setHasPreviewFrame(true);
        setIsPreviewSeeking(false);
      } catch {
        setHasPreviewFrame(true);
        setIsPreviewSeeking(false);
      }
    }
  }, []);

  const seekPreviewToTime = useCallback((targetTime: number) => {
    const pv = previewVideoRef.current;
    if (!pv || !isFinite(targetTime) || targetTime < 0) return;
    if (Math.abs(targetTime - lastPreviewTargetRef.current) < 0.25) return;
    lastPreviewTargetRef.current = targetTime;
    setIsPreviewSeeking(true);
    try {
      pv.currentTime = targetTime;
    } catch {}
  }, []);

  // Update visual drag position ONLY while dragging; commit real video seek ONLY on release
  const resolveBarRatioFromPointer = useCallback(
    (rect: DOMRect, clientX: number, clientY: number) => {
      if (isCssRotatedLandscape) {
        return Math.max(0, Math.min(1, (clientY - rect.top) / (rect.height || 1)));
      }
      return Math.max(0, Math.min(1, (clientX - rect.left) / (rect.width || 1)));
    },
    [isCssRotatedLandscape]
  );

  const updateDragPreviewFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      if (!progressBarRef.current) return;
      const rect = progressBarRef.current.getBoundingClientRect();
      const pos = resolveBarRatioFromPointer(rect, clientX, clientY);
      const targetTime = pos * (duration || 0);
      dragTimeRef.current = targetTime;
      setDragProgress(pos);
      setHoverProgress(pos);
      setHoverTime(targetTime);
      seekPreviewToTime(targetTime);
    },
    [duration, seekPreviewToTime, resolveBarRatioFromPointer]
  );

  useEffect(() => {
    const commitDragSeek = () => {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      setIsDraggingSeek(false);
      setHoverProgress(null);
      setHasPreviewFrame(false);
      lastPreviewTargetRef.current = -1;
      const target = dragTimeRef.current;
      if (videoRef.current && isFinite(target)) {
        try {
          videoRef.current.currentTime = target;
          setCurrentTime(target);
        } catch {}
      }
      scheduleAutoHideControls();
    };

    const handleWindowMouseMove = (e: MouseEvent) => {
      if (isDraggingRef.current) {
        updateDragPreviewFromPointer(e.clientX, e.clientY);
      }
    };

    const handleWindowTouchMove = (e: TouchEvent) => {
      if (isDraggingRef.current && e.touches[0]) {
        updateDragPreviewFromPointer(e.touches[0].clientX, e.touches[0].clientY);
      }
    };

    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', commitDragSeek);
    window.addEventListener('touchmove', handleWindowTouchMove);
    window.addEventListener('touchend', commitDragSeek);
    window.addEventListener('touchcancel', commitDragSeek);

    return () => {
      window.removeEventListener('mousemove', handleWindowMouseMove);
      window.removeEventListener('mouseup', commitDragSeek);
      window.removeEventListener('touchmove', handleWindowTouchMove);
      window.removeEventListener('touchend', commitDragSeek);
      window.removeEventListener('touchcancel', commitDragSeek);
    };
  }, [updateDragPreviewFromPointer, scheduleAutoHideControls]);

  // Attach main video stream
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoUrl) return;

    setIsInitialLoading(true);
    setHasPreviewFrame(false);
    setAvailableQualities([]);
    setSelectedLevelIndex(-1);
    setAudioTracks([]);
    setSelectedAudioTrackId(0);
    setAvailableSubtitleTracks([]);
    setSelectedSubtitleTrackId(null);

    const syncSubtitleTracks = () => {
      const { tracks, activeId } = collectVideoSubtitleTracks(video);
      setAvailableSubtitleTracks(tracks);
      setSelectedSubtitleTrackId(activeId);
    };

    const cleanup = attachHlsVideo(video, videoUrl, {
      autoPlay,
      muted: isMuted,
      onLevelsLoaded: (levels) => {
        setAvailableQualities(levels);
        if (levels.length === 1) {
          setSelectedLevelIndex(levels[0].levelIndex);
        } else {
          setSelectedLevelIndex(-1);
        }
      },
      onAudioTracksLoaded: (tracks, currentId) => {
        setAudioTracks(tracks);
        if (currentId >= 0) setSelectedAudioTrackId(currentId);
      },
      onSubtitleTracksLoaded: (tracks, currentId) => {
        setAvailableSubtitleTracks(tracks);
        setSelectedSubtitleTrackId(currentId);
      }
    });

    const stripVttCueTags = (raw: string): string =>
      raw
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/?[^>]+(>|$)/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&nbsp;/g, ' ')
        .trim();

    const syncActiveCueLines = () => {
      const textTracks = video.textTracks;
      const lines: string[] = [];
      if (textTracks && textTracks.length > 0) {
        for (let i = 0; i < textTracks.length; i++) {
          const track = textTracks[i];
          if (
            (track.kind === 'subtitles' || track.kind === 'captions') &&
            (track.mode === 'showing' || track.mode === 'hidden') &&
            track.activeCues &&
            track.activeCues.length > 0
          ) {
            for (let c = 0; c < track.activeCues.length; c++) {
              const cueText = stripVttCueTags(String((track.activeCues[c] as any).text || ''));
              if (cueText) lines.push(cueText);
            }
          }
        }
      }
      const nextKey = lines.join('\u0000');
      if (nextKey !== activeSubtitleCueKeyRef.current) {
        activeSubtitleCueKeyRef.current = nextKey;
        setActiveSubtitleCues(lines);
      }
    };

    const boundTracks = new Set<TextTrack>();
    const bindTrackCueListeners = () => {
      const textTracks = video.textTracks;
      if (!textTracks) return;
      for (let i = 0; i < textTracks.length; i++) {
        const track = textTracks[i];
        if (!boundTracks.has(track)) {
          boundTracks.add(track);
          track.addEventListener('cuechange', syncActiveCueLines);
        }
      }
      syncActiveCueLines();
    };

    const handleTextTrackChange = () => {
      syncSubtitleTracks();
      bindTrackCueListeners();
    };

    const textTracksList = video.textTracks;
    video.addEventListener('loadedmetadata', syncSubtitleTracks);
    video.addEventListener('timeupdate', syncActiveCueLines);
    video.addEventListener('seeked', syncActiveCueLines);
    textTracksList?.addEventListener?.('addtrack', handleTextTrackChange);
    textTracksList?.addEventListener?.('removetrack', handleTextTrackChange);
    textTracksList?.addEventListener?.('change', handleTextTrackChange);
    syncCuesFromVideoRef.current = bindTrackCueListeners;
    syncSubtitleTracks();
    bindTrackCueListeners();

    return () => {
      syncCuesFromVideoRef.current = () => {};
      video.removeEventListener('loadedmetadata', syncSubtitleTracks);
      video.removeEventListener('timeupdate', syncActiveCueLines);
      video.removeEventListener('seeked', syncActiveCueLines);
      textTracksList?.removeEventListener?.('addtrack', handleTextTrackChange);
      textTracksList?.removeEventListener?.('removetrack', handleTextTrackChange);
      textTracksList?.removeEventListener?.('change', handleTextTrackChange);
      boundTracks.forEach((track) => {
        track.removeEventListener('cuechange', syncActiveCueLines);
      });
      activeSubtitleCueKeyRef.current = '';
      setActiveSubtitleCues([]);
      if (cleanup) cleanup();
    };
  }, [videoUrl, autoPlay, externalSubtitleTracks]);

  // Persistent hidden preview video attached once per videoUrl
  useEffect(() => {
    const pv = previewVideoRef.current;
    if (!pv || !videoUrl) return;
    lastPreviewTargetRef.current = -1;
    setHasPreviewFrame(false);
    setIsPreviewSeeking(false);

    const cleanup = attachHlsVideo(pv, videoUrl, {
      autoPlay: false,
      muted: true
    });

    const onPreviewFrameReady = () => {
      drawPreviewFrameToCanvas();
    };

    pv.addEventListener('loadeddata', onPreviewFrameReady);
    pv.addEventListener('seeked', onPreviewFrameReady);

    return () => {
      pv.removeEventListener('loadeddata', onPreviewFrameReady);
      pv.removeEventListener('seeked', onPreviewFrameReady);
      if (cleanup) cleanup();
    };
  }, [videoUrl, drawPreviewFrameToCanvas]);

  // Main video lifecycle & events
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const updateBufferedRange = () => {
      if (!video.duration) return;
      const cur = video.currentTime;
      let forwardBuffered = 0;
      for (let i = 0; i < video.buffered.length; i++) {
        if (video.buffered.start(i) <= cur && cur <= video.buffered.end(i)) {
          forwardBuffered = video.buffered.end(i);
          break;
        } else if (video.buffered.end(i) > forwardBuffered) {
          forwardBuffered = video.buffered.end(i);
        }
      }
      setBufferedProgress(Math.min(1, Math.max(0, forwardBuffered / video.duration)));

      const bufferAhead = forwardBuffered - cur;
      if (bufferAhead >= 3.5 || forwardBuffered >= video.duration - 0.5) {
        setIsBuffering(false);
      }
    };

    const hasSeekedInitialRef = { current: false };
    const hasConfirmedPlaybackRef = { current: false };
    const openedAtMs = Date.now();

    const handleTimeUpdate = () => {
      const cur = video.currentTime;
      const dur = video.duration || 0;
      if (!isDraggingRef.current) {
        setCurrentTime(cur);
      }
      const initTime = initialCurrentTimeRef.current;
      const isPreSeekZero =
        initTime > 5 && !hasSeekedInitialRef.current && cur <= 2;
      if (
        !isPreSeekZero &&
        (Math.abs(cur - initTime) >= 2 ||
          (Date.now() - openedAtMs >= 2000 && cur > 3))
      ) {
        hasConfirmedPlaybackRef.current = true;
      }
      if (hasConfirmedPlaybackRef.current && onProgressUpdateRef.current && dur) {
        onProgressUpdateRef.current(cur, dur);
      }
      updateBufferedRange();

      // Trigger Up Next episode-end overlay at admin-configured time or near episode end
      if (hasNextEpisodeRef.current && dur > 0) {
        const customTrigger = nextEpAppearSecRef.current;
        const triggerThreshold =
          customTrigger !== null
            ? customTrigger
            : dur > 9
            ? Math.max(0, dur - 8)
            : Number.POSITIVE_INFINITY;
        if (cur >= triggerThreshold && !isUpNextActiveRef.current) {
          isUpNextActiveRef.current = true;
          setIsUpNextActive(true);
          setMobileEndOverlayDismissed(false);
          setOpenMenu(null);
          setShowSeasonDropdown(false);
          setShowControls(false);
          setShowPausedOverlay(false);
        } else if (cur < triggerThreshold - 1.5 && isUpNextActiveRef.current && !hasVideoEndedRef.current) {
          isUpNextActiveRef.current = false;
          setIsUpNextActive(false);
          setUpNextCancelledByCross(false);
          setMobileEndOverlayDismissed(false);
          setUpNextFillProgress(0);
        }
      }
    };

    const handleLoadedMetadata = () => {
      setDuration(video.duration || 0);
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        const ratio = video.videoWidth / video.videoHeight;
        if (isFinite(ratio) && ratio > 0.3 && ratio < 4.5) {
          setVideoAspectRatio(ratio);
        }
      }
      const initTime = initialCurrentTimeRef.current;
      if (initTime > 0 && !hasSeekedInitialRef.current) {
        hasSeekedInitialRef.current = true;
        try {
          video.currentTime = initTime;
        } catch {}
      }
      updateBufferedRange();
    };

    const handleLoadedData = () => {
      setIsInitialLoading(false);
      if (suppressControlsOnStartRef.current) {
        setShowControls(false);
      }
    };

    const handleProgress = () => {
      updateBufferedRange();
    };

    const handleWaiting = () => {
      setIsBuffering(true);
    };

    const handleCanPlayThrough = () => {
      setIsBuffering(false);
      setIsInitialLoading(false);
    };

    const handlePlaying = () => {
      setIsBuffering(false);
      setIsInitialLoading(false);
      setIsPlaying(true);
      setHasVideoEnded(false);
      hasVideoEndedRef.current = false;
      if (suppressControlsOnStartRef.current) {
        setShowControls(false);
      }
      if (pauseStayTimerRef.current) {
        window.clearTimeout(pauseStayTimerRef.current);
        pauseStayTimerRef.current = null;
      }
      setShowPausedOverlay(false);
    };

    const handlePause = () => {
      setIsPlaying(false);
      if (video.ended || hasVideoEndedRef.current || isUpNextActiveRef.current) return;
      if (pauseStayTimerRef.current) window.clearTimeout(pauseStayTimerRef.current);
      pauseStayTimerRef.current = window.setTimeout(() => {
        if (!hasVideoEndedRef.current && !isUpNextActiveRef.current) {
          setShowPausedOverlay(true);
        }
      }, 7000);
    };

    const handleEnded = () => {
      setIsPlaying(false);
      setShowPausedOverlay(false);
      setOpenMenu(null);
      setShowSeasonDropdown(false);
      setShowControls(false);
      setHasVideoEnded(true);
      hasVideoEndedRef.current = true;
      // Never auto-advance to next episode after video ends; cancel countdown & freeze Play Next at 100%
      if (upNextRafRef.current) {
        cancelAnimationFrame(upNextRafRef.current);
        upNextRafRef.current = null;
      }
      setUpNextCancelledByCross(true);
      setUpNextFillProgress(100);
      setMobileEndOverlayDismissed(false);
      if (hasNextEpisodeRef.current) {
        isUpNextActiveRef.current = true;
        setIsUpNextActive(true);
      }
      hasConfirmedPlaybackRef.current = true;
      if (onProgressUpdateRef.current && video.duration > 0) {
        onProgressUpdateRef.current(video.duration, video.duration);
      }
      if (onEndedRef.current) onEndedRef.current();
    };

    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('progress', handleProgress);
    video.addEventListener('canplaythrough', handleCanPlayThrough);
    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    video.addEventListener('loadeddata', handleLoadedData);
    video.addEventListener('waiting', handleWaiting);
    video.addEventListener('playing', handlePlaying);
    video.addEventListener('pause', handlePause);
    video.addEventListener('ended', handleEnded);

    return () => {
      try {
        if (hasConfirmedPlaybackRef.current && onProgressUpdateRef.current && video.duration > 0) {
          onProgressUpdateRef.current(video.currentTime, video.duration);
        }
      } catch {}
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('progress', handleProgress);
      video.removeEventListener('canplaythrough', handleCanPlayThrough);
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('loadeddata', handleLoadedData);
      video.removeEventListener('waiting', handleWaiting);
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('ended', handleEnded);
    };
  }, [videoUrl]);

  useEffect(() => {
    acquireScrollLock();
    const prevScrollbarGutter = document.documentElement.style.scrollbarGutter;
    document.documentElement.style.scrollbarGutter = 'auto';
    return () => {
      releaseScrollLock();
      document.documentElement.style.scrollbarGutter = prevScrollbarGutter;
    };
  }, []);

  const togglePlay = useCallback(() => {
    if (!videoRef.current) return;
    if (isMobilePlayer && openMenu !== null) {
      setOpenMenu(null);
      setShowSeasonDropdown(false);
    }
    if (isPlaying) {
      videoRef.current.pause();
      showCenterIcon('pause');
    } else {
      videoRef.current.play().catch(() => {});
      showCenterIcon('play');
      scheduleAutoHideControls();
    }
  }, [isPlaying, isMobilePlayer, openMenu, showCenterIcon, scheduleAutoHideControls]);

  const handleSkip = useCallback(
    (seconds: number) => {
      if (!videoRef.current) return;
      const target = Math.max(0, Math.min(duration, videoRef.current.currentTime + seconds));
      videoRef.current.currentTime = target;
      setCurrentTime(target);
      triggerHaptic(10);
      showSideSkipIcon(seconds < 0 ? 'rewind' : 'forward');
    },
    [duration, showSideSkipIcon]
  );

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const currentlyMuted = isMuted || video.muted;
    const nextMuted = !currentlyMuted;
    setIsMuted(nextMuted);
    video.muted = nextMuted;
    if (!nextMuted && (volume <= 0 || video.volume <= 0)) {
      const restored = lastNonZeroVolumeRef.current > 0 ? lastNonZeroVolumeRef.current : 0.85;
      setVolume(restored);
      video.volume = restored;
    }
    if (!isMobilePlayer) {
      showCenterIcon(nextMuted ? 'volume-mute' : 'volume');
    }
  }, [isMuted, volume, showCenterIcon, isMobilePlayer]);

  const toggleFullscreen = useCallback(async () => {
    if (isMobilePlayer || !containerRef.current) return;
    if (!document.fullscreenElement) {
      try {
        await containerRef.current.requestFullscreen?.();
        setIsFullscreen(true);
      } catch {}
    } else {
      try {
        await document.exitFullscreen?.();
      } catch {}
      setIsFullscreen(false);
    }
  }, [isMobilePlayer]);

  // Mobile ALWAYS opens in fullscreen + hidden status bar + landscape orientation; hardware Back out of fullscreen exits directly to previous page
  useEffect(() => {
    const mobile = isMobileDevice();
    if (mobile) {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        hadNativeFullscreenRef.current = true;
      }
      enterMobileImmersiveLandscape(document.documentElement, true);
    }

    const handleFullscreenChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const active = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      setIsFullscreen(active);
      if (active) {
        hadNativeFullscreenRef.current = true;
      }
      if (active && mobile) {
        lockDeviceLandscape(null, false).catch(() => {});
      } else if (!active && mobile && hadNativeFullscreenRef.current && !isClosingRef.current) {
        triggerAnimatedCloseRef.current(false);
      } else if (!active && !mobile) {
        unlockDeviceOrientation();
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange as EventListener);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange as EventListener);
      if (mobile) {
        exitMobileImmersiveLandscape();
      } else {
        unlockDeviceOrientation();
      }
    };
  }, []);

  // Re-assert mobile fullscreen + landscape + hidden status bar on first user touch if browser deferred it on mount
  const ensureMobileImmersiveOnGesture = useCallback(() => {
    if (!isMobilePlayer) return;
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    if (!doc.fullscreenElement && !doc.webkitFullscreenElement) {
      enterMobileImmersiveLandscape(document.documentElement, true);
    }
  }, [isMobilePlayer]);

  // Screen Wake Lock API
  useEffect(() => {
    const releaseWakeLock = async () => {
      if (wakeLockRef.current) {
        try {
          await wakeLockRef.current.release();
        } catch {}
        wakeLockRef.current = null;
      }
    };

    const requestWakeLock = async () => {
      try {
        if (
          typeof navigator !== 'undefined' &&
          'wakeLock' in navigator &&
          document.visibilityState === 'visible'
        ) {
          if (!wakeLockRef.current) {
            wakeLockRef.current = await (navigator as any).wakeLock.request('screen');
            wakeLockRef.current?.addEventListener?.('release', () => {
              wakeLockRef.current = null;
            });
          }
        }
      } catch {}
    };

    if (isPlaying) {
      requestWakeLock();
    } else {
      releaseWakeLock();
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isPlaying) {
        requestWakeLock();
      } else if (document.visibilityState !== 'visible') {
        releaseWakeLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      releaseWakeLock();
    };
  }, [isPlaying]);

  // Picture-in-Picture support
  useEffect(() => {
    const video = videoRef.current;
    const supported =
      typeof document !== 'undefined' &&
      Boolean((document as any).pictureInPictureEnabled) &&
      Boolean(video && typeof (video as any).requestPictureInPicture === 'function');
    setIsPiPSupported(supported);

    if (!video) return;
    const onEnterPiP = () => setIsInPiP(true);
    const onLeavePiP = () => setIsInPiP(false);
    video.addEventListener('enterpictureinpicture', onEnterPiP);
    video.addEventListener('leavepictureinpicture', onLeavePiP);
    return () => {
      video.removeEventListener('enterpictureinpicture', onEnterPiP);
      video.removeEventListener('leavepictureinpicture', onLeavePiP);
    };
  }, [videoUrl]);

  const togglePictureInPicture = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !isPiPSupported) return;
    triggerHaptic(10);
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await (video as any).requestPictureInPicture();
      }
    } catch {}
  }, [isPiPSupported]);

  // MediaSession API
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const artworkSrc = previewThumbnailUrl || '/pwa-512x512.png';

    try {
      ms.metadata = new MediaMetadata({
        title: title || 'Dizi Urdu',
        artist: seasonEpisodeTag || 'Dizi Urdu',
        album: 'Dizi Urdu',
        artwork: [
          { src: artworkSrc, sizes: '512x512', type: 'image/png' },
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }
        ]
      });
    } catch {}

    const safeAction = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {}
    };

    safeAction('play', () => videoRef.current?.play().catch(() => {}));
    safeAction('pause', () => videoRef.current?.pause());
    safeAction('seekbackward', (details) => handleSkip(-(details?.seekOffset || 10)));
    safeAction('seekforward', (details) => handleSkip(details?.seekOffset || 10));
    safeAction('seekto', (details) => {
      if (videoRef.current && typeof details?.seekTime === 'number' && isFinite(details.seekTime)) {
        videoRef.current.currentTime = details.seekTime;
        setCurrentTime(details.seekTime);
      }
    });

    return () => {
      safeAction('play', null);
      safeAction('pause', null);
      safeAction('seekbackward', null);
      safeAction('seekforward', null);
      safeAction('seekto', null);
    };
  }, [title, seasonEpisodeTag, previewThumbnailUrl, handleSkip]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
      if (typeof navigator.mediaSession.setPositionState === 'function' && duration > 0 && isFinite(duration)) {
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate: isHoldFastForward ? MAX_PLAYBACK_SPEED : playbackSpeed || 1,
          position: Math.min(duration, Math.max(0, currentTime))
        });
      }
    } catch {}
  }, [isPlaying, duration, currentTime, playbackSpeed, isHoldFastForward]);

  // Release double-click-and-hold 2x speed (also listens globally so moving pointer while holding never drops it prematurely)
  const stopHoldFastForward = useCallback(() => {
    activePointerDownRef.current = false;
    if (holdSpeedTimerRef.current) {
      window.clearTimeout(holdSpeedTimerRef.current);
      holdSpeedTimerRef.current = null;
    }
    if (isHoldFastForwardRef.current) {
      isHoldFastForwardRef.current = false;
      setIsHoldFastForward(false);
      if (videoRef.current) {
        videoRef.current.playbackRate = preHoldSpeedRef.current;
      }
    }
  }, []);

  useEffect(() => {
    const onGlobalPointerUp = () => {
      if (isHoldFastForwardRef.current || holdSpeedTimerRef.current) {
        stopHoldFastForward();
      }
    };
    window.addEventListener('pointerup', onGlobalPointerUp);
    window.addEventListener('pointercancel', onGlobalPointerUp);
    return () => {
      window.removeEventListener('pointerup', onGlobalPointerUp);
      window.removeEventListener('pointercancel', onGlobalPointerUp);
    };
  }, [stopHoldFastForward]);

  // Mobile two-finger pinch to fill screen / return to fit with haptic vibration
  const handleContainerTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      ensureMobileImmersiveOnGesture();
      if (!isMobilePlayer) return;
      if (e.touches.length === 2) {
        stopHoldFastForward();
        if (singleTapTimerRef.current) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchStateRef.current = {
          active: true,
          startDist: Math.hypot(dx, dy) || 1,
          handled: false
        };
      }
    },
    [isMobilePlayer, ensureMobileImmersiveOnGesture, stopHoldFastForward]
  );

  const handleContainerTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (!isMobilePlayer || !pinchStateRef.current.active || e.touches.length !== 2) return;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const ratio = dist / (pinchStateRef.current.startDist || 1);

      if (!pinchStateRef.current.handled) {
        if (ratio > 1.15 && !mobileVideoFill) {
          pinchStateRef.current.handled = true;
          setMobileVideoFill(true);
          triggerHaptic(20);
        } else if (ratio < 0.85 && mobileVideoFill) {
          pinchStateRef.current.handled = true;
          setMobileVideoFill(false);
          triggerHaptic(20);
        }
      }
    },
    [isMobilePlayer, mobileVideoFill]
  );

  const handleContainerTouchEnd = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2 && pinchStateRef.current.active) {
      pinchStateRef.current.active = false;
      pinchStateRef.current.handled = false;
    }
  }, []);

  // Video Surface Gestures (works identically even when controls are hidden!):
  // - 1-tap & hold anywhere on video (>= 250ms): 2x fast-forward while held with persistent top "2x ⏩" label
  // - Double-tap Left (<32%): rewind 10s
  // - Double-tap Right (>68%): forward 10s
  // - Double-tap Center (32%-68%): fullscreen toggle (desktop) / play-pause (mobile)
  // - Single quick tap: play/pause (desktop) or controls toggle (mobile)
  const handleSurfacePointerDown = useCallback(
    (e: React.PointerEvent<HTMLVideoElement>) => {
      ensureMobileImmersiveOnGesture();
      const overlayBlockingGestures =
        isUpNextActiveRef.current && !(isMobilePlayer && mobileEndOverlayDismissed);
      if (overlayBlockingGestures || (hasVideoEndedRef.current && !(isMobilePlayer && mobileEndOverlayDismissed))) return;
      if (pinchStateRef.current.active) return;
      if (!e.isPrimary) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      activePointerDownRef.current = true;
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = isCssRotatedLandscape
        ? (e.clientY - rect.top) / (rect.height || 1)
        : (e.clientX - rect.left) / (rect.width || 1);
      const leftEdge = isMobilePlayer ? 0.35 : 0.28;
      const rightEdge = isMobilePlayer ? 0.65 : 0.72;
      const side: 'left' | 'right' | 'center' = relX < leftEdge ? 'left' : relX > rightEdge ? 'right' : 'center';
      pointerStartRef.current = { x: e.clientX, y: e.clientY, side };

      if (holdSpeedTimerRef.current) {
        window.clearTimeout(holdSpeedTimerRef.current);
      }
      holdSpeedTimerRef.current = window.setTimeout(() => {
        holdSpeedTimerRef.current = null;
        if (!activePointerDownRef.current || pinchStateRef.current.active) return;
        if (singleTapTimerRef.current) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastSurfaceTapRef.current = { time: 0, side: 'center' };
        lastSkipStreakRef.current = { time: 0, side: null };
        isHoldFastForwardRef.current = true;
        preHoldSpeedRef.current = playbackSpeed;
        setIsHoldFastForward(true);
        if (videoRef.current) {
          videoRef.current.playbackRate = MAX_PLAYBACK_SPEED;
          if (videoRef.current.paused) {
            videoRef.current.play().catch(() => {});
          }
        }
        triggerHaptic(12);
      }, 250);
    },
    [playbackSpeed, ensureMobileImmersiveOnGesture, isCssRotatedLandscape, isMobilePlayer, mobileEndOverlayDismissed]
  );

  const handleSurfacePointerUp = useCallback(
    (e: React.PointerEvent<HTMLVideoElement>) => {
      const overlayBlockingGestures =
        isUpNextActiveRef.current && !(isMobilePlayer && mobileEndOverlayDismissed);
      if (overlayBlockingGestures || (hasVideoEndedRef.current && !(isMobilePlayer && mobileEndOverlayDismissed))) return;
      if (!e.isPrimary) return;
      suppressControlsOnStartRef.current = false;

      const wasHoldActive = isHoldFastForwardRef.current;
      stopHoldFastForward();
      if (pinchStateRef.current.active) return;
      if (wasHoldActive) {
        lastSurfaceTapRef.current = { time: 0, side: 'center' };
        return;
      }

      const start = pointerStartRef.current;
      const movedDist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
      if (movedDist > 28) {
        lastSurfaceTapRef.current = { time: 0, side: 'center' };
        return;
      }

      // If any menu (including mobile episodes) is open, tapping video closes it cleanly
      if (openMenu !== null) {
        setOpenMenu(null);
        setShowSeasonDropdown(false);
        lastSurfaceTapRef.current = { time: 0, side: 'center' };
        return;
      }

      const side = start.side;
      const now = Date.now();

      // Continuous triple/quadruple tap streak right after a side double-tap skip
      if (
        (side === 'left' || side === 'right') &&
        lastSkipStreakRef.current.side === side &&
        now - lastSkipStreakRef.current.time < 480
      ) {
        if (singleTapTimerRef.current) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastSurfaceTapRef.current = { time: 0, side: 'center' };
        lastSkipStreakRef.current = { time: now, side };
        handleSkip(side === 'left' ? -10 : 10);
        if (showControlsRef.current) {
          scheduleAutoHideControls();
        }
        return;
      }

      const prev = lastSurfaceTapRef.current;
      const doubleTapWindow = isMobilePlayer ? 350 : 310;
      const isDoubleTap = prev.time > 0 && now - prev.time < doubleTapWindow && prev.side === side;

      if (isDoubleTap) {
        if (singleTapTimerRef.current) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastSurfaceTapRef.current = { time: 0, side: 'center' };
        if (side === 'left') {
          lastSkipStreakRef.current = { time: now, side: 'left' };
          handleSkip(-10);
          if (showControlsRef.current) scheduleAutoHideControls();
        } else if (side === 'right') {
          lastSkipStreakRef.current = { time: now, side: 'right' };
          handleSkip(10);
          if (showControlsRef.current) scheduleAutoHideControls();
        } else {
          lastSkipStreakRef.current = { time: 0, side: null };
          if (!isMobilePlayer) {
            toggleFullscreen();
          } else {
            togglePlay();
          }
        }
        return;
      }

      // On mobile layout, when player controls are already visible, 1 tap in the center pauses/resumes immediately
      if (isMobilePlayer && showControlsRef.current && side === 'center') {
        if (singleTapTimerRef.current) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastSurfaceTapRef.current = { time: now, side: 'center' };
        lastSkipStreakRef.current = { time: 0, side: null };
        togglePlay();
        return;
      }

      lastSkipStreakRef.current = { time: 0, side: null };
      lastSurfaceTapRef.current = { time: now, side };
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = window.setTimeout(() => {
        if (!isHoldFastForwardRef.current) {
          if (isMobilePlayer) {
            setShowControls((prevVisible) => {
              const next = !prevVisible;
              if (next) scheduleAutoHideControls();
              return next;
            });
          } else {
            togglePlay();
          }
        }
        singleTapTimerRef.current = null;
      }, isMobilePlayer ? 310 : 290);
    },
    [
      stopHoldFastForward,
      handleSkip,
      toggleFullscreen,
      togglePlay,
      isMobilePlayer,
      openMenu,
      scheduleAutoHideControls,
      mobileEndOverlayDismissed
    ]
  );

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
    };
  }, []);

  const showSpeedShortcutFeedback = useCallback((speed: number) => {
    if (speedFeedbackTimerRef.current) window.clearTimeout(speedFeedbackTimerRef.current);
    setSpeedFeedbackLabel(`${speed}x`);
    speedFeedbackTimerRef.current = window.setTimeout(() => {
      setSpeedFeedbackLabel(null);
      speedFeedbackTimerRef.current = null;
    }, 950);
  }, []);

  const handleSetSpeed = useCallback((speed: number) => {
    setPlaybackSpeed(speed);
    preHoldSpeedRef.current = speed;
    if (videoRef.current && !isHoldFastForwardRef.current) {
      videoRef.current.playbackRate = speed;
    }
    setOpenMenu(null);
  }, []);

  const decreasePlaybackRate = useCallback(() => {
    const currentIdx = SPEED_OPTIONS.indexOf(playbackSpeed);
    const newIdx = currentIdx > 0 ? currentIdx - 1 : 0;
    const nextSpeed = SPEED_OPTIONS[newIdx];
    handleSetSpeed(nextSpeed);
    showSpeedShortcutFeedback(nextSpeed);
  }, [playbackSpeed, handleSetSpeed, showSpeedShortcutFeedback]);

  const increasePlaybackRate = useCallback(() => {
    const currentIdx = SPEED_OPTIONS.indexOf(playbackSpeed);
    const newIdx =
      currentIdx !== -1 && currentIdx < SPEED_OPTIONS.length - 1
        ? currentIdx + 1
        : SPEED_OPTIONS.length - 1;
    const nextSpeed = SPEED_OPTIONS[newIdx];
    handleSetSpeed(nextSpeed);
    showSpeedShortcutFeedback(nextSpeed);
  }, [playbackSpeed, handleSetSpeed, showSpeedShortcutFeedback]);

  const changeVolumeBy = useCallback(
    (delta: number) => {
      const newVol = Math.max(0, Math.min(1, Math.round((volume + delta) * 100) / 100));
      setVolume(newVol);
      if (newVol > 0) lastNonZeroVolumeRef.current = newVol;
      if (videoRef.current) videoRef.current.volume = newVol;
      if (newVol === 0) {
        setIsMuted(true);
        if (videoRef.current) videoRef.current.muted = true;
        if (!isMobilePlayer) {
          showCenterIcon('volume-mute');
        }
      } else {
        setIsMuted(false);
        if (videoRef.current) videoRef.current.muted = false;
        if (!isMobilePlayer) {
          showCenterIcon(newVol < 0.3 ? 'volume-low' : 'volume');
        }
      }
    },
    [volume, showCenterIcon, isMobilePlayer]
  );

  // Keep controls visible (only if already visible or forceShowControls=true) & reset 7s Paused screen timer on shortcuts
  const notifyShortcutActivity = useCallback(
    (forceShowControls = true) => {
      suppressControlsOnStartRef.current = false;
      setShowPausedOverlay(false);
      if (forceShowControls) {
        setShowControls(true);
      }

      if (videoRef.current?.paused && !hasVideoEndedRef.current && !isUpNextActiveRef.current) {
        if (hideControlsTimer.current) {
          window.clearTimeout(hideControlsTimer.current);
          hideControlsTimer.current = null;
        }
        if (pauseStayTimerRef.current) window.clearTimeout(pauseStayTimerRef.current);
        pauseStayTimerRef.current = window.setTimeout(() => {
          if (!hasVideoEndedRef.current && !isUpNextActiveRef.current && videoRef.current?.paused) {
            setShowPausedOverlay(true);
            setShowControls(false);
          }
        }, 7000);
      } else if (!videoRef.current?.paused && (forceShowControls || showControlsRef.current)) {
        scheduleAutoHideControls();
      }
    },
    [scheduleAutoHideControls]
  );

  // Keyboard controls (Spacebar: single tap play/pause, hold while playing -> 2x fast-forward; ignores key-repeat)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;

      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        if (e.repeat || isSpaceDownRef.current) return;
        isSpaceDownRef.current = true;
        isSpaceHoldTriggeredRef.current = false;
        notifyShortcutActivity(showControlsRef.current);

        if (videoRef.current && !videoRef.current.paused && !isUpNextActiveRef.current && !hasVideoEndedRef.current) {
          if (spaceHoldTimerRef.current) window.clearTimeout(spaceHoldTimerRef.current);
          spaceHoldTimerRef.current = window.setTimeout(() => {
            spaceHoldTimerRef.current = null;
            if (!isSpaceDownRef.current || !videoRef.current || videoRef.current.paused) return;
            isSpaceHoldTriggeredRef.current = true;
            isHoldFastForwardRef.current = true;
            preHoldSpeedRef.current = playbackSpeed;
            setIsHoldFastForward(true);
            videoRef.current.playbackRate = MAX_PLAYBACK_SPEED;
          }, 220);
        }
        return;
      }

      if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        if (e.repeat) return;
        notifyShortcutActivity(showControlsRef.current);
        togglePlay();
      } else if (e.key === 'j' || e.key === 'J' || e.key === 'ArrowLeft') {
        e.preventDefault();
        notifyShortcutActivity(showControlsRef.current);
        handleSkip(-10);
      } else if (e.key === 'l' || e.key === 'L' || e.key === 'ArrowRight') {
        e.preventDefault();
        notifyShortcutActivity(showControlsRef.current);
        handleSkip(10);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        notifyShortcutActivity(showControlsRef.current);
        changeVolumeBy(0.05);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        notifyShortcutActivity(showControlsRef.current);
        changeVolumeBy(-0.05);
      } else if (e.code === 'KeyM' || e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        if (e.repeat) return;
        notifyShortcutActivity(showControlsRef.current);
        toggleMute();
      } else if (e.code === 'KeyF' || e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        if (e.repeat) return;
        notifyShortcutActivity(showControlsRef.current);
        toggleFullscreen();
      } else if (e.key === '<' || (e.shiftKey && e.key === ',')) {
        e.preventDefault();
        notifyShortcutActivity(showControlsRef.current);
        decreasePlaybackRate();
      } else if (e.key === '>' || (e.shiftKey && e.key === '.')) {
        e.preventDefault();
        notifyShortcutActivity(showControlsRef.current);
        increasePlaybackRate();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
          setIsFullscreen(false);
        }
        if (onClose) triggerAnimatedClose(false);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.code === 'Space') {
        if (!isSpaceDownRef.current) return;
        e.preventDefault();
        if (spaceHoldTimerRef.current) {
          window.clearTimeout(spaceHoldTimerRef.current);
          spaceHoldTimerRef.current = null;
        }
        const wasSpaceHold = isSpaceHoldTriggeredRef.current;
        isSpaceDownRef.current = false;
        isSpaceHoldTriggeredRef.current = false;

        if (wasSpaceHold) {
          stopHoldFastForward();
        } else {
          togglePlay();
          notifyShortcutActivity(showControlsRef.current);
        }
      }
    };

    const handleWindowBlur = () => {
      if (spaceHoldTimerRef.current) {
        window.clearTimeout(spaceHoldTimerRef.current);
        spaceHoldTimerRef.current = null;
      }
      isSpaceDownRef.current = false;
      isSpaceHoldTriggeredRef.current = false;
      stopHoldFastForward();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [
    playbackSpeed,
    togglePlay,
    handleSkip,
    changeVolumeBy,
    toggleMute,
    toggleFullscreen,
    decreasePlaybackRate,
    increasePlaybackRate,
    onClose,
    triggerAnimatedClose,
    notifyShortcutActivity,
    stopHoldFastForward
  ]);

  const handleSelectQuality = (levelIndex: number) => {
    setSelectedLevelIndex(levelIndex);
    setOpenMenu(null);
    if (availableQualities.length > 1) {
      setIsBuffering(true);
      setHlsQuality(videoRef.current, levelIndex, () => {
        setIsBuffering(false);
      });
    }
  };

  const handleSelectAudioTrack = (trackId: number) => {
    setSelectedAudioTrackId(trackId);
    setHlsAudioTrack(videoRef.current, trackId);
  };

  const handleSelectSubtitleTrack = (trackId: string | null) => {
    setSelectedSubtitleTrackId(trackId);
    setHlsSubtitleTrack(videoRef.current, trackId);
    if (trackId === null) {
      activeSubtitleCueKeyRef.current = '';
      setActiveSubtitleCues([]);
    } else {
      syncCuesFromVideoRef.current();
      requestAnimationFrame(() => syncCuesFromVideoRef.current());
    }
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setVolume(val);
    if (val > 0) lastNonZeroVolumeRef.current = val;
    if (videoRef.current) {
      videoRef.current.volume = val;
      if (val === 0) {
        setIsMuted(true);
        videoRef.current.muted = true;
      } else if (isMuted) {
        setIsMuted(false);
        videoRef.current.muted = false;
      }
    }
  };

  const formatTime = (seconds: number) => {
    if (!isFinite(seconds) || isNaN(seconds) || seconds < 0) return '0:00';
    const totalSec = Math.floor(seconds);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) {
      return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isMobilePlayer) return;
    if (isUpNextActiveRef.current || hasVideoEndedRef.current) return;
    // Ignore tiny jitter while holding 2x speed with controls hidden
    if (isHoldFastForwardRef.current) return;
    if (e.movementX === 0 && e.movementY === 0) return;

    suppressControlsOnStartRef.current = false;
    setShowControls(true);
    setShowPausedOverlay(false);

    if (!isPointerOverControlsRef.current) {
      scheduleAutoHideControls();
    } else if (hideControlsTimer.current) {
      window.clearTimeout(hideControlsTimer.current);
    }

    if (!isPlaying) {
      if (pauseStayTimerRef.current) window.clearTimeout(pauseStayTimerRef.current);
      pauseStayTimerRef.current = window.setTimeout(() => {
        if (!hasVideoEndedRef.current && !isUpNextActiveRef.current) {
          setShowPausedOverlay(true);
        }
      }, 7000);
    }
  };

  const handleProgressMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!progressBarRef.current) return;
    const rect = progressBarRef.current.getBoundingClientRect();
    const pos = resolveBarRatioFromPointer(rect, e.clientX, e.clientY);
    const targetTime = pos * (duration || 0);
    setHoverProgress(pos);
    setHoverTime(targetTime);
    seekPreviewToTime(targetTime);
  };

  const handleProgressMouseLeave = () => {
    if (!isDraggingRef.current) {
      setHoverProgress(null);
      setHasPreviewFrame(false);
      lastPreviewTargetRef.current = -1;
    }
  };

  const effectiveProgressRatio = isDraggingSeek
    ? dragProgress
    : currentTime / (duration || 1);

  const remainingTime = Math.max(
    0,
    duration - (isDraggingSeek ? dragTimeRef.current : currentTime)
  );
  const displayRemainingTime = duration > 0 ? formatTime(remainingTime) : '0:00';

  const effectiveAudioList: BackendAudioTrack[] =
    audioTracks.length > 0 ? audioTracks : [{ id: 0, name: 'Original', lang: '' }];

  const hasMultipleQualities = availableQualities.length > 1;
  const isBottomMenuOpen =
    openMenu === 'audio' || openMenu === 'quality' || openMenu === 'speed' || openMenu === 'settings';
  const isEpisodesOpen = openMenu === 'episodes';
  const isEndOverlayActive = (isUpNextActive || hasVideoEnded) && !(isMobilePlayer && mobileEndOverlayDismissed);

  // Pixel-accurate seek preview positioning so mobile preview ALWAYS keeps clean padding at start (0:00) & end!
  const previewBoxHeight = isMobilePlayer ? 82 : 106;
  const previewBoxMaxW = isMobilePlayer ? 185 : 240;
  const previewBoxWidth = Math.min(previewBoxMaxW, previewBoxHeight * videoAspectRatio);
  const progressBarBounds = progressBarRef.current?.getBoundingClientRect();
  const progressBarRectWidth =
    (isCssRotatedLandscape ? progressBarBounds?.height : progressBarBounds?.width) ||
    Math.max(240, (isCssRotatedLandscape ? viewportDims.h : playerWidth) - 96);
  const previewEdgePad = isMobilePlayer ? 12 : 4;
  const minCenterPx = previewBoxWidth / 2 + previewEdgePad;
  const maxCenterPx = Math.max(minCenterPx, progressBarRectWidth - previewBoxWidth / 2 - previewEdgePad);
  const rawCenterPx = (hoverProgress ?? effectiveProgressRatio) * progressBarRectWidth;
  const clampedPreviewLeftPx = Math.min(maxCenterPx, Math.max(minCenterPx, rawCenterPx));

  const activeSeasonObj = useMemo(() => {
    if (!seasons || seasons.length === 0) return null;
    return seasons.find((s) => s.seasonNumber === selectedSeasonNum) || seasons[0];
  }, [seasons, selectedSeasonNum]);

  const handleTriggerNextEpisode = useCallback(
    (hideControlsOnStart = true) => {
      if (!nextEpisodeData || !onSelectEpisodeRef.current) return;
      if (upNextRafRef.current) {
        cancelAnimationFrame(upNextRafRef.current);
        upNextRafRef.current = null;
      }
      if (hideControlsOnStart) {
        suppressControlsOnStartRef.current = true;
        isPointerOverControlsRef.current = false;
        setShowControls(false);
      }
      setOpenMenu(null);
      setShowSeasonDropdown(false);
      isUpNextActiveRef.current = false;
      setIsUpNextActive(false);
      setUpNextCancelledByCross(false);
      setMobileEndOverlayDismissed(false);
      setUpNextFillProgress(0);
      setHasVideoEnded(false);
      hasVideoEndedRef.current = false;
      onSelectEpisodeRef.current(nextEpisodeData.seasonNumber, nextEpisodeData.episode);
    },
    [nextEpisodeData]
  );

  // 7-Second smooth left-to-right fill countdown when episode enters Up Next state (stops immediately on video end!)
  useEffect(() => {
    if (!isUpNextActive || !nextEpisodeData) {
      if (upNextRafRef.current) {
        cancelAnimationFrame(upNextRafRef.current);
        upNextRafRef.current = null;
      }
      return;
    }
    if (upNextCancelledByCross || hasVideoEnded) {
      if (upNextRafRef.current) {
        cancelAnimationFrame(upNextRafRef.current);
        upNextRafRef.current = null;
      }
      setUpNextFillProgress(100);
      return;
    }

    const startMs = performance.now();
    let cancelled = false;
    const step = (now: number) => {
      if (cancelled || hasVideoEndedRef.current) return;
      const elapsed = now - startMs;
      const pct = Math.min(100, (elapsed / UP_NEXT_COUNTDOWN_MS) * 100);
      setUpNextFillProgress(pct);
      if (pct >= 100) {
        if (!hasVideoEndedRef.current) {
          handleTriggerNextEpisode(true);
        }
      } else {
        upNextRafRef.current = requestAnimationFrame(step);
      }
    };
    upNextRafRef.current = requestAnimationFrame(step);

    return () => {
      cancelled = true;
      if (upNextRafRef.current) {
        cancelAnimationFrame(upNextRafRef.current);
        upNextRafRef.current = null;
      }
    };
  }, [isUpNextActive, upNextCancelledByCross, hasVideoEnded, nextEpisodeData, handleTriggerNextEpisode]);

  // Skip Intro / Recap visibility & right-edge slide-in / slide-out animation
  const isSkipButtonVisible = Boolean(
    !isInitialLoading &&
      !isEndOverlayActive &&
      !isEpisodesOpen &&
      !skipDismissed &&
      skipStartSec !== null &&
      skipEndSec !== null &&
      skipEndSec > skipStartSec &&
      currentTime >= skipStartSec &&
      currentTime <= skipEndSec
  );

  useEffect(() => {
    if (isSkipButtonVisible) {
      setRenderSkipButton(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setSkipEntered(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        if (raf2) cancelAnimationFrame(raf2);
      };
    } else if (renderSkipButton) {
      setSkipEntered(false);
      const t = window.setTimeout(() => {
        setRenderSkipButton(false);
      }, 300);
      return () => window.clearTimeout(t);
    }
  }, [isSkipButtonVisible, renderSkipButton]);

  // If user seeks back into the skip window after dismissing, allow skip button to reappear
  useEffect(() => {
    if (skipDismissed && skipStartSec !== null && currentTime < skipStartSec) {
      setSkipDismissed(false);
    }
  }, [skipDismissed, skipStartSec, currentTime]);

  const handleTriggerSkipIntro = useCallback(() => {
    if (!videoRef.current || skipToSec === null) return;
    const target = Math.max(0, Math.min(duration || skipToSec, skipToSec));
    videoRef.current.currentTime = target;
    setCurrentTime(target);
    setSkipDismissed(true);
    triggerHaptic(12);
  }, [skipToSec, duration]);

  // Resolve per-episode watch progress percentage
  const getEpisodeProgressPercent = useCallback(
    (ep: Episode, epSeason: number): number => {
      if (!watchProgress) return 0;
      const epKey = ep.id || `s${epSeason}e${ep.episodeNumber}`;
      const epProg = watchProgress.episodesProgress?.[epKey];
      if (epProg && epProg.progressPercent > 0) {
        return Math.min(100, Math.max(0, epProg.progressPercent));
      }
      if (
        (watchProgress.episodeId && watchProgress.episodeId === ep.id) ||
        (watchProgress.episodeNumber === ep.episodeNumber &&
          (watchProgress.seasonNumber || 1) === epSeason)
      ) {
        return Math.min(100, Math.max(0, watchProgress.progressPercent || 0));
      }
      return 0;
    },
    [watchProgress]
  );

  // Shared Audio/Subtitles panel JSX (frosted glass blur isolated from video compositor)
  const renderAudioSubtitlesPanel = () => (
    <div
      style={{ isolation: 'isolate' }}
      className="bg-black/55 backdrop-blur-xl border border-white/15 rounded-xl shadow-2xl p-4 sm:p-5 w-[310px] sm:w-[400px] text-xs"
    >
      <div className="grid grid-cols-2 gap-4">
        <div className="min-w-0">
          <div className="text-sm font-medium text-white px-2 pb-2.5">Audio</div>
          <div className="max-h-52 overflow-y-auto no-scrollbar space-y-1 pr-1">
            {effectiveAudioList.map((track) => {
              const isSelected = selectedAudioTrackId === track.id;
              return (
                <button
                  key={`audio-${track.id}`}
                  type="button"
                  onClick={() => handleSelectAudioTrack(track.id)}
                  className={`w-full text-left px-2 py-1.5 rounded-lg flex items-center gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'text-white font-medium bg-white/15'
                      : 'text-white/80 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <span className="w-4 flex items-center justify-center shrink-0">
                    {isSelected && <Check className="w-3.5 h-3.5 text-white stroke-[2]" />}
                  </span>
                  <span className="truncate">{track.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-w-0">
          <div className="text-sm font-medium text-white px-2 pb-2.5">Subtitles</div>
          <div className="max-h-52 overflow-y-auto no-scrollbar space-y-1 pr-1">
            <button
              type="button"
              onClick={() => handleSelectSubtitleTrack(null)}
              className={`w-full text-left px-2 py-1.5 rounded-lg flex items-center gap-2 transition-colors cursor-pointer ${
                selectedSubtitleTrackId === null
                  ? 'text-white font-medium bg-white/15'
                  : 'text-white/80 hover:text-white hover:bg-white/10'
              }`}
            >
              <span className="w-4 flex items-center justify-center shrink-0">
                {selectedSubtitleTrackId === null && <Check className="w-3.5 h-3.5 text-white stroke-[2]" />}
              </span>
              <span>Off</span>
            </button>
            {availableSubtitleTracks.map((track) => {
              const isSelected = selectedSubtitleTrackId === track.id;
              return (
                <button
                  key={`sub-${track.id}`}
                  type="button"
                  onClick={() => handleSelectSubtitleTrack(track.id)}
                  className={`w-full text-left px-2 py-1.5 rounded-lg flex items-center gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'text-white font-medium bg-white/15'
                      : 'text-white/80 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <span className="w-4 flex items-center justify-center shrink-0">
                    {isSelected && <Check className="w-3.5 h-3.5 text-white stroke-[2]" />}
                  </span>
                  <span className="truncate">{track.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );

  // Shared Quality horizontal panel JSX (frosted glass blur)
  const renderQualityPanel = () => (
    <div
      style={{ isolation: 'isolate' }}
      className="bg-black/55 backdrop-blur-xl border border-white/15 rounded-2xl shadow-2xl px-3 py-2.5 flex items-center gap-1.5 whitespace-nowrap max-w-[88vw] overflow-x-auto no-scrollbar"
    >
      {availableQualities.map((q) => {
        const isSelected = selectedLevelIndex === q.levelIndex;
        return (
          <button
            key={q.id}
            type="button"
            onClick={() => handleSelectQuality(q.levelIndex)}
            data-no-tooltip="true"
            className={`px-3 py-2 rounded-xl flex items-center gap-1.5 text-[13px] transition-colors cursor-pointer shrink-0 ${
              isSelected
                ? 'bg-white/25 text-white font-medium'
                : 'text-white/85 hover:bg-white/15 hover:text-white font-normal'
            }`}
          >
            {isSelected && <Check className="w-4 h-4 text-white stroke-[2] shrink-0" />}
            <span className="inline-flex items-start gap-0.5">
              <span>{q.label}</span>
              {q.badge && q.label !== '4K' && (
                <sup className="text-[9.5px] font-medium text-white/80 leading-none ml-0.5">
                  {q.badge}
                </sup>
              )}
            </span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={() => handleSelectQuality(-1)}
        data-no-tooltip="true"
        className={`px-3 py-2 rounded-xl flex items-center gap-1.5 text-[13px] transition-colors cursor-pointer shrink-0 ${
          selectedLevelIndex === -1
            ? 'bg-white/25 text-white font-medium'
            : 'text-white/85 hover:bg-white/15 hover:text-white font-normal'
        }`}
      >
        {selectedLevelIndex === -1 && <Check className="w-4 h-4 text-white stroke-[2] shrink-0" />}
        <span>Auto</span>
      </button>
    </div>
  );

  // Shared Speed horizontal panel JSX (frosted glass blur)
  const renderSpeedPanel = () => (
    <div
      style={{ isolation: 'isolate' }}
      className="bg-black/55 backdrop-blur-xl border border-white/15 rounded-full shadow-2xl px-3 py-2 flex items-center gap-2 whitespace-nowrap"
    >
      {SPEED_OPTIONS.map((s) => {
        const isActive = playbackSpeed === s;
        return (
          <button
            key={s}
            type="button"
            onClick={() => handleSetSpeed(s)}
            data-no-tooltip="true"
            className={`px-3.5 py-2 rounded-full text-[13px] font-medium transition-colors cursor-pointer ${
              isActive
                ? 'bg-white/30 text-white'
                : 'bg-white/10 hover:bg-white/20 text-white/90'
            }`}
          >
            {formatSpeedLabel(s)}
          </button>
        );
      })}
    </div>
  );

  // Episode Card:
  // - Grey-only fallback when missing/failed image, NO hover zoom
  // - "Playing" / "Now playing" badge STRICTLY on the single currently playing episode
  // - Progress bar ALWAYS INSIDE the card (bottom edge inside rounded thumbnail)
  // - Desktop: episode number bottom-left (never season), duration bottom-right inside card
  // - Mobile (Prime-style reference): "▶ Now playing" bottom-left inside playing card; below card: E1 (or S1 E1 if >1 season) on left & duration on right
  const renderEpisodeCard = (ep: Episode, activeSeasonNumber: number, isMobileCard: boolean) => {
    const epSeason = ep.seasonNumber || activeSeasonNumber;
    const epKey = ep.id || `s${epSeason}e${ep.episodeNumber}`;
    const activePlayingSeason = currentSeasonNumber ?? seasons?.[0]?.seasonNumber ?? 1;
    const isCurrentlyPlaying = Boolean(
      epSeason === activePlayingSeason &&
        ((currentEpisodeId && ep.id && ep.id === currentEpisodeId) ||
          (currentEpisodeNumber !== undefined && ep.episodeNumber === currentEpisodeNumber))
    );
    const progressPct = getEpisodeProgressPercent(ep, epSeason);
    const hasValidThumb = Boolean(ep.thumbnailUrl && !failedThumbs[epKey]);
    const mobileEpLabel = hasMultipleSeasons
      ? `S${epSeason} E${ep.episodeNumber}`
      : `E${ep.episodeNumber}`;

    return (
      <button
        key={epKey}
        type="button"
        data-playing-episode={isCurrentlyPlaying ? 'true' : undefined}
        onClick={() => {
          if (!isCurrentlyPlaying && onSelectEpisode) {
            setOpenMenu(null);
            setShowSeasonDropdown(false);
            onSelectEpisode(epSeason, ep);
          } else {
            setOpenMenu(null);
            setShowSeasonDropdown(false);
          }
        }}
        className={`text-left flex flex-col cursor-pointer shrink-0 focus:outline-none ${
          isMobileCard ? 'w-[162px]' : 'w-full'
        }`}
      >
        <div
          className="relative w-full aspect-video rounded-lg overflow-hidden bg-zinc-700"
        >
          {hasValidThumb && (
            <img
              src={ep.thumbnailUrl}
              alt={`Episode ${ep.episodeNumber}`}
              referrerPolicy="no-referrer"
              onError={() =>
                setFailedThumbs((prev) => ({
                  ...prev,
                  [epKey]: true
                }))
              }
              className="w-full h-full object-cover"
            />
          )}

          {/* Subtle bottom scrim inside card */}
          <div
            className="absolute inset-x-0 bottom-0 h-12 pointer-events-none z-10"
            style={{
              background:
                'linear-gradient(to top, rgba(0,0,0,0.72) 0%, rgba(0,0,0,0.22) 65%, transparent 100%)'
            }}
          />

          {isMobileCard ? (
            /* Mobile card: ONLY show "▶ Now playing" bottom-left on the currently playing episode */
            isCurrentlyPlaying && (
              <div className="absolute bottom-2 left-2 z-20 flex items-center gap-1 text-white text-[11px] font-medium drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
                <svg className="w-3 h-3 fill-white shrink-0" viewBox="0 0 24 24">
                  <polygon points="6,4 20,12 6,20" />
                </svg>
                <span>Now playing</span>
              </div>
            )
          ) : (
            <>
              {/* Desktop card: "Playing" top-left ONLY on currently playing episode */}
              {isCurrentlyPlaying && (
                <div className="absolute top-1.5 left-1.5 z-20 flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/55 backdrop-blur-sm text-white text-[10px] font-medium">
                  <svg className="w-2.5 h-2.5 fill-white shrink-0" viewBox="0 0 24 24">
                    <polygon points="6,4 20,12 6,20" />
                  </svg>
                  <span>Playing</span>
                </div>
              )}

              {/* Desktop Bottom-left: Episode Number ONLY (never season number) */}
              <span
                className={`absolute left-2 z-20 pointer-events-none font-semibold text-white leading-none tracking-tight drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)] text-[21px] ${
                  progressPct > 0 ? 'bottom-2' : 'bottom-1.5'
                }`}
              >
                {ep.episodeNumber}
              </span>

              {/* Desktop Bottom-right: Duration */}
              <span
                className={`absolute right-2 z-20 pointer-events-none font-medium text-white leading-tight drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] text-[11.5px] ${
                  progressPct > 0 ? 'bottom-2' : 'bottom-1.5'
                }`}
              >
                {ep.duration || '48m'}
              </span>
            </>
          )}

          {/* Watch Progress Bar ALWAYS INSIDE the card at bottom edge */}
          {progressPct > 0 && (
            <div className="absolute inset-x-0 bottom-0 h-[3.5px] bg-white/30 z-30 pointer-events-none">
              <div
                className="h-full bg-[#ff0000]"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}
        </div>

        {/* Mobile Footer Below Card: E1 (or S1 E1 if >1 season) on left, Duration on right */}
        {isMobileCard && (
          <div className="flex items-center justify-between gap-2 mt-1.5 px-0.5 text-[12px] leading-tight">
            <span className="font-semibold text-white tracking-tight">
              {mobileEpLabel}
            </span>
            {ep.duration && (
              <span className="font-normal text-white/75 shrink-0">
                {ep.duration}
              </span>
            )}
          </div>
        )}
      </button>
    );
  };

  // Button classes:
  // - 15% larger sizes, lighter drop-shadow
  // - Desktop scales up smoothly on hover; Mobile NEVER pinches/shrinks on click
  const iconBtnClass = isMobilePlayer
    ? 'text-white cursor-pointer p-1 flex items-center justify-center drop-shadow-[0_1px_2.5px_rgba(0,0,0,0.45)]'
    : 'text-white hover:text-white transition-transform duration-150 ease-out hover:scale-125 active:scale-95 cursor-pointer p-1 flex items-center justify-center drop-shadow-[0_1px_2.5px_rgba(0,0,0,0.45)]';

  const hasValidLoadingThumb = Boolean(previewThumbnailUrl && !loadingThumbError);

  return (
    <div
      className="fixed inset-0 z-[200] overflow-hidden select-none"
      style={{
        backgroundColor: isClosing
          ? 'rgba(0, 0, 0, 0)'
          : isFullscreenDesign
          ? 'rgba(0, 0, 0, 0.25)'
          : 'rgba(0, 0, 0, 0.34)',
        transition: 'background-color 260ms cubic-bezier(0.22, 1, 0.36, 1)'
      }}
    >
      {/* Live Subtitle Appearance CSS (native ::cue hidden so custom positioned subtitle overlay renders cleanly) */}
      <style>{buildVideoCueCss(subtitleAppearance, 'dizi-custom-player-video', true)}</style>

      {/* Hidden Persistent Preview Video Element */}
      <video
        ref={previewVideoRef}
        crossOrigin="anonymous"
        preload="auto"
        muted
        playsInline
        controlsList="nodownload nofullscreen noremoteplayback"
        disablePictureInPicture
        className="fixed -left-[9999px] -top-[9999px] w-px h-px opacity-0 pointer-events-none"
        aria-hidden="true"
      />

      <div
        ref={containerRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => {
          if (!isHoldFastForwardRef.current) {
            if (!isDraggingRef.current && openMenu !== 'episodes') {
              setShowControls(false);
              setOpenMenu(null);
              setShowSeasonDropdown(false);
            }
          }
        }}
        onTouchStart={handleContainerTouchStart}
        onTouchMove={handleContainerTouchMove}
        onTouchEnd={handleContainerTouchEnd}
        data-custom-player-root="true"
        data-no-tooltip="true"
        style={
          isCssRotatedLandscape
            ? {
                position: 'fixed',
                top: '50%',
                left: '50%',
                width: `${viewportDims.h}px`,
                height: `${viewportDims.w}px`,
                transform: isClosing
                  ? 'translate(-50%, -50%) rotate(90deg) translate3d(100%, 0, 0)'
                  : 'translate(-50%, -50%) rotate(90deg)',
                transition: isClosing ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)' : undefined
              }
            : isClosing
            ? {
                transform: isFullscreenDesign ? 'translate3d(100vw, 0, 0)' : 'translate3d(0, 100%, 0)',
                transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)'
              }
            : undefined
        }
        className={`${
          isCssRotatedLandscape ? '' : 'relative w-full h-full min-h-[260px]'
        } bg-black overflow-hidden group select-none touch-manipulation shadow-2xl flex flex-col justify-between font-sans ${
          showControls || isEpisodesOpen || isEndOverlayActive ? 'cursor-default' : 'cursor-none'
        }`}
      >
        {/* More Info Page Backdrop (Fades in smoothly when episode/movie video fully ends!) */}
        <div
          className={`absolute inset-0 z-10 pointer-events-none transition-opacity duration-700 ease-out bg-black ${
            hasVideoEnded ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {(moreInfoBackdropUrl || previewThumbnailUrl) && !moreInfoBackdropError && (
            <img
              src={moreInfoBackdropUrl || previewThumbnailUrl}
              alt={title}
              referrerPolicy="no-referrer"
              onError={() => setMoreInfoBackdropError(true)}
              className="w-full h-full object-cover"
            />
          )}
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(to top, rgba(0,0,0,0.72) 0%, rgba(0,0,0,0.28) 45%, rgba(0,0,0,0.52) 100%)'
            }}
          />
        </div>

        {/* Background Main Video Element (no transform on fullscreen parent & no contain:strict so backdrop-blur never stretches video) */}
        <div className="absolute inset-0 w-full h-full overflow-hidden bg-black pointer-events-none">
          <video
            ref={videoRef}
            crossOrigin="anonymous"
            className={`dizi-custom-player-video w-full h-full bg-black transition-opacity duration-700 ease-out ${
              isMobilePlayer && mobileVideoFill ? 'object-cover' : 'object-contain'
            } ${
              hasVideoEnded
                ? `opacity-0 ${isMobilePlayer && mobileEndOverlayDismissed ? 'pointer-events-auto' : 'pointer-events-none'}`
                : 'opacity-100 pointer-events-auto'
            }`}
            onPointerDown={handleSurfacePointerDown}
            onPointerUp={handleSurfacePointerUp}
            onPointerCancel={stopHoldFastForward}
            playsInline
            controlsList="nodownload nofullscreen noremoteplayback"
            onContextMenu={(e) => e.preventDefault()}
          >
            {externalSubtitleTracks?.map((track, idx) => (
              <track
                key={track.id || `${track.src}-${idx}`}
                kind="subtitles"
                src={track.src}
                srcLang={track.srclang || 'en'}
                label={track.label || `Subtitle ${idx + 1}`}
                default={Boolean(track.default)}
              />
            ))}
          </video>
        </div>

        {/* Custom Positioned Subtitle Overlay: defaults to 2 lines beneath subtitles, customizable in App Settings, lifts smoothly above controls when shown */}
        {!hasVideoEnded &&
          !isInitialLoading &&
          !isEpisodesOpen &&
          !isEndOverlayActive &&
          selectedSubtitleTrackId !== null &&
          activeSubtitleCues.length > 0 &&
          (() => {
            const subStyles = resolvePlayerSubtitleStyles(subtitleAppearance);
            const areControlsVisibleNow =
              showControls && !isInitialLoading && !isEpisodesOpen && !isEndOverlayActive;
            const bottomLines = subtitleAppearance.bottomPaddingLines ?? 2;
            const restingBottom =
              bottomLines <= 0 ? '4px' : `calc(${bottomLines} * 1.35em)`;
            const controlsSafeBottom = `max(calc(${bottomControlsHeight}px + 14px), ${restingBottom})`;

            return (
              <div
                className="absolute inset-x-0 z-20 flex flex-col items-center justify-end px-4 sm:px-8 text-center pointer-events-none select-none"
                style={{
                  fontSize: subStyles.fontSizeCss,
                  bottom: areControlsVisibleNow ? controlsSafeBottom : restingBottom,
                  transition: 'bottom 220ms cubic-bezier(0.22, 1, 0.36, 1)'
                }}
              >
                <div className="flex flex-col items-center gap-1 max-w-[92%]">
                  {activeSubtitleCues.map((cueText, idx) => (
                    <div key={`${idx}-${cueText}`} style={subStyles.windowStyle}>
                      <span style={{ ...subStyles.textStyle, whiteSpace: 'pre-line' }}>
                        {cueText}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

        {/* INITIAL VIDEO LOADING SCREEN (Grey-only if missing/failed thumbnail + centered red arc spinner; title sits cleanly beside Back button in top header without collision!) */}
        {isInitialLoading && (
          <div className="absolute inset-0 z-25 bg-zinc-700 overflow-hidden pointer-events-none">
            {hasValidLoadingThumb && (
              <img
                src={previewThumbnailUrl}
                alt={title}
                referrerPolicy="no-referrer"
                onError={() => setLoadingThumbError(true)}
                className="w-full h-full object-cover opacity-90"
              />
            )}
            {hasValidLoadingThumb && <div className="absolute inset-0 bg-black/25" />}

            {/* Centered Thin Red Arc Spinner */}
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-12 h-12 sm:w-14 sm:h-14 border-[3px] border-[#ff0000] border-t-transparent border-r-transparent rounded-full animate-spin" />
            </div>
          </div>
        )}

        {/* Mid-playback Buffering Spinner */}
        {!isInitialLoading && isBuffering && !hasVideoEnded && (
          <div className="absolute inset-0 flex items-center justify-center z-20 pointer-events-none">
            <div className="w-12 h-12 sm:w-14 sm:h-14 border-[3px] border-[#ff0000] border-t-transparent border-r-transparent rounded-full animate-spin" />
          </div>
        )}

        {/* TOP-CENTER PILL: Fast-Forward 2x Hold OR Shortcut Playback Speed feedback (same pill styling) */}
        {isHoldFastForward ? (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-40 pointer-events-none">
            <div className="px-4 py-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/10 text-white font-medium text-xs sm:text-sm tracking-wide select-none flex items-center gap-1.5 shadow-lg">
              <span>{MAX_PLAYBACK_SPEED}x</span>
              <FastForwardDoubleIcon className="w-4 h-4 text-white" />
            </div>
          </div>
        ) : speedFeedbackLabel ? (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-40 pointer-events-none">
            <div className="px-4 py-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/10 text-white font-medium text-xs sm:text-sm tracking-wide select-none flex items-center gap-1.5 shadow-lg">
              <span>{speedFeedbackLabel}</span>
            </div>
          </div>
        ) : null}

        {/* SMOOTH FADE-IN / FADE-OUT CENTER SCREEN INDICATOR (Play/Pause/Volume) */}
        {centerIcon && (
          <div
            className={`absolute inset-0 flex items-center justify-center pointer-events-none z-35 transition-opacity duration-200 ease-out ${
              isCenterIconVisible ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <div
              className={`rounded-full bg-black/38 flex items-center justify-center text-white ${
                !isMobilePlayer && isFullscreen
                  ? 'w-13 h-13 sm:w-14 sm:h-14'
                  : 'w-11 h-11 sm:w-12 sm:h-12'
              }`}
            >
              {centerIcon === 'play' && (
                <svg
                  className={`${
                    !isMobilePlayer && isFullscreen
                      ? 'w-6 h-6 sm:w-[26px] sm:h-[26px]'
                      : 'w-5 h-5 sm:w-[22px] sm:h-[22px]'
                  } fill-white translate-x-[1px]`}
                  viewBox="0 0 24 24"
                >
                  <polygon points="6,4 20,12 6,20" />
                </svg>
              )}
              {centerIcon === 'pause' && (
                <svg
                  className={`${
                    !isMobilePlayer && isFullscreen
                      ? 'w-6 h-6 sm:w-[26px] sm:h-[26px]'
                      : 'w-5 h-5 sm:w-[22px] sm:h-[22px]'
                  } fill-white`}
                  viewBox="0 0 24 24"
                >
                  <rect x="5" y="4" width="4.4" height="16" rx="1" />
                  <rect x="14.6" y="4" width="4.4" height="16" rx="1" />
                </svg>
              )}
              {centerIcon === 'volume' && (
                <Volume2
                  className={`${
                    !isMobilePlayer && isFullscreen
                      ? 'w-6 h-6 sm:w-[26px] sm:h-[26px]'
                      : 'w-5 h-5 sm:w-[22px] sm:h-[22px]'
                  } stroke-[1.75]`}
                />
              )}
              {centerIcon === 'volume-low' && (
                <Volume1
                  className={`${
                    !isMobilePlayer && isFullscreen
                      ? 'w-6 h-6 sm:w-[26px] sm:h-[26px]'
                      : 'w-5 h-5 sm:w-[22px] sm:h-[22px]'
                  } stroke-[1.75]`}
                />
              )}
              {centerIcon === 'volume-mute' && (
                <VolumeX
                  className={`${
                    !isMobilePlayer && isFullscreen
                      ? 'w-6 h-6 sm:w-[26px] sm:h-[26px]'
                      : 'w-5 h-5 sm:w-[22px] sm:h-[22px]'
                  } stroke-[1.75]`}
                />
              )}
            </div>
          </div>
        )}

        {/* LEFT / RIGHT SIDE REWIND & FORWARD 10s OVERLAY SYMBOLS (Smooth fade in/out) */}
        {sideSkipIcon === 'rewind' && (
          <div
            className={`absolute left-[7%] sm:left-[9.5%] top-1/2 -translate-y-1/2 pointer-events-none z-35 transition-opacity duration-200 ease-out ${
              isSideSkipVisible ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <div
              className={`flex items-center justify-center rounded-full bg-black/38 text-white ${
                !isMobilePlayer && isFullscreen
                  ? 'w-13 h-13 sm:w-14 sm:h-14'
                  : 'w-11 h-11 sm:w-12 sm:h-12'
              }`}
            >
              <Rewind10OverlayIcon
                className={
                  !isMobilePlayer && isFullscreen
                    ? 'w-7 h-7 sm:w-[30px] sm:h-[30px]'
                    : 'w-6 h-6 sm:w-[26px] sm:h-[26px]'
                }
              />
            </div>
          </div>
        )}
        {sideSkipIcon === 'forward' && (
          <div
            className={`absolute right-[7%] sm:right-[9.5%] top-1/2 -translate-y-1/2 pointer-events-none z-35 transition-opacity duration-200 ease-out ${
              isSideSkipVisible ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <div
              className={`flex items-center justify-center rounded-full bg-black/38 text-white ${
                !isMobilePlayer && isFullscreen
                  ? 'w-13 h-13 sm:w-14 sm:h-14'
                  : 'w-11 h-11 sm:w-12 sm:h-12'
              }`}
            >
              <Forward10OverlayIcon
                className={
                  !isMobilePlayer && isFullscreen
                    ? 'w-7 h-7 sm:w-[30px] sm:h-[30px]'
                    : 'w-6 h-6 sm:w-[26px] sm:h-[26px]'
                }
              />
            </div>
          </div>
        )}

        {/* SKIP INTRO / RECAP BUTTON: fixed height above scrubber bar (even when controls hide), rounded edges, slides in/out from right */}
        {renderSkipButton && (
          <div
            className={`fixed z-40 transition-all duration-300 ease-out ${
              !isMobilePlayer && isFullscreen
                ? 'right-6 sm:right-8 bottom-[108px] sm:bottom-[118px]'
                : 'right-4 sm:right-6 bottom-[98px] sm:bottom-[108px]'
            } ${
              skipEntered
                ? 'translate-x-0 opacity-100 pointer-events-auto'
                : 'translate-x-[calc(100%+2rem)] opacity-0 pointer-events-none'
            }`}
            data-no-tooltip="true"
          >
            <button
              type="button"
              onClick={handleTriggerSkipIntro}
              className="bg-white hover:bg-white/90 text-black font-semibold text-xs sm:text-[13px] px-4 sm:px-4.5 py-2 rounded-full shadow-[0_6px_22px_rgba(0,0,0,0.55)] transition-colors cursor-pointer"
            >
              {skipLabel?.trim() || 'Skip Intro'}
            </button>
          </div>
        )}

        {/* EPISODE END / PLAY NEXT OVERLAY:
            - Fills smoothly over 7s then plays next episode
            - Pressing anywhere on screen during the countdown cancels auto-play and keeps playing the current video until full end */}
        {isEndOverlayActive && !isInitialLoading && (
          <div
            onClick={() => {
              if (isUpNextActive && !upNextCancelledByCross && !hasVideoEnded) {
                setUpNextCancelledByCross(true);
                setUpNextFillProgress(100);
                triggerHaptic(10);
              } else if (isMobilePlayer && hasVideoEnded) {
                setMobileEndOverlayDismissed(true);
                setShowControls(true);
                scheduleAutoHideControls();
                triggerHaptic(10);
              }
            }}
            className={`fixed inset-0 z-45 flex flex-col justify-between ${
              !isMobilePlayer && isFullscreen ? 'p-6 sm:p-8' : 'p-4 sm:p-6'
            } ${
              (isUpNextActive && !upNextCancelledByCross && !hasVideoEnded) || (isMobilePlayer && hasVideoEnded)
                ? 'pointer-events-auto'
                : 'pointer-events-none'
            }`}
          >
            {/* Top-Left: Desktop Back button (Mobile hides Back button, shows shadowless logo only) */}
            <div className="flex flex-col items-start gap-2.5">
              {onClose && !isMobilePlayer && (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerAnimatedClose(false);
                  }}
                  data-no-tooltip="true"
                  className={`${iconBtnClass} -ml-1 pointer-events-auto`}
                  aria-label="Back"
                >
                  <ChevronLeft
                    className={`${
                      !isMobilePlayer && isFullscreen
                        ? 'w-10 h-10 md:w-[46px] md:h-[46px] stroke-[1.75]'
                        : 'w-9 h-9 md:w-[41px] md:h-[41px] stroke-[1.75]'
                    }`}
                  />
                </button>
              )}

              {(isMobilePlayer || hasVideoEnded) && (
                <div className="pl-1 pointer-events-none animate-in fade-in duration-500">
                  <TitleLogoOrText
                    logoUrl={titleLogoUrl}
                    title={title}
                    align="left"
                    noShadow={true}
                    fallbackSize={isMobilePlayer ? 'md' : 'lg'}
                    imgClassName={
                      isMobilePlayer
                        ? 'max-h-12 max-w-[190px] object-contain'
                        : 'max-h-20 max-w-[300px] object-contain'
                    }
                  />
                </div>
              )}
            </div>

            {/* Bottom-Right: Round Next Episode button (larger play icon on desktop, NO play icon on mobile) */}
            {nextEpisodeData && (
              <div className="self-end flex items-center pb-1 pr-1 sm:pb-2 sm:pr-2 pointer-events-auto animate-in fade-in duration-200">
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleTriggerNextEpisode(true);
                  }}
                  data-no-tooltip="true"
                  className={`relative overflow-hidden rounded-full bg-[#8c8e92] flex items-center shadow-[0_6px_22px_rgba(0,0,0,0.5)] cursor-pointer ${
                    !isMobilePlayer && isFullscreen
                      ? 'h-9 sm:h-10 px-4 sm:px-5'
                      : 'h-8 sm:h-9 px-3.5 sm:px-4'
                  }`}
                >
                  {/* 7-second sweeping white fill (or 100% solid white after cancel / video end) */}
                  <div
                    className="absolute inset-y-0 left-0 bg-white pointer-events-none"
                    style={{
                      width: `${upNextCancelledByCross || hasVideoEnded ? 100 : upNextFillProgress}%`
                    }}
                  />
                  <span
                    className={`relative z-10 flex items-center gap-0.5 text-black font-semibold tracking-tight whitespace-nowrap ${
                      !isMobilePlayer && isFullscreen ? 'text-[13px] sm:text-sm' : 'text-xs sm:text-[13px]'
                    }`}
                  >
                    {!isMobilePlayer && (
                      <svg
                        className={`${
                          isFullscreen
                            ? 'w-[22px] h-[22px] sm:w-[24px] sm:h-[24px]'
                            : 'w-[19px] h-[19px] sm:w-[21px] sm:h-[21px]'
                        } fill-black shrink-0 -my-1 -mr-0.5`}
                        viewBox="0 0 24 24"
                      >
                        <polygon points="5,3 20,12 5,21" />
                      </svg>
                    )}
                    <span>Next Episode</span>
                  </span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* PAUSED OVERLAY AFTER 7 SECONDS */}
        <div
          className={`absolute inset-0 z-20 pointer-events-none transition-opacity duration-1000 ease-in-out ${
            !isPlaying && !isInitialLoading && showPausedOverlay && !showControls && !isEpisodesOpen && !isEndOverlayActive
              ? 'opacity-100'
              : 'opacity-0'
          }`}
          style={{ background: 'rgba(0, 0, 0, 0.55)' }}
        />

        {!isPlaying && !isInitialLoading && showPausedOverlay && !showControls && !isEpisodesOpen && !isEndOverlayActive && (
          <div className="animate-in fade-in duration-700 ease-out pointer-events-none select-none">
            <div className="absolute left-8 sm:left-14 md:left-20 top-1/2 -translate-y-1/2 z-25 max-w-lg select-none pointer-events-none">
              <div className="mb-3 pointer-events-none">
                <TitleLogoOrText
                  logoUrl={titleLogoUrl}
                  title={title}
                  align="left"
                  fallbackSize="xl"
                  imgClassName="max-h-20 sm:max-h-28 md:max-h-36 max-w-[320px] md:max-w-[420px] object-contain drop-shadow-[0_8px_30px_rgba(0,0,0,0.95)] pointer-events-none select-none"
                />
              </div>
              {seasonEpisodeTag && (
                <p className="text-sm sm:text-base md:text-lg font-normal text-white/95 drop-shadow-[0_4px_15px_rgba(0,0,0,0.95)] tracking-wide">
                  {seasonEpisodeTag}
                </p>
              )}
            </div>
            <div className="absolute bottom-6 right-8 sm:bottom-8 sm:right-12 z-25 select-none pointer-events-none">
              <span className="text-xs sm:text-sm font-medium tracking-widest uppercase text-white/80 font-sans drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                Paused
              </span>
            </div>
          </div>
        )}

        {/* ================= DESKTOP TRANSPARENT VERTICAL EPISODES OVERLAY (Slightly increased top/bottom/right padding, hides ALL controls!) ================= */}
        {!isMobilePlayer && isEpisodesOpen && !isEndOverlayActive && isSeries && seasons && seasons.length > 0 && (
          <div
            className="fixed top-4 bottom-4 right-4 z-50 w-[212px] sm:w-[232px] flex flex-col bg-transparent animate-in fade-in duration-150"
            onMouseEnter={() => openHoverMenu('episodes')}
            onMouseLeave={scheduleCloseHoverMenu}
            data-no-tooltip="true"
          >
            {seasons.length > 1 && activeSeasonObj && (
              <div className="relative mb-2.5 shrink-0 flex justify-end">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowSeasonDropdown((v) => !v);
                  }}
                  className="flex items-center gap-1 text-xs font-medium text-white bg-black/55 backdrop-blur-md border border-white/15 hover:bg-black/70 rounded-lg px-2.5 py-1.5 cursor-pointer transition-colors"
                >
                  <span>Season {activeSeasonObj.seasonNumber}</span>
                  <ChevronDown className="w-3.5 h-3.5 stroke-[1.8]" />
                </button>
                {showSeasonDropdown && (
                  <div
                    style={{ isolation: 'isolate' }}
                    className="absolute right-0 top-full mt-1 z-50 bg-black/55 backdrop-blur-xl border border-white/15 rounded-xl p-1 min-w-[125px] shadow-2xl space-y-0.5"
                  >
                    {seasons.map((s) => (
                      <button
                        key={s.seasonNumber}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedSeasonNum(s.seasonNumber);
                          setShowSeasonDropdown(false);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer ${
                          s.seasonNumber === activeSeasonObj.seasonNumber
                            ? 'bg-white/20 text-white font-medium'
                            : 'text-white/80 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <span>Season {s.seasonNumber}</span>
                        {s.seasonNumber === activeSeasonObj.seasonNumber && <Check className="w-3.5 h-3.5" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div
              ref={episodesListRef}
              className="flex-1 overflow-y-auto no-scrollbar flex flex-col gap-3"
            >
              {(activeSeasonObj?.episodes || []).map((ep) =>
                renderEpisodeCard(ep, activeSeasonObj?.seasonNumber || 1, false)
              )}
            </div>
          </div>
        )}

        {/* ================= MOBILE HORIZONTAL EPISODES OVERLAY (Prime Video style: Episodes / Season Selector pill left, bare X right, E1 + duration below card!) ================= */}
        {isMobilePlayer && isEpisodesOpen && !isEndOverlayActive && isSeries && seasons && seasons.length > 0 && (
          <div
            className="fixed inset-x-0 bottom-0 z-50 pt-10 pb-3.5 px-4 flex flex-col gap-3 animate-in fade-in duration-150"
            style={{
              background:
                'linear-gradient(to top, rgba(0,0,0,0.68) 0%, rgba(0,0,0,0.42) 45%, rgba(0,0,0,0.14) 78%, transparent 100%)'
            }}
            data-no-tooltip="true"
          >
            {/* Header Row: White pill on left ("Episodes" if 1 season; Season Selector if >1 season) + Bare Cross X on right */}
            <div className="relative flex items-center justify-between">
              <div className="relative">
                {seasons.length > 1 && activeSeasonObj ? (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowSeasonDropdown((v) => !v);
                      }}
                      className="flex items-center gap-1.5 text-xs font-semibold text-black bg-white rounded-full px-4 py-1.5 shadow-md cursor-pointer"
                    >
                      <span>Season {activeSeasonObj.seasonNumber}</span>
                      <ChevronDown className="w-3.5 h-3.5 stroke-[2.2]" />
                    </button>
                    {showSeasonDropdown && (
                      <div
                        style={{ isolation: 'isolate' }}
                        className="absolute left-0 bottom-full mb-2 z-50 bg-black/55 backdrop-blur-xl border border-white/15 rounded-xl p-1 min-w-[132px] shadow-2xl space-y-0.5"
                      >
                        {seasons.map((s) => (
                          <button
                            key={s.seasonNumber}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedSeasonNum(s.seasonNumber);
                              setShowSeasonDropdown(false);
                            }}
                            className={`w-full text-left px-3 py-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer ${
                              s.seasonNumber === activeSeasonObj.seasonNumber
                                ? 'bg-white/20 text-white font-medium'
                                : 'text-white/80 hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            <span>Season {s.seasonNumber}</span>
                            {s.seasonNumber === activeSeasonObj.seasonNumber && <Check className="w-3.5 h-3.5" />}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <span className="inline-flex items-center text-xs font-semibold text-black bg-white rounded-full px-4 py-1.5 shadow-md select-none">
                    Episodes
                  </span>
                )}
              </div>

              {/* Right-side bare Cross symbol with NO background */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenMenu(null);
                  setShowSeasonDropdown(false);
                }}
                aria-label="Close episodes"
                className="p-1 text-white cursor-pointer drop-shadow-[0_1px_3px_rgba(0,0,0,0.65)]"
              >
                <X className="w-6 h-6 stroke-[2]" />
              </button>
            </div>

            <div
              ref={episodesListRef}
              className="flex flex-row items-start gap-3 overflow-x-auto no-scrollbar"
            >
              {(activeSeasonObj?.episodes || []).map((ep) =>
                renderEpisodeCard(ep, activeSeasonObj?.seasonNumber || 1, true)
              )}
            </div>
          </div>
        )}

        {/* TOP HEADER CONTROLS (Reduced top padding, zero glare, hides when Episodes drawer OR Up Next End overlay is open!) */}
        <div
          onMouseEnter={() => {
            if (!isMobilePlayer) {
              isPointerOverControlsRef.current = true;
              if (hideControlsTimer.current) window.clearTimeout(hideControlsTimer.current);
            }
          }}
          onMouseLeave={() => {
            if (!isMobilePlayer) {
              isPointerOverControlsRef.current = false;
              scheduleAutoHideControls();
            }
          }}
          className={`relative transition-opacity duration-200 z-30 flex items-center justify-between ${
            !isMobilePlayer && isFullscreen
              ? 'px-6 sm:px-8 pt-3.5 sm:pt-4.5 pb-1.5'
              : 'px-4 sm:px-6 pt-2.5 sm:pt-3.5 pb-1'
          } ${
            (showControls || isInitialLoading) && !isEpisodesOpen && !isEndOverlayActive
              ? isMobilePlayer
                ? 'opacity-100 pointer-events-none'
                : 'opacity-100'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Top-Left: Back button + Clean non-colliding Title & Episode tag during Loading OR on Mobile */}
          <div
            className={`flex items-center gap-2.5 sm:gap-3 min-w-0 ${
              isMobilePlayer ? 'pointer-events-none' : ''
            }`}
          >
            {onClose && (
              <button
                type="button"
                onClick={() => triggerAnimatedClose(false)}
                data-no-tooltip="true"
                className={`${iconBtnClass} -ml-1 shrink-0 pointer-events-auto`}
                aria-label="Back"
              >
                <ChevronLeft
                  className={`${
                    !isMobilePlayer && isFullscreen
                      ? 'w-10 h-10 md:w-[46px] md:h-[46px] stroke-[1.75]'
                      : 'w-9 h-9 md:w-[41px] md:h-[41px] stroke-[1.75]'
                  }`}
                />
              </button>
            )}

            {/* Loading Phase Title & S/E (positioned beside Back button so they NEVER collide!) */}
            {isInitialLoading && (
              <div className="flex flex-col items-start min-w-0 drop-shadow-[0_1px_5px_rgba(0,0,0,0.75)]">
                <span className="text-white/95 text-sm sm:text-base font-normal leading-tight truncate max-w-[70vw]">
                  {title}
                </span>
                {seasonEpisodeTag && (
                  <span className="text-white text-base sm:text-xl font-medium leading-tight mt-0.5">
                    {seasonEpisodeTag}
                  </span>
                )}
              </div>
            )}

            {/* Mobile Layout Playing Title + Episode Tag next to Back button */}
            {isMobilePlayer && !isInitialLoading && (
              <div className="flex items-baseline gap-2 min-w-0 drop-shadow-[0_1px_3px_rgba(0,0,0,0.55)]">
                <span className="text-white font-normal text-sm sm:text-base truncate">
                  {title}
                </span>
                {seasonEpisodeTag && (
                  <span className="text-white/80 font-normal text-xs sm:text-sm shrink-0">
                    {seasonEpisodeTag}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Top-Right (Desktop Series ONLY): Play Next & Episodes buttons */}
          {!isMobilePlayer && isSeries && seasons && seasons.length > 0 && !isInitialLoading && (
            <div className="flex items-center gap-3.5 sm:gap-4 shrink-0">
              {/* Play Next Button + Hover Thumbnail & Number Card */}
              {nextEpisodeData && (
                <div
                  className="relative"
                  onMouseEnter={() => openHoverMenu('next')}
                  onMouseLeave={scheduleCloseHoverMenu}
                >
                  <button
                    type="button"
                    onClick={() => handleTriggerNextEpisode(true)}
                    data-no-tooltip="true"
                    className={iconBtnClass}
                    aria-label="Play Next"
                  >
                    <NextEpisodeIcon
                      className={`${
                        isFullscreen
                          ? 'w-9 h-9 sm:w-[39px] sm:h-[39px]'
                          : 'w-8 h-8 sm:w-[34px] sm:h-[34px]'
                      }`}
                    />
                  </button>

                  {openMenu === 'next' && (
                    <div
                      className="absolute top-full right-0 pt-2.5 z-50"
                      onMouseEnter={() => openHoverMenu('next')}
                      onMouseLeave={scheduleCloseHoverMenu}
                      data-no-tooltip="true"
                    >
                      <button
                        type="button"
                        onClick={() => handleTriggerNextEpisode(true)}
                        style={{ isolation: 'isolate' }}
                        className="bg-black/55 backdrop-blur-xl border border-white/15 rounded-2xl shadow-2xl p-2.5 w-52 text-left flex flex-col gap-1.5 cursor-pointer hover:bg-black/70 transition-colors"
                      >
                        <div className="w-full aspect-video rounded-md overflow-hidden bg-zinc-700 relative">
                          {nextEpisodeData.episode.thumbnailUrl &&
                            !failedThumbs[`next-${nextEpisodeData.episode.id}`] && (
                              <img
                                src={nextEpisodeData.episode.thumbnailUrl}
                                alt={`Episode ${nextEpisodeData.episode.episodeNumber}`}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setFailedThumbs((prev) => ({
                                    ...prev,
                                    [`next-${nextEpisodeData.episode.id}`]: true
                                  }))
                                }
                                className="w-full h-full object-cover"
                              />
                            )}
                        </div>
                        <div className="flex items-center justify-between px-0.5 text-xs text-white">
                          <span className="font-normal text-white/75">Play Next</span>
                          <span className="font-medium text-white">
                            {hasMultipleSeasons
                              ? `S${nextEpisodeData.seasonNumber} E${nextEpisodeData.episode.episodeNumber}`
                              : `E${nextEpisodeData.episode.episodeNumber}`}
                          </span>
                        </div>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Episodes Button — hovering opens full-height transparent panel & hides all controls */}
              <button
                type="button"
                onMouseEnter={() => openHoverMenu('episodes')}
                onClick={() => openHoverMenu('episodes')}
                data-no-tooltip="true"
                className={iconBtnClass}
                aria-label="Episodes"
              >
                <EpisodesStackIcon
                  className={`${
                    isFullscreen
                      ? 'w-9 h-9 sm:w-[39px] sm:h-[39px]'
                      : 'w-8 h-8 sm:w-[34px] sm:h-[34px]'
                  }`}
                />
              </button>
            </div>
          )}
        </div>

        {/* BOTTOM CONTROLS BAR (Reduced bottom padding, zero glare, hides when Episodes drawer OR Up Next End overlay is open!) */}
        <div
          ref={bottomControlsBarRef}
          onMouseEnter={() => {
            if (!isMobilePlayer) {
              isPointerOverControlsRef.current = true;
              if (hideControlsTimer.current) window.clearTimeout(hideControlsTimer.current);
            }
          }}
          onMouseLeave={() => {
            if (!isMobilePlayer) {
              isPointerOverControlsRef.current = false;
              scheduleAutoHideControls();
            }
          }}
          className={`relative transition-opacity duration-200 z-30 ${
            !isMobilePlayer && isFullscreen
              ? 'px-6 sm:px-8 pb-3.5 sm:pb-4.5 pt-1.5'
              : 'px-4 sm:px-6 pb-2.5 sm:pb-3.5 pt-1'
          } ${
            showControls && !isInitialLoading && !isEpisodesOpen && !isEndOverlayActive
              ? isMobilePlayer
                ? 'opacity-100 pointer-events-none'
                : 'opacity-100'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* 1. Scrubber Progress Bar — Hides whenever a bottom hover menu is open */}
          <div
            className={`relative mb-2 flex items-center gap-3.5 transition-opacity duration-150 ${
              isBottomMenuOpen ? 'opacity-0 pointer-events-none' : 'opacity-100 pointer-events-auto'
            }`}
          >
            <div
              ref={progressBarRef}
              data-no-tooltip="true"
              onMouseDown={(e) => {
                isDraggingRef.current = true;
                setIsDraggingSeek(true);
                updateDragPreviewFromPointer(e.clientX, e.clientY);
              }}
              onTouchStart={(e) => {
                isDraggingRef.current = true;
                setIsDraggingSeek(true);
                if (e.touches[0]) {
                  updateDragPreviewFromPointer(e.touches[0].clientX, e.touches[0].clientY);
                }
              }}
              onMouseMove={handleProgressMouseMove}
              onMouseLeave={handleProgressMouseLeave}
              className="relative flex-1 py-2 cursor-pointer group/bar flex items-center touch-none"
            >
              {/* Exact Reference Colors: #737373 unplayed, #cccccc buffered, #ff0000 played */}
              <div
                className={`w-full rounded-full overflow-hidden transition-all relative ${
                  isMobilePlayer
                    ? 'h-[5.5px]'
                    : isFullscreen
                    ? 'h-[4px] group-hover/bar:h-[5.5px]'
                    : 'h-[3.5px] group-hover/bar:h-[4.5px]'
                }`}
                style={{ backgroundColor: '#737373' }}
              >
                <div
                  className="absolute inset-y-0 left-0 rounded-full pointer-events-none transition-[width] duration-300 ease-out"
                  style={{
                    width: `${bufferedProgress * 100}%`,
                    backgroundColor: '#cccccc'
                  }}
                />
                <div
                  className="absolute inset-y-0 left-0 rounded-full pointer-events-none"
                  style={{
                    width: `${effectiveProgressRatio * 100}%`,
                    backgroundColor: '#ff0000',
                    transition: isDraggingSeek ? 'none' : 'width 75ms linear'
                  }}
                />
                {hoverProgress !== null && !isDraggingSeek && (
                  <div
                    className="absolute inset-y-0 w-[2px] bg-white pointer-events-none z-10"
                    style={{ left: `${hoverProgress * 100}%` }}
                  />
                )}
              </div>

              {/* Scrubber Knob */}
              <div
                className={`absolute top-1/2 -translate-y-1/2 rounded-full shadow-md pointer-events-none ${
                  isMobilePlayer ? 'w-4 h-4' : isFullscreen ? 'w-4 h-4' : 'w-3.5 h-3.5'
                } ${isDraggingSeek ? 'scale-125' : 'group-hover/bar:scale-125'}`}
                style={{
                  backgroundColor: '#ff0000',
                  left: `calc(${effectiveProgressRatio * 100}% - ${isMobilePlayer || isFullscreen ? 8 : 7}px)`,
                  transition: isDraggingSeek ? 'none' : 'left 80ms linear, transform 150ms ease-out'
                }}
              />

              {/* Seek Frame Preview: pixel-clamped with horizontal edge padding on mobile & desktop */}
              {(hoverProgress !== null || isDraggingSeek) && (
                <div
                  className="absolute bottom-7 -translate-x-1/2 pointer-events-none z-50 flex flex-col items-center will-change-[left]"
                  style={{
                    left: `${clampedPreviewLeftPx}px`,
                    transition: isDraggingSeek ? 'none' : 'left 55ms cubic-bezier(0.2, 0.8, 0.2, 1)'
                  }}
                >
                  <div
                    className="rounded-md overflow-hidden border-0 shadow-[0_6px_22px_rgba(0,0,0,0.6)] bg-zinc-700 relative flex items-center justify-center"
                    style={{
                      height: `${previewBoxHeight}px`,
                      aspectRatio: String(videoAspectRatio),
                      maxWidth: `${previewBoxMaxW}px`
                    }}
                  >
                    <canvas
                      ref={previewCanvasRef}
                      className={`w-full h-full object-cover transition-all duration-150 ${
                        !hasPreviewFrame
                          ? 'opacity-0'
                          : isPreviewSeeking
                          ? 'opacity-65 brightness-75'
                          : 'opacity-100 brightness-100'
                      }`}
                    />
                  </div>
                  <span className="mt-2 px-3 py-0.5 rounded-full bg-black/60 backdrop-blur-md border border-white/10 text-white font-sans text-xs font-medium tabular-nums shadow-md">
                    {formatTime(hoverTime)}
                  </span>
                </div>
              )}
            </div>

            {/* Remaining Time on Right Side */}
            <span
              className={`font-medium text-white font-sans tabular-nums tracking-tight shrink-0 select-none drop-shadow-[0_1px_2.5px_rgba(0,0,0,0.5)] ${
                !isMobilePlayer && isFullscreen ? 'text-sm sm:text-[15px]' : 'text-xs sm:text-sm'
              }`}
            >
              {displayRemainingTime}
            </span>
          </div>

          {/* 2. Controls Row */}
          {isMobilePlayer ? (
            /* ================= MOBILE LAYOUT BOTTOM CONTROLS ================= */
            <div className="relative flex items-center justify-between gap-2 w-full pointer-events-none">
              {/* Mobile Bottom-Left: Play, Series Play Next & Episodes */}
              <div className="flex items-center gap-3 shrink-0 z-10 pointer-events-auto">
                <button
                  type="button"
                  onClick={togglePlay}
                  data-no-tooltip="true"
                  className={`${iconBtnClass} w-10 h-10 shrink-0`}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? (
                    <svg className="w-8 h-8 fill-white" viewBox="0 0 24 24">
                      <rect x="5.5" y="4.5" width="4" height="15" rx="1" />
                      <rect x="14.5" y="4.5" width="4" height="15" rx="1" />
                    </svg>
                  ) : (
                    <svg className="w-8 h-8 fill-white translate-x-[1px]" viewBox="0 0 24 24">
                      <polygon points="6,4.5 19.5,12 6,19.5" />
                    </svg>
                  )}
                </button>

                {isSeries && seasons && seasons.length > 0 && (
                  <>
                    {nextEpisodeData && (
                      <button
                        type="button"
                        onClick={() => handleTriggerNextEpisode(true)}
                        data-no-tooltip="true"
                        className={iconBtnClass}
                        aria-label="Play Next"
                      >
                        <NextEpisodeIcon className="w-8 h-8" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openHoverMenu('episodes')}
                      data-no-tooltip="true"
                      className={iconBtnClass}
                      aria-label="Episodes"
                    >
                      <EpisodesStackIcon className="w-8 h-8" />
                    </button>
                  </>
                )}
              </div>

              {/* Mobile Bottom-Right: Speed, Quality (if >1), Subtitles/Audio — ALL menus open on RIGHT side */}
              <div className="flex items-center gap-3.5 shrink-0 z-10 pointer-events-auto">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setOpenMenu((p) => (p === 'speed' ? null : 'speed'))}
                    data-no-tooltip="true"
                    className={iconBtnClass}
                    aria-label="Playback Speed"
                  >
                    <PlaybackSpeedIcon className="w-8 h-8" />
                  </button>
                  {openMenu === 'speed' && (
                    <div className="fixed bottom-16 right-4 z-50" data-no-tooltip="true">
                      {renderSpeedPanel()}
                    </div>
                  )}
                </div>

                {hasMultipleQualities && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setOpenMenu((p) => (p === 'quality' ? null : 'quality'))}
                      data-no-tooltip="true"
                      className={iconBtnClass}
                      aria-label="Quality settings"
                    >
                      <QualitySlidersIcon className="w-8 h-8" />
                    </button>
                    {openMenu === 'quality' && (
                      <div className="fixed bottom-16 right-4 z-50" data-no-tooltip="true">
                        {renderQualityPanel()}
                      </div>
                    )}
                  </div>
                )}

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setOpenMenu((p) => (p === 'audio' ? null : 'audio'))}
                    data-no-tooltip="true"
                    className={iconBtnClass}
                    aria-label="Audio and Subtitles"
                  >
                    <SubtitlesBoxIcon className="w-8 h-8" />
                  </button>
                  {openMenu === 'audio' && (
                    <div className="fixed bottom-16 right-4 z-50" data-no-tooltip="true">
                      {renderAudioSubtitlesPanel()}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* ================= DESKTOP LAYOUT BOTTOM CONTROLS ================= */
            <div className="relative flex items-center justify-between gap-4 w-full">
              {/* Desktop Bottom-Left: Play/Pause (fixed width so volume never shifts!), Volume, Elapsed Time */}
              <div className="flex items-center gap-3.5 sm:gap-4.5 shrink-0 z-10">
                <button
                  type="button"
                  onClick={togglePlay}
                  data-no-tooltip="true"
                  className={`${iconBtnClass} ${isFullscreen ? 'w-11 h-11' : 'w-10 h-10'} shrink-0`}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? (
                    <svg
                      className={`${
                        isFullscreen
                          ? 'w-9 h-9 sm:w-[39px] sm:h-[39px]'
                          : 'w-8 h-8 sm:w-[34px] sm:h-[34px]'
                      } fill-white`}
                      viewBox="0 0 24 24"
                    >
                      <rect x="5.5" y="4.5" width="4" height="15" rx="1" />
                      <rect x="14.5" y="4.5" width="4" height="15" rx="1" />
                    </svg>
                  ) : (
                    <svg
                      className={`${
                        isFullscreen
                          ? 'w-9 h-9 sm:w-[39px] sm:h-[39px]'
                          : 'w-8 h-8 sm:w-[34px] sm:h-[34px]'
                      } fill-white translate-x-[1px]`}
                      viewBox="0 0 24 24"
                    >
                      <polygon points="6,4.5 19.5,12 6,19.5" />
                    </svg>
                  )}
                </button>

                {/* Volume Control Group */}
                <div className="flex items-center group/vol" data-no-tooltip="true">
                  <button
                    type="button"
                    onClick={toggleMute}
                    data-no-tooltip="true"
                    className={`${iconBtnClass} shrink-0`}
                    aria-label="Toggle mute"
                  >
                    {isMuted || volume === 0 ? (
                      <VolumeX
                        className={`${
                          isFullscreen
                            ? 'w-8 h-8 sm:w-[35px] sm:h-[35px] stroke-[1.7]'
                            : 'w-7 h-7 sm:w-[31px] sm:h-[31px] stroke-[1.7]'
                        }`}
                      />
                    ) : volume < 0.3 ? (
                      <Volume1
                        className={`${
                          isFullscreen
                            ? 'w-8 h-8 sm:w-[35px] sm:h-[35px] stroke-[1.7]'
                            : 'w-7 h-7 sm:w-[31px] sm:h-[31px] stroke-[1.7]'
                        }`}
                      />
                    ) : (
                      <Volume2
                        className={`${
                          isFullscreen
                            ? 'w-8 h-8 sm:w-[35px] sm:h-[35px] stroke-[1.7]'
                            : 'w-7 h-7 sm:w-[31px] sm:h-[31px] stroke-[1.7]'
                        }`}
                      />
                    )}
                  </button>
                  <div className="w-0 opacity-0 pointer-events-none group-hover/vol:w-20 sm:group-hover/vol:w-24 group-hover/vol:opacity-100 group-hover/vol:pointer-events-auto transition-all duration-200 ease-out flex items-center overflow-hidden pl-1.5">
                    <div className="relative w-18 sm:w-20 h-5 flex items-center cursor-pointer">
                      <div className="w-full h-1 bg-white/30 rounded-full overflow-hidden relative pointer-events-none">
                        <div
                          className="h-full bg-white rounded-full transition-all duration-75"
                          style={{ width: `${(isMuted ? 0 : volume) * 100}%` }}
                        />
                      </div>
                      <div
                        className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white shadow pointer-events-none"
                        style={{ left: `calc(${(isMuted ? 0 : volume) * 100}% - 6px)` }}
                      />
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={isMuted ? 0 : volume}
                        onChange={handleVolumeChange}
                        data-no-tooltip="true"
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        aria-label="Volume slider"
                      />
                    </div>
                  </div>
                </div>

                {/* Elapsed Time */}
                <div
                  className={`hidden xs:flex items-center font-normal text-white/90 font-sans tabular-nums tracking-tight drop-shadow-[0_1px_2.5px_rgba(0,0,0,0.5)] ${
                    isFullscreen ? 'text-sm sm:text-[15px]' : 'text-xs sm:text-sm'
                  }`}
                >
                  <span>{formatTime(currentTime)}</span>
                </div>
              </div>

              {/* Desktop Bottom-Center: Title + Non-bold Season/Episode number next to title (or E1 if 1 season) */}
              <div className="absolute left-1/2 -translate-x-1/2 flex items-baseline justify-center gap-2 text-center pointer-events-none max-w-[36%] sm:max-w-[44%] md:max-w-[50%] z-0 drop-shadow-[0_1px_3px_rgba(0,0,0,0.55)]">
                <span
                  className={`text-white font-medium truncate font-sans ${
                    isFullscreen ? 'text-base sm:text-lg md:text-[19px]' : 'text-sm sm:text-base md:text-[17px]'
                  }`}
                >
                  {title}
                </span>
                {seasonEpisodeTag && (
                  <span
                    className={`text-white/80 font-normal shrink-0 font-sans ${
                      isFullscreen ? 'text-sm sm:text-base md:text-[17px]' : 'text-xs sm:text-sm md:text-[15px]'
                    }`}
                  >
                    {seasonEpisodeTag}
                  </span>
                )}
              </div>

              {/* Desktop Bottom-Right: Hover menus aligned to right side (slightly larger in fullscreen) */}
              <div className={`relative flex items-center shrink-0 z-10 ${isFullscreen ? 'gap-4 sm:gap-5' : 'gap-3.5 sm:gap-4.5'}`}>
                {isVeryNarrowDesktop ? (
                  <div
                    onMouseEnter={() => openHoverMenu('settings')}
                    onMouseLeave={scheduleCloseHoverMenu}
                  >
                    <button
                      type="button"
                      onClick={() => setOpenMenu((prev) => (prev === 'settings' ? null : 'settings'))}
                      data-no-tooltip="true"
                      className={iconBtnClass}
                      aria-label="Player Settings"
                    >
                      <Settings
                        className={`${
                          isFullscreen
                            ? 'w-8 h-8 sm:w-[35px] sm:h-[35px] stroke-[1.7]'
                            : 'w-7.5 h-7.5 sm:w-[32px] sm:h-[32px] stroke-[1.7]'
                        }`}
                      />
                    </button>

                    {openMenu === 'settings' && (
                      <div
                        className="absolute bottom-full right-0 pb-3 z-50"
                        onMouseEnter={() => openHoverMenu('settings')}
                        onMouseLeave={scheduleCloseHoverMenu}
                        data-no-tooltip="true"
                      >
                        <div
                          style={{ isolation: 'isolate' }}
                          className="bg-black/55 backdrop-blur-xl border border-white/15 rounded-2xl shadow-2xl p-3 w-[310px] text-xs space-y-2.5"
                        >
                          <div className="flex items-center gap-1.5 border-b border-white/10 pb-2">
                            {hasMultipleQualities && (
                              <button
                                type="button"
                                onClick={() => setSettingsSubTab('quality')}
                                className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                                  settingsSubTab === 'quality'
                                    ? 'bg-white/20 text-white font-medium'
                                    : 'text-white/75 hover:bg-white/10'
                                }`}
                              >
                                Quality
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSettingsSubTab('speed')}
                              className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                                settingsSubTab === 'speed'
                                  ? 'bg-white/20 text-white font-medium'
                                  : 'text-white/75 hover:bg-white/10'
                              }`}
                            >
                              Speed
                            </button>
                            <button
                              type="button"
                              onClick={() => setSettingsSubTab('audio')}
                              className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                                settingsSubTab === 'audio'
                                  ? 'bg-white/20 text-white font-medium'
                                  : 'text-white/75 hover:bg-white/10'
                              }`}
                            >
                              Audio & Subtitles
                            </button>
                          </div>

                          {settingsSubTab === 'quality' && hasMultipleQualities && (
                            <div className="flex flex-wrap gap-1.5">
                              {availableQualities.map((q) => (
                                <button
                                  key={q.id}
                                  type="button"
                                  onClick={() => handleSelectQuality(q.levelIndex)}
                                  className={`px-2.5 py-1.5 rounded-lg flex items-center gap-1 cursor-pointer ${
                                    selectedLevelIndex === q.levelIndex
                                      ? 'bg-white/25 text-white font-medium'
                                      : 'bg-white/10 text-white/85 hover:bg-white/15'
                                  }`}
                                >
                                  {selectedLevelIndex === q.levelIndex && <Check className="w-3.5 h-3.5" />}
                                  <span>{q.label}</span>
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() => handleSelectQuality(-1)}
                                className={`px-2.5 py-1.5 rounded-lg flex items-center gap-1 cursor-pointer ${
                                  selectedLevelIndex === -1
                                    ? 'bg-white/25 text-white font-medium'
                                    : 'bg-white/10 text-white/85 hover:bg-white/15'
                                }`}
                              >
                                {selectedLevelIndex === -1 && <Check className="w-3.5 h-3.5" />}
                                <span>Auto</span>
                              </button>
                            </div>
                          )}

                          {settingsSubTab === 'speed' && (
                            <div className="flex flex-wrap gap-1.5">
                              {SPEED_OPTIONS.map((s) => (
                                <button
                                  key={s}
                                  type="button"
                                  onClick={() => handleSetSpeed(s)}
                                  className={`px-3 py-1.5 rounded-full font-medium cursor-pointer ${
                                    playbackSpeed === s
                                      ? 'bg-white/30 text-white'
                                      : 'bg-white/10 text-white/85 hover:bg-white/20'
                                  }`}
                                >
                                  {formatSpeedLabel(s)}
                                </button>
                              ))}
                            </div>
                          )}

                          {settingsSubTab === 'audio' && (
                            <div className="grid grid-cols-2 gap-3 max-h-44 overflow-y-auto no-scrollbar">
                              <div className="space-y-1">
                                <div className="text-[11px] text-white/60 px-1">Audio</div>
                                {effectiveAudioList.map((track) => (
                                  <button
                                    key={track.id}
                                    type="button"
                                    onClick={() => handleSelectAudioTrack(track.id)}
                                    className={`w-full text-left px-2 py-1 rounded flex items-center gap-1.5 cursor-pointer ${
                                      selectedAudioTrackId === track.id
                                        ? 'bg-white/15 text-white font-medium'
                                        : 'text-white/80 hover:bg-white/10'
                                    }`}
                                  >
                                    {selectedAudioTrackId === track.id && <Check className="w-3 h-3 shrink-0" />}
                                    <span className="truncate">{track.name}</span>
                                  </button>
                                ))}
                              </div>
                              <div className="space-y-1">
                                <div className="text-[11px] text-white/60 px-1">Subtitles</div>
                                <button
                                  type="button"
                                  onClick={() => handleSelectSubtitleTrack(null)}
                                  className={`w-full text-left px-2 py-1 rounded flex items-center gap-1.5 cursor-pointer ${
                                    selectedSubtitleTrackId === null
                                      ? 'bg-white/15 text-white font-medium'
                                      : 'text-white/80 hover:bg-white/10'
                                  }`}
                                >
                                  {selectedSubtitleTrackId === null && <Check className="w-3 h-3 shrink-0" />}
                                  <span>Off</span>
                                </button>
                                {availableSubtitleTracks.map((track) => (
                                  <button
                                    key={track.id}
                                    type="button"
                                    onClick={() => handleSelectSubtitleTrack(track.id)}
                                    className={`w-full text-left px-2 py-1 rounded flex items-center gap-1.5 cursor-pointer ${
                                      selectedSubtitleTrackId === track.id
                                        ? 'bg-white/15 text-white font-medium'
                                        : 'text-white/80 hover:bg-white/10'
                                    }`}
                                  >
                                    {selectedSubtitleTrackId === track.id && <Check className="w-3 h-3 shrink-0" />}
                                    <span className="truncate">{track.name}</span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    {/* 1. Audio & Subtitles Button */}
                    <div
                      onMouseEnter={() => openHoverMenu('audio')}
                      onMouseLeave={scheduleCloseHoverMenu}
                    >
                      <button
                        type="button"
                        onClick={() => setOpenMenu((prev) => (prev === 'audio' ? null : 'audio'))}
                        data-no-tooltip="true"
                        className={iconBtnClass}
                        aria-label="Audio and Subtitles"
                      >
                        <SubtitlesBoxIcon
                          className={`${
                            isFullscreen
                              ? 'w-9 h-9 sm:w-[39px] sm:h-[39px]'
                              : 'w-8 h-8 sm:w-[34px] sm:h-[34px]'
                          }`}
                        />
                      </button>

                      {openMenu === 'audio' && (
                        <div
                          className="absolute bottom-full right-0 pb-3 z-50"
                          onMouseEnter={() => openHoverMenu('audio')}
                          onMouseLeave={scheduleCloseHoverMenu}
                          data-no-tooltip="true"
                        >
                          {renderAudioSubtitlesPanel()}
                        </div>
                      )}
                    </div>

                    {/* 2. Quality Button (ONLY shown if >1 backend quality options exist) */}
                    {hasMultipleQualities && (
                      <div
                        onMouseEnter={() => openHoverMenu('quality')}
                        onMouseLeave={scheduleCloseHoverMenu}
                      >
                        <button
                          type="button"
                          onClick={() => setOpenMenu((prev) => (prev === 'quality' ? null : 'quality'))}
                          data-no-tooltip="true"
                          className={iconBtnClass}
                          aria-label="Quality settings"
                        >
                          <QualitySlidersIcon
                            className={`${
                              isFullscreen
                                ? 'w-9 h-9 sm:w-[39px] sm:h-[39px]'
                                : 'w-8 h-8 sm:w-[34px] sm:h-[34px]'
                            }`}
                          />
                        </button>

                        {openMenu === 'quality' && (
                          <div
                            className="absolute bottom-full right-0 pb-3 z-50"
                            onMouseEnter={() => openHoverMenu('quality')}
                            onMouseLeave={scheduleCloseHoverMenu}
                            data-no-tooltip="true"
                          >
                            {renderQualityPanel()}
                          </div>
                        )}
                      </div>
                    )}

                    {/* 3. Playback Speed Button */}
                    <div
                      onMouseEnter={() => openHoverMenu('speed')}
                      onMouseLeave={scheduleCloseHoverMenu}
                    >
                      <button
                        type="button"
                        onClick={() => setOpenMenu((prev) => (prev === 'speed' ? null : 'speed'))}
                        data-no-tooltip="true"
                        className={iconBtnClass}
                        aria-label="Playback Speed"
                      >
                        <PlaybackSpeedIcon
                          className={`${
                            isFullscreen
                              ? 'w-9 h-9 sm:w-[39px] sm:h-[39px]'
                              : 'w-8 h-8 sm:w-[34px] sm:h-[34px]'
                          }`}
                        />
                      </button>

                      {openMenu === 'speed' && (
                        <div
                          className="absolute bottom-full right-0 pb-3 z-50"
                          onMouseEnter={() => openHoverMenu('speed')}
                          onMouseLeave={scheduleCloseHoverMenu}
                          data-no-tooltip="true"
                        >
                          {renderSpeedPanel()}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* 4. Mini Screen (Desktop ONLY & opt-in via Settings) */}
                {isPiPSupported && enableMiniScreen && (
                  <button
                    type="button"
                    onClick={togglePictureInPicture}
                    data-no-tooltip="true"
                    className={`${iconBtnClass} ${isInPiP ? 'text-[#ff0000]' : 'text-white'}`}
                    aria-label={isInPiP ? 'Exit Mini Screen' : 'Mini Screen'}
                  >
                    <PictureInPicture2
                      className={`${
                        isFullscreen
                          ? 'w-8 h-8 sm:w-[35px] sm:h-[35px] stroke-[1.7]'
                          : 'w-7.5 h-7.5 sm:w-[31px] sm:h-[31px] stroke-[1.7]'
                      }`}
                    />
                  </button>
                )}

                {/* 5. Mirrored Fullscreen Button (Desktop ONLY) */}
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  data-no-tooltip="true"
                  className={iconBtnClass}
                  aria-label="Toggle Fullscreen"
                >
                  {isFullscreen ? (
                    <svg className="w-9 h-9 sm:w-[39px] sm:h-[39px]" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M4.5 4.5L10 10M10 5.5V10H5.5"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M19.5 19.5L14 14M14 18.5V14H18.5"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : (
                    <svg className="w-8 h-8 sm:w-[34px] sm:h-[34px]" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M10.2 10.2L4.5 4.5M4.5 9.2V4.5H9.2"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M13.8 13.8L19.5 19.5M19.5 14.8V19.5H14.8"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
