import { createAppleSplashScreens, defineConfig } from '@vite-pwa/assets-generator/config';

/** The ink every launch surface shares: icon tiles, splash screens, the manifest's background_color. */
export const INK = '#121517';

/** How much of a splash screen's shorter side the stamp leaves empty. */
const SPLASH_PADDING = 0.75;

/**
 * Install icons and iOS launch screens, cut from the favicon. Run with
 * `bun run icons` after the mark changes; the PNGs it writes to public/ are
 * committed, so builds never need sharp. vite.config.ts writes the matching
 * <link rel="apple-touch-startup-image"> tags into the page.
 *
 * favicon.ico and apple-touch-icon.png already exist and are left alone, so
 * this preset makes only what the manifest and iOS need.
 */
export default defineConfig({
  preset: {
    // The favicon already sits on its own dark tile, so it needs no padding.
    transparent: { sizes: [64, 192, 512], favicons: [], padding: 0 },
    // Launchers crop maskable icons to their own shape, keeping only a central
    // circle 80% across for sure. Filling the corners with the tile color hides
    // the favicon's rounded corners, and the padding keeps the stamp inside that
    // circle: its corners sit 0.6 of the favicon's width from the center, so the
    // favicon may span at most 0.4 / 0.6 of the icon. 0.3 left them 8px out.
    maskable: { sizes: [512], padding: 0.35, resizeOptions: { background: INK } },
    apple: { sizes: [] },
    // iOS ignores the manifest's background_color. Without a startup image an
    // installed app shows white from launch until the page first paints, which
    // takes seconds while the bundle loads. One image per screen size and
    // orientation, the stamp small on ink; no dark variants, since the app is
    // dark either way.
    appleSplashScreens: createAppleSplashScreens({
      padding: SPLASH_PADDING,
      resizeOptions: { background: INK, fit: 'contain' },
    }),
  },
  images: ['public/favicon.svg'],
});
