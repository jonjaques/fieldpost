/**
 * Every observation Fieldpost shows, layer by layer. Shared by the client, the
 * Worker and the scripts.
 *
 * The Roman layer is the first-images release (7 December 2026), as published
 * by NASA / STScI / Caltech-IPAC. Pixel dimensions and tile layout come from
 * each image's Deep Zoom manifest (https://stsci-opo.org/<upstreamId>/manifest.dzi).
 * The astrometry comes from the AVM (Astronomy Visualization Metadata) block
 * embedded in the published JPEG renditions: every image is a gnomonic (TAN)
 * projection in ICRS.
 *
 * The Hubble and Webb layers come from ESA's archives (esahubble.org and
 * esawebb.org), recorded in esa-observations.json by the imagery scripts.
 * Fieldpost cuts their tiles from ESA's full-size originals and places them by
 * ESA's published coordinates, without fitting them again.
 */

import { ESA_EDITS, SOURCE_LINK } from './brand';
import esaObservations from './esa-observations.json';
import { LAYER_IDS, layerRank, type LayerId } from './layers';
import repackaged from './repackaged.json';

/** A FITS-style TAN projection. Pixel coordinates are 1-based with y up. */
export interface TanWcs {
  /** Sky position of the reference pixel: [right ascension, declination] in degrees. */
  crval: [number, number];
  /** Reference pixel in FITS convention: 1-based, measured from the bottom-left. */
  crpix: [number, number];
  /** [CD1_1, CD1_2, CD2_1, CD2_2] in degrees per pixel. */
  cd: [number, number, number, number];
}

export interface PyramidSource {
  /** Edge length of a tile in pixels, not counting overlap. */
  tileSize: number;
  /** Extra pixels each tile carries on every interior edge. */
  overlap: number;
  format: 'jpg' | 'png' | 'webp' | 'avif';
  /** Deep Zoom level of the full-resolution image: ceil(log2(max(width, height))). */
  maxLevel: number;
  /** Coarsest level worth requesting (the whole image fits in one tile). */
  minLevel: number;
}

/** The terms an observation's pixels are shown under. */
export interface License {
  /** As the source names it, such as "CC BY 4.0". */
  name: string;
  /** The license text. Null for the public domain, which has none to link. */
  href: string | null;
}

/** Where an observation's position on the sky comes from. */
export interface Astrometry {
  /** In a few words, such as "ESA's published coordinates". */
  source: string;
  /** The source's own remark on how far to trust it, verbatim. Null when it gives none. */
  note: string | null;
}

export interface CatalogImage {
  /**
   * Unique, and the first segment of every tile address. Roman's six keep the
   * bare names they shipped with. Every other id starts with its layer, as in
   * hubble-heic0601a, so ids from two archives can never collide.
   */
  id: string;
  /** The telescope whose layer the observation belongs to. */
  layer: LayerId;
  title: string;
  blurb: string;
  width: number;
  height: number;
  wcs: TanWcs;
  /** The tile pyramid the viewer loads and the Worker serves. */
  pyramid: PyramidSource;
  /**
   * True when `pyramid` is NASA's own layout, so a tile missing from the
   * bucket can be fetched from stsci-opo.org. False once we have cut our own.
   */
  mirrorsUpstream: boolean;
  /** Asset id of the Deep Zoom pyramid on stsci-opo.org. Null for images NASA does not host. */
  upstreamId: string | null;
  /** The camera, or cameras, as the source names them: "WFI", "ACS", "NIRCam and MIRI". */
  instrument: string;
  filters: string[];
  /** When the exposures were taken, as published. Null where the source gives only a release date. */
  observed: string | null;
  /** When the image was published, as an ISO date. Kept apart from `observed`: a release is not an exposure. */
  released: string;
  /** The source's credit line, shown verbatim. */
  credit: string;
  license: License;
  /** The source's page for the full caption and downloads, and the words that link to it. */
  source: { href: string; label: string };
  astrometry: Astrometry;
  /** What Fieldpost changed or added, for the panel to point out. Null when it changed nothing worth noting. */
  edits: string | null;
}

const DEG = Math.PI / 180;

/** CD matrix from the AVM Scale + Rotation pair (the FITS CDELT/CROTA2 convention). */
export function cdFromScaleRotation(
  scale: [number, number],
  rotationDeg: number,
): [number, number, number, number] {
  const c = Math.cos(rotationDeg * DEG);
  const s = Math.sin(rotationDeg * DEG);
  return [scale[0] * c, -scale[1] * s, scale[0] * s, scale[1] * c];
}

/**
 * The finest Deep Zoom level whose whole image fits in one tile of this size,
 * which is the coarsest level worth requesting. Level n is at most 2^n pixels
 * on its long side. Rounded down so a tile size that is not a power of two
 * still gets a whole-numbered level.
 */
export function singleTileLevel(tileSize: number): number {
  return Math.floor(Math.log2(tileSize));
}

function dziPyramid(width: number, height: number, format: PyramidSource['format']): PyramidSource {
  const tileSize = 256;
  const maxLevel = Math.ceil(Math.log2(Math.max(width, height)));
  return { tileSize, overlap: 1, format, maxLevel, minLevel: singleTileLevel(tileSize) };
}

const STSCI_TEAM =
  'Alyssa Pagan (STScI), Joseph DePasquale (STScI), Robert Hurt (Caltech/IPAC), Dario Fadda (STScI), Maxime Rizzo (NASA-GSFC)';

/**
 * Layouts of the pyramids we have cut ourselves, by image id. Written by
 * scripts/repackage.ts --activate. An image listed here is served only from
 * the bucket, in this layout.
 */
const REPACKAGED = repackaged as Record<string, PyramidSource>;

/** What every Roman record shares. */
const ROMAN = {
  layer: 'roman',
  instrument: 'WFI',
  released: '2026-12-07',
  license: { name: 'Public domain', href: null },
  astrometry: { source: "AVM metadata in NASA's published JPEGs", note: null },
  edits: null,
} as const;

type RomanRecord = Omit<CatalogImage, 'mirrorsUpstream' | 'source' | keyof typeof ROMAN | 'upstreamId'> & {
  upstreamId: string;
  /** NASA page for the full caption and downloads. */
  href: string;
};

const PUBLISHED: RomanRecord[] = [
  {
    id: 'galactic-center',
    title: 'Milky Way Core',
    blurb:
      '28 fields of view and 10.5 billion pixels around the center of our galaxy. About 300 million stars.',
    width: 97501,
    height: 107819,
    wcs: {
      crval: [269.012781144, -28.4497401326],
      crpix: [91817, 95802],
      cd: [1.50757470692e-5, 2.657750600817e-5, 2.657750600817e-5, -1.50757470692e-5],
    },
    pyramid: dziPyramid(97501, 107819, 'jpg'),
    upstreamId: 'STScI-01M8S7KHFSSGZG3Y26GBBRKDS8',
    filters: ['F062', 'F106', 'F158', 'F184', 'F213'],
    observed: '7–20 October 2026',
    credit: `NASA, STScI, Caltech/IPAC; Image Processing: ${STSCI_TEAM}`,
    href: 'https://science.nasa.gov/asset/roman/galactic-center/',
  },
  {
    id: 'orion',
    title: 'Orion Nebula',
    blurb: 'Eight fields of view covering the whole nebula, taken in 10 hours before final focus.',
    width: 55320,
    height: 57844,
    wcs: {
      crval: [83.1479857731, -5.75880723219],
      crpix: [42026, 7729],
      cd: [-2.647326714233e-5, 1.525805040363e-5, 1.525805040363e-5, 2.647326714233e-5],
    },
    pyramid: dziPyramid(55320, 57844, 'jpg'),
    upstreamId: 'STScI-01M8PTVR3M16AVNEX6S6D1HV45',
    filters: ['F062', 'F106', 'F146', 'F213'],
    observed: '8 October 2026',
    credit:
      'NASA, STScI, Caltech/IPAC; Image Processing: Joseph DePasquale (STScI), Robert Hurt (Caltech/IPAC), Alyssa Pagan (STScI), Dario Fadda (STScI), Maxime Rizzo (NASA-GSFC)',
    href: 'https://science.nasa.gov/asset/roman/orion-nebula/',
  },
  {
    id: 'carina',
    title: 'Carina Nebula Complex',
    blurb: 'Three fields of view around the Gum 31 bubble and the Cosmic Cliffs. 2.5 million stars.',
    width: 45680,
    height: 28406,
    wcs: {
      crval: [159.372494353, -58.2054963096],
      crpix: [35343, 13271],
      cd: [-5.372322314998e-6, 3.00795632989e-5, 3.00795632989e-5, 5.372322314998e-6],
    },
    pyramid: dziPyramid(45680, 28406, 'jpg'),
    upstreamId: 'STScI-01M8T3MQVVB82KNJ2RBHKEM0ND',
    filters: ['F062', 'F087', 'F106', 'F129', 'F158', 'F184', 'F213'],
    observed: '23 October 2026',
    credit:
      'NASA, STScI, Caltech/IPAC; Image Processing: Joseph DePasquale (STScI), Alyssa Pagan (STScI), Robert Hurt (Caltech/IPAC), Dario Fadda (STScI), Maxime Rizzo (NASA-GSFC)',
    href: 'https://science.nasa.gov/asset/roman/carina-nebula-complex/',
  },
  {
    id: 'lmc',
    title: 'Large Magellanic Cloud',
    blurb: 'The central bar of our satellite galaxy in seven filters. 10 to 15 million stars.',
    width: 52205,
    height: 31171,
    wcs: {
      crval: [80.1214985384, -69.4588501401],
      crpix: [27988, 13338],
      cd: [-4.070116412649e-6, 3.028326481237e-5, 3.028326481237e-5, 4.070116412649e-6],
    },
    pyramid: dziPyramid(52205, 31171, 'jpg'),
    upstreamId: 'STScI-01M84PD57MCHYM3B4JF4878WPS',
    filters: ['F062', 'F087', 'F106', 'F146', 'F158', 'F184', 'F213'],
    observed: '9–10 November 2026',
    credit: `NASA, STScI, Caltech/IPAC; Image Processing: ${STSCI_TEAM}, Rachel Akeson (Caltech/IPAC), Andrea Bellini (STScI)`,
    href: 'https://science.nasa.gov/asset/roman/large-magellanic-cloud/',
  },
  {
    id: 'fornax-a',
    title: 'Fornax A',
    blurb: 'The merger remnant NGC 1316 and its spiral neighbor NGC 1317 in a single field of view.',
    width: 30237,
    height: 19976,
    wcs: {
      crval: [50.6476631048, -37.1624376742],
      crpix: [13275, 12243],
      cd: [-1.663926593774e-5, -2.562765702053e-5, -2.562765702053e-5, 1.663926593774e-5],
    },
    pyramid: dziPyramid(30237, 19976, 'png'),
    upstreamId: 'STScI-01M89HW1PJ88FH3T7X9EATNR95',
    filters: ['F062', 'F146', 'F158', 'F213'],
    observed: '10 November 2026',
    credit: `NASA, STScI, Caltech/IPAC; Image Processing: ${STSCI_TEAM}`,
    href: 'https://science.nasa.gov/asset/roman/fornax-a/',
  },
  {
    id: 'abell-3128',
    title: 'Abell 3128',
    blurb: 'A galaxy cluster 800 million light-years away, with a second cluster far behind it.',
    width: 31000,
    height: 21000,
    wcs: {
      crval: [52.649679092104215, -52.591604721498385],
      crpix: [15501.92392665285, 10499.362564832925],
      cd: cdFromScaleRotation([-3.0211405771072354e-5, 3.020555569838125e-5], 75.48144740963062),
    },
    pyramid: dziPyramid(31000, 21000, 'jpg'),
    upstreamId: 'STScI-01M8G3A09A2C9YBP30DJNDAQNK',
    filters: ['F062', 'F106', 'F146', 'F158', 'F213'],
    observed: '26–27 October 2026',
    credit:
      'NASA, Caltech/IPAC, STScI; Image Processing: Robert Hurt (Caltech/IPAC), Alyssa Pagan (STScI), Joseph DePasquale (STScI), Dario Fadda (STScI), Vihang Mehta (Caltech/IPAC), Maxime Rizzo (NASA-GSFC)',
    href: 'https://science.nasa.gov/asset/roman/abell-3128/',
  },
];

function romanObservation({ href, ...record }: RomanRecord): CatalogImage {
  const image = { ...record, ...ROMAN, source: { href, label: SOURCE_LINK.roman } };
  const own = REPACKAGED[image.id];
  return own ? { ...image, pyramid: own, mirrorsUpstream: false } : { ...image, mirrorsUpstream: true };
}

/** One record of esa-observations.json, in the shape the imagery scripts write. */
export interface EsaRecord {
  /** `<layer>-<archiveId>`. */
  id: string;
  layer: 'hubble' | 'webb';
  /** The image's id in ESA's archive, as in https://esahubble.org/images/<archiveId>/. */
  archiveId: string;
  title: string;
  blurb: string;
  instrument: string;
  filters: string[];
  /** ISO date of ESA's release. */
  released: string;
  width: number;
  height: number;
  wcs: TanWcs;
  pyramid: PyramidSource;
  /** ESA's credit line, verbatim. */
  credit: string;
  license: string;
  /** The image's page on esahubble.org or esawebb.org. */
  href: string;
  /** ESA's own remark on its coordinates, verbatim. */
  astrometryNote?: string;
}

/** License texts by the name a source gives. A name missing here is shown without a link. */
const LICENSE_TEXT: Record<string, string> = {
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
};

/** A catalog observation from an ESA record. The catalog builds its own from esa-observations.json. */
export function esaObservation(record: EsaRecord): CatalogImage {
  return {
    id: record.id,
    layer: record.layer,
    title: record.title,
    blurb: record.blurb,
    width: record.width,
    height: record.height,
    wcs: record.wcs,
    pyramid: record.pyramid,
    // ESA's own tiles use another grid and host, so the bucket holds the only copy.
    mirrorsUpstream: false,
    upstreamId: null,
    instrument: record.instrument,
    filters: record.filters,
    observed: null,
    released: record.released,
    credit: record.credit,
    license: { name: record.license, href: LICENSE_TEXT[record.license] ?? null },
    source: { href: record.href, label: SOURCE_LINK[record.layer] },
    astrometry: { source: "ESA's published coordinates", note: record.astrometryNote ?? null },
    edits: ESA_EDITS,
  };
}

/**
 * Every observation, Roman's first and then the other layers in stacking
 * order, each in the order its source lists them. The panel and the app
 * shortcuts keep this order.
 */
export const CATALOG: CatalogImage[] = [
  ...PUBLISHED.map(romanObservation),
  ...(esaObservations as EsaRecord[])
    .map(esaObservation)
    .sort((a, b) => layerRank(a.layer) - layerRank(b.layer)),
];

/** The layers that hold at least one observation, bottom to top. Only these get a group in the panel. */
export const CATALOG_LAYERS: readonly LayerId[] = LAYER_IDS.filter((layer) =>
  CATALOG.some((image) => image.layer === layer),
);

export const CATALOG_BY_ID: ReadonlyMap<string, CatalogImage> = new Map(
  CATALOG.map((image) => [image.id, image]),
);

/** Pixel dimensions of a pyramid level. */
export function levelSize(image: CatalogImage, level: number): { width: number; height: number } {
  const shrink = 2 ** (image.pyramid.maxLevel - level);
  return {
    width: Math.max(1, Math.ceil(image.width / shrink)),
    height: Math.max(1, Math.ceil(image.height / shrink)),
  };
}

/** Number of tile columns and rows at a pyramid level. */
export function levelGrid(image: CatalogImage, level: number): { cols: number; rows: number } {
  const { width, height } = levelSize(image, level);
  return {
    cols: Math.ceil(width / image.pyramid.tileSize),
    rows: Math.ceil(height / image.pyramid.tileSize),
  };
}

/** True when the address names a tile that exists in the pyramid. */
export function isValidTile(image: CatalogImage, level: number, col: number, row: number): boolean {
  if (!Number.isInteger(level) || !Number.isInteger(col) || !Number.isInteger(row)) return false;
  if (level < 0 || level > image.pyramid.maxLevel || col < 0 || row < 0) return false;
  const { cols, rows } = levelGrid(image, level);
  return col < cols && row < rows;
}

/**
 * Path of a tile, relative to both our own /tiles route and the R2 bucket.
 * shared/tile-address.ts reads it back.
 */
export function tilePath(image: CatalogImage, level: number, col: number, row: number): string {
  return `${image.id}/${level}/${col}_${row}.${image.pyramid.format}`;
}

/** Where NASA's own copy of a tile lives. Only meaningful while `mirrorsUpstream` is true. */
export function upstreamTileUrl(
  image: CatalogImage,
  level: number,
  col: number,
  row: number,
): string {
  return `https://stsci-opo.org/${image.upstreamId}/manifest_files/${level}/${col}_${row}.${image.pyramid.format}`;
}
