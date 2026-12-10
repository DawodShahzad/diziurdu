import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  verifyFirebaseIdToken,
  isAdminUser,
  type VerifiedFirebaseUser,
} from './server/firebaseVerify';
import {
  getUserState,
  syncUserDeltas,
  mergeGuestData,
  clearUserWatchlist,
  clearUserHistory,
  removeUserShowHistory,
  computeTop10Rankings,
  getCatalogBundle,
  saveCatalogSlice,
  isLiveCloudflareD1Configured,
  setUserProfilePin,
  verifyUserProfilePinWithStatus,
  disableUserProfilePin,
  resetUserProfilePin,
  createAndSendEmailOtp,
  verifyEmailOtp,
  deleteUserAccountData,
  checkUsernameAvailability,
  updateUserUsername,
  consumeIpRateLimit,
  assertSignupOtpVerifiedIfPending,
  consumeVerifiedPinResetOtp,
  type CatalogSliceName,
  type EpisodeProgressDelta,
  type SyncDeltaPayload,
  type GuestMergePayload,
  type Top10Response,
  type CatalogBundle,
  type OtpPurpose,
} from './server/d1Client';
import {
  createTvPairSession,
  getTvPairSessionStatus,
  approveTvPairCode,
  isTvSessionTokenString,
  verifyTvSessionToken,
  revokeTvSessionToken,
} from './server/tvPairing';
import {
  fetchOgImageBuffer,
  findShowBySlugOrId,
  injectShowSocialMeta,
  pickShowShareImageUrl,
  type OgShowCandidate,
} from './server/ogHelper';

interface AuthenticatedRequest extends Request {
  firebaseUser?: VerifiedFirebaseUser;
  isTvSessionAuth?: boolean;
}

const VALID_ID_RE = /^[a-zA-Z0-9._:@-]{1,128}$/;
const ALLOWED_CATALOG_SLICES = new Set<CatalogSliceName>([
  'shows',
  'feeds',
  'categories',
  'notifications',
  'settings',
]);

// Aggressive server-side caches to keep D1 reads ultra-low on free tier
const TOP10_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes (~96 D1 queries/day globally)
const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes (invalidated immediately on admin write)

let top10Cache: { data: Top10Response; expiresAt: number } | null = null;
let top10InFlight: Promise<Top10Response> | null = null;
let catalogCache: { data: CatalogBundle; expiresAt: number } | null = null;
let catalogInFlight: Promise<CatalogBundle> | null = null;

function sanitizeStringId(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || !VALID_ID_RE.test(trimmed)) return null;
  return trimmed;
}

function sanitizeOptionalString(val: unknown, maxLen = 512): string | undefined {
  if (typeof val !== 'string') return undefined;
  return val.trim().slice(0, maxLen);
}

function sanitizeIdList(arr: unknown, maxItems = 500): string[] {
  if (!Array.isArray(arr)) return [];
  const out = new Set<string>();
  for (const item of arr) {
    if (out.size >= maxItems) break;
    const id = sanitizeStringId(item);
    if (id) out.add(id);
  }
  return Array.from(out);
}

function sanitizeProgressList(arr: unknown, maxItems = 250): EpisodeProgressDelta[] {
  if (!Array.isArray(arr)) return [];
  const out: EpisodeProgressDelta[] = [];
  for (const raw of arr) {
    if (out.length >= maxItems) break;
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const showId = sanitizeStringId(r.showId);
    const episodeKey = sanitizeStringId(r.episodeKey);
    if (!showId || !episodeKey) continue;

    out.push({
      showId,
      episodeKey,
      showTitle: sanitizeOptionalString(r.showTitle, 200),
      seasonNumber: typeof r.seasonNumber === 'number' && Number.isFinite(r.seasonNumber) ? Math.floor(r.seasonNumber) : undefined,
      episodeNumber: typeof r.episodeNumber === 'number' && Number.isFinite(r.episodeNumber) ? Math.floor(r.episodeNumber) : undefined,
      episodeId: sanitizeOptionalString(r.episodeId, 128),
      episodeTitle: sanitizeOptionalString(r.episodeTitle, 256),
      videoUrl: sanitizeOptionalString(r.videoUrl, 1024),
      videoSourceType: sanitizeOptionalString(r.videoSourceType, 32),
      thumbnailUrl: sanitizeOptionalString(r.thumbnailUrl, 1024),
      currentTime: typeof r.currentTime === 'number' && Number.isFinite(r.currentTime) ? Math.max(0, r.currentTime) : 0,
      rawVideoTime: typeof r.rawVideoTime === 'number' && Number.isFinite(r.rawVideoTime) ? Math.max(0, r.rawVideoTime) : undefined,
      duration: typeof r.duration === 'number' && Number.isFinite(r.duration) ? Math.max(0, r.duration) : 0,
      progressPercent: typeof r.progressPercent === 'number' && Number.isFinite(r.progressPercent) ? Math.max(0, Math.min(100, Math.round(r.progressPercent))) : 0,
      completed: Boolean(r.completed),
      isNextEpisodePrompt: Boolean(r.isNextEpisodePrompt),
      watchedSecondsDelta: typeof r.watchedSecondsDelta === 'number' && Number.isFinite(r.watchedSecondsDelta) ? Math.max(0, Math.min(180, r.watchedSecondsDelta)) : 0,
      updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now(),
    });
  }
  return out;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Authorization Bearer token' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (isTvSessionTokenString(token)) {
    const tvUser = await verifyTvSessionToken(token);
    if (tvUser) {
      req.firebaseUser = tvUser;
      req.isTvSessionAuth = true;
      next();
      return;
    }
    res.status(401).json({ error: 'Invalid or expired TV session token' });
    return;
  }
  try {
    req.firebaseUser = await verifyFirebaseIdToken(token);
    req.isTvSessionAuth = false;
    next();
  } catch (err: any) {
    res.status(401).json({ error: err?.message || 'Invalid Firebase authentication token' });
  }
}

function getClientIpAddress(req: Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

async function maybeProxyToWorker(req: Request, res: Response): Promise<boolean> {
  const workerBase = (process.env.CLOUDFLARE_WORKER_URL || '').trim().replace(/\/$/, '');
  if (!workerBase) return false;

  const targetUrl = `${workerBase}${req.originalUrl}`;
  const headers: Record<string, string> = {};
  if (req.headers.authorization) headers['Authorization'] = req.headers.authorization;
  if (req.headers['content-type']) headers['Content-Type'] = String(req.headers['content-type']);
  const clientIp = getClientIpAddress(req);
  if (clientIp && clientIp !== 'unknown') {
    headers['X-Forwarded-For'] = clientIp;
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const upstream = await fetch(targetUrl, {
    method: req.method,
    headers,
    body: hasBody && req.body ? JSON.stringify(req.body) : undefined,
  });

  const cacheControl = upstream.headers.get('cache-control');
  if (cacheControl) res.setHeader('Cache-Control', cacheControl);

  if (upstream.status === 304) {
    res.status(304).end();
    return true;
  }

  const text = await upstream.text();
  res.status(upstream.status);
  res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
  res.send(text);
  return true;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '12mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      storage: process.env.CLOUDFLARE_WORKER_URL
        ? 'cloudflare_worker_proxy'
        : isLiveCloudflareD1Configured()
        ? 'cloudflare_d1_rest'
        : 'local_d1_fallback',
    });
  });

  // Public versioned catalog endpoint with 304 Not Modified & aggressive caching
  app.get('/api/catalog', async (req, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;

      const now = Date.now();
      if (!catalogCache || catalogCache.expiresAt <= now) {
        if (!catalogInFlight) {
          catalogInFlight = getCatalogBundle().finally(() => {
            catalogInFlight = null;
          });
        }
        const bundle = await catalogInFlight;
        catalogCache = { data: bundle, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
      }

      const clientVersion = Number(req.query.version || '0');
      res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');

      if (
        Number.isFinite(clientVersion) &&
        clientVersion > 0 &&
        clientVersion === catalogCache.data.version &&
        Object.keys(catalogCache.data.slices).length > 0
      ) {
        res.status(304).end();
        return;
      }

      res.json(catalogCache.data);
    } catch (err: any) {
      console.error('[/api/catalog] Error:', err);
      res.status(500).json({ error: 'Failed to load catalog' });
    }
  });

  // Same-origin OpenGraph image proxy for WhatsApp & social crawlers (forces JPEG Accept header + Content-Length)
  app.get(['/api/og-image.jpg', '/api/og-image'], async (req, res) => {
    try {
      const slug = typeof req.query.slug === 'string' ? req.query.slug.trim() : '';
      let targetImage = '';

      if (slug) {
        const now = Date.now();
        if (!catalogCache || catalogCache.expiresAt <= now) {
          if (!catalogInFlight) {
            catalogInFlight = getCatalogBundle().finally(() => {
              catalogInFlight = null;
            });
          }
          catalogCache = { data: await catalogInFlight, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
        }
        let shows = Array.isArray((catalogCache.data.slices as any)?.shows)
          ? ((catalogCache.data.slices as any).shows as OgShowCandidate[])
          : [];
        if (shows.length === 0) {
          try {
            const backupPath = path.resolve(process.cwd(), 'src', 'full_backup.json');
            if (fs.existsSync(backupPath)) {
              const parsedBackup = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
              if (Array.isArray(parsedBackup?.shows)) {
                shows = parsedBackup.shows as OgShowCandidate[];
              }
            }
          } catch {}
        }
        const matched = findShowBySlugOrId(shows, slug);
        if (matched) {
          targetImage = pickShowShareImageUrl(matched);
        }
      }

      if (!targetImage && typeof req.query.url === 'string') {
        targetImage = req.query.url.trim();
      }

      if (targetImage && !targetImage.startsWith('/')) {
        const fetched = await fetchOgImageBuffer(targetImage);
        if (fetched.ok) {
          res.status(200);
          res.setHeader('Content-Type', fetched.contentType);
          res.setHeader('Content-Length', String(fetched.bytes.byteLength));
          res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          if (req.method === 'HEAD') {
            res.end();
          } else {
            res.send(Buffer.from(fetched.bytes));
          }
          return;
        }
      }

      const distFallback = path.resolve(process.cwd(), 'dist', 'favicon', 'android-chrome-512x512.png');
      const publicFallback = path.resolve(process.cwd(), 'public', 'favicon', 'android-chrome-512x512.png');
      const fallbackFile = fs.existsSync(distFallback) ? distFallback : publicFallback;
      if (fs.existsSync(fallbackFile)) {
        const buf = fs.readFileSync(fallbackFile);
        res.status(200);
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Content-Length', String(buf.byteLength));
        res.setHeader('Cache-Control', 'public, max-age=3600');
        if (req.method === 'HEAD') {
          res.end();
        } else {
          res.send(buf);
        }
        return;
      }

      res.status(404).end();
    } catch {
      res.status(500).end();
    }
  });

  // Public real watch-time Top 10 rankings (cached 15 minutes, 0 extra writes)
  app.get('/api/top10', async (req, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;

      const now = Date.now();
      if (!top10Cache || top10Cache.expiresAt <= now) {
        if (!top10InFlight) {
          top10InFlight = computeTop10Rankings().finally(() => {
            top10InFlight = null;
          });
        }
        const rankings = await top10InFlight;
        top10Cache = { data: rankings, expiresAt: Date.now() + TOP10_CACHE_TTL_MS };
      }

      res.setHeader('Cache-Control', 'public, max-age=900, stale-while-revalidate=1800');
      res.json(top10Cache.data);
    } catch (err: any) {
      console.error('[/api/top10] Error:', err);
      res.status(500).json({ error: 'Failed to load Top 10 rankings' });
    }
  });

  // Authenticated user hydration (keyed strictly by verified Firebase UID)
  app.get('/api/user/state', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;

      const user = req.firebaseUser!;
      const state = await getUserState(user.uid, user.email, user.name || '');
      res.setHeader('Cache-Control', 'no-store');
      res.json(state);
    } catch (err: any) {
      console.error('[/api/user/state] Error:', err);
      res.status(500).json({ error: 'Failed to hydrate user state' });
    }
  });

  // Authenticated delta-only sync (60-second progress flush + likes/watchlist/profile patches)
  app.post('/api/user/sync', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;

      const user = req.firebaseUser!;
      const body = (req.body || {}) as Record<string, unknown>;
      const otpCheck = await assertSignupOtpVerifiedIfPending(
        user.email,
        user.emailVerified,
        sanitizeOptionalString(body.otpVerificationToken, 128)
      );
      if (!otpCheck.ok) {
        res.status(403).json({ error: otpCheck.error || 'Email verification required' });
        return;
      }
      const profileRaw = body.profilePatch && typeof body.profilePatch === 'object'
        ? (body.profilePatch as Record<string, unknown>)
        : undefined;

      const deltaPayload: SyncDeltaPayload = {
        progressDeltas: sanitizeProgressList(body.progressDeltas, 200),
        watchlistAdd: sanitizeIdList(body.watchlistAdd, 200),
        watchlistRemove: sanitizeIdList(body.watchlistRemove, 200),
        likesAdd: sanitizeIdList(body.likesAdd, 200),
        likesRemove: sanitizeIdList(body.likesRemove, 200),
        profilePatch: profileRaw
          ? {
              email: sanitizeOptionalString(profileRaw.email, 254),
              displayName: sanitizeOptionalString(profileRaw.displayName, 120),
              handle: sanitizeOptionalString(profileRaw.handle, 15),
              gender: sanitizeOptionalString(profileRaw.gender, 32),
              avatarUrl: sanitizeOptionalString(profileRaw.avatarUrl, 1024),
              whatsapp: sanitizeOptionalString(profileRaw.whatsapp, 40),
              profileLockEnabled:
                typeof profileRaw.profileLockEnabled === 'boolean'
                  ? profileRaw.profileLockEnabled
                  : undefined,
              profileLockHash:
                profileRaw.profileLockHash === null
                  ? null
                  : sanitizeOptionalString(profileRaw.profileLockHash, 128),
            }
          : undefined,
      };

      const result = await syncUserDeltas(user.uid, deltaPayload, user.email);
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err: any) {
      console.error('[/api/user/sync] Error:', err);
      res.status(500).json({ error: 'Failed to sync user changes' });
    }
  });

  // Authenticated non-destructive guest-to-account merge (never overwrites existing cloud data)
  app.post('/api/user/merge', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;

      const user = req.firebaseUser!;
      const body = (req.body || {}) as Record<string, unknown>;
      const otpCheck = await assertSignupOtpVerifiedIfPending(
        user.email,
        user.emailVerified,
        sanitizeOptionalString(body.otpVerificationToken, 128)
      );
      if (!otpCheck.ok) {
        res.status(403).json({ error: otpCheck.error || 'Email verification required' });
        return;
      }
      const profileRaw = body.profile && typeof body.profile === 'object'
        ? (body.profile as Record<string, unknown>)
        : undefined;

      const mergePayload: GuestMergePayload = {
        progressEpisodes: sanitizeProgressList(body.progressEpisodes, 500),
        watchlist: sanitizeIdList(body.watchlist, 500),
        likes: sanitizeIdList(body.likes, 500),
        profile: profileRaw
          ? {
              email: sanitizeOptionalString(profileRaw.email, 254),
              displayName: sanitizeOptionalString(profileRaw.displayName, 120),
              handle: sanitizeOptionalString(profileRaw.handle, 15),
              gender: sanitizeOptionalString(profileRaw.gender, 32),
              avatarUrl: sanitizeOptionalString(profileRaw.avatarUrl, 1024),
              whatsapp: sanitizeOptionalString(profileRaw.whatsapp, 40),
            }
          : undefined,
      };

      const result = await mergeGuestData(user.uid, mergePayload, user.email, user.name || '');
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err: any) {
      console.error('[/api/user/merge] Error:', err);
      res.status(500).json({ error: 'Failed to merge guest data' });
    }
  });

  // Explicit user clear endpoints
  app.delete('/api/user/watchlist', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;
      await clearUserWatchlist(req.firebaseUser!.uid);
      res.json({ ok: true });
    } catch (err: any) {
      console.error('[DELETE /api/user/watchlist] Error:', err);
      res.status(500).json({ error: 'Failed to clear watchlist' });
    }
  });

  app.delete('/api/user/history', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;
      await clearUserHistory(req.firebaseUser!.uid);
      res.json({ ok: true });
    } catch (err: any) {
      console.error('[DELETE /api/user/history] Error:', err);
      res.status(500).json({ error: 'Failed to clear watch history' });
    }
  });

  app.delete('/api/user/history/:showId', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;
      const showId = sanitizeStringId(req.params.showId);
      if (!showId) {
        res.status(400).json({ error: 'Invalid showId' });
        return;
      }
      await removeUserShowHistory(req.firebaseUser!.uid, showId);
      res.json({ ok: true });
    } catch (err: any) {
      console.error('[DELETE /api/user/history/:showId] Error:', err);
      res.status(500).json({ error: 'Failed to remove show history' });
    }
  });

  // =========================================================================
  // Unique Username Availability & Update Endpoints (1–15 Alphanumeric Only)
  // =========================================================================

  app.get('/api/auth/username-check', async (req: AuthenticatedRequest, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;

      const rawUsername = typeof req.query.username === 'string' ? req.query.username : '';
      let excludeUid: string | undefined;
      const authHeader = req.headers.authorization || '';
      if (authHeader.startsWith('Bearer ')) {
        const bearerToken = authHeader.slice(7).trim();
        try {
          if (isTvSessionTokenString(bearerToken)) {
            const tvUser = await verifyTvSessionToken(bearerToken);
            excludeUid = tvUser?.uid;
          } else {
            const verified = await verifyFirebaseIdToken(bearerToken);
            excludeUid = verified.uid;
          }
        } catch {
          // Ignore invalid/expired token on public availability check
        }
      }
      const check = await checkUsernameAvailability(rawUsername, excludeUid);
      res.setHeader('Cache-Control', 'no-store');
      res.json(check);
    } catch (err: any) {
      console.error('[GET /api/auth/username-check] Error:', err);
      res.status(500).json({ available: false, valid: false, error: 'Failed to check username' });
    }
  });

  app.post('/api/user/username', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;

      const user = req.firebaseUser!;
      const rawUsername = typeof req.body?.username === 'string' ? req.body.username : '';
      const result = await updateUserUsername(user.uid, rawUsername, user.email, user.name || '');
      res.setHeader('Cache-Control', 'no-store');
      if (!result.ok) {
        res.status(result.conflict ? 409 : 400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, username: result.username });
    } catch (err: any) {
      console.error('[POST /api/user/username] Error:', err);
      res.status(500).json({ ok: false, error: 'Failed to update username' });
    }
  });

  // =========================================================================
  // 4-Digit Email OTP Endpoints (Legacy compatibility)
  // =========================================================================

  app.post('/api/auth/otp/send', async (req: AuthenticatedRequest, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;

      const body = (req.body || {}) as Record<string, unknown>;
      const purpose = body.purpose === 'pin_reset' ? 'pin_reset' : 'signup';
      const platformName = sanitizeOptionalString(body.platformName, 80) || 'Dizi Urdu';
      let targetEmail = sanitizeOptionalString(body.email, 254) || '';

      // For PIN reset, strictly require valid direct Firebase auth and send only to the authenticated account email
      if (purpose === 'pin_reset') {
        const authHeader = req.headers.authorization || '';
        if (!authHeader.startsWith('Bearer ')) {
          res.status(401).json({ error: 'Authentication required to request PIN reset OTP' });
          return;
        }
        try {
          const verifiedUser = await verifyFirebaseIdToken(authHeader.slice(7).trim());
          targetEmail = verifiedUser.email || targetEmail;
        } catch (err: any) {
          res.status(401).json({ error: err?.message || 'Invalid authentication token' });
          return;
        }
      }

      const result = await createAndSendEmailOtp(targetEmail, purpose as OtpPurpose, platformName);
      if (!result.sent) {
        const statusCode = result.retryAfterSeconds ? 429 : result.deliveryFailed ? 502 : 400;
        res.status(statusCode).json({
          sent: false,
          ...(result.retryAfterSeconds ? { retryAfterSeconds: result.retryAfterSeconds } : {}),
          error: result.error,
        });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err: any) {
      console.error('[POST /api/auth/otp/send] Error:', err);
      res.status(500).json({ sent: false, error: 'Failed to send verification code' });
    }
  });

  app.post('/api/auth/otp/verify', async (req, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;

      const body = (req.body || {}) as Record<string, unknown>;
      const purpose = body.purpose === 'pin_reset' ? 'pin_reset' : 'signup';
      const email = sanitizeOptionalString(body.email, 254) || '';
      const code = sanitizeOptionalString(body.code, 10) || '';
      const result = await verifyEmailOtp(email, purpose as OtpPurpose, code);
      if (!result.verified) {
        res.status(400).json(result);
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err: any) {
      console.error('[POST /api/auth/otp/verify] Error:', err);
      res.status(500).json({ verified: false, error: 'Failed to verify code' });
    }
  });

  // =========================================================================
  // Profile 4-Digit PIN Endpoints (Stored Salted & Hashed in Cloudflare D1)
  // =========================================================================

  app.post('/api/user/pin/set', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;

      const user = req.firebaseUser!;
      const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
      if (!/^\d{4}$/.test(pin)) {
        res.status(400).json({ error: 'PIN must be exactly 4 digits' });
        return;
      }
      const result = await setUserProfilePin(user.uid, pin, user.email, user.name || '');
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, ...result });
    } catch (err: any) {
      console.error('[POST /api/user/pin/set] Error:', err);
      res.status(500).json({ error: 'Failed to save profile PIN' });
    }
  });

  app.post('/api/user/pin/verify', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;

      const user = req.firebaseUser!;
      const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
      const check = await verifyUserProfilePinWithStatus(user.uid, pin);
      res.setHeader('Cache-Control', 'no-store');
      if (check.locked) {
        if (check.retryAfterSeconds) {
          res.setHeader('Retry-After', String(check.retryAfterSeconds));
        }
        res.status(429).json({
          valid: false,
          error: check.error || 'Too many incorrect PIN attempts. Please try again later.',
        });
        return;
      }
      res.json({ valid: check.valid });
    } catch (err: any) {
      console.error('[POST /api/user/pin/verify] Error:', err);
      res.status(500).json({ valid: false, error: 'Failed to verify PIN' });
    }
  });

  app.post('/api/user/pin/disable', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;

      const user = req.firebaseUser!;
      const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
      const result = await disableUserProfilePin(user.uid, pin);
      res.setHeader('Cache-Control', 'no-store');
      if (result.locked) {
        if (result.retryAfterSeconds) {
          res.setHeader('Retry-After', String(result.retryAfterSeconds));
        }
        res.status(429).json({ disabled: false, error: result.error });
        return;
      }
      if (!result.disabled) {
        res.status(400).json(result);
        return;
      }
      res.json({ ok: true, disabled: true });
    } catch (err: any) {
      console.error('[POST /api/user/pin/disable] Error:', err);
      res.status(500).json({ error: 'Failed to disable profile lock' });
    }
  });

  app.post('/api/user/pin/reset', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (req.isTvSessionAuth) {
        res.status(403).json({ error: 'Direct login required to reset profile PIN' });
        return;
      }
      if (await maybeProxyToWorker(req, res)) return;

      const user = req.firebaseUser!;
      const rawMethod = req.body?.method;
      const method = rawMethod === undefined ? 'password' : rawMethod;
      const newPin = typeof req.body?.newPin === 'string' ? req.body.newPin.trim() : undefined;

      if (newPin !== undefined && newPin !== '' && !/^\d{4}$/.test(newPin)) {
        res.status(400).json({ error: 'New PIN must be exactly 4 digits' });
        return;
      }

      if (method !== 'password' && method !== 'google' && method !== 'otp') {
        res.status(400).json({ error: 'Unsupported verification method' });
        return;
      }

      if (method === 'otp') {
        const otpCheck = await consumeVerifiedPinResetOtp(
          user.email,
          sanitizeOptionalString(req.body?.otpVerificationToken, 128)
        );
        if (!otpCheck.ok) {
          res.status(403).json({ error: otpCheck.error || 'OTP verification required' });
          return;
        }
      } else {
        // Require a recent direct Firebase re-authentication (auth_time within 5 minutes)
        const nowSec = Math.floor(Date.now() / 1000);
        if (!user.authTime || user.authTime > nowSec + 60 || nowSec - user.authTime > 300) {
          res.status(403).json({
            error: 'For security, please re-confirm your password or Google sign-in before resetting your profile PIN.',
          });
          return;
        }
      }

      const result = await resetUserProfilePin(user.uid, newPin, user.email, user.name || '');
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, profileLockEnabled: result.enabled });
    } catch (err: any) {
      console.error('[POST /api/user/pin/reset] Error:', err);
      res.status(500).json({ error: 'Failed to reset profile PIN' });
    }
  });

  // =========================================================================
  // TV Cross-Device QR & 8-Digit Code Pairing (/mytv <-> /tv)
  // =========================================================================

  app.post('/api/tv-pair/create', async (req, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;

      const rate = await consumeIpRateLimit(
        'tvpair',
        getClientIpAddress(req),
        10,
        10 * 60 * 1000
      );
      if (!rate.allowed) {
        res.setHeader('Cache-Control', 'no-store');
        if (rate.retryAfterSeconds) {
          res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        }
        res.status(429).json({
          error: 'Too many TV pairing requests. Please wait a few minutes and try again.',
        });
        return;
      }

      const created = await createTvPairSession();
      res.setHeader('Cache-Control', 'no-store');
      res.json(created);
    } catch (err: any) {
      console.error('[POST /api/tv-pair/create] Error:', err);
      res.status(500).json({ error: 'Failed to create TV pairing code' });
    }
  });

  app.get('/api/tv-pair/status', async (req, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;

      const code = typeof req.query.code === 'string' ? req.query.code : '';
      const secret = typeof req.query.secret === 'string' ? req.query.secret : '';
      const status = await getTvPairSessionStatus(code, secret);
      res.setHeader('Cache-Control', 'no-store');
      if (status.status === 'approved' && status.tvSessionToken && status.user) {
        const cloudState = await getUserState(
          status.user.uid,
          status.user.email,
          status.user.name || ''
        );
        res.json({
          status: 'approved',
          tvSessionToken: status.tvSessionToken,
          user: status.user,
          cloudState,
        });
        return;
      }
      res.json({
        status: status.status,
        expiresAt: status.expiresAt,
      });
    } catch (err: any) {
      console.error('[GET /api/tv-pair/status] Error:', err);
      res.status(500).json({ status: 'pending', error: 'Failed to check TV pairing status' });
    }
  });

  app.post('/api/tv-pair/approve', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (req.isTvSessionAuth) {
        res.status(403).json({ error: 'Please sign in on a phone or computer browser to approve TV login.' });
        return;
      }
      if (await maybeProxyToWorker(req, res)) return;

      const user = req.firebaseUser!;
      const rawCode = typeof req.body?.code === 'string' ? req.body.code : '';
      const result = await approveTvPairCode(rawCode, user);
      res.setHeader('Cache-Control', 'no-store');
      if (!result.ok) {
        res.status(400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, formattedCode: result.formattedCode });
    } catch (err: any) {
      console.error('[POST /api/tv-pair/approve] Error:', err);
      res.status(500).json({ ok: false, error: 'Failed to approve TV pairing code' });
    }
  });

  app.post('/api/tv-pair/logout', async (req, res) => {
    try {
      if (await maybeProxyToWorker(req, res)) return;

      const authHeader = req.headers.authorization || '';
      const headerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const bodyToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      const targetToken = headerToken || bodyToken;
      if (targetToken) {
        await revokeTvSessionToken(targetToken);
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true });
    } catch {
      res.json({ ok: true });
    }
  });

  // =========================================================================
  // Full Online Account Deletion (Clears all Cloudflare D1 rows for UID)
  // =========================================================================

  app.delete('/api/user/account', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (req.isTvSessionAuth) {
        res.status(403).json({ error: 'Direct login required to delete account' });
        return;
      }
      if (await maybeProxyToWorker(req, res)) return;

      const user = req.firebaseUser!;
      await deleteUserAccountData(user.uid, user.email);
      top10Cache = null;
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, deleted: true });
    } catch (err: any) {
      console.error('[DELETE /api/user/account] Error:', err);
      res.status(500).json({ error: 'Failed to delete online account data' });
    }
  });

  // Admin catalog slice persistence (requires verified admin Firebase account)
  app.put('/api/admin/catalog/:slice', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (req.isTvSessionAuth) {
        res.status(403).json({ error: 'Direct admin login required' });
        return;
      }
      if (await maybeProxyToWorker(req, res)) return;

      const user = req.firebaseUser!;
      if (!isAdminUser(user)) {
        res.status(403).json({ error: 'Admin privileges required' });
        return;
      }

      const slice = req.params.slice as CatalogSliceName;
      if (!ALLOWED_CATALOG_SLICES.has(slice)) {
        res.status(400).json({ error: 'Invalid catalog slice' });
        return;
      }

      const payload = (req.body as Record<string, unknown>)?.payload;
      if (payload === undefined) {
        res.status(400).json({ error: 'Missing catalog payload' });
        return;
      }

      const saved = await saveCatalogSlice(slice, payload);
      catalogCache = null; // Invalidate server catalog cache immediately
      res.json({ ok: true, slice, ...saved });
    } catch (err: any) {
      console.error('[PUT /api/admin/catalog/:slice] Error:', err);
      res.status(500).json({ error: 'Failed to save catalog slice' });
    }
  });

  // Vite middleware in development, static dist serving in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });

    // When HMR is disabled in middleware mode, Vite still injects /@vite/client which attempts
    // to connect to a non-existent WebSocket port (24678). Serve a clean no-WebSocket client shim
    // that preserves CSS injection and import.meta.hot compatibility without WebSocket errors.
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(`
const sheetsMap = new Map();
let lastInsertedStyle;

export function updateStyle(id, content) {
  if (typeof document === 'undefined') return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}

export function removeStyle(id) {
  if (typeof document === 'undefined') return;
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
  }
  sheetsMap.delete(id);
}

export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}

export class ErrorOverlay {
  close() {}
}
`);
    });

    app.get(['/watch/:slug', '/share/:slug'], async (req, res, next) => {
      try {
        const isShare = req.path.startsWith('/share/');
        const slug = decodeURIComponent(String(req.params.slug || '')).trim();
        const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
        const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'dizi.dawod.pk').split(',')[0].trim();
        const baseOrigin = `${proto}://${host}`;
        const now = Date.now();
        if (!catalogCache || catalogCache.expiresAt <= now) {
          if (!catalogInFlight) {
            catalogInFlight = getCatalogBundle().finally(() => {
              catalogInFlight = null;
            });
          }
          catalogCache = { data: await catalogInFlight, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
        }
        let shows = Array.isArray((catalogCache.data.slices as any)?.shows)
          ? ((catalogCache.data.slices as any).shows as OgShowCandidate[])
          : [];
        if (shows.length === 0) {
          const backupPath = path.resolve(process.cwd(), 'src', 'full_backup.json');
          if (fs.existsSync(backupPath)) {
            const parsedBackup = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
            if (Array.isArray(parsedBackup?.shows)) {
              shows = parsedBackup.shows as OgShowCandidate[];
            }
          }
        }
        const show = findShowBySlugOrId(shows, slug);
        const rootIndexPath = path.resolve(process.cwd(), 'index.html');
        if (show && fs.existsSync(rootIndexPath)) {
          const siteName =
            ((catalogCache.data.slices as any)?.settings?.platformName as string) || 'Dizi Urdu';
          const rawHtml = fs.readFileSync(rootIndexPath, 'utf-8');
          const viteHtml = await vite.transformIndexHtml(req.originalUrl, rawHtml);
          const rendered = injectShowSocialMeta(
            viteHtml,
            show,
            siteName,
            slug,
            baseOrigin,
            isShare ? 'share' : 'watch',
            catalogCache.data.version
          );
          res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8');
          if (req.method === 'HEAD') {
            res.end();
          } else {
            res.send(rendered);
          }
          return;
        }
      } catch {}
      next();
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');

    // Dynamically inject live show OpenGraph / WhatsApp meta BEFORE static middleware so dist/watch/<slug> never shadows live catalog
    app.get(['/watch/:slug', '/share/:slug'], async (req, res, next) => {
      try {
        const isShare = req.path.startsWith('/share/');
        const slug = decodeURIComponent(String(req.params.slug || '')).trim();
        const indexPath = path.join(distDir, 'index.html');
        const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
        const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'dizi.dawod.pk').split(',')[0].trim();
        const baseOrigin = `${proto}://${host}`;

        const now = Date.now();
        if (!catalogCache || catalogCache.expiresAt <= now) {
          if (!catalogInFlight) {
            catalogInFlight = getCatalogBundle().finally(() => {
              catalogInFlight = null;
            });
          }
          catalogCache = { data: await catalogInFlight, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
        }
        let shows = Array.isArray((catalogCache.data.slices as any)?.shows)
          ? ((catalogCache.data.slices as any).shows as OgShowCandidate[])
          : [];
        if (shows.length === 0) {
          const backupPath = path.resolve(process.cwd(), 'src', 'full_backup.json');
          if (fs.existsSync(backupPath)) {
            const parsedBackup = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
            if (Array.isArray(parsedBackup?.shows)) {
              shows = parsedBackup.shows as OgShowCandidate[];
            }
          }
        }
        const show = findShowBySlugOrId(shows, slug);
        if (show && fs.existsSync(indexPath)) {
          const siteName =
            ((catalogCache.data.slices as any)?.settings?.platformName as string) || 'Dizi Urdu';
          const baseHtml = fs.readFileSync(indexPath, 'utf-8');
          const rendered = injectShowSocialMeta(
            baseHtml,
            show,
            siteName,
            slug,
            baseOrigin,
            isShare ? 'share' : 'watch',
            catalogCache.data.version
          );
          res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8');
          if (req.method === 'HEAD') {
            res.end();
          } else {
            res.send(rendered);
          }
          return;
        }
      } catch {}
      next();
    });

    app.use(express.static(distDir, { index: 'index.html' }));
    app.get('*', async (req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      const cleanPath = req.path.replace(/^\/+|\/+$/g, '');

      if (cleanPath.startsWith('watch/') || cleanPath.startsWith('share/')) {
        const candidate = path.join(distDir, cleanPath, 'index.html');
        if (candidate.startsWith(distDir + path.sep) && fs.existsSync(candidate)) {
          res.sendFile(candidate);
          return;
        }
      }

      const normalized = cleanPath.toLowerCase();
      if (
        normalized === 'privacy-policy' ||
        normalized === 'terms-of-service' ||
        normalized === 'about'
      ) {
        try {
          let html = fs.readFileSync(indexPath, 'utf-8');
          const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https');
          const host = String(req.headers.host || 'dizi.dawod.pk');
          const baseOrigin = `${proto}://${host}`;
          if (normalized === 'privacy-policy') {
            html = html
              .replace(/<title>.*?<\/title>/i, '<title>Privacy Policy – Dizi Urdu</title>')
              .replace(
                /<link\s+rel=["']canonical["'].*?>/i,
                `<link rel="canonical" href="${baseOrigin}/Privacy-Policy" />`
              )
              .replace(
                /<noscript>[\s\S]*?<\/noscript>/i,
                `<noscript><div style="max-width:760px;margin:0 auto;padding:48px 24px;font-family:system-ui,sans-serif;color:#f1f2f6;background:#0a0a0a;"><h1>Privacy Policy – Dizi Urdu</h1><p>Effective October 2026. Dizi Urdu collects only limited account identifiers (name, email address, username, and selected avatar) alongside your watchlist bookmarks, liked titles, and playback history to synchronize your viewing experience across devices. We do not sell, rent, or trade your personal data to third parties. Authentication is powered by Firebase Authentication.</p><p>You may clear your watchlist or watch history or delete your account from account settings at any time. Contact: support@diziurdu.com.</p><p><a href="/" style="color:#60a5fa;">Back to Dizi Urdu Home</a> · <a href="/Terms-of-Service" style="color:#60a5fa;">Terms of Service</a> · <a href="/About" style="color:#60a5fa;">About</a></p></div></noscript>`
              );
          } else if (normalized === 'terms-of-service') {
            html = html
              .replace(/<title>.*?<\/title>/i, '<title>Terms of Service – Dizi Urdu</title>')
              .replace(
                /<link\s+rel=["']canonical["'].*?>/i,
                `<link rel="canonical" href="${baseOrigin}/Terms-of-Service" />`
              )
              .replace(
                /<noscript>[\s\S]*?<\/noscript>/i,
                `<noscript><div style="max-width:760px;margin:0 auto;padding:48px 24px;font-family:system-ui,sans-serif;color:#f1f2f6;background:#0a0a0a;"><h1>Terms of Service – Dizi Urdu</h1><p>Dizi Urdu provides personal, non-commercial access to Turkish dramas, films, official trailers, cast profiles, and curated playlists. You agree to respect studio copyrights and third-party media provider policies.</p><p><a href="/" style="color:#60a5fa;">Back to Dizi Urdu Home</a> · <a href="/Privacy-Policy" style="color:#60a5fa;">Privacy Policy</a> · <a href="/About" style="color:#60a5fa;">About</a></p></div></noscript>`
              );
          } else {
            html = html
              .replace(/<title>.*?<\/title>/i, '<title>About & FAQ – Dizi Urdu</title>')
              .replace(
                /<link\s+rel=["']canonical["'].*?>/i,
                `<link rel="canonical" href="${baseOrigin}/About" />`
              )
              .replace(
                /<noscript>[\s\S]*?<\/noscript>/i,
                `<noscript><div style="max-width:760px;margin:0 auto;padding:48px 24px;font-family:system-ui,sans-serif;color:#f1f2f6;background:#0a0a0a;"><h1>About Dizi Urdu</h1><p>Dizi Urdu curates Urdu-dubbed Turkish dramas, films, cast biographies, official trailers, and personal watchlists across web, mobile, and TV.</p><p><a href="/" style="color:#60a5fa;">Back to Dizi Urdu Home</a> · <a href="/Privacy-Policy" style="color:#60a5fa;">Privacy Policy</a> · <a href="/Terms-of-Service" style="color:#60a5fa;">Terms of Service</a></p></div></noscript>`
              );
          }
          res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(html);
          return;
        } catch {}
      }

      res.sendFile(indexPath);
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
