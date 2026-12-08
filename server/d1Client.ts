import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface EpisodeProgressDelta {
  showId: string;
  episodeKey: string;
  showTitle?: string;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  episodeId?: string | null;
  episodeTitle?: string | null;
  videoUrl?: string | null;
  videoSourceType?: string | null;
  thumbnailUrl?: string | null;
  currentTime: number;
  rawVideoTime?: number;
  duration: number;
  progressPercent: number;
  completed?: boolean;
  isNextEpisodePrompt?: boolean;
  watchedSecondsDelta?: number;
  updatedAt?: number;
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

export interface SyncDeltaPayload {
  progressDeltas?: EpisodeProgressDelta[];
  watchlistAdd?: string[];
  watchlistRemove?: string[];
  likesAdd?: string[];
  likesRemove?: string[];
  profilePatch?: ProfilePatch;
}

export interface GuestMergePayload {
  progressEpisodes?: EpisodeProgressDelta[];
  watchlist?: string[];
  likes?: string[];
  profile?: ProfilePatch;
}

export interface HydratedUserState {
  uid: string;
  profile: {
    email: string;
    displayName: string;
    handle: string;
    gender: string;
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

export interface CatalogBundle {
  version: number;
  updatedAt: number;
  slices: Partial<Record<CatalogSliceName, unknown>>;
}

interface LocalStoreShape {
  users: Record<
    string,
    {
      uid: string;
      email: string;
      displayName: string;
      handle: string;
      gender?: string;
      avatarUrl: string;
      whatsapp: string;
      profileLockEnabled: boolean;
      profileLockHash: string;
      createdAt: number;
      updatedAt: number;
    }
  >;
  progress: Record<string, EpisodeProgressDelta & { uid: string; watchedSeconds: number }>;
  watchlist: Record<string, { uid: string; showId: string; addedAt: number }>;
  likes: Record<string, { uid: string; showId: string; likedAt: number }>;
  otpVerifications: Record<
    string,
    {
      email: string;
      purpose: string;
      codeHash: string;
      expiresAt: number;
      attempts: number;
      lastSentAt: number;
      verified: boolean;
    }
  >;
  rateLimits: Record<
    string,
    {
      count: number;
      windowStart: number;
      lockedUntil: number;
    }
  >;
  catalogVersion: number;
  catalogUpdatedAt: number;
  catalogSlices: Partial<Record<CatalogSliceName, { payload: unknown; version: number; updatedAt: number }>>;
}

const LOCAL_STORE_PATH = path.resolve(process.cwd(), '.local-d1-dev.json');

function getD1Config() {
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const databaseId = (process.env.CLOUDFLARE_D1_DATABASE_ID || '').trim();
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
  if (accountId && databaseId && apiToken) {
    return { accountId, databaseId, apiToken };
  }
  return null;
}

export function isLiveCloudflareD1Configured(): boolean {
  return Boolean(getD1Config());
}

const D1_MIN_SPACING_MS = 85;
const D1_MAX_RETRIES = 4;

let d1QueueTail: Promise<void> = Promise.resolve();
let lastD1RequestAt = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function enqueueD1Slot<T>(task: () => Promise<T>): Promise<T> {
  const run = async (): Promise<T> => {
    const now = Date.now();
    const wait = Math.max(0, lastD1RequestAt + D1_MIN_SPACING_MS - now);
    if (wait > 0) {
      await sleep(wait);
    }
    lastD1RequestAt = Date.now();
    return task();
  };

  const result = d1QueueTail.then(run, run);
  d1QueueTail = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

export async function d1Query<T = Record<string, unknown>>(
  sql: string,
  params: (string | number | null)[] = []
): Promise<T[]> {
  const cfg = getD1Config();
  if (!cfg) {
    throw new Error('Cloudflare D1 credentials are not configured');
  }

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
    cfg.accountId
  )}/d1/database/${encodeURIComponent(cfg.databaseId)}/query`;

  const bodyPayload = params.length > 0 ? JSON.stringify({ sql, params }) : JSON.stringify({ sql });

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= D1_MAX_RETRIES; attempt++) {
    const response = await enqueueD1Slot(() =>
      fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.apiToken}`,
          'Content-Type': 'application/json',
        },
        body: bodyPayload,
      })
    );

    if (response.status === 429 || response.status === 502 || response.status === 503 || response.status === 504) {
      const errText = await response.text().catch(() => '');
      lastError = new Error(`Cloudflare D1 HTTP ${response.status}: ${errText.slice(0, 300)}`);
      if (attempt < D1_MAX_RETRIES) {
        const retryAfterHeader = Number(response.headers.get('retry-after'));
        const baseDelay =
          Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
            ? Math.min(8000, retryAfterHeader * 1000)
            : 500 * Math.pow(2, attempt);
        const jitter = Math.floor(Math.random() * 200);
        await sleep(baseDelay + jitter);
        continue;
      }
      throw lastError;
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Cloudflare D1 HTTP ${response.status}: ${errText.slice(0, 300)}`);
    }

    const json = (await response.json()) as {
      success: boolean;
      errors?: Array<{ message?: string }>;
      result?: Array<{ success?: boolean; results?: T[] }>;
    };

    if (!json.success) {
      const msg = json.errors?.map((e) => e.message).filter(Boolean).join('; ') || 'D1 query failed';
      throw new Error(msg);
    }

    return json.result?.[0]?.results || [];
  }

  throw lastError || new Error('Cloudflare D1 query failed after retries');
}

let d1SchemaBootstrapped = false;
let d1SchemaPromise: Promise<void> | null = null;

export async function ensureD1Schema(): Promise<void> {
  if (d1SchemaBootstrapped || !isLiveCloudflareD1Configured()) return;
  if (d1SchemaPromise) return d1SchemaPromise;

  d1SchemaPromise = (async () => {
    const schemaPath = path.resolve(process.cwd(), 'cloudflare-worker', 'schema.sql');
    if (!fs.existsSync(schemaPath)) {
      d1SchemaBootstrapped = true;
      return;
    }
    const rawSql = fs.readFileSync(schemaPath, 'utf-8');
    const statements = rawSql
      .split(/;\s*(?:\r?\n|$)/)
      .map((s) => s.replace(/--[^\n]*/g, '').trim())
      .filter(Boolean);

    if (statements.length === 0) {
      d1SchemaBootstrapped = true;
      return;
    }

    // Execute all DDL statements in a single batched REST call to avoid startup rate-limit bursts
    try {
      await d1Query(`${statements.join(';\n')};`);
    } catch {
      // Fallback: execute statements sequentially through the paced queue
      for (const stmt of statements) {
        await d1Query(stmt);
      }
    }

    // Safe idempotent migration for live D1 tables created before `gender` was added
    try {
      await d1Query(`ALTER TABLE users ADD COLUMN gender TEXT`);
    } catch {
      // Column already exists
    }
    try {
      await d1Query(`CREATE INDEX IF NOT EXISTS idx_users_handle_lower ON users (LOWER(handle))`);
    } catch {
      // Index already exists
    }

    d1SchemaBootstrapped = true;
  })().catch((err) => {
    d1SchemaPromise = null;
    throw err;
  });

  return d1SchemaPromise;
}

// =========================================================================
// Local Persistent JSON Fallback Store (matches D1 SQL semantics exactly)
// =========================================================================

let localStoreCache: LocalStoreShape | null = null;

function readLocalStore(): LocalStoreShape {
  if (localStoreCache) return localStoreCache;
  try {
    if (fs.existsSync(LOCAL_STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_STORE_PATH, 'utf-8')) as Partial<LocalStoreShape>;
      localStoreCache = {
        users: parsed.users || {},
        progress: parsed.progress || {},
        watchlist: parsed.watchlist || {},
        likes: parsed.likes || {},
        otpVerifications: parsed.otpVerifications || {},
        rateLimits: parsed.rateLimits || {},
        catalogVersion: typeof parsed.catalogVersion === 'number' ? parsed.catalogVersion : 1,
        catalogUpdatedAt: typeof parsed.catalogUpdatedAt === 'number' ? parsed.catalogUpdatedAt : 0,
        catalogSlices: parsed.catalogSlices || {},
      };
      return localStoreCache;
    }
  } catch {
    // Recreate clean store on parse error
  }
  localStoreCache = {
    users: {},
    progress: {},
    watchlist: {},
    likes: {},
    otpVerifications: {},
    rateLimits: {},
    catalogVersion: 1,
    catalogUpdatedAt: 0,
    catalogSlices: {},
  };
  return localStoreCache;
}

function persistLocalStore(): void {
  if (!localStoreCache) return;
  try {
    const tmp = `${LOCAL_STORE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(localStoreCache), 'utf-8');
    fs.renameSync(tmp, LOCAL_STORE_PATH);
  } catch (err) {
    console.error('[d1Client] Failed writing local store fallback:', err);
  }
}

function clampWatchedDelta(delta?: number): number {
  if (typeof delta !== 'number' || !Number.isFinite(delta) || delta <= 0) return 0;
  return Math.min(180, Math.round(delta * 100) / 100);
}

function sanitizeTime(val?: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return 0;
  return Math.round(val * 100) / 100;
}

function sanitizePercent(val?: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val)));
}

const USERNAME_ALPHANUMERIC_RE = /^[a-zA-Z0-9]{1,15}$/;

export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '');
}

export function isValidUsernameFormat(raw: string): boolean {
  const clean = normalizeUsername(raw);
  return USERNAME_ALPHANUMERIC_RE.test(clean);
}

export async function checkUsernameAvailability(
  rawUsername: string,
  excludeUid?: string
): Promise<{ available: boolean; valid: boolean; normalized: string; reason?: string }> {
  const normalized = normalizeUsername(rawUsername);
  if (!normalized) {
    return { available: false, valid: false, normalized: '', reason: 'Username is required.' };
  }
  if (normalized.length > 15) {
    return {
      available: false,
      valid: false,
      normalized,
      reason: 'Username must be at most 15 characters.',
    };
  }
  if (!USERNAME_ALPHANUMERIC_RE.test(normalized)) {
    return {
      available: false,
      valid: false,
      normalized,
      reason: 'Only letters and numbers are allowed.',
    };
  }

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    const rows = excludeUid
      ? await d1Query<{ uid: string }>(
          `SELECT uid FROM users WHERE LOWER(handle) = LOWER(?) AND uid != ? LIMIT 1`,
          [normalized, excludeUid]
        )
      : await d1Query<{ uid: string }>(
          `SELECT uid FROM users WHERE LOWER(handle) = LOWER(?) LIMIT 1`,
          [normalized]
        );
    if (rows.length > 0) {
      return {
        available: false,
        valid: true,
        normalized,
        reason: 'This username is already taken.',
      };
    }
    return { available: true, valid: true, normalized };
  }

  const store = readLocalStore();
  const targetLower = normalized.toLowerCase();
  const clash = Object.values(store.users).some(
    (u) => u.uid !== excludeUid && (u.handle || '').trim().toLowerCase() === targetLower
  );
  if (clash) {
    return {
      available: false,
      valid: true,
      normalized,
      reason: 'This username is already taken.',
    };
  }
  return { available: true, valid: true, normalized };
}

export async function updateUserUsername(
  uid: string,
  rawUsername: string,
  tokenEmail = '',
  tokenName = ''
): Promise<{ ok: boolean; username?: string; error?: string; conflict?: boolean }> {
  const normalized = normalizeUsername(rawUsername);
  const check = await checkUsernameAvailability(normalized, uid);
  if (!check.valid) {
    return { ok: false, error: check.reason || 'Invalid username.' };
  }
  if (!check.available) {
    return { ok: false, conflict: true, error: check.reason || 'This username is already taken.' };
  }

  const now = Date.now();
  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    await d1Query(
      `INSERT INTO users (uid, email, display_name, handle, gender, avatar_url, whatsapp, profile_lock_enabled, profile_lock_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, '', '', '', 0, NULL, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET
         handle = excluded.handle,
         updated_at = excluded.updated_at`,
      [uid, tokenEmail, tokenName, normalized, now, now]
    );
    return { ok: true, username: normalized };
  }

  const store = readLocalStore();
  const prev = store.users[uid] || {
    uid,
    email: tokenEmail,
    displayName: tokenName,
    handle: '',
    gender: '',
    avatarUrl: '',
    whatsapp: '',
    profileLockEnabled: false,
    profileLockHash: '',
    createdAt: now,
    updatedAt: now,
  };
  store.users[uid] = {
    ...prev,
    handle: normalized,
    updatedAt: now,
  };
  persistLocalStore();
  return { ok: true, username: normalized };
}

// =========================================================================
// Public Storage Operations
// =========================================================================

export async function getUserState(
  uid: string,
  fallbackEmail = '',
  fallbackName = ''
): Promise<HydratedUserState> {
  const now = Date.now();

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();

    const userRows = await d1Query<Record<string, any>>(
      `SELECT uid, email, display_name, handle, gender, avatar_url, whatsapp, profile_lock_enabled, profile_lock_hash, created_at
       FROM users WHERE uid = ? LIMIT 1`,
      [uid]
    );

    const progressDbRows = await d1Query<Record<string, any>>(
      `SELECT show_id, episode_key, show_title, season_number, episode_number, episode_id, episode_title,
              video_url, video_source_type, thumbnail_url, "current_time", raw_video_time, duration,
              progress_percent, completed, is_next_episode_prompt, updated_at
       FROM user_progress
       WHERE uid = ?
       ORDER BY updated_at DESC`,
      [uid]
    );

    const watchlistRows = await d1Query<{ show_id: string }>(
      `SELECT show_id FROM user_watchlist WHERE uid = ? ORDER BY added_at DESC`,
      [uid]
    );

    const likeRows = await d1Query<{ show_id: string }>(
      `SELECT show_id FROM user_likes WHERE uid = ? ORDER BY liked_at DESC`,
      [uid]
    );

    const u = userRows[0];
    return {
      uid,
      profile: {
        email: u?.email || fallbackEmail,
        displayName: u?.display_name || fallbackName,
        handle: u?.handle || '',
        gender: u?.gender || '',
        avatarUrl: u?.avatar_url || '',
        whatsapp: u?.whatsapp || '',
        profileLockEnabled: Boolean(u?.profile_lock_enabled),
        hasProfilePin: Boolean(u?.profile_lock_hash),
        createdAt: Number(u?.created_at) || now,
      },
      progressRows: progressDbRows.map((r) => ({
        showId: String(r.show_id),
        episodeKey: String(r.episode_key),
        showTitle: r.show_title || '',
        seasonNumber: r.season_number ?? undefined,
        episodeNumber: r.episode_number ?? undefined,
        episodeId: r.episode_id || undefined,
        episodeTitle: r.episode_title || undefined,
        videoUrl: r.video_url || undefined,
        videoSourceType: r.video_source_type || undefined,
        thumbnailUrl: r.thumbnail_url || undefined,
        currentTime: Number(r.current_time) || 0,
        rawVideoTime: Number(r.raw_video_time) || 0,
        duration: Number(r.duration) || 0,
        progressPercent: Number(r.progress_percent) || 0,
        completed: Boolean(r.completed),
        isNextEpisodePrompt: Boolean(r.is_next_episode_prompt),
        updatedAt: Number(r.updated_at) || now,
      })),
      watchlist: watchlistRows.map((r) => String(r.show_id)),
      likes: likeRows.map((r) => String(r.show_id)),
      serverTime: now,
    };
  }

  // Local fallback store
  const store = readLocalStore();
  const u = store.users[uid];

  const progressRows = Object.values(store.progress)
    .filter((row) => row.uid === uid)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .map(({ uid: _uid, watchedSeconds: _ws, ...rest }) => rest);

  const watchlist = Object.values(store.watchlist)
    .filter((row) => row.uid === uid)
    .sort((a, b) => b.addedAt - a.addedAt)
    .map((row) => row.showId);

  const likes = Object.values(store.likes)
    .filter((row) => row.uid === uid)
    .sort((a, b) => b.likedAt - a.likedAt)
    .map((row) => row.showId);

  return {
    uid,
    profile: {
      email: u?.email || fallbackEmail,
      displayName: u?.displayName || fallbackName,
      handle: u?.handle || '',
      gender: u?.gender || '',
      avatarUrl: u?.avatarUrl || '',
      whatsapp: u?.whatsapp || '',
      profileLockEnabled: Boolean(u?.profileLockEnabled),
      hasProfilePin: Boolean(u?.profileLockHash),
      createdAt: Number(u?.createdAt) || now,
    },
    progressRows,
    watchlist,
    likes,
    serverTime: now,
  };
}

export async function syncUserDeltas(
  uid: string,
  payload: SyncDeltaPayload,
  tokenEmail = ''
): Promise<{ synced: true; serverTime: number }> {
  const now = Date.now();

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();

    if (payload.profilePatch) {
      const p = payload.profilePatch;
      let safeHandle: string | null = null;
      if (p.handle !== undefined) {
        const cleaned = normalizeUsername(p.handle);
        if (cleaned === '') {
          safeHandle = '';
        } else if (isValidUsernameFormat(cleaned)) {
          const avail = await checkUsernameAvailability(cleaned, uid);
          if (avail.available) {
            safeHandle = cleaned;
          }
        }
      }
      await d1Query(
        `INSERT INTO users (uid, email, display_name, handle, gender, avatar_url, whatsapp, profile_lock_enabled, profile_lock_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(uid) DO UPDATE SET
           email = COALESCE(NULLIF(excluded.email, ''), users.email),
           display_name = CASE WHEN excluded.display_name IS NOT NULL THEN excluded.display_name ELSE users.display_name END,
           handle = CASE WHEN excluded.handle IS NOT NULL THEN excluded.handle ELSE users.handle END,
           gender = CASE WHEN excluded.gender IS NOT NULL THEN excluded.gender ELSE users.gender END,
           avatar_url = CASE WHEN excluded.avatar_url IS NOT NULL AND excluded.avatar_url != '' THEN excluded.avatar_url ELSE users.avatar_url END,
           whatsapp = CASE WHEN excluded.whatsapp IS NOT NULL THEN excluded.whatsapp ELSE users.whatsapp END,
           profile_lock_enabled = CASE WHEN ? IS NOT NULL THEN ? ELSE users.profile_lock_enabled END,
           profile_lock_hash = CASE WHEN ? IS NOT NULL THEN ? ELSE users.profile_lock_hash END,
           updated_at = excluded.updated_at`,
        [
          uid,
          p.email ?? tokenEmail ?? '',
          p.displayName ?? null,
          safeHandle,
          p.gender ?? null,
          p.avatarUrl ?? null,
          p.whatsapp ?? null,
          p.profileLockEnabled ? 1 : 0,
          p.profileLockHash ?? null,
          now,
          now,
          p.profileLockEnabled !== undefined ? 1 : null,
          p.profileLockEnabled !== undefined ? (p.profileLockEnabled ? 1 : 0) : null,
          p.profileLockHash !== undefined ? 1 : null,
          p.profileLockHash !== undefined ? p.profileLockHash : null,
        ]
      );
    }

    if (Array.isArray(payload.progressDeltas)) {
      for (const delta of payload.progressDeltas) {
        const watchedDelta = clampWatchedDelta(delta.watchedSecondsDelta);
        const updatedAt = delta.updatedAt && delta.updatedAt > 0 ? Math.min(delta.updatedAt, now + 60_000) : now;
        await d1Query(
          `INSERT INTO user_progress (
             uid, show_id, episode_key, show_title, season_number, episode_number,
             episode_id, episode_title, video_url, video_source_type, thumbnail_url,
             current_time, raw_video_time, duration, progress_percent, completed,
             is_next_episode_prompt, watched_seconds, updated_at
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(uid, show_id, episode_key) DO UPDATE SET
             show_title = COALESCE(NULLIF(excluded.show_title, ''), user_progress.show_title),
             season_number = COALESCE(excluded.season_number, user_progress.season_number),
             episode_number = COALESCE(excluded.episode_number, user_progress.episode_number),
             episode_id = COALESCE(NULLIF(excluded.episode_id, ''), user_progress.episode_id),
             episode_title = COALESCE(NULLIF(excluded.episode_title, ''), user_progress.episode_title),
             video_url = COALESCE(NULLIF(excluded.video_url, ''), user_progress.video_url),
             video_source_type = COALESCE(NULLIF(excluded.video_source_type, ''), user_progress.video_source_type),
             thumbnail_url = COALESCE(NULLIF(excluded.thumbnail_url, ''), user_progress.thumbnail_url),
             current_time = excluded.current_time,
             raw_video_time = excluded.raw_video_time,
             duration = excluded.duration,
             progress_percent = excluded.progress_percent,
             completed = MAX(user_progress.completed, excluded.completed),
             is_next_episode_prompt = excluded.is_next_episode_prompt,
             watched_seconds = user_progress.watched_seconds + excluded.watched_seconds,
             updated_at = MAX(user_progress.updated_at, excluded.updated_at)`,
          [
            uid,
            delta.showId,
            delta.episodeKey,
            delta.showTitle || '',
            delta.seasonNumber ?? null,
            delta.episodeNumber ?? null,
            delta.episodeId ?? null,
            delta.episodeTitle ?? null,
            delta.videoUrl ?? null,
            delta.videoSourceType ?? null,
            delta.thumbnailUrl ?? null,
            sanitizeTime(delta.currentTime),
            sanitizeTime(delta.rawVideoTime ?? delta.currentTime),
            sanitizeTime(delta.duration),
            sanitizePercent(delta.progressPercent),
            delta.completed ? 1 : 0,
            delta.isNextEpisodePrompt ? 1 : 0,
            watchedDelta,
            updatedAt,
          ]
        );
      }
    }

    if (Array.isArray(payload.watchlistAdd)) {
      for (const showId of payload.watchlistAdd) {
        await d1Query(
          `INSERT OR IGNORE INTO user_watchlist (uid, show_id, added_at) VALUES (?, ?, ?)`,
          [uid, showId, now]
        );
      }
    }

    if (Array.isArray(payload.watchlistRemove)) {
      for (const showId of payload.watchlistRemove) {
        await d1Query(
          `DELETE FROM user_watchlist WHERE uid = ? AND show_id = ?`,
          [uid, showId]
        );
      }
    }

    if (Array.isArray(payload.likesAdd)) {
      for (const showId of payload.likesAdd) {
        await d1Query(
          `INSERT OR IGNORE INTO user_likes (uid, show_id, liked_at) VALUES (?, ?, ?)`,
          [uid, showId, now]
        );
      }
    }

    if (Array.isArray(payload.likesRemove)) {
      for (const showId of payload.likesRemove) {
        await d1Query(
          `DELETE FROM user_likes WHERE uid = ? AND show_id = ?`,
          [uid, showId]
        );
      }
    }

    return { synced: true, serverTime: now };
  }

  // Local fallback store
  const store = readLocalStore();

  if (payload.profilePatch) {
    const p = payload.profilePatch;
    const prev = store.users[uid] || {
      uid,
      email: tokenEmail,
      displayName: '',
      handle: '',
      gender: '',
      avatarUrl: '',
      whatsapp: '',
      profileLockEnabled: false,
      profileLockHash: '',
      createdAt: now,
      updatedAt: now,
    };
    let nextHandle = prev.handle;
    if (p.handle !== undefined) {
      const cleaned = normalizeUsername(p.handle);
      if (cleaned === '') {
        nextHandle = '';
      } else if (isValidUsernameFormat(cleaned)) {
        const targetLower = cleaned.toLowerCase();
        const clash = Object.values(store.users).some(
          (u) => u.uid !== uid && (u.handle || '').trim().toLowerCase() === targetLower
        );
        if (!clash) nextHandle = cleaned;
      }
    }
    store.users[uid] = {
      ...prev,
      email: p.email || prev.email || tokenEmail,
      displayName: p.displayName !== undefined ? p.displayName : prev.displayName,
      handle: nextHandle,
      gender: p.gender !== undefined ? p.gender : (prev.gender || ''),
      avatarUrl: p.avatarUrl ? p.avatarUrl : prev.avatarUrl,
      whatsapp: p.whatsapp !== undefined ? p.whatsapp : prev.whatsapp,
      profileLockEnabled:
        p.profileLockEnabled !== undefined ? p.profileLockEnabled : prev.profileLockEnabled,
      profileLockHash:
        p.profileLockHash !== undefined ? (p.profileLockHash || '') : prev.profileLockHash,
      updatedAt: now,
    };
  }

  if (Array.isArray(payload.progressDeltas)) {
    for (const delta of payload.progressDeltas) {
      const key = `${uid}::${delta.showId}::${delta.episodeKey}`;
      const existing = store.progress[key];
      const watchedDelta = clampWatchedDelta(delta.watchedSecondsDelta);
      store.progress[key] = {
        uid,
        showId: delta.showId,
        episodeKey: delta.episodeKey,
        showTitle: delta.showTitle || existing?.showTitle || '',
        seasonNumber: delta.seasonNumber ?? existing?.seasonNumber,
        episodeNumber: delta.episodeNumber ?? existing?.episodeNumber,
        episodeId: delta.episodeId || existing?.episodeId,
        episodeTitle: delta.episodeTitle || existing?.episodeTitle,
        videoUrl: delta.videoUrl || existing?.videoUrl,
        videoSourceType: delta.videoSourceType || existing?.videoSourceType,
        thumbnailUrl: delta.thumbnailUrl || existing?.thumbnailUrl,
        currentTime: sanitizeTime(delta.currentTime),
        rawVideoTime: sanitizeTime(delta.rawVideoTime ?? delta.currentTime),
        duration: sanitizeTime(delta.duration),
        progressPercent: sanitizePercent(delta.progressPercent),
        completed: Boolean(existing?.completed || delta.completed),
        isNextEpisodePrompt: Boolean(delta.isNextEpisodePrompt),
        watchedSeconds: (existing?.watchedSeconds || 0) + watchedDelta,
        updatedAt: Math.max(existing?.updatedAt || 0, delta.updatedAt || now),
      };
    }
  }

  if (Array.isArray(payload.watchlistAdd)) {
    for (const showId of payload.watchlistAdd) {
      const key = `${uid}::${showId}`;
      if (!store.watchlist[key]) {
        store.watchlist[key] = { uid, showId, addedAt: now };
      }
    }
  }

  if (Array.isArray(payload.watchlistRemove)) {
    for (const showId of payload.watchlistRemove) {
      delete store.watchlist[`${uid}::${showId}`];
    }
  }

  if (Array.isArray(payload.likesAdd)) {
    for (const showId of payload.likesAdd) {
      const key = `${uid}::${showId}`;
      if (!store.likes[key]) {
        store.likes[key] = { uid, showId, likedAt: now };
      }
    }
  }

  if (Array.isArray(payload.likesRemove)) {
    for (const showId of payload.likesRemove) {
      delete store.likes[`${uid}::${showId}`];
    }
  }

  persistLocalStore();
  return { synced: true, serverTime: now };
}

/**
 * Strictly non-destructive Guest -> Account merge:
 * - Never overwrites existing cloud episodes, likes, watchlist, or populated profile fields.
 * - Merges watch progress per episode `(uid, show_id, episode_key)` using INSERT OR IGNORE.
 * - Deduplicates likes & watchlist using composite primary keys + INSERT OR IGNORE.
 */
export async function mergeGuestData(
  uid: string,
  payload: GuestMergePayload,
  tokenEmail = '',
  tokenName = ''
): Promise<{ synced: true; mergedState: HydratedUserState }> {
  const now = Date.now();

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();

    const p = payload.profile || {};
    let safeMergeHandle = '';
    if (p.handle) {
      const cleaned = normalizeUsername(p.handle);
      if (isValidUsernameFormat(cleaned)) {
        const avail = await checkUsernameAvailability(cleaned, uid);
        if (avail.available) safeMergeHandle = cleaned;
      }
    }
    await d1Query(
      `INSERT INTO users (uid, email, display_name, handle, gender, avatar_url, whatsapp, profile_lock_enabled, profile_lock_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET
         email = COALESCE(NULLIF(users.email, ''), NULLIF(excluded.email, '')),
         display_name = COALESCE(NULLIF(users.display_name, ''), NULLIF(excluded.display_name, '')),
         handle = COALESCE(NULLIF(users.handle, ''), NULLIF(excluded.handle, '')),
         gender = COALESCE(NULLIF(users.gender, ''), NULLIF(excluded.gender, '')),
         avatar_url = COALESCE(NULLIF(users.avatar_url, ''), NULLIF(excluded.avatar_url, '')),
         whatsapp = COALESCE(NULLIF(users.whatsapp, ''), NULLIF(excluded.whatsapp, '')),
         updated_at = excluded.updated_at`,
      [
        uid,
        tokenEmail || p.email || '',
        tokenName || p.displayName || '',
        safeMergeHandle,
        p.gender || '',
        p.avatarUrl || '',
        p.whatsapp || '',
        now,
        now,
      ]
    );

    if (Array.isArray(payload.progressEpisodes)) {
      for (const ep of payload.progressEpisodes) {
        const watchedSeed = clampWatchedDelta(ep.watchedSecondsDelta ?? ep.currentTime);
        const updatedAt = ep.updatedAt && ep.updatedAt > 0 ? Math.min(ep.updatedAt, now) : now;
        // CRITICAL: INSERT OR IGNORE guarantees existing cloud progress for (uid, show_id, episode_key) is NEVER overwritten
        await d1Query(
          `INSERT OR IGNORE INTO user_progress (
             uid, show_id, episode_key, show_title, season_number, episode_number,
             episode_id, episode_title, video_url, video_source_type, thumbnail_url,
             current_time, raw_video_time, duration, progress_percent, completed,
             is_next_episode_prompt, watched_seconds, updated_at
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            uid,
            ep.showId,
            ep.episodeKey,
            ep.showTitle || '',
            ep.seasonNumber ?? null,
            ep.episodeNumber ?? null,
            ep.episodeId ?? null,
            ep.episodeTitle ?? null,
            ep.videoUrl ?? null,
            ep.videoSourceType ?? null,
            ep.thumbnailUrl ?? null,
            sanitizeTime(ep.currentTime),
            sanitizeTime(ep.rawVideoTime ?? ep.currentTime),
            sanitizeTime(ep.duration),
            sanitizePercent(ep.progressPercent),
            ep.completed ? 1 : 0,
            ep.isNextEpisodePrompt ? 1 : 0,
            watchedSeed,
            updatedAt,
          ]
        );
      }
    }

    if (Array.isArray(payload.watchlist)) {
      for (const showId of payload.watchlist) {
        await d1Query(
          `INSERT OR IGNORE INTO user_watchlist (uid, show_id, added_at) VALUES (?, ?, ?)`,
          [uid, showId, now]
        );
      }
    }

    if (Array.isArray(payload.likes)) {
      for (const showId of payload.likes) {
        await d1Query(
          `INSERT OR IGNORE INTO user_likes (uid, show_id, liked_at) VALUES (?, ?, ?)`,
          [uid, showId, now]
        );
      }
    }

    const mergedState = await getUserState(uid, tokenEmail, tokenName);
    return { synced: true, mergedState };
  }

  // Local fallback store — identical non-destructive INSERT OR IGNORE semantics
  const store = readLocalStore();
  const prevUser = store.users[uid];
  const p = payload.profile || {};
  let localMergeHandle = prevUser?.handle || '';
  if (!localMergeHandle && p.handle) {
    const cleaned = normalizeUsername(p.handle);
    if (isValidUsernameFormat(cleaned)) {
      const targetLower = cleaned.toLowerCase();
      const clash = Object.values(store.users).some(
        (u) => u.uid !== uid && (u.handle || '').trim().toLowerCase() === targetLower
      );
      if (!clash) localMergeHandle = cleaned;
    }
  }
  store.users[uid] = {
    uid,
    email: prevUser?.email || tokenEmail || p.email || '',
    displayName: prevUser?.displayName || tokenName || p.displayName || '',
    handle: localMergeHandle,
    gender: prevUser?.gender || p.gender || '',
    avatarUrl: prevUser?.avatarUrl || p.avatarUrl || '',
    whatsapp: prevUser?.whatsapp || p.whatsapp || '',
    profileLockEnabled: prevUser?.profileLockEnabled || false,
    profileLockHash: prevUser?.profileLockHash || '',
    createdAt: prevUser?.createdAt || now,
    updatedAt: now,
  };

  if (Array.isArray(payload.progressEpisodes)) {
    for (const ep of payload.progressEpisodes) {
      const key = `${uid}::${ep.showId}::${ep.episodeKey}`;
      if (!store.progress[key]) {
        store.progress[key] = {
          uid,
          showId: ep.showId,
          episodeKey: ep.episodeKey,
          showTitle: ep.showTitle || '',
          seasonNumber: ep.seasonNumber,
          episodeNumber: ep.episodeNumber,
          episodeId: ep.episodeId,
          episodeTitle: ep.episodeTitle,
          videoUrl: ep.videoUrl,
          videoSourceType: ep.videoSourceType,
          thumbnailUrl: ep.thumbnailUrl,
          currentTime: sanitizeTime(ep.currentTime),
          rawVideoTime: sanitizeTime(ep.rawVideoTime ?? ep.currentTime),
          duration: sanitizeTime(ep.duration),
          progressPercent: sanitizePercent(ep.progressPercent),
          completed: Boolean(ep.completed),
          isNextEpisodePrompt: Boolean(ep.isNextEpisodePrompt),
          watchedSeconds: clampWatchedDelta(ep.watchedSecondsDelta ?? ep.currentTime),
          updatedAt: ep.updatedAt || now,
        };
      }
    }
  }

  if (Array.isArray(payload.watchlist)) {
    for (const showId of payload.watchlist) {
      const key = `${uid}::${showId}`;
      if (!store.watchlist[key]) {
        store.watchlist[key] = { uid, showId, addedAt: now };
      }
    }
  }

  if (Array.isArray(payload.likes)) {
    for (const showId of payload.likes) {
      const key = `${uid}::${showId}`;
      if (!store.likes[key]) {
        store.likes[key] = { uid, showId, likedAt: now };
      }
    }
  }

  persistLocalStore();
  const mergedState = await getUserState(uid, tokenEmail, tokenName);
  return { synced: true, mergedState };
}

export async function clearUserWatchlist(uid: string): Promise<void> {
  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    await d1Query(`DELETE FROM user_watchlist WHERE uid = ?`, [uid]);
    return;
  }
  const store = readLocalStore();
  for (const key of Object.keys(store.watchlist)) {
    if (store.watchlist[key].uid === uid) delete store.watchlist[key];
  }
  persistLocalStore();
}

export async function clearUserHistory(uid: string): Promise<void> {
  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    await d1Query(`DELETE FROM user_progress WHERE uid = ?`, [uid]);
    return;
  }
  const store = readLocalStore();
  for (const key of Object.keys(store.progress)) {
    if (store.progress[key].uid === uid) delete store.progress[key];
  }
  persistLocalStore();
}

export async function removeUserShowHistory(uid: string, showId: string): Promise<void> {
  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    await d1Query(`DELETE FROM user_progress WHERE uid = ? AND show_id = ?`, [uid, showId]);
    return;
  }
  const store = readLocalStore();
  for (const key of Object.keys(store.progress)) {
    if (store.progress[key].uid === uid && store.progress[key].showId === showId) {
      delete store.progress[key];
    }
  }
  persistLocalStore();
}

/**
 * Zero-extra-write real Top 10 watch-time aggregation:
 * Aggregates `SUM(watched_seconds)` directly from `user_progress` (which was already updated
 * during the 60-second progress flush). Caller caches this result for 15 minutes.
 */
export async function computeTop10Rankings(): Promise<Top10Response> {
  const now = Date.now();
  const cutoff24h = now - 24 * 60 * 60 * 1000;

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    const rows = await d1Query<{
      show_id: string;
      total_watched: number;
      recent_watched: number;
      unique_viewers: number;
    }>(
      `SELECT
         show_id,
         SUM(watched_seconds) AS total_watched,
         SUM(CASE WHEN updated_at >= ? THEN watched_seconds ELSE 0 END) AS recent_watched,
         COUNT(DISTINCT uid) AS unique_viewers
       FROM user_progress
       WHERE watched_seconds > 0
       GROUP BY show_id
       ORDER BY total_watched DESC
       LIMIT 100`,
      [cutoff24h]
    );

    const mapped: Top10RankingEntry[] = rows.map((r) => ({
      showId: String(r.show_id),
      totalWatchedSeconds: Math.round(Number(r.total_watched) || 0),
      recent24hWatchedSeconds: Math.round(Number(r.recent_watched) || 0),
      uniqueViewers: Number(r.unique_viewers) || 0,
    }));

    const trending24h = [...mapped]
      .filter((r) => r.recent24hWatchedSeconds > 0)
      .sort((a, b) => b.recent24hWatchedSeconds - a.recent24hWatchedSeconds)
      .slice(0, 30);

    return {
      allTime: mapped.slice(0, 50),
      trending24h,
      generatedAt: now,
    };
  }

  // Local fallback aggregation
  const store = readLocalStore();
  const agg = new Map<
    string,
    { total: number; recent: number; viewers: Set<string> }
  >();

  for (const row of Object.values(store.progress)) {
    const secs = Number(row.watchedSeconds) || 0;
    if (secs <= 0) continue;
    let entry = agg.get(row.showId);
    if (!entry) {
      entry = { total: 0, recent: 0, viewers: new Set() };
      agg.set(row.showId, entry);
    }
    entry.total += secs;
    if ((row.updatedAt || 0) >= cutoff24h) {
      entry.recent += secs;
    }
    entry.viewers.add(row.uid);
  }

  const allTime: Top10RankingEntry[] = Array.from(agg.entries())
    .map(([showId, v]) => ({
      showId,
      totalWatchedSeconds: Math.round(v.total),
      recent24hWatchedSeconds: Math.round(v.recent),
      uniqueViewers: v.viewers.size,
    }))
    .sort((a, b) => b.totalWatchedSeconds - a.totalWatchedSeconds)
    .slice(0, 50);

  const trending24h = [...allTime]
    .filter((r) => r.recent24hWatchedSeconds > 0)
    .sort((a, b) => b.recent24hWatchedSeconds - a.recent24hWatchedSeconds)
    .slice(0, 30);

  return {
    allTime,
    trending24h,
    generatedAt: now,
  };
}

export async function getCatalogBundle(): Promise<CatalogBundle> {
  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    const metaRows = await d1Query<{ version: number; updated_at: number }>(
      `SELECT version, updated_at FROM catalog_meta WHERE id = 1 LIMIT 1`
    );
    const sliceRows = await d1Query<{ slice: string; payload: string }>(
      `SELECT slice, payload FROM catalog_state`
    );

    const slices: Partial<Record<CatalogSliceName, unknown>> = {};
    for (const row of sliceRows) {
      try {
        slices[row.slice as CatalogSliceName] = JSON.parse(row.payload);
      } catch {
        // Ignore corrupt JSON slice
      }
    }

    return {
      version: Number(metaRows[0]?.version) || 1,
      updatedAt: Number(metaRows[0]?.updated_at) || 0,
      slices,
    };
  }

  const store = readLocalStore();
  const slices: Partial<Record<CatalogSliceName, unknown>> = {};
  for (const [k, v] of Object.entries(store.catalogSlices)) {
    if (v) slices[k as CatalogSliceName] = v.payload;
  }
  return {
    version: store.catalogVersion,
    updatedAt: store.catalogUpdatedAt,
    slices,
  };
}

export async function saveCatalogSlice(
  slice: CatalogSliceName,
  payload: unknown
): Promise<{ version: number; updatedAt: number }> {
  const now = Date.now();

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    const metaRows = await d1Query<{ version: number }>(
      `SELECT version FROM catalog_meta WHERE id = 1 LIMIT 1`
    );
    const nextVersion = (Number(metaRows[0]?.version) || 1) + 1;

    await d1Query(
      `INSERT INTO catalog_state (slice, payload, version, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(slice) DO UPDATE SET
         payload = excluded.payload,
         version = excluded.version,
         updated_at = excluded.updated_at`,
      [slice, JSON.stringify(payload), nextVersion, now]
    );

    await d1Query(
      `INSERT INTO catalog_meta (id, version, updated_at)
       VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         version = excluded.version,
         updated_at = excluded.updated_at`,
      [nextVersion, now]
    );

    return { version: nextVersion, updatedAt: now };
  }

  const store = readLocalStore();
  const nextVersion = (store.catalogVersion || 1) + 1;
  store.catalogVersion = nextVersion;
  store.catalogUpdatedAt = now;
  store.catalogSlices[slice] = {
    payload,
    version: nextVersion,
    updatedAt: now,
  };
  persistLocalStore();
  return { version: nextVersion, updatedAt: now };
}

// =========================================================================
// Salted PBKDF2-SHA256 Hashing Helpers (Cross-compatible with Cloudflare Worker)
// =========================================================================

const PBKDF2_ITERATIONS = 100_000;

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  if (!aHex || !bHex || aHex.length !== bHex.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(aHex, 'hex'), Buffer.from(bHex, 'hex'));
  } catch {
    return false;
  }
}

function hashFourDigitCode(code: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.pbkdf2Sync(code, salt, PBKDF2_ITERATIONS, 32, 'sha256').toString('hex');
  return `pbkdf2:sha256:${PBKDF2_ITERATIONS}:${salt}:${derived}`;
}

function verifyFourDigitCodeHash(code: string, storedHash: string): boolean {
  if (!storedHash) return false;
  if (storedHash.startsWith('pbkdf2:sha256:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 5) return false;
    const iterations = Number(parts[2]);
    const salt = parts[3];
    const expectedHex = parts[4];
    if (!Number.isFinite(iterations) || iterations < 1000 || !salt || !expectedHex) return false;
    try {
      const derived = crypto.pbkdf2Sync(code, salt, iterations, 32, 'sha256');
      const expected = Buffer.from(expectedHex, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }
  if (storedHash.startsWith('scrypt:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    try {
      const derived = crypto.scryptSync(code, salt, 32);
      const expected = Buffer.from(expectedHex, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }
  return false;
}

// =========================================================================
// Rate Limiting & Brute-Force Protection (Cloudflare D1 + Local Fallback)
// =========================================================================

const PIN_MAX_FAILURES = 5;
const PIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

async function clearRateLimitKey(key: string): Promise<void> {
  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    await d1Query(`DELETE FROM rate_limits WHERE key = ?`, [key]);
    return;
  }
  const store = readLocalStore();
  if (store.rateLimits[key]) {
    delete store.rateLimits[key];
    persistLocalStore();
  }
}

export async function consumeIpRateLimit(
  bucket: string,
  rawIp: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfterSeconds?: number }> {
  const cleanIp = (rawIp || 'unknown').trim() || 'unknown';
  const key = `${bucket}:${sha256Hex(cleanIp).slice(0, 32)}`;
  const now = Date.now();

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    const rows = await d1Query<{ count: number; window_start: number; locked_until: number }>(
      `SELECT count, window_start, locked_until FROM rate_limits WHERE key = ? LIMIT 1`,
      [key]
    );
    const existing = rows[0];
    if (existing && Number(existing.window_start) + windowMs > now) {
      const count = Number(existing.count) || 0;
      if (count >= maxRequests) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((Number(existing.window_start) + windowMs - now) / 1000)
        );
        return { allowed: false, retryAfterSeconds };
      }
      await d1Query(`UPDATE rate_limits SET count = count + 1 WHERE key = ?`, [key]);
      return { allowed: true };
    }

    await d1Query(
      `INSERT INTO rate_limits (key, count, window_start, locked_until)
       VALUES (?, 1, ?, 0)
       ON CONFLICT(key) DO UPDATE SET
         count = 1,
         window_start = excluded.window_start,
         locked_until = 0`,
      [key, now]
    );
    return { allowed: true };
  }

  const store = readLocalStore();
  const existing = store.rateLimits[key];
  if (existing && existing.windowStart + windowMs > now) {
    if (existing.count >= maxRequests) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((existing.windowStart + windowMs - now) / 1000)
      );
      return { allowed: false, retryAfterSeconds };
    }
    existing.count += 1;
    persistLocalStore();
    return { allowed: true };
  }

  store.rateLimits[key] = { count: 1, windowStart: now, lockedUntil: 0 };
  persistLocalStore();
  return { allowed: true };
}

// =========================================================================
// Profile 4-Digit PIN Storage, Verification, Disable & Reset (Cloudflare D1)
// =========================================================================

export async function setUserProfilePin(
  uid: string,
  pin: string,
  tokenEmail = '',
  tokenName = ''
): Promise<{ enabled: true }> {
  if (!/^\d{4}$/.test(pin)) {
    throw new Error('PIN must be exactly 4 digits');
  }
  const now = Date.now();
  const pinHash = hashFourDigitCode(pin);

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    await d1Query(
      `INSERT INTO users (uid, email, display_name, handle, gender, avatar_url, whatsapp, profile_lock_enabled, profile_lock_hash, created_at, updated_at)
       VALUES (?, ?, ?, '', '', '', '', 1, ?, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET
         profile_lock_enabled = 1,
         profile_lock_hash = excluded.profile_lock_hash,
         updated_at = excluded.updated_at`,
      [uid, tokenEmail, tokenName, pinHash, now, now]
    );
    await clearRateLimitKey(`pin:${uid}`);
    return { enabled: true };
  }

  const store = readLocalStore();
  const prev = store.users[uid] || {
    uid,
    email: tokenEmail,
    displayName: tokenName,
    handle: '',
    gender: '',
    avatarUrl: '',
    whatsapp: '',
    profileLockEnabled: false,
    profileLockHash: '',
    createdAt: now,
    updatedAt: now,
  };
  store.users[uid] = {
    ...prev,
    profileLockEnabled: true,
    profileLockHash: pinHash,
    updatedAt: now,
  };
  delete store.rateLimits[`pin:${uid}`];
  persistLocalStore();
  return { enabled: true };
}

export async function verifyUserProfilePinWithStatus(
  uid: string,
  pin: string
): Promise<{ valid: boolean; locked?: boolean; retryAfterSeconds?: number; error?: string }> {
  const rateKey = `pin:${uid}`;
  const now = Date.now();

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    const limitRows = await d1Query<{ count: number; window_start: number; locked_until: number }>(
      `SELECT count, window_start, locked_until FROM rate_limits WHERE key = ? LIMIT 1`,
      [rateKey]
    );
    const limitRow = limitRows[0];
    if (limitRow && Number(limitRow.locked_until) > now) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((Number(limitRow.locked_until) - now) / 1000)
      );
      return {
        valid: false,
        locked: true,
        retryAfterSeconds,
        error: 'Too many incorrect PIN attempts. Please try again later.',
      };
    }

    const rows = await d1Query<{ profile_lock_hash: string | null; profile_lock_enabled: number }>(
      `SELECT profile_lock_hash, profile_lock_enabled FROM users WHERE uid = ? LIMIT 1`,
      [uid]
    );
    const row = rows[0];
    if (!row || !row.profile_lock_enabled || !row.profile_lock_hash) {
      return { valid: false };
    }

    const valid = /^\d{4}$/.test(pin) && verifyFourDigitCodeHash(pin, row.profile_lock_hash);
    if (valid) {
      if (limitRow) {
        await d1Query(`DELETE FROM rate_limits WHERE key = ?`, [rateKey]);
      }
      return { valid: true };
    }

    const windowFresh = Boolean(limitRow && Number(limitRow.window_start) + PIN_LOCKOUT_MS > now);
    const nextCount = windowFresh ? (Number(limitRow!.count) || 0) + 1 : 1;
    const windowStart = windowFresh ? Number(limitRow!.window_start) : now;
    const lockedUntil = nextCount >= PIN_MAX_FAILURES ? now + PIN_LOCKOUT_MS : 0;

    await d1Query(
      `INSERT INTO rate_limits (key, count, window_start, locked_until)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         count = excluded.count,
         window_start = excluded.window_start,
         locked_until = excluded.locked_until`,
      [rateKey, nextCount, windowStart, lockedUntil]
    );

    if (lockedUntil > 0) {
      return {
        valid: false,
        locked: true,
        retryAfterSeconds: Math.ceil(PIN_LOCKOUT_MS / 1000),
        error: 'Too many incorrect PIN attempts. Please try again later.',
      };
    }
    return { valid: false };
  }

  const store = readLocalStore();
  const limitRow = store.rateLimits[rateKey];
  if (limitRow && limitRow.lockedUntil > now) {
    const retryAfterSeconds = Math.max(1, Math.ceil((limitRow.lockedUntil - now) / 1000));
    return {
      valid: false,
      locked: true,
      retryAfterSeconds,
      error: 'Too many incorrect PIN attempts. Please try again later.',
    };
  }

  const u = store.users[uid];
  if (!u || !u.profileLockEnabled || !u.profileLockHash) {
    return { valid: false };
  }

  const valid = /^\d{4}$/.test(pin) && verifyFourDigitCodeHash(pin, u.profileLockHash);
  if (valid) {
    if (limitRow) {
      delete store.rateLimits[rateKey];
      persistLocalStore();
    }
    return { valid: true };
  }

  const windowFresh = Boolean(limitRow && limitRow.windowStart + PIN_LOCKOUT_MS > now);
  const nextCount = windowFresh ? limitRow!.count + 1 : 1;
  const windowStart = windowFresh ? limitRow!.windowStart : now;
  const lockedUntil = nextCount >= PIN_MAX_FAILURES ? now + PIN_LOCKOUT_MS : 0;
  store.rateLimits[rateKey] = { count: nextCount, windowStart, lockedUntil };
  persistLocalStore();

  if (lockedUntil > 0) {
    return {
      valid: false,
      locked: true,
      retryAfterSeconds: Math.ceil(PIN_LOCKOUT_MS / 1000),
      error: 'Too many incorrect PIN attempts. Please try again later.',
    };
  }
  return { valid: false };
}

export async function verifyUserProfilePin(uid: string, pin: string): Promise<boolean> {
  const res = await verifyUserProfilePinWithStatus(uid, pin);
  return res.valid;
}

export async function disableUserProfilePin(
  uid: string,
  currentPin: string
): Promise<{ disabled: boolean; locked?: boolean; retryAfterSeconds?: number; error?: string }> {
  const check = await verifyUserProfilePinWithStatus(uid, currentPin);
  if (check.locked) {
    return {
      disabled: false,
      locked: true,
      retryAfterSeconds: check.retryAfterSeconds,
      error: check.error || 'Too many incorrect PIN attempts. Please try again later.',
    };
  }
  if (!check.valid) {
    return { disabled: false, error: 'Incorrect PIN. Please try again.' };
  }
  const now = Date.now();
  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    await d1Query(
      `UPDATE users SET profile_lock_enabled = 0, profile_lock_hash = NULL, updated_at = ? WHERE uid = ?`,
      [now, uid]
    );
    await clearRateLimitKey(`pin:${uid}`);
    return { disabled: true };
  }

  const store = readLocalStore();
  if (store.users[uid]) {
    store.users[uid].profileLockEnabled = false;
    store.users[uid].profileLockHash = '';
    store.users[uid].updatedAt = now;
  }
  delete store.rateLimits[`pin:${uid}`];
  persistLocalStore();
  return { disabled: true };
}

export async function resetUserProfilePin(
  uid: string,
  newPin?: string,
  tokenEmail = '',
  tokenName = ''
): Promise<{ enabled: boolean }> {
  const now = Date.now();
  if (newPin !== undefined && newPin !== '') {
    if (!/^\d{4}$/.test(newPin)) {
      throw new Error('New PIN must be exactly 4 digits');
    }
    await setUserProfilePin(uid, newPin, tokenEmail, tokenName);
    return { enabled: true };
  }

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    await d1Query(
      `UPDATE users SET profile_lock_enabled = 0, profile_lock_hash = NULL, updated_at = ? WHERE uid = ?`,
      [now, uid]
    );
    await clearRateLimitKey(`pin:${uid}`);
    return { enabled: false };
  }

  const store = readLocalStore();
  if (store.users[uid]) {
    store.users[uid].profileLockEnabled = false;
    store.users[uid].profileLockHash = '';
    store.users[uid].updatedAt = now;
  }
  delete store.rateLimits[`pin:${uid}`];
  persistLocalStore();
  return { enabled: false };
}

// =========================================================================
// 4-Digit Email OTP Verification (Persisted in Cloudflare D1 / Local Fallback)
// =========================================================================

export type OtpPurpose = 'signup' | 'pin_reset';

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_VERIFIED_GRACE_MS = 30 * 60 * 1000; // 30 minutes
const OTP_RESEND_COOLDOWN_MS = 20 * 1000; // 20 seconds
const OTP_MAX_ATTEMPTS = 5;

async function deliverOtpEmail(
  email: string,
  code: string,
  purpose: OtpPurpose,
  platformName = 'Dizi Urdu'
): Promise<{ delivery: 'email' | 'dev_preview'; devCode?: string }> {
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const fromEmail = (process.env.OTP_FROM_EMAIL || `${platformName} <onboarding@resend.dev>`).trim();

  const subject =
    purpose === 'signup'
      ? `${code} is your ${platformName} verification code`
      : `${code} is your ${platformName} Profile PIN reset code`;

  const heading =
    purpose === 'signup'
      ? `Verify your email for ${platformName}`
      : `Reset your ${platformName} Profile PIN`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#0d0e11; color:#ffffff; padding:32px; border-radius:12px; max-width:460px; margin:0 auto;">
      <h2 style="margin:0 0 12px; font-size:20px; color:#ffffff;">${heading}</h2>
      <p style="margin:0 0 24px; font-size:14px; color:#d4d4d8; line-height:1.5;">
        Enter this 4-digit verification code in the app. It expires in 10 minutes.
      </p>
      <div style="background:#18181b; border:1px solid #27272a; border-radius:10px; padding:18px; text-align:center; font-size:32px; font-weight:800; letter-spacing:10px; color:#ffffff;">
        ${code}
      </div>
      <p style="margin:24px 0 0; font-size:12px; color:#71717a;">
        If you didn't request this code, you can safely ignore this email.
      </p>
    </div>
  `;

  if (resendKey) {
    let res: globalThis.Response;
    try {
      res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [email],
          subject,
          html,
        }),
      });
    } catch (err) {
      console.warn('[OTP] Resend network error:', err);
      throw new Error('Failed to send verification email. Please try again.');
    }

    if (res.ok) {
      return { delivery: 'email' };
    }
    const errText = await res.text().catch(() => '');
    console.warn(`[OTP] Resend delivery failed (${res.status}):`, errText.slice(0, 200));
    throw new Error('Failed to send verification email. Please try again.');
  }

  // Only when RESEND_API_KEY is NOT configured, return dev_preview for local preview
  return { delivery: 'dev_preview', devCode: code };
}

export async function createAndSendEmailOtp(
  rawEmail: string,
  purpose: OtpPurpose,
  platformName = 'Dizi Urdu'
): Promise<{
  sent: boolean;
  delivery?: 'email' | 'dev_preview';
  devCode?: string;
  retryAfterSeconds?: number;
  deliveryFailed?: boolean;
  error?: string;
}> {
  const email = rawEmail.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { sent: false, error: 'Please enter a valid email address.' };
  }
  const now = Date.now();

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    const prevRows = await d1Query<{ last_sent_at: number }>(
      `SELECT last_sent_at FROM otp_verifications WHERE email = ? AND purpose = ? LIMIT 1`,
      [email, purpose]
    );
    const prev = prevRows[0];
    if (prev && now - Number(prev.last_sent_at) < OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - Number(prev.last_sent_at))) / 1000);
      return {
        sent: false,
        retryAfterSeconds: waitSec,
        error: `Please wait ${waitSec}s before requesting a new code.`,
      };
    }

    const code = String(crypto.randomInt(1000, 10000));
    const codeHash = hashFourDigitCode(code);
    const expiresAt = now + OTP_TTL_MS;

    let sentInfo: { delivery: 'email' | 'dev_preview'; devCode?: string };
    try {
      sentInfo = await deliverOtpEmail(email, code, purpose, platformName);
    } catch (err: any) {
      return {
        sent: false,
        deliveryFailed: true,
        error: err?.message || 'Failed to send verification email. Please try again.',
      };
    }

    await d1Query(
      `INSERT INTO otp_verifications (email, purpose, code_hash, expires_at, attempts, last_sent_at, verified)
       VALUES (?, ?, ?, ?, 0, ?, 0)
       ON CONFLICT(email, purpose) DO UPDATE SET
         code_hash = excluded.code_hash,
         expires_at = excluded.expires_at,
         attempts = 0,
         last_sent_at = excluded.last_sent_at,
         verified = 0`,
      [email, purpose, codeHash, expiresAt, now]
    );

    return {
      sent: true,
      delivery: sentInfo.delivery,
      ...(sentInfo.devCode ? { devCode: sentInfo.devCode } : {}),
    };
  }

  const store = readLocalStore();
  const key = `${email}::${purpose}`;
  const prev = store.otpVerifications[key];
  if (prev && now - prev.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - prev.lastSentAt)) / 1000);
    return {
      sent: false,
      retryAfterSeconds: waitSec,
      error: `Please wait ${waitSec}s before requesting a new code.`,
    };
  }

  const code = String(crypto.randomInt(1000, 10000));
  const codeHash = hashFourDigitCode(code);
  const expiresAt = now + OTP_TTL_MS;

  let sentInfo: { delivery: 'email' | 'dev_preview'; devCode?: string };
  try {
    sentInfo = await deliverOtpEmail(email, code, purpose, platformName);
  } catch (err: any) {
    return {
      sent: false,
      deliveryFailed: true,
      error: err?.message || 'Failed to send verification email. Please try again.',
    };
  }

  store.otpVerifications[key] = {
    email,
    purpose,
    codeHash,
    expiresAt,
    attempts: 0,
    lastSentAt: now,
    verified: false,
  };
  persistLocalStore();

  return {
    sent: true,
    delivery: sentInfo.delivery,
    ...(sentInfo.devCode ? { devCode: sentInfo.devCode } : {}),
  };
}

export async function verifyEmailOtp(
  rawEmail: string,
  purpose: OtpPurpose,
  code: string
): Promise<{ verified: boolean; verificationToken?: string; error?: string }> {
  const email = rawEmail.trim().toLowerCase();
  const cleanCode = code.trim();
  if (!email || !/^\d{4}$/.test(cleanCode)) {
    return { verified: false, error: 'Please enter the 4-digit verification code.' };
  }
  const now = Date.now();

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    const rows = await d1Query<{
      code_hash: string;
      expires_at: number;
      attempts: number;
      verified: number;
    }>(
      `SELECT code_hash, expires_at, attempts, verified FROM otp_verifications WHERE email = ? AND purpose = ? LIMIT 1`,
      [email, purpose]
    );
    const row = rows[0];
    if (!row || Number(row.verified) === 1) {
      return { verified: false, error: 'No verification code found. Please request a new code.' };
    }
    if (Number(row.expires_at) < now) {
      await d1Query(`DELETE FROM otp_verifications WHERE email = ? AND purpose = ?`, [email, purpose]);
      return { verified: false, error: 'Verification code expired. Please request a new code.' };
    }
    if (Number(row.attempts) >= OTP_MAX_ATTEMPTS) {
      return { verified: false, error: 'Too many incorrect attempts. Please request a new code.' };
    }
    if (!verifyFourDigitCodeHash(cleanCode, String(row.code_hash || ''))) {
      await d1Query(
        `UPDATE otp_verifications SET attempts = attempts + 1 WHERE email = ? AND purpose = ?`,
        [email, purpose]
      );
      return { verified: false, error: 'Incorrect 4-digit code. Please try again.' };
    }

    const verificationToken = `otpver_${crypto.randomBytes(24).toString('hex')}`;
    const storedTokenHash = `tok:${sha256Hex(verificationToken)}`;
    await d1Query(
      `UPDATE otp_verifications SET verified = 1, code_hash = ?, expires_at = ? WHERE email = ? AND purpose = ?`,
      [storedTokenHash, now + OTP_VERIFIED_GRACE_MS, email, purpose]
    );
    return { verified: true, verificationToken };
  }

  const store = readLocalStore();
  const key = `${email}::${purpose}`;
  const row = store.otpVerifications[key];

  if (!row || row.verified) {
    return { verified: false, error: 'No verification code found. Please request a new code.' };
  }
  if (row.expiresAt < now) {
    delete store.otpVerifications[key];
    persistLocalStore();
    return { verified: false, error: 'Verification code expired. Please request a new code.' };
  }
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    return { verified: false, error: 'Too many incorrect attempts. Please request a new code.' };
  }
  if (!verifyFourDigitCodeHash(cleanCode, row.codeHash)) {
    row.attempts += 1;
    persistLocalStore();
    return { verified: false, error: 'Incorrect 4-digit code. Please try again.' };
  }

  const verificationToken = `otpver_${crypto.randomBytes(24).toString('hex')}`;
  row.verified = true;
  row.codeHash = `tok:${sha256Hex(verificationToken)}`;
  row.expiresAt = now + OTP_VERIFIED_GRACE_MS;
  persistLocalStore();
  return { verified: true, verificationToken };
}

export async function assertSignupOtpVerifiedIfPending(
  rawEmail: string,
  firebaseEmailVerified: boolean,
  otpVerificationToken?: string
): Promise<{ ok: boolean; error?: string }> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) return { ok: true };
  const now = Date.now();

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    const rows = await d1Query<{ code_hash: string; expires_at: number; verified: number }>(
      `SELECT code_hash, expires_at, verified FROM otp_verifications WHERE email = ? AND purpose = 'signup' LIMIT 1`,
      [email]
    );
    const row = rows[0];
    if (!row) return { ok: true };

    if (Number(row.expires_at) < now) {
      await d1Query(`DELETE FROM otp_verifications WHERE email = ? AND purpose = 'signup'`, [email]);
      return { ok: true };
    }

    if (firebaseEmailVerified) {
      if (Number(row.verified) === 1) {
        await d1Query(`DELETE FROM otp_verifications WHERE email = ? AND purpose = 'signup'`, [email]);
      }
      return { ok: true };
    }

    if (Number(row.verified) !== 1) {
      return { ok: false, error: 'Please verify your email verification code first.' };
    }

    if (otpVerificationToken && typeof row.code_hash === 'string' && row.code_hash.startsWith('tok:')) {
      if (!timingSafeHexEqual(sha256Hex(otpVerificationToken.trim()), row.code_hash.slice(4))) {
        return { ok: false, error: 'Invalid email verification token.' };
      }
    }

    await d1Query(`DELETE FROM otp_verifications WHERE email = ? AND purpose = 'signup'`, [email]);
    return { ok: true };
  }

  const store = readLocalStore();
  const key = `${email}::signup`;
  const row = store.otpVerifications[key];
  if (!row) return { ok: true };

  if (row.expiresAt < now) {
    delete store.otpVerifications[key];
    persistLocalStore();
    return { ok: true };
  }

  if (firebaseEmailVerified) {
    if (row.verified) {
      delete store.otpVerifications[key];
      persistLocalStore();
    }
    return { ok: true };
  }

  if (!row.verified) {
    return { ok: false, error: 'Please verify your email verification code first.' };
  }

  if (otpVerificationToken && row.codeHash.startsWith('tok:')) {
    if (!timingSafeHexEqual(sha256Hex(otpVerificationToken.trim()), row.codeHash.slice(4))) {
      return { ok: false, error: 'Invalid email verification token.' };
    }
  }

  delete store.otpVerifications[key];
  persistLocalStore();
  return { ok: true };
}

export async function consumeVerifiedPinResetOtp(
  rawEmail: string,
  otpVerificationToken?: string
): Promise<{ ok: boolean; error?: string }> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) {
    return { ok: false, error: 'Account email is required for OTP verification.' };
  }
  const now = Date.now();

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    const rows = await d1Query<{ code_hash: string; expires_at: number; verified: number }>(
      `SELECT code_hash, expires_at, verified FROM otp_verifications WHERE email = ? AND purpose = 'pin_reset' LIMIT 1`,
      [email]
    );
    const row = rows[0];
    if (!row || Number(row.verified) !== 1 || Number(row.expires_at) < now) {
      return { ok: false, error: 'Please verify your 4-digit PIN reset code first.' };
    }
    if (
      otpVerificationToken &&
      typeof row.code_hash === 'string' &&
      row.code_hash.startsWith('tok:') &&
      !timingSafeHexEqual(sha256Hex(otpVerificationToken.trim()), row.code_hash.slice(4))
    ) {
      return { ok: false, error: 'Invalid PIN reset verification token.' };
    }
    await d1Query(`DELETE FROM otp_verifications WHERE email = ? AND purpose = 'pin_reset'`, [email]);
    return { ok: true };
  }

  const store = readLocalStore();
  const key = `${email}::pin_reset`;
  const row = store.otpVerifications[key];
  if (!row || !row.verified || row.expiresAt < now) {
    return { ok: false, error: 'Please verify your 4-digit PIN reset code first.' };
  }
  if (
    otpVerificationToken &&
    row.codeHash.startsWith('tok:') &&
    !timingSafeHexEqual(sha256Hex(otpVerificationToken.trim()), row.codeHash.slice(4))
  ) {
    return { ok: false, error: 'Invalid PIN reset verification token.' };
  }
  delete store.otpVerifications[key];
  persistLocalStore();
  return { ok: true };
}

// =========================================================================
// Full Online Account Deletion (Cloudflare D1 Cleanup)
// =========================================================================

export async function deleteUserAccountData(uid: string, email = ''): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    await d1Query(`DELETE FROM user_progress WHERE uid = ?`, [uid]);
    await d1Query(`DELETE FROM user_watchlist WHERE uid = ?`, [uid]);
    await d1Query(`DELETE FROM user_likes WHERE uid = ?`, [uid]);
    await d1Query(`DELETE FROM tv_sessions WHERE uid = ?`, [uid]);
    await d1Query(`DELETE FROM rate_limits WHERE key = ?`, [`pin:${uid}`]);
    if (cleanEmail) {
      await d1Query(`DELETE FROM otp_verifications WHERE email = ?`, [cleanEmail]);
    }
    await d1Query(`DELETE FROM users WHERE uid = ?`, [uid]);
    return;
  }

  const store = readLocalStore();
  delete store.users[uid];
  delete store.rateLimits[`pin:${uid}`];
  for (const k of Object.keys(store.progress)) {
    if (store.progress[k].uid === uid) delete store.progress[k];
  }
  for (const k of Object.keys(store.watchlist)) {
    if (store.watchlist[k].uid === uid) delete store.watchlist[k];
  }
  for (const k of Object.keys(store.likes)) {
    if (store.likes[k].uid === uid) delete store.likes[k];
  }
  if (cleanEmail) {
    for (const k of Object.keys(store.otpVerifications)) {
      if (store.otpVerifications[k].email === cleanEmail) delete store.otpVerifications[k];
    }
  }
  persistLocalStore();
}


