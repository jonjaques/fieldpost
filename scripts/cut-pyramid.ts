/**
 * Cut one lossless master into the 512 px WebP Deep Zoom pyramid we serve
 * from R2. Shared by scripts/repackage.ts (the Roman masters) and
 * scripts/esa-images.ts (the Hubble and Webb masters).
 *
 * The cutting itself is scripts/cut-tiles.mjs under Node, because sharp hangs
 * under bun 1.4. That step drops any alpha channel and converts the master's
 * embedded color profile to sRGB, 16-bit masters included.
 */
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { singleTileLevel, type PyramidSource } from '../shared/catalog';

// fileURLToPath, not URL.pathname: the latter stays percent-encoded, so a
// checkout under a folder with a space in its name would not be found.
const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** One master to cut, and how. */
export interface CutRequest {
  /** Image id, which is also the folder name under data/tiles and the prefix in the bucket. */
  id: string;
  /** Path of the master. */
  input: string;
  /** Pixel size the master must have. The cut stops if it has any other. */
  width: number;
  height: number;
  tileSize: number;
  quality: number;
}

/** A finished cut: the pyramid's record, where it went, and what it holds. */
export interface CutResult {
  pyramid: PyramidSource;
  /** Folder the finished pyramid was moved to: data/tiles/<id>. */
  output: string;
  /** Tiles and bytes kept, counting levels minLevel and up. */
  tiles: number;
  bytes: number;
  /** One printable line per kept level. */
  perLevel: string[];
  seconds: number;
}

/** Same rule as the catalog: level n is at most 2^n pixels on its long side. */
export function pyramidFor(width: number, height: number, tileSize: number): PyramidSource {
  const maxLevel = Math.ceil(Math.log2(Math.max(width, height)));
  // Level n is at most 2^n pixels on its long side, so the finest level that
  // fits one tile is floor(log2(tileSize)). Rounded down so a tile size that is
  // not a power of two still gets a whole-numbered level. The catalog uses the
  // same rule for NASA's pyramids.
  return { tileSize, overlap: 1, format: 'webp', maxLevel, minLevel: singleTileLevel(tileSize) };
}

/**
 * Cut `input` into data/tiles/<id>/ and write its pyramid.json. A previous
 * pyramid of the same id is replaced only once the new one is finished, so a
 * failed run leaves it intact. Throws when the cutter fails.
 */
export async function cutPyramid(request: CutRequest): Promise<CutResult> {
  const { id, input, width, height, tileSize, quality } = request;
  const pyramid = pyramidFor(width, height, tileSize);
  const tilesRoot = join(ROOT, 'data/tiles');
  const scratch = join(tilesRoot, `.cutting-${id}`);
  const output = join(tilesRoot, id);
  await rm(`${scratch}_files`, { recursive: true, force: true });
  await rm(`${scratch}.dzi`, { force: true });
  await mkdir(tilesRoot, { recursive: true });

  const cutter = Bun.spawn(
    [
      process.env.NODE ?? 'node',
      join(ROOT, 'scripts/cut-tiles.mjs'),
      input,
      scratch,
      String(width),
      String(height),
      String(tileSize),
      String(pyramid.overlap),
      String(quality),
    ],
    { stdout: 'pipe', stderr: 'inherit' },
  );
  const report = await new Response(cutter.stdout).text();
  if ((await cutter.exited) !== 0) {
    throw new Error('cutting failed. It needs Node on PATH (or NODE=/path/to/node): sharp does not run under bun.');
  }
  const { seconds } = JSON.parse(report.trim().split('\n').pop()!) as { seconds: number };

  // Swap the finished pyramid into place only now, so a failed run leaves the old one intact.
  await rm(output, { recursive: true, force: true });
  await rename(`${scratch}_files`, output);
  await rm(`${scratch}.dzi`, { force: true });
  await rm(join(output, 'vips-properties.xml'), { force: true });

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
  return { pyramid, output, tiles, bytes, perLevel, seconds };
}

/** A byte count for the log, in megabytes to one decimal: "12.3 MB". */
export function megabytes(value: number): string {
  return `${(value / 1e6).toFixed(1)} MB`;
}
