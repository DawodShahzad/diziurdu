import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import fullBackupData from './full_backup.json';
import { Show, FeedConfig, AdminSettings, CastMember, VideoSourceType, NotificationItem, Episode, TrailerItem, CategoryItem, ProfilePictureGroup, DetailsOriginMeta, AdDeviceLayout, PwaStatusBarMode, PwaStatusBarPageKey } from './types';
import { NotFound404Page } from './components/NotFound404Page';
import { LegalAboutFullPage, LegalAboutPageType } from './components/LegalAboutFullPage';
import { acquireScrollLock, releaseScrollLock, forceReleaseScrollLock } from './utils/scrollLock';

let hasInitialHomeLoadedOnce = false;

// Extract full database contents directly from full_backup.json
const DB_SHOWS: Show[] = (fullBackupData && Array.isArray((fullBackupData as any).shows))
  ? ((fullBackupData as any).shows as Show[])
  : [];

const DB_FEEDS: FeedConfig[] = (fullBackupData && Array.isArray((fullBackupData as any).feeds))
  ? ((fullBackupData as any).feeds as FeedConfig[])
  : [];

const DB_SETTINGS: AdminSettings = (fullBackupData && (fullBackupData as any).adminSettings)
  ? ((fullBackupData as any).adminSettings as AdminSettings)
  : {
      platformName: 'Dizi Urdu',
      enableWhereToWatch: true,
      enableHorizontalEpisodes: true,
      autoplayHoverTrailers: true,
      ambientGlowIntensity: 'high',
      dailymotionScriptUrl: 'https://geo.dailymotion.com/libs/player/x8lr5.js',
      mobileNavbarStyle: 'floating',
      mobileNavbarTheme: 'solid',
      mobileNavbarShowLabels: true,
      showMobileNotifications: true,
      mobileRecommendationStyle: 'portrait',
      useNoPreviewButtonsFor2x3Recommendation: false,
      useFullSizeMoreInfoByDefault: false,
      backdropDarkness: 35,
      enableStretchableCards: true,
      showTop10Badges: true,
      modernTop10RankList: true,
      top10RankStyle: 'modern',
      desktopNavbarStyle: 'classic',
      desktopFeedScrollMode: 'free',
      shareStyle: 'classic',
      signupTileEnabled: false,
      signupTileLayouts: ['desktop', 'tablet', 'mobile'],
      alertPosterEnabled: false,
      alertPosterButtonAction: 'close',
      alertPosterLayouts: ['desktop', 'tablet', 'mobile']
    };

const DB_CATEGORIES: CategoryItem[] = (fullBackupData && Array.isArray((fullBackupData as any).categoriesList))
  ? ((fullBackupData as any).categoriesList as CategoryItem[])
  : [];

const DB_PROFILE_GROUPS: ProfilePictureGroup[] = (fullBackupData && Array.isArray((fullBackupData as any).profilePictureGroups))
  ? ((fullBackupData as any).profilePictureGroups as ProfilePictureGroup[])
  : [];

const DB_NOTIFICATIONS: NotificationItem[] = (fullBackupData && Array.isArray((fullBackupData as any).notifications))
  ? ((fullBackupData as any).notifications as NotificationItem[])
  : [];

import { generateDailyFeeds } from './utils/feedEngine';
import { Navbar } from './components/Navbar';
import { DiziLogo } from './components/DiziLogo';
import { HeroRecommendation } from './components/HeroRecommendation';
import { FeedStrip } from './components/FeedStrip';
import { DetailModal } from './components/DetailModal';
import { CastPoolModal } from './components/CastPoolModal';
import { AdminDashboardPage } from './components/AdminDashboardPage';
import { DownloadAppModal } from './components/DownloadAppModal';
import { WatchlistModal } from './components/WatchlistModal';
import { EditProfilePage } from './components/EditProfilePage';
import { AppSettingsModal } from './components/AppSettingsModal';
import { RequestContentModal } from './components/RequestContentModal';
import { CustomPlayer } from './components/CustomPlayer';
import { EmbedPlayerModal, isEmbedVideo, parseTimeToSeconds } from './components/EmbedPlayerModal';
import {
  enterMobileImmersiveLandscape,
  exitMobileImmersiveLandscape,
  lockDeviceLandscape,
  isMobileDevice as detectOrientationMobile
} from './utils/orientationLock';
import { Footer } from './components/Footer';
import { CategoriesView, CATEGORIES_DATA } from './components/CategoriesView';
import { ShowCard, setGlobalPreviewBlocked } from './components/ShowCard';
import { SpecialFeedPage } from './components/SpecialFeedPage';
import { SpecialSingleFeed } from './components/SpecialSingleFeed';
import { BrowseByGenreRow, GenreItem, DEFAULT_GENRES } from './components/BrowseByGenreRow';
import { StartFromFirstEpisodeRow } from './components/StartFromFirstEpisodeRow';
import { EmptyListCard } from './components/EmptyListCard';
import { GlobalTooltip } from './components/GlobalTooltip';
import { OfflineAlertBar, DesktopOfflineBanner, useOfflineStatus } from './components/OfflineAlertBar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { MobileSearchModal } from './components/MobileSearchModal';
import { MobileProfileModal } from './components/MobileProfileModal';
import { MobilePosterActionSheet } from './components/MobilePosterActionSheet';
import { ShareTitleDesktopPage } from './components/ShareTitleDesktopPage';
import { ShareModal } from './components/ShareModal';
import { ShareArrowIcon } from './components/ShareArrowIcon';
import { ProfileLockScreen } from './components/ProfileLockScreen';
import { LoginPage } from './components/LoginPage';
import { SignupTileBanner } from './components/SignupTileBanner';
import { AdTileBanner } from './components/AdTileBanner';
import { SearchAdCard } from './components/SearchAdCard';
import { NarrowAdBar } from './components/NarrowAdBar';
import { AlertPosterModal } from './components/AlertPosterModal';
import { Film, Tv, Sparkles, Filter, ChevronRight, ChevronLeft, ArrowLeft, Bookmark, X, Menu, Bell, Check, Plus } from 'lucide-react';
import {
  applySeenNotificationState,
  markNotificationsSeen,
  hasUnseenNotifications
} from './utils/notificationState';
import {
  WatchProgressItem,
  EpisodeProgressItem,
  isWatchedToCompletion,
  getEpisodeNextAppearOffsetSec
} from './utils/watchProgress';
import { resolveShowShareMeta } from './utils/shareMeta';
import { MediaImage } from './components/MediaImage';
import { DesktopTop10Page } from './components/DesktopTop10Page';
import { detectIsMobileDevice, detectIsTabletDevice } from './utils/deviceLayout';
import { usePWAInstall } from './hooks/usePWAInstall';
import { PWAInstallPopout } from './components/PWAInstallPopout';
import { MobileTopAppBanner } from './components/MobileTopAppBanner';
import { triggerHaptic } from './utils/haptics';
import {
  resolveShowPlaybackState,
  formatCompactEpisodeTag,
  hasMultipleSeasons,
  findNextEpisodeInShow
} from './utils/episodeLabel';
import { TvExperience } from './components/tv/TvExperience';
import { MyTvPairPage } from './components/MyTvPairPage';
import {
  auth,
  onAuthStateChanged,
  signOutFirebase,
  consumeGoogleRedirectResult,
  requiresEmailVerification,
  syncUserDirectoryToFirestore,
  deleteUserDirectoryFromFirestore,
  reauthenticateCurrentUserForDelete,
  deleteCurrentFirebaseUser,
  formatFirebaseAuthError,
  getStoredTvSessionToken,
  setStoredTvSessionToken,
  type AuthCredential,
  type User,
} from './firebase';
import {
  CLOUD_SYNC_FLUSH_MS,
  LAST_AUTH_UID_KEY,
  applyRealTop10RankingsToShows,
  clearCloudWatchHistory,
  clearCloudWatchlist,
  clearDirtyQueue,
  clearPendingGuestMerge,
  deleteCloudAccountData,
  fetchCachedTop10Rankings,
  fetchVersionedCatalog,
  flushDirtyDeltasToCloud,
  hydrateAndMergeAccountOnSignIn,
  hydrateEpisodeRowsToWatchHistory,
  loadPendingGuestMerge,
  queueEpisodeProgressDelta,
  queueLikeDelta,
  queueProfileDelta,
  queueWatchlistDelta,
  removeCloudShowHistory,
  revokeTvSessionOnServer,
  saveAdminCatalogSliceDebounced,
  shouldPersistLocalProgressCheckpoint,
  type GuestSnapshot,
  type HydratedCloudState,
} from './services/backendSync';
import { resolveSignedInFallbackAvatarUrl } from './utils/profiles';
import { FallbackAvatarImg } from './components/FallbackAvatarImg';
import {
  clearProfilePinUnlock,
  isProfilePinUnlockedForUid,
  markProfilePinUnlockedForUid,
  registerPinTabLifecycle,
} from './utils/pinSessionSync';

function mixHexWithBlack(hex: string | undefined, factor: number): string {
  if (!hex || typeof hex !== 'string') return '#000000';
  const clean = hex.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return '#000000';
  const r = Math.max(0, Math.min(255, Math.round(parseInt(full.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(full.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(full.slice(4, 6), 16) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

const DEFAULT_PWA_STATUS_BAR_CONFIG: Record<PwaStatusBarPageKey, PwaStatusBarMode> = {
  home: 'transparent',
  detail: 'transparent',
  player: 'black',
  categories: 'transparent',
  top10: 'transparent',
  search: 'black',
  profile: 'transparent',
  login: 'transparent'
};

const HERO_RECOMMENDATION_TTL_MS = 10 * 60 * 1000; // 10 minutes

function getPinnedOrRotatingRecommendation(pool: Show[], storageKey: string, forceRotate = false): Show | null {
  if (!pool || pool.length === 0) return null;
  if (pool.length === 1) return pool[0];

  const now = Date.now();
  let lastId: string | null = null;
  let lastTimestamp = 0;

  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      if (raw.trim().startsWith('{')) {
        const parsed = JSON.parse(raw) as { id?: unknown; timestamp?: unknown };
        if (typeof parsed?.id === 'string' && parsed.id) {
          lastId = parsed.id;
        }
        if (typeof parsed?.timestamp === 'number' && Number.isFinite(parsed.timestamp)) {
          lastTimestamp = parsed.timestamp;
        }
      } else {
        // Legacy plain string ID without timestamp -> expire cleanly on next reload
        lastId = raw;
        lastTimestamp = 0;
      }
    }
  } catch {}

  const isWithinWindow = lastTimestamp > 0 && now - lastTimestamp < HERO_RECOMMENDATION_TTL_MS;

  if (!forceRotate && lastId && isWithinWindow) {
    const existing = pool.find((s) => s.id === lastId);
    if (existing) return existing;
  }

  // Pick a fresh recommendation on explicit rotation, first visit, expired (>10m) reload, or missing show
  const differentShows = lastId ? pool.filter((s) => s.id !== lastId) : pool;
  const candidates = differentShows.length > 0 ? differentShows : pool;
  const chosenIndex = Math.floor(Math.random() * candidates.length);
  const chosen = candidates[chosenIndex];

  try {
    localStorage.setItem(storageKey, JSON.stringify({ id: chosen.id, timestamp: now }));
  } catch {}

  return chosen;
}

export default function App() {
  const currentBackupExportTime = (fullBackupData as any)?.exported_at || '';
  const isOffline = useOfflineStatus();

  // Synchronize state directly from full_backup.json on first load with zero mock data
  const [shows, setShows] = useState<Show[]>(() => {
    try {
      const saved = localStorage.getItem('cineflix_shows');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Reject any legacy mock data (e.g., old mock IDs)
          const hasLegacyMock = parsed.some((s: any) => s.id === 'kurulus-osman' || s.id === 'teskilat' || s.id === 'alparslan' || s.id === 'cukurova');
          if (!hasLegacyMock) {
            return parsed;
          }
        }
      }
    } catch {}
    return DB_SHOWS;
  });

  const [feeds, setFeeds] = useState<FeedConfig[]>(() => {
    try {
      const saved = localStorage.getItem('cineflix_feeds_v2');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    try {
      localStorage.setItem('cineflix_feeds_v2', JSON.stringify(DB_FEEDS));
    } catch {}
    return DB_FEEDS;
  });

  const [adminSettings, setAdminSettings] = useState<AdminSettings>(() => {
    try {
      const saved = localStorage.getItem('cineflix_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    try {
      localStorage.setItem('cineflix_settings', JSON.stringify(DB_SETTINGS));
    } catch {}
    return DB_SETTINGS;
  });

  const platformName = adminSettings.platformName?.trim() || 'Dizi Urdu';

  // Listen to cross-tab platform name / branding change events
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'cineflix_settings' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (parsed) {
            setAdminSettings((prev) => {
              if (JSON.stringify(prev) === JSON.stringify({ ...prev, ...parsed })) {
                return prev;
              }
              return { ...prev, ...parsed };
            });
          }
        } catch {}
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => {
      window.removeEventListener('storage', handleStorageChange);
    };
  }, []);

  const [notifications, setNotifications] = useState<NotificationItem[]>(() => {
    try {
      const cachedTime = localStorage.getItem('diziurdu_db_exported_at');
      if (!cachedTime || cachedTime !== currentBackupExportTime) {
        return applySeenNotificationState(DB_NOTIFICATIONS);
      }
      const saved = localStorage.getItem('cineflix_notifications');
      if (saved) return applySeenNotificationState(JSON.parse(saved));
    } catch {}
    return applySeenNotificationState(DB_NOTIFICATIONS);
  });

  // Track page reload count in browser storage so that after 3 reloads it changes row arrangement
  const [reloadCount] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    try {
      const current = parseInt(localStorage.getItem('dizi_reload_count') || '0', 10);
      const next = current + 1;
      localStorage.setItem('dizi_reload_count', String(next));
      return next;
    } catch {
      return 0;
    }
  });

  const arrangementCycle = Math.floor(reloadCount / 3);

  // Session-frozen feed clock: refreshes ONLY when user reloads/reopens the page (never mid-session)
  const [currentTimeSlot] = useState<number>(() => Date.now());

  useEffect(() => {
    localStorage.setItem('cineflix_notifications', JSON.stringify(notifications));
  }, [notifications]);

  const [watchlist, setWatchlist] = useState<string[]>(() => {
    const saved = localStorage.getItem('cineflix_watchlist');
    return saved ? JSON.parse(saved) : [];
  });

  const [likedShowIds, setLikedShowIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('cineflix_liked_shows');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [heroShow, setHeroShow] = useState<Show | null>(shows[0] || null);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<CategoryItem | null>(null);
  const [catFilterTypeMode, setCatFilterTypeMode] = useState<'all' | 'movie' | 'series'>('all');
  const [categoryRandomHeroShow, setCategoryRandomHeroShow] = useState<Show | null>(null);
  const [selectedShowForDetail, setSelectedShowForDetail] = useState<Show | null>(null);

  useEffect(() => {
    setCatFilterTypeMode('all');
  }, [selectedCategoryFilter?.id]);
  const [legalAboutPage, setLegalAboutPage] = useState<LegalAboutPageType | null>(() => {
    if (typeof window === 'undefined') return null;
    const p = (window.location.pathname.replace(/\/+$/, '') || '/').toLowerCase();
    if (p === '/privacy-policy') return 'privacy';
    if (p === '/terms-of-service') return 'terms';
    if (p === '/about') return 'about';
    return null;
  });
  const selectedShowRef = useRef<Show | null>(null);
  const isClosingViaPopstateRef = useRef<boolean>(false);
  useEffect(() => {
    selectedShowRef.current = selectedShowForDetail;
  }, [selectedShowForDetail]);
  const [detailVideoMode, setDetailVideoMode] = useState<'trailer' | 'episode'>('trailer');
  const [detailSubView, setDetailSubView] = useState<'main' | 'cast' | 'blog'>('main');
  const [detailEpisodeId, setDetailEpisodeId] = useState<string | null>(null);
  const [detailTrailerId, setDetailTrailerId] = useState<string | null>(null);
  const [selectedActorForPool, setSelectedActorForPool] = useState<CastMember | null>(null);

  // Admin Categories state: synced with localStorage and admin categories tab
  const [categoriesList, setCategoriesList] = useState<CategoryItem[]>(() => {
    try {
      const saved = localStorage.getItem('cineflix_custom_categories');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    try {
      localStorage.setItem('cineflix_custom_categories', JSON.stringify(DB_CATEGORIES));
    } catch {}
    return DB_CATEGORIES;
  });

  // On localhost, automatically query the disk database on page load so any changes to full_backup.json take effect immediately
  useEffect(() => {
    fetch('/api/database')
      .then((res) => {
        if (!res.ok) throw new Error('Not found');
        return res.json();
      })
      .then((data) => {
        if (data && Array.isArray(data.shows) && data.shows.length > 0) {
          setShows(data.shows);
          if (Array.isArray(data.feeds)) setFeeds(data.feeds);
          if (data.adminSettings) setAdminSettings(data.adminSettings);
          if (Array.isArray(data.categoriesList)) setCategoriesList(data.categoriesList);
          if (Array.isArray(data.notifications)) setNotifications(applySeenNotificationState(data.notifications));
          if (data.exported_at) {
            try {
              localStorage.setItem('diziurdu_db_exported_at', data.exported_at);
            } catch {}
          }
          try {
            localStorage.setItem('cineflix_shows', JSON.stringify(data.shows));
            if (Array.isArray(data.feeds)) localStorage.setItem('cineflix_feeds_v2', JSON.stringify(data.feeds));
            if (data.adminSettings) localStorage.setItem('cineflix_settings', JSON.stringify(data.adminSettings));
            if (Array.isArray(data.categoriesList)) localStorage.setItem('cineflix_custom_categories', JSON.stringify(data.categoriesList));
            if (Array.isArray(data.notifications)) {
              localStorage.setItem(
                'cineflix_notifications',
                JSON.stringify(applySeenNotificationState(data.notifications))
              );
            }
          } catch {}
        }
      })
      .catch(() => {});
  }, []);

  // Hydrate versioned Admin Catalog slices from Cloudflare D1 (304 Not Modified when unchanged)
  // and apply 15-minute cached real watch-time Top 10 rankings (zero extra DB writes)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [catalogRes, top10Res] = await Promise.all([
        fetchVersionedCatalog(),
        fetchCachedTop10Rankings(),
      ]);
      if (cancelled) return;

      if (catalogRes.changed && catalogRes.bundle?.slices) {
        const s = catalogRes.bundle.slices;
        if (Array.isArray(s.shows) && s.shows.length > 0) {
          const ranked = applyRealTop10RankingsToShows(s.shows as Show[], top10Res);
          setShows(ranked);
          try {
            localStorage.setItem('cineflix_shows', JSON.stringify(ranked));
          } catch {}
        } else if (top10Res) {
          setShows((prev) => applyRealTop10RankingsToShows(prev, top10Res));
        }
        if (Array.isArray(s.feeds) && s.feeds.length > 0) {
          setFeeds(s.feeds as FeedConfig[]);
          try {
            localStorage.setItem('cineflix_feeds_v2', JSON.stringify(s.feeds));
          } catch {}
        }
        if (s.settings && typeof s.settings === 'object') {
          setAdminSettings((prev) => {
            const merged = { ...prev, ...(s.settings as AdminSettings) };
            try {
              localStorage.setItem('cineflix_settings', JSON.stringify(merged));
            } catch {}
            return merged;
          });
        }
        if (Array.isArray(s.categories) && s.categories.length > 0) {
          setCategoriesList(s.categories as CategoryItem[]);
          try {
            localStorage.setItem('cineflix_custom_categories', JSON.stringify(s.categories));
          } catch {}
        }
        if (Array.isArray(s.notifications) && s.notifications.length > 0) {
          const reconciled = applySeenNotificationState(s.notifications as NotificationItem[]);
          setNotifications(reconciled);
          try {
            localStorage.setItem('cineflix_notifications', JSON.stringify(reconciled));
          } catch {}
        }
      } else if (top10Res) {
        setShows((prev) => applyRealTop10RankingsToShows(prev, top10Res));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'cineflix_custom_categories' && e.newValue) {
        try {
          setCategoriesList(JSON.parse(e.newValue));
        } catch {}
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  // Sync document title dynamically with platformName and dedicated info pages
  useEffect(() => {
    if (selectedShowForDetail) return;
    if (legalAboutPage === 'privacy') {
      document.title = `Privacy Policy – ${platformName}`;
    } else if (legalAboutPage === 'terms') {
      document.title = `Terms of Service – ${platformName}`;
    } else if (legalAboutPage === 'about') {
      document.title = `About & FAQ – ${platformName}`;
    } else {
      document.title = `${platformName} – Discover Cast, Official Trailers, and Urdu Dubbed Turkish Dramas`;
    }
  }, [platformName, selectedShowForDetail, legalAboutPage]);

  // Stable recommendations within the current page session; rotate fresh only on full page reload/refresh (or mobile triple tap)
  const [pageRecommendations, setPageRecommendations] = useState<{
    all: Show | null;
    series: Show | null;
    movies: Show | null;
  }>(() => {
    const initialPool: Show[] = (shows.length > 0 ? shows : DB_SHOWS).filter((s: Show) => s.isAvailable !== false);
    const eligibleAll = initialPool.filter((s: Show) => s.is_recommended !== false);
    const poolAll = eligibleAll.length > 0 ? eligibleAll : initialPool;

    const eligibleSeries = initialPool.filter((s: Show) => s.type === 'series' && s.is_recommended !== false);
    const poolSeries = eligibleSeries.length > 0 ? eligibleSeries : initialPool.filter((s: Show) => s.type === 'series');

    const eligibleMovies = initialPool.filter((s: Show) => s.type === 'movie' && s.is_recommended !== false);
    const poolMovies = eligibleMovies.length > 0 ? eligibleMovies : initialPool.filter((s: Show) => s.type === 'movie');

    return {
      all: getPinnedOrRotatingRecommendation(poolAll, 'dizi_pinned_rec_all', false) || poolAll[0] || null,
      series: getPinnedOrRotatingRecommendation(poolSeries, 'dizi_pinned_rec_series', false) || poolSeries[0] || poolAll[0] || null,
      movies: getPinnedOrRotatingRecommendation(poolMovies, 'dizi_pinned_rec_movies', false) || poolMovies[0] || poolAll[0] || null,
    };
  });

  // Keep recommendations synced if shows updates without rotating if pinned show still exists
  useEffect(() => {
    setPageRecommendations((prev) => {
      const availableShows = shows.filter((s) => s.isAvailable !== false);
      const eligibleAll = availableShows.filter((s) => s.is_recommended !== false);
      const poolAll = eligibleAll.length > 0 ? eligibleAll : availableShows;

      const eligibleSeries = availableShows.filter((s) => s.type === 'series' && s.is_recommended !== false);
      const poolSeries = eligibleSeries.length > 0 ? eligibleSeries : availableShows.filter((s) => s.type === 'series');

      const eligibleMovies = availableShows.filter((s) => s.type === 'movie' && s.is_recommended !== false);
      const poolMovies = eligibleMovies.length > 0 ? eligibleMovies : availableShows.filter((s) => s.type === 'movie');

      const nextAll = (prev.all && poolAll.find((s) => s.id === prev.all?.id)) || getPinnedOrRotatingRecommendation(poolAll, 'dizi_pinned_rec_all', false) || poolAll[0] || null;
      const nextSeries = (prev.series && poolSeries.find((s) => s.id === prev.series?.id)) || getPinnedOrRotatingRecommendation(poolSeries, 'dizi_pinned_rec_series', false) || poolSeries[0] || poolAll[0] || null;
      const nextMovies = (prev.movies && poolMovies.find((s) => s.id === prev.movies?.id)) || getPinnedOrRotatingRecommendation(poolMovies, 'dizi_pinned_rec_movies', false) || poolMovies[0] || poolAll[0] || null;

      if (prev.all?.id === nextAll?.id && prev.series?.id === nextSeries?.id && prev.movies?.id === nextMovies?.id) {
        return prev;
      }

      return {
        all: nextAll,
        series: nextSeries,
        movies: nextMovies,
      };
    });
  }, [shows]);

  // Feed and row arrangement remain frozen for the entire session (only refreshed on page reload/reopen)

  const [isWatchlistModalOpen, setIsWatchlistModalOpen] = useState<boolean>(false);
  const [isDownloadModalOpen, setIsDownloadModalOpen] = useState<boolean>(false);
  const [isAdminPanelOpen, setIsAdminPanelOpen] = useState<boolean>(() => {
    // Check if user navigated to admin panel via query param ?admin or hash #admin or path /admin
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const hash = window.location.hash.toLowerCase();
      const pathname = window.location.pathname.toLowerCase();
      return (
        urlParams.get('admin') === '1' ||
        urlParams.get('admin') === 'true' ||
        urlParams.has('admin') ||
        hash === '#admin' ||
        pathname === '/admin'
      );
    }
    return false;
  });

  const [adminEditingFeedId, setAdminEditingFeedId] = useState<string | undefined>(undefined);
  const [selectedSpecialFeed, setSelectedSpecialFeed] = useState<{
    feed: FeedConfig;
    shows: Show[];
  } | null>(null);

  const [isTvRoute, setIsTvRoute] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const p = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    return p === '/tv' || p.startsWith('/tv/');
  });

  const [isMyTvRoute, setIsMyTvRoute] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const p = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    return p === '/mytv' || p === '/tv8';
  });

  const [myTvInitialCode, setMyTvInitialCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return new URLSearchParams(window.location.search).get('code') || '';
    } catch {
      return '';
    }
  });

  // Listen to popstate and hashchange so navigating to #admin or changing URL opens the admin panel immediately
  useEffect(() => {
    const handleUrlChange = () => {
      const urlParams = new URLSearchParams(window.location.search);
      const hash = window.location.hash.toLowerCase();
      const pathname = window.location.pathname.toLowerCase();
      const shouldOpenAdmin =
        urlParams.get('admin') === '1' ||
        urlParams.get('admin') === 'true' ||
        urlParams.has('admin') ||
        hash === '#admin' ||
        pathname === '/admin';
      setIsAdminPanelOpen(shouldOpenAdmin);

      if (!window.history.state?.isFullPlayer) {
        const cleanP = pathname.replace(/\/+$/, '');
        setIsTvRoute(cleanP === '/tv' || cleanP.startsWith('/tv/'));
        const onMyTv = cleanP === '/mytv' || cleanP === '/tv8';
        setIsMyTvRoute(onMyTv);
        if (onMyTv) {
          setMyTvInitialCode(urlParams.get('code') || '');
        }
      }
    };

    window.addEventListener('popstate', handleUrlChange);
    window.addEventListener('hashchange', handleUrlChange);
    return () => {
      window.removeEventListener('popstate', handleUrlChange);
      window.removeEventListener('hashchange', handleUrlChange);
    };
  }, []);

  // Keyboard shortcuts: Ctrl+Shift+A (Admin Panel) & Ctrl+Shift+T (TV Layout on PC/Laptop)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'A' || e.key === 'a')) {
        e.preventDefault();
        setIsAdminPanelOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'T' || e.key === 't')) {
        if (!detectIsMobileDevice() && !detectIsTabletDevice()) {
          e.preventDefault();
          setIsTvRoute((prev) => {
            const next = !prev;
            try {
              window.history.pushState({}, '', next ? '/tv' : '/');
            } catch {}
            return next;
          });
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState<boolean>(false);
  const [isAppSettingsModalOpen, setIsAppSettingsModalOpen] = useState<boolean>(false);
  const [isRequestContentModalOpen, setIsRequestContentModalOpen] = useState<boolean>(false);
  // Default logged out on first visit / clean export; only logged in once user signs up or logs in
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(() => {
    try {
      return localStorage.getItem('cineflix_is_logged_in') === 'true';
    } catch {
      return false;
    }
  });

  // Resolve the 1st picture of the 1st enabled profile picture row as default avatar
  const getDefaultProfileAvatar = (): string => {
    let groups: any[] = [];
    try {
      const savedGroups = localStorage.getItem('cineflix_profile_picture_groups');
      if (savedGroups) {
        const parsed = JSON.parse(savedGroups);
        if (Array.isArray(parsed) && parsed.length > 0) groups = parsed;
      }
    } catch {}
    if (groups.length === 0) {
      groups = (DB_PROFILE_GROUPS && DB_PROFILE_GROUPS.length > 0)
        ? DB_PROFILE_GROUPS
        : (((fullBackupData as any)?.profilePictureGroups) || []);
    }
    const firstGroup =
      groups.find((g: any) => g && g.enabled !== false && !g.isHidden && Array.isArray(g.images) && g.images.length > 0) ||
      groups[0];
    if (firstGroup) {
      if (Array.isArray(firstGroup.images) && firstGroup.images.length > 0) {
        return firstGroup.images[0];
      }
      if (Array.isArray((firstGroup as any).avatars) && (firstGroup as any).avatars.length > 0) {
        return (firstGroup as any).avatars[0]?.url || (firstGroup as any).avatars[0];
      }
    }
    return resolveSignedInFallbackAvatarUrl(adminSettings);
  };

  // User Profile state: keep empty when signed out so UI uses transparent default avatar PNG
  const [userAvatar, setUserAvatar] = useState<string>(() => {
    try {
      if (localStorage.getItem('cineflix_is_logged_in') !== 'true') {
        return '';
      }
      const saved = localStorage.getItem('cineflix_user_avatar');
      if (saved) return saved;
    } catch {}
    return '';
  });

  // Keep chosen profile picture saved in local browser storage
  useEffect(() => {
    if (userAvatar) {
      try {
        localStorage.setItem('cineflix_user_avatar', userAvatar);
      } catch {}
    }
  }, [userAvatar]);

  const [userName, setUserName] = useState<string>(() => {
    return localStorage.getItem('cineflix_user_name') || '';
  });
  const [userHandle, setUserHandle] = useState<string>(() => {
    return localStorage.getItem('cineflix_user_handle') || '';
  });
  const [userEmail, setUserEmail] = useState<string>(() => {
    return localStorage.getItem('cineflix_user_email') || '';
  });
  const [userWhatsapp, setUserWhatsapp] = useState<string>(() => {
    return localStorage.getItem('cineflix_user_whatsapp') || '';
  });
  const [userGender, setUserGender] = useState<string>(() => {
    return localStorage.getItem('cineflix_user_gender') || '';
  });
  const [googlePhotoUrl, setGooglePhotoUrl] = useState<string>(() => {
    try {
      return localStorage.getItem('dizi_google_photo_url') || '';
    } catch {
      return '';
    }
  });
  const [firebaseUid, setFirebaseUid] = useState<string | null>(null);
  const [pendingGoogleLinkFromRedirect, setPendingGoogleLinkFromRedirect] = useState<{
    email: string;
    credential: AuthCredential;
  } | null>(null);
  useEffect(() => {
    try {
      localStorage.removeItem('cineflix_user_password');
    } catch {}
  }, []);

  // Profile Lock State (4-digit PIN required when logged in and enabled; shared across open tabs of the same account UID)
  const [isProfileLocked, setIsProfileLocked] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const loggedIn = localStorage.getItem('cineflix_is_logged_in') === 'true';
      if (!loggedIn) return false;
      const isEnabled = localStorage.getItem('dizi_profile_lock_enabled') === 'true';
      const savedUid = localStorage.getItem(LAST_AUTH_UID_KEY) || '';
      const isSessionUnlocked = isProfilePinUnlockedForUid(savedUid);
      return isEnabled && !isSessionUnlocked;
    } catch {
      return false;
    }
  });
  const [postAuthSplash, setPostAuthSplash] = useState<{
    active: boolean;
    mode: 'loading' | 'pin' | 'glide_home';
    avatarReady: boolean;
  }>({ active: false, mode: 'loading', avatarReady: false });
  const [isUnlockGlidingActive, setIsUnlockGlidingActive] = useState<boolean>(false);
  const [isPwaExitConfirmOpen, setIsPwaExitConfirmOpen] = useState<boolean>(false);
  const postAuthSplashActiveRef = useRef<boolean>(false);
  const postAuthFlowRunIdRef = useRef<number>(0);
  const firebaseUidRef = useRef<string | null>(firebaseUid);
  useEffect(() => {
    firebaseUidRef.current = firebaseUid;
  }, [firebaseUid]);
  useEffect(() => {
    return registerPinTabLifecycle((ev) => {
      if (ev.type === 'pin_unlocked') {
        const currentUid = firebaseUidRef.current || auth.currentUser?.uid || '';
        if (!ev.uid || !currentUid || ev.uid === currentUid) {
          try {
            sessionStorage.setItem('dizi_profile_unlocked', 'true');
          } catch {}
          setIsProfileLocked(false);
          setIsUnlockGlidingActive(false);
          postAuthSplashActiveRef.current = false;
          setPostAuthSplash({ active: false, mode: 'loading', avatarReady: false });
        }
      } else if (ev.type === 'pin_cleared') {
        try {
          sessionStorage.removeItem('dizi_profile_unlocked');
        } catch {}
      }
    });
  }, []);
  const isOverlayLockActive = isProfileLocked || postAuthSplash.active;

  // Shared Title Desktop Page state (/share/:slug) & click origin metadata for exact card collapse animations
  const [sharedTitleShow, setSharedTitleShow] = useState<Show | null>(null);
  const [isShareOverlayClosing, setIsShareOverlayClosing] = useState<boolean>(false);
  const [isShareClosingGlareFading, setIsShareClosingGlareFading] = useState<boolean>(false);
  const sharedTitleShowRef = useRef<Show | null>(null);
  const shareBackStackRef = useRef<Show[]>([]);
  useEffect(() => {
    sharedTitleShowRef.current = sharedTitleShow;
    if (!sharedTitleShow) {
      setIsShareOverlayClosing(false);
      setIsShareClosingGlareFading(false);
    }
  }, [sharedTitleShow]);
  useEffect(() => {
    if (!isShareOverlayClosing) {
      setIsShareClosingGlareFading(false);
      return;
    }
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setIsShareClosingGlareFading(true);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [isShareOverlayClosing]);
  const [detailOriginMeta, setDetailOriginMeta] = useState<DetailsOriginMeta | null>(null);
  const [is404Page, setIs404Page] = useState<boolean>(false);
  const [isLoginPageOpen, setIsLoginPageOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const p = window.location.pathname.replace(/\/+$/, '');
    return p === '/login' || p === '/signup';
  });
  const [loginInitialMode, setLoginInitialMode] = useState<'login' | 'create'>(() => {
    if (typeof window === 'undefined') return 'login';
    const p = window.location.pathname.replace(/\/+$/, '');
    return p === '/signup' ? 'create' : 'login';
  });
  const openedLoginFromSiteRef = useRef<boolean>(false);
  const pendingLoginLogoRectRef = useRef<DOMRect | null>(null);
  const [loginLogoGlide, setLoginLogoGlide] = useState<{
    startLeft: number;
    startTop: number;
    startWidth: number;
    startHeight: number;
    dx: number;
    dy: number;
    targetScale: number;
    active: boolean;
  } | null>(null);
  const [isAlertPosterDismissed, setIsAlertPosterDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return sessionStorage.getItem('dizi_alert_poster_dismissed') === 'true';
    } catch {
      return false;
    }
  });
  const [hasAlertLoadDelayElapsed, setHasAlertLoadDelayElapsed] = useState<boolean>(false);
  const [alertDelayTick, setAlertDelayTick] = useState<number>(0);
  const [alertDismissCount, setAlertDismissCount] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    try {
      const parsed = parseInt(localStorage.getItem('dizi_alert_dismiss_count') || '0', 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      return 0;
    }
  });
  const [alertActionCount, setAlertActionCount] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    try {
      const parsed = parseInt(localStorage.getItem('dizi_alert_action_count') || '0', 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      return 0;
    }
  });
  const alertActionTriggeredRef = useRef<boolean>(false);

  const [hasNarrowBarDelayElapsed, setHasNarrowBarDelayElapsed] = useState<boolean>(false);
  const [activeOverlayAd, setActiveOverlayAd] = useState<'none' | 'alert_poster' | 'narrow_bar'>('none');

  const resolveAdDelayMs = (
    mode: 'fixed' | 'random' | undefined,
    minSeconds: number | undefined,
    maxSeconds: number | undefined
  ): number => {
    const safeMin = Math.max(5, Number.isFinite(minSeconds as number) ? Number(minSeconds) : 5);
    if (mode === 'random') {
      const safeMax = Math.max(
        safeMin + 5,
        Number.isFinite(maxSeconds as number) ? Number(maxSeconds) : Math.max(safeMin + 15, 25)
      );
      return Math.round((safeMin + Math.random() * (safeMax - safeMin)) * 1000);
    }
    return safeMin * 1000;
  };

  useEffect(() => {
    setHasAlertLoadDelayElapsed(false);
    if (!adminSettings.alertPosterEnabled) return;
    const delayMs = resolveAdDelayMs(
      adminSettings.alertPosterDelayMode,
      adminSettings.alertPosterDelaySeconds ?? 5,
      adminSettings.alertPosterDelayMaxSeconds ?? 25
    );
    const timer = window.setTimeout(() => {
      setHasAlertLoadDelayElapsed(true);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [
    alertDelayTick,
    adminSettings.alertPosterEnabled,
    adminSettings.alertPosterDelayMode,
    adminSettings.alertPosterDelaySeconds,
    adminSettings.alertPosterDelayMaxSeconds
  ]);

  useEffect(() => {
    setHasNarrowBarDelayElapsed(false);
    if (!adminSettings.narrowAdBarEnabled) return;
    const delayMs = resolveAdDelayMs(
      adminSettings.narrowAdBarDelayMode,
      adminSettings.narrowAdBarDelaySeconds ?? 5,
      adminSettings.narrowAdBarDelayMaxSeconds ?? 25
    );
    const timer = window.setTimeout(() => {
      setHasNarrowBarDelayElapsed(true);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [
    alertDelayTick,
    adminSettings.narrowAdBarEnabled,
    adminSettings.narrowAdBarDelayMode,
    adminSettings.narrowAdBarDelaySeconds,
    adminSettings.narrowAdBarDelayMaxSeconds
  ]);

  useEffect(() => {
    const handleResetAlert = () => {
      try {
        sessionStorage.removeItem('dizi_alert_poster_dismissed');
        localStorage.removeItem('dizi_alert_dismiss_count');
        localStorage.removeItem('dizi_alert_action_count');
      } catch {}
      alertActionTriggeredRef.current = false;
      setAlertDismissCount(0);
      setAlertActionCount(0);
      setIsAlertPosterDismissed(false);
      setIsNarrowAdBarDismissed(false);
      setActiveOverlayAd('none');
      setAlertDelayTick((t) => t + 1);
    };
    window.addEventListener('dizi_alert_poster_reset', handleResetAlert);
    return () => window.removeEventListener('dizi_alert_poster_reset', handleResetAlert);
  }, []);

  // Open Login / Create Account page from an in-app navigation so Back returns to previous page
  const openLoginPage = (mode: 'login' | 'create' = 'login') => {
    openedLoginFromSiteRef.current = true;
    setLoginInitialMode(mode);
    setIsRecommendationPaused(true);
    setIsLoginPageOpen(true);
    try {
      const targetPath = mode === 'create' ? '/signup' : '/login';
      if (window.location.pathname !== targetPath) {
        window.history.pushState(null, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'instant' });
    } catch {}
  };

  const resetLocalProfileToGuestDefaults = () => {
    try {
      localStorage.removeItem('cineflix_is_logged_in');
      localStorage.removeItem('cineflix_user_password');
      localStorage.removeItem('cineflix_user_avatar');
      localStorage.removeItem('cineflix_user_name');
      localStorage.removeItem('cineflix_user_handle');
      localStorage.removeItem('cineflix_user_email');
      localStorage.removeItem('cineflix_user_whatsapp');
      localStorage.removeItem('cineflix_user_phone');
      localStorage.removeItem('cineflix_user_gender');
      localStorage.removeItem('dizi_profile_lock_enabled');
      localStorage.removeItem('dizi_profile_lock_pin');
      localStorage.removeItem('dizi_google_photo_url');
      clearProfilePinUnlock();
    } catch {}
    setUserAvatar('');
    setUserName('');
    setUserHandle('');
    setUserEmail('');
    setUserWhatsapp('');
    setUserGender('');
    setGooglePhotoUrl('');
    setIsProfileLocked(false);
    postAuthSplashActiveRef.current = false;
    setPostAuthSplash({ active: false, mode: 'loading', avatarReady: false });
  };

  // When user clicks sign out (or Login from guest mode), flush pending deltas, sign out of Firebase/TV session, reset to default avatar, and open Login page (outside TV layout)
  const handleSignOut = () => {
    const hadSession = isLoggedIn;
    const existingTvToken = getStoredTvSessionToken();
    if (existingTvToken) {
      setStoredTvSessionToken(null);
      void revokeTvSessionOnServer(existingTvToken);
    }
    if (hadSession) {
      void flushDirtyDeltasToCloud({ keepalive: true }).finally(() => {
        void signOutFirebase().catch(() => {});
      });
    }
    if (hadSession) {
      resetLocalProfileToGuestDefaults();
      try {
        localStorage.removeItem(LAST_AUTH_UID_KEY);
        clearDirtyQueue();
        clearPendingGuestMerge();
        localStorage.setItem('dizi_watch_history', '{}');
        localStorage.setItem('cineflix_watch_history', '{}');
        localStorage.setItem('cineflix_watchlist', '[]');
        localStorage.setItem('cineflix_liked_shows', '[]');
        setWatchHistory({});
        setWatchlist([]);
        setLikedShowIds([]);
      } catch {}
    }
    hydratedVerifiedUidRef.current = null;
    finalizeSessionPromiseRef.current = null;
    postAuthSplashActiveRef.current = false;
    setPostAuthSplash({ active: false, mode: 'loading', avatarReady: false });
    setFirebaseUid(null);
    setIsLoggedIn(false);
    setIsProfileLocked(false);
    setIsMobileProfileOpen(false);
    setIsHamburgerDrawerOpen(false);
    setIsAdminPanelOpen(false);
    if (!(isTvRoute && !isMobile && !isTablet)) {
      openLoginPage('login');
    }
  };

  // Permanently deletes the user's online account (Cloudflare D1 + Firestore + Firebase Auth)
  // so they can sign up fresh again using the same Google ID or email.
  const handleDeleteAccount = async (
    reauthPassword?: string
  ): Promise<{ ok: boolean; error?: string; requiresPassword?: boolean }> => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      return { ok: false, error: 'You must be signed in to delete your online account.' };
    }
    try {
      // Step 1: Re-authenticate FIRST before wiping any cloud data so failed auth never leaves half-deleted data
      await reauthenticateCurrentUserForDelete(reauthPassword);

      // Step 2: Wipe all Cloudflare D1 rows for this UID
      const cloudDel = await deleteCloudAccountData();
      if (!cloudDel.ok) {
        return { ok: false, error: cloudDel.error || 'Could not delete online data from backend.' };
      }

      // Step 3: Remove user directory document from Firestore
      await deleteUserDirectoryFromFirestore(currentUser.uid);

      // Step 4: Delete Firebase Authentication account so email / Google ID can sign up fresh
      await deleteCurrentFirebaseUser();

      // Step 5: Reset all local state & restore 1st picture of 1st row
      resetLocalProfileToGuestDefaults();
      try {
        localStorage.removeItem(LAST_AUTH_UID_KEY);
        clearDirtyQueue();
        clearPendingGuestMerge();
        localStorage.setItem('dizi_watch_history', '{}');
        localStorage.setItem('cineflix_watch_history', '{}');
        localStorage.setItem('cineflix_watchlist', '[]');
        localStorage.setItem('cineflix_liked_shows', '[]');
      } catch {}
      setWatchHistory({});
      setWatchlist([]);
      setLikedShowIds([]);
      setFirebaseUid(null);
      setIsLoggedIn(false);
      setIsAccountModalOpen(false);
      setIsMobileProfileOpen(false);
      setIsAdminPanelOpen(false);
      return { ok: true };
    } catch (err: any) {
      return {
        ok: false,
        requiresPassword: err?.code === 'auth/requires-password-reauth',
        error: formatFirebaseAuthError(err),
      };
    }
  };

  // Fullscreen Video Player state
  const [playingMedia, setPlayingMedia] = useState<{
    show: Show;
    videoUrl: string;
    videoSourceType?: VideoSourceType;
    title: string;
    subtitle?: string;
    episodeSubtitle?: string;
    titleLogoUrl?: string;
    previewThumbnailUrl?: string;
    startTime?: string;
    endTime?: string;
    playerBgImageUrl?: string;
    seasonNumber?: number;
    episodeNumber?: number;
    episodeId?: string;
    episodeTitle?: string;
    initialCurrentTime?: number;
    isTrailer?: boolean;
    hasNextEpisode?: boolean;
    nextEpisodeInfo?: {
      videoUrl: string;
      videoSourceType?: VideoSourceType;
      subtitle: string;
      episodeSubtitle: string;
      previewThumbnailUrl?: string;
      startTime?: string;
      endTime?: string;
      playerBgImageUrl?: string;
      seasonNumber: number;
      episodeNumber: number;
      episodeId?: string;
    } | null;
  } | null>(null);
  const playingMediaRef = useRef<typeof playingMedia>(null);
  const suppressNextPlayerPopRef = useRef<boolean>(false);
  useEffect(() => {
    playingMediaRef.current = playingMedia;
  }, [playingMedia]);

  const handleCloseFullPlayer = useCallback((skipHistoryBack?: boolean) => {
    playingMediaRef.current = null;
    setPlayingMedia(null);
    if (isLoggedInRef.current) {
      void flushDirtyDeltasToCloud({ keepalive: true });
    }
    if (detectOrientationMobile()) {
      exitMobileImmersiveLandscape();
    }
    if (skipHistoryBack) return;
    try {
      if (window.history.state?.isFullPlayer) {
        suppressNextPlayerPopRef.current = true;
        window.history.back();
      }
    } catch {}
  }, []);

  // User Watch Progress History in Local Storage with exact position tracking (clean empty state for fresh users)
  const [watchHistory, setWatchHistory] = useState<Record<string, WatchProgressItem>>(() => {
    try {
      const saved = localStorage.getItem('dizi_watch_history') || localStorage.getItem('cineflix_watch_history');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
          return parsed;
        }
      }
    } catch {}
    return {};
  });

  // Keep fresh refs for async Firebase Auth hydration & 2-minute delta sync
  const isLoggedInRef = useRef<boolean>(isLoggedIn);
  const watchHistoryRef = useRef<Record<string, WatchProgressItem>>(watchHistory);
  const watchlistRef = useRef<string[]>(watchlist);
  const likedShowIdsRef = useRef<string[]>(likedShowIds);
  const userAvatarRef = useRef<string>(userAvatar);
  const userNameRef = useRef<string>(userName);
  const userHandleRef = useRef<string>(userHandle);
  const userWhatsappRef = useRef<string>(userWhatsapp);
  const userGenderRef = useRef<string>(userGender);

  useEffect(() => {
    isLoggedInRef.current = isLoggedIn;
  }, [isLoggedIn]);
  useEffect(() => {
    watchHistoryRef.current = watchHistory;
  }, [watchHistory]);
  useEffect(() => {
    watchlistRef.current = watchlist;
  }, [watchlist]);
  useEffect(() => {
    likedShowIdsRef.current = likedShowIds;
  }, [likedShowIds]);
  useEffect(() => {
    userAvatarRef.current = userAvatar;
  }, [userAvatar]);
  useEffect(() => {
    userNameRef.current = userName;
  }, [userName]);
  useEffect(() => {
    userHandleRef.current = userHandle;
  }, [userHandle]);
  useEffect(() => {
    userWhatsappRef.current = userWhatsapp;
  }, [userWhatsapp]);
  useEffect(() => {
    userGenderRef.current = userGender;
  }, [userGender]);

  // Apply cloud-confirmed state safely to React + localStorage
  const applyHydratedCloudState = (
    cloudState: NonNullable<Awaited<ReturnType<typeof hydrateAndMergeAccountOnSignIn>>['cloudState']>
  ) => {
    const reconstructedHistory = hydrateEpisodeRowsToWatchHistory(cloudState.progressRows || []);
    const cloudWatchlist = Array.from(new Set(cloudState.watchlist || []));
    const cloudLikes = Array.from(new Set(cloudState.likes || []));

    setWatchHistory(reconstructedHistory);
    setWatchlist(cloudWatchlist);
    setLikedShowIds(cloudLikes);

    if (cloudState.profile) {
      setUserEmail(cloudState.profile.email || '');
      setUserName(cloudState.profile.displayName || '');
      setUserHandle(cloudState.profile.handle || '');
      setUserWhatsapp(cloudState.profile.whatsapp || '');
      setUserGender(cloudState.profile.gender || '');
      // Preserve exact saved avatar URL from user's account even if Admin removed/reordered preset icons
      const resolvedAvatar = cloudState.profile.avatarUrl || getDefaultProfileAvatar();
      setUserAvatar(resolvedAvatar);

      const lockEnabled = Boolean(cloudState.profile.profileLockEnabled && cloudState.profile.hasProfilePin);
      try {
        localStorage.setItem('dizi_profile_lock_enabled', lockEnabled ? 'true' : 'false');
        localStorage.removeItem('dizi_profile_lock_pin');
      } catch {}
      // When post-auth avatar splash is active, let the splash coordinator handle the loading -> PIN/glide transition
      if (!postAuthSplashActiveRef.current) {
        if (lockEnabled) {
          const unlocked = isProfilePinUnlockedForUid(cloudState.uid);
          if (!unlocked) {
            setIsProfileLocked(true);
          } else {
            setIsProfileLocked(false);
          }
        } else {
          setIsProfileLocked(false);
        }
      }
    }

    try {
      localStorage.setItem('dizi_watch_history', JSON.stringify(reconstructedHistory));
      localStorage.setItem('cineflix_watch_history', JSON.stringify(reconstructedHistory));
      localStorage.setItem('cineflix_watchlist', JSON.stringify(cloudWatchlist));
      localStorage.setItem('cineflix_liked_shows', JSON.stringify(cloudLikes));
      localStorage.setItem('cineflix_user_email', cloudState.profile?.email || '');
      localStorage.setItem('cineflix_user_name', cloudState.profile?.displayName || '');
      localStorage.setItem('cineflix_user_handle', cloudState.profile?.handle || '');
      localStorage.setItem('cineflix_user_whatsapp', cloudState.profile?.whatsapp || '');
      localStorage.setItem('cineflix_user_gender', cloudState.profile?.gender || '');
      localStorage.setItem(
        'cineflix_user_avatar',
        cloudState.profile?.avatarUrl || getDefaultProfileAvatar()
      );
    } catch {}
  };

  type ExplicitAuthProfile = {
    name?: string;
    username?: string;
    gender?: string;
    phone?: string;
    photoURL?: string;
  };

  const hydratedVerifiedUidRef = useRef<string | null>(null);
  const finalizeSessionPromiseRef = useRef<{
    uid: string;
    promise: Promise<{ hasPin: boolean; avatarUrl: string }>;
  } | null>(null);

  const applyExplicitAuthProfile = async (
    fbUser: User,
    explicitProfile?: ExplicitAuthProfile
  ) => {
    if (!explicitProfile) return;
    const cleanName = (explicitProfile.name || '').trim();
    const cleanUsername = (explicitProfile.username || '').trim().replace(/^@+/, '');
    const cleanGender = (explicitProfile.gender || '').trim();
    const cleanPhone = (explicitProfile.phone || '').trim();

    if (!cleanName && !cleanUsername && !cleanGender && !cleanPhone) return;

    const patch: Record<string, string> = {};
    if (cleanName) {
      userNameRef.current = cleanName;
      setUserName(cleanName);
      patch.displayName = cleanName;
      try {
        localStorage.setItem('cineflix_user_name', cleanName);
      } catch {}
    }
    if (cleanUsername) {
      userHandleRef.current = cleanUsername;
      setUserHandle(cleanUsername);
      patch.handle = cleanUsername;
      try {
        localStorage.setItem('cineflix_user_handle', cleanUsername);
      } catch {}
    }
    if (cleanGender) {
      userGenderRef.current = cleanGender;
      setUserGender(cleanGender);
      patch.gender = cleanGender;
      try {
        localStorage.setItem('cineflix_user_gender', cleanGender);
      } catch {}
    }
    if (cleanPhone) {
      userWhatsappRef.current = cleanPhone;
      setUserWhatsapp(cleanPhone);
      patch.whatsapp = cleanPhone;
      try {
        localStorage.setItem('cineflix_user_whatsapp', cleanPhone);
      } catch {}
    }

    if (Object.keys(patch).length > 0) {
      queueProfileDelta(patch);
      void flushDirtyDeltasToCloud();
      void syncUserDirectoryToFirestore({
        uid: fbUser.uid,
        name: userNameRef.current || fbUser.displayName || '',
        email: fbUser.email || '',
        phone: userWhatsappRef.current || '',
        handle: userHandleRef.current || '',
      });
    }
  };

  const finalizeVerifiedUserSession = async (
    fbUser: User,
    explicitProfile?: ExplicitAuthProfile
  ): Promise<{ hasPin: boolean; avatarUrl: string }> => {
    if (finalizeSessionPromiseRef.current?.uid === fbUser.uid) {
      const outcome = await finalizeSessionPromiseRef.current.promise;
      if (explicitProfile) {
        await applyExplicitAuthProfile(fbUser, explicitProfile);
      }
      return outcome;
    }

    const runPromise = (async (): Promise<{ hasPin: boolean; avatarUrl: string }> => {
      hydratedVerifiedUidRef.current = fbUser.uid;

      let previousAuthUid = '';
      try {
        previousAuthUid = localStorage.getItem(LAST_AUTH_UID_KEY) || '';
      } catch {}
      const isFreshOrSwitchedAccountSession = !previousAuthUid || previousAuthUid !== fbUser.uid;

      // Strictly isolate every account session: wipe guest/stale local data whenever logging in fresh or switching accounts,
      // and clear sessionStorage unlock flag so PIN lock is enforced across all devices/browsers.
      if (isFreshOrSwitchedAccountSession) {
        clearDirtyQueue();
        clearPendingGuestMerge();
        try {
          clearProfilePinUnlock();
          localStorage.setItem('dizi_watch_history', '{}');
          localStorage.setItem('cineflix_watch_history', '{}');
          localStorage.setItem('cineflix_watchlist', '[]');
          localStorage.setItem('cineflix_liked_shows', '[]');
          localStorage.removeItem('cineflix_user_avatar');
          localStorage.removeItem('cineflix_user_name');
          localStorage.removeItem('cineflix_user_handle');
          localStorage.removeItem('cineflix_user_whatsapp');
          localStorage.removeItem('cineflix_user_gender');
          localStorage.removeItem('dizi_profile_lock_enabled');
          localStorage.removeItem('dizi_profile_lock_pin');
          localStorage.removeItem('dizi_google_photo_url');
        } catch {}
        setWatchHistory({});
        setWatchlist([]);
        setLikedShowIds([]);
        userNameRef.current = '';
        userHandleRef.current = '';
        userWhatsappRef.current = '';
        userGenderRef.current = '';
        userAvatarRef.current = '';
        setUserName('');
        setUserHandle('');
        setUserWhatsapp('');
        setUserGender('');
        setGooglePhotoUrl('');
        setIsProfileLocked(false);
      }

      setFirebaseUid(fbUser.uid);
      setIsLoggedIn(true);
      if (fbUser.email) setUserEmail(fbUser.email);

      const cleanExplicitName = (explicitProfile?.name || '').trim();
      const cleanExplicitUsername = (explicitProfile?.username || '').trim().replace(/^@+/, '');
      const cleanExplicitGender = (explicitProfile?.gender || '').trim();
      const cleanExplicitPhone = (explicitProfile?.phone || '').trim();
      const fbGooglePhoto = (
        explicitProfile?.photoURL ||
        fbUser.photoURL ||
        fbUser.providerData.find((p) => p.providerId === 'google.com')?.photoURL ||
        ''
      ).trim();

      if (fbGooglePhoto) {
        setGooglePhotoUrl(fbGooglePhoto);
        try {
          localStorage.setItem('dizi_google_photo_url', fbGooglePhoto);
        } catch {}
      }

      const resolvedDisplayName = (cleanExplicitName || fbUser.displayName || '').trim();
      if (resolvedDisplayName && (!userNameRef.current || cleanExplicitName)) {
        userNameRef.current = resolvedDisplayName;
        setUserName(resolvedDisplayName);
      }
      if (cleanExplicitUsername) {
        userHandleRef.current = cleanExplicitUsername;
        setUserHandle(cleanExplicitUsername);
      }
      if (cleanExplicitGender) {
        userGenderRef.current = cleanExplicitGender;
        setUserGender(cleanExplicitGender);
      }
      if (cleanExplicitPhone) {
        userWhatsappRef.current = cleanExplicitPhone;
        setUserWhatsapp(cleanExplicitPhone);
      }

      try {
        localStorage.setItem('cineflix_is_logged_in', 'true');
        if (fbUser.email) localStorage.setItem('cineflix_user_email', fbUser.email);
        if (resolvedDisplayName) localStorage.setItem('cineflix_user_name', resolvedDisplayName);
        if (cleanExplicitUsername) localStorage.setItem('cineflix_user_handle', cleanExplicitUsername);
        if (cleanExplicitGender) localStorage.setItem('cineflix_user_gender', cleanExplicitGender);
        if (cleanExplicitPhone) localStorage.setItem('cineflix_user_whatsapp', cleanExplicitPhone);
      } catch {}

      const result = await hydrateAndMergeAccountOnSignIn(null);

      let hasPin = false;
      if (result.ok && result.cloudState) {
        try {
          localStorage.setItem(LAST_AUTH_UID_KEY, fbUser.uid);
        } catch {}
        hasPin = Boolean(
          result.cloudState.profile?.profileLockEnabled &&
            result.cloudState.profile?.hasProfilePin
        );
        applyHydratedCloudState(result.cloudState);

        // Preserve any explicit sign-up fields (or first-time Google photoURL) that were not yet present on cloud profile
        const missingSignupPatch: Record<string, string> = {};
        if (cleanExplicitName && !result.cloudState.profile?.displayName) {
          missingSignupPatch.displayName = cleanExplicitName;
          userNameRef.current = cleanExplicitName;
          setUserName(cleanExplicitName);
        }
        if (cleanExplicitUsername && !result.cloudState.profile?.handle) {
          missingSignupPatch.handle = cleanExplicitUsername;
          userHandleRef.current = cleanExplicitUsername;
          setUserHandle(cleanExplicitUsername);
        }
        if (cleanExplicitGender && !result.cloudState.profile?.gender) {
          missingSignupPatch.gender = cleanExplicitGender;
          userGenderRef.current = cleanExplicitGender;
          setUserGender(cleanExplicitGender);
        }
        if (cleanExplicitPhone && !result.cloudState.profile?.whatsapp) {
          missingSignupPatch.whatsapp = cleanExplicitPhone;
          userWhatsappRef.current = cleanExplicitPhone;
          setUserWhatsapp(cleanExplicitPhone);
        }
        if (fbGooglePhoto && !result.cloudState.profile?.avatarUrl) {
          missingSignupPatch.avatarUrl = fbGooglePhoto;
          userAvatarRef.current = fbGooglePhoto;
          setUserAvatar(fbGooglePhoto);
        }
        if (Object.keys(missingSignupPatch).length > 0) {
          try {
            if (missingSignupPatch.displayName) localStorage.setItem('cineflix_user_name', missingSignupPatch.displayName);
            if (missingSignupPatch.handle) localStorage.setItem('cineflix_user_handle', missingSignupPatch.handle);
            if (missingSignupPatch.gender) localStorage.setItem('cineflix_user_gender', missingSignupPatch.gender);
            if (missingSignupPatch.whatsapp) localStorage.setItem('cineflix_user_whatsapp', missingSignupPatch.whatsapp);
            if (missingSignupPatch.avatarUrl) localStorage.setItem('cineflix_user_avatar', missingSignupPatch.avatarUrl);
          } catch {}
          queueProfileDelta(missingSignupPatch);
          void flushDirtyDeltasToCloud();
        }

        void syncUserDirectoryToFirestore({
          uid: fbUser.uid,
          name:
            result.cloudState.profile?.displayName ||
            resolvedDisplayName ||
            userNameRef.current ||
            '',
          email: result.cloudState.profile?.email || fbUser.email || '',
          phone: result.cloudState.profile?.whatsapp || userWhatsappRef.current || '',
          handle: result.cloudState.profile?.handle || userHandleRef.current || '',
        });
      } else {
        try {
          hasPin = localStorage.getItem('dizi_profile_lock_enabled') === 'true';
        } catch {}
        void syncUserDirectoryToFirestore({
          uid: fbUser.uid,
          name: userNameRef.current || resolvedDisplayName || '',
          email: fbUser.email || '',
          phone: userWhatsappRef.current || '',
          handle: userHandleRef.current || '',
        });
      }
      return {
        hasPin,
        avatarUrl:
          (result.ok && result.cloudState?.profile?.avatarUrl) ||
          userAvatarRef.current ||
          getDefaultProfileAvatar(),
      };
    })();

    finalizeSessionPromiseRef.current = { uid: fbUser.uid, promise: runPromise };
    return runPromise;
  };

  // Preload an avatar URL cleanly (with safety timeout so slow networks never stall login)
  const preloadImageUrl = (url: string, timeoutMs = 1200): Promise<void> =>
    new Promise((resolve) => {
      if (!url || typeof window === 'undefined') {
        resolve();
        return;
      }
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const timer = window.setTimeout(done, timeoutMs);
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.onload = () => {
        window.clearTimeout(timer);
        done();
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        done();
      };
      img.src = url;
      if (img.complete) {
        window.clearTimeout(timer);
        done();
      }
    });

  // Post-login / post-signup centered avatar loading ring -> PIN rise-up (if PIN active) OR navbar avatar glide (if no PIN)
  const startPostAuthAvatarFlow = (
    fbUser: User | null,
    explicitProfile?: ExplicitAuthProfile
  ) => {
    const runId = ++postAuthFlowRunIdRef.current;
    pendingLoginLogoRectRef.current = null;
    postAuthSplashActiveRef.current = true;
    setPostAuthSplash({ active: true, mode: 'loading', avatarReady: false });

    void (async () => {
      let hasPin = false;
      let resolvedAvatarUrl = userAvatarRef.current || getDefaultProfileAvatar();
      if (fbUser && !requiresEmailVerification(fbUser)) {
        try {
          const outcome = await finalizeVerifiedUserSession(fbUser, explicitProfile);
          hasPin = outcome.hasPin;
          if (outcome.avatarUrl) resolvedAvatarUrl = outcome.avatarUrl;
        } catch {
          try {
            hasPin = localStorage.getItem('dizi_profile_lock_enabled') === 'true';
          } catch {}
        }
      } else {
        try {
          hasPin = localStorage.getItem('dizi_profile_lock_enabled') === 'true';
        } catch {}
      }

      if (postAuthFlowRunIdRef.current !== runId || !postAuthSplashActiveRef.current) return;

      // Ensure the user's real profile picture is decoded before showing it inside the loading ring (never flash default guest icon)
      await preloadImageUrl(resolvedAvatarUrl, 1200);
      if (postAuthFlowRunIdRef.current !== runId || !postAuthSplashActiveRef.current) return;

      setPostAuthSplash({ active: true, mode: 'loading', avatarReady: true });

      // Let the loading ring spin smoothly around the loaded profile picture before transitioning
      await new Promise((resolve) => window.setTimeout(resolve, 620));

      if (postAuthFlowRunIdRef.current !== runId || !postAuthSplashActiveRef.current) return;

      if (hasPin) {
        try {
          clearProfilePinUnlock();
        } catch {}
        setIsProfileLocked(true);
        setPostAuthSplash({ active: true, mode: 'pin', avatarReady: true });
      } else {
        setIsProfileLocked(false);
        setPostAuthSplash({ active: true, mode: 'glide_home', avatarReady: true });
      }
    })();
  };

  // Complete same-tab Google Sign-In redirect result on mount
  useEffect(() => {
    let active = true;
    void consumeGoogleRedirectResult().then((outcome) => {
      if (!active || !outcome) return;
      if (outcome.status === 'signed_in' && outcome.user) {
        setPendingGoogleLinkFromRedirect(null);
        setIsLoginPageOpen(false);
        setIsRecommendationPaused(false);
        const p = window.location.pathname.replace(/\/+$/, '');
        if (p === '/login' || p === '/signup') {
          try {
            window.history.replaceState(null, '', '/');
          } catch {}
        }
        startPostAuthAvatarFlow(outcome.user, {
          name: outcome.user.displayName || undefined,
        });
      } else if (outcome.status === 'needs_password_link' && outcome.pendingCredential && outcome.email) {
        setPendingGoogleLinkFromRedirect({
          email: outcome.email,
          credential: outcome.pendingCredential,
        });
        setLoginInitialMode('login');
        setIsLoginPageOpen(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Real Firebase Auth state listener: drives login state, UID identity, Firestore directory, and safe non-destructive guest merge
  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (!fbUser) {
        const storedTvToken = getStoredTvSessionToken();
        if (storedTvToken) {
          try {
            const tvRes = await hydrateAndMergeAccountOnSignIn(null);
            if (!active) return;
            if (tvRes.ok && tvRes.cloudState) {
              hydratedVerifiedUidRef.current = tvRes.cloudState.uid;
              setFirebaseUid(tvRes.cloudState.uid);
              setIsLoggedIn(true);
              try {
                localStorage.setItem('cineflix_is_logged_in', 'true');
                localStorage.setItem(LAST_AUTH_UID_KEY, tvRes.cloudState.uid);
              } catch {}
              applyHydratedCloudState(tvRes.cloudState);
              return;
            }
          } catch {}
          setStoredTvSessionToken(null);
        }
        hydratedVerifiedUidRef.current = null;
        finalizeSessionPromiseRef.current = null;
        setFirebaseUid(null);
        setIsLoggedIn(false);
        try {
          localStorage.removeItem('cineflix_is_logged_in');
        } catch {}
        return;
      }

      // Hold unverified Email/Password sign-ups until user clicks Firebase's verification link
      if (requiresEmailVerification(fbUser)) {
        hydratedVerifiedUidRef.current = null;
        finalizeSessionPromiseRef.current = null;
        setFirebaseUid(null);
        setIsLoggedIn(false);
        try {
          localStorage.removeItem('cineflix_is_logged_in');
        } catch {}
        return;
      }

      await finalizeVerifiedUserSession(fbUser);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // 2-minute delta-only Cloudflare D1 flush + automatic retry of any unconfirmed guest merge + exit keepalive
  useEffect(() => {
    if (!firebaseUid) return;

    const runSyncCycle = async () => {
      clearPendingGuestMerge();
      await flushDirtyDeltasToCloud();
    };

    const intervalId = window.setInterval(() => {
      void runSyncCycle();
    }, CLOUD_SYNC_FLUSH_MS);

    const handleOnline = () => {
      void runSyncCycle();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushDirtyDeltasToCloud({ keepalive: true });
      }
    };
    const handlePageHide = () => {
      void flushDirtyDeltasToCloud({ keepalive: true });
    };

    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [firebaseUid]);

  // Handle live progress updates from EmbedPlayerModal (YouTube/Dailymotion) or CustomPlayer (HTML5/HLS)
  // Progress features are strictly for episodes and movies only, not for trailers and more
  const handleProgressUpdate = (
    show: Show,
    currentTime: number,
    duration: number,
    seasonNumber?: number,
    episodeNumber?: number,
    episodeTitle?: string,
    episodeId?: string,
    videoUrl?: string,
    videoSourceType?: VideoSourceType,
    isTrailer?: boolean,
    rawVideoTime?: number
  ) => {
    if (isTrailer) return;
    if (show.type === 'series' && episodeNumber === undefined && !episodeId) return;
    if (!duration || duration <= 0) return;
    const targetEpisode =
      show.type === 'series' && show.seasons
        ? show.seasons
            .find((s) => s.seasonNumber === (seasonNumber || show.seasons?.[0]?.seasonNumber || 1))
            ?.episodes.find(
              (e) =>
                (episodeId && e.id === episodeId) ||
                (episodeNumber !== undefined && e.episodeNumber === episodeNumber)
            )
        : undefined;
    const nextAppearOffset = getEpisodeNextAppearOffsetSec(
      targetEpisode?.nextEpisodeAppearTime,
      targetEpisode?.startTime
    );
    const isFullyWatched = isWatchedToCompletion(currentTime, duration, nextAppearOffset);
    const rawPercent = Math.min(100, Math.max(0, Math.round((currentTime / duration) * 100)));
    const progressPercent = isFullyWatched ? 100 : rawPercent;
    const epKey = episodeId || (episodeNumber !== undefined ? `s${seasonNumber || 1}e${episodeNumber}` : 'movie');

    setWatchHistory((prev) => {
      const existingShow = prev[show.id];
      const existingEpisodes = existingShow?.episodesProgress || {};
      const existingEp = existingEpisodes[epKey];

      // Protect existing watch progress (especially completed / previously watched items) from stray 0-3s instant-close reports
      if (
        existingEp &&
        (existingEp.completed || existingEp.currentTime > 15 || existingEp.progressPercent >= 5) &&
        currentTime <= 3 &&
        !isFullyWatched
      ) {
        return prev;
      }

      if (
        existingShow &&
        Math.floor(existingShow.currentTime) === Math.floor(currentTime) &&
        existingShow.progressPercent === progressPercent &&
        existingShow.episodeId === episodeId &&
        Boolean(existingShow.completed) === isFullyWatched
      ) {
        return prev;
      }

      const updatedEpisode: EpisodeProgressItem = {
        currentTime: isFullyWatched ? duration : currentTime,
        duration,
        progressPercent,
        seasonNumber,
        episodeNumber,
        episodeId,
        episodeTitle,
        updatedAt: Date.now(),
        rawVideoTime: rawVideoTime !== undefined ? rawVideoTime : currentTime,
        completed: isFullyWatched
      };

      // Check if this episode has reached the last 2 minutes of admin endTime (or actual video duration)
      let nextEpisodePrompt: Episode | null = null;
      if (isFullyWatched && show.type === 'series' && show.seasons && show.seasons.length > 0) {
        const curSea = show.seasons.find((s) => s.seasonNumber === (seasonNumber || 1)) || show.seasons[0];
        const epIdx = curSea.episodes.findIndex((e) => (episodeId && e.id === episodeId) || e.episodeNumber === episodeNumber);
        if (epIdx >= 0 && epIdx < curSea.episodes.length - 1) {
          nextEpisodePrompt = curSea.episodes[epIdx + 1];
        } else {
          // Check next season
          const seaIdx = show.seasons.findIndex((s) => s.seasonNumber === curSea.seasonNumber);
          if (seaIdx >= 0 && seaIdx < show.seasons.length - 1) {
            const nextSea = show.seasons[seaIdx + 1];
            if (nextSea.episodes && nextSea.episodes.length > 0) {
              nextEpisodePrompt = nextSea.episodes[0];
            }
          }
        }
      }

      // If episode is within last 2 minutes (fully watched) and has a next episode, show Next Episode button
      let updatedShow: WatchProgressItem;
      if (nextEpisodePrompt) {
        const nextStart = parseTimeToSeconds(nextEpisodePrompt.startTime) || 0;
        const nextDur = parseTimeToSeconds(nextEpisodePrompt.duration) || 45 * 60;
        updatedShow = {
          showId: show.id,
          showTitle: show.title,
          seasonNumber: nextEpisodePrompt.seasonNumber || seasonNumber || 1,
          episodeNumber: nextEpisodePrompt.episodeNumber,
          episodeId: nextEpisodePrompt.id,
          episodeTitle: nextEpisodePrompt.title,
          videoUrl: nextEpisodePrompt.videoUrl,
          videoSourceType: nextEpisodePrompt.videoSourceType,
          currentTime: 0,
          duration: nextDur,
          progressPercent: 0,
          updatedAt: Date.now(),
          thumbnailUrl: nextEpisodePrompt.thumbnailUrl || show.posterLandscapeUrl || show.backdropUrl,
          completed: false,
          isNextEpisodePrompt: true,
          rawVideoTime: nextStart,
          episodesProgress: {
            ...existingEpisodes,
            [epKey]: {
              ...updatedEpisode,
              progressPercent: 100,
              completed: true
            }
          }
        };
      } else {
        updatedShow = {
          showId: show.id,
          showTitle: show.title,
          seasonNumber: seasonNumber !== undefined ? seasonNumber : existingShow?.seasonNumber,
          episodeNumber: episodeNumber !== undefined ? episodeNumber : existingShow?.episodeNumber,
          episodeId: episodeId || existingShow?.episodeId,
          episodeTitle: episodeTitle || existingShow?.episodeTitle,
          videoUrl: videoUrl || existingShow?.videoUrl || show.trailerUrl,
          videoSourceType: videoSourceType || existingShow?.videoSourceType,
          currentTime: isFullyWatched ? duration : currentTime,
          duration,
          progressPercent,
          updatedAt: Date.now(),
          thumbnailUrl: existingShow?.thumbnailUrl || show.posterLandscapeUrl || show.backdropUrl,
          completed: isFullyWatched,
          isNextEpisodePrompt: false,
          rawVideoTime: rawVideoTime !== undefined ? rawVideoTime : currentTime,
          episodesProgress: {
            ...existingEpisodes,
            [epKey]: updatedEpisode
          }
        };
      }

      const next = {
        ...prev,
        [show.id]: updatedShow
      };

      // Save playback progress to localStorage every 5 seconds (or immediately on completion/episode switch)
      // and queue only the changed episode delta for the 60-second Cloudflare D1 flush.
      const forceCheckpoint =
        isFullyWatched ||
        !existingEpisodes[epKey] ||
        Math.abs((existingEpisodes[epKey]?.currentTime || 0) - currentTime) >= 15;

      if (shouldPersistLocalProgressCheckpoint(show.id, epKey, forceCheckpoint)) {
        try {
          localStorage.setItem('dizi_watch_history', JSON.stringify(next));
          localStorage.setItem('cineflix_watch_history', JSON.stringify(next));
        } catch {}

        if (isLoggedInRef.current) {
          queueEpisodeProgressDelta({
            showId: show.id,
            episodeKey: epKey,
            showTitle: show.title,
            seasonNumber: updatedEpisode.seasonNumber ?? show.seasons?.[0]?.seasonNumber,
            episodeNumber: updatedEpisode.episodeNumber,
            episodeId: updatedEpisode.episodeId,
            episodeTitle: updatedEpisode.episodeTitle,
            videoUrl: videoUrl || existingShow?.videoUrl || show.trailerUrl,
            videoSourceType: videoSourceType || existingShow?.videoSourceType,
            thumbnailUrl: existingShow?.thumbnailUrl || show.posterLandscapeUrl || show.backdropUrl,
            currentTime: updatedEpisode.currentTime,
            rawVideoTime: updatedEpisode.rawVideoTime,
            duration: updatedEpisode.duration,
            progressPercent: updatedEpisode.progressPercent,
            completed: Boolean(nextEpisodePrompt || isFullyWatched),
            isNextEpisodePrompt: false,
            updatedAt: updatedEpisode.updatedAt,
          });
        }
      }

      return next;
    });
  };

  const initialShowsRef = useRef(shows);
  const initialWatchlistRef = useRef(watchlist);
  const initialWatchHistoryRef = useRef(watchHistory);

  const recordWatchProgress = (
    show: Show,
    seasonNumber?: number,
    episodeNumber?: number,
    episodeTitle?: string,
    videoUrl?: string,
    videoSourceType?: VideoSourceType,
    thumbnailUrl?: string,
    episodeId?: string,
    rawVideoTime?: number
  ) => {
    const epKey = episodeId || (episodeNumber !== undefined ? `s${seasonNumber || 1}e${episodeNumber}` : 'movie');
    const targetEpisode =
      show.type === 'series' && show.seasons
        ? show.seasons
            .find((s) => s.seasonNumber === (seasonNumber || show.seasons?.[0]?.seasonNumber || 1))
            ?.episodes.find(
              (e) =>
                (episodeId && e.id === episodeId) ||
                (episodeNumber !== undefined && e.episodeNumber === episodeNumber)
            )
        : undefined;
    const nextAppearOffset = getEpisodeNextAppearOffsetSec(
      targetEpisode?.nextEpisodeAppearTime,
      targetEpisode?.startTime
    );
    setWatchHistory((prev) => {
      const existing = prev[show.id];
      const epExisting = existing?.episodesProgress?.[epKey];

      // If user reopens an already-finished episode/movie and closes instantly, preserve full recorded progress & Next Episode prompt
      if (existing && epExisting && (epExisting.completed || isWatchedToCompletion(epExisting.currentTime, epExisting.duration, nextAppearOffset))) {
        const preservedShow: WatchProgressItem = {
          ...existing,
          updatedAt: Date.now()
        };
        const next = { ...prev, [show.id]: preservedShow };
        try {
          localStorage.setItem('dizi_watch_history', JSON.stringify(next));
          localStorage.setItem('cineflix_watch_history', JSON.stringify(next));
        } catch {}
        return next;
      }

      const preservedCompleted = Boolean(
        epExisting?.completed ||
          (epExisting && isWatchedToCompletion(epExisting.currentTime, epExisting.duration, nextAppearOffset))
      );

      const updatedShow: WatchProgressItem = {
        showId: show.id,
        showTitle: show.title,
        seasonNumber: seasonNumber !== undefined ? seasonNumber : existing?.seasonNumber,
        episodeNumber: episodeNumber !== undefined ? episodeNumber : existing?.episodeNumber,
        episodeTitle: episodeTitle || existing?.episodeTitle,
        episodeId: episodeId || existing?.episodeId,
        videoUrl: videoUrl || existing?.videoUrl || show.trailerUrl,
        videoSourceType: videoSourceType || existing?.videoSourceType,
        currentTime: epExisting?.currentTime || 0,
        duration: epExisting?.duration || 0,
        progressPercent: preservedCompleted ? 100 : epExisting?.progressPercent || 0,
        completed: preservedCompleted,
        isNextEpisodePrompt: false,
        updatedAt: Date.now(),
        thumbnailUrl: thumbnailUrl || existing?.thumbnailUrl || show.posterLandscapeUrl || show.backdropUrl,
        episodesProgress: existing?.episodesProgress || {},
        rawVideoTime: rawVideoTime !== undefined ? rawVideoTime : epExisting?.rawVideoTime
      };
      const next = { ...prev, [show.id]: updatedShow };
      try {
        localStorage.setItem('dizi_watch_history', JSON.stringify(next));
        localStorage.setItem('cineflix_watch_history', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const handleClearWatchlist = () => {
    setWatchlist([]);
    initialWatchlistRef.current = [];
    try {
      localStorage.removeItem('cineflix_watchlist');
      localStorage.removeItem('dizi_watchlist');
      localStorage.setItem('cineflix_watchlist', '[]');
      localStorage.setItem('dizi_watchlist', '[]');
    } catch {}
    if (isLoggedInRef.current) {
      void clearCloudWatchlist();
    }
  };

  const handleClearWatchHistory = () => {
    setWatchHistory({});
    initialWatchHistoryRef.current = {};
    try {
      localStorage.removeItem('cineflix_watch_history');
      localStorage.removeItem('dizi_watch_history');
      localStorage.setItem('cineflix_watch_history', '{}');
      localStorage.setItem('dizi_watch_history', '{}');
    } catch {}
    if (isLoggedInRef.current) {
      void clearCloudWatchHistory();
    }
  };

  const handleRemoveFromWatchHistory = (showId: string) => {
    setWatchHistory((prev) => {
      const updated = { ...prev };
      delete updated[showId];
      try {
        localStorage.setItem('cineflix_watch_history', JSON.stringify(updated));
        localStorage.setItem('dizi_watch_history', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    if (isLoggedInRef.current) {
      void removeCloudShowHistory(showId);
    }
  };

  const [isRecommendationPaused, setIsRecommendationPaused] = useState<boolean>(false);

  // Global Audio Mute state synced across all previews on website
  // Remembers if the user intentionally pressed mute across page reloads
  const [isGlobalMuted, setIsGlobalMuted] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const explicitMute = localStorage.getItem('dizi_user_explicit_mute');
    if (explicitMute !== null) {
      return explicitMute === 'true';
    }
    const legacyMute = localStorage.getItem('cineflix_global_muted');
    if (legacyMute !== null) {
      return legacyMute === 'true';
    }
    return false; // Default: sound enabled!
  });

  const handleToggleGlobalMute = (forcedValue?: boolean) => {
    setIsGlobalMuted((prev) => {
      const next = forcedValue !== undefined ? forcedValue : !prev;
      localStorage.setItem('dizi_user_explicit_mute', String(next));
      localStorage.setItem('cineflix_global_muted', String(next));
      return next;
    });
  };

  // Global Audio Unlocker:
  // When user preference is unmuted (!isGlobalMuted), immediately unlock AudioContext
  // and unmute active video previews without requiring any user gesture.
  useEffect(() => {
    if (isGlobalMuted) return;

    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
      }
    } catch {}

    const unlockAllActiveVideos = () => {
      try {
        const allVideos = document.querySelectorAll<HTMLVideoElement>('video');
        allVideos.forEach((v) => {
          if (v && v.muted && !v.closest('[data-custom-player]')) {
            v.muted = false;
            v.volume = 1.0;
          }
        });
      } catch {}
    };

    unlockAllActiveVideos();
    setTimeout(unlockAllActiveVideos, 80);
    setTimeout(unlockAllActiveVideos, 400);

    const gestureEvents = ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown', 'wheel'];
    const handleGesture = () => {
      unlockAllActiveVideos();
      gestureEvents.forEach((e) => window.removeEventListener(e, handleGesture, { capture: true }));
    };

    gestureEvents.forEach((e) =>
      window.addEventListener(e, handleGesture, { capture: true, passive: true, once: true })
    );

    return () => {
      gestureEvents.forEach((e) => window.removeEventListener(e, handleGesture, { capture: true }));
    };
  }, [isGlobalMuted]);

  // Feed card hover preview coordination: stops recommendation preview when user points to any feed card
  const [isFeedCardHovered, setIsFeedCardHovered] = useState<boolean>(false);

  const [activeFilter, setActiveFilter] = useState<'all' | 'series' | 'movies' | 'categories' | 'watchlist'>(() => {
    if (typeof window !== 'undefined') {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const tabParam = urlParams.get('tab');
        if (tabParam === 'series' || tabParam === 'movies' || tabParam === 'categories') {
          return tabParam;
        }
        const saved = sessionStorage.getItem('cineflix_active_filter');
        if (saved === 'series' || saved === 'movies' || saved === 'categories' || saved === 'all') {
          return saved as any;
        }
      } catch {}
    }
    return 'all';
  });
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isMobileScrolled, setIsMobileScrolled] = useState<boolean>(false);
  const [mobileHeaderOpacity, setMobileHeaderOpacity] = useState<number>(0);

  // Mobile and Tablet layout detection & states (preserves Mobile UI when phones rotate to landscape)
  const [windowWidth, setWindowWidth] = useState<number>(() => {
    if (typeof window === 'undefined') return 1200;
    return window.innerWidth;
  });
  const [isMobile, setIsMobile] = useState<boolean>(() => detectIsMobileDevice());
  const [isTablet, setIsTablet] = useState<boolean>(() => detectIsTabletDevice());
  const [isLandscape, setIsLandscape] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth > window.innerHeight;
  });
  const isMobileLandscape = isMobile && !isTablet && isLandscape;
  const isMobileTransparentBlurOn =
    adminSettings.mobileTransparentBlurNavbar !== false && adminSettings.mobileNavbarTheme !== 'solid';
  const [mobileLandscapeTopBarHidden, setMobileLandscapeTopBarHidden] = useState<boolean>(false);
  const mobileLandscapeLastScrollYRef = useRef<number>(0);
  const mobileLandscapeUpAccumRef = useRef<number>(0);
  const homeSavedScrollYRef = useRef<number>(0);
  // Session-frozen homepage row seed: refreshes on reload/reopen, never shifts while user browses
  const [sessionRowSeed] = useState<number>(() =>
    ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0) || 1337
  );
  const [hasUpperHomeLoaded, setHasUpperHomeLoaded] = useState<boolean>(() => hasInitialHomeLoadedOnce);
  const upperHeroReadyRef = useRef<boolean>(false);
  const upperRow0ReadyRef = useRef<boolean>(false);

  const unlockLowerHomeRows = useCallback(() => {
    if (hasInitialHomeLoadedOnce) return;
    hasInitialHomeLoadedOnce = true;
    setHasUpperHomeLoaded(true);
  }, []);

  const handleUpperHeroReady = useCallback(() => {
    upperHeroReadyRef.current = true;
    if (upperRow0ReadyRef.current) {
      unlockLowerHomeRows();
    }
  }, [unlockLowerHomeRows]);

  const handleUpperRow0Ready = useCallback(() => {
    upperRow0ReadyRef.current = true;
    if (upperHeroReadyRef.current) {
      unlockLowerHomeRows();
    }
  }, [unlockLowerHomeRows]);

  useEffect(() => {
    if (hasUpperHomeLoaded || shows.length === 0) return;
    const safetyTimer = window.setTimeout(() => {
      unlockLowerHomeRows();
    }, 2500);
    return () => window.clearTimeout(safetyTimer);
  }, [hasUpperHomeLoaded, shows.length, unlockLowerHomeRows]);

  const [isNarrowAdBarDismissed, setIsNarrowAdBarDismissed] = useState<boolean>(false);
  const browseScrollYRef = useRef<number>(0);

  const currentDeviceLayout: 'desktop' | 'tablet' | 'mobile' = isTablet ? 'tablet' : isMobile ? 'mobile' : 'desktop';
  const currentAdDeviceLayout: AdDeviceLayout = isTablet
    ? 'tablet'
    : isMobile
    ? 'mobile'
    : windowWidth >= 1440
    ? 'desktop'
    : 'laptop';

  const matchesAdLayout = (layouts?: AdDeviceLayout[]): boolean => {
    const list = layouts && layouts.length > 0 ? layouts : (['desktop', 'laptop', 'tablet', 'mobile'] as AdDeviceLayout[]);
    if (list.includes(currentAdDeviceLayout)) return true;
    // Backwards compatibility: if a legacy config only stored 'desktop' without mentioning 'laptop', honor it on laptop unless user explicitly edited layouts
    if (currentAdDeviceLayout === 'laptop' && list.includes('desktop') && layouts === undefined) return true;
    return false;
  };

  const alertMaxDismissCount = adminSettings.alertPosterMaxDismissCount ?? 0;
  const alertMaxActionCount = adminSettings.alertPosterMaxActionCount ?? 0;
  const isAlertSuppressedByLimits =
    (alertMaxDismissCount > 0 && alertDismissCount >= alertMaxDismissCount) ||
    (alertMaxActionCount > 0 && alertActionCount >= alertMaxActionCount);
  const isOnEpisodePage = Boolean(playingMedia);

  const isAlertPosterEligible =
    Boolean(adminSettings.alertPosterEnabled) &&
    hasAlertLoadDelayElapsed &&
    !isAlertPosterDismissed &&
    !isAlertSuppressedByLimits &&
    !isOverlayLockActive &&
    !isLoginPageOpen &&
    !isAdminPanelOpen &&
    !isOnEpisodePage &&
    matchesAdLayout(adminSettings.alertPosterLayouts);

  const isNarrowAdBarEligible =
    Boolean(adminSettings.narrowAdBarEnabled) &&
    hasNarrowBarDelayElapsed &&
    !isNarrowAdBarDismissed &&
    !isOverlayLockActive &&
    !isLoginPageOpen &&
    !isAdminPanelOpen &&
    !isOnEpisodePage &&
    matchesAdLayout(adminSettings.narrowAdBarLayouts);

  // Strict mutual exclusion: Alert Banner & Narrow Ad Bar NEVER display at the same time (and NEVER on Episode page)
  useEffect(() => {
    if (activeOverlayAd === 'alert_poster' && !isAlertPosterEligible) {
      setActiveOverlayAd(isNarrowAdBarEligible ? 'narrow_bar' : 'none');
      return;
    }
    if (activeOverlayAd === 'narrow_bar' && !isNarrowAdBarEligible) {
      setActiveOverlayAd(isAlertPosterEligible ? 'alert_poster' : 'none');
      return;
    }
    if (activeOverlayAd === 'none') {
      if (isAlertPosterEligible) {
        setActiveOverlayAd('alert_poster');
      } else if (isNarrowAdBarEligible) {
        setActiveOverlayAd('narrow_bar');
      }
    }
  }, [activeOverlayAd, isAlertPosterEligible, isNarrowAdBarEligible]);

  const isAlertPosterActive = activeOverlayAd === 'alert_poster' && isAlertPosterEligible;
  const isNarrowAdBarActive = activeOverlayAd === 'narrow_bar' && isNarrowAdBarEligible;

  useEffect(() => {
    const handleResize = () => {
      setWindowWidth(window.innerWidth);
      setIsMobile(detectIsMobileDevice());
      setIsTablet(detectIsTabletDevice());
      setIsLandscape(window.innerWidth > window.innerHeight);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    const vv = window.visualViewport;
    if (vv) vv.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      if (vv) vv.removeEventListener('resize', handleResize);
    };
  }, []);

  // Strictly block pinch-zoom, multi-touch zoom, and double-tap zoom across all screens in mobile layout
  useEffect(() => {
    if (!isMobile) return;
    let lastTouchEnd = 0;

    const handleTouchStartZoomBlock = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        e.preventDefault();
      }
    };
    const handleTouchMoveZoomBlock = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        e.preventDefault();
      }
    };
    const handleTouchEndZoomBlock = (e: TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-custom-player-root="true"]')) {
        return;
      }
      const now = Date.now();
      if (now - lastTouchEnd <= 300) {
        e.preventDefault();
      }
      lastTouchEnd = now;
    };
    const handleGestureZoomBlock = (e: Event) => {
      e.preventDefault();
    };

    document.addEventListener('touchstart', handleTouchStartZoomBlock, { passive: false });
    document.addEventListener('touchmove', handleTouchMoveZoomBlock, { passive: false });
    document.addEventListener('touchend', handleTouchEndZoomBlock, { passive: false });
    document.addEventListener('gesturestart', handleGestureZoomBlock, { passive: false } as any);
    document.addEventListener('gesturechange', handleGestureZoomBlock, { passive: false } as any);
    document.addEventListener('gestureend', handleGestureZoomBlock, { passive: false } as any);

    return () => {
      document.removeEventListener('touchstart', handleTouchStartZoomBlock);
      document.removeEventListener('touchmove', handleTouchMoveZoomBlock);
      document.removeEventListener('touchend', handleTouchEndZoomBlock);
      document.removeEventListener('gesturestart', handleGestureZoomBlock);
      document.removeEventListener('gesturechange', handleGestureZoomBlock);
      document.removeEventListener('gestureend', handleGestureZoomBlock);
    };
  }, [isMobile]);

  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState<boolean>(false);
  const [isMobileProfileOpen, setIsMobileProfileOpen] = useState<boolean>(false);
  const [actionSheetShow, setActionSheetShow] = useState<Show | null>(null);
  const [isMobileSeasonPickerOpen, setIsMobileSeasonPickerOpen] = useState<boolean>(false);
  const [isMobileProfileEditOpen, setIsMobileProfileEditOpen] = useState<boolean>(false);
  const [isMobileInfoSheetOpen, setIsMobileInfoSheetOpen] = useState<boolean>(false);
  const [customHeroShow, setCustomHeroShow] = useState<Show | null>(null);
  const [categoriesResetKey, setCategoriesResetKey] = useState<number>(0);
  const [selectedCategoryFromGenre, setSelectedCategoryFromGenre] = useState<CategoryItem | null>(null);
  const [selectedGenreView, setSelectedGenreView] = useState<GenreItem | CategoryItem | null>(null);
  const [genreDetailTypeFilter, setGenreDetailTypeFilter] = useState<'all' | 'movie' | 'series'>('all');
  const genreReturnScrollRef = useRef<number>(0);

  useEffect(() => {
    setGenreDetailTypeFilter('all');
  }, [selectedGenreView?.id]);
  const [isHamburgerDrawerOpen, setIsHamburgerDrawerOpen] = useState<boolean>(false);
  const [drawerDedicatedView, setDrawerDedicatedView] = useState<'top_10_movies' | 'top_10_series' | 'top_10_trending' | 'vertical_my_list' | null>(null);
  const [trendingTypeFilter, setTrendingTypeFilter] = useState<'series' | 'movie'>('series');
  const [top10AccessSource, setTop10AccessSource] = useState<'direct' | 'categories'>('direct');
  const [isNotificationOpen, setIsNotificationOpen] = useState<boolean>(false);

  useEffect(() => {
    if (!isNotificationOpen) return;
    setNotifications((prev) => (hasUnseenNotifications(prev) ? markNotificationsSeen(prev) : prev));
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsNotificationOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isNotificationOpen]);
  const [mobileTop10ShareShow, setMobileTop10ShareShow] = useState<Show | null>(null);
  const [isCategoriesDetailOpen, setIsCategoriesDetailOpen] = useState<boolean>(false);
  const [desktopSearchTermFilter, setDesktopSearchTermFilter] = useState<string>('');
  const [desktopCommittedExactQuery, setDesktopCommittedExactQuery] = useState<string>('');
  const searchExploreStripRef = useRef<HTMLDivElement>(null);
  const lastHomeClickTimeRef = useRef<number>(0);

  const pushRoute = (path: string, replace = false) => {
    if (typeof window === 'undefined') return;
    try {
      const current = `${window.location.pathname}${window.location.search}`;
      if (current === path) return;
      if (replace) {
        window.history.replaceState(null, '', path);
      } else {
        window.history.pushState(null, '', path);
      }
    } catch {}
  };

  const handleGoHome = () => {
    // Return to home without changing recommendation (only mobile triple tap reloads/rotates)
    setIs404Page(false);
    setLegalAboutPage(null);
    setDrawerDedicatedView(null);
    setSelectedShowForDetail(null);
    setSharedTitleShow(null);
    setDetailOriginMeta(null);
    setIsMobileSearchOpen(false);
    setIsMobileProfileOpen(false);
    setIsAccountModalOpen(false);
    setIsAppSettingsModalOpen(false);
    setSelectedSpecialFeed(null);
    setSelectedCategoryFilter(null);
    setSelectedCategoryFromGenre(null);
    setSelectedGenreView(null);
    setIsCategoriesDetailOpen(false);
    setDesktopSearchTermFilter('');
    setDesktopCommittedExactQuery('');
    setSearchQuery('');
    if (activeFilter !== 'all') {
      setActiveFilter('all');
      try {
        sessionStorage.setItem('cineflix_active_filter', 'all');
      } catch {}
    }
    pushRoute('/');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleTripleTapHome = () => {
    // In mobile layout, triple tap to home button reloads/rotates recommendation and feed arrangement
    const availableAll = shows.filter((s) => s.isAvailable !== false);
    const eligibleAll = availableAll.filter((s) => s.is_recommended !== false);
    const poolAll = eligibleAll.length > 0 ? eligibleAll : availableAll;
    const nextShow = getPinnedOrRotatingRecommendation(poolAll, 'dizi_pinned_rec_all', true) || poolAll[0] || null;

    setPageRecommendations((prev) => ({
      ...prev,
      all: nextShow
    }));
    setCustomHeroShow(nextShow);
    initialWatchlistRef.current = watchlist;
    initialWatchHistoryRef.current = watchHistory;

    try {
      const current = parseInt(localStorage.getItem('dizi_reload_count') || '0', 10);
      localStorage.setItem('dizi_reload_count', String(current + 3));
    } catch {}

    setIs404Page(false);
    setLegalAboutPage(null);
    setDrawerDedicatedView(null);
    setSelectedShowForDetail(null);
    setSharedTitleShow(null);
    setIsMobileSearchOpen(false);
    setIsMobileProfileOpen(false);
    setSelectedSpecialFeed(null);
    setSelectedCategoryFilter(null);
    setSelectedGenreView(null);
    setIsCategoriesDetailOpen(false);
    setDesktopSearchTermFilter('');
    setDesktopCommittedExactQuery('');
    setSearchQuery('');
    setActiveFilter('all');
    pushRoute('/');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleMobileSelectTab = (tab: 'home' | 'search' | 'profile' | 'trends') => {
    if (tab === 'trends') return;
    setActionSheetShow(null);
    setIsNotificationOpen(false);

    const isCurrentlyOnHome =
      activeFilter === 'all' &&
      !isMobileSearchOpen &&
      !isMobileProfileOpen &&
      !isNotificationOpen &&
      !selectedShowForDetail &&
      !drawerDedicatedView &&
      !selectedGenreView &&
      !selectedCategoryFilter &&
      !selectedSpecialFeed &&
      !is404Page &&
      !searchQuery.trim();

    if (tab === 'home') {
      if (isCurrentlyOnHome) {
        // Already on homepage: smoothly scroll back to top
        window.scrollTo({ top: 0, behavior: 'smooth' });
        homeSavedScrollYRef.current = 0;
        return;
      }

      // Coming back from another page/tab: return to homepage at the exact scroll position where user left off
      const savedScrollY = homeSavedScrollYRef.current || 0;
      setIs404Page(false);
      setLegalAboutPage(null);
      setDrawerDedicatedView(null);
      setSelectedShowForDetail(null);
      setSharedTitleShow(null);
      setDetailOriginMeta(null);
      setIsMobileProfileOpen(false);
      setIsMobileSearchOpen(false);
      setIsAccountModalOpen(false);
      setIsAppSettingsModalOpen(false);
      setSelectedSpecialFeed(null);
      setSelectedCategoryFilter(null);
      setSelectedCategoryFromGenre(null);
      setSelectedGenreView(null);
      setIsCategoriesDetailOpen(false);
      setDesktopSearchTermFilter('');
      setDesktopCommittedExactQuery('');
      setSearchQuery('');
      pageScrollPositionsRef.current.all = savedScrollY;
      if (activeFilter !== 'all') {
        setActiveFilter('all');
        try {
          sessionStorage.setItem('cineflix_active_filter', 'all');
        } catch {}
      }
      pushRoute('/');
      pendingHomeRestoreYRef.current = savedScrollY;
      window.scrollTo({ top: savedScrollY, left: 0, behavior: 'instant' });
    } else if (tab === 'search') {
      if (isCurrentlyOnHome) {
        homeSavedScrollYRef.current = window.scrollY;
      }
      setSelectedShowForDetail(null);
      setIsMobileProfileOpen(false);
      setIsMobileSearchOpen(true);
      pushRoute(searchQuery.trim() ? `/search?q=${encodeURIComponent(searchQuery.trim())}` : '/search');
    } else if (tab === 'profile') {
      if (isCurrentlyOnHome) {
        homeSavedScrollYRef.current = window.scrollY;
      }
      setSelectedShowForDetail(null);
      setIsMobileSearchOpen(false);
      setIsMobileProfileOpen(true);
      pushRoute('/profile');
    }
  };

  // Page Scroll Positions: remembers scroll position per page so switching always loads from where left
  const pageScrollPositionsRef = useRef<Record<string, number>>({
    all: 0,
    series: 0,
    movies: 0,
    categories: 0,
    watchlist: 0
  });
  const pendingHomeRestoreYRef = useRef<number | null>(null);

  // Disable native browser scroll restoration so Back button / swipe-back gestures NEVER jump Home to top: 0
  useLayoutEffect(() => {
    try {
      if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
        window.history.scrollRestoration = 'manual';
      }
    } catch {}
  }, []);
  const activeFilterRef = useRef(activeFilter);
  const preSearchScrollRef = useRef<number>(0);

  // Checks if user has scrolled down past 2 lines of regular feed
  const checkTwoFeedLinesScrolled = (): boolean => {
    const feedStrips = document.querySelectorAll('[data-feed-strip]');
    if (feedStrips.length >= 2) {
      const secondStrip = feedStrips[1] as HTMLElement;
      const rect = secondStrip.getBoundingClientRect();
      const secondStripBottomDocY = rect.bottom + window.scrollY;
      return window.scrollY >= secondStripBottomDocY - 120;
    }
    return window.scrollY > 950;
  };

  // Continuously track scroll position for the current page:
  // If user scrolled down more than 2 lines of regular feed on home, series, or movies page,
  // preserve the position; otherwise (less than 2 lines scrolled) reset to 0 (loads from top).
  useEffect(() => {
    const handleScroll = () => {
      const scrollY = window.scrollY;
      setIsMobileScrolled(scrollY > 10);
      const opacity = Math.min(0.9, (scrollY / 384) * 0.9);
      setMobileHeaderOpacity(opacity);

      // Mobile landscape top navbar hide on scroll down; reveal smoothly after scrolling up ~4cm (~150px)
      if (isMobileLandscape) {
        const delta = scrollY - mobileLandscapeLastScrollYRef.current;
        mobileLandscapeLastScrollYRef.current = scrollY;
        if (scrollY <= 16) {
          mobileLandscapeUpAccumRef.current = 0;
          setMobileLandscapeTopBarHidden(false);
        } else if (delta > 2) {
          mobileLandscapeUpAccumRef.current = 0;
          if (scrollY > 24) {
            setMobileLandscapeTopBarHidden(true);
          }
        } else if (delta < -1) {
          mobileLandscapeUpAccumRef.current += Math.abs(delta);
          if (mobileLandscapeUpAccumRef.current >= 150) {
            setMobileLandscapeTopBarHidden(false);
          }
        }
      } else {
        mobileLandscapeUpAccumRef.current = 0;
        mobileLandscapeLastScrollYRef.current = scrollY;
        setMobileLandscapeTopBarHidden(false);
      }

      if (
        !selectedShowForDetail &&
        !sharedTitleShow &&
        !isShareOverlayClosing &&
        !playingMedia &&
        !searchQuery &&
        !isMobileSearchOpen &&
        !isMobileProfileOpen &&
        !isAccountModalOpen &&
        !isAppSettingsModalOpen &&
        !isLoginPageOpen &&
        !isAdminPanelOpen &&
        !drawerDedicatedView &&
        !legalAboutPage &&
        !selectedGenreView &&
        !selectedCategoryFilter &&
        !selectedSpecialFeed
      ) {
        const current = activeFilterRef.current;
        if (current === 'all') {
          homeSavedScrollYRef.current = scrollY;
        }
        if (current === 'all' || current === 'series' || current === 'movies') {
          if (checkTwoFeedLinesScrolled()) {
            pageScrollPositionsRef.current[current] = window.scrollY;
          } else {
            pageScrollPositionsRef.current[current] = 0;
          }
        } else {
          pageScrollPositionsRef.current[current] = window.scrollY;
        }
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [
    selectedShowForDetail,
    sharedTitleShow,
    isShareOverlayClosing,
    playingMedia,
    searchQuery,
    isMobileLandscape,
    isMobileSearchOpen,
    isMobileProfileOpen,
    isAccountModalOpen,
    isAppSettingsModalOpen,
    isLoginPageOpen,
    isAdminPanelOpen,
    drawerDedicatedView,
    selectedGenreView,
    selectedCategoryFilter,
    selectedSpecialFeed
  ]);

  // Synchronously restore page scroll position BEFORE paint so returning to Home never flashes the top of the page
  useLayoutEffect(() => {
    activeFilterRef.current = activeFilter;
    const pendingBackY = activeFilter === 'all' ? pendingHomeRestoreYRef.current : null;
    const targetScroll =
      pendingBackY !== null ? pendingBackY : (pageScrollPositionsRef.current[activeFilter] ?? 0);
    if (pendingBackY !== null) {
      pendingHomeRestoreYRef.current = null;
    }

    window.scrollTo({
      top: targetScroll,
      left: 0,
      behavior: 'instant'
    });
  }, [activeFilter]);

  // Synchronously restore Home scroll position before paint after back-navigation closes any sub-view (genre/collection/search/profile/drawer)
  useLayoutEffect(() => {
    const targetY = pendingHomeRestoreYRef.current;
    if (targetY === null) return;
    if (
      activeFilter === 'all' &&
      !drawerDedicatedView &&
      !selectedSpecialFeed &&
      !selectedCategoryFilter &&
      !selectedGenreView &&
      !isMobileSearchOpen &&
      !isMobileProfileOpen &&
      !isAccountModalOpen &&
      !isAppSettingsModalOpen &&
      !searchQuery.trim()
    ) {
      pendingHomeRestoreYRef.current = null;
      window.scrollTo({ top: targetY, left: 0, behavior: 'instant' });
    }
  }, [
    activeFilter,
    drawerDedicatedView,
    selectedSpecialFeed,
    selectedCategoryFilter,
    selectedGenreView,
    isMobileSearchOpen,
    isMobileProfileOpen,
    isAccountModalOpen,
    isAppSettingsModalOpen,
    searchQuery
  ]);

  // Mobile hamburger drawer scroll locking is unified in the global scrollLock layout effect below.

  const handleSelectPage = (target: 'all' | 'series' | 'movies' | 'categories' | 'watchlist' | 'trends') => {
    setIs404Page(false);
    setLegalAboutPage(null);
    setDrawerDedicatedView(null);
    if (target === 'trends') return;
    if (target === 'all') {
      handleGoHome();
      return;
    }
    setSharedTitleShow(null);
    setDetailOriginMeta(null);
    if (target === 'categories') {
      setSelectedCategoryFromGenre(null);
      setIsCategoriesDetailOpen(false);
      setCategoriesResetKey((prev) => prev + 1);
    }
    setSelectedCategoryFilter(null);
    setSelectedSpecialFeed(null);
    setSelectedGenreView(null);
    setDesktopSearchTermFilter('');
    setDesktopCommittedExactQuery('');
    setSearchQuery('');
    if (activeFilter !== target) {
      if (activeFilter === 'all' || activeFilter === 'series' || activeFilter === 'movies') {
        if (checkTwoFeedLinesScrolled()) {
          pageScrollPositionsRef.current[activeFilter] = window.scrollY;
        } else {
          pageScrollPositionsRef.current[activeFilter] = 0;
        }
      } else {
        pageScrollPositionsRef.current[activeFilter] = window.scrollY;
      }
      setActiveFilter(target);
      try {
        sessionStorage.setItem('cineflix_active_filter', target);
      } catch {}
    } else {
      window.scrollTo({ top: pageScrollPositionsRef.current[target] || 0, behavior: 'instant' });
    }
    const routeMap: Record<string, string> = {
      series: '/series',
      movies: '/movies',
      categories: '/categories',
      watchlist: '/mylist'
    };
    pushRoute(routeMap[target] || '/');
  };

  const handleEditCuratedFeed = (feedId: string) => {
    setAdminEditingFeedId(feedId);
    setIsAdminPanelOpen(true);
  };

  const handleExploreSpecialFeed = (feed: FeedConfig, feedShows: Show[]) => {
    if (!feed.specialShowActionButton) return;
    const targetCatKey = feed.specialExploreCategory || (feed.categoryKey && feed.categoryKey !== 'custom' ? feed.categoryKey : 'historical-ottoman');
    const cat =
      (categoriesList || CATEGORIES_DATA).find(
        (c) => c.id === targetCatKey || c.name.toLowerCase() === targetCatKey.toLowerCase()
      ) ||
      CATEGORIES_DATA[0];

    const catNameLower = cat.name.toLowerCase();
    const catIdLower = cat.id.toLowerCase();

    const assignedShows = (feed.showIds || [])
      .map((id) => shows.find((s) => s.id === id))
      .filter((s): s is Show => Boolean(s));

    const matches = shows.filter((s) => {
      if (Array.isArray(s.categories) && s.categories.length > 0) {
        return s.categories.some((c) => c.toLowerCase() === catNameLower || c.toLowerCase() === catIdLower);
      }
      const showGenreStr = (s.genres || []).join(' ').toLowerCase();
      const titleStr = s.title.toLowerCase();
      const descStr = (s.shortDescription + ' ' + (s.synopsis || '')).toLowerCase();
      const kwList = (cat.genreKeywords && cat.genreKeywords.length > 0)
        ? cat.genreKeywords
        : cat.name.toLowerCase().split(/[ &,-]+/).filter(Boolean);
      return kwList.some((kw) => showGenreStr.includes(kw.toLowerCase()) || titleStr.includes(kw.toLowerCase()) || descStr.includes(kw.toLowerCase()));
    });

    const combined = [...feedShows];
    for (const s of [...assignedShows, ...matches]) {
      if (!combined.some((item) => item.id === s.id)) {
        combined.push(s);
      }
    }

    const finalShows = combined.length > 0 ? combined : shows;

    setSelectedCategoryFilter(null);
    setSelectedSpecialFeed({
      feed,
      shows: finalShows
    });
    pushRoute(`/collection/${encodeURIComponent(feed.id)}`);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleSelectCategoryCard = (category: CategoryItem) => {
    setSelectedCategoryFilter(category);
    setSelectedSpecialFeed(null);
    setActiveFilter('categories');
    const catNameLower = category.name.toLowerCase();
    const catIdLower = category.id.toLowerCase();
    const customIdSet = new Set(category.customShowIds || []);
    const explicitKeywords = (category.genreKeywords || []).map((k) => k.trim().toLowerCase()).filter(Boolean);
    const fallbackKeywords = category.name.toLowerCase().split(/[ &,-]+/).filter(Boolean);
    const matches = shows.filter((s) => {
      if (customIdSet.has(s.id)) return true;
      if (
        Array.isArray(s.categories) &&
        s.categories.some((c) => c.toLowerCase() === catNameLower || c.toLowerCase() === catIdLower)
      ) {
        return true;
      }
      const haystack = [
        ...(s.genres || []),
        ...(s.thisSeriesIs || []),
        s.title,
        s.shortDescription || '',
        s.synopsis || ''
      ]
        .join(' ')
        .toLowerCase();
      if (explicitKeywords.length > 0) {
        return explicitKeywords.some((kw) => haystack.includes(kw));
      }
      if (!s.categories || s.categories.length === 0) {
        return fallbackKeywords.some((kw) => haystack.includes(kw));
      }
      return false;
    });
    const availableMatches = matches.filter((s) => s.isAvailable !== false);
    const eligible = availableMatches.filter((s) => s.is_recommended !== false);
    const pool = eligible.length > 0 ? eligible : availableMatches;
    if (pool.length > 0) {
      const randomIdx = Math.floor(Math.random() * pool.length);
      setCategoryRandomHeroShow(pool[randomIdx]);
    } else {
      setCategoryRandomHeroShow(null);
    }
    const slug = category.id || category.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    pushRoute(`/categories/${encodeURIComponent(slug)}`);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleSearchChange = (query: string) => {
    if (!searchQuery && query) {
      preSearchScrollRef.current = window.scrollY;
    }
    if (query.trim() && sharedTitleShow) {
      setSharedTitleShow(null);
    }
    if (query.trim() && selectedGenreView) {
      setSelectedGenreView(null);
    }
    setDesktopSearchTermFilter('');
    setDesktopCommittedExactQuery('');
    setSearchQuery(query);
    if (query.trim()) {
      pushRoute(`/search?q=${encodeURIComponent(query.trim())}`, true);
      window.scrollTo({ top: 0, behavior: 'instant' });
    } else if (!query && searchQuery) {
      const fallbackRoute =
        activeFilter === 'series'
          ? '/series'
          : activeFilter === 'movies'
          ? '/movies'
          : activeFilter === 'categories'
          ? '/categories'
          : activeFilter === 'watchlist'
          ? '/mylist'
          : '/';
      pushRoute(fallbackRoute, true);
      requestAnimationFrame(() => {
        window.scrollTo({ top: preSearchScrollRef.current, behavior: 'instant' });
      });
    }
  };

  const handleClearSearch = () => {
    setDesktopSearchTermFilter('');
    setDesktopCommittedExactQuery('');
    setSearchQuery('');
    const fallbackRoute =
      activeFilter === 'series'
        ? '/series'
        : activeFilter === 'movies'
        ? '/movies'
        : activeFilter === 'categories'
        ? '/categories'
        : activeFilter === 'watchlist'
        ? '/mylist'
        : '/';
    pushRoute(fallbackRoute);
    requestAnimationFrame(() => {
      window.scrollTo({ top: preSearchScrollRef.current, behavior: 'instant' });
    });
  };

  // Save changes to localStorage for persistence
  useEffect(() => {
    localStorage.setItem('cineflix_shows', JSON.stringify(shows));
  }, [shows]);

  useEffect(() => {
    localStorage.setItem('cineflix_feeds_v2', JSON.stringify(feeds));
  }, [feeds]);

  useEffect(() => {
    localStorage.setItem('cineflix_settings', JSON.stringify(adminSettings));
    if (adminSettings.useCustomLogo && adminSettings.customLogoUrl) {
      localStorage.setItem('cineflix_custom_logo', adminSettings.customLogoUrl);
    } else {
      localStorage.removeItem('cineflix_custom_logo');
    }
    window.dispatchEvent(new Event('cineflix_branding_change'));
  }, [adminSettings]);

  useEffect(() => {
    localStorage.setItem('cineflix_watchlist', JSON.stringify(watchlist));
  }, [watchlist]);

  useEffect(() => {
    try {
      localStorage.setItem('cineflix_liked_shows', JSON.stringify(likedShowIds));
    } catch {}
  }, [likedShowIds]);

  // Toggle watchlist: only updates watchlist state during session, feed content does not change until next reload!
  const handleToggleWatchlist = (showId: string) => {
    triggerHaptic(10);
    const isAdding = !watchlist.includes(showId);
    setWatchlist((prev) =>
      isAdding ? Array.from(new Set([...prev, showId])) : prev.filter((id) => id !== showId)
    );
    if (isLoggedInRef.current) {
      queueWatchlistDelta(showId, isAdding ? 'add' : 'remove');
    }
  };

  const handleToggleLike = (showId: string) => {
    const isAdding = !likedShowIds.includes(showId);
    setLikedShowIds((prev) =>
      isAdding ? Array.from(new Set([...prev, showId])) : prev.filter((id) => id !== showId)
    );
    if (isLoggedInRef.current) {
      queueLikeDelta(showId, isAdding ? 'add' : 'remove');
    }
  };

  // Play Button Click / Interaction: Adds +1 point with timestamped log entry
  const handleIncrementPoints = (showId: string) => {
    const now = Date.now();
    setShows((prev) =>
      prev.map((s) => {
        if (s.id !== showId) return s;
        const currentPlays = s.play_events || [];
        // Keep logs clean (last 500 events)
        const updatedPlays = [...currentPlays.slice(-499), { timestamp: now }];
        return {
          ...s,
          points: s.points + 1,
          all_time_score: (s.all_time_score || s.points) + 1,
          play_events: updatedPlays
        };
      })
    );
  };

  // Helper to sync page title, meta tags, Open Graph, and Twitter preview tags
  const setMetaTags = (title: string, description: string, image?: string, url?: string) => {
    document.title = title;
    const setMeta = (prop: string, val: string, isName = false) => {
      const attr = isName ? 'name' : 'property';
      let el = document.querySelector(`meta[${attr}="${prop}"]`) as HTMLMetaElement | null;
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, prop);
        document.head.appendChild(el);
      }
      el.setAttribute('content', val);
    };

    setMeta('og:title', title);
    setMeta('og:description', description);
    if (image) setMeta('og:image', image);
    if (url) setMeta('og:url', url);

    setMeta('twitter:title', title, true);
    setMeta('twitter:description', description, true);
    if (image) setMeta('twitter:image', image, true);
  };

  // Helper to build clean, simplified URLs:
  // Multi-season: /watch/:slug/s1/e1
  // Single-season: /watch/:slug/e1 (omits season as requested!)
  // Movie / Show: /watch/:slug
  const buildCleanWatchUrl = (
    show: Show,
    episodeId?: string | null,
    options?: { subView?: string; trailerId?: string | null }
  ): string => {
    const slug = show.slug || show.id || show.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const totalSeasons = show.seasons?.length || (show.type === 'series' ? 1 : 0);

    let path = `/watch/${slug}`;

    if (episodeId && show.seasons) {
      let foundEp: any = null;
      let foundSeasonNum = 1;
      for (const s of show.seasons) {
        const ep = s.episodes?.find((e: any) => e.id === episodeId);
        if (ep) {
          foundEp = ep;
          foundSeasonNum = s.seasonNumber || ep.seasonNumber || 1;
          break;
        }
      }

      if (foundEp) {
        const epNum = foundEp.episodeNumber || 1;
        if (totalSeasons > 1) {
          path = `/watch/${slug}/s${foundSeasonNum}/e${epNum}`;
        } else {
          path = `/watch/${slug}/e${epNum}`;
        }
      }
    }

    const queryParams = new URLSearchParams();
    if (options?.subView === 'blog') queryParams.set('tab', 'blog');
    else if (options?.subView === 'cast') queryParams.set('tab', 'cast');
    if (options?.trailerId) queryParams.set('trailer', options.trailerId);

    const qs = queryParams.toString();
    return qs ? `${path}?${qs}` : path;
  };

  // Open Details Modal (or Full Size More Info Page on desktop when enabled by admin) & update address bar
  const handleOpenDetails = (
    show: Show,
    mode: 'trailer' | 'episode' = 'trailer',
    subView: 'main' | 'cast' | 'blog' = 'main',
    episodeId?: string | null,
    trailerId?: string | null,
    originMeta?: DetailsOriginMeta
  ) => {
    isClosingViaPopstateRef.current = false;
    setIs404Page(false);
    setLegalAboutPage(null);
    setDetailOriginMeta(originMeta || { sourceFeedType: 'other' });
    const slug = show.slug || show.id || show.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const liveShow = shows.find((s) => s.id === show.id) || show;
    const { shareTitle, shareDescription, linkPreviewImage } = resolveShowShareMeta(liveShow, platformName, isMobile);
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

    if (!isMobile && adminSettings.useFullSizeMoreInfoByDefault) {
      if (sharedTitleShowRef.current && sharedTitleShowRef.current.id !== liveShow.id) {
        shareBackStackRef.current.push(sharedTitleShowRef.current);
      } else if (!sharedTitleShowRef.current) {
        browseScrollYRef.current = window.scrollY;
        shareBackStackRef.current = [];
      }
      setSelectedShowForDetail(null);
      setIsShareOverlayClosing(false);
      setSharedTitleShow(liveShow);
      window.scrollTo({ top: 0, behavior: 'instant' });
      try {
        const cleanUrl = buildCleanWatchUrl(liveShow, episodeId, { subView, trailerId });
        const cur = `${window.location.pathname}${window.location.search}`;
        if (cur !== cleanUrl) {
          window.history.pushState({ showId: liveShow.id, slug, fullSizeMoreInfo: true }, '', cleanUrl);
        }
        setMetaTags(shareTitle, shareDescription, linkPreviewImage, `${currentOrigin}${cleanUrl}`);
      } catch {}
      return;
    }

    setDetailVideoMode(mode);
    setDetailSubView(subView);
    setDetailEpisodeId(episodeId || null);
    setDetailTrailerId(trailerId || null);
    setSelectedShowForDetail(liveShow);

    try {
      const cleanUrl = buildCleanWatchUrl(liveShow, episodeId, { subView, trailerId });
      const cur = `${window.location.pathname}${window.location.search}`;
      if (cur !== cleanUrl) {
        window.history.pushState({ showId: liveShow.id, slug }, '', cleanUrl);
      }
      const canonicalShareUrl = `${currentOrigin}${cleanUrl}`;
      setMetaTags(shareTitle, shareDescription, linkPreviewImage, canonicalShareUrl);
    } catch {}
  };

  const handleCloseDetails = (skipHistoryPush?: boolean) => {
    const shouldSkipPush = Boolean(skipHistoryPush || isClosingViaPopstateRef.current);
    isClosingViaPopstateRef.current = false;
    setSelectedShowForDetail(null);
    setDetailOriginMeta(null);
    setDetailSubView('main');
    setDetailEpisodeId(null);
    setDetailTrailerId(null);
    try {
      if (!shouldSkipPush) {
        window.history.pushState(null, '', '/');
      }
      setMetaTags(
        `${platformName} – Discover Cast, Official Trailers, and Urdu Dubbed Turkish Dramas`,
        `Discover Cast, Official Trailers, and Urdu Dubbed Turkish Dramas on ${platformName}.`,
        `${window.location.origin}/favicon/android-chrome-512x512.png`,
        window.location.origin
      );
    } catch {}
  };

  // Sub-view change listener for trailers, blog, cast, and episodes (uses replaceState so Back closes modal in 1 gesture)
  const handleSubViewChange = (
    view: 'main' | 'cast' | 'blog',
    meta?: { episode?: Episode | null; trailer?: TrailerItem | null }
  ) => {
    setDetailSubView(view);
    if (!selectedShowForDetail) return;
    try {
      const cleanUrl = buildCleanWatchUrl(
        selectedShowForDetail,
        meta?.episode?.id || null,
        { subView: view, trailerId: meta?.trailer?.id || null }
      );
      const cur = `${window.location.pathname}${window.location.search}`;
      if (cur !== cleanUrl) {
        window.history.replaceState(null, '', cleanUrl);
      }

      if (view === 'blog') {
        setMetaTags(
          `${selectedShowForDetail.blog.heading} – ${platformName}`,
          selectedShowForDetail.blog.sections[0]?.content || selectedShowForDetail.shortDescription,
          selectedShowForDetail.blog.heroImage || selectedShowForDetail.posterLandscapeUrl,
          window.location.origin + cleanUrl
        );
      } else if (view === 'cast') {
        setMetaTags(
          `${selectedShowForDetail.title} – Cast & Characters – ${platformName}`,
          `Explore the cast and characters of ${selectedShowForDetail.title}`,
          selectedShowForDetail.posterLandscapeUrl,
          window.location.origin + cleanUrl
        );
      } else if (meta?.episode) {
        const epTitle = `${selectedShowForDetail.title} S${meta.episode.seasonNumber || 1}:E${meta.episode.episodeNumber} "${meta.episode.title}"`;
        setMetaTags(
          `${epTitle} – ${platformName}`,
          meta.episode.synopsis || meta.episode.subheading || selectedShowForDetail.shortDescription,
          meta.episode.thumbnailUrl || selectedShowForDetail.posterLandscapeUrl,
          window.location.origin + cleanUrl
        );
      } else if (meta?.trailer) {
        const trTitle = `${meta.trailer.title} – ${selectedShowForDetail.title} Trailer`;
        setMetaTags(
          `${trTitle} – ${platformName}`,
          `Watch official trailer for ${selectedShowForDetail.title}`,
          meta.trailer.thumbnailUrl || selectedShowForDetail.posterLandscapeUrl,
          window.location.origin + cleanUrl
        );
      } else {
        const liveDetail = shows.find((s) => s.id === selectedShowForDetail.id) || selectedShowForDetail;
        const { shareTitle, shareDescription, linkPreviewImage } = resolveShowShareMeta(liveDetail, platformName, isMobile);
        const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
        setMetaTags(
          shareTitle,
          shareDescription,
          linkPreviewImage,
          currentOrigin + cleanUrl
        );
      }
    } catch {}
  };

  // Ephemeral Actor Pool modal: intentionally NOT pushed to browser history so Back gesture never re-opens closed actor cards
  const handleSelectActorForPool = (actor: CastMember) => {
    setSelectedActorForPool(actor);
  };

  const handleCloseActorPool = () => {
    setSelectedActorForPool(null);
  };

  // Keep desktop More Info UI synced with admin panel setting
  useEffect(() => {
    if (!isMobile && adminSettings.useFullSizeMoreInfoByDefault && selectedShowForDetail) {
      const targetShow = selectedShowForDetail;
      setSelectedShowForDetail(null);
      setIsShareOverlayClosing(false);
      setSharedTitleShow(targetShow);
    } else if (!isMobile && !adminSettings.useFullSizeMoreInfoByDefault && sharedTitleShow) {
      const targetShow = sharedTitleShow;
      setSharedTitleShow(null);
      setSelectedShowForDetail(targetShow);
    }
  }, [isMobile, adminSettings.useFullSizeMoreInfoByDefault, selectedShowForDetail, sharedTitleShow]);

  // Shareable URL slug listener: /watch/:slug and /share/:slug both open in the admin-selected More Info design
  useEffect(() => {
    const handleUrlChange = () => {
      try {
        const wasPlayingFullPlayer = Boolean(playingMediaRef.current);
        if (suppressNextPlayerPopRef.current) {
          suppressNextPlayerPopRef.current = false;
        } else if (wasPlayingFullPlayer && !window.history.state?.isFullPlayer) {
          const ev = new CustomEvent('dizi-player-system-back', { cancelable: true });
          window.dispatchEvent(ev);
          if (!ev.defaultPrevented) {
            setPlayingMedia(null);
            if (detectOrientationMobile()) {
              exitMobileImmersiveLandscape();
            }
          }
        }

        // CRITICAL: When directly playing a video (isFullPlayer history entry), NEVER mount More Info underneath
        // (e.g. when handleIncrementPoints updates `shows` or right before history.back() completes).
        if (window.history.state?.isFullPlayer) {
          return;
        }

        const urlParams = new URLSearchParams(window.location.search);
        const watchParam = urlParams.get('watch');
        const shareParam = urlParams.get('share');
        const episodeParam = urlParams.get('episode');
        const trailerParam = urlParams.get('trailer');
        const tabParam = urlParams.get('tab');
        const actorParam = urlParams.get('actor');

        const pathname = window.location.pathname;
        const normalizedPathname = pathname.replace(/\/+$/, '') || '/';
        const isLegalAboutTarget =
          normalizedPathname.toLowerCase() === '/privacy-policy' ||
          normalizedPathname.toLowerCase() === '/terms-of-service' ||
          normalizedPathname.toLowerCase() === '/about';
        if (normalizedPathname === '/login' || normalizedPathname === '/signup') {
          setIs404Page(false);
          setLegalAboutPage(null);
          setLoginInitialMode(normalizedPathname === '/signup' ? 'create' : 'login');
          setIsLoginPageOpen(true);
          return;
        }
        setIsLoginPageOpen(false);
        let pathTitleSlug: string | null = null;
        let pathSeasonNumber: number | null = null;
        let pathEpisodeNumber: number | null = null;

        const shareMatch = pathname.match(/^\/share\/([^/]+)\/?$/i);
        const multiSeasonMatch = pathname.match(/^\/watch\/([^/]+)\/s([0-9]+)\/e([0-9]+)\/?$/i);
        const singleSeasonMatch = pathname.match(/^\/watch\/([^/]+)\/e([0-9]+)\/?$/i);
        const showOnlyMatch = pathname.match(/^\/watch\/([^/]+)\/?$/i);

        if (shareMatch) {
          pathTitleSlug = decodeURIComponent(shareMatch[1]);
        } else if (multiSeasonMatch) {
          pathTitleSlug = decodeURIComponent(multiSeasonMatch[1]);
          pathSeasonNumber = parseInt(multiSeasonMatch[2], 10);
          pathEpisodeNumber = parseInt(multiSeasonMatch[3], 10);
        } else if (singleSeasonMatch) {
          pathTitleSlug = decodeURIComponent(singleSeasonMatch[1]);
          pathSeasonNumber = 1;
          pathEpisodeNumber = parseInt(singleSeasonMatch[2], 10);
        } else if (showOnlyMatch) {
          pathTitleSlug = decodeURIComponent(showOnlyMatch[1]);
        } else if (pathname.startsWith('/watch/') || pathname.startsWith('/share/')) {
          shareBackStackRef.current = [];
          setSharedTitleShow(null);
          setSelectedShowForDetail(null);
          setIs404Page(true);
          return;
        }

        if (actorParam) {
          const foundActor = shows.flatMap((s) => s.cast).find(
            (c) =>
              c.id.toLowerCase() === actorParam.toLowerCase() ||
              c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') === actorParam.toLowerCase()
          );
          if (foundActor) {
            setSelectedActorForPool(foundActor);
          }
        } else {
          setSelectedActorForPool((prev) => (prev ? null : prev));
        }

        const effectiveTitleTarget = pathTitleSlug || watchParam || shareParam;

        if (effectiveTitleTarget) {
          const matched = shows.find(
            (s) =>
              s.id.toLowerCase() === effectiveTitleTarget.toLowerCase() ||
              s.slug?.toLowerCase() === effectiveTitleTarget.toLowerCase() ||
              s.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') === effectiveTitleTarget.toLowerCase()
          );
          if (matched) {
            let resolvedEpId = episodeParam || null;
            if (pathEpisodeNumber !== null && matched.seasons) {
              for (const sea of matched.seasons) {
                if (pathSeasonNumber === null || sea.seasonNumber === pathSeasonNumber) {
                  const ep = sea.episodes?.find((e: any) => e.episodeNumber === pathEpisodeNumber);
                  if (ep) {
                    resolvedEpId = ep.id;
                    break;
                  }
                }
              }
            }

            const isMobileScreen = detectIsMobileDevice();
            if (!isMobileScreen && adminSettings.useFullSizeMoreInfoByDefault) {
              const isReturningToSameShare = sharedTitleShowRef.current?.id === matched.id;
              if (
                shareBackStackRef.current.length > 0 &&
                shareBackStackRef.current[shareBackStackRef.current.length - 1].id === matched.id
              ) {
                shareBackStackRef.current.pop();
              }
              setSelectedShowForDetail(null);
              setIsShareOverlayClosing(false);
              setSharedTitleShow(matched);
              setIs404Page(false);
              if (!isReturningToSameShare) {
                const scroller = document.querySelector<HTMLElement>('[data-share-overlay-scroll="true"]');
                if (scroller) scroller.scrollTop = 0;
              }
            } else {
              shareBackStackRef.current = [];
              setSharedTitleShow(null);
              setSelectedShowForDetail(matched);
              setIs404Page(false);
              setDetailEpisodeId(resolvedEpId || null);
              setDetailTrailerId(trailerParam || null);
              if (tabParam === 'blog' || tabParam === 'cast') {
                setDetailSubView(tabParam);
              } else {
                setDetailSubView('main');
              }
              if (resolvedEpId) {
                setDetailVideoMode('episode');
              } else {
                setDetailVideoMode('trailer');
              }
            }

            const { shareTitle, shareDescription, linkPreviewImage } = resolveShowShareMeta(matched, platformName, isMobileScreen);
            const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
            const cleanUrl = buildCleanWatchUrl(matched, resolvedEpId, { subView: tabParam || undefined, trailerId: trailerParam });
            setMetaTags(shareTitle, shareDescription, linkPreviewImage, currentOrigin + cleanUrl);
            return;
          } else {
            shareBackStackRef.current = [];
            setSharedTitleShow(null);
            setSelectedShowForDetail(null);
            setIs404Page(true);
            return;
          }
        } else {
          shareBackStackRef.current = [];
          let handledShareAnim = false;
          if (!isLegalAboutTarget && sharedTitleShowRef.current) {
            const ev = new CustomEvent('dizi-share-system-back', { cancelable: true });
            window.dispatchEvent(ev);
            if (ev.defaultPrevented) {
              handledShareAnim = true;
            }
          }
          if (!handledShareAnim) {
            setSharedTitleShow((prev) => (prev ? null : prev));
          }

          let handledWithAnimation = false;
          if (!isLegalAboutTarget && selectedShowRef.current) {
            const ev = new CustomEvent('dizi-detail-system-back', { cancelable: true });
            window.dispatchEvent(ev);
            if (ev.defaultPrevented) {
              handledWithAnimation = true;
              isClosingViaPopstateRef.current = true;
            }
          }
          if (!handledWithAnimation) {
            setSelectedShowForDetail((prev) => (prev ? null : prev));
          }
        }

        // Hydrate full page URL routes (Home, Series, Movies, Categories, Category Slug, My List, Top 10, Collection, Search, Profile, Account, Settings, TV, MyTV, Privacy, Terms, About)
        if (!pathname.startsWith('/watch/') && !pathname.startsWith('/share/') && !pathname.startsWith('/admin')) {
          const cleanPath = pathname.replace(/\/+$/, '') || '/';
          const lowerCleanPath = cleanPath.toLowerCase();
          if (
            lowerCleanPath === '/privacy-policy' ||
            lowerCleanPath === '/terms-of-service' ||
            lowerCleanPath === '/about'
          ) {
            const targetPage: LegalAboutPageType =
              lowerCleanPath === '/privacy-policy'
                ? 'privacy'
                : lowerCleanPath === '/terms-of-service'
                ? 'terms'
                : 'about';
            setIs404Page(false);
            setIsTvRoute(false);
            setIsMyTvRoute(false);
            setIsShareOverlayClosing(false);
            setSharedTitleShow(null);
            setSelectedShowForDetail(null);
            setDrawerDedicatedView(null);
            setSelectedSpecialFeed(null);
            setSelectedCategoryFilter(null);
            setSelectedCategoryFromGenre(null);
            setSelectedGenreView(null);
            setIsCategoriesDetailOpen(false);
            setIsMobileSearchOpen(false);
            setIsMobileProfileOpen(false);
            setIsAccountModalOpen(false);
            setIsAppSettingsModalOpen(false);
            setSearchQuery('');
            setLegalAboutPage(targetPage);
            window.scrollTo({ top: 0, behavior: 'instant' });
            return;
          }
          setLegalAboutPage(null);

          if (cleanPath === '/mytv' || cleanPath === '/tv8') {
            setIs404Page(false);
            setIsTvRoute(false);
            setIsMyTvRoute(true);
            setMyTvInitialCode(urlParams.get('code') || '');
            return;
          }
          setIsMyTvRoute(false);
          if (cleanPath === '/tv' || cleanPath.startsWith('/tv/')) {
            setIs404Page(false);
            setIsTvRoute(true);
            return;
          }
          if (cleanPath === '/series') {
            setIs404Page(false);
            setDrawerDedicatedView(null);
            setSelectedSpecialFeed(null);
            setSelectedCategoryFilter(null);
            setSelectedCategoryFromGenre(null);
            setSelectedGenreView(null);
            setIsMobileSearchOpen(false);
            setIsMobileProfileOpen(false);
            setIsAccountModalOpen(false);
            setIsAppSettingsModalOpen(false);
            setSearchQuery('');
            setActiveFilter('series');
          } else if (cleanPath === '/movies') {
            setIs404Page(false);
            setDrawerDedicatedView(null);
            setSelectedSpecialFeed(null);
            setSelectedCategoryFilter(null);
            setSelectedCategoryFromGenre(null);
            setSelectedGenreView(null);
            setIsMobileSearchOpen(false);
            setIsMobileProfileOpen(false);
            setIsAccountModalOpen(false);
            setIsAppSettingsModalOpen(false);
            setSearchQuery('');
            setActiveFilter('movies');
          } else if (cleanPath === '/categories') {
            setIs404Page(false);
            setDrawerDedicatedView(null);
            setSelectedSpecialFeed(null);
            setSelectedCategoryFilter(null);
            setSelectedCategoryFromGenre(null);
            setSelectedGenreView(null);
            setIsCategoriesDetailOpen(false);
            setIsMobileSearchOpen(false);
            setIsMobileProfileOpen(false);
            setIsAccountModalOpen(false);
            setIsAppSettingsModalOpen(false);
            setSearchQuery('');
            setActiveFilter('categories');
          } else if (cleanPath.startsWith('/categories/')) {
            const catSlug = decodeURIComponent(cleanPath.slice('/categories/'.length)).toLowerCase();
            const foundCat = (categoriesList || CATEGORIES_DATA).find(
              (c) =>
                c.id.toLowerCase() === catSlug ||
                c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') === catSlug ||
                c.name.toLowerCase() === catSlug
            );
            setDrawerDedicatedView(null);
            setSelectedSpecialFeed(null);
            setSelectedGenreView(null);
            setIsMobileSearchOpen(false);
            setIsMobileProfileOpen(false);
            setIsAccountModalOpen(false);
            setIsAppSettingsModalOpen(false);
            setSearchQuery('');
            setActiveFilter('categories');
            if (foundCat) {
              setIs404Page(false);
              setSelectedCategoryFromGenre(foundCat);
              setIsCategoriesDetailOpen(true);
            } else {
              setIs404Page(true);
            }
          } else if (cleanPath.startsWith('/genre/')) {
            const genreSlug = decodeURIComponent(cleanPath.slice('/genre/'.length)).toLowerCase();
            const managed = (adminSettings.managedGenres || []).filter((g) => g.enabled !== false);
            const pool: Array<GenreItem | CategoryItem> = [
              ...managed.map((g) => ({
                id: g.id,
                name: g.name,
                displayName: g.displayName || g.name.toUpperCase(),
                imageUrl: g.imageUrl || '',
                keywords: g.keywords && g.keywords.length > 0 ? g.keywords : [g.name.toLowerCase()]
              })),
              ...DEFAULT_GENRES,
              ...(categoriesList || CATEGORIES_DATA)
            ];
            const foundGenre = pool.find(
              (g) =>
                g.id.toLowerCase() === genreSlug ||
                g.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') === genreSlug ||
                g.name.toLowerCase() === genreSlug
            );
            setDrawerDedicatedView(null);
            setSelectedSpecialFeed(null);
            setSelectedCategoryFilter(null);
            setSelectedCategoryFromGenre(null);
            setIsCategoriesDetailOpen(false);
            setIsMobileSearchOpen(false);
            setIsMobileProfileOpen(false);
            setIsAccountModalOpen(false);
            setIsAppSettingsModalOpen(false);
            setSearchQuery('');
            if (foundGenre) {
              setIs404Page(false);
              setSelectedGenreView(foundGenre);
            } else {
              setSelectedGenreView({
                id: genreSlug,
                name: genreSlug.replace(/-/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
                displayName: genreSlug.replace(/-/g, ' ').toUpperCase(),
                imageUrl: '',
                keywords: [genreSlug.replace(/-/g, ' ')]
              });
              setIs404Page(false);
            }
          } else if (cleanPath === '/mylist') {
            setIs404Page(false);
            setDrawerDedicatedView(null);
            setSelectedSpecialFeed(null);
            setSelectedCategoryFilter(null);
            setSelectedGenreView(null);
            setIsMobileSearchOpen(false);
            setIsMobileProfileOpen(false);
            setIsAccountModalOpen(false);
            setIsAppSettingsModalOpen(false);
            setSearchQuery('');
            setActiveFilter('watchlist');
          } else if (cleanPath === '/mylist/saved') {
            setIs404Page(false);
            setSelectedSpecialFeed(null);
            setIsMobileSearchOpen(false);
            setIsMobileProfileOpen(false);
            setIsAccountModalOpen(false);
            setIsAppSettingsModalOpen(false);
            setDrawerDedicatedView('vertical_my_list');
          } else if (cleanPath === '/top10/movies') {
            setIs404Page(false);
            setSelectedSpecialFeed(null);
            setIsMobileSearchOpen(false);
            setIsMobileProfileOpen(false);
            setIsAccountModalOpen(false);
            setIsAppSettingsModalOpen(false);
            setTop10AccessSource('direct');
            setDrawerDedicatedView('top_10_movies');
          } else if (cleanPath === '/top10/series' || cleanPath === '/top10') {
            setIs404Page(false);
            setSelectedSpecialFeed(null);
            setIsMobileSearchOpen(false);
            setIsMobileProfileOpen(false);
            setIsAccountModalOpen(false);
            setIsAppSettingsModalOpen(false);
            setTop10AccessSource('direct');
            setDrawerDedicatedView('top_10_series');
          } else if (cleanPath.startsWith('/collection/')) {
            const feedId = decodeURIComponent(cleanPath.slice('/collection/'.length));
            const foundFeed = feeds.find((f) => f.id === feedId);
            setDrawerDedicatedView(null);
            setIsMobileSearchOpen(false);
            setIsMobileProfileOpen(false);
            setIsAccountModalOpen(false);
            setIsAppSettingsModalOpen(false);
            if (foundFeed && foundFeed.specialShowActionButton) {
              setIs404Page(false);
              const feedShows = (foundFeed.showIds || [])
                .map((id) => shows.find((s) => s.id === id))
                .filter((s): s is Show => Boolean(s));
              setSelectedSpecialFeed({ feed: foundFeed, shows: feedShows.length > 0 ? feedShows : shows });
            } else if (foundFeed) {
              setIs404Page(false);
              setSelectedSpecialFeed(null);
            } else {
              setIs404Page(true);
            }
          } else if (cleanPath === '/search') {
            setIs404Page(false);
            const qParam = urlParams.get('q') || '';
            setDrawerDedicatedView(null);
            setSelectedSpecialFeed(null);
            setIsMobileProfileOpen(false);
            setIsAccountModalOpen(false);
            setIsAppSettingsModalOpen(false);
            setSearchQuery(qParam);
            if (detectIsMobileDevice()) {
              setIsMobileSearchOpen(true);
            }
          } else if (cleanPath === '/profile') {
            setIs404Page(false);
            setIsMobileSearchOpen(false);
            setIsAccountModalOpen(false);
            setIsAppSettingsModalOpen(false);
            setIsMobileProfileOpen(true);
          } else if (cleanPath === '/account') {
            setIs404Page(false);
            setIsAppSettingsModalOpen(false);
            if (isLoggedIn) {
              setIsAccountModalOpen(true);
            } else {
              setIsAccountModalOpen(false);
              setLoginInitialMode('login');
              setIsLoginPageOpen(true);
            }
          } else if (cleanPath === '/settings') {
            setIs404Page(false);
            setIsAccountModalOpen(false);
            setIsAppSettingsModalOpen(true);
          } else if (cleanPath === '/' && !effectiveTitleTarget) {
            const savedHomeY = homeSavedScrollYRef.current || 0;
            if (savedHomeY > 0) {
              pageScrollPositionsRef.current.all = savedHomeY;
              pendingHomeRestoreYRef.current = savedHomeY;
            }
            setIs404Page(false);
            setDrawerDedicatedView(null);
            setSelectedSpecialFeed(null);
            setSelectedCategoryFilter(null);
            setSelectedCategoryFromGenre(null);
            setSelectedGenreView(null);
            setIsCategoriesDetailOpen(false);
            setIsMobileSearchOpen(false);
            setIsMobileProfileOpen(false);
            setIsAccountModalOpen(false);
            setIsAppSettingsModalOpen(false);
            setSearchQuery('');
            setActiveFilter('all');
            if (savedHomeY > 0 && window.scrollY !== savedHomeY) {
              window.scrollTo({ top: savedHomeY, left: 0, behavior: 'instant' });
            }
          } else if (cleanPath !== '/') {
            setIs404Page(true);
          }
        }
      } catch {}
    };

    handleUrlChange();
    window.addEventListener('popstate', handleUrlChange);
    return () => window.removeEventListener('popstate', handleUrlChange);
  }, [shows, feeds, categoriesList]);

  // Cleanly lock/unlock background scroll synchronously before paint via ref-counted lock so opening/closing modals never shifts the page.
  const globalScrollLockActiveRef = useRef<boolean>(false);
  useLayoutEffect(() => {
    const isAnyModalOpen = Boolean(
      selectedShowForDetail ||
      playingMedia ||
      selectedActorForPool ||
      isAdminPanelOpen ||
      isAccountModalOpen ||
      isAppSettingsModalOpen ||
      isRequestContentModalOpen ||
      isWatchlistModalOpen ||
      isDownloadModalOpen ||
      isMobileSearchOpen ||
      isMobileProfileOpen ||
      isHamburgerDrawerOpen ||
      isNotificationOpen ||
      isOverlayLockActive ||
      isAlertPosterActive
    );
    if (isAnyModalOpen && !globalScrollLockActiveRef.current) {
      globalScrollLockActiveRef.current = true;
      acquireScrollLock();
    } else if (!isAnyModalOpen && globalScrollLockActiveRef.current) {
      globalScrollLockActiveRef.current = false;
      releaseScrollLock();
    }

    // Failsafe: when no app-level overlay or sheet is open, guarantee home page scrolling is never stuck locked
    if (!isAnyModalOpen && !actionSheetShow && !isNotificationOpen && !mobileTop10ShareShow) {
      forceReleaseScrollLock();
    }
  }, [
    selectedShowForDetail,
    playingMedia,
    selectedActorForPool,
    isAdminPanelOpen,
    isAccountModalOpen,
    isAppSettingsModalOpen,
    isRequestContentModalOpen,
    isWatchlistModalOpen,
    isDownloadModalOpen,
    isMobileSearchOpen,
    isMobileProfileOpen,
    isHamburgerDrawerOpen,
    isOverlayLockActive,
    isAlertPosterActive,
    actionSheetShow,
    isNotificationOpen,
    mobileTop10ShareShow
  ]);

  useLayoutEffect(() => {
    return () => {
      if (globalScrollLockActiveRef.current) {
        globalScrollLockActiveRef.current = false;
        releaseScrollLock();
      }
    };
  }, []);

  // Synchronously restore saved browse scroll position BEFORE paint when Full-Size Desktop More Info starts sliding back down
  useLayoutEffect(() => {
    if (isShareOverlayClosing && !isMobile) {
      const savedY = browseScrollYRef.current || homeSavedScrollYRef.current || 0;
      window.scrollTo({ top: savedY, left: 0, behavior: 'instant' });
    }
  }, [isShareOverlayClosing, isMobile]);

  // Synchronously restore saved browse scroll position BEFORE paint when returning from Full-Size Desktop More Info
  const prevSharedTitleRef = useRef<Show | null>(null);
  useLayoutEffect(() => {
    if (prevSharedTitleRef.current && !sharedTitleShow && !isMobile) {
      const savedY = browseScrollYRef.current || homeSavedScrollYRef.current || 0;
      window.scrollTo({ top: savedY, left: 0, behavior: 'instant' });
    }
    prevSharedTitleRef.current = sharedTitleShow;
  }, [sharedTitleShow, isMobile]);

  // Post-login center logo glide animation into Home / Profile navbar logo (never when going to Profile PIN or avatar splash)
  useEffect(() => {
    if (isLoginPageOpen || isOverlayLockActive || !pendingLoginLogoRectRef.current) return;
    const startRect = pendingLoginLogoRectRef.current;
    pendingLoginLogoRectRef.current = null;

    let raf1 = 0;
    let raf2 = 0;
    let raf3 = 0;
    let clearTimer: number | null = null;

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const candidates = Array.from(
          document.querySelectorAll<HTMLElement>('[data-brand-logo-target="true"]')
        );
        const visibleTarget = candidates.find((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });

        const startCenterX = startRect.left + startRect.width / 2;
        const startCenterY = startRect.top + startRect.height / 2;

        let dx = 0;
        let dy = 28 - startCenterY;
        let targetScale = 0.72;

        if (visibleTarget) {
          const targetRect = visibleTarget.getBoundingClientRect();
          const targetCenterX = targetRect.left + targetRect.width / 2;
          const targetCenterY = targetRect.top + targetRect.height / 2;
          dx = targetCenterX - startCenterX;
          dy = targetCenterY - startCenterY;
          targetScale = Math.max(0.45, Math.min(1.4, targetRect.height / Math.max(1, startRect.height)));
        } else {
          dx = window.innerWidth / 2 - startCenterX;
        }

        setLoginLogoGlide({
          startLeft: startRect.left,
          startTop: startRect.top,
          startWidth: startRect.width,
          startHeight: startRect.height,
          dx,
          dy,
          targetScale,
          active: false
        });

        raf3 = window.requestAnimationFrame(() => {
          setLoginLogoGlide((prev) => (prev ? { ...prev, active: true } : null));
        });

        clearTimer = window.setTimeout(() => {
          setLoginLogoGlide(null);
        }, 620);
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.cancelAnimationFrame(raf3);
      if (clearTimer !== null) window.clearTimeout(clearTimer);
    };
  }, [isLoginPageOpen, isOverlayLockActive]);

  // Media Resource Protection:
  // Prevents saving images/videos, opening in new tab via context menu or drag, copying addresses, and Ctrl+S
  useEffect(() => {
    const handleContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.tagName === 'IMG' ||
        target.tagName === 'VIDEO' ||
        target.closest('img') ||
        target.closest('video') ||
        target.closest('[data-media-protected]') ||
        (target instanceof Element && window.getComputedStyle(target).backgroundImage !== 'none')
      ) {
        e.preventDefault();
        return false;
      }
    };

    const handleDragStart = (e: DragEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.tagName === 'IMG' || target.tagName === 'VIDEO' || target.closest('img') || target.closest('video')) {
        e.preventDefault();
        return false;
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
      }
    };

    document.addEventListener('contextmenu', handleContextMenu, true);
    document.addEventListener('dragstart', handleDragStart, true);
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      document.removeEventListener('contextmenu', handleContextMenu, true);
      document.removeEventListener('dragstart', handleDragStart, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, []);

  // Play show: plays explicit episode if clicked, else resumes from watch history or plays first episode
  const handlePlayShow = (show: Show, explicitEpisode?: Episode | null) => {
    handleIncrementPoints(show.id);
    const hasExplicitEp = Boolean(
      explicitEpisode &&
        typeof explicitEpisode === 'object' &&
        ('episodeNumber' in explicitEpisode || 'id' in explicitEpisode)
    );
    const firstNonEmptySeason = show.seasons?.find((s) => s.episodes && s.episodes.length > 0);
    const hasEpisodes =
      show.type === 'series' &&
      show.isAvailable !== false &&
      Boolean(firstNonEmptySeason);
    const firstEp = hasEpisodes ? firstNonEmptySeason!.episodes[0] : null;

    // Check if user has watch history for this show to resume where left off
    const historyItem = watchHistory[show.id];
    let chosenEp = hasExplicitEp ? explicitEpisode! : firstEp;
    let initialSeekTime = 0;

    if (hasExplicitEp && explicitEpisode) {
      const epKey =
        explicitEpisode.id ||
        `s${explicitEpisode.seasonNumber || 1}e${explicitEpisode.episodeNumber}`;
      const epProgress = historyItem?.episodesProgress?.[epKey];
      const startSec = parseTimeToSeconds(explicitEpisode.startTime) || 0;
      const isSameEpisodeAsHistory = Boolean(
        historyItem &&
          ((historyItem.episodeId && historyItem.episodeId === explicitEpisode.id) ||
            (historyItem.episodeNumber &&
              historyItem.episodeNumber === explicitEpisode.episodeNumber &&
              (!historyItem.seasonNumber ||
                historyItem.seasonNumber === (explicitEpisode.seasonNumber || 1))))
      );

      const explicitNextAppearOffset = getEpisodeNextAppearOffsetSec(
        explicitEpisode.nextEpisodeAppearTime,
        explicitEpisode.startTime
      );
      const isEpCompleted = Boolean(
        epProgress?.completed ||
          (epProgress &&
            isWatchedToCompletion(epProgress.currentTime, epProgress.duration, explicitNextAppearOffset))
      );

      if (isEpCompleted) {
        initialSeekTime = startSec;
      } else if (epProgress?.rawVideoTime !== undefined && epProgress.rawVideoTime > 0) {
        initialSeekTime = epProgress.rawVideoTime;
      } else if (epProgress?.currentTime && epProgress.currentTime > 0) {
        initialSeekTime = startSec + epProgress.currentTime;
      } else if (
        isSameEpisodeAsHistory &&
        historyItem?.rawVideoTime !== undefined &&
        historyItem.rawVideoTime > 0
      ) {
        initialSeekTime = historyItem.rawVideoTime;
      } else if (
        isSameEpisodeAsHistory &&
        historyItem?.currentTime &&
        historyItem.currentTime > 0
      ) {
        initialSeekTime = startSec + historyItem.currentTime;
      } else {
        initialSeekTime = startSec;
      }
    } else if (historyItem) {
      const playback = resolveShowPlaybackState(show, historyItem);
      if (playback.mode === 'next_episode' && playback.targetEpisode) {
        chosenEp = playback.targetEpisode;
        initialSeekTime = parseTimeToSeconds(playback.targetEpisode.startTime) || 0;
      } else {
        if (show.seasons && show.seasons.length > 0) {
          for (const sea of show.seasons) {
            const match = sea.episodes.find(
              (e) =>
                (historyItem.episodeId && e.id === historyItem.episodeId) ||
                (historyItem.episodeNumber &&
                  e.episodeNumber === historyItem.episodeNumber &&
                  (!historyItem.seasonNumber || sea.seasonNumber === historyItem.seasonNumber))
            );
            if (match) {
              chosenEp = match;
              break;
            }
          }
        }

        const epKey =
          chosenEp?.id ||
          (chosenEp?.episodeNumber !== undefined
            ? `s${chosenEp?.seasonNumber || 1}e${chosenEp?.episodeNumber}`
            : 'movie');
        const epProgress = historyItem.episodesProgress?.[epKey];
        const startSec = parseTimeToSeconds(chosenEp?.startTime) || 0;
        const chosenNextAppearOffset = getEpisodeNextAppearOffsetSec(
          chosenEp?.nextEpisodeAppearTime,
          chosenEp?.startTime
        );
        const isItemCompleted = Boolean(
          epProgress?.completed ||
            historyItem.completed ||
            (epProgress &&
              isWatchedToCompletion(epProgress.currentTime, epProgress.duration, chosenNextAppearOffset)) ||
            isWatchedToCompletion(historyItem.currentTime, historyItem.duration, chosenNextAppearOffset)
        );

        if (isItemCompleted) {
          initialSeekTime = startSec;
        } else if (epProgress?.rawVideoTime !== undefined && epProgress.rawVideoTime > 0) {
          initialSeekTime = epProgress.rawVideoTime;
        } else if (epProgress?.currentTime && epProgress.currentTime > 0) {
          initialSeekTime = startSec + epProgress.currentTime;
        } else if (historyItem.rawVideoTime !== undefined && historyItem.rawVideoTime > 0) {
          initialSeekTime = historyItem.rawVideoTime;
        } else if (historyItem.currentTime && historyItem.currentTime > 0) {
          initialSeekTime = startSec + historyItem.currentTime;
        } else {
          initialSeekTime = startSec;
        }
      }
    }

    const activeEp = chosenEp || firstEp;

    // Find next episode relative to activeEp (supports moving across seasons)
    const secondEp = activeEp
      ? findNextEpisodeInShow(show, activeEp.seasonNumber, activeEp.episodeNumber, activeEp.id)
      : null;

    // If title is not available or source is direct target link, only load trailer
    const isTargetLink =
      show.isAvailable === false ||
      (show.type === 'movie' && (show.movieStreamType === 'external' || (show as any).movieStreamType === 'target_link')) ||
      Boolean(activeEp && (activeEp.videoSourceType === 'external' || (activeEp as any).videoSourceType === 'target_link'));

    const effectiveVideoUrl = isTargetLink
      ? (show.trailerUrl || show.hoverPreviewUrl || '')
      : activeEp
      ? activeEp.videoUrl
      : (show.movieStreamUrl || show.trailerUrl || show.hoverPreviewUrl || '');

    const effectiveSourceType: VideoSourceType = isTargetLink
      ? 'direct'
      : activeEp
      ? (activeEp.videoSourceType || 'direct')
      : (show.movieStreamType || 'direct');

    const title = show.title;
    const activeEpTag = activeEp
      ? formatCompactEpisodeTag(show, activeEp.seasonNumber || 1, activeEp.episodeNumber)
      : '';
    const epSubtitle = isTargetLink
      ? 'Official Trailer'
      : activeEp
      ? activeEp.subheading
        ? `${activeEpTag} "${activeEp.title}" • ${activeEp.subheading}`
        : `${activeEpTag} "${activeEp.title}"`
      : show.type === 'movie'
      ? `${show.releaseYear.split('-')[0]} • Full Movie`
      : 'Official Preview';

    try {
      const slug = show.slug || show.id || show.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      const prePlayerUrl = `${window.location.pathname}${window.location.search}`;
      const cleanUrl = buildCleanWatchUrl(
        show,
        activeEp && !isTargetLink ? activeEp.id : null,
        { trailerId: isTargetLink ? 'main' : null }
      );
      window.history.pushState(
        { ...(window.history.state || {}), showId: show.id, slug, isFullPlayer: true, prePlayerUrl },
        '',
        cleanUrl
      );
      setMetaTags(
        `${show.title} – Watch on ${platformName}`,
        show.shortDescription || show.synopsis,
        show.posterLandscapeUrl || show.backdropUrl,
        window.location.origin + cleanUrl
      );
    } catch {}

    // Record user watch history progress: ONLY for episodes and movies, NEVER for trailers
    if (activeEp && !isTargetLink) {
      recordWatchProgress(
        show,
        activeEp.seasonNumber,
        activeEp.episodeNumber,
        activeEp.title,
        effectiveVideoUrl,
        effectiveSourceType,
        activeEp.thumbnailUrl,
        activeEp.id
      );
    } else if (show.type === 'movie' && !isTargetLink) {
      recordWatchProgress(
        show,
        undefined,
        undefined,
        'Full Movie',
        effectiveVideoUrl,
        effectiveSourceType,
        show.posterLandscapeUrl || show.backdropUrl
      );
    }

    const nextMedia = {
      show,
      videoUrl: effectiveVideoUrl,
      videoSourceType: effectiveSourceType,
      title,
      subtitle: epSubtitle,
      episodeSubtitle: epSubtitle,
      titleLogoUrl: show.titleLogoUrl,
      previewThumbnailUrl: isTargetLink
        ? show.posterLandscapeUrl || show.backdropUrl
        : activeEp?.thumbnailUrl || show.posterLandscapeUrl || show.backdropUrl,
      startTime: isTargetLink ? undefined : activeEp?.startTime,
      endTime: isTargetLink ? undefined : activeEp?.endTime,
      initialCurrentTime: isTargetLink ? 0 : initialSeekTime,
      isTrailer: Boolean(isTargetLink),
      playerBgImageUrl: isTargetLink ? show.backdropUrl : activeEp?.playerBgImageUrl || show.backdropUrl,
      seasonNumber: isTargetLink ? undefined : activeEp?.seasonNumber,
      episodeNumber: isTargetLink ? undefined : activeEp?.episodeNumber,
      episodeId: isTargetLink ? undefined : activeEp?.id,
      episodeTitle: isTargetLink ? undefined : activeEp?.title,
      hasNextEpisode: isTargetLink ? false : Boolean(secondEp),
      nextEpisodeInfo:
        !isTargetLink && secondEp
          ? (() => {
              const secondTag = formatCompactEpisodeTag(show, secondEp.seasonNumber || 1, secondEp.episodeNumber);
              const secondSub = secondEp.subheading
                ? `${secondTag} "${secondEp.title}" • ${secondEp.subheading}`
                : `${secondTag} "${secondEp.title}"`;
              return {
                videoUrl: secondEp.videoUrl,
                videoSourceType: secondEp.videoSourceType,
                subtitle: secondSub,
                episodeSubtitle: secondSub,
                previewThumbnailUrl: secondEp.thumbnailUrl,
                startTime: secondEp.startTime,
                endTime: secondEp.endTime,
                playerBgImageUrl: secondEp.playerBgImageUrl || show.backdropUrl,
                seasonNumber: secondEp.seasonNumber,
                episodeNumber: secondEp.episodeNumber
              };
            })()
          : null
    };
    if (isMobile && !isTablet && detectOrientationMobile() && !isTargetLink) {
      const willUseCustomPlayer = !isEmbedVideo(effectiveVideoUrl, effectiveSourceType);
      if (willUseCustomPlayer || adminSettings.mobileAutoFullscreenLandscapeEmbed) {
        enterMobileImmersiveLandscape(document.documentElement);
      } else {
        lockDeviceLandscape(null, false).catch(() => {});
      }
    }
    playingMediaRef.current = nextMedia;
    setPlayingMedia(nextMedia);
  };

  // Update show blog
  const handleUpdateShowBlog = (showId: string, updatedBlog: Show['blog']) => {
    setShows((prev) =>
      prev.map((s) => (s.id === showId ? { ...s, blog: updatedBlog } : s))
    );
    if (selectedShowForDetail && selectedShowForDetail.id === showId) {
      setSelectedShowForDetail((prev) => (prev ? { ...prev, blog: updatedBlog } : null));
    }
  };

  // Autocomplete suggestion pool (ordered by popularity/points: show titles first, then Turkish titles, genres, cast)
  const searchSuggestions = useMemo(() => {
    const sorted = [...shows].sort((a, b) => (b.points || 0) - (a.points || 0));
    const terms: string[] = [];
    const seen = new Set<string>();
    const add = (val?: string) => {
      if (!val) return;
      const clean = val.trim();
      if (!clean || seen.has(clean.toLowerCase())) return;
      seen.add(clean.toLowerCase());
      terms.push(clean);
    };
    sorted.forEach((s) => {
      add(s.title);
      add(s.turkishTitle);
      s.supportingTitles?.forEach(add);
    });
    sorted.forEach((s) => {
      s.genres?.forEach(add);
      s.categories?.forEach(add);
      s.cast?.slice(0, 2).forEach((c) => add(c.name));
    });
    return terms;
  }, [shows]);

  // Search filtering: Exact matches, Related matches, "More to explore" terms/genres, and Exact Spotlight detection
  const {
    exactSearchShows,
    searchFeed1Shows,
    searchFeed2Shows,
    exactDesktopSpotlightShow,
    desktopExploreTerms,
    desktopGridShows,
    desktopGridHeading
  } = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      return {
        exactSearchShows: [],
        searchFeed1Shows: [],
        searchFeed2Shows: [],
        exactDesktopSpotlightShow: null as Show | null,
        desktopExploreTerms: [] as Array<{ label: string; kind: 'title' | 'genre' }>,
        desktopGridShows: [] as Show[],
        desktopGridHeading: ''
      };
    }

    const exact = shows.filter((s) => {
      const titleMatch = s.title.toLowerCase().includes(query);
      const realTitleMatch = Boolean(s.turkishTitle && s.turkishTitle.toLowerCase().includes(query));
      const supportingMatch = Boolean(s.supportingTitles && s.supportingTitles.some((st) => st.toLowerCase().includes(query)));
      const logoTextMatch = Boolean(
        (s.logoText && s.logoText.toLowerCase().includes(query)) ||
        (s.logoSubtext && s.logoSubtext.toLowerCase().includes(query))
      );
      const tagCategoryMatch = Boolean(s.categories && s.categories.some((cat) => cat.toLowerCase().includes(query)));
      const vibeMatch = Boolean(s.thisSeriesIs && s.thisSeriesIs.some((vibe) => vibe.toLowerCase().includes(query)));
      const castMatch = s.cast.some((c) => c.name.toLowerCase().includes(query) || c.character.toLowerCase().includes(query));
      const genreMatch = s.genres.some((g) => g.toLowerCase().includes(query));
      const descMatch = s.shortDescription.toLowerCase().includes(query) || s.synopsis.toLowerCase().includes(query);
      return titleMatch || realTitleMatch || supportingMatch || logoTextMatch || tagCategoryMatch || vibeMatch || castMatch || genreMatch || descMatch;
    });

    exact.sort((a, b) => {
      const aExact = a.title.toLowerCase() === query || a.turkishTitle?.toLowerCase() === query;
      const bExact = b.title.toLowerCase() === query || b.turkishTitle?.toLowerCase() === query;
      if (aExact && !bExact) return -1;
      if (!aExact && bExact) return 1;
      const aStarts = a.title.toLowerCase().startsWith(query);
      const bStarts = b.title.toLowerCase().startsWith(query);
      if (aStarts && !bStarts) return -1;
      if (!aStarts && bStarts) return 1;
      return (b.points || 0) - (a.points || 0);
    });

    const exactShowIds = new Set(exact.map((s) => s.id));
    const targetGenres = new Set<string>();
    exact.forEach((s) => s.genres.forEach((g) => targetGenres.add(g.toLowerCase())));
    const targetActors = new Set<string>();
    exact.forEach((s) => s.cast.forEach((c) => targetActors.add(c.name.toLowerCase())));

    const nonExactShows = shows.filter((s) => !exactShowIds.has(s.id));
    const scoredRelated = nonExactShows.map((s) => {
      let score = 0;
      s.genres.forEach((g) => {
        if (targetGenres.has(g.toLowerCase()) || g.toLowerCase().includes(query)) score += 3;
      });
      s.cast.forEach((c) => {
        if (targetActors.has(c.name.toLowerCase()) || c.name.toLowerCase().includes(query)) score += 4;
      });
      if (exact.length > 0 && s.type === exact[0].type) score += 1;
      score += (s.points || 0) * 0.05 + s.imdbRating * 0.1;
      return { show: s, score };
    });
    scoredRelated.sort((a, b) => b.score - a.score);
    const related = scoredRelated.map((item) => item.show);

    const feed1 = exact.length > 0
      ? [...exact, ...related.slice(0, Math.max(3, 8 - exact.length))]
      : (related.length > 0 ? related.slice(0, 8) : shows.slice(0, 8));
    const feed2 = related.length > 0 ? related : nonExactShows;

    // Exact title spotlight detection (renders ONLY when an exact title matches)
    const exactTitleShow = shows.find(
      (s) =>
        s.title.toLowerCase() === query ||
        (s.turkishTitle && s.turkishTitle.toLowerCase() === query) ||
        (s.supportingTitles && s.supportingTitles.some((st) => st.toLowerCase() === query))
    ) || null;

    // Build "More to explore:" chips strictly matching the entered query (genres/categories/traits/titles/cast containing query)
    const exploreList: Array<{ label: string; kind: 'title' | 'genre' }> = [];
    const seenExplore = new Set<string>();
    const addExplore = (label: string, kind: 'title' | 'genre') => {
      const clean = label.trim();
      if (!clean || !clean.toLowerCase().includes(query) || seenExplore.has(clean.toLowerCase())) return;
      seenExplore.add(clean.toLowerCase());
      exploreList.push({ label: clean, kind });
    };

    const scoreMatch = (txt: string) => {
      const lower = txt.toLowerCase();
      if (lower === query) return 3;
      if (lower.startsWith(query)) return 2;
      if (lower.split(/\s+/).some((w) => w.startsWith(query))) return 1;
      return 0;
    };

    const matchingCollectionTerms = Array.from(
      new Set([
        ...categoriesList.map((c) => c.name).filter((n) => n.toLowerCase().includes(query)),
        ...shows.flatMap((s) => s.genres).filter((g) => g.toLowerCase().includes(query)),
        ...shows.flatMap((s) => s.thisSeriesIs || []).filter((v) => v.toLowerCase().includes(query))
      ])
    ).sort((a, b) => scoreMatch(b) - scoreMatch(a));

    const matchingTitleTerms = Array.from(
      new Set([
        ...exact
          .flatMap((s) => [s.title, ...(s.supportingTitles || []), s.turkishTitle || ''])
          .filter((t) => t && t.toLowerCase().includes(query)),
        ...shows
          .flatMap((s) => [s.title, ...(s.supportingTitles || []), ...s.cast.map((c) => c.name)])
          .filter((t) => t && t.toLowerCase().includes(query))
      ])
    ).sort((a, b) => scoreMatch(b) - scoreMatch(a));

    const maxLen = Math.max(matchingCollectionTerms.length, matchingTitleTerms.length);
    for (let i = 0; i < maxLen && exploreList.length < 14; i++) {
      if (i < matchingCollectionTerms.length) addExplore(matchingCollectionTerms[i], 'genre');
      if (i < matchingTitleTerms.length && exploreList.length < 14) {
        addExplore(matchingTitleTerms[i], 'title');
      }
    }

    // Active Desktop grid items
    let activeGrid: Show[] = [];
    let activeHeading = `Results for "${searchQuery.trim()}"`;

    if (desktopSearchTermFilter) {
      const termLower = desktopSearchTermFilter.toLowerCase();
      activeHeading = `Titles in: ${desktopSearchTermFilter}`;
      activeGrid = shows
        .filter(
          (s) =>
            s.title.toLowerCase() === termLower ||
            s.title.toLowerCase().includes(termLower) ||
            Boolean(s.turkishTitle && s.turkishTitle.toLowerCase().includes(termLower)) ||
            Boolean(s.supportingTitles?.some((st) => st.toLowerCase().includes(termLower))) ||
            s.genres.some((g) => g.toLowerCase() === termLower) ||
            Boolean(s.categories?.some((c) => c.toLowerCase() === termLower)) ||
            Boolean(s.thisSeriesIs?.some((v) => v.toLowerCase() === termLower)) ||
            s.cast.some((c) => c.name.toLowerCase().includes(termLower))
        )
        .sort((a, b) => (b.points || 0) - (a.points || 0))
        .slice(0, 32);
    } else if (exactTitleShow) {
      activeHeading = `More like ${exactTitleShow.title}`;
      activeGrid = related.filter((s) => s.id !== exactTitleShow.id).slice(0, 16); // 4 rows x 4 cards
    } else {
      const merged = [...exact, ...related.filter((r) => !exactShowIds.has(r.id))];
      activeGrid = merged.slice(0, 32); // max 8 rows x 4 cards
    }

    return {
      exactSearchShows: exact,
      searchFeed1Shows: feed1,
      searchFeed2Shows: feed2,
      exactDesktopSpotlightShow: exactTitleShow,
      desktopExploreTerms: exploreList,
      desktopGridShows: activeGrid,
      desktopGridHeading: activeHeading
    };
  }, [searchQuery, desktopCommittedExactQuery, desktopSearchTermFilter, shows, categoriesList]);

  // Freeze catalog snapshot per session (only refreshes on page reload/reopen or if admin adds/removes shows)
  // so clicking/liking/playing never reshuffles homepage rows mid-session.
  const showsIdSignature = useMemo(() => shows.map((s) => s.id).join('|'), [shows]);
  const showsSnapshotForFeedsRef = useRef<Show[]>(shows);
  const lastShowsSigRef = useRef<string>(showsIdSignature);
  if (lastShowsSigRef.current !== showsIdSignature) {
    lastShowsSigRef.current = showsIdSignature;
    showsSnapshotForFeedsRef.current = shows;
  }

  const baseDailyFeeds = useMemo(() => {
    const rows = generateDailyFeeds(
      showsSnapshotForFeedsRef.current,
      initialWatchHistoryRef.current,
      initialWatchlistRef.current,
      new Date(currentTimeSlot),
      feeds,
      arrangementCycle
    );

    // Special feed ONLY shows on home page (activeFilter === 'all')
    const pageRows = activeFilter === 'all' ? rows : rows.filter((row) => !row.isSpecialFeed);

    if (activeFilter === 'series') {
      return pageRows
        .map((row) => ({
          ...row,
          shows: row.shows.filter((s) => s.type === 'series')
        }))
        .filter((row) => row.shows.length >= 2 || row.id === 'feed-continue-watching');
    }

    if (activeFilter === 'movies') {
      return pageRows
        .map((row) => ({
          ...row,
          shows: row.shows.filter((s) => s.type === 'movie')
        }))
        .filter((row) => row.shows.length >= 2 || row.id === 'feed-continue-watching');
    }

    return pageRows;
  }, [showsIdSignature, currentTimeSlot, feeds, activeFilter, arrangementCycle]);

  // Hydrate live show metadata AND update ONLY the Keep Watching row live when watchHistory changes
  const dailyFeeds = useMemo(() => {
    const showById = new Map<string, Show>();
    for (const s of shows) showById.set(s.id, s);

    // Compute live Keep Watching list from current watchHistory
    const historyEntries = Object.values(watchHistory || {})
      .filter(Boolean)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const liveContinueShows: Show[] = [];
    const seenIds = new Set<string>();
    for (const h of historyEntries) {
      if (!h.showId || seenIds.has(h.showId)) continue;
      const liveShow = showById.get(h.showId);
      if (!liveShow) continue;
      if (activeFilter === 'series' && liveShow.type !== 'series') continue;
      if (activeFilter === 'movies' && liveShow.type !== 'movie') continue;
      const isUnfinished =
        h.seasonNumber !== undefined ||
        h.episodeNumber !== undefined ||
        (liveShow.type === 'movie' && !isWatchedToCompletion(h.currentTime, h.duration));
      if (isUnfinished && !h.completed) {
        seenIds.add(liveShow.id);
        liveContinueShows.push(liveShow);
      }
    }

    let hadContinueRow = false;
    const hydrated = baseDailyFeeds
      .map((row) => {
        if (row.id === 'feed-continue-watching' || row.categoryKey === 'continue_watching') {
          hadContinueRow = true;
          return {
            ...row,
            shows: liveContinueShows
          };
        }
        return {
          ...row,
          shows: row.shows.map((s) => showById.get(s.id) || s)
        };
      })
      .filter((row) => {
        if (row.id === 'feed-continue-watching' || row.categoryKey === 'continue_watching') {
          return row.shows.length >= 1;
        }
        return true;
      });

    // If user started watching a new title during this session and Keep Watching wasn't mounted yet,
    // insert it cleanly right after the first row without disturbing any other row order.
    if (!hadContinueRow && liveContinueShows.length >= 1) {
      const keepWatchingRow = {
        id: 'feed-continue-watching',
        title: 'Keep Watching',
        subtitle: 'Pick up right where you left off',
        categoryKey: 'continue_watching' as const,
        shows: liveContinueShows
      };
      const insertAt = hydrated.length > 0 ? 1 : 0;
      hydrated.splice(insertAt, 0, keepWatchingRow);
    }

    return hydrated;
  }, [baseDailyFeeds, shows, watchHistory, activeFilter]);

  // Category filter: matching shows and custom feed lines for multi-line regular feed (strictly from that category)
  const categoryMatchingShows = useMemo(() => {
    if (!selectedCategoryFilter) return [];
    const catNameLower = selectedCategoryFilter.name.toLowerCase();
    const catIdLower = selectedCategoryFilter.id.toLowerCase();
    const customIdSet = new Set(selectedCategoryFilter.customShowIds || []);
    const explicitKeywords = (selectedCategoryFilter.genreKeywords || [])
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
    const fallbackKeywords = selectedCategoryFilter.name
      .toLowerCase()
      .split(/[ &,-]+/)
      .filter(Boolean);

    const matches = shows.filter((s) => {
      // 1. Explicitly hand-picked custom shows/movies assigned to this category
      if (customIdSet.has(s.id)) return true;

      // 2. Direct match with checked categories on show
      if (
        Array.isArray(s.categories) &&
        s.categories.some((c) => c.toLowerCase() === catNameLower || c.toLowerCase() === catIdLower)
      ) {
        return true;
      }

      // 3. Explicit genre/trait keywords configured on category (or name fallback if show has no categories)
      const haystack = [
        ...(s.genres || []),
        ...(s.thisSeriesIs || []),
        s.title,
        s.shortDescription || '',
        s.synopsis || ''
      ]
        .join(' ')
        .toLowerCase();

      if (explicitKeywords.length > 0) {
        return explicitKeywords.some((kw) => haystack.includes(kw));
      }
      if (!s.categories || s.categories.length === 0) {
        return fallbackKeywords.some((kw) => haystack.includes(kw));
      }
      return false;
    });
    return matches;
  }, [shows, selectedCategoryFilter]);

  const categoryFeedsToRender = useMemo(() => {
    if (!selectedCategoryFilter) return null;
    const catName = selectedCategoryFilter.name;
    const allMatches = categoryMatchingShows;
    const seriesMatches = allMatches.filter((s) => s.type === 'series');
    const movieMatches = allMatches.filter((s) => s.type === 'movie');
    const topRatedMatches = [...allMatches].sort((a, b) => b.imdbRating - a.imdbRating);
    const trendingMatches = [...allMatches].sort((a, b) => (b.all_time_score || b.points) - (a.all_time_score || a.points));

    const feedList: Array<{
      feed: FeedConfig;
      customShows: Show[];
    }> = [
      {
        feed: {
          id: `cat-featured-${selectedCategoryFilter.id}`,
          title: `Featured in ${catName}`,
          categoryKey: `cat_${selectedCategoryFilter.id}`,
          enabled: true,
          displayOrder: 1,
          showRankNumbers: false
        },
        customShows: trendingMatches.length > 0 ? trendingMatches : allMatches
      }
    ];

    if (seriesMatches.length > 0) {
      feedList.push({
        feed: {
          id: `cat-series-${selectedCategoryFilter.id}`,
          title: `${catName} Series & Dramas`,
          categoryKey: `cat_series_${selectedCategoryFilter.id}`,
          filterType: 'series',
          enabled: true,
          displayOrder: 2,
          showRankNumbers: false
        },
        customShows: seriesMatches
      });
    }

    if (movieMatches.length > 0) {
      feedList.push({
        feed: {
          id: `cat-movies-${selectedCategoryFilter.id}`,
          title: `${catName} Movies & Feature Films`,
          categoryKey: `cat_movies_${selectedCategoryFilter.id}`,
          filterType: 'movie',
          enabled: true,
          displayOrder: 3,
          showRankNumbers: false
        },
        customShows: movieMatches
      });
    }

    feedList.push({
      feed: {
        id: `cat-top-rated-${selectedCategoryFilter.id}`,
        title: `Critically Acclaimed ${catName}`,
        categoryKey: `cat_top_${selectedCategoryFilter.id}`,
        enabled: true,
        displayOrder: 4,
        showRankNumbers: false
      },
      customShows: topRatedMatches
    });

    return feedList;
  }, [selectedCategoryFilter, categoryMatchingShows]);

  // Recommendation per page (respects is_recommended eligibility flag and rotates on reload):
  const currentHeroShow = useMemo<Show | null>(() => {
    if (!shows || shows.length === 0) return null;

    if (selectedCategoryFilter) {
      const availableCatMatches = categoryMatchingShows.filter((s) => s.isAvailable !== false);
      if (
        categoryRandomHeroShow &&
        categoryRandomHeroShow.isAvailable !== false &&
        availableCatMatches.some((s) => s.id === categoryRandomHeroShow.id)
      ) {
        return categoryRandomHeroShow;
      }
      const catMatches = availableCatMatches.filter((s) => s.is_recommended !== false);
      const pool = catMatches.length > 0 ? catMatches : availableCatMatches;
      if (pool.length > 0) {
        return getPinnedOrRotatingRecommendation(pool, `dizi_pinned_rec_cat_${selectedCategoryFilter.id}`, false) || pool[0];
      }
      return null;
    }
    if (customHeroShow && customHeroShow.isAvailable !== false && activeFilter === 'all' && !selectedCategoryFilter) {
      return customHeroShow;
    }
    // Only available items with is_recommended !== false can appear as hero recommendation
    const availableShows = shows.filter((s) => s.isAvailable !== false);
    const eligibleShows = availableShows.filter((s) => s.is_recommended !== false);
    const pool = eligibleShows.length > 0 ? eligibleShows : availableShows;
    if (pool.length === 0) return null;

    if (activeFilter === 'movies') {
      return (pageRecommendations.movies && pageRecommendations.movies.isAvailable !== false ? pageRecommendations.movies : null) || pool.find((s) => s.type === 'movie') || pool[0] || null;
    }
    if (activeFilter === 'series') {
      return (pageRecommendations.series && pageRecommendations.series.isAvailable !== false ? pageRecommendations.series : null) || pool.find((s) => s.type === 'series') || pool[0] || null;
    }
    return (
      (pageRecommendations.all && pageRecommendations.all.isAvailable !== false ? pageRecommendations.all : null) ||
      (heroShow && heroShow.isAvailable !== false && heroShow.is_recommended !== false ? heroShow : pool[0]) ||
      null
    );
  }, [activeFilter, selectedCategoryFilter, categoryMatchingShows, shows, pageRecommendations, heroShow, customHeroShow, categoryRandomHeroShow]);

  // 6 available special single feed titles for carousel on desktop and mobile homepage (stable per session; rotates fresh on page reload/refresh)
  const sessionSpecialSingleIdsRef = useRef<string[] | null>(null);
  const specialSingleFeedShows = useMemo<Show[]>(() => {
    const availableShows = (shows || []).filter((s) => s.isAvailable !== false);
    if (availableShows.length === 0) return [];

    const explicitAvailable = availableShows.filter((s) => s.isSpecialSingleFeedEligible === true);
    const nonExplicitAvailable = availableShows.filter(
      (s) => !explicitAvailable.some((e) => e.id === s.id) && s.id !== currentHeroShow?.id
    );
    const pool =
      explicitAvailable.length >= 6
        ? explicitAvailable
        : [...explicitAvailable, ...nonExplicitAvailable];
    const targetLen = Math.min(6, pool.length);

    if (sessionSpecialSingleIdsRef.current && sessionSpecialSingleIdsRef.current.length > 0) {
      const resolved = sessionSpecialSingleIdsRef.current
        .map((id) => pool.find((s) => s.id === id))
        .filter((s): s is Show => Boolean(s));
      if (resolved.length === targetLen) {
        return resolved;
      }
    }

    const shuffleCopy = <T,>(arr: T[]): T[] => {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };

    const chosen =
      explicitAvailable.length >= 6
        ? shuffleCopy(explicitAvailable).slice(0, 6)
        : [
            ...shuffleCopy(explicitAvailable),
            ...shuffleCopy(nonExplicitAvailable),
          ].slice(0, 6);

    sessionSpecialSingleIdsRef.current = chosen.map((s) => s.id);
    return chosen;
  }, [shows, currentHeroShow]);

  // Handler for selecting genre card from Browse by Genre row:
  // Opens dedicated genre titles page with the exact same top header name & card style as Category card detail, WITHOUT opening the Categories tab
  const handleSelectGenreFromFeed = (genre: GenreItem | CategoryItem) => {
    genreReturnScrollRef.current = window.scrollY;
    setSelectedGenreView(genre);
    setSelectedCategoryFromGenre(null);
    setSelectedCategoryFilter(null);
    setSelectedSpecialFeed(null);
    setSearchQuery('');
    const slug =
      genre.id ||
      genre.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
    pushRoute(`/genre/${encodeURIComponent(slug)}`);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleCloseGenreView = () => {
    setSelectedGenreView(null);
    const routeMap: Record<string, string> = {
      all: '/',
      series: '/series',
      movies: '/movies',
      categories: '/categories',
      watchlist: '/mylist'
    };
    pushRoute(routeMap[activeFilter] || '/');
    window.setTimeout(() => {
      window.scrollTo({ top: genreReturnScrollRef.current || 0, behavior: 'instant' });
    }, 0);
  };

  const genreViewMatchingShows = useMemo(() => {
    if (!selectedGenreView) return [];
    const genreNameLower = selectedGenreView.name.toLowerCase().trim();
    const genreIdLower = selectedGenreView.id.toLowerCase().trim();
    const rawKeywords =
      'keywords' in selectedGenreView && Array.isArray(selectedGenreView.keywords) && selectedGenreView.keywords.length > 0
        ? selectedGenreView.keywords
        : 'genreKeywords' in selectedGenreView &&
          Array.isArray(selectedGenreView.genreKeywords) &&
          selectedGenreView.genreKeywords.length > 0
        ? selectedGenreView.genreKeywords
        : genreNameLower.split(/[ &,-]+/).filter(Boolean);
    const keywordsLower = Array.from(
      new Set([genreNameLower, genreIdLower, ...rawKeywords.map((k) => k.toLowerCase().trim())])
    ).filter(Boolean);

    return shows.filter((s) => {
      const showGenres = (s.genres || []).map((g) => g.toLowerCase().trim());
      if (
        showGenres.some(
          (g) =>
            g === genreNameLower ||
            g === genreIdLower ||
            keywordsLower.some((kw) => g.includes(kw) || kw.includes(g))
        )
      ) {
        return true;
      }
      const showCats = (s.categories || []).map((c) => c.toLowerCase().trim());
      if (showCats.some((c) => c === genreNameLower || c === genreIdLower)) {
        return true;
      }
      return false;
    });
  }, [shows, selectedGenreView]);

  // Watchlist shows list
  const watchlistShows = shows.filter((s) => watchlist.includes(s.id));

  // "My list" feeds:
  // 1. "Continue Watching": movies/series on which user clicked play or episode play button, most recent first, no duplicates
  const continueWatchingShows = useMemo(() => {
    const sorted = Object.values(watchHistory).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const seen = new Set<string>();
    const list: Show[] = [];
    for (const item of sorted) {
      if (!seen.has(item.showId)) {
        seen.add(item.showId);
        const s = shows.find((show) => show.id === item.showId);
        if (s) list.push(s);
      }
    }
    return list;
  }, [watchHistory, shows]);

  // 2. "Watchlist": movies/series added to list, most recent added to list shown first
  const userWatchlistShows = useMemo(() => {
    const reversed = [...watchlist].reverse();
    const seen = new Set<string>();
    const list: Show[] = [];
    for (const id of reversed) {
      if (!seen.has(id)) {
        seen.add(id);
        const s = shows.find((show) => show.id === id);
        if (s) list.push(s);
      }
    }
    return list;
  }, [watchlist, shows]);

  // 3. "Series & Films You've Liked": most recent liked first
  const likedShows = useMemo(() => {
    const reversed = [...likedShowIds].reverse();
    const seen = new Set<string>();
    const list: Show[] = [];
    for (const id of reversed) {
      if (!seen.has(id)) {
        seen.add(id);
        const s = shows.find((show) => show.id === id);
        if (s) list.push(s);
      }
    }
    return list;
  }, [likedShowIds, shows]);

  // 3. Random mixed list of movies and series that changes on every reload, max 14 titles
  const [randomMixedShows] = useState<Show[]>(() => {
    return [...shows].sort(() => 0.5 - Math.random()).slice(0, 14);
  });

  // PWA Install Engine (No automatic floating popouts; vertical mobile portrait uses slim top-of-navbar strip)
  const pwaInstall = usePWAInstall({
    suppressAutoPopout: true
  });

  const isMobileVerticalAppBannerVisible = Boolean(
    isMobile &&
      !isTablet &&
      !isLandscape &&
      !pwaInstall.isInstalled &&
      !pwaInstall.isVerticalBannerDismissed &&
      !playingMedia &&
      !isAdminPanelOpen &&
      !isLoginPageOpen &&
      !isOverlayLockActive &&
      !isHamburgerDrawerOpen &&
      !selectedShowForDetail &&
      !isMobileSearchOpen &&
      !isMobileProfileOpen &&
      !isAppSettingsModalOpen &&
      !isAccountModalOpen &&
      !isCategoriesDetailOpen &&
      !selectedCategoryFilter &&
      !selectedGenreView &&
      !is404Page &&
      !legalAboutPage &&
      !drawerDedicatedView &&
      !selectedSpecialFeed
  );

  // Global foreground-overlay flag (true whenever PIN lock, post-auth splash, login, admin, full player, alerts, drawers, sheets, or modals sit in front of any page)
  const isForegroundOverlayBlockingPreviews = Boolean(
    isAdminPanelOpen ||
      isLoginPageOpen ||
      isOverlayLockActive ||
      isAlertPosterActive ||
      playingMedia ||
      isMobileProfileOpen ||
      isMobileSearchOpen ||
      isAccountModalOpen ||
      isAppSettingsModalOpen ||
      isRequestContentModalOpen ||
      isDownloadModalOpen ||
      isWatchlistModalOpen ||
      isHamburgerDrawerOpen ||
      isNotificationOpen ||
      actionSheetShow ||
      selectedActorForPool ||
      mobileTop10ShareShow ||
      isMobileSeasonPickerOpen ||
      isMobileProfileEditOpen ||
      isMobileInfoSheetOpen ||
      pwaInstall.isPopoutOpen
  );

  const isTvActive = Boolean(isTvRoute && !isMobile && !isTablet);

  // Global homepage background-preview pause flag (when any overlay, modal, drawer, PIN screen, login page, or non-front view is active)
  const isHomepagePreviewPaused = Boolean(
    isTvActive ||
      isMyTvRoute ||
      isForegroundOverlayBlockingPreviews ||
      is404Page ||
      legalAboutPage ||
      drawerDedicatedView ||
      selectedShowForDetail ||
      sharedTitleShow ||
      isShareOverlayClosing ||
      selectedSpecialFeed ||
      selectedCategoryFilter ||
      selectedGenreView ||
      activeFilter === 'categories' ||
      activeFilter === 'watchlist' ||
      searchQuery.trim().length > 0 ||
      isRecommendationPaused
  );

  useEffect(() => {
    const isAnyCardBackgroundBlocked = Boolean(
      isTvActive ||
        isMyTvRoute ||
        isForegroundOverlayBlockingPreviews ||
        is404Page ||
        legalAboutPage ||
        drawerDedicatedView ||
        selectedShowForDetail ||
        (sharedTitleShow && !isMobile) ||
        isShareOverlayClosing
    );
    setGlobalPreviewBlocked(isAnyCardBackgroundBlocked);
  }, [
    isTvActive,
    isForegroundOverlayBlockingPreviews,
    is404Page,
    legalAboutPage,
    drawerDedicatedView,
    selectedShowForDetail,
    sharedTitleShow,
    isMobile,
    isShareOverlayClosing
  ]);

  // Block desktop browser horizontal back/forward gestures ONLY on feed pages (never in Episode Player or More Info pages)
  const shouldBlockDesktopNavSwipe = Boolean(
    !isMobile &&
      !isTablet &&
      !playingMedia &&
      !selectedShowForDetail &&
      !sharedTitleShow &&
      !isShareOverlayClosing &&
      !legalAboutPage &&
      !drawerDedicatedView &&
      !is404Page &&
      !isAdminPanelOpen &&
      !isLoginPageOpen
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (shouldBlockDesktopNavSwipe) {
      document.documentElement.setAttribute('data-block-desktop-nav-swipe', 'true');
    } else {
      document.documentElement.removeAttribute('data-block-desktop-nav-swipe');
    }
    return () => {
      document.documentElement.removeAttribute('data-block-desktop-nav-swipe');
    };
  }, [shouldBlockDesktopNavSwipe]);

  // Handle Android / PWA Home Screen Icon Shortcuts: /?action=search and /?action=watchlist
  const pwaShortcutHandledRef = useRef<boolean>(false);
  useEffect(() => {
    if (pwaShortcutHandledRef.current || typeof window === 'undefined') return;
    try {
      const params = new URLSearchParams(window.location.search);
      const action = params.get('action');
      if (action === 'search') {
        pwaShortcutHandledRef.current = true;
        if (detectIsMobileDevice()) {
          setIsMobileSearchOpen(true);
        } else {
          setSearchQuery(' ');
          setTimeout(() => setSearchQuery(''), 50);
          const searchInput = document.querySelector<HTMLInputElement>('input[type="search"], input[placeholder*="Search" i]');
          searchInput?.focus();
        }
        window.history.replaceState({}, '', '/search');
      } else if (action === 'watchlist') {
        pwaShortcutHandledRef.current = true;
        if (detectIsMobileDevice()) {
          setIsMobileProfileOpen(true);
        } else {
          setActiveFilter('watchlist');
        }
        window.history.replaceState({}, '', '/mylist');
      }
    } catch {}
  }, []);

  // Dynamic Per-Page PWA Status Bar & <meta name="theme-color"> Controller (Admin Panel configurable)
  const activePwaPageKey: PwaStatusBarPageKey = playingMedia
    ? 'player'
    : selectedShowForDetail || sharedTitleShow
    ? 'detail'
    : isLoginPageOpen
    ? 'login'
    : isMobileSearchOpen || Boolean(searchQuery.trim())
    ? 'search'
    : isMobileProfileOpen || isAccountModalOpen || isOverlayLockActive
    ? 'profile'
    : drawerDedicatedView === 'top_10_movies' ||
      drawerDedicatedView === 'top_10_series' ||
      drawerDedicatedView === 'top_10_trending'
    ? 'top10'
    : activeFilter === 'categories'
    ? 'categories'
    : 'home';

  const activePwaStatusBarMode: PwaStatusBarMode =
    adminSettings.pwaStatusBarConfig?.[activePwaPageKey] ||
    DEFAULT_PWA_STATUS_BAR_CONFIG[activePwaPageKey];

  useEffect(() => {
    if (typeof document === 'undefined') return;
    let themeMeta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;

    // On mobile transparent-blur PWA mode, removing solid theme-color meta allows native black-translucent
    // safe-area rendering so scrolling content blurs directly underneath BOTH the status bar and navbar as one pane.
    if (isMobile && activePwaStatusBarMode === 'transparent') {
      if (themeMeta) {
        themeMeta.remove();
      }
    } else {
      const targetColor = !isMobile ? '#141414' : '#000000';
      if (!themeMeta) {
        themeMeta = document.createElement('meta');
        themeMeta.name = 'theme-color';
        document.head.appendChild(themeMeta);
      }
      themeMeta.content = targetColor;
    }

    let appleStatusMeta = document.querySelector(
      'meta[name="apple-mobile-web-app-status-bar-style"]'
    ) as HTMLMetaElement | null;
    if (!appleStatusMeta) {
      appleStatusMeta = document.createElement('meta');
      appleStatusMeta.name = 'apple-mobile-web-app-status-bar-style';
      document.head.appendChild(appleStatusMeta);
    }
    appleStatusMeta.content = activePwaStatusBarMode === 'black' ? 'black' : 'black-translucent';
    document.documentElement.dataset.pwaStatusBar = activePwaStatusBarMode;
  }, [activePwaStatusBarMode, isMobile]);

  // Standalone Mobile PWA root Back Exit Confirmation guard
  const isStandaloneMobilePwa = Boolean(
    isMobile &&
      !isTablet &&
      typeof window !== 'undefined' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches ||
        window.matchMedia('(display-mode: window-controls-overlay)').matches ||
        Boolean((window.navigator as unknown as { standalone?: boolean }).standalone))
  );
  const isAtPwaRootHomeRef = useRef<boolean>(false);
  const isPwaExitConfirmOpenRef = useRef<boolean>(false);
  const bypassPwaExitRef = useRef<boolean>(false);
  const pwaSentinelUserArmedRef = useRef<boolean>(false);
  const pwaSentinelActiveRef = useRef<boolean>(false);
  const normalizedRootPath =
    typeof window !== 'undefined'
      ? window.location.pathname.replace(/\/index\.html$/i, '').replace(/\/+$/, '') || '/'
      : '/';
  const isCleanRootHomeForPwaExit = Boolean(
    isStandaloneMobilePwa &&
      !playingMedia &&
      !selectedShowForDetail &&
      !sharedTitleShow &&
      !isMobileSearchOpen &&
      !isMobileProfileOpen &&
      !isAccountModalOpen &&
      !isAppSettingsModalOpen &&
      !isHamburgerDrawerOpen &&
      !drawerDedicatedView &&
      !selectedSpecialFeed &&
      !selectedCategoryFilter &&
      !selectedGenreView &&
      !isCategoriesDetailOpen &&
      !legalAboutPage &&
      !isLoginPageOpen &&
      !isAdminPanelOpen &&
      !actionSheetShow &&
      !isOverlayLockActive &&
      activeFilter === 'all' &&
      !searchQuery.trim() &&
      normalizedRootPath === '/'
  );

  const armPwaExitSentinel = useCallback((withUserGesture = false) => {
    if (typeof window === 'undefined') return;
    try {
      const userActivationActive =
        (navigator as unknown as { userActivation?: { isActive?: boolean } }).userActivation?.isActive;
      const hasRealActivation = withUserGesture && userActivationActive !== false;
      const st = window.history.state;

      if (st?.__diziPwaSentinel === true) {
        pwaSentinelActiveRef.current = true;
        if (hasRealActivation && !pwaSentinelUserArmedRef.current) {
          pwaSentinelUserArmedRef.current = true;
          // Re-push sentinel inside real user activation so Chromium never marks it skippable
          window.history.replaceState({ __diziPwaAnchor: true }, '', '/');
          window.history.pushState({ __diziPwaSentinel: true }, '', '/');
        }
        return;
      }

      if (st?.__diziPwaAnchor !== true) {
        window.history.replaceState({ ...(st || {}), __diziPwaAnchor: true }, '', '/');
      }
      window.history.pushState({ __diziPwaSentinel: true }, '', '/');
      pwaSentinelActiveRef.current = true;
      if (hasRealActivation) {
        pwaSentinelUserArmedRef.current = true;
      }
    } catch {}
  }, []);

  useEffect(() => {
    isAtPwaRootHomeRef.current = isCleanRootHomeForPwaExit;
    isPwaExitConfirmOpenRef.current = isPwaExitConfirmOpen;
    if (!isCleanRootHomeForPwaExit) {
      pwaSentinelUserArmedRef.current = false;
      pwaSentinelActiveRef.current = false;
      return;
    }
    if (
      !isPwaExitConfirmOpen &&
      !bypassPwaExitRef.current &&
      typeof window !== 'undefined' &&
      window.history.state?.__diziPwaSentinel !== true &&
      window.history.state?.__diziPwaAnchor !== true
    ) {
      armPwaExitSentinel(false);
    }
  }, [isCleanRootHomeForPwaExit, isPwaExitConfirmOpen, armPwaExitSentinel]);

  useEffect(() => {
    if (!isCleanRootHomeForPwaExit || isPwaExitConfirmOpen || bypassPwaExitRef.current) return;
    const onActivatingGesture = () => {
      if (!isAtPwaRootHomeRef.current || isPwaExitConfirmOpenRef.current) return;
      if (!pwaSentinelUserArmedRef.current || window.history.state?.__diziPwaSentinel !== true) {
        armPwaExitSentinel(true);
      }
    };
    // Chromium User Activation v2 grants activation on touchend / pointerup / click / keydown (NOT touchstart/pointerdown)
    window.addEventListener('click', onActivatingGesture, { passive: true, capture: true });
    window.addEventListener('touchend', onActivatingGesture, { passive: true, capture: true });
    window.addEventListener('pointerup', onActivatingGesture, { passive: true, capture: true });
    window.addEventListener('keydown', onActivatingGesture, { passive: true, capture: true });
    return () => {
      window.removeEventListener('click', onActivatingGesture, { capture: true });
      window.removeEventListener('touchend', onActivatingGesture, { capture: true });
      window.removeEventListener('pointerup', onActivatingGesture, { capture: true });
      window.removeEventListener('keydown', onActivatingGesture, { capture: true });
    };
  }, [isCleanRootHomeForPwaExit, isPwaExitConfirmOpen, armPwaExitSentinel]);

  useEffect(() => {
    if (!isStandaloneMobilePwa) return;
    const triggerExitPrompt = () => {
      pwaSentinelActiveRef.current = false;
      isPwaExitConfirmOpenRef.current = true;
      setIsPwaExitConfirmOpen(true);
    };

    const onPwaRootPop = () => {
      if (bypassPwaExitRef.current) return;
      const curState = window.history.state;
      const cleanPath =
        window.location.pathname.replace(/\/index\.html$/i, '').replace(/\/+$/, '') || '/';
      if (
        isAtPwaRootHomeRef.current &&
        !isPwaExitConfirmOpenRef.current &&
        cleanPath === '/' &&
        (curState?.__diziPwaAnchor === true ||
          (pwaSentinelActiveRef.current && curState?.__diziPwaSentinel !== true))
      ) {
        triggerExitPrompt();
      }
    };

    const navApi = (
      window as unknown as {
        navigation?: {
          currentEntry?: { index?: number };
          addEventListener?: (type: string, cb: (ev: any) => void) => void;
          removeEventListener?: (type: string, cb: (ev: any) => void) => void;
        };
      }
    ).navigation;

    const onNavigationNavigate = (ev: any) => {
      if (bypassPwaExitRef.current) return;
      if (
        ev?.navigationType === 'traverse' &&
        isAtPwaRootHomeRef.current &&
        !isPwaExitConfirmOpenRef.current
      ) {
        const curIdx = navApi?.currentEntry?.index ?? 0;
        const destIdx = typeof ev?.destination?.index === 'number' ? ev.destination.index : -1;
        const destState = ev?.destination?.getState?.();
        if (
          destIdx < curIdx &&
          (destState?.__diziPwaAnchor === true || ev.cancelable)
        ) {
          if (destState?.__diziPwaAnchor !== true && ev.cancelable) {
            try {
              ev.preventDefault();
              triggerExitPrompt();
            } catch {}
          }
        }
      }
    };

    window.addEventListener('popstate', onPwaRootPop);
    navApi?.addEventListener?.('navigate', onNavigationNavigate);
    return () => {
      window.removeEventListener('popstate', onPwaRootPop);
      navApi?.removeEventListener?.('navigate', onNavigationNavigate);
    };
  }, [isStandaloneMobilePwa]);

  // If in Admin Mode, render the standalone full-screen Admin Management GUI
  if (isAdminPanelOpen) {
    return (
      <>
        <GlobalTooltip />
        <AdminDashboardPage
          shows={shows}
          feeds={feeds}
          adminSettings={adminSettings}
          notifications={notifications}
          initialTab={adminEditingFeedId ? 'feeds' : undefined}
          initialEditingFeedId={adminEditingFeedId}
          onUpdateShows={(nextShows) => {
            setShows(nextShows);
            saveAdminCatalogSliceDebounced('shows', nextShows);
          }}
          onUpdateFeeds={(nextFeeds) => {
            setFeeds(nextFeeds);
            saveAdminCatalogSliceDebounced('feeds', nextFeeds);
          }}
          onUpdateSettings={(nextSettings) => {
            setAdminSettings(nextSettings);
            saveAdminCatalogSliceDebounced('settings', nextSettings);
          }}
          onUpdateNotifications={(nextNotifications) => {
            setNotifications(nextNotifications);
            saveAdminCatalogSliceDebounced('notifications', nextNotifications);
          }}
          onExitAdmin={() => {
            setIsAdminPanelOpen(false);
            setAdminEditingFeedId(undefined);
            // Clean URL parameter/hash if present
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              url.searchParams.delete('admin');
              if (url.hash === '#admin') {
                url.hash = '';
              }
              window.history.replaceState({}, '', url.pathname + (url.search ? url.search : '') + url.hash);
            }
          }}
        />
      </>
    );
  }

  // Standalone Login / Create Account Screen: single browser scrollbar, custom background, minimal footer
  if (isLoginPageOpen) {
    return (
      <>
        <GlobalTooltip />
        <LoginPage
          shows={shows}
          platformName={platformName}
          customLogoUrl={adminSettings.customLogoUrl}
          useCustomLogo={adminSettings.useCustomLogo}
          desktopBgMode={adminSettings.loginDesktopBgMode}
          backgroundImageUrl={adminSettings.loginBackgroundImageUrl}
          desktopVideoUrl={adminSettings.loginDesktopVideoUrl}
          desktopVideoPlayMode={adminSettings.loginDesktopVideoPlayMode || 'loop'}
          desktopGlareColor={adminSettings.loginDesktopGlareColor || '#e11d48'}
          mobileBgMode={adminSettings.loginMobileBgMode}
          mobileMediaUrl={adminSettings.loginMobileMediaUrl}
          mobileVideoUrl={adminSettings.loginMobileVideoUrl}
          mobileVideoPlayMode={adminSettings.loginMobileVideoPlayMode || 'loop'}
          mobileGlareColor={adminSettings.loginMobileGlareColor || '#e11d48'}
          initialEmail={userEmail}
          initialAuthMode={loginInitialMode}
          initialPendingGoogleLink={pendingGoogleLinkFromRedirect}
          isGlobalMuted={isGlobalMuted}
          onToggleGlobalMute={(muted) => {
            setIsGlobalMuted(muted);
            try {
              localStorage.setItem('cineflix_global_muted', String(muted));
            } catch {}
          }}
          onAuthSuccess={({ uid, email, name, username, gender, phone, photoURL }) => {
            setPendingGoogleLinkFromRedirect(null);
            const cleanName = (name || '').trim();
            const cleanUsername = (username || '').trim().replace(/^@+/, '');
            const cleanGender = (gender || '').trim();
            const cleanPhone = (phone || '').trim();
            const cleanPhoto = (photoURL || '').trim();

            if (cleanPhoto) {
              setGooglePhotoUrl(cleanPhoto);
            }

            try {
              localStorage.setItem('cineflix_is_logged_in', 'true');
              if (email) localStorage.setItem('cineflix_user_email', email);
              if (cleanName) localStorage.setItem('cineflix_user_name', cleanName);
              if (cleanUsername) localStorage.setItem('cineflix_user_handle', cleanUsername);
              if (cleanGender) localStorage.setItem('cineflix_user_gender', cleanGender);
              if (cleanPhone) localStorage.setItem('cineflix_user_whatsapp', cleanPhone);
              if (cleanPhoto) localStorage.setItem('dizi_google_photo_url', cleanPhoto);
            } catch {}

            if (uid) setFirebaseUid(uid);
            if (cleanName) {
              userNameRef.current = cleanName;
              setUserName(cleanName);
            }
            if (cleanUsername) {
              userHandleRef.current = cleanUsername;
              setUserHandle(cleanUsername);
            }
            if (cleanGender) {
              userGenderRef.current = cleanGender;
              setUserGender(cleanGender);
            }
            if (cleanPhone) {
              userWhatsappRef.current = cleanPhone;
              setUserWhatsapp(cleanPhone);
            }
            if (email) setUserEmail(email);
            setIsLoggedIn(true);
            setIsRecommendationPaused(false);

            // Launch centered avatar loading ring -> PIN rise-up (if PIN active) OR navbar avatar glide (if no PIN)
            startPostAuthAvatarFlow(auth.currentUser, {
              name: cleanName || undefined,
              username: cleanUsername || undefined,
              gender: cleanGender || undefined,
              phone: cleanPhone || undefined,
              photoURL: cleanPhoto || undefined,
            });

            setIsLoginPageOpen(false);
            if (openedLoginFromSiteRef.current) {
              openedLoginFromSiteRef.current = false;
              try {
                window.history.back();
              } catch {
                pushRoute('/', true);
              }
            } else {
              pushRoute('/', true);
            }
          }}
          onBack={() => {
            setPendingGoogleLinkFromRedirect(null);
            setIsRecommendationPaused(false);
            if (openedLoginFromSiteRef.current) {
              openedLoginFromSiteRef.current = false;
              setIsLoginPageOpen(false);
              try {
                window.history.back();
              } catch {
                handleGoHome();
              }
            } else {
              setIsLoginPageOpen(false);
              handleGoHome();
              pushRoute('/', true);
            }
          }}
          onGoHome={() => {
            setPendingGoogleLinkFromRedirect(null);
            openedLoginFromSiteRef.current = false;
            setIsRecommendationPaused(false);
            setIsLoginPageOpen(false);
            handleGoHome();
            pushRoute('/', true);
          }}
        />
      </>
    );
  }

  // Standalone TV Code Pairing Page (/mytv or /tv8)
  if (isMyTvRoute && !isAdminPanelOpen && !playingMedia) {
    return (
      <>
        <GlobalTooltip />
        <MyTvPairPage
          platformName={platformName}
          useCustomLogo={adminSettings.useCustomLogo}
          customLogoUrl={adminSettings.customLogoUrl}
          isLoggedIn={isLoggedIn}
          userName={userName}
          userEmail={userEmail}
          userAvatar={userAvatar}
          initialCode={myTvInitialCode}
          onOpenLogin={() => openLoginPage('login')}
          onOpenSignup={() => openLoginPage('create')}
          onSignOut={handleSignOut}
          onGoHome={() => {
            setIsMyTvRoute(false);
            handleGoHome();
            pushRoute('/');
          }}
        />
        {isOverlayLockActive && (
          <ProfileLockScreen
            userAvatar={userAvatar}
            userName={userName}
            userEmail={userEmail}
            platformName={platformName}
            customLogoUrl={adminSettings.customLogoUrl}
            postAuthMode={postAuthSplash.active ? postAuthSplash.mode : undefined}
            isAvatarReady={postAuthSplash.active ? postAuthSplash.avatarReady : true}
            onUnlockGlideStart={() => setIsUnlockGlidingActive(true)}
            onPostAuthGlideComplete={() => {
              setIsUnlockGlidingActive(false);
              postAuthSplashActiveRef.current = false;
              setPostAuthSplash({ active: false, mode: 'loading', avatarReady: false });
            }}
            onUnlockSuccess={() => {
              setIsUnlockGlidingActive(false);
              setIsProfileLocked(false);
              postAuthSplashActiveRef.current = false;
              setPostAuthSplash({ active: false, mode: 'loading', avatarReady: false });
              markProfilePinUnlockedForUid(firebaseUid || auth.currentUser?.uid || localStorage.getItem(LAST_AUTH_UID_KEY));
            }}
            onResetLock={() => {
              setIsUnlockGlidingActive(false);
              setIsProfileLocked(false);
              postAuthSplashActiveRef.current = false;
              setPostAuthSplash({ active: false, mode: 'loading', avatarReady: false });
            }}
            onSignOut={handleSignOut}
          />
        )}
      </>
    );
  }

  const handleNavigateInternalUrl = (path: string) => {
    const cleanLower = (path.split('?')[0].replace(/\/+$/, '') || '/').toLowerCase();
    if (cleanLower === '/privacy-policy' || cleanLower === '/terms-of-service' || cleanLower === '/about') {
      setIsShareOverlayClosing(false);
      setSharedTitleShow(null);
      setSelectedShowForDetail(null);
      setIsLoginPageOpen(false);
    }
    pushRoute(path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <div
      className={`min-h-screen ${isMobile || shouldBlockDesktopNavSwipe ? 'overscroll-x-none' : ''} text-zinc-100 flex flex-col font-sans selection:bg-red-600 selection:text-white ${
        sharedTitleShow && !isMobile && !isShareOverlayClosing ? 'bg-[#181818]' : isMobile ? 'bg-black' : 'bg-[#141414]'
      }`}
    >
      {/* Solid Black Top Safe-Area Backing Strip when Admin selects "Black" status bar for current page */}
      {isMobile && activePwaStatusBarMode === 'black' && (
        <div
          aria-hidden="true"
          className="fixed top-0 left-0 right-0 z-[255] h-[env(safe-area-inset-top)] bg-black pointer-events-none"
        />
      )}

      {/* Custom-Designed In-App PWA Install Popout (Manual iOS/install guide trigger only in vertical mobile or Settings) */}
      {(!isMobileLandscape && (isMobile || isAppSettingsModalOpen)) && (
        <PWAInstallPopout
          isOpen={pwaInstall.isPopoutOpen}
          isIOS={pwaInstall.isIOS}
          canPromptInstall={pwaInstall.canPromptInstall}
          isInstalling={pwaInstall.isInstalling}
          platformName={platformName}
          onInstall={() => {
            pwaInstall.promptInstall();
          }}
          onClose={() => pwaInstall.closePopout(true)}
        />
      )}

      {/* Live Internet Connection Offline Alert Bar */}
      <OfflineAlertBar isOffline={isOffline} />

      {isTvActive ? (
        <TvExperience
          shows={shows}
          feeds={feeds}
          currentTimeSlot={currentTimeSlot}
          arrangementCycle={arrangementCycle}
          adminSettings={adminSettings}
          watchlist={watchlist}
          likedShowIds={likedShowIds}
          watchHistory={watchHistory}
          pageRecommendations={pageRecommendations}
          heroShow={heroShow}
          isLoggedIn={isLoggedIn}
          userAvatar={userAvatar}
          userName={userName}
          isGlobalMuted={isGlobalMuted}
          isBlockedByForeground={Boolean(
            playingMedia ||
              isAdminPanelOpen ||
              isLoginPageOpen ||
              isOverlayLockActive ||
              isAlertPosterActive
          )}
          onPlayShow={handlePlayShow}
          onPlayTrailer={(s, trailer) => {
            if (trailer.videoSourceType === 'external') return;
            try {
              const prePlayerUrl = `${window.location.pathname}${window.location.search}`;
              const slug = s.slug || s.id || s.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
              const cleanUrl = buildCleanWatchUrl(s, null, { trailerId: trailer.id });
              window.history.pushState(
                { ...(window.history.state || {}), showId: s.id, slug, isFullPlayer: true, prePlayerUrl },
                '',
                cleanUrl
              );
            } catch {}
            const startSec = parseTimeToSeconds(trailer.startTime) || 0;
            setPlayingMedia({
              show: s,
              videoUrl: trailer.videoUrl,
              videoSourceType: trailer.videoSourceType || 'direct',
              title: s.title,
              subtitle: trailer.title,
              episodeSubtitle: trailer.title,
              titleLogoUrl: s.titleLogoUrl,
              previewThumbnailUrl: trailer.thumbnailUrl || s.posterLandscapeUrl || s.backdropUrl,
              startTime: trailer.startTime,
              endTime: trailer.endTime,
              initialCurrentTime: startSec,
              isTrailer: true,
              playerBgImageUrl: trailer.playerBgImageUrl || s.backdropUrl,
              hasNextEpisode: false,
              nextEpisodeInfo: null
            });
          }}
          onToggleWatchlist={handleToggleWatchlist}
          onToggleLike={handleToggleLike}
          onOpenLogin={() => openLoginPage('login')}
          onTvSessionPaired={(cloudState: HydratedCloudState, tvSessionToken: string) => {
            setStoredTvSessionToken(tvSessionToken);
            hydratedVerifiedUidRef.current = cloudState.uid;
            setFirebaseUid(cloudState.uid);
            setIsLoggedIn(true);
            try {
              localStorage.setItem('cineflix_is_logged_in', 'true');
              localStorage.setItem(LAST_AUTH_UID_KEY, cloudState.uid);
            } catch {}
            applyHydratedCloudState(cloudState);
          }}
          onTvEmailAuthSuccess={(fbUser: User, extra?: { name?: string }) => {
            void finalizeVerifiedUserSession(fbUser, extra?.name ? { name: extra.name } : undefined);
          }}
          onSignOut={handleSignOut}
          onExitTvMode={() => {
            setIsTvRoute(false);
            pushRoute('/');
          }}
        />
      ) : (
        <>
      {!isMobile && <DesktopOfflineBanner isOffline={isOffline} />}
      {/* Mobile Vertical (Portrait) Top App Install / Open Banner above Top Navbar */}
      <MobileTopAppBanner
        isVisible={isMobileVerticalAppBannerVisible}
        isInstalledOnDevice={pwaInstall.isInstalledOnDevice}
        isInstalling={pwaInstall.isInstalling}
        platformName={platformName}
        platformIconUrl={adminSettings.platformIconUrl}
        onInstall={() => {
          void pwaInstall.promptInstall();
        }}
        onOpenApp={() => {
          pwaInstall.dismissVerticalBanner(false);
        }}
        onDismiss={() => pwaInstall.dismissVerticalBanner(true)}
      />
      {/* 1. Transparent Navbar (Same like Netflix) - NO admin buttons or links visible to users */}
      <Navbar
        mobileTopBannerOffsetPx={isMobileVerticalAppBannerVisible ? 46 : 0}
        isOffline={isOffline}
        watchlistCount={watchlist.length}
        onOpenWatchlist={() => handleSelectPage('watchlist')}
        onOpenDownloadModal={() => {
          setIsRecommendationPaused(true);
          setIsDownloadModalOpen(true);
        }}
        onOpenAccount={() => {
          if (!isLoggedIn) {
            openLoginPage('login');
            return;
          }
          setIsRecommendationPaused(true);
          setIsAccountModalOpen(true);
          pushRoute('/account');
        }}
        onOpenAppSettings={() => {
          setIsRecommendationPaused(true);
          setIsAppSettingsModalOpen(true);
          pushRoute('/settings');
        }}
        onRequestContent={() => {
          setIsRecommendationPaused(true);
          setIsRequestContentModalOpen(true);
        }}
        onClearWatchlist={handleClearWatchlist}
        onClearWatchHistory={handleClearWatchHistory}
        onProfileMenuAction={() => setIsRecommendationPaused(true)}
        userAvatar={userAvatar}
        userName={userName}
        isLoggedIn={isLoggedIn}
        onToggleAuth={handleSignOut}
        onOpenCreateAccount={() => openLoginPage('create')}
        shows={shows}
        onSelectCategory={handleSelectPage}
        activeFilter={activeFilter}
        searchQuery={searchQuery}
        onSearchChange={handleSearchChange}
        searchSuggestions={searchSuggestions}
        onExactSearchCommit={(committed) => {
          setDesktopSearchTermFilter('');
          setDesktopCommittedExactQuery(committed);
          pushRoute(`/search?q=${encodeURIComponent(committed)}`, true);
        }}
        useCustomLogo={adminSettings.useCustomLogo}
        customLogoUrl={adminSettings.customLogoUrl}
        notifications={notifications}
        onUpdateNotifications={setNotifications}
        onOpenShowById={(showId) => {
          const found = shows.find((s) => s.id === showId);
          if (found) handleOpenDetails(found, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' });
        }}
        isSpecialFeedPage={Boolean(selectedSpecialFeed)}
        onSpecialFeedBack={() => {
          setSelectedSpecialFeed(null);
          pushRoute('/');
          window.scrollTo({ top: 0, behavior: 'instant' });
        }}
        hideMobileLogoBar={
          (isMobile && adminSettings.mobileRecommendationStyle === 'poster_no_preview') ||
          Boolean(isMobile && ((activeFilter === 'categories' && isCategoriesDetailOpen) || selectedCategoryFilter || selectedGenreView))
        }
        isSharePage={Boolean(sharedTitleShow && !isMobile && !isShareOverlayClosing)}
        hideProfileAvatar={isOverlayLockActive}
        onOpenHamburgerDrawer={() => setIsHamburgerDrawerOpen(true)}
        desktopNavbarStyle={adminSettings.desktopNavbarStyle || 'classic'}
        hideNavbarOnFullSizeMoreInfo={Boolean(adminSettings.hideNavbarOnFullSizeMoreInfo)}
        mobileTransparentBlurNavbar={isMobileTransparentBlurOn}
        showMobileNotifications={adminSettings.showMobileNotifications !== false}
        onOpenMobileNotifications={() => setIsNotificationOpen((prev) => !prev)}
        isTop10Page={!isMobile && (drawerDedicatedView === 'top_10_series' || drawerDedicatedView === 'top_10_movies' || drawerDedicatedView === 'top_10_trending')}
        onOpenTop10={(mode = 'series') => {
          setIs404Page(false);
          setSelectedSpecialFeed(null);
          setSelectedCategoryFilter(null);
          setSelectedGenreView(null);
          setSelectedShowForDetail(null);
          setSharedTitleShow(null);
          setSearchQuery('');
          setTop10AccessSource('direct');
          setDrawerDedicatedView(mode === 'movies' ? 'top_10_movies' : 'top_10_series');
          pushRoute(mode === 'movies' ? '/top10/movies' : '/top10/series');
          window.scrollTo({ top: 0, behavior: 'instant' });
        }}
        onShareBack={() => {
          if (shareBackStackRef.current.length > 0) {
            window.history.back();
          } else {
            window.dispatchEvent(new CustomEvent('dizi-share-ui-back'));
          }
        }}
      />

      {/* Full-Size Desktop More Info Page (renders in primary document flow; switches to transparent glarence overlay on slide-down back) */}
      {sharedTitleShow && !isMobile && (() => {
        const activeSharedShow = shows.find((s) => s.id === sharedTitleShow.id) || sharedTitleShow;
        return (
          <div
            className={
              isShareOverlayClosing
                ? 'fixed inset-0 z-[45] overflow-hidden pointer-events-none'
                : 'relative z-[45] w-full min-h-screen bg-[#181818]'
            }
          >
            {isShareOverlayClosing && (
              <div
                className="absolute inset-0 bg-black/35 pointer-events-none transition-opacity duration-[440ms] ease-out"
                style={{ opacity: isShareClosingGlareFading ? 0 : 1 }}
              />
            )}
            <ShareTitleDesktopPage
              show={activeSharedShow}
              allShows={shows}
              adminSettings={adminSettings}
              isInWatchlist={watchlist.includes(activeSharedShow.id)}
              watchlist={watchlist}
              watchProgress={watchHistory[activeSharedShow.id]}
              onToggleWatchlist={handleToggleWatchlist}
              onPlayShow={handlePlayShow}
              onPlayTrailer={(s, trailer) => {
                if (trailer.videoSourceType === 'external') {
                  window.open(trailer.videoUrl, '_blank', 'noopener,noreferrer');
                  return;
                }
                try {
                  const prePlayerUrl = `${window.location.pathname}${window.location.search}`;
                  const slug = s.slug || s.id || s.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
                  const cleanUrl = buildCleanWatchUrl(s, null, { trailerId: trailer.id });
                  window.history.pushState(
                    { ...(window.history.state || {}), showId: s.id, slug, isFullPlayer: true, prePlayerUrl },
                    '',
                    cleanUrl
                  );
                } catch {}
                const startSec = parseTimeToSeconds(trailer.startTime) || 0;
                setPlayingMedia({
                  show: s,
                  videoUrl: trailer.videoUrl,
                  videoSourceType: trailer.videoSourceType || 'direct',
                  title: s.title,
                  subtitle: trailer.title,
                  episodeSubtitle: trailer.title,
                  titleLogoUrl: s.titleLogoUrl,
                  previewThumbnailUrl: trailer.thumbnailUrl || s.posterLandscapeUrl || s.backdropUrl,
                  startTime: trailer.startTime,
                  endTime: trailer.endTime,
                  initialCurrentTime: startSec,
                  isTrailer: true,
                  playerBgImageUrl: trailer.playerBgImageUrl || s.backdropUrl,
                  hasNextEpisode: false,
                  nextEpisodeInfo: null
                });
              }}
              onOpenDetails={(s, origin) => {
                if (sharedTitleShowRef.current && sharedTitleShowRef.current.id !== s.id) {
                  shareBackStackRef.current.push(sharedTitleShowRef.current);
                }
                setDetailOriginMeta(origin || { sourceFeedType: 'other' });
                setIsShareOverlayClosing(false);
                setSharedTitleShow(s);
                window.scrollTo({ top: 0, behavior: 'instant' });
                const nextWatchUrl = buildCleanWatchUrl(s);
                if (`${window.location.pathname}${window.location.search}` !== nextWatchUrl) {
                  window.history.pushState({ showId: s.id, fullSizeMoreInfo: true }, '', nextWatchUrl);
                }
              }}
              onSelectActor={(actor) => handleSelectActorForPool(actor)}
              onBackToBrowse={(skipHistoryPush) => {
                shareBackStackRef.current = [];
                setIsShareOverlayClosing(false);
                setSharedTitleShow(null);
                setDetailOriginMeta(null);
                if (!skipHistoryPush) {
                  window.history.pushState({}, '', '/');
                }
              }}
              platformName={platformName}
              isGlobalMuted={isGlobalMuted}
              onToggleGlobalMute={handleToggleGlobalMute}
              likedShowIds={likedShowIds}
              onToggleLike={handleToggleLike}
              originMeta={detailOriginMeta}
              isFullPlayerOpen={Boolean(playingMedia)}
              isPaused={isForegroundOverlayBlockingPreviews}
              onClosingStateChange={setIsShareOverlayClosing}
              currentAdLayout={currentAdDeviceLayout}
              onNavigateInternal={handleNavigateInternalUrl}
            />
          </div>
        );
      })()}

      {/* Main Content Area: hidden while Full-Size Desktop More Info is active; offset right when mobile landscape left sidebar is active */}
      <main className={`${sharedTitleShow && !isMobile && !isShareOverlayClosing ? 'hidden' : 'flex-1 flex flex-col'} ${isMobileLandscape ? 'pl-14 pb-4' : isMobile ? 'pb-18' : 'pb-0'}`}>
        {is404Page ? (
          <NotFound404Page
            onGoHome={handleGoHome}
            onOpenSearch={() => {
              setIs404Page(false);
              if (isMobile && !isTablet) {
                handleMobileSelectTab('search');
              } else {
                handleGoHome();
                window.setTimeout(() => {
                  const searchBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Search"]');
                  searchBtn?.click();
                }, 40);
              }
            }}
            platformName={platformName}
          />
        ) : legalAboutPage ? (
          <LegalAboutFullPage
            page={legalAboutPage}
            platformName={platformName}
            onNavigate={handleNavigateInternalUrl}
            onGoHome={handleGoHome}
          />
        ) : drawerDedicatedView && !isMobile && (drawerDedicatedView === 'top_10_series' || drawerDedicatedView === 'top_10_movies' || drawerDedicatedView === 'top_10_trending') ? (
          /* Desktop Top 10 & Trending Showcase Page: red-top-right & blue-bottom-left ambient glow, classical rank cards, Series/Movies pill; transparent footer only on direct /top10 slug */
          <DesktopTop10Page
            mode={drawerDedicatedView === 'top_10_movies' ? 'movies' : 'series'}
            onChangeMode={(nextMode) => {
              setDrawerDedicatedView(nextMode === 'movies' ? 'top_10_movies' : 'top_10_series');
              if (top10AccessSource === 'direct') {
                pushRoute(nextMode === 'movies' ? '/top10/movies' : '/top10/series');
              }
            }}
            shows={shows}
            onOpenDetails={(s) =>
              handleOpenDetails(s, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' })
            }
            footerSlot={
              top10AccessSource === 'direct' ? (
                <Footer
                  shows={shows}
                  onOpenAccount={() => {
                    if (!isLoggedIn) {
                      openLoginPage('login');
                      return;
                    }
                    setIsAccountModalOpen(true);
                    pushRoute('/account');
                  }}
                  onOpenSettings={() => {
                    setIsAppSettingsModalOpen(true);
                    pushRoute('/settings');
                  }}
                  onRequestContent={() => setIsRequestContentModalOpen(true)}
                  onOpenCategories={() => handleSelectPage('categories')}
                  onNavigateInternal={handleNavigateInternalUrl}
                  platformName={platformName}
                  transparentBg={true}
                />
              ) : undefined
            }
          />
        ) : drawerDedicatedView ? (
          /* Dedicated Top 10 / Trending (Mobile list design) & Vertical My List View */
          <div className="pt-[calc(64px+env(safe-area-inset-top))] sm:pt-20 pb-24 min-h-screen bg-black text-white animate-in fade-in duration-200">
            {/* Fixed Top Header extending cleanly behind status bar with matching navbar blur/black style */}
            <div
              style={
                isMobile && isMobileTransparentBlurOn
                  ? isMobileScrolled
                    ? {
                        backgroundColor: 'rgba(18, 19, 24, 0.48)',
                        backdropFilter: 'blur(24px) saturate(175%)',
                        WebkitBackdropFilter: 'blur(24px) saturate(175%)',
                        borderBottom: 'none'
                      }
                    : {
                        backgroundColor: 'rgba(18, 19, 24, 0.64)',
                        backdropFilter: 'blur(22px) saturate(165%)',
                        WebkitBackdropFilter: 'blur(22px) saturate(165%)',
                        borderBottom: 'none'
                      }
                  : { backgroundColor: '#000000' }
              }
              className={`fixed top-0 ${isMobileLandscape ? 'left-14 right-0' : 'inset-x-0'} z-50 pt-[env(safe-area-inset-top)] min-h-[calc(56px+env(safe-area-inset-top))] px-4 flex items-center justify-between ${isMobile && isMobileTransparentBlurOn ? 'border-0' : 'border-b border-white/10'} select-none transition-colors duration-200`}
            >
              <div className="flex items-center gap-3">
                <button
                  onClick={() => {
                    const cameFromCategories =
                      top10AccessSource === 'categories' &&
                      (drawerDedicatedView === 'top_10_series' ||
                        drawerDedicatedView === 'top_10_movies' ||
                        drawerDedicatedView === 'top_10_trending');
                    setDrawerDedicatedView(null);
                    if (cameFromCategories) {
                      setActiveFilter('categories');
                      pushRoute('/categories');
                    } else {
                      pushRoute('/');
                    }
                  }}
                  className="p-1 -ml-1 text-white hover:text-white/80 active:scale-90 transition-transform cursor-pointer"
                  aria-label="Back"
                >
                  <ChevronLeft className="w-6 h-6 stroke-[2.5]" />
                </button>
                <h1 className="text-lg sm:text-xl font-black text-white tracking-tight">
                  {drawerDedicatedView === 'top_10_trending'
                    ? 'Trending'
                    : drawerDedicatedView === 'top_10_series'
                    ? 'Top 10 Series'
                    : drawerDedicatedView === 'top_10_movies'
                    ? 'Top 10 Movies'
                    : 'My List'}
                </h1>
              </div>
            </div>

            {drawerDedicatedView === 'vertical_my_list' ? (
              <div className="max-w-xl mx-auto px-4 py-4 space-y-4">
                {userWatchlistShows.length === 0 ? (
                  <div className="py-20 text-center text-zinc-400 text-sm">
                    Your watchlist is empty.
                  </div>
                ) : (
                  userWatchlistShows.map((show) => {
                    const artwork = show.backdropUrl || show.posterLandscapeUrl || show.backdropUrl2;
                    const isInWatchlist = watchlist.includes(show.id);
                    return (
                      <div
                        key={`vertical-my-list-${show.id}`}
                        onClick={() => handleOpenDetails(show, 'trailer')}
                        className="relative w-full aspect-[4/3] rounded-2xl overflow-hidden bg-[#14151b] border border-white/10 shadow-2xl cursor-pointer select-none group"
                      >
                        <MediaImage
                          src={artwork}
                          fallbackTitle={show.title}
                          fallbackClassName="absolute inset-0 w-full h-full bg-[#14151b] flex items-center justify-center p-6 text-center select-none"
                          className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover:scale-102"
                        />
                        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/95 via-black/50 to-transparent pointer-events-none z-10" />
                        <div className="absolute inset-x-4 bottom-12 z-20 flex flex-col items-center justify-end pointer-events-none">
                          {(show.centralLogoUrl || show.titleLogoUrl) ? (
                            <div className="relative w-[62%] aspect-[2.5/1] overflow-hidden shrink-0">
                              <img
                                src={show.centralLogoUrl || show.titleLogoUrl}
                                alt={show.title}
                                referrerPolicy="no-referrer"
                                className="absolute inset-0 block w-full h-full max-w-full max-h-full object-contain object-bottom drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]"
                              />
                            </div>
                          ) : (
                            <span className="text-white font-extrabold text-base sm:text-lg text-center tracking-tight drop-shadow-md">
                              {show.title}
                            </span>
                          )}
                        </div>
                        <div className="absolute inset-x-4 bottom-3 z-30 flex items-center justify-center gap-3 pointer-events-auto">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handlePlayShow(show);
                            }}
                            className="flex items-center gap-1.5 text-white hover:text-white/80 active:scale-95 transition-transform cursor-pointer"
                            aria-label={`Play ${show.title}`}
                          >
                            <div className="w-6 h-6 rounded-full bg-white text-black flex items-center justify-center shadow-md">
                              <svg className="w-3.5 h-3.5 fill-current ml-0.5" viewBox="0 0 24 24">
                                <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
                              </svg>
                            </div>
                            <span className="text-xs sm:text-sm font-bold text-white tracking-wide">Play</span>
                          </button>
                          <span className="text-white/40 text-xs">|</span>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleWatchlist(show.id);
                            }}
                            className="flex items-center gap-1.5 text-white hover:text-white/80 active:scale-95 transition-transform cursor-pointer"
                            aria-label={isInWatchlist ? `Remove ${show.title} from list` : `Add ${show.title} to list`}
                          >
                            <div className="w-6 h-6 rounded-full border border-white/80 text-white flex items-center justify-center">
                              {isInWatchlist ? <Check className="w-3.5 h-3.5 text-white" /> : <Plus className="w-3.5 h-3.5 text-white" />}
                            </div>
                            <span className="text-xs sm:text-sm font-bold text-white tracking-wide">
                              {isInWatchlist ? 'In List' : 'My List'}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              /* Mobile Top 10 & Trending List Page: shows both Movies & Series on Trending, +20% logo taking top & right space */
              <div className="max-w-xl mx-auto px-3 sm:px-4 pt-3 pb-24 space-y-6">
                {drawerDedicatedView === 'top_10_trending' && (
                  <div className="flex items-center gap-2 pb-1">
                    {([
                      { id: 'series', label: 'Series' },
                      { id: 'movie', label: 'Movies' }
                    ] as const).map((tab) => {
                      const active = trendingTypeFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setTrendingTypeFilter(tab.id)}
                          className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                            active
                              ? 'bg-white text-black shadow-sm'
                              : 'bg-white/[0.08] text-zinc-200 hover:bg-white/15'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {(() => {
                  const listShows =
                    drawerDedicatedView === 'top_10_trending'
                      ? shows
                          .filter((s) => s.type === trendingTypeFilter)
                          .sort((a, b) => (b.points || 0) - (a.points || 0))
                          .slice(0, 10)
                      : drawerDedicatedView === 'top_10_series'
                      ? shows.filter((s) => s.type === 'series').sort((a, b) => (b.points || 0) - (a.points || 0)).slice(0, 10)
                      : shows.filter((s) => s.type === 'movie').sort((a, b) => (b.points || 0) - (a.points || 0)).slice(0, 10);

                  if (listShows.length === 0) {
                    return <div className="py-20 text-center text-zinc-400 text-sm">No titles found.</div>;
                  }

                  return listShows.map((show, idx) => {
                    const artwork = show.backdropUrl || show.posterLandscapeUrl || show.backdropUrl2;
                    const isInWatchlist = watchlist.includes(show.id);
                    const releaseYear = show.releaseYear ? show.releaseYear.split('-')[0].trim() : '';
                    const primaryGenre = show.genres?.[0] || '';
                    const durationOrSeasons =
                      show.durationOrSeasons ||
                      (show.type === 'series'
                        ? `${show.seasons?.length || 1} Season${(show.seasons?.length || 1) > 1 ? 's' : ''}`
                        : 'Feature Film');
                    const synopsisText = show.synopsis || show.description || show.shortDescription || '';

                    return (
                      <div
                        key={`top10-${drawerDedicatedView}-${show.id}`}
                        data-show-id={show.id}
                        className="w-full rounded-2xl overflow-hidden bg-black border border-white/[0.14] shadow-2xl select-none"
                      >
                        {/* 16:9 Artwork Poster: NO mute button and NO maturity badge on top; smooth bottom black fade */}
                        <div
                          onClick={() => handleOpenDetails(show, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' })}
                          className="relative w-full aspect-video overflow-hidden bg-black cursor-pointer group"
                        >
                          <MediaImage
                            src={artwork}
                            fallbackTitle={show.title}
                            fallbackClassName="absolute inset-0 w-full h-full bg-[#111] flex items-center justify-center p-6 text-center select-none"
                            className="w-full h-full object-cover"
                          />

                          {/* Bottom Black Fade Glare Merging Smoothly into Pure Black Card Body */}
                          <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black via-black/75 to-transparent pointer-events-none z-10" />

                          {/* Top-Left Rank Number in inside_card gradient style */}
                          <div className="absolute top-2.5 left-3.5 z-20 pointer-events-none select-none">
                            <span
                              className="text-4xl sm:text-5xl font-black font-display tracking-tight bg-gradient-to-b from-white via-zinc-200 to-zinc-500 bg-clip-text text-transparent leading-none"
                              style={{
                                WebkitTextFillColor: 'transparent',
                                filter: 'drop-shadow(0 3px 8px rgba(0,0,0,0.92))'
                              }}
                            >
                              {idx + 1}
                            </span>
                          </div>
                        </div>

                        {/* Raised Logo (+20% expanding into top & right space) & Action Row + Metadata & 2-Line Synopsis underneath */}
                        <div className="-mt-6 relative z-20 px-3.5 pb-3.5 bg-transparent">
                          <div className="flex items-end justify-between gap-2">
                            <div
                              onClick={() => handleOpenDetails(show, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' })}
                              className="min-w-0 flex-1 cursor-pointer"
                            >
                              {show.titleLogoUrl ? (
                                <div className="relative -mt-5 w-[92%] max-w-[240px] sm:max-w-[260px] aspect-[2.5/1] overflow-hidden shrink-0">
                                  <img
                                    src={show.titleLogoUrl}
                                    alt={show.title}
                                    referrerPolicy="no-referrer"
                                    className="absolute inset-0 block w-full h-full max-w-full max-h-full object-contain object-bottom-left drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)]"
                                  />
                                </div>
                              ) : (
                                <h3 className="text-xl sm:text-2xl font-black text-white tracking-tight truncate drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
                                  {show.title}
                                </h3>
                              )}
                            </div>

                            <div className="flex items-center gap-5 shrink-0 pb-0.5">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setMobileTop10ShareShow(show);
                                }}
                                className="flex flex-col items-center justify-center gap-1 text-white hover:text-white/80 active:scale-90 cursor-pointer transition-transform"
                                aria-label={`Share ${show.title}`}
                              >
                                <ShareArrowIcon className="w-5 h-5 text-white" />
                                <span className="text-[10px] font-medium text-zinc-300 leading-none">Share</span>
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleWatchlist(show.id);
                                }}
                                className="flex flex-col items-center justify-center gap-1 text-white hover:text-white/80 active:scale-90 cursor-pointer transition-transform"
                                aria-label={isInWatchlist ? `Remove ${show.title} from list` : `Add ${show.title} to list`}
                              >
                                {isInWatchlist ? (
                                  <Check className="w-5 h-5 text-emerald-400 stroke-[2.5]" />
                                ) : (
                                  <Plus className="w-5 h-5 text-white stroke-[2]" />
                                )}
                                <span className="text-[10px] font-medium text-zinc-300 leading-none">
                                  {isInWatchlist ? 'In List' : 'My List'}
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handlePlayShow(show);
                                }}
                                className="flex flex-col items-center justify-center gap-1 text-white hover:text-white/80 active:scale-90 cursor-pointer transition-transform"
                                aria-label={`Play ${show.title}`}
                              >
                                <svg className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <polygon points="6 4 20 12 6 20 6 4" />
                                </svg>
                                <span className="text-[10px] font-medium text-zinc-300 leading-none">Play</span>
                              </button>
                            </div>
                          </div>

                          {/* Metadata Line: Year • Maturity Pill • Genre • Duration/Seasons */}
                          <div
                            onClick={() => handleOpenDetails(show, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' })}
                            className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-zinc-300 cursor-pointer"
                          >
                            {releaseYear && <span>{releaseYear}</span>}
                            {show.maturityRating && (
                              <>
                                {releaseYear && <span className="text-zinc-500">•</span>}
                                <span className="px-1.5 py-0.5 rounded border border-white/30 bg-white/[0.06] text-white text-[10px] font-bold leading-none">
                                  {show.maturityRating}
                                </span>
                              </>
                            )}
                            {primaryGenre && (
                              <>
                                <span className="text-zinc-500">•</span>
                                <span>{primaryGenre}</span>
                              </>
                            )}
                            {durationOrSeasons && (
                              <>
                                <span className="text-zinc-500">•</span>
                                <span>{durationOrSeasons}</span>
                              </>
                            )}
                          </div>

                          {/* 2-Line Synopsis */}
                          {synopsisText && (
                            <p
                              onClick={() => handleOpenDetails(show, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' })}
                              className="mt-1.5 text-xs text-zinc-400 leading-relaxed line-clamp-2 cursor-pointer"
                            >
                              {synopsisText}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            )}
          </div>
        ) : searchQuery.trim() ? (
          /* Desktop Search Redesign: "More to explore" terms/genres strip + 4-column grid with randomized Recommended-For-You style Search Ad card */
          <div className="relative z-20 pt-20 md:pt-24 pb-16 space-y-6 animate-in fade-in duration-200">
            {/* "More to explore:" related terms & genres bar */}
            {desktopExploreTerms.length > 0 && (
              <div className="w-full px-4 md:px-8 xl:px-12 relative">
                <p className="text-[13px] sm:text-sm text-zinc-400 font-medium mb-3 select-none">
                  More to explore:
                </p>
                <div className="relative flex items-center">
                  <div
                    ref={searchExploreStripRef}
                    className="flex items-center gap-3 overflow-x-auto no-scrollbar pr-14 py-0.5 scroll-smooth"
                  >
                    {desktopExploreTerms.map((term) => {
                      const isActivePill = desktopSearchTermFilter.toLowerCase() === term.label.toLowerCase();
                      return (
                        <button
                          key={term.label}
                          onClick={() => {
                            if (isActivePill) {
                              setDesktopSearchTermFilter('');
                            } else {
                              setDesktopSearchTermFilter(term.label);
                            }
                          }}
                          className={`inline-flex items-center gap-2.5 min-h-[44px] sm:min-h-[46px] px-5 py-2.5 rounded-[6px] text-sm sm:text-[15px] tracking-[-0.01em] shrink-0 transition-colors cursor-pointer whitespace-nowrap ${
                            isActivePill
                              ? 'bg-white text-black font-semibold shadow-md'
                              : 'bg-[#26262a] hover:bg-[#34343a] text-white font-semibold'
                          }`}
                        >
                          {term.kind === 'genre' && (
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.9"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                              className="w-[18px] h-[18px] shrink-0 opacity-90"
                            >
                              <rect x="3" y="4.5" width="4" height="15" rx="0.8" />
                              <rect x="9" y="4.5" width="4" height="15" rx="0.8" />
                              <path d="M15.2 5.2l3.8-.9 3 14.7-3.8.9z" />
                            </svg>
                          )}
                          <span>{term.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Right chevron scroll button */}
                  <button
                    type="button"
                    onClick={() => {
                      searchExploreStripRef.current?.scrollBy({ left: 280, behavior: 'smooth' });
                    }}
                    className="absolute right-0 w-9 h-9 rounded-full bg-[#1a1a1d]/95 hover:bg-zinc-700 border border-white/15 text-white flex items-center justify-center shadow-xl cursor-pointer transition-colors"
                    aria-label="Scroll related terms right"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Exact Title Spotlight Mode (ONLY when exact title matches) */}
            {exactDesktopSpotlightShow && !desktopSearchTermFilter && (
              <SpecialSingleFeed
                shows={[exactDesktopSpotlightShow]}
                onPlay={handlePlayShow}
                onOpenDetails={(s, origin) => handleOpenDetails(s, 'trailer', 'main', undefined, undefined, origin || { sourceFeedType: 'other' })}
                watchlist={watchlist}
                onToggleWatchlist={handleToggleWatchlist}
                isGlobalMuted={isGlobalMuted}
                onToggleGlobalMute={handleToggleGlobalMute}
                isMobile={isMobile && !isTablet}
                isPaused={isHomepagePreviewPaused}
                isAnyOtherCardHovered={isFeedCardHovered}
                isSearchSpotlight={true}
              />
            )}

            {/* 4-Column Results Grid: injects Search Page Ad card at a random non-fixed position matching Recommended For You card UI */}
            <div className="w-full px-4 md:px-8 xl:px-12">
              <h2 className="text-[15px] sm:text-base md:text-[17px] font-semibold text-white/95 tracking-tight mb-4">
                {desktopGridHeading}
              </h2>
              {desktopGridShows.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
                  {(() => {
                    const canShowDesktopSearchAd = Boolean(
                      adminSettings.searchAdEnabled &&
                        matchesAdLayout(adminSettings.searchAdLayouts) &&
                        (adminSettings.searchAdTitle?.trim() ||
                          adminSettings.searchAdImageUrl?.trim() ||
                          adminSettings.searchAdSubtitle?.trim())
                    );
                    const queryHash = (searchQuery.trim() + '|' + sessionRowSeed)
                      .split('')
                      .reduce((acc, ch) => ((acc * 31 + ch.charCodeAt(0)) >>> 0), 7);
                    const adSlotIndex = canShowDesktopSearchAd
                      ? queryHash % Math.max(1, Math.min(8, desktopGridShows.length + 1))
                      : -1;
                    const gridItems: React.ReactNode[] = [];
                    desktopGridShows.forEach((s, idx) => {
                      if (idx === adSlotIndex) {
                        gridItems.push(
                          <SearchAdCard
                            key="desktop-search-grid-ad"
                            variant="desktop_card"
                            imageUrl={adminSettings.searchAdImageUrl}
                            badgeText={adminSettings.searchAdBadgeText || 'Ad'}
                            title={adminSettings.searchAdTitle}
                            subtitle={adminSettings.searchAdSubtitle}
                            buttonUrl={adminSettings.searchAdButtonUrl}
                            onNavigateInternal={handleNavigateInternalUrl}
                          />
                        );
                      }
                      gridItems.push(
                        <ShowCard
                          key={`search-grid-${s.id}`}
                          show={s}
                          cardSize="full"
                          isInWatchlist={watchlist.includes(s.id)}
                          onToggleWatchlist={handleToggleWatchlist}
                          onOpenDetails={(show, origin) => handleOpenDetails(show, 'trailer', 'main', undefined, undefined, origin)}
                          onPlay={handlePlayShow}
                          onIncrementPoints={handleIncrementPoints}
                          isGlobalMuted={isGlobalMuted}
                          onToggleGlobalMute={handleToggleGlobalMute}
                          onHoverPreviewStart={() => setIsFeedCardHovered(true)}
                          onHoverPreviewEnd={() => setIsFeedCardHovered(false)}
                          onLongPress={(show) => setActionSheetShow(show)}
                          showTop10Badge={adminSettings.showTop10Badges !== false}
                          isLiked={likedShowIds.includes(s.id)}
                          onToggleLike={handleToggleLike}
                          popoutStyle={adminSettings.desktopPopoutStyle || 'classic'}
                        />
                      );
                    });
                    if (canShowDesktopSearchAd && adSlotIndex >= desktopGridShows.length) {
                      gridItems.push(
                        <SearchAdCard
                          key="desktop-search-grid-ad"
                          variant="desktop_card"
                          imageUrl={adminSettings.searchAdImageUrl}
                          badgeText={adminSettings.searchAdBadgeText || 'Ad'}
                          title={adminSettings.searchAdTitle}
                          subtitle={adminSettings.searchAdSubtitle}
                          buttonUrl={adminSettings.searchAdButtonUrl}
                          onNavigateInternal={handleNavigateInternalUrl}
                        />
                      );
                    }
                    return gridItems;
                  })()}
                </div>
              ) : (
                <div className="py-16 text-center text-zinc-400">
                  <p className="text-base font-medium text-white">No titles found for &quot;{desktopSearchTermFilter || searchQuery}&quot;</p>
                </div>
              )}
            </div>
          </div>
        ) : activeFilter === 'watchlist' ? (
          /* Dedicated "My list" Page: Shows Keep Watching, My List, and Series & Films You've Liked with EmptyListCard art when empty */
          <div className="pt-20 sm:pt-24 pb-16 min-h-[60vh] animate-in fade-in duration-200">
            <div className="relative z-20 space-y-5 md:space-y-6 mt-2 md:mt-3">
              {/* 1st Section: "Keep Watching" */}
              {continueWatchingShows.length > 0 ? (
                <FeedStrip
                  feed={{
                    id: 'my-list-continue-watching',
                    title: 'Keep Watching',
                    categoryKey: 'custom',
                    enabled: true
                  }}
                  shows={shows}
                  customShows={continueWatchingShows}
                  watchlist={watchlist}
                  watchHistory={watchHistory}
                  onToggleWatchlist={handleToggleWatchlist}
                  onOpenDetails={(s, origin) => handleOpenDetails(s, 'trailer', 'main', undefined, undefined, origin)}
                  onPlayShow={handlePlayShow}
                  onIncrementPoints={handleIncrementPoints}
                  isGlobalMuted={isGlobalMuted}
                  onToggleGlobalMute={handleToggleGlobalMute}
                  onHoverCardStart={() => setIsFeedCardHovered(true)}
                  onHoverCardEnd={() => setIsFeedCardHovered(false)}
                  isMobile={isMobile}
                  isTablet={isTablet}
                  onLongPressShow={(s) => setActionSheetShow(s)}
                  enableStretchableCards={false}
                  showTop10Badges={adminSettings.showTop10Badges !== false}
                  modernTop10RankList={adminSettings.modernTop10RankList}
                  top10RankStyle={adminSettings.top10RankStyle}
                  likedShowIds={likedShowIds}
                  onToggleLike={handleToggleLike}
                  feedIndex={0}
                  isPaused={isHomepagePreviewPaused}
                  desktopPopoutStyle={adminSettings.desktopPopoutStyle || 'classic'}
                  desktopFeedScrollMode={adminSettings.desktopFeedScrollMode || 'free'}
                />
              ) : (
                <div className="px-2.5 sm:px-4 md:px-8 xl:px-12">
                  <EmptyListCard variant="continue_watching" />
                </div>
              )}

              {/* 2nd Section: "My List" */}
              {userWatchlistShows.length > 0 ? (
                <FeedStrip
                  feed={{
                    id: 'my-list-watchlist',
                    title: 'My List',
                    categoryKey: 'watchlist',
                    enabled: true
                  }}
                  shows={shows}
                  customShows={userWatchlistShows}
                  watchlist={watchlist}
                  watchHistory={watchHistory}
                  onToggleWatchlist={handleToggleWatchlist}
                  onOpenDetails={(s, origin) => handleOpenDetails(s, 'trailer', 'main', undefined, undefined, origin)}
                  onPlayShow={handlePlayShow}
                  onIncrementPoints={handleIncrementPoints}
                  isGlobalMuted={isGlobalMuted}
                  onToggleGlobalMute={handleToggleGlobalMute}
                  onHoverCardStart={() => setIsFeedCardHovered(true)}
                  onHoverCardEnd={() => setIsFeedCardHovered(false)}
                  isMobile={isMobile}
                  isTablet={isTablet}
                  onLongPressShow={(s) => setActionSheetShow(s)}
                  enableStretchableCards={false}
                  showTop10Badges={adminSettings.showTop10Badges !== false}
                  modernTop10RankList={adminSettings.modernTop10RankList}
                  top10RankStyle={adminSettings.top10RankStyle}
                  likedShowIds={likedShowIds}
                  onToggleLike={handleToggleLike}
                  feedIndex={0}
                  isPaused={isHomepagePreviewPaused}
                  desktopPopoutStyle={adminSettings.desktopPopoutStyle || 'classic'}
                  desktopFeedScrollMode={adminSettings.desktopFeedScrollMode || 'free'}
                />
              ) : (
                <div className="px-2.5 sm:px-4 md:px-8 xl:px-12">
                  <EmptyListCard variant="my_list" />
                </div>
              )}

              {/* 3rd Section: "Series & Films You've Liked" */}
              {likedShows.length > 0 ? (
                <FeedStrip
                  feed={{
                    id: 'my-list-liked',
                    title: "Series & Films You've Liked",
                    categoryKey: 'custom',
                    enabled: true
                  }}
                  shows={shows}
                  customShows={likedShows}
                  watchlist={watchlist}
                  watchHistory={watchHistory}
                  onToggleWatchlist={handleToggleWatchlist}
                  onOpenDetails={(s, origin) => handleOpenDetails(s, 'trailer', 'main', undefined, undefined, origin)}
                  onPlayShow={handlePlayShow}
                  onIncrementPoints={handleIncrementPoints}
                  isGlobalMuted={isGlobalMuted}
                  onToggleGlobalMute={handleToggleGlobalMute}
                  onHoverCardStart={() => setIsFeedCardHovered(true)}
                  onHoverCardEnd={() => setIsFeedCardHovered(false)}
                  isMobile={isMobile}
                  isTablet={isTablet}
                  onLongPressShow={(s) => setActionSheetShow(s)}
                  enableStretchableCards={false}
                  showTop10Badges={adminSettings.showTop10Badges !== false}
                  modernTop10RankList={adminSettings.modernTop10RankList}
                  top10RankStyle={adminSettings.top10RankStyle}
                  likedShowIds={likedShowIds}
                  onToggleLike={handleToggleLike}
                  feedIndex={0}
                  isPaused={isHomepagePreviewPaused}
                  desktopPopoutStyle={adminSettings.desktopPopoutStyle || 'classic'}
                  desktopFeedScrollMode={adminSettings.desktopFeedScrollMode || 'free'}
                />
              ) : (
                <div className="px-2.5 sm:px-4 md:px-8 xl:px-12">
                  <EmptyListCard variant="liked" />
                </div>
              )}
            </div>
          </div>
        ) : selectedSpecialFeed ? (
          /* Redesigned Special Feed Page matching Image 1 & Image 2:
             - Hero backdrop covers top screen and goes under transparent navbar
             - Image scrolls naturally with page (not fixed, not applied as CSS background)
             - Only logo in bottom-left of hero backdrop
             - No topbar, no back button, no subtitle, no title quantity
             - 4-column card feed without rows matching categories page style */
          <SpecialFeedPage
            feed={selectedSpecialFeed.feed}
            shows={selectedSpecialFeed.shows}
            watchlist={watchlist}
            onToggleWatchlist={handleToggleWatchlist}
            onOpenDetails={(s, origin) => handleOpenDetails(s, 'trailer', 'main', undefined, undefined, origin)}
            onPlayShow={handlePlayShow}
            onIncrementPoints={handleIncrementPoints}
            isGlobalMuted={isGlobalMuted}
            onToggleGlobalMute={handleToggleGlobalMute}
            onHoverCardStart={() => setIsFeedCardHovered(true)}
            onHoverCardEnd={() => setIsFeedCardHovered(false)}
            isFeedCardHovered={isFeedCardHovered}
            desktopPopoutStyle={adminSettings.desktopPopoutStyle || 'classic'}
          />
        ) : selectedGenreView ? (() => {
          const filteredGenreShows = genreViewMatchingShows.filter((s) =>
            genreDetailTypeFilter === 'all' ? true : s.type === genreDetailTypeFilter
          );
          const genreCardStyle = adminSettings.categoryGenreDetailCardStyle || 'vertical_hover';
          return (
          /* Dedicated Genre Titles Page: clean title only + All / Movies / Series filter pills + admin card layout choice */
          <div
            className={`pb-16 w-full animate-in fade-in duration-300 ${
              isMobile ? 'pt-14 px-2.5 sm:px-4' : 'pt-24 lg:pt-28 px-8 xl:px-12'
            }`}
          >
            <div className="pt-2">
              {isMobile && (
                <div
                  style={
                    isMobileTransparentBlurOn
                      ? {
                          backgroundColor: isMobileScrolled ? 'rgba(18, 19, 24, 0.48)' : 'rgba(18, 19, 24, 0.64)',
                          backdropFilter: 'blur(24px) saturate(175%)',
                          WebkitBackdropFilter: 'blur(24px) saturate(175%)',
                          borderBottom: 'none'
                        }
                      : { backgroundColor: '#000000' }
                  }
                  className={`fixed top-0 ${isMobileLandscape ? 'left-14 right-0' : 'inset-x-0'} z-50 pt-[env(safe-area-inset-top)] min-h-[calc(56px+env(safe-area-inset-top))] px-4 flex items-center justify-between ${isMobileTransparentBlurOn ? 'border-0' : 'border-b border-white/10'} select-none transition-colors duration-200`}
                >
                  <button
                    onClick={handleCloseGenreView}
                    className="p-1 -ml-1.5 text-white hover:text-white/80 active:scale-90 transition-transform cursor-pointer shrink-0"
                    aria-label="Back"
                  >
                    <ChevronLeft className="w-7 h-7 stroke-[2.2]" />
                  </button>
                </div>
              )}

              {/* Genre Title ONLY + All / Movies / Series Filter Bar */}
              <div className="mb-6 select-none">
                <h1 className={`${isMobile ? 'text-2xl mt-2 mb-3.5' : 'text-2xl lg:text-3xl mb-4'} font-black text-white tracking-tight truncate`}>
                  {selectedGenreView.name}
                </h1>
                <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'movie', label: 'Movies' },
                      { id: 'series', label: 'Series' }
                    ] as const
                  ).map((pill) => {
                    const isActive = genreDetailTypeFilter === pill.id;
                    return (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setGenreDetailTypeFilter(pill.id)}
                        className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-white text-black shadow-sm'
                            : 'text-zinc-200 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        {pill.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {filteredGenreShows.length > 0 ? (
                genreCardStyle === 'landscape_popout' ? (
                  isMobile ? (
                    <div className="grid grid-cols-2 gap-2.5">
                      {filteredGenreShows.map((showItem) => (
                        <div
                          key={showItem.id}
                          data-show-id={showItem.id}
                          onClick={() => handleOpenDetails(showItem, 'trailer')}
                          className="aspect-video rounded-md overflow-hidden bg-[#12131a] border-0 shadow cursor-pointer active:scale-95 transition-transform"
                        >
                          <MediaImage
                            src={showItem.posterLandscapeUrl || showItem.backdropUrl || showItem.posterVerticalUrl}
                            fallbackSrcs={[showItem.backdropUrl, showItem.backdropUrl2, showItem.posterVerticalUrl, showItem.posterUrl]}
                            fallbackTitle={showItem.title}
                            fallbackClassName="w-full h-full bg-[#12131a] flex items-center justify-center p-2.5 text-center select-none"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5 md:gap-6">
                      {filteredGenreShows.map((showItem) => (
                        <ShowCard
                          key={showItem.id}
                          show={showItem}
                          cardSize="full"
                          aspectRatio="16:9"
                          isInWatchlist={watchlist.includes(showItem.id)}
                          onToggleWatchlist={handleToggleWatchlist}
                          onOpenDetails={(s, origin) => handleOpenDetails(s, 'trailer', 'main', undefined, undefined, origin)}
                          onPlay={handlePlayShow}
                          onIncrementPoints={handleIncrementPoints}
                          isGlobalMuted={isGlobalMuted}
                          onToggleGlobalMute={handleToggleGlobalMute}
                          onHoverPreviewStart={() => setIsFeedCardHovered(true)}
                          onHoverPreviewEnd={() => setIsFeedCardHovered(false)}
                          onLongPress={(s) => setActionSheetShow(s)}
                          showTop10Badge={adminSettings.showTop10Badges !== false}
                          popoutStyle={adminSettings.desktopPopoutStyle || 'classic'}
                          isLiked={likedShowIds.includes(showItem.id)}
                          onToggleLike={handleToggleLike}
                          watchProgress={watchHistory[showItem.id]}
                        />
                      ))}
                    </div>
                  )
                ) : (
                  <div
                    className={`grid ${
                      isMobile
                        ? 'grid-cols-3 gap-2 sm:gap-2.5'
                        : 'grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4 lg:gap-5'
                    }`}
                  >
                    {filteredGenreShows.map((showItem) => (
                      <div
                        key={showItem.id}
                        data-show-id={showItem.id}
                        onClick={() => handleOpenDetails(showItem, 'trailer')}
                        className={`aspect-[2/3] ${
                          isMobile
                            ? 'rounded-md bg-[#111] active:scale-95 transition-transform'
                            : 'rounded-[10px] bg-[#12131a] shadow-[0_14px_34px_rgba(0,0,0,0.75)] transition-transform duration-300 ease-out hover:scale-[1.05]'
                        } overflow-hidden border-0 cursor-pointer`}
                      >
                        <MediaImage
                          src={showItem.posterVerticalUrl || showItem.posterUrl || showItem.posterLandscapeUrl}
                          fallbackSrcs={[showItem.posterUrl, showItem.posterLandscapeUrl, showItem.backdropUrl]}
                          fallbackTitle={showItem.title}
                          fallbackClassName={`w-full h-full ${isMobile ? 'bg-[#111]' : 'bg-[#12131a]'} flex items-center justify-center p-2.5 text-center select-none`}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ))}
                  </div>
                )
              ) : (
                <div className="py-16 text-center text-zinc-400 text-sm">
                  No titles found in {selectedGenreView.name}.
                </div>
              )}
            </div>
          </div>
          );
        })() : activeFilter === 'categories' && !selectedCategoryFilter ? (
          /* Dedicated Categories View with top mobile filter strip (hidden when a mobile category detail grid is open) */
          <div className={`w-full ${adminSettings.mobileRecommendationStyle === 'poster_no_preview' && !isCategoriesDetailOpen ? (isMobileVerticalAppBannerVisible ? 'pt-[calc(102px+env(safe-area-inset-top))]' : 'pt-14') : ''}`}>
            {!isCategoriesDetailOpen && isMobile && (
              adminSettings.mobileRecommendationStyle === 'poster_no_preview' ? (
                <div
                  data-mobile-top-navbar="true"
                  style={{
                    top: isMobileVerticalAppBannerVisible ? 'calc(46px + env(safe-area-inset-top))' : '0px',
                    ...(isMobileTransparentBlurOn
                      ? mobileHeaderOpacity > 0.05
                        ? {
                            backgroundColor: 'rgba(18, 19, 24, 0.48)',
                            backdropFilter: 'blur(24px) saturate(175%)',
                            WebkitBackdropFilter: 'blur(24px) saturate(175%)',
                            borderBottom: 'none'
                          }
                        : {
                            backgroundColor: 'transparent',
                            backdropFilter: 'none',
                            WebkitBackdropFilter: 'none',
                            borderBottom: 'none'
                          }
                      : {
                          backgroundColor:
                            mobileHeaderOpacity > 0.05
                              ? `rgba(18, 19, 24, ${Math.min(0.76, mobileHeaderOpacity * 0.7)})`
                              : 'transparent',
                          backdropFilter: mobileHeaderOpacity > 0.05 ? 'blur(20px) saturate(160%)' : 'none',
                          WebkitBackdropFilter: mobileHeaderOpacity > 0.05 ? 'blur(20px) saturate(160%)' : 'none',
                          borderBottom: 'none'
                        }),
                    transform:
                      isMobileLandscape && mobileLandscapeTopBarHidden
                        ? 'translate3d(0, -100%, 0)'
                        : undefined
                  }}
                  className={`fixed ${isMobileLandscape ? 'left-14 right-0' : 'inset-x-0'} z-50 px-4 ${
                    isMobileVerticalAppBannerVisible
                      ? 'pt-0 min-h-[56px]'
                      : 'pt-[env(safe-area-inset-top)] min-h-[calc(56px+env(safe-area-inset-top))]'
                  } flex items-center justify-between select-none transition-[top,background-color,transform] duration-300 ease-out border-0 ${
                    mobileHeaderOpacity > 0.05 && !isMobileTransparentBlurOn ? 'shadow-md' : 'shadow-none'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setIsHamburgerDrawerOpen(true)}
                      className="p-1 -ml-1 text-white hover:text-white/80 active:scale-90 transition-transform cursor-pointer"
                      aria-label="Open navigation menu"
                    >
                      <Menu className="w-6 h-6 text-white" />
                    </button>

                    <div
                      onClick={handleGoHome}
                      className="flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
                    >
                      {adminSettings.platformIconUrl ? (
                        <img
                          src={adminSettings.platformIconUrl}
                          alt={adminSettings.platformName || 'Platform'}
                          className="h-6.5 w-auto object-contain"
                        />
                      ) : adminSettings.customLogoUrl ? (
                        <img
                          src={adminSettings.customLogoUrl}
                          alt={adminSettings.platformName || 'Platform'}
                          className="h-6.5 w-auto object-contain"
                        />
                      ) : (
                        <span className="text-white font-black text-lg tracking-wider font-sans">
                          {platformName || 'Dizi Urdu'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {!isMobileLandscape && adminSettings.showMobileNotifications !== false && (
                      <button
                        onClick={() => setIsNotificationOpen((prev) => !prev)}
                        className="relative p-1 text-white hover:text-white/80 active:scale-90 transition-transform cursor-pointer"
                        aria-label="Notifications"
                      >
                        <Bell className="w-5.5 h-5.5 text-white" />
                        {hasUnseenNotifications(notifications) && (
                          <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-red-600" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className={`relative z-30 w-full px-4 ${isMobileLandscape ? 'pt-[52px] pb-3.5' : isMobileVerticalAppBannerVisible ? 'pt-[calc(100px+env(safe-area-inset-top))] pb-[18px]' : 'pt-[calc(54px+env(safe-area-inset-top))] pb-[18px]'} flex items-center gap-2 overflow-x-auto no-scrollbar select-none transition-[padding-top] duration-300 ease-out`}>
                  {[
                    { id: 'all' as const, label: 'All' },
                    { id: 'series' as const, label: 'Series' },
                    { id: 'movies' as const, label: 'Movies' },
                    { id: 'categories' as const, label: 'Categories' }
                  ].map((tab) => {
                    const isActive = activeFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => {
                          setSelectedCategoryFilter(null);
                          handleSelectPage(tab.id);
                        }}
                        className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer shrink-0 ${
                          isActive
                            ? 'bg-white text-black shadow-sm'
                            : 'bg-white/[0.08] hover:bg-white/15 text-white backdrop-blur-none border-0'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              )
            )}
            <CategoriesView
              shows={shows}
              categories={categoriesList}
              watchlist={watchlist}
              onToggleWatchlist={handleToggleWatchlist}
              onOpenDetails={(s) => handleOpenDetails(s, 'trailer')}
              onPlayShow={handlePlayShow}
              onIncrementPoints={handleIncrementPoints}
              onCloseCategories={() => handleSelectPage('all')}
              onCategorySelectionChange={(cat) => {
                setIsCategoriesDetailOpen(Boolean(cat));
                if (activeFilter === 'categories' && !selectedCategoryFilter) {
                  if (cat) {
                    const slug = cat.id || cat.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
                    pushRoute(`/categories/${encodeURIComponent(slug)}`);
                  } else {
                    pushRoute('/categories');
                  }
                }
              }}
              resetKey={categoriesResetKey}
              initialCategory={selectedCategoryFromGenre}
              mobileCategoriesStyle={adminSettings.mobileCategoriesStyle || 'grid'}
              isMobileTransparentBlur={isMobileTransparentBlurOn}
              isMobileScrolled={isMobileScrolled}
              trendingCardLandscapeImageUrl={adminSettings.trendingCardLandscapeImageUrl}
              trendingCardPortraitImageUrl={adminSettings.trendingCardPortraitImageUrl}
              showLabelAndGlareDesktop={adminSettings.categoryCardsShowLabelAndGlareDesktop !== false}
              showLabelAndGlareMobile={adminSettings.categoryCardsShowLabelAndGlareMobile !== false}
              detailCardStyle={adminSettings.categoryGenreDetailCardStyle || 'vertical_hover'}
              isGlobalMuted={isGlobalMuted}
              onToggleGlobalMute={handleToggleGlobalMute}
              onHoverPreviewStart={() => setIsFeedCardHovered(true)}
              onHoverPreviewEnd={() => setIsFeedCardHovered(false)}
              onLongPress={(s) => setActionSheetShow(s)}
              showTop10Badge={adminSettings.showTop10Badges !== false}
              popoutStyle={adminSettings.desktopPopoutStyle || 'classic'}
              likedShowIds={likedShowIds}
              onToggleLike={handleToggleLike}
              watchHistory={watchHistory}
              onOpenTrendingTop10={() => {
                setTop10AccessSource('categories');
                setSelectedCategoryFilter(null);
                setSelectedGenreView(null);
                setIsCategoriesDetailOpen(false);
                setTrendingTypeFilter('series');
                setDrawerDedicatedView('top_10_trending');
                window.scrollTo({ top: 0, behavior: 'instant' });
              }}
            />
          </div>
        ) : (
          <>
            {/* Mobile Top Header / Filter Strip (hidden on mobile when category detail grid uses Top-10-style header) */}
            {!selectedCategoryFilter && isMobile && (adminSettings.mobileRecommendationStyle === 'poster_no_preview' ? (
              /* Mobile Header: Hamburger Menu + Platform Icon on left, Notification Bell on right (without profile icon) */
                <div
                  data-mobile-top-navbar="true"
                  style={{
                    top: isMobileVerticalAppBannerVisible ? 'calc(46px + env(safe-area-inset-top))' : '0px',
                    ...(isMobileTransparentBlurOn
                      ? mobileHeaderOpacity > 0.05
                        ? {
                            backgroundColor: 'rgba(18, 19, 24, 0.48)',
                            backdropFilter: 'blur(24px) saturate(175%)',
                            WebkitBackdropFilter: 'blur(24px) saturate(175%)',
                            borderBottom: 'none'
                          }
                        : {
                            backgroundColor: 'transparent',
                            backdropFilter: 'none',
                            WebkitBackdropFilter: 'none',
                            borderBottom: 'none'
                          }
                      : {
                          backgroundColor:
                            mobileHeaderOpacity > 0.05
                              ? `rgba(18, 19, 24, ${Math.min(0.76, mobileHeaderOpacity * 0.7)})`
                              : 'transparent',
                          backdropFilter: mobileHeaderOpacity > 0.05 ? 'blur(20px) saturate(160%)' : 'none',
                          WebkitBackdropFilter: mobileHeaderOpacity > 0.05 ? 'blur(20px) saturate(160%)' : 'none',
                          borderBottom: 'none'
                        }),
                    transform:
                      isMobileLandscape && mobileLandscapeTopBarHidden
                        ? 'translate3d(0, -100%, 0)'
                        : undefined
                  }}
                  className={`fixed ${isMobileLandscape ? 'left-14 right-0' : 'inset-x-0'} z-50 px-4 ${
                    isMobileVerticalAppBannerVisible
                      ? 'pt-0 min-h-[56px]'
                      : 'pt-[env(safe-area-inset-top)] min-h-[calc(56px+env(safe-area-inset-top))]'
                  } flex items-center justify-between select-none transition-[top,background-color,transform] duration-300 ease-out border-0 ${
                    mobileHeaderOpacity > 0.05 && !isMobileTransparentBlurOn ? 'shadow-md' : 'shadow-none'
                  }`}
                >
                {/* Left: Hamburger menu icon + Platform icon/logo */}
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setIsHamburgerDrawerOpen(true)}
                    className="p-1 -ml-1 text-white hover:text-white/80 active:scale-90 transition-transform cursor-pointer"
                    aria-label="Open navigation menu"
                  >
                    <Menu className="w-6 h-6 text-white" />
                  </button>

                  <div
                    onClick={handleGoHome}
                    className="flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
                  >
                    {adminSettings.platformIconUrl ? (
                      <img
                        src={adminSettings.platformIconUrl}
                        alt={adminSettings.platformName || 'Platform'}
                        className="h-6.5 w-auto object-contain"
                      />
                    ) : adminSettings.customLogoUrl ? (
                      <img
                        src={adminSettings.customLogoUrl}
                        alt={adminSettings.platformName || 'Platform'}
                        className="h-6.5 w-auto object-contain"
                      />
                    ) : (
                      <span className="text-white font-black text-lg tracking-wider font-sans">
                        {platformName || 'Dizi Urdu'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Right: Notification Bell button ONLY in portrait when enabled in Admin Panel */}
                <div className="flex items-center gap-3">
                  {!isMobileLandscape && adminSettings.showMobileNotifications !== false && (
                    <button
                      onClick={() => setIsNotificationOpen((prev) => !prev)}
                      className="relative p-1 text-white hover:text-white/80 active:scale-90 transition-transform cursor-pointer"
                      aria-label="Notifications"
                    >
                      <Bell className="w-5.5 h-5.5 text-white" />
                      {hasUnseenNotifications(notifications) && (
                        <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-red-600" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              /* Standard Mobile Filter Strip: Natural transparent bar with equal spacing above & below in landscape */
              <div className={`relative z-30 w-full px-4 ${isMobileLandscape ? 'pt-[52px] pb-3.5' : isMobileVerticalAppBannerVisible ? 'pt-[calc(100px+env(safe-area-inset-top))] pb-[18px]' : 'pt-[calc(54px+env(safe-area-inset-top))] pb-[18px]'} flex items-center gap-2 overflow-x-auto no-scrollbar select-none transition-[padding-top] duration-300 ease-out`}>
                {[
                  { id: 'all' as const, label: 'All' },
                  { id: 'series' as const, label: 'Series' },
                  { id: 'movies' as const, label: 'Movies' },
                  { id: 'categories' as const, label: 'Categories' }
                ].map((tab) => {
                  const isActive = !searchQuery.trim() && !selectedCategoryFilter && activeFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => {
                        setSelectedCategoryFilter(null);
                        handleSelectPage(tab.id);
                      }}
                      className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer shrink-0 ${
                        isActive
                          ? 'bg-white text-black shadow-sm'
                          : 'bg-white/[0.08] hover:bg-white/15 text-white backdrop-blur-none border-0'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            ))}

            {/* 2. Hero Recommendation with Ambient Glow (Hidden when a Category filter page is open) */}
            {currentHeroShow ? (
              <div className={selectedCategoryFilter ? 'hidden' : ''}>
                <HeroRecommendation
                show={currentHeroShow}
                isInWatchlist={watchlist.includes(currentHeroShow.id)}
                onToggleWatchlist={handleToggleWatchlist}
                onOpenDetails={(s, origin) => handleOpenDetails(s, 'trailer', 'main', undefined, undefined, origin || { sourceFeedType: 'other' })}
                onPlay={handlePlayShow}
                isPausedByFeedHover={isFeedCardHovered}
                isPausedByModal={
                  isHomepagePreviewPaused ||
                  activeFilter !== 'all' ||
                  searchQuery.trim().length > 0
                }
                isGlobalMuted={isGlobalMuted}
                onToggleGlobalMute={handleToggleGlobalMute}
                isMobile={isMobile && !isTablet}
                mobileRecommendationStyle={adminSettings.mobileRecommendationStyle || 'portrait'}
                useNoPreviewButtonsFor2x3Recommendation={Boolean(adminSettings.useNoPreviewButtonsFor2x3Recommendation)}
                onBackdropReady={handleUpperHeroReady}
              />
              </div>
            ) : shows.length === 0 ? (
              <div className="min-h-[55vh] flex flex-col items-center justify-center px-4 py-16 text-center select-none">
                <div className="w-16 h-16 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mb-4 text-zinc-400 shadow-inner">
                  <Film className="w-8 h-8 text-zinc-300" />
                </div>
                <h2 className="text-xl sm:text-2xl font-bold text-white mb-2">No Titles in Database</h2>
                <p className="text-sm text-zinc-400 max-w-md mb-6 leading-relaxed">
                  Link your <code className="text-amber-400 font-mono bg-white/5 px-1.5 py-0.5 rounded border border-white/10">full_backup.json</code> file in <code className="text-amber-400 font-mono bg-white/5 px-1.5 py-0.5 rounded border border-white/10">src/</code> or add movies and series directly through the Admin Panel.
                </p>
                <button
                  onClick={() => setIsAdminPanelOpen(true)}
                  className="px-6 py-2.5 rounded-full bg-red-600 hover:bg-red-700 text-white font-semibold text-sm transition-all cursor-pointer shadow-lg shadow-red-900/40 hover:scale-105 active:scale-95"
                >
                  Open Admin Panel
                </button>
              </div>
            ) : null}

            {/* Active Category Filter: clean category title only + All / Movies / Series pills + admin card layout choice */}
            {selectedCategoryFilter ? (() => {
              const filteredCatShows = categoryMatchingShows.filter((s) =>
                catFilterTypeMode === 'all' ? true : s.type === catFilterTypeMode
              );
              const catDetailCardStyle = adminSettings.categoryGenreDetailCardStyle || 'vertical_hover';
              return (
                <div
                  className={`relative z-20 w-full ${
                    isMobile ? 'pt-14 px-2.5 sm:px-4' : 'pt-24 lg:pt-28 px-8 xl:px-12'
                  } pb-16`}
                >
                  {isMobile && (
                    <div
                      style={
                        isMobileTransparentBlurOn
                          ? {
                              backgroundColor: isMobileScrolled ? 'rgba(18, 19, 24, 0.48)' : 'rgba(18, 19, 24, 0.64)',
                              backdropFilter: 'blur(24px) saturate(175%)',
                              WebkitBackdropFilter: 'blur(24px) saturate(175%)',
                              borderBottom: 'none'
                            }
                          : { backgroundColor: '#000000' }
                      }
                      className={`fixed top-0 ${isMobileLandscape ? 'left-14 right-0' : 'inset-x-0'} z-50 pt-[env(safe-area-inset-top)] min-h-[calc(56px+env(safe-area-inset-top))] px-4 flex items-center justify-between ${isMobileTransparentBlurOn ? 'border-0' : 'border-b border-white/10'} select-none transition-colors duration-200`}
                    >
                      <button
                        onClick={() => {
                          setSelectedCategoryFilter(null);
                          handleSelectPage('categories');
                        }}
                        className="p-1 -ml-1.5 text-white hover:text-white/80 active:scale-90 transition-transform cursor-pointer shrink-0"
                        aria-label="Back to categories"
                      >
                        <ChevronLeft className="w-7 h-7 stroke-[2.2]" />
                      </button>
                    </div>
                  )}

                  <div className="pt-2 mb-6 select-none">
                    <h1 className={`${isMobile ? 'text-2xl mt-2 mb-3.5' : 'text-2xl lg:text-3xl mb-4'} font-black text-white tracking-tight truncate`}>
                      {selectedCategoryFilter.name}
                    </h1>
                    <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'movie', label: 'Movies' },
                          { id: 'series', label: 'Series' }
                        ] as const
                      ).map((pill) => {
                        const isActive = catFilterTypeMode === pill.id;
                        return (
                          <button
                            key={pill.id}
                            type="button"
                            onClick={() => setCatFilterTypeMode(pill.id)}
                            className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-white text-black shadow-sm'
                                : 'text-zinc-200 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            {pill.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {filteredCatShows.length > 0 ? (
                    catDetailCardStyle === 'landscape_popout' ? (
                      isMobile ? (
                        <div className="grid grid-cols-2 gap-2.5">
                          {filteredCatShows.map((s) => (
                            <div
                              key={s.id}
                              data-show-id={s.id}
                              onClick={() => handleOpenDetails(s, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' })}
                              className="aspect-video rounded-md overflow-hidden bg-[#12131a] border-0 shadow cursor-pointer active:scale-95 transition-transform"
                            >
                              <MediaImage
                                src={s.posterLandscapeUrl || s.backdropUrl || s.posterVerticalUrl}
                                fallbackSrcs={[s.backdropUrl, s.backdropUrl2, s.posterVerticalUrl, s.posterUrl]}
                                fallbackTitle={s.title}
                                fallbackClassName="w-full h-full bg-[#12131a] flex items-center justify-center p-2.5 text-center select-none"
                                className="w-full h-full object-cover"
                              />
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5 md:gap-6">
                          {filteredCatShows.map((s) => (
                            <ShowCard
                              key={s.id}
                              show={s}
                              cardSize="full"
                              aspectRatio="16:9"
                              isInWatchlist={watchlist.includes(s.id)}
                              onToggleWatchlist={handleToggleWatchlist}
                              onOpenDetails={(show, origin) => handleOpenDetails(show, 'trailer', 'main', undefined, undefined, origin)}
                              onPlay={handlePlayShow}
                              onIncrementPoints={handleIncrementPoints}
                              isGlobalMuted={isGlobalMuted}
                              onToggleGlobalMute={handleToggleGlobalMute}
                              onHoverPreviewStart={() => setIsFeedCardHovered(true)}
                              onHoverPreviewEnd={() => setIsFeedCardHovered(false)}
                              onLongPress={(show) => setActionSheetShow(show)}
                              showTop10Badge={adminSettings.showTop10Badges !== false}
                              popoutStyle={adminSettings.desktopPopoutStyle || 'classic'}
                              isLiked={likedShowIds.includes(s.id)}
                              onToggleLike={handleToggleLike}
                              watchProgress={watchHistory[s.id]}
                            />
                          ))}
                        </div>
                      )
                    ) : (
                      <div
                        className={`grid ${
                          isMobile
                            ? 'grid-cols-3 gap-2 sm:gap-2.5'
                            : 'grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4 lg:gap-5'
                        }`}
                      >
                        {filteredCatShows.map((s) => (
                          <div
                            key={s.id}
                            data-show-id={s.id}
                            onClick={() => handleOpenDetails(s, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' })}
                            className={`aspect-[2/3] ${
                              isMobile
                                ? 'rounded-md bg-[#111] active:scale-95 transition-transform'
                                : 'rounded-[10px] bg-[#12131a] shadow-[0_14px_34px_rgba(0,0,0,0.75)] transition-transform duration-300 ease-out hover:scale-[1.05]'
                            } overflow-hidden border-0 cursor-pointer`}
                          >
                            <MediaImage
                              src={s.posterVerticalUrl || s.posterUrl || s.posterLandscapeUrl}
                              fallbackSrcs={[s.posterUrl, s.posterLandscapeUrl, s.backdropUrl]}
                              fallbackTitle={s.title}
                              fallbackClassName={`w-full h-full ${isMobile ? 'bg-[#111]' : 'bg-[#12131a]'} flex items-center justify-center p-2.5 text-center select-none`}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        ))}
                      </div>
                    )
                  ) : (
                    <div className="py-16 text-center text-zinc-400 text-sm">
                      No titles found in {selectedCategoryFilter.name}.
                    </div>
                  )}
                </div>
              );
            })() : (() => {
              const isUnfilteredHome =
                activeFilter === 'all' && !selectedCategoryFilter && !searchQuery.trim();
              const canShowSignupBanner =
                !isLoggedIn &&
                isUnfilteredHome &&
                Boolean(adminSettings.signupTileEnabled) &&
                (adminSettings.signupTileLayouts || ['desktop', 'tablet', 'mobile']).includes(currentDeviceLayout);

              const useMobileBannerConfig =
                isMobile && !isTablet && Boolean(adminSettings.signupTileSeparateMobile);
              const bannerTitle = useMobileBannerConfig
                ? adminSettings.signupTileMobileTitle
                : adminSettings.signupTileTitle;
              const bannerSubtitle = useMobileBannerConfig
                ? (adminSettings.signupTileMobileSubtitle ?? '')
                : (adminSettings.signupTileSubtitle ?? '');
              const bannerButtonText = useMobileBannerConfig
                ? adminSettings.signupTileMobileButtonText
                : adminSettings.signupTileButtonText;
              const bannerImageUrl = useMobileBannerConfig
                ? adminSettings.signupTileMobileImageUrl
                : adminSettings.signupTileImageUrl;
              const bannerUseCustomLogo = useMobileBannerConfig
                ? Boolean(adminSettings.signupTileMobileUseCustomLogo ?? adminSettings.useCustomLogo)
                : Boolean(adminSettings.signupTileUseCustomLogo ?? adminSettings.useCustomLogo);
              const bannerCustomLogoUrl = useMobileBannerConfig
                ? (adminSettings.signupTileMobileCustomLogoUrl?.trim() || adminSettings.customLogoUrl)
                : (adminSettings.signupTileCustomLogoUrl?.trim() || adminSettings.customLogoUrl);
              const bannerContainerMode =
                isMobile && !isTablet
                  ? (adminSettings.signupTileMobileContainerMode || adminSettings.signupTileContainerMode || 'contained')
                  : (adminSettings.signupTileContainerMode || 'contained');

              const renderSignupBanner = () => (
                <SignupTileBanner
                  shows={shows}
                  title={bannerTitle}
                  subtitle={bannerSubtitle}
                  buttonText={bannerButtonText}
                  imageUrl={bannerImageUrl}
                  platformName={platformName}
                  customLogoUrl={bannerCustomLogoUrl}
                  useCustomLogo={bannerUseCustomLogo}
                  containerMode={bannerContainerMode}
                  onActionClick={() => openLoginPage('create')}
                />
              );

              const canShowAdTile =
                isUnfilteredHome &&
                Boolean(adminSettings.adTileEnabled) &&
                matchesAdLayout(adminSettings.adTileLayouts);
              const useMobileAdTileConfig =
                isMobile && !isTablet && Boolean(adminSettings.adTileSeparateMobile);

              const renderHomepageAdTile = () => (
                <AdTileBanner
                  title={useMobileAdTileConfig ? adminSettings.adTileMobileTitle : adminSettings.adTileTitle}
                  subtitle={useMobileAdTileConfig ? adminSettings.adTileMobileSubtitle : adminSettings.adTileSubtitle}
                  buttonText={useMobileAdTileConfig ? adminSettings.adTileMobileButtonText : adminSettings.adTileButtonText}
                  buttonUrl={useMobileAdTileConfig ? adminSettings.adTileMobileButtonUrl : adminSettings.adTileButtonUrl}
                  imageUrl={useMobileAdTileConfig ? adminSettings.adTileMobileImageUrl : adminSettings.adTileImageUrl}
                  logoImageUrl={useMobileAdTileConfig ? adminSettings.adTileMobileLogoImageUrl : adminSettings.adTileLogoImageUrl}
                  containerMode={
                    useMobileAdTileConfig
                      ? (adminSettings.adTileMobileContainerMode || adminSettings.adTileContainerMode || 'contained')
                      : (adminSettings.adTileContainerMode || 'contained')
                  }
                  aspectHeight={
                    useMobileAdTileConfig
                      ? (adminSettings.adTileMobileAspectHeight || adminSettings.adTileAspectHeight || 'default')
                      : (adminSettings.adTileAspectHeight || 'default')
                  }
                  imageGlare={
                    useMobileAdTileConfig
                      ? (adminSettings.adTileMobileImageGlare !== false)
                      : (adminSettings.adTileImageGlare !== false)
                  }
                  badgePosition={
                    useMobileAdTileConfig
                      ? (adminSettings.adTileMobileBadgePosition || adminSettings.adTileBadgePosition || 'bottom_left')
                      : (adminSettings.adTileBadgePosition || 'bottom_left')
                  }
                  textPosition={
                    useMobileAdTileConfig
                      ? (adminSettings.adTileMobileTextPosition || adminSettings.adTileTextPosition || 'center')
                      : (adminSettings.adTileTextPosition || 'center')
                  }
                  buttonPosition={
                    useMobileAdTileConfig
                      ? (adminSettings.adTileMobileButtonPosition || adminSettings.adTileButtonPosition || 'center')
                      : (adminSettings.adTileButtonPosition || 'center')
                  }
                  showCloseButton={
                    useMobileAdTileConfig
                      ? Boolean(adminSettings.adTileMobileShowCloseButton ?? adminSettings.adTileShowCloseButton)
                      : Boolean(adminSettings.adTileShowCloseButton)
                  }
                  onNavigateInternal={handleNavigateInternalUrl}
                />
              );

              type FeedRowItem = (typeof dailyFeeds)[number];
              type HomeRowEntry =
                | { key: string; kind: 'feed'; row: FeedRowItem }
                | { key: string; kind: 'single_special' }
                | { key: string; kind: 'start_ep1' }
                | { key: string; kind: 'signup_tile' }
                | { key: string; kind: 'ad_tile' }
                | { key: string; kind: 'browse_genre' };

              let orderedRows: HomeRowEntry[];
              if (!isUnfilteredHome) {
                orderedRows = dailyFeeds.map((row) => ({ key: row.id, kind: 'feed', row }));
              } else {
                // Session-frozen PRNG seeded ONCE per reload/reopen so rows never shift while browsing
                let seed = (sessionRowSeed * 2654435761 + 1013904223) >>> 0;
                const nextRand = () => {
                  seed = (seed + 0x6d2b79f5) >>> 0;
                  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
                  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
                  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
                };

                let keepWatchingEntry: HomeRowEntry | null = null;
                const regularFeeds: HomeRowEntry[] = [];
                const randomInsertPool: HomeRowEntry[] = [];

                dailyFeeds.forEach((row) => {
                  if (row.id === 'feed-continue-watching' || row.categoryKey === 'continue_watching') {
                    keepWatchingEntry = { key: row.id, kind: 'feed', row };
                  } else if (row.isSpecialFeed || row.isStretchableFeed) {
                    randomInsertPool.push({ key: row.id, kind: 'feed', row });
                  } else {
                    regularFeeds.push({ key: row.id, kind: 'feed', row });
                  }
                });

                if (specialSingleFeedShows.length > 0) {
                  randomInsertPool.push({ key: 'special-single-feed', kind: 'single_special' });
                }
                if (adminSettings.startFromFirstEpisodeEnabled !== false) {
                  randomInsertPool.push({ key: 'start-from-first-episode', kind: 'start_ep1' });
                }
                if (canShowSignupBanner) {
                  randomInsertPool.push({ key: 'signup-tile-banner', kind: 'signup_tile' });
                }
                if (canShowAdTile) {
                  randomInsertPool.push({ key: 'homepage-ad-tile', kind: 'ad_tile' });
                }

                // Fisher-Yates shuffle the special/featured/ad modules before random insertion
                for (let i = randomInsertPool.length - 1; i > 0; i--) {
                  const j = Math.floor(nextRand() * (i + 1));
                  const tmp = randomInsertPool[i];
                  randomInsertPool[i] = randomInsertPool[j];
                  randomInsertPool[j] = tmp;
                }

                const assembled: HomeRowEntry[] = [...regularFeeds];
                const minInsertIdx = 1;

                randomInsertPool.forEach((item) => {
                  const span = Math.max(1, assembled.length - minInsertIdx + 1);
                  const insertAt = minInsertIdx + Math.floor(nextRand() * span);
                  assembled.splice(insertAt, 0, item);
                });

                // Place Browse by Genre inside the last 5 rows in BOTH desktop and mobile layouts
                const genreMinIdx = Math.max(minInsertIdx, assembled.length - 4);
                const genreSpan = Math.max(1, assembled.length - genreMinIdx + 1);
                const genreInsertIdx = genreMinIdx + Math.floor(nextRand() * genreSpan);
                assembled.splice(genreInsertIdx, 0, { key: 'browse-by-genre', kind: 'browse_genre' });

                // Re-insert Keep Watching live at row index 1 (right below first row) so adding/removing
                // Keep Watching items updates live WITHOUT shifting the random order of any other rows!
                if (keepWatchingEntry) {
                  const kwIdx = assembled.length > 0 ? 1 : 0;
                  assembled.splice(kwIdx, 0, keepWatchingEntry);
                }

                orderedRows = assembled;
              }

              const visibleRows =
                isUnfilteredHome && !hasUpperHomeLoaded
                  ? orderedRows.slice(0, 6)
                  : orderedRows;
              const firstFeedIdx = visibleRows.findIndex((e) => e.kind === 'feed');
              const holdFromIdx = Math.max(2, (firstFeedIdx >= 0 ? firstFeedIdx : 0) + 1);

              return (
                <div
                  className={`relative z-20 ${
                    isMobileLandscape
                      ? 'space-y-2.5 mt-1'
                      : 'space-y-5 sm:space-y-6 md:space-y-7 mt-2 md:mt-3'
                  }`}
                >
                  {visibleRows.map((entry, idx) => {
                    const holdRowForUpper = isUnfilteredHome && !hasUpperHomeLoaded && idx >= holdFromIdx;
                    if (entry.kind === 'single_special') {
                      return (
                        <SpecialSingleFeed
                          key={entry.key}
                          shows={specialSingleFeedShows}
                          onPlay={handlePlayShow}
                          onOpenDetails={(s, origin) =>
                            handleOpenDetails(s, 'trailer', 'main', undefined, undefined, origin || { sourceFeedType: 'other' })
                          }
                          watchlist={watchlist}
                          onToggleWatchlist={handleToggleWatchlist}
                          isGlobalMuted={isGlobalMuted}
                          onToggleGlobalMute={handleToggleGlobalMute}
                          isMobile={isMobile && !isTablet}
                          isPaused={isHomepagePreviewPaused || holdRowForUpper}
                          isAnyOtherCardHovered={isFeedCardHovered}
                          desktopFeedScrollMode={adminSettings.desktopFeedScrollMode || 'free'}
                        />
                      );
                    }

                    if (entry.kind === 'browse_genre') {
                      return (
                        <BrowseByGenreRow
                          key={entry.key}
                          categories={categoriesList}
                          shows={shows}
                          managedGenres={adminSettings.managedGenres}
                          onSelectGenre={handleSelectGenreFromFeed}
                          showLabelAndGlareDesktop={adminSettings.genreCardsShowLabelAndGlareDesktop !== false}
                          showLabelAndGlareMobile={adminSettings.genreCardsShowLabelAndGlareMobile !== false}
                          holdForUpperContent={holdRowForUpper}
                        />
                      );
                    }

                    if (entry.kind === 'start_ep1') {
                      return (
                        <StartFromFirstEpisodeRow
                          key={entry.key}
                          shows={shows}
                          selectedShowIds={adminSettings.startFromFirstEpisodeShowIds}
                          onPlayEpisode={(show, ep) => handlePlayShow(show, ep)}
                          onOpenDetails={(s, origin) =>
                            handleOpenDetails(s, 'trailer', 'main', undefined, undefined, origin)
                          }
                          watchlist={watchlist}
                          onToggleWatchlist={handleToggleWatchlist}
                          onIncrementPoints={handleIncrementPoints}
                          desktopPopoutStyle={adminSettings.desktopPopoutStyle || 'classic'}
                          onOpenPosterActionSheet={(s) => setActionSheetShow(s)}
                          deferInitialLoad={holdRowForUpper || idx >= 1}
                        />
                      );
                    }

                    if (entry.kind === 'signup_tile') {
                      return <React.Fragment key={entry.key}>{renderSignupBanner()}</React.Fragment>;
                    }

                    if (entry.kind === 'ad_tile') {
                      return <React.Fragment key={entry.key}>{renderHomepageAdTile()}</React.Fragment>;
                    }

                    const row = entry.row;
                    return (
                      <FeedStrip
                        key={row.id}
                        holdForUpperContent={holdRowForUpper}
                        onStartingCardsLoaded={
                          isUnfilteredHome && !hasUpperHomeLoaded && idx === firstFeedIdx
                            ? handleUpperRow0Ready
                            : undefined
                        }
                        feed={{
                          id: row.id,
                          title: row.title,
                          subtitle: row.subtitle,
                          categoryKey: (row.categoryKey as any) || 'custom',
                          enabled: true,
                          showRankNumbers: row.showRankNumbers,
                          isCuratedByAdmin: row.isCuratedByAdmin,
                          isSpecialFeed: row.isSpecialFeed,
                          isStretchableFeed: row.isStretchableFeed,
                          specialLogoUrl: row.specialLogoUrl,
                          specialTagline: row.specialTagline,
                          specialExploreText: row.specialExploreText,
                          specialShowActionButton: row.specialShowActionButton,
                          specialExploreAction: row.specialExploreAction,
                          specialExploreCategory: row.specialExploreCategory,
                          specialBgImageUrl: row.specialBgImageUrl,
                          specialBgDarkness: row.specialBgDarkness,
                          specialBgColor: row.specialBgColor
                        }}
                        shows={shows}
                        customShows={row.shows}
                        watchlist={watchlist}
                        watchHistory={watchHistory}
                        onToggleWatchlist={handleToggleWatchlist}
                        onOpenDetails={(s, origin) => handleOpenDetails(s, 'trailer', 'main', undefined, undefined, origin)}
                        onPlayShow={handlePlayShow}
                        onIncrementPoints={handleIncrementPoints}
                        isGlobalMuted={isGlobalMuted}
                        onToggleGlobalMute={handleToggleGlobalMute}
                        onHoverCardStart={() => setIsFeedCardHovered(true)}
                        onHoverCardEnd={() => setIsFeedCardHovered(false)}
                        onExploreSpecialFeed={(f, fShows) => handleExploreSpecialFeed(f, fShows)}
                        onEditFeed={(feedId) => handleEditCuratedFeed(feedId)}
                        isMobile={isMobile}
                        isTablet={isTablet}
                        onLongPressShow={(s) => setActionSheetShow(s)}
                        enableStretchableCards={adminSettings.enableStretchableCards !== false}
                        showTop10Badges={adminSettings.showTop10Badges !== false}
                        modernTop10RankList={adminSettings.modernTop10RankList}
                        top10RankStyle={adminSettings.top10RankStyle}
                        desktopTallCardShowLogo={Boolean(adminSettings.desktopTallCardShowLogo)}
                        desktopTallCardLogoPosition={adminSettings.desktopTallCardLogoPosition || 'bottom'}
                        mobileTallCardShowLogo={Boolean(adminSettings.mobileTallCardShowLogo)}
                        mobileTallCardLogoPosition={adminSettings.mobileTallCardLogoPosition || 'bottom'}
                        likedShowIds={likedShowIds}
                        onToggleLike={handleToggleLike}
                        feedIndex={idx}
                        isPaused={isHomepagePreviewPaused}
                        desktopPopoutStyle={adminSettings.desktopPopoutStyle || 'classic'}
                        desktopFeedScrollMode={adminSettings.desktopFeedScrollMode || 'free'}
                        onOpenTop10Page={(mode) => {
                          setTop10AccessSource('direct');
                          setDrawerDedicatedView(mode === 'movies' ? 'top_10_movies' : 'top_10_series');
                          pushRoute(mode === 'movies' ? '/top10/movies' : '/top10/series');
                          window.scrollTo({ top: 0, behavior: 'instant' });
                        }}
                      />
                    );
                  })}
                </div>
              );
            })()}
          </>
        )}

        {/* Global Redesign Footer (pinned via mt-auto so short pages never lift footer up) */}
        {!(!isMobile && (drawerDedicatedView === 'top_10_series' || drawerDedicatedView === 'top_10_movies' || drawerDedicatedView === 'top_10_trending')) && (
          <div className="mt-auto w-full">
            <Footer
              shows={shows}
              onOpenAccount={() => {
                if (!isLoggedIn) {
                  openLoginPage('login');
                  return;
                }
                setIsAccountModalOpen(true);
                pushRoute('/account');
              }}
              onOpenSettings={() => {
                setIsAppSettingsModalOpen(true);
                pushRoute('/settings');
              }}
              onRequestContent={() => setIsRequestContentModalOpen(true)}
              onOpenCategories={() => handleSelectPage('categories')}
              onNavigateInternal={handleNavigateInternalUrl}
              platformName={platformName}
              isMyListPage={activeFilter === 'watchlist' || Boolean(sharedTitleShow && !isMobile)}
            />
          </div>
        )}
      </main>

      {/* 4. Full Detailed Page / Modal */}
      {selectedShowForDetail && (isMobile || !adminSettings.useFullSizeMoreInfoByDefault) && (() => {
        const liveSelectedShow = shows.find((s) => s.id === selectedShowForDetail.id) || selectedShowForDetail;
        return (
        <DetailModal
          show={liveSelectedShow}
          allShows={shows}
          adminSettings={adminSettings}
          isInWatchlist={watchlist.includes(selectedShowForDetail.id)}
          watchlist={watchlist}
          onToggleWatchlist={handleToggleWatchlist}
          onClose={handleCloseDetails}
          onPlayShow={handlePlayShow}
          onMobileSeasonSheetChange={setIsMobileSeasonPickerOpen}
          onMobileInfoSheetChange={setIsMobileInfoSheetOpen}
          onSelectShow={(newShow) => handleOpenDetails(newShow, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' })}
          onSelectActor={(actor) => handleSelectActorForPool(actor)}
          currentAdLayout={currentAdDeviceLayout}
          onNavigateInternal={handleNavigateInternalUrl}
          onSelectGenre={(genre) => {
            handleCloseDetails();
            setSearchQuery(genre);
            window.scrollTo({ top: 0, behavior: 'instant' });
          }}
          onUpdateShowBlog={handleUpdateShowBlog}
          watchProgress={selectedShowForDetail ? watchHistory[selectedShowForDetail.id] : undefined}
          onWatchInFullPlayer={(s, ep, trailer, initialSeekTime) => {
            const isUnavailableBlock = s.isAvailable === false && !trailer;
            const effectiveEp = isUnavailableBlock ? null : ep;
            try {
              const prePlayerUrl = `${window.location.pathname}${window.location.search}`;
              const slug = s.slug || s.id || s.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
              const cleanUrl = buildCleanWatchUrl(
                s,
                effectiveEp?.id || null,
                { subView: 'main', trailerId: trailer?.id || (isUnavailableBlock ? 'main' : null) }
              );
              window.history.pushState(
                { ...(window.history.state || {}), showId: s.id, slug, isFullPlayer: true, prePlayerUrl },
                '',
                cleanUrl
              );
            } catch {}
            const epTag = effectiveEp
              ? formatCompactEpisodeTag(s, effectiveEp.seasonNumber || 1, effectiveEp.episodeNumber)
              : '';
            const epSubtitle = trailer
              ? trailer.title
              : isUnavailableBlock
              ? 'Official Trailer'
              : effectiveEp
              ? effectiveEp.subheading
                ? `${epTag} "${effectiveEp.title}" • ${effectiveEp.subheading}`
                : `${epTag} "${effectiveEp.title}"`
              : s.type === 'movie'
              ? `${s.releaseYear.split('-')[0]} • Full Movie`
              : 'Trailer & Preview';
            const vUrl = trailer
              ? trailer.videoUrl
              : isUnavailableBlock
              ? (s.trailerUrl || s.hoverPreviewUrl || '')
              : effectiveEp
              ? effectiveEp.videoUrl
              : (s.movieStreamUrl || s.trailerUrl || s.hoverPreviewUrl || '');
            const vType: VideoSourceType = trailer
              ? (trailer.videoSourceType || 'direct')
              : isUnavailableBlock
              ? 'direct'
              : effectiveEp
              ? (effectiveEp.videoSourceType || 'direct')
              : (s.movieStreamType || 'direct');

            // Find next episode if playing an episode
            let nextEp = null;
            if (effectiveEp && s.seasons && s.seasons.length > 0) {
              const currentSeason = s.seasons.find((sea) => sea.seasonNumber === effectiveEp.seasonNumber) || s.seasons[0];
              const epIndex = currentSeason.episodes.findIndex((e) => e.id === effectiveEp.id);
              if (epIndex >= 0 && epIndex < currentSeason.episodes.length - 1) {
                nextEp = currentSeason.episodes[epIndex + 1];
              }
            }

            // Calculate exact frame seek position
            const startSec = parseTimeToSeconds(effectiveEp?.startTime) || 0;
            const epKey = effectiveEp?.id || (effectiveEp?.episodeNumber !== undefined ? `s${effectiveEp?.seasonNumber || 1}e${effectiveEp?.episodeNumber}` : 'movie');
            const epProgress = s && watchHistory[s.id]?.episodesProgress?.[epKey];

            // CRITICAL FIX: Only use top-level watchHistory if it belongs to this exact episode!
            const isSameEpisodeAsHistory = Boolean(
              effectiveEp &&
              ((watchHistory[s.id]?.episodeId && watchHistory[s.id]?.episodeId === effectiveEp.id) ||
               (watchHistory[s.id]?.episodeNumber && watchHistory[s.id]?.episodeNumber === effectiveEp.episodeNumber))
            );

            const nextAppearOffset = getEpisodeNextAppearOffsetSec(
              effectiveEp?.nextEpisodeAppearTime,
              effectiveEp?.startTime
            );
            const isEpAlreadyCompleted = Boolean(
              epProgress?.completed ||
                (epProgress && isWatchedToCompletion(epProgress.currentTime, epProgress.duration, nextAppearOffset)) ||
                (!effectiveEp &&
                  (watchHistory[s.id]?.completed ||
                    isWatchedToCompletion(watchHistory[s.id]?.currentTime, watchHistory[s.id]?.duration)))
            );

            let effectiveSeek = isUnavailableBlock ? 0 : startSec;
            if (!isUnavailableBlock) {
              if (initialSeekTime !== undefined) {
                effectiveSeek = initialSeekTime;
              } else if (isEpAlreadyCompleted) {
                effectiveSeek = startSec;
              } else if (epProgress?.rawVideoTime !== undefined && epProgress.rawVideoTime > 0) {
                effectiveSeek = epProgress.rawVideoTime;
              } else if (epProgress?.currentTime !== undefined && epProgress.currentTime > 0) {
                effectiveSeek = startSec + epProgress.currentTime;
              } else if (isSameEpisodeAsHistory && watchHistory[s.id]?.rawVideoTime && watchHistory[s.id]!.rawVideoTime! > 0) {
                effectiveSeek = watchHistory[s.id]!.rawVideoTime!;
              } else if (isSameEpisodeAsHistory && watchHistory[s.id]?.currentTime && watchHistory[s.id]!.currentTime > 0) {
                effectiveSeek = startSec + watchHistory[s.id]!.currentTime;
              } else {
                effectiveSeek = startSec;
              }
            }

            // Record user watch progress history: ONLY for episodes and movies, NEVER for trailers
            const isTrailer = Boolean(trailer) || isUnavailableBlock || (s.type === 'series' && !effectiveEp);
            if (!isTrailer) {
              if (effectiveEp) {
                recordWatchProgress(
                  s,
                  effectiveEp.seasonNumber,
                  effectiveEp.episodeNumber,
                  effectiveEp.title,
                  vUrl,
                  vType,
                  effectiveEp.thumbnailUrl,
                  effectiveEp.id,
                  effectiveSeek
                );
              } else if (s.type === 'movie') {
                recordWatchProgress(
                  s,
                  undefined,
                  undefined,
                  s.title,
                  vUrl,
                  vType,
                  s.posterLandscapeUrl || s.backdropUrl,
                  undefined,
                  effectiveSeek
                );
              }
            }

            if (isMobile && !isTablet && detectOrientationMobile() && !isTrailer) {
              if (adminSettings.mobileAutoFullscreenLandscapeEmbed) {
                enterMobileImmersiveLandscape(document.documentElement);
              } else {
                lockDeviceLandscape(null, false).catch(() => {});
              }
            }

            setPlayingMedia({
              show: s,
              videoUrl: vUrl,
              videoSourceType: vType,
              title: s.title,
              subtitle: epSubtitle,
              episodeSubtitle: epSubtitle,
              titleLogoUrl: s.titleLogoUrl,
              previewThumbnailUrl: trailer?.thumbnailUrl || effectiveEp?.thumbnailUrl || s.posterLandscapeUrl || s.backdropUrl,
              startTime: effectiveEp?.startTime,
              endTime: effectiveEp?.endTime,
              initialCurrentTime: effectiveSeek,
              isTrailer: isTrailer,
              playerBgImageUrl: effectiveEp?.playerBgImageUrl || s.backdropUrl,
              seasonNumber: effectiveEp?.seasonNumber,
              episodeNumber: effectiveEp?.episodeNumber,
              episodeId: effectiveEp?.id,
              episodeTitle: effectiveEp?.title,
              hasNextEpisode: Boolean(nextEp),
              nextEpisodeInfo: nextEp
                ? (() => {
                    const nextTag = formatCompactEpisodeTag(s, nextEp.seasonNumber || 1, nextEp.episodeNumber);
                    const nextSub = nextEp.subheading
                      ? `${nextTag} "${nextEp.title}" • ${nextEp.subheading}`
                      : `${nextTag} "${nextEp.title}"`;
                    return {
                      videoUrl: nextEp.videoUrl,
                      videoSourceType: nextEp.videoSourceType,
                      subtitle: nextSub,
                      episodeSubtitle: nextSub,
                      previewThumbnailUrl: nextEp.thumbnailUrl,
                      startTime: nextEp.startTime,
                      endTime: nextEp.endTime,
                      playerBgImageUrl: nextEp.playerBgImageUrl || s.backdropUrl,
                      seasonNumber: nextEp.seasonNumber,
                      episodeNumber: nextEp.episodeNumber
                    };
                  })()
                : null
            });
          }}
          initialVideoMode={detailVideoMode}
          initialEpisodeId={detailEpisodeId}
          initialTrailerId={detailTrailerId}
          initialSubView={detailSubView}
          onSubViewChange={handleSubViewChange}
          top10ShowIds={[...shows].sort((a, b) => b.points - a.points).slice(0, 10).map((s) => s.id)}
          isGlobalMuted={isGlobalMuted}
          onToggleGlobalMute={handleToggleGlobalMute}
          isFullPlayerOpen={Boolean(playingMedia)}
          isPaused={isForegroundOverlayBlockingPreviews}
          likedShowIds={likedShowIds}
          onToggleLike={handleToggleLike}
          originMeta={detailOriginMeta}
        />
        );
      })()}

      {/* 5. Cast Pool Modal (When an actor is clicked) */}
      {selectedActorForPool && (
        <CastPoolModal
          actor={selectedActorForPool}
          allShows={shows}
          watchlist={watchlist}
          onToggleWatchlist={handleToggleWatchlist}
          onClose={handleCloseActorPool}
          onSelectShow={(s) => {
            handleCloseActorPool();
            if (sharedTitleShow && !isMobile) {
              if (sharedTitleShowRef.current && sharedTitleShowRef.current.id !== s.id) {
                shareBackStackRef.current.push(sharedTitleShowRef.current);
              }
              setDetailOriginMeta({ sourceFeedType: 'other' });
              setSharedTitleShow(s);
              const scroller = document.querySelector<HTMLElement>('[data-share-overlay-scroll="true"]');
              if (scroller) scroller.scrollTop = 0;
              const nextWatchUrl = buildCleanWatchUrl(s);
              if (`${window.location.pathname}${window.location.search}` !== nextWatchUrl) {
                window.history.pushState({ showId: s.id, fullSizeMoreInfo: true }, '', nextWatchUrl);
              }
            } else {
              handleOpenDetails(s, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' });
            }
          }}
          onPlayShow={(s) => {
            handleCloseActorPool();
            handlePlayShow(s);
          }}
        />
      )}

      {/* 6. Saved Watchlist Modal */}
      <WatchlistModal
        isOpen={isWatchlistModalOpen}
        onClose={() => setIsWatchlistModalOpen(false)}
        watchlistShows={watchlistShows}
        onRemoveFromWatchlist={handleToggleWatchlist}
        onSelectShow={(s) => {
          setIsWatchlistModalOpen(false);
          handleOpenDetails(s, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' });
        }}
        onPlayShow={(s) => {
          setIsWatchlistModalOpen(false);
          handlePlayShow(s);
        }}
      />

      {/* 7. Download App Modal for PC & TV */}
      <DownloadAppModal
        isOpen={isDownloadModalOpen}
        onClose={() => {
          setIsDownloadModalOpen(false);
          setIsRecommendationPaused(false);
        }}
        platformName={platformName}
      />

      {/* 8. Full Page Account / Edit Profile Settings (only accessible when logged in) */}
      <EditProfilePage
        isOpen={isLoggedIn && isAccountModalOpen}
        onClose={() => {
          setIsAccountModalOpen(false);
          setIsRecommendationPaused(false);
          pushRoute('/');
        }}
        platformName={platformName}
        shows={shows}
        userAvatar={userAvatar}
        userName={userName}
        userHandle={userHandle}
        userEmail={userEmail}
        userWhatsapp={userWhatsapp}
        googlePhotoUrl={googlePhotoUrl}
        onSaveProfile={(p) => {
          setUserAvatar(p.avatar);
          setUserName(p.name);
          setUserHandle(p.handle);
          setUserWhatsapp(p.whatsapp);
          try {
            localStorage.setItem('cineflix_user_avatar', p.avatar);
            localStorage.setItem('cineflix_user_name', p.name);
            localStorage.setItem('cineflix_user_handle', p.handle);
            localStorage.setItem('cineflix_user_whatsapp', p.whatsapp);
          } catch {}
          if (isLoggedInRef.current) {
            queueProfileDelta({
              avatarUrl: p.avatar,
              displayName: p.name,
              handle: p.handle,
              whatsapp: p.whatsapp,
            });
            void flushDirtyDeltasToCloud();
            if (auth.currentUser) {
              void syncUserDirectoryToFirestore({
                uid: auth.currentUser.uid,
                name: p.name,
                email: userEmail,
                phone: p.whatsapp,
                handle: p.handle,
              });
            }
          }
        }}
        onDeleteAccount={handleDeleteAccount}
      />

      {/* 10. App Settings Modal (Playback, Data, Downloads, Audio, PWA Install, Help Center & About) */}
      <AppSettingsModal
        isOpen={isAppSettingsModalOpen}
        onClose={() => {
          setIsAppSettingsModalOpen(false);
          setIsRecommendationPaused(false);
          pushRoute('/');
        }}
        platformName={platformName}
        adminSettings={adminSettings}
        onOpenRequestContent={() => {
          setIsRequestContentModalOpen(true);
        }}
        onClearWatchlist={handleClearWatchlist}
        onClearWatchHistory={handleClearWatchHistory}
        isAppInstalled={pwaInstall.isInstalled}
        canPromptInstall={pwaInstall.canPromptInstall}
        isIOS={pwaInstall.isIOS}
        onInstallApp={() => {
          if (pwaInstall.canPromptInstall) {
            pwaInstall.promptInstall();
          } else {
            pwaInstall.openPopout();
          }
        }}
      />

      {/* 11. Request Content Modal (opens over Profile tab on mobile and centered modal on desktop) */}
      <RequestContentModal
        isOpen={isRequestContentModalOpen}
        onClose={() => {
          setIsRequestContentModalOpen(false);
          setIsRecommendationPaused(false);
        }}
        userName={userName}
        userHandle={userHandle}
        isLoggedIn={isLoggedIn}
        onOpenLogin={() => {
          setIsMobileProfileOpen(false);
          openLoginPage('login');
        }}
      />
        </>
      )}

      {/* 12. Fullscreen Video Player: Embed Modal for YouTube/Dailymotion OR CustomPlayer for direct stream */}
      {playingMedia && (
        isEmbedVideo(playingMedia.videoUrl, playingMedia.videoSourceType) ? (
          <EmbedPlayerModal
            isOpen={true}
            title={playingMedia.title}
            subtitle={playingMedia.subtitle}
            videoUrl={playingMedia.videoUrl}
            videoSourceType={playingMedia.videoSourceType}
            startTime={playingMedia.startTime}
            endTime={playingMedia.endTime}
            initialCurrentTime={playingMedia.initialCurrentTime || 0}
            onProgressUpdate={(cur, dur, raw) => {
              if (playingMedia.isTrailer) return;
              handleProgressUpdate(
                playingMedia.show,
                cur,
                dur,
                playingMedia.seasonNumber,
                playingMedia.episodeNumber,
                playingMedia.episodeTitle || playingMedia.subtitle,
                playingMedia.episodeId,
                playingMedia.videoUrl,
                playingMedia.videoSourceType,
                playingMedia.isTrailer,
                raw
              );
            }}
            playerBgImageUrl={playingMedia.show?.embedBackdropUrl || playingMedia.playerBgImageUrl || playingMedia.show.backdropUrl}
            titleLogoUrl={playingMedia.titleLogoUrl}
            seasonNumber={playingMedia.seasonNumber}
            episodeNumber={playingMedia.episodeNumber}
            hasMultipleSeasons={hasMultipleSeasons(playingMedia.show)}
            hasNextEpisode={playingMedia.hasNextEpisode}
            dailymotionScriptUrl={adminSettings.dailymotionScriptUrl}
            backdropDarkness={playingMedia.show?.embedBackdropDarkness ?? 35}
            backdropBlur={playingMedia.show?.embedBackdropBlur ?? 0}
            autoFullscreenLandscapeOnMobile={Boolean(adminSettings.mobileAutoFullscreenLandscapeEmbed)}
            isEpisodePlayback={!playingMedia.isTrailer}
            onNextEpisode={() => {
              if (playingMedia.nextEpisodeInfo) {
                const next = playingMedia.nextEpisodeInfo;
                // Find next-next episode if available
                let nextNextEp = null;
                if (playingMedia.show.seasons && playingMedia.show.seasons.length > 0) {
                  const currentSeason = playingMedia.show.seasons.find((sea) => sea.seasonNumber === next.seasonNumber) || playingMedia.show.seasons[0];
                  const epIndex = currentSeason.episodes.findIndex((e) => e.episodeNumber === next.episodeNumber);
                  if (epIndex >= 0 && epIndex < currentSeason.episodes.length - 1) {
                    nextNextEp = currentSeason.episodes[epIndex + 1];
                  }
                }

                // Update progress history for next episode (never for trailers)
                if (!playingMedia.isTrailer) {
                  recordWatchProgress(
                    playingMedia.show,
                    next.seasonNumber,
                    next.episodeNumber,
                    next.subtitle,
                    next.videoUrl,
                    next.videoSourceType,
                    next.previewThumbnailUrl,
                    next.episodeId
                  );
                }

                setPlayingMedia({
                  ...playingMedia,
                  videoUrl: next.videoUrl,
                  videoSourceType: next.videoSourceType,
                  subtitle: next.subtitle,
                  episodeSubtitle: next.episodeSubtitle,
                  previewThumbnailUrl: next.previewThumbnailUrl,
                  startTime: next.startTime,
                  endTime: next.endTime,
                  initialCurrentTime: 0,
                  playerBgImageUrl: next.playerBgImageUrl || playingMedia.show.backdropUrl,
                  seasonNumber: next.seasonNumber,
                  episodeNumber: next.episodeNumber,
                  episodeId: next.episodeId,
                  hasNextEpisode: Boolean(nextNextEp),
                  nextEpisodeInfo: nextNextEp
                    ? {
                        videoUrl: nextNextEp.videoUrl,
                        videoSourceType: nextNextEp.videoSourceType,
                        subtitle: `${formatCompactEpisodeTag(playingMedia.show, nextNextEp.seasonNumber || 1, nextNextEp.episodeNumber)} "${nextNextEp.title}"`,
                        episodeSubtitle: `${formatCompactEpisodeTag(playingMedia.show, nextNextEp.seasonNumber || 1, nextNextEp.episodeNumber)} "${nextNextEp.title}"`,
                        previewThumbnailUrl: nextNextEp.thumbnailUrl,
                        startTime: nextNextEp.startTime,
                        endTime: nextNextEp.endTime,
                        playerBgImageUrl: nextNextEp.playerBgImageUrl || playingMedia.show.backdropUrl,
                        seasonNumber: nextNextEp.seasonNumber,
                        episodeNumber: nextNextEp.episodeNumber,
                        episodeId: nextNextEp.id
                      }
                    : null
                });
              }
            }}
            onClose={handleCloseFullPlayer}
          />
        ) : (() => {
          const activeShow = playingMedia.show;
          const matchedEp =
            !playingMedia.isTrailer && activeShow.seasons
              ? activeShow.seasons
                  .find((s) => s.seasonNumber === (playingMedia.seasonNumber || activeShow.seasons?.[0]?.seasonNumber || 1))
                  ?.episodes.find(
                    (e) =>
                      (playingMedia.episodeId && e.id === playingMedia.episodeId) ||
                      (playingMedia.episodeNumber !== undefined && e.episodeNumber === playingMedia.episodeNumber)
                  )
              : undefined;
          const resolvedMoreInfoBackdrop = isMobile
            ? activeShow.mobileMoreInfoBackdropUrl || activeShow.moreInfoBackdropUrl || activeShow.backdropUrl
            : activeShow.moreInfoBackdropUrl || activeShow.backdropUrl;
          const isMovieStream = !playingMedia.isTrailer && activeShow.type === 'movie';
          return (
          <CustomPlayer
            videoUrl={playingMedia.videoUrl}
            title={playingMedia.title}
            subtitle={playingMedia.subtitle}
            episodeSubtitle={playingMedia.episodeSubtitle}
            titleLogoUrl={playingMedia.titleLogoUrl}
            previewThumbnailUrl={playingMedia.previewThumbnailUrl}
            moreInfoBackdropUrl={resolvedMoreInfoBackdrop}
            skipLabel={!playingMedia.isTrailer ? (matchedEp?.skipLabel ?? (isMovieStream ? activeShow.movieSkipLabel : undefined)) : undefined}
            skipStartTime={!playingMedia.isTrailer ? (matchedEp?.skipStartTime ?? (isMovieStream ? activeShow.movieSkipStartTime : undefined)) : undefined}
            skipEndTime={!playingMedia.isTrailer ? (matchedEp?.skipEndTime ?? (isMovieStream ? activeShow.movieSkipEndTime : undefined)) : undefined}
            skipToTime={!playingMedia.isTrailer ? (matchedEp?.skipToTime ?? (isMovieStream ? activeShow.movieSkipToTime : undefined)) : undefined}
            nextEpisodeAppearTime={!playingMedia.isTrailer ? matchedEp?.nextEpisodeAppearTime : undefined}
            subtitleTracks={!playingMedia.isTrailer ? (matchedEp?.subtitles ?? (isMovieStream ? activeShow.movieSubtitles : undefined)) : undefined}
            autoPlay={true}
            initialCurrentTime={playingMedia.initialCurrentTime || 0}
            isFullscreenDesign={Boolean(adminSettings.mobileAutoFullscreenLandscapeEmbed && !playingMedia.isTrailer)}
            isSeries={!playingMedia.isTrailer && Boolean(playingMedia.show.seasons && playingMedia.show.seasons.length > 0)}
            seasons={!playingMedia.isTrailer ? playingMedia.show.seasons : undefined}
            currentSeasonNumber={playingMedia.seasonNumber}
            currentEpisodeNumber={playingMedia.episodeNumber}
            currentEpisodeId={playingMedia.episodeId}
            watchProgress={watchHistory[playingMedia.show.id]}
            onSelectEpisode={(seasonNum, ep) => {
              const show = playingMedia.show;
              const allSeasons = show.seasons || [];
              const targetSeason = allSeasons.find((s) => s.seasonNumber === seasonNum) || allSeasons[0];
              let nextEp: Episode | null = null;
              if (targetSeason) {
                const idx = targetSeason.episodes.findIndex((e) => e.id === ep.id || e.episodeNumber === ep.episodeNumber);
                if (idx >= 0 && idx < targetSeason.episodes.length - 1) {
                  nextEp = targetSeason.episodes[idx + 1];
                } else {
                  const sIdx = allSeasons.findIndex((s) => s.seasonNumber === targetSeason.seasonNumber);
                  if (sIdx >= 0 && sIdx < allSeasons.length - 1 && allSeasons[sIdx + 1].episodes.length > 0) {
                    nextEp = allSeasons[sIdx + 1].episodes[0];
                  }
                }
              }

              const epTag = formatCompactEpisodeTag(show, seasonNum, ep.episodeNumber);
              const epSub = `${epTag} "${ep.title}"`;
              if (!playingMedia.isTrailer) {
                recordWatchProgress(
                  show,
                  seasonNum,
                  ep.episodeNumber,
                  ep.title,
                  ep.videoUrl,
                  ep.videoSourceType || 'direct',
                  ep.thumbnailUrl || show.posterLandscapeUrl || show.backdropUrl,
                  ep.id
                );
              }

              const nextMedia = {
                ...playingMedia,
                videoUrl: ep.videoUrl,
                videoSourceType: ep.videoSourceType || ('direct' as VideoSourceType),
                subtitle: epSub,
                episodeSubtitle: epSub,
                previewThumbnailUrl: ep.thumbnailUrl || show.posterLandscapeUrl || show.backdropUrl,
                startTime: ep.startTime,
                endTime: ep.endTime,
                initialCurrentTime: parseTimeToSeconds(ep.startTime) || 0,
                playerBgImageUrl: ep.playerBgImageUrl || show.backdropUrl,
                seasonNumber: seasonNum,
                episodeNumber: ep.episodeNumber,
                episodeId: ep.id,
                episodeTitle: ep.title,
                hasNextEpisode: Boolean(nextEp),
                nextEpisodeInfo: nextEp
                  ? {
                      videoUrl: nextEp.videoUrl,
                      videoSourceType: nextEp.videoSourceType,
                      subtitle: `${formatCompactEpisodeTag(show, nextEp.seasonNumber || seasonNum, nextEp.episodeNumber)} "${nextEp.title}"`,
                      episodeSubtitle: `${formatCompactEpisodeTag(show, nextEp.seasonNumber || seasonNum, nextEp.episodeNumber)} "${nextEp.title}"`,
                      previewThumbnailUrl: nextEp.thumbnailUrl,
                      startTime: nextEp.startTime,
                      endTime: nextEp.endTime,
                      playerBgImageUrl: nextEp.playerBgImageUrl || show.backdropUrl,
                      seasonNumber: nextEp.seasonNumber || seasonNum,
                      episodeNumber: nextEp.episodeNumber,
                      episodeId: nextEp.id
                    }
                  : null
              };
              playingMediaRef.current = nextMedia;
              setPlayingMedia(nextMedia);
            }}
            onProgressUpdate={(cur, dur) => {
              if (playingMedia.isTrailer) return;
              const startSec = parseTimeToSeconds(playingMedia.startTime) || 0;
              const endSec = parseTimeToSeconds(playingMedia.endTime);
              const effectiveDur =
                endSec && endSec > startSec
                  ? endSec - startSec
                  : dur > startSec
                  ? dur - startSec
                  : dur;
              const effectiveCur =
                effectiveDur > 0 ? Math.min(effectiveDur, Math.max(0, cur - startSec)) : Math.max(0, cur - startSec);
              handleProgressUpdate(
                playingMedia.show,
                effectiveCur,
                effectiveDur,
                playingMedia.seasonNumber,
                playingMedia.episodeNumber,
                playingMedia.episodeTitle || playingMedia.subtitle,
                playingMedia.episodeId,
                playingMedia.videoUrl,
                playingMedia.videoSourceType,
                playingMedia.isTrailer,
                cur
              );
            }}
            onClose={handleCloseFullPlayer}
          />
          );
        })()
      )}

      {/* Mobile Real-Time Search Modal */}
      <MobileSearchModal
        isOpen={isMobileSearchOpen}
        onClose={() => {
          setIsMobileSearchOpen(false);
          setSearchQuery('');
          pushRoute('/');
        }}
        shows={shows}
        categories={categoriesList}
        managedGenres={adminSettings.managedGenres}
        watchlist={watchlist}
        onToggleWatchlist={handleToggleWatchlist}
        initialQuery={searchQuery}
        onQueryChange={(q) => {
          setSearchQuery(q);
          if (q.trim()) {
            pushRoute(`/search?q=${encodeURIComponent(q.trim())}`, true);
          } else {
            pushRoute('/search', true);
          }
        }}
        onOpenDetails={(s) => {
          setIsMobileSearchOpen(false);
          handleOpenDetails(s, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' });
        }}
        onPlayShow={(s) => {
          setIsMobileSearchOpen(false);
          handlePlayShow(s);
        }}
        onOpenPosterActionSheet={(s) => setActionSheetShow(s)}
        onSelectGenre={(genre) => {
          setIsMobileSearchOpen(false);
          setSearchQuery('');
          handleSelectGenreFromFeed(genre);
        }}
        adminSettings={adminSettings}
        onNavigateInternal={handleNavigateInternalUrl}
      />

      {/* Mobile Profile & My List Modal */}
      <MobileProfileModal
        isOpen={isMobileProfileOpen}
        onClose={() => {
          setIsMobileProfileOpen(false);
          pushRoute('/');
        }}
        shows={shows}
        adminSettings={adminSettings}
        platformName={adminSettings.platformName}
        userName={userName}
        userAvatar={userAvatar}
        googlePhotoUrl={googlePhotoUrl}
        watchHistory={watchHistory}
        onOpenPosterActionSheet={(s) => setActionSheetShow(s)}
        watchlistShows={watchlistShows}
        continueWatchingShows={continueWatchingShows}
        likedShows={likedShows}
        onToggleLike={handleToggleLike}
        onRemoveFromWatchlist={handleToggleWatchlist}
        onRemoveFromContinueWatching={handleRemoveFromWatchHistory}
        onClearWatchlist={handleClearWatchlist}
        onClearWatchHistory={handleClearWatchHistory}
        onOpenDetails={(s) => {
          setIsMobileProfileOpen(false);
          handleOpenDetails(s, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' });
        }}
        onPlayShow={(s) => {
          setIsMobileProfileOpen(false);
          handlePlayShow(s);
        }}
        notifications={notifications}
        onUpdateNotifications={setNotifications}
        onOpenShowById={(showId) => {
          setIsMobileProfileOpen(false);
          const found = shows.find((s) => s.id === showId);
          if (found) handleOpenDetails(found, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' });
        }}
        onOpenAccountModal={() => {
          setIsMobileProfileOpen(false);
          setIsAccountModalOpen(true);
          pushRoute('/account');
        }}
        onOpenAppSettings={() => {
          setIsMobileProfileOpen(false);
          setIsAppSettingsModalOpen(true);
          pushRoute('/settings');
        }}
        onRequestContent={() => {
          setIsRequestContentModalOpen(true);
        }}
        onOpenDownloadModal={() => {
          setIsMobileProfileOpen(false);
          setIsDownloadModalOpen(true);
        }}
        onOpenAdminPanel={() => {
          setIsMobileProfileOpen(false);
          setIsAdminPanelOpen(true);
        }}
        onToggleAuth={handleSignOut}
        onOpenCreateAccount={() => {
          setIsMobileProfileOpen(false);
          openLoginPage('create');
        }}
        isLoggedIn={isLoggedIn}
        onSelectAvatar={(avatarUrl) => {
          setUserAvatar(avatarUrl);
          try {
            localStorage.setItem('cineflix_user_avatar', avatarUrl);
          } catch {}
          if (isLoggedInRef.current) {
            queueProfileDelta({ avatarUrl });
            void flushDirtyDeltasToCloud();
          }
        }}
        onUpdateUserName={(name) => {
          setUserName(name);
          try {
            localStorage.setItem('cineflix_user_name', name);
          } catch {}
          if (isLoggedInRef.current) {
            queueProfileDelta({ displayName: name });
            void flushDirtyDeltasToCloud();
            if (auth.currentUser) {
              void syncUserDirectoryToFirestore({
                uid: auth.currentUser.uid,
                name,
                email: userEmail,
                phone: userWhatsappRef.current,
                handle: userHandleRef.current,
              });
            }
          }
        }}
        userHandle={userHandle}
        userEmail={userEmail}
        userWhatsapp={userWhatsapp}
        onUpdateUserHandle={(handle) => {
          setUserHandle(handle);
          try {
            localStorage.setItem('cineflix_user_handle', handle);
          } catch {}
          if (isLoggedInRef.current) {
            queueProfileDelta({ handle });
            void flushDirtyDeltasToCloud();
            if (auth.currentUser) {
              void syncUserDirectoryToFirestore({
                uid: auth.currentUser.uid,
                name: userNameRef.current,
                email: userEmail,
                phone: userWhatsappRef.current,
                handle,
              });
            }
          }
        }}
        onUpdateUserEmail={(email) => {
          setUserEmail(email);
          try {
            localStorage.setItem('cineflix_user_email', email);
          } catch {}
          if (isLoggedInRef.current) {
            queueProfileDelta({ email });
            void flushDirtyDeltasToCloud();
            if (auth.currentUser) {
              void syncUserDirectoryToFirestore({
                uid: auth.currentUser.uid,
                name: userNameRef.current,
                email,
                phone: userWhatsappRef.current,
                handle: userHandleRef.current,
              });
            }
          }
        }}
        onUpdateUserWhatsapp={(whatsapp) => {
          setUserWhatsapp(whatsapp);
          try {
            localStorage.setItem('cineflix_user_whatsapp', whatsapp);
          } catch {}
          if (isLoggedInRef.current) {
            queueProfileDelta({ whatsapp });
            void flushDirtyDeltasToCloud();
            if (auth.currentUser) {
              void syncUserDirectoryToFirestore({
                uid: auth.currentUser.uid,
                name: userNameRef.current,
                email: userEmail,
                phone: whatsapp,
                handle: userHandleRef.current,
              });
            }
          }
        }}
        onDeleteAccount={handleDeleteAccount}
        onProfileEditOpenChange={setIsMobileProfileEditOpen}
      />

      {/* Mobile Poster Holding Action Sheet */}
      <MobilePosterActionSheet
        show={actionSheetShow}
        isOpen={Boolean(actionSheetShow)}
        onClose={() => setActionSheetShow(null)}
        isInWatchlist={actionSheetShow ? watchlist.includes(actionSheetShow.id) : false}
        onToggleWatchlist={handleToggleWatchlist}
        onPlayShow={(s) => handlePlayShow(s)}
        onWatchTrailer={(s) => {
          handleOpenDetails(s, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' });
        }}
        onOpenDetails={(s) => handleOpenDetails(s, 'trailer', 'main', undefined, undefined, { sourceFeedType: 'other' })}
        watchProgress={actionSheetShow ? watchHistory[actionSheetShow.id] : undefined}
        onRestartShow={(s) => {
          try {
            const saved = localStorage.getItem('cineflix_watch_progress');
            if (saved) {
              const parsed = JSON.parse(saved);
              delete parsed[s.id];
              localStorage.setItem('cineflix_watch_progress', JSON.stringify(parsed));
              setWatchHistory((prev) => {
                const next = { ...prev };
                delete next[s.id];
                return next;
              });
            }
          } catch {}
          handlePlayShow(s);
        }}
        onDownload={() => {
          setIsDownloadModalOpen(true);
        }}
        onShare={(s) => {
          setMobileTop10ShareShow(s);
        }}
        onRemoveFromContinueWatching={(sId) => {
          handleRemoveFromWatchHistory(sId);
        }}
      />

      {/* Mobile Floating / Bottom-Fixed Navigation Bar (transforms into vertical left sidebar across all pages in landscape orientation) */}
      {isMobile && !isTablet && !actionSheetShow && !isMobileSeasonPickerOpen && !isMobileProfileEditOpen && !isMobileInfoSheetOpen && !playingMedia && !isHamburgerDrawerOpen && !isLoginPageOpen && (
        <MobileBottomNav
          activeTab={
            isMobileSearchOpen
              ? 'search'
              : isMobileProfileOpen || isAppSettingsModalOpen || isAccountModalOpen
              ? 'profile'
              : 'home'
          }
          onSelectTab={handleMobileSelectTab}
          onTripleTapHome={handleTripleTapHome}
          onOpenNotifications={() => setIsNotificationOpen((prev) => !prev)}
          showNotifications={adminSettings.showMobileNotifications !== false}
          hasUnreadNotifications={hasUnseenNotifications(notifications)}
          userAvatar={userAvatar}
          platformName={platformName}
          platformIconUrl={adminSettings.platformIconUrl}
          customLogoUrl={adminSettings.customLogoUrl}
          useCustomLogo={adminSettings.useCustomLogo}
          navbarStyle={adminSettings.mobileNavbarStyle || 'floating'}
          navbarTheme={adminSettings.mobileNavbarTheme || 'solid'}
          transparentBlurNavbar={isMobileTransparentBlurOn}
          showLabels={adminSettings.mobileNavbarShowLabels !== false}
          isHiddenBehindLock={isOverlayLockActive && !isUnlockGlidingActive}
          hideProfileAvatar={isOverlayLockActive}
          isOffline={isOffline}
          isLoggedIn={isLoggedIn}
        />
      )}

      {/* Mobile Hamburger Drawer: translucent dark overlay without blur matching reference (Image 2) */}
      {isHamburgerDrawerOpen && (
        <div className="fixed inset-0 z-[200] bg-black/75 backdrop-blur-none animate-in fade-in duration-150 flex flex-col select-none">
          {/* Top Bar of Drawer: EXACT height and pixel coordinates as closed state so logo and icon do not move */}
          <div className="w-full px-4 md:px-8 xl:px-12 py-3.5 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-4">
              <button
                onClick={() => setIsHamburgerDrawerOpen(false)}
                className="p-1.5 -ml-1.5 text-white hover:text-white/80 active:scale-90 transition-transform cursor-pointer"
                aria-label="Close menu"
              >
                <X className="w-6 h-6 text-white" />
              </button>

              <button
                onClick={() => {
                  setIsHamburgerDrawerOpen(false);
                  handleGoHome();
                }}
                className="flex items-center gap-1 group cursor-pointer text-left shrink-0 max-w-[95px] sm:max-w-[110px] md:max-w-[125px]"
                aria-label="Dizi Home"
              >
                {adminSettings.customLogoUrl ? (
                  <img
                    src={adminSettings.customLogoUrl}
                    alt={adminSettings.platformName || 'Platform'}
                    referrerPolicy="no-referrer"
                    className="h-6.5 sm:h-7.5 md:h-8.5 w-auto max-w-[92px] sm:max-w-[108px] md:max-w-[120px] object-contain"
                  />
                ) : (
                  <DiziLogo variant="red" size="md" className="max-w-[92px] sm:max-w-[108px] md:max-w-[120px] h-7 sm:h-[32px] md:h-[35px]" />
                )}
              </button>
            </div>

            {/* Right: notifications if not on share direct page */}
            {!(sharedTitleShow && !isMobile) && (
              <div className="flex items-center gap-3">
                <button
                  onClick={() => {
                    setIsHamburgerDrawerOpen(false);
                    setIsNotificationOpen(true);
                  }}
                  className="relative p-1 text-white hover:text-white/80 active:scale-90 transition-transform cursor-pointer"
                  aria-label="Notifications"
                >
                  <Bell className="w-5.5 h-5.5 text-white" />
                  {hasUnseenNotifications(notifications) && (
                    <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-red-600" />
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Drawer Links: Home, Series, Movies, Top 10 Movies, Top 10 Series, My List, Continue Watching (NO genres) */}
          <div className="flex-1 overflow-y-auto no-scrollbar px-6 py-6 space-y-6">
            <button
              onClick={() => {
                setIsHamburgerDrawerOpen(false);
                setSharedTitleShow(null);
                handleGoHome();
              }}
              className="block w-full text-left text-xl font-bold text-white hover:text-white/80 cursor-pointer active:translate-x-1 transition-transform"
            >
              Home
            </button>

            <button
              onClick={() => {
                setIsHamburgerDrawerOpen(false);
                setSharedTitleShow(null);
                handleSelectPage('series');
              }}
              className="block w-full text-left text-xl font-bold text-white hover:text-white/80 cursor-pointer active:translate-x-1 transition-transform"
            >
              Series
            </button>

            <button
              onClick={() => {
                setIsHamburgerDrawerOpen(false);
                setSharedTitleShow(null);
                handleSelectPage('movies');
              }}
              className="block w-full text-left text-xl font-bold text-white hover:text-white/80 cursor-pointer active:translate-x-1 transition-transform"
            >
              Movies
            </button>

            <button
              onClick={() => {
                setIsHamburgerDrawerOpen(false);
                setSharedTitleShow(null);
                handleSelectPage('categories');
              }}
              className="block w-full text-left text-xl font-bold text-white hover:text-white/80 cursor-pointer active:translate-x-1 transition-transform"
            >
              Categories
            </button>

            {/* Top 10 Lists: omitted on share direct page per user request ("don't add top 10 list there") */}
            {!(sharedTitleShow && !isMobile) && (
              <>
                <button
                  onClick={() => {
                    setIsHamburgerDrawerOpen(false);
                    setTop10AccessSource('direct');
                    setDrawerDedicatedView('top_10_movies');
                    pushRoute('/top10/movies');
                  }}
                  className="block w-full text-left text-xl font-bold text-white hover:text-white/80 cursor-pointer active:translate-x-1 transition-transform"
                >
                  Top 10 Movies
                </button>

                <button
                  onClick={() => {
                    setIsHamburgerDrawerOpen(false);
                    setTop10AccessSource('direct');
                    setDrawerDedicatedView('top_10_series');
                    pushRoute('/top10/series');
                  }}
                  className="block w-full text-left text-xl font-bold text-white hover:text-white/80 cursor-pointer active:translate-x-1 transition-transform"
                >
                  Top 10 Series
                </button>
              </>
            )}

            <button
              onClick={() => {
                setIsHamburgerDrawerOpen(false);
                setDrawerDedicatedView('vertical_my_list');
                pushRoute('/mylist/saved');
              }}
              className="block w-full text-left text-xl font-bold text-white hover:text-white/80 cursor-pointer active:translate-x-1 transition-transform"
            >
              My List
            </button>

            <button
              onClick={() => {
                setIsHamburgerDrawerOpen(false);
                handleSelectPage('watchlist');
              }}
              className="block w-full text-left text-xl font-bold text-white hover:text-white/80 cursor-pointer active:translate-x-1 transition-transform"
            >
              Keep Watching
            </button>
          </div>

          {/* Profile Section moved to bottom left with avatar and user name */}
          <div
            onClick={() => {
              setIsHamburgerDrawerOpen(false);
              setIsMobileProfileOpen(true);
              pushRoute('/profile');
            }}
            className="mt-auto px-6 py-5 border-t border-white/10 flex items-center gap-3.5 cursor-pointer active:bg-white/5 transition-colors select-none shrink-0"
          >
            <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 bg-transparent flex items-center justify-center">
              <FallbackAvatarImg
                src={userAvatar}
                isLoggedIn={isLoggedIn}
                alt="Profile"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="flex flex-col text-left min-w-0">
              <span className="text-white font-bold text-base truncate">{userName || 'Guest'}</span>
              <span className="text-xs text-zinc-400">Switch / Edit Profile</span>
            </div>
          </div>
        </div>
      )}

      {/* Dedicated Full-Screen Notifications Page (Keeps MobileBottomNav visible + app ChevronLeft back button) */}
      {isNotificationOpen && (
        <div
          className={`fixed inset-0 ${isMobileLandscape ? 'left-14' : ''} z-[110] bg-black text-white flex flex-col overflow-hidden animate-in fade-in duration-150`}
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
        >
          {/* Top Header */}
          <div className="h-14 px-4 flex items-center gap-2.5 shrink-0 bg-black">
            <button
              type="button"
              onClick={() => setIsNotificationOpen(false)}
              className="p-1 -ml-1.5 text-white hover:text-white/80 active:scale-90 transition-transform cursor-pointer shrink-0"
              aria-label="Back"
            >
              <ChevronLeft className="w-7 h-7 text-white stroke-[2.2]" />
            </button>
            <h1 className="text-[20px] font-bold text-white tracking-tight">Notifications</h1>
          </div>

          {/* Scrollable Notifications List (hidden scrollbar, clears MobileBottomNav) */}
          <div
            className="flex-1 overflow-y-auto no-scrollbar px-4 pt-2 space-y-4"
            style={{
              paddingBottom: isMobileLandscape
                ? '28px'
                : 'calc(max(env(safe-area-inset-bottom), 16px) + 84px)'
            }}
          >
            {notifications.length === 0 ? (
              <div className="py-20 text-center space-y-2">
                <Bell className="w-10 h-10 text-zinc-500 mx-auto opacity-60" />
                <p className="text-sm font-semibold text-white">No notifications yet</p>
                <p className="text-xs text-zinc-400">
                  New arrivals, episodes, and updates will appear here.
                </p>
              </div>
            ) : (
              notifications.map((notif) => {
                const isCollectionCard = Boolean(
                  notif.isCollection ||
                  !notif.showId ||
                  /suggestions|top picks|recommended|curated|collection/i.test(notif.title)
                );
                return (
                  <div
                    key={notif.id}
                    onClick={() => {
                      const updated = markNotificationsSeen(notifications).map((n) =>
                        n.id === notif.id ? { ...n, unread: false } : n
                      );
                      setNotifications(updated);
                      setIsNotificationOpen(false);
                      if (notif.showId) {
                        const found = shows.find((s) => s.id === notif.showId);
                        if (found) {
                          handleOpenDetails(found, 'trailer', 'main', undefined, undefined, {
                            sourceFeedType: 'other'
                          });
                        }
                      }
                    }}
                    className="flex items-center gap-3.5 cursor-pointer active:opacity-80 transition-opacity"
                  >
                    <div className={`relative shrink-0 ${isCollectionCard ? 'pr-[5px] pb-[5px]' : ''}`}>
                      {isCollectionCard && (
                        <>
                          <div className="absolute right-0 bottom-0 left-[5px] top-[5px] rounded-[6px] bg-white/[0.22]" />
                          <div className="absolute right-[2.5px] bottom-[2.5px] left-[2.5px] top-[2.5px] rounded-[6px] bg-white/[0.38]" />
                        </>
                      )}
                      <div className="relative z-10 w-[116px] sm:w-[132px] aspect-video rounded-[6px] overflow-hidden bg-zinc-900">
                        {notif.thumbnailUrl ? (
                          <img
                            src={notif.thumbnailUrl}
                            alt={notif.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-zinc-900 text-zinc-500">
                            <Bell className="w-5 h-5" />
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex-1 min-w-0">
                      <h4 className="text-[15.5px] font-bold text-white leading-snug line-clamp-2">
                        {notif.title}
                      </h4>
                      <p className="text-[13.5px] text-zinc-400 leading-snug line-clamp-2 mt-0.5">
                        {notif.description}
                      </p>
                      <span className="text-[12px] text-zinc-500 mt-1 block">
                        {notif.timeAgo}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Mobile Top 10 List & Action Sheet Share Popout */}
      {mobileTop10ShareShow && (
        <ShareModal
          show={shows.find((s) => s.id === mobileTop10ShareShow.id) || mobileTop10ShareShow}
          isOpen={true}
          onClose={() => setMobileTop10ShareShow(null)}
          platformName={platformName}
          shareStyle={adminSettings.shareStyle || 'classic'}
        />
      )}

      {/* Universal Top-Layer Custom Pointer Tooltip */}
      <GlobalTooltip />

      {/* Narrow Dismissible Ad Bar (Mutually exclusive with Alert Banner; never shown on Episode page) */}
      {isNarrowAdBarActive && (
        <NarrowAdBar
          imageUrl={adminSettings.narrowAdBarImageUrl}
          logoImageUrl={adminSettings.narrowAdBarLogoImageUrl}
          title={adminSettings.narrowAdBarTitle}
          subtitle={adminSettings.narrowAdBarSubtitle}
          buttonText={adminSettings.narrowAdBarButtonText}
          buttonUrl={adminSettings.narrowAdBarButtonUrl}
          placement={adminSettings.narrowAdBarPlacement || 'bottom_floating'}
          badgePosition={adminSettings.narrowAdBarBadgePosition || 'top_left'}
          textPosition={adminSettings.narrowAdBarTextPosition || 'left'}
          buttonPosition={adminSettings.narrowAdBarButtonPosition || 'right'}
          showCloseButton={adminSettings.narrowAdBarShowCloseButton !== false}
          isMobile={isMobile && !isTablet}
          onDismiss={() => setIsNarrowAdBarDismissed(true)}
          onNavigateInternal={handleNavigateInternalUrl}
        />
      )}

      {/* Profile Lock & Post-Auth Avatar Transition Screen (4-digit PIN or centered avatar loading -> navbar glide) */}
      {isOverlayLockActive && !isLoginPageOpen && (
        <ProfileLockScreen
          userAvatar={userAvatar}
          userName={userName}
          userEmail={userEmail}
          platformName={platformName}
          customLogoUrl={adminSettings.customLogoUrl}
          postAuthMode={postAuthSplash.active ? postAuthSplash.mode : undefined}
          isAvatarReady={postAuthSplash.active ? postAuthSplash.avatarReady : true}
          onUnlockGlideStart={() => setIsUnlockGlidingActive(true)}
          onPostAuthGlideComplete={() => {
            setIsUnlockGlidingActive(false);
            postAuthSplashActiveRef.current = false;
            setPostAuthSplash({ active: false, mode: 'loading', avatarReady: false });
          }}
          onUnlockSuccess={() => {
            setIsUnlockGlidingActive(false);
            setIsProfileLocked(false);
            postAuthSplashActiveRef.current = false;
            setPostAuthSplash({ active: false, mode: 'loading', avatarReady: false });
            markProfilePinUnlockedForUid(firebaseUid || auth.currentUser?.uid || localStorage.getItem(LAST_AUTH_UID_KEY));
          }}
          onResetLock={() => {
            setIsUnlockGlidingActive(false);
            setIsProfileLocked(false);
            postAuthSplashActiveRef.current = false;
            setPostAuthSplash({ active: false, mode: 'loading', avatarReady: false });
          }}
          onSignOut={handleSignOut}
        />
      )}

      {/* Standalone Mobile PWA Exit Confirmation Dialog */}
      {isPwaExitConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Leave App Confirmation"
          onClick={() => {
            isPwaExitConfirmOpenRef.current = false;
            setIsPwaExitConfirmOpen(false);
            armPwaExitSentinel(true);
          }}
          className="fixed inset-0 z-[340] bg-black/75 flex items-center justify-center px-6 select-none animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[320px] rounded-2xl bg-[#16171d] border border-white/10 p-5 shadow-2xl text-white"
          >
            <h3 className="text-[17px] font-bold tracking-tight text-white">
              Leave {platformName}?
            </h3>
            <p className="mt-1.5 text-[13px] text-zinc-400 leading-relaxed">
              Are you sure you want to leave and close the app?
            </p>
            <div className="mt-5 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  isPwaExitConfirmOpenRef.current = false;
                  setIsPwaExitConfirmOpen(false);
                  armPwaExitSentinel(true);
                }}
                className="flex-1 h-10 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-semibold text-white active:scale-[0.98] transition-all cursor-pointer"
              >
                Stay
              </button>
              <button
                type="button"
                onClick={() => {
                  bypassPwaExitRef.current = true;
                  isPwaExitConfirmOpenRef.current = false;
                  setIsPwaExitConfirmOpen(false);
                  try {
                    window.close();
                  } catch {}
                  try {
                    const nav = (window as unknown as {
                      navigation?: { currentEntry?: { index?: number } };
                    }).navigation;
                    const curIdx = nav?.currentEntry?.index;
                    if (typeof curIdx === 'number' && curIdx > 0) {
                      window.history.go(-curIdx);
                      window.setTimeout(() => {
                        try {
                          window.history.back();
                        } catch {}
                      }, 40);
                    } else {
                      window.history.back();
                    }
                  } catch {
                    try {
                      window.history.back();
                    } catch {}
                  }
                }}
                className="flex-1 h-10 rounded-xl bg-white text-black hover:bg-zinc-200 text-sm font-bold active:scale-[0.98] transition-all cursor-pointer"
              >
                Leave
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Global Alert Poster Announcement Modal (Prime style) */}
      {isAlertPosterActive && (
          <AlertPosterModal
            isOpen={true}
            imageUrl={adminSettings.alertPosterImageUrl}
            videoUrl={adminSettings.alertPosterVideoUrl}
            isAd={Boolean(adminSettings.alertPosterIsAd)}
            adSkipDelaySeconds={adminSettings.alertPosterAdSkipDelaySeconds ?? 5}
            adRequireFullWatch={Boolean(adminSettings.alertPosterAdRequireFullWatch)}
            title={adminSettings.alertPosterTitle}
            subtitle={adminSettings.alertPosterSubtitle}
            buttonText={adminSettings.alertPosterButtonText}
            buttonAction={adminSettings.alertPosterButtonAction || 'close'}
            buttonUrl={adminSettings.alertPosterButtonUrl}
            onClose={() => {
              setIsAlertPosterDismissed(true);
              try {
                sessionStorage.setItem('dizi_alert_poster_dismissed', 'true');
              } catch {}
              if (alertActionTriggeredRef.current) {
                alertActionTriggeredRef.current = false;
                return;
              }
              setAlertDismissCount((prev) => {
                const next = prev + 1;
                try {
                  localStorage.setItem('dizi_alert_dismiss_count', String(next));
                } catch {}
                return next;
              });
            }}
            onActionTriggered={() => {
              alertActionTriggeredRef.current = true;
              setAlertActionCount((prev) => {
                const next = prev + 1;
                try {
                  sessionStorage.setItem('dizi_alert_poster_dismissed', 'true');
                  localStorage.setItem('dizi_alert_action_count', String(next));
                } catch {}
                return next;
              });
            }}
            onOpenLogin={() => openLoginPage('login')}
            onNavigateInternal={(path) => {
              pushRoute(path);
              window.dispatchEvent(new PopStateEvent('popstate'));
            }}
          />
        )}

      {/* Smooth Post-Login Logo Glide Overlay (transitions centered Login logo into destination Navbar logo; never runs on PIN lock) */}
      {loginLogoGlide && !isOverlayLockActive && (
        <div
          className="fixed z-[320] pointer-events-none flex items-center justify-center"
          style={{
            left: `${loginLogoGlide.startLeft}px`,
            top: `${loginLogoGlide.startTop}px`,
            width: `${loginLogoGlide.startWidth}px`,
            height: `${loginLogoGlide.startHeight}px`,
            transformOrigin: 'center center',
            transform: loginLogoGlide.active
              ? `translate3d(${loginLogoGlide.dx}px, ${loginLogoGlide.dy}px, 0) scale(${loginLogoGlide.targetScale})`
              : 'translate3d(0, 0, 0) scale(1)',
            opacity: loginLogoGlide.active ? 0 : 1,
            transition:
              'transform 520ms cubic-bezier(0.22, 1, 0.36, 1), opacity 190ms ease-out 380ms',
            willChange: 'transform, opacity'
          }}
        >
          {adminSettings.useCustomLogo && adminSettings.customLogoUrl ? (
            <img
              src={adminSettings.customLogoUrl}
              alt={platformName}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain drop-shadow-[0_4px_18px_rgba(0,0,0,0.65)]"
            />
          ) : (
            <DiziLogo variant="red" size="lg" className="w-full h-full" />
          )}
        </div>
      )}
    </div>
  );
}
