#!/usr/bin/env node
/**
 * Builds public/brand/share-carina.jpg, the 1200 × 630 link-preview card:
 * Roman's wide view of the Carina Nebula complex with the Fieldpost lockup.
 *
 *   node scripts/share-card.mjs
 *
 * Reads the repackaged Carina pyramid in data/tiles/carina (see the README's
 * "Getting it into R2"), so run `bun scripts/repackage.ts carina` first.
 * Runs under Node because sharp hangs under bun 1.4.
 *
 * The card is a thumbnail, so it carries only the lockup. A gray gradient from
 * the bottom-left corner sits behind it so the lettering holds against the
 * stars; it is the one place the imagery gets an overlay.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WIDTH = 1200;
const HEIGHT = 630;

// Level 13 of the pyramid is the full image at 1/8 scale, 5710 × 3551 px. The
// tile size and overlap come from the pyramid itself, since repackage.ts can
// cut it with another --tile.
const PYRAMID = join(ROOT, 'data/tiles/carina');
const { tileSize: TILE, overlap: OVERLAP, maxLevel } = JSON.parse(
  readFileSync(join(PYRAMID, 'pyramid.json'), 'utf8'),
);
const LEVEL = 13;
const TILES = join(PYRAMID, String(LEVEL));
const LEVEL_WIDTH = Math.ceil(45680 / 2 ** (maxLevel - LEVEL));
const LEVEL_HEIGHT = Math.ceil(28406 / 2 ** (maxLevel - LEVEL));

// The widest 1.905:1 frame that stays inside the mosaic's ragged edges, with
// the Gum 31 bubble just right of center. In level-13 pixels.
const CROP = { left: 410, top: 710, width: 4908, height: 2577 };

const LOCKUP_WIDTH = 460;
const INSET = 60;

async function carina() {
  const tiles = readdirSync(TILES)
    .filter((name) => name.endsWith('.webp'))
    .map((name) => {
      const [col, row] = name.replace('.webp', '').split('_').map(Number);
      return {
        input: join(TILES, name),
        left: col * TILE - (col ? OVERLAP : 0),
        top: row * TILE - (row ? OVERLAP : 0),
      };
    });
  const mosaic = await sharp({
    create: { width: LEVEL_WIDTH, height: LEVEL_HEIGHT, channels: 3, background: '#000' },
  })
    .composite(tiles)
    .raw()
    .toBuffer({ resolveWithObject: true });
  // Compositing the WebP tiles adds an alpha channel, so take the layout from
  // the output rather than assuming three channels.
  return sharp(mosaic.data, { raw: mosaic.info })
    .extract(CROP)
    .resize(WIDTH, HEIGHT, { kernel: 'lanczos3' })
    .png()
    .toBuffer();
}

/** A radial falloff of neutral dark gray from the bottom-left corner. */
function cornerShade() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
    <defs>
      <radialGradient id="shade" cx="0" cy="${HEIGHT}" r="760" gradientUnits="userSpaceOnUse"
        gradientTransform="translate(0 ${HEIGHT}) scale(1 0.72) translate(0 ${-HEIGHT})">
        <stop offset="0" stop-color="#16181a" stop-opacity="0.92"/>
        <stop offset="0.45" stop-color="#16181a" stop-opacity="0.7"/>
        <stop offset="0.75" stop-color="#16181a" stop-opacity="0.25"/>
        <stop offset="1" stop-color="#16181a" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#shade)"/>
  </svg>`;
  return Buffer.from(svg);
}

async function main() {
  const background = await carina();
  const lockup = await sharp(readFileSync(join(ROOT, 'public/brand/lockup-dark.svg')), { density: 600 })
    .resize(LOCKUP_WIDTH)
    .png()
    .toBuffer({ resolveWithObject: true });

  await sharp(background)
    .composite([
      { input: cornerShade(), left: 0, top: 0 },
      {
        input: lockup.data,
        left: INSET,
        top: HEIGHT - INSET - lockup.info.height,
      },
    ])
    .jpeg({ quality: 86, mozjpeg: true })
    .toFile(join(ROOT, 'public/brand/share-carina.jpg'));
  console.log('wrote public/brand/share-carina.jpg');
}

await main();
