# Roman Sky

A sky viewer for the first images from the Nancy Grace Roman Space Telescope, released on 7 December 2026. The six mosaics sit at their true positions on the sky over an all-sky backdrop. You can zoom from most of a hemisphere down to single Roman pixels, and the address bar always holds a link to the current view.

Runs as a Cloudflare Worker with static assets. Tiles come from an R2 bucket.

## Run it

```sh
bun install
bun run dev         # http://localhost:5173
bun test            # coordinate, projection and view math
bun run typecheck
bun run build
```

`bun run dev` needs no setup. The Worker fetches any tile it does not have from NASA and keeps a copy in a local simulated bucket.

## How it works

### The sky

The observer sits at the origin and the sky is the unit sphere around it. Roman orbits L2, 1.5 million km away, and nothing in these images is close enough for that to shift it, so one fixed viewpoint is exact for practical purposes.

Each mosaic is a gnomonic (TAN) projection, and a gnomonic image is a flat picture on a plane tangent to the sphere. So the viewer draws each tile as a flat quad on that plane and never resamples a pixel. The astrometry comes from the AVM metadata embedded in NASA's published JPEGs and lives in [shared/catalog.ts](shared/catalog.ts).

The view is oriented to the galaxy. It turns in galactic longitude and latitude with galactic north always up, so the Milky Way runs level and the two points where turning gets twitchy, the galactic poles, are far from every Roman field. The projection is stereographic. Zoomed in, it matches an ordinary camera to a fraction of a pixel. Zoomed out, it keeps shapes true and can hold all six fields at once, which a perspective camera cannot.

Dragging holds the sky. [SkyView.panToKeep](src/viewer/view.ts) solves in closed form for the view that puts the grabbed point under the pointer, so nothing slips. Wheel and pinch zoom use the same solve to pin the point under the cursor.

Precision: a Roman pixel is 0.11 arcseconds, about 5e-7 radians, which is past what float32 can place on a unit sphere. All view and tile math runs in float64 on the CPU. The GPU receives each tile's matrix already multiplied into camera space, where the numbers are small and float32 is enough.

### Tiles

Each image is a Deep Zoom pyramid. Every frame, [PyramidLayer](src/viewer/pyramid-layer.ts) works out which part of the image is on screen and which level matches the screen's pixel density, then:

- requests that level, every second level below it, and the single base tile, nearest the view center first
- draws whatever has arrived, coarse under fine, each tile fading in
- hides a coarse tile once finer tiles cover its visible part
- cancels requests for tiles that have left the view, and evicts the least recently used

The mosaics have ragged outlines padded with black. A coverage mask built from the base tile marks the interior as opaque. Near the edge a pixel is opaque only if it has signal, so the padding shows the backdrop instead of hiding it.

A full-resolution view of the galactic center on a 1440 by 900 screen took 80 tile requests and 3.2 MB with NASA's 256 px tiles.

### Backdrop

The backdrop is a HiPS survey fetched from CDS in Strasbourg, drawn as HEALPix tiles by [HipsLayer](src/viewer/hips-layer.ts). The default is 2MASS color. It is public domain, uniform over the whole sky, and near-infrared like Roman, so the two line up star for star. DSS2 (visible light) and Gaia DR3 are one click away.

### Shareable links

The view lives in the query string and is rewritten, without adding history entries, once the sky stops moving.

```
?ra=266.4168&dec=-29.0078&fov=0.0275      Sagittarius A* at one Roman pixel per screen pixel
&bg=dss2                                   backdrop, when not the default
```

`ra` and `dec` are ICRS degrees and `fov` is the angle across the shorter side of the window. A bare address opens on a view fitted to show all six fields.

### The Worker

[worker/index.ts](worker/index.ts) serves `/tiles/<image>/<level>/<col>_<row>.<ext>` and nothing else. Static assets never invoke it. For a tile it checks the edge cache, then R2, then NASA's copy if `UPSTREAM_FALLBACK` is on. With `MIRROR_ON_READ` it also writes fetched tiles to R2. It validates every address against the catalog first, so the route cannot be used as an open proxy.

NASA's tile host sends no CORS headers, so a browser cannot use its tiles as WebGL textures directly. That is why tiles go through our own origin.

## Data

| Image | Pixels | NASA tiles (256 px) | NASA size |
| --- | --- | ---: | ---: |
| Milky Way core | 97,501 x 107,819 | 214,686 | 9,535 MB |
| Orion Nebula | 55,320 x 57,844 | 65,601 | 906 MB |
| Large Magellanic Cloud | 52,205 x 31,171 | 33,258 | 1,257 MB |
| Carina Nebula complex | 45,680 x 28,406 | 26,616 | 579 MB |
| Fornax A | 30,237 x 19,976 | 12,616 | 1,290 MB (PNG) |
| Abell 3128 | 31,000 x 21,000 | 13,588 | 249 MB |
| Total | 17.9 gigapixels | 366,365 | 13.8 GB |

The imagery is public domain. NASA asks for the credit line, which the app shows per image.

### Getting it into R2

Everything under `data/` is git-ignored.

```sh
scripts/download-originals.sh            # lossless TIFF masters, 18 GB
bun scripts/mirror-dzi.ts                # the Milky Way core's tiles, 9.6 GB
bun scripts/repackage.ts fornax-a        # cut 512 px WebP tiles from a master
```

`repackage.ts` works for every image except the Milky Way core. NASA published that one's full-resolution pixels only as tiles (its TIFF is half scale), so it stays on the mirrored JPEGs.

Measured at the default quality 90:

| Image | Repackaged tiles | Repackaged size | NASA tiles | NASA size |
| --- | ---: | ---: | ---: | ---: |
| Orion Nebula | 16,551 | 567 MB | 65,601 | 906 MB |
| Large Magellanic Cloud | 8,362 | 862 MB | 33,258 | 1,257 MB |
| Carina Nebula complex | 6,739 | 391 MB | 26,616 | 579 MB |
| Fornax A | 3,207 | 166 MB | 12,616 | 1,290 MB |
| Abell 3128 | 3,454 | 154 MB | 13,588 | 249 MB |
| These five | 38,313 | 2.1 GB | 151,679 | 4.3 GB |

With the Milky Way core's 214,686 mirrored tiles (9.5 GB) the bucket holds about 253,000 objects and 11.7 GB. On Fornax A the same full-resolution view drops from 66 requests to 25.

The cutter uses sharp, which hangs under bun 1.4, so `repackage.ts` starts it with Node. Node has to be on `PATH`.

In development, tiles found under `data/tiles` or `data/dzi` are served from disk, so you can look at a repackaged pyramid before uploading it:

```sh
bun scripts/repackage.ts fornax-a --activate
bun run dev
```

`--activate` records the new layout in [shared/repackaged.json](shared/repackaged.json). An image listed there is served only from the bucket, because NASA's tiles use a different grid and cannot stand in. Commit that change only after the tiles are uploaded.

Wrangler uploads one object at a time, so use rclone for the bulk copy, with an R2 remote configured as `r2`:

```sh
bunx wrangler r2 bucket create roman-viewer-tiles
rclone copy data/dzi/galactic-center r2:roman-viewer-tiles/galactic-center --transfers 64
rclone copy data/tiles/fornax-a      r2:roman-viewer-tiles/fornax-a --transfers 64 --exclude pyramid.json
```

Once every pyramid is in the bucket, set `UPSTREAM_FALLBACK` and `MIRROR_ON_READ` to `off` in [wrangler.jsonc](wrangler.jsonc).

## Deploy

```sh
bunx wrangler r2 bucket create roman-viewer-tiles    # once
bun run deploy
```

Two things to know before real traffic:

- The Cache API does nothing on `*.workers.dev`. Put the Worker on a custom domain, or every tile request reads R2.
- Every tile request invokes the Worker even on a cache hit. If request volume matters, give the bucket its own custom domain with CORS enabled and pass that as the tile base URL to `SkyEngine`. Cached tiles then never touch the Worker.

## Layout

```
shared/catalog.ts        the six images: size, astrometry, tile layout, credits
src/sky/                 coordinates, TAN projection, HEALPix
src/viewer/              view model, controls, tile layers, engine (no React)
src/app/                 React shell: canvas, panel, toolbar, readout, URL state
worker/index.ts          the tile route
scripts/                 download, mirror and repackage the data
tests/sky.test.ts        math tests
```

## Credits

Roman images: NASA, STScI, Caltech/IPAC. Backdrops: 2MASS (UMass, IPAC/Caltech, NASA, NSF), DSS2 (STScI, Caltech, AAO, ROE; color composition by CDS), Gaia DR3 (ESA/Gaia/DPAC), all served as HiPS by the Centre de Données astronomiques de Strasbourg.
