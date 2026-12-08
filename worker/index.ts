import {
  CATALOG_BY_ID,
  isValidTile,
  tilePath,
  upstreamTileUrl,
  type CatalogImage,
} from '../shared/catalog';
import { pageMeta } from './meta';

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
 * Also serves `/`, the address every shared view uses, so that link previews
 * carry that view's title (see serveApp). Every other path is a static asset
 * and never reaches this Worker (see run_worker_first in wrangler.jsonc).
 */

const TILE_PATH = /^\/tiles\/([a-z0-9-]+)\/(\d{1,2})\/(\d{1,5})_(\d{1,5})\.([a-z0-9]+)$/;

type Format = CatalogImage['pyramid']['format'];

const CONTENT_TYPE: Record<Format, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
};

/** The first bytes of a tile in each format NASA publishes. Our own formats never come from upstream. */
const SIGNATURE: Partial<Record<Format, number[]>> = {
  jpg: [0xff, 0xd8, 0xff],
  png: [0x89, 0x50, 0x4e, 0x47],
};

/** Tiles never change once published, so browsers and the edge may keep them for a year. */
const CACHE_CONTROL = 'public, max-age=31536000, immutable';

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/tiles/')) return serveTile(request, url, env, ctx);
    if (url.pathname === '/') return serveApp(request, url, env);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

/**
 * index.html with link-preview tags for the view in the address. The camera
 * state lives in the query string, which crawlers send, so a shared link
 * unfurls as "Orion Nebula · Fieldpost" rather than as the app's generic card.
 * Open Graph also needs absolute URLs, which only the request can supply.
 */
async function serveApp(request: Request, url: URL, env: Env): Promise<Response> {
  const response = await env.ASSETS.fetch(request);
  if (response.status !== 200 || !response.headers.get('content-type')?.startsWith('text/html')) {
    return response;
  }
  const meta = pageMeta(url.searchParams);
  const setContent = (value: string): HTMLRewriterElementContentHandlers => ({
    element: (element) => {
      element.setAttribute('content', value);
    },
  });
  const absolute: HTMLRewriterElementContentHandlers = {
    element: (element) => {
      const content = element.getAttribute('content');
      if (content) element.setAttribute('content', new URL(content, url.origin).href);
    },
  };
  const rewritten = new HTMLRewriter()
    .on('title', { element: (element) => void element.setInnerContent(meta.title) })
    .on('meta[property="og:title"]', setContent(meta.title))
    .on('meta[property="og:description"]', setContent(meta.description))
    .on('meta[property="og:url"]', setContent(url.href))
    .on('meta[property="og:image"]', absolute)
    .on('link[rel="canonical"]', {
      element: (element) => void element.setAttribute('href', `${url.origin}/`),
    })
    .transform(response);
  // The rewritten page depends on this Worker's code as well as on index.html,
  // so the asset's ETag no longer identifies it. Drop it rather than let a
  // browser revalidate a page written by an older deploy.
  const headers = new Headers(rewritten.headers);
  headers.delete('etag');
  // A Preview's canonical link names its own origin, so keep it out of search results.
  if (!isOn(env.SEARCH_INDEXING)) headers.set('X-Robots-Tag', 'noindex');
  return new Response(rewritten.body, { status: rewritten.status, headers });
}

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
  // One address per tile. "08/0_0" names the same tile as "8/0_0", and every
  // such spelling would get its own cache entry and its own read of the bucket.
  const key = tilePath(image, level, col, row);
  if (url.pathname !== `/tiles/${key}`) return notFound();

  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}${url.pathname}`, { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) return withSource(cached, 'edge');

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
  if (!isOn(env.UPSTREAM_FALLBACK) || !image.mirrorsUpstream) return notFound();

  // Tiles are at most a few hundred kilobytes, so buffering one to send it two
  // ways is cheaper than coordinating a tee'd stream.
  let status: number;
  let bytes: ArrayBuffer | undefined;
  try {
    const upstream = await fetch(upstreamTileUrl(image, level, col, row), {
      headers: { 'user-agent': 'fieldpost (tile mirror)' },
    });
    status = upstream.status;
    if (upstream.ok) bytes = await upstream.arrayBuffer();
  } catch (error) {
    // The connection failed or the body was cut short. Answer as for any other upstream fault.
    console.error(JSON.stringify({ message: 'upstream tile fetch failed', key, error: String(error) }));
    return upstreamError();
  }
  if (!bytes) {
    console.error(JSON.stringify({ message: 'upstream tile fetch failed', key, status }));
    return status === 404 || status === 403 ? notFound() : upstreamError();
  }
  // Whatever goes into the bucket and the cache is served as immutable for a year, so make sure it is a tile.
  if (!isImage(bytes, image.pyramid.format)) {
    console.error(JSON.stringify({ message: 'upstream tile is not an image', key, bytes: bytes.byteLength }));
    return upstreamError();
  }

  if (isOn(env.MIRROR_ON_READ)) {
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

function upstreamError(): Response {
  return new Response('Upstream error', { status: 502, headers: { 'cache-control': 'no-store' } });
}

/**
 * Read an "on"/"off" var. Wrangler types each var as the literal written in
 * wrangler.jsonc, so comparing one to 'on' directly stops compiling once the
 * var is switched to "off" and the types are regenerated.
 */
function isOn(value: string): boolean {
  return value === 'on';
}

/** True when the bytes start the way a tile of this format does. */
function isImage(bytes: ArrayBuffer, format: Format): boolean {
  const signature = SIGNATURE[format];
  if (!signature) return bytes.byteLength > 0;
  if (bytes.byteLength < signature.length) return false;
  const head = new Uint8Array(bytes, 0, signature.length);
  return signature.every((byte, index) => head[index] === byte);
}

/** Tag where a tile came from. Useful when checking that R2 and the edge cache are doing their jobs. */
function withSource(response: Response, source: 'edge' | 'r2' | 'upstream'): Response {
  const tagged = new Response(response.body, response);
  tagged.headers.set('x-tile-source', source);
  return tagged;
}
