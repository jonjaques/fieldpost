import { createReadStream, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { ABOUT, BRAND_NAME, viewTitle } from './shared/brand';
import { catalogShortcuts } from './shared/web-app-manifest';

const TILE_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
};

/**
 * Development only: tiles that exist under data/ are served straight from
 * disk, standing in for the R2 bucket. data/tiles holds pyramids cut by
 * scripts/repackage.ts and data/dzi holds mirrors made by scripts/mirror-dzi.ts.
 * Anything not on disk falls through to the Worker as usual.
 */
function localTiles(): Plugin {
  const roots = ['data/tiles', 'data/dzi'].map((dir) => fileURLToPath(new URL(`./${dir}`, import.meta.url)));
  return {
    name: 'local-tiles',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/tiles', (request, response, next) => {
        const path = (request.url ?? '').split('?')[0] ?? '';
        // The pattern admits nothing but a tile address, so the path cannot climb out of the roots.
        const match = /^\/[a-z0-9-]+\/\d{1,2}\/\d{1,5}_\d{1,5}\.(jpg|png|webp|avif)$/.exec(path);
        const file = match && roots.map((root) => join(root, path)).find((candidate) => existsSync(candidate));
        if (!match || !file) return next();
        response.setHeader('content-type', TILE_TYPES[match[1]!]!);
        response.setHeader('cache-control', 'no-cache');
        response.setHeader('x-tile-source', 'disk');
        createReadStream(file).pipe(response);
      });
    },
  };
}

/** The app's chrome color: the splash screen, title bar and theme-color meta. */
const SURFACE = '#121517';

/** A month, in seconds: how long the service worker keeps tiles it has cached. */
const MONTH = 60 * 60 * 24 * 30;

/**
 * Makes Fieldpost an installable app that opens offline.
 *
 * The service worker precaches the app shell (the HTML, the bundle and the
 * icons), so the installed app starts without the network and every shared
 * link, which is a query string on "/", opens from the cached page.
 * Tiles are cached as they are viewed, so a place you have looked at stays
 * visible offline. They are immutable, so cache-first never serves a stale one.
 *
 * Updates wait for the visitor: a new deploy installs in the background and
 * UpdatePrompt offers a reload, because reloading under someone mid-zoom would
 * throw away their flight.
 */
function pwa(): Plugin[] {
  const plugins = VitePWA({
    registerType: 'prompt',
    // UpdatePrompt registers the worker through virtual:pwa-register/react.
    injectRegister: false,
    // The Cloudflare plugin builds the client into dist/client, and the
    // Worker's own bundle sits beside it in dist/fieldpost. Point the plugin
    // at the client so the Worker's code never lands in the precache.
    outDir: 'dist/client',
    includeManifestIcons: false,
    manifest: {
      id: '/',
      name: viewTitle(true, null),
      short_name: BRAND_NAME,
      description: ABOUT,
      lang: 'en',
      dir: 'ltr',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'any',
      theme_color: SURFACE,
      background_color: SURFACE,
      categories: ['education', 'science'],
      // A shortcut or a link opened while the app is running reuses its
      // window instead of stacking another WebGL context beside it.
      launch_handler: { client_mode: ['navigate-existing', 'auto'] },
      prefer_related_applications: false,
      icons: [
        { src: '/pwa-64x64.png', sizes: '64x64', type: 'image/png' },
        { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
        { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
        { src: '/maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' },
      ],
      shortcuts: catalogShortcuts(),
    },
    workbox: {
      // The plugin adds the manifest itself; the glob already finds its icons.
      globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
      // Share cards are for crawlers, and the app never shows them.
      globIgnores: ['brand/share-*'],
      // One file instead of sw.js plus a workbox-<hash>.js beside it.
      inlineWorkboxRuntime: true,
      cleanupOutdatedCaches: true,
      // Take the page that installed the worker, so the tiles of a first visit
      // are cached too: most visitors arrive from a link and may never reload.
      // Only an uncontrolled page is claimed, so updates still wait for Reload.
      clientsClaim: true,
      // The page is "/", not "/index.html": static assets redirect the latter
      // to the former, and "/" is what the Worker serves. Precache it under
      // that name so installing never has to follow a redirect.
      manifestTransforms: [
        (entries) => ({ manifest: entries.map((entry) => (entry.url === 'index.html' ? { ...entry, url: '/' } : entry)) }),
      ],
      // Every view is "/" with a query, so any navigation gets the cached
      // shell. Tiles are fetched, never navigated to, but keep them out anyway.
      // So are files opened directly, such as robots.txt and sitemap.xml (a dot
      // in the path, not the query, where "fov=2.81" has one), and Cloudflare's
      // own /cdn-cgi/ pages.
      navigateFallback: '/',
      navigateFallbackDenylist: [/^\/tiles\//, /^\/cdn-cgi\//, /^\/[^?]*\.\w+(?:\?|$)/],
      runtimeCaching: [
        {
          // Roman tiles from the Worker. Workbox only lets a RegExp match
          // other origins from the start of the URL, so match the path in code.
          urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/tiles/'),
          handler: 'CacheFirst',
          options: {
            cacheName: 'roman-tiles',
            // Tiles average about 50 KB, so this caps the cache near 75 MB.
            expiration: { maxEntries: 1500, maxAgeSeconds: MONTH, purgeOnQuotaError: true },
            cacheableResponse: { statuses: [200] },
          },
        },
        {
          // The HiPS backdrop from CDS, which sends CORS headers, so the
          // responses are readable and never opaque. A survey can be
          // reprocessed, so these expire, but a month is far inside that.
          urlPattern: /^https:\/\/alasky\.cds\.unistra\.fr\//,
          handler: 'CacheFirst',
          options: {
            cacheName: 'hips-backdrop',
            expiration: { maxEntries: 800, maxAgeSeconds: MONTH, purgeOnQuotaError: true },
            cacheableResponse: { statuses: [200] },
          },
        },
      ],
    },
  });
  // Only the client gets a manifest and a service worker, not the Worker's build.
  return plugins.map((plugin) => ({ ...plugin, applyToEnvironment: (environment) => environment.name === 'client' }));
}

export default defineConfig({
  plugins: [localTiles(), react(), tailwindcss(), cloudflare(), pwa()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
});
