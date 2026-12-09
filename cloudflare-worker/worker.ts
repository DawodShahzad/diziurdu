// Ready-to-deploy Cloudflare Worker with native D1 (`env.DB`) binding, Firebase ID token
// verification, TV session tokens, OTP email verification, Profile PIN lockouts, and SPA asset routing.
// Zero external dependencies required — uses Cloudflare WebCrypto & Edge Cache API directly.
import {
  fetchOgImageBuffer,
  findShowBySlugOrId,
  injectShowSocialMeta,
  pickShowShareImageUrl,
  type OgShowCandidate,
} from '../server/ogHelper';

export interface Env {
  DB: D1Database;
  ASSETS?: { fetch: (req: Request) => Promise<Response> };
  FIREBASE_PROJECT_ID: string;
  ADMIN_EMAILS?: string;
  ALLOWED_ORIGINS?: string;
  RESEND_API_KEY?: string;
  OTP_FROM_EMAIL?: string;
}

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
  authTime?: number;
  isTvSession?: boolean;
}

interface CachedJwks {
  keys: JsonWebKey[];
  expiresAt: number;
}

const VALID_ID_RE = /^[a-zA-Z0-9._:@-]{1,128}$/;
const USERNAME_ALPHANUMERIC_RE = /^[a-zA-Z0-9]{1,15}$/;
const ALLOWED_SLICES = new Set(['shows', 'feeds', 'categories', 'notifications', 'settings']);
const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const PBKDF2_ITERATIONS = 100_000;
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_VERIFIED_GRACE_MS = 30 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 20 * 1000;
const OTP_MAX_ATTEMPTS = 5;

const PIN_MAX_FAILURES = 5;
const PIN_LOCKOUT_MS = 15 * 60 * 1000;

const PAIR_TTL_MS = 10 * 60 * 1000;
const TV_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TV_SESSION_PREFIX = 'tvsess_';
const TV_PAIR_RATE_WINDOW_MS = 10 * 60 * 1000;
const TV_PAIR_RATE_MAX = 10;

let jwksCache: CachedJwks | null = null;
const textEncoder = new TextEncoder();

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

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function constantTimeStringsEqual(a: string, b: string): boolean {
  return constantTimeBytesEqual(textEncoder.encode(a), textEncoder.encode(b));
}

function randomBytesHex(byteLength: number): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

function randomInt(minInclusive: number, maxExclusive: number): number {
  const range = maxExclusive - minInclusive;
  const maxValid = Math.floor(0x100000000 / range) * range;
  const arr = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(arr);
    if (arr[0] < maxValid) {
      return minInclusive + (arr[0] % range);
    }
  }
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

async function pbkdf2Sha256Hex(code: string, salt: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(code),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: textEncoder.encode(salt),
      iterations,
    },
    key,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

async function hashFourDigitCode(code: string): Promise<string> {
  const salt = randomBytesHex(16);
  const derived = await pbkdf2Sha256Hex(code, salt, PBKDF2_ITERATIONS);
  return `pbkdf2:sha256:${PBKDF2_ITERATIONS}:${salt}:${derived}`;
}

async function verifyFourDigitCodeHash(code: string, storedHash: string): Promise<boolean> {
  if (!storedHash || !storedHash.startsWith('pbkdf2:sha256:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 5) return false;
  const iterations = Number(parts[2]);
  const salt = parts[3];
  const expectedHex = parts[4];
  if (!Number.isFinite(iterations) || iterations < 1000 || !salt || !expectedHex) return false;
  const expectedBytes = hexToBytes(expectedHex);
  if (!expectedBytes) return false;
  try {
    const derivedHex = await pbkdf2Sha256Hex(code, salt, iterations);
    const derivedBytes = hexToBytes(derivedHex);
    if (!derivedBytes) return false;
    return constantTimeBytesEqual(derivedBytes, expectedBytes);
  } catch {
    return false;
  }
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
  if (!token || token.length > 8192) throw new Error('Malformed JWT');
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
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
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

  const signedData = textEncoder.encode(`${headerB64}.${payloadB64}`);
  const signature = base64UrlToUint8Array(sigB64);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signature as BufferSource,
    signedData as BufferSource
  );
  if (!valid) throw new Error('Invalid JWT signature');

  return {
    uid: payload.sub.trim(),
    email: (payload.email || '').trim().toLowerCase(),
    emailVerified: Boolean(payload.email_verified),
    name: typeof payload.name === 'string' ? payload.name.trim() : undefined,
    picture: typeof payload.picture === 'string' ? payload.picture.trim() : undefined,
    authTime:
      typeof payload.auth_time === 'number' && Number.isFinite(payload.auth_time)
        ? payload.auth_time
        : undefined,
    isTvSession: false,
  };
}

function isTvSessionTokenString(token: string): boolean {
  return typeof token === 'string' && token.startsWith(TV_SESSION_PREFIX) && token.length > 32;
}

async function verifyTvSessionTokenInDb(env: Env, token: string): Promise<VerifiedUser | null> {
  if (!isTvSessionTokenString(token)) return null;
  const tokenHash = await sha256Hex(token);
  const row = (await env.DB.prepare(
    `SELECT token_hash, uid, email, name, picture, expires_at FROM tv_sessions WHERE token_hash = ? LIMIT 1`
  )
    .bind(tokenHash)
    .first()) as {
    token_hash: string;
    uid: string;
    email: string;
    name: string | null;
    picture: string | null;
    expires_at: number;
  } | null;

  if (!row) return null;
  const now = Date.now();
  if (Number(row.expires_at) <= now) {
    await env.DB.prepare(`DELETE FROM tv_sessions WHERE token_hash = ?`).bind(tokenHash).run();
    return null;
  }
  return {
    uid: String(row.uid),
    email: String(row.email || ''),
    emailVerified: true,
    name: row.name || undefined,
    picture: row.picture || undefined,
    isTvSession: true,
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

function cleanOptString(val: unknown, maxLen = 512): string | undefined {
  if (typeof val !== 'string') return undefined;
  return val.trim().slice(0, maxLen);
}

function clampDelta(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0
    ? Math.min(180, Math.round(v * 100) / 100)
    : 0;
}

function cleanTime(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0;
}

function cleanPct(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 0;
}

function normalizeUsername(raw: string): string {
  return String(raw || '').trim().replace(/^@+/, '');
}

function normalizePairCode(raw: string): string {
  return String(raw || '').replace(/\D/g, '').slice(0, 8);
}

function formatPairCode(code8: string): string {
  if (code8.length !== 8) return code8;
  return `${code8.slice(0, 4)}-${code8.slice(4)}`;
}

function getClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP');
  if (cfIp && cfIp.trim()) return cfIp.trim();
  const xff = request.headers.get('X-Forwarded-For');
  if (xff && xff.trim()) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return 'unknown';
}

async function authenticate(request: Request, env: Env): Promise<VerifiedUser | null> {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;

  if (isTvSessionTokenString(token)) {
    return verifyTvSessionTokenInDb(env, token);
  }
  try {
    return await verifyFirebaseToken(token, env.FIREBASE_PROJECT_ID);
  } catch {
    return null;
  }
}

async function checkUsernameAvailabilityInDb(
  env: Env,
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

  const row = excludeUid
    ? await env.DB.prepare(
        `SELECT uid FROM users WHERE LOWER(handle) = LOWER(?) AND uid != ? LIMIT 1`
      )
        .bind(normalized, excludeUid)
        .first()
    : await env.DB.prepare(`SELECT uid FROM users WHERE LOWER(handle) = LOWER(?) LIMIT 1`)
        .bind(normalized)
        .first();

  if (row) {
    return {
      available: false,
      valid: true,
      normalized,
      reason: 'This username is already taken.',
    };
  }
  return { available: true, valid: true, normalized };
}

async function assertSignupOtpVerifiedIfPending(
  env: Env,
  rawEmail: string,
  firebaseEmailVerified: boolean,
  otpVerificationToken?: string
): Promise<{ ok: boolean; error?: string }> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) return { ok: true };
  const now = Date.now();

  const row = (await env.DB.prepare(
    `SELECT code_hash, expires_at, verified FROM otp_verifications WHERE email = ? AND purpose = 'signup' LIMIT 1`
  )
    .bind(email)
    .first()) as { code_hash: string; expires_at: number; verified: number } | null;

  if (!row) return { ok: true };

  if (Number(row.expires_at) < now) {
    await env.DB.prepare(`DELETE FROM otp_verifications WHERE email = ? AND purpose = 'signup'`)
      .bind(email)
      .run();
    return { ok: true };
  }

  if (firebaseEmailVerified) {
    if (Number(row.verified) === 1) {
      await env.DB.prepare(`DELETE FROM otp_verifications WHERE email = ? AND purpose = 'signup'`)
        .bind(email)
        .run();
    }
    return { ok: true };
  }

  if (Number(row.verified) !== 1) {
    return { ok: false, error: 'Please verify your email verification code first.' };
  }

  if (
    otpVerificationToken &&
    typeof row.code_hash === 'string' &&
    row.code_hash.startsWith('tok:')
  ) {
    const providedHash = await sha256Hex(otpVerificationToken.trim());
    if (!constantTimeStringsEqual(providedHash, row.code_hash.slice(4))) {
      return { ok: false, error: 'Invalid email verification token.' };
    }
  }

  await env.DB.prepare(`DELETE FROM otp_verifications WHERE email = ? AND purpose = 'signup'`)
    .bind(email)
    .run();
  return { ok: true };
}

async function consumeVerifiedPinResetOtp(
  env: Env,
  rawEmail: string,
  otpVerificationToken?: string
): Promise<{ ok: boolean; error?: string }> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) {
    return { ok: false, error: 'Account email is required for OTP verification.' };
  }
  const now = Date.now();

  const row = (await env.DB.prepare(
    `SELECT code_hash, expires_at, verified FROM otp_verifications WHERE email = ? AND purpose = 'pin_reset' LIMIT 1`
  )
    .bind(email)
    .first()) as { code_hash: string; expires_at: number; verified: number } | null;

  if (!row || Number(row.verified) !== 1 || Number(row.expires_at) < now) {
    return { ok: false, error: 'Please verify your 4-digit PIN reset code first.' };
  }

  if (
    otpVerificationToken &&
    typeof row.code_hash === 'string' &&
    row.code_hash.startsWith('tok:')
  ) {
    const providedHash = await sha256Hex(otpVerificationToken.trim());
    if (!constantTimeStringsEqual(providedHash, row.code_hash.slice(4))) {
      return { ok: false, error: 'Invalid PIN reset verification token.' };
    }
  }

  await env.DB.prepare(`DELETE FROM otp_verifications WHERE email = ? AND purpose = 'pin_reset'`)
    .bind(email)
    .run();
  return { ok: true };
}

async function verifyProfilePinInDb(
  env: Env,
  uid: string,
  pin: string
): Promise<{ valid: boolean; locked?: boolean; retryAfterSeconds?: number; error?: string }> {
  const rateKey = `pin:${uid}`;
  const now = Date.now();

  const limitRow = (await env.DB.prepare(
    `SELECT count, window_start, locked_until FROM rate_limits WHERE key = ? LIMIT 1`
  )
    .bind(rateKey)
    .first()) as { count: number; window_start: number; locked_until: number } | null;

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

  const userRow = (await env.DB.prepare(
    `SELECT profile_lock_hash, profile_lock_enabled FROM users WHERE uid = ? LIMIT 1`
  )
    .bind(uid)
    .first()) as { profile_lock_hash: string | null; profile_lock_enabled: number } | null;

  if (!userRow || !userRow.profile_lock_enabled || !userRow.profile_lock_hash) {
    return { valid: false };
  }

  const valid =
    /^\d{4}$/.test(pin) && (await verifyFourDigitCodeHash(pin, userRow.profile_lock_hash));

  if (valid) {
    if (limitRow) {
      await env.DB.prepare(`DELETE FROM rate_limits WHERE key = ?`).bind(rateKey).run();
    }
    return { valid: true };
  }

  const windowFresh = Boolean(limitRow && Number(limitRow.window_start) + PIN_LOCKOUT_MS > now);
  const nextCount = windowFresh ? (Number(limitRow!.count) || 0) + 1 : 1;
  const windowStart = windowFresh ? Number(limitRow!.window_start) : now;
  const lockedUntil = nextCount >= PIN_MAX_FAILURES ? now + PIN_LOCKOUT_MS : 0;

  await env.DB.prepare(
    `INSERT INTO rate_limits (key, count, window_start, locked_until)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = excluded.count,
       window_start = excluded.window_start,
       locked_until = excluded.locked_until`
  )
    .bind(rateKey, nextCount, windowStart, lockedUntil)
    .run();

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

async function setProfilePinInDb(
  env: Env,
  uid: string,
  pin: string,
  tokenEmail = '',
  tokenName = ''
): Promise<void> {
  const now = Date.now();
  const pinHash = await hashFourDigitCode(pin);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO users (uid, email, display_name, handle, gender, avatar_url, whatsapp, profile_lock_enabled, profile_lock_hash, created_at, updated_at)
       VALUES (?, ?, ?, '', '', '', '', 1, ?, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET
         profile_lock_enabled = 1,
         profile_lock_hash = excluded.profile_lock_hash,
         updated_at = excluded.updated_at`
    ).bind(uid, tokenEmail, tokenName, pinHash, now, now),
    env.DB.prepare(`DELETE FROM rate_limits WHERE key = ?`).bind(`pin:${uid}`),
  ]);
}

async function deliverOtpEmail(
  env: Env,
  email: string,
  code: string,
  purpose: 'signup' | 'pin_reset',
  platformName = 'Dizi Urdu'
): Promise<{ delivery: 'email' | 'dev_preview'; devCode?: string }> {
  const resendKey = (env.RESEND_API_KEY || '').trim();
  const fromEmail = (env.OTP_FROM_EMAIL || `${platformName} <onboarding@resend.dev>`).trim();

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
    let res: Response;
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
    } catch {
      throw new Error('Failed to send verification email. Please try again.');
    }

    if (res.ok) {
      return { delivery: 'email' };
    }
    throw new Error('Failed to send verification email. Please try again.');
  }

  return { delivery: 'dev_preview', devCode: code };
}

async function consumeIpRateLimit(
  env: Env,
  bucket: string,
  rawIp: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfterSeconds?: number }> {
  const ipHash = (await sha256Hex(rawIp || 'unknown')).slice(0, 32);
  const key = `${bucket}:${ipHash}`;
  const now = Date.now();

  const existing = (await env.DB.prepare(
    `SELECT count, window_start FROM rate_limits WHERE key = ? LIMIT 1`
  )
    .bind(key)
    .first()) as { count: number; window_start: number } | null;

  if (existing && Number(existing.window_start) + windowMs > now) {
    const count = Number(existing.count) || 0;
    if (count >= maxRequests) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((Number(existing.window_start) + windowMs - now) / 1000)
      );
      return { allowed: false, retryAfterSeconds };
    }
    await env.DB.prepare(`UPDATE rate_limits SET count = count + 1 WHERE key = ?`).bind(key).run();
    return { allowed: true };
  }

  await env.DB.prepare(
    `INSERT INTO rate_limits (key, count, window_start, locked_until)
     VALUES (?, 1, ?, 0)
     ON CONFLICT(key) DO UPDATE SET
       count = 1,
       window_start = excluded.window_start,
       locked_until = 0`
  )
    .bind(key, now)
    .run();

  return { allowed: true };
}

async function hydrateUser(env: Env, user: VerifiedUser) {
  const now = Date.now();
  const [userRes, progressRes, watchlistRes, likesRes] = await env.DB.batch([
    env.DB.prepare(
      `SELECT uid, email, display_name, handle, gender, avatar_url, whatsapp, profile_lock_enabled, profile_lock_hash, created_at
       FROM users WHERE uid = ? LIMIT 1`
    ).bind(user.uid),
    env.DB.prepare(
      `SELECT show_id, episode_key, show_title, season_number, episode_number, episode_id, episode_title,
              video_url, video_source_type, thumbnail_url, "current_time", raw_video_time, duration,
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
      gender: u?.gender || '',
      avatarUrl: u?.avatar_url || '',
      whatsapp: u?.whatsapp || '',
      profileLockEnabled: Boolean(u?.profile_lock_enabled),
      hasProfilePin: Boolean(u?.profile_lock_hash),
      createdAt: Number(u?.created_at) || now,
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

async function loadCatalogBundleEdgeCached(
  env: Env,
  ctx: ExecutionContext,
  origin: string
): Promise<{ version: number; updatedAt: number; slices: Record<string, unknown> }> {
  const cache = caches.default;
  const cacheKey = new Request(`${origin}/api/catalog`, { method: 'GET' });
  const cachedRes = await cache.match(cacheKey);
  if (cachedRes) {
    return (await cachedRes.json()) as {
      version: number;
      updatedAt: number;
      slices: Record<string, unknown>;
    };
  }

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
  const bundle = {
    version: Number(meta.version) || 1,
    updatedAt: Number(meta.updated_at) || 0,
    slices,
  };
  const toCache = jsonResponse(bundle, 200, {
    'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600',
  });
  ctx.waitUntil(cache.put(cacheKey, toCache.clone()));
  return bundle;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    // Dynamically inject live OpenGraph & WhatsApp link preview meta for `/watch/:slug` & `/share/:slug`
    if (
      (request.method === 'GET' || request.method === 'HEAD') &&
      (pathname.startsWith('/watch/') || pathname.startsWith('/share/'))
    ) {
      if (env.ASSETS) {
        try {
          const isShare = pathname.startsWith('/share/');
          const rawSlug = pathname.slice(isShare ? '/share/'.length : '/watch/'.length).split('/')[0] || '';
          const slug = decodeURIComponent(rawSlug).trim();
          const bundle = await loadCatalogBundleEdgeCached(env, ctx, url.origin);
          const shows = Array.isArray((bundle.slices as any)?.shows)
            ? ((bundle.slices as any).shows as OgShowCandidate[])
            : [];
          const show = findShowBySlugOrId(shows, slug);
          if (show) {
            const indexAsset = await env.ASSETS.fetch(new Request(`${url.origin}/index.html`));
            if (indexAsset.ok) {
              const baseHtml = await indexAsset.text();
              const siteName =
                ((bundle.slices as any)?.settings?.platformName as string) || 'Dizi Urdu';
              const rendered = injectShowSocialMeta(
                baseHtml,
                show,
                siteName,
                slug,
                url.origin,
                isShare ? 'share' : 'watch',
                bundle.version
              );
              return new Response(request.method === 'HEAD' ? null : rendered, {
                status: 200,
                headers: {
                  'Content-Type': 'text/html; charset=utf-8',
                  'Cache-Control': 'public, max-age=120, stale-while-revalidate=600',
                },
              });
            }
          }
        } catch {}
        return env.ASSETS.fetch(request);
      }
      return jsonResponse({ error: 'Not Found' }, 404);
    }

    // Serve static SPA assets if non-/api request reaches Worker
    if (!pathname.startsWith('/api/')) {
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return jsonResponse({ error: 'Not Found' }, 404);
    }

    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    // =========================================================================
    // Public Endpoints (MUST execute BEFORE authentication check)
    // =========================================================================

    if (pathname === '/api/health' && request.method === 'GET') {
      return jsonResponse({ ok: true, storage: 'cloudflare_d1_worker' }, 200, cors);
    }

    // Same-origin OpenGraph image proxy for WhatsApp & social crawlers
    if (
      (pathname === '/api/og-image.jpg' || pathname === '/api/og-image') &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      const slug = (url.searchParams.get('slug') || '').trim();
      const cache = caches.default;
      const edgeCacheKey = new Request(url.toString(), { method: 'GET' });
      const cachedImg = await cache.match(edgeCacheKey);
      if (cachedImg) {
        return request.method === 'HEAD'
          ? new Response(null, { status: cachedImg.status, headers: cachedImg.headers })
          : cachedImg;
      }

      let targetImage = '';
      try {
        if (slug) {
          const bundle = await loadCatalogBundleEdgeCached(env, ctx, url.origin);
          const shows = Array.isArray((bundle.slices as any)?.shows)
            ? ((bundle.slices as any).shows as OgShowCandidate[])
            : [];
          const matched = findShowBySlugOrId(shows, slug);
          if (matched) {
            targetImage = pickShowShareImageUrl(matched);
          }
        }
      } catch {}

      if (!targetImage) {
        targetImage = (url.searchParams.get('url') || '').trim();
      }

      if (targetImage && !targetImage.startsWith('/')) {
        const fetched = await fetchOgImageBuffer(targetImage);
        if (fetched.ok) {
          const imgRes = new Response(request.method === 'HEAD' ? null : fetched.bytes, {
            status: 200,
            headers: {
              'Content-Type': fetched.contentType,
              'Content-Length': String(fetched.bytes.byteLength),
              'Cache-Control': 'public, max-age=86400, s-maxage=86400',
              'X-Content-Type-Options': 'nosniff',
            },
          });
          if (request.method === 'GET') {
            ctx.waitUntil(cache.put(edgeCacheKey, imgRes.clone()));
          }
          return imgRes;
        }
      }

      if (env.ASSETS) {
        const fallback = await env.ASSETS.fetch(
          new Request(`${url.origin}/favicon/android-chrome-512x512.png`)
        );
        if (fallback.ok) {
          return fallback;
        }
      }
      return jsonResponse({ error: 'Preview image unavailable' }, 404, cors);
    }

    // Public versioned catalog with Edge cache + 304 Not Modified
    if (pathname === '/api/catalog' && request.method === 'GET') {
      const bundle = await loadCatalogBundleEdgeCached(env, ctx, url.origin);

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

    // Public username availability check (optional auth to exclude caller's own UID)
    if (pathname === '/api/auth/username-check' && request.method === 'GET') {
      try {
        const rawUsername = url.searchParams.get('username') || '';
        const maybeUser = await authenticate(request, env);
        const check = await checkUsernameAvailabilityInDb(env, rawUsername, maybeUser?.uid);
        return jsonResponse(check, 200, { ...cors, 'Cache-Control': 'no-store' });
      } catch {
        return jsonResponse(
          { available: false, valid: false, error: 'Failed to check username' },
          500,
          cors
        );
      }
    }

    // Public OTP send (pin_reset strictly requires direct Firebase auth)
    if (pathname === '/api/auth/otp/send' && request.method === 'POST') {
      try {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const purpose = body.purpose === 'pin_reset' ? 'pin_reset' : 'signup';
        const platformName = cleanOptString(body.platformName, 80) || 'Dizi Urdu';
        let targetEmail = (cleanOptString(body.email, 254) || '').toLowerCase();

        if (purpose === 'pin_reset') {
          const authHeader = request.headers.get('Authorization') || '';
          if (!authHeader.startsWith('Bearer ')) {
            return jsonResponse(
              { error: 'Authentication required to request PIN reset OTP' },
              401,
              cors
            );
          }
          try {
            const verifiedUser = await verifyFirebaseToken(
              authHeader.slice(7).trim(),
              env.FIREBASE_PROJECT_ID
            );
            targetEmail = verifiedUser.email || targetEmail;
          } catch (err: any) {
            return jsonResponse(
              { error: err?.message || 'Invalid authentication token' },
              401,
              cors
            );
          }
        }

        if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
          return jsonResponse(
            { sent: false, error: 'Please enter a valid email address.' },
            400,
            cors
          );
        }

        const now = Date.now();
        const prev = (await env.DB.prepare(
          `SELECT last_sent_at FROM otp_verifications WHERE email = ? AND purpose = ? LIMIT 1`
        )
          .bind(targetEmail, purpose)
          .first()) as { last_sent_at: number } | null;

        if (prev && now - Number(prev.last_sent_at) < OTP_RESEND_COOLDOWN_MS) {
          const waitSec = Math.ceil(
            (OTP_RESEND_COOLDOWN_MS - (now - Number(prev.last_sent_at))) / 1000
          );
          return jsonResponse(
            {
              sent: false,
              retryAfterSeconds: waitSec,
              error: `Please wait ${waitSec}s before requesting a new code.`,
            },
            429,
            cors
          );
        }

        const code = String(randomInt(1000, 10000));
        const codeHash = await hashFourDigitCode(code);
        const expiresAt = now + OTP_TTL_MS;

        let sentInfo: { delivery: 'email' | 'dev_preview'; devCode?: string };
        try {
          sentInfo = await deliverOtpEmail(env, targetEmail, code, purpose, platformName);
        } catch (err: any) {
          return jsonResponse(
            {
              sent: false,
              error: err?.message || 'Failed to send verification email. Please try again.',
            },
            502,
            cors
          );
        }

        await env.DB.prepare(
          `INSERT INTO otp_verifications (email, purpose, code_hash, expires_at, attempts, last_sent_at, verified)
           VALUES (?, ?, ?, ?, 0, ?, 0)
           ON CONFLICT(email, purpose) DO UPDATE SET
             code_hash = excluded.code_hash,
             expires_at = excluded.expires_at,
             attempts = 0,
             last_sent_at = excluded.last_sent_at,
             verified = 0`
        )
          .bind(targetEmail, purpose, codeHash, expiresAt, now)
          .run();

        return jsonResponse(
          {
            sent: true,
            delivery: sentInfo.delivery,
            ...(sentInfo.devCode ? { devCode: sentInfo.devCode } : {}),
          },
          200,
          { ...cors, 'Cache-Control': 'no-store' }
        );
      } catch {
        return jsonResponse(
          { sent: false, error: 'Failed to send verification code' },
          500,
          cors
        );
      }
    }

    // Public OTP verify
    if (pathname === '/api/auth/otp/verify' && request.method === 'POST') {
      try {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const purpose = body.purpose === 'pin_reset' ? 'pin_reset' : 'signup';
        const email = (cleanOptString(body.email, 254) || '').toLowerCase();
        const code = cleanOptString(body.code, 10) || '';

        if (!email || !/^\d{4}$/.test(code)) {
          return jsonResponse(
            { verified: false, error: 'Please enter the 4-digit verification code.' },
            400,
            cors
          );
        }

        const now = Date.now();
        const row = (await env.DB.prepare(
          `SELECT code_hash, expires_at, attempts, verified FROM otp_verifications WHERE email = ? AND purpose = ? LIMIT 1`
        )
          .bind(email, purpose)
          .first()) as {
          code_hash: string;
          expires_at: number;
          attempts: number;
          verified: number;
        } | null;

        if (!row || Number(row.verified) === 1) {
          return jsonResponse(
            { verified: false, error: 'No verification code found. Please request a new code.' },
            400,
            cors
          );
        }
        if (Number(row.expires_at) < now) {
          await env.DB.prepare(`DELETE FROM otp_verifications WHERE email = ? AND purpose = ?`)
            .bind(email, purpose)
            .run();
          return jsonResponse(
            { verified: false, error: 'Verification code expired. Please request a new code.' },
            400,
            cors
          );
        }
        if (Number(row.attempts) >= OTP_MAX_ATTEMPTS) {
          return jsonResponse(
            { verified: false, error: 'Too many incorrect attempts. Please request a new code.' },
            400,
            cors
          );
        }
        const match = await verifyFourDigitCodeHash(code, String(row.code_hash || ''));
        if (!match) {
          await env.DB.prepare(
            `UPDATE otp_verifications SET attempts = attempts + 1 WHERE email = ? AND purpose = ?`
          )
            .bind(email, purpose)
            .run();
          return jsonResponse(
            { verified: false, error: 'Incorrect 4-digit code. Please try again.' },
            400,
            cors
          );
        }

        const verificationToken = `otpver_${randomBytesHex(24)}`;
        const storedTokenHash = `tok:${await sha256Hex(verificationToken)}`;
        await env.DB.prepare(
          `UPDATE otp_verifications SET verified = 1, code_hash = ?, expires_at = ? WHERE email = ? AND purpose = ?`
        )
          .bind(storedTokenHash, now + OTP_VERIFIED_GRACE_MS, email, purpose)
          .run();

        return jsonResponse({ verified: true, verificationToken }, 200, {
          ...cors,
          'Cache-Control': 'no-store',
        });
      } catch {
        return jsonResponse({ verified: false, error: 'Failed to verify code' }, 500, cors);
      }
    }

    // Public TV Pairing: create session (IP rate-limited)
    if (pathname === '/api/tv-pair/create' && request.method === 'POST') {
      try {
        const rate = await consumeIpRateLimit(
          env,
          'tvpair',
          getClientIp(request),
          TV_PAIR_RATE_MAX,
          TV_PAIR_RATE_WINDOW_MS
        );
        if (!rate.allowed) {
          return jsonResponse(
            {
              error: 'Too many TV pairing requests. Please wait a few minutes and try again.',
            },
            429,
            {
              ...cors,
              'Cache-Control': 'no-store',
              ...(rate.retryAfterSeconds
                ? { 'Retry-After': String(rate.retryAfterSeconds) }
                : {}),
            }
          );
        }

        const now = Date.now();
        await env.DB.prepare(`DELETE FROM tv_pair_sessions WHERE expires_at <= ?`).bind(now).run();

        let code = '';
        for (let attempt = 0; attempt < 15; attempt++) {
          const candidate = String(randomInt(10000000, 100000000));
          const exists = await env.DB.prepare(
            `SELECT code FROM tv_pair_sessions WHERE code = ? AND expires_at > ? LIMIT 1`
          )
            .bind(candidate, now)
            .first();
          if (!exists) {
            code = candidate;
            break;
          }
        }
        if (!code) code = String(randomInt(10000000, 100000000));

        const secret = crypto.randomUUID();
        const formattedCode = formatPairCode(code);
        const expiresAt = now + PAIR_TTL_MS;

        await env.DB.prepare(
          `INSERT INTO tv_pair_sessions (code, secret, status, created_at, expires_at, approved_at, tv_session_token, uid, email, name, picture)
           VALUES (?, ?, 'pending', ?, ?, NULL, NULL, NULL, NULL, NULL, NULL)
           ON CONFLICT(code) DO UPDATE SET
             secret = excluded.secret,
             status = 'pending',
             created_at = excluded.created_at,
             expires_at = excluded.expires_at,
             approved_at = NULL,
             tv_session_token = NULL,
             uid = NULL,
             email = NULL,
             name = NULL,
             picture = NULL`
        )
          .bind(code, secret, now, expiresAt)
          .run();

        return jsonResponse({ code, formattedCode, secret, expiresAt }, 200, {
          ...cors,
          'Cache-Control': 'no-store',
        });
      } catch {
        return jsonResponse({ error: 'Failed to create TV pairing code' }, 500, cors);
      }
    }

    // Public TV Pairing: poll status
    if (pathname === '/api/tv-pair/status' && request.method === 'GET') {
      try {
        const code = normalizePairCode(url.searchParams.get('code') || '');
        const secret = url.searchParams.get('secret') || '';
        const now = Date.now();

        if (!code || !secret) {
          return jsonResponse({ status: 'expired' }, 200, {
            ...cors,
            'Cache-Control': 'no-store',
          });
        }

        const sess = (await env.DB.prepare(
          `SELECT code, secret, status, expires_at, tv_session_token, uid, email, name, picture
           FROM tv_pair_sessions WHERE code = ? LIMIT 1`
        )
          .bind(code)
          .first()) as {
          code: string;
          secret: string;
          status: string;
          expires_at: number;
          tv_session_token: string | null;
          uid: string | null;
          email: string | null;
          name: string | null;
          picture: string | null;
        } | null;

        if (!sess || Number(sess.expires_at) <= now) {
          if (sess) {
            await env.DB.prepare(`DELETE FROM tv_pair_sessions WHERE code = ?`).bind(code).run();
          }
          return jsonResponse({ status: 'expired' }, 200, {
            ...cors,
            'Cache-Control': 'no-store',
          });
        }

        if (!constantTimeStringsEqual(String(sess.secret || ''), secret)) {
          return jsonResponse({ status: 'expired' }, 200, {
            ...cors,
            'Cache-Control': 'no-store',
          });
        }

        if (sess.status === 'approved' && sess.tv_session_token && sess.uid) {
          const tvUser: VerifiedUser = {
            uid: String(sess.uid),
            email: String(sess.email || ''),
            emailVerified: true,
            name: sess.name || undefined,
            picture: sess.picture || undefined,
            isTvSession: true,
          };
          const cloudState = await hydrateUser(env, tvUser);
          return jsonResponse(
            {
              status: 'approved',
              tvSessionToken: String(sess.tv_session_token),
              user: {
                uid: tvUser.uid,
                email: tvUser.email,
                name: tvUser.name,
                picture: tvUser.picture,
              },
              cloudState,
            },
            200,
            { ...cors, 'Cache-Control': 'no-store' }
          );
        }

        return jsonResponse(
          { status: 'pending', expiresAt: Number(sess.expires_at) },
          200,
          { ...cors, 'Cache-Control': 'no-store' }
        );
      } catch {
        return jsonResponse(
          { status: 'pending', error: 'Failed to check TV pairing status' },
          500,
          cors
        );
      }
    }

    // Public TV Pairing: logout / revoke TV session token
    if (pathname === '/api/tv-pair/logout' && request.method === 'POST') {
      try {
        const authHeader = request.headers.get('Authorization') || '';
        const headerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const body = (await request.json().catch(() => ({}))) as { token?: unknown };
        const bodyToken = typeof body.token === 'string' ? body.token.trim() : '';
        const targetToken = headerToken || bodyToken;
        if (isTvSessionTokenString(targetToken)) {
          const tokenHash = await sha256Hex(targetToken);
          await env.DB.prepare(`DELETE FROM tv_sessions WHERE token_hash = ?`).bind(tokenHash).run();
        }
      } catch {}
      return jsonResponse({ ok: true }, 200, { ...cors, 'Cache-Control': 'no-store' });
    }

    // =========================================================================
    // Authenticated User Routes (Firebase ID Token OR TV Session Token)
    // =========================================================================

    const user = await authenticate(request, env);
    if (!user) {
      return jsonResponse({ error: 'Unauthorized' }, 401, cors);
    }

    if (pathname === '/api/user/state' && request.method === 'GET') {
      const state = await hydrateUser(env, user);
      return jsonResponse(state, 200, { ...cors, 'Cache-Control': 'no-store' });
    }

    if (pathname === '/api/user/username' && request.method === 'POST') {
      try {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const rawUsername = typeof body.username === 'string' ? body.username : '';
        const check = await checkUsernameAvailabilityInDb(env, rawUsername, user.uid);
        if (!check.valid) {
          return jsonResponse(
            { ok: false, error: check.reason || 'Invalid username.' },
            400,
            { ...cors, 'Cache-Control': 'no-store' }
          );
        }
        if (!check.available) {
          return jsonResponse(
            { ok: false, error: check.reason || 'This username is already taken.' },
            409,
            { ...cors, 'Cache-Control': 'no-store' }
          );
        }

        const now = Date.now();
        await env.DB.prepare(
          `INSERT INTO users (uid, email, display_name, handle, gender, avatar_url, whatsapp, profile_lock_enabled, profile_lock_hash, created_at, updated_at)
           VALUES (?, ?, ?, ?, '', '', '', 0, NULL, ?, ?)
           ON CONFLICT(uid) DO UPDATE SET
             handle = excluded.handle,
             updated_at = excluded.updated_at`
        )
          .bind(user.uid, user.email, user.name || '', check.normalized, now, now)
          .run();

        return jsonResponse({ ok: true, username: check.normalized }, 200, {
          ...cors,
          'Cache-Control': 'no-store',
        });
      } catch {
        return jsonResponse({ ok: false, error: 'Failed to update username' }, 500, cors);
      }
    }

    if (pathname === '/api/user/pin/set' && request.method === 'POST') {
      try {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
        if (!/^\d{4}$/.test(pin)) {
          return jsonResponse({ error: 'PIN must be exactly 4 digits' }, 400, cors);
        }
        await setProfilePinInDb(env, user.uid, pin, user.email, user.name || '');
        return jsonResponse({ ok: true, enabled: true }, 200, {
          ...cors,
          'Cache-Control': 'no-store',
        });
      } catch {
        return jsonResponse({ error: 'Failed to save profile PIN' }, 500, cors);
      }
    }

    if (pathname === '/api/user/pin/verify' && request.method === 'POST') {
      try {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
        const check = await verifyProfilePinInDb(env, user.uid, pin);
        if (check.locked) {
          return jsonResponse(
            {
              valid: false,
              error: check.error || 'Too many incorrect PIN attempts. Please try again later.',
            },
            429,
            {
              ...cors,
              'Cache-Control': 'no-store',
              ...(check.retryAfterSeconds
                ? { 'Retry-After': String(check.retryAfterSeconds) }
                : {}),
            }
          );
        }
        return jsonResponse({ valid: check.valid }, 200, {
          ...cors,
          'Cache-Control': 'no-store',
        });
      } catch {
        return jsonResponse({ valid: false, error: 'Failed to verify PIN' }, 500, cors);
      }
    }

    if (pathname === '/api/user/pin/disable' && request.method === 'POST') {
      try {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
        const check = await verifyProfilePinInDb(env, user.uid, pin);
        if (check.locked) {
          return jsonResponse(
            {
              disabled: false,
              error: check.error || 'Too many incorrect PIN attempts. Please try again later.',
            },
            429,
            {
              ...cors,
              'Cache-Control': 'no-store',
              ...(check.retryAfterSeconds
                ? { 'Retry-After': String(check.retryAfterSeconds) }
                : {}),
            }
          );
        }
        if (!check.valid) {
          return jsonResponse(
            { disabled: false, error: 'Incorrect PIN. Please try again.' },
            400,
            { ...cors, 'Cache-Control': 'no-store' }
          );
        }

        const now = Date.now();
        await env.DB.batch([
          env.DB.prepare(
            `UPDATE users SET profile_lock_enabled = 0, profile_lock_hash = NULL, updated_at = ? WHERE uid = ?`
          ).bind(now, user.uid),
          env.DB.prepare(`DELETE FROM rate_limits WHERE key = ?`).bind(`pin:${user.uid}`),
        ]);

        return jsonResponse({ ok: true, disabled: true }, 200, {
          ...cors,
          'Cache-Control': 'no-store',
        });
      } catch {
        return jsonResponse({ error: 'Failed to disable profile lock' }, 500, cors);
      }
    }

    if (pathname === '/api/user/pin/reset' && request.method === 'POST') {
      try {
        if (user.isTvSession) {
          return jsonResponse({ error: 'Direct login required to reset profile PIN' }, 403, cors);
        }

        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const rawMethod = body.method;
        const method = rawMethod === undefined ? 'password' : rawMethod;
        const newPin = typeof body.newPin === 'string' ? body.newPin.trim() : undefined;

        if (newPin !== undefined && newPin !== '' && !/^\d{4}$/.test(newPin)) {
          return jsonResponse({ error: 'New PIN must be exactly 4 digits' }, 400, cors);
        }

        if (method !== 'password' && method !== 'google' && method !== 'otp') {
          return jsonResponse({ error: 'Unsupported verification method' }, 400, cors);
        }

        if (method === 'otp') {
          const otpCheck = await consumeVerifiedPinResetOtp(
            env,
            user.email,
            cleanOptString(body.otpVerificationToken, 128)
          );
          if (!otpCheck.ok) {
            return jsonResponse(
              { error: otpCheck.error || 'OTP verification required' },
              403,
              cors
            );
          }
        } else {
          const nowSec = Math.floor(Date.now() / 1000);
          if (!user.authTime || user.authTime > nowSec + 60 || nowSec - user.authTime > 300) {
            return jsonResponse(
              {
                error:
                  'For security, please re-confirm your password or Google sign-in before resetting your profile PIN.',
              },
              403,
              cors
            );
          }
        }

        if (newPin !== undefined && newPin !== '') {
          await setProfilePinInDb(env, user.uid, newPin, user.email, user.name || '');
          return jsonResponse({ ok: true, profileLockEnabled: true }, 200, {
            ...cors,
            'Cache-Control': 'no-store',
          });
        }

        const now = Date.now();
        await env.DB.batch([
          env.DB.prepare(
            `UPDATE users SET profile_lock_enabled = 0, profile_lock_hash = NULL, updated_at = ? WHERE uid = ?`
          ).bind(now, user.uid),
          env.DB.prepare(`DELETE FROM rate_limits WHERE key = ?`).bind(`pin:${user.uid}`),
        ]);

        return jsonResponse({ ok: true, profileLockEnabled: false }, 200, {
          ...cors,
          'Cache-Control': 'no-store',
        });
      } catch {
        return jsonResponse({ error: 'Failed to reset profile PIN' }, 500, cors);
      }
    }

    if (pathname === '/api/tv-pair/approve' && request.method === 'POST') {
      try {
        if (user.isTvSession) {
          return jsonResponse(
            { error: 'Please sign in on a phone or computer browser to approve TV login.' },
            403,
            cors
          );
        }

        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const code = normalizePairCode(typeof body.code === 'string' ? body.code : '');
        if (code.length !== 8) {
          return jsonResponse(
            { ok: false, error: 'Please enter the full 8-digit code shown on your TV.' },
            400,
            { ...cors, 'Cache-Control': 'no-store' }
          );
        }

        const now = Date.now();
        const sess = (await env.DB.prepare(
          `SELECT code, status, expires_at FROM tv_pair_sessions WHERE code = ? LIMIT 1`
        )
          .bind(code)
          .first()) as {
          code: string;
          status: string;
          expires_at: number;
        } | null;

        if (!sess || Number(sess.expires_at) <= now || sess.status === 'approved') {
          return jsonResponse(
            {
              ok: false,
              error: 'This code is invalid or expired. Check your TV for a new code.',
            },
            400,
            { ...cors, 'Cache-Control': 'no-store' }
          );
        }

        const rawSessionToken = `${TV_SESSION_PREFIX}${randomBytesHex(32)}`;
        const tokenHash = await sha256Hex(rawSessionToken);
        const sessionExpiresAt = now + TV_SESSION_TTL_MS;
        const shortApprovalExpiry = Math.min(Number(sess.expires_at), now + 2 * 60 * 1000);

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO tv_sessions (token_hash, uid, email, name, picture, created_at, expires_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            tokenHash,
            user.uid,
            user.email,
            user.name ?? null,
            user.picture ?? null,
            now,
            sessionExpiresAt
          ),
          env.DB.prepare(
            `UPDATE tv_pair_sessions
             SET status = 'approved',
                 approved_at = ?,
                 expires_at = ?,
                 tv_session_token = ?,
                 uid = ?,
                 email = ?,
                 name = ?,
                 picture = ?
             WHERE code = ?`
          ).bind(
            now,
            shortApprovalExpiry,
            rawSessionToken,
            user.uid,
            user.email,
            user.name ?? null,
            user.picture ?? null,
            code
          ),
        ]);

        return jsonResponse(
          { ok: true, formattedCode: formatPairCode(String(sess.code)) },
          200,
          { ...cors, 'Cache-Control': 'no-store' }
        );
      } catch {
        return jsonResponse(
          { ok: false, error: 'Failed to approve TV pairing code' },
          500,
          cors
        );
      }
    }

    if (pathname === '/api/user/account' && request.method === 'DELETE') {
      try {
        if (user.isTvSession) {
          return jsonResponse({ error: 'Direct login required to delete account' }, 403, cors);
        }

        const stmts: D1PreparedStatement[] = [
          env.DB.prepare(`DELETE FROM user_progress WHERE uid = ?`).bind(user.uid),
          env.DB.prepare(`DELETE FROM user_watchlist WHERE uid = ?`).bind(user.uid),
          env.DB.prepare(`DELETE FROM user_likes WHERE uid = ?`).bind(user.uid),
          env.DB.prepare(`DELETE FROM tv_sessions WHERE uid = ?`).bind(user.uid),
          env.DB.prepare(`DELETE FROM rate_limits WHERE key = ?`).bind(`pin:${user.uid}`),
          env.DB.prepare(`DELETE FROM users WHERE uid = ?`).bind(user.uid),
        ];
        if (user.email) {
          stmts.push(
            env.DB.prepare(`DELETE FROM otp_verifications WHERE email = ?`).bind(user.email)
          );
        }
        await env.DB.batch(stmts);
        ctx.waitUntil(caches.default.delete(new Request(`${url.origin}/api/top10`, { method: 'GET' })));

        return jsonResponse({ ok: true, deleted: true }, 200, {
          ...cors,
          'Cache-Control': 'no-store',
        });
      } catch {
        return jsonResponse({ error: 'Failed to delete online account data' }, 500, cors);
      }
    }

    if (pathname === '/api/user/sync' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as Record<string, any>;
      const otpCheck = await assertSignupOtpVerifiedIfPending(
        env,
        user.email,
        user.emailVerified,
        cleanOptString(body.otpVerificationToken, 128)
      );
      if (!otpCheck.ok) {
        return jsonResponse({ error: otpCheck.error || 'Email verification required' }, 403, cors);
      }

      const now = Date.now();
      const statements: D1PreparedStatement[] = [];

      if (body.profilePatch && typeof body.profilePatch === 'object') {
        const p = body.profilePatch;
        let safeHandle: string | null = null;
        if (p.handle !== undefined) {
          const cleaned = normalizeUsername(String(p.handle));
          if (cleaned === '') {
            safeHandle = '';
          } else if (USERNAME_ALPHANUMERIC_RE.test(cleaned)) {
            const avail = await checkUsernameAvailabilityInDb(env, cleaned, user.uid);
            if (avail.available) {
              safeHandle = cleaned;
            }
          }
        }

        statements.push(
          env.DB.prepare(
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
               updated_at = excluded.updated_at`
          ).bind(
            user.uid,
            cleanOptString(p.email, 254) ?? user.email ?? '',
            cleanOptString(p.displayName, 120) ?? null,
            safeHandle,
            cleanOptString(p.gender, 32) ?? null,
            cleanOptString(p.avatarUrl, 1024) ?? null,
            cleanOptString(p.whatsapp, 40) ?? null,
            p.profileLockEnabled ? 1 : 0,
            p.profileLockHash === null ? null : cleanOptString(p.profileLockHash, 128) ?? null,
            now,
            now,
            p.profileLockEnabled !== undefined ? 1 : null,
            p.profileLockEnabled !== undefined ? (p.profileLockEnabled ? 1 : 0) : null,
            p.profileLockHash !== undefined ? 1 : null,
            p.profileLockHash !== undefined
              ? p.profileLockHash === null
                ? null
                : cleanOptString(p.profileLockHash, 128) ?? null
              : null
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
      const otpCheck = await assertSignupOtpVerifiedIfPending(
        env,
        user.email,
        user.emailVerified,
        cleanOptString(body.otpVerificationToken, 128)
      );
      if (!otpCheck.ok) {
        return jsonResponse({ error: otpCheck.error || 'Email verification required' }, 403, cors);
      }

      const now = Date.now();
      const statements: D1PreparedStatement[] = [];
      const p = body.profile && typeof body.profile === 'object' ? body.profile : {};

      let safeMergeHandle = '';
      if (p.handle) {
        const cleaned = normalizeUsername(String(p.handle));
        if (USERNAME_ALPHANUMERIC_RE.test(cleaned)) {
          const avail = await checkUsernameAvailabilityInDb(env, cleaned, user.uid);
          if (avail.available) safeMergeHandle = cleaned;
        }
      }

      statements.push(
        env.DB.prepare(
          `INSERT INTO users (uid, email, display_name, handle, gender, avatar_url, whatsapp, profile_lock_enabled, profile_lock_hash, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)
           ON CONFLICT(uid) DO UPDATE SET
             email = COALESCE(NULLIF(users.email, ''), NULLIF(excluded.email, '')),
             display_name = COALESCE(NULLIF(users.display_name, ''), NULLIF(excluded.display_name, '')),
             handle = COALESCE(NULLIF(users.handle, ''), NULLIF(excluded.handle, '')),
             gender = COALESCE(NULLIF(users.gender, ''), NULLIF(excluded.gender, '')),
             avatar_url = COALESCE(NULLIF(users.avatar_url, ''), NULLIF(excluded.avatar_url, '')),
             whatsapp = COALESCE(NULLIF(users.whatsapp, ''), NULLIF(excluded.whatsapp, '')),
             updated_at = excluded.updated_at`
        ).bind(
          user.uid,
          user.email || cleanOptString(p.email, 254) || '',
          user.name || cleanOptString(p.displayName, 120) || '',
          safeMergeHandle,
          cleanOptString(p.gender, 32) || '',
          cleanOptString(p.avatarUrl, 1024) || '',
          cleanOptString(p.whatsapp, 40) || '',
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
      if (user.isTvSession) {
        return jsonResponse({ error: 'Direct admin login required' }, 403, cors);
      }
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
