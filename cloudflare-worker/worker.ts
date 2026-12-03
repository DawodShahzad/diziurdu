// Ready-to-deploy Cloudflare Worker with native D1 (`env.DB`) binding & Firebase ID token verification.
// Zero external dependencies required — uses Cloudflare WebCrypto & Edge Cache API directly.

export interface Env {
  DB: D1Database;
  FIREBASE_PROJECT_ID: string;
  ADMIN_EMAILS?: string;
  ALLOWED_ORIGINS?: string;
}

interface VerifiedUser {
  uid: string;
  email: string;
  name?: string;
}

interface CachedJwks {
  keys: JsonWebKey[];
  expiresAt: number;
}

const VALID_ID_RE = /^[a-zA-Z0-9._:@-]{1,128}$/;
const ALLOWED_SLICES = new Set(['shows', 'feeds', 'categories', 'notifications', 'settings']);
const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let jwksCache: CachedJwks | null = null;

function base64UrlToUint8Array(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const raw = atob(padded);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const bytes = base64UrlToUint8Array(segment);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

async function getFirebaseJwks(): Promise<JsonWebKey[]> {
  const now = Date.now();
  if (jwksCache && jwksCache.expiresAt > now) {
    return jwksCache.keys;
  }
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new Error('Failed to fetch Firebase JWKS');
  const data = (await res.json()) as { keys?: JsonWebKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache = { keys, expiresAt: now + 60 * 60 * 1000 };
  return keys;
}

async function verifyFirebaseToken(token: string, projectId: string): Promise<VerifiedUser> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed JWT');
  const [headerB64, payloadB64, sigB64] = parts;

  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  if (header.alg !== 'RS256' || !header.kid) throw new Error('Unsupported JWT algorithm');

  const payload = decodeBase64UrlJson<{
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    email?: string;
    name?: string;
  }>(payloadB64);

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) throw new Error('Token expired');
  if (payload.aud !== projectId) throw new Error('Token audience mismatch');
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Token issuer mismatch');
  }
  if (!payload.sub || payload.sub.length > 128) throw new Error('Invalid subject');

  const keys = await getFirebaseJwks();
  const jwk = keys.find((k: any) => k.kid === header.kid);
  if (!jwk) throw new Error('Signing key not found');

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signedData = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signature = base64UrlToUint8Array(sigB64);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signature, signedData);
  if (!valid) throw new Error('Invalid JWT signature');

  return {
    uid: payload.sub,
    email: (payload.email || '').trim().toLowerCase(),
    name: payload.name,
  };
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  const allowedRaw = (env.ALLOWED_ORIGINS || '').trim();
  let allowOrigin = '';
  if (origin && allowedRaw) {
    const allowed = allowedRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowed.includes(origin)) allowOrigin = origin;
  }
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    Vary: 'Origin',
  };
  if (allowOrigin) headers['Access-Control-Allow-Origin'] = allowOrigin;
  return headers;
}

function jsonResponse(
  body: unknown,
  status: number,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
  });
}

function cleanId(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const s = val.trim();
  return s && VALID_ID_RE.test(s) ? s : null;
}

function clampDelta(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(180, Math.round(v * 100) / 100) : 0;
}

function cleanTime(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0;
}

function cleanPct(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 0;
}

async function authenticate(request: Request, env: Env): Promise<VerifiedUser | null> {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  try {
    return await verifyFirebaseToken(auth.slice(7).trim(), env.FIREBASE_PROJECT_ID);
  } catch {
    return null;
  }
}

async function hydrateUser(env: Env, user: VerifiedUser) {
  const now = Date.now();
  const [userRes, progressRes, watchlistRes, likesRes] = await env.DB.batch([
    env.DB.prepare(
      `SELECT uid, email, display_name, handle, avatar_url, whatsapp, profile_lock_enabled, profile_lock_hash
       FROM users WHERE uid = ? LIMIT 1`
    ).bind(user.uid),
    env.DB.prepare(
      `SELECT show_id, episode_key, show_title, season_number, episode_number, episode_id, episode_title,
              video_url, video_source_type, thumbnail_url, current_time, raw_video_time, duration,
              progress_percent, completed, is_next_episode_prompt, updated_at
       FROM user_progress WHERE uid = ? ORDER BY updated_at DESC`
    ).bind(user.uid),
    env.DB.prepare(`SELECT show_id FROM user_watchlist WHERE uid = ? ORDER BY added_at DESC`).bind(
      user.uid
    ),
    env.DB.prepare(`SELECT show_id FROM user_likes WHERE uid = ? ORDER BY liked_at DESC`).bind(
      user.uid
    ),
  ]);

  const u = (userRes.results?.[0] || null) as Record<string, any> | null;
  return {
    uid: user.uid,
    profile: {
      email: u?.email || user.email,
      displayName: u?.display_name || user.name || '',
      handle: u?.handle || '',
      avatarUrl: u?.avatar_url || '',
      whatsapp: u?.whatsapp || '',
      profileLockEnabled: Boolean(u?.profile_lock_enabled),
      profileLockHash: u?.profile_lock_hash || '',
    },
    progressRows: ((progressRes.results || []) as Record<string, any>[]).map((r) => ({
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
    watchlist: ((watchlistRes.results || []) as Array<{ show_id: string }>).map((r) =>
      String(r.show_id)
    ),
    likes: ((likesRes.results || []) as Array<{ show_id: string }>).map((r) => String(r.show_id)),
    serverTime: now,
  };
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname === '/api/health' && request.method === 'GET') {
      return jsonResponse({ ok: true, storage: 'cloudflare_d1_worker' }, 200, cors);
    }

    // Public versioned catalog with Edge cache + 304 Not Modified
    if (pathname === '/api/catalog' && request.method === 'GET') {
      const cache = caches.default;
      const cacheKey = new Request(`${url.origin}/api/catalog`, { method: 'GET' });
      let cachedRes = await cache.match(cacheKey);
      let bundle: { version: number; updatedAt: number; slices: Record<string, unknown> };

      if (cachedRes) {
        bundle = await cachedRes.json();
      } else {
        const [metaRes, slicesRes] = await env.DB.batch([
          env.DB.prepare(`SELECT version, updated_at FROM catalog_meta WHERE id = 1 LIMIT 1`),
          env.DB.prepare(`SELECT slice, payload FROM catalog_state`),
        ]);
        const meta = (metaRes.results?.[0] || { version: 1, updated_at: 0 }) as {
          version: number;
          updated_at: number;
        };
        const slices: Record<string, unknown> = {};
        for (const row of (slicesRes.results || []) as Array<{ slice: string; payload: string }>) {
          try {
            slices[row.slice] = JSON.parse(row.payload);
          } catch {}
        }
        bundle = { version: Number(meta.version) || 1, updatedAt: Number(meta.updated_at) || 0, slices };
        const toCache = jsonResponse(bundle, 200, {
          'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600',
        });
        ctx.waitUntil(cache.put(cacheKey, toCache.clone()));
      }

      const clientVersion = Number(url.searchParams.get('version') || '0');
      if (
        Number.isFinite(clientVersion) &&
        clientVersion > 0 &&
        clientVersion === bundle.version &&
        Object.keys(bundle.slices).length > 0
      ) {
        return new Response(null, {
          status: 304,
          headers: { ...cors, 'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600' },
        });
      }

      return jsonResponse(bundle, 200, {
        ...cors,
        'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600',
      });
    }

    // Zero-extra-write Top 10 watch-time ranking (Edge cached for 15 minutes)
    if (pathname === '/api/top10' && request.method === 'GET') {
      const cache = caches.default;
      const cacheKey = new Request(`${url.origin}/api/top10`, { method: 'GET' });
      const hit = await cache.match(cacheKey);
      if (hit) {
        const res = new Response(hit.body, hit);
        Object.entries(cors).forEach(([k, v]) => res.headers.set(k, v));
        return res;
      }

      const now = Date.now();
      const cutoff24h = now - 24 * 60 * 60 * 1000;
      const { results } = await env.DB.prepare(
        `SELECT
           show_id,
           SUM(watched_seconds) AS total_watched,
           SUM(CASE WHEN updated_at >= ? THEN watched_seconds ELSE 0 END) AS recent_watched,
           COUNT(DISTINCT uid) AS unique_viewers
         FROM user_progress
         WHERE watched_seconds > 0
         GROUP BY show_id
         ORDER BY total_watched DESC
         LIMIT 100`
      )
        .bind(cutoff24h)
        .all();

      const allTime = ((results || []) as Record<string, any>[]).map((r) => ({
        showId: String(r.show_id),
        totalWatchedSeconds: Math.round(Number(r.total_watched) || 0),
        recent24hWatchedSeconds: Math.round(Number(r.recent_watched) || 0),
        uniqueViewers: Number(r.unique_viewers) || 0,
      }));
      const trending24h = [...allTime]
        .filter((r) => r.recent24hWatchedSeconds > 0)
        .sort((a, b) => b.recent24hWatchedSeconds - a.recent24hWatchedSeconds)
        .slice(0, 30);

      const response = jsonResponse(
        { allTime: allTime.slice(0, 50), trending24h, generatedAt: now },
        200,
        { ...cors, 'Cache-Control': 'public, max-age=900, stale-while-revalidate=1800' }
      );
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
      return response;
    }

    // Authenticated user routes
    const user = await authenticate(request, env);
    if (!user) {
      return jsonResponse({ error: 'Unauthorized' }, 401, cors);
    }

    if (pathname === '/api/user/state' && request.method === 'GET') {
      const state = await hydrateUser(env, user);
      return jsonResponse(state, 200, { ...cors, 'Cache-Control': 'no-store' });
    }

    if (pathname === '/api/user/sync' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as Record<string, any>;
      const now = Date.now();
      const statements: D1PreparedStatement[] = [];

      if (body.profilePatch && typeof body.profilePatch === 'object') {
        const p = body.profilePatch;
        statements.push(
          env.DB.prepare(
            `INSERT INTO users (uid, email, display_name, handle, avatar_url, whatsapp, profile_lock_enabled, profile_lock_hash, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(uid) DO UPDATE SET
               email = COALESCE(NULLIF(excluded.email, ''), users.email),
               display_name = CASE WHEN excluded.display_name IS NOT NULL THEN excluded.display_name ELSE users.display_name END,
               handle = CASE WHEN excluded.handle IS NOT NULL THEN excluded.handle ELSE users.handle END,
               avatar_url = CASE WHEN excluded.avatar_url IS NOT NULL AND excluded.avatar_url != '' THEN excluded.avatar_url ELSE users.avatar_url END,
               whatsapp = CASE WHEN excluded.whatsapp IS NOT NULL THEN excluded.whatsapp ELSE users.whatsapp END,
               profile_lock_enabled = CASE WHEN ? IS NOT NULL THEN ? ELSE users.profile_lock_enabled END,
               profile_lock_hash = CASE WHEN ? IS NOT NULL THEN ? ELSE users.profile_lock_hash END,
               updated_at = excluded.updated_at`
          ).bind(
            user.uid,
            p.email ?? user.email ?? '',
            p.displayName ?? null,
            p.handle ?? null,
            p.avatarUrl ?? null,
            p.whatsapp ?? null,
            p.profileLockEnabled ? 1 : 0,
            p.profileLockHash ?? null,
            now,
            now,
            p.profileLockEnabled !== undefined ? 1 : null,
            p.profileLockEnabled !== undefined ? (p.profileLockEnabled ? 1 : 0) : null,
            p.profileLockHash !== undefined ? 1 : null,
            p.profileLockHash !== undefined ? p.profileLockHash : null
          )
        );
      }

      if (Array.isArray(body.progressDeltas)) {
        for (const d of body.progressDeltas.slice(0, 200)) {
          const showId = cleanId(d?.showId);
          const epKey = cleanId(d?.episodeKey);
          if (!showId || !epKey) continue;
          statements.push(
            env.DB.prepare(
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
                 updated_at = MAX(user_progress.updated_at, excluded.updated_at)`
            ).bind(
              user.uid,
              showId,
              epKey,
              String(d.showTitle || '').slice(0, 200),
              typeof d.seasonNumber === 'number' ? Math.floor(d.seasonNumber) : null,
              typeof d.episodeNumber === 'number' ? Math.floor(d.episodeNumber) : null,
              d.episodeId ? String(d.episodeId).slice(0, 128) : null,
              d.episodeTitle ? String(d.episodeTitle).slice(0, 256) : null,
              d.videoUrl ? String(d.videoUrl).slice(0, 1024) : null,
              d.videoSourceType ? String(d.videoSourceType).slice(0, 32) : null,
              d.thumbnailUrl ? String(d.thumbnailUrl).slice(0, 1024) : null,
              cleanTime(d.currentTime),
              cleanTime(d.rawVideoTime ?? d.currentTime),
              cleanTime(d.duration),
              cleanPct(d.progressPercent),
              d.completed ? 1 : 0,
              d.isNextEpisodePrompt ? 1 : 0,
              clampDelta(d.watchedSecondsDelta),
              typeof d.updatedAt === 'number' ? Math.min(d.updatedAt, now + 60_000) : now
            )
          );
        }
      }

      for (const id of Array.isArray(body.watchlistAdd) ? body.watchlistAdd.slice(0, 200) : []) {
        const showId = cleanId(id);
        if (showId) {
          statements.push(
            env.DB.prepare(
              `INSERT OR IGNORE INTO user_watchlist (uid, show_id, added_at) VALUES (?, ?, ?)`
            ).bind(user.uid, showId, now)
          );
        }
      }
      for (const id of Array.isArray(body.watchlistRemove) ? body.watchlistRemove.slice(0, 200) : []) {
        const showId = cleanId(id);
        if (showId) {
          statements.push(
            env.DB.prepare(`DELETE FROM user_watchlist WHERE uid = ? AND show_id = ?`).bind(
              user.uid,
              showId
            )
          );
        }
      }
      for (const id of Array.isArray(body.likesAdd) ? body.likesAdd.slice(0, 200) : []) {
        const showId = cleanId(id);
        if (showId) {
          statements.push(
            env.DB.prepare(
              `INSERT OR IGNORE INTO user_likes (uid, show_id, liked_at) VALUES (?, ?, ?)`
            ).bind(user.uid, showId, now)
          );
        }
      }
      for (const id of Array.isArray(body.likesRemove) ? body.likesRemove.slice(0, 200) : []) {
        const showId = cleanId(id);
        if (showId) {
          statements.push(
            env.DB.prepare(`DELETE FROM user_likes WHERE uid = ? AND show_id = ?`).bind(
              user.uid,
              showId
            )
          );
        }
      }

      if (statements.length > 0) {
        await env.DB.batch(statements);
      }
      return jsonResponse({ synced: true, serverTime: now }, 200, {
        ...cors,
        'Cache-Control': 'no-store',
      });
    }

    // Strictly non-destructive guest-to-account merge (INSERT OR IGNORE)
    if (pathname === '/api/user/merge' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as Record<string, any>;
      const now = Date.now();
      const statements: D1PreparedStatement[] = [];
      const p = body.profile && typeof body.profile === 'object' ? body.profile : {};

      statements.push(
        env.DB.prepare(
          `INSERT INTO users (uid, email, display_name, handle, avatar_url, whatsapp, profile_lock_enabled, profile_lock_hash, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)
           ON CONFLICT(uid) DO UPDATE SET
             email = COALESCE(NULLIF(users.email, ''), NULLIF(excluded.email, '')),
             display_name = COALESCE(NULLIF(users.display_name, ''), NULLIF(excluded.display_name, '')),
             handle = COALESCE(NULLIF(users.handle, ''), NULLIF(excluded.handle, '')),
             avatar_url = COALESCE(NULLIF(users.avatar_url, ''), NULLIF(excluded.avatar_url, '')),
             updated_at = excluded.updated_at`
        ).bind(
          user.uid,
          user.email || p.email || '',
          user.name || p.displayName || '',
          p.handle || '',
          p.avatarUrl || '',
          p.whatsapp || '',
          now,
          now
        )
      );

      if (Array.isArray(body.progressEpisodes)) {
        for (const ep of body.progressEpisodes.slice(0, 500)) {
          const showId = cleanId(ep?.showId);
          const epKey = cleanId(ep?.episodeKey);
          if (!showId || !epKey) continue;
          statements.push(
            env.DB.prepare(
              `INSERT OR IGNORE INTO user_progress (
                 uid, show_id, episode_key, show_title, season_number, episode_number,
                 episode_id, episode_title, video_url, video_source_type, thumbnail_url,
                 current_time, raw_video_time, duration, progress_percent, completed,
                 is_next_episode_prompt, watched_seconds, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(
              user.uid,
              showId,
              epKey,
              String(ep.showTitle || '').slice(0, 200),
              typeof ep.seasonNumber === 'number' ? Math.floor(ep.seasonNumber) : null,
              typeof ep.episodeNumber === 'number' ? Math.floor(ep.episodeNumber) : null,
              ep.episodeId ? String(ep.episodeId).slice(0, 128) : null,
              ep.episodeTitle ? String(ep.episodeTitle).slice(0, 256) : null,
              ep.videoUrl ? String(ep.videoUrl).slice(0, 1024) : null,
              ep.videoSourceType ? String(ep.videoSourceType).slice(0, 32) : null,
              ep.thumbnailUrl ? String(ep.thumbnailUrl).slice(0, 1024) : null,
              cleanTime(ep.currentTime),
              cleanTime(ep.rawVideoTime ?? ep.currentTime),
              cleanTime(ep.duration),
              cleanPct(ep.progressPercent),
              ep.completed ? 1 : 0,
              ep.isNextEpisodePrompt ? 1 : 0,
              clampDelta(ep.watchedSecondsDelta ?? ep.currentTime),
              typeof ep.updatedAt === 'number' ? Math.min(ep.updatedAt, now) : now
            )
          );
        }
      }

      for (const id of Array.isArray(body.watchlist) ? body.watchlist.slice(0, 500) : []) {
        const showId = cleanId(id);
        if (showId) {
          statements.push(
            env.DB.prepare(
              `INSERT OR IGNORE INTO user_watchlist (uid, show_id, added_at) VALUES (?, ?, ?)`
            ).bind(user.uid, showId, now)
          );
        }
      }

      for (const id of Array.isArray(body.likes) ? body.likes.slice(0, 500) : []) {
        const showId = cleanId(id);
        if (showId) {
          statements.push(
            env.DB.prepare(
              `INSERT OR IGNORE INTO user_likes (uid, show_id, liked_at) VALUES (?, ?, ?)`
            ).bind(user.uid, showId, now)
          );
        }
      }

      if (statements.length > 0) {
        await env.DB.batch(statements);
      }

      const mergedState = await hydrateUser(env, user);
      return jsonResponse({ synced: true, mergedState }, 200, {
        ...cors,
        'Cache-Control': 'no-store',
      });
    }

    if (pathname === '/api/user/watchlist' && request.method === 'DELETE') {
      await env.DB.prepare(`DELETE FROM user_watchlist WHERE uid = ?`).bind(user.uid).run();
      return jsonResponse({ ok: true }, 200, cors);
    }

    if (pathname === '/api/user/history' && request.method === 'DELETE') {
      await env.DB.prepare(`DELETE FROM user_progress WHERE uid = ?`).bind(user.uid).run();
      return jsonResponse({ ok: true }, 200, cors);
    }

    if (pathname.startsWith('/api/user/history/') && request.method === 'DELETE') {
      const showId = cleanId(decodeURIComponent(pathname.slice('/api/user/history/'.length)));
      if (!showId) return jsonResponse({ error: 'Invalid showId' }, 400, cors);
      await env.DB.prepare(`DELETE FROM user_progress WHERE uid = ? AND show_id = ?`)
        .bind(user.uid, showId)
        .run();
      return jsonResponse({ ok: true }, 200, cors);
    }

    if (pathname.startsWith('/api/admin/catalog/') && request.method === 'PUT') {
      const allowedAdmins = (env.ADMIN_EMAILS || 'dawoodshahzad75@gmail.com')
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
      if (!user.email || !allowedAdmins.includes(user.email)) {
        return jsonResponse({ error: 'Admin privileges required' }, 403, cors);
      }
      const slice = pathname.slice('/api/admin/catalog/'.length);
      if (!ALLOWED_SLICES.has(slice)) {
        return jsonResponse({ error: 'Invalid catalog slice' }, 400, cors);
      }
      const body = (await request.json().catch(() => ({}))) as { payload?: unknown };
      if (body.payload === undefined) {
        return jsonResponse({ error: 'Missing payload' }, 400, cors);
      }

      const now = Date.now();
      const meta = (await env.DB.prepare(
        `SELECT version FROM catalog_meta WHERE id = 1 LIMIT 1`
      ).first()) as { version?: number } | null;
      const nextVersion = (Number(meta?.version) || 1) + 1;

      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO catalog_state (slice, payload, version, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(slice) DO UPDATE SET
             payload = excluded.payload,
             version = excluded.version,
             updated_at = excluded.updated_at`
        ).bind(slice, JSON.stringify(body.payload), nextVersion, now),
        env.DB.prepare(
          `INSERT INTO catalog_meta (id, version, updated_at)
           VALUES (1, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             version = excluded.version,
             updated_at = excluded.updated_at`
        ).bind(nextVersion, now),
      ]);

      // Invalidate Edge catalog cache
      ctx.waitUntil(caches.default.delete(new Request(`${url.origin}/api/catalog`, { method: 'GET' })));
      return jsonResponse({ ok: true, slice, version: nextVersion, updatedAt: now }, 200, cors);
    }

    return jsonResponse({ error: 'Not Found' }, 404, cors);
  },
};
