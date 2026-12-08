import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { VerifiedFirebaseUser } from './firebaseVerify';
import {
  d1Query,
  ensureD1Schema,
  isLiveCloudflareD1Configured,
} from './d1Client';

export interface TvPairSession {
  code: string; // 8 digits without hyphen, e.g. "84638895"
  formattedCode: string; // "8463-8895"
  secret: string;
  status: 'pending' | 'approved' | 'expired';
  createdAt: number;
  expiresAt: number;
  approvedAt?: number;
  tvSessionToken?: string;
  user?: {
    uid: string;
    email: string;
    name?: string;
    picture?: string;
  };
}

interface PersistedTvTokenRecord {
  tokenHash: string;
  uid: string;
  email: string;
  name?: string;
  picture?: string;
  createdAt: number;
  expiresAt: number;
}

const PAIR_TTL_MS = 10 * 60 * 1000; // 10 minutes
const TV_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const TV_SESSION_PREFIX = 'tvsess_';
const TV_SESSION_STORE_PATH = path.resolve(process.cwd(), '.local-tv-sessions.json');
const TV_PAIR_STORE_PATH = path.resolve(process.cwd(), '.local-tv-pair-sessions.json');

const activePairSessions = new Map<string, TvPairSession>(); // local non-D1 dev fallback only
const activeTvTokens = new Map<string, PersistedTvTokenRecord>(); // local non-D1 dev fallback only
let tokensLoadedFromDisk = false;
let pairSessionsLoadedFromDisk = false;

function normalizePairCode(raw: string): string {
  return String(raw || '').replace(/\D/g, '').slice(0, 8);
}

function formatPairCode(code8: string): string {
  if (code8.length !== 8) return code8;
  return `${code8.slice(0, 4)}-${code8.slice(4)}`;
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function ensurePairSessionsLoaded(): void {
  if (pairSessionsLoadedFromDisk) return;
  pairSessionsLoadedFromDisk = true;
  try {
    if (!fs.existsSync(TV_PAIR_STORE_PATH)) return;
    const raw = fs.readFileSync(TV_PAIR_STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as { pairs?: TvPairSession[] };
    const now = Date.now();
    if (Array.isArray(parsed?.pairs)) {
      for (const sess of parsed.pairs) {
        if (sess && sess.code && sess.secret && sess.expiresAt > now) {
          activePairSessions.set(sess.code, sess);
        }
      }
    }
  } catch {
    // Non-fatal local store read failure
  }
}

function persistPairSessionsToDisk(): void {
  try {
    const now = Date.now();
    const list: TvPairSession[] = [];
    for (const [k, sess] of activePairSessions.entries()) {
      if (sess.expiresAt <= now) {
        activePairSessions.delete(k);
      } else {
        list.push(sess);
      }
    }
    fs.writeFileSync(TV_PAIR_STORE_PATH, JSON.stringify({ pairs: list }, null, 2), 'utf-8');
  } catch {
    // Non-fatal write failure
  }
}

function ensureTokensLoaded(): void {
  if (tokensLoadedFromDisk) return;
  tokensLoadedFromDisk = true;
  try {
    if (!fs.existsSync(TV_SESSION_STORE_PATH)) return;
    const raw = fs.readFileSync(TV_SESSION_STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as { tokens?: PersistedTvTokenRecord[] };
    const now = Date.now();
    if (Array.isArray(parsed?.tokens)) {
      for (const rec of parsed.tokens) {
        if (rec && rec.tokenHash && rec.uid && rec.expiresAt > now) {
          activeTvTokens.set(rec.tokenHash, rec);
        }
      }
    }
  } catch {
    // Non-fatal local store read failure
  }
}

function persistTokensToDisk(): void {
  try {
    const now = Date.now();
    const list: PersistedTvTokenRecord[] = [];
    for (const [k, rec] of activeTvTokens.entries()) {
      if (rec.expiresAt <= now) {
        activeTvTokens.delete(k);
      } else {
        list.push(rec);
      }
    }
    fs.writeFileSync(TV_SESSION_STORE_PATH, JSON.stringify({ tokens: list }, null, 2), 'utf-8');
  } catch {
    // Non-fatal write failure (e.g. read-only container fs)
  }
}

function pruneExpiredPairsLocal(now = Date.now()): void {
  ensurePairSessionsLoaded();
  let removed = false;
  for (const [k, sess] of activePairSessions.entries()) {
    if (sess.expiresAt <= now) {
      activePairSessions.delete(k);
      removed = true;
    }
  }
  if (removed) {
    persistPairSessionsToDisk();
  }
}

export async function createTvPairSession(): Promise<{
  code: string;
  formattedCode: string;
  secret: string;
  expiresAt: number;
}> {
  const now = Date.now();

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    // Opportunistically clean expired pairing codes
    await d1Query(`DELETE FROM tv_pair_sessions WHERE expires_at <= ?`, [now]);

    let code = '';
    for (let attempt = 0; attempt < 15; attempt++) {
      const candidate = String(crypto.randomInt(10000000, 100000000));
      const existing = await d1Query<{ code: string }>(
        `SELECT code FROM tv_pair_sessions WHERE code = ? AND expires_at > ? LIMIT 1`,
        [candidate, now]
      );
      if (existing.length === 0) {
        code = candidate;
        break;
      }
    }
    if (!code) {
      code = String(crypto.randomInt(10000000, 100000000));
    }

    const secret = crypto.randomUUID();
    const formattedCode = formatPairCode(code);
    const expiresAt = now + PAIR_TTL_MS;

    await d1Query(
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
         picture = NULL`,
      [code, secret, now, expiresAt]
    );

    return { code, formattedCode, secret, expiresAt };
  }

  pruneExpiredPairsLocal(now);

  let code = '';
  for (let attempt = 0; attempt < 15; attempt++) {
    const candidate = String(crypto.randomInt(10000000, 100000000));
    if (!activePairSessions.has(candidate)) {
      code = candidate;
      break;
    }
  }
  if (!code) {
    code = String(crypto.randomInt(10000000, 100000000));
  }

  const secret = crypto.randomUUID();
  const formattedCode = formatPairCode(code);
  const expiresAt = now + PAIR_TTL_MS;

  activePairSessions.set(code, {
    code,
    formattedCode,
    secret,
    status: 'pending',
    createdAt: now,
    expiresAt,
  });
  persistPairSessionsToDisk();

  return { code, formattedCode, secret, expiresAt };
}

export async function getTvPairSessionStatus(
  rawCode: string,
  secret: string
): Promise<{
  status: 'pending' | 'approved' | 'expired';
  tvSessionToken?: string;
  user?: TvPairSession['user'];
  expiresAt?: number;
}> {
  const now = Date.now();
  const code = normalizePairCode(rawCode);
  if (!code || !secret) return { status: 'expired' };

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    const rows = await d1Query<{
      code: string;
      secret: string;
      status: string;
      expires_at: number;
      tv_session_token: string | null;
      uid: string | null;
      email: string | null;
      name: string | null;
      picture: string | null;
    }>(
      `SELECT code, secret, status, expires_at, tv_session_token, uid, email, name, picture
       FROM tv_pair_sessions WHERE code = ? LIMIT 1`,
      [code]
    );
    const sess = rows[0];
    if (!sess || Number(sess.expires_at) <= now) {
      if (sess) {
        await d1Query(`DELETE FROM tv_pair_sessions WHERE code = ?`, [code]);
      }
      return { status: 'expired' };
    }
    if (!constantTimeStringEqual(String(sess.secret || ''), secret)) {
      return { status: 'expired' };
    }
    if (sess.status === 'approved' && sess.tv_session_token && sess.uid) {
      return {
        status: 'approved',
        tvSessionToken: String(sess.tv_session_token),
        user: {
          uid: String(sess.uid),
          email: String(sess.email || ''),
          name: sess.name || undefined,
          picture: sess.picture || undefined,
        },
        expiresAt: Number(sess.expires_at),
      };
    }
    return {
      status: 'pending',
      expiresAt: Number(sess.expires_at),
    };
  }

  pruneExpiredPairsLocal(now);
  const sess = activePairSessions.get(code);
  if (!sess || sess.expiresAt <= now) {
    return { status: 'expired' };
  }
  if (!constantTimeStringEqual(sess.secret, secret)) {
    return { status: 'expired' };
  }
  if (sess.status === 'approved' && sess.tvSessionToken) {
    return {
      status: 'approved',
      tvSessionToken: sess.tvSessionToken,
      user: sess.user,
      expiresAt: sess.expiresAt,
    };
  }
  return {
    status: 'pending',
    expiresAt: sess.expiresAt,
  };
}

export async function approveTvPairCode(
  rawCode: string,
  user: VerifiedFirebaseUser
): Promise<{ ok: boolean; formattedCode?: string; error?: string }> {
  const now = Date.now();
  const code = normalizePairCode(rawCode);
  if (code.length !== 8) {
    return { ok: false, error: 'Please enter the full 8-digit code shown on your TV.' };
  }

  const rawSessionToken = `${TV_SESSION_PREFIX}${crypto.randomBytes(32).toString('hex')}`;
  const tokenHash = hashToken(rawSessionToken);
  const sessionExpiresAt = now + TV_SESSION_TTL_MS;

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    const rows = await d1Query<{
      code: string;
      status: string;
      expires_at: number;
    }>(
      `SELECT code, status, expires_at FROM tv_pair_sessions WHERE code = ? LIMIT 1`,
      [code]
    );
    const sess = rows[0];
    if (!sess || Number(sess.expires_at) <= now || sess.status === 'approved') {
      return { ok: false, error: 'This code is invalid or expired. Check your TV for a new code.' };
    }

    await d1Query(
      `INSERT INTO tv_sessions (token_hash, uid, email, name, picture, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [tokenHash, user.uid, user.email, user.name ?? null, user.picture ?? null, now, sessionExpiresAt]
    );

    const shortApprovalExpiry = Math.min(Number(sess.expires_at), now + 2 * 60 * 1000);
    await d1Query(
      `UPDATE tv_pair_sessions
       SET status = 'approved',
           approved_at = ?,
           expires_at = ?,
           tv_session_token = ?,
           uid = ?,
           email = ?,
           name = ?,
           picture = ?
       WHERE code = ?`,
      [
        now,
        shortApprovalExpiry,
        rawSessionToken,
        user.uid,
        user.email,
        user.name ?? null,
        user.picture ?? null,
        code,
      ]
    );

    return { ok: true, formattedCode: formatPairCode(String(sess.code)) };
  }

  ensureTokensLoaded();
  pruneExpiredPairsLocal(now);

  const sess = activePairSessions.get(code);
  if (!sess || sess.expiresAt <= now || sess.status === 'approved') {
    return { ok: false, error: 'This code is invalid or expired. Check your TV for a new code.' };
  }

  activeTvTokens.set(tokenHash, {
    tokenHash,
    uid: user.uid,
    email: user.email,
    name: user.name,
    picture: user.picture,
    createdAt: now,
    expiresAt: sessionExpiresAt,
  });
  persistTokensToDisk();

  sess.status = 'approved';
  sess.approvedAt = now;
  sess.expiresAt = Math.min(sess.expiresAt, now + 2 * 60 * 1000);
  sess.tvSessionToken = rawSessionToken;
  sess.user = {
    uid: user.uid,
    email: user.email,
    name: user.name,
    picture: user.picture,
  };
  persistPairSessionsToDisk();

  return { ok: true, formattedCode: sess.formattedCode };
}

export function isTvSessionTokenString(token: string): boolean {
  return typeof token === 'string' && token.startsWith(TV_SESSION_PREFIX) && token.length > 32;
}

export async function verifyTvSessionToken(token: string): Promise<VerifiedFirebaseUser | null> {
  if (!isTvSessionTokenString(token)) return null;
  const tokenHash = hashToken(token);
  const now = Date.now();

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    const rows = await d1Query<{
      token_hash: string;
      uid: string;
      email: string;
      name: string | null;
      picture: string | null;
      expires_at: number;
    }>(
      `SELECT token_hash, uid, email, name, picture, expires_at FROM tv_sessions WHERE token_hash = ? LIMIT 1`,
      [tokenHash]
    );
    const rec = rows[0];
    if (!rec) return null;
    if (Number(rec.expires_at) <= now) {
      await d1Query(`DELETE FROM tv_sessions WHERE token_hash = ?`, [tokenHash]);
      return null;
    }
    return {
      uid: String(rec.uid),
      email: String(rec.email || ''),
      emailVerified: true,
      name: rec.name || undefined,
      picture: rec.picture || undefined,
    };
  }

  ensureTokensLoaded();
  const rec = activeTvTokens.get(tokenHash);
  if (!rec) return null;
  if (rec.expiresAt <= now) {
    activeTvTokens.delete(rec.tokenHash);
    persistTokensToDisk();
    return null;
  }
  return {
    uid: rec.uid,
    email: rec.email,
    emailVerified: true,
    name: rec.name,
    picture: rec.picture,
  };
}

export async function revokeTvSessionToken(token: string): Promise<void> {
  if (!isTvSessionTokenString(token)) return;
  const tokenHash = hashToken(token);

  if (isLiveCloudflareD1Configured()) {
    await ensureD1Schema();
    await d1Query(`DELETE FROM tv_sessions WHERE token_hash = ?`, [tokenHash]);
    return;
  }

  ensureTokensLoaded();
  if (activeTvTokens.delete(tokenHash)) {
    persistTokensToDisk();
  }
}
