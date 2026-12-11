import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import repackaged from '../shared/repackaged.json';
import { CATALOG, CATALOG_BY_ID, levelGrid, singleTileLevel, type CatalogImage } from '../shared/catalog';
import { readTilePath, tileContentType, tilePath } from '../shared/tile-address';
import { esaImage } from './esa-fixtures';

const byId = (id: string): CatalogImage => CATALOG_BY_ID.get(id)!;
const galactic = byId('galactic-center');
const fornax = byId('fornax-a');

/** A path the client would request for this tile. */
const pathOf = (image: CatalogImage, level: number, col: number, row: number) =>
  `/tiles/${tilePath(image, level, col, row)}`;

describe('readTilePath accepts', () => {
  test('the four corners of every level of every image, and round-trips them', () => {
    for (const image of CATALOG) {
      for (let level = 0; level <= image.pyramid.maxLevel; level++) {
        const { cols, rows } = levelGrid(image, level);
        for (const [col, row] of [[0, 0], [cols - 1, 0], [0, rows - 1], [cols - 1, rows - 1]] as const) {
          const path = pathOf(image, level, col, row);
          const tile = readTilePath(path);
          expect(tile).toEqual({ image, level, col, row, key: tilePath(image, level, col, row) });
          expect(`/tiles/${tilePath(tile!.image, tile!.level, tile!.col, tile!.row)}`).toBe(path);
        }
      }
    }
  });

  test('every tile of the small levels', () => {
    for (const image of CATALOG) {
      for (let level = 0; level <= image.pyramid.minLevel + 2; level++) {
        const { cols, rows } = levelGrid(image, level);
        for (let row = 0; row < rows; row++) {
          for (let col = 0; col < cols; col++) {
            expect(readTilePath(pathOf(image, level, col, row))?.key).toBe(tilePath(image, level, col, row));
          }
        }
      }
    }
  });

  test('writes the bucket key as <id>/<level>/<col>_<row>.<format>', () => {
    expect(tilePath(galactic, 8, 0, 0)).toBe('galactic-center/8/0_0.jpg');
    expect(readTilePath('/tiles/galactic-center/17/380_420.jpg')?.key).toBe('galactic-center/17/380_420.jpg');
  });
});

describe('readTilePath refuses', () => {
  const { cols, rows } = levelGrid(galactic, 17);
  const max = galactic.pyramid.maxLevel;
  const refused: Record<string, string[]> = {
    malformed: ['', '/', '/tiles/', '/tiles/galactic-center', '/tiles/galactic-center/8', '/tiles/galactic-center/8/0_0', '/tiles/galactic-center/8/0-0.jpg', '/tiles/galactic-center/8/0_0_0.jpg', '/tiles/galactic-center/8/_0.jpg', '/tiles/galactic-center/8/0_.jpg', '/tiles/galactic-center/8/0_0.', '/tiles/galactic-center//0_0.jpg'],
    'a missing or wrong prefix': ['galactic-center/8/0_0.jpg', '/galactic-center/8/0_0.jpg', '/tile/galactic-center/8/0_0.jpg', '/api/tiles/galactic-center/8/0_0.jpg', '//tiles/galactic-center/8/0_0.jpg', 'tiles/galactic-center/8/0_0.jpg'],
    'an unknown observation': ['/tiles/andromeda/8/0_0.jpg', '/tiles/galactic/8/0_0.jpg', '/tiles/-/8/0_0.jpg'],
    'the wrong format': ['/tiles/galactic-center/8/0_0.png', '/tiles/galactic-center/8/0_0.webp', '/tiles/galactic-center/8/0_0.jpeg', '/tiles/fornax-a/9/0_0.png', '/tiles/fornax-a/9/0_0.jpg', '/tiles/galactic-center/8/0_0.gif'],
    'a level above maxLevel': [`/tiles/galactic-center/${max + 1}/0_0.jpg`, '/tiles/galactic-center/99/0_0.jpg', '/tiles/galactic-center/100/0_0.jpg'],
    'a column or row one past the grid': [`/tiles/galactic-center/17/${cols}_0.jpg`, `/tiles/galactic-center/17/0_${rows}.jpg`, `/tiles/galactic-center/17/${cols}_${rows}.jpg`, '/tiles/galactic-center/0/1_0.jpg', '/tiles/galactic-center/0/0_1.jpg'],
    'negative numbers': ['/tiles/galactic-center/-1/0_0.jpg', '/tiles/galactic-center/8/-1_0.jpg', '/tiles/galactic-center/8/0_-1.jpg', '/tiles/galactic-center/8/-0_0.jpg'],
    'non-canonical spellings': ['/tiles/galactic-center/08/0_0.jpg', '/tiles/galactic-center/8/00_0.jpg', '/tiles/galactic-center/8/0_00.jpg', '/tiles/galactic-center/17/0380_420.jpg', '/tiles/galactic-center/+8/0_0.jpg', '/tiles/galactic-center/8.0/0_0.jpg', '/tiles/galactic-center/8/0e0_0.jpg', '/tiles/galactic-center/8/0x0_0.jpg', '/tiles/galactic-center/8/ 0_0.jpg', '/tiles/galactic-center/8/0_0.jpg ', '/tiles/galactic-center/8/0_0.jpg/', '/tiles/galactic-center/８/0_0.jpg'],
    uppercase: ['/tiles/Galactic-Center/8/0_0.jpg', '/tiles/galactic-center/8/0_0.JPG', '/TILES/galactic-center/8/0_0.jpg'],
    'extra segments': ['/tiles/galactic-center/8/0/0_0.jpg', '/tiles/galactic-center/extra/8/0_0.jpg', '/tiles/x/galactic-center/8/0_0.jpg', '/tiles/galactic-center/8/0_0.jpg/x'],
    traversal: ['/tiles/../tiles/galactic-center/8/0_0.jpg', '/tiles/galactic-center/../galactic-center/8/0_0.jpg', '/tiles/galactic-center/8/../8/0_0.jpg', '/tiles/./galactic-center/8/0_0.jpg', '/tiles/galactic-center%2F8%2F0_0.jpg', '/tiles/galactic-center/8%2F0_0.jpg', '/tiles/%2e%2e/galactic-center/8/0_0.jpg', '/tiles/galactic-center/8/0_0%2Ejpg', '/tiles/galactic-center\\8\\0_0.jpg', '/tiles/galactic-center/8/0_0.jpg%00'],
    'a trailing query or fragment': ['/tiles/galactic-center/8/0_0.jpg?', '/tiles/galactic-center/8/0_0.jpg?v=1', '/tiles/galactic-center/8/0_0.jpg#', '/tiles/galactic-center/8/0_0.jpg#x'],
  };
  for (const [kind, paths] of Object.entries(refused)) {
    test(kind, () => {
      for (const path of paths) expect([path, readTilePath(path)]).toEqual([path, undefined]);
    });
  }
});

describe('tileContentType', () => {
  test('names each format the catalog uses', () => {
    const expected = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif' };
    for (const image of CATALOG) expect(tileContentType(image.pyramid.format)).toBe(expected[image.pyramid.format]);
    for (const [format, type] of Object.entries(expected)) {
      expect(tileContentType(format as keyof typeof expected)).toBe(type);
    }
  });
});

describe('observations from other layers', () => {
  // The real ESA records may not be in the catalog yet, so this builds one the same way.
  const hubble = esaImage('hubble', 'heic0601a', [83.82, -5.39], [18000, 18000], 0.05);
  const catalog = new Map([...CATALOG_BY_ID, [hubble.id, hubble]]);

  test('a tile of a layer-prefixed id is accepted at every level', () => {
    for (let level = 0; level <= hubble.pyramid.maxLevel; level++) {
      const { cols, rows } = levelGrid(hubble, level);
      const path = pathOf(hubble, level, cols - 1, rows - 1);
      expect(readTilePath(path, catalog)?.key).toBe(`hubble-heic0601a/${level}/${cols - 1}_${rows - 1}.webp`);
    }
  });

  test('a bogus one is refused', () => {
    for (const path of [
      '/tiles/hubble-heic0601b/9/0_0.webp',
      '/tiles/webb-heic0601a/9/0_0.webp',
      '/tiles/heic0601a/9/0_0.webp',
      '/tiles/hubble-heic0601a/9/0_0.jpg',
      `/tiles/hubble-heic0601a/${hubble.pyramid.maxLevel + 1}/0_0.webp`,
      '/tiles/hubble-heic0601a/9/1_0.webp',
      '/tiles/Hubble-heic0601a/9/0_0.webp',
    ]) {
      expect([path, readTilePath(path, catalog)]).toEqual([path, undefined]);
    }
  });
});

describe('singleTileLevel', () => {
  test("gives every image's minLevel, mirrored and repackaged", () => {
    for (const image of CATALOG) expect(singleTileLevel(image.pyramid.tileSize)).toBe(image.pyramid.minLevel);
    for (const pyramid of Object.values(repackaged)) expect(singleTileLevel(pyramid.tileSize)).toBe(pyramid.minLevel);
    expect(CATALOG.some((image) => image.mirrorsUpstream)).toBe(true);
    expect(CATALOG.some((image) => !image.mirrorsUpstream)).toBe(true);
  });

  test('rounds down for a tile size that is not a power of two', () => {
    expect(singleTileLevel(256)).toBe(8);
    expect(singleTileLevel(512)).toBe(9);
    expect(singleTileLevel(500)).toBe(8);
    expect(singleTileLevel(1000)).toBe(9);
  });
});

/**
 * The Worker's tile route, end to end, with small fakes for its bindings.
 * Imported by a computed specifier so the bun-typed test project does not
 * type-check Worker code, which needs the Workers types.
 */
describe('the Worker tile route', () => {
  type Fetch = (request: Request, env: unknown, ctx: unknown) => Promise<Response>;
  let worker: { fetch: Fetch };
  const bucket = new Map<string, Uint8Array>();
  const edge = new Map<string, Response>();
  const reads: string[] = [];
  const env = {
    UPSTREAM_FALLBACK: 'off',
    MIRROR_ON_READ: 'off',
    TILES: {
      get: async (key: string) => {
        reads.push(key);
        const bytes = bucket.get(key);
        return bytes ? { body: bytes, httpEtag: '"etag"' } : null;
      },
    },
  };
  const ctx = { waitUntil: (_promise: Promise<unknown>) => {} };
  const get = (path: string, method = 'GET') =>
    worker.fetch(new Request(`https://fieldpost.test${path}`, { method }), env, ctx);

  // bun runs every test file in one process, so the fake cache is taken down again.
  const globals = globalThis as { caches?: unknown };
  const realCaches = globals.caches;

  beforeAll(async () => {
    globals.caches = {
      default: {
        match: async (request: Request) => edge.get(request.url)?.clone(),
        put: async (request: Request, response: Response) => void edge.set(request.url, response),
      },
    };
    const specifier = '../worker/index';
    worker = (await import(specifier)).default;
  });
  afterAll(() => {
    if (realCaches === undefined) delete globals.caches;
    else globals.caches = realCaches;
  });
  afterEach(() => {
    bucket.clear();
    edge.clear();
    reads.length = 0;
  });

  test('refuses other methods before it looks at the path', async () => {
    const response = await get('/tiles/nowhere', 'POST');
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, HEAD');
  });

  test('answers 404 for an address the catalog does not have, without reading the bucket', async () => {
    for (const path of ['/tiles/galactic-center/08/0_0.jpg', '/tiles/galactic-center/8/0_0.png', '/tiles/andromeda/8/0_0.jpg']) {
      const response = await get(path);
      expect(response.status).toBe(404);
      expect(response.headers.get('cache-control')).toBe('public, max-age=60');
    }
    expect(reads).toEqual([]);
  });

  test('serves a tile from the bucket, then from the edge cache', async () => {
    bucket.set(tilePath(fornax, 9, 0, 0), new Uint8Array([1, 2, 3]));
    const first = await get(pathOf(fornax, 9, 0, 0));
    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toBe(tileContentType(fornax.pyramid.format));
    expect(first.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(first.headers.get('x-tile-source')).toBe('r2');
    expect(reads).toEqual([tilePath(fornax, 9, 0, 0)]);
    const second = await get(pathOf(fornax, 9, 0, 0));
    expect(second.headers.get('x-tile-source')).toBe('edge');
  });

  test('answers 404 for a valid tile missing from the bucket while the fallback is off', async () => {
    expect((await get(pathOf(galactic, 8, 0, 0))).status).toBe(404);
  });
});
