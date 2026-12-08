import { defineConfig } from '@vite-pwa/assets-generator/config';

/**
 * Install icons for the web app manifest, cut from the favicon. Run with
 * `bun run icons` after the mark changes; the PNGs it writes to public/ are
 * committed, so builds never need sharp.
 *
 * favicon.ico and apple-touch-icon.png already exist and are left alone, so
 * this preset makes only what the manifest needs.
 */
export default defineConfig({
  preset: {
    // The favicon already sits on its own dark tile, so it needs no padding.
    transparent: { sizes: [64, 192, 512], favicons: [], padding: 0 },
    // Launchers crop maskable icons to their own shape, keeping only the
    // central 80% for sure. Filling the corners with the tile color hides the
    // favicon's rounded corners, and the padding keeps the stamp inside that zone.
    maskable: { sizes: [512], padding: 0.3, resizeOptions: { background: '#121517' } },
    apple: { sizes: [] },
  },
  images: ['public/favicon.svg'],
});
