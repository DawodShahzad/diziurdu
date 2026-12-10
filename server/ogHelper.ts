export interface OgShowCandidate {
  id?: string;
  slug?: string;
  title?: string;
  type?: string;
  shareTitle?: string;
  shareDescription?: string;
  shareLinkPreviewImageUrl?: string;
  shareLinkPreviewImage191x100Url?: string;
  shareLinkPreviewImage4x3Url?: string;
  shareLinkPreviewImage1x1Url?: string;
  preferredSharePreviewAspect?: string;
  moreInfoBackdropUrl?: string;
  desktopRecommendationBackdropUrl?: string;
  backdropUrl?: string;
  posterLandscapeUrl?: string;
  posterVerticalUrl?: string;
  maturityRating?: string;
  releaseYear?: string;
  durationOrSeasons?: string;
  shortDescription?: string;
  synopsis?: string;
  description?: string;
  genres?: string[];
  seasons?: Array<{ episodes?: unknown[] }>;
}

export function escapeHtmlAttr(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function getShowCanonicalSlug(show: OgShowCandidate): string {
  if (show?.slug && typeof show.slug === 'string' && show.slug.trim()) {
    return show.slug.trim().toLowerCase();
  }
  if (show?.title && typeof show.title === 'string' && show.title.trim()) {
    const derived = show.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    if (derived) return derived;
  }
  return String(show?.id || '').toLowerCase();
}

export function findShowBySlugOrId<T extends OgShowCandidate>(shows: T[], rawSlug: string): T | undefined {
  const clean = (rawSlug || '').trim().toLowerCase();
  if (!clean || !Array.isArray(shows)) return undefined;
  return shows.find((s) => {
    if (s?.slug && String(s.slug).trim().toLowerCase() === clean) return true;
    if (s?.id && String(s.id).trim().toLowerCase() === clean) return true;
    if (s?.title) {
      const derived = String(s.title)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      if (derived && derived === clean) return true;
    }
    return false;
  });
}

/**
 * Rewrites high-res Cloudinary/TMDB/ImageKit/Unsplash artwork URLs into lightweight (<250 KB) WhatsApp-safe JPEGs.
 */
export function optimizeSharePreviewImageUrl(rawUrl: string): string {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';

  // Cloudinary: force JPEG + quality + 1080px width limit so WhatsApp never drops multi-MB PNGs
  if (/^https?:\/\/res\.cloudinary\.com\//i.test(clean) && clean.includes('/image/upload/')) {
    const [prefix, rest] = clean.split('/image/upload/');
    if (rest) {
      const firstSeg = rest.split('/')[0] || '';
      const hasTransform =
        firstSeg.includes(',') ||
        firstSeg.startsWith('f_') ||
        firstSeg.startsWith('w_') ||
        firstSeg.startsWith('c_') ||
        firstSeg.startsWith('q_');
      if (!hasTransform || !firstSeg.includes('f_jpg')) {
        return `${prefix}/image/upload/f_jpg,q_78,w_1080,c_limit/${rest}`;
      }
    }
  }

  // TMDB: swap `/t/p/original/` (often 2-5 MB) to `/t/p/w780/` (~70-180 KB crisp JPEG)
  if (/^https?:\/\/image\.tmdb\.org\/t\/p\/original\//i.test(clean)) {
    return clean.replace(/\/t\/p\/original\//i, '/t/p/w780/');
  }

  // ImageKit: append lightweight JPEG transform when not already transformed
  if (/^https?:\/\/ik\.imagekit\.io\//i.test(clean) && !/[?&]tr=/i.test(clean)) {
    const sep = clean.includes('?') ? '&' : '?';
    return `${clean}${sep}tr=w-1080,f-jpg,q-80`;
  }

  // Unsplash: cap width and encode as JPEG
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
}

export function pickShowShareImageUrl(show: OgShowCandidate): string {
  const preferred = show.preferredSharePreviewAspect || '1.91:1';
  const candidates = [
    ...(preferred === '1:1'
      ? [
          show.shareLinkPreviewImage1x1Url,
          show.shareLinkPreviewImage191x100Url,
          show.shareLinkPreviewImage4x3Url,
        ]
      : preferred === '4:3'
      ? [
          show.shareLinkPreviewImage4x3Url,
          show.shareLinkPreviewImage191x100Url,
          show.shareLinkPreviewImage1x1Url,
        ]
      : [
          show.shareLinkPreviewImage191x100Url,
          show.shareLinkPreviewImage4x3Url,
          show.shareLinkPreviewImage1x1Url,
        ]),
    show.shareLinkPreviewImageUrl,
    show.moreInfoBackdropUrl,
    show.desktopRecommendationBackdropUrl,
    show.backdropUrl,
    show.posterLandscapeUrl,
    show.posterVerticalUrl,
  ]
    .map((u) => String(u || '').trim())
    .filter(Boolean);

  // Prefer a reliable non-ephemeral image URL over ephemeral Facebook/Instagram CDN URLs if available
  const stableUrl = candidates.find(
    (u) => !/(fbcdn\.net|scontent[.-]|cdninstagram\.com)/i.test(u)
  );
  const rawImage = stableUrl || candidates[0] || '/favicon/android-chrome-512x512.png';

  return optimizeSharePreviewImageUrl(rawImage);
}

/**
 * Validates that an upstream image URL is strictly a safe public HTTP/HTTPS target (SSRF protection).
 */
export function validatePublicImageUrl(rawUrl: string): URL | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') return null;

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return null;

  if (
    host === 'localhost' ||
    host === 'localhost.localdomain' ||
    host === 'ip6-localhost' ||
    host === 'metadata' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return null;
  }

  // Reject pure numeric/hex/octal IPv4 obfuscation
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) return null;

  // Reject private / loopback / link-local / CGNAT IPv4 addresses
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b, c, d] = ipv4Match.slice(1).map((n) => Number(n));
    if (a > 255 || b > 255 || c > 255 || d > 255) return null;
    if (a === 0 || a === 10 || a === 127) return null;
    if (a === 169 && b === 254) return null;
    if (a === 172 && b >= 16 && b <= 31) return null;
    if (a === 192 && b === 168) return null;
    if (a === 100 && b >= 64 && b <= 127) return null;
    if (a >= 224) return null;
  }

  // Reject private / loopback / link-local IPv6 literals
  if (host.includes(':')) {
    if (
      host === '::' ||
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80') ||
      host.includes('127.') ||
      host.includes('10.') ||
      host.includes('169.254.') ||
      host.includes('192.168.')
    ) {
      return null;
    }
  }

  return parsed;
}

export function injectShowSocialMeta(
  html: string,
  show: OgShowCandidate,
  siteName: string,
  slug: string,
  originUrl?: string,
  routePrefix: 'watch' | 'share' = 'watch',
  catalogVersion?: string | number
): string {
  const title = show.shareTitle?.trim() || `${show.title || 'Watch'} - ${siteName}`;
  const cleanOrigin = originUrl ? originUrl.replace(/\/$/, '') : '';
  const canonicalSlug = getShowCanonicalSlug(show) || slug;

  let resolvedDirectImage = pickShowShareImageUrl(show);
  if (resolvedDirectImage.startsWith('/') && cleanOrigin) {
    resolvedDirectImage = `${cleanOrigin}${resolvedDirectImage}`;
  }

  // Use direct optimized HTTPS CDN URLs whenever available so online previewers, social apps, and WhatsApp
  // load them without proxy dependency; fall back to same-origin `/api/og-image.jpg` only when the source URL
  // is relative, data:, non-HTTPS, or on a hotlink-blocked/ephemeral domain (fbcdn/scontent).
  const needsSameOriginProxy =
    !resolvedDirectImage ||
    resolvedDirectImage.startsWith('data:') ||
    !/^https:\/\//i.test(resolvedDirectImage) ||
    /(fbcdn\.net|scontent[.-]|cdninstagram\.com)/i.test(resolvedDirectImage);

  const verSuffix = catalogVersion ? `&v=${encodeURIComponent(String(catalogVersion))}` : '';
  const proxyFallbackUrl = cleanOrigin
    ? `${cleanOrigin}/api/og-image.jpg?slug=${encodeURIComponent(canonicalSlug)}${verSuffix}`
    : resolvedDirectImage;

  const finalOgImage =
    needsSameOriginProxy && cleanOrigin ? proxyFallbackUrl : resolvedDirectImage || proxyFallbackUrl;

  const isHttpsOgImage = /^https:\/\//i.test(finalOgImage);
  const inferredOgType =
    /(\.png)(\?|$)/i.test(finalOgImage) && !/f_jpg|f-jpg|fm=jpg/i.test(finalOgImage)
      ? 'image/png'
      : 'image/jpeg';

  const primaryGenre =
    Array.isArray(show.genres) && show.genres.length > 0 && show.genres[0]
      ? String(show.genres[0]).trim()
      : show.type === 'movie'
      ? 'Movie'
      : 'Drama';
  const year = String(show.releaseYear || '2025').split('-')[0].trim();
  const totalEpisodes = Array.isArray(show.seasons)
    ? show.seasons.reduce((acc, s) => acc + (Array.isArray(s?.episodes) ? s.episodes.length : 0), 0)
    : 0;
  const seasonOrEpisodeCount =
    show.type === 'series'
      ? show.seasons && show.seasons.length > 1
        ? `${show.seasons.length} Seasons`
        : totalEpisodes > 0
        ? `${totalEpisodes} Episode${totalEpisodes > 1 ? 's' : ''}`
        : show.durationOrSeasons || '1 Season'
      : show.durationOrSeasons || 'Movie';
  const conciseMetaLine = [primaryGenre, year, seasonOrEpisodeCount].filter(Boolean).join(' • ');
  const desc = show.shareDescription?.trim() || conciseMetaLine;

  const preferredAspect = show.preferredSharePreviewAspect || '1.91:1';
  const ogWidth = preferredAspect === '1:1' ? '600' : preferredAspect === '4:3' ? '800' : '1200';
  const ogHeight = preferredAspect === '1:1' ? '600' : preferredAspect === '4:3' ? '600' : '630';

  const safeTitle = escapeHtmlAttr(title);
  const safeDesc = escapeHtmlAttr(desc);
  const safeSiteName = escapeHtmlAttr(siteName);
  const safeImage = escapeHtmlAttr(finalOgImage);
  const shareUrl = cleanOrigin ? `${cleanOrigin}/${routePrefix}/${slug}` : `/${routePrefix}/${slug}`;
  const safeShareUrl = escapeHtmlAttr(shareUrl);

  let out = html;
  out = out.replace(/<title>.*?<\/title>/i, `<title>${safeTitle}</title>`);
  out = out.replace(
    /<meta\s+name=["']description["'][^>]*>/i,
    `<meta name="description" content="${safeDesc}" />`
  );
  out = out.replace(
    /<link\s+rel=["']canonical["'][^>]*>/i,
    `<link rel="canonical" href="${safeShareUrl}" />`
  );
  out = out.replace(
    /<meta\s+property=["']og:type["'][^>]*>/i,
    `<meta property="og:type" content="${show.type === 'movie' ? 'video.movie' : 'video.tv_show'}" />`
  );
  out = out.replace(
    /<meta\s+property=["']og:title["'][^>]*>/i,
    `<meta property="og:title" content="${safeTitle}" />`
  );
  out = out.replace(
    /<meta\s+property=["']og:description["'][^>]*>/i,
    `<meta property="og:description" content="${safeDesc}" />`
  );
  // Strip any stale secondary og:image:* tags before replacing primary og:image
  out = out.replace(/\s*<meta\s+property=["']og:image:(?:secure_url|url|type|width|height|alt)["'][^>]*>/gi, '');
  const secureMetaLine = isHttpsOgImage
    ? `\n    <meta property="og:image:secure_url" content="${safeImage}" />`
    : '';
  out = out.replace(
    /<meta\s+property=["']og:image["'][^>]*>/i,
    `<meta property="og:image" content="${safeImage}" />\n    <meta property="og:image:url" content="${safeImage}" />${secureMetaLine}\n    <meta property="og:image:type" content="${inferredOgType}" />\n    <meta property="og:image:width" content="${ogWidth}" />\n    <meta property="og:image:height" content="${ogHeight}" />\n    <meta property="og:image:alt" content="${safeTitle}" />`
  );
  out = out.replace(
    /<meta\s+property=["']og:url["'][^>]*>/i,
    `<meta property="og:url" content="${safeShareUrl}" />`
  );
  out = out.replace(
    /<meta\s+property=["']og:site_name["'][^>]*>/i,
    `<meta property="og:site_name" content="${safeSiteName}" />`
  );
  out = out.replace(
    /<meta\s+name=["']twitter:title["'][^>]*>/i,
    `<meta name="twitter:title" content="${safeTitle}" />`
  );
  out = out.replace(
    /<meta\s+name=["']twitter:description["'][^>]*>/i,
    `<meta name="twitter:description" content="${safeDesc}" />`
  );
  out = out.replace(
    /<meta\s+name=["']twitter:image["'][^>]*>/i,
    `<meta name="twitter:image" content="${safeImage}" />`
  );

  return out;
}

export async function fetchOgImageBuffer(
  targetUrl: string
): Promise<{ ok: true; bytes: Uint8Array; contentType: string } | { ok: false; status: number }> {
  const validated = validatePublicImageUrl(targetUrl);
  if (!validated) {
    return { ok: false, status: 400 };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 10000) : null;

  try {
    const upstream = await fetch(validated.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller?.signal,
      headers: {
        // Force JPEG/PNG instead of WebP/AVIF so WhatsApp's preview crawler always renders the image
        Accept: 'image/jpeg,image/png;q=0.9,*/*;q=0.1',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
    });

    if (upstream.url && !validatePublicImageUrl(upstream.url)) {
      return { ok: false, status: 403 };
    }

    if (!upstream.ok) {
      return { ok: false, status: upstream.status || 502 };
    }

    let rawContentType = (upstream.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
    if (rawContentType === 'application/octet-stream' || rawContentType === 'binary/octet-stream') {
      const lowerPath = validated.pathname.toLowerCase();
      if (lowerPath.endsWith('.png')) rawContentType = 'image/png';
      else if (lowerPath.endsWith('.webp')) rawContentType = 'image/webp';
      else if (lowerPath.endsWith('.jpg') || lowerPath.endsWith('.jpeg')) rawContentType = 'image/jpeg';
    }
    if (!rawContentType.startsWith('image/') || rawContentType === 'image/svg+xml') {
      return { ok: false, status: 415 };
    }

    const contentLengthHeader = Number(upstream.headers.get('content-length') || '0');
    const maxBytes = 5 * 1024 * 1024;
    if (Number.isFinite(contentLengthHeader) && contentLengthHeader > maxBytes) {
      return { ok: false, status: 413 };
    }

    const arrBuf = await upstream.arrayBuffer();
    if (!arrBuf || arrBuf.byteLength === 0 || arrBuf.byteLength > maxBytes) {
      return { ok: false, status: 502 };
    }

    return {
      ok: true,
      bytes: new Uint8Array(arrBuf),
      contentType: rawContentType || 'image/jpeg',
    };
  } catch {
    return { ok: false, status: 504 };
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}
