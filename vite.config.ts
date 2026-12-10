import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'fs';
import path from 'path';
import {defineConfig, Plugin} from 'vite';
import {
  fetchOgImageBuffer,
  findShowBySlugOrId,
  getShowCanonicalSlug,
  injectShowSocialMeta,
  pickShowShareImageUrl,
} from './server/ogHelper';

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

      // Dev handler for `/api/og-image.jpg`
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || '';
        const pathOnly = rawUrl.split('?')[0];
        if (pathOnly !== '/api/og-image.jpg' && pathOnly !== '/api/og-image') {
          next();
          return;
        }
        try {
          const parsedReqUrl = new URL(rawUrl, 'http://localhost');
          const slug = (parsedReqUrl.searchParams.get('slug') || '').trim();
          let targetImage = '';

          if (slug) {
            const dbPath = getDatabaseFilePath();
            if (fs.existsSync(dbPath)) {
              const data = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));
              const shows = Array.isArray(data.shows) ? data.shows : [];
              const found = findShowBySlugOrId(shows, slug);
              if (found) {
                targetImage = pickShowShareImageUrl(found);
              }
            }
          }

          if (!targetImage) {
            targetImage = (parsedReqUrl.searchParams.get('url') || '').trim();
          }

          if (targetImage && !targetImage.startsWith('/')) {
            const fetched = await fetchOgImageBuffer(targetImage);
            if (fetched.ok) {
              res.statusCode = 200;
              res.setHeader('Content-Type', fetched.contentType);
              res.setHeader('Content-Length', String(fetched.bytes.byteLength));
              res.setHeader('Cache-Control', 'public, max-age=86400');
              res.setHeader('X-Content-Type-Options', 'nosniff');
              res.end(Buffer.from(fetched.bytes));
              return;
            }
          }

          const fallbackPath = path.resolve(__dirname, 'public', 'favicon', 'android-chrome-512x512.png');
          if (fs.existsSync(fallbackPath)) {
            const buf = fs.readFileSync(fallbackPath);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'image/png');
            res.setHeader('Content-Length', String(buf.byteLength));
            res.end(buf);
            return;
          }
          res.statusCode = 404;
          res.end('Not found');
        } catch {
          res.statusCode = 500;
          res.end('OG image error');
        }
      });
    },
  };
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
            const show = findShowBySlugOrId(shows, slug);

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
      // as fallback for purely static hosts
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
          (process.env.VITE_SITE_URL || process.env.SITE_URL || '').trim() || 'https://dizi.dawod.pk';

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
        registerType: 'prompt',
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
          launch_handler: {
            client_mode: ['focus-existing', 'auto']
          },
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
          enabled: false,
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
