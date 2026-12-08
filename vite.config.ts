import { createReadStream, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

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

export default defineConfig({
  plugins: [localTiles(), react(), tailwindcss(), cloudflare()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
});
