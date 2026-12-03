import { getFreshIdToken } from '../firebase';
import type { Show } from '../types';
import type {
  EpisodeProgressItem,
  WatchProgressItem,
} from '../utils/watchProgress';

export const SYNC_QUEUE_KEY = 'dizi_sync_queue_v1';
export const PENDING_GUEST_MERGE_KEY = 'dizi_pending_guest_merge_v1';
export const TOP10_CACHE_KEY = 'dizi_top10_cache_v1';
export const CATALOG_VERSION_KEY = 'dizi_catalog_version_v1';
export const LAST_AUTH_UID_KEY = 'dizi_last_auth_uid_v1';

export const LOCAL_PROGRESS_CHECKPOINT_MS = 5_000; // Save playback progress to localStorage every 5 seconds
export const CLOUD_SYNC_FLUSH_MS = 60_000; // Flush dirty deltas to Cloudflare D1 every 60 seconds
export const TOP10_CLIENT_TTL_MS = 15 * 60 * 1000; // Cache real watch-time Top 10 for 15 minutes

export interface EpisodeProgressDelta {
  showId: string;
  episodeKey: string;
  showTitle?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeId?: string;
  episodeTitle?: string;
  videoUrl?: string;
  videoSourceType?: string;
  thumbnailUrl?: string;
  currentTime: number;
  rawVideoTime?: number;
  duration: number;
  progressPercent: number;
  completed?: boolean;
  isNextEpisodePrompt?: boolean;
  watchedSecondsDelta: number;
  updatedAt: number;
}

export interface ProfilePatch {
  email?: string;
  displayName?: string;
  handle?: string;
  gender?: string;
  avatarUrl?: string;
  whatsapp?: string;
  profileLockEnabled?: boolean;
  profileLockHash?: string | null;
}

export interface DirtySyncQueue {
  progress: Record<string, EpisodeProgressDelta>; // keyed by `${showId}::${episodeKey}`
  watchlistAdd: string[];
  watchlistRemove: string[];
  likesAdd: string[];
  likesRemove: string[];
  profilePatch: ProfilePatch | null;
}

export interface GuestSnapshot {
  capturedAt: number;
  watchHistory: Record<string, WatchProgressItem>;
  watchlist: string[];
  likes: string[];
  profile: ProfilePatch;
}

export interface HydratedCloudState {
  uid: string;
  profile: {
    email: string;
    displayName: string;
    handle: string;
    gender?: string;
    avatarUrl: string;
    whatsapp: string;
    profileLockEnabled: boolean;
    hasProfilePin: boolean;
    createdAt: number;
  };
  progressRows: EpisodeProgressDelta[];
  watchlist: string[];
  likes: string[];
  serverTime: number;
}

export interface Top10RankingEntry {
  showId: string;
  totalWatchedSeconds: number;
  recent24hWatchedSeconds: number;
  uniqueViewers: number;
}

export interface Top10Response {
  allTime: Top10RankingEntry[];
  trending24h: Top10RankingEntry[];
  generatedAt: number;
}

export type CatalogSliceName = 'shows' | 'feeds' | 'categories' | 'notifications' | 'settings';

export interface CatalogBundleResponse {
  version: number;
  updatedAt: number;
  slices: Partial<Record<CatalogSliceName, unknown>>;
}

function getApiBaseUrl(): string {
  const configured = ((import.meta as any)?.env?.VITE_API_BASE_URL || '').trim();
  return configured ? configured.replace(/\/$/, '') : '';
}

function apiUrl(path: string): string {
  return `${getApiBaseUrl()}${path}`;
}

function createEmptyQueue(): DirtySyncQueue {
  return {
    progress: {},
    watchlistAdd: [],
    watchlistRemove: [],
    likesAdd: [],
    likesRemove: [],
    profilePatch: null,
  };
}

export function loadDirtyQueue(): DirtySyncQueue {
  try {
    const raw = localStorage.getItem(SYNC_QUEUE_KEY);
    if (!raw) return createEmptyQueue();
    const parsed = JSON.parse(raw) as Partial<DirtySyncQueue>;
    return {
      progress: parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {},
      watchlistAdd: Array.isArray(parsed.watchlistAdd) ? parsed.watchlistAdd : [],
      watchlistRemove: Array.isArray(parsed.watchlistRemove) ? parsed.watchlistRemove : [],
      likesAdd: Array.isArray(parsed.likesAdd) ? parsed.likesAdd : [],
      likesRemove: Array.isArray(parsed.likesRemove) ? parsed.likesRemove : [],
      profilePatch:
        parsed.profilePatch && typeof parsed.profilePatch === 'object' ? parsed.profilePatch : null,
    };
  } catch {
    return createEmptyQueue();
  }
}

export function saveDirtyQueue(queue: DirtySyncQueue): void {
  try {
    localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearDirtyQueue(): void {
  try {
    localStorage.removeItem(SYNC_QUEUE_KEY);
  } catch {}
}

export function hasDirtyChanges(queue: DirtySyncQueue): boolean {
  return (
    Object.keys(queue.progress).length > 0 ||
    queue.watchlistAdd.length > 0 ||
    queue.watchlistRemove.length > 0 ||
    queue.likesAdd.length > 0 ||
    queue.likesRemove.length > 0 ||
    Boolean(queue.profilePatch && Object.keys(queue.profilePatch).length > 0)
  );
}

// Track last playback position per episode so we calculate real watchedSecondsDelta cleanly
const lastPlaybackTickMap = new Map<string, { currentTime: number; wallTime: number }>();
const lastLocalWriteTimeMap = new Map<string, number>();

export function shouldPersistLocalProgressCheckpoint(
  showId: string,
  episodeKey: string,
  forceImmediate = false
): boolean {
  const key = `${showId}::${episodeKey}`;
  const now = Date.now();
  if (forceImmediate) {
    lastLocalWriteTimeMap.set(key, now);
    return true;
  }
  const prev = lastLocalWriteTimeMap.get(key) || 0;
  if (now - prev >= LOCAL_PROGRESS_CHECKPOINT_MS) {
    lastLocalWriteTimeMap.set(key, now);
    return true;
  }
  return false;
}

/**
 * Computes real watched seconds elapsed since last tick (clamped so seeks/scrubs never inflate watch time)
 * and queues a compact per-episode delta for the 60-second Cloudflare D1 flush.
 */
export function queueEpisodeProgressDelta(
  delta: Omit<EpisodeProgressDelta, 'watchedSecondsDelta' | 'updatedAt'> & {
    updatedAt?: number;
  }
): void {
  const key = `${delta.showId}::${delta.episodeKey}`;
  const now = delta.updatedAt || Date.now();

  let watchedInc = 0;
  const prevTick = lastPlaybackTickMap.get(key);
  if (prevTick) {
    const mediaDiff = delta.currentTime - prevTick.currentTime;
    const wallDiffSec = (now - prevTick.wallTime) / 1000;
    // Only count genuine forward playback (ignore backward seeks, huge jumps, or paused heartbeats)
    if (mediaDiff > 0.25 && mediaDiff <= Math.max(20, wallDiffSec * 2.5 + 3)) {
      watchedInc = Math.min(mediaDiff, 65);
    }
  }
  lastPlaybackTickMap.set(key, { currentTime: delta.currentTime, wallTime: now });

  const queue = loadDirtyQueue();
  const existing = queue.progress[key];
  const accumulatedWatched = Math.min(180, (existing?.watchedSecondsDelta || 0) + watchedInc);

  queue.progress[key] = {
    ...existing,
    ...delta,
    watchedSecondsDelta: Math.round(accumulatedWatched * 100) / 100,
    updatedAt: now,
  };
  saveDirtyQueue(queue);
}

export function queueWatchlistDelta(showId: string, action: 'add' | 'remove'): void {
  const queue = loadDirtyQueue();
  const addSet = new Set(queue.watchlistAdd);
  const remSet = new Set(queue.watchlistRemove);
  if (action === 'add') {
    if (remSet.has(showId)) {
      remSet.delete(showId);
    } else {
      addSet.add(showId);
    }
  } else {
    if (addSet.has(showId)) {
      addSet.delete(showId);
    } else {
      remSet.add(showId);
    }
  }
  queue.watchlistAdd = Array.from(addSet);
  queue.watchlistRemove = Array.from(remSet);
  saveDirtyQueue(queue);
}

export function queueLikeDelta(showId: string, action: 'add' | 'remove'): void {
  const queue = loadDirtyQueue();
  const addSet = new Set(queue.likesAdd);
  const remSet = new Set(queue.likesRemove);
  if (action === 'add') {
    if (remSet.has(showId)) {
      remSet.delete(showId);
    } else {
      addSet.add(showId);
    }
  } else {
    if (addSet.has(showId)) {
      addSet.delete(showId);
    } else {
      remSet.add(showId);
    }
  }
  queue.likesAdd = Array.from(addSet);
  queue.likesRemove = Array.from(remSet);
  saveDirtyQueue(queue);
}

export function queueProfileDelta(patch: ProfilePatch): void {
  const queue = loadDirtyQueue();
  queue.profilePatch = {
    ...(queue.profilePatch || {}),
    ...patch,
  };
  saveDirtyQueue(queue);
}

let isFlushingDeltas = false;

/**
 * Flushes only changed deltas to `/api/user/sync`.
 * Keeps unsent changes intact if the request fails or the user is offline.
 */
export async function flushDirtyDeltasToCloud(options?: {
  keepalive?: boolean;
}): Promise<boolean> {
  if (isFlushingDeltas && !options?.keepalive) return false;
  const queue = loadDirtyQueue();
  if (!hasDirtyChanges(queue)) return true;

  const idToken = await getFreshIdToken(false);
  if (!idToken) return false;

  const snapshot: DirtySyncQueue = {
    progress: { ...queue.progress },
    watchlistAdd: [...queue.watchlistAdd],
    watchlistRemove: [...queue.watchlistRemove],
    likesAdd: [...queue.likesAdd],
    likesRemove: [...queue.likesRemove],
    profilePatch: queue.profilePatch ? { ...queue.profilePatch } : null,
  };

  isFlushingDeltas = true;
  try {
    const res = await fetch(apiUrl('/api/user/sync'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      keepalive: Boolean(options?.keepalive),
      body: JSON.stringify({
        progressDeltas: Object.values(snapshot.progress),
        watchlistAdd: snapshot.watchlistAdd,
        watchlistRemove: snapshot.watchlistRemove,
        likesAdd: snapshot.likesAdd,
        likesRemove: snapshot.likesRemove,
        profilePatch: snapshot.profilePatch || undefined,
      }),
    });

    if (!res.ok) return false;
    const data = (await res.json().catch(() => ({}))) as { synced?: boolean };
    if (!data?.synced) return false;

    // Remove ONLY the exact deltas that were successfully confirmed by the server
    const latest = loadDirtyQueue();
    for (const [key, flushedItem] of Object.entries(snapshot.progress)) {
      const currentItem = latest.progress[key];
      if (!currentItem) continue;
      if (currentItem.updatedAt <= flushedItem.updatedAt) {
        delete latest.progress[key];
      } else {
        // Newer tick occurred while request was in flight: subtract only the flushed watch seconds
        latest.progress[key] = {
          ...currentItem,
          watchedSecondsDelta: Math.max(
            0,
            Math.round((currentItem.watchedSecondsDelta - flushedItem.watchedSecondsDelta) * 100) /
              100
          ),
        };
      }
    }

    const flushedWatchAdd = new Set(snapshot.watchlistAdd);
    const flushedWatchRem = new Set(snapshot.watchlistRemove);
    const flushedLikeAdd = new Set(snapshot.likesAdd);
    const flushedLikeRem = new Set(snapshot.likesRemove);

    latest.watchlistAdd = latest.watchlistAdd.filter((id) => !flushedWatchAdd.has(id));
    latest.watchlistRemove = latest.watchlistRemove.filter((id) => !flushedWatchRem.has(id));
    latest.likesAdd = latest.likesAdd.filter((id) => !flushedLikeAdd.has(id));
    latest.likesRemove = latest.likesRemove.filter((id) => !flushedLikeRem.has(id));

    if (
      snapshot.profilePatch &&
      latest.profilePatch &&
      JSON.stringify(latest.profilePatch) === JSON.stringify(snapshot.profilePatch)
    ) {
      latest.profilePatch = null;
    }

    if (!hasDirtyChanges(latest)) {
      clearDirtyQueue();
    } else {
      saveDirtyQueue(latest);
    }
    return true;
  } catch {
    return false;
  } finally {
    isFlushingDeltas = false;
  }
}

// =========================================================================
// Guest Snapshot & Safe Non-Destructive Per-Episode Merge
// =========================================================================

export function flattenWatchHistoryToEpisodeRows(
  history: Record<string, WatchProgressItem>
): EpisodeProgressDelta[] {
  const rows: EpisodeProgressDelta[] = [];
  for (const [showId, showItem] of Object.entries(history || {})) {
    if (!showItem || !showId) continue;
    const epMap = showItem.episodesProgress || {};
    const epEntries = Object.entries(epMap);

    if (epEntries.length > 0) {
      for (const [epKey, ep] of epEntries) {
        if (!ep) continue;
        const isPrimary =
          epKey === showItem.episodeId ||
          (showItem.episodeNumber !== undefined &&
            ep.episodeNumber === showItem.episodeNumber &&
            (ep.seasonNumber || 1) === (showItem.seasonNumber || 1));
        rows.push({
          showId,
          episodeKey: epKey,
          showTitle: showItem.showTitle,
          seasonNumber: ep.seasonNumber ?? showItem.seasonNumber,
          episodeNumber: ep.episodeNumber ?? showItem.episodeNumber,
          episodeId: ep.episodeId ?? (isPrimary ? showItem.episodeId : undefined),
          episodeTitle: ep.episodeTitle ?? (isPrimary ? showItem.episodeTitle : undefined),
          videoUrl: isPrimary ? showItem.videoUrl : undefined,
          videoSourceType: isPrimary ? showItem.videoSourceType : undefined,
          thumbnailUrl: showItem.thumbnailUrl,
          currentTime: ep.currentTime || 0,
          rawVideoTime: ep.rawVideoTime ?? ep.currentTime ?? 0,
          duration: ep.duration || 0,
          progressPercent: ep.progressPercent || 0,
          completed: Boolean(ep.completed || (ep.progressPercent || 0) >= 95),
          isNextEpisodePrompt: isPrimary ? Boolean(showItem.isNextEpisodePrompt) : false,
          watchedSecondsDelta: Math.min(180, Math.max(0, ep.currentTime || 0)),
          updatedAt: ep.updatedAt || showItem.updatedAt || Date.now(),
        });
      }
    } else if ((showItem.currentTime || 0) > 0 || (showItem.progressPercent || 0) > 0) {
      const epKey =
        showItem.episodeId ||
        (showItem.episodeNumber !== undefined
          ? `s${showItem.seasonNumber || 1}e${showItem.episodeNumber}`
          : 'movie');
      rows.push({
        showId,
        episodeKey: epKey,
        showTitle: showItem.showTitle,
        seasonNumber: showItem.seasonNumber,
        episodeNumber: showItem.episodeNumber,
        episodeId: showItem.episodeId,
        episodeTitle: showItem.episodeTitle,
        videoUrl: showItem.videoUrl,
        videoSourceType: showItem.videoSourceType,
        thumbnailUrl: showItem.thumbnailUrl,
        currentTime: showItem.currentTime || 0,
        rawVideoTime: showItem.rawVideoTime ?? showItem.currentTime ?? 0,
        duration: showItem.duration || 0,
        progressPercent: showItem.progressPercent || 0,
        completed: Boolean(showItem.completed),
        isNextEpisodePrompt: Boolean(showItem.isNextEpisodePrompt),
        watchedSecondsDelta: Math.min(180, Math.max(0, showItem.currentTime || 0)),
        updatedAt: showItem.updatedAt || Date.now(),
      });
    }
  }
  return rows;
}

export function hydrateEpisodeRowsToWatchHistory(
  rows: EpisodeProgressDelta[]
): Record<string, WatchProgressItem> {
  const result: Record<string, WatchProgressItem> = {};
  // Sort oldest-to-newest so the most recently updated episode becomes the primary resume card
  const sorted = [...(rows || [])].sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));

  for (const row of sorted) {
    if (!row.showId || !row.episodeKey) continue;
    const prev = result[row.showId];
    const epItem: EpisodeProgressItem = {
      currentTime: row.currentTime || 0,
      rawVideoTime: row.rawVideoTime ?? row.currentTime ?? 0,
      duration: row.duration || 0,
      progressPercent: row.progressPercent || 0,
      seasonNumber: row.seasonNumber,
      episodeNumber: row.episodeNumber,
      episodeId: row.episodeId,
      episodeTitle: row.episodeTitle,
      updatedAt: row.updatedAt || Date.now(),
      completed: Boolean(row.completed),
    };

    const episodesProgress: Record<string, EpisodeProgressItem> = {
      ...(prev?.episodesProgress || {}),
      [row.episodeKey]: epItem,
    };

    const shouldBecomePrimary = !prev || (row.updatedAt || 0) >= (prev.updatedAt || 0);
    if (shouldBecomePrimary) {
      result[row.showId] = {
        showId: row.showId,
        showTitle: row.showTitle || prev?.showTitle || '',
        seasonNumber: row.seasonNumber ?? prev?.seasonNumber,
        episodeNumber: row.episodeNumber ?? prev?.episodeNumber,
        episodeId: row.episodeId || prev?.episodeId,
        episodeTitle: row.episodeTitle || prev?.episodeTitle,
        videoUrl: row.videoUrl || prev?.videoUrl || '',
        videoSourceType: row.videoSourceType || prev?.videoSourceType,
        currentTime: row.currentTime || 0,
        rawVideoTime: row.rawVideoTime ?? row.currentTime ?? 0,
        duration: row.duration || 0,
        progressPercent: row.progressPercent || 0,
        updatedAt: row.updatedAt || Date.now(),
        thumbnailUrl: row.thumbnailUrl || prev?.thumbnailUrl,
        completed: Boolean(row.completed),
        isNextEpisodePrompt: Boolean(row.isNextEpisodePrompt),
        episodesProgress,
      };
    } else if (prev) {
      prev.episodesProgress = episodesProgress;
    }
  }

  return result;
}

/**
 * Pure non-destructive per-episode merge:
 * - Existing cloud episodes are NEVER overwritten by guest data.
 * - Missing episodes from guest are merged into the show's `episodesProgress`.
 * - Watchlist and likes are deduplicated unions preserving cloud entries first.
 */
export function mergeGuestWithCloudLocally(
  guest: GuestSnapshot,
  cloudWatchHistory: Record<string, WatchProgressItem>,
  cloudWatchlist: string[],
  cloudLikes: string[]
): {
  watchHistory: Record<string, WatchProgressItem>;
  watchlist: string[];
  likes: string[];
} {
  const mergedHistory: Record<string, WatchProgressItem> = {};

  // 1. Copy all cloud shows & episodes first (cloud always takes precedence)
  for (const [showId, cloudShow] of Object.entries(cloudWatchHistory || {})) {
    mergedHistory[showId] = {
      ...cloudShow,
      episodesProgress: { ...(cloudShow.episodesProgress || {}) },
    };
  }

  // 2. Merge guest episodes ONLY where cloud has no record for `(showId, episodeKey)`
  for (const [showId, guestShow] of Object.entries(guest.watchHistory || {})) {
    const existingCloud = mergedHistory[showId];
    if (!existingCloud) {
      mergedHistory[showId] = {
        ...guestShow,
        episodesProgress: { ...(guestShow.episodesProgress || {}) },
      };
      continue;
    }

    const cloudEps = existingCloud.episodesProgress || {};
    const guestEps = guestShow.episodesProgress || {};
    for (const [epKey, guestEp] of Object.entries(guestEps)) {
      if (!cloudEps[epKey]) {
        cloudEps[epKey] = { ...guestEp };
      }
    }
    existingCloud.episodesProgress = cloudEps;
  }

  // 3. Deduplicated unions for watchlist & likes (cloud order first)
  const watchlist = Array.from(new Set([...(cloudWatchlist || []), ...(guest.watchlist || [])]));
  const likes = Array.from(new Set([...(cloudLikes || []), ...(guest.likes || [])]));

  return { watchHistory: mergedHistory, watchlist, likes };
}

export function loadPendingGuestMerge(): GuestSnapshot | null {
  try {
    const raw = localStorage.getItem(PENDING_GUEST_MERGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GuestSnapshot;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function savePendingGuestMerge(snapshot: GuestSnapshot): void {
  try {
    localStorage.setItem(PENDING_GUEST_MERGE_KEY, JSON.stringify(snapshot));
  } catch {}
}

export function clearPendingGuestMerge(): void {
  try {
    localStorage.removeItem(PENDING_GUEST_MERGE_KEY);
  } catch {}
}

export function hasGuestDataToMerge(snapshot: GuestSnapshot): boolean {
  return (
    Object.keys(snapshot.watchHistory || {}).length > 0 ||
    (snapshot.watchlist || []).length > 0 ||
    (snapshot.likes || []).length > 0
  );
}

/**
 * Authenticates with `/api/user/merge` (if guest data exists) or `/api/user/state`.
 * CRITICAL GUARANTEE: Never clears `PENDING_GUEST_MERGE_KEY` until the backend confirms HTTP 200 `{ synced: true }`.
 */
export async function hydrateAndMergeAccountOnSignIn(
  currentGuestSnapshot: GuestSnapshot | null
): Promise<{ ok: boolean; cloudState?: HydratedCloudState; mergedGuestConfirmed?: boolean }> {
  const idToken = await getFreshIdToken(false);
  if (!idToken) return { ok: false };

  // Preserve any earlier failed guest merge snapshot alongside newly collected guest data
  const previousPending = loadPendingGuestMerge();
  let effectiveGuest: GuestSnapshot | null = null;

  if (previousPending && currentGuestSnapshot && hasGuestDataToMerge(currentGuestSnapshot)) {
    const combined = mergeGuestWithCloudLocally(
      currentGuestSnapshot,
      previousPending.watchHistory,
      previousPending.watchlist,
      previousPending.likes
    );
    effectiveGuest = {
      capturedAt: previousPending.capturedAt,
      watchHistory: combined.watchHistory,
      watchlist: combined.watchlist,
      likes: combined.likes,
      profile: { ...previousPending.profile, ...currentGuestSnapshot.profile },
    };
  } else if (previousPending && hasGuestDataToMerge(previousPending)) {
    effectiveGuest = previousPending;
  } else if (currentGuestSnapshot && hasGuestDataToMerge(currentGuestSnapshot)) {
    effectiveGuest = currentGuestSnapshot;
  }

  if (effectiveGuest) {
    // Persist snapshot BEFORE sending so guest data is 100% safe if network drops or tab closes
    savePendingGuestMerge(effectiveGuest);

    try {
      const progressEpisodes = flattenWatchHistoryToEpisodeRows(effectiveGuest.watchHistory);
      const res = await fetch(apiUrl('/api/user/merge'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          progressEpisodes,
          watchlist: effectiveGuest.watchlist,
          likes: effectiveGuest.likes,
          profile: effectiveGuest.profile,
        }),
      });

      if (!res.ok) {
        return { ok: false, mergedGuestConfirmed: false };
      }

      const data = (await res.json()) as {
        synced?: boolean;
        mergedState?: HydratedCloudState;
      };

      if (data?.synced && data.mergedState) {
        // ONLY clear local guest pending buffer AFTER cloud explicitly confirms save succeeded!
        clearPendingGuestMerge();
        return { ok: true, cloudState: data.mergedState, mergedGuestConfirmed: true };
      }
      return { ok: false, mergedGuestConfirmed: false };
    } catch {
      return { ok: false, mergedGuestConfirmed: false };
    }
  }

  // No guest data to merge: simply hydrate cloud state
  try {
    const res = await fetch(apiUrl('/api/user/state'), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (!res.ok) return { ok: false };
    const cloudState = (await res.json()) as HydratedCloudState;
    return { ok: true, cloudState, mergedGuestConfirmed: true };
  } catch {
    return { ok: false };
  }
}

export async function clearCloudWatchlist(): Promise<void> {
  const idToken = await getFreshIdToken(false);
  if (!idToken) return;
  try {
    await fetch(apiUrl('/api/user/watchlist'), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${idToken}` },
    });
  } catch {}
}

export async function clearCloudWatchHistory(): Promise<void> {
  const idToken = await getFreshIdToken(false);
  if (!idToken) return;
  try {
    await fetch(apiUrl('/api/user/history'), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${idToken}` },
    });
  } catch {}
}

export async function removeCloudShowHistory(showId: string): Promise<void> {
  const idToken = await getFreshIdToken(false);
  if (!idToken) return;
  try {
    await fetch(apiUrl(`/api/user/history/${encodeURIComponent(showId)}`), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${idToken}` },
    });
  } catch {}
}

// =========================================================================
// Versioned Catalog Fetch & Admin Save
// =========================================================================

export async function fetchVersionedCatalog(): Promise<{
  changed: boolean;
  bundle?: CatalogBundleResponse;
}> {
  let localVersion = 0;
  try {
    localVersion = parseInt(localStorage.getItem(CATALOG_VERSION_KEY) || '0', 10) || 0;
  } catch {}

  try {
    const query = localVersion > 0 ? `?version=${localVersion}` : '';
    const res = await fetch(apiUrl(`/api/catalog${query}`), { method: 'GET' });
    if (res.status === 304) {
      return { changed: false };
    }
    if (!res.ok) return { changed: false };
    const bundle = (await res.json()) as CatalogBundleResponse;
    if (bundle && typeof bundle.version === 'number') {
      try {
        localStorage.setItem(CATALOG_VERSION_KEY, String(bundle.version));
      } catch {}
      const hasAnySlice = bundle.slices && Object.keys(bundle.slices).length > 0;
      return { changed: hasAnySlice, bundle };
    }
    return { changed: false };
  } catch {
    return { changed: false };
  }
}

const adminSliceTimers = new Map<CatalogSliceName, number>();

export function saveAdminCatalogSliceDebounced(
  slice: CatalogSliceName,
  payload: unknown,
  delayMs = 800
): void {
  const existingTimer = adminSliceTimers.get(slice);
  if (existingTimer) window.clearTimeout(existingTimer);
  const timer = window.setTimeout(async () => {
    adminSliceTimers.delete(slice);
    const idToken = await getFreshIdToken(false);
    if (!idToken) return;
    try {
      const res = await fetch(apiUrl(`/api/admin/catalog/${slice}`), {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ payload }),
      });
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as { version?: number };
        if (typeof data.version === 'number') {
          try {
            localStorage.setItem(CATALOG_VERSION_KEY, String(data.version));
          } catch {}
        }
      }
    } catch {
      // Non-fatal: localStorage still retains admin changes until next save
    }
  }, delayMs);
  adminSliceTimers.set(slice, timer);
}

// =========================================================================
// Real Watch-Time Top 10 (15-Minute Client + Server Cached, 0 Extra Writes)
// =========================================================================

export async function fetchCachedTop10Rankings(): Promise<Top10Response | null> {
  const now = Date.now();
  try {
    const raw = localStorage.getItem(TOP10_CACHE_KEY);
    if (raw) {
      const cached = JSON.parse(raw) as { expiresAt: number; data: Top10Response };
      if (cached?.data && cached.expiresAt > now) {
        return cached.data;
      }
    }
  } catch {}

  try {
    const res = await fetch(apiUrl('/api/top10'), { method: 'GET' });
    if (!res.ok) return null;
    const data = (await res.json()) as Top10Response;
    if (data && Array.isArray(data.allTime)) {
      try {
        localStorage.setItem(
          TOP10_CACHE_KEY,
          JSON.stringify({ expiresAt: now + TOP10_CLIENT_TTL_MS, data })
        );
      } catch {}
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Applies real aggregated watch-time rankings from Cloudflare D1 onto the catalog `shows` array
 * so existing Desktop Top 10, Mobile Top 10, and Trending rows automatically rank by real watch time
 * with zero UI changes.
 */
export function applyRealTop10RankingsToShows(
  shows: Show[],
  rankings: Top10Response | null
): Show[] {
  if (!rankings || (!rankings.allTime.length && !rankings.trending24h.length)) {
    return shows;
  }

  const allTimeMap = new Map<string, Top10RankingEntry>();
  for (const entry of rankings.allTime) {
    allTimeMap.set(entry.showId, entry);
  }
  const trendingMap = new Map<string, Top10RankingEntry>();
  for (const entry of rankings.trending24h) {
    trendingMap.set(entry.showId, entry);
  }

  // Find current max catalog baseline score so real watched titles cleanly rise above unwatched defaults
  const maxBaseline = shows.reduce(
    (max, s) => Math.max(max, s.all_time_score || 0, s.points || 0),
    0
  );
  const boostOffset = maxBaseline + 10_000;

  let changed = false;
  const updated = shows.map((show) => {
    const allTime = allTimeMap.get(show.id);
    const recent = trendingMap.get(show.id);
    if (!allTime && !recent) return show;

    const realAllTimeScore = allTime
      ? boostOffset + Math.round(allTime.totalWatchedSeconds)
      : show.all_time_score || show.points || 0;
    const realTrendingPoints = recent
      ? boostOffset + Math.round(recent.recent24hWatchedSeconds)
      : allTime
      ? Math.max(show.points || 0, Math.round(allTime.totalWatchedSeconds))
      : show.points || 0;

    if (show.all_time_score === realAllTimeScore && show.points === realTrendingPoints) {
      return show;
    }
    changed = true;
    return {
      ...show,
      points: realTrendingPoints,
      all_time_score: realAllTimeScore,
    };
  });

  return changed ? updated : shows;
}

// =========================================================================
// 4-Digit Email OTP (Sign-Up & Profile PIN Reset)
// =========================================================================

export interface SendOtpResponse {
  sent: boolean;
  delivery?: 'email' | 'dev_preview';
  devCode?: string;
  retryAfterSeconds?: number;
  error?: string;
}

export async function sendEmailOtp(
  email: string,
  purpose: 'signup' | 'pin_reset',
  platformName = 'Dizi Urdu'
): Promise<SendOtpResponse> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (purpose === 'pin_reset') {
    const idToken = await getFreshIdToken(false);
    if (!idToken) {
      return { sent: false, error: 'Please sign in to request a PIN reset code.' };
    }
    headers.Authorization = `Bearer ${idToken}`;
  }
  try {
    const res = await fetch(apiUrl('/api/auth/otp/send'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ email, purpose, platformName }),
    });
    const data = (await res.json().catch(() => ({}))) as SendOtpResponse;
    if (!res.ok) {
      return {
        sent: false,
        retryAfterSeconds: data.retryAfterSeconds,
        error: data.error || 'Failed to send 4-digit OTP code.',
      };
    }
    return data;
  } catch {
    return { sent: false, error: 'Network error while sending 4-digit OTP.' };
  }
}

export async function verifyEmailOtpCode(
  email: string,
  purpose: 'signup' | 'pin_reset',
  code: string
): Promise<{ verified: boolean; error?: string }> {
  try {
    const res = await fetch(apiUrl('/api/auth/otp/verify'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, purpose, code }),
    });
    const data = (await res.json().catch(() => ({}))) as { verified?: boolean; error?: string };
    if (!res.ok || !data.verified) {
      return { verified: false, error: data.error || 'Invalid 4-digit code.' };
    }
    return { verified: true };
  } catch {
    return { verified: false, error: 'Network error while verifying code.' };
  }
}

// =========================================================================
// Profile 4-Digit PIN (Stored Hashed in Cloudflare D1)
// =========================================================================

export async function setCloudProfilePin(
  pin: string
): Promise<{ ok: boolean; error?: string }> {
  const idToken = await getFreshIdToken(false);
  if (!idToken) return { ok: false, error: 'Not signed in.' };
  try {
    const res = await fetch(apiUrl('/api/user/pin/set'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ pin }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Failed to save profile PIN.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Network error while saving profile PIN.' };
  }
}

export async function verifyCloudProfilePin(
  pin: string
): Promise<{ valid: boolean; offlineFallback?: boolean }> {
  const idToken = await getFreshIdToken(false);
  if (!idToken) return { valid: false, offlineFallback: true };
  try {
    const res = await fetch(apiUrl('/api/user/pin/verify'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ pin }),
    });
    if (!res.ok) return { valid: false };
    const data = (await res.json().catch(() => ({}))) as { valid?: boolean };
    return { valid: Boolean(data.valid) };
  } catch {
    return { valid: false, offlineFallback: true };
  }
}

export async function disableCloudProfilePin(
  pin: string
): Promise<{ ok: boolean; error?: string }> {
  const idToken = await getFreshIdToken(false);
  if (!idToken) return { ok: false, error: 'Not signed in.' };
  try {
    const res = await fetch(apiUrl('/api/user/pin/disable'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ pin }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      disabled?: boolean;
      error?: string;
    };
    if (!res.ok || !data.disabled) {
      return { ok: false, error: data.error || 'Incorrect PIN.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Network error while disabling profile lock.' };
  }
}

export async function resetCloudProfilePin(params: {
  method: 'password' | 'google';
  newPin?: string;
}): Promise<{ ok: boolean; profileLockEnabled?: boolean; error?: string }> {
  const idToken = await getFreshIdToken(true);
  if (!idToken) return { ok: false, error: 'Not signed in.' };
  try {
    const res = await fetch(apiUrl('/api/user/pin/reset'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      profileLockEnabled?: boolean;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Failed to reset profile PIN.' };
    }
    return { ok: true, profileLockEnabled: Boolean(data.profileLockEnabled) };
  } catch {
    return { ok: false, error: 'Network error while resetting profile PIN.' };
  }
}

// =========================================================================
// Unique Public Username Validation & Update (1–15 Letters/Numbers Only)
// =========================================================================

export interface UsernameCheckResult {
  available: boolean;
  valid: boolean;
  normalized: string;
  reason?: string;
}

export async function checkUsernameAvailability(username: string): Promise<UsernameCheckResult> {
  const clean = username.trim().replace(/^@+/, '');
  if (!clean) {
    return { available: false, valid: false, normalized: '', reason: 'Username is required.' };
  }
  if (clean.length > 15 || !/^[a-zA-Z0-9]{1,15}$/.test(clean)) {
    return {
      available: false,
      valid: false,
      normalized: clean,
      reason: 'Use 1–15 letters or numbers only.',
    };
  }
  const headers: Record<string, string> = {};
  const idToken = await getFreshIdToken(false);
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  try {
    const res = await fetch(
      apiUrl(`/api/auth/username-check?username=${encodeURIComponent(clean)}`),
      { method: 'GET', headers }
    );
    const data = (await res.json().catch(() => ({}))) as Partial<UsernameCheckResult>;
    if (!res.ok) {
      return {
        available: false,
        valid: false,
        normalized: clean,
        reason: data.reason || 'Could not verify username.',
      };
    }
    return {
      available: Boolean(data.available),
      valid: Boolean(data.valid),
      normalized: data.normalized || clean,
      reason: data.reason,
    };
  } catch {
    return {
      available: false,
      valid: true,
      normalized: clean,
      reason: 'Network error checking username.',
    };
  }
}

export async function saveCloudUsername(
  username: string
): Promise<{ ok: boolean; username?: string; error?: string }> {
  const idToken = await getFreshIdToken(false);
  if (!idToken) return { ok: false, error: 'Not signed in.' };
  try {
    const res = await fetch(apiUrl('/api/user/username'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ username }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      username?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'This username is not available.' };
    }
    return { ok: true, username: data.username || username };
  } catch {
    return { ok: false, error: 'Network error while saving username.' };
  }
}

export async function deleteCloudAccountData(): Promise<{ ok: boolean; error?: string }> {
  const idToken = await getFreshIdToken(true);
  if (!idToken) return { ok: false, error: 'Not signed in.' };
  try {
    const res = await fetch(apiUrl('/api/user/account'), {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Failed to delete online account data.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Network error while deleting online account data.' };
  }
}

// =========================================================================
// TV Cross-Device QR & 8-Digit Code Pairing (/mytv <-> /tv)
// =========================================================================

export interface TvPairCreateResponse {
  code: string;
  formattedCode: string;
  secret: string;
  expiresAt: number;
}

export interface TvPairStatusResponse {
  status: 'pending' | 'approved' | 'expired';
  tvSessionToken?: string;
  user?: {
    uid: string;
    email: string;
    name?: string;
    picture?: string;
  };
  cloudState?: HydratedCloudState;
  expiresAt?: number;
}

export async function createTvPairCodeSession(): Promise<TvPairCreateResponse | null> {
  try {
    const res = await fetch(apiUrl('/api/tv-pair/create'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as TvPairCreateResponse;
  } catch {
    return null;
  }
}

export async function pollTvPairStatus(
  code: string,
  secret: string
): Promise<TvPairStatusResponse | null> {
  try {
    const res = await fetch(
      apiUrl(
        `/api/tv-pair/status?code=${encodeURIComponent(code)}&secret=${encodeURIComponent(secret)}`
      ),
      { method: 'GET' }
    );
    if (!res.ok) return null;
    return (await res.json()) as TvPairStatusResponse;
  } catch {
    return null;
  }
}

export async function approveTvPairCodeFromBrowser(
  code: string
): Promise<{ ok: boolean; formattedCode?: string; error?: string }> {
  const idToken = await getFreshIdToken(false);
  if (!idToken) {
    return { ok: false, error: 'Please sign in first to connect your TV.' };
  }
  try {
    const res = await fetch(apiUrl('/api/tv-pair/approve'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      formattedCode?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Could not verify TV code.' };
    }
    return { ok: true, formattedCode: data.formattedCode };
  } catch {
    return { ok: false, error: 'Network error while linking TV.' };
  }
}

export async function revokeTvSessionOnServer(token: string): Promise<void> {
  if (!token) return;
  try {
    await fetch(apiUrl('/api/tv-pair/logout'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ token }),
    });
  } catch {}
}


