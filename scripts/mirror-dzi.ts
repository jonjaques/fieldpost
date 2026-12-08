#!/usr/bin/env bun
/**
 * Mirror a published Deep Zoom pyramid from stsci-opo.org into
 * data/dzi/<image id>/<level>/<col>_<row>.<ext>, the same layout the Worker
 * serves from R2.
 *
 * The Milky Way core needs this: NASA publishes its TIFF master at 50% scale
 * only, so the Deep Zoom tiles are the sole public copy of the 100% pixels.
 *
 * Resumable. Existing non-empty files are skipped, so rerun after a failure.
 *
 *   bun scripts/mirror-dzi.ts                      # galactic-center, all levels
 *   bun scripts/mirror-dzi.ts <image id>...        # other images not in shared/repackaged.json
 *   bun scripts/mirror-dzi.ts --levels=0-12        # a level range
 *   bun scripts/mirror-dzi.ts --concurrency=32
 */
import { mkdir, rename, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  CATALOG_BY_ID,
  levelGrid,
  tilePath,
  upstreamTileUrl,
  type CatalogImage,
} from '../shared/catalog';

const ROOT = resolve(import.meta.dir, '..');
const DEST = join(ROOT, 'data', 'dzi');

const args = process.argv.slice(2);
const flag = (name: string): string | undefined =>
  args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const ids = args.filter((a) => !a.startsWith('--'));
const concurrency = Number(flag('concurrency') ?? 24);
const levelRange = flag('levels')?.split('-').map(Number);

interface Job {
  image: CatalogImage;
  level: number;
  col: number;
  row: number;
}

/** The levels to mirror for an image: --levels, clipped to the pyramid. */
function levelBounds(image: CatalogImage): [number, number] {
  return [
    Math.max(0, levelRange?.[0] ?? 0),
    Math.min(image.pyramid.maxLevel, levelRange?.[1] ?? image.pyramid.maxLevel),
  ];
}

function* jobs(image: CatalogImage): Generator<Job> {
  const [lo, hi] = levelBounds(image);
  // Coarse levels first, so a partial mirror is still a usable pyramid.
  for (let level = lo; level <= hi; level++) {
    const { cols, rows } = levelGrid(image, level);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) yield { image, level, col, row };
    }
  }
}

const stats = { done: 0, skipped: 0, failed: 0, bytes: 0 };
const failures: string[] = [];

async function exists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).size > 0;
  } catch {
    return false;
  }
}

async function fetchTile(job: Job): Promise<void> {
  const out = join(DEST, tilePath(job.image, job.level, job.col, job.row));
  if (await exists(out)) {
    stats.skipped++;
    return;
  }
  const url = upstreamTileUrl(job.image, job.level, job.col, job.row);
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { 'user-agent': 'fieldpost-mirror/0.1' },
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.arrayBuffer();
      if (body.byteLength === 0) throw new Error('empty body');
      const part = `${out}.part`;
      await Bun.write(part, body);
      await rename(part, out);
      stats.done++;
      stats.bytes += body.byteLength;
      return;
    } catch (error) {
      if (attempt === 5) {
        stats.failed++;
        failures.push(`${url} ${String(error)}`);
        return;
      }
      await Bun.sleep(500 * 2 ** attempt);
    }
  }
}

async function mirror(image: CatalogImage): Promise<void> {
  // The counters and the total cover this image and the levels asked for, so
  // the progress lines add up when --levels is set or several images are named.
  Object.assign(stats, { done: 0, skipped: 0, failed: 0, bytes: 0 });
  const [lo, hi] = levelBounds(image);
  let total = 0;
  for (let level = lo; level <= hi; level++) {
    const { cols, rows } = levelGrid(image, level);
    await mkdir(dirname(join(DEST, tilePath(image, level, 0, 0))), { recursive: true });
    total += cols * rows;
  }
  console.log(`[${image.id}] ${total} tiles in levels ${lo} to ${hi}, concurrency ${concurrency}`);

  const queue = jobs(image);
  const started = Date.now();
  const report = setInterval(() => {
    const seconds = (Date.now() - started) / 1000;
    const handled = stats.done + stats.skipped + stats.failed;
    console.log(
      `[${image.id}] ${handled}/${total} (${stats.done} new, ${stats.skipped} skipped, ${stats.failed} failed), ` +
        `${(stats.bytes / 1e6).toFixed(0)} MB, ${(stats.done / seconds).toFixed(0)} tiles/s`,
    );
  }, 15_000);

  const worker = async () => {
    for (;;) {
      const next = queue.next();
      if (next.done) return;
      await fetchTile(next.value);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  clearInterval(report);
  console.log(
    `[${image.id}] finished: ${stats.done} new, ${stats.skipped} skipped, ${stats.failed} failed, ${(stats.bytes / 1e9).toFixed(2)} GB`,
  );
}

for (const id of ids.length ? ids : ['galactic-center']) {
  const image = CATALOG_BY_ID.get(id);
  if (!image) {
    console.error(`unknown image "${id}". Known: ${[...CATALOG_BY_ID.keys()].join(', ')}`);
    process.exit(2);
  }
  // The catalog gives a repackaged image its own grid, which NASA's tiles do
  // not follow, and the app no longer reads NASA's copy of it.
  if (!image.mirrorsUpstream) {
    console.error(`"${id}" is served from its repackaged pyramid (shared/repackaged.json), so there is nothing to mirror.`);
    process.exit(2);
  }
  await mirror(image);
}

if (failures.length) {
  await Bun.write(join(DEST, 'failures.log'), failures.join('\n') + '\n');
  console.error(`${failures.length} tiles failed, listed in data/dzi/failures.log. Rerun to retry.`);
  process.exit(1);
}
