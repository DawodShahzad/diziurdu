import { useEffect, useState } from 'react';
import { WatchProgressItem } from './watchProgress';

export const DEFAULT_TRANSPARENT_AVATAR_URL = '/default-avatar.png';
export const DEFAULT_SIGNED_IN_FALLBACK_AVATAR_URL =
  "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 120'%3E%3Crect width='120' height='120' fill='%23181920'/%3E%3Ccircle cx='60' cy='46' r='20' fill='%23525461'/%3E%3Cpath d='M24 106c4-21 19-33 36-33s32 12 36 33' fill='%23525461'/%3E%3C/svg%3E";
export type DefaultAvatarMode = 'default_png' | 'custom_url';

export interface DefaultAvatarSettingsLike {
  defaultAvatarMode?: DefaultAvatarMode;
  defaultAvatarCustomUrl?: string;
  signedOutAvatarMode?: DefaultAvatarMode;
  signedOutAvatarCustomUrl?: string;
  fallbackAvatarMode?: DefaultAvatarMode;
  fallbackAvatarCustomUrl?: string;
}

function readStoredAvatarSettings(): DefaultAvatarSettingsLike | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem('cineflix_settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return parsed as DefaultAvatarSettingsLike;
      }
    }
  } catch {}
  return null;
}

export function resolveSignedOutAvatarUrl(settings?: DefaultAvatarSettingsLike | null): string {
  const effective = settings || readStoredAvatarSettings();
  const mode = effective?.signedOutAvatarMode ?? effective?.defaultAvatarMode;
  const customUrl = effective?.signedOutAvatarCustomUrl ?? effective?.defaultAvatarCustomUrl;
  const cleanCustom = typeof customUrl === 'string' ? customUrl.trim() : '';
  if (mode === 'custom_url' && cleanCustom) {
    return cleanCustom;
  }
  return DEFAULT_TRANSPARENT_AVATAR_URL;
}

export function resolveSignedInFallbackAvatarUrl(settings?: DefaultAvatarSettingsLike | null): string {
  const effective = settings || readStoredAvatarSettings();
  const mode = effective?.fallbackAvatarMode;
  const customUrl = effective?.fallbackAvatarCustomUrl;
  const cleanCustom = typeof customUrl === 'string' ? customUrl.trim() : '';
  if (mode === 'custom_url' && cleanCustom) {
    return cleanCustom;
  }
  return DEFAULT_SIGNED_IN_FALLBACK_AVATAR_URL;
}

export function resolveDefaultAvatarUrl(settings?: DefaultAvatarSettingsLike | null): string {
  return resolveSignedOutAvatarUrl(settings);
}

export function useResolvedDefaultAvatarUrl(
  explicitSettings?: DefaultAvatarSettingsLike | null
): string {
  const [resolvedUrl, setResolvedUrl] = useState<string>(() =>
    resolveSignedOutAvatarUrl(explicitSettings)
  );

  useEffect(() => {
    setResolvedUrl(resolveSignedOutAvatarUrl(explicitSettings));
  }, [
    explicitSettings?.signedOutAvatarMode,
    explicitSettings?.signedOutAvatarCustomUrl,
    explicitSettings?.defaultAvatarMode,
    explicitSettings?.defaultAvatarCustomUrl,
  ]);

  useEffect(() => {
    const syncFromStorage = () => {
      setResolvedUrl(resolveSignedOutAvatarUrl(explicitSettings));
    };
    window.addEventListener('cineflix_branding_change', syncFromStorage);
    window.addEventListener('storage', syncFromStorage);
    return () => {
      window.removeEventListener('cineflix_branding_change', syncFromStorage);
      window.removeEventListener('storage', syncFromStorage);
    };
  }, [explicitSettings]);

  return resolvedUrl;
}

export function useResolvedSignedInFallbackAvatarUrl(
  explicitSettings?: DefaultAvatarSettingsLike | null
): string {
  const [resolvedUrl, setResolvedUrl] = useState<string>(() =>
    resolveSignedInFallbackAvatarUrl(explicitSettings)
  );

  useEffect(() => {
    setResolvedUrl(resolveSignedInFallbackAvatarUrl(explicitSettings));
  }, [explicitSettings?.fallbackAvatarMode, explicitSettings?.fallbackAvatarCustomUrl]);

  useEffect(() => {
    const syncFromStorage = () => {
      setResolvedUrl(resolveSignedInFallbackAvatarUrl(explicitSettings));
    };
    window.addEventListener('cineflix_branding_change', syncFromStorage);
    window.addEventListener('storage', syncFromStorage);
    return () => {
      window.removeEventListener('cineflix_branding_change', syncFromStorage);
      window.removeEventListener('storage', syncFromStorage);
    };
  }, [explicitSettings]);

  return resolvedUrl;
}

export const MAX_ACCOUNT_PROFILES = 5;
export const PROFILES_STORAGE_KEY = 'dizi_account_profiles_v1';
export const ACTIVE_PROFILE_STORAGE_KEY = 'dizi_active_profile_id_v1';

export interface AccountProfile {
  id: string;
  name: string;
  avatarUrl: string;
  isPrimary: boolean;
  pinEnabled: boolean;
  pinCode: string;
  watchlist: string[];
  likedShowIds: string[];
  watchHistory: Record<string, WatchProgressItem>;
  recommendationSeed: number;
  createdAt: number;
}

export const FALLBACK_AVATARS: string[] = [
  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=320&q=80',
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=320&q=80',
  'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=320&q=80',
  'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=320&q=80',
  'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=320&q=80'
];

/**
 * Extracts all avatar URLs from the first visible profile picture group row,
 * plus a fallback list across subsequent groups.
 */
export function getFirstRowAvatars(groups: any[]): string[] {
  if (!Array.isArray(groups) || groups.length === 0) return FALLBACK_AVATARS;
  const visible = groups.filter(
    (g) => g && g.enabled !== false && !g.isHidden && (Array.isArray(g.images) || Array.isArray(g.avatars))
  );
  const firstGroup = visible[0] || groups[0];
  const extractUrls = (grp: any): string[] => {
    if (!grp) return [];
    if (Array.isArray(grp.images) && grp.images.length > 0) {
      return grp.images.filter((u: any) => typeof u === 'string' && u.trim().length > 0);
    }
    if (Array.isArray(grp.avatars) && grp.avatars.length > 0) {
      return grp.avatars
        .map((a: any) => (typeof a === 'string' ? a : a?.url))
        .filter((u: any) => typeof u === 'string' && u.trim().length > 0);
    }
    return [];
  };

  const firstUrls = extractUrls(firstGroup);
  return firstUrls.length > 0 ? firstUrls : FALLBACK_AVATARS;
}

/**
 * Auto-picks an avatar from the first row that is NOT currently used by any existing profile.
 * Falls back to unused avatars in other rows if all first-row avatars are already taken.
 */
export function pickNextUnusedFirstRowAvatar(
  existingProfiles: AccountProfile[],
  groups: any[]
): string {
  const used = new Set(existingProfiles.map((p) => (p.avatarUrl || '').trim()).filter(Boolean));
  const firstRow = getFirstRowAvatars(groups);

  for (const url of firstRow) {
    if (!used.has(url.trim())) {
      return url.trim();
    }
  }

  // Fallback: check remaining avatar rows if first row has fewer than 5 unique images
  if (Array.isArray(groups)) {
    for (let i = 1; i < groups.length; i++) {
      const grp = groups[i];
      if (!grp || grp.enabled === false || grp.isHidden) continue;
      const imgs: string[] = Array.isArray(grp.images) ? grp.images : [];
      for (const url of imgs) {
        if (typeof url === 'string' && url.trim() && !used.has(url.trim())) {
          return url.trim();
        }
      }
    }
  }

  for (const url of FALLBACK_AVATARS) {
    if (!used.has(url)) return url;
  }

  return firstRow[0] || FALLBACK_AVATARS[0];
}

/**
 * Strictly restricts profile names to letters (A-Z, a-z) and numbers (0-9).
 */
export function sanitizeAlphanumericProfileName(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9]/g, '').slice(0, 24);
}

/**
 * Validates that a profile name is non-empty, contains ONLY letters & numbers,
 * and does not duplicate any other existing profile's name (case-insensitive).
 */
export function validateProfileName(
  rawName: string,
  existingProfiles: AccountProfile[],
  excludeProfileId?: string
): { valid: boolean; error: string | null } {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter a profile name.' };
  }
  if (!/^[a-zA-Z0-9]+$/.test(trimmed)) {
    return { valid: false, error: 'Only letters and numbers are allowed in profile name.' };
  }
  const lower = trimmed.toLowerCase();
  const duplicate = existingProfiles.some(
    (p) => p.id !== excludeProfileId && (p.name || '').trim().toLowerCase() === lower
  );
  if (duplicate) {
    return { valid: false, error: 'This profile name is already in use.' };
  }
  return { valid: true, error: null };
}

export function generateProfileSeed(salt = 0): number {
  return (((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) + salt * 7919) >>> 0) || 1337;
}

export function createPrimaryProfile(params: {
  name: string;
  avatarUrl: string;
  pinEnabled?: boolean;
  pinCode?: string;
  watchlist?: string[];
  likedShowIds?: string[];
  watchHistory?: Record<string, WatchProgressItem>;
}): AccountProfile {
  return {
    id: 'profile_primary',
    name: params.name.trim() || 'Primary',
    avatarUrl: params.avatarUrl,
    isPrimary: true,
    pinEnabled: Boolean(params.pinEnabled && params.pinCode),
    pinCode: params.pinCode || '',
    watchlist: Array.isArray(params.watchlist) ? params.watchlist : [],
    likedShowIds: Array.isArray(params.likedShowIds) ? params.likedShowIds : [],
    watchHistory: params.watchHistory && typeof params.watchHistory === 'object' ? params.watchHistory : {},
    recommendationSeed: generateProfileSeed(1),
    createdAt: Date.now()
  };
}

export function loadStoredProfiles(): AccountProfile[] {
  try {
    const raw = localStorage.getItem(PROFILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.slice(0, MAX_ACCOUNT_PROFILES).map((p: any, idx: number) => ({
        id: typeof p.id === 'string' && p.id ? p.id : idx === 0 ? 'profile_primary' : `profile_${idx + 1}`,
        name: typeof p.name === 'string' ? p.name : idx === 0 ? 'Primary' : `Profile${idx + 1}`,
        avatarUrl: typeof p.avatarUrl === 'string' && p.avatarUrl ? p.avatarUrl : FALLBACK_AVATARS[idx % FALLBACK_AVATARS.length],
        isPrimary: idx === 0 ? true : Boolean(p.isPrimary),
        pinEnabled: Boolean(p.pinEnabled && p.pinCode),
        pinCode: typeof p.pinCode === 'string' ? p.pinCode : '',
        watchlist: Array.isArray(p.watchlist) ? p.watchlist : [],
        likedShowIds: Array.isArray(p.likedShowIds) ? p.likedShowIds : [],
        watchHistory: p.watchHistory && typeof p.watchHistory === 'object' ? p.watchHistory : {},
        recommendationSeed: typeof p.recommendationSeed === 'number' ? p.recommendationSeed : generateProfileSeed(idx + 1),
        createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now()
      }));
    }
  } catch {}
  return [];
}

export function saveStoredProfiles(profiles: AccountProfile[]): void {
  try {
    localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(profiles.slice(0, MAX_ACCOUNT_PROFILES)));
  } catch {}
}

export const MANAGE_PROFILES_BG_STYLE: React.CSSProperties = {
  backgroundColor: '#090203',
  backgroundImage:
    'radial-gradient(ellipse 85% 58% at 50% 0%, rgba(118, 12, 22, 0.44) 0%, rgba(36, 4, 8, 0.72) 48%, #090203 100%)'
};
