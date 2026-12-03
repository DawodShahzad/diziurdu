import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'fs';
import path from 'path';
import {defineConfig, Plugin} from 'vite';

function getDatabaseFilePath(): string {
  const srcFile = path.resolve(__dirname, 'src', 'full_backup.json');
  if (fs.existsSync(srcFile)) return srcFile;
  const dataFile = path.resolve(__dirname, 'src', 'data', 'full_backup.json');
  if (fs.existsSync(dataFile)) return dataFile;
  return srcFile;
}

function directDiskSavePlugin(): Plugin {
  return {
    name: 'direct-disk-save-plugin',
    handleHotUpdate({ file }) {
      if (file.includes('full_backup.json') || file.includes('src/data')) {
        return [];
      }
    },
    configureServer(server) {
      try {
        server.watcher.unwatch(path.resolve(__dirname, 'src', 'full_backup.json'));
        server.watcher.unwatch(path.resolve(__dirname, 'src', 'data', 'full_backup.json'));
      } catch {}

      // Serve live full_backup.json directly from disk on localhost (checks src/full_backup.json)
      server.middlewares.use('/api/database', (req, res) => {
        if (req.method === 'GET') {
          const fullBackupFilePath = getDatabaseFilePath();
          if (fs.existsSync(fullBackupFilePath)) {
            const fileData = fs.readFileSync(fullBackupFilePath, 'utf-8');
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(fileData);
          } else {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'full_backup.json not found in src/' }));
          }
        } else {
          res.statusCode = 405;
          res.end('Method Not Allowed');
        }
      });

      server.middlewares.use('/api/save-database', (req, res) => {
        if (req.method === 'POST') {
          let body = '';
          req.on('data', (chunk) => {
            body += chunk;
          });
          req.on('end', () => {
            try {
              const payload = JSON.parse(body);
              const jsonString = JSON.stringify(payload, null, 2);

              // Write 100% full database backup to src/full_backup.json directly
              const srcFilePath = path.resolve(__dirname, 'src', 'full_backup.json');
              fs.writeFileSync(srcFilePath, jsonString, 'utf-8');

              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true, message: 'Saved 100% full database directly to src/full_backup.json' }));
            } catch (err: any) {
              console.error('Error saving to disk:', err);
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: err?.message || 'Server error' }));
            }
          });
        } else {
          res.statusCode = 405;
          res.end('Method Not Allowed');
        }
      });
    },
  };
}

function escapeHtmlAttr(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getShowCanonicalSlug(show: any): string {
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

function injectShowSocialMeta(
  html: string,
  show: any,
  siteName: string,
  slug: string,
  originUrl?: string,
  routePrefix: 'watch' | 'share' = 'watch'
): string {
  const title = show.shareTitle?.trim() || `${show.title} - ${siteName}`;

  // Pick best preview image (custom link preview image -> backdrop -> landscape -> vertical)
  let rawImage =
    show.shareLinkPreviewImageUrl?.trim() ||
    show.backdropUrl?.trim() ||
    show.posterLandscapeUrl?.trim() ||
    show.posterVerticalUrl?.trim() ||
    '/favicon/android-chrome-512x512.png';
  if (rawImage.startsWith('/') && originUrl) {
    rawImage = `${originUrl.replace(/\/$/, '')}${rawImage}`;
  }

  const maturity = show.maturityRating || '16+';
  const year = String(show.releaseYear || '2025').split('-')[0].trim();
  const totalEpisodes = Array.isArray(show.seasons)
    ? show.seasons.reduce((acc: number, s: any) => acc + (Array.isArray(s?.episodes) ? s.episodes.length : 0), 0)
    : 0;
  const durationOrSeasons =
    show.type === 'series'
      ? show.durationOrSeasons ||
        (show.seasons && show.seasons.length > 1
          ? `${show.seasons.length} Seasons`
          : totalEpisodes > 0
          ? `${totalEpisodes} Episode${totalEpisodes > 1 ? 's' : ''}`
          : '1 Season')
      : show.durationOrSeasons || 'Movie';
  const rawAbout = String(show.shortDescription || show.synopsis || show.description || '')
    .replace(/\s+/g, ' ')
    .trim();
  const aboutTwoLines = rawAbout.length > 145 ? `${rawAbout.slice(0, 142).trimEnd()}...` : rawAbout;
  const metaLine = [year, durationOrSeasons, maturity].filter(Boolean).join(' • ');
  const desc =
    show.shareDescription?.trim() ||
    (aboutTwoLines ? `${metaLine} — ${aboutTwoLines}` : metaLine);

  const safeTitle = escapeHtmlAttr(title);
  const safeDesc = escapeHtmlAttr(desc);
  const safeSiteName = escapeHtmlAttr(siteName);
  const safeImage = escapeHtmlAttr(rawImage);
  const shareUrl = originUrl ? `${originUrl.replace(/\/$/, '')}/${routePrefix}/${slug}` : `/${routePrefix}/${slug}`;
  const safeShareUrl = escapeHtmlAttr(shareUrl);

  let out = html;
  out = out.replace(/<title>.*?<\/title>/i, `<title>${safeTitle}</title>`);
  out = out.replace(
    /<meta\s+name=["']description["'].*?>/i,
    `<meta name="description" content="${safeDesc}" />`
  );
  out = out.replace(
    /<link\s+rel=["']canonical["'].*?>/i,
    `<link rel="canonical" href="${safeShareUrl}" />`
  );
  out = out.replace(
    /<meta\s+property=["']og:type["'].*?>/i,
    `<meta property="og:type" content="${show.type === 'movie' ? 'video.movie' : 'video.tv_show'}" />`
  );
  out = out.replace(
    /<meta\s+property=["']og:title["'].*?>/i,
    `<meta property="og:title" content="${safeTitle}" />`
  );
  out = out.replace(
    /<meta\s+property=["']og:description["'].*?>/i,
    `<meta property="og:description" content="${safeDesc}" />`
  );
  out = out.replace(
    /<meta\s+property=["']og:image["'].*?>/i,
    `<meta property="og:image" content="${safeImage}" />\n    <meta property="og:image:secure_url" content="${safeImage}" />\n    <meta property="og:image:width" content="1280" />\n    <meta property="og:image:height" content="720" />`
  );
  out = out.replace(
    /<meta\s+property=["']og:url["'].*?>/i,
    `<meta property="og:url" content="${safeShareUrl}" />`
  );
  out = out.replace(
    /<meta\s+property=["']og:site_name["'].*?>/i,
    `<meta property="og:site_name" content="${safeSiteName}" />`
  );
  out = out.replace(
    /<meta\s+name=["']twitter:title["'].*?>/i,
    `<meta name="twitter:title" content="${safeTitle}" />`
  );
  out = out.replace(
    /<meta\s+name=["']twitter:description["'].*?>/i,
    `<meta name="twitter:description" content="${safeDesc}" />`
  );
  out = out.replace(
    /<meta\s+name=["']twitter:image["'].*?>/i,
    `<meta name="twitter:image" content="${safeImage}" />`
  );

  return out;
}

function socialShareCrawlerPlugin(): Plugin {
  return {
    name: 'social-share-crawler-plugin',
    transformIndexHtml(html, ctx) {
      try {
        const urlStr = ctx.originalUrl || (ctx as any).url || '';
        let slug = '';
        let routePrefix: 'watch' | 'share' = 'watch';
        if (urlStr.includes('/share/')) {
          const match = urlStr.match(/\/share\/([a-zA-Z0-9_-]+)/);
          if (match) {
            slug = match[1];
            routePrefix = 'share';
          }
        } else if (urlStr.includes('share=')) {
          const match = urlStr.match(/[?&]share=([a-zA-Z0-9_-]+)/);
          if (match) {
            slug = match[1];
            routePrefix = 'share';
          }
        } else if (urlStr.includes('/watch/')) {
          const match = urlStr.match(/\/watch\/([a-zA-Z0-9_-]+)/);
          if (match) {
            slug = match[1];
            routePrefix = 'watch';
          }
        } else if (urlStr.includes('watch=')) {
          const match = urlStr.match(/[?&]watch=([a-zA-Z0-9_-]+)/);
          if (match) {
            slug = match[1];
            routePrefix = 'watch';
          }
        }

        if (slug) {
          const fullBackupFilePath = getDatabaseFilePath();
          if (fs.existsSync(fullBackupFilePath)) {
            const raw = fs.readFileSync(fullBackupFilePath, 'utf-8');
            const data = JSON.parse(raw);
            const shows = Array.isArray(data.shows) ? data.shows : [];
            const show = shows.find((s: any) =>
              (s.slug && s.slug.toLowerCase() === slug.toLowerCase()) ||
              (s.id && s.id.toLowerCase() === slug.toLowerCase()) ||
              (s.title && s.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') === slug.toLowerCase())
            );

            if (show) {
              const req = (ctx as any)?.req;
              const currentHost = (req?.headers?.host as string) || 'localhost:3000';
              const protocol = req?.headers?.['x-forwarded-proto'] || (req?.socket?.encrypted ? 'https' : 'http');
              const siteName = (data.adminSettings && data.adminSettings.platformName) ? data.adminSettings.platformName : 'Dizi Urdu';
              return injectShowSocialMeta(html, show, siteName, slug, `${protocol}://${currentHost}`, routePrefix);
            }
          }
        }
      } catch {}
      return html;
    },
    closeBundle() {
      // Pre-render static OpenGraph/WhatsApp crawler HTML files into dist/watch/<slug>/index.html & dist/share/<slug>/index.html
      // so static hosts (Cloudflare Workers/Pages, Vercel, Netlify, etc.) serve show-specific title, metadata, 2-line about, and og:image
      try {
        const distDir = path.resolve(__dirname, 'dist');
        const baseIndexPath = path.join(distDir, 'index.html');
        const fullBackupFilePath = getDatabaseFilePath();
        if (!fs.existsSync(baseIndexPath) || !fs.existsSync(fullBackupFilePath)) return;

        const baseHtml = fs.readFileSync(baseIndexPath, 'utf-8');
        const data = JSON.parse(fs.readFileSync(fullBackupFilePath, 'utf-8'));
        const shows = Array.isArray(data.shows) ? data.shows : [];
        const siteName =
          data.adminSettings && data.adminSettings.platformName
            ? data.adminSettings.platformName
            : 'Dizi Urdu';

        const siteOrigin =
          (process.env.VITE_SITE_URL || process.env.SITE_URL || '').trim() || 'https://diziurdu.com';

        for (const show of shows) {
          if (!show || !show.title) continue;
          const slugs = new Set<string>();
          const canonical = getShowCanonicalSlug(show);
          if (canonical) slugs.add(canonical);
          if (show.id && typeof show.id === 'string') {
            slugs.add(show.id.trim().toLowerCase());
          }

          for (const slug of slugs) {
            if (!/^[a-z0-9_-]+$/i.test(slug)) continue;
            for (const routePrefix of ['watch', 'share'] as const) {
              const targetDir = path.join(distDir, routePrefix, slug);
              fs.mkdirSync(targetDir, { recursive: true });
              const renderedHtml = injectShowSocialMeta(
                baseHtml,
                show,
                siteName,
                slug,
                siteOrigin,
                routePrefix
              );
              fs.writeFileSync(path.join(targetDir, 'index.html'), renderedHtml, 'utf-8');
            }
          }
        }
      } catch (err) {
        console.warn('[social-share-crawler-plugin] Failed to emit static OG pages:', err);
      }
    }
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      directDiskSavePlugin(),
      socialShareCrawlerPlugin(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.ico',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png'
        ],
        manifest: {
          id: '/',
          name: 'Dizi Urdu',
          short_name: 'DiziUrdu',
          description: 'Discover Cast, Official Trailers, and Urdu Dubbed Turkish Dramas on Dizi Urdu.',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          theme_color: '#000000',
          background_color: '#000000',
          categories: ['entertainment', 'video'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable'
            }
          ],
          shortcuts: [
            {
              name: 'Search Dramas',
              short_name: 'Search',
              description: 'Search Turkish series, movies, and cast',
              url: '/?action=search',
              icons: [
                {
                  src: '/pwa-192x192.png',
                  sizes: '192x192',
                  type: 'image/png'
                }
              ]
            },
            {
              name: 'My Watchlist',
              short_name: 'Watchlist',
              description: 'Open your saved Turkish series and movies',
              url: '/?action=watchlist',
              icons: [
                {
                  src: '/pwa-192x192.png',
                  sizes: '192x192',
                  type: 'image/png'
                }
              ]
            }
          ]
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 25 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          globIgnores: ['watch/**', 'share/**'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /\/api\/database/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'diziurdu-database-cache',
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 5,
                  maxAgeSeconds: 60 * 60 * 24 * 7
                },
                cacheableResponse: {
                  statuses: [0, 200]
                }
              }
            },
            {
              urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'diziurdu-fonts-cache',
                expiration: {
                  maxEntries: 30,
                  maxAgeSeconds: 60 * 60 * 24 * 365
                },
                cacheableResponse: {
                  statuses: [0, 200]
                }
              }
            },
            {
              urlPattern: /\.(?:png|jpg|jpeg|webp|avif|gif)$/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'diziurdu-artwork-cache',
                expiration: {
                  maxEntries: 150,
                  maxAgeSeconds: 60 * 60 * 24 * 30
                },
                cacheableResponse: {
                  statuses: [0, 200]
                }
              }
            }
          ]
        },
        devOptions: {
          enabled: true,
          type: 'module'
        }
      })
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {
        ignored: ['**/src/data/**', '**/full_backup.json']
      },
    },
    preview: {
      allowedHosts: true as const,
    },
  };
});
