#!/usr/bin/env bun
/**
 * Cut a Roman image's lossless master into the tile pyramid we serve from R2.
 *
 *   bun scripts/repackage.ts <image id> [--quality=90] [--tile=512] [--activate]
 *
 * Reads   data/originals/<...>.tif         (see scripts/download-originals.sh)
 * Writes  data/tiles/<image id>/<level>/<col>_<row>.webp
 *         data/tiles/<image id>/pyramid.json
 *
 * Why repackage at all: NASA's own tiles are 256 px JPEGs (PNGs for Fornax A).
 * 512 px tiles need a quarter as many requests for the same screen, and WebP
 * cut from the lossless master is both smaller and cleaner than a JPEG.
 *
 * On quality: measured on Fornax A, where NASA's lossless PNG tiles come to
 * 1,290 MB, quality 85 gives 107 MB, 90 gives 166 MB and 92 gives 200 MB.
 * What the lower settings lose is the fine noise grain in smooth areas, which
 * WebP irons flat; stars and dust lanes hold up. 90 is the default.
 *
 * --activate also records the new layout in shared/repackaged.json, which
 * switches the viewer and the Worker over to these tiles for that image. Do
 * that only once the tiles are in the bucket: a repackaged image has no
 * upstream fallback, because NASA's tiles are laid out differently.
 *
 * The Milky Way core is the exception. Its full-resolution pixels were only
 * ever published as tiles (the TIFF is half scale), so it stays on the mirror
 * made by scripts/mirror-dzi.ts.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG_BY_ID, singleTileLevel, type PyramidSource } from '../shared/catalog';

// fileURLToPath, not URL.pathname: the latter stays percent-encoded, so a
// checkout under a folder with a space in its name would not be found.
const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Where download-originals.sh put each full-resolution master. */
const ORIGINALS: Record<string, string> = {
  'abell-3128': 'abell/Full-Res-For-Print.tif',
  carina: 'carina/Full-Res-For-Print.tif',
  'fornax-a': 'fornax/Full-Res-For-Print.tif',
  lmc: 'lmc/Full-Res-For-Print.tif',
  orion: 'orion/Full-Res-For-Print.tif',
};

const args = process.argv.slice(2);
const id = args.find((arg) => !arg.startsWith('--'));
const flag = (name: string, fallback: number): number => {
  const match = args.find((arg) => arg.startsWith(`--${name}=`));
  return match ? Number(match.split('=')[1]) : fallback;
};
const quality = flag('quality', 90);
const tileSize = flag('tile', 512);
const overlap = 1;
const activate = args.includes('--activate');
if (!Number.isInteger(tileSize) || tileSize < 64 || !Number.isInteger(quality) || quality < 1 || quality > 100) {
  console.error('--tile takes a whole number of pixels, 64 or more, and --quality a whole number from 1 to 100');
  process.exit(2);
}

const image = id ? CATALOG_BY_ID.get(id) : undefined;
if (!id || !image) {
  console.error(`usage: bun scripts/repackage.ts <image id> [--quality=90] [--tile=512] [--activate]`);
  console.error(`image ids: ${Object.keys(ORIGINALS).join(', ')}`);
  process.exit(2);
}
const original = ORIGINALS[id];
if (!original) {
  console.error(`${id} has no full-resolution master to cut from. Mirror NASA's tiles instead: bun scripts/mirror-dzi.ts ${id}`);
  process.exit(2);
}
const input = join(ROOT, 'data/originals', original);
if (!existsSync(input)) {
  console.error(`missing ${input}. Run scripts/download-originals.sh first.`);
  process.exit(2);
}

const tilesRoot = join(ROOT, 'data/tiles');
const scratch = join(tilesRoot, `.cutting-${id}`);
const output = join(tilesRoot, id);
await rm(`${scratch}_files`, { recursive: true, force: true });
await rm(`${scratch}.dzi`, { force: true });
await mkdir(tilesRoot, { recursive: true });

console.log(`cutting ${id}: ${image.width}x${image.height}, ${tileSize} px WebP tiles at quality ${quality}`);
const cutter = Bun.spawn(
  [process.env.NODE ?? 'node', join(ROOT, 'scripts/cut-tiles.mjs'), input, scratch, String(image.width), String(image.height), String(tileSize), String(overlap), String(quality)],
  { stdout: 'pipe', stderr: 'inherit' },
);
const report = await new Response(cutter.stdout).text();
if ((await cutter.exited) !== 0) {
  console.error('cutting failed. It needs Node on PATH (or NODE=/path/to/node): sharp does not run under bun.');
  process.exit(1);
}
const { seconds } = JSON.parse(report.trim().split('\n').pop()!) as { seconds: number };

// Swap the finished pyramid into place only now, so a failed run leaves the old one intact.
await rm(output, { recursive: true, force: true });
await rename(`${scratch}_files`, output);
await rm(`${scratch}.dzi`, { force: true });
await rm(join(output, 'vips-properties.xml'), { force: true });

const maxLevel = Math.ceil(Math.log2(Math.max(image.width, image.height)));
// Level n is at most 2^n pixels on its long side, so the finest level that
// fits one tile is floor(log2(tileSize)). Rounded down so a tile size that is
// not a power of two still gets a whole-numbered level. The catalog uses the
// same rule for NASA's pyramids.
const pyramid: PyramidSource = { tileSize, overlap, format: 'webp', maxLevel, minLevel: singleTileLevel(tileSize) };

let tiles = 0;
let bytes = 0;
const perLevel: string[] = [];
for (const level of (await readdir(output)).filter((name) => /^\d+$/.test(name)).sort((a, b) => Number(a) - Number(b))) {
  let levelTiles = 0;
  let levelBytes = 0;
  for (const name of await readdir(join(output, level))) {
    levelTiles++;
    levelBytes += (await stat(join(output, level, name))).size;
  }
  // Levels below minLevel are a single tile smaller than the base. Nothing asks for them.
  if (Number(level) < pyramid.minLevel) {
    await rm(join(output, level), { recursive: true });
    continue;
  }
  tiles += levelTiles;
  bytes += levelBytes;
  perLevel.push(`  level ${level.padStart(2)}: ${String(levelTiles).padStart(6)} tiles ${megabytes(levelBytes).padStart(9)}`);
}
await Bun.write(join(output, 'pyramid.json'), `${JSON.stringify(pyramid, null, 2)}\n`);

console.log(perLevel.join('\n'));
console.log(`${id}: ${tiles} tiles, ${megabytes(bytes)}, cut in ${seconds.toFixed(0)} s -> ${output}`);

if (activate) {
  const registry = join(ROOT, 'shared/repackaged.json');
  const entries = JSON.parse(await Bun.file(registry).text()) as Record<string, PyramidSource>;
  entries[id] = pyramid;
  await Bun.write(registry, `${JSON.stringify(entries, null, 2)}\n`);
  console.log(`activated in shared/repackaged.json. Upload data/tiles/${id}/ to the bucket under ${id}/ before deploying.`);
} else {
  console.log(`not activated. Re-run with --activate once the tiles are in the bucket, or to preview them with "bun run dev".`);
}

function megabytes(value: number): string {
  return `${(value / 1e6).toFixed(1)} MB`;
}
