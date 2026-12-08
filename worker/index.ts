import {
  CATALOG_BY_ID,
  isValidTile,
  tilePath,
  upstreamTileUrl,
  type CatalogImage,
} from '../shared/catalog';

/**
 * Serves /tiles/<image id>/<level>/<col>_<row>.<ext>.
 *
 * Lookup order:
 *   1. The edge cache. Only effective on a custom domain or route; the Cache
 *      API is a no-op on *.workers.dev.
 *   2. The R2 bucket, which is the system of record.
 *   3. NASA's own Deep Zoom tiles on stsci-opo.org, if UPSTREAM_FALLBACK is on
 *      and the image still uses NASA's tile layout. With MIRROR_ON_READ the
 *      tile is also written to R2, so the bucket fills with whatever people
 *      look at even before a bulk upload.
 *
 * stsci-opo.org sends no CORS headers, so a browser cannot use its tiles as
 * WebGL textures directly. Serving them from our own origin is what makes
 * them usable, and it keeps repeat traffic off NASA's CDN.
 *
 * Every other path is a static asset and never reaches this Worker (see
 * run_worker_first in wrangler.jsonc).
 */

const TILE_PATH = /^\/tiles\/([a-z0-9-]+)\/(\d{1,2})\/(\d{1,5})_(\d{1,5})\.([a-z0-9]+)$/;

const CONTENT_TYPE: Record<CatalogImage['pyramid']['format'], string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
};

/** Tiles never change once published, so browsers and the edge may keep them for a year. */
const CACHE_CONTROL = 'public, max-age=31536000, immutable';

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/tiles/')) return serveTile(request, url, env, ctx);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

async function serveTile(
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
  }

  // Validate against the catalog before touching any storage. This is what
  // stops the route from being an open proxy or a way to fill the bucket with junk.
  const match = TILE_PATH.exec(url.pathname);
  const image = match ? CATALOG_BY_ID.get(match[1]!) : undefined;
  if (!match || !image) return notFound();
  const level = Number(match[2]);
  const col = Number(match[3]);
  const row = Number(match[4]);
  if (match[5] !== image.pyramid.format || !isValidTile(image, level, col, row)) return notFound();

  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}${url.pathname}`, { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) return withSource(cached, 'edge');

  const key = tilePath(image, level, col, row);
  const contentType = CONTENT_TYPE[image.pyramid.format];

  const object = await env.TILES.get(key);
  if (object) {
    const headers = new Headers({ 'content-type': contentType, 'cache-control': CACHE_CONTROL });
    headers.set('etag', object.httpEtag);
    const response = new Response(object.body, { headers });
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
    return withSource(response, 'r2');
  }

  // A repackaged image exists only in the bucket: NASA's tiles use a different grid.
  if (env.UPSTREAM_FALLBACK !== 'on' || !image.mirrorsUpstream) return notFound();

  const upstream = await fetch(upstreamTileUrl(image, level, col, row), {
    headers: { 'user-agent': 'roman-viewer (tile mirror)' },
  });
  if (!upstream.ok) {
    console.error(
      JSON.stringify({ message: 'upstream tile fetch failed', key, status: upstream.status }),
    );
    return upstream.status === 404 || upstream.status === 403
      ? notFound()
      : new Response('Upstream error', { status: 502, headers: { 'cache-control': 'no-store' } });
  }

  // Tiles are at most a few hundred kilobytes, so buffering one to send it two
  // ways is cheaper than coordinating a tee'd stream.
  const bytes = await upstream.arrayBuffer();
  if (env.MIRROR_ON_READ === 'on') {
    ctx.waitUntil(env.TILES.put(key, bytes, { httpMetadata: { contentType, cacheControl: CACHE_CONTROL } }));
  }
  const response = new Response(bytes, {
    headers: { 'content-type': contentType, 'cache-control': CACHE_CONTROL },
  });
  ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return withSource(response, 'upstream');
}

function notFound(): Response {
  // Short TTL: a tile that is missing now may exist after the next upload.
  return new Response('Not found', { status: 404, headers: { 'cache-control': 'public, max-age=60' } });
}

/** Tag where a tile came from. Useful when checking that R2 and the edge cache are doing their jobs. */
function withSource(response: Response, source: 'edge' | 'r2' | 'upstream'): Response {
  const tagged = new Response(response.body, response);
  tagged.headers.set('x-tile-source', source);
  return tagged;
}
