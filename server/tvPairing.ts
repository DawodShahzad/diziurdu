import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { VerifiedFirebaseUser } from './firebaseVerify';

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

const activePairSessions = new Map<string, TvPairSession>(); // keyed by 8-digit normalized code
const activeTvTokens = new Map<string, PersistedTvTokenRecord>(); // keyed by sha256(token)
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

function pruneExpiredPairs(now = Date.now()): void {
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

export function createTvPairSession(): {
  code: string;
  formattedCode: string;
  secret: string;
  expiresAt: number;
} {
  const now = Date.now();
  pruneExpiredPairs(now);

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

export function getTvPairSessionStatus(
  rawCode: string,
  secret: string
): {
  status: 'pending' | 'approved' | 'expired';
  tvSessionToken?: string;
  user?: TvPairSession['user'];
  expiresAt?: number;
} {
  const now = Date.now();
  pruneExpiredPairs(now);
  const code = normalizePairCode(rawCode);
  if (!code) return { status: 'expired' };

  const sess = activePairSessions.get(code);
  if (!sess || sess.expiresAt <= now) {
    return { status: 'expired' };
  }
  if (!secret || sess.secret !== secret) {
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

export function approveTvPairCode(
  rawCode: string,
  user: VerifiedFirebaseUser
): { ok: boolean; formattedCode?: string; error?: string } {
  ensureTokensLoaded();
  const now = Date.now();
  pruneExpiredPairs(now);

  const code = normalizePairCode(rawCode);
  if (code.length !== 8) {
    return { ok: false, error: 'Please enter the full 8-digit code shown on your TV.' };
  }

  const sess = activePairSessions.get(code);
  if (!sess || sess.expiresAt <= now) {
    return { ok: false, error: 'This code is invalid or expired. Check your TV for a new code.' };
  }

  const rawSessionToken = `${TV_SESSION_PREFIX}${crypto.randomBytes(32).toString('hex')}`;
  const tokenHash = hashToken(rawSessionToken);
  activeTvTokens.set(tokenHash, {
    tokenHash,
    uid: user.uid,
    email: user.email,
    name: user.name,
    picture: user.picture,
    createdAt: now,
    expiresAt: now + TV_SESSION_TTL_MS,
  });
  persistTokensToDisk();

  sess.status = 'approved';
  sess.approvedAt = now;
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

export function verifyTvSessionToken(token: string): VerifiedFirebaseUser | null {
  if (!isTvSessionTokenString(token)) return null;
  ensureTokensLoaded();
  const now = Date.now();
  const rec = activeTvTokens.get(hashToken(token));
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

export function revokeTvSessionToken(token: string): void {
  if (!isTvSessionTokenString(token)) return;
  ensureTokensLoaded();
  const tokenHash = hashToken(token);
  if (activeTvTokens.delete(tokenHash)) {
    persistTokensToDisk();
  }
}
