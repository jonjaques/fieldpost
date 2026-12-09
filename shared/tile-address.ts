/**
 * Tile addresses: the path a tile is requested at, which is also its key in
 * the R2 bucket and its place under data/tiles or data/dzi on disk.
 *
 * The client writes paths with tilePath. The Worker and the dev server read
 * them back with readTilePath, which accepts a path only when tilePath would
 * have written exactly that path for a tile the catalog has. Every other
 * spelling is refused, so a reader never touches storage for an address the
 * catalog does not know, and each tile has one address and one cache entry.
 */

import { CATALOG_BY_ID, isValidTile, tilePath, type CatalogImage, type PyramidSource } from './catalog';

export { tilePath };

/** A tile the catalog has. */
export interface Tile {
  image: CatalogImage;
  level: number;
  col: number;
  row: number;
  /** The tile's path below /tiles/, which is also its R2 key: `<id>/<level>/<col>_<row>.<format>`. */
  key: string;
}

/** Where a served tile came from, sent as the x-tile-source header. */
export type TileSource = 'edge' | 'r2' | 'upstream' | 'disk';

/** Where tiles are served on our own origin. */
const TILE_ROUTE = '/tiles/';

/**
 * Loose on purpose: it only splits the path into its parts and bounds their
 * length. The catalog decides what exists, and the comparison with tilePath
 * decides the spelling.
 */
const TILE_PATH = /^\/tiles\/([a-z0-9-]+)\/(\d{1,2})\/(\d{1,5})_(\d{1,5})\.([a-z0-9]+)$/;

/**
 * The tile a request path names, or undefined. Pass the path as the request
 * has it, from /tiles/ on, still percent-encoded and without the query.
 * Anything that is not exactly the address tilePath writes for a tile in the
 * catalog, in that image's format, is refused. `catalog` is the app's own
 * unless a test passes another.
 */
export function readTilePath(
  path: string,
  catalog: ReadonlyMap<string, CatalogImage> = CATALOG_BY_ID,
): Tile | undefined {
  const match = TILE_PATH.exec(path);
  const image = match ? catalog.get(match[1]!) : undefined;
  if (!match || !image) return undefined;
  const level = Number(match[2]);
  const col = Number(match[3]);
  const row = Number(match[4]);
  if (match[5] !== image.pyramid.format || !isValidTile(image, level, col, row)) return undefined;
  // One address per tile. "08/0_0" names the same tile as "8/0_0", and every
  // such spelling would get its own cache entry and its own read of the bucket.
  const key = tilePath(image, level, col, row);
  if (path !== `${TILE_ROUTE}${key}`) return undefined;
  return { image, level, col, row, key };
}

const CONTENT_TYPE: Record<PyramidSource['format'], string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
};

/** The content-type header for a tile of this format. */
export function tileContentType(format: PyramidSource['format']): string {
  return CONTENT_TYPE[format];
}
