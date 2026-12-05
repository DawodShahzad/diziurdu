import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Tv } from 'lucide-react';
import {
  AdminSettings,
  Episode,
  FeedConfig,
  Show,
  TrailerItem
} from '../../types';
import { FeedRow, generateDailyFeeds } from '../../utils/feedEngine';
import { WatchProgressItem, isWatchedToCompletion } from '../../utils/watchProgress';
import { getActiveArtwork } from '../../utils/artworkRotator';
import { TvNavbar } from './TvNavbar';
import { TvSpotlight } from './TvSpotlight';
import {
  TV_ROW_GAP,
  TV_ROW_INFO_BLOCK_H,
  TV_ROW_LEFT_PAD,
  TV_ROW_TITLE_BLOCK_H,
  TvFeedRow
} from './TvFeedRow';
import { TvSearchView } from './TvSearchView';
import { TvDetailOverlay } from './TvDetailOverlay';
import { TvProfileSwitcher } from './TvProfileSwitcher';
import { TvLoginOverlay } from './TvLoginOverlay';
import { MediaImage } from '../MediaImage';
import { ShowTitleLogo } from '../ShowTitleLogo';
import { HydratedCloudState } from '../../services/backendSync';
import type { User } from '../../firebase';
import {
  isTvBackKey,
  isTvConfirmKey,
  TvContentFocus,
  TvFocusArea,
  TvNavSlot,
  TvPreviewContinuity,
  TvSpotlightButton,
  TvTab,
  TvTabMemory
} from './types';

interface TvExperienceProps {
  shows: Show[];
  feeds: FeedConfig[];
  currentTimeSlot: number;
  arrangementCycle: number;
  adminSettings: AdminSettings;
  watchlist: string[];
  likedShowIds: string[];
  watchHistory: Record<string, WatchProgressItem>;
  pageRecommendations: {
    all?: Show | null;
    movies?: Show | null;
    series?: Show | null;
  };
  heroShow?: Show | null;
  isLoggedIn: boolean;
  userAvatar: string;
  userName: string;
  isGlobalMuted: boolean;
  isBlockedByForeground: boolean;
  onPlayShow: (show: Show, explicitEpisode?: Episode | null) => void;
  onPlayTrailer?: (show: Show, trailer: TrailerItem) => void;
  onToggleWatchlist: (showId: string) => void;
  onToggleLike: (showId: string) => void;
  onOpenLogin: () => void;
  onTvSessionPaired?: (cloudState: HydratedCloudState, tvSessionToken: string) => void;
  onTvEmailAuthSuccess?: (user: User, extra?: { name?: string }) => void;
  onSignOut: () => void;
  onExitTvMode: () => void;
}

const NAV_SLOTS: TvNavSlot[] = ['profile', 'search', 'home', 'movies', 'series', 'watchlist'];
const TAB_ORDER: TvTab[] = ['search', 'home', 'movies', 'series', 'watchlist'];
const NAV_H = 66;
const ACTIVE_ROW_TOP_GAP = 6;

const createInitialTabMemory = (tab: TvTab): TvTabMemory => {
  if (tab === 'search') {
    return {
      focusedArea: 'search',
      lastContentFocus: 'search',
      spotlightButton: 'play',
      focusedRowIndex: 0,
      rowVirtualColMap: {}
    };
  }
  if (tab === 'watchlist') {
    return {
      focusedArea: 'rows',
      lastContentFocus: 'rows',
      spotlightButton: 'play',
      focusedRowIndex: 0,
      rowVirtualColMap: {}
    };
  }
  return {
    focusedArea: 'spotlight',
    lastContentFocus: 'spotlight',
    spotlightButton: 'play',
    focusedRowIndex: 0,
    rowVirtualColMap: {}
  };
};

export const TvExperience: React.FC<TvExperienceProps> = ({
  shows,
  feeds,
  currentTimeSlot,
  arrangementCycle,
  adminSettings,
  watchlist,
  likedShowIds,
  watchHistory,
  pageRecommendations,
  heroShow,
  isLoggedIn,
  userAvatar,
  userName,
  isGlobalMuted,
  isBlockedByForeground,
  onPlayShow,
  onPlayTrailer,
  onToggleWatchlist,
  onToggleLike,
  onOpenLogin,
  onTvSessionPaired,
  onTvEmailAuthSuccess,
  onSignOut,
  onExitTvMode
}) => {
  const [activeTab, setActiveTab] = useState<TvTab>('home');
  const [focusedArea, setFocusedArea] = useState<TvFocusArea>('spotlight');
  const [lastContentFocus, setLastContentFocus] = useState<TvContentFocus>('spotlight');
  const [focusedNavSlot, setFocusedNavSlot] = useState<TvNavSlot>('home');
  const [spotlightButton, setSpotlightButton] = useState<TvSpotlightButton>('play');
  const [focusedRowIndex, setFocusedRowIndex] = useState<number>(0);
  const [rowVirtualColMap, setRowVirtualColMap] = useState<Record<string, number>>({});

  // Slide transition animation when auto-switching tabs
  const [tabSlideAnim, setTabSlideAnim] = useState<{
    key: number;
    direction: 'left' | 'right' | 'none';
  }>({ key: 0, direction: 'none' });

  // Overlays inside TV UI (keep underlying grid & scroll memory intact)
  const [detailModalState, setDetailModalState] = useState<{
    show: Show;
    continuity: TvPreviewContinuity | null;
  } | null>(null);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState<boolean>(false);
  const [isTvLoginOpen, setIsTvLoginOpen] = useState<boolean>(false);

  // Back-pressed settled Spotlight state & bidirectional preview continuity
  const [isSpotlightSettledByBack, setIsSpotlightSettledByBack] = useState<boolean>(false);
  const [resumeContinuity, setResumeContinuity] = useState<TvPreviewContinuity | null>(null);

  // Suppress horizontal card slide animation during vertical row switches
  const [suppressHorizontalAnim, setSuppressHorizontalAnim] = useState<boolean>(false);
  const suppressHorizTimerRef = useRef<number | null>(null);
  const suppressHorizRafRef = useRef<number | null>(null);

  const triggerSuppressHorizontalAnim = useCallback(() => {
    if (suppressHorizTimerRef.current !== null) {
      window.clearTimeout(suppressHorizTimerRef.current);
      suppressHorizTimerRef.current = null;
    }
    if (suppressHorizRafRef.current !== null) {
      window.cancelAnimationFrame(suppressHorizRafRef.current);
      suppressHorizRafRef.current = null;
    }
    setSuppressHorizontalAnim(true);
    suppressHorizRafRef.current = window.requestAnimationFrame(() => {
      suppressHorizRafRef.current = window.requestAnimationFrame(() => {
        setSuppressHorizontalAnim(false);
        suppressHorizRafRef.current = null;
      });
    });
    suppressHorizTimerRef.current = window.setTimeout(() => {
      setSuppressHorizontalAnim(false);
      suppressHorizTimerRef.current = null;
    }, 60);
  }, []);

  useEffect(() => {
    return () => {
      if (suppressHorizTimerRef.current !== null) window.clearTimeout(suppressHorizTimerRef.current);
      if (suppressHorizRafRef.current !== null) window.cancelAnimationFrame(suppressHorizRafRef.current);
    };
  }, []);

  // Hold-key throttled paging state for Left/Right navigation in feed rows (3s -> 2s -> 1.5s)
  const rowHoldNavRef = useRef<{
    key: 'ArrowLeft' | 'ArrowRight' | null;
    stepCount: number;
    timerId: number | null;
  }>({ key: null, stepCount: 0, timerId: null });

  const clearRowHoldNav = useCallback(() => {
    if (rowHoldNavRef.current.timerId !== null) {
      window.clearTimeout(rowHoldNavRef.current.timerId);
    }
    rowHoldNavRef.current = { key: null, stepCount: 0, timerId: null };
  }, []);

  // Live preview playback timestamp ref for continuous handoff into TvDetailOverlay
  const previewContinuityRef = useRef<TvPreviewContinuity | null>(null);

  // Per-tab navigation memory
  const tabMemoriesRef = useRef<Record<TvTab, TvTabMemory>>({
    search: createInitialTabMemory('search'),
    home: createInitialTabMemory('home'),
    movies: createInitialTabMemory('movies'),
    series: createInitialTabMemory('series'),
    watchlist: createInitialTabMemory('watchlist')
  });

  useEffect(() => {
    tabMemoriesRef.current[activeTab] = {
      focusedArea,
      lastContentFocus,
      spotlightButton,
      focusedRowIndex,
      rowVirtualColMap
    };
  }, [activeTab, focusedArea, lastContentFocus, spotlightButton, focusedRowIndex, rowVirtualColMap]);

  // Responsive viewport measurements for pixel-exact 5.5 closed / 1 open + 2.5 closed geometry
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720
  }));

  useEffect(() => {
    const handleResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', handleResize, { passive: true });
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Freeze base daily feeds per show ID signature + slot + admin feeds
  const showsSignature = useMemo(() => shows.map((s) => s.id).join(','), [shows]);
  const baseFeedsSnapshot = useMemo(() => {
    return generateDailyFeeds(
      shows,
      watchHistory,
      watchlist,
      new Date(currentTimeSlot),
      feeds,
      arrangementCycle
    );
  }, [showsSignature, currentTimeSlot, feeds, arrangementCycle]);

  // Build hydrated rows & Spotlights per tab
  const { tabRows, tabSpotlights } = useMemo(() => {
    const showById = new Map<string, Show>();
    for (const s of shows) showById.set(s.id, s);

    const historyEntries = Object.values(watchHistory || {})
      .filter(Boolean)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    const buildContinueShows = (filterType?: 'movie' | 'series'): Show[] => {
      const list: Show[] = [];
      const seen = new Set<string>();
      for (const h of historyEntries) {
        if (!h.showId || seen.has(h.showId)) continue;
        const s = showById.get(h.showId);
        if (!s) continue;
        if (filterType && s.type !== filterType) continue;
        const isUnfinished =
          h.seasonNumber !== undefined ||
          h.episodeNumber !== undefined ||
          (s.type === 'movie' && !isWatchedToCompletion(h.currentTime, h.duration));
        if (isUnfinished && !h.completed) {
          seen.add(s.id);
          list.push(s);
        }
      }
      return list;
    };

    const hydrateRowsForFilter = (filterType?: 'movie' | 'series'): FeedRow[] => {
      const continueShows = buildContinueShows(filterType);
      let hadContinueRow = false;

      const filteredBase =
        filterType === undefined ? baseFeedsSnapshot : baseFeedsSnapshot.filter((r) => !r.isSpecialFeed);

      const rows = filteredBase
        .map((row) => {
          if (row.id === 'feed-continue-watching' || row.categoryKey === 'continue_watching') {
            hadContinueRow = true;
            return {
              ...row,
              title: 'Continue Watching',
              shows: continueShows
            };
          }
          const hydratedShows = row.shows
            .map((s) => showById.get(s.id) || s)
            .filter((s) => (filterType ? s.type === filterType : true));
          return {
            ...row,
            shows: hydratedShows
          };
        })
        .filter((row) => {
          if (row.id === 'feed-continue-watching' || row.categoryKey === 'continue_watching') {
            return row.shows.length >= 1;
          }
          return row.shows.length >= 2;
        });

      if (!hadContinueRow && continueShows.length >= 1) {
        rows.splice(rows.length > 0 ? 1 : 0, 0, {
          id: 'feed-continue-watching',
          title: 'Continue Watching',
          subtitle: 'Pick up right where you left off',
          categoryKey: 'continue_watching',
          shows: continueShows
        });
      }
      return rows;
    };

    // My List rows
    const myListRows: FeedRow[] = [];
    const allContinue = buildContinueShows();
    if (allContinue.length > 0) {
      myListRows.push({
        id: 'feed-continue-watching',
        title: 'Continue Watching',
        categoryKey: 'continue_watching',
        shows: allContinue
      });
    }
    const savedWatchlistShows = [...watchlist]
      .reverse()
      .map((id) => showById.get(id))
      .filter((s): s is Show => Boolean(s));
    if (savedWatchlistShows.length > 0) {
      myListRows.push({
        id: 'tv-my-list-saved',
        title: 'My List',
        categoryKey: 'watchlist',
        shows: savedWatchlistShows
      });
    }
    const likedShowsList = [...likedShowIds]
      .reverse()
      .map((id) => showById.get(id))
      .filter((s): s is Show => Boolean(s));
    if (likedShowsList.length > 0) {
      myListRows.push({
        id: 'tv-my-list-liked',
        title: "TV Shows & Movies You've Liked",
        categoryKey: 'liked',
        shows: likedShowsList
      });
    }

    const available = shows.filter((s) => s.isAvailable !== false);
    const eligible = available.filter((s) => s.is_recommended !== false);
    const pool = eligible.length > 0 ? eligible : available;

    const homeSpotlight =
      (pageRecommendations.all && pageRecommendations.all.isAvailable !== false
        ? pageRecommendations.all
        : null) ||
      (heroShow && heroShow.isAvailable !== false && heroShow.is_recommended !== false
        ? heroShow
        : pool[0]) ||
      null;

    const moviesSpotlight =
      (pageRecommendations.movies && pageRecommendations.movies.isAvailable !== false
        ? pageRecommendations.movies
        : null) ||
      pool.find((s) => s.type === 'movie') ||
      pool[0] ||
      null;

    const seriesSpotlight =
      (pageRecommendations.series && pageRecommendations.series.isAvailable !== false
        ? pageRecommendations.series
        : null) ||
      pool.find((s) => s.type === 'series') ||
      pool[0] ||
      null;

    return {
      tabRows: {
        search: [],
        home: hydrateRowsForFilter(),
        movies: hydrateRowsForFilter('movie'),
        series: hydrateRowsForFilter('series'),
        watchlist: myListRows
      } as Record<TvTab, FeedRow[]>,
      tabSpotlights: {
        search: null,
        home: homeSpotlight,
        movies: moviesSpotlight,
        series: seriesSpotlight,
        watchlist: null
      } as Record<TvTab, Show | null>
    };
  }, [
    shows,
    baseFeedsSnapshot,
    watchHistory,
    watchlist,
    likedShowIds,
    pageRecommendations,
    heroShow
  ]);

  const activeRows = tabRows[activeTab];
  const activeSpotlight = tabSpotlights[activeTab];
  const hasSpotlight = Boolean(activeSpotlight);

  // Reset Back-settled spotlight flag whenever the spotlight show itself changes
  useEffect(() => {
    setIsSpotlightSettledByBack(false);
  }, [activeSpotlight?.id]);

  const openDetailForShow = useCallback((targetShow: Show) => {
    clearRowHoldNav();
    setResumeContinuity(null);
    const snap =
      previewContinuityRef.current && previewContinuityRef.current.showId === targetShow.id
        ? { ...previewContinuityRef.current }
        : null;
    setDetailModalState({ show: targetShow, continuity: snap });
  }, [clearRowHoldNav]);

  const switchToTab = useCallback(
    (nextTab: TvTab, keepNavFocus: boolean) => {
      if (nextTab === activeTab) return;
      clearRowHoldNav();
      setResumeContinuity(null);
      setIsSpotlightSettledByBack(false);
      triggerSuppressHorizontalAnim();

      const prevIdx = TAB_ORDER.indexOf(activeTab);
      const nextIdx = TAB_ORDER.indexOf(nextTab);
      const direction: 'left' | 'right' = nextIdx >= prevIdx ? 'right' : 'left';

      const mem = tabMemoriesRef.current[nextTab] || createInitialTabMemory(nextTab);
      setActiveTab(nextTab);
      setFocusedNavSlot(nextTab);
      setSpotlightButton(mem.spotlightButton);
      setFocusedRowIndex(mem.focusedRowIndex);
      setRowVirtualColMap(mem.rowVirtualColMap);

      const nextHasSpotlight = Boolean(tabSpotlights[nextTab]);
      const nextRowsLen = tabRows[nextTab].length;

      let resolvedContent: TvContentFocus = mem.lastContentFocus;
      if (nextTab === 'search') {
        resolvedContent = 'search';
      } else if (resolvedContent === 'spotlight' && !nextHasSpotlight) {
        resolvedContent = 'rows';
      } else if (resolvedContent === 'rows' && nextRowsLen === 0 && nextHasSpotlight) {
        resolvedContent = 'spotlight';
      }
      setLastContentFocus(resolvedContent);

      if (keepNavFocus) {
        setFocusedArea('nav');
      } else {
        setFocusedArea(resolvedContent);
      }

      setTabSlideAnim((prev) => ({ key: prev.key + 1, direction }));
    },
    [activeTab, tabSpotlights, tabRows, clearRowHoldNav, triggerSuppressHorizontalAnim]
  );

  // Safe current row / virtual col tracking
  const safeRowIndex = Math.max(0, Math.min(focusedRowIndex, Math.max(0, activeRows.length - 1)));
  const currentRow = activeRows[safeRowIndex];
  const rawVirtualCol = currentRow ? (rowVirtualColMap[currentRow.id] ?? 0) : 0;

  // Fresh callback for stepping horizontally in the current active row (supports throttled key hold)
  const stepRowHorizontalRef = useRef<(direction: 'left' | 'right') => void>(() => {});
  stepRowHorizontalRef.current = (direction: 'left' | 'right') => {
    if (!currentRow) return;
    setSuppressHorizontalAnim(false);
    setResumeContinuity(null);
    const isTop10 = Boolean(currentRow.showRankNumbers);
    const len = currentRow.shows.length;
    const isCyclic = !isTop10 && len >= 2;
    setRowVirtualColMap((prev) => {
      const cur = prev[currentRow.id] ?? 0;
      const nextVirtual =
        direction === 'left'
          ? Math.max(0, cur - 1)
          : isCyclic
          ? cur + 1
          : Math.min(Math.max(0, len - 1), cur + 1);
      if (nextVirtual === cur) return prev;
      return { ...prev, [currentRow.id]: nextVirtual };
    });
  };

  // Exact card geometry: 5.5 closed 3:5 cards in below rows / 1 open 16:9 + 2.5 closed 3:5 in active row
  const targetClosedW = Math.floor((viewport.w - TV_ROW_LEFT_PAD - 5 * TV_ROW_GAP) / 5.5);
  const cardHeight = Math.max(
    170,
    Math.min(Math.round(targetClosedW * (5 / 3)), Math.round(viewport.h * 0.48))
  );

  const spotlightH = Math.round(
    Math.max(330, Math.min(viewport.h * 0.65, viewport.h - NAV_H - 138))
  );
  const spotlightBlockTotalH = hasSpotlight ? NAV_H + spotlightH + 16 : 74;
  const inactiveRowTotalH = TV_ROW_TITLE_BLOCK_H + cardHeight + 12;

  // Keep opened card visible even when user backed out to Top Nav!
  const isShowingRowsStage =
    activeTab !== 'search' &&
    activeRows.length > 0 &&
    (focusedArea === 'rows' || (focusedArea === 'nav' && lastContentFocus === 'rows'));

  const stageTranslateY = isShowingRowsStage
    ? Math.max(0, spotlightBlockTotalH + safeRowIndex * inactiveRowTotalH - (NAV_H + ACTIVE_ROW_TOP_GAP))
    : 0;

  const isNavbarTransparent = Boolean(
    hasSpotlight && activeTab !== 'search' && !isShowingRowsStage
  );

  const isBackgroundPreviewsPaused = Boolean(
    isBlockedByForeground || detailModalState || isProfileMenuOpen || isTvLoginOpen
  );

  // Clear hold-paging timers whenever focus leaves rows or an overlay blocks TV navigation
  useEffect(() => {
    if (
      focusedArea !== 'rows' ||
      isBlockedByForeground ||
      detailModalState ||
      isProfileMenuOpen ||
      isTvLoginOpen
    ) {
      clearRowHoldNav();
    }
  }, [focusedArea, isBlockedByForeground, detailModalState, isProfileMenuOpen, isTvLoginOpen, clearRowHoldNav]);

  useEffect(() => {
    return () => clearRowHoldNav();
  }, [clearRowHoldNav]);

  // Strict 6-button + multi-Back D-pad Navigation Engine
  useEffect(() => {
    if (isBlockedByForeground || detailModalState || isProfileMenuOpen || isTvLoginOpen) return;

    const scheduleHoldStep = (holdKey: 'ArrowLeft' | 'ArrowRight') => {
      const nextStep = rowHoldNavRef.current.stepCount + 1;
      // Tiered dwell pacing: 3000ms before 2nd step -> 2000ms before 3rd -> 1500ms minimum onward
      const delayMs = nextStep <= 2 ? 3000 : nextStep === 3 ? 2000 : 1500;
      rowHoldNavRef.current.timerId = window.setTimeout(() => {
        if (rowHoldNavRef.current.key !== holdKey) return;
        rowHoldNavRef.current.stepCount += 1;
        stepRowHorizontalRef.current(holdKey === 'ArrowLeft' ? 'left' : 'right');
        scheduleHoldStep(holdKey);
      }, delayMs);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (rowHoldNavRef.current.key === e.key) {
          clearRowHoldNav();
        }
      }
    };

    const handleWindowBlur = () => {
      clearRowHoldNav();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey) return;

      // When focused inside Search body, TvSearchView owns keyboard/results D-pad handling
      if (focusedArea === 'search' && activeTab === 'search') return;

      const isArrow =
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown';
      const isBack = isTvBackKey(e);
      const isConfirm = isTvConfirmKey(e);

      if (!isArrow && !isBack && !isConfirm) return;
      e.preventDefault();
      e.stopPropagation();

      // 1. TOP NAVIGATION BAR FOCUS
      if (focusedArea === 'nav') {
        const slotIdx = NAV_SLOTS.indexOf(focusedNavSlot);
        if (e.key === 'ArrowLeft') {
          const nextSlot = NAV_SLOTS[Math.max(0, slotIdx - 1)];
          setFocusedNavSlot(nextSlot);
          if (nextSlot !== 'profile') {
            switchToTab(nextSlot, true);
          }
          return;
        }
        if (e.key === 'ArrowRight') {
          const nextSlot = NAV_SLOTS[Math.min(NAV_SLOTS.length - 1, slotIdx + 1)];
          setFocusedNavSlot(nextSlot);
          if (nextSlot !== 'profile') {
            switchToTab(nextSlot, true);
          }
          return;
        }
        if (e.key === 'ArrowDown') {
          if (activeTab === 'search') {
            setFocusedArea('search');
            setLastContentFocus('search');
          } else if (lastContentFocus === 'rows' && activeRows.length > 0) {
            triggerSuppressHorizontalAnim();
            setFocusedArea('rows');
          } else if (hasSpotlight) {
            setFocusedArea('spotlight');
            setLastContentFocus('spotlight');
          } else if (activeRows.length > 0) {
            triggerSuppressHorizontalAnim();
            setFocusedArea('rows');
            setLastContentFocus('rows');
          }
          return;
        }
        if (isBack) {
          // Pressing Back again restores selector straight back onto the opened card / Spotlight / Search
          if (activeTab === 'search') {
            setFocusedArea('search');
            setLastContentFocus('search');
          } else if (lastContentFocus === 'rows' && activeRows.length > 0) {
            triggerSuppressHorizontalAnim();
            setFocusedArea('rows');
          } else if (hasSpotlight) {
            setFocusedArea('spotlight');
            setLastContentFocus('spotlight');
          } else if (activeRows.length > 0) {
            triggerSuppressHorizontalAnim();
            setFocusedArea('rows');
            setLastContentFocus('rows');
          }
          return;
        }
        if (isConfirm) {
          if (focusedNavSlot === 'profile') {
            setIsProfileMenuOpen(true);
          } else if (activeTab === 'search') {
            setFocusedArea('search');
            setLastContentFocus('search');
          } else if (lastContentFocus === 'rows' && activeRows.length > 0) {
            triggerSuppressHorizontalAnim();
            setFocusedArea('rows');
          } else if (hasSpotlight) {
            setFocusedArea('spotlight');
            setLastContentFocus('spotlight');
          } else if (activeRows.length > 0) {
            triggerSuppressHorizontalAnim();
            setFocusedArea('rows');
            setLastContentFocus('rows');
          }
          return;
        }
        return;
      }

      // 2. SPOTLIGHT FOCUS
      if (focusedArea === 'spotlight') {
        if (e.key === 'ArrowLeft') {
          setSpotlightButton('play');
          return;
        }
        if (e.key === 'ArrowRight') {
          setSpotlightButton('info');
          return;
        }
        if (isBack) {
          setIsSpotlightSettledByBack(true);
          setFocusedNavSlot(activeTab);
          setLastContentFocus('spotlight');
          setFocusedArea('nav');
          return;
        }
        if (e.key === 'ArrowUp') {
          setFocusedNavSlot(activeTab);
          setLastContentFocus('spotlight');
          setFocusedArea('nav');
          return;
        }
        if (e.key === 'ArrowDown') {
          if (activeRows.length > 0) {
            setIsSpotlightSettledByBack(false);
            setResumeContinuity(null);
            triggerSuppressHorizontalAnim();
            setLastContentFocus('rows');
            setFocusedArea('rows');
          }
          return;
        }
        if (isConfirm) {
          if (!activeSpotlight) return;
          if (spotlightButton === 'play') {
            onPlayShow(activeSpotlight);
          } else {
            openDetailForShow(activeSpotlight);
          }
          return;
        }
        return;
      }

      // 3. FEED ROWS FOCUS
      if (focusedArea === 'rows') {
        if (isBack) {
          clearRowHoldNav();
          // Move selector to current tab in nav while KEEPING card opened without selector around it
          setFocusedNavSlot(activeTab);
          setLastContentFocus('rows');
          setFocusedArea('nav');
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          if (!currentRow) return;
          // Ignore raw keyboard auto-repeat bursts; rely cleanly on our tiered hold-paging timer
          if (e.repeat) {
            return;
          }
          const dirKey = e.key;
          clearRowHoldNav();
          rowHoldNavRef.current = { key: dirKey, stepCount: 1, timerId: null };
          stepRowHorizontalRef.current(dirKey === 'ArrowLeft' ? 'left' : 'right');
          scheduleHoldStep(dirKey);
          return;
        }
        if (e.key === 'ArrowUp') {
          clearRowHoldNav();
          setResumeContinuity(null);
          triggerSuppressHorizontalAnim();
          if (safeRowIndex > 0) {
            setFocusedRowIndex(safeRowIndex - 1);
          } else if (hasSpotlight) {
            setIsSpotlightSettledByBack(false);
            setLastContentFocus('spotlight');
            setFocusedArea('spotlight');
            setSpotlightButton('play');
          } else {
            setFocusedNavSlot(activeTab);
            setLastContentFocus('rows');
            setFocusedArea('nav');
          }
          return;
        }
        if (e.key === 'ArrowDown') {
          clearRowHoldNav();
          setResumeContinuity(null);
          triggerSuppressHorizontalAnim();
          if (safeRowIndex < activeRows.length - 1) {
            setFocusedRowIndex(safeRowIndex + 1);
          } else if (hasSpotlight) {
            // Cyclic vertical wrap back up to Spotlight from the last row!
            setFocusedRowIndex(0);
            setIsSpotlightSettledByBack(false);
            setLastContentFocus('spotlight');
            setFocusedArea('spotlight');
            setSpotlightButton('play');
          } else if (activeRows.length > 1) {
            // My List (no Spotlight): cyclic wrap back to row 0
            setFocusedRowIndex(0);
          }
          return;
        }
        if (isConfirm) {
          clearRowHoldNav();
          if (!currentRow || currentRow.shows.length === 0) return;
          const len = currentRow.shows.length;
          const isCyclic = !currentRow.showRankNumbers && len >= 2;
          const actualIdx = isCyclic
            ? ((rawVirtualCol % len) + len) % len
            : Math.max(0, Math.min(rawVirtualCol, len - 1));
          const selectedShow = currentRow.shows[actualIdx];
          if (selectedShow) {
            openDetailForShow(selectedShow);
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    window.addEventListener('keyup', handleKeyUp, { capture: true });
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      window.removeEventListener('keyup', handleKeyUp, { capture: true });
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [
    isBlockedByForeground,
    detailModalState,
    isProfileMenuOpen,
    isTvLoginOpen,
    focusedArea,
    lastContentFocus,
    focusedNavSlot,
    activeTab,
    hasSpotlight,
    spotlightButton,
    activeSpotlight,
    activeRows.length,
    safeRowIndex,
    currentRow,
    rawVirtualCol,
    switchToTab,
    onPlayShow,
    openDetailForShow,
    clearRowHoldNav,
    triggerSuppressHorizontalAnim
  ]);

  const slideAnimClass =
    tabSlideAnim.direction === 'right'
      ? 'tv-tab-slide-from-right'
      : tabSlideAnim.direction === 'left'
      ? 'tv-tab-slide-from-left'
      : '';

  return (
    <div className="fixed inset-0 z-[50] bg-[#0a0a0c] text-white overflow-hidden select-none">
      <style>{`
        @keyframes tvTabSlideFromRight {
          from { opacity: 0.45; transform: translate3d(34px, 0, 0); }
          to { opacity: 1; transform: translate3d(0, 0, 0); }
        }
        @keyframes tvTabSlideFromLeft {
          from { opacity: 0.45; transform: translate3d(-34px, 0, 0); }
          to { opacity: 1; transform: translate3d(0, 0, 0); }
        }
        .tv-tab-slide-from-right {
          animation: tvTabSlideFromRight 250ms cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .tv-tab-slide-from-left {
          animation: tvTabSlideFromLeft 250ms cubic-bezier(0.22, 1, 0.36, 1) both;
        }
      `}</style>

      {/* Top TV Navigation Bar (transparent over Spotlight) */}
      <TvNavbar
        activeTab={activeTab}
        focusedArea={focusedArea}
        focusedNavSlot={focusedNavSlot}
        isTransparent={isNavbarTransparent}
        isLoggedIn={isLoggedIn}
        userAvatar={userAvatar}
        userName={userName}
        platformName={adminSettings.platformName || 'DIZI'}
        useCustomLogo={adminSettings.useCustomLogo}
        customLogoUrl={adminSettings.customLogoUrl}
        onSelectNavSlot={(slot) => {
          setFocusedNavSlot(slot);
          if (slot === 'profile') {
            setFocusedArea('nav');
            setIsProfileMenuOpen(true);
          } else {
            switchToTab(slot, true);
          }
        }}
      />

      {/* Main Viewport Canvas */}
      <div className="relative w-full h-full overflow-hidden">
        <div key={tabSlideAnim.key} className={`w-full h-full ${slideAnimClass}`}>
          {activeTab === 'search' ? (
            <TvSearchView
              shows={shows}
              isActive={activeTab === 'search'}
              isNavFocused={focusedArea === 'nav'}
              isBlockedByForeground={Boolean(
                isBlockedByForeground || detailModalState || isProfileMenuOpen || isTvLoginOpen
              )}
              onSelectShow={openDetailForShow}
              onReturnToNav={() => {
                setFocusedNavSlot('search');
                setLastContentFocus('search');
                setFocusedArea('nav');
              }}
            />
          ) : (
            <div
              className="w-full will-change-transform"
              style={{
                transform: `translate3d(0, -${stageTranslateY}px, 0)`,
                transition: 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)'
              }}
            >
              {/* Spotlight Banner (Home, Movies, Series) */}
              {activeSpotlight && (
                <div
                  className="transition-opacity duration-300"
                  style={{
                    opacity: isShowingRowsStage ? 0.08 : 1
                  }}
                >
                  <TvSpotlight
                    show={activeSpotlight}
                    watchProgress={watchHistory[activeSpotlight.id]}
                    isSpotlightFocused={focusedArea === 'spotlight'}
                    focusedButton={spotlightButton}
                    isNavFocused={focusedArea === 'nav'}
                    isActiveView={!isShowingRowsStage}
                    isPreviewPaused={isBackgroundPreviewsPaused}
                    isGlobalMuted={isGlobalMuted}
                    heightPx={spotlightH}
                    forceSettledByBack={isSpotlightSettledByBack}
                    resumeContinuity={!isShowingRowsStage ? resumeContinuity : null}
                    onClearResumeContinuity={() => setResumeContinuity(null)}
                    previewContinuityRef={previewContinuityRef}
                    onPlay={(s) => onPlayShow(s)}
                    onOpenInfo={openDetailForShow}
                  />
                </div>
              )}

              {/* Feed Rows Stack */}
              {activeRows.length > 0 ? (
                <div className={hasSpotlight ? 'pb-6' : 'pt-[74px] pb-16'}>
                  {activeRows.map((row, rIdx) => {
                    const isActiveRow = isShowingRowsStage && safeRowIndex === rIdx;
                    const isRowFocused = focusedArea === 'rows' && safeRowIndex === rIdx;
                    const vCol = rowVirtualColMap[row.id] ?? 0;

                    const isScrolledAbove = isShowingRowsStage && rIdx < safeRowIndex;

                    return (
                      <div
                        key={`${activeTab}-${row.id}`}
                        style={{
                          opacity: isScrolledAbove ? 0 : 1,
                          pointerEvents: isScrolledAbove ? 'none' : 'auto',
                          transition: 'opacity 260ms ease-out'
                        }}
                      >
                        <TvFeedRow
                          row={row}
                          isActiveRow={isActiveRow}
                          isRowFocused={isRowFocused}
                          isDulled={!isActiveRow}
                          focusedVirtualCol={vCol}
                          cardHeight={cardHeight}
                          suppressHorizontalAnim={suppressHorizontalAnim}
                          watchHistory={watchHistory}
                          isPreviewPaused={isBackgroundPreviewsPaused}
                          isGlobalMuted={isGlobalMuted}
                          resumeContinuity={isActiveRow ? resumeContinuity : null}
                          onClearResumeContinuity={() => setResumeContinuity(null)}
                          previewContinuityRef={previewContinuityRef}
                          onSelectCard={(clickedVCol, clickedShow) => {
                            if (isRowFocused && clickedVCol === vCol) {
                              openDetailForShow(clickedShow);
                            } else {
                              if (rIdx !== safeRowIndex || focusedArea !== 'rows') {
                                triggerSuppressHorizontalAnim();
                              }
                              setResumeContinuity(null);
                              setFocusedArea('rows');
                              setLastContentFocus('rows');
                              setFocusedRowIndex(rIdx);
                              setRowVirtualColMap((prev) => ({
                                ...prev,
                                [row.id]: clickedVCol
                              }));
                            }
                          }}
                        />
                      </div>
                    );
                  })}

                  {/* Bottom Cyclic Spotlight Peek when on the last feed row */}
                  {activeSpotlight && (
                    <div
                      onClick={() => {
                        triggerSuppressHorizontalAnim();
                        setIsSpotlightSettledByBack(false);
                        setFocusedRowIndex(0);
                        setLastContentFocus('spotlight');
                        setFocusedArea('spotlight');
                        setSpotlightButton('play');
                      }}
                      className="mt-4 px-[52px] cursor-pointer"
                    >
                      <div className="relative w-full h-[180px] rounded-t-[16px] overflow-hidden bg-black">
                        <MediaImage
                          src={
                            activeSpotlight.desktopRecommendationBackdropUrl ||
                            getActiveArtwork(activeSpotlight)?.backdropUrl ||
                            activeSpotlight.backdropUrl ||
                            ''
                          }
                          fallbackTitle={activeSpotlight.title}
                          loading="lazy"
                          className="w-full h-full object-cover object-top opacity-70"
                        />
                        <div
                          className="absolute inset-0"
                          style={{
                            background:
                              'linear-gradient(90deg, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.3) 55%, transparent 100%)'
                          }}
                        />
                        <div className="absolute bottom-4 left-8 w-[240px] aspect-[2.5/1]">
                          <ShowTitleLogo
                            show={activeSpotlight}
                            fillContainer={true}
                            align="left"
                            verticalAlign="bottom"
                            noShadow={true}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="w-full h-[70vh] flex flex-col items-center justify-center text-center px-12 pt-[66px]">
                  <div className="w-16 h-16 rounded-full bg-white/10 flex items-center justify-center mb-4">
                    <Tv className="w-8 h-8 text-zinc-400" />
                  </div>
                  <h2 className="text-2xl font-bold text-white mb-2">
                    {activeTab === 'watchlist' ? 'Your List Is Empty' : 'Nothing Available Yet'}
                  </h2>
                  <p className="text-sm text-zinc-400 max-w-md">
                    {activeTab === 'watchlist'
                      ? 'Add series or movies to My List from More Info to access them right here.'
                      : 'Switch tabs using the Left or Right arrow keys to explore more titles.'}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* TV Watch / More Info & Episodes Overlay */}
      {detailModalState && (
        <TvDetailOverlay
          show={shows.find((s) => s.id === detailModalState.show.id) || detailModalState.show}
          allShows={shows}
          watchlist={watchlist}
          likedShowIds={likedShowIds}
          watchHistory={watchHistory}
          isGlobalMuted={isGlobalMuted}
          isBlockedByForeground={Boolean(isBlockedByForeground || isProfileMenuOpen || isTvLoginOpen)}
          initialPreviewState={detailModalState.continuity}
          onPlayShow={onPlayShow}
          onPlayTrailer={onPlayTrailer}
          onToggleWatchlist={onToggleWatchlist}
          onToggleLike={onToggleLike}
          onClose={(exitContinuity) => {
            setDetailModalState(null);
            if (exitContinuity) {
              setResumeContinuity(exitContinuity);
            }
          }}
        />
      )}

      {/* TV Account / Profile Menu (Log In / Log Out / Exit TV Mode) */}
      {isProfileMenuOpen && (
        <TvProfileSwitcher
          isLoggedIn={isLoggedIn}
          userName={userName}
          userAvatar={userAvatar}
          spotlightShow={tabSpotlights.home || shows[0] || null}
          onOpenLogin={() => {
            setIsProfileMenuOpen(false);
            if (onTvSessionPaired || onTvEmailAuthSuccess) {
              setIsTvLoginOpen(true);
            } else {
              onOpenLogin();
            }
          }}
          onSignOut={onSignOut}
          onExitTvMode={() => {
            setIsProfileMenuOpen(false);
            onExitTvMode();
          }}
          onClose={() => setIsProfileMenuOpen(false)}
        />
      )}

      {/* Dedicated TV Login Overlay (Use Phone QR + 8-digit pairing / Use Remote QWERTY) */}
      {isTvLoginOpen && (
        <TvLoginOverlay
          platformName={adminSettings.platformName || 'DIZI'}
          useCustomLogo={adminSettings.useCustomLogo}
          customLogoUrl={adminSettings.customLogoUrl}
          onTvSessionPaired={(cloudState, token) => {
            setIsTvLoginOpen(false);
            onTvSessionPaired?.(cloudState, token);
          }}
          onEmailAuthSuccess={(fbUser, extra) => {
            setIsTvLoginOpen(false);
            onTvEmailAuthSuccess?.(fbUser, extra);
          }}
          onClose={() => setIsTvLoginOpen(false)}
        />
      )}
    </div>
  );
};
