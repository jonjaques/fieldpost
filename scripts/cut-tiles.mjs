/**
 * Cut one image into a Deep Zoom pyramid with libvips (through sharp).
 *
 * This runs under Node, not bun: sharp 0.35 hangs on its first call under
 * bun 1.4. scripts/repackage.ts drives it and is the thing to run.
 *
 *   node scripts/cut-tiles.mjs <input.tif> <output base> <width> <height> <tile> <overlap> <quality>
 *
 * Writes <output base>_files/<level>/<col>_<row>.webp and prints one line of JSON.
 */
import sharp from 'sharp';

const [input, outputBase, width, height, tile, overlap, quality] = process.argv.slice(2);
if (!input || !outputBase) {
  console.error('usage: node scripts/cut-tiles.mjs <input> <output base> <width> <height> <tile> <overlap> <quality>');
  process.exit(2);
}

// The masters run to gigapixels, far past sharp's default safety limit.
const options = { limitInputPixels: false, unlimited: true };
const meta = await sharp(input, options).metadata();
if (meta.width !== Number(width) || meta.height !== Number(height)) {
  // The astrometry in the catalog is tied to the published pixel grid. A
  // master at any other size would land in the wrong place on the sky.
  console.error(`size mismatch: ${input} is ${meta.width}x${meta.height}, catalog says ${width}x${height}`);
  process.exit(3);
}

const started = Date.now();
await sharp(input, options)
  // Drop any alpha channel and convert to sRGB, which is what browsers assume.
  .removeAlpha()
  .toColourspace('srgb')
  .webp({ quality: Number(quality), effort: 4, smartSubsample: true })
  .tile({ size: Number(tile), overlap: Number(overlap), layout: 'dz', depth: 'onepixel' })
  .toFile(outputBase);

console.log(JSON.stringify({ width: meta.width, height: meta.height, seconds: (Date.now() - started) / 1000 }));
