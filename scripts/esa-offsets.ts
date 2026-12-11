#!/usr/bin/env bun
/**
 * Measure where each Hubble and Webb image lands against the Roman mosaic
 * under it, by matching stars found in both.
 *
 *   bun scripts/esa-offsets.ts [id ...] [--records=shared/esa-observations.json]
 *
 * Needs the ESA masters (scripts/esa-images.ts) and the Roman tiles under
 * data/tiles, or data/dzi for the Milky Way core. Prints, per image, the
 * shift of the Hubble or Webb stars from the Roman ones, and the rotation
 * and scale of the best similarity fit between them.
 *
 * A correct record shows a shift of a few arcseconds at most, a rotation
 * near 0 degrees and a scale near 1. A mirrored, rotated or wrongly scaled
 * record finds no shift that stands out ("no reliable match"), because its
 * stars only line up with Roman's near one point of the image at best.
 *
 * Stars are found in the Hubble or Webb image at a working scale of 0.2
 * arcseconds per pixel or coarser. Each candidate shift within 15 arcseconds
 * is scored by the point-like Roman light under the shifted stars, the best
 * shift is kept if it stands well above the rest, and stars are then paired
 * with their Roman peaks to fit the shift, rotation and scale.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG, type CatalogImage } from '../shared/catalog';
import { add, dot, scale, tangentBasis, type Vec3 } from '../src/sky/coords';
import { TanPlane } from '../src/sky/wcs';
import type { EsaObservation } from './esa-images';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ARCSEC_PER_RAD = (180 / Math.PI) * 3600;

const args = process.argv.slice(2);
const recordsPath = args.find((a) => a.startsWith('--records='))?.split('=')[1] ?? join(ROOT, 'shared/esa-observations.json');
const named = args.filter((a) => !a.startsWith('--'));
const records = (JSON.parse(await Bun.file(recordsPath).text()) as EsaObservation[]).filter(
  (r) => named.length === 0 || named.includes(r.id) || named.includes(r.archiveId),
);

interface Gray {
  data: Uint8Array;
  width: number;
  height: number;
}

interface Job {
  file?: string;
  pyramid?: string;
  level?: number;
  tileSize?: number;
  overlap?: number;
  format?: string;
  left: number;
  top: number;
  width: number;
  height: number;
  outWidth?: number;
  outHeight?: number;
}

for (const record of records) {
  const esa = new TanPlane(record.wcs, record.width, record.height);
  const center = esa.bounds().center;
  const roman = CATALOG.find(
    (image) => image.layer === 'roman' && new TanPlane(image.wcs, image.width, image.height).contains(center),
  );
  if (!roman) {
    console.log(`${record.id}: no Roman mosaic under it`);
    continue;
  }
  const result = await measure(record, esa, roman);
  console.log(`${record.id} on ${roman.id}: ${result}`);
}

async function measure(record: EsaObservation, esa: TanPlane, roman: CatalogImage): Promise<string> {
  const romanPlane = new TanPlane(roman.wcs, roman.width, roman.height);
  const esaScale = esa.pixelScale * ARCSEC_PER_RAD;
  const romanScale = romanPlane.pixelScale * ARCSEC_PER_RAD;
  const footprint = Math.max(record.width, record.height) * esaScale;
  // Working scale: no finer than either image, and at most 4,096 pixels across.
  const target = Math.max(esaScale, 0.2, footprint / 4096);

  // The Hubble or Webb master, shrunk to the working scale.
  const shrink = target / esaScale;
  const esaWidth = Math.max(1, Math.round(record.width / shrink));
  const esaHeight = Math.max(1, Math.round(record.height / shrink));

  // The Roman pyramid level whose pixels are closest to the working scale without exceeding it.
  const steps = Math.max(0, Math.floor(Math.log2(target / romanScale)));
  const level = roman.pyramid.maxLevel - steps;
  const factor = 2 ** steps;
  const margin = 20 / romanScale;
  const corners = [
    [0, 0],
    [record.width, 0],
    [0, record.height],
    [record.width, record.height],
  ].map(([x, y]) => romanPlane.worldToPixel(esa.pixelToWorld(x!, y!))!);
  const left = Math.max(0, Math.floor((Math.min(...corners.map((c) => c[0])) - margin) / factor));
  const top = Math.max(0, Math.floor((Math.min(...corners.map((c) => c[1])) - margin) / factor));
  const right = Math.ceil((Math.max(...corners.map((c) => c[0])) + margin) / factor);
  const bottom = Math.ceil((Math.max(...corners.map((c) => c[1])) + margin) / factor);
  const pyramidDir = join(ROOT, roman.mirrorsUpstream ? 'data/dzi' : 'data/tiles', roman.id);

  const [esaImage, romanImage] = await readPixels([
    { file: join(ROOT, 'data/originals/esa', `${record.archiveId}.tif`), left: 0, top: 0, width: record.width, height: record.height, outWidth: esaWidth, outHeight: esaHeight },
    { pyramid: pyramidDir, level, tileSize: roman.pyramid.tileSize, overlap: roman.pyramid.overlap, format: roman.pyramid.format, left, top, width: right - left, height: bottom - top },
  ]);

  // Both star lists on one tangent plane at the image center, in arcseconds.
  const [ra, dec] = esa.pixelToRadec(record.width / 2, record.height / 2);
  const basis = tangentBasis(ra, dec);
  const project = (v: Vec3): [number, number] => {
    const along = dot(v, basis.center);
    return [(dot(v, basis.east) / along) * ARCSEC_PER_RAD, (dot(v, basis.north) / along) * ARCSEC_PER_RAD];
  };
  const allEsa = findStars(esaImage!).map(([x, y]) =>
    project(norm(esa.pixelToWorld(((x + 0.5) * record.width) / esaWidth, ((y + 0.5) * record.height) / esaHeight))),
  );
  // Roman pixels, addressed by a point on the same tangent plane.
  const romanAt = (point: Point): Point | null => {
    const v = norm(add(basis.center, add(scale(basis.east, point[0] / ARCSEC_PER_RAD), scale(basis.north, point[1] / ARCSEC_PER_RAD))));
    const p = romanPlane.worldToPixel(v);
    return p ? [p[0] / factor - left - 0.5, p[1] / factor - top - 0.5] : null;
  };
  const response = starResponse(romanImage!);

  // Score each shift by how much point-like Roman light sits under the
  // shifted Hubble or Webb stars. Roman needs no star list of its own, which
  // matters in crowded fields where the brightest stars in visible and in
  // infrared light are different ones. Try a few star counts and keep the
  // one whose best shift stands out most from the rest.
  const step = Math.max(0.2, target / 2);
  const reach = 15;
  let best: { count: number; dx: number; dy: number; z: number } | undefined;
  for (const count of [100, 300, 1000]) {
    const stars = allEsa.slice(0, count).map((e) => [e, romanAt(e)] as const).filter((s): s is readonly [Point, Point] => s[1] !== null);
    if (stars.length < 10) continue;
    const scores: { dx: number; dy: number; score: number }[] = [];
    for (let dy = -reach; dy <= reach; dy += step) {
      for (let dx = -reach; dx <= reach; dx += step) {
        if (dx * dx + dy * dy > reach * reach) continue;
        let score = 0;
        for (const [e] of stars) {
          const p = romanAt([e[0] + dx, e[1] + dy]);
          if (p) score += response(p[0], p[1]);
        }
        scores.push({ dx, dy, score });
      }
    }
    const values = scores.map((s) => s.score).sort((a, b) => a - b);
    const median = values[values.length >> 1]!;
    const mad = values.map((v) => Math.abs(v - median)).sort((a, b) => a - b)[values.length >> 1]! * 1.4826;
    const top = scores.reduce((a, b) => (b.score > a.score ? b : a));
    const z = (top.score - median) / Math.max(mad, 1e-9);
    if (!best || z > best.z) best = { count, dx: top.dx, dy: top.dy, z };
  }
  if (!best) return `too few stars to compare (${allEsa.length} found)`;
  const head = `${best.count} brightest stars, best shift ${best.z.toFixed(1)} sigma above the rest`;
  if (best.z < 8) return `${head}: no reliable match`;

  // Pair each star with the Roman peak nearest where the transform puts it, then fit, twice.
  let transform: Transform = { ar: 1, ai: 0, bx: best.dx, by: best.dy };
  let pairs: Pair[] = [];
  for (const tolerance of [1.5 * step + 0.3, 0.6]) {
    pairs = [];
    for (const e of allEsa.slice(0, best.count)) {
      const predicted: Point = [transform.ar * e[0] - transform.ai * e[1] + transform.bx, transform.ai * e[0] + transform.ar * e[1] + transform.by];
      const at = romanAt(predicted);
      const found = at && peakNear(romanImage!, at, tolerance / (romanScale * factor));
      if (!found) continue;
      // Back from Roman level pixels to the tangent plane.
      pairs.push([e, project(norm(romanPlane.pixelToWorld((left + found[0] + 0.5) * factor, (top + found[1] + 0.5) * factor)))]);
    }
    if (pairs.length < 6) return `${head}: only ${pairs.length} stars paired, no reliable match`;
    transform = similarity(pairs);
  }

  const fit = describe(transform, pairs);
  return [
    `${head}, ${pairs.length} stars paired`,
    `shift ${fit.dx.toFixed(2)}" east, ${fit.dy.toFixed(2)}" north (${Math.hypot(fit.dx, fit.dy).toFixed(2)}", ${(Math.hypot(fit.dx, fit.dy) / romanScale).toFixed(0)} Roman px)`,
    `rotation ${fit.rotation.toFixed(3)} deg, scale ${fit.scale.toFixed(4)}, rms ${fit.rms.toFixed(2)}" at ${target.toFixed(2)}"/px`,
  ].join('; ');
}

type Point = [number, number];
type Pair = [Point, Point];
/** r = a e + b in complex numbers, with a = scale * e^(i rotation). */
interface Transform {
  ar: number;
  ai: number;
  bx: number;
  by: number;
}

/**
 * How star-like the light is near a pixel: the brightest pixel in the 3 x 3
 * around it, less the mean of a ring 3 pixels out, clipped to 0..50 so a few
 * very bright stars cannot outvote the rest.
 */
function starResponse({ data, width, height }: Gray): (x: number, y: number) => number {
  return (fx, fy) => {
    const x = Math.round(fx);
    const y = Math.round(fy);
    if (x < 4 || y < 4 || x >= width - 4 || y >= height - 4) return 0;
    let peak = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) peak = Math.max(peak, data[(y + dy) * width + x + dx]!);
    const ring = (data[(y - 3) * width + x]! + data[(y + 3) * width + x]! + data[y * width + x - 3]! + data[y * width + x + 3]!) / 4;
    return Math.min(50, Math.max(0, peak - ring));
  };
}

/** The centroid of the brightest point-like peak within `radius` pixels, or null. */
function peakNear({ data, width, height }: Gray, [cx, cy]: Point, radius: number): Point | null {
  const r = Math.max(1, Math.ceil(radius));
  let best: { x: number; y: number; v: number } | undefined;
  for (let y = Math.round(cy) - r; y <= Math.round(cy) + r; y++) {
    for (let x = Math.round(cx) - r; x <= Math.round(cx) + r; x++) {
      if (x < 4 || y < 4 || x >= width - 4 || y >= height - 4) continue;
      if ((x - cx) ** 2 + (y - cy) ** 2 > radius * radius) continue;
      const v = data[y * width + x]!;
      if (!best || v > best.v) best = { x, y, v };
    }
  }
  if (!best) return null;
  const { x, y, v } = best;
  const ring = (data[(y - 3) * width + x]! + data[(y + 3) * width + x]! + data[y * width + x - 3]! + data[y * width + x + 3]!) / 4;
  if (v - ring < 10) return null;
  let sx = 0;
  let sy = 0;
  let sw = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const w = Math.max(0, data[(y + dy) * width + x + dx]! - ring);
      sx += w * dx;
      sy += w * dy;
      sw += w;
    }
  }
  return [x + sx / sw, y + sy / sw];
}

/** Least-squares similarity transform taking the first point of each pair to the second. */
function similarity(pairs: Pair[]): Transform {
  const n = pairs.length;
  const mean = (pick: (p: Pair) => number) => pairs.reduce((s, p) => s + pick(p), 0) / n;
  const [mex, mey, mrx, mry] = [mean((p) => p[0][0]), mean((p) => p[0][1]), mean((p) => p[1][0]), mean((p) => p[1][1])];
  let re = 0;
  let im = 0;
  let norm2 = 0;
  for (const [[ex, ey], [rx, ry]] of pairs) {
    const [ux, uy, vx, vy] = [ex - mex, ey - mey, rx - mrx, ry - mry];
    re += vx * ux + vy * uy;
    im += vy * ux - vx * uy;
    norm2 += ux * ux + uy * uy;
  }
  const [ar, ai] = [re / norm2, im / norm2];
  return { ar, ai, bx: mrx - (ar * mex - ai * mey), by: mry - (ai * mex + ar * mey) };
}

function describe(t: Transform, pairs: Pair[]) {
  let sq = 0;
  for (const [[ex, ey], [rx, ry]] of pairs) {
    sq += (t.ar * ex - t.ai * ey + t.bx - rx) ** 2 + (t.ai * ex + t.ar * ey + t.by - ry) ** 2;
  }
  return {
    // The plane's origin is the image center, so b is the shift there.
    dx: t.bx,
    dy: t.by,
    // East is +x and north +y, so a positive angle turns east toward north.
    rotation: (Math.atan2(t.ai, t.ar) * 180) / Math.PI,
    scale: Math.hypot(t.ar, t.ai),
    rms: Math.sqrt(sq / pairs.length),
  };
}

function norm(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
}

/**
 * Point-like sources: local maxima in a 5 x 5 window that stand out from a
 * ring 4 pixels out, centroided over 3 x 3. Highest contrast first.
 * Pixels next to zero (a mosaic's black padding) are skipped.
 */
function findStars({ data, width, height }: Gray): [number, number][] {
  const at = (x: number, y: number) => data[y * width + x]!;
  const ring: [number, number][] = [];
  for (let i = 0; i < 16; i++) ring.push([Math.round(4 * Math.cos((i * Math.PI) / 8)), Math.round(4 * Math.sin((i * Math.PI) / 8))]);
  const inner: [number, number][] = [];
  for (let i = 0; i < 8; i++) inner.push([Math.round(2 * Math.cos((i * Math.PI) / 4)), Math.round(2 * Math.sin((i * Math.PI) / 4))]);
  const found: { x: number; y: number; contrast: number }[] = [];
  for (let y = 6; y < height - 6; y++) {
    for (let x = 6; x < width - 6; x++) {
      const peak = at(x, y);
      if (peak < 20) continue;
      let isMax = true;
      for (let dy = -2; dy <= 2 && isMax; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if ((dx || dy) && at(x + dx, y + dy) > peak) {
            isMax = false;
            break;
          }
          // Plateaus count once, at their first pixel.
          if ((dx || dy) && at(x + dx, y + dy) === peak && (dy < 0 || (dy === 0 && dx < 0))) {
            isMax = false;
            break;
          }
        }
      }
      if (!isMax) continue;
      const samples = ring.map(([dx, dy]) => at(x + dx, y + dy)).sort((a, b) => a - b);
      if (samples[0] === 0) continue;
      const background = samples[8]!;
      const contrast = peak - background;
      if (contrast < 15) continue;
      // Point-like: two pixels out, the light has fallen most of the way to the
      // background. Knots and ridges of nebula do not, and match nothing.
      const near = inner.map(([dx, dy]) => at(x + dx, y + dy)).sort((a, b) => a - b)[4]!;
      if (near - background > 0.5 * contrast) continue;
      let sx = 0;
      let sy = 0;
      let sw = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const w = Math.max(0, at(x + dx, y + dy) - background);
          sx += w * dx;
          sy += w * dy;
          sw += w;
        }
      }
      found.push({ x: x + sx / sw, y: y + sy / sw, contrast });
    }
  }
  return found.sort((a, b) => b.contrast - a.contrast).map(({ x, y }) => [x, y]);
}

async function readPixels(jobs: Job[]): Promise<Gray[]> {
  const dir = await mkdtemp(join(tmpdir(), 'fieldpost-pixels-'));
  try {
    await Bun.write(join(dir, 'jobs.json'), JSON.stringify(jobs));
    const node = Bun.spawn([process.env.NODE ?? 'node', join(ROOT, 'scripts/read-pixels.mjs'), join(dir, 'jobs.json'), dir], {
      stdout: 'inherit',
      stderr: 'inherit',
    });
    if ((await node.exited) !== 0) throw new Error('reading pixels failed. It needs Node on PATH: sharp does not run under bun.');
    return Promise.all(
      jobs.map(async (job, i) => ({
        data: new Uint8Array(await Bun.file(join(dir, `${i}.raw`)).arrayBuffer()),
        width: job.outWidth ?? job.width,
        height: job.outHeight ?? job.height,
      })),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
