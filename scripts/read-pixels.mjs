/**
 * Read rectangles of pixels as 8-bit gray, from a master or from a Deep Zoom
 * pyramid level. scripts/esa-offsets.ts drives it.
 *
 * This runs under Node, not bun: sharp 0.35 hangs on its first call under
 * bun 1.4.
 *
 *   node scripts/read-pixels.mjs <jobs.json> <output dir>
 *
 * jobs.json is an array of
 *   { "file": path, "left", "top", "width", "height", "outWidth"?, "outHeight"? }
 *   { "pyramid": dir, "level", "tileSize", "overlap", "format", "left", "top", "width", "height" }
 * Rectangles are in the source's pixels. Each job writes <output dir>/<index>.raw,
 * outWidth x outHeight bytes (or width x height), and a pyramid job leaves 0
 * where no tile exists.
 */
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const [jobsPath, outDir] = process.argv.slice(2);
if (!jobsPath || !outDir) {
  console.error('usage: node scripts/read-pixels.mjs <jobs.json> <output dir>');
  process.exit(2);
}
const options = { limitInputPixels: false, unlimited: true };
const jobs = JSON.parse(await readFile(jobsPath, 'utf8'));

for (const [index, job] of jobs.entries()) {
  const buffer = job.pyramid ? await fromPyramid(job) : await fromFile(job);
  await writeFile(join(outDir, `${index}.raw`), buffer);
}

async function fromFile(job) {
  let image = sharp(job.file, options).extract({ left: job.left, top: job.top, width: job.width, height: job.height });
  if (job.outWidth) image = image.resize(job.outWidth, job.outHeight, { kernel: 'linear' });
  // b-w is 8-bit, so 16-bit masters come out on the same scale.
  return image.toColourspace('b-w').raw().toBuffer();
}

async function fromPyramid(job) {
  const { pyramid, level, tileSize, overlap, format, left, top, width, height } = job;
  const out = Buffer.alloc(width * height);
  for (let row = Math.floor(top / tileSize); row <= Math.floor((top + height - 1) / tileSize); row++) {
    for (let col = Math.floor(left / tileSize); col <= Math.floor((left + width - 1) / tileSize); col++) {
      const path = join(pyramid, String(level), `${col}_${row}.${format}`);
      if (col < 0 || row < 0 || !existsSync(path)) continue;
      const { data, info } = await sharp(path).toColourspace('b-w').raw().toBuffer({ resolveWithObject: true });
      // A tile carries `overlap` extra pixels on each interior edge.
      const x0 = col * tileSize - (col > 0 ? overlap : 0);
      const y0 = row * tileSize - (row > 0 ? overlap : 0);
      for (let y = 0; y < info.height; y++) {
        const oy = y0 + y - top;
        if (oy < 0 || oy >= height) continue;
        for (let x = 0; x < info.width; x++) {
          const ox = x0 + x - left;
          if (ox < 0 || ox >= width) continue;
          out[oy * width + ox] = data[(y * info.width + x) * info.channels];
        }
      }
    }
  }
  return out;
}
