import { Show } from '../types';

export interface ResolvedShowShareMeta {
  shareTitle: string;
  shareDescription: string;
  linkPreviewImage: string;
  displayBackdrop: string;
  ambianceColor: string;
}

const optimizeShareImageUrl = (rawUrl: string): string => {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';

  if (/^https?:\/\/res\.cloudinary\.com\//i.test(clean) && clean.includes('/image/upload/')) {
    const [prefix, rest] = clean.split('/image/upload/');
    if (rest) {
      const firstSeg = rest.split('/')[0] || '';
      if (!firstSeg.includes('f_jpg')) {
        return `${prefix}/image/upload/f_jpg,q_78,w_1080,c_limit/${rest}`;
      }
    }
  }

  if (/^https?:\/\/image\.tmdb\.org\/t\/p\/original\//i.test(clean)) {
    return clean.replace(/\/t\/p\/original\//i, '/t/p/w780/');
  }

  if (/^https?:\/\/ik\.imagekit\.io\//i.test(clean) && !/[?&]tr=/i.test(clean)) {
    const sep = clean.includes('?') ? '&' : '?';
    return `${clean}${sep}tr=w-1080,f-jpg,q-80`;
  }

  if (/^https?:\/\/images\.unsplash\.com\//i.test(clean)) {
    try {
      const u = new URL(clean);
      u.searchParams.set('w', '1080');
      u.searchParams.set('fm', 'jpg');
      u.searchParams.set('q', '80');
      return u.toString();
    } catch {}
  }

  return clean;
};

export const formatShareOverLinkText = (showTitle: string, platformName = 'Dizi Urdu'): string => {
  const safeTitle = (showTitle || 'this title').trim();
  const safePlatform = (platformName || 'Dizi Urdu').trim();
  return `Watch ${safeTitle} on ${safePlatform} now.`;
};

const makeAbsoluteUrl = (rawUrl: string): string => {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';
  if (clean.startsWith('http://') || clean.startsWith('https://') || clean.startsWith('data:')) {
    return clean;
  }
  if (typeof window !== 'undefined' && clean.startsWith('/')) {
    return `${window.location.origin}${clean}`;
  }
  return clean;
};

export const hexToRgbTuple = (hex?: string): [number, number, number] => {
  let clean = (hex || '#b45309').replace('#', '').trim();
  if (clean.length === 3) {
    clean = clean
      .split('')
      .map((c) => c + c)
      .join('');
  }
  const num = parseInt(clean, 16);
  if (isNaN(num)) return [180, 83, 9];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
};

export const resolveShowShareMeta = (
  show: Show,
  platformName = 'Dizi Urdu',
  isMobileView = false
): ResolvedShowShareMeta => {
  const preferred = show.preferredSharePreviewAspect || '1.91:1';
  const rawPreview =
    (preferred === '1:1'
      ? show.shareLinkPreviewImage1x1Url ||
        show.shareLinkPreviewImage191x100Url ||
        show.shareLinkPreviewImage4x3Url
      : preferred === '4:3'
      ? show.shareLinkPreviewImage4x3Url ||
        show.shareLinkPreviewImage191x100Url ||
        show.shareLinkPreviewImage1x1Url
      : show.shareLinkPreviewImage191x100Url ||
        show.shareLinkPreviewImage4x3Url ||
        show.shareLinkPreviewImage1x1Url) ||
    show.shareLinkPreviewImageUrl ||
    show.moreInfoBackdropUrl ||
    show.desktopRecommendationBackdropUrl ||
    show.backdropUrl ||
    show.posterLandscapeUrl ||
    show.posterVerticalUrl ||
    '';

  const linkPreviewImage = makeAbsoluteUrl(optimizeShareImageUrl(rawPreview));

  // Pick backdrop & exact matching admin-selected ambiance color for the Share Popout UI
  const activePair =
    show.desktopRecAndMoreInfoPairs && show.desktopRecAndMoreInfoPairs.length > 0
      ? show.desktopRecAndMoreInfoPairs[
          Math.min(
            Math.max(0, show.activeRecPairIndex ?? 0),
            show.desktopRecAndMoreInfoPairs.length - 1
          )
        ]
      : undefined;

  let displayBackdrop = '';
  let ambianceColor = show.ambientColor || show.recommendationBackdropColor || '#b45309';

  if (isMobileView) {
    if (show.mobileMoreInfoBackdropUrl) {
      displayBackdrop = show.mobileMoreInfoBackdropUrl;
      ambianceColor = show.mobileMoreInfoBackdropAmbiance || ambianceColor;
    } else if (show.mobileRecommendation16x9BackdropUrl) {
      displayBackdrop = show.mobileRecommendation16x9BackdropUrl;
      ambianceColor = show.mobileRecommendation16x9BackdropAmbiance || ambianceColor;
    } else if (show.moreInfoBackdropUrl) {
      displayBackdrop = show.moreInfoBackdropUrl;
      ambianceColor = show.moreInfoBackdropAmbiance || ambianceColor;
    } else if (activePair?.moreInfoBackdropUrl || activePair?.recBackdropUrl) {
      displayBackdrop = activePair.moreInfoBackdropUrl || activePair.recBackdropUrl;
      ambianceColor = activePair.ambianceColor || ambianceColor;
    } else {
      displayBackdrop =
        show.backdropUrl ||
        show.posterLandscapeUrl ||
        rawPreview ||
        show.posterVerticalUrl ||
        '';
      ambianceColor = show.ambientColor || ambianceColor;
    }
  } else {
    if (activePair?.moreInfoBackdropUrl || activePair?.recBackdropUrl) {
      displayBackdrop = activePair.moreInfoBackdropUrl || activePair.recBackdropUrl;
      ambianceColor = activePair.ambianceColor || ambianceColor;
    } else if (show.moreInfoBackdropUrl) {
      displayBackdrop = show.moreInfoBackdropUrl;
      ambianceColor = show.moreInfoBackdropAmbiance || ambianceColor;
    } else if (show.desktopRecommendationBackdropUrl) {
      displayBackdrop = show.desktopRecommendationBackdropUrl;
      ambianceColor = show.desktopRecommendationBackdropAmbiance || ambianceColor;
    } else if (show.desktopSpecialSingleFeedUrl) {
      displayBackdrop = show.desktopSpecialSingleFeedUrl;
      ambianceColor = show.desktopSpecialSingleFeedAmbiance || ambianceColor;
    } else {
      displayBackdrop =
        show.backdropUrl ||
        show.posterLandscapeUrl ||
        rawPreview ||
        show.posterVerticalUrl ||
        '';
      ambianceColor = show.ambientColor || ambianceColor;
    }
  }

  const primaryGenre =
    Array.isArray(show.genres) && show.genres.length > 0 && show.genres[0]
      ? String(show.genres[0]).trim()
      : show.type === 'movie'
      ? 'Movie'
      : 'Drama';
  const year = (show.releaseYear || '2025').split('-')[0].trim();
  const totalEpisodes = Array.isArray(show.seasons)
    ? show.seasons.reduce((acc, s) => acc + (Array.isArray(s.episodes) ? s.episodes.length : 0), 0)
    : 0;
  const seasonOrEpisodeCount =
    show.type === 'series'
      ? show.seasons && show.seasons.length > 1
        ? `${show.seasons.length} Seasons`
        : totalEpisodes > 0
        ? `${totalEpisodes} Episode${totalEpisodes > 1 ? 's' : ''}`
        : show.durationOrSeasons || '1 Season'
      : show.durationOrSeasons || 'Movie';

  const shareTitle = show.shareTitle?.trim() || `${show.title} - ${platformName}`;
  const conciseMetaLine = [primaryGenre, year, seasonOrEpisodeCount].filter(Boolean).join(' • ');
  const shareDescription = show.shareDescription?.trim() || conciseMetaLine;

  return {
    shareTitle,
    shareDescription,
    linkPreviewImage,
    displayBackdrop: makeAbsoluteUrl(displayBackdrop) || linkPreviewImage,
    ambianceColor
  };
};
