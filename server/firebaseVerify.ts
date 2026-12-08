import fs from 'fs';
import path from 'path';
import { createRemoteJWKSet, jwtVerify } from 'jose';

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
  authTime?: number;
}

const FIREBASE_JWKS_URL = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
);

const remoteJwks = createRemoteJWKSet(FIREBASE_JWKS_URL);

let cachedProjectId: string | null = null;

export function getFirebaseProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  const fromEnv = (process.env.FIREBASE_PROJECT_ID || '').trim();
  if (fromEnv) {
    cachedProjectId = fromEnv;
    return cachedProjectId;
  }
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      if (parsed?.projectId && typeof parsed.projectId === 'string') {
        const projectId = parsed.projectId.trim();
        cachedProjectId = projectId;
        return projectId;
      }
    }
  } catch {
    // Fall through
  }
  return '';
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  const token = idToken.trim();
  if (!token || token.length > 8192) {
    throw new Error('Missing or malformed Firebase ID token');
  }

  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error('Firebase projectId is not configured on the server');
  }

  const { payload } = await jwtVerify(token, remoteJwks, {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
    algorithms: ['RS256'],
  });

  const uid = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!uid || uid.length > 128) {
    throw new Error('Invalid Firebase token subject');
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = Boolean(payload.email_verified);
  const name = typeof payload.name === 'string' ? payload.name.trim() : undefined;
  const picture = typeof payload.picture === 'string' ? payload.picture.trim() : undefined;
  const authTime =
    typeof payload.auth_time === 'number' && Number.isFinite(payload.auth_time)
      ? payload.auth_time
      : undefined;

  return {
    uid,
    email,
    emailVerified,
    name,
    picture,
    authTime,
  };
}

const DEFAULT_ADMIN_EMAILS = ['dawoodshahzad75@gmail.com'];

export function isAdminUser(user: VerifiedFirebaseUser): boolean {
  if (!user.email) return false;
  const envRaw = (process.env.ADMIN_EMAILS || '').trim();
  const allowed = envRaw
    ? envRaw
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    : DEFAULT_ADMIN_EMAILS;
  return allowed.includes(user.email.toLowerCase());
}
