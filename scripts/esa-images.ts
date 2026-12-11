#!/usr/bin/env bun
/**
 * Fetch the Hubble and Webb images Fieldpost shows beside Roman, place them
 * on the sky from ESA's own metadata, and cut their tile pyramids.
 *
 *   bun scripts/esa-images.ts [id ...] [--no-cut] [--recut] [--refresh] [--quality=90]
 *
 * An id is a Fieldpost id (hubble-heic0601a) or an ESA archive id (heic0601a).
 * With none, it does all of them.
 *
 * Reads    https://esahubble.org/images/<archive id>/api/json/ (esawebb.org for Webb)
 *          and the full-size original TIFF it lists
 * Writes   data/originals/esa/<archive id>.json and .tif   (resumable, checked against ESA's length and checksum,
 *                                                           and fetched again once from the start when a check fails)
 *          shared/esa-observations.json                   (one record per image)
 *          data/tiles/<id>/<level>/<col>_<row>.webp        (skipped when the folder exists, unless --recut)
 *
 * Positions come from the AVM (Astronomy Visualization Metadata) tags. The
 * master's own XMP packet is the source, and the archive's feed must agree
 * with it. Fieldpost ships these coordinates as published, without fitting
 * them to a star catalog: see "Positions" under "Data" in the README.
 *
 * An image is dropped, and its record removed, when its master cannot be
 * fetched or its tags cannot place it. Coordinates are never made up. The one
 * exception to "as published" is SPATIAL_FIXES below: a sign error that ESA's
 * own page contradicts, checked against Roman's stars.
 */
import { existsSync } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PyramidSource, TanWcs } from '../shared/catalog';
import { cutPyramid, megabytes, pyramidFor } from './cut-pyramid';
import { checkedMaster } from './esa-master';
import {
  avmFromFeed,
  avmFromXmp,
  decodeBytesLiteral,
  findXmpPackets,
  instrumentList,
  spatialDifferences,
  spectralLabels,
  tanWcsFromAvm,
  tidyWhitespace,
  tiffSize,
  type AvmSpatial,
} from './esa-metadata';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ORIGINALS = join(ROOT, 'data/originals/esa');
const RECORDS = join(ROOT, 'shared/esa-observations.json');
const USER_AGENT = 'fieldpost-mirror/0.1';

type Layer = 'hubble' | 'webb';

/** One record of shared/esa-observations.json. Field order is the file's. */
export interface EsaObservation {
  id: string;
  layer: Layer;
  archiveId: string;
  title: string;
  blurb: string;
  instrument: string;
  filters: string[];
  released: string;
  width: number;
  height: number;
  wcs: TanWcs;
  pyramid: PyramidSource;
  credit: string;
  license: 'CC BY 4.0';
  href: string;
  astrometryNote?: string;
}

/**
 * The images, with the words Fieldpost writes for them. Everything else in a
 * record comes from ESA. Titles fit the info panel (32 characters at most),
 * and each blurb is one sentence taken from ESA's caption, in American English.
 */
const IMAGES: { layer: Layer; archiveId: string; title: string; blurb: string }[] = [
  {
    layer: 'hubble',
    archiveId: 'opo0902b',
    title: 'Galactic center mosaic',
    blurb: 'The sharpest infrared survey of the galactic center to date reveals a new population of massive stars in the central 300 by 115 light-years.',
  },
  {
    layer: 'hubble',
    archiveId: 'heic1606a',
    title: 'Galactic center',
    blurb: "The Milky Way's supermassive black hole sits at the center of this nuclear star cluster, and at the center of this infrared image.",
  },
  {
    layer: 'hubble',
    archiveId: 'heic0601a',
    title: 'Orion Nebula',
    blurb: 'More than 3,000 stars of various sizes appear in this sharpest view of the Orion Nebula, some of them never seen in visible light before.',
  },
  {
    layer: 'hubble',
    archiveId: 'opo9545a1',
    title: 'Center of the Orion Nebula',
    blurb: 'This panorama of the center of the Orion Nebula was composited from a mosaic of 15 separate Hubble fields.',
  },
  {
    layer: 'hubble',
    archiveId: 'opo0834a',
    title: 'NGC 3324',
    blurb: 'NGC 3324 sits at the northwest corner of the Carina Nebula, home of the Keyhole Nebula and the outbursting star Eta Carinae.',
  },
  {
    layer: 'hubble',
    archiveId: 'heic0910j',
    title: 'Supernova remnant N132D',
    blurb: 'These glowing wisps are the remains of a star 10 to 15 times the mass of the Sun, seen exploding as a supernova 3,000 years ago.',
  },
  {
    layer: 'hubble',
    archiveId: 'potw1840a',
    title: 'Star cluster NGC 1898',
    blurb: 'The globular cluster NGC 1898 lies toward the center of the Large Magellanic Cloud, one of our closest cosmic neighbors.',
  },
  {
    layer: 'hubble',
    archiveId: 'potw1317a',
    title: 'Supernova remnant 0519-69.0',
    blurb: 'These thin red shells are the remains of a white dwarf star that exploded as a supernova around 600 years ago.',
  },
  {
    layer: 'hubble',
    archiveId: 'opo0511a',
    title: 'NGC 1316 dust lanes',
    blurb: 'Loops and blobs of dust in the giant elliptical galaxy NGC 1316 show that it formed from a past merger of two gas-rich galaxies.',
  },
  {
    layer: 'hubble',
    archiveId: 'potw2148a',
    title: 'NGC 1317',
    blurb: 'The spiral galaxy NGC 1317 is one of a pair, but its larger neighbor NGC 1316 lies just outside this field of view.',
  },
  {
    layer: 'webb',
    archiveId: 'weic2328a',
    title: 'Sagittarius C',
    blurb: "An estimated 500,000 stars shine in this view of the Sagittarius C region, a 50 light-year-wide part of the Milky Way's dense center.",
  },
  {
    layer: 'webb',
    archiveId: 'weic2520a',
    title: 'Sagittarius B2',
    blurb: 'Stars, gas and cosmic dust in the Sagittarius B2 molecular cloud, near the center of our galaxy, glow in near-infrared light.',
  },
  {
    layer: 'webb',
    archiveId: 'weic2617a',
    title: 'IRS 3 field at Sagittarius A*',
    blurb: 'The evolved star IRS 3, just 0.55 light-years from Sagittarius A*, keeps forming dust and water despite the black hole\'s intense radiation.',
  },
  {
    layer: 'webb',
    archiveId: 'weic2315b',
    title: 'Orion Bar',
    blurb: 'The Orion Bar, bathed in harsh ultraviolet light from the Trapezium Cluster, is an area of intense star formation and active astrochemistry.',
  },
  {
    layer: 'webb',
    archiveId: 'potm2605a',
    title: 'OMC-2 young stars',
    blurb: 'A small northern part of OMC-2, just north of the Orion Nebula, holds stars at every stage of formation, from the youngest embryos on.',
  },
  {
    layer: 'webb',
    archiveId: 'weic2205a',
    title: 'Cosmic Cliffs',
    blurb: 'The Cosmic Cliffs are the edge of a gigantic cavity in NGC 3324, carved by the radiation and winds of massive, hot, young stars.',
  },
];

const SITES: Record<Layer, string> = { hubble: 'https://esahubble.org', webb: 'https://esawebb.org' };

/**
 * Known errors in ESA's published Spatial tags, by archive id. Each one was
 * found and checked with scripts/esa-offsets.ts against the Roman mosaic under
 * the image, and each applies only while the tags still carry the error, so a
 * fix on ESA's side makes it a no-op. Nothing here is fitted or tuned: a fix
 * may only undo a mistake that ESA's own page contradicts.
 */
const SPATIAL_FIXES: Record<string, (avm: AvmSpatial) => AvmSpatial> = {
  // Spatial.Scale is published as [+1.389e-5, +1.388e-5]. A positive x scale
  // makes east run right with north up, a mirror image of the sky, and ESA's
  // page says "North is 98.6° right of vertical", which holds only with the
  // usual negative x scale. As published, no stars match Roman's Fornax A;
  // with the sign turned, 233 do, 0.44 arcseconds off, at 0.09 degrees of
  // rotation and a scale of 1.0000.
  opo0511a: (avm) => (avm.scale && avm.scale[0] > 0 ? { ...avm, scale: [-avm.scale[0], avm.scale[1]] } : avm),
};

const args = process.argv.slice(2);
const flag = (name: string, fallback: number): number => {
  const match = args.find((arg) => arg.startsWith(`--${name}=`));
  return match ? Number(match.split('=')[1]) : fallback;
};
const quality = flag('quality', 90);
const tileSize = 512;
const cut = !args.includes('--no-cut');
const recut = args.includes('--recut');
const refresh = args.includes('--refresh');
const named = args.filter((arg) => !arg.startsWith('--'));
const wanted = named.length === 0 ? IMAGES : named.map((name) => {
  const image = IMAGES.find((i) => i.archiveId === name || `${i.layer}-${i.archiveId}` === name);
  if (!image) {
    console.error(`unknown image ${name}. Known: ${IMAGES.map((i) => `${i.layer}-${i.archiveId}`).join(', ')}`);
    process.exit(2);
  }
  return image;
});
if (!Number.isInteger(quality) || quality < 1 || quality > 100) {
  console.error('--quality takes a whole number from 1 to 100');
  process.exit(2);
}

await mkdir(ORIGINALS, { recursive: true });
const records = new Map<string, EsaObservation>(
  existsSync(RECORDS) ? (JSON.parse(await Bun.file(RECORDS).text()) as EsaObservation[]).map((r) => [r.id, r]) : [],
);

const dropped: string[] = [];
const ready: { record: EsaObservation; master: string }[] = [];
for (const image of wanted) {
  const id = `${image.layer}-${image.archiveId}`;
  try {
    const { record, master } = await prepare(image, id);
    records.set(id, record);
    ready.push({ record, master });
    console.log(`${id}: ${record.width}x${record.height}, ${record.instrument}, recorded`);
  } catch (error) {
    records.delete(id);
    dropped.push(`${id}: ${(error as Error).message}`);
    console.error(`${id}: DROPPED, ${(error as Error).message}`);
  }
  await writeRecords();
}

if (cut) {
  for (const { record, master } of ready) {
    const output = join(ROOT, 'data/tiles', record.id);
    if (existsSync(output) && !recut) {
      console.log(`${record.id}: data/tiles/${record.id} exists, not cut again (pass --recut to replace it)`);
      continue;
    }
    console.log(`cutting ${record.id}: ${record.width}x${record.height}, ${tileSize} px WebP tiles at quality ${quality}`);
    const result = await cutPyramid({ id: record.id, input: master, width: record.width, height: record.height, tileSize, quality });
    console.log(result.perLevel.join('\n'));
    console.log(`${record.id}: ${result.tiles} tiles, ${megabytes(result.bytes)}, cut in ${result.seconds.toFixed(0)} s -> ${result.output}`);
  }
}

if (dropped.length > 0) {
  console.error(`dropped ${dropped.length}:\n  ${dropped.join('\n  ')}`);
  process.exit(1);
}

async function prepare(image: (typeof IMAGES)[number], id: string): Promise<{ record: EsaObservation; master: string }> {
  const site = SITES[image.layer];
  const feedPath = join(ORIGINALS, `${image.archiveId}.json`);
  if (refresh || !existsSync(feedPath)) await download(`${site}/images/${image.archiveId}/api/json/`, feedPath, { resume: false });
  const feed = JSON.parse(await Bun.file(feedPath).text()) as Record<string, unknown>;
  if (feed.ID !== image.archiveId) throw new Error(`the feed describes ${String(feed.ID)}, not ${image.archiveId}`);

  const resources = (feed.Resources ?? []) as { ResourceType: string; URL: string; FileSize?: number; Checksum?: string; Dimensions?: number[] }[];
  const original = resources.find((r) => r.ResourceType === 'Original');
  if (!original) throw new Error('ESA lists no full-size original');
  const master = join(ORIGINALS, `${image.archiveId}.tif`);
  if (!original.URL.endsWith('.tif')) throw new Error(`the original is ${original.URL}, not a TIFF`);
  const bytes = await checkedMaster(
    { size: original.FileSize, checksum: original.Checksum },
    {
      size: async () => (existsSync(master) ? (await stat(master)).size : 0),
      fetch: (resume) => download(original.URL, master, { resume }),
      read: async () => new Uint8Array(await Bun.file(master).arrayBuffer()),
      discard: async (reason) => {
        console.log(`  deleting the master to fetch it again: ${reason}`);
        await rm(master, { force: true });
      },
    },
  );
  const { width, height } = tiffSize(bytes);
  const listed = original.Dimensions;
  if (listed && (listed[0] !== width || listed[1] !== height)) {
    throw new Error(`the master is ${width}x${height}, ESA lists ${listed.join('x')}`);
  }

  const published = spatialOf(bytes, feed);
  const avm = SPATIAL_FIXES[image.archiveId]?.(published) ?? published;
  const wcs = tanWcsFromAvm(avm, width, height);
  const rights = decodeBytesLiteral(String(feed.Rights ?? ''));
  if (!/Creative Commons Attribution 4\.0/.test(rights)) throw new Error(`the license is "${rights}", not CC BY 4.0`);
  const date = String(feed.Date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}/.test(date)) throw new Error(`no release date in the feed`);

  const record: EsaObservation = {
    id,
    layer: image.layer,
    archiveId: image.archiveId,
    title: image.title,
    blurb: image.blurb,
    instrument: instrumentList((feed.Instrument ?? []) as (string | null)[]),
    filters: spectralLabels(
      (feed['Spectral.Bandpass'] ?? []) as (string | null)[],
      (feed['Spectral.CentralWavelength'] ?? []) as (string | null)[],
    ),
    released: date.slice(0, 10),
    width,
    height,
    wcs,
    pyramid: pyramidFor(width, height, tileSize),
    credit: tidyWhitespace(decodeBytesLiteral(String(feed.Credit ?? ''))),
    license: 'CC BY 4.0',
    href: `${site}/images/${image.archiveId}/`,
  };
  if (avm.notes) record.astrometryNote = tidyWhitespace(avm.notes);
  if (!record.credit) throw new Error('no credit line in the feed');
  return { record, master };
}

/**
 * The AVM Spatial tags, from the master's XMP when it has them, checked
 * against the feed. A disagreement drops the image rather than picking one.
 */
function spatialOf(bytes: Uint8Array, feed: Record<string, unknown>): AvmSpatial {
  const inFile = findXmpPackets(bytes)
    .map(avmFromXmp)
    .filter((avm): avm is AvmSpatial => avm !== null && avm.referenceValue !== undefined);
  const fromFeed = avmFromFeed(feed);
  for (const other of inFile.slice(1)) {
    const differences = spatialDifferences(inFile[0]!, other);
    if (differences.length > 0) throw new Error(`the master's XMP packets disagree on ${differences.join(', ')}`);
  }
  if (inFile.length === 0) {
    if (!fromFeed.referenceValue) throw new Error('no AVM coordinates in the master or the feed');
    return fromFeed;
  }
  const differences = spatialDifferences(inFile[0]!, fromFeed);
  if (differences.length > 0) throw new Error(`the master's AVM and ESA's feed disagree on ${differences.join(', ')}`);
  return inFile[0]!;
}

async function download(url: string, out: string, { resume }: { resume: boolean }): Promise<void> {
  console.log(`  fetching ${url}`);
  const curl = Bun.spawn(
    [
      'curl', '--fail', '--location', '--silent', '--show-error',
      ...(resume ? ['--continue-at', '-'] : []),
      '--retry', '8', '--retry-delay', '5', '--retry-all-errors',
      '--user-agent', USER_AGENT,
      '--output', out,
      url,
    ],
    { stdout: 'inherit', stderr: 'inherit' },
  );
  if ((await curl.exited) !== 0) throw new Error(`could not fetch ${url}`);
}

async function writeRecords(): Promise<void> {
  const sorted = [...records.values()].sort((a, b) => a.layer.localeCompare(b.layer) || a.id.localeCompare(b.id));
  await Bun.write(RECORDS, `${JSON.stringify(sorted, null, 2)}\n`);
}
