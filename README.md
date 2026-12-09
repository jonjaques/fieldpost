# Fieldpost

**A sky atlas for the Nancy Grace Roman Space Telescope**

Fieldpost shows the first images from the Nancy Grace Roman Space Telescope, released on 7 December 2026, in the context of the full sky. The six mosaics sit at their true positions over an all-sky backdrop. You can zoom from most of a hemisphere down to single Roman pixels, and the address bar always holds a link to the current view.

Runs as a Cloudflare Worker with static assets. Tiles come from an R2 bucket.

## Run it

```sh
bun install
bun run dev         # http://localhost:5173
bun test            # sky math, footprints, links, motion and tile handling
bun run typecheck
bun run build
```

`bun run dev` needs no setup. The Worker fetches any tile it does not have from NASA and keeps a copy in a local simulated bucket.

## How it works

### The sky

The observer sits at the origin and the sky is the unit sphere around it. Roman orbits L2, 1.5 million km away, and nothing in these images is close enough for that to shift it, so one fixed viewpoint is exact for practical purposes.

Each mosaic is a gnomonic (TAN) projection, and a gnomonic image is a flat picture on a plane tangent to the sphere. So the viewer draws each tile as a flat quad on that plane and never resamples a pixel. Roman's astrometry comes from the AVM metadata embedded in NASA's published JPEGs and lives in [shared/catalog.ts](shared/catalog.ts). Hubble and Webb images are placed by ESA's published coordinates, recorded in [shared/esa-observations.json](shared/esa-observations.json), without a fit of Fieldpost's own, so some sit a few arcseconds off.

The view is oriented to the galaxy. It turns in galactic longitude and latitude with galactic north always up, so the Milky Way runs level and the two points where turning gets twitchy, the galactic poles, are far from every Roman field. The projection is stereographic. Zoomed in, it matches an ordinary camera to a fraction of a pixel. Zoomed out, it keeps shapes true and can hold all six fields at once, which a perspective camera cannot.

Dragging holds the sky. [SkyView.panToKeep](src/viewer/view.ts) solves in closed form for the view that puts the grabbed point under the pointer, so nothing slips. Wheel and pinch zoom use the same solve to pin the point under the cursor.

Every change of view over time goes through [SkyMotion](src/viewer/motion.ts): drags and their glide, zooms, keyboard nudges and flights. It takes the time as an argument and touches no DOM, so `bun test` runs a whole flight in a loop. A flight or a nudge takes the sky out of the hand: a pointer still down lets go until it is pressed again, so it cannot drag the view back. [SkyControls](src/viewer/controls.ts) only turns pointer, wheel and key events into its calls.

Precision: a Roman pixel is 0.11 arcseconds, about 5e-7 radians, which is past what float32 can place on a unit sphere. All view and tile math runs in float64 on the CPU. The GPU receives each tile's matrix already multiplied into camera space, where the numbers are small and float32 is enough.

### Layers

Every observation belongs to one telescope's layer: Roman, Hubble or Webb ([shared/layers.ts](shared/layers.ts)). The Hubble and Webb images lie inside Roman's fields, so wherever they overlap one has to be drawn over the other. One stacking rule decides it, in [shared/footprint.ts](shared/footprint.ts): layer first, Roman at the bottom and Webb at the top, then the larger footprint under the smaller. A switched-on Hubble or Webb image therefore covers Roman, and a small frame shows over the wide mosaic around it.

The renderer and the selection both follow that rule. [tileDrawOrder](src/viewer/draw-order.ts) orders every tile of a higher observation over every tile of a lower one, and only then by level, all above the backdrop. Before layers, tiles were ordered by level alone, which would have interleaved two overlapping images by zoom.

The home view fits the Roman layer only, so an image from another telescope never moves it.

The panel ([ImagePanel](src/app/ImagePanel.tsx)) groups the observations by layer, Roman first, each group under a header with that layer's switch. Picking an observation whose layer is off switches the layer on. Sky labels name only switched-on layers, and an image inside a larger one is named only as the larger one's label fades ([skyLabel](shared/footprint.ts)), so the home view names Roman's six fields and the Hubble and Webb images inside them appear as you zoom in.

[SkyEngine](src/viewer/engine.ts) keeps each layer's pyramids in a group of its own and knows which layers are on. A switched-off layer draws nothing and requests no tiles: what it had in flight is aborted, and its loaded tiles are the first the shared budget lets go. Its base tiles stay, so switching it back on shows something at once.

### Tiles

Each image is a Deep Zoom pyramid. Every frame, [PyramidLayer](src/viewer/pyramid-layer.ts) works out which part of the image is on screen and which level matches the screen's pixel density. It asks for that level, every second level below it, and the single base tile, nearest the view center first. It draws coarse under fine, and hides a coarse tile once finer tiles cover its visible part.

What happens to a tile after a layer asks for it is the same for the images and the backdrop, so both layers hand it to [TileLifetime](src/viewer/tile-lifetime.ts):

- requests go out in the layer's priority order, and those for tiles that have left the view are canceled
- a decoded tile waits until it is about to be drawn, then uploads and fades in
- a failed tile is retried after a wait that grows with each failure in a row
- the least recently used tiles are evicted, never the coarsest ones

The network, the decoder and the clock sit behind one small interface, so the tests run the whole lifetime with tiles held in memory.

Every observation is a pyramid of its own, and up to five overlap in Orion. So the pyramids share one [TileBudget](src/viewer/tile-lifetime.ts): together they keep 192 decoded tiles, about 270 MB of texture, or twice what the frame draws when that is more, and the least recently used go first whichever pyramid holds them. Before layers each pyramid kept its own 160, and the total grew with every image a visitor looked at closely.

Uploading a decoded tile to the GPU is the one step that can stall a frame. A fast zoom can land twenty tiles at once, so arrivals queue, and [SkyRenderer](src/viewer/renderer.ts) uploads at most four a frame, stopping early once a frame has spent 4 ms on them. A tile is uploaded only when it is about to be drawn, which is also when three.js would upload it on its own. Until then it waits, decoded, or is dropped on eviction. The renderer draws on demand: a frame runs only when the view moves, a tile arrives or a fade is still running.

The mosaics have ragged outlines padded with black. A coverage mask built from the base tile marks the interior as opaque. Near the edge a pixel is opaque only if it has signal, so the padding shows the backdrop instead of hiding it.

A full-resolution view of the galactic center on a 1440 by 900 screen took 80 tile requests and 3.2 MB with NASA's 256 px tiles.

### Backdrop

The backdrop is a HiPS survey fetched from CDS in Strasbourg, drawn as HEALPix tiles by [HipsLayer](src/viewer/hips-layer.ts). The default is 2MASS color. It is public domain, uniform over the whole sky, and near-infrared like Roman, so the two line up star for star. DSS2 (visible light) and Gaia DR3 are one click away.

### Shareable links

The view lives in the query string and is rewritten, without adding history entries, once the sky stops moving. [shared/link.ts](shared/link.ts) reads and writes it for the app, the Worker and the manifest alike. [ViewAddress](src/app/view-address.ts) decides when the address and the title are written, and whether the view is still at home.

```
?ra=266.4168&dec=-29.0078&fov=0.0275      Sagittarius A* at one Roman pixel per screen pixel
&bg=dss2                                   backdrop, when not the default
&layers=roman,webb                         the layers on, when not all three
```

`ra` and `dec` are ICRS degrees and `fov` is the angle across the shorter side of the window, so a link opened on a screen of another shape keeps its center and that width. Positions carry enough decimals to land within a fraction of a screen pixel at the deepest zoom. A center takes both `ra` and `dec`, and one given without `fov` opens 100° wide. An address with no center, a lone `fov` included, opens on a view fitted to show all six fields, and "Show full sky" returns to it. `layers` lists the layers that are on, bottom to top, and is left out while all three are, so every link from before layers opens as it did. Every layer off is written `layers=none`. Unknown ids are ignored, and a value that names no known layer opens with all of them on, so a link from a later version never opens on an empty sky. A switch writes the address at once, as a backdrop change does.

The selected observation is the topmost image under the center, by the stacking rule, once that image is large enough to see: its radius has to span 8% of the screen's short side. A speck on top does not hide a larger image under it. The app and the Worker read the address, layers included, through the same module and both ask [shared/footprint.ts](shared/footprint.ts), so the page title and the link preview cannot disagree. That share depends only on the field of view, so restoring the camera restores the selection on any screen. A wide view whose center happens to land on a speck, like the phone home view over Carina, is in no observation. The page title follows the view: "Fieldpost · Roman sky atlas" at home, "Orion Nebula · Fieldpost" inside an image, "A sky view · Fieldpost" in between.

Link previews get the same titles. Crawlers run no script, so the Worker rewrites `index.html` for each shared address with the view's title, its coordinates and field of view, and absolute URLs for `og:url` and the share card ([worker/meta.ts](worker/meta.ts)). Every preview uses one card, [public/brand/share-carina.jpg](public/brand/share-carina.jpg): Roman's wide view of the Carina Nebula complex with the lockup. The app does not render per-view images. The Worker also points `<link rel="canonical">` at the site root for every view, since the camera writes a new query string as it moves.

### Installable app

Fieldpost is a progressive web app, built by [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) in [vite.config.ts](vite.config.ts). Browsers offer to install it, and the installed app opens offline.

- The service worker precaches the app shell: the page, the bundle and the icons. Every view is a query string on `/`, so any shared link opens from the cached page. The page is precached as `/`, the address the Worker serves, because static assets redirect `/index.html` there.
- Observation tiles and HiPS backdrop tiles are cached as they are viewed, cache first, up to 1,500 and 800 entries and a month old. A place you have looked at stays visible offline.
- A new deploy installs in the background and waits. [UpdatePrompt](src/app/UpdatePrompt.tsx) offers a reload, and an open window checks for a new version every hour. The view is in the address, so reloading keeps it.
- The manifest has one app shortcut per Roman observation, built from the catalog in [shared/web-app-manifest.ts](shared/web-app-manifest.ts). Its `launch_handler` reuses a running window, so a shortcut does not open a second WebGL context.
- The install icons in `public/` are cut from the favicon by `bun run icons` ([pwa-assets.config.ts](pwa-assets.config.ts)). They are committed, so builds never need sharp.

The service worker is not registered under `bun run dev`. Use `bun run preview` to try it.

### The Worker

[worker/index.ts](worker/index.ts) serves `/tiles/<image>/<level>/<col>_<row>.<ext>` and `/`, the address of every shared view, where it adds link-preview tags. Other static assets never invoke it. For a tile it checks the edge cache, then R2, then NASA's copy if `UPSTREAM_FALLBACK` is on. With `MIRROR_ON_READ` it also writes fetched tiles to R2. It validates every address against the catalog first, so the route cannot be used as an open proxy.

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

In development, a tile the catalog knows is served from disk when it is found under `data/tiles` or `data/dzi`, so you can look at a repackaged pyramid before uploading it:

```sh
bun scripts/repackage.ts fornax-a --activate
bun run dev
```

`--activate` records the new layout in [shared/repackaged.json](shared/repackaged.json). An image listed there is served only from the bucket, because NASA's tiles use a different grid and cannot stand in. Commit that change only after the tiles are uploaded.

Wrangler uploads one object at a time, so use rclone for the bulk copy, with an R2 remote configured as `r2`:

```sh
bunx wrangler r2 bucket create fieldpost-tiles
rclone copy data/dzi/galactic-center r2:fieldpost-tiles/galactic-center --transfers 64
rclone copy data/tiles/fornax-a      r2:fieldpost-tiles/fornax-a --transfers 64 --exclude pyramid.json
```

Once every pyramid is in the bucket, set `UPSTREAM_FALLBACK` and `MIRROR_ON_READ` to `off` in [wrangler.jsonc](wrangler.jsonc). That is the current state: the bucket holds all six pyramids, about 253,000 objects, and all five repackaged images are active. To confirm the bucket against `data/` after a change, run `rclone check data/tiles r2:fieldpost-tiles --one-way --size-only --exclude pyramid.json`, and the same for `data/dzi`.

## Deploy

```sh
bunx wrangler r2 bucket create fieldpost-tiles    # once
bun run deploy
```

Workers Builds deploys from GitHub: a merge to `main` runs `bun run build` and `npx wrangler deploy`, and every pull request gets a Preview from `npx wrangler preview`. That command requires the `previews` block in [wrangler.jsonc](wrangler.jsonc). Previews read the production bucket with both tile switches off, so they never write to it. Each Preview is served at `<preview>.fieldpost.jonjaques.com`, which gets the edge cache, and also on `workers.dev`. Cloudflare creates the wildcard DNS record and certificate. Previews set `SEARCH_INDEXING` off, which adds `X-Robots-Tag: noindex`, because their canonical link names their own origin. The build image picks its Bun version from `packageManager` in [package.json](package.json).

Things to know before real traffic:

- The Worker is served at `fieldpost.jonjaques.com`, a Custom Domain declared in [wrangler.jsonc](wrangler.jsonc). The first deploy creates its DNS record and certificate. The production `workers.dev` address is off because the Cache API does nothing there, so every tile request would read R2. A Preview's `workers.dev` URL has the same problem, which is fine at review traffic.
- Vite puts a content hash in every file name under `/assets/`, so [public/_headers](public/_headers) marks them immutable for a year. Everything else keeps the platform default, `max-age=0, must-revalidate`, so a deploy shows up on the next load.
- Every tile request invokes the Worker even on a cache hit. If request volume matters, give the bucket its own custom domain with CORS enabled and pass that as the tile base URL to `SkyEngine`. Cached tiles then never touch the Worker.

### Search and analytics

[public/robots.txt](public/robots.txt) keeps crawlers out of `/tiles/` and points at [public/sitemap.xml](public/sitemap.xml), which lists only the root. Both name `fieldpost.jonjaques.com`, as does the `WebSite` structured data in [index.html](index.html).

Google Tag Manager (container `GTM-5W94B29R`) loads from the top of `index.html`. The app sends no custom events. The camera rewrites the address with `history.replaceState` as it moves, so in the GA4 data stream's enhanced measurement settings, turn off "Page changes based on browser history events". Otherwise every pan counts as a page view.

## Brand

The identity comes from the Fieldpost brand kit. [docs/brand.md](docs/brand.md) holds its copy table and rules. The palette is mapped onto the shadcn tokens in [src/index.css](src/index.css): ink for the canvas and behind every label on the sky, panel for floating surfaces, paper for text, mist for metadata, and coral only for the active state, keyboard focus and the stamp. The UI uses the system sans and monospace, with tabular numerals in the readout. The lockups, stamp, favicons and share card are in [public/](public).

Two scripts rebuild the brand images. The wordmark script takes the `ttf/` folder of the [DejaVu 2.37 release](https://github.com/dejavu-fonts/dejavu-fonts/releases/tag/version_2_37). The share card runs under Node, because it uses sharp:

```sh
bun scripts/wordmark.mjs <dejavu ttf dir>    # re-set the hand-kerned wordmark in both lockups
node scripts/share-card.mjs                  # the Carina link-preview card, from data/tiles/carina
```

## Layout

```
shared/catalog.ts        every observation: layer, size, astrometry, tile layout, dates, credit, license
shared/esa-observations.json  the Hubble and Webb records, written by the imagery scripts
shared/layers.ts         the three layers, their stacking order and the set a visitor has on
shared/footprint.ts      where each image sits, which is drawn over which, which one a view is in, and the views that frame them
shared/link.ts           reading and writing ra/dec/fov/bg/layers in an address
shared/tile-address.ts   reading a tile's path back, for the Worker and the dev server
shared/brand.ts          approved copy, layer names and credits, and page titles, for the client and the Worker
shared/web-app-manifest.ts  app shortcuts for the web app manifest
src/sky/                 coordinates, TAN projection, HEALPix
src/viewer/              view model, motion, controls, tile layers and lifetime, draw order, engine, renderer (no React)
src/app/                 React shell: canvas, panel and layer switches, toolbar, readout, address and title
worker/index.ts          the tile route and the link-preview rewrite
worker/meta.ts           titles and descriptions for link previews
public/                  favicons, install icons, lockups, stamp, share card, robots.txt, sitemap
scripts/                 download, mirror and repackage the data; build the wordmark and share card
tests/                   bun tests: catalog, sky math, footprints, stacking, links, motion, tile lifetime, tile addresses
```

## Credits

Roman images: NASA, STScI, Caltech/IPAC. Hubble and Webb images: ESA/Hubble and ESA/Webb under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), each with its own credit line in the app; Fieldpost re-cut them into tiles and placed them by ESA's published coordinates. Backdrops: 2MASS (UMass, IPAC/Caltech, NASA, NSF), DSS2 (STScI, Caltech, AAO, ROE; color composition by CDS), Gaia DR3 (ESA/Gaia/DPAC), all served as HiPS by the Centre de Données astronomiques de Strasbourg.

The wordmark is outlined from DejaVu Serif. Its license notice ships beside the lockups in [public/brand/notices.txt](public/brand/notices.txt).
